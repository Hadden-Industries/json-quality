// SPDX-License-Identifier: AGPL-3.0-only
// This workload compares matched guarantees and keeps scope-change results separate.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  statfs,
  unlink,
  writeFile,
} from "node:fs/promises";
import { cpus, release, totalmem } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  supervisorNeverStarted,
  supervisorReceipt,
  validateProcessDomain,
} from "./performance-domain.js";
import {
  fixtureEnvironment,
  identify,
  makeSelectionFixture,
  makeUnrelatedCorpus,
  protectedName,
  selectionCallState,
  sentinelName,
  targetFixture,
  verifyUnrelatedCorpus,
} from "./selection-workload.mjs";

const { values } = parseArgs({
  options: {
    candidate: { type: "string" },
    baseline: { type: "string" },
    scratch: { type: "string" },
    output: { type: "string" },
    python: { type: "string", default: process.env.PYTHON ?? "python" },
    "tree-observer": { type: "string" },
    "unrelated-bytes": { type: "string", default: "0" },
    "unrelated-files": { type: "string", default: "0" },
    "payload-bytes": { type: "string", default: "0" },
    "scratch-reserve-bytes": { type: "string", default: "16777216" },
    repetitions: { type: "string", default: "1" },
    seed: { type: "string", default: "41" },
    "noise-ms": { type: "string" },
    "tolerance-ms": { type: "string" },
    mode: { type: "string", default: "calibration" },
    "selected-only": { type: "boolean", default: false },
  },
});
for (const key of ["candidate", "scratch", "output"])
  assert.ok(values[key], "--" + key + " is required");
assert.ok(["calibration", "matched", "writes"].includes(values.mode));
const number = (key, min, max) => {
  assert.match(values[key], /^\d+$/u, "Invalid --" + key);
  const value = Number(values[key]);
  assert.ok(
    Number.isSafeInteger(value) && value >= min && value <= max,
    "Out of range --" + key,
  );
  return value;
};
const options = {
  unrelatedBytes: number("unrelated-bytes", 0, 1024 ** 3),
  unrelatedFiles: number("unrelated-files", 0, 10000),
  payloadBytes: number("payload-bytes", 0, 256 * 1024),
  scratchReserveBytes: number(
    "scratch-reserve-bytes",
    16777216,
    Number.MAX_SAFE_INTEGER,
  ),
  seed: number("seed", 0, 2 ** 32 - 1),
};
const repetitions = number("repetitions", 1, 25);
const noiseMs =
  values["noise-ms"] === undefined ? null : number("noise-ms", 0, 3600000);
const toleranceMs =
  values["tolerance-ms"] === undefined
    ? null
    : number("tolerance-ms", 0, 3600000);
const scratchParent = await realpath(values.scratch);
const output = resolve(values.output);
const progressPath = output + ".progress.ndjson";
await lstat(output).then(
  () => {
    throw new Error("Report path already exists: " + output);
  },
  (error) => {
    if (error.code !== "ENOENT") throw error;
  },
);
const parent = dirname(fileURLToPath(import.meta.url));
const worker = join(parent, "selection-performance-probe.mjs");
const treeObserver = resolve(
  values["tree-observer"] ?? join(parent, "observe-process-tree.py"),
);
const marker = "@@selection-report@@";
const variants = [
  ["candidate", await realpath(values.candidate)],
  ...(values.baseline ? [["baseline", await realpath(values.baseline)]] : []),
];

const cases = {
  calibration: [
    {
      name: "selected-check-invalid-peer",
      scope: "selected",
      check: true,
      adverse: true,
      changed: false,
    },
    {
      name: "selected-preview-positive",
      scope: "selected",
      adverse: false,
      changed: true,
    },
    {
      name: "selected-preview-invalid-peer",
      scope: "selected",
      adverse: true,
      changed: true,
    },
    {
      name: "selected-protected",
      refusal: "rewrite-protected",
      scope: "selected",
      adverse: false,
      changed: true,
      targets: [protectedName],
      exit: 2,
    },
    {
      name: "selected-invalid-batch",
      refusal: "rewrite-unsafe-source",
      scope: "selected",
      adverse: true,
      changed: true,
      targets: ["a.json", sentinelName],
      exit: 1,
    },
    {
      name: "full-check-positive",
      scope: "repository",
      check: true,
      adverse: false,
      changed: false,
    },
    {
      name: "full-check-invalid-peer",
      scope: "repository",
      check: true,
      adverse: true,
      changed: false,
      exit: 1,
    },
    {
      name: "repository-preview-positive",
      scope: "repository",
      adverse: false,
      changed: true,
    },
    {
      name: "repository-preview-invalid-peer",
      refusal: "rewrite-peer-preflight-failed",
      scope: "repository",
      adverse: true,
      changed: true,
      exit: 1,
    },
    {
      name: "standalone-preview-invalid-peer",
      scope: "selected",
      standalone: true,
      adverse: true,
      changed: true,
    },
  ],
  matched: [
    {
      name: "selected-check-invalid-peer",
      scope: "selected",
      check: true,
      adverse: true,
      changed: false,
    },
    {
      name: "selected-preview-invalid-peer",
      scope: "selected",
      adverse: true,
      changed: true,
    },
    {
      name: "selected-preview-noop",
      scope: "selected",
      adverse: false,
      changed: false,
    },
    {
      name: "selected-preview-batch",
      scope: "selected",
      adverse: true,
      changed: true,
      targets: ["a.json", "eligible-peer.json"],
    },
    {
      name: "selected-nfc-preview",
      scope: "selected",
      operation: "normalize",
      adverse: true,
      changed: true,
    },
    {
      name: "selected-nfc-preview-noop",
      scope: "selected",
      operation: "normalize",
      adverse: true,
      changed: false,
    },
    {
      name: "repository-preview-positive",
      scope: "repository",
      adverse: false,
      changed: true,
    },
    {
      name: "full-check-invalid-peer",
      scope: "repository",
      check: true,
      adverse: true,
      changed: false,
      exit: 1,
    },
  ],
  writes: [
    {
      name: "selected-write-changed",
      scope: "selected",
      adverse: true,
      changed: true,
      write: true,
    },
    {
      name: "selected-write-noop",
      scope: "selected",
      adverse: true,
      changed: false,
      write: true,
    },
    {
      name: "selected-write-batch",
      scope: "selected",
      adverse: true,
      changed: true,
      targets: ["a.json", "eligible-peer.json"],
      write: true,
    },
    {
      name: "selected-nfc-write",
      scope: "selected",
      operation: "normalize",
      adverse: true,
      changed: true,
      write: true,
    },
    {
      name: "selected-nfc-write-noop",
      scope: "selected",
      operation: "normalize",
      adverse: true,
      changed: false,
      write: true,
    },
    {
      name: "selected-nfc-write-batch",
      scope: "selected",
      operation: "normalize",
      adverse: true,
      changed: true,
      targets: ["a.json", "eligible-peer.json"],
      write: true,
    },
    {
      name: "repository-write-positive",
      scope: "repository",
      adverse: false,
      changed: true,
      write: true,
    },
  ],
};
async function identity(source, members) {
  const entries = [];
  const hash = createHash("sha256");
  for (const [path, file] of members) {
    const { bytes, sha256 } = identify(await readFile(file));
    entries.push({ path, bytes, sha256 });
    hash
      .update(path)
      .update("\0")
      .update(String(bytes))
      .update("\0")
      .update(sha256);
  }
  return { source, entries, identitySha256: hash.digest("hex") };
}

async function subjectIdentity(source) {
  const paths = ["package.json"];
  const visit = async (directory) => {
    for (const entry of await readdir(join(source, directory), {
      withFileTypes: true,
    })) {
      const path = directory + "/" + entry.name;
      if (entry.isDirectory()) await visit(path);
      else {
        assert.ok(entry.isFile(), "Unstable subject input " + path);
        paths.push(path);
      }
    }
  };
  for (const directory of [
    "src",
    "schemas",
    "assets",
    "native/prebuilt/" + process.platform + "-" + process.arch,
  ])
    await visit(directory);
  return identity(
    source,
    paths.sort().map((path) => [path, join(source, path)]),
  );
}

const measurementIdentity = () =>
  identity(parent, [
    ["controller", fileURLToPath(import.meta.url)],
    ["worker", worker],
    ["observer", treeObserver],
    ["process-contract", join(parent, "performance-domain.js")],
    ["generator", join(parent, "selection-workload.mjs")],
    ["native", join(parent, "selection-native-observer.mjs")],
    ["selection", join(parent, "../tests/selection-observer.mjs")],
  ]);

