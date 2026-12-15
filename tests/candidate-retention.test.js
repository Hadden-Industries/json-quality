// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { retainLatestCandidate } from "../scripts/candidate-retention.js";
import { createReceipt } from "../scripts/ci-proof.js";
import { sha256 } from "../scripts/release-records.js";
import { qualifiedCiFixture } from "./ci-proof-fixture.js";
import { storageReport, storageSummary } from "../scripts/artifact-storage.js";

test("the storage report counts physical copies, protects unknown names and refuses changing pages", async () => {
  const at = Date.UTC(2026, 11, 15, 12);
  const entries = Array.from({ length: 101 }, (_, index) => ({
    id: index + 1,
    name: index === 100 ? "# private unexpected name" : "consumer-ubuntu",
    digest: "sha256:" + "a".repeat(64),
    expired: false,
    size_in_bytes: 1000,
    created_at: new Date(at - 3600000).toISOString(),
    expires_at: new Date(at + 7200000).toISOString(),
  }));
  const read = async (path) => {
    assert.match(path, /^\/actions\/artifacts\?per_page=100&page=[12]$/u);
    return {
      total_count: 101,
      artifacts: path.endsWith("1")
        ? entries.slice(0, 100)
        : entries.slice(100),
    };
  };
  const report = await storageReport(read, () => at);
  assert.deepEqual(report.roles[0], {
    role: "qualification consumers",
    consumer: "CI and release qualification",
    protection: "Installed results for reuse or staging",
    count: 100,
    bytes: "100000",
    elapsedByteHours: "100000",
    remainingByteHours: "200000",
    projectedByteHours: "300000",
    earliestExpiry: entries[0].expires_at,
    latestExpiry: entries[0].expires_at,
  });
  assert.equal(report.roles[1].role, "unknown (retain)");
  assert.ok(!JSON.stringify(report).includes("private unexpected name"));
  await assert.rejects(
    storageReport(
      async (path) => ({
        ...(await read(path)),
        total_count: path.endsWith("2") ? 102 : 101,
      }),
      () => at,
    ),
    /Changing retention inventory/u,
  );
});

function storageFixture() {
  const at = Date.UTC(2026, 11, 15, 12);
  const repo = { id: 11, full_name: "Hadden-Industries/json-quality" };
  const artifacts = [],
    routes = new Map(),
    calls = [];
  function addRun(id, number = 17) {
    const head = {
      ref: "private-branch",
      sha: id.toString(16).padStart(40, "0"),
      repo,
    };
    const base = { ref: "main", sha: "a".repeat(40), repo };
    const link = { id: 500 + number, number, head, base };
    const run = {
      id,
      event: "pull_request",
      path: ".github/workflows/ci.yml",
      head_sha: head.sha,
      head_branch: head.ref,
      repository: repo,
      head_repository: repo,
      pull_requests: [link],
      created_at: new Date(at - 3600000).toISOString(),
      run_attempt: 1,
      conclusion: "success",
    };
    const pr = {
      ...link,
      state: "closed",
      merged: true,
      merged_at: new Date(at - 1000).toISOString(),
      created_at: new Date(at - 7200000).toISOString(),
      closed_at: new Date(at - 1000).toISOString(),
    };
    routes.set("/actions/runs/" + id, run);
    routes.set("/pulls/" + number, pr);
    const artifact = {
      id: artifacts.length + 1,
      name: "consumer-ubuntu-26.04-26.15.0-1",
      expired: false,
      size_in_bytes: 1000,
      created_at: new Date(at - 3600000).toISOString(),
      expires_at: new Date(at + 7200000).toISOString(),
      workflow_run: {
        id,
        repository_id: repo.id,
        head_repository_id: repo.id,
        head_sha: head.sha,
      },
    };
    artifacts.push(artifact);
    return { run, pr, artifact };
  }
  async function read(path) {
    calls.push(path);
    if (path === "/actions/artifacts?per_page=100&page=1")
      return { total_count: artifacts.length, artifacts };
    const value = routes.get(path);
    if (value instanceof Error) throw value;
    return value;
  }
  return {
    addRun,
    artifacts,
    routes,
    calls,
    at,
    report: () => storageReport(read, () => at, repo.id),
  };
}

