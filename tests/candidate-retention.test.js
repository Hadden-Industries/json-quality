// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { retainLatestCandidate } from "../scripts/candidate-retention.js";
import { createReceipt } from "../scripts/ci-proof.js";
import { sha256 } from "../scripts/release-records.js";
import { qualifiedCiFixture } from "./ci-proof-fixture.js";

async function retentionWorld() {
  const f = qualifiedCiFixture(2);
  for (const lane of f.records) {
    lane.schemaVersion = 5;
    lane.releaseEvidence = { manifestSha256: "b".repeat(64) };
  }
  const receipt = await createReceipt({
    ctx: f.ctx,
    matrix: f.matrix,
    records: f.records,
    needs: f.needs,
    read: f.read,
    now: f.now - 1000,
    sleep: async () => {},
  });
  const bytes = Buffer.from(JSON.stringify(receipt));
  Object.assign(f.artifact, {
    digest: `sha256:${sha256(bytes)}`,
    size_in_bytes: bytes.length,
  });
  const expires_at = new Date(f.now + 3600000).toISOString();
  const artifacts = [
    f.artifact,
    { ...f.records[0].transport, expired: false, expires_at },
    ...f.consumers.map((consumer) => ({ ...consumer, expires_at })),
    ...[
      "qualified-producer-1",
      "consumer-ubuntu-26.04-26.13.1-1-recovery-3",
      "ci-proof-60-1-recovery-2.json",
    ].map((name, index) => ({
      id: 900 + index,
      name,
      expired: false,
      digest: `sha256:${"d".repeat(64)}`,
      size_in_bytes: 123,
      workflow_run: { id: 60 },
    })),
    {
      id: 910,
      name: "qualified-producer-1",
      expired: false,
      workflow_run: { id: 50 },
    },
    {
      id: 920,
      name: "native-linux-full-1",
      expired: false,
      workflow_run: { id: 60 },
    },
  ];
  const runs = [
    f.run,
    { ...f.run, id: 60 },
    { ...f.run, id: 50, head_sha: "e".repeat(40) },
  ];
  const state = { mainMoved: false, activeRelease: false, incomplete: false };
  const attempts = new Map();
  const jobReads = [];
  let inventoryReads = 0;
  let mainReads = 0;
  const read = async (path, options) => {
    if (path === "/git/ref/heads/main")
      return {
        object: {
          sha: state.mainMoved && ++mainReads > 1 ? "f".repeat(40) : f.main.sha,
        },
      };
    if (path === "/actions/artifacts/501/zip") return bytes;
    if (path === "/actions/artifacts?per_page=100&page=1")
      return {
        total_count: artifacts.length + Number(state.incomplete),
        artifacts,
      };
    if (path === "/actions/runs?per_page=100&page=1") {
      state.onInventory?.(++inventoryReads);
      const selected = state.activeRelease
        ? [
            ...runs,
            {
              id: 80,
              path: ".github/workflows/stage-release.yml",
              status: "in_progress",
              conclusion: null,
            },
          ]
        : runs;
      return { total_count: selected.length, workflow_runs: selected };
    }
    if (attempts.has(path)) {
      jobReads.push(path);
      return attempts.get(path);
    }
    if (path === "/pulls?state=open&per_page=100&page=1")
      return [{ head: { sha: "e".repeat(40) } }];
    const artifact = artifacts.find(
      ({ id }) => path === `/actions/artifacts/${id}`,
    );
    return artifact ?? f.read(path, options);
  };
  const deleted = [];
  const run = () =>
    retainLatestCandidate({
      environment: {
        GITHUB_REPOSITORY: f.main.repository,
        GITHUB_REPOSITORY_ID: "11",
        GITHUB_RUN_ID: "72",
        GITHUB_RUN_ATTEMPT: "1",
        GITHUB_REF: "refs/heads/main",
        GITHUB_SHA: f.main.sha,
      },
      snapshot: f.main.snapshot,
      now: () => f.now,
      read,
      remove: async (id) => deleted.push(id),
    });
  return { run, deleted, state, f, runs, attempts, jobReads };
}