async function verifyInputs(variant, source) {
  assert.equal(
    (await subjectIdentity(source)).identitySha256,
    report.subjects[variant].identitySha256,
    "Benchmark subject changed",
  );
  assert.equal(
    (await measurementIdentity()).identitySha256,
    report.measurement.identitySha256,
    "Measurement inputs changed",
  );
}

const report = {
  schemaVersion: 2,
  measurement: await measurementIdentity(),
  configuration: {
    ...options,
    repetitions,
    mode: values.mode,
    noiseMs,
    toleranceMs,
    processDomain: true,
    selectedOnly: values["selected-only"],
  },
  environment: {
    node: process.version,
    v8: process.versions.v8,
    os: release(),
    platform: process.platform,
    arch: process.arch,
    cpu: cpus()[0]?.model,
    logicalCpus: cpus().length,
    ramBytes: totalmem(),
    git: execFileSync("git", ["--version"], {
      env: fixtureEnvironment(),
      encoding: "utf8",
      windowsHide: true,
      timeout: 10000,
    }).trim(),
  },
  boundaries: {
    timing:
      "Instrumented public CLI call with subject-specific serialized event validation. New Node process on the first observation, warm JS imports on the second. Filesystem caches are uncontrolled. Real subprocess launch and fixture creation excluded from commandMs.",
    bytes:
      "Descriptor read counts exclude other route bytes. Open and traversal witness covers instrumented Node APIs, not native syscalls. Git bytes cover observed streamed output only.",
    storage:
      "50 ms product scratch sampling is a lower bound. Native event peaks, when available, are separate. Process high-water RSS is cumulative within a probe. Process-domain memory includes its worker and children.",
    native:
      "Successful NativeSession.capture bodies, retained physical bindings from completed censuses, bound candidates and native acknowledgement commands are counted separately. Captures without a closed physical binding are not attributed to the physical census.",
    unobserved: [
      "external provider execution (no external provider fixture is configured)",
      "independent operating-system body opens",
    ],
  },
  subjects: {},
  trials: [],
  progressPath,
};
const eventValidators = new Map();
const policyProvenances = new Map();
for (const [variant, source] of variants) {
  report.subjects[variant] = await subjectIdentity(source);
  const cohort = JSON.parse(
    await readFile(join(source, "schemas/contract-cohort.json"), "utf8"),
  );
  assert.ok(
    Number.isSafeInteger(cohort.eventSchemaVersion) &&
      cohort.eventSchemaVersion > 0,
  );
  assert.ok(
    [6, 7].includes(cohort.eventSchemaVersion),
    "Unsupported measured event version",
  );
  const component = JSON.parse(
    await readFile(
      join(
        source,
        "native/prebuilt",
        process.platform + "-" + process.arch,
        "component.json",
      ),
      "utf8",
    ),
  );
  report.subjects[variant].eventSchemaVersion = cohort.eventSchemaVersion;
  report.subjects[variant].implementation = {
    coreSourceInputsSha256: component.sourceInputsSha256,
    icuVersion: component.components.icuVersion,
    unicodeVersion: component.components.unicodeVersion,
  };
  const { policyProvenance } = await import(
    pathToFileURL(join(source, "src/policy-provenance.js"))
  );
  policyProvenances.set(variant, policyProvenance);
  const { validateJsonQualityEvent } = await import(
    pathToFileURL(join(source, "src/events.js"))
  );
  eventValidators.set(variant, validateJsonQualityEvent);
}

function invocation(spec, variant, root, id) {
  const common = ["--root", root, "--ndjson", "--request-id", id];
  if (spec.check)
    return spec.scope === "selected"
      ? [
          variant === "baseline" ? "check-files" : "check",
          ...common,
          "--",
          ...(spec.targets ?? ["a.json"]),
        ]
      : ["check", ...common];
  const preflight =
    spec.scope === "repository" && variant === "candidate"
      ? ["--preflight=repository"]
      : [];
  return [
    spec.operation ?? "format",
    spec.write ? "--write" : "--dry-run",
    ...preflight,
    ...common,
    "--",
    ...(spec.targets ?? ["a.json"]),
  ];
}
const record = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const milliseconds = (value) => Number.isFinite(value) && value >= 0;
const decimal = (value) =>
  typeof value === "string" && /^(0|[1-9][0-9]*)$/u.test(value);
const counts = (value) => record(value) && Object.values(value).every(count);
const paths = (value) =>
  Array.isArray(value) && value.every((path) => typeof path === "string");

function observationCounters(sample, spec) {
  const { native } = sample;
  const nativeMeasures = [
    "originalCaptures",
    "transformedCaptures",
    "retainedPhysical",
    "boundCandidates",
  ];
  return (
    [
      "stdoutEventBytes",
      "workerStarts",
      "childStarts",
      "otherProcessStarts",
      "failureDeliveryStarts",
      "candidateCount",
      "sampleScratchPeakBytes",
      "processHighWaterRssBytes",
      "bodyOpens",
      "unrelatedBodyOpens",
      "unrelatedBodyReadBytes",
      "unrelatedSentinelBodyReadBytes",
      ...(spec.scope === "selected" ? ["unrequestedFixtureOpens"] : []),
    ].every((key) => count(sample[key])) &&
    ["nativeManagedEventPeakBytes", "nativeScratchEventPeakBytes"].every(
      (key) =>
        decimal(sample[key]) || (spec.exit === 2 && sample[key] === null),
    ) &&
    sample.externalProviderCalls === null &&
    counts(sample.targetBodyReadBytes) &&
    counts(sample.eventCounts) &&
    paths(sample.openedTargets) &&
    paths(sample.dataDirectories) &&
    paths(sample.replacements) &&
    Array.isArray(sample.git) &&
    sample.git.every(
      (entry) =>
        record(entry) &&
        typeof entry.operation === "string" &&
        count(entry.code) &&
        record(entry.outputBytes) &&
        ["stdout", "stderr"].every(
          (key) =>
            count(entry.outputBytes[key]) || entry.outputBytes[key] === null,
        ),
    ) &&
    record(native) &&
    nativeMeasures.every(
      (key) =>
        record(native[key]) &&
        count(native[key].count) &&
        count(native[key].bytes),
    ) &&
    [
      "captureAttempts",
      "nativeAcknowledgements",
      "closedCensuses",
      "closedCensusMembers",
    ].every((key) => count(native[key])) &&
    counts(native.providerRegistrations) &&
    [
      "retainedIdentities",
      "candidateIdentities",
      "acknowledgedBoundIdentities",
    ].every((key) => record(native[key]))
  );
}

// Derive the expected projection from the generated scene, never from a
// reported count. These cases are all physical JSON with fixed findings.
function expectedGit(spec, variant, targets, root) {
  if (
    spec.standalone ||
    spec.exit === 2 ||
    (spec.scope === "selected" && spec.check)
  )
    return [];

  const git = (operation, flags, input, stdout, code = 0) => ({
    executable: "git",
    argv: ["git", "-C", root, operation, ...flags],
    cwd: root,
    operation,
    searchPathMatched: true,
    input: input === null ? null : identify(Buffer.from(input)),
    outputBytes: { stdout, stderr: 0 },
    code,
  });
  const rootCheck = git(
    "rev-parse",
    ["--show-prefix", "--is-inside-work-tree"],
    "",
    6,
  );
  const ignore = (paths) =>
    git(
      "check-ignore",
      ["--stdin", "-z", "--no-index", "--verbose", "--non-matching"],
      paths.join("\0") + "\0",
      paths.reduce((total, path) => total + Buffer.byteLength(path) + 4, 0),
      1,
    );

  if (spec.scope === "selected") {
    const namedList = git(
      "ls-files",
      [
        "--cached",
        "--others",
        "--stage",
        "--full-name",
        "-z",
        "--",
        ...targets.map((path) => ":(literal,icase)" + path),
      ],
      "",
      Buffer.byteLength(targets.join("\0") + "\0"),
    );
    const authority = [rootCheck, namedList];
    const guard = (paths) => [...authority, ignore(paths)];
    const all = guard(targets);
    if (spec.refusal) return [...all, ...all];
    if (!spec.write || !spec.changed)
      return [...all, ...all, ...authority, ...all];
    // Two named writes recheck the still-unwritten suffix before staging and
    // again before replacing; membership checks continue to cover the batch.
    const laterWrites = targets
      .slice(1)
      .flatMap((path) => [...guard([path]), ...guard([path])]);
    return [...all, ...all, ...all, ...all, ...all, ...laterWrites, ...all];
  }

  const index = git("ls-files", ["--stage", "-z"], null, 0);
  const legacy = variant === "baseline";
  const scan = legacy ? [index] : [rootCheck, index];
  const guard = [...scan, ignore(targets)];
  if (spec.check) return [...scan, ...scan];
  if (spec.refusal)
    return legacy
      ? [...scan, ...scan, ...guard]
      : [...scan, ...scan, ...guard, ...guard];
  if (!spec.write) return [...scan, ...scan, ...guard, ...scan, ...guard];
  return legacy
    ? [...scan, ...scan, ...guard, ...scan, ...guard, ...scan]
    : [...scan, ...scan, ...guard, ...guard, ...guard, ...guard, ...guard];
}

