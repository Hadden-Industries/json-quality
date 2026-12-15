// SPDX-License-Identifier: AGPL-3.0-only
import { repository as releaseRepository } from "./release-identity.js";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  preparePromotionWriter,
  promotionObservation,
} from "./promotion-writer-preparation.js";
import { consumeWriterAdmission } from "./release-writer-admission.js";
import { admitAcknowledgedService } from "./promotion-pending.js";
import { fileURLToPath } from "node:url";
import { readJson, regularBytes, save, sha256 } from "./release-contract.js";
import { recoveryArtifactNames } from "./release-records.js";
import { retainedPromotionAdmission } from "./promotion-transfer.js";
import {
  api,
  pages,
  provider,
  producingAttempt,
  effectAttempt,
  download,
  signedTag,
  sealBundle,
} from "./release-provider.js";
import { observeFamilyCompletion } from "./promotion-family.js";
import { npmLabelOperation } from "./npm-availability.js";
import {
  verifyCompletedLabels,
  verifyNpmOnlyGithubState,
} from "./release-effects.js";

/** Re-acquire original native artifacts; a new observer never becomes a writer origin. */
function acquireOriginalOperation(directory, scratch, env) {
  const run = env.COMPLETION_RUN,
    attempt = env.COMPLETION_ATTEMPT;
  for (const value of [run, attempt]) assert.match(value, /^[1-9]\d{0,15}$/u);
  const observed = provider(run, attempt);
  assert.equal(observed.run.path, ".github/workflows/promote-release.yml");
  assert.equal(observed.run.repository.full_name, releaseRepository);
  assert.equal(observed.run.event, "workflow_dispatch");
  assert.equal(observed.run.head_branch, "main");
  const admitAttempt = producingAttempt(observed, "admit");
  const promotionSources = new Map();
  const npmAttempt = effectAttempt(observed, "npm");
  const npm = download(
    run,
    npmAttempt,
    `effect-promote-npm-${npmAttempt}`,
    scratch,
    { promotionSources },
  );
  promotionSources.set(npm.identity.id, npm);
  const npmJob = observed.jobs.jobs.find((job) => job.name === "npm");
  const githubJob = observed.jobs.jobs.find((job) => job.name === "github");
  let github = null;
  if (githubJob && githubJob.conclusion !== "skipped") {
    const githubAttempt = effectAttempt(observed, "github");
    github = download(
      run,
      githubAttempt,
      `effect-promote-github-${githubAttempt}`,
      scratch,
      { promotionSources },
    );
  }
  // A late first upload can have identical bytes to the acknowledged recovery.
  // Every retained selection must agree, including mixed full/delta writers.
  let ref;
  for (const service of [npm, github]) {
    if (!service) continue;
    for (const candidate of [
      service.promotionTransfer?.admission,
      retainedPromotionAdmission(service.directory, run, admitAttempt),
    ]) {
      if (!candidate) continue;
      assert.equal(candidate.attempt, admitAttempt);
      if (ref)
        assert.deepEqual(
          candidate,
          ref,
          "Conflicting promotion admission references",
        );
      ref = candidate;
    }
  }
  const name = `admitted-promote-${admitAttempt}`;
  if (ref) {
    assert.notEqual(ref.id, npm.identity.id, "Cyclic promotion reference");
    assert.notEqual(ref.id, github?.identity.id, "Cyclic promotion reference");
  }
  let admission = ref && promotionSources.get(ref.id);
  if (!admission) {
    let listedArtifacts;
    if (!ref) {
      // Older full evidence recorded no immutable ID. A digest cannot choose
      // between multiple original or recovery uploads, even after expiry.
      const names = recoveryArtifactNames(name);
      listedArtifacts = pages(
        `actions/runs/${run}/artifacts?per_page=100`,
        "artifacts",
      ).filter((item) => names.includes(item.name));
      assert.equal(
        listedArtifacts.length,
        1,
        "Missing or ambiguous legacy promotion admission",
      );
    }
    admission = download(run, admitAttempt, name, scratch, {
      observed:
        observed.run.run_attempt === admitAttempt
          ? observed
          : provider(run, admitAttempt),
      promotionReference: ref,
      listedArtifacts,
    });
  }
  assert.equal(admission.identity.attempt, admitAttempt);
  const receiptBytes = regularBytes(
      join(admission.directory, "writer-admission.json"),
    ),
    receipt = JSON.parse(receiptBytes);
  if (ref) {
    assert.equal(admission.identity.id, ref.id);
    assert.equal(admission.identity.digest, ref.digest);
    assert.equal(sha256(receiptBytes), ref.receiptSha256);
  }
  assert.equal(receipt.phase, "promote");
  assert.equal(receipt.origin.run, run);
  assert.equal(receipt.origin.attempt, String(admitAttempt));
  assert.equal(receipt.controller, observed.run.head_sha);
  if (github) assert.equal(receipt.family.github.selected, true);
  assert.deepEqual(
    regularBytes(join(npm.directory, "writer-admission.json")),
    receiptBytes,
  );
  assert.ok(
    !existsSync(directory) || readdirSync(directory).length === 0,
    "Independent completion requires an empty output directory",
  );
  cpSync(npm.directory, directory, { recursive: true, force: false });
  const npmEvidence = new Map(
    readdirSync(npm.directory)
      .filter(
        (name) =>
          name === "npm-continuation.json" ||
          /^promote-npm-\d+-\d+\.jsonl(?:\.[a-f0-9]{64}\.ack\.json)?$/u.test(
            name,
          ),
      )
      .map((name) => [name, regularBytes(join(npm.directory, name))]),
  );
  if (github) {
    cpSync(github.directory, directory, { recursive: true });
    for (const [name, bytes] of npmEvidence)
      assert.deepEqual(
        regularBytes(join(directory, name)),
        bytes,
        "GitHub artifact replaced original npm proof",
      );
  }
  assert.deepEqual(
    regularBytes(join(directory, "writer-admission.json")),
    receiptBytes,
    "Writer replaced original read-only admission",
  );
  const original = {
    ...env,
    GITHUB_RUN_ID: run,
    GITHUB_RUN_ATTEMPT: attempt,
    GITHUB_SHA: observed.run.head_sha,
    MANIFEST_SHA: receipt.scope.manifestSha256,
    REVIEW_SHA: receipt.scope.reviewSha256,
    ACCEPTANCE_SHA: receipt.scope.acceptanceSha256 ?? "",
    OPERATION_SHA: receipt.scope.operationSha256,
    OPERATION_JSON: regularBytes(
      join(directory, "availability-operation.json"),
    ).toString("utf8"),
    CONTINUATION_REVIEW_SHA: receipt.scope.continuationReviewSha256 ?? "",
    STAGE_PHASE: receipt.scope.stagePhase,
    EXPECTED_LABELS: receipt.scope.expectedLabels,
    RESTORE_VERSION: receipt.scope.restoreVersion,
    RESTORATION_SHA: receipt.scope.restorationSha256,
    ADMISSION_ARTIFACT_ID: String(admission.identity.id),
    ADMISSION_ARTIFACT_DIGEST: admission.identity.digest,
    ADMISSION_RECEIPT_SHA: sha256(receiptBytes),
    NPM_CONTINUATION_ID: String(npm.identity.id),
    NPM_CONTINUATION_DIGEST: npm.identity.digest,
    GITHUB_CONTINUATION_DIGEST: github?.identity.digest,
    GITHUB_CONTINUATION_ID: github ? String(github.identity.id) : "",
    NPM_RESULT: npmJob.conclusion,
    GITHUB_RESULT:
      observed.jobs.jobs.find((job) => job.name === "github")?.conclusion ??
      "skipped",
  };
  return {
    env: original,
    artifacts: { npm: npm.artifact, github: github?.artifact },
  };
}

