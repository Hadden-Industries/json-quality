// SPDX-License-Identifier: AGPL-3.0-only
/** Prepare complete recovery evidence; publication and owner signing remain separate actions. */
import { repository as releaseRepository } from "./release-identity.js";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readJson, save, sha256, regularBytes } from "./release-records.js";
import { archiveJobNames } from "./release-contract.js";
import {
  provider,
  effectAttempt,
  download,
  readEffectHistory,
  readHistoryRecord,
  exportHistoryRecord,
  carryHistoryStages,
} from "./release-provider.js";
import { preparationHistorySources } from "./release-evidence.js";
import { collectQualifiedTarget } from "./qualified-release-checkpoint.js";
import { writeQualifiedTargetBundle } from "./release-history-targets.js";
import { selectedStageCheckpoint } from "./stage-predecessor.js";

export function prepareReleaseHistory(
  run,
  attempt,
  output,
  scratch,
  _env = process.env,
) {
  for (const value of [run, attempt]) assert.match(value, /^[1-9]\d{0,15}$/u);
  mkdirSync(output, { recursive: true });
  mkdirSync(scratch, { recursive: true });
  const observed = provider(run, attempt);
  assert.equal(observed.run.id, Number(run));
  assert.equal(observed.run.run_attempt, Number(attempt));
  assert.equal(observed.run.repository.full_name, releaseRepository);
  assert.equal(observed.run.head_branch, "main");
  assert.equal(observed.run.status, "completed");
  const phase =
    observed.run.path === ".github/workflows/github-release.yml"
      ? "archive"
      : "promote";
  assert.equal(
    observed.run.path,
    `.github/workflows/${phase === "archive" ? "github-release" : "promote-release"}.yml`,
  );
  const job =
    phase === "archive"
      ? "archive"
      : observed.jobs.jobs.find(
            (value) =>
              value.name === "github" && value.conclusion !== "skipped",
          )
        ? "github"
        : "npm";
  const readinessPath = join(output, "checkpoint-readiness.json");
  const completions = observed.jobs.jobs.filter(
    (value) => value.name === "complete",
  );
  // A successful writer does not certify a failed or skipped independent observer.
  // Historical archive workflows predate the separate completion job.
  const needsCompletion =
    phase === "promote" || archiveJobNames(observed.run).includes("complete");
  const completedOperation =
    observed.run.conclusion === "success" &&
    ((!needsCompletion && !completions.length) ||
      (completions.length === 1 &&
        completions[0].status === "completed" &&
        completions[0].conclusion === "success"));
  const readiness = {
    schemaVersion: 1,
    originalOperation: { run, attempt },
    originalWriter: job,
    originalConclusion: observed.jobs.jobs.find((value) => value.name === job)
      ?.conclusion,
    originalOperationConclusion: observed.run.conclusion,
    ...(needsCompletion
      ? {
          originalCompletionConclusion:
            completions[0]?.conclusion ?? "unavailable",
        }
      : {}),
    publicationVerification: "unresolved",
    recoveryEligibility: "incomplete",
    note: "Unknown writer effects remain unknown. Sign the entire prepared directory in one commit under a fresh release-history tag only after reviewing readiness.",
  };
  save(join(output, "original-operation-provider.json"), observed);
  save(readinessPath, readiness);
  const persist = () =>
    writeFileSync(readinessPath, JSON.stringify(readiness, null, 2) + "\n", {
      flush: true,
    });
  try {
    const original = effectAttempt(observed, job);
    const acquired = download(
        run,
        original,
        `effect-${phase}${phase === "promote" ? `-${job}` : ""}-${original}`,
        scratch,
      ),
      directory = acquired.directory;
    const review = readJson(join(directory, "release-review.json"));
    const operation = readdirSync(directory).includes(
      "availability-operation.json",
    )
      ? readJson(join(directory, "availability-operation.json"))
      : null;
    const checkpoint = operation?.historyCheckpoint ?? review.historyCheckpoint;
    const previous = checkpoint ? readHistoryRecord(checkpoint) : null;
    const stageSelection = selectedStageCheckpoint(directory, {});
    const stageHistory = stageSelection
      ? readHistoryRecord(stageSelection)
      : null;
    const sources = preparationHistorySources(
      directory,
      previous,
      stageHistory,
      observed.run.repository.id,
      readHistoryRecord,
    );
    const history = readEffectHistory({}, scratch, checkpoint, sources);
    const base = {
      ...exportHistoryRecord(history),
      ...carryHistoryStages(previous, output, stageHistory),
      ...(previous?.stageCancellations
        ? { stageCancellations: previous.stageCancellations }
        : {}),
    };
    const historyPath = join(output, "release-history.json");
    save(historyPath, base);
    readiness.writerHistory = "retained-original-outcomes";
    persist();
    const additions = [];
    const stageOnlySource =
      operation?.family?.operation === "scoped-restore" &&
      operation.originalEffect?.phase === "stage";
    try {
      if (stageOnlySource) {
        readiness.publicationVerification =
          "source-stage-only-selected-restoration-targets-verified";
      } else {
        let archiveObserver;
        const recovery =
          phase === "archive" &&
          readdirSync(directory).includes("context.json") &&
          readJson(join(directory, "context.json")).archive?.run !== run;
        if (recovery)
          assert.ok(
            completedOperation && completions.length === 1,
            "An unresolved recovery cannot supply a qualified archive target",
          );
        if (
          phase === "archive" &&
          completedOperation &&
          completions.length &&
          (recovery || original < Number(attempt))
        ) {
          // A partial rerun relabels the successful writer. Its uploaded bytes
          // belong to the original attempt, the completion to the selected one.
          const entries = history.filter(
            (entry) =>
              entry.phase === "archive" && entry.run.id === observed.run.id,
          );
          const selected = entries.filter(
            (entry) => entry.run.run_attempt === Number(attempt),
          );
          const writers = entries.filter(
            (entry) => entry.run.run_attempt === original,
          );
          assert.equal(selected.length, 1);
          assert.equal(writers.length, 1);
          assert.equal(
            selected[0].originalAttempt,
            original === Number(attempt) ? undefined : original,
          );
          assert.deepEqual(writers[0].writerReceipt, acquired.writerReceipt);
          assert.ok(
            selected[0].archiveObservation,
            "Missing successful archive observer receipt",
          );
          archiveObserver = {
            phase: "archive-observer",
            provider: observed,
            archiveObservation: selected[0].archiveObservation,
            writerReceipt: acquired.writerReceipt,
          };
          if (recovery) {
            const writer = writers[0];
            assert.deepEqual(
              writer.noEffect,
              readJson(
                join(directory, `no-effect-archive-${run}-${original}.json`),
              ),
            );
            assert.ok(!writer.journal?.length);
            archiveObserver.recoveryWriter = {
              run: writer.run,
              jobs: writer.jobs,
            };
          }
          readiness.originalWriterAttempt = String(original);
        }
        const current = collectQualifiedTarget(directory, scratch, {
          checkpoint,
          archiveObserver,
          retainedArchiveProvider: sources.archiveRecovery?.entry.provider,
        });
        additions.push(current.record);
        readiness.signatureDueBy = current.signatureDueBy;
        readiness.publicationVerification = completedOperation
          ? "public-qualification-and-original-operation-verified"
          : "qualified-target-verified-writer-outcome-unresolved";
      }
    } catch (error) {
      readiness.targetCollection = {
        state: "incomplete",
        reason: error.message,
      };
    }
    for (const name of readdirSync(directory).filter((name) =>
      /^qualified-target-.*\.json$/u.test(name),
    ))
      additions.push(readJson(join(directory, name)));
    const refs = writeQualifiedTargetBundle(output, previous, additions);
    if (stageOnlySource)
      for (const selected of operation.targets)
        assert.ok(
          refs.some(
            (ref) =>
              ref.version === selected.version &&
              ref.manifestSha256 === selected.manifestSha256 &&
              ref.releaseId === selected.releaseId,
          ),
          "Selected restoration target is missing from signed history preparation",
        );
    writeFileSync(
      historyPath,
      JSON.stringify({ ...base, qualifiedTargetRefs: refs }, null, 2) + "\n",
      { flush: true },
    );
    const bytes = regularBytes(historyPath);
    assert.ok(
      bytes.length <= 20000000,
      "Writer history index exceeds authenticated reader capability",
    );
    readiness.sha256 = sha256(bytes);
    readiness.targetVersions = refs.map((ref) => ref.version);
    readiness.recoveryEligibility = refs.length
      ? "awaiting-owner-signature"
      : "writer-history-only-awaiting-owner-signature";
    readiness.state =
      completedOperation &&
      readiness.originalConclusion === "success" &&
      !readiness.targetCollection
        ? "prepared"
        : "prepared-with-unresolved-effects";
    persist();
    return readiness;
  } catch (error) {
    readiness.state = "preparation-incomplete";
    readiness.reason = error.message;
    persist();
    return readiness;
  }
}
if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv[2] === "stage"
) {
  assert.ok(process.argv.length === 8 || process.argv.length === 9);
  const { prepareStageHistory } = await import("./prepare-stage-history.js");
  prepareStageHistory(...process.argv.slice(3));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 6);
  const result = prepareReleaseHistory(...process.argv.slice(2));
  if (result.state !== "prepared") process.exitCode = 1;
}
