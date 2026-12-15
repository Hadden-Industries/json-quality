// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  validateOrchestrationTrial,
  validatePerformance,
  validateQualificationPerformance,
} from "../scripts/performance-contract.js";
import {
  assertPerformanceWorkload,
  performanceRecipe,
} from "../scripts/performance-recipe.js";
import { temporaryDirectory } from "./temporary-directory.js";

const controller = fileURLToPath(
  new URL("../scripts/bench-orchestration.js", import.meta.url),
);
const emptyDigest =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function workload(operation, files, options) {
  return {
    operation,
    files,
    maximumDocuments: operation.startsWith("format") ? 4095 : 49999,
    changed: 0,
    nonJsonRecords: 0,
    excludedFiles: 0,
    prunedFiles: 0,
    repetitions: 1,
    warmups: 1,
    ...options,
  };
}

test("the recipe preserves the fixed qualification digests and the clean fixture commitment", () => {
  const check = performanceRecipe(workload("check", 30));
  assert.deepEqual(check, {
    fixtureSha256:
      "4ed471918b78a3802cfafcdf8e93004d5de7680a58103929ac61a07f8e4f43d0",
    originalPhysicalSha256:
      "a8123f2420ee0684ebf5d6fbdc6d59da91c8ffbdf624b27aa6c37871455ffabe",
    candidatePhysicalSha256: emptyDigest,
  });
  const format = performanceRecipe(workload("format", 50));
  assert.deepEqual(format, {
    fixtureSha256:
      "13404c451765ccc2ff9b5f400c5dafe78a9fc8c76c00ac48fa4b75cc7e2eacc0",
    originalPhysicalSha256:
      "788c1ae613df698c043551065a19a1182fb4f24e9f98ae6b7e51dbe68f5934c9",
    candidatePhysicalSha256:
      "788c1ae613df698c043551065a19a1182fb4f24e9f98ae6b7e51dbe68f5934c9",
  });
  const compact = performanceRecipe(
    workload("format", 50, { changed: 2, nonJsonRecords: 3 }),
  );
  assert.equal(compact.fixtureSha256, format.fixtureSha256);
  assert.equal(compact.candidatePhysicalSha256, format.candidatePhysicalSha256);
  assert.notEqual(
    compact.originalPhysicalSha256,
    format.originalPhysicalSha256,
  );
});

test("the workload bounds are enforced before deriving input identities", () => {
  for (const [operation, maximum] of [
    ["check", 49999],
    ["format", 4095],
    ["format-preview", 4095],
    ["normalize", 49999],
  ]) {
    const valid = workload(operation, maximum, {
      changed: maximum,
      nonJsonRecords: 100000,
      excludedFiles: 100000,
      prunedFiles: 100000,
      repetitions: 100,
    });
    assert.doesNotThrow(() => assertPerformanceWorkload(valid));
    for (const override of [
      { files: maximum + 1 },
      {
        files: Number.MAX_SAFE_INTEGER,
        maximumDocuments: Number.MAX_SAFE_INTEGER,
      },
      { maximumDocuments: maximum + 1 },
      { changed: maximum + 1 },
      { changed: -1 },
      { nonJsonRecords: 100001 },
      { nonJsonRecords: "1" },
      { excludedFiles: 100001 },
      { prunedFiles: 100001 },
      { repetitions: 0 },
      { repetitions: 101 },
      { warmups: 0 },
      { warmups: 2 },
    ])
      assert.throws(
        () => performanceRecipe({ ...valid, ...override }),
        /Invalid bounded benchmark workload/u,
      );
  }
  assert.doesNotThrow(() => performanceRecipe(workload("check", 0)));
  assert.throws(
    () => performanceRecipe(workload("normalize", 0)),
    /Normalization benchmark requires a physical file/u,
  );
});