/** Capture immutable references before any propagation wait. Independent
 * observation already has the authenticated metadata from each download. */
function observationBindings(directory, env, artifacts) {
  if (!env.PROMOTION_OBSERVATION_DIRECTORY) return;
  const source = (id, digest, attempt) => {
    assert.match(id, /^[1-9]\d*$/u);
    assert.match(digest, /^(?:sha256:)?[a-f0-9]{64}$/u);
    assert.match(attempt, /^[1-9]\d*$/u);
    return {
      id: Number(id),
      digest: "sha256:" + digest.replace(/^sha256:/u, ""),
      attempt: Number(attempt),
    };
  };
  const writer = (service) => {
    const key = service.toUpperCase() + "_CONTINUATION";
    const id = env[key + "_ID"];
    if (!id) return null;
    assert.match(id, /^[1-9]\d*$/u);
    const artifact = artifacts
      ? artifacts[service]
      : api("actions/artifacts/" + id);
    const name = new RegExp(
      "^effect-promote-" + service + "-([1-9]\\d*)(?:-recovery-[23])?$",
      "u",
    ).exec(artifact.name);
    assert.ok(name);
    const ref = source(id, env[key + "_DIGEST"], name[1]);
    assert.equal(artifact.id, ref.id);
    assert.equal(artifact.digest, ref.digest);
    assert.equal(artifact.workflow_run.id, Number(env.GITHUB_RUN_ID));
    assert.equal(artifact.workflow_run.head_sha, env.GITHUB_SHA);
    assert.equal(artifact.expired, false);
    return ref;
  };
  const admission = readJson(join(directory, "writer-admission.json"));
  return {
    admission: {
      ...source(
        env.ADMISSION_ARTIFACT_ID,
        env.ADMISSION_ARTIFACT_DIGEST,
        admission.origin.attempt,
      ),
      receiptSha256: env.ADMISSION_RECEIPT_SHA,
    },
    writers: { npm: writer("npm"), github: writer("github") },
    writerResults: { npm: env.NPM_RESULT, github: env.GITHUB_RESULT },
  };
}

