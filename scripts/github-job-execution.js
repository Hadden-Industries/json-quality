// SPDX-License-Identifier: AGPL-3.0-only
// From OwlAPI 2f2dc35d974f31a7098895b9b8cbc22fb1ec6bc4 (source register).
import assert from "node:assert/strict";
import { artifactLimits } from "./artifact-policy.js";
import { isDeepStrictEqual } from "node:util";

const positiveId = (value) => Number.isSafeInteger(value) && value > 0;
const executionIdentity = (job) => {
  const started = Date.parse(job?.started_at);
  const completed = Date.parse(job?.completed_at);
  return job &&
    typeof job.name === "string" &&
    job.name.length > 0 &&
    positiveId(job.run_id) &&
    /^[a-f0-9]{40}$/u.test(job.head_sha ?? "") &&
    positiveId(job.runner_id) &&
    Number.isFinite(started) &&
    Number.isFinite(completed) &&
    completed >= started
    ? [job.name, job.run_id, job.head_sha, job.runner_id, started, completed]
    : null;
};

/** Compare authenticated job executions, not GitHub's mutable attempt/job/check
 * labels: partial reruns can copy retained jobs with new IDs and attempt labels.
 * Missing execution identity throws, so inequality cannot turn an unknown
 * execution into proof of a new producer. Callers must separately authenticate
 * complete inventories, success and the claimed producing attempt.
 */
export const sameJobExecution = (first, second) => {
  const identity = executionIdentity(first);
  const other = executionIdentity(second);
  if (identity === null || other === null)
    throw new Error("Native job execution identity is unavailable.");
  return isDeepStrictEqual(identity, other);
};

// Only this admission owns these responses. Registration polling explicitly
// refreshes the current attempt before any completed predecessor can be used.
const indexed = Symbol("indexed attempt reader");
export function originalAttemptReader(read) {
  if (read[indexed]) return read;
  const attempts = new Map();
  const checks = new Map();
  const request = async (path, options) => {
    const match =
      /^\/actions\/runs\/(\d+)\/attempts\/(\d+)\/jobs\?per_page=100$/u.exec(
        path,
      );
    // Share only completed successful checks and their bounded annotation
    // pages. Artifact availability, ref and run barriers always bypass this map.
    if (
      /^\/check-runs\/\d+(?:\/annotations\?per_page=100&page=\d+)?$/u.test(path)
    ) {
      if (checks.has(path)) return checks.get(path);
      const value = await read(path, options);
      if (
        Array.isArray(value) ||
        (value.status === "completed" && value.conclusion === "success")
      )
        checks.set(path, value);
      return value;
    }
    if (!match) return read(path, options);
    if (!attempts.has(path) || options?.refresh) {
      const inventory = await read(path, options);
      const { jobs, total_count } = inventory;
      assert.equal(total_count, jobs.length, "Incomplete original job roster");
      const byName = new Map(jobs.map((job) => [job.name, job]));
      assert.equal(byName.size, jobs.length, "Duplicate original jobs");
      assert.equal(new Set(jobs.map((job) => job.id)).size, jobs.length);
      const head = jobs[0]?.head_sha;
      assert.ok(
        jobs.every(
          (job) =>
            job.run_id === Number(match[1]) &&
            job.run_attempt === Number(match[2]) &&
            job.head_sha === head &&
            positiveId(job.id),
        ),
      );
      attempts.set(path, { ...inventory, head, byName });
    }
    return attempts.get(path);
  };
  request[indexed] = true;
  return request;
}

/** Locate the first matching successful execution, including copied jobs whose
 * displayed attempt, job ID and check-run URL have changed on a partial rerun. */
export async function originalExecution(job, run, read) {
  assert.ok(
    positiveId(run.run_attempt) && run.run_attempt <= artifactLimits.attempts,
  );
  const history = originalAttemptReader(read);
  let producer;
  for (let attempt = 1; attempt <= run.run_attempt; attempt++) {
    const { head, byName } = await history(
      `/actions/runs/${run.id}/attempts/${attempt}/jobs?per_page=100`,
    );
    if (byName.size) assert.equal(head, run.head_sha);
    const original = byName.get(job.name);
    if (!original) continue;
    if (original.conclusion === "skipped") {
      assert.ok(!producer, "A later skipped job superseded this execution");
      continue;
    }
    if (sameJobExecution(original, job)) {
      assert.equal(original.status, "completed");
      assert.equal(original.conclusion, "success");
      if (Object.hasOwn(job, "labels"))
        assert.deepEqual(
          original.labels,
          job.labels,
          "Original runner labels changed",
        );
      producer ??= { runAttempt: attempt, job: original };
    } else assert.ok(!producer, "A later job superseded this execution");
  }
  if (producer) return producer;
  throw new Error("No authenticated original job execution");
}
