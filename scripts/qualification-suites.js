// SPDX-License-Identifier: AGPL-3.0-only
/** One source inventory, following markdown-quality v4.0.1 verification-suites.js. */
import assert from "node:assert/strict";
import { appendFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { native, budgets } from "./qualification-process.js";

// Only reference-toolchain, policy and release-controller tests run once.
// Never infer that a new release-* file is independent of the consumer runtime.
const producerOnly = new Set([
  "tests/action-lock.test.js",
  "tests/affected-tests.test.js",
  "tests/architecture.test.js",
  "tests/node-support.test.js",
  "tests/pack.test.js",
  "tests/restore-rehearsal.test.js",
  "tests/qualification-suites.test.js",
  "tests/release-archive-recovery.test.js",
  "tests/staged-inspection.test.js",
  "tests/archive-observation.test.js",
  "tests/release-promotion-transfer.test.js",
  "tests/release-asset-verification.test.js",
  "tests/release-assets.test.js",
  "tests/release-assurance.test.js",
  "tests/release-attestation-readiness.test.js",
  "tests/release-contract.test.js",
  "tests/release-dispatch.test.js",
  "tests/release-history-preparation.test.js",
  "tests/release-job-artifacts.test.js",
  "tests/release-journey.test.js",
  "tests/release-native-freeze.test.js",
  "tests/release-resilience.test.js",
  "tests/release-reuse.test.js",
  "tests/release-security.test.js",
  "tests/release-startup.test.js",
  "tests/release-workflow-contracts.test.js",
  "tests/release-workflow-evidence.test.js",
  "tests/release-writer-history.test.js",
]);

/** Keep both directories exhaustive and every unreviewed addition in every lane. */
export function qualificationTestPartitions(cwd = process.cwd()) {
  const parts = { producer: [], runtime: [] };
  for (const [directory, suffix] of [
    ["tests", ".test.js"],
    ["tests/native", ".test.mjs"],
  ]) {
    for (const name of readdirSync(join(cwd, directory)).sort()) {
      if (!name.endsWith(suffix)) continue;
      const file = directory + "/" + name;
      parts[producerOnly.has(file) ? "producer" : "runtime"].push(file);
    }
  }
  return parts;
}

/** Serial admission preserves the per-test native memory and scratch envelope. */
export function runQualificationSuite(
  suite,
  { cwd = process.cwd(), env = process.env } = {},
) {
  const files = qualificationTestPartitions(cwd)[suite];
  assert.ok(
    Array.isArray(files) && files.length,
    "Missing qualification suite",
  );
  const started = performance.now();
  let status = "failed";
  try {
    // Older Node versions default to TAP in CI. Keep failing tests in the retained tail.
    native(
      process.execPath,
      ["--test", "--test-reporter=spec", "--test-concurrency=1", ...files],
      {
        cwd,
        env,
        timeout: budgets.suite,
        phase: suite + "-source-suite",
        logFailureOutput: false,
      },
    );
    status = "passed";
  } catch (error) {
    const output =
      String(error.stdout ?? "") + "\n" + String(error.stderr ?? "");
    process.stderr.write(
      JSON.stringify({
        suite,
        truncated: output.length > 8192,
        tail: output.slice(-8192),
      }) + "\n",
    );
    throw error;
  } finally {
    const summary = `${suite} suite ${status} · ${files.length} files · ${Math.round(performance.now() - started)} ms`;
    console.log(summary);
    if (env.GITHUB_STEP_SUMMARY)
      appendFileSync(env.GITHUB_STEP_SUMMARY, summary + "\n");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  runQualificationSuite("producer");
