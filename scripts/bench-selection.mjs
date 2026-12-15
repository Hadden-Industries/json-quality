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
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  fixtureEnvironment,
  identify,
  makeSelectionFixture,
  makeUnrelatedCorpus,
  protectedName,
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
      "Instrumented public CLI call. New Node process on the first observation, warm JS imports on the second. Filesystem caches are uncontrolled. Real subprocess launch and fixture creation excluded from commandMs.",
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
for (const [variant, source] of variants) {
  report.subjects[variant] = await subjectIdentity(source);
  const cohort = JSON.parse(
    await readFile(join(source, "schemas/contract-cohort.json"), "utf8"),
  );
  assert.ok(
    Number.isSafeInteger(cohort.eventSchemaVersion) &&
      cohort.eventSchemaVersion > 0,
  );
  report.subjects[variant].eventSchemaVersion = cohort.eventSchemaVersion;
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
      "otherProcessStarts",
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

function validate(sample, spec, variant, manifest, actual, call) {
  const issues = [];
  const targets = spec.targets ?? ["a.json"];
  const expectedExit = spec.exit ?? 0;
  const operation = spec.operation ?? "format";
  if (!record(sample) || !observationCounters(sample, spec))
    return ["invalid observation counter or measurement shape"];
  if (!Number.isFinite(sample.commandMs) || sample.commandMs < 0)
    issues.push("Invalid command duration");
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
  if (sample.workerStarts > 0)
    issues.push("observer cannot see worker isolate file access");
  if (sample.progressError !== null)
    issues.push("progress observer failed: " + sample.progressError);
  if (spec.refusal) {
    if (
      (variant === "candidate" ? sample.final?.code : sample.final?.message) !==
      spec.refusal
    )
      issues.push("unexpected refusal reason");
    if (
      expectedExit === 1 &&
      (sample.final?.type !== "format-preview-terminal" ||
        sample.final.preflightComplete !== false ||
        sample.final.sourceObservationsComplete !== true)
    )
      issues.push("malformed peer did not produce the refused preflight");
  }
  if (spec.scope === "selected") {
    const captured = expectedExit === 2 ? [] : targets;
    const expectedBytes = captured.reduce(
      (total, path) =>
        total + manifest.manifest.find((member) => member.path === path).bytes,
      manifest.policy.bytes,
    );
    if (
      sample.native.originalCaptures.count !== 1 + captured.length ||
      sample.native.originalCaptures.bytes !== expectedBytes
    )
      issues.push("original captures differ from the policy and named inputs");
    if (
      Object.entries(sample.native.providerRegistrations).some(
        ([kind, count]) => kind !== "physical" && count > 0,
      )
    )
      issues.push("selected route registered nonphysical providers");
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
  if (
    spec.scope === "repository" &&
    sample.unrelatedSentinelBodyReadBytes === 0
  )
    issues.push(
      "repository control did not independently read the sentinel body",
    );
  if (expectedExit === 0 && !spec.check) {
    const final = spec.write
      ? "write-terminal"
      : operation === "normalize"
        ? "normalization-preview-terminal"
        : "format-preview-terminal";
    if (
      sample.final?.type !== final ||
      sample.final.complete !== true ||
      sample.final.preflightComplete !== true ||
      sample.final.sourceObservationsComplete !== true ||
      (spec.write && sample.final.writesComplete !== true)
    )
      issues.push("missing complete " + final);
    if (
      sample.final?.operationScope?.kind !==
        (spec.scope === "selected" ? "selected-files" : "repository") ||
      sample.final.operationScope?.policy !== "repository" ||
      sample.final.operationScope?.completeRepositoryCheck !== false ||
      (variant === "candidate" && sample.final.selectionBasis !== "named")
    )
      issues.push("wrong transform scope");
    if (
      sample.final?.operation !== operation ||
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
    const same = (observed, expected) =>
      observed?.sha256 === expected.sha256 &&
      observed?.byteLength === String(expected.bytes);
    for (const name of targets) {
      const fixture = manifest.selected.find((member) => member.path === name);
      if (variant === "candidate") {
        if (
          !same(sample.deliveredCandidates?.[name], fixture.candidate) ||
          sample.deliveredCandidates?.[name]?.originalSha256 !==
            fixture.original.sha256 ||
          !same(sample.native.candidateIdentities[name], fixture.candidate)
        )
          issues.push("candidate and native bound digest disagree for " + name);
        if (!same(sample.native.retainedIdentities[name], fixture.original))
          issues.push("retained native original disagrees for " + name);
      }
      if (spec.write && spec.changed) {
        if (
          !same(sample.written?.[name], fixture.candidate) ||
          !same(
            sample.native.acknowledgedBoundIdentities[name],
            fixture.candidate,
          )
        )
          issues.push("write acknowledgement digest disagrees for " + name);
      } else if (!spec.write && operation === "format") {
        const candidate = sample.candidates?.[name];
        if (
          !candidate ||
          candidate.originalSha256 !== fixture.original.sha256 ||
          candidate.candidateSha256 !== fixture.candidate.sha256
        )
          issues.push("incorrect independent candidate digest for " + name);
      } else if (!spec.write && operation === "normalize") {
        const changes = sample.normalizationChanges?.[name];
        if (
          !Array.isArray(changes) ||
          changes.length !== Number(spec.changed) ||
          changes.some(
            (change) =>
              !record(change) ||
              change.pointer !== "/label" ||
              change.originalSha256 !== fixture.original.sha256 ||
              change.decodedSha256 !==
                identify(Buffer.from("e\u0301")).sha256 ||
              change.normalizedSha256 !== identify(Buffer.from("é")).sha256,
          )
        )
          issues.push("incorrect NFC preview span evidence for " + name);
      }
    }
    if (
      spec.scope === "selected" &&
      (sample.native.retainedPhysical.count !== targets.length ||
        sample.native.boundCandidates.count !== targets.length ||
        sample.native.nativeAcknowledgements !==
          (spec.write && spec.changed ? targets.length : 0))
    )
      issues.push(
        "native retained, candidate or acknowledgement count disagrees with selection",
      );
  }
  if (spec.check) {
    const selection = spec.scope === "selected";
    const final = sample.final;
    if (
      final?.type !==
        (selection ? "selection-terminal" : "execution-terminal") ||
      final?.operationScope?.kind !==
        (selection ? "selected-files" : "repository") ||
      final.operationScope?.policy !== "repository" ||
      final.operationScope.completeRepositoryCheck !== !selection ||
      ((variant === "candidate" || final.operation !== undefined) &&
        final.operation !== "check") ||
      final.contractSatisfied !== (expectedExit === 0) ||
      final.qualityPassed !== (expectedExit === 0) ||
      final.diagnosticsComplete !== true ||
      final.sourceObservationsComplete !== true ||
      (selection
        ? final.complete !== true ||
          final.inputKind !== "physical" ||
          final.policyObservationComplete !== true ||
          final.inputComplete !== undefined
        : final.inventoryComplete !== true ||
          final.linkedExpectationsComplete !== true ||
          final.domainComplete !== false ||
          final.inventoryMemberCount !== String(manifest.manifest.length) ||
          final.excludedSourceCount !== "0" ||
          final.prunedDirectoryCount !== "0")
    )
      issues.push("missing complete check verdict in the expected scope");
    if (
      selection &&
      (sample.final?.selectedSourceCount !== String(targets.length) ||
        sample.final?.completedSourceCount !== String(targets.length))
    )
      issues.push("selected check did not establish exact membership");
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
  };
  let attached = false;
  let safeToRemove = true;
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
    if (child.error) throw child.error;
    assert.ok(child.stdout, child.stderr || "Missing supervisor report");
    const { stdout: outputText, stderr, ...tree } = JSON.parse(child.stdout);
    run.processDomain = tree;
    safeToRemove = tree.cleanup === "passed" && tree.quiescence === "passed";
    assert.equal(tree.cleanup, "passed");
    assert.equal(tree.quiescence, "passed");
    assert.equal(tree.status, "passed", stderr);
    assert.equal(child.status, 0, child.stderr);
    const lines = outputText.split("\n");
    const boundary = lines.findIndex((line) => line.startsWith(marker));
    const tagged = lines[boundary];
    assert.ok(tagged, "Missing worker report");
    assert.ok(
      !lines.slice(boundary + 1).some(Boolean),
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
    const measured = JSON.parse(tagged.slice(marker.length));
    if (measured.length !== calls.length)
      run.issues.push("Probe stopped before all planned calls were observed");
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
        sample.stdoutEventBytes = delivered.bytes.length;
        sample.stdoutEventSha256 = identify(delivered.bytes).sha256;
        inherited.delete(sample.id);
      }
      const issues = validate(sample, spec, variant, manifest, actual, call);
      const selectedInputBytes = manifest.manifest
        .filter((member) => (spec.targets ?? ["a.json"]).includes(member.path))
        .reduce((total, member) => total + member.bytes, 0);
      const selectedCapturedBytes = counts(sample?.targetBodyReadBytes)
        ? (spec.targets ?? ["a.json"]).reduce(
            (total, name) => total + (sample.targetBodyReadBytes[name] ?? 0),
            0,
          )
        : null;
      const nativeRetained = sample?.native?.retainedPhysical?.bytes;
      run.samples.push({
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
      });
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
      }
      if (safeToRemove) await removeOwnedScope(scope);
      else run.retainedScratch = scope;
    } catch (error) {
      run.issues.push("Fixture cleanup failed: " + error.message);
      run.retainedScratch = scope;
    }
    const parentSpace = await statfs(scratchParent, { bigint: true });
    run.freeBytesAfterCleanup = String(parentSpace.bavail * parentSpace.bsize);
    if (BigInt(run.freeBytesAfterCleanup) < BigInt(options.scratchReserveBytes))
      run.issues.push("Insufficient reserve after cleanup");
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
      report.failure ??= "Shared corpus cleanup failed: " + error.message;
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
          passed: trial.issues.length === 0 && sample.issues.length === 0,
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
