// SPDX-License-Identifier: AGPL-3.0-only
// Original-attempt scenarios adapted from Hadden-Industries/markdown-quality v4.0.1.
import assert from "node:assert/strict";
import test from "node:test";
import { producedArtifacts } from "../scripts/release-job-artifacts.js";
import { reopenRegistryArtifact } from "../scripts/qualified-release-checkpoint.js";
import { uploadNotice } from "../scripts/artifact-upload-binding.js";
import { recoverableUpload } from "../scripts/upload-evidence.js";
import { qualifiedCiFixture, fixtureCheck } from "./ci-proof-fixture.js";

const path = ".github/workflows/release-registry.yml";
const role = "registry-windows-2025-26.13.1";
const name = "registry (windows-2025, 26.13.1)";
const digest = "sha256:" + "a".repeat(64);

test("an interrupted registry upload acknowledges its one reconciled transport", async () => {
  let effects = 0;
  const accepted = await recoverableUpload({
    name: role + "-1",
    sha256: digest,
    size: 103,
    upload: async () => {
      effects++;
      throw Object.assign(new Error("lost reply"), { code: "ECONNRESET" });
    },
    lookup: async () => [{ id: 719, digest, size: 103 }],
  });
  assert.equal(accepted.reconciled, true);
  const notice = uploadNotice({
    PRODUCER_ARTIFACT_ID: String(accepted.id),
    PRODUCER_ARTIFACT_DIGEST: accepted.digest,
    PRODUCER_WORKFLOW: path,
    PRODUCER_ARTIFACT_ROLE: role,
    GITHUB_RUN_ID: "71",
    GITHUB_RUN_ATTEMPT: "1",
    PRODUCER_CHECK_RUN_ID: "31",
  });
  assert.equal(
    notice,
    `::notice file=.github/workflows/release-registry.yml,line=1,title=json-quality-native-artifact-v1::{"artifactDigest":"${digest}","artifactId":719,"attempt":1,"checkRunId":31,"role":"registry-windows-2025-26.13.1","runId":71}`,
  );
  assert.equal(effects, 1);
});

// Provider responses are deliberately independent of the notice encoder. Only
// the authenticated first check is available, never the displayed copy.
function registry() {
  const f = qualifiedCiFixture(2);
  const run = {
    ...f.run,
    event: "workflow_dispatch",
    path,
    head_branch: "main",
  };
  const original = { ...run, run_attempt: 1, check_suite_id: 41 };
  const job = {
    ...f.jobs[0],
    name,
    run_attempt: 1,
    id: 31,
    check_run_url: `https://api.github.com/repos/${f.main.repository}/check-runs/31`,
  };
  const latest = {
    ...job,
    id: 44,
    run_attempt: 2,
    check_run_url: `https://api.github.com/repos/${f.main.repository}/check-runs/44`,
  };
  const artifact = {
    ...f.artifact,
    id: 719,
    name: role + "-1-recovery-2",
    size_in_bytes: 103,
  };
  const check = fixtureCheck(original, job, false, [[role, path, artifact]]);
  const notices = fixtureCheck(original, job, true, [[role, path, artifact]]);
  const roster = { jobs: [job], total_count: 1 };
  const requested = [];
  const data = {
    run,
    original,
    latest,
    artifact,
    check,
    notices,
    roster,
    requested,
  };
  return {
    ...data,
    collect: () =>
      producedArtifacts(71, 2, "release-registry.yml", {
        environment: { GITHUB_REPOSITORY_ID: "11" },
        now: () => f.now,
        read: async (route) => {
          const response = {
            "/actions/runs/71": run,
            "/actions/runs/71/attempts/1": original,
            "/actions/runs/71/attempts/1/jobs?per_page=100": roster,
            "/actions/runs/71/attempts/2/jobs?per_page=100": {
              jobs: [latest],
              total_count: 1,
            },
            "/check-runs/31": check,
            "/check-runs/31/annotations?per_page=100&page=1": notices,
            "/actions/artifacts/719": artifact,
          }[route];
          if (!response) throw new Error("Unexpected route " + route);
          return structuredClone(response);
        },
        download: async ({ id, expectedArtifact }) =>
          requested.push([id, expectedArtifact.digest]),
      }),
  };
}

