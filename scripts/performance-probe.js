// SPDX-License-Identifier: AGPL-3.0-only
// One isolated synthetic workload; native diagnostic events observe real children.
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const [sourceRoot, root, operation] = process.argv.slice(2),
  children = [],
  phases = {},
  peak = { rss: 0, heapUsed: 0, external: 0, arrayBuffers: 0 },
  began = performance.now();
function sample() {
  const memory = process.memoryUsage();
  for (const key of Object.keys(peak))
    peak[key] = Math.max(peak[key], memory[key]);
}
const observe = ({ process: child }) => {
  const started = performance.now();
  child.once("spawn", () => {
    const args = child.spawnargs,
      role = args.includes("check-ignore")
        ? "git-ignore"
        : args.includes("ls-files")
          ? "git-census"
          : "other";
    const entry = {
      role,
      startMs: started - began,
      durationMs: null,
      code: null,
    };
    children.push(entry);
    child.once("close", (code) => {
      entry.durationMs = performance.now() - started;
      entry.code = code;
    });
  });
};
subscribe("child_process", observe);
const sampler = setInterval(sample, 10);
let session,
  identity,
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
  session = await openJsonRepositorySession({ root });
  identity = session.implementationIdentity;
  for await (const event of session.check()) recordEvent(event, "census");
  if (
    terminal?.type !== "execution-terminal" ||
    !terminal.sourceObservationsComplete
  )
    throw new Error("Incomplete benchmark census: " + JSON.stringify(terminal));
  const census = {
    inventoryMemberCount: terminal.inventoryMemberCount,
    excludedSourceCount: terminal.excludedSourceCount,
    prunedDirectoryCount: terminal.prunedDirectoryCount,
  };
  if (operation !== "check") {
    const preview = operation === "format-preview";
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
  process.stdout.write(
    JSON.stringify({
      durationMs: performance.now() - began,
      identity,
      children,
      phases,
      census,
      peak,
      managedPeakBytes: String(managedPeakBytes),
      scratchPeakBytes: String(scratchPeakBytes),
      terminal: {
        type: terminal.type,
        complete: terminal.complete,
        inventoryMemberCount: terminal.inventoryMemberCount,
        writtenPathCount: terminal.writtenPathCount,
        ...(operation === "format-preview" && {
          selectedPathCount: terminal.selectedPathCount,
          changedPathCount: terminal.changedPathCount,
        }),
      },
    }) + "\n",
  );
} finally {
  await session?.close();
  clearInterval(sampler);
  unsubscribe("child_process", observe);
}
