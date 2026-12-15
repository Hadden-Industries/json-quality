// SPDX-License-Identifier: AGPL-3.0-only
/** Recover expired operation inputs from immutable assets plus complete owner-signed history. */
import assert from "node:assert/strict";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  api,
  gh,
  signedTag,
  readHistoryRecord,
  readHistoryTarget,
} from "./release-provider.js";
import {
  archiveInventory,
  assertNativeExecutableModes,
  readJson,
  releaseArtifactBytes,
  verifyArchive,
  regularBytes,
  save,
  sha256,
  verifyManifest,
  releasePackages,
  repository,
  validVersion,
  effectJournal,
} from "./release-contract.js";
import { acquireArchiveEvidence } from "./release-assets.js";
import { nativeInventory, nativeSourceDigest } from "./release-distribution.js";
import { hasPairedOrigins } from "./release-identity.js";
import { verifyQualifiedTarget } from "./qualified-release-contract.js";
import { sealBundle } from "./release-records.js";
import { originalAvailabilityEffect } from "./release-availability-contract.js";

/** Reopen the runtime controls shipped with this build. The current controller
 * can have a newer cohort and must not supply any missing historical bytes.
 */
function archivedControls(inventory) {
  const members = new Map(inventory.files.map((file) => [file.path, file]));
  const schemas = Object.fromEntries(
    [
      "configuration.schema.json",
      "source-contract.schema.json",
      "contract-cohort.json",
    ].map((name) => {
      const { sha256, size } = members.get("schemas/" + name);
      return [name, { sha256, bytes: size }];
    }),
  );
  return {
    schemas,
    cohort: JSON.parse(inventory.contents.get("schemas/contract-cohort.json")),
    platforms: members.get("assets/native-packages.json").sha256,
  };
}

/** Reconcile the independent producer and runtime records with the streamed
 * package members, including files that are not loaded by the current host.
 */
function verifyArchivedComponent(release, record, native, controls) {
  const { files, contents } = native;
  const build = JSON.parse(contents.get("build-evidence.json"));
  const component = JSON.parse(contents.get("component.json"));
  const notices = JSON.parse(contents.get("notice-inventory.json"));
  const { platform } = record;
  assert.equal(build.schemaVersion, 1);
  assert.equal(build.platform, platform);
  assert.equal(component.platform, platform);
  // Build evidence is the only member omitted from its own digest map.
  const hashes = Object.fromEntries(
    files
      .filter(({ path }) => path !== "build-evidence.json")
      .map(({ path, sha256 }) => [path, sha256]),
  );
  assert.deepEqual(
    build.artifactFiles,
    hashes,
    "Archived native file inventory differs for " + platform,
  );
  // verifyManifest already requires the exact platform binary roster, sizes and
  // digests. The verified member census ties them to this tarball.
  assert.deepEqual(
    component.artifacts,
    record.artifacts,
    "Archived native binaries differ for " + platform,
  );
  assert.deepEqual(
    build.dependencies,
    record.components,
    "Archived native dependencies differ for " + platform,
  );
  assert.equal(notices.schemaVersion, 1);
  const noticeMessage = "Archived native notices differ for " + platform;
  assert.deepEqual(notices.originalFiles, record.notices, noticeMessage);
  const sizes = new Map(files.map((file) => [file.path, file.size]));
  for (const notice of notices.originalFiles)
    assert.equal(
      notice.bytes,
      sizes.get("notices/" + notice.path),
      noticeMessage,
    );

  // Both producer summaries can agree on a substituted claim. Derive
  // the identity from this archive's input map, never the live checkout.
  const digest = nativeSourceDigest(build.sourceInputs);
  const message = "Archived native source digest differs for " + platform;
  assert.equal(build.sourceInputsSha256, digest, message);
  assert.equal(component.sourceInputsSha256, digest, message);
  assert.equal(record.sourceInputsSha256, digest, message);
  // Historical embedded releases predate source-bound producer origins.
  if (hasPairedOrigins(release))
    assert.equal(record.origin.sourceInputsSha256, digest, message);
  const controlMessage = "Archived native controls differ for " + platform;
  assert.deepEqual(component.controlSchemas, controls.schemas, controlMessage);
  assert.deepEqual(component.cohort, controls.cohort, controlMessage);
  assert.equal(
    component.schemaVersion,
    controls.cohort.componentSchemaVersion,
    controlMessage,
  );
  assert.equal(
    component.nodeApiVersion,
    controls.cohort.nodeApiVersion,
    controlMessage,
  );
  assert.equal(
    component.configurationSchemaSha256,
    controls.schemas["configuration.schema.json"].sha256,
    controlMessage,
  );
  for (const [name, member] of Object.entries(controls.schemas))
    assert.equal(
      build.sourceInputs["schemas/" + name],
      member.sha256,
      controlMessage,
    );
  assert.equal(
    build.sourceInputs["assets/native-packages.json"],
    controls.platforms,
    controlMessage,
  );
  assert.equal(
    component.components.nodeApiVersion,
    component.nodeApiVersion,
    controlMessage,
  );
  return component.components;
}

