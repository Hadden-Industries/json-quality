// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { validateProcessDomain } from "../scripts/performance-contract.js";
import { validateJsonQualityEvent } from "../src/events.js";
import { temporaryDirectory } from "./temporary-directory.js";

const project = fileURLToPath(new URL("../", import.meta.url));

async function observe(t, fault, staleDelivery) {
  let settled = false;
  const root = temporaryDirectory(t, "selection-transport-", () => settled);
  const observer = join(root, "observer.cjs");
  const output = join(root, "report.json");
  const attestation = join(root, "before-mutation.json");
  const storageObservation = join(root, "final-storage-observation.json");
  const sharedCleanup = join(root, "shared-cleanup-attempt.txt");
  const capturedDelivery = join(root, "captured-delivery.json");
  const preload = join(root, "supervisor-result.mjs");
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
      "fs.writeFileSync(" +
        JSON.stringify(attestation) +
        ", JSON.stringify({ fixture: process.cwd(), tree }));",
      'const marker="@@selection-report@@";',
      "switch (" + JSON.stringify(fault) + ") {",
      'case "domain": tree.exitCode=2; tree.cancelled=true; tree.processCount=0; break;',
      'case "domain-failure":',
      '  tree.cleanupError="RuntimeError: stage cleanup failed";',
      '  tree.failures=[{phase:"scratch",type:"RuntimeError",message:"stage cleanup failed"}];',
      "  break;",
      'case "domain-elapsed": delete tree.elapsedMs; break;',
      'case "domain-zero": tree.elapsedMs=0; tree.samples=2; break;',
      'case "domain-missing-closure-sample": tree.samples=1; break;',
      'case "domain-impossible-cadence": tree.samples=Math.ceil(tree.elapsedMs/10)+3; break;',
      'case "domain-exceeds-wall": tree.elapsedMs=1e9; break;',
      'case "command-exceeds-domain":',
      'case "commands-exceed-domain": {',
      '  const lines=tree.stdout.split("\\n");',
      "  const index=lines.findIndex((line)=>line.startsWith(marker));",
      "  const samples=JSON.parse(lines[index].slice(marker.length));",
      "  if (" +
        JSON.stringify(fault) +
        ' === "command-exceeds-domain") samples[0].commandMs=tree.elapsedMs+1;',
      "  else for (const sample of samples) sample.commandMs=tree.elapsedMs*0.75;",
      "  lines[index]=marker+JSON.stringify(samples);",
      '  tree.stdout=lines.join("\\n");',
      "  break;",
      "}",
      'case "cold-worker-stop":',
      'case "cold-invalid-schema":',
      'case "cold-missing-schema":',
      'case "cold-invalid-sequence":',
      'case "cold-missing-sequence":',
      'case "cold-progress-error":',
      'case "cold-incomplete-event-stream":',
      'case "cold-uncorrelated-event-stream":',
      'case "cold-invalid-command":',
      'case "cold-unavailable-command":',
      'case "cold-unrelated-body-read":',
      'case "cold-incomplete-check-terminal":',
      'case "cold-missing-selected-read":',
      'case "cold-missing-selected-open":',
      'case "cold-unexpected-replacement":',
      'case "last-worker-stop": {',
      '  const lines=tree.stdout.split("\\n");',
      "  const index=lines.findIndex((line)=>line.startsWith(marker));",
      "  const samples=JSON.parse(lines[index].slice(marker.length));",
      '  if (samples.length !== 2) throw new Error("Expected a real two-call receipt");',
      "  const [cold, warm] = samples;",
      "  switch (" + JSON.stringify(fault) + ") {",
      '    case "cold-worker-stop": cold.stoppedBeforeNextCall=true; break;',
      '    case "cold-invalid-schema": cold.eventProtocol.schemaValid=false; break;',
      '    case "cold-missing-schema": delete cold.eventProtocol.schemaValid; break;',
      '    case "cold-invalid-sequence": cold.eventProtocol.valid=false; break;',
      '    case "cold-missing-sequence": delete cold.eventProtocol.valid; break;',
      '    case "cold-progress-error": cold.progressError="Injected progress observer failure"; break;',
      '    case "cold-incomplete-event-stream": cold.eventParseComplete=false; break;',
      '    case "cold-uncorrelated-event-stream": cold.eventIdMismatch=true; break;',
      '    case "cold-invalid-command": cold.eventProtocol.commandValid=false; break;',
      '    case "cold-unavailable-command": cold.eventProtocol.commandValid=null; break;',
      '    case "cold-unrelated-body-read": cold.unrelatedBodyReadBytes=1; break;',
      '    case "cold-incomplete-check-terminal": cold.final.complete=false; break;',
      '    case "cold-missing-selected-read": delete cold.targetBodyReadBytes["a.json"]; break;',
      '    case "cold-missing-selected-open": cold.openedTargets=cold.openedTargets.filter((path)=>path!=="a.json"); break;',
      '    case "cold-unexpected-replacement": cold.replacements=["a.json"]; break;',
      '    case "last-worker-stop": warm.stoppedBeforeNextCall=true; break;',
      "  }",
      "  lines[index]=marker+JSON.stringify(samples);",
      '  tree.stdout=lines.join("\\n");',
      "  break;",
      "}",
      'case "surplus-lf": tree.stdout+="\\n"; break;',
      'case "surplus-record": tree.stdout+="{}\\n"; break;',
      'case "blank-prefix": tree.stdout="\\n"+tree.stdout; break;',
      'case "surplus-prefix": tree.stdout=JSON.stringify({type:"notice"})+"\\n"+tree.stdout; break;',
      'case "missing-final-lf": tree.stdout=tree.stdout.slice(0,-1); break;',
      'case "wrong-sample-interval": tree.sampleIntervalMs=-10; break;',
      'case "wrong-count-meaning": tree.processCountMeaning="unknown process accounting"; break;',
      'case "joined":',
      '  if(tree.stdout.includes("selected-protected")) tree.stdout=tree.stdout.replace("\\n"+marker,marker);',
      "  break;",
      'case "joined-inherited-pair":',
      '  if(tree.stdout.includes("selected-protected")) tree.stdout=tree.stdout.replace("\\n", "");',
      "  break;",
      'case "joined-both":',
      'case "joined-both-with-blank-records":',
      'case "joined-both-before-extra-tag":',
      'case "joined-both-after-malformed-tag":',
      'case "joined-both-after-unrelated-tag":',
      'case "joined-after-unrelated-object":',
      '  if (tree.stdout.includes("selected-protected")) {',
      '    tree.stdout=tree.stdout.replace("\\n", "").replace("\\n", "");',
      "    switch (" + JSON.stringify(fault) + ") {",
      '      case "joined-both-with-blank-records": tree.stdout="\\n"+tree.stdout+"\\n"; break;',
      '      case "joined-both-before-extra-tag": tree.stdout+=marker+"[]\\n"; break;',
      '      case "joined-both-after-malformed-tag": tree.stdout=marker+"[bad]\\n"+tree.stdout; break;',
      '      case "joined-both-after-unrelated-tag": tree.stdout=marker+JSON.stringify([{id:"unrelated"}])+"\\n"+tree.stdout; break;',
      '      case "joined-after-unrelated-object": tree.stdout="{}"+tree.stdout; break;',
      "    }",
      "  }",
      "  break;",
      'case "cold-undelivered-failure":',
      'case "cold-inherited-wrong-operation":',
      'case "cold-inherited-write-fields":',
      'case "capture-inherited-failure":',
      'case "cold-inherited-replay":',
      'case "warm-inherited-write-fields":',
      'case "warm-inherited-wrong-operation":',
      'case "warm-inherited-write-failure":',
      'case "warm-inherited-malformed":',
      'case "warm-inherited-duplicate":',
      'case "warm-inherited-wrong-exit": {',
      '  if (!tree.stdout.includes("selected-protected")) break;',
      '  const lines=tree.stdout.split("\\n");',
      "  const index=lines.findIndex((line)=>line.startsWith(marker));",
      "  const samples=JSON.parse(lines[index].slice(marker.length));",
      '  if (index !== 2 || samples.length !== 2) throw new Error("Expected two actual inherited refusals");',
      "  const fault = " + JSON.stringify(fault) + ";",
      '  const deliveryIndex = fault.startsWith("warm-") ? 1 : 0;',
      "  const sample = samples[deliveryIndex];",
      "  const delivered=JSON.parse(lines[deliveryIndex]);",
      '  if (delivered.type !== "failure" || delivered.requestId !== sample.id) throw new Error("Expected a correlated inherited failure");',
      '  if (fault === "capture-inherited-failure") {',
      "    fs.writeFileSync(" +
        JSON.stringify(capturedDelivery) +
        ", JSON.stringify({ fixture: process.cwd(), line: lines[0] }));",
      '  } else if (fault === "cold-inherited-replay") {',
      "    lines[0] = " + JSON.stringify(staleDelivery ?? null) + ";",
      '  } else if (fault === "warm-inherited-write-failure") {',
      "    const {schemaVersion, requestId, operation, operationScope, selectionBasis, message}=delivered;",
      '    lines[1]=JSON.stringify({schemaVersion, requestId, operation, operationScope, selectionBasis, message, type:"write-failure", complete:false, preflightComplete:false, writtenPathCount:"0", uncertainPath:null, stage:"preflight", code:"rewrite-protected"});',
      '  } else if (fault === "warm-inherited-malformed") {',
      '    lines[1]="{";',
      '  } else if (fault === "warm-inherited-duplicate") {',
      "    lines[1]=lines[0];",
      '  } else if (fault.endsWith("wrong-operation")) {',
      '    delivered.operation="normalize";',
      "    lines[deliveryIndex]=JSON.stringify(delivered);",
      '  } else if (fault.endsWith("write-fields")) {',
      '    Object.assign(delivered, {writtenPathCount: "0", uncertainPath: null});',
      "    lines[deliveryIndex]=JSON.stringify(delivered);",
      '  } else if (fault === "warm-inherited-wrong-exit") {',
      "    sample.exit=0;",
      "    lines[index]=marker+JSON.stringify(samples);",
      "  } else {",
      '    const bytes=Buffer.from(lines[0]+"\\n");',
      "    sample.final=delivered;",
      '    sample.eventProtocol.first="failure";',
      "    sample.eventCounts={failure:1};",
      "    sample.stdoutEventBytes=bytes.length;",
      '    sample.stdoutEventSha256=require("node:crypto").createHash("sha256").update(bytes).digest("hex");',
      "    lines[index]=marker+JSON.stringify(samples);",
      "    lines.shift();",
      "  }",
      '  tree.stdout=lines.join("\\n");',
      "  break;",
      "}",
      'case "marker-in-json":',
      '  tree.stdout=JSON.stringify({type:"failure",message:marker+"[]"})+"\\n";',
      "  break;",
      'case "stale-argv-prefix":',
      'case "stale-argv-only":',
      'case "partial-report-prefix":',
      'case "equally-correlated-prefix": {',
      '  const line=tree.stdout.split("\\n").find((entry)=>entry.startsWith(marker));',
      "  const prefix=JSON.parse(line.slice(marker.length));",
      "  const fault = " + JSON.stringify(fault) + ";",
      '  if (fault !== "stale-argv-only") for (const sample of prefix) sample.commandMs=0;',
      '  if (fault === "stale-argv-prefix" || fault === "stale-argv-only") {',
      '    for (const sample of prefix) sample.argv[sample.argv.indexOf("--root")+1]+="-stale";',
      '  } else if (fault === "partial-report-prefix") prefix.pop();',
      '  tree.stdout=marker+JSON.stringify(prefix)+"\\n"+(fault === "stale-argv-only" ? "" : tree.stdout);',
      "  break;",
      "}",
      'case "stage": fs.writeFileSync(".a.json.json-quality-leaked.tmp","fixture stage\\n",{flag:"wx"}); break;',
      "}",
      'process.stdout.write(JSON.stringify(tree)+"\\n");',
    ].join("\n"),
  );
  const sharedFault = fault.startsWith("shared-");
  const intercept =
    fault.startsWith("outer-") || fault.startsWith("storage-") || sharedFault;
  if (intercept)
    await writeFile(
      preload,
      [
        'import processes from "node:child_process";',
        'import { existsSync, writeFileSync } from "node:fs";',
        'import files from "node:fs/promises";',
        'import { syncBuiltinESMExports } from "node:module";',
        "const spawn = processes.spawnSync;",
        "let fixture;",
        "let launches = 0;",
        ...(fault.startsWith("storage-")
          ? [
              "const statfs = files.statfs;",
              "files.statfs = async function (path, ...args) {",
              "  if (fixture && path === " + JSON.stringify(root) + ") {",
              "    writeFileSync(" +
                JSON.stringify(storageObservation) +
                ", JSON.stringify({ fixture, exists: existsSync(fixture) }));",
              '    throw Object.assign(new Error("Injected final statfs failure"), {code:"EIO"});',
              "  }",
              "  return statfs.call(this, path, ...args);",
              "};",
            ]
          : []),
        ...(fault === "shared-cleanup" || fault === "shared-attached-rm"
          ? [
              'import { basename, dirname } from "node:path";',
              "const rm = files.rm;",
              "files.rm = async function (path, ...args) {",
              fault === "shared-cleanup"
                ? "  if (dirname(path) === " +
                  JSON.stringify(root) +
                  ' && basename(path).startsWith("json-selection-corpus-")) {'
                : "  if (fixture && launches === 2 && path === dirname(fixture)) {",
              "    writeFileSync(" + JSON.stringify(sharedCleanup) + ", path);",
              '    throw Object.assign(new Error("Injected shared corpus removal failure"), {code:"EIO"});',
              "  }",
              "  return rm.call(this, path, ...args);",
              "};",
            ]
          : []),
        "processes.spawnSync = function (file, argv, options) {",
        "  const result = spawn.call(this, file, argv, options);",
        "  if (argv?.[0] !== " +
          JSON.stringify(observer) +
          " || result.status !== 0) return result;",
        "  const tree = JSON.parse(result.stdout);",
        "  fixture = options.cwd;",
        "  launches++;",
        "  switch (" + JSON.stringify(fault) + ") {",
        '    case "shared-attached-rm": {',
        "      if (launches !== 2) break;",
        '      const marker = "@@selection-report@@";',
        '      const lines = tree.stdout.split("\\n");',
        "      const index = lines.findIndex((line) => line.startsWith(marker));",
        "      const samples = JSON.parse(lines[index].slice(marker.length));",
        '      samples[0].final.requestId = "foreign-request";',
        "      lines[index] = marker + JSON.stringify(samples);",
        '      tree.stdout = lines.join("\\n");',
        "      break;",
        "    }",
        '    case "shared-attached-outer":',
        "      if (launches !== 2) break;",
        "      result.status = 29;",
        '      result.stderr = "outer shared corpus diagnostic\\n";',
        '      tree.stderr = "inner shared corpus diagnostic";',
        "      break;",
        '    case "outer-timeout":',
        '      result.error = Object.assign(new Error("selection supervisor timed out"), {code:"ETIMEDOUT", errno:-4039, syscall:"spawnSync node.exe"});',
        '      result.status = null; result.signal = "SIGTERM";',
        '      result.stderr = "outer timeout diagnostic\\n";',
        '      tree.stderr = "inner timeout diagnostic";',
        "      break;",
        '    case "outer-exit":',
        '    case "storage-after-rejection":',
        "      result.status = 29;",
        '      result.stderr = "outer supervisor diagnostic\\n";',
        '      tree.stderr = "inner workload diagnostic";',
        "      break;",
        '    case "outer-signal":',
        '      result.signal = "SIGTERM";',
        "      break;",
        '    case "outer-zero-pid":',
        "      result.pid = 0;",
        "      break;",
        '    case "outer-malformed-json":',
        '      result.stdout = "broken supervisor JSON\\n";',
        '      result.stderr = "outer parser diagnostic\\n";',
        "      return result;",
        '    case "outer-unconfirmed-cleanup":',
        "      delete tree.quiescence;",
        "      break;",
        '    case "outer-minimal-receipt":',
        '      result.stdout = JSON.stringify({cleanup:"passed", quiescence:"passed"}) + "\\n";',
        "      return result;",
        '    case "outer-contradictory-error":',
        '      tree.error = "RuntimeError: contradictory supervisor error";',
        "      break;",
        '    case "outer-benign-stderr":',
        '      result.stderr = "outer supervisor notice\\n";',
        "      break;",
        "  }",
        '  result.stdout = JSON.stringify(tree) + "\\n";',
        "  return result;",
        "};",
        "syncBuiltinESMExports();",
      ].join("\n"),
    );
  const child = spawnSync(
    process.execPath,
    [
      ...(intercept ? ["--import", pathToFileURL(preload).href] : []),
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
      ...(fault === "cold-inherited-replay" ? ["--payload-bytes", "16"] : []),
      ...(sharedFault
        ? ["--unrelated-bytes", "192", "--unrelated-files", "3"]
        : []),
    ],
    { encoding: "utf8", timeout: 360000, windowsHide: true },
  );
  assert.ifError(child.error);
  const report = JSON.parse(await readFile(output, "utf8"));
  settled =
    child.status === 0 &&
    !report.failure &&
    report.trials.length > 0 &&
    report.trials.every(
      (trial) =>
        !trial.retainedScratch &&
        trial.processDomain?.quiescence === "passed" &&
        trial.processDomain.cleanup === "passed",
    );
  const last = report.trials.at(-1);
  if (!settled && last) {
    // The test wrapper can attest to the real, successful cleanup before
    // the injected fault. Only then may the test dispose of its own root.
    const genuine = JSON.parse(await readFile(attestation, "utf8"));
    const scope = dirname(genuine.fixture);
    assert.equal(dirname(scope), root);
    assert.equal(genuine.fixture, join(scope, "data"));
    if (last.retainedScratch) {
      assert.equal(last.retainedScratch, scope);
      assert.equal(await realpath(scope), scope);
      assert.equal(await realpath(genuine.fixture), genuine.fixture);
    } else await assert.rejects(realpath(scope), { code: "ENOENT" });
    const marker = "@@selection-report@@";
    const tagged = genuine.tree.stdout
      .split("\n")
      .find((line) => line.startsWith(marker));
    assert.ok(tagged);
    const measured = JSON.parse(tagged.slice(marker.length));
    assert.ok(Array.isArray(measured) && measured.length);
    validateProcessDomain(
      genuine.tree,
      process.platform,
      undefined,
      measured.reduce((sum, sample) => sum + sample.childStarts, 0),
    );
    assert.ok(
      report.trials.slice(0, -1).every((trial) => !trial.retainedScratch),
    );
    if (fault === "shared-cleanup") {
      const shared = await readFile(sharedCleanup, "utf8");
      assert.equal(dirname(shared), root);
      assert.equal(await realpath(shared), shared);
    }
    settled = true;
  }
  return {
    child,
    report,
    last,
    storageObservation,
    sharedCleanup,
    capturedDelivery,
  };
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

