// SPDX-License-Identifier: AGPL-3.0-only
/** Deliberate one-shot effects. A lost response is retained as unknown, never retried.
 * Adapted from the AGPL-3.0-only Markdown Quality release implementation.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isPrerelease,
  jsonBytes,
  readJson,
  npmViewObject,
  regularBytes,
  releaseArtifactBytes,
  repository,
  save,
  sha256,
  verifyDecision,
  registryDecisionSubject,
  effectJournal,
  releasePackages,
  releaseNpmTag,
} from "./release-contract.js";
import { consumeWriterAdmission } from "./release-writer-admission.js";
import { verifyPublicAcceptance } from "./registry-proof.js";
import {
  admittedStageOrigins,
  requireHostedStageInventory,
} from "./release-stage-inventory.js";
import {
  api,
  currentMain,
  decisionAsset,
  gh,
  optionalApi,
  signedTag,
  sealBundle,
  pages,
} from "./release-provider.js";
import { isolatedNpmEnvironment } from "./release-inventory.js";
import { native, npmCommand } from "./qualification-process.js";
import { releaseCommit } from "./release-promotion-evidence.js";
import { verifyNativeAssets } from "./release-asset-verification.js";
import { verifyReleaseAttestation } from "./release-attestation-readiness.js";
import {
  hasPairedOrigins,
  legacyNativePackages,
  requiresCutoverRehearsal,
} from "./release-identity.js";
import { priorTarget, verifyRestoreSelection } from "./restore-contract.js";
import { bundleReleaseAssets, verifyDraftAssets } from "./release-assets.js";
export { verifyDraftAssets } from "./release-assets.js";
import { recordNoRequest, journalEffect } from "./release-records.js";
export { recordNoRequest, journalEffect };

export function verifyStageResponse(response, release) {
  assert.deepEqual(Object.keys(response), [release.package]);
  const stage = response[release.package];
  assert.equal(stage.name, release.package);
  assert.equal(stage.version, release.version);
  assert.equal(stage.integrity, release.archive.integrity);
  assert.ok(
    typeof stage.stageId === "string" &&
      // eslint-disable-next-line no-control-regex -- Reject provider identifier controls.
      /^[^\x00-\x1f]{1,256}$/u.test(stage.stageId),
  );
  return { stageId: stage.stageId, state: "staged-awaiting-owner" };
}
export function promotionPlan(
  release,
  tags,
  expected,
  target = release.version,
  recovery = null,
  { reviewedTag = "pilot", npmOnly = false } = {},
) {
  assert.ok(
    Object.hasOwn(expected, "latest"),
    "Prior latest must explicitly include absence",
  );
  if (recovery) {
    assert.equal(tags.latest, target);
    assert.equal(recovery.observed.npmLatest, target);
    assert.ok(
      Object.hasOwn(recovery.priorLabels, "latest"),
      "Original npm prior label is required",
    );
    assert.equal(
      recovery.priorLabels.latest,
      expected.latest,
      "Recovery must preserve the original prior npm label",
    );
    if (Object.hasOwn(recovery.priorLabels, "githubLatest"))
      assert.equal(recovery.priorLabels.githubLatest, expected.githubLatest);
  } else
    assert.equal(
      tags.latest ?? null,
      expected.latest,
      "Prior latest changed; never overwrite a concurrent promotion",
    );
  assert.ok(["pilot", "latest"].includes(reviewedTag));
  if (npmOnly || reviewedTag === "latest")
    assert.equal(
      expected.latest,
      release.version,
      "Reviewed latest no longer identifies the affected release",
    );
  else
    assert.equal(
      tags.pilot,
      release.version,
      "Pilot no longer identifies this release",
    );
  if (!npmOnly)
    assert.equal(
      isPrerelease(target),
      false,
      "Prerelease cannot become latest",
    );
  return { before: expected.latest, after: target };
}
function assertFrozenTag(directory, release) {
  assert.equal(
    signedTag(release).reference.object.sha,
    readJson(join(directory, "signed-tag.json")).reference.object.sha,
    "Original release tag object changed",
  );
}
function writeContext(directory, context) {
  writeFileSync(join(directory, "context.json"), jsonBytes(context), {
    flush: true,
  });
}
function npmEnvironment(directory) {
  const env = isolatedNpmEnvironment(directory);
  assert.ok(
    env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
    "OIDC runner authority required",
  );
  assert.equal(
    npmCommand(["--version"]).trim(),
    readJson("assets/node-support.json").producerNpm.version,
  );
  return env;
}

/** Retain only the size and digest of captured bytes, including empty streams. */
function stageStreamIdentity(value) {
  return value == null
    ? null
    : {
        bytes: Buffer.byteLength(value),
        sha256: sha256(value),
      };
}