// Model two distinct completed attempts on a previous main SHA. The later
// dispatch does not change the original failure or qualify the new successor.
async function mainRecovery() {
  const world = await retentionWorld();
  const main = {
    repository: { id: 11, full_name: world.f.main.repository },
    head_repository: { id: 11, full_name: world.f.main.repository },
    path: ".github/workflows/main-qualification.yml",
    workflow_id: 123,
    head_branch: "main",
    head_sha: "a".repeat(40),
    status: "completed",
  };
  const push = {
    ...main,
    id: 61,
    run_attempt: 1,
    event: "push",
    conclusion: "failure",
    created_at: "2026-10-25T10:00:00Z",
    updated_at: "2026-10-25T10:05:00Z",
  };
  const full = {
    ...main,
    id: 62,
    run_attempt: 2,
    event: "workflow_dispatch",
    conclusion: "success",
    created_at: "2026-10-25T11:00:00Z",
    updated_at: "2026-10-25T12:05:00Z",
  };
  const register = (run, names, gate) => {
    const jobs = names.map((name, i) => ({
      name,
      run_id: run.id,
      run_attempt: run.run_attempt,
      id: run.id * 100 + i,
      head_sha: run.head_sha,
      status: "completed",
      conclusion: "success",
      steps: [],
    }));
    jobs.push({
      ...jobs[0],
      id: run.id * 100 + 10,
      name: "Main / qualification",
      conclusion: run.conclusion,
      steps: [
        { name: "Set up job", status: "completed", conclusion: "success" },
        { name: gate, status: "completed", conclusion: run.conclusion },
      ],
    });
    const inventory = { total_count: jobs.length, jobs };
    world.attempts.set(
      `/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
      inventory,
    );
    return inventory;
  };
  const failed = register(
    push,
    ["Observe ubuntu-26.04", "Observe windows-2025", "Main / reuse decision"],
    "Qualify main (FULL_REQUIRED)",
  );
  const recovered = register(
    full,
    ["Explicit FULL / CI / acceptance"],
    "Qualify main (dispatch)",
  );
  world.runs.push(full, push);
  return { ...world, push, full, failed, recovered };
}

test("a later explicit full run resolves only the matching FULL_REQUIRED failure for cleanup", async () => {
  const world = await mainRecovery();
  const prior = structuredClone(world.runs);
  const inventories = structuredClone(world.attempts);
  const result = await world.run();
  assert.deepEqual(result.deleteArtifactIds, [900, 901, 902]);
  assert.deepEqual(world.deleted, [900, 901, 902]);
  assert.deepEqual(world.runs, prior);
  assert.deepEqual(world.attempts, inventories);
  assert.deepEqual(world.jobReads.sort(), [...inventories.keys()].sort());
});

test("active releases and unmatched main failures hold cleanup without speculative job reads", async () => {
  for (const change of [
    (w) => (w.state.activeRelease = true),
    (w) => w.runs.splice(w.runs.indexOf(w.full), 1),
    (w) => (w.push.conclusion = "cancelled"),
    (w) => (w.push.status = "in_progress"),
    (w) => (w.full.status = "queued"),
    (w) => (w.full.conclusion = "failure"),
    (w) => (w.full.event = "push"),
    (w) => (w.full.path = ".github/workflows/installed-qualification.yml"),
    (w) => w.runs.push({ ...w.full, run_attempt: 1 }),
    (w) => w.full.workflow_id++,
    (w) => (w.full.head_sha = "e".repeat(40)),
    (w) => (w.full.head_branch = "development"),
    (w) => (w.full.head_repository = { ...w.full.head_repository, id: 12 }),
    (w) =>
      (w.push.repository = {
        ...w.push.repository,
        full_name: "other/json-quality",
      }),
    (w) => (w.full.created_at = w.push.updated_at),
    (w) => (w.push.updated_at = "not-a-timestamp"),
    (w) => w.runs.push({ ...w.push, id: 63, head_sha: "9".repeat(40) }),
  ]) {
    const world = await mainRecovery();
    change(world);
    assert.equal(
      (await world.run()).state,
      "retained-no-safe-cleanup",
      String(change),
    );
    assert.deepEqual(world.deleted, []);
    assert.deepEqual(world.jobReads, []);
  }
});

test("main recovery requires the failed decision step, both hosts and the selected full acceptance", async () => {
  for (const change of [
    (w) => (w.failed.jobs[0].conclusion = "skipped"),
    (w) => (w.failed.jobs[1].conclusion = "cancelled"),
    (w) => (w.failed.jobs[2].conclusion = "failure"),
    (w) => (w.failed.jobs.at(-1).steps[0].conclusion = "failure"),
    (w) => (w.failed.jobs.at(-1).steps[1].name = "Qualify main (REUSED)"),
    (w) => (w.failed.jobs.at(-1).steps[1].conclusion = "success"),
    (w) =>
      w.failed.jobs.at(-1).steps.push({ ...w.failed.jobs.at(-1).steps[1] }),
    (w) => (w.recovered.jobs[0].conclusion = "skipped"),
    (w) =>
      (w.recovered.jobs[0].name =
        "Explicit installed-only package qualification"),
    (w) => (w.recovered.jobs.at(-1).conclusion = "skipped"),
    (w) => (w.recovered.jobs.at(-1).steps[1].name = "Qualify main (REUSED)"),
    (w) => (w.recovered.jobs.at(-1).steps[1].status = "in_progress"),
    (w) => w.recovered.jobs.forEach((job) => (job.head_sha = "b".repeat(40))),
  ]) {
    const world = await mainRecovery();
    change(world);
    assert.equal(
      (await world.run()).state,
      "retained-no-safe-cleanup",
      String(change),
    );
    assert.deepEqual(world.deleted, []);
    assert.ok(world.jobReads.length > 0 && world.jobReads.length <= 2);
  }
});

test("incomplete or foreign job inventories cannot authorize cleanup", async () => {
  for (const change of [
    (w) => w.failed.total_count++,
    (w) => w.recovered.jobs[0].run_attempt--,
    (w) => w.failed.jobs[0].run_id++,
    (w) => (w.recovered.jobs[0].id = w.recovered.jobs[1].id),
  ]) {
    const world = await mainRecovery();
    change(world);
    await assert.rejects(world.run(), assert.AssertionError);
    assert.deepEqual(world.deleted, []);
  }
});

test("cleanup stops if a full recovery disappears or becomes active before a removal", async () => {
  for (const change of [
    (w) => w.runs.splice(w.runs.indexOf(w.full), 1),
    (w) => (w.full.status = "in_progress"),
    (w) => (w.state.activeRelease = true),
    (w) => {
      // The workflow is still green, but this new attempt only diagnosed
      // installed packages. The prior successful job cache must not apply.
      w.full.run_attempt = 3;
      const diagnostic = structuredClone(w.recovered);
      for (const job of diagnostic.jobs) job.run_attempt = 3;
      diagnostic.jobs[0].name = "Explicit installed-only package qualification";
      diagnostic.jobs[1].conclusion = "skipped";
      diagnostic.jobs[1].steps = [];
      w.attempts.set(
        "/actions/runs/62/attempts/3/jobs?per_page=100",
        diagnostic,
      );
    },
  ]) {
    const world = await mainRecovery();
    world.state.onInventory = (read) => {
      if (read === 3) change(world);
    };
    await assert.rejects(world.run(), /Consumer state changed/u);
    assert.deepEqual(world.deleted, [900]);
  }
});

test("retention authenticates the real successor and deletes only unused originals and recovery aliases", async () => {
  const world = await retentionWorld();
  const result = await world.run();
  assert.deepEqual(world.deleted, [900, 901, 902]);
  assert.ok(
    result.retainedArtifactIds.includes(600),
    "Recovered successor lane remains selected",
  );
  assert.equal(
    result.effectiveArtifactExpiry,
    new Date(world.f.now + 3600000).toISOString(),
  );
});

test("retention leaves custody intact for active releases, incomplete inventories and concurrent main movement", async () => {
  for (const mode of ["activeRelease", "incomplete", "mainMoved"]) {
    const world = await retentionWorld();
    world.state[mode] = true;
    if (mode === "activeRelease")
      assert.equal((await world.run()).state, "retained-no-safe-cleanup");
    else await assert.rejects(world.run());
    assert.deepEqual(world.deleted, []);
  }
});