/** Recompute the shipped inventory from the immutable npm archive. The
 * caller supplies a manifest authenticated by its signed checkpoint.
 */
export async function replayNativeArchive(directory, release) {
  if (release.schemaVersion < 5) return;
  verifyManifest(release, { historical: true });
  const path = join(directory, release.archive.filename);
  verifyArchive(releaseArtifactBytes(path), release.archive);
  const inventory = await archiveInventory(path);
  const { files, embeddedExecutableMode } = inventory;
  assertNativeExecutableModes([
    { path: "json-quality-native", mode: embeddedExecutableMode },
  ]);
  assert.deepEqual(
    files,
    release.archive.files,
    "Archived member census differs from authenticated native observations",
  );
  const controls = archivedControls(inventory);
  // The two builds select different archives from one shared dependency policy.
  const [first, second] = release.distribution.native.map((record) =>
    verifyArchivedComponent(
      release,
      record,
      nativeInventory(inventory, record.platform),
      controls,
    ),
  );
  assert.deepEqual(
    first,
    second,
    "Archived native component versions disagree",
  );
}

export async function recoverArchivedAdmission(directory, env) {
  // Reconstruction creates a new index. Never treat a previous admission,
  // partial recovery or original signed tree as its scratch directory.
  assert.equal(
    readdirSync(directory).length,
    0,
    "Expected an empty recovery directory",
  );
  assert.equal(sha256(Buffer.from(env.OPERATION_JSON)), env.OPERATION_SHA);
  const operation = JSON.parse(env.OPERATION_JSON);
  assert.equal(operation.owner, "maksymshostak");
  assert.equal(operation.phase, "availability");
  validVersion(operation.version);
  const live = api(`releases/tags/v${operation.version}`);
  assert.equal(live.id, operation.sourceReleaseId);
  assert.equal(live.immutable, true);
  assert.equal(live.draft, false);
  const record = retainedQualifiedTarget(operation.historyCheckpoint, {
    version: operation.version,
    manifestSha256: env.MANIFEST_SHA,
    releaseId: live.id,
  });
  const verified = verifyQualifiedTarget(record, {
    version: operation.version,
    manifestSha256: env.MANIFEST_SHA,
    releaseId: live.id,
  });
  gh([
    "release",
    "verify",
    `v${operation.version}`,
    "--repo",
    repository,
    "--format",
    "json",
  ]);
  for (const name of [
    "release-manifest.json",
    "release-assets.json",
    "release-review.json",
    "release-acceptance.json",
    ...releasePackages(verified.release).map(
      (subject) => subject.archive.filename,
    ),
  ]) {
    gh([
      "release",
      "download",
      `v${operation.version}`,
      "--repo",
      repository,
      "--pattern",
      name,
      "--dir",
      directory,
    ]);
    gh([
      "release",
      "verify-asset",
      `v${operation.version}`,
      join(directory, name),
      "--repo",
      repository,
      "--format",
      "json",
    ]);
  }
  assert.equal(
    sha256(regularBytes(join(directory, "release-manifest.json"))),
    env.MANIFEST_SHA,
  );
  assert.deepEqual(
    verifyManifest(readJson(join(directory, "release-manifest.json")), {
      historical: true,
    }),
    verified.release,
  );
  signedTag(verified.release);
  await replayNativeArchive(directory, verified.release);
  const index = readJson(join(directory, "release-assets.json"));
  const names = (
    index.schemaVersion === 2
      ? index.evidence.files.map((value) => value.name)
      : index.assets.map((value) => value.source).filter(Boolean)
  ).filter((name) => !existsSync(join(directory, name)));
  acquireArchiveEvidence(directory, verified.release, live.assets, names);
  for (const [name, bytes] of verified.files) {
    const path = join(directory, name);
    if (!existsSync(path)) save(path, bytes);
    else if (
      name === "context.json" &&
      sha256(regularBytes(path)) !== sha256(bytes)
    ) {
      assert.deepEqual(readJson(path).registry, verified.context.registry);
      save(join(directory, "immutable-context.json"), regularBytes(path));
      writeFileSync(path, bytes, { flush: true });
    } else
      assert.deepEqual(
        regularBytes(path),
        bytes,
        "Retained evidence differs from immutable archive",
      );
  }
  assert.ok(
    verified.context.archive,
    "Checkpoint must retain original archive continuation before Actions expiry",
  );
  const original = originalAvailabilityEffect(operation);
  if (original?.phase === "promote") {
    assert.equal(original.run, env.PREVIOUS_RUN);
    assert.equal(original.attempt, env.PREVIOUS_ATTEMPT);
    if (operation.family.operation === "scoped-restore") {
      const history = readHistoryRecord(operation.historyCheckpoint);
      restoreOriginalPromotion(directory, history, original);
    }
    // Retirement imports its original service custody into a separate recovery
    // namespace through acquireRecoveryJournal, preserving archival metadata.
  } else {
    assert.equal(verified.context.archive.run, env.PREVIOUS_RUN);
    assert.equal(verified.context.archive.attempt, env.PREVIOUS_ATTEMPT);
  }
  sealBundle(directory, env.MANIFEST_SHA);
  return verified;
}