async function assertRetainedFixture(trial) {
  assert.ok(trial.retainedScratch);
  assert.equal(trial.dataRootVerification.status, "unobserved");
  assert.ok(
    await readFile(join(trial.retainedScratch, "data", "a.json"), "utf8"),
  );
}

function assertFailedSupervisor(child, report, last, expected, issue) {
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.trials.length, 1);
  assert.equal(last.observerExit, expected.status);
  assert.equal(last.observerSignal, expected.signal);
  const { stdout, ...metadata } = last.supervisorOutput;
  assert.deepEqual(metadata, expected);
  assert.match(last.issues.join("\n"), issue);
  return stdout;
}

test("a supervisor timeout retains the structured outer error and both worker timings", async (t) => {
  const { child, report, last } = await observe(t, "outer-timeout");
  const stdout = assertFailedSupervisor(
    child,
    report,
    last,
    {
      status: null,
      signal: "SIGTERM",
      stderr: "outer timeout diagnostic\n",
      error: {
        name: "Error",
        message: "selection supervisor timed out",
        code: "ETIMEDOUT",
        errno: -4039,
        syscall: "spawnSync node.exe",
      },
    },
    /selection supervisor timed out.*outer timeout diagnostic/isu,
  );
  assert.equal(last.processDomain.status, "passed");
  assert.equal(last.workloadOutput.stderr, "inner timeout diagnostic");
  assert.equal(last.workloadOutput.stdout, JSON.parse(stdout).stdout);
  assertAdverseSamples(report, last, 2);
  await assertRetainedFixture(last);
});

