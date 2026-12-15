// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from Hadden-Industries/markdown-quality v4.0.1 verify-staged-tarball.js.
/** Owner-only local inspection. The owner selects the pending ID and downloads it once through npm. */
import assert from "node:assert/strict";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  archiveInventory,
  assertNativeExecutableModes,
  jsonBytes,
  regularBytes,
  save,
  sha256,
  sha512,
  verifyArchive,
  verifyDecision,
  verifyManifest,
  validVersion,
} from "./release-contract.js";
import { optionalApi } from "./release-provider.js";
import { readPublicPackage } from "./qualify-registry.js";
import { acknowledgedStage } from "./registry-proof.js";

// Never serialize arbitrary identifiers or strings from arguments or provider responses.
const bounded = (value, pattern) =>
  typeof value === "string" && pattern.test(value) ? value : null;
const selection = ({ run, attempt, stageId, tag }) => ({
  run: bounded(run, /^[1-9]\d{0,15}$/u),
  attempt: bounded(attempt, /^[1-9]\d{0,15}$/u),
  stageIdSha256:
    typeof stageId === "string" ? sha256(Buffer.from(stageId)) : null,
  tag: bounded(tag, /^(?:pilot|latest)$/u),
});
function versionIdentity(value) {
  if (value === null) return null;
  try {
    return validVersion(value);
  } catch {
    return "invalid";
  }
}
function githubIdentity(value) {
  if (value === null) return null;
  return {
    id: Number.isSafeInteger(value.id) ? value.id : null,
    tag_name:
      typeof value.tag_name === "string" && value.tag_name.startsWith("v")
        ? "v" + versionIdentity(value.tag_name.slice(1))
        : "invalid",
    prerelease: typeof value.prerelease === "boolean" ? value.prerelease : null,
  };
}

/** An absent key proves nothing if the document has no coherent published version map. */
function publishedVersions(metadata) {
  const { versions } = metadata;
  assert.ok(
    versions && typeof versions === "object" && !Array.isArray(versions),
    "Public version inventory unavailable",
  );
  const entries = Object.entries(versions);
  assert.ok(
    entries.length > 0 &&
      entries.every(
        ([version, item]) =>
          version.length > 0 &&
          item?.name === metadata.name &&
          item.version === version,
      ) &&
      Object.values(metadata["dist-tags"]).every(
        (value) => typeof value === "string" && Object.hasOwn(versions, value),
      ),
    "Incomplete public version inventory",
  );
  return versions;
}

