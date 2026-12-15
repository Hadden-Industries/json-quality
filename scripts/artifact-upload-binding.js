// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from Hadden-Industries/markdown-quality v4.0.1.
/** Match retained artifacts to the native upload acknowledgement of the original job. */
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { artifactLimits } from "./artifact-policy.js";
import { repository } from "./release-identity.js";
import {
  originalAttemptReader,
  originalExecution,
} from "./github-job-execution.js";

const noticeTitle = "json-quality-native-artifact-v1";
const workflows = new Set([
  ".github/workflows/ci.yml",
  ".github/workflows/native-producer.yml",
  ".github/workflows/native.yml",
  ".github/workflows/main-qualification.yml",
  ".github/workflows/qualification.yml",
  ".github/workflows/release-qualification.yml",
  ".github/workflows/release-registry.yml",
  ".github/workflows/restore-rehearsal.yml",
]);
const typedDigest = /^sha256:[a-f0-9]{64}$/u;
const roleName = /^[a-z0-9][a-z0-9.-]{0,150}$/u;
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const checkPrefix = `https://api.github.com/repos/${repository}/check-runs/`;

function numeric(text) {
  assert.match(text, /^[1-9]\d{0,15}$/u);
  const number = Number(text);
  assert.ok(positive(number));
  return number;
}

export function uploadNotice(environment) {
  const { PRODUCER_ARTIFACT_ROLE: role, PRODUCER_WORKFLOW: path } = environment;
  assert.ok(workflows.has(path));
  assert.match(role, roleName);
  const raw = environment.PRODUCER_ARTIFACT_DIGEST;
  assert.match(raw, /^(?:sha256:)?[a-f0-9]{64}$/u);
  const pointer = {
    artifactDigest: raw.startsWith("sha256:") ? raw : "sha256:" + raw,
    artifactId: numeric(environment.PRODUCER_ARTIFACT_ID),
    attempt: numeric(environment.GITHUB_RUN_ATTEMPT),
    checkRunId: numeric(environment.PRODUCER_CHECK_RUN_ID),
    role,
    runId: numeric(environment.GITHUB_RUN_ID),
  };
  return `::notice file=${path},line=1,title=${noticeTitle}::${JSON.stringify(pointer)}`;
}

async function readOriginalExecution(run, execution, read) {
  const attempt = execution.runAttempt;
  assert.ok(positive(attempt) && attempt <= run.run_attempt);
  const { job, runAttempt } = await originalExecution(execution.job, run, read);
  assert.equal(
    runAttempt,
    attempt,
    "Retained job was relabelled as a new producer",
  );
  assert.equal(job.run_id, run.id);
  assert.equal(job.run_attempt, attempt);
  assert.equal(job.head_sha, run.head_sha);
  assert.equal(job.status, "completed");
  assert.equal(job.conclusion, "success");
  assert.ok(positive(job.id));
  assert.ok(job.check_run_url?.startsWith(checkPrefix));
  return { job, checkId: numeric(job.check_run_url.slice(checkPrefix.length)) };
}

async function checkNotices(run, job, checkId, read) {
  const check = await read(`/check-runs/${checkId}`);
  // PR runs 44118668668 (JSON) and 48022924560 (Markdown) report the PR
  // head on the run, job and check. The tested merge commit is checked
  // independently against its Git tree and ordered parents by verifyProof.
  assert.ok(positive(run.check_suite_id));
  assert.deepEqual(
    [
      check.id,
      check.app?.id,
      check.check_suite?.id,
      check.head_sha,
      check.details_url,
      check.status,
      check.conclusion,
    ],
    [
      checkId,
      15368,
      run.check_suite_id,
      job.head_sha,
      `https://github.com/${repository}/actions/runs/${run.id}/job/${job.id}`,
      "completed",
      "success",
    ],
    "Native artifact check belongs to another job execution",
  );
  const count = check.output.annotations_count;
  const pageSize = artifactLimits.acknowledgementPageSize;
  assert.ok(
    Number.isSafeInteger(count) &&
      count >= 0 &&
      count <= pageSize * artifactLimits.acknowledgementPages,
  );
  const notices = [];
  for (let offset = 0; offset < count; offset += pageSize) {
    const rows = await read(
      `/check-runs/${checkId}/annotations?per_page=${pageSize}&page=${offset / pageSize + 1}`,
    );
    assert.ok(
      Array.isArray(rows) && rows.length === Math.min(pageSize, count - offset),
      "Incomplete original check annotation roster",
    );
    notices.push(...rows.filter(({ title }) => title === noticeTitle));
  }
  return notices;
}

