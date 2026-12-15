// SPDX-License-Identifier: AGPL-3.0-only
import { runQualificationSuite } from "./qualification-suites.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { assertNativeNpmRuntime } from "./consumer-toolchain.js";
import { qualifyInstalledLayouts } from "./qualify-installed.js";

const expected = process.env.JSON_QUALITY_EXPECTED_NODE;
const npm = process.env.JSON_QUALITY_CONSUMER_NPM;
const archives = process.env.JSON_QUALITY_ARCHIVE_DIRECTORY;
assert.equal(
  process.versions.node,
  expected,
  "Selected Node runtime differs from the frozen lane",
);
assert.ok(npm && archives);
assertNativeNpmRuntime(npm);
assert.ok(
  process.env.JSON_QUALITY_PRODUCER_NODE &&
    process.env.JSON_QUALITY_PRODUCER_NPM,
  "Reference fixture producer is required",
);
const policy = JSON.parse(
  readFileSync(new URL("../assets/node-support.json", import.meta.url), "utf8"),
);
assert.equal(
  execFileSync(process.env.JSON_QUALITY_PRODUCER_NODE, ["--version"], {
    encoding: "utf8",
    windowsHide: true,
  }).trim(),
  `v${policy.reference}`,
);
assert.equal(
  execFileSync(
    process.env.JSON_QUALITY_PRODUCER_NODE,
    [process.env.JSON_QUALITY_PRODUCER_NPM, "--version"],
    { encoding: "utf8", windowsHide: true },
  ).trim(),
  policy.producerNpm.version,
);
// Only fixture packing uses the reference producer. Archive/cache admission,
// including every unsafe-member regression, executes on the consumer Node/npm.
runQualificationSuite("runtime", {
  env: { ...process.env, npm_execpath: npm },
});
const output = process.env.JSON_QUALITY_LAYOUT_OUTPUT;
const releaseEvidence = process.env.JSON_QUALITY_RELEASE_EVIDENCE;
assert.ok(output, "A layout result directory is required");
qualifyInstalledLayouts({
  archives,
  expected,
  npm,
  expectedNpm: policy.consumerNpm,
  source: process.env.GITHUB_SHA,
  output,
  releaseEvidence,
});
