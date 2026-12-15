// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { validateProcessDomain } from "../scripts/performance-domain.js";
import { temporaryDirectory } from "./temporary-directory.js";

const controller = fileURLToPath(
  new URL("../scripts/bench-orchestration.js", import.meta.url),
);

async function benchmark(
  t,
  fault,
  compareBaseline = false,
  workload = "check",
) {
  let settled = false;
  const root = temporaryDirectory(t, "performance-controller-", () => settled);
  const temp = join(root, "temp");
  const preload = join(root, "receipt.mjs");
  const launched = join(root, "launches.ndjson");
  const delivered = join(root, "delivered.ndjson");
  const allocated = join(root, "allocated.json");
  const setup = join(root, "setup.json");
  const output = join(root, "report.json");
  await Promise.all([
    mkdir(temp),
    writeFile(launched, ""),
    writeFile(delivered, ""),
  ]);
  // Let the real observer and SDK finish. Change only the returned receipt.
  await writeFile(
    preload,
    [
      'import processes from "node:child_process";',
      'import { randomUUID } from "node:crypto";',
      'import { appendFileSync, realpathSync, writeFileSync } from "node:fs";',
      'import files from "node:fs/promises";',
      'import { join } from "node:path";',
      'import { createRequire, syncBuiltinESMExports } from "node:module";',
      "const fault = " + JSON.stringify(fault) + ";",
      "const paths = " +
        JSON.stringify({ temp, launched, delivered, allocated, setup }) +
        ";",
      "const spawn = processes.spawnSync;",
      "const loaded = createRequire(import.meta.url).cache;",
      "const { mkdtemp, rm } = files;",
      "let scratch;",
      "let index=0;",
      "let prior;",
      "files.mkdtemp = async function (prefix, ...args) {",
      "  const directory = await mkdtemp.call(this, prefix, ...args);",
      '  if (prefix === join(paths.temp, "json-quality-benchmark-")) {',
      "    scratch = realpathSync(directory);",
      "    writeFileSync(paths.allocated, JSON.stringify(scratch), { flag: 'wx' });",
      "  }",
      "  return directory;",
      "};",
      'if (fault === "before-launch") processes.execFileSync = function (file, args) {',
      "  writeFileSync(paths.setup, JSON.stringify({file,args}), { flag: 'wx' });",
      '  throw new Error("Injected setup abort before starting Git");',
      "};",
      'if (fault.startsWith("retirement-")) files.rm = function (path, ...args) {',
      "  if (path === scratch) throw Object.assign(new Error('Injected fixture retirement failure'), {code:'EIO'});",
      "  return rm.call(this, path, ...args);",
      "};",
      "const snapshot = ({status,signal,stdout,stderr,error}) => ({",
      "  status:status??null,signal:signal??null,stdout:stdout??null,stderr:stderr??null,",
      "  error:error ? {name:error.name,message:error.message,code:error.code,errno:error.errno,syscall:error.syscall} : null,",
      "});",
      "const append = (file, record) => appendFileSync(file, JSON.stringify(record) + '\\n');",
      "function mutate(child, began) {",
      "  if (child.status !== 0) return;",
      "  const tree = JSON.parse(child.stdout);",
      "  const result = JSON.parse(tree.stdout);",
      "  index++;",
      "  switch (fault) {",
      '    case "baseline-terminal":',
      "      if(index===2) delete result.terminal;",
      "      break;",
      '    case "baseline-replay":',
      "      if(index!==2 && index!==3) break;",
      '    case "replay":',
      '    case "sample-replay":',
      '      if (fault === "sample-replay" && index === 1) break;',
      "      if (prior) {",
      "        const remaining = prior.elapsedMs + 10 - (performance.now() - began);",
      "        if (remaining > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, remaining);",
      "        child.stdout = prior.stdout;",
      "        return child;",
      "      }",
      "      prior = { stdout: child.stdout, elapsedMs: tree.elapsedMs };",
      "      return;",
      '    case "wrong-request": {',
      "      const stale = randomUUID();",
      "      for (const event of [result, result.census, result.terminal, result.preflight]) if (event) event.requestId = stale;",
      "      break;",
      "    }",
      '    case "missing-native": delete result.identity; break;',
      '    case "sdk-refusal": result.terminal.contractSatisfied = false; break;',
      '    case "worker-outlasts-domain": result.durationMs = tree.elapsedMs + 1; break;',
      '    case "child-outlasts-worker":',
      "      result.children[0].durationMs = (result.durationMs + tree.elapsedMs) / 2;",
      "      break;",
      '    case "child-outlasts-domain": result.children[0].durationMs = tree.elapsedMs + 1; break;',
      '    case "negative-child-start": result.children[0].startMs = -1; break;',
      '    case "missing-child-interval": delete result.children[0].durationMs; break;',
      '    case "incomplete-child": result.children[0].code = null; break;',
      '    case "missing-required-child": result.children.pop(); break;',
      '    case "format-without-rewrite":',
      "      delete result.phases.rewrite;",
      "      result.children.length = 4;",
      "      break;",
      '    case "child-crosses-opening": {',
      "      const [first, next] = result.children;",
      "      const opening = result.phases.census.execution;",
      "      first.durationMs = (opening.lastMs + next.startMs) / 2 - first.startMs;",
      "      break;",
      "    }",
      '    case "retirement-after-rejection":',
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
      '    case "supervisor-zero-pid": child.pid = 0; return;',
      '    case "supervisor-spawn-error":',
      "      child.status = null;",
      '      child.signal = "SIGTERM";',
      '      child.error = Object.assign(new Error("supervisor spawn timed out"), {code:"ETIMEDOUT", errno:-4039, syscall:"spawnSync python"});',
      '      child.stderr = "outer timeout diagnostic";',
      "      break;",
      '    case "supervisor-warning":',
      '      child.stderr = "outer supervisor notice";',
      "      break;",
      '    case "supervisor-missing-quiescence": delete tree.quiescence; break;',
      '    case "supervisor-missing-cleanup": delete tree.cleanup; break;',
      '    case "supervisor-contradictory-error": tree.error = "Contradictory supervisor error"; break;',
      '    case "supervisor-failed-quiescence": tree.quiescence = "failed"; tree.cleanupError = "Quiescence failed"; break;',
      '    case "supervisor-bad-process-count": tree.processCount = process.platform === "win32" ? 2 : 0; break;',
      '    case "supervisor-minimal": child.stdout = JSON.stringify({cleanup:"passed", quiescence:"passed"}); return;',
      "  }",
      "  tree.stdout = JSON.stringify(result);",
      "  child.stdout = JSON.stringify(tree);",
      "}",
      "processes.spawnSync = function (file, argv, options) {",
      "  const startsObserver = argv?.[0]?.endsWith('observe-process-tree.py');",
      '  if (startsObserver && Object.keys(loaded).some((path) => path.endsWith("json-quality.node"))) throw new Error("Controller preloaded the measured addon");',
      "  const fixture = startsObserver ? realpathSync(argv[argv.indexOf('--') + 4]) : null;",
      "  const began = performance.now();",
      "  const child = spawn.call(this, file, argv, options);",
      "  if (startsObserver) {",
      "    append(paths.launched, { argument:argv.at(-1), fixture, pid:child.pid, receipt:snapshot(child) });",
      "    mutate(child, began);",
      "    append(paths.delivered, { pid:child.pid, receipt:snapshot(child) });",
      "  }",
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
      workload,
      "--files",
      "1",
      "--repetitions",
      fault === "sample-replay" ? "2" : "1",
      ...(fault === "wrong-exclusions" ? ["--excluded-files", "1"] : []),
      ...(compareBaseline
        ? ["--baseline", fileURLToPath(new URL("../", import.meta.url))]
        : []),
      "--output",
      output,
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
      env: {
        ...process.env,
        TEMP: temp,
        TMP: temp,
        TMPDIR: temp,
        ...(fault === "supervisor-absent"
          ? { PYTHON: join(temp, "missing-observer-python.exe") }
          : {}),
      },
    },
  );
  assert.ifError(child.error);
  assert.equal(child.signal, null);
  const scratch = JSON.parse(await readFile(allocated, "utf8"));
  assert.equal(dirname(scratch), temp);
  assert.match(basename(scratch), /^json-quality-benchmark-/u);
  const lines = async (path) =>
    (await readFile(path, "utf8")).split("\n").filter(Boolean).map(JSON.parse);
  const originals = await lines(launched);
  const launches = originals.map(({ argument, fixture, pid, receipt }) => {
    assert.equal(fixture, join(scratch, "fixture"));
    assert.equal(receipt.signal, null);
    if (fault === "supervisor-absent") {
      assert.equal(pid, 0);
      assert.equal(receipt.status, null);
      assert.equal(receipt.stdout, null);
      assert.equal(receipt.stderr, null);
      assert.equal(receipt.error.code, "ENOENT");
      return { argument, observed: null };
    }
    assert.ok(Number.isSafeInteger(pid) && pid > 0);
    assert.equal(receipt.status, 0);
    assert.equal(receipt.error, null);
    const tree = JSON.parse(receipt.stdout);
    const result = JSON.parse(tree.stdout);
    assert.equal(argument, result.requestId);
    assert.ok(Array.isArray(result.children));
    validateProcessDomain(
      tree,
      process.platform,
      tree.stderr,
      result.children.length,
    );
    assert.ok(
      Number.isFinite(result.durationMs) &&
        result.durationMs >= 0 &&
        result.durationMs <= tree.elapsedMs,
    );
    assert.ok(
      result.children.every(
        ({ startMs, durationMs, code, signal }) =>
          Number.isFinite(startMs) &&
          startMs >= 0 &&
          Number.isFinite(durationMs) &&
          durationMs >= 0 &&
          startMs + durationMs <= result.durationMs &&
          Number.isInteger(code) &&
          signal === null,
      ),
    );
    return { argument, observed: result.requestId };
  });
  if (fault === "before-launch") {
    assert.deepEqual(originals, []);
    assert.deepEqual(JSON.parse(await readFile(setup, "utf8")), {
      file: "git",
      args: ["--version"],
    });
  } else assert.ok(launches.length > 0);
  // Only the genuine observer, or a witnessed setup abort before any child,
  // can authorize test cleanup. The report being tested cannot authorize it.
  settled = true;
  const report = JSON.parse(await readFile(output, "utf8"));
  const deliveries = await lines(delivered);
  const supplied = deliveries.map(({ receipt }) => receipt);
  assert.equal(supplied.length, launches.length);
  return { child, report, launches, scratch, temp, supplied, deliveries };
}

