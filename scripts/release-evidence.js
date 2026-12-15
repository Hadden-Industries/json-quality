import {
  verifyReport,
  verifyLane,
  verifySecurity,
} from "./release-qualification-contract.js";
export { verifyReport, verifyLane, verifySecurity };
// SPDX-License-Identifier: AGPL-3.0-only
/** Complete provider/report closure before a privileged job may consume a bundle. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  readJson,
  regularBytes,
  releaseArtifactBytes,
  save,
  sha256,
  verifyArchive,
  verifyManifest,
  verifyRun,
  verifyNativeStageEvidence,
  lanes,
  manualControl,
  verifyDecision,
  restorationAvailability,
  repository,
  effectJournal,
  retainedRecoveries,
  releasePackages,
} from "./release-contract.js";
import {
  checkEnvironment,
  verifyArchiveCapture,
  artifactUnavailable,
  api,
  currentMain,
  download,
  effectAttempt,
  writerEffect,
  evidenceIndex,
  provider,
  readEffectHistory,
  readHistoryRecord,
  mergeStageWriterHistory,
  readHistoryTarget,
  historyTargetDescriptors,
  signedTag,
  verifyEffectHistory,
  authenticatedHistoricalSettlements,
  sealBundle,
} from "./release-provider.js";
import {
  reconcileObserved,
  verifyRecoveryRecord,
  retainRecovery,
  verifyArchiveIntent,
  verifyArchiveBuild,
  verifyInterruptedPublication,
} from "./release-recovery.js";
import { hasPairedOrigins } from "./release-identity.js";
import {
  currentWriterRun,
  verifyWriterArtifactReceipt,
} from "./writer-artifact-receipt.js";
import {
  verifyOperationDecision,
  originalAvailabilityEffect,
} from "./release-availability-contract.js";
import { restoreOriginalPromotion } from "./archived-release-evidence.js";
import {
  verifyQualifiedTarget,
  verifyArchiveObserver,
} from "./qualified-release-contract.js";
import {
  releaseCommit,
  verifyBuildEvidence,
} from "./release-promotion-evidence.js";
import { admitPendingDecisions } from "./release-decision-state.js";
import {
  observeStagePredecessor,
  selectedStageCheckpoint,
} from "./stage-predecessor.js";
import {
  verifyController,
  originalReviewController,
} from "./release-controller.js";
export { verifyController };
import {
  acquireQualificationProducer,
  producedArtifacts,
} from "./release-job-artifacts.js";
import { listEvidenceFiles, jsonBytes } from "./release-records.js";
import { verifyRegistryExecutions } from "./registry-proof.js";

function copyEvidence(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      copyEvidence(join(from, entry.name), join(to, entry.name));
      continue;
    }
    assert.ok(entry.isFile(), "Artifact includes an unexpected nested payload");
    save(join(to, entry.name), releaseArtifactBytes(join(from, entry.name)));
  }
}
export function verifyBundle(
  directory,
  manifestSha,
  interruptedArchive = null,
) {
  const bytes = regularBytes(join(directory, "release-manifest.json"));
  assert.equal(sha256(bytes), manifestSha);
  const release = verifyManifest(JSON.parse(bytes));
  if (release.promotion) verifyBuildEvidence(release, directory);
  const verified = new Map([
    ["release-manifest.json", { size: bytes.length, sha256: manifestSha }],
  ]);
  for (const { archive } of releasePackages(release)) {
    verifyArchive(
      releaseArtifactBytes(join(directory, archive.filename)),
      archive,
    );
    verified.set(archive.filename, archive);
  }
  const index = readJson(join(directory, "evidence-index.json"));
  assert.equal(index.manifestSha256, manifestSha);
  const names = new Set();
  let advancedContext = false;
  for (const entry of index.files) {
    assert.ok(!names.has(entry.name));
    names.add(entry.name);
    const full = resolve(directory, entry.name),
      rel = relative(directory, full);
    assert.ok(rel && !rel.startsWith("..") && !rel.includes(":"));
    let actual = verified.get(entry.name);
    if (!actual) {
      const contents = releaseArtifactBytes(full);
      actual = { size: contents.length, sha256: sha256(contents) };
    }
    if (
      interruptedArchive &&
      hasPairedOrigins(release) &&
      entry.name === "context.json" &&
      actual.sha256 !== entry.sha256
    ) {
      // The writer records publication in context before its final seal. The
      // admission retains the exact prior context, and the journal must prove
      // the sole permissible transition before we accept the updated file.
      const before = jsonBytes(
        readJson(join(directory, "writer-admission.json")).context,
      );
      actual = { size: before.length, sha256: sha256(before) };
      advancedContext = true;
    }
    assert.equal(
      actual.size,
      entry.size,
      `Indexed size differs: ${entry.name}`,
    );
    assert.equal(
      actual.sha256,
      entry.sha256,
      `Indexed SHA256 differs: ${entry.name}`,
    );
  }
  const observed = new Map(
    listEvidenceFiles(directory).map(({ name, path }) => [name, path]),
  );
  observed.delete("evidence-index.json");
  const extra = [...observed.keys()].filter((name) => !names.has(name));
  if (interruptedArchive) {
    assert.equal(interruptedArchive.phase, "archive");
    assert.equal(interruptedArchive.disposition, "complete-read-only");
    const journal = effectJournal("archive", interruptedArchive);
    const records = verifyRecoveryRecord(
      interruptedArchive,
      release,
      manifestSha,
      regularBytes(join(directory, journal)),
    );
    const intent = verifyArchiveIntent(
      directory,
      interruptedArchive,
      manifestSha,
    );
    const allowed = new Set([
      "LICENSE",
      "THIRD-PARTY-NOTICES.md",
      journal,
      "archive-assets-intent.json",
      "release-acceptance.json",
      "source.tar.gz",
      "build-attestation.jsonl",
      "build-attestation-verification.json",
    ]);
    const verification = `archive-verification-${interruptedArchive.run}-${interruptedArchive.attempt}.json`;
    if (
      hasPairedOrigins(release) &&
      (advancedContext || observed.has(verification))
    ) {
      assert.ok(
        names.has("writer-admission.json") && names.has("context.json"),
        "Missing original archive admission",
      );
      verifyInterruptedPublication(
        directory,
        release,
        records,
        intent,
        verification,
      );
      allowed.add(verification);
      allowed.add("archive-outcome.json");
      allowed.add("completion.json");
    }
    assert.ok(
      extra.every((name) => allowed.has(name)),
      "Unexpected interrupted archive output",
    );
    for (const name of extra) releaseArtifactBytes(observed.get(name));
  } else assert.equal(extra.length, 0, "Unindexed evidence payload");
  assert.ok([...names].every((name) => observed.has(name)));
  return release;
}
/** A forward fix may finish readback only; original publication decisions stay immutable. */
export function controllerReviewFor(decision, env, phase, recovery, release) {
  if (phase === "promote" && env.OPERATION_JSON) {
    return verifyOperationDecision(
      Buffer.from(env.OPERATION_JSON),
      env.OPERATION_SHA,
      release,
      env,
    );
  }
  if (phase !== "archive" || !recovery?.archive?.record.controllerReview)
    return decision;
  const { record, observed } = recovery.archive;
  assert.equal(record.disposition, "complete-read-only");
  assert.ok(observed.immutableRelease && observed.assets.length);
  const review = record.controllerReview;
  assert.equal(review.owner, "maksymshostak");
  assert.equal(review.originalReviewSha256, env.REVIEW_SHA);
  assert.equal(review.manifestSha256, env.MANIFEST_SHA);
  return review;
}
const archiveRoles = new Set([
  "archive",
  "archive-recovery-writer",
  "archive-observer",
]);

