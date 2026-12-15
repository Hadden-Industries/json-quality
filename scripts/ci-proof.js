// SPDX-License-Identifier: AGPL-3.0-only
// Admission structure adapted from Markdown Quality's ci-reuse.js; producing
// attempts follow OwlAPI's authenticated execution-identity correction.
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { nodeSupport } from "./node-matrix.js";
import { validateFrozenMatrix } from "./release-contract.js";
import {
  acknowledgedArtifactReader,
  readRawProof,
} from "./artifact-upload-binding.js";
import { recoveryArtifactNames } from "./release-records.js";
import { artifactLimits } from "./artifact-policy.js";
import {
  originalExecution,
  originalAttemptReader,
  sameJobExecution,
} from "./github-job-execution.js";
import { assertHostedPlatform } from "./ci-host.js";
import { budgets } from "./qualification-budgets.js";
import { policyControlPaths, validateConsumers } from "./consumer-layouts.js";
import { securityScans } from "./security-scans.js";
import { validateConsumerProof } from "./consumer-proof.js";
import { validateLanePerformance } from "./performance-contract.js";
import { repository } from "./release-identity.js";
import {
  ubuntuRunner,
  verifyMatrixRunner,
  windowsRunner,
} from "./runner-policy.js";

export { repository };
export const workflow = ".github/workflows/ci.yml";
export const acceptance = "CI / acceptance";
export { originalAttemptReader };
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const sha = (value) =>
  typeof value === "string" && /^[a-f0-9]{40}$/u.test(value);
const equal = (left, right, message) =>
  assert.ok(isDeepStrictEqual(left, right), message);
