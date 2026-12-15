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
      "let index=0;",
      "let warmup;",
      "processes.spawnSync = function (file, argv, options) {",
      '  if (argv?.[0]?.endsWith("observe-process-tree.py") && Object.keys(loaded).some((path) => path.endsWith("json-quality.node"))) throw new Error("Controller preloaded the measured addon");',
      "  const began = performance.now();",
      "  const child = spawn.call(this, file, argv, options);",
      '  if (!argv?.[0]?.endsWith("observe-process-tree.py") || child.status !== 0) return child;',
      "  const tree = JSON.parse(child.stdout);",
      "  const result = JSON.parse(tree.stdout);",
      "  index++;",
      "  appendFileSync(" +
        JSON.stringify(launched) +
        ', JSON.stringify({ argument: argv.at(-1), observed: result.requestId }) + "\\n");',
      "  switch (" + JSON.stringify(fault) + ") {",
      '    case "baseline-terminal":',
      "      if(index===2) delete result.terminal;",
      "      break;",
      '    case "baseline-replay":',
      "      if(index!==2 && index!==3) break;",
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
      '    case "supervisor-exit":',
      '      tree.stderr = "inner workload diagnostic";',
      "      child.status = 29;",
      '      child.stderr = "outer supervisor diagnostic\\n";',
      "      break;",
      '    case "supervisor-signal":',
      '      child.signal = "SIGTERM";',
      "      break;",
      '    case "supervisor-spawn-error":',
      "      child.status = null;",
      '      child.signal = "SIGTERM";',
      '      child.error = Object.assign(new Error("supervisor spawn timed out"), {code:"ETIMEDOUT", errno:-4039, syscall:"spawnSync python"});',
      '      child.stderr = "outer timeout diagnostic";',
      "      break;",
      '    case "supervisor-warning":',
      '      child.stderr = "outer supervisor notice";',
      "      break;",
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

for (const fault of ["baseline-replay", "baseline-terminal"]) {
  test(
    fault + " is rejected for a comparison using the current protocol",
    async (t) => {
      const { report, child } = await benchmark(t, fault, true);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.status, "failed");
      assert.match(
        report.error,
        fault === "baseline-replay"
          ? /Reused performance trial/u
          : /Performance check outcome/u,
      );
      assert.equal(report.observations.at(-1).variant, "baseline");
      assert.ok(!Object.hasOwn(report, "summaries"));
      assert.equal(report.warmups.length, 2);
      if (fault === "baseline-replay") {
        assert.equal(
          report.samples[0].requestId,
          report.warmups.find((x) => x.variant === "baseline").requestId,
        );
      }
    },
  );
}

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
              status: 0,
              signal: null,
              stdout: "broken supervisor output",
              stderr: "supervisor diagnostic",
              error: null,
            },
      );
      assert.ok(!Object.hasOwn(report, "summaries"));
    },
  );
}

test("a nonzero supervisor exit preserves both diagnostic channels and the parsed trial", async (t) => {
  const { child, report } = await benchmark(t, "supervisor-exit");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.match(
    report.error,
    /supervisor.*exit 29.*outer supervisor diagnostic/iu,
  );
  assert.equal(report.warmups.length, 1);
  assert.deepEqual(report.samples, []);
  assert.ok(!Object.hasOwn(report, "summaries"));
  const [attempt] = report.observations;
  assert.equal(attempt.status, "passed");
  assert.equal(attempt.workloadOutput.stderr, "inner workload diagnostic");
  const { status, signal, stdout, stderr, error } = attempt.supervisorOutput;
  assert.deepEqual(
    { status, signal, stderr, error },
    {
      status: 29,
      signal: null,
      stderr: "outer supervisor diagnostic\n",
      error: null,
    },
  );
  assert.equal(JSON.parse(stdout).status, "passed");
  assert.equal(JSON.parse(stdout).stdout, attempt.workloadOutput.stdout);
  const workload = JSON.parse(attempt.workloadOutput.stdout);
  assert.equal(report.warmups[0].requestId, workload.requestId);
  assert.deepEqual(report.warmups[0].children, workload.children);
});

test("a supervisor signal contradicting a zero exit still rejects the measured trial", async (t) => {
  const { child, report } = await benchmark(t, "supervisor-signal");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.match(report.error, /exit 0, signal SIGTERM/u);
  assert.equal(report.warmups.length, 1);
  const [{ supervisorOutput, workloadOutput }] = report.observations;
  assert.equal(supervisorOutput.status, 0);
  assert.equal(supervisorOutput.signal, "SIGTERM");
  assert.equal(
    JSON.parse(supervisorOutput.stdout).stdout,
    workloadOutput.stdout,
  );
  assert.ok(!Object.hasOwn(report, "summaries"));
});

test("a supervisor spawn timeout retains the structured outer error and inner receipt", async (t) => {
  const { child, report } = await benchmark(t, "supervisor-spawn-error");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.match(
    report.error,
    /supervisor spawn timed out.*outer timeout diagnostic/isu,
  );
  assert.equal(report.warmups.length, 1);
  const [{ supervisorOutput, workloadOutput }] = report.observations;
  assert.equal(supervisorOutput.status, null);
  assert.equal(supervisorOutput.signal, "SIGTERM");
  assert.equal(supervisorOutput.stderr, "outer timeout diagnostic");
  assert.equal(supervisorOutput.error.code, "ETIMEDOUT");
  assert.equal(supervisorOutput.error.errno, -4039);
  assert.equal(supervisorOutput.error.syscall, "spawnSync python");
  assert.equal(supervisorOutput.error.message, "supervisor spawn timed out");
  assert.equal(
    JSON.parse(supervisorOutput.stdout).stdout,
    workloadOutput.stdout,
  );
  assert.ok(!Object.hasOwn(report, "summaries"));
});

test("outer stderr alone leaves a successful supervisor receipt admissible", async (t) => {
  const { child, report } = await benchmark(t, "supervisor-warning");
  assert.equal(child.status, 0, child.stderr);
  assert.equal(report.status, "passed");
  assert.equal(report.warmups.length, 1);
  assert.equal(report.samples.length, 1);
  assert.ok(
    report.observations.every(
      (attempt) => !Object.hasOwn(attempt, "supervisorOutput"),
    ),
  );
});
