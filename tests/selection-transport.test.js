// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { validateProcessDomain } from "../scripts/performance-contract.js";
import { temporaryDirectory } from "./temporary-directory.js";

const project = fileURLToPath(new URL("../", import.meta.url));

async function observe(t, fault) {
  let settled = false;
  const root = temporaryDirectory(t, "selection-transport-", () => settled);
  const observer = join(root, "observer.cjs");
  const output = join(root, "report.json");
  const supervisor = join(project, "scripts/observe-process-tree.py");
  await writeFile(
    observer,
    [
      'const {spawnSync}=require("node:child_process");',
      'const fs=require("node:fs");',
      'const result=spawnSync(process.env.PYTHON || "python",[' +
        JSON.stringify(supervisor) +
        ',...process.argv.slice(2)],{stdio:["ignore","pipe","inherit"],encoding:"utf8",windowsHide:true});',
      'if(result.status!==0){process.stdout.write(result.stdout??"");process.exit(result.status??1);}',
      "const tree=JSON.parse(result.stdout);",
      'const marker="@@selection-report@@";',
      "switch (" + JSON.stringify(fault) + ") {",
      'case "domain": tree.exitCode=2; tree.cancelled=true; tree.processCount=0; break;',
      'case "domain-failure":',
      '  tree.cleanupError="RuntimeError: stage cleanup failed";',
      '  tree.failures=[{phase:"scratch",type:"RuntimeError",message:"stage cleanup failed"}];',
      "  break;",
      'case "domain-elapsed": delete tree.elapsedMs; break;',
      'case "joined":',
      '  if(tree.stdout.includes("selected-protected")) tree.stdout=tree.stdout.replace("\\n"+marker,marker);',
      "  break;",
      'case "marker-in-json":',
      '  tree.stdout=JSON.stringify({type:"failure",message:marker+"[]"})+"\\n";',
      "  break;",
      'case "stage": fs.writeFileSync(".a.json.json-quality-leaked.tmp","fixture stage\\n",{flag:"wx"}); break;',
      "}",
      'process.stdout.write(JSON.stringify(tree)+"\\n");',
    ].join("\n"),
  );
  const child = spawnSync(
    process.execPath,
    [
      join(project, "scripts/bench-selection.mjs"),
      "--candidate",
      project,
      "--scratch",
      root,
      "--output",
      output,
      "--python",
      process.execPath,
      "--tree-observer",
      observer,
      "--selected-only",
      ...(fault === "stage" ? ["--mode", "writes"] : []),
    ],
    { encoding: "utf8", timeout: 360000, windowsHide: true },
  );
  assert.ifError(child.error);
  const report = JSON.parse(await readFile(output, "utf8"));
  settled =
    child.status !== null &&
    !report.failure &&
    report.trials.length > 0 &&
    report.trials.every(
      (trial) =>
        !trial.retainedScratch &&
        trial.processDomain?.quiescence === "passed" &&
        trial.processDomain.cleanup === "passed",
    );
  return { child, report, last: report.trials.at(-1) };
}

function assertAdverseSamples(report, trial, expected) {
  assert.equal(trial.samples.length, expected);
  assert.ok(trial.samples.every((sample) => Number.isFinite(sample.commandMs)));
  const rows = report.summaries.filter((row) => row.case === trial.case);
  assert.equal(rows.length, expected);
  for (const row of rows) {
    assert.equal(row.observed, 1);
    assert.equal(row.accepted, 0);
    assert.deepEqual(
      [row.minimumMs, row.medianMs, row.maximumMs],
      [null, null, null],
    );
  }
}

