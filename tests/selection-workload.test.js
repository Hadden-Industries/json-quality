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
  targetFixture,
} from "../scripts/selection-workload.mjs";
import { temporaryDirectory } from "./temporary-directory.js";

async function trial(t, options = []) {
  const root = temporaryDirectory(t, "json-selection-run-");
  const output = join(root, "report.json");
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
    { encoding: "utf8", windowsHide: true, timeout: 180000 },
  );
  assert.ifError(child.error);
  return { root, child, report: JSON.parse(await readFile(output, "utf8")) };
}

test("a failed supervisor cannot authorize deletion of an unconfirmed process domain", async (t) => {
  const observer = join(
    temporaryDirectory(t, "json-selection-failure-"),
    "failure.cjs",
  );
  await writeFile(observer, "process.exitCode = 1;\n");
  const { root, child, report } = await trial(t, [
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
  assert.deepEqual((await readdir(root)).sort(), [
    "report.json",
    "report.json.progress.ndjson",
  ]);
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
