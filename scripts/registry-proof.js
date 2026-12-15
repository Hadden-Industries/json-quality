// SPDX-License-Identifier: AGPL-3.0-only
// Original-stage checks adapted from Markdown Quality v4.0.1 verify-staged-tarball.js.
/** Shared checks over original stage and registry observations. No live service reads. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  cancelledBeforeAssignment,
  sameJobExecution,
} from "./github-job-execution.js";
import { artifactLimits } from "./artifact-policy.js";
import {
  effectJournal,
  regularBytes,
  recoveryArtifactNames,
  save,
  sha256,
  listEvidenceFiles,
} from "./release-records.js";
import {
  decisionInstant,
  lanes,
  releaseNpmTag,
  repository,
} from "./release-contract.js";

/** Only an original completed acknowledgement can establish pre-approval inspection.
 * A later public version or a reconstructed outcome cannot supply the private stage ID.
 */
export function acknowledgedStage(
  release,
  context,
  read,
  manifestSha256,
  reviewSha256,
) {
  const stage = context.stage;
  assert.ok([7, 8].includes(release.schemaVersion));
  assert.equal(stage.phase, "package");
  assert.equal(stage.reviewSha256, reviewSha256);
  assert.match(stage.controller, /^[a-f0-9]{40}$/u);
  const reviewBytes = read("release-review.json");
  assert.equal(sha256(reviewBytes), reviewSha256);
  const review = JSON.parse(reviewBytes);
  assert.equal(review.manifestSha256, manifestSha256);
  assert.equal(review.source, release.source.commit);
  assert.equal(review.version, release.version);
  assert.equal(review.controllerSource, stage.controller);
  const tag = releaseNpmTag(review);
  const outcome = JSON.parse(read("stage-outcome.json"));
  const journal = read(effectJournal("stage", stage));
  const lines = journal.toString("utf8").split("\n");
  assert.equal(
    lines.length,
    3,
    "Expected one original stage request and its acknowledgement",
  );
  assert.equal(lines[2], "");
  const intent = JSON.parse(lines[0]),
    ack = JSON.parse(lines[1]);
  const subject = {
    package: release.package,
    version: release.version,
    source: release.source.commit,
    integrity: release.archive.integrity,
  };
  assert.equal(intent.operation, "stage:" + release.package);
  assert.equal(intent.state, "intent");
  assert.deepEqual(intent.guard, { reviewSha256, npmTag: tag });
  for (const [key, value] of Object.entries({
    ...subject,
    manifestSha256,
    run: stage.run,
    attempt: stage.attempt,
    controller: stage.controller,
  }))
    assert.equal(intent[key], value);
  assert.equal(
    ack.state,
    "completed",
    "Unacknowledged private stage requires independent reconciliation",
  );
  assert.equal(ack.intentSha256, sha256(Buffer.from(lines[0] + "\n")));
  const { stageId, state } = ack.result;
  assert.equal(state, "staged-awaiting-owner");
  assert.ok(
    typeof stageId === "string" &&
      stageId.length > 0 &&
      stageId.length <= 256 &&
      !/[\r\n]/u.test(stageId),
  );
  const requested = decisionInstant(intent.requestedAt, "requestedAt");
  assert.ok(
    decisionInstant(ack.observedAt, "observedAt") >= requested &&
      requested >= decisionInstant(review.acceptedAt),
    "Invalid stage acknowledgement interval",
  );
  assert.equal(outcome.schemaVersion, 2);
  assert.equal(outcome.manifestSha256, manifestSha256);
  assert.deepEqual(outcome.origin, stage);
  assert.deepEqual(outcome.subject, subject);
  const staged = {
    package: release.package,
    version: release.version,
    integrity: release.archive.integrity,
    stageId,
    state,
  };
  assert.deepEqual(outcome.result, { state, stageId, stages: [staged] });
  assert.equal(outcome.journalSha256, sha256(journal));
  assert.deepEqual(context.packageOrigins, {
    [release.package]: {
      ...stage,
      package: release.package,
      integrity: release.archive.integrity,
      stageId,
    },
  });
  assert.deepEqual(outcome.origins, context.packageOrigins);
  return {
    schemaVersion: 1,
    status: "verified",
    manifestSha256,
    reviewSha256,
    run: stage.run,
    attempt: stage.attempt,
    controller: stage.controller,
    journalSha256: sha256(journal),
    acknowledgedAt: ack.observedAt,
    package: release.package,
    version: release.version,
    tag,
    stageId,
    expected: {
      size: release.archive.size,
      sha256: release.archive.sha256,
      integrity: release.archive.integrity,
    },
    defaults: {
      npmLatest: review.priorAvailability.npmLatest[release.package],
      githubLatest: review.priorAvailability.githubLatest,
    },
  };
}