/** Reopen only the selected archive execution from an already verified target.
 * A response contradicting the selected identity is never an availability miss. */
export function readPromotedArchiveProvider(
  phase,
  origin,
  readTarget,
  observe = provider,
) {
  assert.ok(archiveRoles.has(phase));
  let selected;
  try {
    selected = observe(origin.run, origin.attempt);
  } catch (error) {
    if (!artifactUnavailable(error)) throw error;
    const matches = readTarget().providers.flatMap((entry) => {
      const source =
        phase === "archive-recovery-writer" &&
        entry.phase === "archive-observer"
          ? entry.recoveryWriter
          : entry.phase === phase
            ? entry.provider
            : null;
      return source &&
        String(source.run.id) === origin.run &&
        String(source.run.run_attempt) === origin.attempt
        ? [source]
        : [];
    });
    assert.equal(
      matches.length,
      1,
      "Missing or ambiguous signed archive execution",
    );
    [selected] = matches;
  }
  assert.equal(String(selected.run.id), origin.run);
  assert.equal(String(selected.run.run_attempt), origin.attempt);
  if (origin.controller !== undefined)
    assert.equal(selected.run.head_sha, origin.controller);
  return selected;
}

/** Keep the publication origin on the original writer, even after an
 * observer-only rerun. A signed target selects the exact later observation. */
export function verifyPromotionArchive({
  origin,
  matrix,
  readProvider,
  readTarget,
  directory,
  recovery,
}) {
  const original = readProvider("archive", origin);
  if (original.run.conclusion === "success")
    return verifyRun(original, "archive", origin.controller, matrix);
  assert.ok(
    readTarget,
    "A failed archive requires a signed successful observation",
  );
  const target = readTarget();
  assert.deepEqual(target.context.archive, origin);
  const matches = target.providers.filter(
    (entry) => entry.phase === "archive-observer",
  );
  const [observer] = matches;
  const journal = sha256(
    regularBytes(join(directory, effectJournal("archive", origin))),
  );
  if (target.archiveSettlement) {
    // The verified signed target binds this exact original native settlement.
    // It may have been confirmed by another run's read-only recovery writer.
    const { record } = target.archiveSettlement;
    if (recovery)
      assert.deepEqual(
        recovery.record,
        record,
        "Archive recovery decision changed",
      );
    assert.equal(record.run, origin.run);
    assert.equal(record.attempt, origin.attempt);
    assert.equal(record.disposition, "complete-read-only");
    assert.equal(
      record.journalSha256,
      journal,
      "Archive journal differs from signed settlement",
    );
    assert.equal(original.run.id, Number(origin.run));
    assert.equal(original.run.run_attempt, Number(origin.attempt));
    verifyRun(original, "archive", origin.controller, matrix, {
      reconciled: true,
    });
    assert.ok(
      observer?.recoveryWriter,
      "Signed recovery lacks a successful archive observer",
    );
  } else
    assert.ok(!observer?.recoveryWriter, "Missing signed archive settlement");
  assert.equal(
    matches.length,
    1,
    "Missing signed observer rerun for failed archive attempt",
  );
  const writer = observer.recoveryWriter
    ? {
        run: String(observer.recoveryWriter.run.id),
        attempt: String(observer.recoveryWriter.run.run_attempt),
        controller: observer.recoveryWriter.run.head_sha,
      }
    : origin;
  const producing = observer.recoveryWriter
    ? readProvider("archive-recovery-writer", writer)
    : original;
  const sameAttempt =
    observer.provider.run.run_attempt === producing.run.run_attempt;
  const provider = sameAttempt
    ? producing
    : readProvider("archive-observer", {
        run: writer.run,
        attempt: String(observer.provider.run.run_attempt),
      });
  const subject = verifyArchiveObserver(
    sameAttempt ? observer.recoveryWriter : producing,
    { ...observer, provider },
    writer,
    matrix,
    origin,
  );
  assert.equal(
    journal,
    subject.journalSha256,
    "Archive journal differs from the signed observation",
  );
  return original;
}

