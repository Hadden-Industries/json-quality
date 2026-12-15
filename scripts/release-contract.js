// SPDX-License-Identifier: AGPL-3.0-only
/** Repository-specific identities; npm/GitHub retain native format/crypto ownership.
 * Admission patterns adapted from Hadden-Industries/markdown-quality (AGPL-3.0-only),
 * reference 2aa6843f01edfb2e0bc7f4bbd97fcd749eb6ed0d.
 */
import assert from "node:assert/strict";
import baseline from "../assets/release-writer-baseline.json" with { type: "json" };
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { createReadStream, existsSync } from "node:fs";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { join, posix } from "node:path";
import { artifactLimits } from "./artifact-policy.js";
import { npmCli } from "./qualification-process.js";
import {
  releaseCommit,
  verifyPromotion,
} from "./release-promotion-evidence.js";
import {
  DEFAULT_PACKAGE_VERIFICATION_LIMITS as packageCapabilities,
  packageTarSink,
} from "../src/package-payload.js";
import { verifyPackageSize } from "./package-size.js";
import { legacyNativePackages as nativePackages } from "./release-identity.js";
import { securityScans } from "./security-scans.js";
import {
  packageName,
  repository,
  isEmbeddedRelease,
  hasPairedOrigins,
} from "./release-identity.js";
import { verifyDistributionInventory } from "./release-distribution.js";
import {
  verifyMatrixRunner,
  ubuntuRunner,
  windowsRunner,
} from "./runner-policy.js";
import {
  effectJournal,
  sha256,
  sha512,
  jsonBytes,
  save,
  regularBytes,
  releaseArtifactBytes,
  readJson,
} from "./release-records.js";
export {
  effectJournal,
  sha256,
  sha512,
  jsonBytes,
  save,
  regularBytes,
  releaseArtifactBytes,
  readJson,
};

export { packageName, repository };
// Three bounded package archives plus retained qualification evidence in one ZIP.
export const releaseTransportMaximumBytes =
  packageCapabilities.maximumExpandedBytes;
const linuxNativeExecutable = "json-quality-native";

/** The Linux package must also be directly runnable by a non-Node host. */
export function assertNativeExecutableModes(files) {
  const executable = files.find(({ path }) => path === linuxNativeExecutable);
  if (
    !executable ||
    !Number.isSafeInteger(executable.mode) ||
    (executable.mode & 0o111) === 0
  )
    throw new Error("The Linux package lost its native executable mode.");
}
/** npm 12 wraps view results in an array; admit exactly one selected object. */
export function npmViewObject(raw) {
  const result = JSON.parse(raw);
  if (Array.isArray(result))
    assert.equal(result.length, 1, "Expected exactly one npm view result");
  const value = Array.isArray(result) ? result[0] : result;
  assert.ok(
    value && typeof value === "object" && !Array.isArray(value),
    "Expected an npm view object",
  );
  return value;
}
export function retainedRecoveries(directory) {
  const path = join(directory, "recovery-records.json");
  const records = existsSync(path) ? readJson(path) : [];
  assert.ok(Array.isArray(records) && records.length <= 100);
  for (const phase of ["stage", "archive", "promote"]) {
    const legacy = join(directory, `recovery-${phase}.json`);
    if (existsSync(legacy)) records.push(readJson(legacy));
  }
  const unique = new Map();
  for (const record of records) {
    const key = effectJournal(record.phase, record);
    if (unique.has(key))
      assert.equal(
        sha256(jsonBytes(unique.get(key))),
        sha256(jsonBytes(record)),
        "Conflicting retained recovery",
      );
    unique.set(key, record);
  }
  return [...unique.values()];
}
export function validVersion(version) {
  assert.ok(typeof version === "string" && version.length <= 256);
  const parsed = createRequire(npmCli())("semver").parse(version);
  assert.ok(parsed, "Exact native npm SemVer required");
  assert.equal(
    parsed.build.length,
    0,
    "npm publishing normalizes build metadata",
  );
  const canonical = `${parsed.major}.${parsed.minor}.${parsed.patch}${parsed.prerelease.length ? "-" + parsed.prerelease.join(".") : ""}${parsed.build.length ? "+" + parsed.build.join(".") : ""}`;
  assert.equal(canonical, version, "Exact native npm SemVer required");
  return version;
}
export const isPrerelease = (version) =>
  createRequire(npmCli())("semver").prerelease(validVersion(version)) !== null;