/** One allowlist owns the successful upload, aggregate collection and offline replay. */
export function registryMembers(release, lane) {
  return [
    "root-result.json",
    "isolated-result.json",
    "registry-metadata.json",
    ...release.platformArchives.map(
      (entry) => "registry-metadata-" + entry.platform + ".json",
    ),
    "publication.json",
    ...(release.schemaVersion >= 7 && lane.node === release.policy.reference
      ? ["registry-channel.json"]
      : []),
    ...["root", "isolated"].flatMap((layout) =>
      [
        "-recipient-package",
        "-lock",
        "-dependencies",
        "-audit",
        "-native.cdx",
        ".cdx",
        "-inventory",
        "-locations",
        "-signatures",
      ].map((suffix) => layout + suffix + ".json"),
    ),
  ].sort();
}

/** Never transport the downloaded tarball, diagnostics or an incomplete layout. */
export function retainRegistryProof(source, destination, release, lane) {
  const names = registryMembers(release, lane);
  assert.deepEqual(
    listEvidenceFiles(source)
      .map((entry) => entry.name)
      .sort(),
    names,
    "Missing or unexpected registry proof member",
  );
  mkdirSync(destination);
  for (const name of names)
    save(join(destination, name), regularBytes(join(source, name)));
}

/** Keep one time bound for a superseded attempt and only the jobs whose
 * uploads survive into this continuation. No steps or logs are copied. */
export function projectRegistryAttempt(run, attempt, roster, artifacts) {
  const { jobs, total_count } = roster;
  assert.equal(total_count, jobs.length, "Incomplete earlier registry attempt");
  assert.equal(new Set(jobs.map((job) => job.name)).size, jobs.length);
  assert.equal(new Set(jobs.map((job) => job.id)).size, jobs.length);
  const wanted = new Set(
    artifacts
      .filter((item) => item.run === run.id && item.attempt === attempt)
      .map((item) => item.binding.jobName),
  );
  const executions = [];
  let first = Infinity;
  for (const job of jobs) {
    assert.equal(job.run_id, run.id);
    assert.equal(job.head_sha, run.head_sha);
    assert.equal(job.run_attempt, attempt);
    assert.equal(job.status, "completed");
    if (job.conclusion === "skipped" || cancelledBeforeAssignment(job))
      continue;
    first = Math.min(first, decisionInstant(job.started_at, "started_at"));
    if (!wanted.has(job.name)) continue;
    assert.equal(job.conclusion, "success");
    executions.push(
      Object.fromEntries(
        [
          "name",
          "id",
          "run_id",
          "run_attempt",
          "head_sha",
          "runner_id",
          "started_at",
          "completed_at",
          "status",
          "conclusion",
          "check_run_url",
        ].map((key) => [key, job[key]]),
      ),
    );
  }
  assert.equal(
    executions.length,
    wanted.size,
    "Missing earlier registry producer",
  );
  return {
    run: run.id,
    controller: run.head_sha,
    attempt,
    firstStartedAt: Number.isFinite(first)
      ? new Date(first).toISOString()
      : null,
    executions: executions.sort((a, b) => a.id - b.id),
  };
}

/** Recheck the latest provider view at admission, then apply the inspection
 * boundary again whenever an owner decision is consumed or replayed. */