/** The unified stage journal contains only the original flushed intent at
 * this boundary. Retain its identity and bounded diagnostics without copying
 * provider messages, paths, command arguments or credentials into evidence. */
function retainStageFailure(path, journal, error, response, successfulStderr) {
  const invalid = response !== undefined;
  const stdout = response ?? error.stdout;
  let code = invalid ? null : error.cause?.code;
  if (!invalid && !code && stdout && Buffer.byteLength(stdout) <= 65536) {
    try {
      code = JSON.parse(stdout)?.error?.code;
    } catch {
      // An interrupted process can return incomplete JSON. Preserve its digest.
    }
  }
  const exit = invalid ? 0 : error.facts?.exit;
  save(path, {
    schemaVersion: 1,
    category: invalid ? "npm-stage-invalid-response" : "npm-stage-failed",
    intentSha256: sha256(regularBytes(journal)),
    exit: Number.isSafeInteger(exit) ? exit : null,
    code:
      typeof code === "string" &&
      /^(?:E[45]\d{2}|EOTP|ENEEDAUTH|EINTEGRITY|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|ENOBUFS)$/u.test(
        code,
      )
        ? code
        : null,
    stdout: stageStreamIdentity(stdout),
    stderr: invalid ? successfulStderr : stageStreamIdentity(error.stderr),
  });
  // Node's uncaught parser/validation errors may quote the raw response.
  return new Error(
    "npm stage publication outcome unknown. Inspect the private writer evidence and reconcile before continuing.",
  );
}

/** Admission already verified the full host proofs. Reopen their exact reviewed
 * bytes after the approval wait and query only the two known companion names.
 * The unified release's own package list deliberately no longer contains them. */
function guardCompanionDefaults(directory, release, review, isolation) {
  const selected = review.restoreRehearsal;
  verifyRestoreSelection(selected);
  let labels,
    latestAttempt = 0;
  for (const platform of Object.keys(legacyNativePackages)) {
    const path = join(directory, "restore-" + platform + ".json");
    assert.ok(
      existsSync(path),
      "Reviewed restore receipt missing: " + platform,
    );
    const bytes = regularBytes(path);
    assert.equal(
      sha256(bytes),
      selected.receipts[platform],
      "Reviewed restore receipt changed: " + platform,
    );
    const receipt = JSON.parse(bytes);
    assert.equal(receipt.schemaVersion, 1);
    assert.equal(receipt.kind, "restore-rehearsal");
    assert.equal(receipt.platform, platform);
    assert.equal(receipt.controller, review.controllerSource);
    assert.equal(receipt.run, Number(selected.run));
    assert.ok(
      Number.isSafeInteger(receipt.attempt) &&
        receipt.attempt > 0 &&
        receipt.attempt <= Number(selected.attempt),
    );
    latestAttempt = Math.max(latestAttempt, receipt.attempt);
    assert.deepEqual(receipt.subject.qualification, {
      run: review.qualification.run,
      attempt: review.qualification.attempt,
      manifestSha256: review.manifestSha256,
    });
    assert.ok(receipt.labels?.npmLatest, "Missing reviewed restore defaults");
    labels ??= receipt.labels;
    assert.deepEqual(receipt.labels, labels, "Restore host defaults disagree");
  }
  assert.equal(
    latestAttempt,
    Number(selected.attempt),
    "No restore host ran in the selected attempt",
  );
  assert.deepEqual(labels.githubLatest, review.priorAvailability.githubLatest);
  assert.equal(
    labels.npmLatest[release.package],
    review.priorAvailability.npmLatest[release.package],
  );
  for (const { package: name } of Object.values(legacyNativePackages)) {
    const expected = labels.npmLatest[name];
    assert.equal(
      expected,
      priorTarget.version,
      "Missing reviewed companion default: " + name,
    );
    const tags = npmViewObject(
      npmCommand(
        [
          "view",
          name,
          "dist-tags",
          "--json",
          "--prefer-online",
          "--registry=https://registry.npmjs.org/",
        ],
        { env: isolation },
      ),
    );
    assert.equal(
      tags.latest,
      expected,
      "Companion default changed before stage request: " + name,
    );
  }
}