export function matrixLanes(matrix) {
  validateFrozenMatrix(matrix, nodeSupport);
  return matrix.os.flatMap((os) => matrix.node.map((node) => ({ os, node })));
}
export function jobNames(matrix) {
  return [
    "Candidate policy",
    "Dependencies",
    ...securityScans.map(({ key }) => `CodeQL / Scan ${key}`),
    "Product / Reference producer",
    ...matrixLanes(matrix).map(
      ({ os, node }) => `Product / Qualify ${os} / Node ${node}`,
    ),
    "Product / Complete runtime qualification",
    "Native / Native / win32-x64",
    "Native / Native / linux-x64",
    "Native / Native / address and undefined behavior sanitizers",
    acceptance,
  ];
}
export function requireResults(needs) {
  equal(
    Object.keys(needs).sort(),
    ["dependencies", "native", "policy", "product", "codeql"].sort(),
    "Incomplete mandatory predecessor graph",
  );
  for (const [name, value] of Object.entries(needs))
    assert.equal(value.result, "success", `${name} did not succeed`);
}
function context(ctx) {
  assert.equal(ctx.repository, repository);
  assert.ok(
    positive(ctx.repositoryId) &&
      positive(ctx.runId) &&
      positive(ctx.runAttempt),
  );
  for (const key of ["commit", "tree", "workflow"])
    assert.ok(sha(ctx.snapshot?.[key]));
  assert.equal(ctx.snapshot.commit, ctx.sha);
  assert.match(ctx.snapshot.defaultPolicySha256, /^[a-f0-9]{64}$/u);
  assert.match(ctx.snapshot.policyInputsSha256, /^[a-f0-9]{64}$/u);
  for (const path of policyControlPaths)
    assert.match(ctx.snapshot.policyControlsSha256?.[path], /^[a-f0-9]{64}$/u);
  assert.match(ctx.snapshot.cliEntrySha256, /^[a-f0-9]{64}$/u);
  assert.match(ctx.snapshot.gitQualificationEntrySha256, /^[a-f0-9]{64}$/u);
  for (const platform of ["linux-x64", "win32-x64"]) {
    assert.match(
      ctx.snapshot.nativeManifestSha256?.[platform],
      /^[a-f0-9]{64}$/u,
    );
    assert.match(
      ctx.snapshot.nativeSourceInputsSha256?.[platform],
      /^[a-f0-9]{64}$/u,
    );
    const runtime = ctx.snapshot.nativeRuntimeVersions?.[platform];
    assert.ok(
      positive(runtime?.nodeApiVersion),
      "Missing committed native Node-API version",
    );
    for (const component of ["icu", "unicode", "sqlite"])
      assert.match(runtime.components?.[component], /^[0-9]+(?:\.[0-9]+)+$/u);
  }
  assert.ok(
    Array.isArray(ctx.snapshot.parents) && ctx.snapshot.parents.every(sha),
  );
}
function pull(pr, ctx, sameRepository = true) {
  assert.ok(positive(pr.number));
  assert.equal(pr.base.ref, "main");
  for (const side of sameRepository ? ["base", "head"] : ["base"]) {
    assert.equal(pr[side].repo.full_name, repository);
    assert.equal(pr[side].repo.id, ctx.repositoryId);
  }
  assert.ok(positive(pr.head.repo.id));
  assert.match(pr.head.repo.full_name, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u);
  equal(
    ctx.snapshot.parents,
    [pr.base.sha, pr.head.sha],
    "Candidate parents changed",
  );
}
function runIdentity(
  run,
  ctx,
  headRepository = { id: ctx.repositoryId, full_name: repository },
) {
  assert.ok(
    positive(run.id) &&
      positive(run.run_attempt) &&
      run.run_attempt <= artifactLimits.attempts,
  );
  assert.equal(run.repository.full_name, repository);
  assert.equal(run.repository.id, ctx.repositoryId);
  assert.equal(run.head_repository.id, headRepository.id);
  assert.equal(run.head_repository.full_name, headRepository.full_name);
  assert.equal(run.event, "pull_request");
  assert.equal(run.path, workflow);
}
function inventory(value, run, matrix, complete = true, registering = false) {
  assert.ok(Array.isArray(value.jobs));
  assert.equal(
    value.total_count,
    value.jobs.length,
    "Incomplete provider job pagination",
  );
  const expected = jobNames(matrix),
    names = value.jobs.map((job) => job.name);
  assert.equal(new Set(names).size, names.length, "Duplicated source jobs");
  assert.ok(
    names.every((name) => expected.includes(name)),
    "Extra source jobs",
  );
  if (!registering) equal(names.sort(), expected.sort(), "Missing source jobs");
  for (const job of value.jobs) {
    assert.ok(positive(job.id));
    assert.equal(job.run_id, run.id);
    assert.equal(job.head_sha, run.head_sha);
    if (!complete && job.name === acceptance) continue;
    if (registering && ["queued", "in_progress"].includes(job.status)) {
      assert.equal(job.conclusion, null);
      continue;
    }
    assert.equal(job.status, "completed");
    assert.equal(
      job.conclusion,
      "success",
      `${job.name} did not execute successfully`,
    );
    const policy = { platforms: matrix.os };
    const expectedRunner =
      matrix.os.find((label) =>
        job.name.startsWith(`Product / Qualify ${label} /`),
      ) ??
      (/(?:Scan cpp-windows|Native \/ win32-x64)$/u.test(job.name)
        ? windowsRunner(policy)
        : /(?:Scan cpp-linux|Native \/ linux-x64)$/u.test(job.name)
          ? ubuntuRunner(policy)
          : undefined);
    verifyMatrixRunner(job, expectedRunner, Boolean(run.run_number));
  }
  return value.jobs;
}
/** Native needs are already successful; wait only for their API registration. */
async function receiptJobs(run, matrix, read, sleep) {
  const latestPath = `/actions/runs/${run.id}/jobs?filter=latest&per_page=100`;
  const attemptPath = `/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`;
  const expected = jobNames(matrix).length;
  for (let observation = 0; observation < 3; observation++) {
    const latest = inventory(await read(latestPath), run, matrix, false, true);
    const attempt = inventory(
      await read(attemptPath, { refresh: true }),
      run,
      matrix,
      false,
      true,
    );
    assert.ok(attempt.every((job) => job.run_attempt === run.run_attempt));
    const settled = (jobs) =>
      jobs.length === expected &&
      jobs.every(
        (job) => job.name === acceptance || job.status === "completed",
      );
    if (settled(latest) && settled(attempt)) return latest;
    assert.ok(
      observation < 2,
      "Native job registration did not settle within its observation bound",
    );
    const delayMs = budgets.read / 4;
    console.error(
      JSON.stringify({
        phase: "native-job-registration",
        state: "pending",
        observation: observation + 1,
        latestJobs: latest.length,
        attemptJobs: attempt.length,
        expectedJobs: expected,
        delayMs,
      }),
    );
    await sleep(delayMs);
  }
}
export async function verifyProducingAttempt(job, attempt, run, read) {
  assert.ok(positive(attempt) && attempt <= run.run_attempt);
  const actual = await originalExecution(job, run, read);
  assert.equal(
    actual.runAttempt,
    attempt,
    "Retained job was relabelled as a new producer",
  );
}
function lanes(records, ctx, matrix) {
  const observedGitObjects = new Set();
  assert.equal(
    records.length,
    matrixLanes(matrix).length,
    "Incomplete consumer receipts",
  );
  return matrixLanes(matrix).map((lane) => {
    const matches = records.filter((value) =>
      isDeepStrictEqual(value.lane, lane),
    );
    assert.equal(matches.length, 1, "Missing or duplicate consumer receipt");
    const record = matches[0];
    assert.ok([4, 5].includes(record.schemaVersion), "Obsolete lane contract");
    if (record.schemaVersion === 5)
      assert.match(record.releaseEvidence?.manifestSha256, /^[a-f0-9]{64}$/u);
    assert.equal(record.status, "passed");
    assert.equal(record.repositoryId, ctx.repositoryId);
    assert.equal(record.runId, ctx.runId);
    assert.ok(
      positive(record.runAttempt) && record.runAttempt <= ctx.runAttempt,
    );
    equal(
      record.snapshot,
      ctx.snapshot,
      "Consumer ran different source, JSON, policy, generated or native inputs",
    );
    assert.equal(record.host.node, lane.node);
    assert.equal(record.host.npm, nodeSupport.consumerNpm);
    assertHostedPlatform(record.host, lane.os);
    validateConsumers(record.consumers, {
      source: ctx.sha,
      ...lane,
      npm: nodeSupport.consumerNpm,
      defaultPolicySha256: ctx.snapshot.defaultPolicySha256,
      policyInputsSha256: ctx.snapshot.policyInputsSha256,
      policyControlsSha256: ctx.snapshot.policyControlsSha256,
      gitQualificationEntrySha256: ctx.snapshot.gitQualificationEntrySha256,
      observedGitObjects,
    });
    const installed = record.consumers.root;
    const platform = installed.nativeComponent.platform;
    const sourceInputsSha256 = ctx.snapshot.nativeSourceInputsSha256[platform];
    assert.equal(
      installed.standaloneCli.entry.sha256,
      ctx.snapshot.cliEntrySha256,
      "Installed CLI entry differs from committed source",
    );
    assert.equal(
      installed.nativeComponent.manifestSha256,
      ctx.snapshot.nativeManifestSha256[platform],
      "Installed native manifest differs from committed component",
    );
    assert.equal(
      installed.standaloneCli.coreSourceInputsSha256,
      sourceInputsSha256,
      "Standalone native source differs from committed component",
    );
    validateConsumerProof(record.consumerProof);
    validateLanePerformance(record.performance, {
      source: ctx.sha,
      ...lane,
      sourceInputsSha256,
    });
    assert.deepEqual(
      record.performance.check.identities[0].nativeIdentity,
      {
        coreSourceInputsSha256: sourceInputsSha256,
        ...ctx.snapshot.nativeRuntimeVersions[platform],
      },
      "Performance versions differ from committed component",
    );
    assert.ok(
      positive(record.transport.id) && positive(record.transport.size_in_bytes),
    );
    assert.match(record.transport.digest, /^sha256:[a-f0-9]{64}$/u);
    assert.equal(record.transport.workflow_run.id, ctx.runId);
    assert.equal(record.transport.workflow_run.repository_id, ctx.repositoryId);
    assert.equal(
      record.transport.workflow_run.head_repository_id,
      ctx.eventName === "pull_request"
        ? ctx.event.pull_request.head.repo.id
        : ctx.repositoryId,
    );
    if (records[0]) {
      equal(
        record.transport,
        records[0].transport,
        "Lanes did not consume the single frozen producer artifact",
      );
      assert.equal(
        record.consumers.root.archiveSha256,
        records[0].consumers.root.archiveSha256,
      );
      assert.equal(
        record.consumers.root.packageVersion,
        records[0].consumers.root.packageVersion,
      );
    }
    return record;
  });
}
/** Exact UTF-8 compact lane wire representation, retained by the aggregate. */
export function compactLaneBytes(record) {
  return Buffer.from(JSON.stringify(record) + "\n");
}

