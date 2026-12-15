// SPDX-License-Identifier: AGPL-3.0-only
/** Signed history retains public qualification independently of writer settlements. */
import { repository as releaseRepository } from "./release-identity.js";
import assert from "node:assert/strict";
import { verifyStableAssets } from "./release-asset-identity.js";
import { releaseCommit } from "./release-promotion-evidence.js";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  readJson,
  regularBytes,
  save,
  sha256,
  verifyManifest,
  verifyRun,
  effectJournal,
  lanes,
} from "./release-contract.js";
import { verifyQualifiedTarget } from "./qualified-release-contract.js";
import { verifyRegistryBinding } from "./registry-binding.js";
import { projectRegistryAttempt } from "./registry-proof.js";
import { verifyLane, verifySecurity } from "./release-evidence.js";
import {
  api,
  artifactUnavailable,
  provider,
  producingAttempt,
  download,
  signedTag,
  gh,
  readHistoryRecord,
  readHistoryTarget,
} from "./release-provider.js";
import {
  observeStagePredecessor,
  selectedStageCheckpoint,
} from "./stage-predecessor.js";

/** Refresh native identities and compare original provider bytes with archived public evidence. */
export function collectQualifiedTarget(
  directory,
  scratch,
  { checkpoint, archiveObserver, retainedArchiveProvider } = {},
) {
  try {
    return collectOriginalQualifiedTarget(
      directory,
      scratch,
      checkpoint,
      archiveObserver,
      retainedArchiveProvider,
    );
  } catch (error) {
    if (!checkpoint || !artifactUnavailable(error)) throw error;
    const release = verifyManifest(
        readJson(join(directory, "release-manifest.json")),
        { historical: true },
      ),
      live = api(`releases/tags/v${release.version}`);
    assert.equal(live.immutable, true);
    assert.equal(live.draft, false);
    const tag = signedTag(release);
    gh([
      "release",
      "verify",
      `v${release.version}`,
      "--repo",
      releaseRepository,
      "--format",
      "json",
    ]);
    const manifestSha256 = sha256(
      regularBytes(join(directory, "release-manifest.json")),
    );
    const history = readHistoryRecord(checkpoint),
      record = readHistoryTarget(history, {
        version: release.version,
        manifestSha256,
        releaseId: live.id,
      });
    const checked = verifyQualifiedTarget(record, {
      version: release.version,
      manifestSha256,
      releaseId: live.id,
    });
    compareSignedTarget(record, checked, directory, live, tag);
    if (archiveObserver) {
      const retained = checked.providers.find(
        (item) => item.phase === "archive-observer",
      );
      assert.deepEqual(
        retained?.archiveObservation,
        archiveObserver.archiveObservation,
        "Signed checkpoint lacks the selected archive observation",
      );
      assert.deepEqual(retained.writerReceipt, archiveObserver.writerReceipt);
    }
    return { record, signatureDueBy: null };
  }
}
/** Reopen the exact acknowledged ID, never a later same-name recovery.
 * Earlier multi-package targets predate these authenticated upload bindings.
 */
export function reopenRegistryArtifact(
  observed,
  context,
  release,
  jobName,
  role,
  scratch,
  { read = api, observe = provider, bytes, cache = new Map() } = {},
) {
  cache.set(observed.run.run_attempt, observed);
  const attempt = producingAttempt(observed, jobName, observe, cache);
  const name = role + "-" + attempt;
  const args = [context.registry.run, attempt, name, scratch];
  // The registry binding predates the paired native origin contract. Preserve
  // it whenever the authenticated registry context recorded acknowledgements.
  const boundRun = context.artifacts.some(
    (item) => item.run === observed.run.id && Object.hasOwn(item, "binding"),
  );
  if (release.schemaVersion < 7 && !boundRun) return download(...args);
  const originals = context.artifacts.filter(
    (item) => item.run === observed.run.id && item.binding?.role === role,
  );
  assert.equal(
    originals.length,
    1,
    "Missing or duplicate original registry binding",
  );
  const [original] = originals;
  const previous = cache.get(attempt);
  const job = previous.jobs.jobs.find((entry) => entry.name === jobName);
  const selected = observed.jobs.jobs.filter((entry) => entry.name === jobName);
  assert.equal(selected.length, 1);
  verifyRegistryBinding(original, job, previous.run, selected[0]);
  const metadata = read("actions/artifacts/" + original.id);
  assert.equal(metadata.id, original.id);
  assert.equal(metadata.name, original.name);
  assert.equal(metadata.size_in_bytes, original.binding.size);
  assert.equal(metadata.digest, original.digest);
  assert.equal(
    metadata.workflow_run.repository_id,
    original.binding.repositoryId,
  );
  assert.equal(
    metadata.workflow_run.head_repository_id,
    original.binding.headRepositoryId,
  );
  const acquired = download(...args, {
    observed: previous,
    listedArtifacts: [metadata],
    api: read,
    bytes,
  });
  const identity = { ...acquired.identity, binding: original.binding };
  assert.deepEqual(
    identity,
    original,
    "Registry artifact differs from original binding",
  );
  return { ...acquired, identity };
}

