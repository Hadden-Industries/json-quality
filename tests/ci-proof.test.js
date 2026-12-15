import {
  fixtureCheck,
  qualifiedCiFixture as fixture,
} from "./ci-proof-fixture.js";
// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { downloadEvidence } from "../scripts/download-evidence.js";
import { createHash } from "node:crypto";
import {
  ciProofBytes,
  observeQualification,
  publishCiResult,
} from "../scripts/ci-command.js";
import {
  createReceipt,
  requireCurrentCandidate,
  selectProof,
  verifyProof,
  jobNames,
} from "../scripts/ci-proof.js";
import { nodeSupport } from "../scripts/node-matrix.js";
import {
  assertHostedPlatform,
  hostIdentity,
  pythonVersion,
} from "../scripts/ci-host.js";
import { ubuntuRunner, ubuntuRunnerPattern } from "../scripts/runner-policy.js";
import { budgets } from "../scripts/qualification-budgets.js";
import { artifactLimits } from "../scripts/artifact-policy.js";
import { nextPatchVersion } from "./node-matrix-fixture.js";

const noWait = async () => {};
test("the CI writer preserves compact UTF-8 bytes within the raw artifact limit", () => {
  assert.deepEqual(
    ciProofBytes({ value: "é" }),
    Buffer.from('{"value":"é"}\n'),
  );
  const capacity =
    artifactLimits.proofBytes - ciProofBytes({ value: "" }).length;
  assert.equal(
    ciProofBytes({ value: "a".repeat(capacity) }).length,
    artifactLimits.proofBytes,
  );
  assert.throws(
    () => ciProofBytes({ value: "a".repeat(capacity + 1) }),
    /transport limit/u,
  );
});

test("the last PR observation admits only a ready and current integration before retaining proof", async () => {
  for (const fork of [false, true]) {
    const f = fixture(2, fork);
    const pr = {
      ...f.pr,
      state: "open",
      draft: false,
      merged: false,
      merged_at: null,
    };
    const current = { ...f.run, status: "in_progress", conclusion: null };
    const observe = (pull = pr, runs = [current]) =>
      requireCurrentCandidate({
        ctx: { ...f.ctx, event: { number: pr.number, pull_request: pr } },
        read: async (path) => {
          if (path === "/pulls/17") return pull;
          assert.equal(
            path,
            "/actions/workflows/ci.yml/runs?event=pull_request&head_sha=" +
              pr.head.sha +
              "&per_page=100",
          );
          return { total_count: runs.length, workflow_runs: runs };
        },
      });
    await observe();
    await observe(pr, [
      current,
      { ...current, id: 72, pull_requests: [{ number: 18 }] },
    ]);
    const otherFork = {
      ...current,
      id: 72,
      pull_requests: [],
      head_repository: { id: 73, full_name: "someone/json-quality" },
    };
    await observe(pr, [current, otherFork]);
    await assert.rejects(
      observe(pr, [current, { ...otherFork, head_repository: null }]),
    );
    await assert.rejects(
      observe(pr, [
        current,
        {
          ...otherFork,
          pull_requests: [{ number: pr.number }],
        },
      ]),
    );
    for (const delta of [
      { draft: true },
      { state: "closed" },
      { base: { ...pr.base, sha: "9".repeat(40) } },
      { head: { ...pr.head, sha: "8".repeat(40) } },
      { head: { ...pr.head, repo: { ...pr.head.repo, id: 76 } } },
    ])
      await assert.rejects(observe({ ...pr, ...delta }));
    await assert.rejects(observe(pr, [{ ...current, run_attempt: 3 }]));
    await assert.rejects(
      observe(pr, [
        { ...current, status: "completed", conclusion: "cancelled" },
      ]),
    );
    for (const conclusion of ["failure", "cancelled", null]) {
      const newer = {
        ...current,
        id: 72,
        conclusion,
        status: conclusion ? "completed" : "queued",
      };
      await assert.rejects(observe(pr, [current, newer]));
      await assert.rejects(observe(pr, [newer, current]));
    }
  }
});

test("main never falls back to green when a newer matching run failed", async () => {
  const f = fixture();
  const read = async (path, options) => {
    const response = await f.read(path, options);
    if (!path.startsWith("/actions/workflows/ci.yml/runs?")) return response;
    return {
      total_count: 2,
      workflow_runs: [f.run, { ...f.run, id: 72, conclusion: "failure" }],
    };
  };
  await assert.rejects(
    selectProof({ ctx: f.main, read, now: f.now }),
    /failure/u,
  );
  for (const field of ["path", "event", "head_sha"]) {
    const ambiguous = async (path, options) => {
      const response = await read(path, options);
      if (response.workflow_runs) delete response.workflow_runs[1][field];
      return response;
    };
    await assert.rejects(
      selectProof({ ctx: f.main, read: ambiguous, now: f.now }),
      /scoped CI/u,
    );
  }
});

