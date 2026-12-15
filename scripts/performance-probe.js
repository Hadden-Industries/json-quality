// SPDX-License-Identifier: AGPL-3.0-only
// One isolated synthetic workload; native diagnostic events observe real children.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { observePerformanceChildren } from "./performance-children.js";

// Keep cold product module loading inside the measured worker interval.
const began = performance.now();
const [sourceRoot, directory, operation, recipe, requestId] =
  process.argv.slice(2);
const workload = JSON.parse(recipe);
assert.equal(workload.operation, operation);
assert.match(
  requestId,
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
);
const root = realpathSync.native(directory);
const children = [];
const restore = observePerformanceChildren(root, began, children);
const { performanceSdkFixture } = await import("./performance-sdk.js");
const { commandEvidence } = await import("../src/command-result.js");
const { assertJsonQualityEvent } = await import("../src/events.js");
const { physicalIdentity } = await import("../src/source-observation.js");

const check = operation === "check",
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
  phases = {},
  peak = { rss: 0, heapUsed: 0, external: 0, arrayBuffers: 0 };
function sample() {
  const memory = process.memoryUsage();
  for (const key of Object.keys(peak))
    peak[key] = Math.max(peak[key], memory[key]);
}
const sampler = setInterval(sample, 10);
let session,
  fixture,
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
  fixture(event, stage);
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
  fixture = performanceSdkFixture(root, identity, requested, workload);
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
  restore();
}
