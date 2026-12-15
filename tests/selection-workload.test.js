// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { validateProcessDomain } from "../scripts/performance-contract.js";
import {
  makeSelectionFixture,
  requiredStorage,
  targetFixture,
  verifyUnrelatedCorpus,
} from "../scripts/selection-workload.mjs";
import { temporaryDirectory } from "./temporary-directory.js";

async function trial(t, options = [], needsAttestation = false) {
  let confirmed = false;
  const root = temporaryDirectory(t, "json-selection-run-", () => confirmed);
  const output = join(root, "report.json");
  const home = temporaryDirectory(t, "json-ambient-home-");
  await writeFile(
    join(home, ".gitconfig"),
    "[core]\n\texcludesFile = ~/ignore\n",
  );
  await writeFile(join(home, "ignore"), "a.json\n");
  const project = fileURLToPath(new URL("../", import.meta.url));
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
      ...options,
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      timeout: 360000,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        XDG_CONFIG_HOME: home,
        GIT_INDEX_FILE: join(root, "ambient-index"),
      },
    },
  );
  assert.ifError(child.error);
  const report = JSON.parse(await readFile(output, "utf8"));
  confirmed =
    !needsAttestation &&
    child.status !== null &&
    !report.failure &&
    report.trials.length > 0 &&
    report.trials.every(
      (result) =>
        !result.retainedScratch &&
        result.processDomain?.quiescence === "passed" &&
        result.processDomain.cleanup === "passed",
    );
  return {
    root,
    child,
    report,
    releaseStub: () => {
      confirmed = true;
    },
  };
}

function timingRange(summary) {
  return [summary.minimumMs, summary.medianMs, summary.maximumMs];
}

test("inherited failure correlation rejects credit but retains both measured samples", async (t) => {
  const root = temporaryDirectory(t, "selection-bad-inherited-");
  const observer = join(root, "observer.cjs");
  const supervisor = fileURLToPath(
    new URL("../scripts/observe-process-tree.py", import.meta.url),
  );
  await writeFile(
    observer,
    [
      'const {spawnSync}=require("node:child_process");',
      'const result=spawnSync(process.env.PYTHON || "python",[' +
        JSON.stringify(supervisor) +
        ',...process.argv.slice(2)],{stdio:["ignore","pipe","inherit"],encoding:"utf8",windowsHide:true});',
      'if(result.status!==0){process.stdout.write(result.stdout??"");process.exit(result.status??1);}',
      "const tree=JSON.parse(result.stdout);",
      'const lines=tree.stdout.split("\\n");',
      'const marker=lines.findIndex(line=>line.startsWith("@@selection-report@@"));',
      'if(marker>0 && lines[marker].includes("selected-protected")){',
      "  const failure=JSON.parse(lines[0]);",
      '  failure.requestId="foreign-id";',
      "  lines[0]=JSON.stringify(failure);",
      '  tree.stdout=lines.join("\\n");',
      "}",
      'process.stdout.write(JSON.stringify(tree)+"\\n");',
    ].join("\n"),
  );
  const { child, report } = await trial(t, [
    "--selected-only",
    "--python",
    process.execPath,
    "--tree-observer",
    observer,
  ]);
  assert.equal(child.status, 1, child.stderr);
  const last = report.trials.at(-1);
  assert.equal(last.case, "selected-protected");
  assert.match(last.issues.join(" "), /Unknown failure request/u);
  assert.equal(last.samples.length, 2);
  assert.ok(last.samples.every((sample) => Number.isFinite(sample.commandMs)));
  const rows = report.summaries.filter((row) => row.case === last.case);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.observed, 1);
    assert.equal(row.accepted, 0);
    assert.deepEqual(timingRange(row), [null, null, null]);
  }
});

test("a missing supervisor executable leaves no launched domain to retire", async (t) => {
  const missing = join(
    temporaryDirectory(t, "selection-missing-tool-"),
    "absent-python",
  );
  const { root, child, report, releaseStub } = await trial(t, [
    "--python",
    missing,
    "--selected-only",
  ]);
  assert.equal(child.status, 1);
  assert.equal(report.trials.length, 1);
  const [failed] = report.trials;
  assert.equal(failed.supervisorOutput.error.code, "ENOENT");
  assert.equal(failed.observerExit, null);
  assert.equal(failed.observerSignal, null);
  assert.equal(failed.processDomain, undefined);
  assert.equal(failed.retainedScratch, undefined);
  assert.equal(
    (await readdir(root)).some((path) =>
      path.startsWith("json-selection-benchmark-"),
    ),
    false,
  );
  releaseStub();
});

test("a failed supervisor cannot authorize deletion of an unconfirmed process domain", async (t) => {
  const observer = join(
    temporaryDirectory(t, "json-selection-failure-"),
    "failure.cjs",
  );
  // This controlled stub never starts the worker or any descendant.
  await writeFile(
    observer,
    "require('node:fs').writeFileSync('stub.done', 'no workers');process.exitCode = 1;\n",
  );
  const { root, child, report, releaseStub } = await trial(t, [
    "--python",
    process.execPath,
    "--tree-observer",
    observer,
  ]);
  assert.equal(child.status, 1);
  assert.equal(report.trials.length, 1);
  const [failed] = report.trials;
  assert.ok(failed.issues.length);
  assert.equal(failed.corpusVerification.status, "unobserved");
  assert.equal(dirname(failed.retainedScratch), root);
  assert.equal(
    await readFile(join(failed.retainedScratch, "data", "stub.done"), "utf8"),
    "no workers",
  );
  releaseStub();
  assert.ok((await readdir(failed.retainedScratch)).includes("data"));
});