/** Qualification is read again by the final writer, outside the still-running predecessor. */
export function refreshAdmission(
  directory,
  phase,
  env = process.env,
  { historyRoot, checkHistory = true, environmentName, archiveRecovery } = {},
) {
  manualControl(env, phase);
  currentMain(env);
  const release = verifyBundle(directory, env.MANIFEST_SHA);
  const originalEffect =
    phase === "promote" && env.OPERATION_JSON
      ? originalAvailabilityEffect(JSON.parse(env.OPERATION_JSON))
      : null;
  const stagedRestore = originalEffect?.phase === "stage";
  const recoveryRoot = join(historyRoot, "recovery-readback");
  mkdirSync(recoveryRoot, { recursive: true });
  let context = readJson(join(directory, "context.json"));
  const stageSelection = selectedStageCheckpoint(directory, env);
  const stageHistory = stageSelection
    ? readHistoryRecord(stageSelection)
    : null;
  if (stageHistory)
    assert.ok(
      stageHistory.stagePredecessors?.some(
        (ref) =>
          ref.manifestSha256 === env.MANIFEST_SHA &&
          ref.reviewSha256 === env.REVIEW_SHA &&
          [context.nativeStage, context.stage].some(
            (origin) =>
              origin?.run === ref.run && origin.attempt === ref.attempt,
          ),
      ),
      "Stage checkpoint must retain an original predecessor for the current release",
    );
  let retained, retainedHistory;
  const readTarget = () => {
    if (!retained) {
      const operation = verifyOperationDecision(
        Buffer.from(env.OPERATION_JSON),
        env.OPERATION_SHA,
        release,
        env,
      );
      const live = api(`releases/tags/v${release.version}`);
      assert.equal(live.id, operation.sourceReleaseId);
      assert.equal(live.immutable, true);
      const expected = {
        version: release.version,
        manifestSha256: env.MANIFEST_SHA,
        releaseId: live.id,
      };
      retainedHistory = readHistoryRecord(operation.historyCheckpoint);
      assert.ok(retainedHistory.schemaVersion >= 2);
      retained = verifyQualifiedTarget(
        readHistoryTarget(retainedHistory, expected),
        expected,
      );
    }
    return retained;
  };
  const readProvider = (providerPhase, origin) => {
    if (
      phase === "promote" &&
      env.OPERATION_JSON &&
      archiveRoles.has(providerPhase)
    )
      return readPromotedArchiveProvider(providerPhase, origin, readTarget);
    try {
      if (providerPhase === "stage" && stageHistory)
        return observeStagePredecessor(
          {
            run: origin.run,
            attempt: origin.attempt,
            controller: origin.controller,
            manifestSha256: env.MANIFEST_SHA,
            reviewSha256: env.REVIEW_SHA,
          },
          stageHistory,
        );
      return provider(origin.run, origin.attempt);
    } catch (error) {
      if (
        archiveRecovery &&
        phase === "archive" &&
        !providerPhase &&
        artifactUnavailable(error) &&
        String(origin.run) === archiveRecovery.entry.run &&
        String(origin.attempt) === archiveRecovery.entry.attempt
      )
        return archiveRecovery.entry.provider;
      if (
        phase !== "promote" ||
        !env.OPERATION_JSON ||
        !artifactUnavailable(error)
      )
        throw error;
      const providers = readTarget().providers;
      const matching = providers.filter(
        (value) =>
          (!providerPhase || value.phase === providerPhase) &&
          String(value.provider.run.id) === origin.run &&
          String(value.provider.run.run_attempt) === origin.attempt,
      );
      if (
        !matching.length &&
        !providerPhase &&
        originalEffect?.phase === "promote" &&
        origin.run === originalEffect.run &&
        origin.attempt === originalEffect.attempt
      ) {
        const entries = retainedHistory.entries.filter(
          (entry) =>
            entry.phase === "promote" &&
            entry.service === originalEffect.service &&
            entry.run === origin.run &&
            entry.attempt === origin.attempt &&
            sha256(Buffer.from(entry.journal, "base64")) ===
              originalEffect.journalSha256,
        );
        assert.equal(
          entries.length,
          1,
          "Signed history lacks exact original promotion provider",
        );
        const native = entries[0].provider;
        assert.equal(native.run.id, Number(origin.run));
        assert.equal(native.run.run_attempt, Number(origin.attempt));
        assert.equal(native.jobs.total_count, native.jobs.jobs.length);
        const jobs = native.jobs.jobs.filter(
          (job) => job.name === originalEffect.service,
        );
        assert.equal(jobs.length, 1);
        assert.equal(jobs[0].status, "completed");
        assert.ok(
          ["success", "failure", "cancelled", "timed_out"].includes(
            jobs[0].conclusion,
          ),
        );
        return native;
      }
      assert.equal(
        matching.length,
        1,
        "Signed target checkpoint lacks an original provider inventory",
      );
      return matching[0].provider;
    }
  };
  const recovery = reconcileObserved(directory, recoveryRoot, env, {
    provider: (run, attempt) => readProvider(null, { run, attempt }),
  });
  context = readJson(join(directory, "context.json"));
  if (recovery) {
    writeFileSync(
      join(directory, "recovery-observations.json"),
      JSON.stringify(recovery.entries, null, 2) + "\n",
      { flush: true },
    );
    sealBundle(directory, env.MANIFEST_SHA);
  }
  assert.ok(
    !recovery?.entries.some(
      ({ record }) =>
        record.phase === "stage" &&
        record.disposition === "abandon-family" &&
        record.version === release.version,
    ),
    "An abandoned package version cannot advance; select and qualify a new version",
  );
  const qualified = readProvider("qualification", context.qualification);
  verifyRun(
    qualified,
    "qualification",
    releaseCommit(release),
    release.matrix,
    { reusedQualification: !!release.promotion },
  );
  retainProvider(directory, "qualification", qualified);
  const reviewBytes = regularBytes(join(directory, "release-review.json"));
  const originalController =
    release.schemaVersion >= 7
      ? originalReviewController(directory, phase, context, env)
      : undefined;
  const decision = verifyDecision(
    reviewBytes,
    env.REVIEW_SHA,
    release,
    env.MANIFEST_SHA,
    "review",
    {
      qualification: context.qualification,
      controller: originalController,
      observed: qualified,
    },
  );
  let currentReview = decision;
  if (
    phase === "stage" &&
    env.STAGE_PHASE === "core" &&
    env.CONTINUATION_REVIEW_JSON
  ) {
    const bytes = Buffer.from(env.CONTINUATION_REVIEW_JSON);
    currentReview = verifyDecision(
      bytes,
      env.CONTINUATION_REVIEW_SHA,
      release,
      env.MANIFEST_SHA,
      "review",
    );
    assert.equal(currentReview.continuesReviewSha256, env.REVIEW_SHA);
    assert.equal(
      currentReview.npmTag ?? "pilot",
      decision.npmTag ?? "pilot",
      "A continuation cannot change the already staged channel",
    );
    const path = join(directory, "continuation-review.json");
    if (existsSync(path))
      assert.equal(sha256(regularBytes(path)), env.CONTINUATION_REVIEW_SHA);
    else save(path, bytes);
    context.continuationReviewSha256 = env.CONTINUATION_REVIEW_SHA;
    writeFileSync(
      join(directory, "context.json"),
      Buffer.from(JSON.stringify(context, null, 2) + "\n"),
      { flush: true },
    );
  } else if (context.continuationReviewSha256) {
    currentReview = verifyDecision(
      regularBytes(join(directory, "continuation-review.json")),
      context.continuationReviewSha256,
      release,
      env.MANIFEST_SHA,
      "review",
    );
    assert.equal(currentReview.continuesReviewSha256, env.REVIEW_SHA);
  }
  const control = controllerReviewFor(
    currentReview,
    env,
    phase,
    recovery,
    release,
  );
  // A separately approved forward fix never replaces the controller of the original request.
  if (control !== decision && release.schemaVersion >= 7)
    verifyController(release, decision, { GITHUB_SHA: originalController });
  verifyController(release, control, env);
  if (phase === "promote" && env.RESTORE_VERSION)
    admitRestoration(directory, release, env);
  assert.equal(
    signedTag(release).reference.object.sha,
    readJson(join(directory, "signed-tag.json")).reference.object.sha,
    "Release tag object changed after original admission",
  );
  if (release.schemaVersion >= 5) {
    assert.equal(context.nativeStage, undefined);
    assert.equal(context.continuationReviewSha256, undefined);
    if (phase === "stage") assert.equal(env.STAGE_PHASE, "package");
    else if (!stagedRestore) assert.equal(context.stage.phase, "package");
  }
  if (phase !== "stage" && !stagedRestore) {
    if (context.nativeStage) {
      const native = readProvider("stage", context.nativeStage);
      verifyRun(
        native,
        "stage",
        context.nativeStage.controller,
        release.matrix,
        { stagePhase: "natives" },
      );
      retainProvider(directory, "stage", native);
      verifyNativeStageEvidence(
        release,
        context.nativeStage,
        env.MANIFEST_SHA,
        (name) => regularBytes(join(directory, name)),
      );
    }
    const staged = readProvider("stage", context.stage);
    // The staging control source can be a separately reviewed controller.
    verifyRun(staged, "stage", context.stage.controller, release.matrix, {
      reconciled:
        !!recovery?.stage &&
        String(recovery.stage.record.run) === context.stage.run &&
        String(recovery.stage.record.attempt) === context.stage.attempt,
      stagePhase: context.stage.phase,
    });
    retainProvider(directory, "stage", staged);
    const stage = readJson(join(directory, "stage-outcome.json"));
    assert.equal(stage.manifestSha256, env.MANIFEST_SHA);
    assert.equal(stage.subject.source, release.source.commit);
    assert.equal(stage.subject.integrity, release.archive.integrity);
    assert.ok(stage.result.stageId);
    verifyStageFamily(stage.result.stages, release);
    assert.equal(stage.result.stageId, stage.result.stages.at(-1).stageId);
    assert.deepEqual(stage.origin, context.stage);
    if (stage.schemaVersion === 2) {
      assert.deepEqual(stage.origins, context.packageOrigins);
      assert.deepEqual(
        Object.keys(stage.origins).sort(),
        releasePackages(release)
          .map((subject) => subject.package)
          .sort(),
      );
      for (const subject of releasePackages(release)) {
        const origin = stage.origins[subject.package];
        assert.equal(origin.integrity, subject.archive.integrity);
        assert.equal(origin.package, subject.package);
        const expected = subject.platform ? context.nativeStage : context.stage;
        for (const key of ["run", "attempt", "controller"])
          assert.equal(origin[key], expected[key]);
      }
    }
    assert.equal(
      stage.journalSha256,
      sha256(
        regularBytes(join(directory, effectJournal("stage", context.stage))),
      ),
    );
    if (phase !== "registry") {
      const registry = readProvider("registry", context.registry);
      verifyRun(
        registry,
        "registry",
        context.registry.controller,
        release.matrix,
      );
      if (release.schemaVersion >= 7)
        verifyRegistryExecutions(context, registry);
      retainProvider(directory, "registry", registry);
    }
  }
  if (phase === "promote" && !stagedRestore)
    verifyPromotionArchive({
      origin: context.archive,
      matrix: release.matrix,
      readProvider,
      readTarget: env.OPERATION_JSON ? readTarget : undefined,
      directory,
      recovery: recovery?.archive,
    });
  const names = {
    stage: "npm-publication",
    archive: "github-archival",
    promote: "npm-promotion",
  };
  if (names[phase]) checkEnvironment(environmentName ?? names[phase]);
  let history = [];
  if (checkHistory) {
    assert.ok(historyRoot);
    const checkpoint =
      phase === "promote" && env.OPERATION_JSON
        ? (JSON.parse(env.OPERATION_JSON).historyCheckpoint ??
          currentReview.historyCheckpoint)
        : currentReview.historyCheckpoint;
    assert.ok(
      checkpoint,
      "A complete signed writer-history checkpoint, including an empty first-use baseline, is required before release effects",
    );
    const completeCheckpoint =
      release.schemaVersion >= 3 || env.OPERATION_JSON || stageHistory
        ? readHistoryRecord(checkpoint)
        : null;
    const originalHistory = readEffectHistory(
      env,
      historyRoot,
      checkpoint,
      writerHistorySources(
        completeCheckpoint,
        stageHistory,
        archiveRecovery?.history,
      ),
      release,
    );
    const persistentRecovery = {
      entries: [
        ...(recovery?.entries ?? []),
        ...authenticatedHistoricalSettlements(originalHistory),
      ],
    };
    const superseded = completeCheckpoint
      ? admitPendingDecisions(
          originalHistory,
          release,
          completeCheckpoint.qualifiedTargets ?? [],
          persistentRecovery,
          {
            review: currentReview,
            settledStages: (
              completeCheckpoint.qualifiedTargetRefs ?? []
            ).flatMap((ref) => ref.settledStages ?? []),
            reviewSha256: context.continuationReviewSha256 ?? env.REVIEW_SHA,
            resolveTarget: (version, manifestSha256) => {
              const ref = historyTargetDescriptors(completeCheckpoint).find(
                (target) =>
                  target.version === version &&
                  target.manifestSha256 === manifestSha256,
              );
              return ref ? readHistoryTarget(completeCheckpoint, ref) : null;
            },
          },
        )
      : new Set();
    history = verifyEffectHistory(
      originalHistory,
      { run: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT },
      release,
      recovery,
    );
    if (phase === "stage")
      assert.ok(
        !history.some(
          (entry) =>
            (entry.intent.operation === "stage" ||
              entry.intent.operation.startsWith("stage:")) &&
            !(
              env.STAGE_PHASE === "core" &&
              release.platformArchives.some(
                (subject) => subject.package === entry.intent.package,
              ) &&
              entry.intent.run === context.nativeStage?.run &&
              entry.intent.attempt === context.nativeStage?.attempt
            ) &&
            !superseded.has(`${entry.intent.run}/${entry.intent.attempt}`),
        ),
        "Version was staged already; use continuation, never re-stage",
      );
  }
  currentMain(env);
  if (stageSelection) {
    const path = join(directory, "stage-recovery-checkpoint.json");
    if (existsSync(path))
      writeFileSync(path, JSON.stringify(stageSelection) + "\n", {
        flush: true,
      });
    else save(path, stageSelection);
  }
  sealBundle(directory, env.MANIFEST_SHA);
  return { release, context, history, recovery };
}
function retainProvider(directory, phase, observed) {
  const path = join(
    directory,
    phase === "qualification"
      ? "qualification-provider.json"
      : `${phase}-provider-${observed.run.id}-${observed.run.run_attempt}.json`,
  );
  if (!existsSync(path)) save(path, observed);
  else {
    const original = readJson(path);
    for (const key of [
      "id",
      "run_attempt",
      "head_sha",
      "path",
      "status",
      "conclusion",
    ])
      assert.deepEqual(
        original.run[key],
        observed.run[key],
        "Original provider identity changed",
      );
    assert.deepEqual(
      original.jobs.jobs
        .map((job) => [job.name, job.status, job.conclusion])
        .sort(),
      observed.jobs.jobs
        .map((job) => [job.name, job.status, job.conclusion])
        .sort(),
    );
  }
}
/** Require exactly one stage per npm subject of the admitted manifest. */
export function verifyStageFamily(stages, release) {
  assert.equal(
    stages?.length,
    releasePackages(release).length,
    "Incomplete staged package family",
  );
  for (const [index, subject] of releasePackages(release).entries()) {
    const actual = stages[index];
    assert.equal(actual.package, subject.package);
    assert.equal(actual.version, subject.version);
    assert.equal(actual.integrity, subject.archive.integrity);
    // eslint-disable-next-line no-control-regex -- Reject provider identifier controls.
    assert.match(actual.stageId, /^[^\x00-\x1f]{1,256}$/u);
  }
  assert.equal(
    new Set(stages.map((entry) => entry.stageId)).size,
    stages.length,
  );
}
/** A post-publication owner decision cannot be attached to an immutable release. */
export function admitRestoration(directory, release, env) {
  assert.ok(
    env.RESTORATION_JSON,
    "Exact owner restoration decision is required",
  );
  const bytes = Buffer.from(env.RESTORATION_JSON);
  const decision = verifyDecision(
    bytes,
    env.RESTORATION_SHA,
    release,
    env.MANIFEST_SHA,
    "restoration",
  );
  assert.equal(decision.targetVersion, env.RESTORE_VERSION);
  restorationAvailability(
    decision,
    env.EXPECTED_LABELS ? JSON.parse(env.EXPECTED_LABELS) : undefined,
  );
  const path = join(directory, "release-restoration.json");
  if (existsSync(path)) assert.equal(sha256(regularBytes(path)), sha256(bytes));
  else save(path, bytes);
  sealBundle(directory, env.MANIFEST_SHA);
  return decision;
}
function retainRecoveryOperation(directory, originalDirectory, record) {
  if (record.phase === "promote" && record.operationId) {
    const operation = regularBytes(
      join(originalDirectory, "availability-operation.json"),
    );
    assert.equal(sha256(operation), record.operationId);
    const retained = join(directory, "recovery-operations", record.operationId);
    mkdirSync(retained, { recursive: true });
    for (const file of [
      "availability-operation.json",
      "writer-admission.json",
      "npm-continuation.json",
      "github-continuation.json",
      "promotion-security-admit.json",
      ...readdirSync(originalDirectory).filter((name) =>
        /^qualified-target-.*\.json$/u.test(name),
      ),
    ]) {
      if (!existsSync(join(originalDirectory, file))) continue;
      const bytes = regularBytes(join(originalDirectory, file)),
        path = join(retained, file);
      if (existsSync(path)) assert.deepEqual(regularBytes(path), bytes);
      else save(path, bytes);
    }
  }
}
/** Keep the reviewed baseline and any supplemental stage history. A newer
 * archive checkpoint must agree with each earlier record it also contains. */