/** The digest-bound owner review selects availability independently of SemVer. */
export function releaseNpmTag(review) {
  const tag = Object.hasOwn(review, "npmTag") ? review.npmTag : "pilot";
  assert.ok(
    ["pilot", "latest"].includes(tag),
    "Unsupported owner-selected npm tag",
  );
  return tag;
}
/** Restoration scope is a separately reviewed decision, never inferred from SemVer. */
export function restorationAvailability(decision, expected) {
  const availability = decision.availability ?? "npm-and-github";
  assert.ok(
    ["npm-and-github", "npm-only"].includes(availability),
    "Unsupported restoration availability scope",
  );
  if (availability === "npm-only") {
    assert.ok(Object.hasOwn(decision, "expectedGithubLatest"));
    assert.equal(decision.expectedGithubLatest, expected?.githubLatest);
    assert.equal(typeof decision.affectedPrerelease, "boolean");
    assert.equal(typeof decision.targetPrerelease, "boolean");
  }
  return availability;
}
export function safeMember(path) {
  assert.ok(
    typeof path === "string" &&
      path.length <= 512 &&
      // eslint-disable-next-line no-control-regex -- Reject archive path controls.
      !/[\\:\x00-\x1f]/u.test(path) &&
      !path.startsWith("/") &&
      path.split("/").every((part) => part && part !== "." && part !== ".."),
    "Unsafe archive member",
  );
  return path;
}
// Schema admission belongs to read-only jobs; narrow writers import identities only.
let manifestValidator;
/** Original schema-2 archives predate the effective-policy API, independently of Node policy. */
export function isLegacyReleaseManifest(release) {
  return (
    release.schemaVersion === 2 &&
    [
      "schemas/effective-policy.schema.json",
      "assets/default-json-quality-policy.json",
    ].every((path) => !release.archive.files.some((file) => file.path === path))
  );
}