test("a nonzero supervisor exit preserves independent outer and workload stderr", async (t) => {
  const { child, report, last } = await observe(t, "outer-exit");
  const stdout = assertFailedSupervisor(
    child,
    report,
    last,
    {
      status: 29,
      signal: null,
      stderr: "outer supervisor diagnostic\n",
      error: null,
    },
    /exit 29.*outer supervisor diagnostic/isu,
  );
  assert.equal(last.processDomain.status, "passed");
  assert.equal(last.workloadOutput.stderr, "inner workload diagnostic");
  assert.equal(last.workloadOutput.stdout, JSON.parse(stdout).stdout);
  assertAdverseSamples(report, last, 2);
  await assertRetainedFixture(last);
});

test("a supervisor signal contradicting a zero exit withholds timing credit", async (t) => {
  const { child, report, last } = await observe(t, "outer-signal");
  const stdout = assertFailedSupervisor(
    child,
    report,
    last,
    {
      status: 0,
      signal: "SIGTERM",
      stderr: "",
      error: null,
    },
    /exit 0, signal SIGTERM/u,
  );
  assert.equal(last.workloadOutput.stdout, JSON.parse(stdout).stdout);
  assertAdverseSamples(report, last, 2);
  await assertRetainedFixture(last);
});

test("malformed supervisor JSON retains the raw outer result and leaves the fixture available", async (t) => {
  const { child, report, last } = await observe(t, "outer-malformed-json");
  const stdout = assertFailedSupervisor(
    child,
    report,
    last,
    {
      status: 0,
      signal: null,
      stderr: "outer parser diagnostic\n",
      error: null,
    },
    /Malformed process observation/u,
  );
  assert.equal(stdout, "broken supervisor JSON\n");
  assert.equal(last.workloadOutput, undefined);
  assertAdverseSamples(report, last, 0);
  await assertRetainedFixture(last);
});