/** Validate the single producer, one lane proof and retained consumer per lane.
 * Replaying the aggregate still authenticates the now-embedded lane against
 * its native check without requiring the one-day upload to remain live. */
async function productEvidence({
  run,
  read,
  executions,
  matrix,
  now,
  receipt,
}) {
  const byJob = new Map(
    executions.map((execution) => [execution.job.name, execution]),
  );
  const acknowledge = acknowledgedArtifactReader(read, run, { now: () => now });
  const producer = byJob.get("Product / Reference producer");
  const path = ".github/workflows/qualification.yml";
  const archive = await acknowledge({
    execution: producer,
    role: "qualified-producer",
    workflow: path,
    name: new Set(
      recoveryArtifactNames("qualified-producer-" + producer.runAttempt),
    ),
  });
  const records = [],
    consumers = [];
  const uploadBindings = {
    schemaVersion: 1,
    producer: archive.binding,
    lanes: [],
  };
  const ids = new Set([archive.id]);
  for (const { os, node } of matrixLanes(matrix)) {
    const execution = byJob.get(`Product / Qualify ${os} / Node ${node}`);
    const key = `${os}-${node}`;
    const i = records.length;
    const record = receipt?.lanes[i];
    const compact = await acknowledge({
      execution,
      role: "ci-lane-" + key,
      workflow: path,
      name: new Set(
        recoveryArtifactNames(
          `ci-lane-${key}-${run.id}-${execution.runAttempt}`,
        ).map((stem) => stem + ".json"),
      ),
      maximum: artifactLimits.proofBytes,
      retainedProof: receipt && {
        name: receipt.uploadBindings.lanes[i].proof.name,
        bytes: compactLaneBytes(record),
      },
    });
    const uploaded = record
      ? null
      : await readRawProof(compact, read, { originalBytes: true });
    const lane = record ?? uploaded.receipt;
    if (uploaded)
      assert.ok(
        uploaded.bytes.equals(compactLaneBytes(lane)),
        "Unreplayable compact receipt serialization",
      );
    assert.deepEqual(lane.lane, { os, node });
    assert.equal(lane.runAttempt, execution.runAttempt);
    equal(
      lane.transport,
      Object.fromEntries(
        ["id", "name", "digest", "size_in_bytes", "workflow_run"].map((k) => [
          k,
          archive[k],
        ]),
      ),
      "Frozen producer artifact changed",
    );
    const consumer = await acknowledge({
      execution,
      role: "consumer-" + key,
      workflow: path,
      name: new Set(
        recoveryArtifactNames(`consumer-${key}-${execution.runAttempt}`),
      ),
    });
    records.push(lane);
    consumers.push(consumer);
    ids.add(compact.binding.artifactId);
    ids.add(consumer.id);
    uploadBindings.lanes.push({
      proof: compact.binding,
      consumer: consumer.binding,
    });
  }
  assert.equal(
    ids.size,
    1 + 2 * records.length,
    "Artifact reused across qualification roles",
  );
  return { records, uploadBindings, consumers, archive };
}