async function assertScratch({ child, report, scratch, temp }, retained) {
  if (retained) {
    assert.equal(report.retainedScratch, scratch);
    assert.ok(
      child.stderr.includes("Benchmark fixture retained at " + scratch),
    );
    assert.equal(await realpath(scratch), scratch);
    assert.equal(
      await realpath(join(scratch, "fixture")),
      join(scratch, "fixture"),
    );
    assert.equal(
      await readFile(join(scratch, "fixture", "000000.json"), "utf8"),
      '{\n  "value": 0\n}\n',
    );
    assert.deepEqual(await readdir(temp), [basename(scratch)]);
  } else {
    assert.ok(!Object.hasOwn(report, "retainedScratch"));
    assert.deepEqual(await readdir(temp), []);
  }
}

test("the controller supplies a distinct request to each candidate trial", async (t) => {
  const result = await benchmark(t, "none");
  const { child, report, launches } = result;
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
  await assertScratch(result, false);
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
      const result = await benchmark(t, fault, true);
      const { report, child, supplied } = result;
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
      assert.deepEqual(
        report.observations.at(-1).supervisorOutput,
        supplied.at(-1),
      );
      await assertScratch(result, fault === "baseline-replay");
      assert.equal(report.warmups.length, 2);
      if (fault === "baseline-replay") {
        assert.equal(supplied[2].stdout, supplied[1].stdout);
        assert.equal(
          report.samples[0].requestId,
          report.warmups.find((x) => x.variant === "baseline").requestId,
        );
      }
    },
  );
}