test("tiny selection measurements distinguish full preflight and clean each fresh root", async (t) => {
  const { root, child, report } = await trial(t);
  assert.equal(child.status, 0, child.stderr + JSON.stringify(report.stopped));
  assert.equal(report.trials.length, 10);
  assert.equal(report.summaries.length, 20);
  for (const summary of report.summaries) {
    const sample = report.trials
      .find((trial) => trial.case === summary.case)
      .samples.find((sample) => sample.temperature === summary.temperature);
    assert.equal(summary.observed, 1);
    assert.equal(summary.accepted, 1);
    assert.deepEqual(timingRange(summary), Array(3).fill(sample.commandMs));
  }
  const samples = (name) =>
    report.trials.find((item) => item.case === name).samples;
  const narrow = samples("selected-preview-invalid-peer");
  const full = samples("repository-preview-invalid-peer");
  assert.deepEqual(
    narrow.map((sample) => sample.exit),
    [0, 0],
  );
  assert.deepEqual(
    full.map((sample) => sample.exit),
    [1, 1],
  );
  assert.ok(
    narrow.every((sample) => sample.unrelatedSentinelBodyReadBytes === 0),
  );
  assert.ok(full.every((sample) => sample.unrelatedSentinelBodyReadBytes > 0));
  for (const sample of samples("selected-invalid-batch")) {
    assert.ok(sample.targetBodyReadBytes["unrelated/invalid.json"] > 0);
    assert.equal(sample.unrelatedBodyReadBytes, 0);
    assert.equal(sample.unrelatedBodyOpens, 0);
  }
  for (const sample of samples("selected-protected")) {
    // eslint-disable-next-line json-quality/no-json-stringify-identity -- The observed NDJSON bytes retain the failure writer's property order and final LF.
    const bytes = JSON.stringify(sample.final) + "\n";
    assert.deepEqual(sample.eventCounts, { failure: 1 });
    assert.equal(sample.stdoutEventBytes, Buffer.byteLength(bytes));
    assert.equal(
      sample.stdoutEventSha256,
      createHash("sha256").update(bytes).digest("hex"),
    );
  }
  const entries = report.subjects.candidate.entries.map(({ path }) => path);
  assert.ok(entries.includes("src/json-layout.js"));
  assert.ok(entries.includes("assets/default-json-quality-policy.json"));
  assert.deepEqual((await readdir(root)).sort(), [
    "report.json",
    "report.json.progress.ndjson",
  ]);
});

test("small unrelated files require a full allocation unit each in addition to the reserve", () => {
  const reserve = 16 * 1024 * 1024;
  const storage = requiredStorage(30000, 10000, 4096n, reserve);
  assert.ok(storage >= BigInt(reserve) + 10000n * 4096n);
});

test("a changed measurement input invalidates the trial and its accepted counts", async (t) => {
  const observer = join(
    temporaryDirectory(t, "json-selection-drift-"),
    "changed.cjs",
  );
  const supervisor = fileURLToPath(
    new URL("../scripts/observe-process-tree.py", import.meta.url),
  );
  await writeFile(
    observer,
    [
      'const {spawnSync} = require("node:child_process");',
      'const result = spawnSync(process.env.PYTHON || "python", [' +
        JSON.stringify(supervisor) +
        ', ...process.argv.slice(2)], {stdio:"inherit", windowsHide:true});',
      'require("node:fs").appendFileSync(__filename, "\\n");',
      "process.exitCode = result.status ?? 1;",
    ].join("\n"),
  );
  const { child, report } = await trial(t, [
    "--python",
    process.execPath,
    "--tree-observer",
    observer,
  ]);
  assert.equal(child.status, 1);
  assert.equal(report.trials.length, 1);
  assert.match(report.trials[0].issues[0], /Measurement inputs changed/u);
  assert.ok(
    report.trials[0].samples.every((sample) =>
      Number.isFinite(sample.commandMs),
    ),
  );
  assert.equal(report.summaries.length, 2);
  for (const summary of report.summaries) {
    assert.equal(summary.observed, 1);
    assert.equal(summary.accepted, 0);
    assert.deepEqual(timingRange(summary), [null, null, null]);
  }
});

test("mixed repetitions retain rejected timings without including them in the summary", async (t) => {
  const observer = join(
    temporaryDirectory(t, "json-selection-summary-"),
    "timing.cjs",
  );
  const supervisor = fileURLToPath(
    new URL("../scripts/observe-process-tree.py", import.meta.url),
  );
  // Keep the real supervisor and use exact timing values to test aggregation.
  // On the third repetition input drift rejects the entire observed trial.
  await writeFile(
    observer,
    [
      'const fs = require("node:fs");',
      'const {spawnSync} = require("node:child_process");',
      'const result = spawnSync(process.env.PYTHON || "python", [' +
        JSON.stringify(supervisor) +
        ', ...process.argv.slice(2)], {stdio:["ignore","pipe","inherit"], encoding:"utf8", windowsHide:true});',
      "process.exitCode = result.status ?? 1;",
      'if (result.status !== 0) { process.stdout.write(result.stdout ?? ""); return; }',
      "const tree = JSON.parse(result.stdout);",
      'const marker = "@@selection-report@@";',
      'const lines = tree.stdout.split("\\n");',
      "const index = lines.findIndex(line => line.startsWith(marker));",
      "const samples = JSON.parse(lines[index].slice(marker.length));",
      'const repetition = Number(samples[0].id.split("-").at(-2));',
      "for (const sample of samples) sample.commandMs = [20, 10, Math.min(1000, tree.elapsedMs / 3)][repetition];",
      "lines[index] = marker + JSON.stringify(samples);",
      'tree.stdout = lines.join("\\n");',
      'if (repetition === 2) fs.appendFileSync(__filename, "\\n");',
      'process.stdout.write(JSON.stringify(tree) + "\\n");',
    ].join("\n"),
  );
  const { child, report } = await trial(t, [
    "--mode",
    "matched",
    "--selected-only",
    "--repetitions",
    "3",
    "--python",
    process.execPath,
    "--tree-observer",
    observer,
  ]);
  assert.equal(child.status, 1, child.stderr);
  const name = "selected-check-invalid-peer";
  assert.deepEqual(
    report.stopped,
    { variant: "candidate", case: name, repetition: 2 },
    JSON.stringify(report.trials.at(-1)?.issues),
  );
  const mixed = report.trials.filter((trial) => trial.case === name);
  assert.match(mixed[2].issues[0], /Measurement inputs changed/u);
  const rejectedMs = Math.min(1000, mixed[2].processDomain.elapsedMs / 3);
  assert.deepEqual(
    mixed.map((trial) => trial.samples.map((sample) => sample.commandMs)),
    [
      [20, 20],
      [10, 10],
      [rejectedMs, rejectedMs],
    ],
  );
  const summaries = report.summaries.filter((summary) => summary.case === name);
  assert.equal(summaries.length, 2);
  for (const summary of summaries) {
    assert.equal(summary.observed, 3);
    assert.equal(summary.accepted, 2);
    assert.deepEqual(timingRange(summary), [10, 15, 20]);
  }
});