test("a cleanup claim without quiescence retains the fixture and both worker timings", async (t) => {
  const { child, report, last } = await observe(t, "outer-unconfirmed-cleanup");
  const stdout = assertFailedSupervisor(
    child,
    report,
    last,
    {
      status: 0,
      signal: null,
      stderr: "",
      error: null,
    },
    /quiescence/iu,
  );
  assert.equal(last.processDomain.cleanup, "passed");
  assert.equal(last.processDomain.quiescence, undefined);
  assert.equal(last.workloadOutput.stdout, JSON.parse(stdout).stdout);
  assertAdverseSamples(report, last, 2);
  await assertRetainedFixture(last);
});

test("outer stderr alone does not disqualify an otherwise valid worker report", async (t) => {
  const { child, report } = await observe(t, "outer-benign-stderr");
  assert.equal(child.status, 0, child.stderr);
  assert.ok(report.summaries.every((row) => row.accepted === row.observed));
  assert.ok(
    report.trials.every(
      (trial) => trial.observerSignal === null && !trial.retainedScratch,
    ),
  );
});

test("bare cleanup flags cannot authorize deleting a benchmark fixture", async (t) => {
  const { child, report, last } = await observe(t, "outer-minimal-receipt");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.trials.length, 1);
  assert.equal(last.observerExit, 0);
  assert.equal(last.observerSignal, null);
  assert.deepEqual(last.processDomain, {
    cleanup: "passed",
    quiescence: "passed",
  });
  assert.deepEqual(
    JSON.parse(last.supervisorOutput.stdout),
    last.processDomain,
  );
  assertAdverseSamples(report, last, 0);
  await assertRetainedFixture(last);
});

test("an explicit supervisor error vetoes apparently successful cleanup flags", async (t) => {
  const { child, report, last } = await observe(t, "outer-contradictory-error");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.trials.length, 1);
  assert.equal(last.processDomain.status, "passed");
  assert.equal(last.processDomain.cleanup, "passed");
  assert.equal(last.processDomain.quiescence, "passed");
  assert.match(last.processDomain.error, /contradictory supervisor error/u);
  assert.match(last.issues.join("\n"), /Process-domain failure evidence/u);
  assertAdverseSamples(report, last, 2);
  await assertRetainedFixture(last);
});

