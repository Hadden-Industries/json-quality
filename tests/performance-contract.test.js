// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  validatePerformance,
  validateProcessDomain,
} from "../scripts/performance-contract.js";
import { temporaryDirectory } from "./temporary-directory.js";

const controller = fileURLToPath(
  new URL("../scripts/bench-orchestration.js", import.meta.url),
);

for (const operation of ["check", "format"]) {
  test(
    "performance receipts bind raw timings and closure for " + operation,
    (t) => {
      const root = temporaryDirectory(t, "benchmark-receipt-");
      const output = join(root, "performance.json");
      const child = spawnSync(
        process.execPath,
        [
          controller,
          "--workload",
          operation,
          "--files",
          "1",
          "--changed",
          operation === "format" ? "1" : "0",
          "--repetitions",
          "1",
          "--output",
          output,
        ],
        { encoding: "utf8", windowsHide: true, timeout: 30000 },
      );
      assert.ifError(child.error);
      assert.equal(child.status, 0, child.stderr);

      const report = JSON.parse(readFileSync(output, "utf8"));
      const context = {
        source: report.identities[0].head,
        node: process.versions.node,
        os: process.platform === "win32" ? "windows" : "ubuntu",
        operation,
      };
      validatePerformance(report, context);
      const sample = report.samples[0];
      const variants = [
        [
          (item) => {
            item.durationMs = -1;
          },
          /Performance sample timing/u,
        ],
        [
          (item) => {
            item.wallMs = null;
          },
          /Performance sample timing/u,
        ],
        [
          (item) => {
            item.phases.census["execution-terminal"].count = 0;
          },
          /Performance phase timing or count/u,
        ],
        [
          (item) => {
            item.phases.census["execution-terminal"].firstMs =
              item.durationMs + 1;
          },
          /Performance phase timing or count/u,
        ],
        [
          (item) => {
            item.phases.census.failure = { count: 1, firstMs: 0, lastMs: 0 };
          },
          /Performance failure phase/u,
        ],
        [
          (item) => {
            item.counts["git-census"]++;
          },
          /Performance child counts/u,
        ],
        [
          (item) => {
            item.terminal = { type: "execution-terminal", complete: false };
          },
          /Performance (check|format) outcome/u,
        ],
      ];
      if (operation === "format") {
        variants.push(
          [
            (item) => {
              delete item.phases.rewrite["write-preflight"];
            },
            /Performance rewrite preflight/u,
          ],
          [
            (item) => {
              item.terminal.writtenPathCount = "0";
            },
            /Performance format outcome/u,
          ],
          [
            (item) => {
              item.phases.rewrite["write-failure"] = {
                count: 1,
                firstMs: 0,
                lastMs: 0,
              };
            },
            /Performance failure phase/u,
          ],
        );
      }
      for (const [mutate, issue] of variants) {
        const copy = structuredClone(report);
        mutate(copy.samples[0]);
        assert.throws(() => validatePerformance(copy, context), issue);
      }
      const falseSummary = structuredClone(report);
      falseSummary.summaries.candidate.medianMs = sample.wallMs + 1;
      assert.throws(
        () => validatePerformance(falseSummary, context),
        /Performance sample summary/u,
      );
      if (process.platform === "win32") {
        const undercount = structuredClone(report);
        undercount.observations[1].processCount = sample.children.length + 1;
        undercount.samples[0].tree.processCount = sample.children.length + 1;
        assert.throws(
          () => validatePerformance(undercount, context),
          /Process-domain process count/u,
        );
      }
      // Sampled Linux totals may miss even known short-lived child processes.
      validateProcessDomain(
        {
          ...sample.tree,
          platform: "linux",
          method: "linux-process-group",
          metric: "sampled-sum-rss-bytes",
          processCount: 1,
        },
        "linux",
        undefined,
        sample.children.length,
      );
    },
  );
}
