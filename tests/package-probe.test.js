// SPDX-License-Identifier: AGPL-3.0-only
import { budgets } from "../scripts/qualification-process.js";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { publicConsumerFailure } from "../scripts/qualify-installed.js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { temporaryRepository } from "./temporary-repository.js";

test("maintained consumer corpus exercises the current public cohort before transported qualification", (t) => {
  const root = temporaryRepository(t, "json-quality-consumer-corpus-");
  writeFileSync(
    join(root, ".json-quality.json"),
    JSON.stringify(
      {
        schemaVersion: 4,
        defaults: {
          formatContract: "prettier-json",
          allowSourceRewrites: true,
          normalization: "NFC",
        },
        exceptions: [
          {
            paths: [".git/**"],
            excludeUntrackedSources: true,
            owner: "Git",
            reason: "External Git state.",
          },
        ],
      },
      null,
      2,
    ) + "\n",
  );
  writeFileSync(join(root, "source.json"), "{}\n");
  const probe = fileURLToPath(
    new URL("../scripts/consumer-probe.mjs", import.meta.url),
  );
  const result = spawnSync(process.execPath, [probe, root, "--trace-checks"], {
    windowsHide: true,
    timeout: budgets.read,
    encoding: "utf8",
    maxBuffer: 2097152,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, publicConsumerFailure(result, probe));
  assert.deepEqual(
    result.stdout
      .trim()
      .split(/\r?\n/u)
      .map((line) => JSON.parse(line).requestId),
    ["packed-downgrade-selected", "packed-downgrade-raw"],
  );
  const checks = result.stderr
    .split(/\r?\n/u)
    .filter((line) => line.startsWith("probe:"));
  assert.deepEqual(
    checks.map((stderr) => publicConsumerFailure({ stderr, status: 1 }, probe)),
    [
      "exports",
      "repository",
      "selection",
      "sessions",
      "format",
      "normalize",
      "recheck",
      "protected",
      "collision",
      "native",
      "linked",
      "immutable-git",
      "eslint",
      "cli",
    ].map((name) => name + " exit 1"),
  );
});
