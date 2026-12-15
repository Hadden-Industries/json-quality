// SPDX-License-Identifier: AGPL-3.0-only
// Exercise npm's real argument handling with the repository's exact scripts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  producerToolchain,
  budgets,
} from "../scripts/qualification-process.js";
import { temporaryRepository } from "./temporary-repository.js";
import { validateJsonQualityEvent } from "../src/events.js";

test("npm scripts preserve literal selectors and cannot turn an empty list or preview into a write", (t) => {
  const root = temporaryRepository(t, "npm-selection-");
  const { executable, cli } = producerToolchain();
  for (const path of [
    "src",
    "assets",
    "schemas",
    "package.json",
    "native/prebuilt",
  ])
    cpSync(new URL("../" + path, import.meta.url), join(root, path), {
      recursive: true,
    });
  // These are runtime inputs in the copy, not data to be bulk-formatted.
  writeFileSync(
    join(root, ".json-quality.json"),
    JSON.stringify(
      {
        exclude: [
          "src/**",
          "assets/**",
          "schemas/**",
          "native/**",
          "package.json",
        ],
      },
      null,
      2,
    ) + "\n",
  );
  const first = join(root, "-first.json"),
    second = join(root, "two words.json");
  const run = (script, args, exit, stdin = "") => {
    const child = spawnSync(
      executable,
      [
        cli,
        "--silent",
        "--offline",
        "--ignore-scripts",
        "run",
        script,
        "--",
        "--ndjson",
        ...args,
      ],
      {
        cwd: root,
        windowsHide: true,
        encoding: "utf8",
        input: stdin,
        timeout: budgets.read,
      },
    );
    assert.ifError(child.error);
    assert.equal(child.signal, null);
    assert.equal(child.status, exit, child.stderr);
    assert.ok(child.stdout.endsWith("\n"));
    const events = child.stdout.trimEnd().split(/\r?\n/u).map(JSON.parse);
    for (const event of events) {
      assert.equal(validateJsonQualityEvent(event), true);
      assert.equal(event.requestId, events[0].requestId);
    }
    return events.at(-1);
  };
  writeFileSync(first, "1.00");
  writeFileSync(second, '"e\\u0301"');
  for (const script of ["format:json", "normalize:json"]) {
    for (const args of [
      [],
      ["--"],
      ["--dry-run", "--", "-first.json"],
      ["--all", "two words.json"],
    ]) {
      assert.equal(run(script, args, 2).type, "failure");
      assert.equal(readFileSync(first, "utf8"), "1.00");
      assert.equal(readFileSync(second, "utf8"), '"e\\u0301"');
    }
  }
  assert.equal(run("check:json", ["--"], 2).type, "failure");
  const preview = run(
    "check:json",
    ["--stdin", "--stdin-filepath", "two words.json"],
    0,
    "{}\n",
  );
  assert.equal(preview.operationScope.kind, "stdin");
  assert.equal(preview.operationScope.policy, "repository");
  const names = ["--", "-first.json", "two words.json"];
  assert.equal(run("check:json", names, 1).selectedSourceCount, "2");
  assert.equal(run("format:json", names, 0).writtenPathCount, "2");
  assert.equal(readFileSync(first, "utf8"), "1.00\n");
  assert.equal(readFileSync(second, "utf8"), '"e\\u0301"\n');
  assert.equal(run("normalize:json", ["--all"], 0).selectionBasis, "all");
  assert.equal(readFileSync(second, "utf8"), '"é"\n');
  assert.equal(run("format:json", ["--all"], 0).writtenPathCount, "0");
  for (const selector of [[], ["--all"]])
    assert.equal(
      run("check:json", selector, 0).operationScope.completeRepositoryCheck,
      true,
    );
});