function fixtureProtocol(spec, manifest, targets) {
  const repository = spec.scope === "repository";
  const protectedInput = spec.exit === 2;
  const transform = !spec.check;
  const operation = spec.operation ?? "format";
  const successfulTransform = transform && !spec.refusal;
  const originalCount = protectedInput
    ? 0
    : repository
      ? manifest.manifest.length
      : targets.length;
  const candidateCount =
    transform && (!spec.refusal || repository) ? targets.length : 0;
  const changedCount = spec.changed
    ? targets.filter((path) => path !== sentinelName).length
    : 0;
  const findings =
    changedCount +
    Number(spec.adverse && (repository || targets.includes(sentinelName)));
  const opening = protectedInput
    ? "failure"
    : repository
      ? "execution"
      : "selection";
  const closure = repository ? "execution-terminal" : "selection-terminal";
  const finalType = protectedInput
    ? "failure"
    : spec.check
      ? closure
      : spec.write
        ? "write-terminal"
        : operation === "normalize"
          ? "normalization-preview-terminal"
          : "format-preview-terminal";
  const eventCounts = { [opening]: 1, [finalType]: 1 };
  if (!protectedInput) {
    eventCounts.source = originalCount + candidateCount;
    eventCounts.terminal = eventCounts.source;
    if (findings) eventCounts.finding = findings;
    if (repository) eventCounts[closure] = 1;
    if (successfulTransform) {
      eventCounts["write-preflight"] = 1;
      if (spec.write && changedCount) eventCounts.written = changedCount;
      else if (!spec.write && operation === "format")
        eventCounts["format-preview-change"] = targets.length;
      else if (!spec.write && changedCount)
        eventCounts["normalization-preview-change"] = changedCount;
    }
  }
  return { eventCounts, opening, finalType, candidateCount };
}

function fixtureReads(sample, spec, manifest, targets, issues) {
  const repository = spec.scope === "repository";
  const captured = spec.exit === 2 ? [] : targets;
  if (
    spec.exit === 2 &&
    targets.some(
      (path) =>
        sample.openedTargets.includes(path) ||
        Object.hasOwn(sample.targetBodyReadBytes, path),
    )
  )
    issues.push("protected input was opened or read before refusal");
  const localBodies = repository
    ? manifest.manifest.filter(({ path }) => !path.startsWith("unrelated/"))
    : manifest.manifest.filter(
        ({ path }) => path === ".json-quality.json" || captured.includes(path),
      );
  for (const { path, bytes } of localBodies) {
    if (
      !Object.hasOwn(sample.targetBodyReadBytes, path) ||
      sample.targetBodyReadBytes[path] < bytes ||
      !sample.openedTargets.includes(path)
    )
      issues.push("missing or insufficient observed body reads for " + path);
  }
  const sentinelBytes = sample.unrelatedSentinelBodyReadBytes;
  const sentinel = manifest.manifest.find(({ path }) => path === sentinelName);
  if (captured.includes(sentinelName)) {
    if (sentinelBytes !== sample.targetBodyReadBytes[sentinelName])
      issues.push("selected sentinel byte witnesses disagree");
  } else if (repository) {
    const unrelated = manifest.manifest.filter(({ path }) =>
      path.startsWith("unrelated/"),
    );
    const minimumBytes = unrelated.reduce(
      (total, member) => total + member.bytes,
      0,
    );
    if (
      sentinelBytes < sentinel.bytes ||
      sentinelBytes > sample.unrelatedBodyReadBytes ||
      sample.unrelatedBodyReadBytes < minimumBytes ||
      sample.unrelatedBodyOpens < unrelated.length
    )
      issues.push(
        "repository control did not independently read the sentinel and corpus bodies",
      );
  } else if (sentinelBytes !== 0) {
    issues.push("selected route read an unrelated sentinel body");
  }
}

function fixtureNative(sample, spec, manifest, targets, protocol, issues) {
  const repository = spec.scope === "repository";
  const originals =
    spec.exit === 2
      ? []
      : repository
        ? manifest.manifest
        : manifest.manifest.filter(({ path }) => targets.includes(path));
  const originalBytes = originals.reduce(
    (total, member) => total + member.bytes,
    0,
  );
  const retained = !spec.check && spec.exit !== 2;
  const census = repository || retained;
  const candidates = protocol.candidateCount
    ? manifest.selected.filter(({ path }) => targets.includes(path))
    : [];
  const candidateBytes = candidates.reduce(
    (total, { candidate }) => total + candidate.bytes,
    0,
  );
  const identity = ({ sha256, bytes }) => ({
    sha256,
    byteLength: String(bytes),
  });
  const retainedMembers = retained
    ? originals.filter(({ path }) =>
        manifest.selected.some((member) => member.path === path),
      )
    : [];
  const originalIdentities = Object.fromEntries(
    retainedMembers.map((member) => [member.path, identity(member)]),
  );
  const candidateIdentities = Object.fromEntries(
    candidates.map(({ path, candidate }) => [path, identity(candidate)]),
  );
  const acknowledgedIdentities =
    spec.write && spec.changed ? candidateIdentities : {};
  const native = sample.native;
  if (
    !isDeepStrictEqual(native.originalCaptures, {
      count: originals.length + 1,
      bytes: originalBytes + manifest.policy.bytes,
    }) ||
    !isDeepStrictEqual(native.retainedPhysical, {
      count: retained ? originals.length : 0,
      bytes: retained ? originalBytes : 0,
    }) ||
    !isDeepStrictEqual(native.boundCandidates, {
      count: protocol.candidateCount,
      bytes: candidateBytes,
    }) ||
    native.captureAttempts !==
      native.originalCaptures.count + native.transformedCaptures.count ||
    (protocol.candidateCount
      ? native.transformedCaptures.count < protocol.candidateCount ||
        native.transformedCaptures.bytes < candidateBytes
      : native.transformedCaptures.count !== 0 ||
        native.transformedCaptures.bytes !== 0) ||
    native.nativeAcknowledgements !==
      (spec.write && spec.changed ? targets.length : 0) ||
    native.closedCensuses !== Number(census) ||
    native.closedCensusMembers !== (census ? originals.length : 0) ||
    !isDeepStrictEqual(
      native.providerRegistrations,
      census ? { physical: repository ? 2 : 1 } : {},
    )
  )
    issues.push(
      "native captures, providers, census or binding disagree with the fixture",
    );
  if (
    !isDeepStrictEqual(native.retainedIdentities, originalIdentities) ||
    !isDeepStrictEqual(native.candidateIdentities, candidateIdentities) ||
    !isDeepStrictEqual(
      native.acknowledgedBoundIdentities,
      acknowledgedIdentities,
    )
  )
    issues.push(
      "native retained, candidate or acknowledgement identities disagree with fixture membership",
    );
  if (
    sample.bodyOpens <
    sample.unrelatedBodyOpens + new Set(sample.openedTargets).size
  )
    issues.push(
      "aggregate open count contradicts the independent open witnesses",
    );
}

function basisMatches(event, operation, variant) {
  return (
    event.selectionBasis ===
    (operation !== "check" && variant === "candidate" ? "named" : undefined)
  );
}

const emptyDiagnosticDigest = createHash("sha256").digest("hex");

function fixtureDiagnosticDigest(finding) {
  if (!finding) return emptyDiagnosticDigest;
  const [severity, phase, messageId, ruleId, line, column, endLine, endColumn] =
    finding;
  // NFC references contain a transient native value ID. The worker binds
  // that commitment from the actual finding before reducing the source.
  if (phase === "lint") return null;
  return createHash("sha256")
    .update(
      // json-identity-contract: bytes; owner: selection benchmark; reason: Independently authored aggregate findings have this serialized native field order.
      JSON.stringify({
        type: "finding",
        severity,
        value: "0",
        phase,
        messageId,
        line,
        column,
        endLine,
        endColumn,
        arguments: {},
        ruleId,
      }),
    )
    .update("\n")
    .digest("hex");
}