for (const [caseName, mutation, values, accepted] of [
  [
    "missing and null",
    "delete samples[0].commandMs; samples[1].commandMs = null;",
    [undefined, null],
    [0, 0],
  ],
  [
    "negative and zero",
    "samples[0].commandMs = -1; samples[1].commandMs = 0;",
    [-1, 0],
    [0, 0],
  ],
  [
    "zero and negative",
    "samples[0].commandMs = 0; samples[1].commandMs = -1;",
    [0, -1],
    [1, 0],
  ],
]) {
  test(
    "invalid durations receive no benchmark credit: " + caseName,
    async (t) => {
      const observer = join(
        temporaryDirectory(t, "json-selection-invalid-duration-"),
        "timing.cjs",
      );
      const supervisor = fileURLToPath(
        new URL("../scripts/observe-process-tree.py", import.meta.url),
      );
      await writeFile(
        observer,
        [
          'const {spawnSync} = require("node:child_process");',
          'const result = spawnSync(process.env.PYTHON || "python", [' +
            JSON.stringify(supervisor) +
            ', ...process.argv.slice(2)], {stdio:["ignore","pipe","inherit"], encoding:"utf8", windowsHide:true});',
          "process.exitCode = result.status ?? 1;",
          'if (result.status !== 0) { process.stdout.write(result.stdout ?? ""); return; }',
          "const tree = JSON.parse(result.stdout);",
          'const marker = "@@selection-report@@";',
          'const lines = tree.stdout.split("\\n");',
          "const index = lines.findIndex(line => line.startsWith(marker));",
          "const samples = JSON.parse(lines[index].slice(marker.length));",
          mutation,
          "lines[index] = marker + JSON.stringify(samples);",
          'tree.stdout = lines.join("\\n");',
          'process.stdout.write(JSON.stringify(tree) + "\\n");',
        ].join("\n"),
      );
      const { child, report } = await trial(t, [
        "--selected-only",
        "--python",
        process.execPath,
        "--tree-observer",
        observer,
      ]);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.trials.length, 1);
      const [measurement] = report.trials;
      assert.equal(measurement.processDomain.quiescence, "passed");
      assert.deepEqual(
        measurement.samples.map((sample) => sample.commandMs),
        values,
      );
      for (const [index, duration] of values.entries()) {
        const issues = measurement.samples[index].issues;
        if (duration !== 0)
          assert.match(issues.join("\n"), /Invalid command duration/u);
        else if (accepted[index]) assert.deepEqual(issues, []);
      }
      assert.equal(report.summaries.length, 2);
      for (const [index, summary] of report.summaries.entries()) {
        assert.equal(summary.observed, 1);
        assert.equal(summary.accepted, accepted[index]);
        assert.deepEqual(
          timingRange(summary),
          Array(3).fill(accepted[index] ? 0 : null),
        );
      }
    },
  );
}

const tinyCorpus = [
  "--mode",
  "matched",
  "--unrelated-bytes",
  "192",
  "--unrelated-files",
  "3",
];