test("storage charges each surviving attempt to its CI update and includes superseded heads in merged PR totals", async () => {
  const f = storageFixture();
  const first = f.addRun(71);
  first.run.conclusion = "cancelled";
  const second = f.addRun(72);
  second.run.run_attempt = 2;
  f.artifacts.push({
    ...second.artifact,
    id: 99,
    name: "native-linux-x64-private-name",
    size_in_bytes: 10,
    expires_at: new Date(f.at + 10800000).toISOString(),
  });
  Object.assign(f.addRun(73, 18).pr, {
    merged: false,
    merged_at: null,
    state: "open",
    closed_at: null,
  });
  f.addRun(74).artifact.expired = true;
  f.addRun(75).run.event = "workflow_dispatch";
  const report = await f.report();
  assert.equal(report.expired, 1);
  assert.equal(report.total.bytes, "4010");
  assert.deepEqual(
    report.updates.rows.map(({ pr, run, bytes }) => [pr, run, bytes]).sort(),
    [
      [17, 71, "1000"],
      [17, 72, "1010"],
      [18, 73, "1000"],
    ],
  );
  assert.deepEqual(report.mergedPullRequests.rows, [
    {
      pr: 17,
      updates: 2,
      count: 3,
      bytes: "2010",
      elapsedByteHours: "2010",
      remainingByteHours: "4030",
      projectedByteHours: "6040",
      earliestExpiry: first.artifact.expires_at,
      latestExpiry: f.artifacts[2].expires_at,
    },
  ]);
  assert.deepEqual(f.calls, [
    "/actions/artifacts?per_page=100&page=1",
    "/actions/runs/71",
    "/pulls/17",
    "/actions/runs/72",
    "/actions/runs/73",
    "/pulls/18",
    "/actions/runs/75",
  ]);
  assert.equal(
    report.attribution.reduce((n, row) => n + BigInt(row.bytes), 0n),
    4010n,
  );
  assert.match(storageSummary(report), /surviving/i);
  assert.doesNotMatch(
    JSON.stringify(report) + storageSummary(report),
    /private-/u,
  );
});

test("direct run links cannot attribute bytes outside the PR lifetime", async () => {
  for (const change of [
    ({ run }) => delete run.created_at,
    ({ run }) => (run.created_at = new Date(0).toISOString()),
    ({ pr }) => (pr.closed_at = new Date(0).toISOString()),
    ({ pr }) => (pr.merged_at = new Date(0).toISOString()),
  ]) {
    const f = storageFixture();
    change(f.addRun(73));
    const report = await f.report();
    assert.deepEqual(report.updates.rows, []);
    assert.deepEqual(report.mergedPullRequests.rows, []);
    assert.equal(report.total.bytes, "1000");
  }
});

test("storage can attribute empty run links through a unique historical commit association", async () => {
  const f = storageFixture();
  const first = f.addRun(71),
    latest = f.addRun(72);
  for (const { run } of [first, latest]) {
    run.pull_requests = [];
    run.created_at = new Date(f.at - 3600000).toISOString();
    f.routes.set("/commits/" + run.head_sha + "/pulls?per_page=100", [
      latest.pr,
    ]);
  }
  latest.pr.created_at = new Date(f.at - 7200000).toISOString();
  latest.pr.closed_at = latest.pr.merged_at;
  const report = await f.report();
  assert.equal(report.mergedPullRequests.rows[0]?.updates, 2);
  assert.equal(report.mergedPullRequests.rows[0]?.bytes, "2000");
  assert.equal(report.lookups, 5);
  for (const bad of [
    [latest.pr, latest.pr],
    [],
    [{ ...latest.pr, id: 301 }],
    [{ ...latest.pr, head: { ...latest.pr.head, ref: "different" } }],
  ]) {
    f.routes.set("/commits/" + first.run.head_sha + "/pulls?per_page=100", bad);
    assert.equal((await f.report()).mergedPullRequests.rows[0]?.updates, 1);
  }
  f.routes.set("/commits/" + first.run.head_sha + "/pulls?per_page=100", [
    latest.pr,
  ]);
  first.run.created_at = new Date(f.at - 86400000).toISOString();
  assert.equal((await f.report()).mergedPullRequests.rows[0]?.updates, 1);
});

test("release admission and transient registry admission have distinct artifact consumers", async () => {
  const f = storageFixture();
  f.addRun(1).artifact.name = "release-security-1";
  f.addRun(2).artifact.name = "admitted-registry-2-recovery-2";
  const { roles } = await f.report();
  assert.equal(roles[0].consumer, "Release admission");
  assert.equal(roles[1].consumer, "Registry qualification");
  assert.match(roles[1].protection, /one-day/iu);
});

