// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { validateProcessDomain } from "./performance-domain.js";
import {
  assertPerformanceWorkload,
  performanceDocumentPath,
  performanceRecipe,
} from "./performance-recipe.js";
export { validateProcessDomain };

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

// These fields are added by the controller after receipt. A submitted worker
// or supervisor payload must never supply them, even with matching values.
export const controllerFields = Object.freeze([
  "variant",
  "repetition",
  "wallMs",
  "counts",
  "tree",
  "plannedRequestId",
  "workloadOutput",
  "supervisorOutput",
]);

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
  "native/production-origins.json",
  "native/dependencies.json",
  "scripts/bench-orchestration.js",
  "scripts/performance-children.js",
  "scripts/performance-domain.js",
  "scripts/performance-recipe.js",
  "scripts/performance-sdk.js",
  "scripts/performance-probe.js",
  "scripts/observe-process-tree.py",
  "scripts/performance-contract.js",
]);

// Earlier receipts hashed the two checked-in manifests directly. Keep their
// original path set and digest when comparing an archived checkout.
export const legacyPerformancePaths = Object.freeze([
  ...performancePaths.filter((path) => !path.startsWith("native/")),
  "native/prebuilt/linux-x64/component.json",
  "native/prebuilt/win32-x64/component.json",
]);

export function hashPerformanceInput(hash, path, bytes) {
  hash
    .update(path)
    .update("\0")
    .update(String(bytes.length))
    .update("\0")
    .update(bytes);
}

/** CI supplies committed digests. Measurements supply the observed component
 * digests, including explicitly missing platforms on single-host build jobs.
 */
export function hashPerformanceManifests(hash, manifests) {
  for (const platform of ["linux-x64", "win32-x64"])
    hashPerformanceInput(
      hash,
      "native/prebuilt/" + platform + "/component.json",
      manifests[platform] ?? "missing",
    );
}

function serialMembers({ source, terminal }) {
  return source.count === 1
    ? source.lastMs <= terminal.firstMs
    : source.firstMs <= terminal.firstMs &&
        terminal.firstMs <= source.lastMs &&
        source.lastMs <= terminal.lastMs;
}

/** A completed supervisor must enclose the worker and every observed child.
 * This decision precedes fixture retirement and is independent of SDK quality. */
export function validateOrchestrationDomain(
  { wallMs, durationMs, tree, children },
  platform,
  { historical = false, stderr } = {},
) {
  assert.ok(
    !controllerFields.some((field) => Object.hasOwn(tree, field)),
    "Benchmark supervisor supplied controller metadata",
  );
  assert.ok(
    milliseconds(wallMs) &&
      wallMs > 0 &&
      milliseconds(durationMs) &&
      durationMs <= tree.elapsedMs &&
      tree.elapsedMs <= wallMs,
    "Performance sample timing",
  );
  assert.ok(Array.isArray(children), "Missing performance child observations");
  validateProcessDomain(tree, platform, stderr, children.length);
  let closed = 0;
  for (const child of children) {
    assert.ok(
      milliseconds(child?.startMs) &&
        milliseconds(child.durationMs) &&
        child.startMs + child.durationMs <= durationMs,
      "Performance child timing",
    );
    if (!historical) {
      const expected = gitCommands.get(child.role);
      assert.ok(expected, "Performance child role");
      assert.deepEqual(
        child.command,
        ["git", "-C", "<fixture>", ...expected],
        "Performance Git command",
      );
      assert.ok(
        child.startMs >= closed,
        "Performance child timing contradicts Git and SDK observation order",
      );
      closed = child.startMs + child.durationMs;
    }
    if (!historical || Object.hasOwn(child, "signal"))
      assert.equal(child.signal, null, "Performance child signal");
    assert.ok(Number.isInteger(child.code), "Performance child completion");
  }
}

