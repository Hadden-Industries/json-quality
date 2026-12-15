// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

/** Two ignore passes over documents plus the synthetic policy, 256 paths per process. */
export function expectedIgnoreStarts(files) {
  return 2 * Math.ceil((files + 1) / 256);
}

/** A clean qualification fixture contains every document and one policy file. */
export function validateNoOpSample({ census, terminal }, { operation, files }) {
  const expected = String(files + 1);
  assert.equal(census.inventoryMemberCount, expected);
  assert.equal(census.excludedSourceCount, "0");
  assert.equal(census.prunedDirectoryCount, "0");
  if (operation === "check") {
    assert.equal(terminal.type, "execution-terminal");
    assert.equal(terminal.inventoryMemberCount, expected);
  } else {
    assert.equal(operation, "format");
    assert.equal(terminal.type, "write-terminal");
    assert.equal(terminal.complete, true);
    assert.equal(terminal.selectedPathCount, expected);
    assert.equal(terminal.changedPathCount, "0");
    assert.equal(terminal.writtenPathCount, "0");
  }
}

/** Check both measurements against one frozen component, including the measured process trees. */
export function validateLanePerformance(
  performance,
  { sourceInputsSha256, nativeRuntimeVersions, ...context },
) {
  for (const operation of ["check", "format"]) {
    const report = performance[operation];
    validateQualificationPerformance(report, { ...context, operation });
    assert.equal(
      report.identities[0].nativeIdentity.coreSourceInputsSha256,
      sourceInputsSha256,
      "Performance native source differs from committed component",
    );
  }
  if (nativeRuntimeVersions)
    assert.deepEqual(
      performance.check.identities[0].nativeIdentity,
      { coreSourceInputsSha256: sourceInputsSha256, ...nativeRuntimeVersions },
      "Performance versions differ from committed component",
    );
  assert.deepEqual(
    performance.check.identities,
    performance.format.identities,
    "Benchmark identities disagree",
  );
}

const count = (value) => Number.isSafeInteger(value) && value >= 0;
const milliseconds = (value) => Number.isFinite(value) && value >= 0;
const emptySha256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const gitCommands = new Map([
  ["git-root", ["rev-parse", "--show-prefix", "--is-inside-work-tree"]],
  ["git-census", ["ls-files", "--stage", "-z"]],
  [
    "git-ignore",
    [
      "check-ignore",
      "--stdin",
      "-z",
      "--no-index",
      "--verbose",
      "--non-matching",
    ],
  ],
]);

// The measured worktree and the separate CI Git snapshot must cover the same
// inventory. Each side obtains the paths and bytes from its own authority.
// The runtime verifies the physical artifacts against the component manifests.
export const performancePaths = Object.freeze([
  "src",
  "schemas",
  "package.json",
  "package-lock.json",
  "assets/default-json-quality-policy.json",
  "assets/json-quality-policy-inputs.json",
  "assets/native-packages.json",
  "native/prebuilt/linux-x64/component.json",
  "native/prebuilt/win32-x64/component.json",
  "scripts/bench-orchestration.js",
  "scripts/performance-children.js",
  "scripts/performance-sdk.js",
  "scripts/performance-probe.js",
  "scripts/observe-process-tree.py",
  "scripts/performance-contract.js",
]);

export function hashPerformanceInput(hash, path, bytes) {
  hash
    .update(path)
    .update("\0")
    .update(String(bytes.length))
    .update("\0")
    .update(bytes);
}

