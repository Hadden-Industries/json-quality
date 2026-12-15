// SPDX-License-Identifier: AGPL-3.0-only
/** One binary Git delta for the owner's checkout, Actions and recovery. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { effectJournal, regularBytes, sha256 } from "./release-records.js";
import { gitReadEnvironment } from "../src/repository-discovery.js";
import { native } from "./qualification-process.js";
import { releaseCommit } from "./release-promotion-evidence.js";
// Git for Windows also implements /dev/null, unlike Node's native Windows device name.
const devNull = "/dev/null";

/** Include all paths and binary patches. Use committed attributes and fixed diff settings. */
export function controllerDelta(landedCommit, controllerSource) {
  for (const oid of [landedCommit, controllerSource])
    assert.match(oid, /^[a-f0-9]{40}$/u);
  const bytes =
    landedCommit === controllerSource
      ? Buffer.alloc(0)
      : native(
          "git",
          [
            "-c",
            "core.quotePath=true",
            "-c",
            "core.attributesFile=" + devNull,
            "-c",
            "diff.noprefix=false",
            "-c",
            "diff.mnemonicPrefix=false",
            "-c",
            // Empty context lines must retain the unified patch's space prefix.
            "diff.suppressBlankEmpty=false",
            "-c",
            // Binary patch bytes must be independent of local compression preferences.
            "core.compression=0",
            "-c",
            "core.bigFileThreshold=512m",
            "diff",
            "--binary",
            "--full-index",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            "--no-renames",
            "--no-relative",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            "--diff-algorithm=myers",
            "--no-indent-heuristic",
            "--inter-hunk-context=0",
            "--unified=3",
            "--ignore-submodules=none",
            "--submodule=short",
            "-O" + devNull,
            landedCommit,
            controllerSource,
            "--",
          ],
          {
            encoding: null,
            phase: "controller-delta",
            logFailureOutput: false,
            env: {
              ...gitReadEnvironment(),
              GIT_CONFIG_NOSYSTEM: "1",
              GIT_CONFIG_GLOBAL: devNull,
              GIT_ATTR_NOSYSTEM: "1",
              GIT_ATTR_SOURCE: controllerSource,
            },
          },
        );
  return { landedCommit, controllerSource, controlDeltaSha256: sha256(bytes) };
}

/** Historical same-commit decisions predate an explicit empty-delta digest. */
export function verifyController(release, decision, env) {
  const landed = releaseCommit(release);
  if (release.schemaVersion < 7 && env.GITHUB_SHA === landed) return;
  assert.equal(
    decision.controllerSource,
    env.GITHUB_SHA,
    "Unreviewed controller",
  );
  assert.equal(
    decision.controlDeltaSha256,
    controllerDelta(landed, env.GITHUB_SHA).controlDeltaSha256,
    "Controller delta differs from review",
  );
}

/** Interrupted staging can have a durable request but no completed stage origin. */
export function originalReviewController(directory, phase, context, env) {
  if (phase === "stage") return env.GITHUB_SHA;
  if (context.stage) {
    assert.equal(context.stage.reviewSha256, env.REVIEW_SHA);
    return context.stage.controller;
  }
  const original = JSON.parse(env.OPERATION_JSON).originalEffect;
  assert.equal(phase, "promote");
  assert.equal(original.phase, "stage");
  const journal = regularBytes(
    join(directory, effectJournal("stage", original)),
  );
  assert.equal(sha256(journal), original.journalSha256);
  const intent = JSON.parse(journal.toString("utf8").split("\n")[0]);
  assert.equal(intent.guard.reviewSha256, env.REVIEW_SHA);
  assert.equal(intent.manifestSha256, env.MANIFEST_SHA);
  return intent.controller;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 4, "Use LANDED_COMMIT CONTROLLER_COMMIT");
  console.log(JSON.stringify(controllerDelta(...process.argv.slice(2))));
}