for (const [
  label,
  target,
  mutation,
  reason,
  mode,
  domainIssue,
  underdeclared,
] of [
  [
    "selected completeness and request correlation",
    "selected-check-invalid-peer",
    'samples[0].final.complete = false; samples[1].final.requestId = "other-request";',
    [/complete check verdict/u, /request identity/u],
  ],
  [
    "repository inventory and observation closure",
    "full-check-positive",
    "samples[0].final.inventoryComplete = false; delete samples[1].final.sourceObservationsComplete;",
    [/complete check verdict/u, /complete check verdict/u],
  ],
  [
    "unrelated bytes and a missing isolation counter",
    "selected-check-invalid-peer",
    "samples[0].unrelatedBodyReadBytes = 1; delete samples[1].unrequestedFixtureOpens;",
    [/unrelated data/u, /invalid observation counter/u],
  ],
  [
    "an unrequested sentinel read and a missing selected body witness",
    "selected-check-invalid-peer",
    'samples[0].unrelatedSentinelBodyReadBytes = 1; delete samples[1].targetBodyReadBytes["a.json"];',
    [/unrelated sentinel/u, /insufficient observed body reads for a\.json/u],
  ],
  [
    "missing and incompatible source events",
    "selected-check-invalid-peer",
    "delete samples[0].eventCounts.terminal; samples[1].eventCounts.failure = 1;",
    [/event inventory/u, /event inventory/u],
  ],
  [
    "a different execution root and an impossible zero body count",
    "full-check-positive",
    'samples[0].final.root += "-other"; samples[1].targetBodyReadBytes["a.json"] = 0;',
    [/event root/u, /insufficient observed body reads for a\.json/u],
  ],
  [
    "a transform refusal with wrong operation or incomplete preflight",
    "selected-invalid-batch",
    'samples[0].final.operation = "normalize"; samples[1].final.complete = false;',
    [/wrong transform operation/u, /complete refused preflight/u],
  ],
  [
    "a refused selection with repository scope or a wrong sentinel witness",
    "selected-invalid-batch",
    'samples[0].final.operationScope.kind = "repository"; samples[1].unrelatedSentinelBodyReadBytes = 1;',
    [
      /wrong transform operation or scope/u,
      /sentinel byte witnesses disagree/u,
    ],
  ],
  [
    "independent protected-target open and read witnesses",
    "selected-protected",
    'samples[0].openedTargets.push("protected.json"); samples[1].targetBodyReadBytes["protected.json"] = 1;',
    [
      /protected input was opened or read/u,
      /protected input was opened or read/u,
    ],
  ],
  [
    "an opening with the wrong selected membership or operation",
    "selected-check-invalid-peer",
    'samples[0].eventProtocol.opening.selectedSourceCount = "2"; samples[1].eventProtocol.opening.operation = "normalize";',
    [/opening event disagrees/u, /opening event disagrees/u],
  ],
  [
    "a subordinate preflight with missing or wrong selection basis",
    "repository-preview-invalid-peer",
    'delete samples[0].eventProtocol.executionTerminal.selectionBasis; samples[1].eventProtocol.executionTerminal.selectionBasis = "all";',
    [/repository execution evidence/u, /repository execution evidence/u],
  ],
  [
    "a refusal without its message or with an incompatible success field",
    "selected-invalid-batch",
    "delete samples[0].final.message; samples[1].final.qualityPassed = true;",
    [/measured subject event contract/u, /measured subject event contract/u],
  ],
  [
    "substituted native or policy identity in the opening",
    "selected-check-invalid-peer",
    'samples[0].eventProtocol.opening.coreSourceInputsSha256 = "0".repeat(64); samples[1].eventProtocol.opening.policyInputsSha256 = "0".repeat(64);',
    [/component or policy identity/u, /component or policy identity/u],
  ],
  [
    "a contradictory selected finding count and changed opening policy default",
    "selected-check-invalid-peer",
    'samples[0].final.findingCount = "1"; samples[1].eventProtocol.opening.defaultPolicySha256 = "0".repeat(64);',
    [/complete check verdict/u, /component or policy identity/u],
  ],
  [
    "a preview that contradicts its candidate change or length",
    "selected-preview-positive",
    'samples[0].candidates["a.json"].changed = false; samples[1].candidates["a.json"].candidateByteLength = "0";',
    [
      /format preview change or source identities/u,
      /format preview change or source identities/u,
    ],
  ],
  [
    "a candidate with the wrong original length or a preview with a foreign component",
    "selected-preview-positive",
    'samples[0].deliveredCandidates["a.json"].sourceByteLength = "0"; samples[1].final.coreSourceInputsSha256 = "0".repeat(64);',
    [
      /candidate and native original or bound bytes/u,
      /component or policy identity/u,
    ],
  ],
  [
    "an NFC preview with a displaced span or substituted value role",
    "selected-nfc-preview",
    'samples[0].normalizationChanges["a.json"][0].sourceByteOffset = "999"; samples[1].normalizationChanges["a.json"][0].valueKind = "key";',
    [
      /NFC preview span or sequence digest/u,
      /NFC preview span or sequence digest/u,
    ],
    "matched",
  ],
  [
    "an NFC candidate with a missing or substituted sequence commitment",
    "selected-nfc-preview",
    'delete samples[0].deliveredCandidates["a.json"].normalizationChangesSha256; samples[1].deliveredCandidates["a.json"].normalizationChangesSha256 = "0".repeat(64);',
    [
      /candidate and native original or bound bytes|NFC preview span or sequence digest/u,
      /NFC preview span or sequence digest/u,
    ],
    "matched",
  ],
  [
    "a write acknowledgement for another operation",
    "selected-write-changed",
    'samples[0].written["a.json"].operation = "normalize";',
    [/write acknowledgement operation or bytes/u],
    "writes",
  ],
  [
    "native acknowledgements on a preview and an extra native candidate",
    "selected-preview-positive",
    'samples[0].native.acknowledgedBoundIdentities["a.json"] = samples[0].native.candidateIdentities["a.json"]; samples[1].native.candidateIdentities["eligible-peer.json"] = samples[1].native.candidateIdentities["a.json"];',
    [
      /native retained, candidate or acknowledgement identities/u,
      /native retained, candidate or acknowledgement identities/u,
    ],
  ],
  [
    "missing Git work or a failed metadata query",
    "selected-preview-positive",
    'samples[0].git = []; samples[1].git.find(({operation}) => operation === "ls-files").code = 128;',
    [/Git subprocess metadata/u, /Git subprocess metadata/u],
  ],
  [
    "unavailable Git stdout or stderr measurements",
    "selected-preview-positive",
    "samples[0].git[0].outputBytes.stdout = null; delete samples[1].git[0].outputBytes.stderr;",
    [/Git subprocess metadata/u, /invalid observation counter/u],
  ],
  [
    "a different Git root or named operand",
    "selected-preview-positive",
    'samples[0].git.find(({operation}) => operation === "ls-files").argv[2] += "-other"; samples[1].git.find(({operation}) => operation === "ls-files").argv.splice(-1, 1, ":(literal,icase)eligible-peer.json");',
    [/Git subprocess metadata/u, /Git subprocess metadata/u],
  ],
  [
    "a different Git executable or ignore path list",
    "selected-preview-positive",
    'samples[0].git[0].executable = "other-git"; samples[1].git.find(({operation}) => operation === "check-ignore").input.sha256 = "0".repeat(64);',
    [/Git subprocess metadata/u, /Git subprocess metadata/u],
  ],
  [
    "a repository scan with another process or no observed index query",
    "full-check-positive",
    'samples[0].otherProcessStarts = 1; samples[1].git.splice(samples[1].git.findIndex(({operation}) => operation === "ls-files"), 1);',
    [
      /repository route launched an unexplained subprocess/u,
      /Git subprocess metadata/u,
    ],
  ],
  [
    "a Windows job total below the observed subprocess launches",
    "selected-preview-positive",
    "tree.processCount = 2;",
    [
      /observation did not complete admission/u,
      /observation did not complete admission/u,
    ],
    undefined,
    /Process-domain process count/u,
  ],
  [
    "a Windows job total covering only the underdeclared child starts",
    "selected-preview-positive",
    "samples[0].childStarts = 0; tree.processCount = 2 + samples[1].childStarts;",
    [
      /observation did not complete admission/u,
      /observation did not complete admission/u,
    ],
    undefined,
    /Process-domain process count|child starts/iu,
    true,
  ],
]) {
  test(
    "benchmark rejects " + label + " while retaining the samples",
    { skip: Boolean(domainIssue && process.platform !== "win32") },
    async (t) => {
      const observer = join(
        temporaryDirectory(t, "json-selection-invalid-evidence-"),
        "evidence.cjs",
      );
      const attestation = join(dirname(observer), "before-mutation.json");
      const supervisor = fileURLToPath(
        new URL("../scripts/observe-process-tree.py", import.meta.url),
      );
      await writeFile(
        observer,
        [
          'const {spawnSync} = require("node:child_process");',
          'const result = spawnSync(process.env.PYTHON || "python", [' +
            JSON.stringify(supervisor) +
            ', ...process.argv.slice(2)], {stdio:["ignore","pipe","inherit"], encoding:"utf8", windowsHide:true});',
          "process.exitCode = result.status ?? 1;",
          'if (result.status !== 0) { process.stdout.write(result.stdout ?? ""); return; }',
          "const tree = JSON.parse(result.stdout);",
          'const marker = "@@selection-report@@";',
          'const lines = tree.stdout.split("\\n");',
          "const index = lines.findIndex(line => line.startsWith(marker));",
          "const samples = JSON.parse(lines[index].slice(marker.length));",
          "if (samples[0].id.includes(" + JSON.stringify(target) + ")) {",
          ...(domainIssue
            ? [
                'require("node:fs").writeFileSync(' +
                  JSON.stringify(attestation) +
                  ", JSON.stringify({ fixture: process.cwd(), tree }));",
              ]
            : []),
          mutation,
          "}",
          "lines[index] = marker + JSON.stringify(samples);",
          'tree.stdout = lines.join("\\n");',
          'process.stdout.write(JSON.stringify(tree) + "\\n");',
        ].join("\n"),
      );
      const { root, child, report, releaseStub } = await trial(
        t,
        [
          ...(target.startsWith("selected") ? ["--selected-only"] : []),
          ...(mode ? ["--mode", mode] : []),
          "--python",
          process.execPath,
          "--tree-observer",
          observer,
        ],
        Boolean(domainIssue),
      );
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.stopped.case, target);
      const trialResult = report.trials.at(-1);
      assert.equal(trialResult.case, target);
      assert.equal(trialResult.processDomain.quiescence, "passed");
      assert.equal(trialResult.samples.length, reason.length);
      if (domainIssue) {
        const genuine = JSON.parse(await readFile(attestation, "utf8"));
        const scope = dirname(genuine.fixture);
        assert.equal(dirname(scope), root);
        assert.equal(genuine.fixture, join(scope, "data"));
        const marker = "@@selection-report@@";
        const raw = genuine.tree.stdout
          .split("\n")
          .find((line) => line.startsWith(marker));
        assert.ok(raw);
        const original = JSON.parse(raw.slice(marker.length));
        assert.equal(original.length, 2);
        const observedStarts = original.map((sample) => {
          const observed = sample.git.length + sample.otherProcessStarts;
          assert.equal(sample.childStarts, observed);
          return observed;
        });
        validateProcessDomain(
          genuine.tree,
          process.platform,
          undefined,
          observedStarts.reduce((sum, starts) => sum + starts, 0),
        );
        assert.ok(
          report.trials.slice(0, -1).every((item) => !item.retainedScratch),
        );
        if (trialResult.retainedScratch) {
          assert.equal(await realpath(scope), scope);
          assert.equal(await realpath(genuine.fixture), genuine.fixture);
        } else await assert.rejects(realpath(scope), { code: "ENOENT" });
        releaseStub();
        assert.equal(trialResult.retainedScratch, scope);
        assert.equal(trialResult.dataRootVerification.status, "unobserved");
        assert.match(trialResult.issues.join(" "), domainIssue);
        assert.ok(trialResult.samples.every((sample) => sample.git.length > 0));
        assert.deepEqual(
          trialResult.samples.map(({ childStarts }) => childStarts),
          underdeclared ? [0, observedStarts[1]] : observedStarts,
        );
        assert.equal(
          trialResult.processDomain.processCount,
          underdeclared ? 2 + observedStarts[1] : 2,
        );
        assert.ok(
          trialResult.processDomain.processCount <
            2 + observedStarts[0] + observedStarts[1],
        );
      }
      for (const [i, sample] of trialResult.samples.entries())
        assert.match(sample.issues.join(" "), reason[i]);
      for (const summary of report.summaries.filter(
        ({ case: name }) => name === target,
      )) {
        assert.equal(summary.observed, 1);
        assert.equal(summary.accepted, 0);
        assert.deepEqual(timingRange(summary), [null, null, null]);
      }
    },
  );
}