function mergedWriterEntries(review, stage, archive) {
  const prior = stage ? mergeStageWriterHistory(review, stage) : review.entries;
  if (!archive) return prior;
  const merged = mergeStageWriterHistory(review, archive);
  if (!stage) return merged;
  const current = mergeStageWriterHistory(stage, archive);
  return [
    ...new Map(
      [...merged, ...current].map((entry) => [
        effectJournal(entry.phase, entry),
        entry,
      ]),
    ).values(),
  ];
}

const buildVerification = "build-attestation-verification.json";

/** Admission and later history preparation must use the same authenticated union. */
function writerHistorySources(review, stage, archive) {
  if (!review) return {};
  const closures = [archive, stage, review].flatMap(
    (record) => record?.writerRunClosures ?? [],
  );
  return {
    checkpoint: () => mergedWriterEntries(review, stage, archive),
    writerRunClosures: [
      ...new Map(
        closures.map((entry) => [`${entry.phase}/${entry.run.id}`, entry]),
      ).values(),
    ],
  };
}

/** Reopen the exact signed checkpoint that supplied an expired archive effect.
 * The earlier release review cannot contain the subsequent archive writer. */
export function preparationHistorySources(
  directory,
  review,
  stage,
  repositoryId,
  readHistory = readHistoryRecord,
) {
  const records = retainedRecoveries(directory).filter(
    (row) =>
      row.phase === "archive" &&
      row.disposition === "complete-read-only" &&
      row.historyCheckpoint,
  );
  if (!records.length) return writerHistorySources(review, stage);
  assert.ok(review, "Archive recovery requires the original review checkpoint");
  const { archive } = readJson(join(directory, "context.json"));
  const selected = records.filter(
    (row) =>
      String(row.run) === archive?.run &&
      String(row.attempt) === archive?.attempt,
  );
  assert.equal(
    selected.length,
    1,
    "Missing or ambiguous retained archive recovery",
  );
  const [record] = selected;
  const manifest = regularBytes(join(directory, "release-manifest.json"));
  const release = verifyManifest(JSON.parse(manifest));
  assert.ok(hasPairedOrigins(release));
  const history = readHistory(record.historyCheckpoint);
  const entry = originalArchiveWriter(history, record, repositoryId);
  assert.equal(entry.controller, archive.controller);
  const journal = regularBytes(
    join(directory, effectJournal("archive", record)),
  );
  const requests = verifyRecoveryRecord(
    record,
    release,
    sha256(manifest),
    journal,
  );
  assert.equal(requests[0].controller, archive.controller);
  assert.equal(
    journal.toString("base64"),
    entry.journal,
    "Original archive journal differs",
  );
  const intent = verifyArchiveIntent(directory, record, record.manifestSha256);
  for (const name of archiveInputNames(entry)) {
    const bytes = regularBytes(join(directory, name));
    assert.ok(
      bytes.toString("base64") === entry.operationEvidence?.[name],
      "Signed archive recovery bytes differ: " + name,
    );
    if (name === buildVerification)
      verifyArchiveBuild(JSON.parse(bytes), release, archive.controller);
  }
  verifySignedPublication(directory, entry, release, requests, intent);
  return {
    ...writerHistorySources(review, stage, history),
    archiveRecovery: { entry, history },
  };
}

