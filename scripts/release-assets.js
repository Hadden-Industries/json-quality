// SPDX-License-Identifier: AGPL-3.0-only
/** Keep installable subjects separate from one indexed, offline-verifiable proof bundle. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { native, budgets } from "./qualification-process.js";
import { artifactLimits } from "./artifact-policy.js";
import { evidenceIndex, gh } from "./release-provider.js";
import { verifyCandidateReports } from "./release-qualification-contract.js";
import { verifyBuildEvidence } from "./release-promotion-evidence.js";
import { listEvidenceFiles, recoveryArtifactNames } from "./release-records.js";
import {
  lanes,
  jsonBytes,
  releaseArtifactBytes,
  releasePackages,
  save,
  sha256,
  readJson,
  regularBytes,
  repository,
  safeMember,
} from "./release-contract.js";

export function bundleReleaseAssets(
  directory,
  release,
  scratch,
  manifestSha256,
) {
  const bundle = join(scratch, "assets"),
    evidence = join(scratch, "release-evidence");
  mkdirSync(bundle);
  mkdirSync(evidence);
  const standalone = new Set([
    ...releasePackages(release).map((subject) => subject.archive.filename),
    "source.tar.gz",
    "release-manifest.json",
    "release-review.json",
    "release-acceptance.json",
    "THIRD-PARTY-NOTICES.md",
  ]);
  // Stage responses and failure diagnostics stay in the restricted writer bundle.
  // The journal and accepted inspection carry the publishable observations.
  const members = evidenceIndex(directory).filter(
    ({ name }) =>
      name !== "evidence-index.json" &&
      !/(?:^|\/)stage-native-\d+-\d+-\d+\.json$/u.test(name),
  );
  assert.ok(
    [...standalone].every((name) =>
      members.some((entry) => entry.name === name),
    ),
    "Missing standalone release subject or owner decision",
  );
  const files = members.filter(({ name }) => !standalone.has(name));
  assert.ok(files.length, "Release evidence is required");
  for (const entry of files) {
    const target = join(evidence, entry.name);
    mkdirSync(dirname(target), { recursive: true });
    save(target, releaseArtifactBytes(join(directory, entry.name)));
  }
  save(join(evidence, "evidence-index.json"), {
    schemaVersion: release.schemaVersion >= 7 ? 2 : 1,
    manifestSha256,
    source: release.source.commit,
    files,
  });
  const evidenceName = "release-evidence.zip";
  native(
    process.platform === "win32" ? "python" : "python3",
    [
      fileURLToPath(new URL("./pack-artifact.py", import.meta.url)),
      evidence,
      join(bundle, evidenceName),
      String(artifactLimits.payloadBytes),
    ],
    { timeout: budgets.collection, phase: "release-evidence-pack" },
  );
  const assets = members
    .filter(({ name }) => standalone.has(name))
    .map((entry) => ({
      ...entry,
      source: entry.name,
    }));
  for (const entry of assets)
    save(
      join(bundle, entry.name),
      releaseArtifactBytes(join(directory, entry.source)),
    );
  const evidenceBytes = releaseArtifactBytes(join(bundle, evidenceName));
  assets.push({
    name: evidenceName,
    size: evidenceBytes.length,
    sha256: sha256(evidenceBytes),
  });
  const assetManifest = jsonBytes({
    schemaVersion: 2,
    manifestSha256,
    source: release.source.commit,
    assets,
    evidence: { filename: evidenceName, files },
  });
  save(join(bundle, "release-assets.json"), assetManifest);
  assets.push({
    name: "release-assets.json",
    size: assetManifest.length,
    sha256: sha256(assetManifest),
  });
  assert.equal(
    assets.length,
    7 + releasePackages(release).length,
    "Release asset count differs from the frozen package set",
  );
  return { bundle, assets };
}
export function verifyDraftAssets(expected, observed) {
  assert.equal(
    new Set(observed.map((asset) => asset.name)).size,
    observed.length,
  );
  assert.deepEqual(
    observed.map((asset) => asset.name).sort(),
    expected.map((asset) => asset.name).sort(),
    "Incomplete or extra GitHub assets",
  );
  for (const asset of expected) {
    const actual = observed.find((item) => item.name === asset.name);
    assert.equal(actual.size, asset.size);
    assert.equal(actual.digest, `sha256:${asset.sha256}`);
  }
}

/** The selected qualification may be a partial rerun. Index each original
 * consumer upload once, excluding the separate public registry artifacts. */