for (const [label, target, mutation, secondMutation, expected, mode] of [
  [
    "an incomplete cold source assessment",
    "selected-check-invalid-peer",
    'if (event.type === "terminal") event.diagnosticsComplete = false;',
    "",
    [/source identities, terminal completion or findings/u],
  ],
  [
    "an invalid warm source event shape",
    "selected-check-invalid-peer",
    "",
    'if (event.type === "source") event.extra = true;',
    [null, /measured subject event contract/u],
  ],
  [
    "an incomplete cold presentation verdict",
    "selected-check-invalid-peer",
    'if (event.type === "terminal") event.presentationSelected = false;',
    "",
    [/source identities, terminal completion or findings/u],
  ],
  [
    "warm physical JSON with stream framing",
    "selected-check-invalid-peer",
    "",
    'if (event.type === "terminal") event.recordCount = "2";',
    [null, /complete command evidence/u],
  ],
  [
    "an unterminated command stream before the warm call",
    "selected-check-invalid-peer",
    'if (event.type === "selection-terminal") return handler.call(this, Buffer.from(JSON.stringify(event)), ...args);',
    "",
    [/request identity or framing/u],
  ],
  [
    "an uncorrelated command stream before the warm call",
    "selected-check-invalid-peer",
    'if (event.type === "selection-terminal") event.requestId = "foreign-request";',
    "",
    [/request identity or framing/u],
  ],
  [
    "physical source operation scope",
    "selected-check-invalid-peer",
    'if (event.type === "terminal") event.operationScope = {kind: "stdin", policy: "repository", completeRepositoryCheck: false};',
    "",
    [/invalid event sequence witness/u],
  ],
  [
    "an ineligible cold format candidate",
    "selected-preview-positive",
    'if (event.type === "terminal" && event.scope === "candidate") event.formatEligible = false;',
    "",
    [/source identities, terminal completion or findings/u],
  ],
  [
    "an incomplete warm source presentation check",
    "selected-preview-positive",
    "",
    'if (event.type === "terminal" && event.scope === "source") event.presentationChecked = false;',
    [null, /source identities, terminal completion or findings/u],
  ],
  [
    "a reused capture",
    "selected-preview-positive",
    'if (event.type === "source" && event.scope === "source") original = event.source.referenceId; if ((event.type === "source" || event.type === "terminal") && event.scope === "candidate") event.source.referenceId = original;',
    "",
    [/invalid event sequence witness/u],
  ],
  [
    "a foreign capture",
    "selected-preview-positive",
    'if ((event.type === "source" || event.type === "terminal") && event.scope === "candidate") event.source.referenceId = event.source.referenceId.replace(/^[^:]+/, "foreign");',
    "",
    [/invalid event sequence witness/u],
  ],
  [
    "an NFC finding at the numeric member or with a numeric value role",
    "selected-nfc-preview",
    'if (event.type === "finding") { event.line = "2"; event.endLine = "2"; event.column = "8"; event.endColumn = "12"; }',
    'if (event.type === "finding") event.arguments.value.representation = "number-lexeme";',
    [
      /source identities, terminal completion or findings/u,
      /source identities, terminal completion or findings/u,
    ],
    "matched",
  ],
  [
    "unrelated reads from an unobserved child process",
    "selected-preview-positive",
    `if (event.type === "selection") { const child = spawnSync(process.execPath, ["-e", "require('node:fs').readFileSync('unrelated/invalid.json')"]); if (child.status !== 0) throw new Error("Unrelated-read control failed"); }`,
    "",
    [/selected route launched an unexplained subprocess/u],
  ],
  [
    "an actual same-byte replacement before the warm check",
    "selected-check-invalid-peer",
    'if (event.type === "selection-terminal") { copyFileSync("a.json", "held-copy.tmp"); renameSync("held-copy.tmp", "a.json"); }',
    "",
    [/non-write route replaced files/u],
  ],
  [
    "an actual same-byte replacement before the warm repository check",
    "full-check-positive",
    'if (event.type === "execution-terminal") { copyFileSync("a.json", "held-copy.tmp"); renameSync("held-copy.tmp", "a.json"); }',
    'writeFileSync(new URL("warm-call", import.meta.url), event.requestId);',
    [/non-write route replaced files/u],
  ],
  [
    "a successful repository check for a negative control",
    "full-check-invalid-peer",
    "",
    'writeFileSync(new URL("warm-call", import.meta.url), event.requestId);',
    [/expected exit 1, observed 0/u],
  ],
  [
    "contradictory NFC token kinds on either supplied reference",
    "selected-nfc-preview",
    'if (event.type === "finding") event.value.valueKind = "number";',
    'if (event.type === "finding") event.arguments.value.reference.valueKind = "key";',
    [
      /source identities, terminal completion or findings/u,
      /source identities, terminal completion or findings/u,
    ],
    "matched",
  ],
  [
    "an actual Git EOL query reading the unrequested peer",
    "selected-preview-positive",
    'if (event.type === "selection") { execFile("git", ["-C", process.cwd(), "ls-files", "--others", "--eol", "--", "unrelated/invalid.json"], (error, output) => { if (error || !output.includes("unrelated/invalid.json")) throw new Error("Git EOL control failed"); handler.call(this, chunk, ...args); }); return true; }',
    "",
    [/Git subprocess metadata/u],
  ],
  [
    "mixed source and candidate diagnostic commitments",
    "selected-preview-positive",
    'if (event.type === "terminal" && event.scope === "source") original = event.diagnosticSha256; if (event.type === "terminal" && event.scope === "candidate") event.diagnosticSha256 = original;',
    'if (event.type === "terminal" && event.scope === "source") event.diagnosticSha256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";',
    [/diagnostic digest/u, /diagnostic digest/u],
  ],
]) {
  test(
    "the worker rejects " + label + " in actual serialized events",
    async (t) => {
      const root = temporaryDirectory(t, "json-selection-raw-protocol-");
      const preload = join(root, "events.mjs");
      const observer = join(root, "observer.cjs");
      const supervisor = fileURLToPath(
        new URL("../scripts/observe-process-tree.py", import.meta.url),
      );
      // Repair this fixture before the worker installs its observation hooks.
      const successfulNegative = target === "full-check-invalid-peer";
      await writeFile(
        preload,
        [
          'import { execFile, spawnSync } from "node:child_process";',
          'import { copyFileSync, renameSync, writeFileSync } from "node:fs";',
          ...(successfulNegative
            ? [
                'import { join } from "node:path";',
                "const [, root, , plan] = process.argv.slice(2);",
                "if (JSON.parse(plan)[0].spec.name === " +
                  JSON.stringify(target) +
                  ") {",
                '  writeFileSync(join(root, "unrelated", "invalid.json"), "0\\n");',
                "}",
              ]
            : []),
          "const stream = process.stdout;",
          "let write = stream.write;",
          "let original;",
          'Object.defineProperty(stream, "write", {',
          "  get: () => write,",
          "  set: (handler) => {",
          "    write = function (chunk, ...args) {",
          "      if (Buffer.isBuffer(chunk) && chunk.at(-1) === 10) {",
          "        const event = JSON.parse(chunk.toString());",
          "        if (event.requestId.includes(" +
            JSON.stringify(target) +
            ")) {",
          '          if (event.requestId.endsWith("-0-0")) { ' +
            mutation +
            " }",
          '          if (event.requestId.endsWith("-0-1")) { ' +
            secondMutation +
            " }",
          "        }",
          "        return handler.call(this, Buffer.from(JSON.stringify(event) + String.fromCharCode(10)), ...args);",
          "      }",
          "      return handler.call(this, chunk, ...args);",
          "    };",
          "  },",
          "});",
        ].join("\n"),
      );
      await writeFile(
        observer,
        [
          'const {spawnSync} = require("node:child_process");',
          "const args = process.argv.slice(2);",
          'args.splice(args.indexOf("--") + 2, 0, "--import", ' +
            JSON.stringify(pathToFileURL(preload).href) +
            ");",
          'const child = spawnSync(process.env.PYTHON || "python", [' +
            JSON.stringify(supervisor) +
            ', ...args], {stdio:"inherit", windowsHide:true});',
          "process.exitCode = child.status ?? 1;",
        ].join("\n"),
      );
      const { child, report } = await trial(t, [
        ...(target.startsWith("selected") ? ["--selected-only"] : []),
        ...(mode ? ["--mode", mode] : []),
        "--python",
        process.execPath,
        "--tree-observer",
        observer,
      ]);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.stopped.case, target);
      const observed = report.trials.at(-1);
      const { samples } = observed;
      if (successfulNegative) {
        const [cold] = samples;
        assert.ok(cold);
        assert.equal(cold.exit, 0);
        assert.equal(cold.eventProtocol.schemaValid, true);
        assert.equal(cold.eventProtocol.commandValid, true);
        assert.equal(cold.eventParseComplete, true);
        assert.equal(cold.eventIdMismatch, false);
        assert.equal(cold.final.type, "execution-terminal");
        assert.equal(cold.final.contractSatisfied, true);
        assert.deepEqual(cold.replacements, []);
      }
      if (target === "full-check-positive" || successfulNegative)
        assert.ok(
          !(await readdir(root)).includes("warm-call"),
          "The warm repository check emitted a real event",
        );
      assert.equal(samples.length, expected.length);
      const eol =
        label === "an actual Git EOL query reading the unrequested peer";
      if (eol) {
        assert.equal(samples[0].stoppedBeforeNextCall, true);
        assert.equal(samples[0].otherProcessStarts, 0);
        assert.equal(samples[0].unrelatedSentinelBodyReadBytes, 0);
        assert.ok(samples[0].git.some((child) => child.argv.includes("--eol")));
      }
      if (label === "unrelated reads from an unobserved child process") {
        assert.equal(samples[0].otherProcessStarts, 1);
        assert.equal(samples[0].failureDeliveryStarts, 0);
        assert.equal(samples[0].unrelatedBodyOpens, 0);
        assert.equal(samples[0].unrelatedSentinelBodyReadBytes, 0);
      }
      if (label.startsWith("an actual same-byte replacement")) {
        assert.deepEqual(samples[0].replacements, ["a.json"]);
        assert.equal(samples[0].eventProtocol.commandValid, true);
        assert.equal(samples[0].eventParseComplete, true);
        assert.equal(
          observed.actual["a.json"].sha256,
          observed.fixture.manifest.find(({ path }) => path === "a.json")
            .sha256,
        );
      }
      for (const [i, sample] of samples.entries()) {
        if (expected[i] === null) assert.deepEqual(sample.issues, []);
        else assert.match(sample.issues.join(" "), expected[i]);
      }
      const summaries = report.summaries.filter(
        (summary) => summary.case === target,
      );
      assert.equal(summaries.length, expected.length);
      for (const summary of summaries) {
        const index = summary.temperature === "new-process" ? 0 : 1;
        assert.equal(summary.observed, 1);
        assert.equal(summary.accepted, Number(expected[index] === null));
        assert.deepEqual(
          timingRange(summary),
          Array(3).fill(
            expected[index] === null ? samples[index].commandMs : null,
          ),
        );
      }
    },
  );
}