test("registry collection resolves the original suite and holds on a subsequent rerun", async () => {
  const f = registry();
  const { acquire, recheck } = await f.collect();
  const { identity } = await acquire(name, role, "fixture");
  assert.equal(identity.attempt, 1);
  assert.equal(identity.binding.jobId, 31);
  assert.equal(identity.binding.checkSuiteId, 41);
  assert.equal(identity.binding.size, 103);
  assert.deepEqual(f.requested, [[719, digest]]);
  await recheck();
  f.run.run_attempt++;
  await assert.rejects(recheck(), /changed during collection/u);
});

test("checkpoint acquisition retains the original registry check and exact ID through a partial rerun", async () => {
  const f = registry();
  const { acquire, observed } = await f.collect();
  const { identity } = await acquire(name, role, "fixture");
  let downloads = 0;
  const reopen = () =>
    reopenRegistryArtifact(
      observed,
      { registry: { run: "71" }, artifacts: [identity] },
      { schemaVersion: 5 },
      name,
      role,
      "scratch",
      {
        observe: () => ({ run: f.original, jobs: f.roster }),
        read: (route) => {
          assert.equal(route, "actions/artifacts/719");
          return f.artifact;
        },
        acquire: (run, attempt, stem, root, { listedArtifacts }) => {
          assert.deepEqual(
            [run, attempt, stem, root, listedArtifacts],
            ["71", 1, role + "-1", "scratch", [f.artifact]],
          );
          downloads++;
          return {
            identity: {
              id: 719,
              name: f.artifact.name,
              digest,
              run: 71,
              attempt: 1,
            },
          };
        },
      },
    );
  assert.deepEqual(reopen().identity, identity);
  f.artifact.id++;
  assert.throws(reopen);
  assert.equal(downloads, 1);
});

test("incomplete or conflicting original registry evidence stops before download", async () => {
  for (const change of [
    (f) => f.roster.total_count++,
    (f) => (f.roster.jobs[0].head_sha = "b".repeat(40)),
    (f) => (f.latest.conclusion = "failure"),
    (f) => f.check.app.id++,
    (f) => f.check.check_suite.id++,
    (f) => (f.check.details_url += "1"),
    (f) => (f.check.head_sha = "e".repeat(40)),
    (f) => (f.check.output.annotations_count = 1001),
    (f) => f.notices.pop(),
    (f) => (f.notices[0].path = ".github/workflows/ci.yml"),
    (f) =>
      (f.notices[0].message = f.notices[0].message.replace(
        '"attempt":1',
        '"attempt":2',
      )),
    (f) =>
      (f.notices[0].message = f.notices[0].message.replace(
        '{"',
        '{"attempt":1,"',
      )),
    (f) => {
      f.notices.push(f.notices[0]);
      f.check.output.annotations_count++;
    },
    (f) => (f.artifact.expired = true),
    (f) => (f.artifact.expires_at = "2000-01-01T00:00:00Z"),
    (f) => (f.artifact.name += "1"),
    (f) => f.artifact.id++,
    (f) => (f.artifact.digest = "sha256:" + "b".repeat(64)),
    (f) => f.artifact.workflow_run.head_repository_id++,
  ]) {
    const fixture = registry();
    change(fixture);
    await assert.rejects(
      async () => {
        const { acquire } = await fixture.collect();
        await acquire(name, role, "fixture");
      },
      fixture.artifact.expired
        ? { code: "EVIDENCE_ARTIFACT_EXPIRED" }
        : assert.AssertionError,
      String(change),
    );
    assert.deepEqual(fixture.requested, []);
  }
});