export function verifyManifest(release, { historical = false } = {}) {
  const validate = (manifestValidator ??= new (createRequire(import.meta.url)(
    "ajv/dist/2020.js",
  ))({ allErrors: true, strict: true }).compile(
    readJson(
      new URL("../schemas/release-manifest.schema.json", import.meta.url),
    ),
  ));
  assert.ok(
    validate(release),
    `Invalid release manifest: ${JSON.stringify(validate.errors)}`,
  );
  const embedded = isEmbeddedRelease(release);
  if (embedded && !hasPairedOrigins(release))
    assert.ok(
      historical,
      "A historical embedded manifest cannot authorize current qualification",
    );
  if (release.schemaVersion >= 3 || release.distribution)
    verifyDistributionInventory(release);
  verifyPromotion(release);
  validVersion(release.version);
  if (embedded) {
    verifyPackageSize(release.archive.size, release.archive.files);
    assert.ok(
      release.archive.files.some(
        (file) => file.path === "assets/native-packages.json",
      ),
    );
  }
  assert.deepEqual(
    release.platformArchives.map((entry) => entry.platform).sort(),
    embedded ? [] : Object.keys(nativePackages).sort(),
    "Missing, duplicate or unexpected platform archive",
  );
  for (const entry of release.platformArchives) {
    const spec = nativePackages[entry.platform];
    assert.equal(entry.package, spec.package);
    assert.equal(entry.version, release.version);
    for (const required of [
      "package.json",
      "LICENSE",
      "component.json",
      "json-quality.node",
      spec.executable,
    ])
      assert.ok(
        entry.archive.files.some((file) => file.path === required),
        `Missing native shipment ${required}`,
      );
  }
  assert.equal(
    new Set(releasePackages(release).map((entry) => entry.archive.filename))
      .size,
    embedded ? 1 : 3,
    "Colliding package archive names",
  );
  for (const { archive } of releasePackages(release)) {
    const paths = archive.files.map(({ path }) => safeMember(path));
    assert.equal(
      new Set(paths.map((path) => path.toLowerCase())).size,
      paths.length,
      "Colliding archive members",
    );
    assert.ok(
      archive.size <= packageCapabilities.maximumArchiveBytes,
      "Release archive exceeds package transport capability",
    );
    let expandedBytes = 0n;
    for (const member of archive.files) {
      assert.ok(
        Number.isSafeInteger(member.size) &&
          member.size <= packageCapabilities.maximumMemberBytes,
        "Release member exceeds package transport capability",
      );
      expandedBytes += BigInt(member.size);
    }
    assert.ok(
      expandedBytes <= BigInt(packageCapabilities.maximumExpandedBytes),
      "Release expanded bytes exceed package transport capability",
    );
  }
  const { policy } = release;
  validateFrozenMatrix(release.matrix, policy);
  assert.equal(release.toolchain.node, policy.reference);
  assert.equal(release.toolchain.npm, policy.producerNpm.version);
  const paths = release.archive.files.map(({ path }) => safeMember(path));
  assert.equal(
    new Set(paths.map((path) => path.toLowerCase())).size,
    paths.length,
    "Colliding archive members",
  );
  for (const path of [
    "package.json",
    "LICENSE",
    "THIRD-PARTY-NOTICES.md",
    "README.md",
    "src/index.js",
    "src/cli.js",
    "schemas/configuration.schema.json",
    // Only readers of retained public qualification may use the original shipment contract.
    ...(historical && isLegacyReleaseManifest(release)
      ? []
      : [
          "schemas/effective-policy.schema.json",
          "assets/default-json-quality-policy.json",
        ]),
    "schemas/event.schema.json",
    "schemas/source-contract.schema.json",
    "schemas/contract-cohort.json",
  ])
    assert.ok(paths.includes(path), `Missing shipment ${path}`);
  assert.ok(
    paths.every(
      (path) => !/^(?:node_modules|tests|scripts|\.git)\//u.test(path),
    ),
  );
  return release;
}
/** Enumerate npm subjects independently of embedded native component count. */
export function releasePackages(release) {
  return [
    ...release.platformArchives,
    {
      package: release.package,
      version: release.version,
      archive: release.archive,
    },
  ];
}
/** New publications carry one original origin per package; legacy records have one origin. */
export function publicationOrigin(publication, subject) {
  if (publication.origins !== undefined) {
    assert.deepEqual(
      Object.keys(publication.origins).sort(),
      releasePackages(publication.release)
        .map((value) => value.package)
        .sort(),
      "Incomplete package publication origins",
    );
    const origin = publication.origins[subject.package];
    assert.ok(origin, "Missing package publication origin");
    assert.equal(origin.integrity, subject.archive.integrity);
    assert.equal(origin.package, subject.package);
    for (const key of ["run", "attempt"])
      assert.match(origin[key], /^[1-9]\d{0,15}$/u);
    assert.match(origin.controller, /^[a-f0-9]{40}$/u);
    return origin;
  }
  assert.ok(publication.origin, "Missing legacy publication origin");
  return publication.origin;
}
export function validateFrozenMatrix(matrix, policy) {
  assert.deepEqual([...matrix.os].sort(), [...policy.platforms].sort());
  assert.equal(new Set(matrix.node).size, matrix.node.length);
  assert.ok(
    matrix.node.length <= artifactLimits.matrixRuntimes &&
      matrix.node.includes(policy.reference),
  );
  const semver = createRequire(npmCli())("semver");
  assert.ok([1, 2].includes(policy.schemaVersion));
  const minimums =
    policy.schemaVersion === 1 ? policy.minimums : [policy.minimum];
  assert.ok(Array.isArray(minimums) && minimums.length > 0);
  assert.ok(minimums.every((minimum) => semver.valid(minimum) === minimum));
  const floors = new Map(
    minimums.map((minimum) => [semver.major(minimum), minimum]),
  );
  assert.equal(floors.size, minimums.length, "Ambiguous runtime family floor");
  const majors =
    policy.schemaVersion === 1 ? [...floors.keys()] : policy.testedLtsMajors;
  for (const minimum of minimums)
    assert.ok(matrix.node.includes(minimum), "Missing floor lane");
  for (const major of majors)
    assert.ok(
      matrix.node.some((node) => semver.major(node) === major),
      "Missing LTS lane",
    );
  for (const node of matrix.node)
    assert.ok(
      semver.valid(node) === node &&
        majors.includes(semver.major(node)) &&
        semver.gte(
          node,
          policy.schemaVersion === 1
            ? floors.get(semver.major(node))
            : policy.minimum,
        ),
    );
  return matrix;
}
export function verifyArchive(bytes, archive) {
  assert.equal(bytes.length, archive.size);
  assert.equal(sha256(bytes), archive.sha256, "Tarball SHA256 differs");
  assert.equal(
    sha512(bytes),
    archive.integrity,
    "Tarball npm integrity differs",
  );
}
/** Interpret only a successful native cryptographic audit; never verify DSSE ourselves. */
export function verifyProvenance(audit, release, origin) {
  assert.deepEqual(audit.invalid, []);
  assert.deepEqual(audit.missing, []);
  const matching = audit.verified.filter(
    (record) =>
      record.name === release.package && record.version === release.version,
  );
  assert.equal(
    matching.length,
    1,
    "Missing or duplicate native verified provenance",
  );
  const record = matching[0];
  assert.equal(record.registry, "https://registry.npmjs.org/");
  const bundles = record.attestationBundles.filter(
    (entry) => entry.predicateType === "https://slsa.dev/provenance/v1",
  );
  assert.equal(bundles.length, 1);
  const statement = JSON.parse(
    Buffer.from(bundles[0].bundle.dsseEnvelope.payload, "base64"),
  );
  assert.equal(statement._type, "https://in-toto.io/Statement/v1");
  assert.equal(statement.predicateType, "https://slsa.dev/provenance/v1");
  const definition = statement.predicate.buildDefinition;
  assert.equal(
    definition.buildType,
    "https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1",
  );
  assert.deepEqual(definition.externalParameters.workflow, {
    ref: "refs/heads/main",
    repository: `https://github.com/${repository}`,
    path: ".github/workflows/stage-release.yml",
  });
  assert.deepEqual(definition.resolvedDependencies, [
    {
      uri: `git+https://github.com/${repository}@refs/heads/main`,
      digest: { gitCommit: origin.controller },
    },
  ]);
  assert.equal(
    definition.internalParameters.github.event_name,
    "workflow_dispatch",
  );
  assert.equal(
    statement.predicate.runDetails.builder.id,
    "https://github.com/actions/runner/github-hosted",
  );
  assert.equal(
    statement.predicate.runDetails.metadata.invocationId,
    `https://github.com/${repository}/actions/runs/${origin.run}/attempts/${origin.attempt}`,
  );
  return {
    package: release.package,
    version: release.version,
    source: release.source.commit,
    publisher: origin,
    verifier: "npm audit signatures --include-attestations",
  };
}
/** Native tar inventory shares acquisition's bounded decompressor transport.
 * Hash binary bodies incrementally; retain only finite JSON/Markdown controls
 * needed by release identity and shipped-link checks. Never extract entries.
 */