/** Use this boundary before aggregation and again on transported receipts. */
export function validateOrchestrationTrial(sample, workload, environment) {
  assertPerformanceWorkload(workload);
  const { node, platform, arch } = environment;
  assert.deepEqual(
    sample.runtime,
    { node, platform, arch },
    "Performance worker runtime",
  );
  validateOrchestrationDomain(sample, platform);
  const { durationMs, children, phases, terminal, peak } = sample;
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

  const counts = { "git-root": 0, "git-ignore": 0, "git-census": 0, other: 0 };
  for (const child of children) {
    assert.ok(
      child.code === 0 || (child.role === "git-ignore" && child.code === 1),
      "Performance child exit",
    );
    counts[child.role]++;
  }
  assert.deepEqual(sample.counts, counts, "Performance child counts");
  const check = workload.operation === "check";
  requirePlannedStages(phases, workload.operation);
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
  const expected = performanceRecipe(workload);
  assert.equal(
    workload.fixtureSha256,
    expected.fixtureSha256,
    "Performance fixture recipe",
  );
  assert.equal(
    sample.originalPhysicalSha256,
    expected.originalPhysicalSha256,
    "Performance original physical digest",
  );
  assert.equal(
    sample.candidatePhysicalSha256,
    expected.candidatePhysicalSha256,
    "Performance candidate physical digest",
  );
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
  exactPhases(census, {
    execution: 1,
    source: members,
    terminal: members,
    finding: workload.changed,
    "source-excluded": excluded,
    "directory-excluded": pruned,
    "execution-terminal": 1,
  });
  checkFindings(census, workload.changed);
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
    validateTimeline(sample, workload);
    return;
  }
  const preview = workload.operation === "format-preview";
  const named = workload.operation === "normalize";
  const selected = named ? 1 : members;
  const changed = named ? 0 : workload.changed;
  const findings = named ? workload.changed : 0;
  const written = preview ? 0 : changed;
  const closure = preview ? "format-preview-terminal" : "write-terminal";
  const rewrite = phases.rewrite;
  assert.ok(
    !named || workload.changed <= 1,
    "Normalization cannot repair an unselected dirty peer",
  );
  assert.equal(
    rewrite["write-preflight"]?.count,
    1,
    "Performance rewrite preflight",
  );
  assert.equal(rewrite[closure]?.count, 1, "Performance rewrite closure");
  assert.equal(
    rewrite.written?.count ?? 0,
    written,
    "Performance rewrite effects",
  );
  exactPhases(rewrite, {
    source: selected,
    terminal: selected,
    finding: findings,
    "write-preflight": 1,
    "format-preview-change": preview ? selected : 0,
    written,
    [closure]: 1,
  });
  assert.ok(
    serialMembers(rewrite) &&
      rewrite.terminal.lastMs <= rewrite["write-preflight"].firstMs &&
      rewrite["write-preflight"].lastMs <= rewrite[closure].firstMs &&
      (!rewrite.written ||
        (rewrite.written.firstMs >= rewrite["write-preflight"].lastMs &&
          rewrite.written.lastMs <= rewrite[closure].firstMs)),
    "Performance rewrite phase order",
  );
  checkFindings(rewrite, findings);
  const subject = {
    ...session,
    operation: named ? "normalize" : "format",
    selectionBasis: named ? "named" : "all",
    operationScope: { ...scope, completeRepositoryCheck: false },
    selectedPathCount: String(selected),
    changedPathCount: String(changed),
    ...(!named
      ? {
          skippedPathCounts: {
            protected: "0",
            preserved: "0",
            stream: "0",
            nonphysical: "0",
            ignored: "0",
          },
        }
      : {}),
    preflightComplete: true,
  };
  assert.deepEqual(
    sample.preflight,
    {
      ...subject,
      type: "write-preflight",
      ...(!named
        ? {
            checkedPhysicalSha256: originalPhysicalSha256,
            selectedPhysicalSha256: originalPhysicalSha256,
          }
        : {}),
    },
    "Performance rewrite preflight outcome",
  );
  assert.deepEqual(
    terminal,
    {
      ...subject,
      type: closure,
      complete: true,
      qualityPassed: findings === 0,
      findingCount: String(findings),
      sourceObservationsComplete: true,
      ...(preview
        ? {
            coreSourceInputsSha256: sample.identity.coreSourceInputsSha256,
            icuVersion: sample.identity.components.icu,
            unicodeVersion: sample.identity.components.unicode,
          }
        : { writesComplete: true, writtenPathCount: String(written) }),
    },
    named ? "Performance normalize outcome" : "Performance format outcome",
  );
  validateTimeline(sample, workload);
}

function exactPhases(stage, expected) {
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(stage).map(([key, value]) => [key, value.count]),
    ),
    Object.fromEntries(Object.entries(expected).filter(([, n]) => n > 0)),
    "Performance fixture phase inventory",
  );
}

// Only the first authored JSON files are compact. For a census the clean
// policy is always first. Normalization reassesses a single named input.
function checkFindings({ source, terminal, finding }, count) {
  if (!count) return;
  assert.ok(
    finding.firstMs >= source.firstMs && finding.lastMs <= terminal.lastMs,
    "Performance diagnostic interval",
  );
  if (source.count === 1)
    assert.ok(
      source.lastMs <= finding.firstMs && finding.lastMs <= terminal.firstMs,
      "Performance single source diagnostic order",
    );
  else
    assert.ok(
      terminal.firstMs <= finding.firstMs &&
        (count === source.count - 1
          ? source.lastMs <= finding.lastMs
          : finding.lastMs <= source.lastMs),
      "Performance census diagnostic order",
    );
}