function fixtureSourceDigests(spec, manifest, targets, candidateCount) {
  const repository = spec.scope === "repository";
  const originals = manifest.manifest
    .filter(
      ({ path }) => spec.exit !== 2 && (repository || targets.includes(path)),
    )
    .sort((left, right) =>
      left.path < right.path ? -1 : Number(left.path > right.path),
    );
  const checked = createHash("sha256");
  for (const { path, sha256, bytes } of originals) {
    const badSyntax = spec.adverse && path === sentinelName;
    let finding = null;
    if (badSyntax)
      finding = [
        "error",
        "syntax",
        "syntax",
        null,
        "1",
        "2",
        "1",
        "2",
        null,
        null,
        null,
        true,
      ];
    else if (spec.changed && targets.includes(path)) {
      if (spec.operation === "normalize") {
        const index = manifest.selected.findIndex(
          (member) => member.path === path,
        );
        const { raw, original, offset } = authoredNfcToken(index);
        const lines = original.subarray(0, offset).toString().split("\n");
        const line = String(lines.length);
        const column = Array.from(lines.at(-1)).length + 1;
        finding = [
          "error",
          "lint",
          "unnormalized",
          "json-quality/nfc-strings",
          line,
          String(column),
          line,
          String(column + Array.from(raw.toString()).length),
          "decoded-utf8",
          "value",
          true,
          true,
        ];
      } else {
        finding = [
          "error",
          "presentation",
          "format-contract",
          null,
          "1",
          "1",
          "1",
          "1",
          null,
          null,
          null,
          true,
        ];
      }
    }
    checked.update(
      // json-identity-contract: ordered-tuple; owner: selection benchmark; reason: Fixed source identity and terminal evidence fields match the worker's streamed tuple.
      JSON.stringify([
        path,
        String(bytes),
        sha256,
        true,
        !badSyntax,
        true,
        !badSyntax,
        true,
        !badSyntax && path !== protectedName,
        !badSyntax && finding?.[2] !== "format-contract",
        !badSyntax && finding?.[2] !== "unnormalized",
        "unassessed",
        repository ? false : null,
        path === protectedName ? true : null,
        !finding,
        !finding,
        finding ? "1" : "0",
        fixtureDiagnosticDigest(finding),
        finding,
      ]),
    );
  }
  const transformed = createHash("sha256");
  for (const path of candidateCount ? [...targets].sort() : []) {
    const { candidate } = manifest.selected.find(
      (member) => member.path === path,
    );
    transformed.update(
      // json-identity-contract: ordered-tuple; owner: selection benchmark; reason: Fixed candidate identity and terminal evidence fields match the worker's streamed tuple.
      JSON.stringify([
        path,
        String(candidate.bytes),
        candidate.sha256,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        "unassessed",
        null,
        null,
        true,
        true,
        "0",
        emptyDiagnosticDigest,
        null,
      ]),
    );
  }
  return {
    originals: checked.digest("hex"),
    candidates: transformed.digest("hex"),
  };
}

function implementationMatches(event, variant) {
  return Object.entries(report.subjects[variant].implementation).every(
    ([key, identity]) => event?.[key] === undefined || event[key] === identity,
  );
}

function fixtureEvents(
  sample,
  spec,
  manifest,
  call,
  root,
  variant,
  operation,
  protocol,
  issues,
) {
  const witness = sample.eventProtocol;
  const validateEvent = eventValidators.get(variant);
  const correlated = (event) =>
    validateEvent(event) &&
    event.requestId === call?.id &&
    event.schemaVersion === report.subjects[variant].eventSchemaVersion;
  if (witness?.schemaValid !== true || !correlated(sample.final))
    issues.push("output does not satisfy the measured subject event contract");
  if (
    report.subjects[variant].eventSchemaVersion === 7 &&
    witness?.commandValid !==
      (spec.exit === 2 &&
      witness?.opening === null &&
      witness?.commandValid === null
        ? null
        : true)
  )
    issues.push("output does not satisfy complete command evidence");
  const policy = policyProvenances.get(variant)(
    { kind: "repository-file", path: ".json-quality.json" },
    {
      sha256: manifest.policy.sha256,
      byteLength: String(manifest.policy.bytes),
    },
  );
  if (
    witness?.implementationValid !== true ||
    ![
      witness?.opening,
      witness?.executionTerminal,
      witness?.preflight,
      sample.final,
    ].every((event) => implementationMatches(event, variant)) ||
    (witness?.opening &&
      (sample.coreSourceInputsSha256 !==
        report.subjects[variant].implementation.coreSourceInputsSha256 ||
        witness.opening.coreSourceInputsSha256 !==
          report.subjects[variant].implementation.coreSourceInputsSha256 ||
        !Object.entries(policy).every(([key, value]) =>
          isDeepStrictEqual(witness.opening[key], value),
        )))
  )
    issues.push(
      "measured component or policy identity disagrees with frozen fixture inputs",
    );
  if (witness?.valid !== true || witness.first !== protocol.opening)
    issues.push("invalid event sequence witness");
  if (witness?.diagnosticMismatch !== null)
    issues.push(
      "native diagnostic digest disagrees with observed fixture findings",
    );
  const repository = spec.scope === "repository";
  const earlyRefusal = spec.exit === 2;
  const opening = witness?.opening;
  const targets = spec.targets ?? ["a.json"];
  const scopeMatches = (scope) =>
    scope?.kind === (repository ? "repository" : "selected-files") &&
    scope.policy === "repository" &&
    scope.completeRepositoryCheck === (repository && spec.check === true);
  if (
    !earlyRefusal &&
    (!correlated(opening) ||
      opening.type !== protocol.opening ||
      opening.root !== root ||
      opening.configurationOrigin?.kind !== "repository-file" ||
      opening.configurationOrigin.path !== ".json-quality.json" ||
      opening.configurationBytesSha256 !== manifest.policy.sha256 ||
      opening.configurationByteLength !== String(manifest.policy.bytes) ||
      !scopeMatches(opening.operationScope) ||
      opening.operation !== (variant === "candidate" ? operation : undefined) ||
      !basisMatches(opening, operation, variant) ||
      (!repository &&
        (opening.inputKind !== "physical" ||
          opening.selectedSourceCount !== String(targets.length))))
  )
    issues.push(
      "opening event disagrees with the fixture root, scope or target membership",
    );
  if (earlyRefusal && opening !== null)
    issues.push("protected refusal opened a command scope before admission");
  if (sample.final?.root !== undefined && sample.final.root !== root)
    issues.push("event root disagrees with the measured fixture");
  if (repository) {
    const terminal = witness?.executionTerminal;
    if (
      !correlated(terminal) ||
      !repositoryVerdict(
        terminal,
        manifest,
        operation,
        variant,
        root,
        !spec.adverse && !spec.changed,
      ) ||
      (spec.check && !isDeepStrictEqual(terminal, sample.final))
    )
      issues.push("incomplete or uncorrelated repository execution evidence");
  } else if (witness?.executionTerminal !== null)
    issues.push("selected route produced repository execution evidence");
  const digests = fixtureSourceDigests(
    spec,
    manifest,
    targets,
    protocol.candidateCount,
  );
  if (
    witness?.originalSourceSha256 !== digests.originals ||
    witness?.candidateSourceSha256 !== digests.candidates
  )
    issues.push(
      "source identities, terminal completion or findings disagree with the fixture",
    );
  const preflight = witness?.preflight;
  if (!spec.check && !spec.refusal) {
    if (
      !correlated(preflight) ||
      preflight.type !== "write-preflight" ||
      preflight.operation !== operation ||
      !basisMatches(preflight, operation, variant) ||
      ((variant === "candidate" || preflight.operationScope !== undefined) &&
        !scopeMatches(preflight.operationScope)) ||
      preflight.preflightComplete !== true ||
      preflight.selectedPathCount !== String(targets.length) ||
      preflight.changedPathCount !== String(spec.changed ? targets.length : 0)
    )
      issues.push(
        "write preflight disagrees with the requested operation or fixture counts",
      );
  } else if (preflight !== null)
    issues.push("verdict contains unexpected write preflight evidence");
}

function repositoryVerdict(final, manifest, operation, variant, root, passed) {
  return (
    final?.type === "execution-terminal" &&
    final.root === root &&
    final.operationScope?.kind === "repository" &&
    final.operationScope.policy === "repository" &&
    final.operationScope.completeRepositoryCheck === (operation === "check") &&
    basisMatches(final, operation, variant) &&
    (final.operation === operation ||
      (variant === "baseline" && final.operation === undefined)) &&
    final.code === undefined &&
    final.contractSatisfied === passed &&
    final.qualityPassed === passed &&
    final.diagnosticsComplete === true &&
    final.sourceObservationsComplete === true &&
    final.inventoryComplete === true &&
    final.linkedExpectationsComplete === true &&
    final.domainComplete === false &&
    final.inventoryMemberCount === String(manifest.manifest.length) &&
    final.excludedSourceCount === "0" &&
    final.prunedDirectoryCount === "0"
  );
}