export async function archiveInventory(path, npm = npmCli()) {
  const tar = createRequire(npm)("tar");
  const files = [],
    contents = new Map();
  let embeddedExecutableMode;
  let total = 0,
    retained = 0,
    indexBytes = 0,
    archiveBytes = 0;
  const parser = new tar.Parser({
    strict: true,
    maxMetaEntrySize: packageCapabilities.maximumArchiveMetadataBytes,
    maxDecompressionRatio: 128,
  });
  const sink = packageTarSink(parser);
  parser.on("ignoredEntry", () =>
    sink.destroy(new Error("Unsupported or oversized package archive member.")),
  );
  parser.on("entry", (entry) => {
    try {
      assert.equal(entry.type, "File", "Linked or non-file archive member");
      assert.ok(entry.path.startsWith("package/"));
      const name = safeMember(entry.path.slice(8));
      if (name === linuxNativeExecutable)
        assertNativeExecutableModes([{ path: name, mode: entry.mode }]);
      if (name === "native/prebuilt/linux-x64/" + linuxNativeExecutable)
        embeddedExecutableMode = entry.mode;
      assert.ok(
        !contents.has(name.toLowerCase()) &&
          contents.size < packageCapabilities.maximumMembers,
        "Duplicate or excess archive entry",
      );
      assert.ok(Number.isSafeInteger(entry.size) && entry.size >= 0);
      total += entry.size;
      indexBytes += Buffer.byteLength(name) * 4 + 384;
      assert.ok(
        entry.size <= packageCapabilities.maximumMemberBytes &&
          total <= packageCapabilities.maximumExpandedBytes &&
          indexBytes <= packageCapabilities.maximumIndexBytes &&
          Buffer.byteLength(name) <= packageCapabilities.maximumPathBytes &&
          name.split("/").length <= packageCapabilities.maximumDepth,
        "Expanded archive exceeds bound",
      );
      const retain = /\.(?:json|md)$/iu.test(name);
      if (retain) {
        retained += entry.size;
        assert.ok(
          entry.size <= 4000000 && retained <= 32000000,
          "Retained release controls exceed bound",
        );
      }
      contents.set(name.toLowerCase(), null);
      const chunks = [],
        hash = createHash("sha256");
      let length = 0;
      entry.on("error", (error) => sink.destroy(error));
      entry.on("data", (chunk) => {
        length += chunk.length;
        if (length > entry.size) {
          sink.destroy(new Error("Package member exceeds declared size."));
          return;
        }
        hash.update(chunk);
        if (retain) chunks.push(chunk);
      });
      entry.on("end", () => {
        if (length !== entry.size) {
          sink.destroy(new Error("Package member differs from declared size."));
          return;
        }
        files.push({ path: name, size: length, sha256: hash.digest("hex") });
        if (retain) contents.set(name.toLowerCase(), Buffer.concat(chunks));
      });
    } catch (error) {
      sink.destroy(error);
    }
  });
  await pipeline(
    createReadStream(path, { highWaterMark: 65536 }),
    new Transform({
      transform(chunk, encoding, done) {
        archiveBytes += chunk.length;
        done(
          archiveBytes > packageCapabilities.maximumArchiveBytes
            ? new Error("Compressed package archive exceeds bound.")
            : null,
          chunk,
        );
      },
    }),
    sink,
    {
      signal: AbortSignal.timeout(
        packageCapabilities.maximumVerificationTimeMs,
      ),
    },
  );
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  assert.ok(files.length);
  return { files, contents, embeddedExecutableMode };
}
/** Installed documentation can only link to shipped files or explicit remote URLs. */
export function verifyShippedLinks(files, contents) {
  const members = new Set(files.map(({ path }) => path));
  for (const { path } of files.filter(({ path }) => path.endsWith(".md"))) {
    const source = contents.get(path.toLowerCase()).toString("utf8");
    const links = [
      ...source.matchAll(
        /\]\((?:<([^>]+)>|([^\s)]+))(?:\s+[^)]*)?\)|^\[[^\]]+\]:\s*(\S+)/gmu,
      ),
    ].map((m) => m[1] || m[2] || m[3]);
    for (const link of links) {
      if (/^(?:[a-z][a-z0-9+.-]*:|#)/iu.test(link)) continue;
      const target = decodeURIComponent(link.split("#")[0]);
      assert.ok(
        !target.startsWith("/"),
        `Repository-only link ${path}: ${link}`,
      );
      const resolved = posix.normalize(posix.join(posix.dirname(path), target));
      assert.ok(
        members.has(resolved) || members.has(posix.join(resolved, "README.md")),
        `Unshipped link ${path}: ${link}`,
      );
    }
  }
}
export const lanes = (matrix) =>
  matrix.os.flatMap((os) => matrix.node.map((node) => ({ os, node })));