export function validatePerformance(report, { source, node, os, operation }) {
  assert.equal(
    report.schemaVersion,
    2,
    "Obsolete process observation contract",
  );
  assert.equal(report.status, "passed");
  assert.ok(
    !["error", "cleanupError", "retainedScratch"].some((field) =>
      Object.hasOwn(report, field),
    ),
    "Performance failure evidence",
  );
  assert.equal(report.environment.node, `v${node}`);
  const platform = os.startsWith("windows") ? "win32" : "linux";
  assert.equal(report.environment.platform, platform);
  assert.equal(report.environment.arch, "x64", "Performance architecture");
  assertPerformanceWorkload(report.workload);
  assert.equal(report.workload.operation, operation);
  assert.ok(
    [
      report.identities,
      report.warmups,
      report.samples,
      report.observations,
    ].every(Array.isArray),
    "Performance report arrays",
  );
  assert.equal(report.identities.length, 1);
  assert.equal(report.identities[0].variant, "candidate");
  assert.equal(
    report.identities[0].eventSchemaVersion,
    7,
    "Performance event protocol",
  );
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
    assert.equal(sample.repetition, index - 1);
    assert.deepEqual(sample.identity, report.identities[0].nativeIdentity);
    const { variant, repetition, ...supervisor } = report.observations[index];
    assert.equal(variant, sample.variant);
    assert.equal(repetition, sample.repetition);
    assert.deepEqual(
      sample.tree,
      supervisor,
      "Performance supervisor observation",
    );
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

function requirePlannedStages(phases, operation) {
  assert.deepEqual(
    Object.keys(phases).sort(),
    operation === "check" ? ["census"] : ["census", "rewrite"],
    "Performance phase stages",
  );
}

// Consume commands and SDK boundaries in the order they execute. Keep a
// single cursor on the worker clock, including for the untimed warmup.
export function validateTimeline(
  { children, phases },
  { operation, files, changed },
) {
  requirePlannedStages(phases, operation);
  let index = 0,
    clock = 0;
  const advance = ({ firstMs, lastMs }) => {
    assert.ok(firstMs >= clock, "Qualification Git and SDK observation order");
    clock = lastMs;
  };
  const git = (role, code, input) => {
    const child = children[index++];
    assert.ok(child, "Missing qualification Git observation");
    assert.deepEqual(
      [child.role, child.code, child.input],
      [role, code, input],
      "Qualification Git observations differ from the requested operation",
    );
    advance({
      firstMs: child.startMs,
      lastMs: child.startMs + child.durationMs,
    });
    return child.startMs;
  };
  const root = () => git("git-root", 0, { bytes: 0, sha256: emptySha256 });
  const inventory = () => git("git-census", 0, null);
  function scan() {
    root();
    inventory();
  }
  function guard(only) {
    scan();
    if (only !== undefined || operation === "normalize") {
      const path = performanceDocumentPath(only ?? 0);
      git("git-ignore", 1, permissionBatch([path]));
      return;
    }
    // With these short names the 256-path limit precedes the byte limit.
    let paths = [".json-quality.json"];
    for (let i = 0; i < files; i++) {
      if (paths.length === 256) {
        git("git-ignore", 1, permissionBatch(paths));
        paths = [];
      }
      paths.push(performanceDocumentPath(i));
    }
    git("git-ignore", 1, permissionBatch(paths));
  }
  function members(stage) {
    advance({ firstMs: stage.source.firstMs, lastMs: stage.terminal.lastMs });
  }
  const { census, rewrite } = phases;
  root();
  advance(census.execution);
  const start = inventory();
  // Tracked omissions can be yielded while Git's output is still streaming.
  if (census["source-excluded"]) {
    const omitted = census["source-excluded"];
    assert.ok(
      omitted.firstMs >= start,
      "Performance exclusion before inventory",
    );
    clock = Math.max(clock, omitted.lastMs);
  }
  if (census["directory-excluded"]) advance(census["directory-excluded"]);
  members(census);
  scan();
  advance(census["execution-terminal"]);
  if (operation !== "check") {
    guard();
    members(rewrite);
    const writes = operation === "format" && changed > 0;
    if (writes) guard();
    else scan();
    advance(rewrite["write-preflight"]);
    if (writes) {
      // Check the whole selection before staging and again at the first
      // replacement. Each subsequent write rechecks its pending destination.
      guard();
      guard();
      const { firstMs, lastMs } = rewrite.written;
      advance({ firstMs, lastMs: firstMs });
      for (let i = 1; i < changed; i++) {
        guard(i);
        guard(i);
      }
      advance({ firstMs: lastMs, lastMs });
    }
    const preview = operation === "format-preview";
    if (preview) advance(rewrite["format-preview-change"]);
    guard();
    advance(rewrite[preview ? "format-preview-terminal" : "write-terminal"]);
  }
  assert.equal(index, children.length, "Unexpected qualification Git helper");
}

/** Reject a wrong fixed recipe before doing any work driven by its counts. */
export function validateQualificationPerformance(report, context) {
  const { operation, performanceSourceSha256 } = context;
  assert.ok(operation === "check" || operation === "format");
  const expected = {
    ...qualificationFixtures[operation],
    operation,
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
  validatePerformance(report, context);
  for (const sample of [...report.warmups, ...report.samples])
    validateNoOpSample(sample, report.workload);
  // A fresh release replays the original measurement bytes from the lane.
  // Live CI and promoted receipts also have the committed input inventory.
  if (!context.originalBytesVerified || performanceSourceSha256 !== undefined)
    assert.equal(
      report.identities[0].sourceSha256,
      performanceSourceSha256,
      "Performance inputs differ from committed source",
    );
}
