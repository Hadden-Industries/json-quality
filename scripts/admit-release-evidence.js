// SPDX-License-Identifier: AGPL-3.0-only
/** Read-only admission command; orchestration stays outside evidence validation. */
import assert from "node:assert/strict";
import { mkdirSync, appendFileSync, readdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  effectJournal,
  readJson,
  regularBytes,
  requestedIntents,
  sealBundle,
  sha256,
} from "./release-records.js";
import { manualControl } from "./release-contract.js";
import { producedArtifacts } from "./release-job-artifacts.js";
import { artifactUnavailable, download } from "./release-provider.js";
import { verifyArchiveBuild } from "./release-recovery.js";
import {
  acquireStagePredecessor,
  selectedStageCheckpoint,
} from "./stage-predecessor.js";
import { originalAvailabilityEffect } from "./release-availability-contract.js";
import {
  assembleQualification,
  verifyBundle,
  refreshAdmission,
  acquireRecoveryJournal,
} from "./release-evidence.js";

// The 1.0.2 incident predates upload notices. Its failed archive writer
// retained the exact admitted registry bundle together with its original
// journal. Only this issued pair can use that evidence for readback.
const interruptedArchive = {
  run: "44088348567",
  attempt: "1",
  controller: "e1a4a4671e6db94ce64bf76c249a1a2851b2e5e7",
};

/** Current publications require the successful registry job's acknowledgement.
 * Historical reconciliation never falls back from a failed current lookup. */