/** Check the supervisor receipt before any measured sample can earn credit. */
export function validateProcessDomain(
  tree,
  platform,
  stderr,
  observedChildStarts = 0,
) {
  assert.ok(platform === "win32" || platform === "linux");
  assert.ok(count(observedChildStarts), "Process-domain observed child count");
  assert.equal(tree.schemaVersion, 1, "Process-domain schema version");
  assert.equal(tree.platform, platform, "Process-domain platform");
  assert.equal(tree.status, "passed", stderr || "Process-domain status");
  assert.equal(tree.cleanup, "passed", "Process-domain cleanup");
  assert.equal(tree.quiescence, "passed", "Process-domain quiescence");
  assert.equal(tree.exitCode, 0, "Process-domain exit code");
  assert.equal(tree.timedOut, false, "Process-domain timeout");
  assert.equal(tree.cancelled, false, "Process-domain cancellation");
  assert.ok(
    !["error", "cleanupError", "failures"].some((key) =>
      Object.hasOwn(tree, key),
    ),
    "Process-domain failure evidence",
  );
  assert.ok(milliseconds(tree.elapsedMs), "Process-domain elapsed time");
  assert.equal(tree.units, "bytes", "Process-domain units");
  assert.equal(tree.driverIncluded, true, "Process-domain driver");
  assert.equal(tree.controllerIncluded, false, "Process-domain controller");
  assert.equal(
    tree.method,
    platform === "win32" ? "windows-job" : "linux-process-group",
    "Process-domain method",
  );
  assert.equal(
    tree.metric,
    platform === "win32" ? "peak-committed-bytes" : "sampled-sum-rss-bytes",
    "Process-domain metric",
  );
  assert.equal(tree.sampleIntervalMs, 10, "Process-domain sampling interval");
  assert.equal(
    tree.processCountMeaning,
    platform === "win32"
      ? "total processes including gated worker"
      : "sampled PID/start-time identities including gated worker; short processes may be missed",
    "Process-domain process count meaning",
  );
  assert.ok(
    count(tree.peakBytes) && tree.peakBytes > 0,
    "Process-domain peak bytes",
  );
  // The observer takes one initial sample and one after exit. Only continuing
  // iterations have a sleep. Missed intervals need not produce a sample.
  assert.ok(
    count(tree.samples) &&
      tree.samples >= 2 &&
      (tree.samples - 2) * tree.sampleIntervalMs <= tree.elapsedMs,
    "Process-domain sample count",
  );
  assert.ok(
    count(tree.domainLeader) && tree.domainLeader > 0,
    "Process-domain leader",
  );
  assert.ok(
    count(tree.processCount) &&
      tree.processCount >= (platform === "win32" ? 2 + observedChildStarts : 1),
    "Process-domain process count",
  );
}

function serialMembers({ source, terminal }) {
  return source.count === 1
    ? source.lastMs <= terminal.firstMs
    : source.firstMs <= terminal.firstMs &&
        terminal.firstMs <= source.lastMs &&
        source.lastMs <= terminal.lastMs;
}

