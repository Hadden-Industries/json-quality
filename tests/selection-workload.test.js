// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  makeSelectionFixture,
  requiredStorage,
  targetFixture,
} from "../scripts/selection-workload.mjs";
import { temporaryDirectory } from "./temporary-directory.js";

async function trial(t, options = []) {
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
  assert.equal(report.summaries.length, 2);
  for (const summary of report.summaries) {
    assert.equal(summary.observed, 1);
    assert.equal(summary.accepted, 0);
  }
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