test("a failed final storage observation withholds credit from a valid trial and retains the receipt", async (t) => {
  const { child, report, last, storageObservation } = await observe(
    t,
    "storage-after-valid",
  );
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.trials.length, 1);
  assert.match(
    last.issues.join("\n"),
    /storage observation.*Injected final statfs failure/isu,
  );
  assert.equal(report.stopped?.case, last.case);
  assert.ok(last.samples.every((sample) => sample.issues.length === 0));
  assertAdverseSamples(report, last, 2);
  assert.equal(last.processDomain.status, "passed");
  assert.equal(last.supervisorOutput.status, 0);
  assert.equal(
    last.workloadOutput.stdout,
    JSON.parse(last.supervisorOutput.stdout).stdout,
  );
  assert.equal(last.retainedScratch, undefined);
  assert.equal(
    JSON.parse(await readFile(storageObservation, "utf8")).exists,
    false,
  );
});

test("a failed final storage observation preserves an already rejected supervisor and its diagnostics", async (t) => {
  const { child, report, last, storageObservation } = await observe(
    t,
    "storage-after-rejection",
  );
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.trials.length, 1);
  assert.match(
    last.issues.join("\n"),
    /exit 29.*outer supervisor diagnostic/isu,
  );
  assert.match(
    last.issues.join("\n"),
    /storage observation.*Injected final statfs failure/isu,
  );
  assert.equal(report.stopped?.case, last.case);
  assertAdverseSamples(report, last, 2);
  assert.equal(last.supervisorOutput.status, 29);
  assert.equal(last.supervisorOutput.stderr, "outer supervisor diagnostic\n");
  assert.equal(last.workloadOutput.stderr, "inner workload diagnostic");
  assert.equal(
    last.workloadOutput.stdout,
    JSON.parse(last.supervisorOutput.stdout).stdout,
  );
  await assertRetainedFixture(last);
  const storage = JSON.parse(await readFile(storageObservation, "utf8"));
  assert.deepEqual(storage, {
    fixture: join(last.retainedScratch, "data"),
    exists: true,
  });
});

test("failed shared corpus disposal preserves its bytes and withholds all timing credit", async (t) => {
  const { child, report, sharedCleanup } = await observe(t, "shared-cleanup");
  assert.equal(child.status, 1, child.stderr);
  assert.match(
    report.failure,
    /Shared corpus cleanup failed.*Injected shared corpus removal failure/isu,
  );
  const scope = await readFile(sharedCleanup, "utf8");
  assert.equal(report.sharedCorpus.retainedScratch, scope);
  assert.equal(await realpath(scope), scope);
  const { manifest } = report.sharedCorpus;
  assert.equal(manifest.length, 3);
  for (const { path, sha256, bytes } of manifest) {
    const body = await readFile(
      join(scope, "raw", path.slice("unrelated/".length)),
    );
    assert.equal(body.length, bytes);
    assert.equal(createHash("sha256").update(body).digest("hex"), sha256);
  }
  assert.ok(report.trials.length > 1);
  for (const trial of report.trials) {
    assert.deepEqual(trial.issues, []);
    assert.equal(trial.corpusVerification.status, "passed");
    assertAdverseSamples(report, trial, 2);
  }
});

for (const [fault, issue] of [
  [
    "shared-attached-rm",
    /Fixture cleanup failed.*Injected shared corpus removal failure/isu,
  ],
  ["shared-attached-outer", /exit 29.*outer shared corpus diagnostic/isu],
]) {
  test(
    fault +
      " preserves the attached corpus and withholds earlier timing credit",
    async (t) => {
      const { child, report, last, sharedCleanup } = await observe(t, fault);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.trials.length, 2);
      assert.equal(report.stopped.case, last.case);
      assert.match(last.issues.join("\n"), issue);
      assert.match(report.failure, /Shared corpus/iu);
      const [first] = report.trials;
      assert.deepEqual(first.issues, []);
      assert.ok(first.samples.every((sample) => !sample.issues.length));
      assertAdverseSamples(report, first, 2);
      assertAdverseSamples(report, last, 2);
      assert.ok(last.retainedScratch);
      assert.equal(report.sharedCorpus.retainedScratch, last.retainedScratch);
      if (fault === "shared-attached-rm") {
        assert.equal(
          await readFile(sharedCleanup, "utf8"),
          last.retainedScratch,
        );
        assert.equal(last.observerExit, 0);
      } else {
        assert.equal(last.supervisorOutput.status, 29);
        assert.equal(
          last.workloadOutput.stderr,
          "inner shared corpus diagnostic",
        );
      }
      for (const { path, sha256, bytes } of report.sharedCorpus.manifest) {
        const body = await readFile(join(last.retainedScratch, "data", path));
        assert.equal(body.length, bytes);
        assert.equal(createHash("sha256").update(body).digest("hex"), sha256);
      }
    },
  );
}

test("a zero PID contradicts a successful supervisor receipt and withholds cleanup and timing credit", async (t) => {
  const { child, report, last } = await observe(t, "outer-zero-pid");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.trials.length, 1);
  assert.equal(last.observerExit, 0);
  assert.equal(last.observerSignal, null);
  assert.equal(last.processDomain.status, "passed");
  assert.match(last.issues.join("\n"), /Invalid supervisor PID/u);
  assertAdverseSamples(report, last, 2);
  await assertRetainedFixture(last);
});

test("matching request IDs with stale argv do not authorize cleanup or timing credit", async (t) => {
  const { child, report, last } = await observe(t, "stale-argv-only");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.trials.length, 1);
  assert.equal(last.observerExit, 0);
  assert.equal(last.processDomain.status, "passed");
  assert.match(last.issues.join("\n"), /planned selection calls/iu);
  assertAdverseSamples(report, last, 2);
  for (const [index, sample] of last.samples.entries()) {
    assert.equal(
      sample.id,
      [report.runId, "candidate", "selected-check-invalid-peer", 0, index].join(
        "-",
      ),
    );
    assert.equal(
      sample.argv[sample.argv.indexOf("--root") + 1],
      sample.eventProtocol.opening.root + "-stale",
    );
  }
  await assertRetainedFixture(last);
});

