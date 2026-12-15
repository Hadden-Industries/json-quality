// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from Hadden-Industries/markdown-quality v4.0.1 release-job-artifacts.js.
import assert from "node:assert/strict";
import { join } from "node:path";
import {
  recoveryArtifactNames,
  regularBytes,
  sha256,
} from "./release-records.js";
import { repository } from "./release-identity.js";
import { createQualificationReader } from "./github-evidence.js";
import {
  originalExecution,
  originalAttemptReader,
  registeredProducer,
} from "./github-job-execution.js";
import { acknowledgedArtifactReader } from "./artifact-upload-binding.js";
import { downloadEvidence } from "./download-evidence.js";
import { budgets } from "./qualification-budgets.js";
import {
  releaseTransportMaximumBytes,
  verifyManifest,
  verifyRun,
} from "./release-contract.js";
import { releaseCommit } from "./release-promotion-evidence.js";

/** Both local preparation and hosted assembly authenticate the selected
 * attempt's original producer, including a retained job after a partial rerun. */
export async function acquireQualificationProducer(
  { observed, acquire },
  scratch,
  manifestSha256,
) {
  const reused = observed.jobs.jobs.some(
    (job) => job.name === "product" && job.conclusion === "skipped",
  );
  const downloaded = await acquire(
    reused ? "resolve" : "product / Reference producer",
    "qualified-producer",
    scratch,
    reused ? observed.run.path : ".github/workflows/qualification.yml",
  );
  const bytes = regularBytes(
    join(downloaded.directory, "release-manifest.json"),
  );
  assert.equal(
    sha256(bytes),
    manifestSha256,
    "Qualified producer manifest bytes differ",
  );
  const release = verifyManifest(JSON.parse(bytes));
  assert.equal(!!release.promotion, reused);
  verifyRun(observed, "qualification", releaseCommit(release), release.matrix, {
    reusedQualification: reused,
  });
  assert.ok(
    release.schemaVersion >= 7,
    "Historical candidates cannot authorize new staging",
  );
  return { release, reused, downloaded };
}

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
    sleep,
  } = {},
) {
  assert.ok(
    [
      "release-qualification.yml",
      "release-registry.yml",
      "restore-rehearsal.yml",
    ].includes(workflow),
  );
  assert.match(String(runId), /^[1-9]\d{0,15}$/u);
  assert.match(String(attempt), /^[1-9]\d*$/u);
  const base = `/actions/runs/${runId}`;
  read = originalAttemptReader(read);
  // An owner can approve an earlier completed attempt. Hold the mutable
  // latest view separately so a concurrent rerun cannot move the goalposts.
  const latest = await read(base);
  const run = active ? latest : await read(`${base}/attempts/${attempt}`);
  assert.equal(run.id, Number(runId));
  assert.equal(run.run_attempt, Number(attempt));
  assert.ok(
    Number.isSafeInteger(latest.run_attempt) &&
      latest.run_attempt >= run.run_attempt,
  );
  for (const field of ["id", "head_sha", "path", "event", "head_branch"])
    assert.equal(
      latest[field],
      run[field],
      "Selected attempt differs from run identity",
    );
  assert.equal(latest.repository.id, run.repository.id);
  assert.equal(latest.head_repository.id, run.head_repository.id);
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
    assert.equal(latest.status, "completed");
    if (latest.run_attempt === run.run_attempt) {
      assert.equal(latest.conclusion, run.conclusion);
      assert.equal(latest.check_suite_id, run.check_suite_id);
    }
    assert.equal(run.status, "completed");
    assert.equal(run.conclusion, "success");
  }
  const rosterPath = `${base}/attempts/${attempt}/jobs?per_page=100`;
  const roster = await read(rosterPath);
  if (!active || roster.jobs.length) assert.equal(roster.head, run.head_sha);
  const observed = {
    run,
    jobs: { jobs: roster.jobs, total_count: roster.total_count },
  };
  const acknowledge = acknowledgedArtifactReader(read, run, { now });
  async function acquire(jobName, role, root, producerWorkflow = run.path) {
    const current = active
      ? await registeredProducer(run, jobName, read, { now, deadline, sleep })
      : roster.byName.get(jobName);
    if (active) {
      const { jobs, total_count } = await read(rosterPath);
      observed.jobs = { jobs, total_count };
    }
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
      originalJob: execution.job,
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
        latest[key],
        "Producing run changed during collection",
      );
  }
  // originalExecution has already read these closed rosters. Reuse its
  // attempt cache even when a complete rerun superseded every upload.
  async function earlierJobs() {
    const previous = [];
    for (let n = 1; n < run.run_attempt; n++)
      previous.push(await read(`${base}/attempts/${n}/jobs?per_page=100`));
    return previous;
  }
  return { observed, acquire, recheck, earlierJobs };
}