test("storage leaves forks, unlinked, ambiguous, conflicting and unavailable identities unknown", async () => {
  const f = storageFixture();
  f.addRun(1).artifact.workflow_run.head_repository_id = 90;
  f.addRun(2).run.pull_requests = [];
  const ambiguous = f.addRun(3).run;
  ambiguous.pull_requests.push(ambiguous.pull_requests[0]);
  f.addRun(4).run.head_sha = "b".repeat(40);
  f.addRun(5, 5).pr.merged_at = null;
  f.addRun(6, 6).pr.id = 7;
  f.addRun(7).run.pull_requests[0].head.repo = { id: 90 };
  f.addRun(8).artifact.workflow_run = null;
  f.addRun(9);
  f.routes.set("/actions/runs/9", new Error("private-error"));
  f.addRun(10, 10).run.repository = { id: 11, full_name: "foreign" };
  f.addRun(11, 11).run.pull_requests[0].head.sha = "a".repeat(40);
  f.addRun(12, 12).pr.head = null;
  f.addRun(13, 13).pr.merged_at = "0";
  f.addRun(14, 14).run.pull_requests[0].base.sha = null;
  const report = await f.report();
  assert.equal(report.total.bytes, "14000");
  assert.deepEqual(report.updates.rows, []);
  assert.deepEqual(report.mergedPullRequests.rows, []);
  assert.ok(
    report.attribution.every((row) => row.category.startsWith("unknown")),
  );
  assert.ok(
    !f.calls.includes("/actions/runs/1") && !f.calls.includes("/pulls/17"),
  );
  assert.doesNotMatch(
    JSON.stringify(report) + storageSummary(report),
    /private-error/u,
  );
});

test("storage keeps cached identities after a reader limit and refuses invalid observation windows", async () => {
  const f = storageFixture();
  const first = f.addRun(71);
  f.addRun(72);
  f.addRun(73);
  f.artifacts.push({ ...first.artifact, id: 4 });
  f.routes.set(
    "/actions/runs/72",
    Object.assign(new Error(), { code: "LOOKUP_LIMIT_EXCEEDED" }),
  );
  const report = await f.report();
  assert.equal(report.total.bytes, "4000");
  assert.equal(report.mergedPullRequests.rows[0].bytes, "2000");
  assert.equal(
    report.attribution.find((row) => /budget/u.test(row.category)).bytes,
    "2000",
  );
  assert.equal(f.calls.length, 4);
  assert.equal(report.lookups, 3);
  first.artifact.created_at = 0;
  await assert.rejects(f.report(), /observation window/u);
});

test("a run inventory can attribute many updates without spending one request per run", async () => {
  const f = storageFixture();
  const workflow_runs = Array.from(
    { length: 64 },
    (_, i) => f.addRun(i + 1, 17).run,
  );
  f.routes.set("/actions/runs?per_page=100&page=1", {
    total_count: 64,
    workflow_runs,
  });
  const report = await f.report();
  assert.equal(report.lookups, 2);
  assert.equal(report.mergedPullRequests.rows[0].updates, 64);
  assert.equal(report.mergedPullRequests.rows[0].count, 64);
  assert.equal(report.updates.omitted, 52);
  assert.deepEqual(f.calls, [
    "/actions/artifacts?per_page=100&page=1",
    "/actions/runs?per_page=100&page=1",
    "/pulls/17",
  ]);
});