const publicationName = ({ run, attempt }) =>
  `archive-verification-${run}-${attempt}.json`;

function archiveInputNames(entry) {
  const names = ["archive-assets-intent.json", buildVerification];
  if (entry.archiveVerificationSha256 !== null)
    names.push(publicationName(entry));
  return names;
}

function verifySignedPublication(directory, entry, release, records, intent) {
  const name = publicationName(entry);
  if (entry.archiveVerificationSha256 === null) {
    assert.ok(
      !existsSync(join(directory, name)),
      "Unexpected original archive verification",
    );
    return;
  }
  verifyInterruptedPublication(
    directory,
    release,
    records,
    intent,
    name,
    entry.archiveAdmission,
  );
}

/** Reconstruct only the owner-selected archive inputs. Require the exact
 * original upload and producing job even when native storage has expired. */
function originalArchiveWriter(history, record, repositoryId) {
  const rows = history.entries.filter(
    (row) => row.phase === "archive" && row.run === String(record.run),
  );
  const selected = rows.filter((row) => row.attempt === String(record.attempt));
  assert.equal(
    selected.length,
    1,
    "Missing or duplicate signed archive writer",
  );
  const [entry] = selected;
  assert.ok(!entry.noEffect && !entry.service);
  const { run } = entry.provider;
  assert.equal(String(run.id), entry.run);
  assert.equal(String(run.run_attempt), entry.attempt);
  assert.equal(run.head_sha, entry.controller);
  assert.equal(run.repository.id, Number(repositoryId));
  assert.equal(run.head_repository.id, run.repository.id);
  assert.equal(run.head_repository.full_name, repository);
  assert.ok(currentWriterRun("archive", run));
  const writer = writerEffect({ ...entry.provider, phase: "archive" });
  assert.equal(
    writer?.job.id,
    entry.writerReceipt?.jobId,
    "Signed archive job differs",
  );
  const attempts = new Map(
    rows.map((row) => [Number(row.attempt), row.provider]),
  );
  assert.equal(
    effectAttempt(
      entry.provider,
      "archive",
      () => assert.fail("Missing earlier archive attempt"),
      attempts,
    ),
    run.run_attempt,
    "Signed archive writer is a retained execution",
  );
  const receipt = verifyWriterArtifactReceipt(
    entry.writerReceipt.receipt,
    run,
    writer.job,
    `effect-archive-${entry.attempt}`,
  );
  assert.equal(
    receipt.digest,
    "sha256:" + record.artifactSha256,
    "Signed archive upload differs",
  );
  verifyArchiveCapture({ ...entry, run });
  for (const name of Object.keys(entry.operationEvidence))
    if (name.startsWith("archive-verification-"))
      assert.equal(
        name,
        publicationName(entry),
        "Unexpected signed archive verification",
      );
  return entry;
}

