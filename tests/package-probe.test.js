// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { budgets } from "../scripts/qualification-process.js";
import test from "node:test";
import childProcess, { spawnSync } from "node:child_process";
import { publicConsumerFailure } from "../scripts/qualify-installed.js";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { temporaryRepository } from "./temporary-repository.js";
import {
  qualifyInstalledGit,
  verifyInstalledDowngradeRefusals,
} from "../scripts/consumer-cli-probe.js";
import { installedNativeComponent } from "../src/installed-component.js";
import { policyProvenance } from "../src/policy-provenance.js";
import { validateJsonQualityEvent } from "../src/events.js";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };

function misattributeGitSyntax(events) {
  const [policy, member] = events.filter((event) => event.type === "terminal");
  const fieldNames = [
    "parserComplete",
    "findingCount",
    "presentationChecked",
    "qualityPassed",
    "semanticRulesApplicable",
    "formatEligible",
    "normalizeEligible",
    "contractSatisfied",
    "diagnosticSha256",
  ];
  for (const field of fieldNames)
    [policy[field], member[field]] = [member[field], policy[field]];
  const index = events.findIndex((event) => event.type === "finding");
  const [finding] = events.splice(index, 1);
  events.splice(events.indexOf(policy), 0, {
    ...finding,
    path: policy.path,
    source: policy.source,
  });
}

test("maintained consumer corpus exercises the current public cohort before transported qualification", async (t) => {
  const root = temporaryRepository(t, "json-quality-consumer-corpus-");
  const policyBytes = Buffer.from(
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
  writeFileSync(join(root, ".json-quality.json"), policyBytes);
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
      "eslint",
      "cli",
    ].map((name) => name + " exit 1"),
  );
  const output = result.stdout;
  const downgrades = verifyInstalledDowngradeRefusals(output);
  assert.equal(downgrades.length, 2);
  assert.throws(
    () => verifyInstalledDowngradeRefusals(output.trimEnd()),
    /final line ending/u,
  );
  const refusals = output
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  const raw = refusals.find(
    (event) => event.requestId === "packed-downgrade-raw",
  );
  assert.equal(raw.operationScope.policy, "explicit-contract");
  raw.operationScope.policy = "repository";
  assert.ok(validateJsonQualityEvent(raw));
  const substituted =
    refusals.map((event) => JSON.stringify(event)).join("\n") + "\n";
  assert.throws(
    () => verifyInstalledDowngradeRefusals(substituted),
    /differs from the requested check scope/u,
  );

  const packageRoot = fileURLToPath(new URL("../", import.meta.url));
  const digest = (file) =>
    createHash("sha256").update(readFileSync(file)).digest("hex");
  const frozen = policyProvenance(
    { kind: "repository-absence", path: ".json-quality.json" },
    null,
  );
  const { manifest } = await installedNativeComponent();
  const options = {
    root,
    phase: "initial",
    context: {
      layout: "root",
      sourceCommit: "a".repeat(40),
      archiveSha256: "b".repeat(64),
      installSource: "producer-archive",
      node: process.versions.node,
      npm: "11.21.2",
      platform: process.platform,
    },
    packageRoot,
    policyBytes,
    versions: { ...cohort, policyInputsSha256: frozen.policyInputsSha256 },
    coreSourceInputsSha256: manifest.sourceInputsSha256,
    defaultPolicySha256: frozen.defaultPolicySha256,
    entrySha256: digest(join(packageRoot, "src", "qualification-cli.js")),
  };
  const observations = qualifyInstalledGit(options);
  assert.deepEqual(
    observations.map(({ exitCode }) => exitCode),
    [0, 1],
  );
  for (const { argv, stdout } of observations) {
    assert.deepEqual(argv.slice(0, 4), [
      "--trusted-root",
      "<fixture>",
      "--candidate-root",
      "<fixture>",
    ]);
    assert.ok(stdout.endsWith("\n"));
    assert.ok(!stdout.includes(root));
  }
  const spawn = childProcess.spawnSync;
  for (const [status, mutate, reason = /command evidence/u] of [
    [
      0,
      (events) => {
        const index = events.findIndex((event) => event.type === "source");
        const { path, source, schemaVersion, requestId } = events[index];
        const session = source.referenceId.split(":source:")[0];
        const value = (ordinal) => ({
          kind: "value",
          referenceId: `${session}:value:${ordinal}`,
        });
        events.splice(index + 1, 0, {
          type: "nfc-key-collision-risk",
          schemaVersion,
          requestId,
          path,
          source,
          scope: "source",
          containerValue: value(1),
          priorValue: value(2),
          value: value(3),
          priorLine: "2",
          priorColumn: "3",
          priorEndLine: "2",
          priorEndColumn: "10",
          line: "3",
          column: "5",
          endLine: "3",
          endColumn: "16",
          normalizedSha256: "e".repeat(64),
          normalizedByteLength: "1",
        });
      },
      /unexpected fixture diagnostic/u,
    ],
    [
      1,
      (events) => {
        const [policy, member] = events.filter(
          (event) => event.type === "terminal",
        );
        assert.notEqual(policy.diagnosticSha256, member.diagnosticSha256);
        [policy.diagnosticSha256, member.diagnosticSha256] = [
          member.diagnosticSha256,
          policy.diagnosticSha256,
        ];
      },
      /different fixture source assessments/u,
    ],

    [
      1,
      misattributeGitSyntax,
      /different fixture (source assessments|findings)/u,
    ],
    [
      0,
      (events) => {
        events.at(-1).qualification.candidateCommitId = "f".repeat(40);
      },
    ],
    [
      0,
      (events) => {
        events.push(events.at(-1));
      },
    ],
    [
      1,
      (events) => {
        events.splice(1, events.length - 2);
      },
    ],
  ]) {
    let observed = false;
    const substitution = t.mock.method(
      childProcess,
      "spawnSync",
      function (executable, args, settings) {
        const result = Reflect.apply(spawn, this, [executable, args, settings]);
        if (
          !args[0].endsWith("qualification-cli.js") ||
          result.status !== status
        )
          return result;
        observed = true;
        const events = result.stdout
          .trimEnd()
          .split("\n")
          .map((line) => JSON.parse(line));
        mutate(events);
        assert.ok(events.every(validateJsonQualityEvent));
        return {
          ...result,
          stdout:
            events.map((event) => JSON.stringify(event)).join("\n") + "\n",
        };
      },
    );
    syncBuiltinESMExports();
    try {
      assert.throws(() => qualifyInstalledGit(options), reason);
      assert.equal(
        observed,
        true,
        "The real qualifier must have produced the mutated stream",
      );
    } finally {
      substitution.mock.restore();
      syncBuiltinESMExports();
    }
  }
});