export const workflows = Object.freeze({
  qualification: "release-qualification.yml",
  stage: "stage-release.yml",
  registry: "release-registry.yml",
  archive: "github-release.yml",
  promote: "promote-release.yml",
});
/** Job rosters are selected by authenticated historical identity. The eighth
 * original archive predates writer-result but already has writer receipts.
 * Only the recorded result-only revision can use its intermediate contract. */
export function archiveJobNames(run) {
  if (
    baseline.workflows.archive.runs.includes(run?.id) ||
    (run?.id === 44088348567 &&
      run.head_sha === "e1a4a4671e6db94ce64bf76c249a1a2851b2e5e7")
  )
    return ["admit", "archive"];
  if (run?.head_sha === "b79ea3fa6cc7353ee522777ddd5264faf6074165")
    return ["admit", "archive", "writer-result"];
  return ["admit", "archive", "complete"];
}
export function expectedJobs(phase, matrix, run) {
  if (phase === "archive") return archiveJobNames(run);
  if (phase === "qualification")
    return [
      "resolve",
      "product / Reference producer",
      ...lanes(matrix).map(
        ({ os, node }) => `product / Qualify ${os} / Node ${node}`,
      ),
      "product / Complete runtime qualification",
      ...securityScans.map(({ key }) => `codeql / Scan ${key}`),
      "security",
      "qualified",
    ];
  if (phase === "registry")
    return [
      "admit",
      ...lanes(matrix).map(({ os, node }) => `registry (${os}, ${node})`),
      "security",
      "qualified",
    ];
  if (phase === "promote") return ["admit", "npm", "github", "complete"];
  return ["admit", phase];
}
// GitHub retains the unevaluated name when it skips the whole matrix job.
export const skippedNativePublicJobName =
  "inputs.stage_phase == 'core' && format('native-public ({0})', matrix.os) || 'native-public'";

export function nativeStageCompletedBeforeUploadFailure(
  provider,
  phase,
  stagePhase,
) {
  if (
    phase !== "stage" ||
    stagePhase !== "natives" ||
    provider.run.conclusion !== "failure"
  )
    return false;
  const stage = provider.jobs.jobs.find((job) => job.name === "stage");
  if (stage?.conclusion !== "failure" || !Array.isArray(stage.steps))
    return false;
  const effects = stage.steps.filter(
      (step) => step.name === "Apply admitted release effect",
    ),
    uploads = stage.steps.filter(
      (step) => step.name === "Run ./.github/actions/upload-writer-evidence",
    );
  return (
    effects.length === 1 &&
    effects[0].conclusion === "success" &&
    uploads.length === 1 &&
    uploads[0].conclusion === "failure" &&
    stage.steps.indexOf(uploads[0]) > stage.steps.indexOf(effects[0]) &&
    stage.steps.every(
      (step) =>
        step.status === "completed" &&
        (step === uploads[0] ||
          ["success", "skipped"].includes(step.conclusion)),
    )
  );
}