/** Persist the result even when propagation ends in a complete provider outage.
 * The observation cannot substitute for either original writer's journal. */
function publishObservation(
  result,
  directory,
  destination,
  env,
  environment,
  bindings,
) {
  if (environment.PROMOTION_OBSERVATION_DIRECTORY) {
    const observation = {
      ...result,
      schemaVersion: 4,
      controller: env.GITHUB_SHA,
      manifestSha256: env.MANIFEST_SHA,
      observer: {
        run: environment.GITHUB_RUN_ID,
        attempt: environment.GITHUB_RUN_ATTEMPT,
        controller: environment.GITHUB_SHA,
      },
      observedAt: result.observedAt ?? new Date().toISOString(),
      ...bindings,
    };
    mkdirSync(environment.PROMOTION_OBSERVATION_DIRECTORY, { mode: 0o700 });
    save(
      join(
        environment.PROMOTION_OBSERVATION_DIRECTORY,
        "promotion-observation.json",
      ),
      observation,
    );
  }
  save(destination, result);
  sealBundle(directory, env.MANIFEST_SHA);
  return result;
}

/** Authenticate original results before allowing any completion-time propagation reads. */
export function completePromotion(
  directory,
  scratch,
  environment = process.env,
) {
  mkdirSync(scratch, { recursive: true });
  const acquired = environment.COMPLETION_RUN
    ? acquireOriginalOperation(directory, scratch, environment)
    : null;
  const env = acquired?.env ?? environment;
  const destination = join(
    directory,
    `promotion-completion-${environment.GITHUB_RUN_ID}-${environment.GITHUB_RUN_ATTEMPT}.json`,
  );
  const pending =
    env.NPM_RESULT !== "success" ||
    (env.GITHUB_RESULT !== "success" &&
      readJson(join(directory, "writer-admission.json")).family?.github
        .selected);
  let prepared,
    npmOnly = false;
  if (pending) {
    const admitted = consumeWriterAdmission(directory, "promote", env, {
      readOnly: true,
    });
    const npm = admitAcknowledgedService(directory, "npm", admitted, env);
    const githubPending =
      admitted.family.github.selected && env.GITHUB_RESULT === "skipped";
    const github =
      !admitted.family.github.selected || githubPending
        ? { state: "acknowledged", requests: [] }
        : admitAcknowledgedService(directory, "github", admitted, env);
    const state = [npm.state, github.state].includes(
      "writer-outcome-unresolved",
    )
      ? "writer-outcome-unresolved"
      : [npm.state, github.state].includes("writer-operation-incomplete")
        ? "writer-operation-incomplete"
        : null;
    if (state) {
      const bindings = observationBindings(directory, env, acquired?.artifacts);
      const result = {
        schemaVersion: 3,
        state,
        operationId: env.OPERATION_SHA,
        origin: { run: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT },
        npm: env.NPM_RESULT,
        github: env.GITHUB_RESULT,
        nextAction:
          "Reconcile original intent/outcome evidence; observation authorizes zero requests",
      };
      if (
        state === "writer-operation-incomplete" &&
        admitted.family.operation === "retire-pilot" &&
        npm.state === "writer-operation-incomplete" &&
        npm.requests.length
      ) {
        const observation = promotionObservation(admitted, scratch);
        // Authenticate the entire attempted prefix before reading it. Unattempted
        // labels remain guarded preimages and require a fresh owner decision.
        const prefix = {
          ...admitted.family,
          subjects: admitted.family.subjects.map((subject) =>
            npm.requests.includes(
              npmLabelOperation(admitted.family, subject.package),
            )
              ? subject
              : { ...subject, target: subject.prior },
          ),
        };
        result.acknowledgedPrefix = observeFamilyCompletion(
          prefix,
          {
            readPackageTags: observation.tags,
            readGithubState: observation.currentGithubState,
            verifyTargets: (deadline) =>
              verifyPromotionTargets(admitted.targets, deadline),
          },
          { npmOnly: true },
        );
        if (result.acknowledgedPrefix.state === "completed")
          result.acknowledgedPrefix.state = "attempted-prefix-confirmed";
        result.nextAction =
          "Settle the original attempted effects; a fresh owner decision must bind remaining pilot aliases";
      }
      return publishObservation(
        result,
        directory,
        destination,
        env,
        environment,
        bindings,
      );
    }
    prepared = promotionObservation(admitted, scratch);
    prepared.target = admitted.family.subjects.find(
      (subject) => subject.package === admitted.release.package,
    ).target;
    prepared.expected = admitted.family;
    npmOnly = githubPending;
  }
  prepared ??= preparePromotionWriter(directory, scratch, "complete", env);
  const bindings = observationBindings(directory, env, acquired?.artifacts);
  let completed;
  if (prepared.family) {
    completed = observeFamilyCompletion(
      prepared.family,
      {
        readPackageTags: prepared.tags,
        readGithubState: prepared.currentGithubState,
        verifyTargets: (deadline) =>
          verifyPromotionTargets(prepared.targets, deadline),
      },
      { npmOnly },
    );
    if (npmOnly && completed.state === "completed")
      completed.state = "npm-complete-github-pending";
  } else if (prepared.availability === "npm-only") {
    assert.equal(env.GITHUB_RESULT, "skipped");
    const npm = prepared.tags();
    assert.equal(npm.latest, prepared.target);
    completed = {
      state: "completed",
      npm,
      github: verifyNpmOnlyGithubState(
        prepared.continuation.githubSnapshot,
        prepared.currentGithubState(),
      ),
    };
  } else {
    assert.equal(env.GITHUB_RESULT, "success");
    assert.ok(prepared.githubContinuation);
    completed = {
      state: "completed",
      ...verifyCompletedLabels(
        prepared.target,
        prepared.tags(),
        prepared.currentGithubState().latest,
      ),
    };
  }
  const result = {
    schemaVersion: 3,
    availability: prepared.availability,
    source: prepared.release.source.commit,
    controller: env.GITHUB_SHA,
    manifestSha256: env.MANIFEST_SHA,
    operationId: env.OPERATION_SHA ?? null,
    origin: { run: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT },
    version: prepared.target,
    priorLabels: prepared.expected,
    ...completed,
    observedAt: new Date().toISOString(),
  };
  return publishObservation(
    result,
    directory,
    destination,
    env,
    environment,
    bindings,
  );
}