test("installed lanes await missing and pending retained producers before checking the original upload", async () => {
  const f = fixture(2);
  const path = "/actions/runs/71/attempts/2/jobs?per_page=100";
  const requests = [],
    waits = [];
  let count = 0;
  await assert.rejects(
    downloadEvidence({
      id: 502,
      runId: 71,
      runAttempt: 2,
      repositoryId: 11,
      headSha: f.run.head_sha,
      producer: "product",
      now: () => f.now,
      sleep: async (ms) => waits.push(ms),
      read: async (route, options) => {
        requests.push(route);
        if (route.endsWith("/zip")) throw new Error("Reached original ZIP");
        const value = await f.read(route);
        if (route !== path) return value;
        count++;
        const { jobs } = structuredClone(value);
        const producer = jobs.find(
          (job) => job.name === "Product / Reference producer",
        );
        assert.ok(producer);
        if (count === 1) jobs.splice(jobs.indexOf(producer), 1);
        if (count === 2)
          Object.assign(producer, { status: "in_progress", conclusion: null });
        if (count > 1) assert.equal(options?.refresh, true);
        return { jobs, total_count: jobs.length };
      },
    }),
    /Reached original ZIP/u,
  );
  assert.equal(count, 3);
  assert.deepEqual(waits, [budgets.read / 4, budgets.read / 4]);
  assert.equal(
    requests.filter((route) => route.includes("/attempts/1/jobs?")).length,
    1,
  );
  assert.equal(requests.at(-1), "/actions/artifacts/502/zip");
});

test("producer registration stops at the deadline, the third observation or a contradictory result", async () => {
  for (const [patch, window, expected, reason] of [
    [
      { status: "queued", conclusion: null },
      budgets.collection,
      3,
      /registration/u,
    ],
    [
      { status: "in_progress", conclusion: null },
      budgets.read / 4,
      1,
      /deadline/u,
    ],
    [{ conclusion: "failure" }, budgets.collection, 1, /success/u],
    [
      { status: "in_progress", conclusion: "cancelled" },
      budgets.collection,
      1,
      /null/u,
    ],
    [
      { head_sha: "e".repeat(40) },
      budgets.collection,
      1,
      assert.AssertionError,
    ],
  ]) {
    const f = fixture(2);
    let observations = 0,
      now = f.now;
    await assert.rejects(
      downloadEvidence({
        id: 502,
        runId: 71,
        runAttempt: 2,
        repositoryId: 11,
        headSha: f.run.head_sha,
        producer: "product",
        now: () => now,
        deadline: f.now + window,
        sleep: async (ms) => {
          now += ms;
        },
        read: async (route) => {
          assert.ok(!route.includes("artifacts/"));
          const value = await f.read(route);
          if (!route.includes("/attempts/2/jobs?")) return value;
          observations++;
          const copy = structuredClone(value);
          Object.assign(
            copy.jobs.find(
              (job) => job.name === "Product / Reference producer",
            ),
            patch,
          );
          return copy;
        },
      }),
      reason,
    );
    assert.equal(observations, expected);
    assert.equal(now - f.now, ((expected - 1) * budgets.read) / 4);
  }
});

test("a cancelled acceptance before assignment does not block the later original success", async () => {
  const f = fixture(2);
  const select = (patch) =>
    selectProof({
      ctx: f.main,
      now: f.now,
      read: async (route) => {
        const data = await f.read(route);
        if (!route.includes("/attempts/1/jobs?")) return data;
        const copy = structuredClone(data);
        const job = copy.jobs.find((job) => job.name === "CI / acceptance");
        assert.equal(job.status, "completed");
        Object.assign(
          job,
          { conclusion: "cancelled", runner_id: 0, steps: [] },
          patch,
        );
        return copy;
      },
    });
  assert.equal((await select({})).artifact.binding.attempt, 2);
  for (const ambiguous of [
    { runner_id: null },
    { runner_name: "assigned" },
    { steps: [{ conclusion: "success" }] },
    { status: "in_progress" },
    { conclusion: "failure" },
  ])
    await assert.rejects(select(ambiguous), /execution identity/u);
});

test("a later cancellation before assignment still supersedes an earlier copied success", async () => {
  const f = fixture(3);
  const read = async (path) => {
    const data = await f.read(path);
    if (!path.includes("/attempts/2/jobs?")) return data;
    const value = structuredClone(data);
    const job = value.jobs.find(
      (job) => job.name === "Product / Reference producer",
    );
    Object.assign(job, { runner_id: 0, conclusion: "cancelled", steps: [] });
    return value;
  };
  await assert.rejects(createReceipt({ ...f, read }), /superseded/u);
});
test("a copied success cannot conceal an intervening failed lane execution", async () => {
  const f = fixture(3);
  const read = async (path) => {
    const value = await f.read(path);
    if (path.includes("/attempts/2/jobs?")) {
      const job = value.jobs.find((j) =>
        j.name.startsWith("Product / Qualify "),
      );
      job.runner_id += 70;
      job.conclusion = "failure";
    }
    return value;
  };
  await assert.rejects(createReceipt({ ...f, read }), /superseded/u);
});
test("the installed lane rejects a different producer ID before transfer", async () => {
  for (const [path, name, event] of [
    ["ci", "Product / Reference producer", "pull_request"],
    [
      "main-qualification",
      "Explicit FULL / Product / Reference producer",
      "workflow_dispatch",
    ],
    [
      "release-qualification",
      "product / Reference producer",
      "workflow_dispatch",
    ],
    ["release-qualification", "resolve", "workflow_dispatch"],
  ]) {
    const fixtureWorld = fixture(2);
    const { run, read } = fixtureWorld;
    run.path = ".github/workflows/" + path + ".yml";
    run.event = event;
    const requests = [];
    const transfer = (id) =>
      downloadEvidence({
        id,
        runId: 71,
        runAttempt: 2,
        repositoryId: 11,
        headSha: run.head_sha,
        producer: name === "resolve" ? "resolve" : "product",
        now: () => fixtureWorld.now,
        read: async (route) => {
          requests.push(route);
          if (route.endsWith("/zip")) throw new Error("Reached exact transfer");
          const response = await read(route);
          if (route.includes("/jobs?")) {
            const jobs = response.jobs.map((job) =>
              job.name === "Product / Reference producer"
                ? { ...job, name }
                : job,
            );
            return { jobs, total_count: jobs.length };
          }
          if (route.includes("/annotations?") && name === "resolve")
            response[0].path = run.path;
          return response;
        },
      });
    await assert.rejects(transfer(501), /producer output/u);
    assert.ok(!requests.some((route) => route.endsWith("/zip")));
    await assert.rejects(transfer(502), /Reached exact transfer/u);
    assert.equal(requests.at(-1), "/actions/artifacts/502/zip");
  }
});
test("a later same-name upload cannot replace the original accepted proof", async () => {
  const f = fixture(2);
  const decoy = { ...f.artifact, id: 400, digest: "sha256:" + "b".repeat(64) };
  const read = async (path) =>
    path.includes("/artifacts?")
      ? { total_count: 2, artifacts: [decoy, f.artifact] }
      : f.read(path);
  const selected = await selectProof({ ctx: f.main, now: f.now, read });
  assert.equal(selected.artifact.id, 501);
  assert.equal(selected.artifact.binding.role, "ci-proof");
  assert.equal(selected.artifact.binding.attempt, 2);
});
const linuxRunner = ubuntuRunner();
const currentImage = `ubuntu${ubuntuRunnerPattern.exec(linuxRunner)[1]}`;
const otherRunner =
  linuxRunner === "ubuntu-24.04" ? "ubuntu-26.04" : "ubuntu-24.04";
