// SPDX-License-Identifier: AGPL-3.0-only
/** Execute both installed layouts from the one immutable producer archive. */
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { native, budgets } from "./qualification-process.js";
import { requiredLayouts } from "./consumer-layouts.js";

/** Only full qualification retains machine reports. Diagnostics have no release credit. */
export function qualifyInstalledLayouts({
  archives,
  expected,
  npm,
  expectedNpm,
  source,
  output,
  releaseEvidence,
}) {
  assert.equal(process.versions.node, expected);
  const proofs = readdirSync(archives).filter((path) =>
    path.endsWith(".tgz.provenance.json"),
  );
  assert.equal(proofs.length, 1, "Expected one immutable producer archive");
  const provenance = join(archives, proofs[0]);
  const identity = JSON.parse(readFileSync(provenance, "utf8"));
  assert.equal(identity.sourceCommit, source);
  if (output) mkdirSync(output, { recursive: true });
  for (const layout of requiredLayouts) {
    let status = "failed";
    try {
      native(
        process.execPath,
        [
          "scripts/qualify-package.js",
          "--archive",
          join(archives, identity.archive),
          "--provenance",
          provenance,
          "--npm",
          npm,
          "--expected-node",
          expected,
          "--expected-npm",
          expectedNpm,
          "--layout",
          layout,
          ...(output
            ? ["--output", join(output, layout + "-result.json")]
            : []),
          ...(releaseEvidence ? ["--evidence", releaseEvidence] : []),
        ],
        {
          timeout: budgets.suite,
          phase: "transported-" + layout + "-consumer",
          logFailureOutput: false,
        },
      );
      status = "passed";
    } finally {
      // The full report includes private paths. Publish only controlled status strings.
      const summary =
        (output ? "Transported" : "Installed-only") +
        " " +
        layout +
        " " +
        status;
      console.log(summary);
      if (process.env.GITHUB_STEP_SUMMARY)
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = process.env;
  qualifyInstalledLayouts({
    archives: env.ARCHIVE_DIRECTORY,
    expected: env.EXPECTED_NODE,
    npm: env.CONSUMER_NPM_PATH,
    expectedNpm: env.EXPECTED_NPM,
    source: env.EXPECTED_SHA,
  });
}