/** Use this boundary before aggregation and again on transported receipts. */
export function validateOrchestrationTrial(sample, workload, environment) {
  const { node, platform, arch } = environment;
  assert.deepEqual(
    sample.runtime,
    { node, platform, arch },
    "Performance worker runtime",
  );
  const { wallMs, durationMs, tree, children, phases, terminal, peak } = sample;
  assert.ok(
    milliseconds(wallMs) &&
      milliseconds(durationMs) &&
      durationMs <= tree.elapsedMs &&
      tree.elapsedMs <= wallMs,
    "Performance sample timing",
  );
  assert.ok(
    peak &&
      ["rss", "heapUsed", "external", "arrayBuffers"].every((key) =>
        count(peak[key]),
      ),
    "Performance sample memory",
  );
  for (const field of ["managedPeakBytes", "scratchPeakBytes"])
    assert.ok(
      typeof sample[field] === "string" &&
        /^(?:0|[1-9][0-9]*)$/u.test(sample[field]),
      "Performance sample native memory",
    );

  assert.ok(Array.isArray(children), "Missing performance child observations");
  const counts = { "git-root": 0, "git-ignore": 0, "git-census": 0, other: 0 };
  for (const child of children) {
    const expected = gitCommands.get(child.role);
    assert.ok(expected, "Performance child role");
    assert.deepEqual(
      child.command,
      ["git", "-C", "<fixture>", ...expected],
      "Performance Git command",
    );
    assert.equal(child.signal, null, "Performance child signal");
    assert.ok(
      milliseconds(child.startMs) &&
        milliseconds(child.durationMs) &&
        child.startMs + child.durationMs <= durationMs,
      "Performance child timing",
    );
    assert.ok(
      child.code === 0 || (child.role === "git-ignore" && child.code === 1),
      "Performance child exit",
    );
    counts[child.role]++;
  }
  assert.deepEqual(sample.counts, counts, "Performance child counts");
  validateProcessDomain(tree, platform, undefined, children.length);
  validateGitTranscript(children, workload);

  // These diagnostics have their own final outcomes in the SDK probe. Only
  // the two workflow operations can be submitted to the CI receipt reader.
  if (
    workload.operation === "format-preview" ||
    workload.operation === "normalize"
  )
    return;

  const check = workload.operation === "check";
  assert.deepEqual(
    Object.keys(phases).sort(),
    check ? ["census"] : ["census", "rewrite"],
    "Performance phase stages",
  );
  for (const stage of Object.values(phases))
    for (const [type, { count: events, firstMs, lastMs }] of Object.entries(
      stage,
    )) {
      assert.ok(
        type !== "failure" && type !== "write-failure",
        "Performance failure phase",
      );
      assert.ok(
        count(events) &&
          events > 0 &&
          milliseconds(firstMs) &&
          milliseconds(lastMs) &&
          firstMs <= lastMs &&
          lastMs <= durationMs,
        "Performance phase timing or count",
      );
    }
  const members = workload.files + 1; // The fixture always includes its policy.
  const census = phases.census;
  assert.equal(census.execution?.count, 1, "Performance census opening");
  assert.equal(census.source?.count, members, "Performance census sources");
  assert.equal(
    census.terminal?.count,
    members,
    "Performance census source outcomes",
  );
  assert.equal(
    census["execution-terminal"]?.count,
    1,
    "Performance census closure",
  );
  assert.ok(
    Object.values(census).every(
      (phase) =>
        (phase === census.execution ||
          phase.firstMs >= census.execution.lastMs) &&
        (phase === census["execution-terminal"] ||
          phase.lastMs <= census["execution-terminal"].firstMs),
    ) && serialMembers(census),
    "Performance census phase order",
  );
  const excluded = workload.excludedFiles ?? 0,
    pruned = workload.prunedFiles ? 1 : 0;
  assert.equal(
    census["source-excluded"]?.count ?? 0,
    excluded,
    "Performance census exclusions",
  );
  assert.equal(
    census["directory-excluded"]?.count ?? 0,
    pruned,
    "Performance census directory exclusions",
  );
  const { requestId, originalPhysicalSha256, candidatePhysicalSha256 } = sample;
  assert.match(
    requestId,
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u,
    "Performance request",
  );
  assert.match(originalPhysicalSha256, /^[a-f0-9]{64}$/u);
  assert.match(candidatePhysicalSha256, /^[a-f0-9]{64}$/u);
  const session = { schemaVersion: 7, requestId };
  const scope = { kind: "repository", policy: "repository" };
  const clean = workload.changed === 0;
  assert.deepEqual(
    sample.census,
    {
      ...session,
      type: "execution-terminal",
      operation: "check",
      operationScope: { ...scope, completeRepositoryCheck: true },
      inventoryComplete: true,
      linkedExpectationsComplete: true,
      sourceObservationsComplete: true,
      diagnosticsComplete: true,
      domainComplete: false,
      qualityPassed: clean,
      contractSatisfied: clean,
      inventoryMemberCount: String(members),
      excludedSourceCount: String(excluded),
      prunedDirectoryCount: String(pruned),
    },
    "Performance census outcome",
  );
  if (check) {
    assert.ok(clean, "Performance check must pass");
    assert.equal(sample.preflight, undefined);
    assert.equal(candidatePhysicalSha256, emptySha256);
    assert.deepEqual(terminal, sample.census, "Performance check outcome");
    return;
  }
  assert.equal(
    phases.rewrite["write-preflight"]?.count,
    1,
    "Performance rewrite preflight",
  );
  assert.equal(
    phases.rewrite["write-terminal"]?.count,
    1,
    "Performance rewrite closure",
  );
  assert.ok(
    phases.rewrite.source?.count === members &&
      phases.rewrite.terminal?.count === phases.rewrite.source.count,
    "Performance rewrite source outcomes",
  );
  assert.equal(
    phases.rewrite.written?.count ?? 0,
    workload.changed,
    "Performance rewrite effects",
  );
  assert.ok(
    Object.values(phases.rewrite).every(
      (phase) =>
        phase.firstMs >= census["execution-terminal"].lastMs &&
        (phase === phases.rewrite["write-terminal"] ||
          phase.lastMs <= phases.rewrite["write-terminal"].firstMs),
    ) &&
      serialMembers(phases.rewrite) &&
      phases.rewrite.terminal.lastMs <=
        phases.rewrite["write-preflight"].firstMs &&
      (!phases.rewrite.written ||
        phases.rewrite.written.firstMs >=
          phases.rewrite["write-preflight"].lastMs),
    "Performance rewrite phase order",
  );
  const subject = {
    ...session,
    operation: "format",
    selectionBasis: "all",
    operationScope: { ...scope, completeRepositoryCheck: false },
    selectedPathCount: String(members),
    changedPathCount: String(workload.changed),
    skippedPathCounts: {
      protected: "0",
      preserved: "0",
      stream: "0",
      nonphysical: "0",
      ignored: "0",
    },
    preflightComplete: true,
  };
  assert.deepEqual(
    sample.preflight,
    {
      ...subject,
      type: "write-preflight",
      checkedPhysicalSha256: originalPhysicalSha256,
      selectedPhysicalSha256: originalPhysicalSha256,
    },
    "Performance rewrite preflight outcome",
  );
  assert.equal(
    originalPhysicalSha256 === candidatePhysicalSha256,
    clean,
    "Performance candidate identities",
  );
  assert.deepEqual(
    terminal,
    {
      ...subject,
      type: "write-terminal",
      complete: true,
      qualityPassed: true,
      findingCount: "0",
      writesComplete: true,
      sourceObservationsComplete: true,
      writtenPathCount: String(workload.changed),
    },
    "Performance format outcome",
  );
}