test("a replayed warmup is retained as adverse evidence and never summarized", async (t) => {
  const result = await benchmark(t, "replay");
  const { child, report, supplied } = result;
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
  assert.deepEqual(report.observations[1].supervisorOutput, supplied[1]);
  assert.equal(supplied[1].stdout, supplied[0].stdout);
  assert.ok(!Object.hasOwn(report, "summaries"));
  await assertScratch(result, true);
});

test("replaying a measured receipt cannot authorize fixture retirement", async (t) => {
  const result = await benchmark(t, "sample-replay");
  const { child, report, supplied } = result;
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.match(report.error, /Reused performance trial/u);
  assert.equal(report.warmups.length, 1);
  assert.equal(report.samples.length, 2);
  assert.equal(supplied[2].stdout, supplied[1].stdout);
  assert.equal(report.samples[1].requestId, report.samples[0].requestId);
  assert.notEqual(
    report.observations[2].plannedRequestId,
    report.samples[1].requestId,
  );
  assert.deepEqual(report.observations[2].supervisorOutput, supplied[2]);
  assert.ok(!Object.hasOwn(report, "summaries"));
  await assertScratch(result, true);
});

for (const [fault, reason] of [
  ["wrong-request", /Benchmark request ID differs from the planned trial/u],
  ["sdk-refusal", /Performance check outcome/u],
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
      const result = await benchmark(t, fault);
      const { child, report, supplied } = result;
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
      assert.deepEqual(attempt.supervisorOutput, supplied[0]);
      const { stdout, stderr } = attempt.workloadOutput;
      assert.equal(typeof stderr, "string");
      const raw = JSON.parse(stdout);
      assert.equal(warmup.requestId, raw.requestId);
      assert.deepEqual(warmup.children, raw.children);
      assert.ok(!Object.hasOwn(report, "summaries"));
      await assertScratch(
        result,
        fault === "missing-children" || fault === "wrong-request",
      );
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
      const result = await benchmark(t, `invalid-${stage}-json`);
      const { child, report, supplied } = result;
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.status, "failed");
      assert.deepEqual(report.warmups, []);
      assert.deepEqual(report.samples, []);
      assert.equal(report.observations.length, 1);
      const [attempt] = report.observations;
      assert.deepEqual(attempt.supervisorOutput, supplied[0]);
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
      await assertScratch(result, true);
    },
  );
}

