// SPDX-License-Identifier: AGPL-3.0-only
/** Independent archive completion. A readback cannot issue a publication or classification. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  api,
  optionalApi,
  provider,
  download,
  producingAttempt,
  effectAttempt,
  signedTag,
  gh,
  artifactUnavailable,
  readHistoryRecord,
  verifyArchiveObservation,
} from "./release-provider.js";
import {
  archiveJobNames,
  effectJournal,
  releasePackages,
  readJson,
  regularBytes,
  verifyDecision,
  registryDecisionSubject,
  sha256,
  repository,
  isPrerelease,
  releaseNpmTag,
  npmViewObject,
  save,
} from "./release-contract.js";
import { originalReviewController } from "./release-controller.js";
import { verifyPublicAcceptance } from "./registry-proof.js";
import { requestedIntents } from "./release-records.js";
import { verifyWriterArtifactReceipt } from "./writer-artifact-receipt.js";
import { verifyDraftAssets } from "./release-assets.js";
import { verifyStableAssets } from "./release-asset-identity.js";
import { verifyBundle } from "./release-evidence.js";
import { isolatedNpmEnvironment } from "./release-inventory.js";
import { npmCommand } from "./qualification-process.js";
import { observeArchiveCompletion } from "./archive-observation.js";

const sha = /^[a-f0-9]{64}$/u;

/** The original full effect survives the admission upload. Compare the writer's
 * consumed receipt, decisions, original journal and verified immutable subjects
 * before constructing read capabilities for the newly selected observation. */