export function verifyRegistryExecutions(context, registry, inspectedAt) {
  const history = context.registryHistory ?? [];
  const { run } = registry;
  assert.ok(run.run_attempt <= artifactLimits.attempts);
  assert.ok(
    Array.isArray(history) && history.length === run.run_attempt - 1,
    "Missing earlier registry attempt history",
  );
  const retained = new Map();
  for (const [index, entry] of history.entries()) {
    assert.equal(entry.run, run.id);
    assert.equal(entry.controller, run.head_sha);
    assert.equal(entry.attempt, index + 1);
    if (entry.firstStartedAt === null) assert.equal(entry.executions.length, 0);
    else {
      const first = decisionInstant(entry.firstStartedAt, "firstStartedAt");
      if (inspectedAt !== undefined)
        assert.ok(
          inspectedAt < first,
          "Inspection must precede every earlier registry attempt",
        );
    }
    const required = context.artifacts.filter(
      (item) => item.run === run.id && item.attempt === entry.attempt,
    );
    assert.equal(entry.executions.length, required.length);
    for (const item of required) {
      const { binding } = item;
      const jobs = entry.executions.filter(
        (job) => job.name === binding.jobName,
      );
      const current = registry.jobs.jobs.filter(
        (job) => job.name === binding.jobName,
      );
      assert.equal(jobs.length, 1);
      assert.equal(current.length, 1);
      assert.equal(current[0].run_attempt, run.run_attempt);
      assert.equal(current[0].status, "completed");
      assert.equal(current[0].conclusion, "success");
      const [original] = jobs;
      assert.equal(original.run_attempt, entry.attempt);
      assert.equal(original.id, binding.jobId);
      assert.equal(original.status, "completed");
      assert.equal(original.conclusion, "success");
      assert.equal(
        original.check_run_url,
        `https://api.github.com/repos/${repository}/check-runs/${binding.checkRunId}`,
      );
      assert.ok(
        Date.parse(original.started_at) >= Date.parse(entry.firstStartedAt),
      );
      assert.ok(
        sameJobExecution(original, current[0]),
        "Changed original registry execution",
      );
      assert.ok(!retained.has(original.name));
      retained.set(original.name, original);
    }
  }
  return retained;
}

/** The registry response, original stage, and original Actions check must describe the same public lane. */
export function verifyRegistryObservation(
  observation,
  release,
  lane,
  review,
  stage,
  identity,
  job,
) {
  const binding = identity.binding;
  const tag = releaseNpmTag(review);
  const expectedLatest =
    tag === "latest"
      ? release.version
      : review.priorAvailability.npmLatest[release.package];
  assert.equal(binding.jobName, `registry (${lane.os}, ${lane.node})`);
  assert.equal(binding.role, `registry-${lane.os}-${lane.node}`);
  assert.equal(binding.runId, identity.run);
  assert.equal(binding.attempt, identity.attempt);
  assert.equal(binding.artifactId, identity.id);
  assert.equal(binding.artifactDigest, identity.digest);
  assert.equal(binding.name, identity.name);
  assert.equal(binding.workflow, ".github/workflows/release-registry.yml");
  assert.equal(binding.runWorkflow, binding.workflow);
  assert.equal(binding.repository, repository);
  assert.equal(binding.schemaVersion, 1);
  assert.equal(binding.headRepositoryId, binding.repositoryId);
  assert.match(binding.artifactDigest, /^sha256:[a-f0-9]{64}$/u);
  for (const id of [
    binding.repositoryId,
    binding.checkSuiteId,
    binding.checkRunId,
    binding.jobId,
    binding.artifactId,
    binding.attempt,
    binding.size,
    job.run_attempt,
  ])
    assert.ok(Number.isSafeInteger(id) && id > 0);
  assert.ok(binding.attempt <= job.run_attempt);
  assert.deepEqual(
    observation,
    {
      schemaVersion: 1,
      package: release.package,
      version: release.version,
      tag,
      selected: release.version,
      latest: expectedLatest,
      stage,
      os: lane.os,
      node: lane.node,
      run: identity.run,
      attempt: identity.attempt,
      checkRunId: binding.checkRunId,
      observedAt: observation.observedAt,
    },
    "Public channel differs from the original stage, approved defaults or producing check",
  );
  assert.equal(job.name, binding.jobName);
  assert.equal(job.status, "completed");
  assert.equal(job.conclusion, "success");
  assert.equal(job.run_id, identity.run);
  assert.equal(job.head_sha, binding.headSha);
  assert.equal(job.run_attempt, identity.attempt);
  assert.equal(job.id, binding.jobId);
  assert.equal(
    job.check_run_url,
    `https://api.github.com/repos/${repository}/check-runs/${binding.checkRunId}`,
  );
  const time = decisionInstant(observation.observedAt, "observedAt");
  // GitHub job boundaries have second resolution. Compare at that same precision.
  assert.ok(
    time >= Date.parse(job.started_at) &&
      Math.floor(time / 1000) <=
        Math.floor(Date.parse(job.completed_at) / 1000),
    "Observation falls outside its original registry job",
  );
}