function authoredNfcToken(index) {
  const { original } = targetFixture(
    index ? 0 : options.payloadBytes,
    true,
    index,
    "normalize",
  );
  const raw = Buffer.from('"e\u0301"');
  const offset = original.indexOf(raw);
  assert.notEqual(offset, -1, "NFC fixture must contain the original spelling");
  return { original, raw, offset };
}

function normalizationWitness(spec, index, fixture) {
  const digest = createHash("sha256");
  if (!spec.changed) return { changes: [], sha256: digest.digest("hex") };
  const { raw, offset } = authoredNfcToken(index);
  const decoded = Buffer.from("e\u0301");
  const normalized = Buffer.from("é");
  const change = {
    sourceByteOffset: String(offset),
    rawByteLength: String(raw.length),
    valueKind: "string",
    pointer: "/label",
    decodedByteLength: String(decoded.length),
    decodedSha256: identify(decoded).sha256,
    normalizedByteLength: String(normalized.length),
    normalizedSha256: identify(normalized).sha256,
  };
  for (const value of Object.values(change))
    digest
      .update(String(Buffer.byteLength(value)))
      .update(":")
      .update(value);
  return {
    changes: [
      {
        ...change,
        sourceByteLength: String(fixture.original.bytes),
        sourceSha256: fixture.original.sha256,
      },
    ],
    sha256: digest.digest("hex"),
  };
}

function fixtureEffects(
  sample,
  spec,
  variant,
  manifest,
  call,
  protocol,
  targets,
  operation,
  issues,
) {
  const validator = eventValidators.get(variant);
  const eventMatches = (event, type, path) =>
    validator(event) &&
    event.type === type &&
    event.path === path &&
    event.requestId === call?.id &&
    event.schemaVersion === report.subjects[variant].eventSchemaVersion &&
    implementationMatches(event, variant) &&
    (event.operationScope === undefined ||
      (event.operationScope.kind ===
        (spec.scope === "selected" ? "selected-files" : "repository") &&
        event.operationScope.policy === "repository" &&
        event.operationScope.completeRepositoryCheck === false));
  const identityMatches = (observed, expected) =>
    observed?.sha256 === expected.sha256 &&
    observed?.byteLength === String(expected.bytes);
  const projected = protocol.candidateCount ? targets : [];
  const delivered = !spec.refusal && !spec.check ? projected : [];
  const written = spec.write && spec.changed ? delivered : [];
  const formatted = !spec.write && operation === "format" ? delivered : [];
  const normalized = !spec.write && operation === "normalize" ? delivered : [];
  for (const [actual, expected] of [
    [sample.deliveredCandidates, projected],
    [sample.written, written],
    [sample.candidates ?? {}, formatted],
    [sample.normalizationChanges, normalized],
  ]) {
    if (
      !record(actual) ||
      !isDeepStrictEqual(Object.keys(actual).sort(), [...expected].sort())
    )
      issues.push(
        "transform records disagree with the expected fixture membership",
      );
  }
  for (const name of projected) {
    const index = manifest.selected.findIndex((member) => member.path === name);
    const fixture = manifest.selected[index];
    const candidate = sample.deliveredCandidates?.[name];
    const changed =
      fixture.original.sha256 !== fixture.candidate.sha256 ||
      fixture.original.bytes !== fixture.candidate.bytes;
    if (
      !eventMatches(candidate, "source", name) ||
      candidate.scope !== "candidate" ||
      !identityMatches(candidate?.source, fixture.candidate) ||
      !identityMatches(candidate, fixture.candidate) ||
      (variant === "candidate" &&
        (candidate.candidateKind !== "physical" ||
          candidate.sourceSha256 !== fixture.original.sha256 ||
          candidate.sourceByteLength !== String(fixture.original.bytes) ||
          candidate.changed !== changed)) ||
      !identityMatches(
        sample.native.candidateIdentities[name],
        fixture.candidate,
      ) ||
      !identityMatches(sample.native.retainedIdentities[name], fixture.original)
    )
      issues.push(
        "candidate and native original or bound bytes disagree for " + name,
      );
    if (written.includes(name)) {
      const effect = sample.written?.[name];
      if (
        !eventMatches(effect, "written", name) ||
        effect.operation !== operation ||
        !identityMatches(effect, fixture.candidate) ||
        !identityMatches(
          sample.native.acknowledgedBoundIdentities[name],
          fixture.candidate,
        )
      )
        issues.push(
          "write acknowledgement operation or bytes disagree for " + name,
        );
    }
    if (formatted.includes(name)) {
      const preview = sample.candidates?.[name];
      if (
        !eventMatches(preview, "format-preview-change", name) ||
        preview.operation !== operation ||
        preview.changed !== changed ||
        preview.sourceSha256 !== fixture.original.sha256 ||
        preview.sourceByteLength !== String(fixture.original.bytes) ||
        preview.candidateSha256 !== fixture.candidate.sha256 ||
        preview.candidateByteLength !== String(fixture.candidate.bytes)
      )
        issues.push(
          "format preview change or source identities disagree for " + name,
        );
    }
    if (normalized.includes(name)) {
      const expected = normalizationWitness(spec, index, fixture);
      const changes = sample.normalizationChanges?.[name];
      if (
        candidate?.normalizationChangesSha256 !== expected.sha256 ||
        !Array.isArray(changes) ||
        changes.length !== expected.changes.length ||
        changes.some(
          (change, i) =>
            !eventMatches(change, "normalization-preview-change", name) ||
            change.operation !== operation ||
            !Object.entries(expected.changes[i]).every(
              ([key, value]) => change[key] === value,
            ),
        )
      )
        issues.push(
          "NFC preview span or sequence digest disagrees for " + name,
        );
    }
  }
}

