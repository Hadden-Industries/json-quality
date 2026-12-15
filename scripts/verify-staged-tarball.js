// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from Hadden-Industries/markdown-quality v4.0.1 verify-staged-tarball.js.
/** Owner-only local inspection. The owner selects the pending ID and downloads it once through npm. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  archiveInventory,
  assertNativeExecutableModes,
  regularBytes,
  save,
  sha256,
  sha512,
  verifyArchive,
  verifyDecision,
  verifyManifest,
} from "./release-contract.js";
import { optionalApi } from "./release-provider.js";
import { readPublicTags } from "./qualify-registry.js";
import { acknowledgedStage } from "./registry-proof.js";

/** Only metadata is read from public services. Never emit a private payload, response or local path. */
export async function inspectStagedTarball(
  { manifestSha256, reviewSha256, run, attempt, stageId, tag, path },
  {
    read,
    tags = readPublicTags,
    latest = () => optionalApi("releases/latest"),
    now = Date.now,
    observation = {},
  },
) {
  const manifest = read("release-manifest.json");
  assert.equal(sha256(manifest), manifestSha256);
  const release = verifyManifest(JSON.parse(manifest));
  const context = JSON.parse(read("context.json"));
  verifyDecision(
    read("release-review.json"),
    reviewSha256,
    release,
    manifestSha256,
    "review",
    {
      controller: context.stage.controller,
      qualification: context.qualification,
      observed: JSON.parse(read("qualification-provider.json")),
    },
  );
  const expected = acknowledgedStage(
    release,
    context,
    read,
    manifestSha256,
    reviewSha256,
  );
  for (const [key, value] of Object.entries({ run, attempt, stageId, tag }))
    assert.equal(expected[key], value, "Private stage selection changed");
  const bytes = regularBytes(path, 10000000);
  const observed = {
    size: bytes.length,
    sha256: sha256(bytes),
    integrity: sha512(bytes),
  };
  Object.assign(observation, {
    stageId,
    manifestSha256,
    reviewSha256,
    tag,
    expected: expected.expected,
    observed,
  });
  verifyArchive(bytes, release.archive);
  const inventory = await archiveInventory(path);
  assertNativeExecutableModes([
    { path: "json-quality-native", mode: inventory.embeddedExecutableMode },
  ]);
  assert.deepEqual(
    inventory.files,
    release.archive.files,
    "Staged package membership differs",
  );
  const metadata = JSON.parse(inventory.contents.get("package.json"));
  assert.equal(metadata.name, release.package);
  assert.equal(metadata.version, release.version);
  const labels = await tags(release.package);
  assert.equal(
    labels.latest ?? null,
    expected.defaults.npmLatest,
    "Guarded npm default changed",
  );
  assert.notEqual(labels[tag], release.version, "Stage is already public");
  const current = latest();
  const github = current
    ? {
        id: current.id,
        tag_name: current.tag_name,
        prerelease: current.prerelease,
      }
    : null;
  assert.deepEqual(
    github,
    expected.defaults.githubLatest,
    "Guarded GitHub default changed",
  );
  const inspectedAt = new Date(now()).toISOString();
  assert.ok(
    Date.parse(inspectedAt) >= Date.parse(expected.acknowledgedAt),
    "Inspection predates the original acknowledgement",
  );
  return { ...expected, observed, inspectedAt };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(
    process.argv.length,
    11,
    "Expected STAGE_DIRECTORY MANIFEST_SHA REVIEW_SHA RUN ATTEMPT STAGE_ID TAG TARBALL RECEIPT",
  );
  const [
    directory,
    manifestSha256,
    reviewSha256,
    run,
    attempt,
    stageId,
    tag,
    path,
    output,
  ] = process.argv.slice(2);
  const observation = { status: "refused" };
  let receipt;
  try {
    receipt = await inspectStagedTarball(
      { manifestSha256, reviewSha256, run, attempt, stageId, tag, path },
      { read: (name) => regularBytes(join(directory, name)), observation },
    );
  } catch {
    // Preserve the comparison without propagating private provider errors to the console.
    process.exitCode = 1;
    console.error(
      "Stage inspection refused. Preserve the original stage and reconcile the observation before approval.",
    );
  }
  save(output, receipt ?? observation);
}