function freshConsumerUploads(context, release) {
  const run = Number(context.qualification.run);
  const selected = Number(context.qualification.attempt);
  for (const id of [run, selected])
    assert.ok(
      Number.isSafeInteger(id) && id > 0,
      "Invalid archived qualification",
    );
  const uploads = new Map();
  const ids = new Set();
  const jobs = new Set();
  const checks = new Set();
  assert.ok(
    Array.isArray(context.artifacts),
    "Missing original consumer uploads",
  );
  for (const artifact of context.artifacts) {
    const { binding } = artifact;
    if (
      (artifact.run !== run && binding?.runId !== run) ||
      !binding?.role?.startsWith("consumer-")
    )
      continue;
    const message = "Invalid original consumer upload for " + binding.role;
    assert.ok(
      !uploads.has(binding.role),
      "Duplicate original consumer upload for " + binding.role,
    );
    assert.equal(binding.schemaVersion, 1, message);
    assert.equal(binding.repository, repository, message);
    assert.equal(binding.headRepositoryId, binding.repositoryId, message);
    assert.equal(binding.headSha, release.source.commit, message);
    assert.equal(
      binding.workflow,
      ".github/workflows/qualification.yml",
      message,
    );
    assert.equal(
      binding.runWorkflow,
      ".github/workflows/release-qualification.yml",
      message,
    );
    assert.equal(artifact.run, run, message);
    assert.equal(binding.runId, run, message);
    assert.equal(binding.attempt, artifact.attempt, message);
    assert.ok(binding.attempt <= selected, message);
    assert.equal(binding.artifactId, artifact.id, message);
    assert.equal(binding.artifactDigest, artifact.digest, message);
    assert.match(binding.artifactDigest, /^sha256:[a-f0-9]{64}$/u, message);
    assert.equal(binding.name, artifact.name, message);
    assert.ok(
      recoveryArtifactNames(binding.role + "-" + binding.attempt).includes(
        binding.name,
      ),
      message,
    );
    for (const id of [
      binding.repositoryId,
      binding.jobId,
      binding.checkRunId,
      binding.checkSuiteId,
      binding.artifactId,
      binding.size,
      binding.attempt,
    ])
      assert.ok(Number.isSafeInteger(id) && id > 0, message);
    assert.ok(
      !ids.has(binding.artifactId),
      "Duplicate original consumer upload ID",
    );
    assert.ok(
      !jobs.has(binding.jobId),
      "Duplicate original consumer upload job",
    );
    assert.ok(
      !checks.has(binding.checkRunId),
      "Duplicate original consumer upload check",
    );
    ids.add(binding.artifactId);
    jobs.add(binding.jobId);
    checks.add(binding.checkRunId);
    uploads.set(binding.role, binding);
  }
  return uploads;
}

/** Reuse the already verified ZIP. No second report archive or live Actions access. */
function verifyArchivedCandidates(directory, release, manifestSha256) {
  const context = readJson(join(directory, "context.json"));
  const origins = context.consumerEvidence;
  assert.equal(origins?.schemaVersion, 1, "Missing archived consumer evidence");
  const ciReceipt = release.promotion
    ? verifyBuildEvidence(release, directory)
    : undefined;
  const roster = lanes(release.matrix);
  assert.equal(origins.fresh.length, ciReceipt ? 0 : roster.length);
  const uploads = ciReceipt
    ? undefined
    : freshConsumerUploads(context, release);
  if (uploads)
    assert.equal(
      uploads.size,
      roster.length,
      "Incomplete original consumer upload roster",
    );
  const observedGitObjects = new Set();
  for (const lane of roster) {
    let fresh;
    if (!ciReceipt) {
      const matches = origins.fresh.filter(
        (entry) => entry.lane.os === lane.os && entry.lane.node === lane.node,
      );
      assert.equal(matches.length, 1, "Missing or duplicate archived lane");
      const role = `consumer-${lane.os}-${lane.node}`;
      const binding = uploads.get(role);
      assert.ok(binding, "Missing original consumer upload for " + role);
      assert.equal(
        binding.jobName,
        `product / Qualify ${lane.os} / Node ${lane.node}`,
        "Wrong original consumer upload job",
      );
      assert.equal(
        matches[0].attempt,
        binding.attempt,
        "Archived lane differs from its original consumer upload",
      );
      fresh = {
        run: binding.runId,
        attempt: binding.attempt,
        manifestSha256,
      };
    }
    verifyCandidateReports(
      join(directory, `candidate-${lane.os}-${lane.node}`),
      release,
      lane,
      { ciReceipt, fresh, observedGitObjects },
    );
  }
}

/** Admit original immutable flat assets and current digest-indexed proof bundles.
 * The provider writes into private scratch. Only requested canonical members
 * enter the caller's directory, which may be sealed as a new continuation.
 */