export async function createReceipt({
  ctx,
  matrix,
  needs,
  read,
  now = Date.now(),
  sleep = delay,
}) {
  read = originalAttemptReader(read);
  context(ctx);
  assert.equal(ctx.eventName, "pull_request");
  pull(ctx.event.pull_request, ctx, false);
  requireResults(needs);
  const run = await read(`/actions/runs/${ctx.runId}`);
  runIdentity(run, ctx, ctx.event.pull_request.head.repo);
  assert.equal(run.run_attempt, ctx.runAttempt);
  assert.equal(run.head_sha, ctx.event.pull_request.head.sha);
  const jobs = await receiptJobs(run, matrix, read, sleep);
  const executions = [];
  for (const job of jobs.filter((value) => value.name !== acceptance)) {
    const original = await originalExecution(job, run, read);
    executions.push({
      runAttempt: original.runAttempt,
      job: Object.fromEntries(
        [
          "name",
          "run_id",
          "head_sha",
          "runner_id",
          "started_at",
          "completed_at",
        ].map((k) => [k, original.job[k]]),
      ),
    });
  }
  const { records, uploadBindings } = await productEvidence({
    run,
    read,
    executions,
    matrix,
    now,
  });
  const executed = lanes(records, ctx, matrix);
  return {
    schemaVersion: executed.every((lane) => lane.schemaVersion === 5) ? 5 : 4,
    mode: "FULL",
    repository,
    repositoryId: ctx.repositoryId,
    runId: ctx.runId,
    runAttempt: ctx.runAttempt,
    pullRequest: ctx.event.number,
    recordedAt: new Date(now).toISOString(),
    snapshot: ctx.snapshot,
    matrix,
    jobs: jobNames(matrix),
    lanes: executed,
    uploadBindings,
    executions,
  };
}
async function newestCandidateRun(ctx, pr, read) {
  const runs = await read(
    `/actions/workflows/ci.yml/runs?event=pull_request&head_sha=${pr.head.sha}&per_page=100`,
    { refresh: true },
  );
  assert.equal(runs.total_count, runs.workflow_runs.length);
  assert.ok(runs.total_count > 0 && runs.total_count < 100);
  for (const run of runs.workflow_runs)
    assert.ok(
      run.path === workflow &&
        run.event === "pull_request" &&
        run.head_sha === pr.head.sha,
      "Ambiguous scoped CI response",
    );
  return newestMatchingCandidate(ctx, pr, runs.workflow_runs);
}