test("unchanged corpus is verified before reuse and separately from measurement", async (t) => {
  const { child, report } = await trial(t, [...tinyCorpus, "--selected-only"]);
  assert.equal(child.status, 0, child.stderr + JSON.stringify(report.stopped));
  assert.ok(report.trials.length > 1);
  const noop = report.trials.find(
    (trial) => trial.case === "selected-nfc-preview-noop",
  );
  assert.ok(noop.samples.length);
  for (const sample of noop.samples)
    assert.deepEqual(sample.normalizationChanges["a.json"], []);
  for (const result of report.trials) {
    assert.equal(result.fixture.reusedCorpus, true);
    assert.equal(result.corpusVerification.status, "passed");
    assert.equal(result.corpusVerification.files, 4);
    assert.ok([193, 194].includes(result.corpusVerification.bytes));
    assert.ok(Number.isFinite(result.corpusVerification.elapsedMs));
  }
});

for (const [effect, shared, mutation, reason] of [
  [
    "altered",
    true,
    "const original = fs.readFileSync(path); original[1] = 90; fs.writeFileSync(path, original);",
    /Unrelated corpus bytes differ/u,
  ],
  [
    "missing",
    false,
    "fs.unlinkSync(path);",
    /Missing unrelated corpus member/u,
  ],
]) {
  test(
    "corpus verification stops credit when an unrelated member is " + effect,
    async (t) => {
      const observer = join(
        temporaryDirectory(t, "json-selection-corpus-fault-"),
        "changed.cjs",
      );
      const supervisor = fileURLToPath(
        new URL("../scripts/observe-process-tree.py", import.meta.url),
      );
      // Mutate only after the actual supervised command has settled. The
      // acceptance check must catch the fault even without an observed open.
      await writeFile(
        observer,
        [
          'const fs = require("node:fs");',
          'const {spawnSync} = require("node:child_process");',
          'const result = spawnSync(process.env.PYTHON || "python", [' +
            JSON.stringify(supervisor) +
            ', ...process.argv.slice(2)], {stdio:"inherit", windowsHide:true});',
          'const path = "unrelated/000000.json";',
          "if (result.status === 0) { " + mutation + " }",
          "process.exitCode = result.status ?? 1;",
        ].join("\n"),
      );
      const { child, report } = await trial(t, [
        ...tinyCorpus,
        ...(shared ? ["--selected-only"] : []),
        "--python",
        process.execPath,
        "--tree-observer",
        observer,
      ]);
      assert.equal(child.status, 1, child.stderr);
      assert.equal(report.trials.length, 1);
      assert.equal(report.trials[0].processDomain.quiescence, "passed");
      assert.equal(report.trials[0].corpusVerification.status, "failed");
      assert.match(report.trials[0].issues[0], reason);
      assert.equal(report.trials[0].samples.length, 2);
      assert.equal(report.summaries.length, 2);
      assert.ok(report.summaries.every(({ accepted }) => accepted === 0));
    },
  );
}