/** Complete original native requests remain authoritative after transport-only failure. */
export function verifyNativeStageEvidence(release, origin, manifestSha, read) {
  assert.equal(origin.phase, "natives");
  assert.match(origin.controller, /^[a-f0-9]{40}$/u);
  assert.match(manifestSha, /^[a-f0-9]{64}$/u);
  assert.match(origin.reviewSha256, /^[a-f0-9]{64}$/u);
  const context = JSON.parse(read("context.json")),
    outcome = JSON.parse(read("native-stage-outcome.json")),
    journal = read(effectJournal("stage", origin));
  assert.deepEqual(context.nativeStage, origin);
  if (context.stage) {
    assert.equal(context.stage.phase, "core");
    assert.notEqual(context.stage.run, origin.run);
  }
  assert.equal(outcome.schemaVersion, 2);
  assert.deepEqual(outcome.origin, origin);
  assert.equal(outcome.manifestSha256, manifestSha);
  assert.equal(outcome.journalSha256, sha256(journal));
  assert.deepEqual(outcome.subject, {
    package: release.package,
    version: release.version,
    source: release.source.commit,
    integrity: release.archive.integrity,
  });
  assert.equal(outcome.result.state, "staged-awaiting-owner");
  const subjects = release.platformArchives,
    records = journal.toString("utf8").trim().split("\n").map(JSON.parse);
  assert.equal(records.length, subjects.length * 2);
  assert.deepEqual(
    outcome.result.stages.map((stage) => stage.package),
    subjects.map((subject) => subject.package),
  );
  assert.equal(
    new Set(outcome.result.stages.map((stage) => stage.stageId)).size,
    subjects.length,
  );
  assert.deepEqual(
    Object.keys(outcome.origins).sort(),
    subjects.map((subject) => subject.package).sort(),
  );
  for (const [index, subject] of subjects.entries()) {
    const intent = records[index * 2],
      completed = records[index * 2 + 1],
      stage = outcome.result.stages[index];
    assert.equal(intent.state, "intent");
    assert.equal(intent.service, undefined);
    assert.equal(intent.operation, `stage:${subject.package}`);
    for (const [key, value] of Object.entries({
      package: subject.package,
      version: release.version,
      source: release.source.commit,
      manifestSha256: manifestSha,
      integrity: subject.archive.integrity,
      run: origin.run,
      attempt: origin.attempt,
      controller: origin.controller,
    }))
      assert.equal(intent[key], value);
    assert.equal(intent.guard.reviewSha256, origin.reviewSha256);
    assert.equal(completed.state, "completed");
    assert.equal(
      completed.intentSha256,
      sha256(Buffer.from(JSON.stringify(intent) + "\n")),
    );
    assert.equal(stage.version, release.version);
    assert.equal(stage.integrity, subject.archive.integrity);
    assert.equal(stage.state, "staged-awaiting-owner");
    assert.equal(typeof stage.stageId, "string");
    // eslint-disable-next-line no-control-regex -- Native identifiers must not contain controls.
    assert.match(stage.stageId, /^[^\x00-\x1f]{1,256}$/u);
    assert.deepEqual(completed.result, {
      stageId: stage.stageId,
      state: stage.state,
    });
    const expectedOrigin = {
      ...origin,
      package: subject.package,
      integrity: subject.archive.integrity,
      stageId: stage.stageId,
    };
    assert.deepEqual(outcome.origins[subject.package], expectedOrigin);
    assert.deepEqual(context.packageOrigins[subject.package], expectedOrigin);
  }
  assert.equal(outcome.result.stageId, outcome.result.stages.at(-1).stageId);
  return outcome;
}