/** Reuse the same PR and repository identity rules when refreshing custody. */
export function newestMatchingCandidate(ctx, pr, runs) {
  // A fork can have no provider PR links. Keep ambiguous rows in contention,
  // and never discard a newer failed or unfinished run in favour of success.
  const candidates = runs.filter((run) => {
    if (
      (typeof run.path === "string" && run.path && run.path !== workflow) ||
      (sha(run.head_sha) && run.head_sha !== pr.head.sha) ||
      (typeof run.event === "string" &&
        run.event &&
        run.event !== "pull_request")
    )
      return false;
    if (run.pull_requests?.length) {
      if (
        run.pull_requests.every(
          (link) => positive(link?.number) && link.number !== pr.number,
        )
      )
        return false;
      assert.ok(
        run.pull_requests.some((link) => link?.number === pr.number),
        "Ambiguous PR association",
      );
    } else {
      const headId = run.head_repository?.id;
      if (positive(headId) && headId !== pr.head.repo.id) return false;
    }
    assert.ok(
      run.path === workflow &&
        run.head_sha === pr.head.sha &&
        run.event === "pull_request",
      "Ambiguous candidate in workflow inventory",
    );
    return true;
  });
  assert.ok(candidates.length, "No matching candidate run");
  assert.ok(candidates.every((run) => positive(run.id)));
  assert.equal(
    new Set(candidates.map((run) => run.id)).size,
    candidates.length,
  );
  const run = candidates.sort((a, b) => b.id - a.id)[0];
  runIdentity(run, ctx, pr.head.repo);
  assert.equal(run.head_sha, pr.head.sha);
  return run;
}

/** Reobserve after the slow proof collection, before recording a full PR result. */
export async function requireCurrentCandidate({ ctx, read }) {
  context(ctx);
  assert.equal(ctx.eventName, "pull_request");
  const original = ctx.event.pull_request;
  assert.equal(original.number, ctx.event.number);
  assert.equal(original.draft, false);
  const pr = await read(`/pulls/${original.number}`, { refresh: true });
  pull(pr, ctx, false);
  assert.equal(pr.number, original.number);
  assert.equal(pr.head.repo.id, original.head.repo.id);
  assert.equal(pr.head.repo.full_name, original.head.repo.full_name);
  assert.equal(pr.state, "open");
  assert.equal(pr.draft, false);
  const run = await newestCandidateRun(ctx, pr, read);
  assert.equal(
    run.id,
    ctx.runId,
    "A newer PR qualification superseded this run",
  );
  assert.equal(run.run_attempt, ctx.runAttempt);
  assert.equal(run.status, "in_progress");
  assert.equal(run.conclusion, null);
}