const otherImage = `ubuntu${ubuntuRunnerPattern.exec(otherRunner)[1]}`;

test("frozen runner evidence remains readable under its recorded lane", () => {
  const historical = {
    os: "Linux",
    architecture: "X64",
    image: otherImage,
    imageVersion: "20261020.1.0",
    python: pythonVersion,
  };
  assert.doesNotThrow(() => assertHostedPlatform(historical, otherRunner));
  assert.throws(
    () => assertHostedPlatform(historical, linuxRunner),
    /image family/u,
  );
  assert.throws(
    () => hostIdentity({ CI_OS: otherRunner }),
    /current qualification policy/u,
  );
});

const sha = (character) => character.repeat(40);
async function proof(f) {
  const receipt = await createReceipt({
    ctx: f.ctx,
    matrix: f.matrix,
    records: f.records,
    needs: f.needs,
    read: f.read,
    now: f.now - 1000,
    sleep: noWait,
  });
  const selection = await selectProof({
    ctx: f.main,
    read: f.read,
    now: f.now,
  });
  return {
    ctx: f.main,
    matrix: f.matrix,
    hosts: f.hosts,
    receipt,
    selection,
    read: f.read,
    now: f.now,
  };
}
async function observation(f, probeAttempts = [f.main.runAttempt]) {
  const { receipt } = await proof(f),
    bodies = new Map();
  function artifact(id, name, record, workflow_run) {
    // json-identity-contract: bytes; owner: Actions artifact fixture; reason: Provider metadata authenticates the exact serialized response bytes consumed by readRawProof.
    const bytes = Buffer.from(JSON.stringify(record));
    bodies.set(`/actions/artifacts/${id}/zip`, bytes);
    return {
      id,
      name,
      expired: false,
      expires_at: f.artifact.expires_at,
      digest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
      size_in_bytes: bytes.length,
      workflow_run,
    };
  }
  Object.assign(
    f.artifact,
    artifact(f.artifact.id, f.artifact.name, receipt, f.artifact.workflow_run),
  );
  const hosts = probeAttempts.flatMap((attempt) =>
    f.hosts.map((host, index) =>
      artifact(
        600 + attempt * 10 + index,
        `ci-host-${host.lane}-72-${attempt}.json`,
        {
          ...host,
          schemaVersion: 1,
          runId: 72,
          runAttempt: attempt,
          repositoryId: 11,
          commit: f.main.sha,
        },
        {
          id: 72,
          repository_id: 11,
          head_repository_id: 11,
          head_sha: f.main.sha,
        },
      ),
    ),
  );
  const run = {
    ...f.run,
    id: 72,
    path: ".github/workflows/main-qualification.yml",
    event: "push",
    head_sha: f.main.sha,
    run_attempt: f.main.runAttempt,
  };
  const jobs = f.hosts.map(({ lane }, i) => ({
    ...f.jobs[i],
    id: i + 400,
    run_id: 72,
    run_attempt: run.run_attempt,
    head_sha: run.head_sha,
    name: "Observe " + lane,
    check_run_url: `https://api.github.com/repos/${f.main.repository}/check-runs/${400 + i}`,
  }));
  return {
    ctx: f.main,
    now: () => f.now,
    resolveMatrix: async () => f.matrix,
    read: async (path) => {
      if (bodies.has(path)) return bodies.get(path);
      if (path === "/actions/runs/72") return run;
      if (
        path.includes("/actions/runs/72/attempts/") &&
        path.includes("/jobs?")
      ) {
        const attempt = Number(path.split("/")[5]);
        return {
          total_count: jobs.length,
          jobs: jobs.map((job) => ({
            ...job,
            run_attempt: attempt,
            runner_id: job.runner_id + attempt * 100,
          })),
        };
      }
      const index = jobs.findIndex(
        (job) =>
          path === "/check-runs/" + job.id ||
          path.startsWith("/check-runs/" + job.id + "/"),
      );
      if (index !== -1) {
        const lane = f.hosts[index].lane;
        const artifact = hosts.find(
          (a) => a.name === `ci-host-${lane}-72-${run.run_attempt}.json`,
        );
        return fixtureCheck(
          run,
          jobs[index],
          path.includes("/annotations?"),
          artifact ? [["ci-host-" + lane, run.path, artifact]] : [],
        );
      }
      const host = hosts.find((h) => path === "/actions/artifacts/" + h.id);
      if (host) return host;
      return f.read(path);
    },
  };
}
test("main observation waits only for missing or pending jobs on the current attempt", async () => {
  for (const terminal of [false, true]) {
    const source = await observation(fixture());
    const read = source.read;
    let projections = 0,
      waits = 0;
    const result = await observeQualification({
      ...source,
      environment: {},
      sleep: async () => {
        waits++;
      },
      read: async (path, options) => {
        const reply = await read(path, options);
        if (
          !path.includes("/actions/runs/72/attempts/") ||
          !path.includes("/jobs?")
        )
          return reply;
        projections++;
        if (terminal) reply.jobs[0].conclusion = "failure";
        else if (projections === 1) return { total_count: 0, jobs: [] };
        else if (projections === 2)
          Object.assign(reply.jobs[0], {
            status: "in_progress",
            conclusion: null,
          });
        return reply;
      },
    });
    assert.equal(result.mode, terminal ? "FULL_REQUIRED" : "REUSED");
    assert.equal(waits, terminal ? 0 : 2);
  }
});