test("storage caps lookups and output, reconciles omitted rows and keeps byte-hours exact until display", async () => {
  const f = storageFixture();
  for (let i = 1; i <= 100; i++) {
    const { artifact } = f.addRun(i, i);
    artifact.size_in_bytes = Number.MAX_SAFE_INTEGER;
    artifact.created_at = new Date(f.at - 1800000).toISOString();
    artifact.expires_at = new Date(f.at + 1800000).toISOString();
  }
  const report = await f.report();
  assert.equal(
    report.total.projectedByteHours,
    String(100n * BigInt(Number.MAX_SAFE_INTEGER)),
  );
  assert.ok(f.calls.length <= 64);
  assert.ok(report.attribution.some((row) => /budget/u.test(row.category)));
  for (const view of [report.updates, report.mergedPullRequests]) {
    assert.ok(view.omitted > 0);
    assert.equal(
      view.rows.length + view.omitted,
      f.calls.filter((path) => path.startsWith("/pulls/")).length,
    );
    assert.equal(
      view.rows[0].projectedByteHours,
      String(Number.MAX_SAFE_INTEGER),
    );
  }
  assert.ok(Buffer.byteLength(JSON.stringify(report)) <= 32768);
  const summary = storageSummary(report);
  assert.ok(Buffer.byteLength(summary) <= 16384);
  assert.match(summary, /omitted/u);
  assert.match(summary, /budget/u);
});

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
      workflow_run: { ...f.artifact.workflow_run, id: 60 },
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
  const state = {
    mainMoved: false,
    activeRelease: false,
    incomplete: false,
    partial: false,
    queued: false,
  };
  let mainReads = 0,
    artifactLists = 0;
  const reads = [];
  const attempts = new Map();
  const jobReads = [];
  let runInventoryReads = 0;
  const read = async (path, options) => {
    reads.push(path);
    if (path === "/git/ref/heads/main") {
      mainReads++;
      state.onRef?.(mainReads);
      return {
        object: {
          sha: state.mainMoved && mainReads > 1 ? "f".repeat(40) : f.main.sha,
        },
      };
    }
    if (path === "/actions/artifacts/501/zip") return bytes;
    if (path === "/actions/runs/71/artifacts?per_page=100&page=1") {
      const replacement = structuredClone(
        artifacts.filter((item) => item.workflow_run.id === 71),
      );
      if (state.successorMissing) replacement.shift();
      state.onArtifacts?.(replacement, "refresh");
      return { total_count: replacement.length, artifacts: replacement };
    }
    if (path === "/actions/artifacts?per_page=100&page=1") {
      const initial = structuredClone(artifacts);
      state.onArtifacts?.(
        initial,
        ++artifactLists === 1 ? "initial" : "refresh",
      );
      return {
        total_count: artifacts.length + Number(state.incomplete),
        artifacts: state.partial
          ? [...initial.slice(0, -1), initial[0]]
          : initial,
      };
    }
    if (path === "/actions/runs?per_page=100&page=1") {
      state.onInventory?.(++runInventoryReads);
      const selected =
        state.activeRelease || state.queued
          ? [
              ...runs,
              {
                id: 80,
                path: ".github/workflows/stage-release.yml",
                status: state.queued ? "queued" : "in_progress",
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
      return state.pulls ?? [{ number: 20, head: { sha: "e".repeat(40) } }];
    if (path === "/actions/artifacts/900" && state.targetMissing)
      return undefined;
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
      now: () => state.now ?? f.now,
      read,
      remove: async (id) => deleted.push(id),
    });
  return { run, deleted, state, f, runs, artifacts, attempts, jobReads, reads };
}

test("cleanup refuses successor ownership drift in either artifact inventory", async () => {
  for (const scope of ["initial", "refresh"]) {
    for (const [id, key, value] of [
      [501, "head_sha", "b".repeat(40)],
      [502, "repository_id", 23],
      [502, "head_branch", "another-branch"],
      [600, "head_repository_id", 23],
      [601, "id", 70],
    ]) {
      const world = await retentionWorld();
      world.state.onArtifacts = (entries, phase) => {
        if (phase !== scope) return;
        const artifact = entries.find((item) => item.id === id);
        artifact.workflow_run = { ...artifact.workflow_run, [key]: value };
      };
      await assert.rejects(
        world.run(),
        /Replacement artifact ownership/u,
        scope + " " + key,
      );
      assert.deepEqual(world.deleted, []);
    }
  }
});

test("cleanup reads the repository artifact list once and refreshes the selected run and exact targets", async () => {
  const world = await retentionWorld();
  await world.run();
  assert.deepEqual(world.deleted, [900, 901, 902]);
  assert.equal(
    world.reads.filter((path) => path.startsWith("/actions/artifacts?")).length,
    1,
  );
  assert.equal(
    world.reads.filter((path) => path.startsWith("/actions/runs/71/artifacts?"))
      .length,
    3,
  );
  for (const path of [
    "/actions/runs?per_page=100&page=1",
    "/pulls?state=open&per_page=100&page=1",
  ])
    assert.equal(world.reads.filter((route) => route === path).length, 4);
  assert.deepEqual(
    world.reads.filter((path) => path.startsWith("/actions/artifacts/90")),
    [
      "/actions/artifacts/900",
      "/actions/artifacts/901",
      "/actions/artifacts/902",
    ],
  );
});

test("ambiguous newer same-head runs retain every candidate", async () => {
  for (const field of ["path", "event", "head_sha"]) {
    const world = await retentionWorld();
    const newer = {
      ...world.f.run,
      id: 80,
      conclusion: "failure",
      pull_requests: [{ number: 17 }],
    };
    delete newer[field];
    world.runs.push(newer);
    await assert.rejects(world.run(), /Ambiguous/u);
    assert.deepEqual(world.deleted, []);
  }
});

test("the cleanup receipt and its final log reflect refreshed successor expiry", async (t) => {
  const world = await retentionWorld();
  const expires = new Date(world.f.now + 12000).toISOString();
  world.state.onArtifacts = (entries, phase) => {
    if (phase === "refresh")
      entries.find((i) => i.id === 600).expires_at = expires;
  };
  const lines = [];
  t.mock.method(console, "log", (line) => lines.push(JSON.parse(line)));
  const result = await world.run();
  assert.equal(result.effectiveArtifactExpiry, expires);
  assert.equal(lines.at(-1).effectiveArtifactExpiry, expires);
});

test("cleanup refuses expiry of a refreshed consumer during the last main reference read", async () => {
  const world = await retentionWorld();
  let refreshed = false;
  world.state.onArtifacts = (entries, phase) => {
    if (phase === "refresh") {
      refreshed = true;
      entries.find((item) => item.id === 600).expires_at = new Date(
        world.f.now + 100,
      ).toISOString();
    }
  };
  world.state.onRef = (n) => {
    if (n === 3) world.state.now = world.f.now + 100;
  };
  await assert.rejects(world.run(), /Replacement evidence expired/u);
  assert.ok(refreshed);
  assert.equal(world.state.now, world.f.now + 100);
  assert.deepEqual(world.deleted, []);
});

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

test("overlapping pages and queued consumers withhold permission to prune", async () => {
  const duplicate = await mainRecovery();
  duplicate.runs.push({ ...duplicate.full, run_attempt: 1 });
  await assert.rejects(duplicate.run(), /Duplicate retention inventory/u);
  assert.deepEqual(duplicate.jobReads, []);
  assert.deepEqual(duplicate.deleted, []);
  const overlap = await retentionWorld();
  overlap.state.partial = true;
  await assert.rejects(overlap.run(), /Duplicate retention inventory/u);
  assert.deepEqual(overlap.deleted, []);
  const lost = await retentionWorld();
  lost.state.successorMissing = true;
  await assert.rejects(lost.run());
  assert.deepEqual(lost.deleted, []);
  const queued = await retentionWorld();
  queued.state.queued = true;
  assert.equal((await queued.run()).state, "retained-no-safe-cleanup");
  assert.deepEqual(queued.deleted, []);
});

test("cleanup stops on missing targets, duplicate PRs and superseding same-head work", async () => {
  for (const change of [
    (w) => (w.state.targetMissing = true),
    (w) =>
      (w.state.onInventory = (n) => {
        if (n === 2)
          w.state.pulls = [{ number: 42, head: { sha: w.runs[1].head_sha } }];
      }),
    (w) =>
      (w.state.onInventory = (n) => {
        if (n === 2)
          w.artifacts.find(
            (item) => item.id === 900,
          ).workflow_run.repository_id = 45;
      }),
    (w) =>
      (w.state.pulls = [11, 11].map((number) => ({
        number,
        head: { sha: "9".repeat(40) },
      }))),
    (w) => w.runs.push({ ...w.f.run, id: 73, conclusion: "failure" }),
    (w) =>
      (w.state.onInventory = (n) => {
        if (n === 2) w.runs[0] = { ...w.f.run, status: "in_progress" };
      }),
  ]) {
    const world = await retentionWorld();
    change(world);
    await assert.rejects(world.run(), assert.AssertionError);
    assert.deepEqual(world.deleted, []);
  }
});

test("unrelated fork updates do not displace a successor and never count as same-repository cleanup targets", async () => {
  const world = await retentionWorld();
  const fork = {
    ...world.f.run,
    id: 73,
    head_repository: { id: 25, full_name: "contributor/json-quality" },
    pull_requests: [],
  };
  world.runs.push(fork);
  await world.run();
  assert.deepEqual(world.deleted, [900, 901, 902]);
  const changed = await retentionWorld();
  changed.runs[1] = { ...fork, id: 60 };
  await changed.run();
  assert.deepEqual(changed.deleted, []);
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