/** Only an authenticated recovery entry can replace an unavailable publication
 * inventory. A live contradiction must never select the retained fallback. */
export function archiveProviderForTarget(origin, retained, observe = provider) {
  let selected;
  try {
    selected = observe(origin.run, origin.attempt);
  } catch (error) {
    if (!retained || !artifactUnavailable(error)) throw error;
    selected = retained;
  }
  assert.equal(selected.run.id, Number(origin.run));
  assert.equal(selected.run.run_attempt, Number(origin.attempt));
  if (origin.controller !== undefined || retained)
    assert.equal(selected.run.head_sha, origin.controller);
  assert.equal(selected.run.repository.full_name, releaseRepository);
  assert.equal(selected.run.path, ".github/workflows/github-release.yml");
  return selected;
}

function collectOriginalQualifiedTarget(
  directory,
  scratch,
  checkpoint,
  archiveObserver,
  retainedArchiveProvider,
) {
  const release = verifyManifest(
      readJson(join(directory, "release-manifest.json")),
      { historical: true },
    ),
    context = readJson(join(directory, "context.json"));
  const liveRelease = api(`releases/tags/v${release.version}`),
    tag = signedTag(release);
  assert.equal(liveRelease.immutable, true);
  assert.equal(liveRelease.draft, false);
  gh([
    "release",
    "verify",
    `v${release.version}`,
    "--repo",
    releaseRepository,
    "--format",
    "json",
  ]);
  gh([
    "release",
    "verify-asset",
    `v${release.version}`,
    join(directory, "release-manifest.json"),
    "--repo",
    releaseRepository,
    "--format",
    "json",
  ]);
  const observed = provider(context.registry.run, context.registry.attempt);
  verifyRun(observed, "registry", context.registry.controller, release.matrix);
  const artifacts = [];
  const cache = new Map();
  const observedGitObjects = new Set();
  for (const lane of lanes(release.matrix)) {
    const acquired = reopenRegistryArtifact(
      observed,
      context,
      release,
      `registry (${lane.os}, ${lane.node})`,
      `registry-${lane.os}-${lane.node}`,
      scratch,
      { cache },
    );
    verifyLane(acquired.directory, release, lane, "public registry", {
      historical: true,
      observedGitObjects,
    });
    const archived = join(directory, `public-${lane.os}-${lane.node}`);
    for (const name of readdirSync(archived).filter((name) =>
      name.endsWith(".json"),
    ))
      assert.deepEqual(
        regularBytes(join(archived, name)),
        regularBytes(join(acquired.directory, name)),
        "Archived public evidence differs from original provider artifact",
      );
    artifacts.push(acquired.identity);
  }
  const security = reopenRegistryArtifact(
    observed,
    context,
    release,
    "security",
    "public-security",
    scratch,
    { cache },
  );
  assert.deepEqual(
    regularBytes(join(directory, "public-security.json")),
    regularBytes(join(security.directory, "security.json")),
  );
  artifacts.push(security.identity);
  const providers = [
    { phase: "registry", origin: context.registry, provider: observed },
  ];
  const stageCheckpoint = selectedStageCheckpoint(directory, {});
  const stageHistory = stageCheckpoint
    ? readHistoryRecord(stageCheckpoint)
    : null;
  const reviewSha256 = sha256(
    regularBytes(join(directory, "release-review.json")),
  );
  const manifestSha256 = sha256(
    regularBytes(join(directory, "release-manifest.json")),
  );
  if (release.schemaVersion >= 7) {
    for (let n = 1; n < observed.run.run_attempt; n++) {
      const prior = cache.get(n) ?? provider(observed.run.id, n);
      assert.equal(prior.run.head_sha, observed.run.head_sha);
      assert.equal(prior.run.path, observed.run.path);
      assert.equal(prior.run.repository.id, observed.run.repository.id);
      assert.deepEqual(
        context.registryHistory?.[n - 1],
        projectRegistryAttempt(observed.run, n, prior.jobs, artifacts),
        "Earlier registry attempt differs from the original collection",
      );
    }
  }
  for (const attempt of new Set(artifacts.map((artifact) => artifact.attempt)))
    if (attempt !== Number(context.registry.attempt))
      providers.push({
        phase: "registry-attempt",
        provider: cache.get(attempt),
      });
  for (const [phase, origin] of [
    ["qualification", context.qualification],
    ["stage", context.nativeStage],
    ["stage", context.stage],
    ["archive", context.archive],
  ]) {
    if (!origin) continue;
    providers.push({
      phase,
      origin,
      provider:
        phase === "stage" && stageHistory
          ? observeStagePredecessor(
              {
                run: origin.run,
                attempt: origin.attempt,
                controller: origin.controller,
                manifestSha256,
                reviewSha256,
              },
              stageHistory,
            )
          : phase === "archive"
            ? archiveProviderForTarget(origin, retainedArchiveProvider)
            : provider(origin.run, origin.attempt),
    });
  }
  // An availability operation may still have the original publication
  // bundle. Recover the whole signed target, including the later settlement.
  const archive = providers.find((item) => item.phase === "archive")?.provider;
  if (
    !archiveObserver &&
    checkpoint &&
    archive &&
    archive.run.conclusion !== "success"
  ) {
    const expected = {
      version: release.version,
      manifestSha256,
      releaseId: liveRelease.id,
    };
    const retained = readHistoryTarget(readHistoryRecord(checkpoint), expected);
    const prior = verifyQualifiedTarget(retained, expected);
    compareSignedTarget(retained, prior, directory, liveRelease, tag);
    const observer = prior.providers.find(
      (item) => item.phase === "archive-observer",
    );
    assert.ok(
      observer,
      "Signed target lacks the original successful observation",
    );
    const publication = prior.providers.find(
      (entry) => entry.phase === "archive",
    ).provider;
    assert.equal(publication.run.conclusion, archive.run.conclusion);
    assert.deepEqual(
      publication.jobs,
      archive.jobs,
      "Original archive job inventory changed",
    );
    // Revalidate the live inventories against the signed evidence without
    // rewriting the previously authenticated target or losing its receipts.
    verifyQualifiedTarget(
      {
        ...retained,
        qualification: {
          ...retained.qualification,
          providers: [...providers, observer],
          artifacts,
        },
      },
      expected,
    );
    return { record: retained, signatureDueBy: null };
  }
  if (archiveObserver) providers.push(archiveObserver);
  const record = captureQualifiedTarget(directory, {
    providers,
    release,
    tag,
    liveRelease,
    artifacts,
  });
  const expires = artifacts
    .map((artifact) => api(`actions/artifacts/${artifact.id}`).expires_at)
    .filter(Boolean)
    .sort();
  return { record, signatureDueBy: expires[0] ?? null };
}