/** Reopen a digest-bound owner acceptance against both retained host observations and all original job starts. */
export function verifyPublicAcceptance(
  release,
  context,
  acceptance,
  read,
  registry,
  originalJobs,
) {
  if (release.schemaVersion < 7) return;
  const { run, attempt, controller } = context.registry;
  assert.equal(registry.run.id, Number(run));
  assert.equal(registry.run.run_attempt, Number(attempt));
  assert.equal(registry.run.head_sha, controller);
  assert.equal(acceptance.registryRun, run);
  assert.equal(acceptance.registryAttempt, attempt);
  const receipt = acceptance.stagedInspection;
  const reviewed = acknowledgedStage(
    release,
    context,
    read,
    acceptance.manifestSha256,
    acceptance.reviewSha256,
  );
  assert.deepEqual(
    receipt,
    {
      ...reviewed,
      observed: reviewed.expected,
      inspectedAt: receipt?.inspectedAt,
    },
    "Missing or contradictory staged inspection",
  );
  const time = decisionInstant(receipt.inspectedAt, "inspectedAt");
  const accepted = decisionInstant(acceptance.acceptedAt);
  assert.ok(
    time >= Date.parse(reviewed.acknowledgedAt) && time < accepted,
    "Inspection outside acknowledgement and acceptance interval",
  );
  const review = JSON.parse(read("release-review.json"));
  for (const job of registry.jobs.jobs) {
    if (job.conclusion === "skipped") continue;
    assert.ok(
      time < decisionInstant(job.started_at, "started_at"),
      "Inspection must precede every executed public workflow job",
    );
  }
  const checks = new Set();
  const retained = verifyRegistryExecutions(context, registry, time);
  const uploads = new Set();
  const producers = new Set();
  for (const lane of lanes(release.matrix)) {
    const role = `registry-${lane.os}-${lane.node}`;
    const jobs = registry.jobs.jobs.filter(
      (job) => job.name === `registry (${lane.os}, ${lane.node})`,
    );
    assert.equal(jobs.length, 1, "Missing public job");
    const job = originalJobs
      ? originalJobs.get(jobs[0].name)
      : (retained.get(jobs[0].name) ?? jobs[0]);
    assert.ok(job, "Missing original registry execution");
    assert.ok(
      time < Date.parse(job.started_at),
      "Inspection must precede every original public job",
    );
    if (lane.node !== release.policy.reference) continue;
    const matches = context.artifacts.filter(
      (item) =>
        item.run === Number(run) &&
        recoveryArtifactNames(role + "-" + item.attempt).includes(item.name),
    );
    assert.equal(matches.length, 1, "Missing original registry artifact");
    const identity = matches[0];
    assert.ok(identity.attempt <= Number(attempt));
    const observation = JSON.parse(
      read(`public-${lane.os}-${lane.node}/registry-channel.json`),
    );
    verifyRegistryObservation(
      observation,
      release,
      lane,
      review,
      context.packageOrigins[release.package],
      identity,
      job,
    );
    assert.ok(Date.parse(observation.observedAt) <= accepted);
    checks.add(observation.checkRunId);
    uploads.add(identity.id);
    producers.add(identity.binding.jobId);
  }
  for (const identities of [checks, uploads, producers])
    assert.equal(
      identities.size,
      2,
      "Independent Windows and Linux reference observations required",
    );
}