/** Restore only the signed input bytes, with no synthesized writer output. */
function restoreArchiveInputs(directory, history, record, env) {
  const entry = originalArchiveWriter(
    history,
    record,
    env.GITHUB_REPOSITORY_ID,
  );
  mkdirSync(directory);
  for (const [name, encoded] of [
    [effectJournal("archive", record), entry.journal],
    ...archiveInputNames(entry).map((file) => [
      file,
      entry.operationEvidence?.[file],
    ]),
  ]) {
    assert.ok(
      typeof encoded === "string" && encoded.length,
      "Missing signed archive evidence: " + name,
    );
    const bytes = Buffer.from(encoded, "base64");
    assert.equal(
      bytes.toString("base64"),
      encoded,
      "Invalid signed archive evidence encoding",
    );
    save(join(directory, name), bytes);
  }
  return entry;
}

/** Keep the exact original bytes, including their serialization. Early flat
 * archives can be read without inventing evidence they never issued. */
function retainArchiveBuild(directory, source, release, records) {
  const original = join(source, buildVerification);
  if (!hasPairedOrigins(release) && !existsSync(original)) return;
  assert.ok(existsSync(original), "Missing original build verification");
  const bytes = regularBytes(original);
  const controller = records[0].controller;
  for (const record of records)
    if (record.state === "intent")
      assert.equal(record.controller, controller, "Mixed archive controllers");
  verifyArchiveBuild(JSON.parse(bytes), release, controller);
  if (directory === source) return;
  const destination = join(directory, buildVerification);
  if (existsSync(destination))
    assert.ok(
      regularBytes(destination).equals(bytes),
      "Conflicting original build verification",
    );
  else save(destination, bytes);
}