test("a nonzero supervisor exit preserves both diagnostic channels and the parsed trial", async (t) => {
  const result = await benchmark(t, "supervisor-exit");
  const { child, report, supplied } = result;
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
  assert.deepEqual(attempt.supervisorOutput, supplied[0]);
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
  await assertScratch(result, true);
});

test("a supervisor signal contradicting a zero exit still rejects the measured trial", async (t) => {
  const result = await benchmark(t, "supervisor-signal");
  const { child, report, supplied } = result;
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.match(report.error, /exit 0, signal SIGTERM/u);
  assert.equal(report.warmups.length, 1);
  const [{ supervisorOutput, workloadOutput }] = report.observations;
  assert.deepEqual(supervisorOutput, supplied[0]);
  assert.equal(supervisorOutput.status, 0);
  assert.equal(supervisorOutput.signal, "SIGTERM");
  assert.equal(
    JSON.parse(supervisorOutput.stdout).stdout,
    workloadOutput.stdout,
  );
  assert.ok(!Object.hasOwn(report, "summaries"));
  await assertScratch(result, true);
});

test("a zero supervisor PID contradicts the completed observed launch", async (t) => {
  const result = await benchmark(t, "supervisor-zero-pid");
  const { child, report, deliveries } = result;
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.match(report.error, /Invalid supervisor PID/u);
  assert.equal(deliveries.length, 1);
  const [{ pid, receipt }] = deliveries;
  assert.equal(pid, 0);
  assert.equal(receipt.status, 0);
  assert.equal(receipt.signal, null);
  assert.deepEqual(report.observations[0].supervisorOutput, receipt);
  assert.ok(!Object.hasOwn(report, "summaries"));
  await assertScratch(result, true);
});

test("a worker that outlasts its process domain cannot authorize fixture retirement", async (t) => {
  const result = await benchmark(t, "worker-outlasts-domain");
  const { child, report, supplied } = result;
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.match(report.error, /Performance sample timing/u);
  assert.equal(report.warmups.length, 1);
  assert.equal(
    report.warmups[0].durationMs,
    report.warmups[0].tree.elapsedMs + 1,
  );
  assert.deepEqual(report.observations[0].supervisorOutput, supplied[0]);
  assert.ok(!Object.hasOwn(report, "summaries"));
  await assertScratch(result, true);
});

for (const workload of ["check", "format"]) {
  for (const [fault, diagnostic] of [
    ["child-outlasts-worker", /Performance child timing/u],
    ["child-outlasts-domain", /Performance child timing/u],
    ["negative-child-start", /Performance child timing/u],
    ["missing-child-interval", /Performance child timing/u],
    ["incomplete-child", /Performance child completion/u],
    ["missing-required-child", /Missing qualification Git observation/u],
    ["child-crosses-opening", /Qualification Git and SDK observation order/u],
  ]) {
    test(`${workload}: ${fault} cannot authorize fixture retirement`, async (t) => {
      const result = await benchmark(t, fault, false, workload);
      const { child, report, supplied } = result;
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.status, "failed");
      assert.equal(report.workload.operation, workload);
      assert.equal(report.warmups.length, 1);
      assert.deepEqual(report.samples, []);
      assert.deepEqual(report.observations[0].supervisorOutput, supplied[0]);
      assert.ok(!Object.hasOwn(report, "summaries"));
      if (fault === "child-crosses-opening") {
        const {
          children: [first, next],
          phases,
          durationMs,
        } = report.warmups[0];
        const ended = first.startMs + first.durationMs;
        assert.ok(first.startMs <= phases.census.execution.firstMs);
        assert.ok(ended > phases.census.execution.lastMs);
        assert.ok(ended <= next.startMs && ended <= durationMs);
      }
      await assertScratch(result, true);
      assert.match(report.error, diagnostic);
    });
  }
}

