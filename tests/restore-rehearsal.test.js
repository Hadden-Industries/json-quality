// SPDX-License-Identifier: AGPL-3.0-only
/** Read-only rehearsal contracts. No test executes an installer or live service. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { uploadNotice } from "../scripts/artifact-upload-binding.js";
import { temporaryDirectory } from "./temporary-directory.js";
import { simulateAvailability } from "../scripts/restore-simulation.js";
import { createHash } from "node:crypto";
import {
  admitRestoreRehearsal,
  reopenRestorePair,
} from "../scripts/restore-rehearsal.js";
import {
  restorePair as pair,
  encodeRestore as encoded,
} from "./restore-pair-fixture.js";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("reopen both original host receipts against the immutable three-package target and current candidate", () => {
  const fixture = pair();
  const reopen = (f) =>
    reopenRestorePair({
      ...f,
      read: (platform) => encoded(f.receipts[platform]),
    });
  reopen(fixture);
  const changed = structuredClone(fixture);
  changed.receipts["win32-x64"].run = 99;
  assert.throws(() => reopen(changed), /Reviewed restore receipt changed/u);
  for (const mutate of [
    ({ review }) => delete review.restoreRehearsal,
    ({ review }) => delete review.restoreRehearsal.receipts["win32-x64"],
    ({ review }) => (review.restoreRehearsal.attempt = "3"),
    ({ candidate }) => (candidate.archive.sha256 = "e".repeat(64)),
    ({ review }) => (review.qualification.run = "64"),
    ({ labels }) => (labels.npmLatest[fixture.legacy.package] = "1.0.1"),
    ({ labels }) =>
      delete labels.npmLatest[fixture.legacy.platformArchives[0].package],
    ({ labels }) => (labels.githubLatest = null),
    (_, receipt) => (receipt.observedAt = "2026-12-14T23:59:55"),
    ({ review }) => (review.acceptedAt = "2026-12-15T00:00:00"),
    (_, receipt) => (receipt.platform = "win32-x64"),
    (_, receipt) => receipt.subject.restore.releaseId++,
    (_, receipt) =>
      (receipt.subject.restore.archives[
        fixture.legacy.platformArchives[1].package
      ].sha256 = "c".repeat(64)),
    (_, receipt) => receipt.previous.commands.pop(),
    (_, receipt) => (receipt.previous.standaloneCli = { status: "passed" }),
    (_, receipt) =>
      (receipt.previous.nativePackage.integrity = "sha512-V1JPTkc="),
    (_, receipt) => receipt.simulation.githubWrites++,
    (_, receipt) => (receipt.simulation.reconciled = "completed"),
    (_, receipt) => receipt.simulation.npmTransitions.splice(1, 0, "1.0.2"),
  ]) {
    const f = structuredClone(fixture);
    const receipt = f.receipts["linux-x64"];
    mutate(f, receipt);
    if (f.review.restoreRehearsal)
      f.review.restoreRehearsal.receipts["linux-x64"] = digest(
        encoded(receipt),
      );
    assert.throws(() => reopen(f), String(mutate));
  }
});

test("the read-only rehearsal observes a lost npm acknowledgement once, holds GitHub and re-promotes", (t) => {
  const release = {
    package: "@hadden-industries/json-quality",
    version: "2.0.0",
    schemaVersion: 7,
    source: { commit: "a".repeat(40) },
    archive: { integrity: "sha512-QUJD" },
    platformArchives: [],
  };
  const prior = { version: "1.0.2", archive: { integrity: "sha512-RUZH" } };
  const directory = temporaryDirectory(t, "restore-fixture-");
  const result = simulateAvailability(release, prior, directory);
  const intents = ["original", "restore", "return", "classification"].map(
    (phase) => {
      const records = readFileSync(
        join(directory, "simulated-" + phase + ".jsonl"),
        "utf8",
      )
        .trim()
        .split("\n")
        .map(JSON.parse);
      assert.equal(records.length, 2);
      const [intent, outcome] = records;
      assert.match(intent.run, /^[1-9]\d*$/u);
      assert.equal(intent.attempt, "1");
      assert.equal(intent.controller, release.source.commit);
      assert.equal(
        intent.manifestSha256,
        digest(Buffer.from(JSON.stringify(release, null, 2) + "\n")),
      );
      assert.equal(
        outcome.intentSha256,
        digest(Buffer.from(JSON.stringify(intent) + "\n")),
      );
      assert.equal(
        outcome.state,
        phase === "restore" ? "outcome-unknown" : "completed",
      );
      return intent;
    },
  );
  assert.equal(new Set(intents.map((row) => row.run)).size, 3);
  assert.equal(intents[2].run, intents[3].run);
  const restore = intents[1];
  assert.equal(restore.guard.family.github.selected, false);
  assert.deepEqual(restore.guard.family.github.guards, [
    { id: 448596014, tag_name: "v1.0.2", prerelease: false },
    { id: Number.MAX_SAFE_INTEGER, tag_name: "v2.0.0", prerelease: false },
  ]);
  assert.equal(restore.before.github.target.id, 448596014);
  assert.equal(restore.before.github.affected.id, Number.MAX_SAFE_INTEGER);
  for (const value of [
    restore.before.github.target,
    restore.before.github.affected,
  ]) {
    assert.equal(value.immutable, true);
    assert.equal(value.draft, false);
  }
  assert.deepEqual(result, {
    kind: "simulated",
    npmTransitions: ["2.0.0", "1.0.2", "2.0.0"],
    interrupted: "outcome-unknown",
    reconciled: "family-effects-settled",
    githubWrites: 0,
    returnState: "completed",
  });
  for (const [change, reason] of [
    [
      ({ github }) => (github.target.prerelease = true),
      /Excluded GitHub release changed/u,
    ],
    [
      ({ github }) => (github.affected.prerelease = true),
      /Excluded GitHub release changed/u,
    ],
    [({ github }) => (github.target.immutable = false), /immutable/u],
    [
      ({ packages }) => (packages[release.package].latest = "2.0.0"),
      /Family label does not settle/u,
    ],
    [
      (_, root) =>
        writeFileSync(join(root, "simulated-restore.jsonl"), "substituted"),
      /original journal bytes/u,
    ],
  ]) {
    const root = temporaryDirectory(t, "restore-rejected-");
    assert.throws(
      () =>
        simulateAvailability(release, prior, root, {
          readRecovery(state) {
            change(state, root);
            return state;
          },
        }),
      reason,
    );
    assert.ok(!readdirSync(root).includes("simulated-return.jsonl"));
    assert.ok(!readdirSync(root).includes("simulated-classification.jsonl"));
  }
});

test("the pinned predecessor gate applies only to the 2.0.0 cutover", async (t) => {
  const root = temporaryDirectory(t, "restore-scope-");
  for (const version of ["2.0.0-rc.1", "2.0.1", "2.1.0"])
    await admitRestoreRehearsal(
      root,
      root,
      { ...pair().candidate, version },
      {},
    );
  assert.deepEqual(readdirSync(root), []);
});

test("the pre-stage gate rejects absent and incomplete reviewed originals before any provider read", async (t) => {
  const directory = temporaryDirectory(t, "restore-gate-");
  const { review, candidate } = pair();
  for (const [selection, reason] of [
    [undefined, /two-host/u],
    [
      { run: "62", attempt: "2", receipts: { "linux-x64": "d".repeat(64) } },
      /Both restore host/u,
    ],
  ]) {
    const bytes = encoded({ ...review, restoreRehearsal: selection });
    writeFileSync(join(directory, "release-review.json"), bytes);
    await assert.rejects(
      admitRestoreRehearsal(directory, directory, candidate, {
        REVIEW_SHA: digest(bytes),
      }),
      reason,
    );
    assert.deepEqual(readdirSync(directory), ["release-review.json"]);
  }
});

test("the restore workflow binds a read-only manual rehearsal on both hosts", () => {
  const workflow = ".github/workflows/restore-rehearsal.yml";
  assert.match(
    uploadNotice({
      GITHUB_RUN_ID: "23",
      GITHUB_RUN_ATTEMPT: "2",
      PRODUCER_CHECK_RUN_ID: "43",
      PRODUCER_ARTIFACT_ROLE: "restore-linux-x64",
      PRODUCER_WORKFLOW: workflow,
      PRODUCER_ARTIFACT_ID: "55",
      PRODUCER_ARTIFACT_DIGEST: "c".repeat(64),
    }),
    /restore-linux-x64/u,
  );
  const doc = parse(
    readFileSync(new URL("../" + workflow, import.meta.url), "utf8"),
  );
  assert.deepEqual(Object.keys(doc.on), ["workflow_dispatch"]);
  assert.deepEqual(Object.keys(doc.on.workflow_dispatch.inputs).sort(), [
    "manifest_sha",
    "qualification_attempt",
    "qualification_run",
  ]);
  assert.deepEqual(doc.permissions, {
    contents: "read",
    actions: "read",
    checks: "read",
  });
  const [job] = Object.values(doc.jobs);
  assert.equal(job.permissions, undefined);
  assert.equal(job.environment, undefined);
  assert.deepEqual(job.strategy.matrix.include, [
    { os: "windows-2025", platform: "win32-x64" },
    { os: "ubuntu-26.04", platform: "linux-x64" },
  ]);
  assert.equal(job.steps[0].with["persist-credentials"], false);
  assert.equal(
    job.steps.find((step) => step.id === "evidence").with["retention-days"],
    30,
  );
  assert.equal(
    job.steps.at(-1).env.PRODUCER_CHECK_RUN_ID,
    "${{ job.check_run_id }}",
  );
});
