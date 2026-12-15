// SPDX-License-Identifier: AGPL-3.0-only
/** Execute both installed layouts from the one immutable producer archive. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { native, budgets } from "./qualification-process.js";
import { requiredLayouts } from "./consumer-layouts.js";
import { isRewriteReason } from "./rewrite-diagnostic.mjs";
import eventSchema from "../schemas/event.schema.json" with { type: "json" };

/** Private child protocol. Only these exit codes identify a failing subphase.
 * The launcher never interprets paths, reports, stack traces or npm output. */
export const installedFailureCodes = Object.freeze({
  "archive-source": 40,
  "npm-version": 41,
  "archive-verification": 42,
  "recipient-install": 43,
  "installed-payload": 44,
  "public-api": 45,
  "minimal-install": 46,
  "installed-cli": 47,
  "standalone-cli": 48,
  "offline-reinstall": 49,
  "recipient-evidence": 50,
  "report-output": 51,
  cleanup: 52,
  "public-consumer": 53,
  "offline-public-consumer": 54,
  "public-refusals": 55,
  "offline-public-refusals": 56,
});
const failures = new Map(
  Object.entries(installedFailureCodes).map(([name, code]) => [code, name]),
);

/** At the package boundary, reduce a V8 frame to a public source line.
 * The copied probe retains its original line numbers. Missing frames are fine. */
export function publicConsumerLocation(stderr, probe) {
  const url = pathToFileURL(probe).href + ":";
  for (const line of String(stderr ?? "").split(/\r?\n/u)) {
    if (!line.trimStart().startsWith("at ")) continue;
    const index = line.indexOf(url);
    if (index < 0) continue;
    const frame = /^([1-9]\d{0,3}):\d+\)?$/u.exec(
      line.slice(index + url.length),
    );
    if (frame) return "consumer-probe.mjs:" + frame[1];
  }
  return "";
}

// Never relay arbitrary stderr or stdout. The probe is copied to an isolated
// installation and cannot import the runner's vocabulary.
const stages = new Set([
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
  "unobserved",
]);
// Follow the released write-failure vocabulary without parsing messages.
const writeFailure = eventSchema.oneOf.find(
  (event) => event.properties?.type?.const === "write-failure",
).properties;
for (const check of ["format", "normalize", "recheck"])
  for (const stage of writeFailure.stage.enum)
    for (const code of writeFailure.code.enum)
      stages.add([check, stage, code].join("-"));

function admittedFailure(detail) {
  if (typeof detail !== "string") return false;
  const match =
    /^([a-z-]+)(?: ([a-z-]+))? (?:exit -?\d{1,10}|timeout|process-error)(?: at consumer-probe\.mjs:[1-9]\d{0,3})?$/u.exec(
      detail,
    );
  return Boolean(
    match &&
    stages.has(match[1]) &&
    (!match[2] ||
      (match[1].includes("-rewrite-") && isRewriteReason(match[2]))),
  );
}

/** Preserve progress even when the child exits without a JavaScript frame. */
export function publicConsumerFailure(error, probe) {
  let stage = "unobserved",
    detail = "";
  for (const line of String(error.stderr ?? "").split(/\r?\n/u)) {
    if (line.startsWith("probe:") && stages.has(line.slice(6))) {
      stage = line.slice(6);
      detail = "";
    }
    if (
      stage.includes("-rewrite-") &&
      line.startsWith("reason:") &&
      isRewriteReason(line.slice(7))
    )
      detail = " " + line.slice(7);
  }
  const reason =
    error.code === "ETIMEDOUT"
      ? "timeout"
      : Number.isInteger(error.status)
        ? "exit " + error.status
        : "process-error";
  const location = publicConsumerLocation(error.stderr, probe);
  return stage + detail + " " + reason + (location ? " at " + location : "");
}

/** Run the installed corpus within the time left after installation or replay.
 * The outer process owns the layout deadline. Direct callers retain their
 * normal diagnostics and full probe budget. */
export function runPublicConsumer(probe, fixture, deadline, suffix = "") {
  const bounded = deadline !== undefined;
  const timeout = bounded
    ? Math.min(budgets.suite, deadline - Date.now())
    : budgets.suite;
  try {
    if (!Number.isSafeInteger(timeout) || timeout <= 0)
      throw Object.assign(new Error("Installed probe deadline exhausted"), {
        code: "ETIMEDOUT",
      });
    return execFileSync(
      process.execPath,
      [
        "--stack-trace-limit=50",
        probe,
        fixture,
        ...(bounded ? ["--trace-checks"] : []),
        ...(suffix ? [suffix] : []),
      ],
      {
        cwd: dirname(probe),
        // The in-process CLI handles SIGTERM. Once the bounded probe has
        // expired, waiting for that handler can consume the reporting window.
        ...(bounded ? { stdio: "pipe", killSignal: "SIGKILL" } : {}),
        windowsHide: true,
        timeout,
        encoding: "utf8",
      },
    );
  } catch (error) {
    if (bounded) process.stdout.write(publicConsumerFailure(error, probe));
    throw error;
  }
}

/** Only full qualification retains machine reports. Diagnostics have no release credit. */
export function qualifyInstalledLayouts({
  archives,
  expected,
  npm,
  expectedNpm,
  source,
  output,
  releaseEvidence,
  layoutTimeout = budgets.suite,
}) {
  // Keep the original outer limit. Reserve five seconds to collect the last
  // checkpoint and return the subphase before the launcher stops the layout.
  const reportingTime = 5000;
  assert.ok(
    Number.isSafeInteger(layoutTimeout) &&
      layoutTimeout > reportingTime &&
      layoutTimeout <= budgets.suite,
  );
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
          "--layout-failure-codes",
          "--probe-deadline",
          String(Date.now() + layoutTimeout - reportingTime),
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
          timeout: layoutTimeout,
          phase: "transported-" + layout + "-consumer",
          // Only the package runner's optional failure location uses stdout.
          stdio: ["ignore", "pipe", "ignore"],
          maxBuffer: 65536,
          logFailureOutput: false,
        },
      );
      status = "passed";
    } catch (error) {
      const reason = error.facts?.timeout
        ? "timeout"
        : (failures.get(error.facts?.exit) ?? "qualification-process");
      const detail =
        (reason === "public-consumer" ||
          reason === "offline-public-consumer") &&
        admittedFailure(error.stdout)
          ? ", " + error.stdout
          : "";
      status = "failed (" + reason + detail + ")";
      throw error;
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