/** Import the selected original journal and its required recovery inputs. */
export function acquireRecoveryJournal(
  directory,
  scratch,
  env,
  acquire = download,
  readHistory = readHistoryRecord,
) {
  if (!env.RECOVERY_JSON) return;
  const record = JSON.parse(env.RECOVERY_JSON);
  const name = effectJournal(record.phase, record);
  const retirement =
    env.OPERATION_JSON &&
    JSON.parse(env.OPERATION_JSON).family?.operation === "retire-pilot"
      ? verifyOperationDecision(
          Buffer.from(env.OPERATION_JSON),
          env.OPERATION_SHA,
          verifyBundle(directory, env.MANIFEST_SHA),
          env,
        )
      : null;
  if (retirement) {
    const effect = originalAvailabilityEffect(retirement);
    assert.ok(
      effect,
      "Retirement recovery requires an explicit original effect",
    );
    for (const key of [
      "phase",
      "service",
      "run",
      "attempt",
      "journalSha256",
      "manifestSha256",
      "operationId",
    ])
      assert.deepEqual(
        record[key],
        effect[key],
        "Recovery differs from the reviewed original effect",
      );
  }
  const operationPath = join(directory, "availability-operation.json");
  const completeCustody =
    !retirement ||
    (existsSync(operationPath) &&
      sha256(regularBytes(operationPath)) === record.operationId);
  if (existsSync(join(directory, name)) && completeCustody) {
    const release = verifyBundle(directory, env.MANIFEST_SHA);
    const records = verifyRecoveryRecord(
      record,
      release,
      record.manifestSha256,
      regularBytes(join(directory, name)),
    );
    verifyRetirementOriginal(retirement, directory, release, env);
    retainRecoveryOperation(directory, directory, record);
    if (record.phase === "archive") {
      verifyArchiveIntent(directory, record, env.MANIFEST_SHA);
      retainArchiveBuild(directory, directory, release, records);
    }
    sealBundle(directory, env.MANIFEST_SHA);
    return;
  }
  const acquisition = join(scratch, "recovery-acquisition");
  mkdirSync(acquisition, { recursive: true });
  let original,
    archiveRecovery,
    fromHistory = false;
  try {
    original = acquire(
      record.run,
      record.attempt,
      `effect-${record.phase}${record.service ? `-${record.service}` : ""}-${record.attempt}`,
      acquisition,
    );
  } catch (error) {
    if (!artifactUnavailable(error)) throw error;
    if (retirement) {
      const effect = originalAvailabilityEffect(retirement);
      const retained = join(acquisition, "retained-promotion");
      mkdirSync(retained);
      restoreOriginalPromotion(
        retained,
        readHistory(retirement.historyCheckpoint),
        effect,
      );
      original = { directory: retained };
    } else if (
      record.phase === "archive" &&
      record.disposition === "complete-read-only" &&
      record.historyCheckpoint &&
      env.GITHUB_WORKFLOW_REF ===
        `${repository}/.github/workflows/github-release.yml@refs/heads/main`
    ) {
      assert.equal(record.manifestSha256, env.MANIFEST_SHA);
      const retained = join(acquisition, "retained-archive");
      const history = readHistory(record.historyCheckpoint);
      const entry = restoreArchiveInputs(retained, history, record, env);
      archiveRecovery = { history, entry };
      original = {
        directory: retained,
        identity: entry.writerReceipt.receipt,
        writerReceipt: entry.writerReceipt,
      };
    } else throw error;
    fromHistory = true;
  }
  assert.match(record.manifestSha256, /^[a-f0-9]{64}$/u);
  if (record.phase === "archive") {
    assert.match(record.artifactSha256, /^[a-f0-9]{64}$/u);
    assert.equal(
      original.identity.digest,
      `sha256:${record.artifactSha256}`,
      "Recovery artifact differs from owner-selected native transport",
    );
  }
  const current = verifyBundle(directory, env.MANIFEST_SHA);
  const release = fromHistory
    ? current
    : verifyBundle(
        original.directory,
        record.manifestSha256,
        record.phase === "archive" ? record : null,
      );
  if (record.manifestSha256 !== env.MANIFEST_SHA) {
    assert.equal(record.phase, "stage");
    assert.ok(["abandon-family", "supersede"].includes(record.disposition));
    assert.notEqual(
      release.version,
      current.version,
      "An abandoned version cannot be staged again",
    );
  } else assert.deepEqual(release, current);
  const journal = regularBytes(join(original.directory, name));
  const records = verifyRecoveryRecord(
    record,
    release,
    record.manifestSha256,
    journal,
  );
  if (archiveRecovery)
    assert.ok(
      hasPairedOrigins(release),
      "Archive history recovery requires a current release",
    );
  verifyRetirementOriginal(retirement, original.directory, release, env);
  retainRecoveryOperation(directory, original.directory, record);
  if (record.phase === "archive") {
    if (hasPairedOrigins(release)) {
      const receipt = original.writerReceipt?.receipt;
      assert.equal(
        receipt?.job,
        "archive",
        "Missing original archive writer receipt",
      );
      assert.equal(receipt.id, original.identity.id);
      assert.equal(receipt.digest, original.identity.digest);
      assert.equal(receipt.run, Number(record.run));
      assert.equal(receipt.attempt, Number(record.attempt));
      assert.equal(receipt.controller, records[0].controller);
      assert.equal(receipt.repositoryId, Number(env.GITHUB_REPOSITORY_ID));
      assert.equal(receipt.headRepositoryId, receipt.repositoryId);
    }
    const intent = verifyArchiveIntent(
      original.directory,
      record,
      env.MANIFEST_SHA,
    );
    if (archiveRecovery)
      verifySignedPublication(
        original.directory,
        archiveRecovery.entry,
        release,
        records,
        intent,
      );
    retainArchiveBuild(directory, original.directory, release, records);
    // Keep an interrupted writer's observation separate from the new
    // readback. Its immutable release ID must match the independent reader.
    const verification = publicationName(record);
    if (
      hasPairedOrigins(release) &&
      existsSync(join(original.directory, verification))
    ) {
      const source = regularBytes(join(original.directory, verification));
      const destination = join(directory, verification);
      if (existsSync(destination))
        assert.deepEqual(regularBytes(destination), source);
      else save(destination, source);
    } else if (hasPairedOrigins(release))
      assert.ok(
        !existsSync(join(directory, verification)),
        "Unexpected original archive verification",
      );
    const path = join(directory, "archive-assets-intent.json"),
      bytes = regularBytes(
        join(original.directory, "archive-assets-intent.json"),
      );
    if (existsSync(path))
      assert.equal(sha256(regularBytes(path)), sha256(bytes));
    else save(path, bytes);
  }
  const retained = retainedRecoveries(original.directory);
  for (const item of [record, ...retained]) {
    assert.match(item.manifestSha256, /^[a-f0-9]{64}$/u);
    if (item.manifestSha256 === env.MANIFEST_SHA) continue;
    assert.equal(item.phase, "stage");
    assert.ok(["abandon-family", "supersede"].includes(item.disposition));
    const bytes = regularBytes(
      item.manifestSha256 === record.manifestSha256
        ? join(original.directory, "release-manifest.json")
        : join(
            original.directory,
            "recovery-subjects",
            item.manifestSha256,
            "release-manifest.json",
          ),
    );
    assert.equal(sha256(bytes), item.manifestSha256);
    const parent = join(directory, "recovery-subjects", item.manifestSha256);
    mkdirSync(parent, { recursive: true });
    const target = join(parent, "release-manifest.json");
    if (existsSync(target))
      assert.equal(sha256(regularBytes(target)), item.manifestSha256);
    else save(target, bytes);
  }
  for (const entry of readdirSync(original.directory, {
    withFileTypes: true,
  })) {
    if (
      !entry.isFile() ||
      !/^(?:stage|promote(?:-npm|-github)?)-[1-9]\d*-[1-9]\d*\.jsonl(?:\.[a-f0-9]{64}\.ack\.json)?$/u.test(
        entry.name,
      )
    )
      continue;
    const bytes = regularBytes(join(original.directory, entry.name)),
      path = join(directory, entry.name);
    if (existsSync(path))
      assert.equal(sha256(regularBytes(path)), sha256(bytes));
    else save(path, bytes);
  }
  if (!existsSync(join(directory, name))) save(join(directory, name), journal);
  for (const item of retained) retainRecovery(directory, item);
  sealBundle(directory, env.MANIFEST_SHA);
  return archiveRecovery;
}

