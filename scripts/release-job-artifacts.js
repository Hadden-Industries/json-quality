// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from Hadden-Industries/markdown-quality v4.0.1 release-job-artifacts.js.
import assert from "node:assert/strict";
import { join } from "node:path";
import { recoveryArtifactNames } from "./release-records.js";
import { repository } from "./release-identity.js";
import { createQualificationReader } from "./github-evidence.js";
import {
  originalExecution,
  originalAttemptReader,
} from "./github-job-execution.js";
import { acknowledgedArtifactReader } from "./artifact-upload-binding.js";
import { downloadEvidence } from "./download-evidence.js";
import { budgets } from "./qualification-budgets.js";
import { releaseTransportMaximumBytes } from "./release-contract.js";

/** Only successful qualification and registry producers use this path.
 * Admission receipts, historical inspection and writers have distinct contracts. */
export async function producedArtifacts(
  runId,
  attempt,
  workflow,
  {
    environment = process.env,
    now = () => Math.floor(performance.timeOrigin + performance.now()),
    deadline = now() + budgets.collection,
    read = createQualificationReader(environment.GH_TOKEN, { now, deadline }),
    download = downloadEvidence,
    active = false,
  } = {},
) {
  assert.ok(
    ["release-qualification.yml", "release-registry.yml"].includes(workflow),
  );
  assert.match(String(runId), /^[1-9]\d{0,15}$/u);
  assert.match(String(attempt), /^[1-9]\d*$/u);
  const base = `/actions/runs/${runId}`;
  read = originalAttemptReader(read);
  const run = await read(base);
  assert.equal(run.id, Number(runId));
  assert.equal(run.run_attempt, Number(attempt));
  assert.equal(run.path, ".github/workflows/" + workflow);
  assert.equal(run.repository.id, Number(environment.GITHUB_REPOSITORY_ID));
  assert.equal(run.head_repository.id, run.repository.id);
  assert.equal(run.head_repository.full_name, repository);
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.head_branch, "main");
  if (active) {
    assert.equal(run.id, Number(environment.GITHUB_RUN_ID));
    assert.equal(run.head_sha, environment.GITHUB_SHA);
  } else {
    assert.equal(run.status, "completed");
    assert.equal(run.conclusion, "success");
  }
  const { jobs, total_count, byName, head } = await read(
    `${base}/attempts/${attempt}/jobs?per_page=100`,
  );
  assert.equal(head, run.head_sha);
  const acknowledge = acknowledgedArtifactReader(read, run, { now });
  async function acquire(jobName, role, root, producerWorkflow = run.path) {
    const current = byName.get(jobName);
    assert.equal(current?.status, "completed");
    assert.equal(current.conclusion, "success");
    const execution = await originalExecution(current, run, read);
    const stem = role + "-" + execution.runAttempt;
    const artifact = await acknowledge({
      execution,
      role,
      workflow: producerWorkflow,
      name: new Set(recoveryArtifactNames(stem)),
      maximum: releaseTransportMaximumBytes,
    });
    assert.ok(
      artifact.size_in_bytes <= releaseTransportMaximumBytes,
      "Release artifact transport exceeds bound",
    );
    const directory = join(root, stem);
    await download({
      id: artifact.id,
      expectedArtifact: artifact,
      destination: directory,
      read,
      deadline,
      now,
      runId: run.id,
      repositoryId: run.repository.id,
      headSha: run.head_sha,
      maximum: releaseTransportMaximumBytes,
    });
    return {
      directory,
      identity: {
        id: artifact.id,
        name: artifact.name,
        digest: artifact.digest,
        attempt: execution.runAttempt,
        run: run.id,
        binding: artifact.binding,
      },
    };
  }
  async function recheck() {
    const last = await read(base);
    for (const key of [
      "id",
      "run_attempt",
      "head_sha",
      "path",
      "status",
      "conclusion",
    ])
      assert.equal(
        last[key],
        run[key],
        "Producing run changed during collection",
      );
  }
  return { observed: { run, jobs: { jobs, total_count } }, acquire, recheck };
}