test("a quiescent genuine supervisor and the authored data root earn timing credit", async (t) => {
  const { child, report } = await observe(t, "none");
  assert.equal(child.status, 0, child.stderr + JSON.stringify(report.stopped));
  assert.ok(report.summaries.every((row) => row.accepted === row.observed));
  const tree = report.trials[0].processDomain;
  assert.ok(Number.isFinite(tree.elapsedMs) && tree.elapsedMs >= 0);
  const windows = {
    ...tree,
    platform: "win32",
    method: "windows-job",
    metric: "peak-committed-bytes",
    processCount: 2,
  };
  validateProcessDomain(windows, "win32");
  assert.throws(
    () => validateProcessDomain({ ...windows, processCount: 1 }, "win32"),
    /Process-domain process count/u,
  );
  assert.throws(
    () => validateProcessDomain(windows, "win32", undefined, 1),
    /Process-domain process count/u,
  );
  validateProcessDomain({ ...windows, processCount: 3 }, "win32", undefined, 1);
  for (const [field, value] of [
    ["exitCode", 2],
    ["timedOut", true],
    ["cancelled", true],
    ["peakBytes", 0],
    ["samples", undefined],
    ["processCount", 0],
    ["elapsedMs", undefined],
    ["elapsedMs", null],
    ["elapsedMs", -1],
    ["elapsedMs", Infinity],
    ["error", "observer error"],
    ["error", null],
    ["cleanupError", "cleanup error"],
    ["cleanupError", null],
    [
      "failures",
      [{ phase: "observe", type: "RuntimeError", message: "observer error" }],
    ],
    ["failures", []],
  ]) {
    assert.throws(
      () =>
        validateProcessDomain({ ...tree, [field]: value }, process.platform),
      /process-domain/iu,
      field,
    );
  }
  for (const trial of report.trials) {
    assert.equal(trial.dataRootVerification.status, "passed");
    const observed = new Map(trial.dataRootVerification.observed);
    assert.equal(observed.get("unrelated"), "directory");
    assert.equal(
      observed.get(".git"),
      trial.fixture.git ? "directory" : undefined,
    );
  }
});

test("a contradictory process-domain receipt retains timings without credit", async (t) => {
  const { child, report, last } = await observe(t, "domain");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(last.processDomain.exitCode, 2);
  assert.equal(last.processDomain.cancelled, true);
  assert.equal(last.processDomain.processCount, 0);
  assert.match(last.issues.join(" "), /process-domain exit/i);
  assertAdverseSamples(report, last, 2);
});

for (const [fault, issue] of [
  ["domain-failure", /Process-domain failure evidence/u],
  ["domain-elapsed", /Process-domain elapsed time/u],
]) {
  test(
    fault + " keeps both raw timings from a rejected process-domain receipt",
    async (t) => {
      const { child, report, last } = await observe(t, fault);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(last.processDomain.status, "passed");
      if (fault === "domain-failure") {
        assert.match(last.processDomain.cleanupError, /stage cleanup failed/u);
        assert.equal(last.processDomain.failures[0].phase, "scratch");
      } else assert.ok(!Object.hasOwn(last.processDomain, "elapsedMs"));
      assert.match(last.issues.join(" "), issue);
      assertAdverseSamples(report, last, 2);
    },
  );
}

test("a missing inherited LF withholds credit but preserves both worker timings", async (t) => {
  const { child, report, last } = await observe(t, "joined");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(last.case, "selected-protected");
  assert.match(last.issues.join(" "), /Missing LF after inherited failure/u);
  assertAdverseSamples(report, last, 2);
});

test("a worker marker inside inherited JSON does not introduce observations", async (t) => {
  const { child, report, last } = await observe(t, "marker-in-json");
  assert.equal(child.status, 1, child.stderr);
  assert.match(last.issues.join(" "), /Missing worker report/u);
  assertAdverseSamples(report, last, 0);
});

test("a leaked sibling stage is recorded independently before fixture cleanup", async (t) => {
  const { child, report, last } = await observe(t, "stage");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(last.case, "selected-write-changed");
  assert.equal(last.processDomain.quiescence, "passed");
  assert.equal(last.dataRootVerification.status, "failed");
  const stage = ".a.json.json-quality-leaked.tmp";
  assert.ok(
    last.dataRootVerification.observed.some(
      ([name, type]) => name === stage && type === "file",
    ),
  );
  assert.ok(
    !last.dataRootVerification.expected.some(([name]) => name === stage),
  );
  assert.match(last.issues.join(" "), /data-root inventory/iu);
  assertAdverseSamples(report, last, 1);
});