/** Only metadata is read from public services. Never emit a private payload, response or local path. */
export async function inspectStagedTarball(
  { manifestSha256, reviewSha256, run, attempt, stageId, tag, path },
  {
    read,
    fetcher,
    latest = () => optionalApi("releases/latest"),
    now = Date.now,
    observation = {},
  },
) {
  // Set the category before each fallible read, then keep only the relevant
  // identities before comparison. Never use an exception message as evidence.
  const compare = (category, expected, observed = null) =>
    Object.assign(observation, {
      status: "refused",
      category,
      expected,
      observed,
    });
  compare("manifest", { sha256: bounded(manifestSha256, /^[a-f0-9]{64}$/u) });
  const manifest = read("release-manifest.json");
  const digest = sha256(manifest);
  observation.observed = { sha256: digest };
  assert.equal(digest, manifestSha256);
  const release = verifyManifest(JSON.parse(manifest));
  observation.manifestSha256 = manifestSha256;
  observation.package = release.package;
  observation.version = release.version;
  compare("review", { sha256: bounded(reviewSha256, /^[a-f0-9]{64}$/u) });
  const review = read("release-review.json");
  observation.observed = { sha256: sha256(review) };
  const context = JSON.parse(read("context.json"));
  verifyDecision(review, reviewSha256, release, manifestSha256, "review", {
    controller: context.stage.controller,
    qualification: context.qualification,
    observed: JSON.parse(read("qualification-provider.json")),
  });
  observation.reviewSha256 = reviewSha256;
  const supplied = selection({ run, attempt, stageId, tag });
  compare("stage-acknowledgement", supplied);
  const expected = acknowledgedStage(
    release,
    context,
    (name) => {
      if (name === "release-review.json") return review;
      const bytes = read(name);
      if (name === "stage-outcome.json") {
        const outcome = JSON.parse(bytes);
        observation.expected = {
          ...supplied,
          journalSha256: bounded(outcome.journalSha256, /^[a-f0-9]{64}$/u),
        };
      }
      if (name.endsWith(".jsonl"))
        observation.observed = { journalSha256: sha256(bytes) };
      return bytes;
    },
    manifestSha256,
    reviewSha256,
  );
  compare("stage-selection", selection(expected), supplied);
  for (const [key, value] of Object.entries({ run, attempt, stageId, tag }))
    assert.equal(expected[key], value, "Private stage selection changed");
  observation.stage = supplied;
  compare("archive", expected.expected);
  const bytes = regularBytes(path, 10000000);
  const observed = {
    size: bytes.length,
    sha256: sha256(bytes),
    integrity: sha512(bytes),
  };
  observation.observed = observed;
  observation.archive = { expected: expected.expected, observed };
  verifyArchive(bytes, release.archive);
  compare("membership", {
    filesSha256: sha256(jsonBytes(release.archive.files)),
    executable: true,
  });
  const inventory = await archiveInventory(path);
  observation.observed = {
    filesSha256: sha256(jsonBytes(inventory.files)),
    mode: inventory.embeddedExecutableMode ?? null,
  };
  assertNativeExecutableModes([
    { path: "json-quality-native", mode: inventory.embeddedExecutableMode },
  ]);
  assert.deepEqual(
    inventory.files,
    release.archive.files,
    "Staged package membership differs",
  );
  compare("package", {
    nameSha256: sha256(Buffer.from(release.package)),
    version: release.version,
  });
  const metadata = JSON.parse(inventory.contents.get("package.json"));
  observation.observed = {
    nameSha256:
      typeof metadata.name === "string"
        ? sha256(Buffer.from(metadata.name))
        : null,
    version: versionIdentity(metadata.version),
  };
  assert.equal(metadata.name, release.package);
  assert.equal(metadata.version, release.version);
  compare("npm-inventory", { version: release.version, present: false });
  const registry = await readPublicPackage(release.package, undefined, fetcher);
  const labels = registry["dist-tags"];
  observation.observed = {
    latest: versionIdentity(labels.latest ?? null),
    selected: versionIdentity(labels[tag] ?? null),
  };
  const versions = publishedVersions(registry);
  const present = Object.hasOwn(versions, release.version);
  compare(
    "version-public",
    { version: release.version, present: false },
    { version: release.version, present },
  );
  assert.equal(present, false, "Stage is already public");
  compare(
    "npm-default",
    { latest: versionIdentity(expected.defaults.npmLatest) },
    { latest: versionIdentity(labels.latest ?? null) },
  );
  assert.equal(
    labels.latest ?? null,
    expected.defaults.npmLatest,
    "Guarded npm default changed",
  );
  compare("github-lookup", githubIdentity(expected.defaults.githubLatest));
  const current = await latest();
  assert.ok(
    current === null ||
      (current && typeof current === "object" && !Array.isArray(current)),
    "GitHub default unavailable",
  );
  const github = current
    ? {
        id: current.id,
        tag_name: current.tag_name,
        prerelease: current.prerelease,
      }
    : null;
  compare(
    "github-default",
    githubIdentity(expected.defaults.githubLatest),
    githubIdentity(github),
  );
  assert.deepEqual(
    github,
    expected.defaults.githubLatest,
    "Guarded GitHub default changed",
  );
  compare("inspection-time", {
    acknowledgedAt: new Date(expected.acknowledgedAt).toISOString(),
  });
  const inspectedAt = new Date(now()).toISOString();
  observation.observed = { inspectedAt };
  assert.ok(
    Date.parse(inspectedAt) >= Date.parse(expected.acknowledgedAt),
    "Inspection predates the original acknowledgement",
  );
  return { ...expected, observed, inspectedAt };
}

/** Run directly to avoid npm echoing or logging the private command arguments. */
async function inspectionCommand(args) {
  if (args[0] === "--npm-cli") {
    const cli = args[1];
    if (!cli || !isAbsolute(cli) || /[\r\n]/u.test(cli)) {
      console.error("Supply an absolute path to the producer npm CLI.");
      return 2;
    }
    // Keep tool selection in this Node process. Do not let a retained
    // consumer-lane environment override the explicitly selected producer.
    process.env.npm_execpath = cli;
    process.env.JSON_QUALITY_PRODUCER_NODE = process.execPath;
    process.env.JSON_QUALITY_PRODUCER_NPM = cli;
    args = args.slice(2);
  }
  if (args.length !== 9) {
    console.error(
      "Expected [--npm-cli NPM_CLI] STAGE_DIRECTORY MANIFEST_SHA REVIEW_SHA RUN ATTEMPT STAGE_ID TAG TARBALL RECEIPT",
    );
    return 2;
  }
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
  ] = args;
  const observation = { status: "refused" };
  let receipt;
  try {
    receipt = await inspectStagedTarball(
      { manifestSha256, reviewSha256, run, attempt, stageId, tag, path },
      { read: (name) => regularBytes(join(directory, name)), observation },
    );
  } catch {
    // Only the bounded comparison may leave this process on refusal.
  }
  try {
    save(output, receipt ?? observation);
  } catch {
    // Errors from exclusive creation include the private destination path.
    console.error(
      "Could not save the inspection receipt. Stop approval and choose a new private receipt path.",
    );
    return 2;
  }
  if (!receipt) {
    console.error(
      "Stage inspection refused. Preserve the original stage and reconcile the observation before approval.",
    );
    return 1;
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await inspectionCommand(process.argv.slice(2));
