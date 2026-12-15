// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { commandEvidence } from "../src/command-result.js";
import { validateJsonQualityEvent } from "../src/events.js";
import { temporaryRepository } from "./temporary-repository.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const requestId = "bulk-evidence";

function run(root, operation, mode, status, ...controls) {
  const result = spawnSync(
    process.execPath,
    [
      cli,
      operation,
      "--all",
      mode,
      "--ndjson",
      "--request-id",
      requestId,
      ...controls,
    ],
    { cwd: root, encoding: "utf8", windowsHide: true, timeout: 10000 },
  );
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr + result.stdout);
  assert.ok(result.stdout.endsWith("\n"));
  return result.stdout
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
}

function settle(operation, records, status, dryRun = false) {
  const observer = commandEvidence({
    operation,
    requestId,
    kind: "repository",
    policy: "repository",
    selectionBasis: "all",
    dryRun,
  });
  for (const record of records) observer.accept(record);
  return observer.finish({ status, complete: true });
}

function writePolicy(root, exceptions) {
  writeFileSync(
    join(root, ".json-quality.json"),
    JSON.stringify({ exceptions }, null, 2) + "\n",
  );
}

test("an unsafe bulk refusal needs a selectable unsafe original after preservation skips", (t) => {
  const root = temporaryRepository(t, "json-bulk-unsafe-preserved-");
  writeFileSync(join(root, ".json-quality.json"), "{}\n");
  writeFileSync(join(root, "broken.json"), "{");
  writeFileSync(join(root, "ignored.json"), "1\n");
  writeFileSync(join(root, ".gitignore"), "ignored.json\n");
  const records = run(root, "normalize", "--write", 1);
  const refusal = settle("normalize", records, 1);
  const assessments = records.filter((event) => event.type === "terminal");
  assert.deepEqual(
    assessments
      .filter((event) => !event.normalizeEligible)
      .map(({ path }) => path),
    ["broken.json"],
  );
  assert.equal(
    assessments.find((event) => event.path === "broken.json").parserComplete,
    false,
  );
  assert.equal(refusal.code, "rewrite-unsafe-source");
  assert.equal(refusal.skippedPathCounts.ignored, "1");
  const invalid = {
    ...refusal,
    skippedPathCounts: {
      ...refusal.skippedPathCounts,
      ignored: "0",
      preserved: "1",
    },
  };
  assert.ok(validateJsonQualityEvent(invalid));
  assert.throws(
    () => settle("normalize", [...records.slice(0, -1), invalid], 1),
    /command evidence/u,
  );

  writeFileSync(join(root, "preserved.json"), "0\n");
  writePolicy(root, [
    {
      paths: ["preserved.json"],
      owner: "Fixture",
      reason: "Preserved normalization",
      normalization: "preserve",
    },
  ]);
  const valid = settle("normalize", run(root, "normalize", "--write", 1), 1);
  assert.equal(valid.code, "rewrite-unsafe-source");
  assert.equal(valid.skippedPathCounts.preserved, "1");
});

test("bulk evidence counts the union of byte-pinned physical sources and npm locks as protected", (t) => {
  const root = temporaryRepository(t, "json-bulk-pinned-skips-");
  const lock = '{\n  "lockfileVersion": 3,\n  "packages": {}\n}\n';
  const members = [
    ["pinned.json", "0\n"],
    ["package-lock.json", lock],
    ["pinned.jsonl", "{}\n"],
  ];
  for (const [path, bytes] of members) writeFileSync(join(root, path), bytes);
  writePolicy(
    root,
    members.map(([path, bytes]) => ({
      paths: [path],
      owner: "Fixture",
      reason: "Frozen source bytes",
      allowSourceRewrites: false,
      expected: {
        sha256: createHash("sha256").update(bytes).digest("hex"),
        byteLength: String(Buffer.byteLength(bytes)),
        diagnostics: [],
      },
    })),
  );
  for (const status of [0, 1]) {
    if (status) writeFileSync(join(root, "broken.json"), "{");
    const records = run(root, "format", "--dry-run", status);
    const terminal = settle("format", records, status, true);
    assert.equal(terminal.code, status ? "rewrite-unsafe-source" : undefined);
    assert.equal(terminal.skippedPathCounts.protected, "2");
    assert.equal(terminal.skippedPathCounts.stream, "1");
    for (const [path] of members)
      assert.equal(
        records.find(
          (event) => event.type === "terminal" && event.path === path,
        ).expectedMatched,
        true,
      );
    const invalid = structuredClone(records);
    for (const event of invalid)
      if (event.skippedPathCounts)
        Object.assign(event.skippedPathCounts, {
          protected: "1",
          ignored: "1",
        });
    assert.ok(invalid.every(validateJsonQualityEvent));
    assert.throws(
      () => settle("format", invalid, status, true),
      /command evidence/u,
    );
  }
});

test("operational bulk refusals conserve any supplied skip counts and allow unknown counts", (t) => {
  const root = temporaryRepository(t, "json-bulk-operational-skips-");
  for (const path of ["a.json", "b.json", "c.json"])
    writeFileSync(join(root, path), "1\n");
  const records = run(
    root,
    "format",
    "--write",
    2,
    "--transform-controls",
    '{"maximumWritePaths":1}',
  );
  const refusal = settle("format", records, 2);
  assert.equal(refusal.code, "rewrite-capacity");
  assert.equal(refusal.preflightComplete, false);
  assert.equal(
    records.find((event) => event.type === "execution-terminal")
      .inventoryMemberCount,
    "3",
  );
  assert.deepEqual(refusal.skippedPathCounts, {
    protected: "0",
    preserved: "0",
    stream: "0",
    nonphysical: "0",
    ignored: "0",
  });
  for (const changes of [
    { stream: "99" },
    { nonphysical: "18" },
    { protected: "4" },
  ]) {
    const invalid = {
      ...refusal,
      skippedPathCounts: { ...refusal.skippedPathCounts, ...changes },
    };
    assert.ok(validateJsonQualityEvent(invalid));
    assert.throws(
      () => settle("format", [...records.slice(0, -1), invalid], 2),
      /command evidence/u,
    );
  }

  const unknown = { ...refusal };
  delete unknown.skippedPathCounts;
  assert.equal(
    settle("format", [records[0], unknown], 2).code,
    "rewrite-capacity",
  );
  assert.throws(
    () => settle("format", [records[0], refusal], 2),
    /command evidence/u,
  );

  const complete = run(root, "format", "--write", 0);
  const second = complete.findIndex(
    (event) =>
      event.type === "source" &&
      event.scope === "candidate" &&
      event.path === "b.json",
  );
  assert.ok(second > 0);
  const prefix = complete.slice(0, second);
  assert.ok(
    prefix.some(
      (event) =>
        event.type === "terminal" &&
        event.scope === "candidate" &&
        event.path === "a.json",
    ),
  );
  assert.equal(
    settle("format", [...prefix, refusal], 2).code,
    "rewrite-capacity",
  );
  const invalidPrefix = {
    ...refusal,
    skippedPathCounts: { ...refusal.skippedPathCounts, ignored: "3" },
  };
  assert.throws(
    () => settle("format", [...prefix, invalidPrefix], 2),
    /command evidence/u,
  );
});