/** Both native and retained transports must select an original retirement decision. */
function verifyRetirementOriginal(decision, directory, release, env) {
  if (!decision) return;
  const bytes = regularBytes(join(directory, "availability-operation.json"));
  const original = verifyOperationDecision(
    bytes,
    decision.originalEffect.operationId,
    release,
    {
      ...env,
      GITHUB_SHA: JSON.parse(bytes).controllerSource,
    },
  );
  assert.equal(
    original.family.operation,
    "retire-pilot",
    "Retirement recovery cannot select another kind of effect",
  );
}
export async function assembleQualification(
  run,
  attempt,
  output,
  scratch,
  env = process.env,
) {
  const {
    observed: origin,
    acquire,
    recheck,
  } = await producedArtifacts(run, attempt, "release-qualification.yml", {
    environment: env,
  });
  const { release, reused, downloaded } = await acquireQualificationProducer(
    { observed: origin, acquire },
    scratch,
    env.MANIFEST_SHA,
  );
  assert.ok(env.REVIEW_JSON, "Exact owner review decision is required");
  const reviewBytes = Buffer.from(env.REVIEW_JSON);
  const decision = verifyDecision(
    reviewBytes,
    env.REVIEW_SHA,
    release,
    env.MANIFEST_SHA,
    "review",
    {
      qualification: { run: String(run), attempt: String(attempt) },
      controller: env.GITHUB_SHA,
      observed: origin,
    },
  );
  verifyController(release, decision, env);
  const ciReceipt = reused
    ? verifyBuildEvidence(release, downloaded.directory)
    : undefined;
  copyEvidence(downloaded.directory, output);
  save(join(output, "qualification-provider.json"), origin);
  const artifacts = [downloaded.identity];
  const freshOrigins = [];
  const observedGitObjects = new Set();
  for (const lane of lanes(release.matrix)) {
    if (reused) {
      verifyLane(
        join(output, `candidate-${lane.os}-${lane.node}`),
        release,
        lane,
        "transported archive",
        { ciReceipt, observedGitObjects },
      );
      continue;
    }
    const artifact = await acquire(
      `product / Qualify ${lane.os} / Node ${lane.node}`,
      `consumer-${lane.os}-${lane.node}`,
      scratch,
      ".github/workflows/qualification.yml",
    );
    verifyLane(artifact.directory, release, lane, "transported archive", {
      observedGitObjects,
      fresh: {
        run: Number(run),
        attempt: artifact.identity.attempt,
        manifestSha256: env.MANIFEST_SHA,
      },
    });
    freshOrigins.push({ lane, attempt: artifact.identity.attempt });
    artifacts.push(artifact.identity);
    copyEvidence(
      artifact.directory,
      join(output, `candidate-${lane.os}-${lane.node}`),
    );
  }
  const security = await acquire("security", "release-security", scratch);
  await recheck();
  const originalSecurity = security.identity.attempt;
  verifySecurity(
    readJson(join(security.directory, "security.json")),
    release,
    env.MANIFEST_SHA,
    run,
    originalSecurity,
  );
  artifacts.push(security.identity);
  copyEvidence(security.directory, join(output, "candidate-security"));
  save(join(output, "release-review.json"), reviewBytes);
  save(join(output, "signed-tag.json"), signedTag(release));
  save(join(output, "context.json"), {
    schemaVersion: 1,
    repository,
    qualification: { run: String(run), attempt: String(attempt) },
    ...(release.schemaVersion >= 7
      ? { consumerEvidence: { schemaVersion: 1, fresh: freshOrigins } }
      : {}),
    artifacts,
  });
  save(join(output, "evidence-index.json"), {
    schemaVersion: 1,
    manifestSha256: env.MANIFEST_SHA,
    files: evidenceIndex(output),
  });
  return release;
}