export function archiveSubject(directory, writer, admitAttempt, expected = {}) {
  const read = (name) => readJson(join(directory, name));
  const bytes = (name) => regularBytes(join(directory, name));
  const proof = read(
    `archive-verification-${writer.run}-${writer.attempt}.json`,
  );
  assert.equal(proof.schemaVersion, 1);
  const { admission } = proof;
  assert.ok(
    Number.isSafeInteger(admission.artifactId) && admission.artifactId > 0,
  );
  assert.match(admission.digest, /^sha256:[a-f0-9]{64}$/u);
  const admitted = read("writer-admission.json");
  assert.equal(admission.receiptSha256, sha256(bytes("writer-admission.json")));
  assert.equal(admitted.schemaVersion, 1);
  assert.equal(admitted.phase, "archive");
  assert.equal(admitted.state, "admitted-read-only");
  assert.deepEqual(admitted.origin, {
    run: writer.run,
    attempt: String(admitAttempt),
  });
  assert.equal(admitted.controller, writer.controller);
  const { manifestSha256, reviewSha256, acceptanceSha256 } = admitted.scope;
  for (const [key, value] of Object.entries(expected))
    assert.equal(
      { manifestSha256, reviewSha256, acceptanceSha256, ...admission }[key],
      value,
      "Archive admission changed",
    );
  const release = verifyBundle(directory, manifestSha256);
  assert.deepEqual(release, admitted.release);
  const context = read("context.json");
  assert.deepEqual(context.registry, admitted.context.registry);
  // Bind the owner decision to the original qualification and stage controller.
  // An observer rerun has its own controller, unrelated to the reviewed one.
  let reviewSubject;
  if (release.schemaVersion >= 7) {
    for (const key of ["qualification", "stage", "artifacts", "packageOrigins"])
      assert.deepEqual(
        context[key],
        admitted.context[key],
        "Archive admission changed " + key,
      );
    assert.equal(context.continuationReviewSha256, undefined);
    reviewSubject = {
      qualification: context.qualification,
      controller: originalReviewController(directory, "archive", context, {
        REVIEW_SHA: reviewSha256,
      }),
      observed: read("qualification-provider.json"),
    };
  }
  const review = verifyDecision(
    bytes("release-review.json"),
    reviewSha256,
    release,
    manifestSha256,
    "review",
    reviewSubject,
  );
  const registry = registryDecisionSubject(directory, release, context);
  const accepted = verifyDecision(
    bytes("release-acceptance.json"),
    acceptanceSha256,
    release,
    manifestSha256,
    "pilot",
    registry,
  );
  assert.equal(accepted.registryRun, context.registry.run);
  assert.equal(accepted.registryAttempt, context.registry.attempt);
  assert.equal(accepted.reviewSha256, reviewSha256);
  verifyPublicAcceptance(release, context, accepted, bytes, registry?.observed);
  const decision = context.continuationReviewSha256
    ? verifyDecision(
        bytes("continuation-review.json"),
        context.continuationReviewSha256,
        release,
        manifestSha256,
        "review",
      )
    : review;
  if (decision !== review)
    assert.equal(decision.continuesReviewSha256, reviewSha256);
  const npmTag = releaseNpmTag(decision);
  const stableDefault = !isPrerelease(release.version) && npmTag === "latest";
  const {
    release: original,
    assets,
    manifestSha256: archivedManifest,
  } = read("archive-outcome.json");
  assert.equal(archivedManifest, manifestSha256);
  assert.equal(original.tag_name, "v" + release.version);
  assert.equal(original.immutable, true);
  assert.equal(original.draft, false);
  assert.ok(Number.isSafeInteger(original.id) && original.id > 0);
  assert.equal(proof.releaseId, original.id);
  const intent = read("archive-assets-intent.json");
  assert.equal(intent.manifestSha256, manifestSha256);
  assert.deepEqual(intent.assets, assets);
  verifyDraftAssets(assets, original.assets);
  assert.deepEqual(
    proof.assets.map((a) => a.name).sort(),
    assets.map((a) => a.name).sort(),
  );
  for (const asset of proof.assets) assert.match(asset.nativeOutputSha256, sha);
  for (const [name, digest] of [
    ["release-manifest.json", manifestSha256],
    ["release-review.json", reviewSha256],
    ["release-acceptance.json", acceptanceSha256],
    ...releasePackages(release).map(({ archive }) => [
      archive.filename,
      archive.sha256,
    ]),
  ])
    assert.equal(
      assets.find((a) => a.name === name)?.sha256,
      digest,
      "Archive subject differs",
    );
  const publication = context.archive;
  const build = read("build-attestation-verification.json");
  assert.equal(build.schemaVersion, 1);
  assert.equal(build.controller, publication.controller);
  const files = releasePackages(release).map((pkg) => pkg.archive.filename);
  assert.deepEqual(
    build.subjects.map((item) => item.file).sort(),
    [...files, "release-manifest.json"].sort(),
    "Incomplete native verification",
  );
  for (const item of build.subjects)
    assert.ok(
      Array.isArray(item.verification) && item.verification.length,
      "Incomplete native verification",
    );
  assert.ok(
    original.assets.every(
      (item) => Number.isSafeInteger(item.id) && item.id > 0,
    ),
  );
  assert.equal(
    new Set(original.assets.map((item) => item.id)).size,
    assets.length,
  );
  const journal = bytes(effectJournal("archive", publication));
  const journalSha256 = sha256(journal);
  const records = journal
    .toString("utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const requests = requestedIntents(records);
  for (const request of requests) {
    for (const [key, value] of Object.entries({
      ...publication,
      manifestSha256,
      package: release.package,
      version: release.version,
      source: release.source.commit,
      integrity: release.archive.integrity,
    }))
      assert.equal(request[key], value);
  }
  const recovery = admitted.recovery?.archive;
  if (recovery) {
    assert.equal(recovery.record.disposition, "complete-read-only");
    assert.equal(recovery.record.journalSha256, journalSha256);
    assert.equal(
      recovery.record.assetsIntentSha256,
      sha256(bytes("archive-assets-intent.json")),
    );
    assert.equal(recovery.observed.immutableRelease, original.id);
    assert.equal(String(recovery.record.run), publication.run);
    assert.equal(String(recovery.record.attempt), publication.attempt);
    assert.deepEqual(recovery.observed.attestations, proof.assets);
    assert.equal(
      read(`no-effect-archive-${writer.run}-${writer.attempt}.json`).state,
      "no-request",
    );
  } else {
    assert.deepEqual(publication, {
      run: writer.run,
      attempt: writer.attempt,
      controller: writer.controller,
    });
    assert.deepEqual(
      assets.map((asset) => asset.name).sort(),
      [
        ...files,
        "release-manifest.json",
        "release-review.json",
        "release-acceptance.json",
        "source.tar.gz",
        "THIRD-PARTY-NOTICES.md",
        "release-evidence.zip",
        "release-assets.json",
      ].sort(),
      "Incomplete immutable archive roster",
    );
    assert.equal(
      records.length,
      requests.length * 2,
      "Unresolved archival request",
    );
    for (const [i, request] of requests.entries()) {
      const outcome = records[i * 2 + 1];
      assert.equal(outcome.state, "completed", "Unresolved archival request");
      if (request.operation === "archive") {
        assert.equal(outcome.result.id, original.id);
        assert.equal(outcome.result.immutable, true);
        assert.deepEqual(outcome.result.assets, assets);
      } else if (request.operation === "github-classification") {
        assert.deepEqual(outcome.result, {
          releaseId: original.id,
          prerelease: false,
          latest: true,
        });
        assert.deepEqual(
          request.before,
          decision.priorAvailability.githubLatest,
        );
      } else {
        assert.equal(request.operation, "upload:" + outcome.result.asset);
        assert.equal(
          assets.find((a) => a.name === outcome.result.asset)?.sha256,
          outcome.result.sha256,
        );
      }
    }
    const operations = requests.map((r) => r.operation);
    assert.equal(new Set(operations).size, operations.length);
    assert.deepEqual(
      operations.filter((op) => !op.startsWith("upload:")),
      stableDefault ? ["archive", "github-classification"] : ["archive"],
    );
  }
  const completed = read("completion.json");
  assert.equal(completed.schemaVersion, 2);
  assert.equal(completed.version, release.version);
  assert.equal(completed.source, release.source.commit);
  assert.equal(completed.npmTag, npmTag);
  assert.equal(
    completed.state,
    stableDefault
      ? "completed-stable-default"
      : isPrerelease(release.version)
        ? "completed-prerelease"
        : "completed-pilot-publication",
  );
  assert.equal(completed.manifestSha256, manifestSha256);
  assert.equal(completed.github.id, original.id);
  assert.equal(completed.github.tag_name, original.tag_name);
  assert.equal(completed.github.prerelease, !stableDefault);
  assert.equal(completed.github.immutable, true);
  assert.equal(completed.github.draft, false);
  assert.deepEqual(
    completed.priorGithubLatest,
    decision.priorAvailability.githubLatest,
  );
  verifyStableAssets(original.assets, completed.github.assets);
  const subjects = releasePackages(release);
  assert.equal(completed.packages.length, subjects.length);
  const packages = subjects.map(({ package: name, archive }) => {
    const pkg = completed.packages.find((p) => p.package === name);
    assert.equal(pkg.integrity, archive.integrity);
    assert.equal(pkg.tags[npmTag], release.version);
    return {
      package: name,
      integrity: archive.integrity,
      priorLatest: decision.priorAvailability.npmLatest[name],
    };
  });
  const tagSha = read("signed-tag.json").reference.object.sha;
  assert.match(tagSha, /^[a-f0-9]{40}$/u);
  return {
    schemaVersion: 1,
    version: release.version,
    manifestSha256,
    reviewSha256,
    acceptanceSha256,
    admission,
    publication,
    journalSha256,
    tagSha,
    releaseId: original.id,
    tagSubject: {
      schemaVersion: release.schemaVersion,
      version: release.version,
      source: release.source,
      ...(release.promotion ? { promotion: release.promotion } : {}),
    },
    verificationSha256: sha256(
      bytes(`archive-verification-${writer.run}-${writer.attempt}.json`),
    ),
    npmTag,
    packages,
    stableDefault,
    priorGithubLatest: decision.priorAvailability.githubLatest,
    assets: original.assets.map(({ id, name, size, digest }) => ({
      id,
      name,
      size,
      digest,
    })),
  };
}

function nativeReads(subject, scratch) {
  const registry = isolatedNpmEnvironment(scratch);
  const timeout = (deadline) => {
    const remaining = Math.floor(deadline - performance.now());
    if (remaining <= 0)
      throw Object.assign(new Error("Observation deadline exceeded"), {
        code: "ETIMEDOUT",
      });
    return remaining;
  };
  return {
    verifyNative(deadline) {
      const tag = signedTag(subject.tagSubject, { deadline });
      assert.equal(tag.reference.object.sha, subject.tagSha);
      gh(
        [
          "release",
          "verify",
          "v" + subject.version,
          "--repo",
          repository,
          "--format",
          "json",
        ],
        { timeout: timeout(deadline) },
      );
    },
    readTag: (deadline) =>
      api("git/ref/tags/v" + subject.version, [], { deadline }).object.sha,
    readRelease: (deadline) =>
      api("releases/tags/v" + subject.version, [], { deadline }),
    readLatest: (deadline) => optionalApi("releases/latest", { deadline }),
    readPackageTags: (pkg, deadline) =>
      npmViewObject(
        npmCommand(
          [
            "view",
            pkg,
            "dist-tags",
            "--json",
            "--registry=https://registry.npmjs.org/",
          ],
          {
            env: registry,
            timeout: timeout(deadline),
            logFailureOutput: false,
          },
        ),
      ),
  };
}

/** Reacquire the original writer, including a retained writer on a partial rerun.
 * Explicit observation uses the same successful writer contract. A failed
 * writer can only enter owner-authorized recovery via the existing journal. */
export function acquireArchiveObservation(
  environment,
  scratch,
  { observe = provider, acquire = download, history = readHistoryRecord } = {},
) {
  const explicit =
    environment.GITHUB_WORKFLOW_REF ===
    repository +
      "/.github/workflows/verify-archive-completion.yml@refs/heads/main";
  const runId = explicit ? environment.ARCHIVE_RUN : environment.GITHUB_RUN_ID;
  const attempt = explicit
    ? environment.ARCHIVE_ATTEMPT
    : environment.GITHUB_RUN_ATTEMPT;
  for (const value of [runId, attempt]) assert.match(value, /^[1-9]\d{0,15}$/u);
  const old =
    explicit && environment.ARCHIVE_HISTORY_JSON
      ? history(JSON.parse(environment.ARCHIVE_HISTORY_JSON))
      : null;
  const prior = (n) =>
    old?.entries.find(
      (row) =>
        row.phase === "archive" &&
        String(row.run) === runId &&
        String(row.attempt) === String(n),
    );
  const attempts = new Map();
  const readAttempt = (run, n) => {
    assert.equal(String(run), runId);
    if (!attempts.has(Number(n))) {
      let value;
      try {
        value = observe(run, n);
      } catch (error) {
        if (!artifactUnavailable(error) || !prior(n)?.provider) throw error;
        value = prior(n).provider;
      }
      const { run: origin, jobs } = value;
      assert.equal(origin.id, Number(runId));
      assert.equal(origin.run_attempt, Number(n));
      assert.equal(origin.repository.full_name, repository);
      assert.equal(
        origin.repository.id,
        Number(environment.GITHUB_REPOSITORY_ID),
      );
      assert.equal(origin.head_repository.id, origin.repository.id);
      assert.equal(origin.head_repository.full_name, repository);
      assert.equal(origin.head_branch, "main");
      assert.equal(origin.event, "workflow_dispatch");
      assert.equal(origin.path, ".github/workflows/github-release.yml");
      assert.equal(jobs.total_count, jobs.jobs.length);
      assert.deepEqual(
        jobs.jobs.map((job) => job.name).sort(),
        archiveJobNames(origin).sort(),
      );
      assert.equal(
        new Set(jobs.jobs.map((job) => job.id)).size,
        jobs.jobs.length,
      );
      if (!explicit) assert.equal(origin.head_sha, environment.GITHUB_SHA);
      if (explicit || Number(n) !== Number(attempt))
        assert.equal(origin.status, "completed");
      attempts.set(Number(n), value);
    }
    return attempts.get(Number(n));
  };
  const selected = readAttempt(runId, attempt);
  const latest = selected.jobs.jobs.find((job) => job.name === "archive");
  assert.equal(
    latest.conclusion,
    "success",
    "Failed archival writer requires owner reconciliation",
  );
  const original = effectAttempt(selected, "archive", readAttempt);
  const observed = readAttempt(runId, original);
  const writerJob = observed.jobs.jobs.find((job) => job.name === "archive");
  const admitAttempt = producingAttempt(observed, "admit", readAttempt);
  const effectSteps = writerJob.steps.filter(
    (step) => step.name === "Apply admitted release effect",
  );
  assert.equal(effectSteps.length, 1);
  assert.equal(effectSteps[0].status, "completed");
  assert.equal(effectSteps[0].conclusion, "success");
  assert.equal(writerJob.status, "completed");
  assert.equal(writerJob.conclusion, "success");
  const origin = {
    run: runId,
    attempt: String(original),
    controller: observed.run.head_sha,
    jobId: writerJob.id,
  };
  const name = "effect-archive-" + original;
  const retained = prior(original);
  let result;
  try {
    result = acquire(runId, original, name, scratch, {
      observed,
      activeArchive: !explicit && original === Number(attempt),
      writerReceipt: retained?.writerReceipt,
    });
  } catch (error) {
    if (!artifactUnavailable(error) || !retained?.writerReceipt) throw error;
    const record = prior(attempt)?.archiveObservation;
    assert.ok(
      record,
      "Unavailable archive proof requires signed history or owner reconciliation",
    );
    verifyArchiveObservation({ ...selected, phase: "archive" }, record);
    assert.deepEqual(record.receipt.writer, origin);
    assert.deepEqual(record.receipt.writerReceipt, retained.writerReceipt);
    verifyWriterArtifactReceipt(
      retained.writerReceipt.receipt,
      observed.run,
      writerJob,
      name,
    );
    assert.equal(retained.writerReceipt.jobId, writerJob.id);
    assert.equal(record.receipt.subject.schemaVersion, 1);
    if (retained.journal)
      assert.equal(
        sha256(Buffer.from(retained.journal, "base64")),
        record.receipt.subject.journalSha256,
      );
    return {
      writer: origin,
      writerReceipt: retained.writerReceipt,
      subject: record.receipt.subject,
    };
  }
  const { writerReceipt, directory } = result;
  assert.equal(writerReceipt?.jobId, writerJob.id);
  const receipt = verifyWriterArtifactReceipt(
    writerReceipt.receipt,
    observed.run,
    writerJob,
    name,
  );
  if (!explicit) {
    assert.equal(receipt.id, Number(environment.EFFECT_ARTIFACT_ID));
    assert.equal(
      receipt.digest,
      "sha256:" + environment.EFFECT_ARTIFACT_DIGEST.replace(/^sha256:/u, ""),
    );
  }
  const subject = archiveSubject(
    directory,
    origin,
    admitAttempt,
    explicit
      ? {}
      : {
          artifactId: Number(environment.ADMISSION_ARTIFACT_ID),
          digest:
            "sha256:" +
            environment.ADMISSION_ARTIFACT_DIGEST.replace(/^sha256:/u, ""),
          receiptSha256: environment.ADMISSION_RECEIPT_SHA,
          manifestSha256: environment.MANIFEST_SHA,
          reviewSha256: environment.REVIEW_SHA,
          acceptanceSha256: environment.ACCEPTANCE_SHA,
        },
  );
  return { writer: origin, writerReceipt, subject };
}

/** Emit a separate observation only, never modify the immutable effect. */
export function completeArchive(
  output,
  scratch,
  environment = process.env,
  readers = {},
) {
  assert.equal(environment.GITHUB_REPOSITORY, repository);
  assert.equal(environment.GITHUB_REF, "refs/heads/main");
  assert.equal(environment.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(environment.GITHUB_ACTOR.toLowerCase(), "maksymshostak");
  if (environment.GITHUB_TRIGGERING_ACTOR)
    assert.equal(
      environment.GITHUB_TRIGGERING_ACTOR.toLowerCase(),
      "maksymshostak",
    );
  assert.ok(
    ["github-release", "verify-archive-completion"].some(
      (file) =>
        environment.GITHUB_WORKFLOW_REF ===
        repository + "/.github/workflows/" + file + ".yml@refs/heads/main",
    ),
  );
  const observer = {
    run: environment.GITHUB_RUN_ID,
    attempt: environment.GITHUB_RUN_ATTEMPT,
    controller: environment.GITHUB_SHA,
    workflow: environment.GITHUB_WORKFLOW_REF,
  };
  mkdirSync(scratch, { recursive: true });
  mkdirSync(output, { recursive: true });
  const path = join(output, "archive-observation.json");
  let evidence;
  try {
    evidence = acquireArchiveObservation(environment, scratch, readers);
    const result = observeArchiveCompletion(
      evidence.subject,
      (readers.operations ?? nativeReads)(evidence.subject, scratch),
    );
    const receipt = {
      schemaVersion: 1,
      ...evidence,
      observer,
      ...result,
      observedAt: new Date().toISOString(),
    };
    save(path, receipt);
    return receipt;
  } catch (error) {
    save(path, {
      schemaVersion: 1,
      observer,
      ...evidence,
      state:
        error instanceof assert.AssertionError
          ? "contradiction"
          : "completion-unconfirmed",
      earliestUsefulRetryAt: error.retryAt ?? null,
      observedAt: new Date().toISOString(),
    });
    throw error;
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 4);
  const receipt = completeArchive(...process.argv.slice(2));
  console.log(
    JSON.stringify({
      state: receipt.state,
      writer: receipt.writer,
      observer: receipt.observer,
      releaseId: receipt.subject.releaseId,
    }),
  );
  if (receipt.state !== "completed") process.exitCode = 1;
}