export function acquireArchiveEvidence(
  directory,
  release,
  observed,
  requested,
  readers = {},
) {
  const bytes = regularBytes(join(directory, "release-assets.json"));
  const index = JSON.parse(bytes);
  assert.ok(
    [1, 2].includes(index.schemaVersion),
    "Unsupported release asset index",
  );
  assert.equal(
    index.manifestSha256,
    sha256(regularBytes(join(directory, "release-manifest.json"))),
  );
  assert.equal(index.source, release.source.commit);
  if (release.schemaVersion >= 7)
    assert.equal(
      index.schemaVersion,
      2,
      "Embedded releases require indexed candidate evidence",
    );
  assert.ok(
    Array.isArray(index.assets) &&
      index.assets.length > 0 &&
      index.assets.length <= 4096,
  );
  const names = new Set();
  const admit = (entry, nested = false) => {
    assert.equal(typeof entry.name, "string");
    if (nested) safeMember(entry.name);
    else assert.match(entry.name, /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,240}$/u);
    assert.match(entry.sha256, /^[a-f0-9]{64}$/u);
    assert.ok(Number.isSafeInteger(entry.size) && entry.size >= 0);
    assert.ok(!names.has(entry.name), "Duplicate indexed release member");
    names.add(entry.name);
  };
  for (const entry of index.assets) admit(entry);
  verifyDraftAssets(
    [
      ...index.assets,
      {
        name: "release-assets.json",
        size: bytes.length,
        sha256: sha256(bytes),
      },
    ],
    observed,
  );
  for (const subject of releasePackages(release)) {
    const entry = index.assets.find(
      (asset) => asset.name === subject.archive.filename,
    );
    assert.ok(entry, "Archive index omitted a package");
    assert.equal(entry.sha256, subject.archive.sha256);
    assert.equal(entry.size, subject.archive.size);
  }
  const acquire =
    readers.acquire ??
    ((name, destination) => {
      gh([
        "release",
        "download",
        `v${release.version}`,
        "--repo",
        repository,
        "--pattern",
        name,
        "--dir",
        destination,
      ]);
      gh([
        "release",
        "verify-asset",
        `v${release.version}`,
        join(destination, name),
        "--repo",
        repository,
        "--format",
        "json",
      ]);
    });
  const verifyBytes = (entry, path) => {
    const value = releaseArtifactBytes(path);
    assert.equal(
      value.length,
      entry.size,
      "Indexed release member size differs",
    );
    assert.equal(
      sha256(value),
      entry.sha256,
      "Indexed release member digest differs",
    );
    return value;
  };
  const scratch = mkdtempSync(join(tmpdir(), "json-quality-archived-proof-"));
  try {
    const proofRoot = join(scratch, "verified-evidence");
    const indexed = new Map();
    if (index.schemaVersion === 2) {
      assert.equal(index.evidence?.filename, "release-evidence.zip");
      const outer = index.assets.find(
        (asset) => asset.name === index.evidence.filename,
      );
      assert.ok(outer, "Evidence ZIP absent from asset index");
      acquire(outer.name, scratch);
      const archive = join(scratch, outer.name);
      verifyBytes(outer, archive);
      mkdirSync(proofRoot);
      (
        readers.extract ??
        ((archive, destination) =>
          native(
            process.platform === "win32" ? "python" : "python3",
            [
              fileURLToPath(new URL("./extract-artifact.py", import.meta.url)),
              archive,
              destination,
              String(artifactLimits.payloadBytes),
            ],
            { timeout: budgets.collection, phase: "archived-evidence-extract" },
          ))
      )(archive, proofRoot);
      names.clear();
      assert.ok(
        Array.isArray(index.evidence.files) &&
          index.evidence.files.length <= 4095,
      );
      for (const entry of index.evidence.files) admit(entry, true);
      assert.ok(!names.has("evidence-index.json"));
      const inner = readJson(join(proofRoot, "evidence-index.json"));
      assert.equal(
        inner.schemaVersion,
        release.schemaVersion >= 7 ? 2 : 1,
        "Archived proof inventory version differs from the release contract",
      );
      assert.equal(inner.manifestSha256, index.manifestSha256);
      assert.equal(inner.source, index.source);
      assert.deepEqual(
        inner.files,
        index.evidence.files,
        "Inner and outer evidence inventories differ",
      );
      assert.deepEqual(
        listEvidenceFiles(proofRoot)
          .map((entry) => entry.name)
          .sort(),
        [...names, "evidence-index.json"].sort(),
        "Unexpected or missing archived evidence member",
      );
      // Validate the entire archive, including unrequested evidence, before
      // writing the first selected file. Recheck selected bytes as we copy.
      for (const entry of inner.files) {
        verifyBytes(entry, join(proofRoot, entry.name));
        indexed.set(entry.name, entry);
      }
      if (inner.schemaVersion === 2)
        verifyArchivedCandidates(proofRoot, release, index.manifestSha256);
    } else {
      for (const entry of index.assets) {
        if (!entry.source) continue;
        assert.ok(!indexed.has(entry.source), "Ambiguous legacy proof member");
        indexed.set(entry.source, entry);
      }
    }
    assert.equal(
      new Set(requested).size,
      requested.length,
      "Duplicate requested proof member",
    );
    for (const path of requested) {
      safeMember(path);
      assert.ok(indexed.has(path), "Required proof member is unindexed");
    }
    if (index.schemaVersion === 1) {
      // A flat archive has no common outer ZIP. Authenticate the full requested
      // set first so a failed legacy fetch cannot publish a partial selection.
      for (const path of requested) {
        const entry = indexed.get(path);
        acquire(entry.name, scratch);
        verifyBytes(entry, join(scratch, entry.name));
      }
    }
    for (const path of requested) {
      const entry = indexed.get(path);
      const value = verifyBytes(
        entry,
        join(index.schemaVersion === 2 ? proofRoot : scratch, entry.name),
      );
      const destination = join(directory, path);
      mkdirSync(dirname(destination), { recursive: true });
      save(destination, value);
    }
    return index;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