export function verifyRun(
  provider,
  phase,
  source,
  matrix,
  {
    reconciled = false,
    historical = false,
    availability = "npm-and-github",
    stagePhase,
    reusedQualification = false,
  } = {},
) {
  const { run, jobs } = provider;
  assert.equal(run.repository.full_name, repository);
  assert.equal(run.path, `.github/workflows/${workflows[phase]}`);
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.head_branch, "main");
  assert.equal(run.head_sha, source);
  assert.equal(run.status, "completed");
  const completedNativeStage = nativeStageCompletedBeforeUploadFailure(
    provider,
    phase,
    stagePhase,
  );
  if (reconciled)
    assert.ok(
      ["stage", "archive"].includes(phase) &&
        ["success", "failure", "cancelled", "timed_out"].includes(
          run.conclusion,
        ),
    );
  else if (!completedNativeStage) assert.equal(run.conclusion, "success");
  const legacyPromotion =
    historical &&
    phase === "promote" &&
    jobs.jobs.some((job) => job.name === "promote");
  let names = legacyPromotion
    ? ["admit", "promote"]
    : reusedQualification
      ? []
      : expectedJobs(phase, matrix, run);
  if (reusedQualification) {
    assert.equal(phase, "qualification");
    names = ["resolve", "product", "codeql", "security", "qualified"];
  }
  if (historical && phase === "qualification") {
    const scans = jobs.jobs.filter((job) => job.name.startsWith("codeql /"));
    if (scans.length === 0)
      names = names.filter((name) => !name.startsWith("codeql /"));
    else if (scans.length <= 2)
      names = names.filter(
        (name) =>
          !name.startsWith("codeql /") ||
          [
            "codeql / Scan actions",
            "codeql / Scan javascript-typescript",
          ].includes(name),
      );
  }
  if (phase === "stage" && stagePhase && stagePhase !== "package") {
    assert.ok(["natives", "core"].includes(stagePhase));
    const nativeNames = jobs.jobs
      .filter(
        (job) =>
          job.name === "native-public" ||
          job.name === skippedNativePublicJobName ||
          job.name.startsWith("native-public ("),
      )
      .map((job) => job.name);
    if (stagePhase === "core")
      assert.deepEqual(
        nativeNames.sort(),
        matrix.os.map((os) => `native-public (${os})`).sort(),
      );
    else
      assert.ok(
        (nativeNames.length === 1 &&
          ["native-public", skippedNativePublicJobName].includes(
            nativeNames[0],
          )) ||
          (nativeNames.length === 2 &&
            matrix.os.every((os) =>
              nativeNames.includes(`native-public (${os})`),
            )),
      );
    names = ["admit", "stage", ...nativeNames];
  }
  assert.equal(jobs.total_count, names.length, "Incomplete provider jobs");
  assert.equal(jobs.jobs.length, names.length, "Truncated provider jobs");
  assert.deepEqual(jobs.jobs.map(({ name }) => name).sort(), names.sort());
  for (const job of jobs.jobs) {
    assert.equal(job.status, "completed");
    if (reusedQualification && ["product", "codeql"].includes(job.name)) {
      assert.equal(job.conclusion, "skipped");
      assert.equal(job.head_sha, run.head_sha);
      assert.equal(job.run_id, run.id);
      assert.equal(job.run_attempt, run.run_attempt);
      continue;
    }
    if (matrix?.os?.length) {
      const label = job.name
        .split(/[\s(),/]+/u)
        .find((token) => matrix.os.includes(token));
      const expected =
        label ??
        (job.name.endsWith("Scan cpp-windows")
          ? windowsRunner({ platforms: matrix.os })
          : job.name.endsWith("Scan cpp-linux")
            ? ubuntuRunner({ platforms: matrix.os })
            : undefined);
      verifyMatrixRunner(job, expected, Boolean(run.run_number && !historical));
    }
    if (completedNativeStage && job.name === "stage")
      assert.equal(job.conclusion, "failure");
    else if (
      reconciled &&
      (job.name === phase ||
        (phase === "archive" &&
          ["complete", "writer-result"].includes(job.name)))
    )
      assert.ok(
        ["success", "failure", "cancelled", "timed_out"].includes(
          job.conclusion,
        ) ||
          (phase === "archive" &&
            ["writer-result", "complete"].includes(job.name) &&
            run.conclusion === "cancelled" &&
            job.conclusion === "skipped"),
      );
    else if (
      phase === "stage" &&
      stagePhase === "natives" &&
      job.name !== "admit" &&
      job.name !== "stage"
    )
      assert.equal(job.conclusion, "skipped");
    else if (
      phase === "promote" &&
      job.name === "github" &&
      availability === "npm-only"
    )
      assert.equal(job.conclusion, "skipped");
    else assert.equal(job.conclusion, "success", job.name);
    assert.equal(job.head_sha, run.head_sha);
    assert.equal(job.run_id, run.id);
    assert.equal(job.run_attempt, run.run_attempt);
  }
  return provider;
}
export function manualControl(env, phase) {
  assert.equal(env.GITHUB_REPOSITORY, repository);
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(
    env.GITHUB_ACTOR?.toLowerCase(),
    "maksymshostak",
    "Owner dispatch required",
  );
  if (env.GITHUB_TRIGGERING_ACTOR)
    assert.equal(env.GITHUB_TRIGGERING_ACTOR.toLowerCase(), "maksymshostak");
  assert.equal(
    env.GITHUB_WORKFLOW_REF,
    `${repository}/.github/workflows/${workflows[phase]}@refs/heads/main`,
  );
  assert.match(env.GITHUB_SHA, /^[a-f0-9]{40}$/u);
  for (const key of ["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"])
    assert.match(env[key], /^[1-9]\d{0,15}$/u);
}
/** Bound the complete escaped input object before any dispatch or writer admission. */
export function verifyDispatchSize(inputs) {
  const inputBytes = Buffer.byteLength(JSON.stringify(inputs), "utf8");
  assert.ok(
    inputBytes <= 65535,
    "Complete escaped dispatch inputs exceed 65,535-byte policy",
  );
  return inputBytes;
}

/** Current owner decisions and their observations identify one instant on every host. */
export function decisionInstant(value, field = "acceptedAt") {
  const message =
    field + " requires a valid ISO date and time with seconds and Z or ±HH:MM";
  assert.match(
    value,
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u,
    message,
  );
  // Date.parse normalizes some impossible days. Check the written calendar
  // date before applying an offset that may legitimately cross midnight.
  const day = value.slice(0, 10);
  const midnight = new Date(day + "T00:00:00Z");
  assert.ok(
    Number.isFinite(midnight.getTime()) &&
      midnight.toISOString().slice(0, 10) === day,
    message,
  );
  const instant = Date.parse(value);
  assert.ok(Number.isFinite(instant), message);
  return instant;
}