function compareSignedTarget(record, checked, directory, live, tag) {
  verifyStableAssets(record.release.assets, live.assets);
  assert.equal(record.tag.reference.object.sha, tag.reference.object.sha);
  const context = readJson(join(directory, "context.json"));
  assert.deepEqual(checked.context.registry, context.registry);
  if (context.archive) {
    assert.deepEqual(checked.context.archive, context.archive);
    if (checked.providers.some((entry) => entry.phase === "archive-observer")) {
      const journal = effectJournal("archive", context.archive);
      assert.deepEqual(
        regularBytes(join(directory, journal)),
        checked.files.get(journal),
        "Original archive journal changed",
      );
    }
  }
  for (const [name, bytes] of checked.files)
    if (
      name.startsWith("public-") ||
      ([
        "release-review.json",
        "release-acceptance.json",
        "archive-assets-intent.json",
      ].includes(name) &&
        existsSync(join(directory, name)))
    )
      assert.deepEqual(regularBytes(join(directory, name)), bytes);
}

/** Capture exact evidence bytes only after original native providers and immutable custody pass. */
export function captureQualifiedTarget(
  directory,
  { providers, release, tag, liveRelease, artifacts },
) {
  const manifest = regularBytes(join(directory, "release-manifest.json")),
    context = readJson(join(directory, "context.json"));
  assert.deepEqual(
    verifyManifest(JSON.parse(manifest), { historical: true }),
    release,
  );
  assert.equal(liveRelease.immutable, true);
  assert.equal(liveRelease.draft, false);
  assert.equal(liveRelease.tag_name, `v${release.version}`);
  assert.equal(tag.annotation.object.sha, releaseCommit(release));
  const observer = providers.find(
    (entry) => entry.phase === "archive-observer",
  );
  const writer = observer?.archiveObservation.receipt.writer;
  const verification =
    writer && `archive-verification-${writer.run}-${writer.attempt}.json`;
  // The original publication may have stopped immediately after writing
  // verification. Its release ID cannot be reconstructed from a later writer.
  const publicationVerification =
    context.archive &&
    `archive-verification-${context.archive.run}-${context.archive.attempt}.json`;
  const marker =
    observer?.recoveryWriter &&
    `no-effect-archive-${writer.run}-${writer.attempt}.json`;
  const files = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => ({
      path: join(entry.parentPath, entry.name),
      name: join(entry.parentPath, entry.name)
        .slice(directory.length + 1)
        .replaceAll("\\", "/"),
    }))
    .filter(
      ({ name }) =>
        name === verification ||
        name === publicationVerification ||
        name === marker ||
        (name.startsWith("public-") && name.endsWith(".json")) ||
        /^(?:context|release-manifest|build-manifest|build-qualification|build-package-lock|release-review|release-acceptance|signed-tag|recovery-records|recovery-observations|stage-outcome|native-stage-outcome|registry-reconciliation|archive-outcome|archive-assets-intent|public-security|qualification-provider)\.json$/u.test(
          name,
        ) ||
        /^(?:stage|archive|promote(?:-npm|-github)?)-[1-9]\d*-[1-9]\d*\.jsonl(?:\.[a-f0-9]{64}\.ack\.json)?$/u.test(
          name,
        ),
    )
    .map(({ path, name }) => {
      const bytes = regularBytes(path);
      return {
        name,
        sha256: sha256(bytes),
        size: bytes.length,
        bytes: bytes.toString("base64"),
      };
    });
  const record = {
    schemaVersion: 1,
    version: release.version,
    source: release.source.commit,
    manifestSha256: sha256(manifest),
    manifest: manifest.toString("base64"),
    tag,
    release: {
      id: liveRelease.id,
      tag_name: liveRelease.tag_name,
      immutable: true,
      assets: liveRelease.assets.map(({ id, name, digest, size }) => ({
        id,
        name,
        digest,
        size,
      })),
    },
    qualification: {
      origin: context.registry,
      providers,
      artifacts:
        artifacts ??
        context.artifacts.filter(
          (value) => value.run === Number(context.registry.run),
        ),
      files,
    },
  };
  verifyQualifiedTarget(record, {
    version: release.version,
    manifestSha256: sha256(manifest),
    releaseId: liveRelease.id,
  });
  return record;
}

export function materializeQualifiedTarget(record, expected, directory) {
  const verified = verifyQualifiedTarget(record, expected);
  const observedGitObjects = new Set();
  for (const [name, bytes] of verified.files) {
    const path = join(directory, name);
    mkdirSync(dirname(path), { recursive: true });
    save(path, bytes);
  }
  for (const lane of lanes(verified.release.matrix))
    verifyLane(
      join(directory, `public-${lane.os}-${lane.node}`),
      verified.release,
      lane,
      "public registry",
      { historical: true, observedGitObjects },
    );
  const security = record.qualification.artifacts.find((artifact) =>
    artifact.name.startsWith("public-security-"),
  );
  assert.ok(security);
  verifySecurity(
    readJson(join(directory, "public-security.json")),
    verified.release,
    expected.manifestSha256,
    verified.context.registry.run,
    String(security.attempt),
    { historical: true },
  );
  return verified;
}
