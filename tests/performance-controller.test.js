// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { temporaryDirectory } from "./temporary-directory.js";

const controller = fileURLToPath(
  new URL("../scripts/bench-orchestration.js", import.meta.url),
);

async function benchmark(t, fault, compareBaseline = false) {
  const root = temporaryDirectory(t, "performance-controller-");
  const preload = join(root, "receipt.mjs");
  const launched = join(root, "launches.ndjson");
  const output = join(root, "report.json");
  // Let the real observer and SDK finish. Change only the returned receipt.
  await writeFile(
    preload,
    [
      'import processes from "node:child_process";',
      'import { randomUUID } from "node:crypto";',
      'import { appendFileSync } from "node:fs";',
      'import { createRequire, syncBuiltinESMExports } from "node:module";',
      "const spawn = processes.spawnSync;",
      "const loaded = createRequire(import.meta.url).cache;",
      "let warmup;",
      "processes.spawnSync = function (file, argv, options) {",
      '  if (argv?.[0]?.endsWith("observe-process-tree.py") && Object.keys(loaded).some((path) => path.endsWith("json-quality.node"))) throw new Error("Controller preloaded the measured addon");',
      "  const began = performance.now();",
      "  const child = spawn.call(this, file, argv, options);",
      '  if (!argv?.[0]?.endsWith("observe-process-tree.py") || child.status !== 0) return child;',
      "  const tree = JSON.parse(child.stdout);",
      "  const result = JSON.parse(tree.stdout);",
      "  appendFileSync(" +
        JSON.stringify(launched) +
        ', JSON.stringify({ argument: argv.at(-1), observed: result.requestId }) + "\\n");',
      "  switch (" + JSON.stringify(fault) + ") {",
      '    case "replay":',
      "      if (warmup) {",
      "        const remaining = warmup.elapsedMs + 10 - (performance.now() - began);",
      "        if (remaining > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, remaining);",
      "        child.stdout = JSON.stringify(warmup);",
      "        return child;",
      "      }",
      "      warmup = structuredClone(tree);",
      "      break;",
      '    case "wrong-request": {',
      "      const stale = randomUUID();",
      "      for (const event of [result, result.census, result.terminal, result.preflight]) if (event) event.requestId = stale;",
      "      break;",
      "    }",
      '    case "missing-native": delete result.identity; break;',
      '    case "wrong-native": result.identity.coreSourceInputsSha256 = "0".repeat(64); break;',
      '    case "missing-children": delete result.children; break;',
      '    case "wrong-exclusions": result.census.excludedSourceCount = "0"; break;',
      '    case "worker-metadata": Object.assign(result, {variant:"other", repetition:5, wallMs:0, counts:{}, tree:{}}); break;',
      '    case "invalid-worker-json":',
      '      tree.stdout = "broken workload output";',
      '      tree.stderr = "workload diagnostic";',
      "      child.stdout = JSON.stringify(tree);",
      "      return child;",
      '    case "invalid-supervisor-json":',
      '      child.stdout = "broken supervisor output";',
      '      child.stderr = "supervisor diagnostic";',
      "      return child;",
      "  }",
      "  tree.stdout = JSON.stringify(result);",
      "  child.stdout = JSON.stringify(tree);",
      "  return child;",
      "};",
      "syncBuiltinESMExports();",
    ].join("\n"),
  );
  const child = spawnSync(
    process.execPath,
    [
      "--import",
      pathToFileURL(preload).href,
      controller,
      "--workload",
      "check",
      "--files",
      "1",
      "--repetitions",
      "1",
      ...(fault === "wrong-exclusions" ? ["--excluded-files", "1"] : []),
      ...(compareBaseline
        ? ["--baseline", fileURLToPath(new URL("../", import.meta.url))]
        : []),
      "--output",
      output,
    ],
    { encoding: "utf8", windowsHide: true, timeout: 60000 },
  );
  assert.ifError(child.error);
  const report = JSON.parse(await readFile(output, "utf8"));
  const launches = (await readFile(launched, "utf8"))
    .trimEnd()
    .split("\n")
    .map(JSON.parse);
  return { child, report, launches };
}