/** Exact owner-signed writer custody supplements the independent immutable archive origin. */
export function restoreOriginalPromotion(directory, history, original) {
  const matches = history.entries.filter(
    (entry) =>
      entry.phase === "promote" &&
      entry.service === original.service &&
      entry.run === original.run &&
      entry.attempt === original.attempt,
  );
  assert.equal(
    matches.length,
    1,
    "Signed history lacks original promotion custody",
  );
  const entry = matches[0],
    journal = Buffer.from(entry.journal, "base64");
  assert.equal(sha256(journal), original.journalSha256);
  const evidence = entry.operationEvidence;
  assert.ok(
    evidence?.["availability-operation.json"],
    "Signed history lacks exact original operation evidence",
  );
  const operation = Buffer.from(
    evidence["availability-operation.json"],
    "base64",
  );
  assert.equal(sha256(operation), original.operationId);
  assert.equal(JSON.parse(operation).manifestSha256, original.manifestSha256);
  const retain = (name, bytes) => {
    const path = join(directory, name);
    if (existsSync(path)) assert.deepEqual(regularBytes(path), bytes);
    else save(path, bytes);
  };
  retain(effectJournal("promote", original), journal);
  for (const name of [
    "availability-operation.json",
    "writer-admission.json",
    "npm-continuation.json",
    "github-continuation.json",
    "promotion-security-admit.json",
  ])
    if (evidence[name]) retain(name, Buffer.from(evidence[name], "base64"));
  for (const [name, encoded] of Object.entries(entry.acknowledgements ?? {})) {
    const prefix = effectJournal("promote", original) + ".";
    assert.ok(
      name.startsWith(prefix) &&
        /^[a-f0-9]{64}\.ack\.json$/u.test(name.slice(prefix.length)),
    );
    retain(name, Buffer.from(encoded, "base64"));
  }
}

/** An unsigned JSON snapshot or a legacy writer-only checkpoint never qualifies an expired target. */
export function retainedQualifiedTarget(checkpoint, expected, readers = {}) {
  const history = readHistoryRecord(
    checkpoint,
    readers.read,
    readers.bytes,
    readers.verifySignature,
  );
  assert.ok(history.schemaVersion >= 2);
  const target = readHistoryTarget(history, expected);
  verifyQualifiedTarget(target, expected);
  return target;
}