export function validatePerformance(report, { source, node, os, operation }) {
  assert.equal(
    report.schemaVersion,
    2,
    "Obsolete process observation contract",
  );
  assert.equal(report.status, "passed");
  assert.ok(!Object.hasOwn(report, "error"), "Performance failure evidence");
  assert.equal(report.environment.node, `v${node}`);
  const platform = os.startsWith("windows") ? "win32" : "linux";
  assert.equal(report.environment.platform, platform);
  assert.equal(report.environment.arch, "x64", "Performance architecture");
  assert.ok(operation === "check" || operation === "format");
  assert.equal(report.workload.operation, operation);
  assert.ok(
    count(report.workload.files) &&
      count(report.workload.changed) &&
      report.workload.changed <= report.workload.files,
    "Performance workload file counts",
  );
  assert.ok(
    Number.isSafeInteger(report.workload.repetitions) &&
      report.workload.repetitions > 0,
  );
  assert.equal(report.identities.length, 1);
  assert.equal(report.identities[0].variant, "candidate");
  assert.equal(report.identities[0].head, source);
  assert.match(report.identities[0].sourceSha256, /^[a-f0-9]{64}$/u);
  assert.equal(report.samples.length, report.workload.repetitions);
  assert.equal(report.workload.warmups, 1);
  assert.equal(report.warmups.length, 1, "Missing warmup observations");
  assert.equal(report.observations.length, report.workload.repetitions + 1);
  const requests = new Set();
  for (const [index, sample] of [
    ...report.warmups,
    ...report.samples,
  ].entries()) {
    assert.equal(sample.variant, "candidate");
    assert.ok(Number.isFinite(sample.wallMs) && sample.wallMs > 0);
    assert.equal(sample.repetition, index - 1);
    assert.deepEqual(sample.identity, report.identities[0].nativeIdentity);
    assert.deepEqual(report.observations[index], {
      ...sample.tree,
      variant: "candidate",
      repetition: index - 1,
    });
    validateOrchestrationTrial(sample, report.workload, report.environment);
    assert.ok(!requests.has(sample.requestId), "Reused performance trial");
    requests.add(sample.requestId);
  }
  const timings = report.samples
    .map((sample) => sample.wallMs)
    .sort((a, b) => a - b);
  assert.deepEqual(
    report.summaries,
    {
      candidate: {
        medianMs: timings[Math.floor(timings.length / 2)],
        p95Ms: timings[Math.ceil(timings.length * 0.95) - 1],
        minMs: timings[0],
        maxMs: timings.at(-1),
      },
    },
    "Performance sample summary",
  );
}

// qualification.yml runs these two immutable no-op fixtures. Local diagnostics
// may use other file counts and repetitions and are checked by validatePerformance.
const qualificationFixtures = {
  check: {
    files: 30,
    fixtureSha256:
      "4ed471918b78a3802cfafcdf8e93004d5de7680a58103929ac61a07f8e4f43d0",
  },
  format: {
    files: 50,
    fixtureSha256:
      "13404c451765ccc2ff9b5f400c5dafe78a9fc8c76c00ac48fa4b75cc7e2eacc0",
  },
};