test("the unrelated corpus verifier rejects extra names and nonregular members", async (t) => {
  const root = temporaryDirectory(t, "json-unrelated-members-");
  const { manifest } = await makeSelectionFixture(root, {
    git: false,
    unrelatedBytes: 64,
    unrelatedFiles: 1,
  });
  const directory = join(root, "unrelated");
  const members = manifest.filter(({ path }) => path.startsWith("unrelated/"));
  const extra = join(directory, "000001.json");
  await writeFile(extra, "{}\n");
  await assert.rejects(
    verifyUnrelatedCorpus(directory, members),
    /Unexpected unrelated corpus member: unrelated\/000001\.json/u,
  );
  await unlink(extra);
  const changed = join(directory, "000000.json");
  await unlink(changed);
  await mkdir(changed);
  await assert.rejects(
    verifyUnrelatedCorpus(directory, members),
    /Nonregular unrelated corpus member: unrelated\/000000\.json/u,
  );
});

test("the tiny benchmark oracle preserves exact number spelling", () => {
  const { original, candidate } = targetFixture(0, true);
  assert.equal(original.toString(), '{"n":1.00}');
  assert.equal(candidate.toString(), '{\n  "n": 1.00\n}\n');
  assert.equal(
    targetFixture(0, false).original.toString(),
    candidate.toString(),
  );
});