test("a PR check authenticates the head while the receipt authenticates the tested integration", async () => {
  const f = fixture();
  assert.notEqual(f.ctx.sha, f.run.head_sha);
  assert.equal(f.run.head_sha, f.ctx.event.pull_request.head.sha);
  const input = await proof(f);
  assert.equal(input.receipt.snapshot.commit, f.ctx.sha);
  assert.equal(input.selection.artifact.binding.headSha, f.run.head_sha);
  assert.equal((await verifyProof(input)).mode, "REUSED");
  const read = async (route, options) => {
    const value = await f.read(route, options);
    if (route === "/git/commits/" + f.ctx.sha)
      return { ...value, tree: { sha: "9".repeat(40) } };
    return value;
  };
  await assert.rejects(verifyProof({ ...input, read }));
});

test("approved fork PRs can pass complete acceptance but cannot seed main reuse", async () => {
  const f = fixture(1, true);
  const receipt = await createReceipt({
    ctx: f.ctx,
    matrix: f.matrix,
    records: f.records,
    needs: f.needs,
    read: f.read,
    now: f.now - 1000,
    sleep: noWait,
  });
  assert.equal(receipt.mode, "FULL");
  assert.equal(receipt.lanes.length, 8);
  await assert.rejects(selectProof({ ctx: f.main, read: f.read, now: f.now }));
  f.run.head_repository = { id: 13, full_name: "different/json-quality" };
  await assert.rejects(
    createReceipt({
      ctx: f.ctx,
      matrix: f.matrix,
      records: f.records,
      needs: f.needs,
      read: f.read,
      now: f.now,
      sleep: noWait,
    }),
  );
});

test("normal equal-tree merge reuses complete JSON and package qualification", async () => {
  const result = await verifyProof(await proof(fixture()));
  assert.equal(result.mode, "REUSED");
  assert.equal(result.json, "REUSED");
  assert.equal(result.sourceRun, 71);
});

test("an observer rerun uses its complete current probes alongside retained older probes", async () => {
  const f = fixture();
  f.main.runAttempt = 2;
  const current = await observation(f, [1, 2]);
  assert.equal((await observeQualification(current)).mode, "REUSED");
  const incomplete = {
    ...current,
    read: async (path, options) => {
      const value = await current.read(path, options);
      return path.startsWith("/check-runs/400/annotations?") ? [] : value;
    },
  };
  assert.equal((await observeQualification(incomplete)).mode, "FULL_REQUIRED");
  const stale = await observation(f, [1]);
  assert.equal((await observeQualification(stale)).mode, "FULL_REQUIRED");
});

test("release-capable proof preserves original lane identity and reads each original attempt once per admission", async () => {
  const f = fixture(2);
  for (const lane of f.records) {
    lane.schemaVersion = 5;
    lane.releaseEvidence = { manifestSha256: "b".repeat(64) };
  }
  const args = await proof(f);
  assert.equal(args.receipt.schemaVersion, 5);
  const counts = new Map();
  const result = await verifyProof({
    ...args,
    hosts: args.hosts.map(({ lane, ...host }) => ({ ...host, lane })),
    read: async (path, options) => {
      counts.set(path, (counts.get(path) ?? 0) + 1);
      return f.read(path, options);
    },
  });
  assert.equal(result.mode, "REUSED");
  for (const [path, count] of counts)
    if (/\/attempts\/\d+\/jobs\?/u.test(path)) assert.equal(count, 1, path);
  assert.ok([...counts.values()].reduce((sum, count) => sum + count, 0) < 64);
});