function permissionBatch(paths) {
  const bytes = Buffer.from(paths.join("\0") + "\0");
  return {
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

// Every name is short enough that the 256-path limit precedes the byte
// limit. Generate one expected batch at a time from the controller recipe.
function validateGitTranscript(children, { operation, files, changed }) {
  const scan = [
    ["git-root", 0, { bytes: 0, sha256: emptySha256 }],
    ["git-census", 0, null],
  ];
  const required = [...scan, ...scan];
  if (operation !== "check") {
    const guard = [...scan];
    if (operation === "normalize") {
      guard.push(["git-ignore", 1, permissionBatch(["000000.json"])]);
    } else {
      let paths = [".json-quality.json"];
      for (let index = 0; index < files; index++) {
        if (paths.length === 256) {
          guard.push(["git-ignore", 1, permissionBatch(paths)]);
          paths = [];
        }
        paths.push(String(index).padStart(6, "0") + ".json");
      }
      guard.push(["git-ignore", 1, permissionBatch(paths)]);
    }
    if (operation === "format" && changed) {
      // Check the whole selection before staging and again at the first
      // replacement. Later writes recheck their own pending destination.
      required.push(...guard, ...guard, ...guard, ...guard);
      for (let index = 1; index < changed; index++) {
        const path = String(index).padStart(6, "0") + ".json";
        const pending = [...scan, ["git-ignore", 1, permissionBatch([path])]];
        required.push(...pending, ...pending);
      }
      required.push(...guard);
    } else {
      required.push(...guard, ...scan, ...guard);
    }
  }
  const observed = children.map(({ role, code, input }) => [role, code, input]);
  assert.deepEqual(
    observed,
    required,
    "Qualification Git observations differ from the requested operation",
  );
}

// Each SDK scan is serial in these two fixed no-op workflows. Place the
// launches and phase boundaries on their common worker clock. Source and
// terminal summaries overlap for a multi-member pass and form one interval.
function qualificationOrder({ children, phases }) {
  const { census, rewrite } = phases;
  const git = children.map((child) => ({
    firstMs: child.startMs,
    lastMs: child.startMs + child.durationMs,
  }));
  const members = (stage) => ({
    firstMs: stage.source.firstMs,
    lastMs: stage.terminal.lastMs,
  });
  const order = [
    git[0],
    census.execution,
    git[1],
    members(census),
    git[2],
    git[3],
    census["execution-terminal"],
  ];
  if (rewrite)
    order.push(
      ...git.slice(4, 7),
      members(rewrite),
      ...git.slice(7, 9),
      rewrite["write-preflight"],
      ...git.slice(9),
      rewrite["write-terminal"],
    );
  for (let i = 1; i < order.length; i++)
    assert.ok(
      order[i - 1].lastMs <= order[i].firstMs,
      "Qualification Git and SDK observation order",
    );
}

/** Reconcile the raw measurements with the actual CI job before awarding credit. */
export function validateQualificationPerformance(report, context) {
  validatePerformance(report, context);
  const { operation, performanceSourceSha256 } = context;
  // A fresh release replays the original measurement bytes from the lane.
  // Live CI and promoted receipts also have the committed input inventory.
  if (!context.originalBytesVerified || performanceSourceSha256 !== undefined)
    assert.equal(
      report.identities[0].sourceSha256,
      performanceSourceSha256,
      "Performance inputs differ from committed source",
    );
  const expected = {
    ...qualificationFixtures[operation],
    repetitions: 5,
    warmups: 1,
    changed: 0,
    nonJsonRecords: 0,
    excludedFiles: 0,
    prunedFiles: 0,
  };
  for (const [field, value] of Object.entries(expected))
    assert.equal(
      report.workload[field],
      value,
      "Qualification performance workload " + field,
    );
  // Ordered physicalIdentity frames for the two checked-in workflow recipes,
  // computed from the policy and each known JSON filename and byte sequence.
  const subject =
    operation === "check"
      ? "a8123f2420ee0684ebf5d6fbdc6d59da91c8ffbdf624b27aa6c37871455ffabe"
      : "788c1ae613df698c043551065a19a1182fb4f24e9f98ae6b7e51dbe68f5934c9";
  for (const sample of [...report.warmups, ...report.samples]) {
    validateNoOpSample(sample, report.workload);
    assert.equal(
      sample.originalPhysicalSha256,
      subject,
      "Qualification physical inputs differ from the fixture",
    );
    qualificationOrder(sample);
    assert.deepEqual(
      Object.keys(sample.phases.census).sort(),
      ["execution", "execution-terminal", "source", "terminal"],
      "Unexpected qualification census event",
    );
    if (operation === "format") {
      const { rewrite } = sample.phases;
      assert.deepEqual(
        Object.keys(rewrite).sort(),
        ["source", "terminal", "write-preflight", "write-terminal"],
        "Unexpected qualification rewrite event",
      );
    }
  }
}
