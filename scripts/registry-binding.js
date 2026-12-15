// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { recoveryArtifactNames } from "./release-records.js";
import { repository } from "./release-identity.js";
import { sameJobExecution } from "./github-job-execution.js";

/** A signed checkpoint carries the original successful job, even if a later attempt displayed new IDs. */
export function verifyRegistryBinding(identity, job, run, selected = job) {
  if (selected.run_attempt !== job.run_attempt)
    assert.ok(
      selected.run_attempt > job.run_attempt &&
        selected.status === "completed" &&
        selected.conclusion === "success" &&
        sameJobExecution(job, selected),
      "Selected job differs from the original registry execution",
    );
  else assert.equal(selected.id, job.id);
  const { binding } = identity;
  assert.equal(binding.schemaVersion, 1);
  assert.equal(binding.workflow, ".github/workflows/release-registry.yml");
  assert.equal(binding.runWorkflow, run.path);
  assert.equal(binding.workflow, run.path);
  assert.equal(binding.repository, repository);
  assert.equal(binding.repositoryId, run.repository.id);
  assert.equal(binding.headRepositoryId, run.repository.id);
  assert.equal(binding.headSha, run.head_sha);
  assert.equal(binding.checkSuiteId, run.check_suite_id);
  assert.equal(binding.runId, run.id);
  assert.equal(binding.runId, identity.run);
  assert.equal(binding.attempt, identity.attempt);
  assert.equal(binding.attempt, run.run_attempt);
  assert.equal(binding.jobId, job.id);
  assert.equal(binding.jobName, job.name);
  assert.equal(
    job.check_run_url,
    `https://api.github.com/repos/${repository}/check-runs/${binding.checkRunId}`,
  );
  assert.equal(binding.artifactId, identity.id);
  assert.equal(binding.artifactDigest, identity.digest);
  assert.equal(binding.name, identity.name);
  assert.ok(
    recoveryArtifactNames(binding.role + "-" + identity.attempt).includes(
      identity.name,
    ),
  );
}