test("verified reuse publishes its complete camelCase provenance to Actions files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "json-ci-output-"));
  try {
    const result = await verifyProof(await proof(fixture())),
      environment = {
        GITHUB_OUTPUT: join(directory, "output"),
        GITHUB_STEP_SUMMARY: join(directory, "summary"),
      };
    publishCiResult(
      result,
      "Qualified original PR evidence reused.",
      environment,
    );
    assert.deepEqual(
      Object.fromEntries(
        (await readFile(environment.GITHUB_OUTPUT, "utf8"))
          .trimEnd()
          .split("\n")
          .map((line) => {
            const separator = line.indexOf("=");
            return [line.slice(0, separator), line.slice(separator + 1)];
          }),
      ),
      Object.fromEntries(
        Object.entries(result).map(([key, value]) => [key, String(value)]),
      ),
    );
    assert.equal(
      await readFile(environment.GITHUB_STEP_SUMMARY, "utf8"),
      "Qualified original PR evidence reused.\n",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("invalid Actions output is refused before any partial result is published", async () => {
  const directory = await mkdtemp(join(tmpdir(), "json-ci-invalid-output-"));
  try {
    const environment = {
      GITHUB_OUTPUT: join(directory, "output"),
      GITHUB_STEP_SUMMARY: join(directory, "summary"),
    };
    for (const invalid of [
      { mode: "REUSED", "bad\nkey": "value" },
      { mode: "REUSED", sourceRun: "71\nmode=FULL_REQUIRED" },
    ]) {
      await writeFile(environment.GITHUB_OUTPUT, "existing=value\n");
      await writeFile(environment.GITHUB_STEP_SUMMARY, "Existing summary.\n");
      assert.throws(() => publishCiResult(invalid, "Unexpected", environment));
      assert.equal(
        await readFile(environment.GITHUB_OUTPUT, "utf8"),
        "existing=value\n",
      );
      assert.equal(
        await readFile(environment.GITHUB_STEP_SUMMARY, "utf8"),
        "Existing summary.\n",
      );
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("observer publishes verified reuse and never downgrades a publication failure", async () => {
  const directory = await mkdtemp(join(tmpdir(), "json-ci-observer-"));
  try {
    const input = await observation(fixture()),
      environment = {
        GITHUB_OUTPUT: join(directory, "output"),
        GITHUB_STEP_SUMMARY: join(directory, "summary"),
      };
    assert.equal(
      (await observeQualification({ ...input, environment })).mode,
      "REUSED",
    );
    assert.match(
      await readFile(environment.GITHUB_OUTPUT, "utf8"),
      /sourceRun=71\n/u,
    );
    assert.match(
      await readFile(environment.GITHUB_STEP_SUMMARY, "utf8"),
      /^REUSED:/u,
    );
    const failedOutput = join(directory, "failed-output");
    await assert.rejects(
      observeQualification({
        ...input,
        environment: {
          GITHUB_OUTPUT: failedOutput,
          GITHUB_STEP_SUMMARY: directory,
        },
      }),
      (error) => ["EISDIR", "EACCES", "EPERM"].includes(error.code),
    );
    const published = await readFile(failedOutput, "utf8");
    assert.match(published, /^mode=REUSED\n/u);
    assert.doesNotMatch(published, /FULL_REQUIRED/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("observer still reports a genuine evidence lookup failure as FULL_REQUIRED", async () => {
  const directory = await mkdtemp(join(tmpdir(), "json-ci-missing-proof-"));
  try {
    const input = await observation(fixture()),
      environment = {
        GITHUB_OUTPUT: join(directory, "output"),
        GITHUB_STEP_SUMMARY: join(directory, "summary"),
      };
    const result = await observeQualification({
      ...input,
      environment,
      read: async () => {
        throw new Error("Evidence lookup unavailable.");
      },
    });
    assert.equal(result.mode, "FULL_REQUIRED");
    assert.equal(
      await readFile(environment.GITHUB_OUTPUT, "utf8"),
      "mode=FULL_REQUIRED\n",
    );
    assert.match(
      await readFile(environment.GITHUB_STEP_SUMMARY, "utf8"),
      /Evidence lookup unavailable/u,
    );
    const summary = await readFile(environment.GITHUB_STEP_SUMMARY, "utf8");
    assert.ok(
      summary.includes(
        "gh workflow run main-qualification.yml --ref main -f verification_profile=full",
      ),
    );
    assert.match(summary, /installed-only run cannot satisfy FULL_REQUIRED/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("mixed hosted image builds reuse the same qualified platform and preserve their provenance", async () => {
  for (const mainVersion of [
    "20261023.334.3",
    "20261026.354.1",
    "20261027.400.1",
  ]) {
    const f = fixture();
    for (const record of f.records) {
      record.host.imageVersion =
        record.lane.os === linuxRunner &&
        record.lane.node === nodeSupport.reference
          ? "20261026.354.1"
          : "20261023.334.3";
      if (
        record.lane.os === "windows-2025" &&
        record.lane.node === nodeSupport.reference
      )
        record.host.image = "win25-vs2026";
    }
    for (const host of f.hosts) host.imageVersion = mainVersion;
    f.hosts.find((host) => host.lane === "windows-2025").image = "win25-vs2026";
    const input = await proof(f),
      originalHosts = structuredClone(
        input.receipt.lanes.map((record) => record.host),
      );
    const result = await verifyProof(input);
    assert.equal(result.mode, "REUSED");
    assert.equal(result.json, "REUSED");
    assert.deepEqual(
      input.receipt.lanes.map((record) => record.host),
      originalHosts,
    );
  }
});

test("platform, runtime and image provenance remain mandatory for reuse", async () => {
  for (const [field, invalid] of [
    ["os", "Linux"],
    ["architecture", "ARM64"],
    ["python", nextPatchVersion(pythonVersion)],
    ["image", "win22"],
    ["imageVersion", undefined],
    ["imageVersion", "unobserved"],
  ]) {
    const input = await proof(fixture()),
      host = input.hosts.find((value) => value.lane === "windows-2025");
    host[field] = invalid;
    await assert.rejects(verifyProof(input), undefined, `main ${field}`);
  }
  for (const [field, invalid] of [
    ["os", "Windows"],
    ["architecture", "ARM64"],
    ["python", nextPatchVersion(pythonVersion)],
    ["node", "0.0.0"],
    ["npm", nextPatchVersion(nodeSupport.consumerNpm)],
    ["image", "ubuntu22"],
    ["image", `${currentImage}-slim`],
    ["imageVersion", undefined],
    ["imageVersion", "unobserved"],
  ]) {
    const input = await proof(fixture());
    input.receipt = structuredClone(input.receipt);
    input.receipt.lanes[0].host[field] = invalid;
    await assert.rejects(verifyProof(input), undefined, `PR ${field}`);
  }
  const input = await proof(fixture());
  input.hosts[0].image = otherImage;
  for (const record of input.receipt.lanes.filter(
    (record) => record.lane.os === linuxRunner,
  ))
    record.host.image = otherImage;
  await assert.rejects(verifyProof(input), /image family/u);
});

test("PR acceptance refuses an unsupported platform even when its image provenance is present", async () => {
  const f = fixture();
  f.records[0].host.image = otherImage;
  await assert.rejects(
    createReceipt({
      ctx: f.ctx,
      matrix: f.matrix,
      records: f.records,
      needs: f.needs,
      read: f.read,
      now: f.now,
      sleep: noWait,
    }),
    /image family/u,
  );
});
test("receipt waits finitely for expected pending and copied native job registrations", async () => {
  const f = fixture(),
    waits = [];
  let observations = 0;
  const read = async (path, options) => {
    const value = await f.read(path);
    if (path === "/actions/runs/71/jobs?filter=latest&per_page=100")
      observations++;
    else if (
      path === "/actions/runs/71/attempts/1/jobs?per_page=100" &&
      observations < 3
    )
      assert.equal(options?.refresh, true);
    else return value;
    if (observations >= 3) return value;
    const jobs = value.jobs
      .slice(observations === 1 ? 1 : 0)
      .map((job) =>
        job.name === "Dependencies"
          ? { ...job, status: "in_progress", conclusion: null }
          : job,
      );
    return { total_count: jobs.length, jobs };
  };
  const receipt = await createReceipt({
    ctx: f.ctx,
    matrix: f.matrix,
    records: f.records,
    needs: f.needs,
    read,
    now: f.now,
    sleep: async (milliseconds) => {
      waits.push(milliseconds);
    },
  });
  assert.equal(receipt.mode, "FULL");
  assert.equal(observations, 3);
  assert.deepEqual(waits, [budgets.read / 4, budgets.read / 4]);
  assert.ok(receipt.executions.every((value) => value.runAttempt === 1));
});
test("receipt registration recovery never retries invalid evidence and never admits incomplete jobs", async () => {
  for (const mutate of [
    (jobs) => {
      jobs[0].head_sha = sha("a");
    },
    (jobs) => {
      jobs[0].conclusion = "failure";
    },
    (jobs) => {
      jobs.push({ ...jobs[0] });
    },
    (jobs) => {
      jobs[0].name = "Unexpected";
    },
  ]) {
    const f = fixture(),
      waits = [];
    await assert.rejects(
      createReceipt({
        ctx: f.ctx,
        matrix: f.matrix,
        records: f.records,
        needs: f.needs,
        now: f.now,
        sleep: async (milliseconds) => {
          waits.push(milliseconds);
        },
        read: async (path) => {
          const value = await f.read(path);
          if (!path.includes("/jobs?")) return value;
          const jobs = structuredClone(value.jobs);
          mutate(jobs);
          return { total_count: jobs.length, jobs };
        },
      }),
    );
    assert.deepEqual(waits, []);
  }
  const f = fixture(),
    waits = [];
  f.jobs.pop();
  await assert.rejects(
    createReceipt({
      ctx: f.ctx,
      matrix: f.matrix,
      records: f.records,
      needs: f.needs,
      read: f.read,
      now: f.now,
      sleep: async (milliseconds) => {
        waits.push(milliseconds);
      },
    }),
    /registration/u,
  );
  assert.deepEqual(waits, [budgets.read / 4, budgets.read / 4]);
});
test("merged PR discovery binds the current API response to both parents and its repository", async () => {
  for (const mutate of [
    (f) => {
      f.pr.state = "open";
    },
    (f) => {
      f.pr.merged_at = null;
    },
    (f) => {
      f.pr.merged = false;
    },
    (f) => {
      f.pr.base.sha = sha("a");
    },
    (f) => {
      f.pr.head.sha = sha("b");
    },
    (f) => {
      f.pr.base.ref = "other";
    },
    (f) => {
      f.pr.base.repo = { ...f.pr.base.repo, id: 12 };
    },
    (f) => {
      f.pr.head.repo = { ...f.pr.head.repo, full_name: "other/json-quality" };
    },
  ]) {
    const f = fixture();
    mutate(f);
    await assert.rejects(
      selectProof({ ctx: f.main, read: f.read, now: f.now }),
    );
  }
  const f = fixture();
  for (const associated of [[], [f.pr, { ...f.pr, number: 18 }]]) {
    await assert.rejects(
      selectProof({
        ctx: f.main,
        now: f.now,
        read: (path) =>
          path.startsWith("/commits/") ? associated : f.read(path),
      }),
    );
  }
  await assert.rejects(
    selectProof({
      ctx: f.main,
      now: f.now,
      read: (path) =>
        path === "/pulls/17" ? { ...f.pr, number: 18 } : f.read(path),
    }),
  );
});
test("partial rerun retains every mandatory job's authenticated original producer", async () => {
  const input = await proof(fixture(2));
  assert.ok(
    input.receipt.executions.every((record) => record.runAttempt === 1),
  );
  const result = await verifyProof(input);
  assert.equal(result.sourceAttempt, 2);
  assert.equal(result.mode, "REUSED");
});
test("changed JSON/tree inputs, matrix, platform or absent lane reject reuse", async () => {
  for (const mutate of [
    (value) => {
      value.ctx = {
        ...value.ctx,
        snapshot: { ...value.ctx.snapshot, tree: sha("b") },
      };
    },
    (value) => {
      value.matrix = {
        ...value.matrix,
        node: [...value.matrix.node.slice(0, -1), "0.0.0"],
      };
    },
    (value) => {
      value.hosts = structuredClone(value.hosts);
      value.hosts[0].image = "ubuntu22";
    },
    (value) => {
      value.receipt = structuredClone(value.receipt);
      value.receipt.lanes.pop();
    },
    (value) => {
      value.receipt = structuredClone(value.receipt);
      value.receipt.executions.pop();
    },
    (value) => {
      value.receipt = structuredClone(value.receipt);
      value.receipt.lanes[0].consumers.root.archiveSha256 = "f".repeat(64);
    },
    (value) => {
      value.receipt = structuredClone(value.receipt);
      value.receipt.lanes[0].transport.id = 999;
    },
  ]) {
    const value = await proof(fixture());
    mutate(value);
    await assert.rejects(verifyProof(value));
  }
});
test("missing, skipped, failed and foreign native results cannot seed reuse proof", async () => {
  for (const mutate of [
    (f) => f.jobs.pop(),
    (f) => {
      f.jobs[0].conclusion = "skipped";
    },
    (f) => {
      f.jobs[0].conclusion = "failure";
    },
    (f) => {
      f.jobs[0].head_sha = sha("b");
    },
  ]) {
    const f = fixture();
    mutate(f);
    await assert.rejects(
      createReceipt({
        ctx: f.ctx,
        matrix: f.matrix,
        records: f.records,
        needs: f.needs,
        read: f.read,
        now: f.now,
        sleep: noWait,
      }),
    );
  }
});

test("incomplete layouts, obsolete proof and failed tree observations deny receipt creation and reuse", async () => {
  const mutations = [
    (record) => {
      record.schemaVersion = 1;
    },
    (record) => {
      delete record.consumers.isolated;
    },
    (record) => {
      record.consumers.extra = record.consumers.root;
    },
    (record) => {
      record.consumers.root.minimalCli.defaultPolicySha256 = "f".repeat(64);
      record.consumers.isolated.minimalCli.defaultPolicySha256 = "f".repeat(64);
    },
    ...[
      (value) => delete value.corePackage,
      (value) => delete value.nativeComponent,
      (value) => (value.corePackage.sha256 = "f".repeat(64)),
      (value) => (value.corePackage.version = "1.0.0-rc.2"),
      (value) => (value.nativeComponent.manifestSha256 = "sha512-ZGlmZmVyZW50"),
      (value) => (value.nativeComponent.platform = "1.0.0-rc.2"),
    ].map((mutate) => (record) => {
      for (const consumer of Object.values(record.consumers))
        mutate(consumer.minimalCli);
    }),
    ...[
      "archiveSha256",
      "packageVersion",
      "node",
      "npm",
      "sourceCommit",
      "controllerCommit",
      "nativeComponent",
      "publicExports",
      "cliPhysicalFiles",
      "qualification",
      "installSource",
    ].map((key) => (record) => {
      record.consumers.isolated[key] = "foreign";
    }),
    (record) => {
      delete record.consumerProof;
    },
    (record) => {
      record.performance.format.samples[0].counts = { "git-ignore": 99 };
    },
    (record) => {
      record.performance.check.schemaVersion = 1;
    },
    ...["format", "check"].flatMap((operation) =>
      ["cleanupError", "retainedScratch"].map((field) => (record) => {
        record.performance[operation][field] =
          field === "retainedScratch" ? "retained fixture" : "cleanup failed";
      }),
    ),
    (record) => {
      record.performance.format.observations[0].cleanup = "failed";
    },
    (record) => {
      record.performance.check.warmups.length = 0;
    },
    (record) => {
      record.performance.format.warmups[0].children[6].input = null;
    },
    (record) => {
      const input = Buffer.from("000000.json\0");
      record.performance.format.warmups[0].children[11].input = {
        bytes: input.length,
        sha256: createHash("sha256").update(input).digest("hex"),
      };
    },
    (record) => {
      const sample = record.performance.check.warmups[0];
      sample.children.push({
        ...sample.children[0],
        role: "other",
        command: null,
      });
      sample.counts.other++;
    },
    (record) => {
      record.performance.check.observations[1].status = "failed";
    },
    ...["format", "check"].map((operation) => (record) => {
      const report = record.performance[operation];
      report.samples[0].tree = structuredClone(report.observations[0]);
    }),
    (record) => {
      record.performance.check.samples[4].census.inventoryMemberCount = "30";
    },
    (record) => {
      record.performance.check.samples[0].terminal.inventoryMemberCount = "30";
    },
    (record) => {
      record.performance.format.samples[2].census.inventoryMemberCount = "50";
    },
    (record) => {
      record.performance.format.samples[3].census.excludedSourceCount = "1";
    },
    (record) => {
      record.performance.format.samples[4].terminal.writtenPathCount = "1";
    },
    (record) => {
      record.performance.format.samples[1].terminal.selectedPathCount = "50";
    },
    (record) => {
      record.performance.format.samples[2].terminal.changedPathCount = "1";
    },
    (record) => {
      record.performance.check.identities[0].sourceSha256 = "a".repeat(64);
    },
    (record) => {
      record.performance.format.workload.fixtureSha256 = "a".repeat(64);
    },
    (record) => {
      const report = record.performance.check;
      report.workload.repetitions--;
      report.observations.pop();
      report.samples.pop();
    },
    (record) => {
      delete record.performance.format.samples[0].census;
    },
    (record) => {
      const sample = record.performance.format.samples[0];
      sample.children = sample.children.filter(
        (child) => child.role !== "git-ignore",
      );
      sample.counts["git-ignore"] = 0;
    },
    (record) => {
      const phases = record.performance.format.samples[0].phases.rewrite;
      phases.source.count++;
      phases.terminal.count++;
    },
    (record) => {
      const phases = record.performance.check.samples[0].phases.census;
      phases.finding = structuredClone(phases.source);
    },
    (record) => {
      record.performance.check.environment.arch = "arm64";
    },
    (record) => {
      record.performance.format.samples[0].runtime.node = "v20.0.0";
    },
    (record) => {
      record.performance.check.samples[0].children[0].command = [
        "node",
        "--version",
      ];
    },
    (record) => {
      record.performance.format.samples[0].terminal.operation = "normalize";
    },
    (record) => {
      record.performance.format.samples[0].terminal.selectedPathCount = "1";
    },
    (record) => {
      const sample = record.performance.format.samples[0];
      const digest = "0".repeat(64);
      sample.originalPhysicalSha256 = digest;
      sample.candidatePhysicalSha256 = digest;
      sample.preflight.checkedPhysicalSha256 = digest;
      sample.preflight.selectedPhysicalSha256 = digest;
    },
    (record) => {
      record.performance.format.samples[0].phases.rewrite[
        "write-terminal"
      ].firstMs = 31;
    },
    (record) => {
      record.performance.check.samples[0].phases.census.execution.lastMs = 17;
    },
    (record) => {
      record.performance.check.observations[0].sampleIntervalMs = -10;
    },
    ...[1, 100000].map((samples) => (record) => {
      record.performance.check.observations[0].samples = samples;
    }),
    ...[6, 11].map((index) => (record) => {
      const input = Buffer.from("000000.json\0");
      record.performance.format.samples[0].children[index].input = {
        bytes: input.length,
        sha256: createHash("sha256").update(input).digest("hex"),
      };
    }),
    (record) => {
      record.performance.check.samples[0].children[0].startMs = 78;
    },
    (record) => {
      record.performance.format.samples[0].children[8].durationMs = 2;
    },
    (record) => {
      record.performance.check.samples[0].phases.census.terminal.firstMs = 25;
    },
    (record) => {
      record.performance.format.samples[0].phases.rewrite.terminal.firstMs = 44;
    },
  ];
  for (const mutate of mutations) {
    const f = fixture();
    mutate(f.records[0]);
    await assert.rejects(createReceipt({ ...f, sleep: noWait }));
    const current = await proof(fixture());
    mutate(current.receipt.lanes[0]);
    await assert.rejects(verifyProof(current));
  }
  const understateWarmup = (lanes) => {
    const lane = lanes.find((item) => item.lane.os.startsWith("windows"));
    lane.performance.format.observations[0].processCount = 2;
    lane.performance.format.warmups[0].tree.processCount = 2;
  };
  const warmup = fixture();
  understateWarmup(warmup.records);
  await assert.rejects(
    createReceipt({ ...warmup, sleep: noWait }),
    /process count/u,
  );
  const reused = await proof(fixture());
  understateWarmup(reused.receipt.lanes);
  await assert.rejects(verifyProof(reused), /process count/u);
  const obsolete = await proof(fixture());
  obsolete.receipt.schemaVersion = 1;
  await assert.rejects(verifyProof(obsolete), /Obsolete aggregate/u);
  assert.deepEqual(
    jobNames(fixture().matrix).filter((name) => name.startsWith("CodeQL")),
    [
      "CodeQL / Scan actions",
      "CodeQL / Scan javascript-typescript",
      "CodeQL / Scan python",
      "CodeQL / Scan cpp-linux",
      "CodeQL / Scan cpp-windows",
    ],
  );
});
test("expired or conflicted compact proof and a changed source attempt remain unavailable", async () => {
  const f = fixture();
  const value = await proof(f);
  f.artifact.expired = true;
  await assert.rejects(verifyProof(value));
  const g = fixture();
  const other = await proof(g);
  g.run.run_attempt = 2;
  await assert.rejects(verifyProof(other));
});
test("acceptance requires the original lane notices even on a copied successful job", async () => {
  const f = fixture(2);
  const input = {
    ...f,
    read: async (path) => {
      const value = await f.read(path);
      if (
        path.includes("/annotations?") &&
        value.some((n) => JSON.parse(n.message).role.startsWith("ci-lane-"))
      )
        return [];
      return value;
    },
  };
  await assert.rejects(createReceipt(input), /annotation roster/u);
});