for (const [fault, field, value] of [
  ["cold-worker-stop", "stoppedBeforeNextCall", true],
  ["cold-invalid-schema", "schemaValid", false],
  ["cold-missing-schema", "schemaValid", undefined],
  ["cold-invalid-sequence", "valid", false],
  ["cold-missing-sequence", "valid", undefined],
  ["cold-incomplete-event-stream", "eventParseComplete", false],
  ["cold-uncorrelated-event-stream", "eventIdMismatch", true],
  ["cold-invalid-command", "commandValid", false],
  ["cold-unavailable-command", "commandValid", null],
  ["cold-unrelated-body-read", "unrelatedBodyReadBytes", 1],
  [
    "cold-progress-error",
    "progressError",
    "Injected progress observer failure",
  ],
]) {
  test(
    fault + " rejects both timings from an impossible warm call",
    async (t) => {
      const { child, report, last } = await observe(t, fault);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.trials.length, 1);
      assert.equal(report.stopped.case, last.case);
      assertAdverseSamples(report, last, 2);
      assert.match(
        last.issues.join("\n"),
        /worker stop|planned selection calls/iu,
      );
      const [cold, warm] = last.samples;
      const observed = ["schemaValid", "valid", "commandValid"].includes(field)
        ? cold.eventProtocol
        : cold;
      if (value === undefined) assert.ok(!Object.hasOwn(observed, field));
      else assert.equal(observed[field], value);
      if (field !== "stoppedBeforeNextCall")
        assert.equal(cold.stoppedBeforeNextCall, false);
      assert.equal(warm.eventProtocol.schemaValid, true);
      assert.equal(warm.eventProtocol.valid, true);
      assert.equal(warm.eventProtocol.commandValid, true);
      assert.equal(warm.eventParseComplete, true);
      assert.equal(warm.eventIdMismatch, false);
      assert.equal(warm.stoppedBeforeNextCall, false);
      assert.equal(warm.progressError, null);
    },
  );
}

test("an adverse final worker observation preserves the earlier valid timing", async (t) => {
  const { child, report, last } = await observe(t, "last-worker-stop");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(report.trials.length, 1);
  assert.equal(report.stopped.case, last.case);
  assert.equal(last.samples.length, 2);
  const [cold, warm] = last.samples;
  assert.ok(Number.isFinite(cold.commandMs) && Number.isFinite(warm.commandMs));
  assert.equal(cold.stoppedBeforeNextCall, false);
  assert.equal(warm.stoppedBeforeNextCall, true);
  assert.deepEqual(cold.issues, []);
  assert.match(warm.issues.join("\n"), /worker stop/iu);
  const rows = report.summaries.filter((row) => row.case === last.case);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    ["new-process", "warm-process"].map((temperature) => {
      const { observed, accepted, minimumMs, medianMs, maximumMs } = rows.find(
        (row) => row.temperature === temperature,
      );
      return [observed, accepted, minimumMs, medianMs, maximumMs];
    }),
    [
      [1, 1, cold.commandMs, cold.commandMs, cold.commandMs],
      [1, 0, null, null, null],
    ],
  );
});

for (const [fault, issue] of [
  ["cold-incomplete-check-terminal", /complete check verdict/iu],
  ["cold-missing-selected-read", /insufficient observed body reads/iu],
  ["cold-missing-selected-open", /insufficient observed body reads/iu],
  ["cold-unexpected-replacement", /non-write route replaced files/iu],
]) {
  test(
    fault + " preserves both observations without crediting warm",
    async (t) => {
      const { child, report, last } = await observe(t, fault);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.trials.length, 1);
      assert.equal(last.case, "selected-check-invalid-peer");
      assertAdverseSamples(report, last, 2);
      const [cold, warm] = last.samples;
      assert.equal(cold.eventProtocol.commandValid, true);
      assert.equal(cold.stoppedBeforeNextCall, false);
      assert.equal(warm.eventProtocol.commandValid, true);
      assert.match(cold.issues.join("\n"), issue);
      if (fault === "cold-incomplete-check-terminal")
        assert.equal(cold.final.complete, false);
      if (fault === "cold-missing-selected-read") {
        assert.equal(cold.openedTargets.includes("a.json"), true);
        assert.equal(Object.hasOwn(cold.targetBodyReadBytes, "a.json"), false);
      }
      if (fault === "cold-missing-selected-open") {
        assert.ok(cold.targetBodyReadBytes["a.json"] > 0);
        assert.equal(cold.openedTargets.includes("a.json"), false);
      }
      if (fault === "cold-unexpected-replacement")
        assert.deepEqual(cold.replacements, ["a.json"]);
    },
  );
}

test("populated worker fields cannot replace the cold inherited failure delivery", async (t) => {
  const { child, report, last } = await observe(t, "cold-undelivered-failure");
  assert.equal(child.status, 1, child.stderr);
  assert.equal(last.case, "selected-protected");
  assertAdverseSamples(report, last, 2);
  const [cold, warm] = last.samples;
  assert.equal(cold.final.requestId, cold.id);
  assert.equal(cold.final.type, "failure");
  assert.deepEqual(cold.eventCounts, { failure: 1 });
  assert.ok(cold.stdoutEventBytes > 0);
  assert.match(cold.stdoutEventSha256, /^[0-9a-f]{64}$/u);
  assert.equal(cold.eventProtocol.commandValid, null);
  assert.equal(cold.failureDeliveryStarts, 1);
  assert.match(
    [...last.issues, ...cold.issues].join("\n"),
    /inherited failure|failure delivery/iu,
  );
  const separate = last.workloadOutput.stdout
    .split("\n")
    .filter((line) => line.startsWith("{"));
  assert.deepEqual(
    separate.map((line) => JSON.parse(line).requestId),
    [warm.id],
  );
});

test("a cold inherited normalization refusal cannot authorize a warm format timing", async (t) => {
  const { child, report, last } = await observe(
    t,
    "cold-inherited-wrong-operation",
  );
  assert.equal(child.status, 1, child.stderr);
  assert.equal(last.case, "selected-protected");
  assertAdverseSamples(report, last, 2);
  const [cold, warm] = last.samples;
  assert.equal(cold.argv[0], "format");
  assert.equal(cold.final.operation, "normalize");
  assert.equal(warm.final.operation, "format");
  assert.match(cold.issues.join("\n"), /wrong transform operation or scope/iu);
});