test("the controller supplies a distinct request to each candidate trial", async (t) => {
  const { child, report, launches } = await benchmark(t, "none");
  assert.equal(child.status, 0, child.stderr);
  assert.equal(report.status, "passed");
  assert.equal(report.warmups.length, 1);
  assert.equal(report.samples.length, 1);
  const requests = [report.warmups[0].requestId, report.samples[0].requestId];
  assert.notEqual(requests[0], requests[1]);
  assert.deepEqual(
    launches,
    requests.map((id) => ({ argument: id, observed: id })),
  );
  assert.equal(report.summaries.candidate.medianMs, report.samples[0].wallMs);
});

test("an updated baseline probe receives its request argument and remains a separate comparison", async (t) => {
  const { child, report, launches } = await benchmark(t, "none", true);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(report.status, "passed");
  assert.deepEqual(report.warmups.map(({ variant }) => variant).sort(), [
    "baseline",
    "candidate",
  ]);
  assert.deepEqual(report.samples.map(({ variant }) => variant).sort(), [
    "baseline",
    "candidate",
  ]);
  assert.deepEqual(Object.keys(report.summaries).sort(), [
    "baseline",
    "candidate",
  ]);
  assert.equal(launches.length, 4);
  assert.equal(new Set(launches.map(({ argument }) => argument)).size, 4);
  for (const { argument, observed } of launches)
    assert.equal(argument, observed);
});

test("a replayed warmup is retained as adverse evidence and never summarized", async (t) => {
  const { child, report } = await benchmark(t, "replay");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.match(report.error, /Reused performance trial/u);
  assert.equal(report.warmups.length, 1);
  assert.equal(report.samples.length, 1);
  assert.equal(report.samples[0].repetition, 0);
  assert.equal(report.samples[0].requestId, report.warmups[0].requestId);
  assert.notEqual(
    report.observations[1].plannedRequestId,
    report.samples[0].requestId,
  );
  assert.equal(
    JSON.parse(report.observations[1].workloadOutput.stdout).requestId,
    report.warmups[0].requestId,
  );
  assert.ok(!Object.hasOwn(report, "summaries"));
});

for (const [fault, reason] of [
  ["wrong-request", /Benchmark request ID differs from the planned trial/u],
  ["missing-native", /Missing benchmark native identity/u],
  [
    "wrong-native",
    /Benchmark native identity differs from the verified component/u,
  ],
  ["missing-children", /Missing benchmark child observations/u],
  ["wrong-exclusions", /Benchmark exclusion accounting differs from fixture/u],
  ["worker-metadata", /Benchmark worker supplied controller metadata/u],
]) {
  test(
    fault + " preserves a rejected warmup and its original workload output",
    async (t) => {
      const { child, report } = await benchmark(t, fault);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.status, "failed");
      assert.match(report.error, reason);
      assert.equal(report.warmups.length, 1);
      assert.equal(report.samples.length, 0);
      const [warmup] = report.warmups;
      assert.equal(warmup.variant, "candidate");
      assert.equal(warmup.repetition, -1);
      assert.ok(warmup.wallMs > 0);
      const [attempt] = report.observations;
      const { stdout, stderr } = attempt.workloadOutput;
      assert.equal(typeof stderr, "string");
      const raw = JSON.parse(stdout);
      assert.equal(warmup.requestId, raw.requestId);
      assert.deepEqual(warmup.children, raw.children);
      assert.ok(!Object.hasOwn(report, "summaries"));
      if (fault === "worker-metadata") {
        assert.equal(raw.variant, "other");
        assert.equal(raw.repetition, 5);
      }
    },
  );
}

for (const stage of ["worker", "supervisor"]) {
  test(
    "invalid " + stage + " JSON retains the raw output of the failed attempt",
    async (t) => {
      const { child, report } = await benchmark(t, `invalid-${stage}-json`);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.status, "failed");
      assert.deepEqual(report.warmups, []);
      assert.deepEqual(report.samples, []);
      assert.equal(report.observations.length, 1);
      const [attempt] = report.observations;
      assert.deepEqual(
        stage === "worker" ? attempt.workloadOutput : attempt.supervisorOutput,
        stage === "worker"
          ? { stdout: "broken workload output", stderr: "workload diagnostic" }
          : {
              stdout: "broken supervisor output",
              stderr: "supervisor diagnostic",
            },
      );
      assert.ok(!Object.hasOwn(report, "summaries"));
    },
  );
}