export async function acquireArchivePredecessor(
  output,
  scratch,
  env,
  { collect = producedArtifacts, downloadEffect = download } = {},
) {
  const { PREVIOUS_RUN: run, PREVIOUS_ATTEMPT: attempt } = env;
  const record = env.RECOVERY_JSON ? JSON.parse(env.RECOVERY_JSON) : null;
  if (
    run === "44086406246" &&
    attempt === "1" &&
    record?.phase === "archive" &&
    record.disposition === "complete-read-only" &&
    record.version === "1.0.2" &&
    String(record.run) === interruptedArchive.run &&
    String(record.attempt) === interruptedArchive.attempt
  ) {
    const { run: writer, attempt: original, controller } = interruptedArchive;
    assert.equal(record.manifestSha256, env.MANIFEST_SHA);
    assert.match(record.artifactSha256, /^[a-f0-9]{64}$/u);
    const { directory, identity, writerReceipt } = downloadEffect(
      writer,
      original,
      "effect-archive-1",
      scratch,
    );
    const receipt = writerReceipt?.receipt;
    assert.equal(receipt?.controller, controller);
    assert.equal(receipt.job, "archive");
    assert.equal(receipt.repositoryId, Number(env.GITHUB_REPOSITORY_ID));
    assert.equal(receipt.headRepositoryId, receipt.repositoryId);
    assert.equal(receipt.run, Number(writer));
    assert.equal(receipt.attempt, Number(original));
    assert.equal(receipt.id, identity.id);
    assert.equal(receipt.digest, identity.digest);
    assert.equal(identity.digest, "sha256:" + record.artifactSha256);
    // This route verifies the original journal and immutable asset intent
    // against the owner decision even when the interrupted index lacks them.
    const release = verifyBundle(directory, env.MANIFEST_SHA, record);
    const admitted = readJson(join(directory, "writer-admission.json"));
    assert.equal(admitted.schemaVersion, 1);
    assert.equal(admitted.state, "admitted-read-only");
    assert.equal(admitted.phase, "archive");
    assert.equal(admitted.controller, controller);
    assert.deepEqual(admitted.origin, { run: writer, attempt: original });
    assert.deepEqual(admitted.release, release);
    assert.equal(admitted.scope.manifestSha256, env.MANIFEST_SHA);
    assert.equal(admitted.scope.reviewSha256, env.REVIEW_SHA);
    assert.equal(admitted.scope.acceptanceSha256, env.ACCEPTANCE_SHA);
    assert.equal(
      sha256(regularBytes(join(directory, "release-acceptance.json"))),
      env.ACCEPTANCE_SHA,
    );
    const context = readJson(join(directory, "context.json"));
    assert.deepEqual(context.registry, admitted.context.registry);
    assert.equal(context.registry.run, run);
    assert.equal(context.registry.attempt, attempt);
    const journal = regularBytes(
      join(directory, effectJournal("archive", record)),
    );
    const requests = requestedIntents(
      journal
        .toString("utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    );
    assert.ok(
      requests.some(
        (entry) =>
          entry.operation === "archive" && entry.controller === controller,
      ),
      "Missing original archive request",
    );
    copyTree(directory, output, `writer-admission-${writer}-${original}.json`);
    sealBundle(output, env.MANIFEST_SHA);
    return record;
  }
  const { acquire, recheck } = await collect(
    run,
    attempt,
    "release-registry.yml",
    { environment: env },
  );
  const artifact = await acquire("qualified", "public-registry", scratch);
  assert.equal(artifact.identity.attempt, Number(attempt));
  await recheck();
  verifyBundle(artifact.directory, env.MANIFEST_SHA);
  copyTree(artifact.directory, output);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(
    process.argv.length,
    5,
    "Use admit-release-evidence.js PHASE OUTPUT SCRATCH",
  );
  const [phase, output, scratch] = process.argv.slice(2);
  manualControl(process.env, phase);
  mkdirSync(scratch, { recursive: true });
  mkdirSync(output);
  let historicalArchive;
  if (phase === "stage") {
    const candidate = await assembleQualification(
      process.env.QUALIFICATION_RUN,
      process.env.QUALIFICATION_ATTEMPT,
      output,
      scratch,
    );
    const { admitRestoreRehearsal } = await import("./restore-rehearsal.js");
    await admitRestoreRehearsal(output, scratch, candidate);
  } else if (phase === "archive")
    historicalArchive = await acquireArchivePredecessor(
      output,
      scratch,
      process.env,
    );
  else {
    const operation =
      phase === "promote" && process.env.OPERATION_JSON
        ? JSON.parse(process.env.OPERATION_JSON)
        : null;
    const original = originalAvailabilityEffect(operation);
    const priorPhase = original
      ? original.phase
      : phase === "registry"
        ? "stage"
        : "archive";
    const run = process.env.PREVIOUS_RUN,
      attempt = process.env.PREVIOUS_ATTEMPT;
    if (original) {
      assert.equal(original.run, run);
      assert.equal(original.attempt, attempt);
      const recovery = JSON.parse(process.env.RECOVERY_JSON);
      for (const key of [
        "phase",
        "service",
        "run",
        "attempt",
        "journalSha256",
        "manifestSha256",
        "operationId",
      ])
        assert.deepEqual(recovery[key], original[key]);
    }
    let artifact;
    try {
      artifact =
        phase === "registry"
          ? acquireStagePredecessor(
              {
                run,
                attempt,
                stagePhase: "package",
                manifestSha256: process.env.MANIFEST_SHA,
                reviewSha256: process.env.REVIEW_SHA,
              },
              scratch,
              selectedStageCheckpoint(output, process.env),
            )
          : download(
              run,
              attempt,
              `${priorPhase === "registry" ? "public" : "effect"}-${priorPhase}${original?.service ? `-${original.service}` : ""}-${attempt}`,
              scratch,
            );
    } catch (error) {
      if (
        phase !== "promote" ||
        !process.env.OPERATION_JSON ||
        !artifactUnavailable(error)
      )
        throw error;
      const { recoverArchivedAdmission } =
        await import("./archived-release-evidence.js");
      await recoverArchivedAdmission(output, process.env);
    }
    if (artifact) {
      verifyBundle(artifact.directory, process.env.MANIFEST_SHA);
      copyTree(artifact.directory, output);
    }
  }
  const archiveRecovery = acquireRecoveryJournal(output, scratch, process.env);
  const admitted = refreshAdmission(output, phase, process.env, {
    historyRoot: scratch,
    archiveRecovery,
  });
  // A read-only recovery skips new attestation generation. Verify the retained
  // result before preparing any writer, including a historical forward fix.
  if (phase === "archive" && admitted.recovery?.archive)
    verifyArchiveBuild(
      readJson(join(output, "build-attestation-verification.json")),
      admitted.release,
      admitted.context.archive.controller,
    );
  if (historicalArchive) {
    const recovery = admitted.recovery?.archive;
    assert.deepEqual(recovery?.record, historicalArchive);
    assert.deepEqual(admitted.context.archive, interruptedArchive);
    assert.ok(
      recovery.observed.immutableRelease && recovery.observed.assets.length,
    );
  }
  if (["stage", "archive", "promote"].includes(phase)) {
    const prepared =
      phase === "promote" && process.env.OPERATION_JSON
        ? (await import("./release-promotion.js")).preparePromotion(
            output,
            scratch,
            "admit",
            process.env,
            admitted,
          )
        : null;
    const { prepareWriterAdmission } =
      await import("./release-writer-admission.js");
    prepareWriterAdmission(output, phase, admitted, process.env, prepared);
  }
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `attest-required=${phase === "archive" && !admitted.recovery?.archive}\n`,
    );
  if (phase !== "stage") {
    const original =
      phase === "promote" && process.env.OPERATION_JSON
        ? JSON.parse(process.env.OPERATION_JSON).originalEffect
        : null;
    if (original) {
      assert.equal(original.run, process.env.PREVIOUS_RUN);
      assert.equal(original.attempt, process.env.PREVIOUS_ATTEMPT);
    } else {
      const priorPhase =
        phase === "registry"
          ? "stage"
          : phase === "archive"
            ? "registry"
            : "archive";
      assert.equal(admitted.context[priorPhase].run, process.env.PREVIOUS_RUN);
      assert.equal(
        admitted.context[priorPhase].attempt,
        process.env.PREVIOUS_ATTEMPT,
      );
    }
  }
}
function copyTree(from, to, previousAdmission = "writer-admission.json") {
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      mkdirSync(join(to, entry.name));
      copyTree(join(from, entry.name), join(to, entry.name));
    } else {
      assert.ok(entry.isFile());
      const name =
        entry.name === "writer-admission.json" ? previousAdmission : entry.name;
      copyFileSync(join(from, entry.name), join(to, name), 1);
    }
  }
}