/** The original successful graph owns the time floor, even on a partial rerun. */
function verifyDecisionSubject(
  record,
  release,
  { qualification, controller, registry, observed },
) {
  const accepted = decisionInstant(record.acceptedAt);
  const review = record.phase === "review";
  const origin = review ? qualification : registry;
  const phase = review ? "qualification" : "registry";
  assert.ok(origin && observed, "Missing original " + phase + " evidence");
  for (const key of ["run", "attempt"]) {
    assert.match(origin[key], /^[1-9]\d{0,15}$/u);
    const target = review
      ? record.qualification?.[key]
      : key === "run"
        ? record.registryRun
        : record.registryAttempt;
    assert.equal(
      target,
      origin[key],
      "Approved " + phase + " " + key + " differs",
    );
    assert.equal(
      String(observed.run[key === "run" ? "id" : "run_attempt"]),
      origin[key],
      "Observed " + phase + " " + key + " differs",
    );
  }
  const landed = releaseCommit(release);
  if (review) {
    assert.equal(record.landedCommit, landed, "Approved landed commit differs");
    assert.match(record.controllerSource, /^[a-f0-9]{40}$/u);
    assert.equal(
      record.controllerSource,
      controller,
      "Approved controller differs",
    );
    assert.match(record.controlDeltaSha256, /^[a-f0-9]{64}$/u);
    if (controller === landed)
      assert.equal(
        record.controlDeltaSha256,
        sha256(Buffer.alloc(0)),
        "Equal controller requires the empty delta",
      );
    assert.ok(
      Object.hasOwn(record, "npmTag"),
      "Explicit release channel required",
    );
  } else assert.match(registry.controller, /^[a-f0-9]{40}$/u);
  verifyRun(
    observed,
    phase,
    review ? landed : registry.controller,
    release.matrix,
    { reusedQualification: review && !!release.promotion },
  );
  assert.ok(accepted <= Date.now(), "Decision time is in the future");
  for (const job of observed.jobs.jobs) {
    if (job.conclusion === "skipped") continue;
    assert.ok(
      Date.parse(job.completed_at) <= accepted,
      "Acceptance precedes completed " + phase,
    );
  }
  if (observed.run.updated_at)
    assert.ok(
      Date.parse(observed.run.updated_at) <= accepted,
      "Acceptance precedes completed " + phase,
    );
}

/** Pilot acceptance is tied to the exact retained registry execution. */
export function registryDecisionSubject(directory, release, context) {
  if (release.schemaVersion < 7) return;
  const { registry } = context;
  for (const id of [registry.run, registry.attempt])
    assert.match(id, /^[1-9]\d{0,15}$/u);
  return {
    registry,
    observed: readJson(
      join(
        directory,
        `registry-provider-${registry.run}-${registry.attempt}.json`,
      ),
    ),
  };
}

/** Current reviews require the authenticated release qualification, never the CI build attempt. */
export function verifyDecision(
  bytes,
  digest,
  release,
  manifestSha,
  phase,
  subject = {},
) {
  assert.match(digest, /^[a-f0-9]{64}$/u);
  assert.equal(sha256(bytes), digest);
  const record = JSON.parse(bytes);
  const current = release.schemaVersion >= 7;
  assert.equal(record.schemaVersion, current && phase === "review" ? 2 : 1);
  assert.equal(record.phase, phase);
  assert.equal(record.owner, "maksymshostak");
  assert.equal(record.source, release.source.commit);
  assert.equal(record.version, release.version);
  assert.equal(record.manifestSha256, manifestSha);
  if (current && ["review", "pilot"].includes(phase))
    verifyDecisionSubject(record, release, subject);
  else assert.ok(Number.isFinite(Date.parse(record.acceptedAt)));
  const names =
    phase === "review"
      ? ["semver", "security", "rights", "retention"]
      : ["consumer", "pilot", "restoration"];
  assert.ok(["review", "pilot", "restoration"].includes(phase));
  assert.deepEqual(Object.keys(record.decisions).sort(), names.sort());
  for (const name of names) {
    const decision = record.decisions[name];
    assert.equal(decision.outcome, "accepted");
    assert.ok(decision.rationale?.trim().length >= 20);
    assert.ok(decision.reviewer?.trim());
    assert.ok(decision.evidence?.length);
    for (const evidence of decision.evidence) {
      assert.match(evidence.sha256, /^[a-f0-9]{64}$/u);
      const url = new URL(evidence.url);
      assert.equal(url.protocol, "https:");
      assert.ok(!url.username && !url.password);
    }
  }
  if (phase === "review") {
    releaseNpmTag(record);
    assert.equal(record.decisions.security.independent, true);
    if (release.schemaVersion >= 3) {
      assert.ok(
        record.priorAvailability &&
          Object.hasOwn(record.priorAvailability, "githubLatest"),
        "Review requires explicit prior GitHub latest identity or absence",
      );
      assert.deepEqual(
        Object.keys(record.priorAvailability.npmLatest).sort(),
        releasePackages(release)
          .map((subject) => subject.package)
          .sort(),
      );
      for (const value of Object.values(record.priorAvailability.npmLatest))
        assert.ok(value === null || typeof value === "string");
      const github = record.priorAvailability.githubLatest;
      if (github !== null) {
        assert.ok(Number.isSafeInteger(github.id) && github.id > 0);
        assert.match(github.tag_name, /^v\S+$/u);
        assert.equal(typeof github.prerelease, "boolean");
      }
    }
  } else {
    assert.match(record.reviewSha256, /^[a-f0-9]{64}$/u);
    assert.match(String(record.registryRun), /^[1-9]\d{0,15}$/u);
    assert.match(String(record.registryAttempt), /^[1-9]\d{0,15}$/u);
  }
  return record;
}