function inheritedFailures(trial, warmType = "failure") {
  const lines = trial.workloadOutput.stdout.split("\n");
  assert.equal(lines.length, 4);
  const [cold, warm, tagged, suffix] = lines;
  assert.ok(tagged.startsWith("@@selection-report@@"));
  assert.equal(suffix, "");
  const delivered = [cold, warm].map((line) => JSON.parse(line));
  for (const [index, failure] of delivered.entries()) {
    assert.equal(failure.type, index === 0 ? "failure" : warmType);
    assert.equal(failure.requestId, trial.samples[index].id);
    assert.equal(validateJsonQualityEvent(failure), true);
  }
  return delivered;
}

test("an inherited refusal cannot replace delivery in a different benchmark run", async (t) => {
  const original = await observe(t, "capture-inherited-failure");
  assert.equal(original.child.status, 0, original.child.stderr);
  const captured = JSON.parse(
    await readFile(original.capturedDelivery, "utf8"),
  );
  const oldRefusal = JSON.parse(captured.line);
  const earlier = original.report.trials.find(
    (trial) => trial.case === "selected-protected",
  );
  assert.equal(oldRefusal.type, "failure");
  assert.equal(validateJsonQualityEvent(oldRefusal), true);
  assert.equal(oldRefusal.requestId, earlier.samples[0].id);
  assert.equal(
    captured.fixture,
    earlier.samples[0].argv[earlier.samples[0].argv.indexOf("--root") + 1],
  );

  const { child, report, last } = await observe(
    t,
    "cold-inherited-replay",
    captured.line,
  );
  assert.equal(child.status, 1, child.stderr);
  assert.equal(last.case, "selected-protected");
  assertAdverseSamples(report, last, 2);
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
  assert.match(original.report.runId, uuid);
  assert.match(report.runId, uuid);
  assert.notEqual(report.runId, original.report.runId);
  assert.equal(
    oldRefusal.requestId,
    [original.report.runId, "candidate", earlier.case, 0, 0].join("-"),
  );
  const [cold, warm] = last.samples;
  assert.notEqual(cold.argv[cold.argv.indexOf("--root") + 1], captured.fixture);
  assert.notEqual(last.fixture.policy.sha256, earlier.fixture.policy.sha256);
  assert.equal(cold.id, [report.runId, "candidate", last.case, 0, 0].join("-"));
  assert.equal(warm.id, [report.runId, "candidate", last.case, 0, 1].join("-"));
  assert.deepEqual(
    last.samples.map((sample) => sample.exit),
    [2, 2],
  );
  assert.deepEqual(
    last.samples.map((sample) => sample.replacements),
    [[], []],
  );
  assert.notEqual(cold.id, oldRefusal.requestId);
  const [firstLine, secondLine] = last.workloadOutput.stdout.split("\n");
  assert.equal(firstLine, captured.line);
  assert.equal(JSON.parse(secondLine).requestId, warm.id);
  assert.match(last.issues.join("\n"), /Unknown failure request/iu);
});

test("schema-valid cold write fields cannot authorize either protected preview timing", async (t) => {
  const { child, report, last } = await observe(
    t,
    "cold-inherited-write-fields",
  );
  assert.equal(child.status, 1, child.stderr);
  assert.equal(last.case, "selected-protected");
  assertAdverseSamples(report, last, 2);
  const [cold, warm] = inheritedFailures(last);
  assert.ok(last.samples[0].argv.includes("--dry-run"));
  assert.equal(cold.writtenPathCount, "0");
  assert.equal(cold.uncertainPath, null);
  assert.equal(Object.hasOwn(warm, "writtenPathCount"), false);
  assert.match(
    last.samples[0].issues.join("\n"),
    /refusal|dry.run|write.mode|command evidence|inherited failure/iu,
  );
});

for (const [fault, issue] of [
  ["warm-inherited-wrong-exit", /exit|failure delivery/iu],
  [
    "warm-inherited-wrong-operation",
    /operation|inherited refusal|command evidence/iu,
  ],
  [
    "warm-inherited-write-fields",
    /refusal|dry.run|write.mode|command evidence|inherited failure/iu,
  ],
  [
    "warm-inherited-write-failure",
    /write-failure|refusal|command evidence|inherited failure/iu,
  ],
]) {
  test(
    fault + " preserves the valid cold protected preview timing",
    async (t) => {
      const { child, report, last } = await observe(t, fault);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(last.case, "selected-protected");
      assert.equal(last.samples.length, 2);
      const [cold, warm] = last.samples;
      const [, deliveredWarm] = inheritedFailures(
        last,
        fault === "warm-inherited-write-failure" ? "write-failure" : "failure",
      );
      assert.ok(
        Number.isFinite(cold.commandMs) && Number.isFinite(warm.commandMs),
      );
      assert.equal(cold.final.requestId, cold.id);
      assert.equal(cold.final.operation, "format");
      assert.deepEqual(cold.issues, []);
      if (fault === "warm-inherited-wrong-exit") assert.equal(warm.exit, 0);
      if (fault === "warm-inherited-wrong-operation")
        assert.equal(deliveredWarm.operation, "normalize");
      if (fault === "warm-inherited-write-fields") {
        assert.equal(deliveredWarm.writtenPathCount, "0");
        assert.equal(deliveredWarm.uncertainPath, null);
      }
      if (fault === "warm-inherited-write-failure") {
        assert.ok(warm.argv.includes("--dry-run"));
        assert.equal(deliveredWarm.operation, "format");
        assert.equal(deliveredWarm.complete, false);
        assert.equal(deliveredWarm.preflightComplete, false);
        assert.equal(deliveredWarm.writtenPathCount, "0");
        assert.equal(deliveredWarm.uncertainPath, null);
        assert.deepEqual(
          last.samples.map((sample) => sample.exit),
          [2, 2],
        );
        assert.deepEqual(
          last.samples.map((sample) => sample.replacements),
          [[], []],
        );
      }
      const rows = report.summaries.filter((row) => row.case === last.case);
      assert.equal(rows.length, 2);
      const [first, second] = ["new-process", "warm-process"].map(
        (temperature) => rows.find((row) => row.temperature === temperature),
      );
      assert.equal(first.observed, 1);
      assert.equal(first.accepted, 1);
      assert.deepEqual(
        [first.minimumMs, first.medianMs, first.maximumMs],
        Array(3).fill(cold.commandMs),
      );
      assert.equal(second.observed, 1);
      assert.equal(second.accepted, 0);
      assert.deepEqual(
        [second.minimumMs, second.medianMs, second.maximumMs],
        [null, null, null],
      );
      assert.match(warm.issues.join("\n"), issue);
    },
  );
}