export function stage(directory, scratch, env = process.env) {
  const { release, context } = consumeWriterAdmission(directory, "stage", env);
  const isolation = npmEnvironment(scratch);
  // consumeWriterAdmission has compared these exact bytes with the retained decision.
  const review = JSON.parse(env.REVIEW_JSON);
  const phase = env.STAGE_PHASE;
  assert.equal(phase, "package", "Only one unified package may be staged");
  assert.ok(hasPairedOrigins(release), "Legacy releases are read-only");
  assert.equal(context.nativeStage, undefined);
  assert.equal(context.continuationReviewSha256, undefined);
  assert.equal(context.packageOrigins, undefined);
  const verifyTag = () =>
    assert.equal(
      signedTag(release).reference.object.sha,
      readJson(join(directory, "signed-tag.json")).reference.object.sha,
      "Original release tag object changed",
    );
  verifyTag();
  const selected = releasePackages(release);
  assert.equal(selected.length, 1);
  if (release.schemaVersion >= 3) {
    const latest = optionalApi("releases/latest");
    const marker = (value) =>
      value
        ? {
            id: value.id,
            tag_name: value.tag_name,
            prerelease: value.prerelease,
          }
        : null;
    assert.deepEqual(
      marker(latest),
      review.priorAvailability.githubLatest,
      "GitHub latest changed across owner approvals",
    );
  }
  const stageGuards = () => {
    currentMain(env);
    requireHostedStageInventory(
      "stage",
      env,
      admittedStageOrigins("stage", env, context),
    );
    verifyTag();
    if (release.schemaVersion < 3) return;
    const marker = (value) =>
      value
        ? {
            id: value.id,
            tag_name: value.tag_name,
            prerelease: value.prerelease,
          }
        : null;
    assert.deepEqual(
      marker(optionalApi("releases/latest")),
      review.priorAvailability.githubLatest,
    );
    for (const subject of releasePackages(release)) {
      const metadata = npmViewObject(
          npmCommand(
            [
              "view",
              subject.package,
              "--json",
              "--registry=https://registry.npmjs.org/",
            ],
            { env: isolation },
          ),
        ),
        tags = metadata["dist-tags"] ?? {};
      const latest = review.priorAvailability.npmLatest[subject.package];
      assert.equal(
        tags.latest ?? null,
        latest,
        "Package default changed before stage request",
      );
    }
    if (requiresCutoverRehearsal(release))
      guardCompanionDefaults(directory, release, review, isolation);
  };
  // Preflight the entire family before the first privileged effect.
  for (const subject of selected) {
    const metadata = npmViewObject(
      npmCommand(
        [
          "view",
          subject.package,
          "--json",
          "--registry=https://registry.npmjs.org/",
        ],
        { env: isolation },
      ),
    );
    assert.equal(
      metadata.name,
      subject.package,
      "First-package bootstrap is incomplete",
    );
    if (release.schemaVersion >= 3)
      assert.equal(
        metadata["dist-tags"]?.latest ?? null,
        review.priorAvailability.npmLatest[subject.package],
        "Npm default changed across owner approval boundary",
      );
    assert.ok(
      !metadata.versions?.includes(release.version),
      "Version is already public",
    );
  }
  const journal = join(
    directory,
    effectJournal("stage", {
      run: env.GITHUB_RUN_ID,
      attempt: env.GITHUB_RUN_ATTEMPT,
    }),
  );
  writeFileSync(journal, "", { flag: "wx", flush: true });
  const stages = [];
  for (const subject of selected) {
    const outcome = journalEffect(
      journal,
      { ...release, ...subject },
      `stage:${subject.package}`,
      () => {
        const path = join(
          directory,
          `stage-native-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}-${stages.length}.json`,
        );
        let response, verified, stderrIdentity;
        try {
          response = npmCommand(
            stagePublishArguments(directory, subject, review),
            {
              env: isolation,
              phase: "npm-stage",
              logFailureOutput: false,
              encoding: null,
              onSuccessStderr: (bytes) => {
                stderrIdentity = stageStreamIdentity(bytes);
              },
            },
          );
          verified = verifyStageResponse(JSON.parse(response), subject);
        } catch (error) {
          throw retainStageFailure(
            path,
            journal,
            error,
            response,
            stderrIdentity,
          );
        }
        save(
          path,
          Buffer.isBuffer(response) ? response : Buffer.from(response),
        );
        return verified;
      },
      {
        preRequest: stageGuards,
        env,
        guard: {
          reviewSha256: context.continuationReviewSha256 ?? env.REVIEW_SHA,
          npmTag: releaseNpmTag(review),
        },
      },
    );
    stages.push({
      package: subject.package,
      version: subject.version,
      integrity: subject.archive.integrity,
      ...outcome.result,
    });
  }
  const result = {
    stageId: stages.at(-1).stageId,
    state: "staged-awaiting-owner",
    stages,
  };
  const origin = {
    run: env.GITHUB_RUN_ID,
    attempt: env.GITHUB_RUN_ATTEMPT,
    controller: env.GITHUB_SHA,
    phase,
    reviewSha256: context.continuationReviewSha256 ?? env.REVIEW_SHA,
  };
  context.packageOrigins ??= {};
  for (const subject of selected)
    context.packageOrigins[subject.package] = {
      ...origin,
      package: subject.package,
      integrity: subject.archive.integrity,
      stageId: stages.find((value) => value.package === subject.package)
        .stageId,
    };
  context.stage = origin;
  writeContext(directory, context);
  const outcomePath = join(directory, "stage-outcome.json");
  save(outcomePath, {
    schemaVersion: 2,
    manifestSha256: env.MANIFEST_SHA,
    subject: {
      package: release.package,
      version: release.version,
      source: release.source.commit,
      integrity: release.archive.integrity,
    },
    result,
    origin,
    origins: context.packageOrigins,
    journalSha256: sha256(regularBytes(journal)),
  });
  return { state: "completed", result };
}
export function stagePublishArguments(directory, subject, review) {
  return [
    "stage",
    "publish",
    resolve(directory, subject.archive.filename),
    "--ignore-scripts",
    "--access=public",
    `--tag=${releaseNpmTag(review)}`,
    "--provenance",
    "--json",
    "--fetch-retries=0",
    "--registry=https://registry.npmjs.org/",
  ];
}
function githubRelease(release) {
  return api(`releases/tags/v${release.version}`);
}
export function findDraft(release, list = pages) {
  const matches = list("releases?per_page=100").filter(
    (item) => item.tag_name === `v${release.version}`,
  );
  assert.equal(matches.length, 1, "Missing or ambiguous release draft");
  assert.equal(matches[0].draft, true);
  assert.ok(Number.isSafeInteger(matches[0].id) && matches[0].id > 0);
  return matches[0];
}
/** The workflow token cannot read Administration settings. Bind the owner's native read. */
export function verifyArchiveSettings(decision, now = Date.now()) {
  const settings = decision.immutableReleases;
  assert.equal(
    settings.evidence.url,
    `https://api.github.com/repos/${repository}/immutable-releases`,
  );
  assert.equal(
    sha256(Buffer.from(settings.responseJson)),
    settings.evidence.sha256,
  );
  assert.equal(JSON.parse(settings.responseJson).enabled, true);
  const checked = Date.parse(settings.checkedAt);
  assert.ok(
    Number.isFinite(checked) && checked <= now && now - checked <= 3600000,
    "Owner native settings read must be at most one hour old",
  );
}
export function verifyCompletedLabels(target, npm, github) {
  assert.equal(npm.latest, target, "npm latest changed before completion");
  assert.equal(
    github.tag_name,
    `v${target}`,
    "GitHub latest changed before completion",
  );
  assert.equal(github.immutable, true);
  return { npm, github };
}
/** Compare only immutable identity and mutable labels; counters and timestamps may advance. */
export function verifyNpmOnlyGithubState(expected, actual) {
  assert.equal(
    actual.latest?.tag_name ?? null,
    expected.latest?.tag_name ?? null,
    "GitHub latest changed during npm-only restoration",
  );
  assert.equal(
    actual.latest?.id ?? null,
    expected.latest?.id ?? null,
    "GitHub latest identity changed during npm-only restoration",
  );
  for (const key of ["affected", "target"]) {
    for (const field of ["id", "tag_name", "prerelease", "immutable", "draft"])
      assert.equal(
        actual[key]?.[field],
        expected[key]?.[field],
        `GitHub ${key} ${field} changed during npm-only restoration`,
      );
    assert.equal(actual[key].immutable, true);
    assert.equal(actual[key].draft, false);
    assert.ok(Number.isSafeInteger(actual[key].id) && actual[key].id > 0);
    assert.equal(typeof actual[key].prerelease, "boolean");
  }
  const compact = (value) =>
    value
      ? Object.fromEntries(
          ["id", "tag_name", "prerelease", "immutable", "draft"].map(
            (field) => [field, value[field]],
          ),
        )
      : null;
  return {
    latest: compact(actual.latest),
    affected: compact(actual.affected),
    target: compact(actual.target),
  };
}
export function verifyGithubPromotionState(actual, expected, target, recovery) {
  const authorized =
    recovery?.observed.githubLatest === `v${target}`
      ? `v${target}`
      : recovery?.record.githubAction === "repair-current-label"
        ? recovery.record.expectedGithubLatest
        : expected.githubLatest;
  assert.notEqual(
    authorized,
    undefined,
    "Explicit current GitHub label is required",
  );
  assert.equal(
    actual,
    authorized,
    "GitHub latest changed before the admitted effect",
  );
  return authorized;
}
function archiveAssets(directory, release, scratch, manifestSha256) {
  // This exact source archive supplies complete corresponding source and notices.
  const source = join(directory, "source.tar.gz");
  native("git", [
    "archive",
    "--format=tar.gz",
    `--output=${source}`,
    releaseCommit(release),
  ]);
  for (const name of ["LICENSE", "THIRD-PARTY-NOTICES.md"])
    save(
      join(directory, name),
      native("git", ["show", `${releaseCommit(release)}:${name}`], {
        encoding: null,
      }),
    );
  return bundleReleaseAssets(directory, release, scratch, manifestSha256);
}
export function archive(directory, scratch, env = process.env) {
  const { release, context, recovery } = consumeWriterAdmission(
    directory,
    "archive",
    env,
  );
  assert.equal(
    signedTag(release).reference.object.sha,
    readJson(join(directory, "signed-tag.json")).reference.object.sha,
    "Original release tag object changed",
  );
  const acceptance = decisionAsset(release, "release-acceptance.json", scratch);
  const subject = registryDecisionSubject(directory, release, context);
  const decision = verifyDecision(
    acceptance,
    env.ACCEPTANCE_SHA,
    release,
    env.MANIFEST_SHA,
    "pilot",
    subject,
  );
  assert.equal(decision.registryRun, context.registry.run);
  assert.equal(decision.registryAttempt, context.registry.attempt);
  assert.equal(decision.reviewSha256, env.REVIEW_SHA);
  verifyPublicAcceptance(
    release,
    context,
    decision,
    (name) => regularBytes(join(directory, name)),
    subject?.observed,
  );
  const acceptancePath = join(directory, "release-acceptance.json");
  if (existsSync(acceptancePath))
    assert.equal(sha256(regularBytes(acceptancePath)), sha256(acceptance));
  else save(acceptancePath, acceptance);
  // The writer consumed these exact values before acquiring its capability.
  // Retain them beyond the one-day admission upload for independent replay.
  const admission = {
    artifactId: Number(env.ADMISSION_ARTIFACT_ID),
    digest: "sha256:" + env.ADMISSION_ARTIFACT_DIGEST.replace(/^sha256:/u, ""),
    receiptSha256: env.ADMISSION_RECEIPT_SHA,
  };
  if (recovery?.archive) {
    assert.equal(recovery.archive.record.disposition, "complete-read-only");
    assert.equal(context.archive.run, String(recovery.archive.record.run));
    assert.equal(
      context.archive.attempt,
      String(recovery.archive.record.attempt),
    );
    assert.ok(recovery.archive.observed.immutableRelease);
    recordNoRequest(directory, "archive", env);
    save(
      join(
        directory,
        `archive-verification-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}.json`,
      ),
      {
        schemaVersion: 1,
        admission,
        releaseId: recovery.archive.observed.immutableRelease,
        assets: recovery.archive.observed.attestations,
      },
    );
    completeSelectedAvailability(
      directory,
      scratch,
      release,
      env,
      recovery.archive,
    );
    return;
  }
  assert.ok(
    !context.archive,
    "An archived release requires read-only reconciliation",
  );
  assert.ok(
    env.JSON_QUALITY_BUILD_ATTESTATION,
    "Native build attestation bundle is required before immutable archival",
  );
  const attestation = regularBytes(env.JSON_QUALITY_BUILD_ATTESTATION);
  save(join(directory, "build-attestation.jsonl"), attestation);
  const verified = [];
  for (const file of [
    ...releasePackages(release).map((subject) => subject.archive.filename),
    "release-manifest.json",
  ]) {
    const result = JSON.parse(
      gh([
        "attestation",
        "verify",
        join(directory, file),
        "--bundle",
        env.JSON_QUALITY_BUILD_ATTESTATION,
        "--repo",
        repository,
        "--signer-workflow",
        `${repository}/.github/workflows/github-release.yml`,
        "--signer-digest",
        env.GITHUB_SHA,
        "--source-digest",
        env.GITHUB_SHA,
        "--format",
        "json",
      ]),
    );
    assert.ok(
      Array.isArray(result) && result.length > 0,
      "Native attestation verification returned no verified bundle",
    );
    verified.push({ file, verification: result });
  }
  save(join(directory, "build-attestation-verification.json"), {
    schemaVersion: 1,
    controller: env.GITHUB_SHA,
    subjects: verified,
  });
  verifyArchiveSettings(decision);
  const draft = findDraft(release);
  assert.equal(draft.draft, true);
  assert.equal(draft.tag_name, `v${release.version}`);
  const { bundle, assets } = archiveAssets(
    directory,
    release,
    scratch,
    env.MANIFEST_SHA,
  );
  save(join(directory, "archive-assets-intent.json"), {
    schemaVersion: 1,
    manifestSha256: env.MANIFEST_SHA,
    assets,
  });
  const journal = join(
    directory,
    effectJournal("archive", {
      run: env.GITHUB_RUN_ID,
      attempt: env.GITHUB_RUN_ATTEMPT,
    }),
  );
  writeFileSync(journal, "", { flag: "wx", flush: true });
  for (const existing of draft.assets) {
    const expected = assets.find(({ name }) => name === existing.name);
    assert.ok(expected, "Unexpected draft asset");
    assert.equal(existing.digest, `sha256:${expected.sha256}`);
    assert.equal(existing.size, expected.size);
  }
  for (const asset of assets.filter(
    ({ name }) => !draft.assets.some((item) => item.name === name),
  )) {
    journalEffect(
      journal,
      release,
      `upload:${asset.name}`,
      () => {
        gh([
          "release",
          "upload",
          `v${release.version}`,
          join(bundle, asset.name),
          "--repo",
          repository,
        ]);
        return { asset: asset.name, sha256: asset.sha256 };
      },
      {
        env,
        preRequest: () => {
          currentMain(env);
          requireHostedStageInventory("archive", env);
          verifyArchiveSettings(decision);
          assertFrozenTag(directory, release);
        },
      },
    );
  }
  const observed = api(`releases/${draft.id}`);
  verifyDraftAssets(assets, observed.assets);
  const readback = join(scratch, "readback");
  mkdirSync(readback);
  gh([
    "release",
    "download",
    `v${release.version}`,
    "--repo",
    repository,
    "--dir",
    readback,
  ]);
  for (const asset of assets)
    assert.equal(
      sha256(releaseArtifactBytes(join(readback, asset.name))),
      asset.sha256,
      "Downloaded draft bytes differ",
    );
  journalEffect(
    journal,
    release,
    "archive",
    () => {
      gh([
        "release",
        "edit",
        `v${release.version}`,
        "--repo",
        repository,
        "--draft=false",
        `--prerelease=${release.schemaVersion >= 3 ? true : isPrerelease(release.version)}`,
        "--latest=false",
      ]);
      const result = githubRelease(release);
      assert.equal(result.id, draft.id);
      assert.equal(result.immutable, true);
      assert.equal(result.draft, false);
      verifyDraftAssets(assets, result.assets);
      verifyReleaseAttestation({
        release,
        releaseId: result.id,
        prerelease: result.prerelease,
        assets,
        manifestSha: env.MANIFEST_SHA,
        tagSha: readJson(join(directory, "signed-tag.json")).reference.object
          .sha,
      });
      const verifiedAssets = verifyNativeAssets(
        release.version,
        readback,
        assets,
      );
      save(
        join(
          directory,
          `archive-verification-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}.json`,
        ),
        {
          schemaVersion: 1,
          admission,
          releaseId: result.id,
          assets: verifiedAssets,
        },
      );
      return { id: result.id, immutable: true, assets };
    },
    {
      env,
      preRequest: () => {
        currentMain(env);
        requireHostedStageInventory("archive", env);
        verifyArchiveSettings(decision);
        assertFrozenTag(directory, release);
      },
    },
  );
  context.archive = {
    run: env.GITHUB_RUN_ID,
    attempt: env.GITHUB_RUN_ATTEMPT,
    controller: env.GITHUB_SHA,
  };
  writeContext(directory, context);
  save(join(directory, "archive-outcome.json"), {
    schemaVersion: 1,
    manifestSha256: env.MANIFEST_SHA,
    release: githubRelease(release),
    assets,
  });
  completeSelectedAvailability(directory, scratch, release, env);
}
function completeSelectedAvailability(
  directory,
  scratch,
  release,
  env,
  recovery = null,
) {
  if (release.schemaVersion >= 3)
    return completeFamilyPublication(
      directory,
      scratch,
      release,
      env,
      recovery,
    );
  const prerelease = isPrerelease(release.version);
  const npmTag = releaseNpmTag(
    readJson(join(directory, "release-review.json")),
  );
  if (prerelease || npmTag === "latest") {
    const packages = releasePackages(release).map((subject) => {
      const tags = npmViewObject(
        npmCommand(
          [
            "view",
            subject.package,
            "dist-tags",
            "--json",
            "--registry=https://registry.npmjs.org/",
          ],
          { env: isolatedNpmEnvironment(scratch) },
        ),
      );
      assert.equal(
        tags[npmTag],
        release.version,
        "Owner-selected npm availability changed",
      );
      return { package: subject.package, tags };
    });
    const tags = packages.find(
      (subject) => subject.package === release.package,
    ).tags;
    const live = githubRelease(release);
    assert.equal(live.prerelease, prerelease);
    if (prerelease)
      assert.notEqual(
        optionalApi("releases/latest")?.tag_name,
        `v${release.version}`,
      );
    save(join(directory, "completion.json"), {
      schemaVersion: 1,
      manifestSha256: env.MANIFEST_SHA,
      source: release.source.commit,
      version: release.version,
      npm: tags,
      npmTag,
      packages,
      github: live,
      state: prerelease
        ? "completed-prerelease"
        : "completed-owner-selected-npm",
      ...(recovery ? { recovery } : {}),
      observedAt: new Date().toISOString(),
    });
  }
}