/** Both full and prefix observers recheck the same admitted immutable identities. */
function verifyPromotionTargets(targets, deadline) {
  for (const target of targets) {
    assert.equal(
      signedTag(target.release, { deadline }).reference.object.sha,
      target.tagSha,
      "Qualified target tag object changed",
    );
    const live = api(`releases/${target.releaseId}`, [], { deadline });
    assert.equal(live.id, target.releaseId);
    assert.equal(live.tag_name, `v${target.release.version}`);
    assert.equal(live.immutable, true);
    assert.equal(live.draft, false);
    assert.deepEqual(
      live.assets
        .map(({ name, digest, size }) => ({ name, digest, size }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      [...target.assets].sort((a, b) => a.name.localeCompare(b.name)),
    );
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 4);
  try {
    const result = completePromotion(...process.argv.slice(2));
    if (result.state !== "completed") process.exitCode = 1;
  } catch (error) {
    const env = process.env;
    const target = env.PROMOTION_OBSERVATION_DIRECTORY;
    if (target && !existsSync(target)) {
      // Do not mirror untrusted provider output or represent a missing writer as a completed effect.
      mkdirSync(target, { mode: 0o700 });
      save(join(target, "promotion-observation.json"), {
        schemaVersion: 4,
        state: "completion-unconfirmed",
        observedAt: new Date().toISOString(),
        observer: {
          run: env.GITHUB_RUN_ID,
          attempt: env.GITHUB_RUN_ATTEMPT,
          controller: env.GITHUB_SHA,
        },
        origin: {
          run: env.COMPLETION_RUN ?? env.GITHUB_RUN_ID,
          attempt: env.COMPLETION_ATTEMPT ?? env.GITHUB_RUN_ATTEMPT,
        },
        nextAction:
          "Reconcile original writer evidence before any further operation",
      });
    }
    throw error;
  }
}