function validate(sample, spec, variant, manifest, actual, call, root) {
  const issues = [];
  const targets = spec.targets ?? ["a.json"];
  const expectedExit = spec.exit ?? 0;
  const operation = spec.check ? "check" : (spec.operation ?? "format");
  if (!record(sample) || !observationCounters(sample, spec))
    return ["invalid observation counter or measurement shape"];
  if (selectionCallState(sample, spec.scope === "selected") !== "ready")
    issues.push("Worker stop or incomplete continuation evidence");
  if (!milliseconds(sample.commandMs)) issues.push("Invalid command duration");
  if (sample.exit !== expectedExit)
    issues.push("expected exit " + expectedExit + ", observed " + sample.exit);
  if (sample.scratchSettled !== true || sample.scratchSampleError !== null)
    issues.push("scratch did not settle cleanly");
  if (
    !call ||
    sample.id !== call.id ||
    !isDeepStrictEqual(sample.argv, call.argv) ||
    sample.final?.requestId !== call.id ||
    sample.final?.schemaVersion !==
      report.subjects[variant].eventSchemaVersion ||
    sample.eventCounts[sample.final?.type] !== 1 ||
    sample.eventIdMismatch !== false ||
    sample.eventParseComplete !== true ||
    sample.stdoutEventBytes === 0 ||
    !/^[0-9a-f]{64}$/u.test(sample.stdoutEventSha256)
  )
    issues.push("invalid output request identity or framing");
  const protocol = fixtureProtocol(spec, manifest, targets);
  fixtureNative(sample, spec, manifest, targets, protocol, issues);
  if (
    !isDeepStrictEqual(sample.eventCounts, protocol.eventCounts) ||
    sample.candidateCount !== protocol.candidateCount ||
    sample.final?.type !== protocol.finalType
  )
    issues.push("event inventory disagrees with the fixture protocol");
  fixtureEvents(
    sample,
    spec,
    manifest,
    call,
    root,
    variant,
    operation,
    protocol,
    issues,
  );
  fixtureReads(sample, spec, manifest, targets, issues);
  if (sample.workerStarts > 0)
    issues.push("observer cannot see worker isolate file access");
  if (sample.progressError !== null)
    issues.push("progress observer failed: " + sample.progressError);
  if (!spec.check) {
    const scope = sample.final?.operationScope;
    if (
      sample.final?.operation !== operation ||
      scope?.kind !==
        (spec.scope === "selected" ? "selected-files" : "repository") ||
      scope.policy !== "repository" ||
      scope.completeRepositoryCheck !== false ||
      !basisMatches(sample.final, operation, variant)
    )
      issues.push("wrong transform operation or scope");
  }
  if (spec.refusal) {
    if (
      (variant === "candidate" ? sample.final?.code : sample.final?.message) !==
      spec.refusal
    )
      issues.push("unexpected refusal reason");
    if (
      expectedExit === 1 &&
      (sample.final?.complete !== true ||
        sample.final.preflightComplete !== false ||
        sample.final.sourceObservationsComplete !== true ||
        sample.final.message !== spec.refusal ||
        sample.final.selectedPathCount !== undefined ||
        sample.final.changedPathCount !== undefined)
    )
      issues.push(
        "malformed peer did not produce the complete refused preflight",
      );
    if (
      expectedExit === 2 &&
      (sample.final?.stage !== "preflight" || sample.final.truncated !== false)
    )
      issues.push(
        "protected input did not produce the expected preflight failure",
      );
  }
  if (!isDeepStrictEqual(sample.git, expectedGit(spec, variant, targets, root)))
    issues.push(
      "Git subprocess metadata, exits or pipe measurements disagree with the fixture",
    );
  if (sample.childStarts !== sample.git.length + sample.otherProcessStarts)
    issues.push("observed child starts disagree with the subprocess inventory");
  const expectedFailureDeliveries =
    spec.exit === 2 && sample.eventProtocol?.commandValid === null ? 1 : 0;
  if (
    sample.otherProcessStarts !== sample.failureDeliveryStarts ||
    sample.failureDeliveryStarts !== expectedFailureDeliveries
  )
    issues.push(spec.scope + " route launched an unexplained subprocess");
  if (spec.scope === "selected") {
    const peers = [
      ...sample.openedTargets,
      ...Object.keys(sample.targetBodyReadBytes),
    ].filter(
      (name) =>
        manifest.manifest.some((member) => member.path === name) &&
        name !== ".json-quality.json" &&
        !targets.includes(name),
    );
    if (peers.length)
      issues.push("selected route opened an unrequested fixture peer");
    if (
      sample.unrequestedFixtureOpens !== 0 ||
      sample.unrelatedBodyOpens !== 0 ||
      sample.unrelatedBodyReadBytes !== 0 ||
      sample.dataDirectories.length !== 0
    )
      issues.push(
        "selected route opened unrelated data or traversed the data tree",
      );
    if (
      spec.standalone &&
      (sample.gitUnavailable !== true ||
        sample.git.length ||
        sample.otherProcessStarts)
    )
      issues.push("standalone selected route launched a process");
  }
  fixtureEffects(
    sample,
    spec,
    variant,
    manifest,
    call,
    protocol,
    targets,
    operation,
    issues,
  );
  if (expectedExit === 0 && !spec.check) {
    if (
      sample.final?.complete !== true ||
      sample.final.preflightComplete !== true ||
      sample.final.sourceObservationsComplete !== true ||
      (spec.write && sample.final.writesComplete !== true)
    )
      issues.push("missing complete " + protocol.finalType);
    if (
      sample.final?.code !== undefined ||
      sample.final?.qualityPassed !== true ||
      sample.final?.findingCount !== "0" ||
      sample.final?.selectedPathCount !== String(targets.length) ||
      sample.final?.changedPathCount !==
        String(spec.changed ? targets.length : 0)
    )
      issues.push("transform operation or counts disagree with fixture");
    if (spec.write) {
      const expected = spec.changed ? targets : [];
      if (
        sample.final?.writtenPathCount !== String(expected.length) ||
        !isDeepStrictEqual(
          [...sample.replacements].sort(),
          [...expected].sort(),
        )
      )
        issues.push("observed replacements differ from changed targets");
    }
  }
  if (spec.check) {
    const final = sample.final;
    if (spec.scope === "repository") {
      if (
        !repositoryVerdict(
          final,
          manifest,
          "check",
          variant,
          root,
          expectedExit === 0,
        )
      )
        issues.push("missing complete check verdict in the expected scope");
    } else {
      if (
        final?.type !== "selection-terminal" ||
        final.operationScope?.kind !== "selected-files" ||
        final.operationScope.policy !== "repository" ||
        final.operationScope.completeRepositoryCheck !== false ||
        ((variant === "candidate" || final.operation !== undefined) &&
          final.operation !== "check") ||
        final.code !== undefined ||
        final.contractSatisfied !== true ||
        final.qualityPassed !== true ||
        final.diagnosticsComplete !== true ||
        final.sourceObservationsComplete !== true ||
        final.complete !== true ||
        final.inputKind !== "physical" ||
        final.policyObservationComplete !== true ||
        final.inputComplete !== undefined ||
        (final.findingCount !== undefined &&
          final.findingCount !== String(protocol.eventCounts.finding ?? 0))
      )
        issues.push("missing complete check verdict in the expected scope");
      if (
        final?.selectedSourceCount !== String(targets.length) ||
        final?.completedSourceCount !== String(targets.length)
      )
        issues.push("selected check did not establish exact membership");
    }
  }
  if (!spec.write && sample.replacements.length)
    issues.push("non-write route replaced files");
  for (const [path, digest] of Object.entries(actual)) {
    const member = manifest.manifest.find((entry) => entry.path === path);
    const written = spec.write && expectedExit === 0 && targets.includes(path);
    const expected = written
      ? manifest.selected.find((entry) => entry.path === path).candidate
      : member;
    if (digest.sha256 !== expected.sha256)
      issues.push("unexpected destination bytes for " + path);
  }
  return issues;
}
async function removeOwnedScope(scope) {
  const verified = await realpath(scope);
  assert.equal(verified, scope);
  assert.equal(dirname(verified), scratchParent);
  assert.ok(!relative(scratchParent, verified).startsWith(".."));
  await rm(verified, { recursive: true, force: true });
}
let shared;
async function moveCorpus(source, destination) {
  assert.equal(await realpath(source), source);
  assert.equal(await realpath(dirname(destination)), dirname(destination));
  for (const path of [source, destination]) {
    const child = relative(scratchParent, path);
    assert.ok(
      child &&
        !child.startsWith("..") &&
        resolve(scratchParent, child) === path,
    );
  }
  await rename(source, destination);
}

// Recover a joined report only after complete inherited failure objects.
// Quotes and escapes inside those objects cannot introduce a report.
function joinedWorkerMarker(line) {
  if (!line.startsWith("{")) return -1;
  let start = 0,
    depth = 0,
    quoted = false;
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if (quoted && character === "\\") index++;
    else if (character === '"') quoted = !quoted;
    else if (!quoted && character === "{") depth++;
    else if (!quoted && character === "}" && --depth === 0) {
      let offset = index + 1;
      try {
        if (JSON.parse(line.slice(start, offset)).type !== "failure") return -1;
      } catch {
        return -1;
      }
      // Permit JSON whitespace during recovery. Admission still requires
      // the original LF framing.
      while (/[ \t\r]/u.test(line[offset] ?? "")) offset++;
      if (line.startsWith(marker, offset)) return offset;
      if (line[offset] !== "{") return -1;
      start = offset;
      index = offset - 1;
    }
  }
  return -1;
}

function recoverWorkerReport(lines, calls) {
  const invocationWeight = calls.length + 1;
  const completeScore = invocationWeight * invocationWeight;
  let best,
    bestScore = -1,
    malformed;
  for (const [boundary, line] of lines.entries()) {
    const offset = line.startsWith(marker) ? 0 : joinedWorkerMarker(line);
    if (offset < 0) continue;
    try {
      const measured = JSON.parse(line.slice(offset + marker.length));
      assert.ok(Array.isArray(measured), "Expected worker observations");
      const report = { boundary, offset, measured };
      let matchingIds = 0,
        matchingInvocations = 0;
      for (const [index, call] of calls.entries()) {
        const sample = measured[index];
        if (sample?.id !== call.id) continue;
        matchingIds++;
        if (isDeepStrictEqual(sample.argv, call.argv)) matchingInvocations++;
      }
      const score =
        matchingInvocations === calls.length && measured.length === calls.length
          ? completeScore
          : matchingInvocations * invocationWeight + matchingIds;
      // Prefer exact invocations over request IDs alone. Keep the first
      // report on a tie: the surplus framing still withholds timing credit.
      if (score === completeScore) return report;
      if (score > bestScore) {
        best = report;
        bestScore = score;
      }
    } catch (error) {
      malformed ??= error;
    }
  }
  if (best) return best;
  throw malformed ?? new Error("Missing worker report");
}