function readExpectedNotice(notice, run, job, checkId, workflow) {
  assert.equal(notice.annotation_level, "notice");
  assert.equal(notice.path, workflow);
  assert.equal(notice.start_line, 1);
  assert.equal(notice.end_line, 1);
  assert.equal(notice.start_column ?? null, null);
  assert.equal(notice.end_column ?? null, null);
  assert.ok(typeof notice.message === "string" && notice.message.length <= 640);
  const pointer = JSON.parse(notice.message);
  assert.deepEqual(Object.keys(pointer).sort(), [
    "artifactDigest",
    "artifactId",
    "attempt",
    "checkRunId",
    "role",
    "runId",
  ]);
  assert.equal(notice.message.match(/"\s*:/gu)?.length, 6);
  assert.match(pointer.artifactDigest, typedDigest);
  assert.match(pointer.role, roleName);
  assert.ok(positive(pointer.artifactId));
  assert.deepEqual(
    [pointer.runId, pointer.attempt, pointer.checkRunId],
    [run.id, job.run_attempt, checkId],
    "Native upload acknowledgement names another run, attempt or check",
  );
  return pointer;
}

/** A native check selects its exact ID even if the run has other same-name artifacts.
 * The caller must independently verify the downloaded bytes.
 */
export function acknowledgedArtifactReader(read, run, { now = Date.now } = {}) {
  const checks = new Map();
  const runs = new Map([[run.run_attempt, run]]);
  const cached = originalAttemptReader(read);
  assert.ok(
    positive(run.id) &&
      positive(run.repository.id) &&
      positive(run.head_repository.id),
  );
  assert.equal(run.repository.full_name, repository);
  assert.ok(workflows.has(run.path));
  return async ({
    execution,
    role,
    workflow,
    name,
    maximum = artifactLimits.payloadBytes,
    onOriginalJob,
    retainedProof,
  }) => {
    assert.ok(workflows.has(workflow));
    assert.match(role, roleName);
    const { job, checkId } = await readOriginalExecution(
      run,
      execution,
      cached,
    );
    if (!runs.has(job.run_attempt)) {
      const original = await read(
        `/actions/runs/${run.id}/attempts/${job.run_attempt}`,
      );
      for (const field of ["id", "path", "event", "head_sha"])
        assert.equal(original[field], run[field]);
      assert.equal(original.repository.id, run.repository.id);
      assert.equal(original.head_repository.id, run.head_repository.id);
      assert.equal(original.run_attempt, job.run_attempt);
      runs.set(job.run_attempt, original);
    }
    const original = runs.get(job.run_attempt);
    if (!checks.has(checkId))
      checks.set(checkId, {
        jobId: job.id,
        notices: checkNotices(original, job, checkId, read),
      });
    assert.equal(
      checks.get(checkId).jobId,
      job.id,
      "A check cannot belong to two jobs",
    );
    const bindings = (await checks.get(checkId).notices).map((notice) =>
      readExpectedNotice(notice, run, job, checkId, workflow),
    );
    assert.equal(
      new Set(bindings.map((value) => value.role)).size,
      bindings.length,
      "Conflicting native upload acknowledgement roles",
    );
    assert.equal(
      new Set(bindings.map((value) => value.artifactId)).size,
      bindings.length,
      "One native upload cannot acknowledge two artifact roles",
    );
    const selected = bindings.find((value) => value.role === role);
    assert.ok(selected, "Missing native upload acknowledgement for " + role);
    // Only one-day compact lane receipts are embedded in the aggregate.
    // Authenticate their exact original serialization against the live check.
    if (retainedProof) {
      assert.ok(
        role.startsWith("ci-lane-") && run.path === ".github/workflows/ci.yml",
      );
      assert.ok(Buffer.isBuffer(retainedProof.bytes));
      assert.ok(
        retainedProof.bytes.length > 0 &&
          retainedProof.bytes.length <= artifactLimits.proofBytes,
      );
      assert.equal(
        hash(retainedProof.bytes),
        selected.artifactDigest,
        "Embedded lane digest differs",
      );
      assert.ok(name instanceof Set && name.has(retainedProof.name));
      return {
        binding: binding(retainedProof.name, retainedProof.bytes.length),
      };
    }
    const artifact = await read(`/actions/artifacts/${selected.artifactId}`);
    assert.equal(artifact.id, selected.artifactId);
    assert.equal(
      artifact.digest,
      selected.artifactDigest,
      "Artifact digest differs from its native upload acknowledgement",
    );
    assert.ok(
      typeof name === "string"
        ? artifact.name === name
        : name instanceof Set
          ? name.has(artifact.name)
          : name.test(artifact.name),
      "Artifact name differs from the native producer role",
    );
    assert.ok(
      positive(artifact.size_in_bytes) &&
        artifact.size_in_bytes <= maximum + artifactLimits.envelopeBytes,
    );
    if (artifact.expired)
      throw Object.assign(new Error("The acknowledged artifact expired"), {
        code: "EVIDENCE_ARTIFACT_EXPIRED",
      });
    assert.equal(artifact.expired, false);
    assert.ok(Date.parse(artifact.expires_at) > now());
    assert.deepEqual(
      [
        artifact.workflow_run.id,
        artifact.workflow_run.repository_id,
        artifact.workflow_run.head_repository_id,
        artifact.workflow_run.head_sha,
      ],
      [run.id, run.repository.id, run.head_repository.id, job.head_sha],
      "Acknowledged artifact belongs to another run or repository",
    );
    onOriginalJob?.(job);
    return {
      ...artifact,
      binding: binding(artifact.name, artifact.size_in_bytes),
    };
    function binding(artifactName, size) {
      return {
        schemaVersion: 1,
        ...selected,
        repository,
        repositoryId: run.repository.id,
        headRepositoryId: run.head_repository.id,
        headSha: job.head_sha,
        workflow,
        runWorkflow: run.path,
        jobId: job.id,
        jobName: job.name,
        name: artifactName,
        checkSuiteId: original.check_suite_id,
        size,
      };
    }
  };
}

const hash = (bytes) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/** Validate a raw compact upload before decoding its receipt. */
export async function readRawProof(
  artifact,
  read,
  { originalBytes = false } = {},
) {
  assert.equal(artifact.expired, false);
  assert.match(artifact.digest, /^sha256:[a-f0-9]{64}$/u);
  assert.ok(
    artifact.size_in_bytes > 0 &&
      artifact.size_in_bytes <= artifactLimits.proofBytes,
  );
  const bytes = await read(`/actions/artifacts/${artifact.id}/zip`, {
    raw: true,
    maximumBytes: artifactLimits.proofBytes,
  });
  assert.equal(bytes.length, artifact.size_in_bytes);
  assert.equal(hash(bytes), artifact.digest, "Artifact digest mismatch");
  const receipt = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes),
  );
  return originalBytes ? { receipt, bytes } : receipt;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(uploadNotice(process.env));