test("format with only census evidence cannot authorize fixture retirement", async (t) => {
  const result = await benchmark(t, "format-without-rewrite", false, "format");
  const { child, report, supplied } = result;
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.equal(report.workload.operation, "format");
  assert.equal(report.warmups.length, 1);
  const [{ phases, children }] = report.warmups;
  assert.deepEqual(Object.keys(phases), ["census"]);
  assert.deepEqual(
    children.map(({ role }) => role),
    ["git-root", "git-census", "git-root", "git-census"],
  );
  assert.deepEqual(report.samples, []);
  assert.deepEqual(report.observations[0].supervisorOutput, supplied[0]);
  assert.ok(!Object.hasOwn(report, "summaries"));
  await assertScratch(result, true);
  assert.match(report.error, /Performance phase stages/u);
});

test("a supervisor spawn timeout retains the structured outer error and inner receipt", async (t) => {
  const result = await benchmark(t, "supervisor-spawn-error");
  const { child, report, supplied } = result;
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.match(
    report.error,
    /supervisor spawn timed out.*outer timeout diagnostic/isu,
  );
  assert.equal(report.warmups.length, 1);
  const [{ supervisorOutput, workloadOutput }] = report.observations;
  assert.deepEqual(supervisorOutput, supplied[0]);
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
  await assertScratch(result, true);
});

test("outer stderr alone leaves a successful supervisor receipt admissible", async (t) => {
  const result = await benchmark(t, "supervisor-warning");
  const { child, report } = result;
  assert.equal(child.status, 0, child.stderr);
  assert.equal(report.status, "passed");
  assert.equal(report.warmups.length, 1);
  assert.equal(report.samples.length, 1);
  assert.ok(
    report.observations.every(
      (attempt) => !Object.hasOwn(attempt, "supervisorOutput"),
    ),
  );
  await assertScratch(result, false);
});

test("a setup error before any child launch permits fixture retirement", async (t) => {
  const result = await benchmark(t, "before-launch");
  const { child, report, launches } = result;
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.match(report.error, /Injected setup abort before starting Git/u);
  assert.deepEqual(launches, []);
  assert.deepEqual(report.observations, []);
  assert.ok(!Object.hasOwn(report, "summaries"));
  await assertScratch(result, false);
});

test("a missing observer executable permits fixture retirement", async (t) => {
  const result = await benchmark(t, "supervisor-absent");
  const { child, report, launches, supplied } = result;
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.status, "failed");
  assert.equal(launches.length, 1);
  assert.equal(launches[0].observed, null);
  assert.equal(report.observations.length, 1);
  assert.deepEqual(report.observations[0].supervisorOutput, supplied[0]);
  assert.equal(report.observations[0].supervisorOutput.error.code, "ENOENT");
  assert.ok(!Object.hasOwn(report, "summaries"));
  await assertScratch(result, false);
});

for (const fault of [
  "supervisor-missing-quiescence",
  "supervisor-missing-cleanup",
  "supervisor-contradictory-error",
  "supervisor-failed-quiescence",
  "supervisor-bad-process-count",
  "supervisor-minimal",
]) {
  test(fault + " reports and retains the unconfirmed fixture", async (t) => {
    const result = await benchmark(t, fault);
    const { child, report, launches, supplied } = result;
    assert.equal(child.status, 1, child.stderr);
    assert.equal(report.status, "failed");
    assert.equal(launches.length, 1);
    assert.equal(report.observations.length, 1);
    assert.deepEqual(report.observations[0].supervisorOutput, supplied[0]);
    assert.deepEqual(report.samples, []);
    assert.ok(!Object.hasOwn(report, "summaries"));
    await assertScratch(result, true);
  });
}

for (const fault of ["retirement-failed", "retirement-after-rejection"]) {
  test(
    fault + " emits adverse evidence without timing summaries",
    async (t) => {
      const result = await benchmark(t, fault);
      const { child, report, supplied } = result;
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.status, "failed");
      assert.match(
        JSON.stringify(report.cleanupError),
        /Injected fixture retirement failure/u,
      );
      assert.ok(!Object.hasOwn(report, "summaries"));
      if (fault === "retirement-after-rejection") {
        assert.match(report.error, /Benchmark native identity differs/u);
        assert.deepEqual(report.observations[0].supervisorOutput, supplied[0]);
      } else assert.equal(report.samples.length, 1);
      await assertScratch(result, true);
    },
  );
}