async function verifyDataRoot(root, fixture) {
  assert.ok(
    (await lstat(root)).isDirectory(),
    "Nonregular benchmark data root",
  );
  const expected = new Map(
    fixture.manifest.map(({ path }) => {
      const [name, child] = path.split("/", 2);
      return [name, child === undefined ? "file" : "directory"];
    }),
  );
  if (fixture.git) expected.set(".git", "directory");
  const observed = (await readdir(root, { withFileTypes: true }))
    .map((entry) => [
      entry.name,
      entry.isDirectory()
        ? "directory"
        : entry.isFile()
          ? "file"
          : "nonregular",
    ])
    .sort();
  const names = [...expected].sort();
  return {
    status: isDeepStrictEqual(observed, names) ? "passed" : "failed",
    expected: names,
    observed,
  };
}

async function runCase(variant, source, spec, repetition) {
  const scope = await mkdtemp(join(scratchParent, "json-selection-benchmark-"));
  const root = join(scope, "data");
  const scratch = join(scope, "product-temp");
  const wrapperScratch = join(scope, "observer-temp");
  const home = join(scope, "git-home");
  const run = {
    variant,
    case: spec.name,
    repetition,
    samples: [],
    issues: [],
    corpusVerification: { status: "unobserved" },
    dataRootVerification: { status: "unobserved" },
  };
  let attached = false;
  let safeToRemove = true;
  let receipt;
  report.trials.push(run);
  process.stderr.write(
    "selection benchmark: " +
      variant +
      " " +
      spec.name +
      " repetition " +
      (repetition + 1) +
      "\n",
  );
  try {
    await Promise.all([
      mkdir(root),
      mkdir(scratch),
      mkdir(wrapperScratch),
      mkdir(home),
    ]);
    const setup = performance.now();
    const unrelated = join(root, "unrelated");
    if (shared) {
      await moveCorpus(shared.data, unrelated);
      attached = true;
    }
    const manifest = await makeSelectionFixture(root, {
      ...options,
      changed: spec.changed,
      changedPeer: spec.changed && spec.targets?.includes("eligible-peer.json"),
      adverse: spec.adverse,
      git: !spec.standalone,
      operation: spec.operation ?? "format",
      attachedCorpus: shared?.manifest,
    });
    run.setupMs = performance.now() - setup;
    if (shared) {
      const { manifest: members, ...details } = manifest;
      run.fixture = {
        ...details,
        reusedCorpus: true,
        manifest: members.filter(
          (member) =>
            !member.path.startsWith("unrelated/") ||
            member.path === sentinelName,
        ),
      };
    } else run.fixture = manifest;
    const calls = Array.from({ length: spec.write ? 1 : 2 }, (_, index) => {
      const id = [variant, spec.name, repetition, index].join("-");
      return {
        id,
        argv: invocation(spec, variant, root, id),
        selected: spec.scope === "selected",
        unrelatedFiles: options.unrelatedFiles,
        schemaVersion: report.subjects[variant].eventSchemaVersion,
        implementation: report.subjects[variant].implementation,
        targets: spec.targets ?? ["a.json"],
      };
    });
    const direct = [
      worker,
      source,
      root,
      scratch,
      JSON.stringify(calls),
      String(Boolean(spec.standalone)),
      progressPath,
    ];
    const command = [
      treeObserver,
      "--timeout",
      "180",
      "--",
      process.execPath,
      ...direct,
    ];
    await verifyInputs(variant, source);
    const began = performance.now();
    // Child-only scratch overrides. The wrapper runs with its own
    // supervisor scratch; the product sees the private directory below.
    const environment = {
      ...fixtureEnvironment(),
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: home,
      TEMP: wrapperScratch,
      TMP: wrapperScratch,
      TMPDIR: wrapperScratch,
      NODE_DISABLE_COMPILE_CACHE: "1",
    };
    safeToRemove = false;
    const child = spawnSync(values.python, command, {
      cwd: root,
      env: environment,
      encoding: "utf8",
      windowsHide: true,
      timeout: 255000,
      maxBuffer: 8 * 1024 * 1024,
    });
    run.wallMs = performance.now() - began;
    run.observerExit = child.status;
    run.observerSignal = child.signal;
    safeToRemove = supervisorNeverStarted(child);
    receipt = supervisorReceipt(child);
    const { tree, workloadOutput, failure } = receipt;
    if (!tree) throw failure;
    run.processDomain = tree;
    const { stdout: outputText, stderr } = workloadOutput;
    let recovered, lines;
    try {
      assert.equal(
        typeof outputText,
        "string",
        "Missing selection workload output",
      );
      lines = outputText.split("\n");
      recovered = recoverWorkerReport(lines, calls);
    } catch (error) {
      throw failure ?? error;
    }
    const { boundary, offset, measured } = recovered;
    // Keep every available observation in the denominator even if the
    // inherited failure channel or a later independent check is invalid.
    // Until admission completes these samples cannot contribute timings.
    run.samples = measured.map((sample, index) => ({
      ...(record(sample) ? sample : { observation: sample }),
      temperature: index ? "warm-process" : "new-process",
      selectedReadAmplification: null,
      nativeRetainedAmplification: null,
      issues: ["Worker observation did not complete admission"],
    }));
    if (failure) throw failure;
    assert.equal(typeof stderr, "string", "Missing selection workload stderr");
    // Both witnesses bound the same launches. A smaller declared total
    // cannot hide processes already present in the child inventory.
    const observedChildStarts = measured.reduce((total, sample) => {
      if (
        !count(sample?.childStarts) ||
        !Array.isArray(sample.git) ||
        !count(sample.otherProcessStarts) ||
        !count(sample.failureDeliveryStarts)
      )
        return NaN;
      const observed =
        sample.git.length +
        Math.max(sample.otherProcessStarts, sample.failureDeliveryStarts);
      return total + Math.max(sample.childStarts, observed);
    }, 0);
    validateProcessDomain(tree, process.platform, stderr, observedChildStarts);
    // The calls run serially inside the worker. Valid durations provide a
    // lower bound even when a sibling timing is missing or malformed.
    const serializedCommandMs = measured.reduce(
      (total, sample) =>
        total + (milliseconds(sample?.commandMs) ? sample.commandMs : 0),
      0,
    );
    assert.ok(
      milliseconds(run.wallMs) &&
        serializedCommandMs <= tree.elapsedMs &&
        tree.elapsedMs <= run.wallMs,
      "Selection timing exceeds the enclosing process observation",
    );
    // The worker deliberately stops before the warm call after an invalid
    // stream or failed isolation check. Keep its specific adverse observation
    // when the prefix belongs to this fixture, without crediting the trial.
    const selected = spec.scope === "selected";
    const stopIndex = measured.findIndex(
      (sample) => selectionCallState(sample, selected) !== "ready",
    );
    assert.ok(
      stopIndex === -1 || stopIndex === measured.length - 1,
      "Observation follows a worker stop or lacks continuation evidence",
    );
    const stopped = selectionCallState(measured.at(-1), selected) === "stopped";
    assert.ok(
      (measured.length === calls.length ||
        (measured.length > 0 && measured.length < calls.length && stopped)) &&
        measured.every(
          (sample, index) =>
            sample?.id === calls[index].id &&
            isDeepStrictEqual(sample.argv, calls[index].argv),
        ),
      "Worker receipt differs from the planned selection calls",
    );
    if (measured.length !== calls.length)
      run.issues.push("Probe stopped before all planned calls were observed");
    // Neither two success strings nor a parsed worker array authorize
    // disposal. The outer process and its full domain receipt must agree.
    safeToRemove = true;
    try {
      run.dataRootVerification = await verifyDataRoot(root, manifest);
    } catch (error) {
      run.dataRootVerification = { status: "failed", error: error.message };
    }
    assert.equal(offset, 0, "Missing LF after inherited failure");
    assert.ok(outputText.endsWith("\n"), "Incomplete worker report line");
    assert.ok(
      lines.length === boundary + 2 && lines[boundary + 1] === "",
      "Unexpected output after the worker report",
    );
    const inherited = new Map();
    for (const line of lines.slice(0, boundary)) {
      const event = JSON.parse(line);
      assert.equal(event.type, "failure");
      assert.ok(
        calls.some(({ id }) => id === event.requestId),
        "Unknown failure request",
      );
      assert.ok(!inherited.has(event.requestId), "Duplicate inherited failure");
      inherited.set(event.requestId, {
        event,
        bytes: Buffer.from(line + "\n"),
      });
    }
    assert.equal(
      run.dataRootVerification.status,
      "passed",
      "Unexpected data-root inventory after quiescence",
    );
    const actual = Object.fromEntries(
      await Promise.all(
        [
          "a.json",
          "eligible-peer.json",
          protectedName,
          ".json-quality.json",
        ].map(async (path) => [
          path,
          identify(await readFile(join(root, path))),
        ]),
      ),
    );
    run.actual = actual;
    if (spec.write && (spec.exit ?? 0) === 0) {
      const names = spec.targets ?? ["a.json"];
      for (const [index, path] of ["a.json", "eligible-peer.json"].entries()) {
        if (!names.includes(path)) continue;
        const { candidate } = targetFixture(
          index ? 0 : options.payloadBytes,
          spec.changed,
          index,
          spec.operation ?? "format",
        );
        if (!(await readFile(join(root, path))).equals(candidate))
          run.issues.push("Actual replacement bytes disagree for " + path);
      }
    }
    for (const [index, sample] of measured.entries()) {
      const call = calls[index];
      const delivered = inherited.get(call?.id);
      if (
        delivered &&
        sample?.id === call.id &&
        sample.exit === 2 &&
        sample.stdoutEventBytes === 0 &&
        sample.final === undefined &&
        record(sample.eventCounts) &&
        Object.keys(sample.eventCounts).length === 0
      ) {
        sample.final = delivered.event;
        sample.eventCounts.failure = 1;
        if (sample.eventProtocol?.first === null)
          sample.eventProtocol.first = "failure";
        sample.stdoutEventBytes = delivered.bytes.length;
        sample.stdoutEventSha256 = identify(delivered.bytes).sha256;
        inherited.delete(sample.id);
      }
      const issues = validate(
        sample,
        spec,
        variant,
        manifest,
        actual,
        call,
        root,
      );
      const selectedInputBytes = manifest.manifest
        .filter((member) => (spec.targets ?? ["a.json"]).includes(member.path))
        .reduce((total, member) => total + member.bytes, 0);
      const selectedReads = call?.targets.map(
        (name) => sample?.targetBodyReadBytes?.[name],
      );
      const selectedCapturedBytes = selectedReads?.every(
        (bytes) => count(bytes) && bytes > 0,
      )
        ? selectedReads.reduce((total, bytes) => total + bytes, 0)
        : null;
      const nativeRetained = sample?.native?.retainedPhysical?.bytes;
      run.samples[index] = {
        ...(record(sample) ? sample : { observation: sample }),
        temperature: index ? "warm-process" : "new-process",
        selectedInputBytes,
        selectedReadAmplification:
          selectedInputBytes && count(selectedCapturedBytes)
            ? selectedCapturedBytes / selectedInputBytes
            : null,
        nativeRetainedAmplification:
          selectedInputBytes && count(nativeRetained)
            ? nativeRetained / selectedInputBytes
            : null,
        issues,
      };
    }
    assert.equal(inherited.size, 0, "Unmatched inherited output");
    // The supervisor has proved quiescence. Read unrelated data only after
    // the timed calls, and require full readback before credit or reuse.
    const verification = performance.now();
    run.corpusVerification.status = "failed";
    try {
      const { sentinel, ...verified } = await verifyUnrelatedCorpus(
        unrelated,
        manifest.manifest.filter(({ path }) => path.startsWith("unrelated/")),
      );
      actual[sentinelName] = sentinel;
      Object.assign(run.corpusVerification, verified, { status: "passed" });
    } finally {
      run.corpusVerification.elapsedMs = performance.now() - verification;
    }
    await verifyInputs(variant, source);
  } catch (error) {
    run.issues.push(error.message);
  } finally {
    const clean =
      !run.issues.length &&
      run.samples.every((sample) => !sample.issues.length);
    try {
      if (attached && clean && safeToRemove) {
        assert.equal(
          await realpath(join(root, "unrelated")),
          join(root, "unrelated"),
        );
        await unlink(join(root, sentinelName));
        await moveCorpus(join(root, "unrelated"), shared.data);
        attached = false;
      }
      if (safeToRemove) await removeOwnedScope(scope);
      else run.retainedScratch = scope;
    } catch (error) {
      run.issues.push("Fixture cleanup failed: " + error.message);
      run.retainedScratch = scope;
    }
    // An unsuccessful trial can leave the shared bytes inside its own
    // scope. Removing the now-empty shared directory cannot retire them.
    if (attached && run.retainedScratch) {
      const reason = "Shared corpus retained in the trial fixture";
      report.sharedCorpus.retainedScratch = run.retainedScratch;
      report.sharedCorpus.cleanupError = reason;
      report.failure ??= reason;
    }
    try {
      const { bavail, bsize } = await statfs(scratchParent, { bigint: true });
      assert.ok(
        typeof bavail === "bigint" &&
          bavail >= 0n &&
          typeof bsize === "bigint" &&
          bsize > 0n,
        "Invalid free-space counters",
      );
      const available = bavail * bsize;
      run.freeBytesAfterCleanup = String(available);
      if (available < BigInt(options.scratchReserveBytes))
        run.issues.push("Insufficient reserve after cleanup");
    } catch (error) {
      run.issues.push(
        "Final storage observation failed: " +
          (error?.message ?? String(error)),
      );
    }
    if (receipt && (!clean || run.issues.length)) {
      run.supervisorOutput = receipt.supervisorOutput;
      if (receipt.workloadOutput) run.workloadOutput = receipt.workloadOutput;
    }
  }
  return run;
}
try {
  await writeFile(progressPath, "", { flag: "wx" });
  if (values["selected-only"] && options.unrelatedFiles) {
    const scope = await mkdtemp(join(scratchParent, "json-selection-corpus-"));
    shared = { scope, data: join(scope, "raw") };
    await mkdir(shared.data);
    const began = performance.now();
    shared.manifest = await makeUnrelatedCorpus(shared.data, options);
    report.sharedCorpus = {
      setupMs: performance.now() - began,
      manifest: shared.manifest,
    };
  }
  trialLoop: for (let repetition = 0; repetition < repetitions; repetition++) {
    // Alternate subject order under matched spec/fixture inputs.
    const order = repetition % 2 ? [...variants].reverse() : variants;
    for (const spec of cases[values.mode]) {
      if (values["selected-only"] && spec.scope !== "selected") continue;
      for (const [variant, source] of order) {
        if (
          variant === "candidate" ||
          spec.scope === "repository" ||
          spec.check
        ) {
          const run = await runCase(variant, source, spec, repetition);
          if (
            run.issues.length ||
            run.samples.some((sample) => sample.issues.length)
          ) {
            report.stopped = { variant, case: spec.name, repetition };
            break trialLoop;
          }
        }
      }
    }
  }
} catch (error) {
  report.failure = error.message;
} finally {
  if (shared) {
    try {
      await removeOwnedScope(shared.scope);
    } catch (error) {
      const reason =
        "Shared corpus cleanup failed: " + (error?.message ?? String(error));
      report.sharedCorpus ??= {};
      if (report.sharedCorpus.retainedScratch) {
        report.sharedCorpus.retainedDirectory = shared.scope;
        report.sharedCorpus.directoryCleanupError = reason;
      } else {
        report.sharedCorpus.retainedScratch = shared.scope;
        report.sharedCorpus.cleanupError = reason;
      }
      report.failure ??= reason;
    }
  }
  report.summaries = Object.values(
    Object.groupBy(
      report.trials.flatMap((trial) =>
        trial.samples.map((sample) => ({
          variant: trial.variant,
          case: trial.case,
          temperature: sample.temperature,
          commandMs: sample.commandMs,
          passed:
            !report.failure &&
            trial.issues.length === 0 &&
            sample.issues.length === 0,
        })),
      ),
      (sample) =>
        JSON.stringify([sample.variant, sample.case, sample.temperature]),
    ),
  ).map((group) => {
    const times = group
      .filter((sample) => sample.passed)
      .map((sample) => sample.commandMs)
      .sort((a, b) => a - b);
    const middle = Math.floor(times.length / 2);
    return {
      variant: group[0].variant,
      case: group[0].case,
      temperature: group[0].temperature,
      observed: group.length,
      accepted: times.length,
      minimumMs: times[0] ?? null,
      medianMs:
        times.length === 0
          ? null
          : times.length % 2
            ? times[middle]
            : times[middle - 1] + (times[middle] - times[middle - 1]) / 2,
      maximumMs: times.at(-1) ?? null,
    };
  });
  await writeFile(output, JSON.stringify(report, null, 2) + "\n", {
    flag: "wx",
  });
}
if (
  report.failure ||
  report.trials.some(
    (trial) =>
      trial.issues.length ||
      trial.samples.some((sample) => sample.issues.length),
  )
)
  process.exitCode = 1;