test("the NFC fixture keeps the number and layout while independently spelling the changed UTF-8 bytes", () => {
  const { original, candidate } = targetFixture(0, true, 0, "normalize");
  assert.equal(
    original.toString(),
    '{\n  "n": 1.00,\n  "label": "e\u0301"\n}\n',
  );
  assert.equal(candidate.toString(), '{\n  "n": 1.00,\n  "label": "é"\n}\n');
  assert.equal(original.length, candidate.length + 1);
  assert.deepEqual(targetFixture(0, false, 0, "normalize").original, candidate);
});

test("data volume and file count vary independently while target and pin stay fixed", async (t) => {
  const make = async (count) => {
    const root = temporaryDirectory(t, "json-selection-workload-test-");
    const manifest = await makeSelectionFixture(root, {
      git: false,
      unrelatedBytes: 100,
      unrelatedFiles: count,
    });
    let countObserved = 0,
      bytes = 0;
    for (const member of manifest.manifest) {
      const actual = await readFile(join(root, member.path));
      assert.equal(actual.length, member.bytes);
      assert.equal(
        createHash("sha256").update(actual).digest("hex"),
        member.sha256,
      );
      if (!member.path.startsWith("unrelated/")) continue;
      if (member.path === "unrelated/invalid.json") {
        assert.equal(actual.toString(), "{");
        continue;
      }
      countObserved++;
      bytes += actual.length;
      assert.equal(typeof JSON.parse(actual.toString()), "string");
    }
    assert.equal(countObserved, count);
    assert.equal(bytes, 100);
    return manifest;
  };
  const a = await make(2),
    b = await make(3),
    repeat = await make(2);
  assert.deepEqual(a.selected, b.selected);
  assert.deepEqual(a.policy, b.policy);
  assert.equal(a.manifestSha256, repeat.manifestSha256);
  assert.notEqual(a.manifestSha256, b.manifestSha256);
});