test("the receipt readers reject a substituted workload before accessing any trials", () => {
  const context = {
    node: process.versions.node,
    os: "windows",
    operation: "format",
  };
  const report = {
    schemaVersion: 2,
    status: "passed",
    environment: { node: process.version, platform: "win32", arch: "x64" },
    workload: workload("format", Number.MAX_SAFE_INTEGER),
    get samples() {
      throw new Error("Expanded an untrusted workload");
    },
    get identities() {
      throw new Error("Read a trial identity before checking the workload");
    },
  };
  assert.throws(
    () => validateQualificationPerformance(report, context),
    /Qualification performance workload files/u,
  );
  assert.throws(
    () => validatePerformance(report, context),
    /Invalid bounded benchmark workload/u,
  );
  report.workload = workload("format", 100);
  assert.throws(
    () => validateQualificationPerformance(report, context),
    /Qualification performance workload files/u,
  );
});

for (const [operation, changed, omissions] of [
  ["check", 0, true],
  ["format", 0, false],
  ["format-preview", 1, true],
  ["normalize", 1, false],
]) {
  test(
    "ordered recipe digests agree with a real " + operation + " workload",
    (t) => {
      const root = temporaryDirectory(t, "benchmark-recipe-");
      const output = join(root, "performance.json");
      const child = spawnSync(
        process.execPath,
        [
          controller,
          "--workload",
          operation,
          "--files",
          "2",
          "--changed",
          String(changed),
          "--records",
          "1",
          "--repetitions",
          "1",
          ...(omissions
            ? ["--excluded-files", "2", "--pruned-files", "1"]
            : []),
          "--output",
          output,
        ],
        { encoding: "utf8", windowsHide: true, timeout: 30000 },
      );
      assert.ifError(child.error);
      assert.equal(child.status, 0, child.stderr);

      const report = JSON.parse(readFileSync(output, "utf8"));
      const expected = performanceRecipe(report.workload);
      assert.equal(report.workload.fixtureSha256, expected.fixtureSha256);
      validatePerformance(report, {
        node: process.versions.node,
        source: report.identities[0].head,
        os: process.platform === "win32" ? "windows" : "ubuntu",
        operation,
      });
      for (const trial of [...report.warmups, ...report.samples]) {
        assert.equal(
          trial.originalPhysicalSha256,
          expected.originalPhysicalSha256,
        );
        assert.equal(
          trial.candidatePhysicalSha256,
          expected.candidatePhysicalSha256,
        );
        validateOrchestrationTrial(trial, report.workload, report.environment);
        const reject = (mutate, issue) => {
          const invalid = structuredClone(trial);
          mutate(invalid);
          assert.throws(
            () =>
              validateOrchestrationTrial(
                invalid,
                report.workload,
                report.environment,
              ),
            issue,
          );
        };
        reject((item) => {
          item.children[0].startMs =
            item.durationMs - item.children[0].durationMs - 0.01;
        }, /Git and SDK observation order/u);
        reject((item) => {
          item.terminal.requestId = "foreign";
        }, /outcome/u);
        if (operation === "normalize") {
          reject((item) => {
            delete item.terminal;
          }, /normalize outcome/u);
          reject((item) => {
            item.preflight.selectedPathCount = "2";
          }, /preflight outcome/u);
        }
        if (operation === "format-preview") {
          reject((item) => {
            item.terminal.complete = false;
          }, /format outcome/u);
          reject((item) => {
            item.terminal.icuVersion = "51.1";
          }, /format outcome/u);
          reject((item) => {
            item.phases.rewrite["format-preview-change"].count--;
          }, /phase inventory/u);
        }
      }

      if (operation === "check" || operation === "format") {
        const trial = structuredClone(report.warmups[0]);
        const substituted = "f".repeat(64);
        trial.originalPhysicalSha256 = substituted;
        if (operation === "format") {
          trial.candidatePhysicalSha256 = substituted;
          trial.preflight.checkedPhysicalSha256 = substituted;
          trial.preflight.selectedPhysicalSha256 = substituted;
        }
        assert.throws(
          () =>
            validateOrchestrationTrial(
              trial,
              report.workload,
              report.environment,
            ),
          /Performance original physical digest/u,
        );
      }
    },
  );
}
