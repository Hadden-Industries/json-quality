// SPDX-License-Identifier: AGPL-3.0-only
/** Read-only admission command; orchestration stays outside evidence validation. */
import assert from "node:assert/strict";
import { mkdirSync, appendFileSync, readdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { manualControl } from "./release-contract.js";
import { producedArtifacts } from "./release-job-artifacts.js";
import { artifactUnavailable, download } from "./release-provider.js";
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
  if (phase === "stage")
    await assembleQualification(
      process.env.QUALIFICATION_RUN,
      process.env.QUALIFICATION_ATTEMPT,
      output,
      scratch,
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
        : phase === "archive"
          ? "registry"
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
      if (phase === "archive") {
        const { acquire, recheck } = await producedArtifacts(
          run,
          attempt,
          "release-registry.yml",
        );
        artifact = await acquire("qualified", "public-registry", scratch);
        assert.equal(artifact.identity.attempt, Number(attempt));
        await recheck();
      } else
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
      recoverArchivedAdmission(output, process.env);
    }
    if (artifact) {
      verifyBundle(artifact.directory, process.env.MANIFEST_SHA);
      copyTree(artifact.directory, output);
    }
  }
  acquireRecoveryJournal(output, scratch, process.env);
  const admitted = refreshAdmission(output, phase, process.env, {
    historyRoot: scratch,
  });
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
function copyTree(from, to) {
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      mkdirSync(join(to, entry.name));
      copyTree(join(from, entry.name), join(to, entry.name));
    } else {
      assert.ok(entry.isFile());
      copyFileSync(join(from, entry.name), join(to, entry.name), 1);
    }
  }
}
