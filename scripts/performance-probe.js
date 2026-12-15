// SPDX-License-Identifier: AGPL-3.0-only
// One isolated synthetic workload; native diagnostic events observe real children.
import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

// Keep cold product module loading inside the measured worker interval.
const began = performance.now();
const { commandEvidence } = await import("../src/command-result.js");
const { assertJsonQualityEvent } = await import("../src/events.js");
const { physicalIdentity } = await import("../src/source-observation.js");

const [sourceRoot, root, operation] = process.argv.slice(2),
  requestId = randomUUID(),
  check = operation === "check",
  preview = operation === "format-preview",
  requested = preview ? "format" : operation,
  selectionBasis = check
    ? undefined
    : operation === "normalize"
      ? "named"
      : "all",
  reader = commandEvidence({
    root,
    requestId,
    operation: requested,
    kind: "repository",
    policy: "repository",
    selectionBasis,
    dryRun: preview,
    files: selectionBasis === "named" ? ["000000.json"] : undefined,
  }),
  originals = createHash("sha256"),
  candidates = createHash("sha256"),
  children = [],
  phases = {},
  peak = { rss: 0, heapUsed: 0, external: 0, arrayBuffers: 0 },
  noDiagnostics = createHash("sha256").digest("hex");
function sample() {
  const memory = process.memoryUsage();
  for (const key of Object.keys(peak))
    peak[key] = Math.max(peak[key], memory[key]);
}
// Capture the cwd and argument vector at launch. Normalize only the ephemeral
// root, after checking both Git's -C target and the actual working directory.
const launch = ChildProcess.prototype.spawn;
const roles = new Map([
  ["rev-parse", "git-root"],
  ["ls-files", "git-census"],
  ["check-ignore", "git-ignore"],
]);
ChildProcess.prototype.spawn = function (options) {
  const started = performance.now();
  const result = launch.call(this, options);
  const [program, flag, directory, ...args] = this.spawnargs;
  const paths = options.envPairs?.filter((entry) =>
    process.platform === "win32"
      ? /^path=/iu.test(entry)
      : entry.startsWith("PATH="),
  );
  const git =
    this.spawnfile === "git" &&
    program === "git" &&
    flag === "-C" &&
    directory === root &&
    options.cwd === root &&
    paths?.length === 1 &&
    paths[0].slice(5) === process.env.PATH;
  const role = git ? roles.get(args[0]) : undefined;
  const entry = {
    role: role ?? "other",
    command: git ? ["git", "-C", "<fixture>", ...args] : null,
    startMs: started - began,
    durationMs: null,
    code: null,
    signal: null,
  };
  children.push(entry);
  this.once("close", (code, signal) => {
    entry.durationMs = performance.now() - started;
    entry.code = code;
    entry.signal = signal;
  });
  return result;
};
const sampler = setInterval(sample, 10);
let session,
  identity,
  preflight,
  terminal,
  managedPeakBytes = 0n,
  scratchPeakBytes = 0n;
function recordEvent(event, stage) {
  const stagePhases = (phases[stage] ??= {}),
    phase = (stagePhases[event.type] ??= {
      count: 0,
      firstMs: performance.now() - began,
    });
  phase.count++;
  phase.lastMs = performance.now() - began;
  // The SDK exposes a complete repository check before rewrite. Verify its
  // own scope before treating it as the subordinate census of this command.
  if (event.type === "execution" || event.type === "execution-terminal") {
    assertJsonQualityEvent(event);
    assert.equal(stage, "census");
    assert.equal(event.operation, "check");
    assert.equal(event.selectionBasis, undefined);
    assert.deepEqual(event.operationScope, {
      kind: "repository",
      policy: "repository",
      completeRepositoryCheck: true,
    });
    if (event.root !== undefined) assert.equal(event.root, root);
    if (event.type === "execution")
      assert.equal(
        event.coreSourceInputsSha256,
        identity.coreSourceInputsSha256,
      );
    reader.accept({
      ...event,
      root,
      operation: requested,
      ...(selectionBasis ? { selectionBasis } : {}),
      operationScope: {
        ...event.operationScope,
        completeRepositoryCheck: check,
      },
    });
  } else reader.accept(event);
  if (event.type === "source") {
    const candidate = stage === "rewrite";
    assert.equal(event.scope === "candidate", candidate);
    (candidate ? candidates : originals).update(
      physicalIdentity(event.path, event.sha256, event.byteLength),
    );
  }
  if (event.type === "write-preflight") preflight = event;
  if (event.type === "terminal" && event.findingCount === "0")
    assert.equal(
      event.diagnosticSha256,
      noDiagnostics,
      "Unexpected diagnostics on a clean benchmark member",
    );
  if (event.managedPeakBytes)
    managedPeakBytes =
      BigInt(event.managedPeakBytes) > managedPeakBytes
        ? BigInt(event.managedPeakBytes)
        : managedPeakBytes;
  if (event.scratchPeakBytes)
    scratchPeakBytes =
      BigInt(event.scratchPeakBytes) > scratchPeakBytes
        ? BigInt(event.scratchPeakBytes)
        : scratchPeakBytes;
  terminal = event;
  sample();
}
try {
  const { openJsonRepositorySession } = await import(
    pathToFileURL(join(sourceRoot, "src/index.js"))
  );
  session = await openJsonRepositorySession({ root, requestId });
  identity = session.implementationIdentity;
  for await (const event of session.check()) recordEvent(event, "census");
  if (
    terminal?.type !== "execution-terminal" ||
    !terminal.sourceObservationsComplete
  )
    throw new Error("Incomplete benchmark census: " + JSON.stringify(terminal));
  const census = terminal;
  if (operation !== "check") {
    const options = preview
      ? { all: true, dryRun: true }
      : operation === "normalize"
        ? { files: ["000000.json"] }
        : { all: true };
    for await (const event of session.rewrite(
      preview ? "format" : operation,
      options,
    ))
      recordEvent(event, "rewrite");
    if (
      terminal?.type !==
        (preview ? "format-preview-terminal" : "write-terminal") ||
      !terminal.complete ||
      (preview &&
        (!terminal.preflightComplete || !terminal.sourceObservationsComplete))
    )
      throw new Error(terminal?.message ?? "Incomplete benchmark rewrite.");
  } else if (!terminal.contractSatisfied)
    throw new Error("Benchmark check failed.");
  await session.close();
  session = undefined;
  sample();
  const durationMs = performance.now() - began;
  reader.finish({ status: 0, complete: true });
  process.stdout.write(
    JSON.stringify({
      durationMs,
      requestId,
      runtime: {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
      },
      identity,
      children,
      phases,
      census,
      preflight,
      originalPhysicalSha256: originals.digest("hex"),
      candidatePhysicalSha256: candidates.digest("hex"),
      peak,
      managedPeakBytes: String(managedPeakBytes),
      scratchPeakBytes: String(scratchPeakBytes),
      terminal,
    }) + "\n",
  );
} finally {
  await session?.close();
  clearInterval(sampler);
  ChildProcess.prototype.spawn = launch;
}