export async function selectProof({ ctx, read, now = Date.now() }) {
  context(ctx);
  assert.equal(ctx.eventName, "push");
  assert.equal(ctx.event.ref, "refs/heads/main");
  assert.equal(ctx.event.after, ctx.sha);
  assert.equal(ctx.event.repository.id, ctx.repositoryId);
  assert.equal(ctx.event.repository.full_name, repository);
  assert.equal(ctx.event.repository.default_branch, "main");
  for (const flag of ["forced", "created", "deleted"])
    assert.equal(ctx.event[flag], false);
  assert.equal(ctx.snapshot.parents.length, 2);
  assert.equal(ctx.snapshot.parents[0], ctx.event.before);
  const candidates = await read(`/commits/${ctx.sha}/pulls?per_page=100`);
  assert.ok(Array.isArray(candidates) && candidates.length < 100);
  // API 2026-03-10 omits merge_commit_sha. Like OwlAPI, bind the exact
  // commit's associated merged PR to both Git parents and repository IDs.
  const matching = candidates.filter(
    (pr) =>
      pr.merged_at &&
      pr.state === "closed" &&
      pr.base?.ref === "main" &&
      pr.base.sha === ctx.snapshot.parents[0] &&
      pr.head?.sha === ctx.snapshot.parents[1] &&
      [pr.base, pr.head].every(
        (side) =>
          side.repo?.id === ctx.repositoryId &&
          side.repo.full_name === repository,
      ),
  );
  assert.equal(matching.length, 1, "No unique ordinary merged PR");
  const pr = await read(`/pulls/${matching[0].number}`);
  pull(pr, ctx);
  assert.equal(pr.number, matching[0].number);
  assert.equal(pr.state, "closed");
  assert.ok(pr.merged_at);
  assert.equal(pr.merged, true);
  const run = await newestCandidateRun(ctx, pr, read);
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, "success");
  const latest = await read(
    `/actions/runs/${run.id}/jobs?filter=latest&per_page=100`,
  );
  assert.equal(latest.total_count, latest.jobs.length);
  const successful = latest.jobs.filter((job) => job.name === acceptance);
  assert.equal(successful.length, 1);
  const [job] = successful;
  assert.equal(job.status, "completed");
  assert.equal(job.conclusion, "success");
  const artifact = await acknowledgedArtifactReader(read, run, {
    now: () => now,
  })({
    execution: { job, runAttempt: run.run_attempt },
    role: "ci-proof",
    workflow,
    name: new Set(
      recoveryArtifactNames(`ci-proof-${run.id}-${run.run_attempt}`).map(
        (stem) => stem + ".json",
      ),
    ),
    maximum: artifactLimits.proofBytes,
  });
  assert.match(artifact.digest, /^sha256:[a-f0-9]{64}$/u);
  const created = Date.parse(artifact.created_at),
    expires = Date.parse(artifact.expires_at);
  assert.ok(
    Number.isFinite(created) &&
      created >= Date.parse(run.run_started_at) &&
      created <= Date.parse(run.updated_at),
  );
  assert.ok(Number.isFinite(expires) && expires > now);
  assert.equal(artifact.workflow_run.id, run.id);
  assert.equal(artifact.workflow_run.repository_id, ctx.repositoryId);
  assert.equal(artifact.workflow_run.head_repository_id, ctx.repositoryId);
  assert.equal(artifact.workflow_run.head_sha, pr.head.sha);
  return { pr, run, artifact };
}
export async function verifyProof({
  ctx,
  matrix,
  hosts,
  onVerifiedArtifacts,
  selection,
  receipt,
  read,
  now = Date.now(),
}) {
  read = originalAttemptReader(read);
  context(ctx);
  const selected = await selectProof({ ctx, read, now });
  equal(selected, selection, "Provider selection changed during admission");
  const { run, pr } = selected;
  assert.ok(
    [4, 5].includes(receipt.schemaVersion),
    "Obsolete aggregate proof contract",
  );
  if (receipt.schemaVersion === 5)
    assert.ok(
      receipt.lanes.every((lane) => lane.schemaVersion === 5),
      "Incomplete release-capable lanes",
    );
  assert.equal(receipt.mode, "FULL");
  assert.ok(
    Date.parse(receipt.recordedAt) >= Date.parse(run.run_started_at) &&
      Date.parse(receipt.recordedAt) <=
        Date.parse(selection.artifact.created_at),
    "Receipt timestamp is outside its producing run",
  );
  for (const [key, value] of Object.entries({
    repository,
    repositoryId: ctx.repositoryId,
    runId: run.id,
    runAttempt: run.run_attempt,
    pullRequest: pr.number,
  }))
    assert.equal(receipt[key], value);
  equal(receipt.matrix, matrix, "Resolved runtime inputs changed");
  equal(receipt.jobs, jobNames(matrix));
  equal(
    { ...receipt.snapshot, commit: ctx.sha },
    ctx.snapshot,
    "Source tree, parents or workflow changed",
  );
  const tested = await read(`/git/commits/${receipt.snapshot.commit}`);
  assert.equal(tested.sha, receipt.snapshot.commit);
  assert.equal(tested.tree.sha, ctx.snapshot.tree);
  equal(
    tested.parents.map((value) => value.sha),
    ctx.snapshot.parents,
  );
  const proofContext = {
    ...ctx,
    sha: receipt.snapshot.commit,
    snapshot: receipt.snapshot,
    runId: run.id,
    runAttempt: run.run_attempt,
  };
  lanes(receipt.lanes, proofContext, matrix);
  const jobs = inventory(
    await read(`/actions/runs/${run.id}/jobs?filter=latest&per_page=100`),
    run,
    matrix,
  );
  assert.ok(Array.isArray(receipt.executions));
  equal(
    receipt.executions.map((value) => value.job.name).sort(),
    jobNames(matrix)
      .filter((name) => name !== acceptance)
      .sort(),
    "Incomplete original execution inventory",
  );
  const byName = new Map(jobs.map((job) => [job.name, job]));
  for (const execution of receipt.executions) {
    const latest = byName.get(execution.job.name);
    assert.ok(
      sameJobExecution(execution.job, latest),
      "Original execution changed",
    );
    await verifyProducingAttempt(latest, execution.runAttempt, run, read);
  }
  assert.equal(hosts.length, matrix.os.length);
  for (const lane of matrix.os) {
    const matches = hosts.filter((host) => host.lane === lane);
    assert.equal(
      matches.length,
      1,
      "Missing or duplicate hosted platform probe",
    );
    assertHostedPlatform(matches[0], lane);
  }
  // Each original lane already met the same platform/runtime contract above.
  // A newly allocated observer need not share its incidental image build.
  assert.equal(
    receipt.uploadBindings?.schemaVersion,
    1,
    "Missing original upload bindings",
  );
  const product = await productEvidence({
    run,
    read,
    executions: receipt.executions,
    matrix,
    now,
    receipt,
  });
  equal(
    product.uploadBindings,
    receipt.uploadBindings,
    "Original upload binding changed",
  );
  const final = await read(`/actions/runs/${run.id}`);
  for (const key of ["id", "run_attempt", "head_sha", "path", "status"])
    assert.equal(final[key], run[key]);
  assert.equal(final.conclusion, "success");
  const artifact = await read(`/actions/artifacts/${selection.artifact.id}`);
  assert.equal(artifact.expired, false);
  assert.ok(Date.parse(artifact.expires_at) > now);
  for (const key of ["id", "name", "digest", "size_in_bytes", "workflow_run"])
    assert.deepEqual(artifact[key], selection.artifact[key]);
  onVerifiedArtifacts?.(product);
  return {
    mode: "REUSED",
    sourceRun: run.id,
    sourceAttempt: run.run_attempt,
    sourceCommit: receipt.snapshot.commit,
    json: "REUSED",
    artifactId: selection.artifact.id,
    artifactDigest: selection.artifact.digest,
  };
}