/** Immutable custody is established before a stable direct-latest classification effect. */
export function completeFamilyPublication(
  directory,
  scratch,
  release,
  env,
  recovery,
) {
  const context = readJson(join(directory, "context.json"));
  const review = readJson(
      join(
        directory,
        context.continuationReviewSha256
          ? "continuation-review.json"
          : "release-review.json",
      ),
    ),
    npmTag = releaseNpmTag(review);
  const prior = review.priorAvailability.githubLatest;
  const marker = (value) =>
    value
      ? { id: value.id, tag_name: value.tag_name, prerelease: value.prerelease }
      : null;
  const archived = readJson(join(directory, "archive-outcome.json"));
  const readPackages = () =>
    releasePackages(release).map((subject) => {
      const tags = npmViewObject(
        npmCommand(
          [
            "view",
            subject.package,
            "dist-tags",
            "--json",
            "--registry=https://registry.npmjs.org/",
          ],
          { env: isolatedNpmEnvironment(scratch) },
        ),
      );
      assert.equal(
        tags[npmTag],
        release.version,
        "Owner-selected package channel changed",
      );
      return {
        package: subject.package,
        integrity: subject.archive.integrity,
        tags,
      };
    });
  const packages = readPackages();
  let live = githubRelease(release);
  assert.equal(live.id, archived.release.id);
  assert.equal(live.immutable, true);
  assert.equal(live.draft, false);
  verifyDraftAssets(archived.assets, live.assets);
  const stableDefault = !isPrerelease(release.version) && npmTag === "latest";
  if (stableDefault && !recovery) {
    assert.deepEqual(marker(optionalApi("releases/latest")), prior);
    assert.equal(live.prerelease, true);
    const journal = join(
      directory,
      effectJournal("archive", {
        run: env.GITHUB_RUN_ID,
        attempt: env.GITHUB_RUN_ATTEMPT,
      }),
    );
    journalEffect(
      journal,
      release,
      "github-classification",
      () => {
        gh([
          "release",
          "edit",
          `v${release.version}`,
          "--repo",
          repository,
          "--prerelease=false",
          "--latest=true",
        ]);
        live = githubRelease(release);
        assert.equal(live.id, archived.release.id);
        assert.equal(live.prerelease, false);
        assert.equal(optionalApi("releases/latest")?.id, live.id);
        return { releaseId: live.id, prerelease: false, latest: true };
      },
      {
        env,
        before: prior,
        preRequest: () => {
          currentMain(env);
          requireHostedStageInventory("archive", env);
          readPackages();
          assert.deepEqual(marker(optionalApi("releases/latest")), prior);
          const current = githubRelease(release);
          assert.equal(current.id, live.id);
          assert.equal(current.immutable, true);
          verifyDraftAssets(archived.assets, current.assets);
          assertFrozenTag(directory, release);
        },
        guard: {
          targetReleaseId: live.id,
          npmTag,
          integrities: packages.map(({ package: name, integrity }) => ({
            package: name,
            integrity,
          })),
        },
      },
    );
  }
  live = githubRelease(release);
  assert.equal(live.id, archived.release.id);
  assert.equal(live.immutable, true);
  verifyDraftAssets(archived.assets, live.assets);
  assert.equal(live.prerelease, !stableDefault);
  if (stableDefault)
    assert.equal(
      optionalApi("releases/latest")?.id,
      live.id,
      "Classification incomplete; read-only recovery cannot acquire write authority",
    );
  else
    assert.deepEqual(
      marker(optionalApi("releases/latest")),
      prior,
      "GitHub latest changed during pilot/RC publication",
    );
  save(join(directory, "completion.json"), {
    schemaVersion: 2,
    manifestSha256: env.MANIFEST_SHA,
    source: release.source.commit,
    version: release.version,
    npmTag,
    packages,
    github: live,
    priorGithubLatest: prior,
    state: stableDefault
      ? "completed-stable-default"
      : isPrerelease(release.version)
        ? "completed-prerelease"
        : "completed-pilot-publication",
    observedAt: new Date().toISOString(),
  });
}
/** Caller admits owner decisions, immutable targets and fresh security before this seam. */
export function applyAvailability(
  {
    journal,
    release,
    target,
    expected,
    planOptions,
    recovery,
    githubSnapshot,
    env = process.env,
  },
  operations,
) {
  const {
    assertCurrent,
    readNpmTags,
    writeNpmLatest,
    readGithubState,
    writeGithubLatest,
  } = operations;
  const npmOnly = planOptions.npmOnly;
  if (npmOnly)
    assert.equal(
      githubSnapshot.latest?.tag_name ?? null,
      expected.githubLatest,
      "GitHub latest changed before npm-only restoration",
    );
  const plan = promotionPlan(
    release,
    readNpmTags(),
    expected,
    target,
    recovery,
    planOptions,
  );
  const guard = npmOnly
    ? {
        availability: "npm-only",
        targetVersion: target,
        githubState: githubSnapshot,
      }
    : undefined;
  const verifyCompletion = () => {
    const npm = readNpmTags();
    const github = readGithubState();
    if (!npmOnly) return verifyCompletedLabels(target, npm, github.latest);
    assert.equal(npm.latest, target, "npm latest changed before completion");
    return { npm, github: verifyNpmOnlyGithubState(githubSnapshot, github) };
  };
  if (npmOnly) verifyNpmOnlyGithubState(githubSnapshot, readGithubState());
  const githubPrior = npmOnly
    ? expected.githubLatest
    : verifyGithubPromotionState(
        readGithubState().latest?.tag_name ?? null,
        expected,
        target,
        recovery,
      );
  if (!(recovery?.observed.npmLatest === target))
    journalEffect(
      journal,
      release,
      "npm-latest",
      () => {
        assertCurrent();
        promotionPlan(
          release,
          readNpmTags(),
          expected,
          target,
          null,
          planOptions,
        );
        if (npmOnly)
          verifyNpmOnlyGithubState(githubSnapshot, readGithubState());
        writeNpmLatest(target);
        const observed = readNpmTags();
        assert.equal(observed.latest, target);
        if (npmOnly)
          verifyNpmOnlyGithubState(githubSnapshot, readGithubState());
        return observed;
      },
      { env, before: plan.before, guard },
    );
  if (!npmOnly && !(recovery?.observed.githubLatest === `v${target}`))
    journalEffect(
      journal,
      release,
      "github-latest",
      () => {
        assertCurrent();
        assert.equal(
          readNpmTags().latest,
          target,
          "Another promotion intervened",
        );
        verifyGithubPromotionState(
          readGithubState().latest?.tag_name ?? null,
          expected,
          target,
          recovery,
        );
        writeGithubLatest(target);
        const latest = readGithubState().latest;
        assert.equal(latest.tag_name, `v${target}`);
        assert.equal(latest.immutable, true);
        return { id: latest.id, tag: latest.tag_name };
      },
      { env, before: githubPrior },
    );
  if (!readFileSync(journal, "utf8").trim())
    journalEffect(journal, release, "completion-readback", verifyCompletion, {
      env,
      guard,
    });
  return { plan, completed: verifyCompletion() };
}

export function runReleaseEffect(phase, directory, scratch, env = process.env) {
  assert.ok(
    ["stage", "archive"].includes(phase),
    "Promotion requires the service-specific entry point",
  );
  mkdirSync(scratch, { recursive: true });
  try {
    ({ stage, archive })[phase](directory, scratch, env);
  } catch (error) {
    const journal = join(
      directory,
      effectJournal(phase, {
        run: env.GITHUB_RUN_ID,
        attempt: env.GITHUB_RUN_ATTEMPT,
      }),
    );
    if (!existsSync(journal) || !regularBytes(journal).length)
      recordNoRequest(directory, phase, env);
    throw error;
  } finally {
    sealBundle(directory, env.MANIFEST_SHA);
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 5);
  runReleaseEffect(...process.argv.slice(2));
}