for (const [fault, issue] of [
  ["warm-inherited-malformed", /JSON/u],
  ["warm-inherited-duplicate", /Duplicate inherited failure/u],
]) {
  test(
    fault + " rejects both timings as a shared delivery error",
    async (t) => {
      const { child, report, last } = await observe(t, fault);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(last.case, "selected-protected");
      assert.match(last.issues.join("\n"), issue);
      assertAdverseSamples(report, last, 2);
    },
  );
}

test("a quiescent genuine supervisor and the authored data root earn timing credit", async (t) => {
  const { child, report } = await observe(t, "none");
  assert.equal(child.status, 0, child.stderr + JSON.stringify(report.stopped));
  assert.ok(report.summaries.every((row) => row.accepted === row.observed));
  const tree = report.trials[0].processDomain;
  assert.ok(Number.isFinite(tree.elapsedMs) && tree.elapsedMs >= 0);
  assert.equal(tree.sampleIntervalMs, 10);
  const windows = {
    ...tree,
    platform: "win32",
    method: "windows-job",
    metric: "peak-committed-bytes",
    processCount: 2,
    processCountMeaning: "total processes including gated worker",
  };
  const linux = {
    ...tree,
    platform: "linux",
    method: "linux-process-group",
    metric: "sampled-sum-rss-bytes",
    processCount: 1,
    processCountMeaning:
      "sampled PID/start-time identities including gated worker; short processes may be missed",
  };
  validateProcessDomain(linux, "linux");
  assert.throws(
    () =>
      validateProcessDomain(
        { ...linux, processCountMeaning: windows.processCountMeaning },
        "linux",
      ),
    /Process-domain/iu,
  );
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
    ["samples", 1],
    ["samples", Math.ceil(tree.elapsedMs / 10) + 3],
    ["domainLeader", undefined],
    ["domainLeader", 0],
    ["processCount", 0],
    ["elapsedMs", undefined],
    ["elapsedMs", null],
    ["elapsedMs", -1],
    ["elapsedMs", Infinity],
    ["sampleIntervalMs", undefined],
    ["sampleIntervalMs", -10],
    ["processCountMeaning", undefined],
    ["processCountMeaning", "unknown process accounting"],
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
    assert.ok(
      trial.samples.reduce((sum, sample) => sum + sample.commandMs, 0) <=
        trial.processDomain.elapsedMs &&
        trial.processDomain.elapsedMs <= trial.wallMs,
    );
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
  ["wrong-sample-interval", /Process-domain.*sampl/iu],
  ["wrong-count-meaning", /Process-domain.*count/iu],
  ["domain-missing-closure-sample", /Process-domain.*sampl/iu],
  ["domain-impossible-cadence", /Process-domain.*sampl/iu],
  [
    "domain-zero",
    /Selection timing exceeds the enclosing process observation/u,
  ],
  [
    "domain-exceeds-wall",
    /Selection timing exceeds the enclosing process observation/u,
  ],
  [
    "command-exceeds-domain",
    /Selection timing exceeds the enclosing process observation/u,
  ],
  [
    "commands-exceed-domain",
    /Selection timing exceeds the enclosing process observation/u,
  ],
  ["surplus-lf", /Unexpected output after the worker report/u],
  ["surplus-record", /Unexpected output after the worker report/u],
  ["blank-prefix", /JSON/u],
  ["surplus-prefix", /failure/u],
  ["missing-final-lf", /Incomplete worker report line/u],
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
        await assertRetainedFixture(last);
      } else if (fault === "domain-elapsed") {
        assert.ok(!Object.hasOwn(last.processDomain, "elapsedMs"));
      } else if (fault === "commands-exceed-domain") {
        const durations = last.samples.map((sample) => sample.commandMs);
        const { elapsedMs } = last.processDomain;
        assert.ok(durations.every((duration) => duration <= elapsedMs));
        assert.ok(durations[0] + durations[1] > elapsedMs);
      }
      assert.match(last.issues.join(" "), issue);
      assertAdverseSamples(report, last, 2);
    },
  );
}

for (const [fault, issue] of [
  ["joined", /Missing LF after inherited failure/u],
  ["joined-inherited-pair", /JSON/u],
  ["joined-both", /Missing LF after inherited failure/u],
  ["joined-both-with-blank-records", /Missing LF after inherited failure/u],
  ["joined-both-before-extra-tag", /Missing LF after inherited failure/u],
  ["joined-both-after-malformed-tag", /Missing LF after inherited failure/u],
  ["joined-both-after-unrelated-tag", /Missing LF after inherited failure/u],
]) {
  test(
    fault +
      " inherited framing withholds credit but preserves both worker timings",
    async (t) => {
      const { child, report, last } = await observe(t, fault);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(last.case, "selected-protected");
      assert.match(last.issues.join(" "), issue);
      assertAdverseSamples(report, last, 2);
    },
  );
}

test("an unrelated object joined to the failure chain does not introduce observations", async (t) => {
  const { child, report, last } = await observe(
    t,
    "joined-after-unrelated-object",
  );
  assert.equal(child.status, 1, child.stderr);
  assert.equal(last.case, "selected-protected");
  assert.match(last.issues.join(" "), /Missing worker report/u);
  assertAdverseSamples(report, last, 0);
});

test("a worker marker inside inherited JSON does not introduce observations", async (t) => {
  const { child, report, last } = await observe(t, "marker-in-json");
  assert.equal(child.status, 1, child.stderr);
  assert.match(last.issues.join(" "), /Missing worker report/u);
  assertAdverseSamples(report, last, 0);
});

for (const fault of [
  "stale-argv-prefix",
  "partial-report-prefix",
  "equally-correlated-prefix",
]) {
  test(
    fault + " retains the best-correlated worker report without timing credit",
    async (t) => {
      const { child, report, last } = await observe(t, fault);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(last.case, "selected-check-invalid-peer");
      assertAdverseSamples(report, last, 2);
      for (const sample of last.samples) {
        assert.equal(
          sample.argv[sample.argv.indexOf("--root") + 1],
          sample.eventProtocol.opening.root,
        );
        if (fault === "equally-correlated-prefix")
          assert.equal(sample.commandMs, 0);
        else assert.ok(sample.commandMs > 0);
      }
    },
  );
}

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
