// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { temporaryDirectory } from "./temporary-directory.js";
import { gitReadEnvironment } from "../src/repository-discovery.js";
import { verifyArchivedDecisions } from "../scripts/qualified-release-contract.js";
import { verifyController } from "../scripts/release-evidence.js";
import { writerWorld, qualificationResult } from "./release-entry-fixture.mjs";
import { captureStageInventory } from "../scripts/release-stage-inventory.js";
import { expectedJobs, verifyDecision } from "../scripts/release-contract.js";
import nodeSupport from "../assets/node-support.json" with { type: "json" };
import { sha256 } from "../scripts/release-records.js";
import { readFileSync, writeFileSync } from "node:fs";
import { parse } from "yaml";
import { spawnSync } from "node:child_process";
import {
  preflightDispatch,
  prepareStageRequest,
} from "../scripts/release-dispatch-preflight.js";
import {
  selectSupersededArtifacts,
  candidateArtifacts,
} from "../scripts/candidate-retention.js";

const qualification = parse(
  readFileSync(
    new URL("../.github/workflows/release-qualification.yml", import.meta.url),
    "utf8",
  ),
);
test("the actual dispatch contract rejects combined growth, unknown inputs and mistyped fresh selection", async () => {
  const request = {
    ref: "main",
    inputs: { version: "1.0.1", "force-fresh": false },
  };
  assert.equal((await preflightDispatch(qualification, request)).valid, true);
  for (const inputs of [
    { ...request.inputs, unknown: "x" },
    { ...request.inputs, "force-fresh": "false" },
    {},
  ])
    await assert.rejects(() =>
      preflightDispatch(qualification, { ...request, inputs }),
    );
  await assert.rejects(() =>
    preflightDispatch(qualification, { ...request, ref: "one-oh-two" }),
  );
  const workflow = {
    on: {
      workflow_dispatch: {
        inputs: { one: { type: "string" }, two: { type: "string" } },
      },
    },
  };
  await assert.rejects(
    () =>
      preflightDispatch(workflow, {
        ref: "main",
        inputs: { one: "é".repeat(20000), two: "é".repeat(20000) },
      }),
    /Complete escaped/u,
  );
});

test("equal controllers require the digest of the empty diff and the exact reviewed controller", () => {
  const commit = "a".repeat(40);
  const release = { schemaVersion: 7, source: { commit } };
  const decision = {
    schemaVersion: 2,
    phase: "review",
    controllerSource: commit,
    controlDeltaSha256: sha256(Buffer.alloc(0)),
  };
  const verify = () =>
    verifyController(release, decision, { GITHUB_SHA: commit });
  verify();
  decision.controlDeltaSha256 = "a".repeat(64);
  assert.throws(verify, /Controller delta differs/u);
  decision.controlDeltaSha256 = sha256(Buffer.alloc(0));
  decision.controllerSource = "b".repeat(40);
  assert.throws(verify, /controller/u);
});

test("native control delta covers binary content outside the old path filter, independent of user formatting", (t) => {
  const cwd = temporaryDirectory(t, "controller-binary-");
  const env = {
    ...gitReadEnvironment(),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ATTR_NOSYSTEM: "1",
  };
  const git = (args, input) =>
    execFileSync("git", args, {
      cwd,
      env,
      input,
      windowsHide: true,
      timeout: 10000,
    });
  git(["init", "--bare", "--quiet", "--template=", "--object-format=sha1"]);
  // Trees suffice for git diff. Keep the fixture entirely in the disposable object store.
  const tree = (bytes) => {
    const blob = git(["hash-object", "-w", "--stdin"], Buffer.from(bytes))
      .toString()
      .trim();
    return git(["mktree"], "100644 blob " + blob + "\toutside.bin\n")
      .toString()
      .trim();
  };
  const from = tree([0, 5, 6]),
    to = tree(Buffer.concat([Buffer.from([0, 6, 7]), Buffer.alloc(8192, 65)]));
  const raw = (level) =>
    git([
      "-c",
      "core.compression=" + level,
      "diff",
      "--binary",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      from,
      to,
      "--",
    ]);
  const diff = raw(0);
  assert.match(diff.toString(), /GIT binary patch/u);
  assert.notDeepEqual(diff, raw(1));
  assert.notDeepEqual(diff, raw(9));
  const release = { schemaVersion: 7, source: { commit: from } };
  const decision = {
    schemaVersion: 2,
    phase: "review",
    controllerSource: to,
    controlDeltaSha256: sha256(Buffer.alloc(0)),
  };
  const start = process.cwd();
  process.chdir(cwd);
  try {
    const verify = () =>
      verifyController(release, decision, { GITHUB_SHA: to });
    assert.throws(verify, /Controller delta differs/u);
    git(["config", "--local", "diff.noprefix", "true"]);
    git(["config", "--local", "color.ui", "always"]);
    decision.controlDeltaSha256 = sha256(diff);
    for (const level of ["0", "1", "9"]) {
      git(["config", "--local", "core.compression", level]);
      verify();
    }
  } finally {
    process.chdir(start);
  }
});

const stageWorkflow = parse(
  readFileSync(".github/workflows/stage-release.yml", "utf8"),
);

test("the stage request and the reviewed successful qualification must select one attempt, independent of the CI build", async (t) => {
  const { release, directory, env } = writerWorld(t, "stage", {
    promoted: true,
  });
  const original = JSON.parse(
    readFileSync(join(directory, "release-review.json")),
  );
  const controller = release.promotion.releaseCommit;
  const review = {
    ...original,
    schemaVersion: 2,
    npmTag: "pilot",
    landedCommit: controller,
    controllerSource: controller,
    controlDeltaSha256: sha256(Buffer.alloc(0)),
    qualification: { run: "16", attempt: "2" },
    restoreRehearsal: {
      run: "40",
      attempt: "1",
      receipts: { "linux-x64": "d".repeat(64), "win32-x64": "e".repeat(64) },
    },
  };
  const observed = qualificationResult(release, 16, 2);
  const options = {
    release,
    manifestSha256: env.MANIFEST_SHA,
    controller,
    observe: () => ({
      observed,
      acquire: async (job, role, scratch, workflow) => {
        assert.equal(job, "resolve");
        assert.equal(role, "qualified-producer");
        assert.equal(workflow, ".github/workflows/release-qualification.yml");
        return { directory };
      },
      recheck: async () => {},
    }),
    list: () => [],
    checkMain: (env) => assert.equal(env.GITHUB_SHA, controller),
  };
  const requestFor = (decision) => {
    const value = JSON.stringify(decision);
    const digest = sha256(Buffer.from(value));
    const inventory = JSON.stringify(
      captureStageInventory("stage", env.MANIFEST_SHA, digest, ([key]) =>
        key === "--version"
          ? nodeSupport.producerNpm.version
          : key === "whoami"
            ? "maksymshostak"
            : "[]",
      ),
    );
    return {
      ref: "main",
      inputs: {
        qualification_run: "16",
        qualification_attempt: "2",
        manifest_sha: env.MANIFEST_SHA,
        review_json: value,
        review_sha: digest,
        stage_inventory_json: inventory,
        stage_inventory_sha: sha256(Buffer.from(inventory)),
      },
    };
  };
  const request = requestFor(review);
  assert.deepEqual(
    prepareStageRequest({
      ref: "main",
      inputs: {
        review_json: request.inputs.review_json,
        stage_inventory_json: request.inputs.stage_inventory_json,
      },
    }),
    request,
  );
  assert.throws(
    () =>
      prepareStageRequest({
        ref: "main",
        inputs: { ...request.inputs, qualification_attempt: "1" },
      }),
    /Inconsistent/u,
  );
  await assert.rejects(
    () =>
      preflightDispatch(
        stageWorkflow,
        requestFor({ ...review, schemaVersion: 1 }),
        options,
      ),
    "A legacy decision must never authorize this stage",
  );
  const verify = (value, changes = {}) =>
    preflightDispatch(stageWorkflow, value, { ...options, ...changes });
  for (const key of ["qualification_run", "qualification_attempt"]) {
    const changed = structuredClone(request);
    changed.inputs[key] = "1";
    await assert.rejects(() => verify(changed), /qualification/u);
  }
  assert.equal((await verify(request)).valid, true);
  // This historical version fixture is not the 2.0.0 package-layout cutover.
  assert.notEqual(release.version, "2.0.0");
  assert.ok(
    (await verify(requestFor({ ...review, restoreRehearsal: undefined })))
      .valid,
  );
  const cutover = { ...release, version: "2.0.0" };
  await assert.rejects(
    verify(
      requestFor({
        ...review,
        version: cutover.version,
        restoreRehearsal: undefined,
      }),
      { release: cutover },
    ),
    /two-host/u,
  );
  await assert.rejects(
    () => verify(request, { controller: "f".repeat(40) }),
    /controller/u,
  );
  for (const change of [
    { schemaVersion: 1 },
    { landedCommit: release.source.commit },
    { npmTag: "other" },
    { acceptedAt: "2026-11-11T00:00:00Z" },
    { controlDeltaSha256: "f".repeat(64) },
  ])
    await assert.rejects(() => verify(requestFor({ ...review, ...change })));
  for (const mutate of [
    (v) => v.jobs.jobs.pop(),
    (v) => (v.run.conclusion = "failure"),
    (v) => (v.jobs.jobs.at(-1).conclusion = "skipped"),
    (v) => (v.run.run_attempt = 1),
  ]) {
    const changed = structuredClone(observed);
    mutate(changed);
    await assert.rejects(() =>
      verify(request, {
        observe: () => ({ ...options.observe(), observed: changed }),
      }),
    );
  }
  const copy = temporaryDirectory(t, "altered-qualified-manifest-");
  const file = "release-manifest.json";
  const bytes = readFileSync(join(directory, file));
  writeFileSync(join(copy, file), Buffer.concat([bytes, Buffer.from(" ")]));
  await assert.rejects(
    verify(request, {
      observe: () => ({
        ...options.observe(),
        acquire: async () => ({ directory: copy }),
      }),
    }),
    /manifest bytes differ/u,
  );
  await assert.rejects(
    verify(request, {
      observe: () => ({
        ...options.observe(),
        recheck: async () => {
          throw new Error("Run changed during collection");
        },
      }),
    }),
    /Run changed during collection/u,
  );
  const altered = structuredClone(request);
  altered.inputs.review_json += " ";
  await assert.rejects(() => verify(altered), /Digest binding/u);
  const boundary = structuredClone(request);
  boundary.inputs.recovery_json = JSON.stringify({ padding: "" });
  const room = 65535 - Buffer.byteLength(JSON.stringify(boundary.inputs));
  assert.ok(room > 0);
  boundary.inputs.recovery_json = JSON.stringify({ padding: "x".repeat(room) });
  assert.equal((await verify(boundary)).inputBytes, 65535);
  boundary.inputs.recovery_json += " ";
  await assert.rejects(() => verify(boundary), /Complete escaped/u);
  const expanded = structuredClone(request);
  expanded.inputs.recovery_json = JSON.stringify({
    padding: '"'.repeat(22000),
  });
  await assert.rejects(() => verify(expanded), /Complete escaped/u);
});

test("public acceptance cannot precede the registry graph it approves or transfer to a rerun", (t) => {
  const world = writerWorld(t, "stage");
  const { release, env, directory } = world;
  const origin = { run: "19", attempt: "2", controller: env.GITHUB_SHA };
  const observed = qualificationResult(release, 19, 2);
  observed.run.path = ".github/workflows/release-registry.yml";
  const jobs = expectedJobs("registry", release.matrix).map((name) => ({
    ...observed.jobs.jobs[0],
    name,
  }));
  observed.jobs = { jobs, total_count: jobs.length };
  const approval = {
    schemaVersion: 1,
    phase: "pilot",
    owner: "maksymshostak",
    source: release.source.commit,
    version: release.version,
    manifestSha256: env.MANIFEST_SHA,
    reviewSha256: env.REVIEW_SHA,
    acceptedAt: "2026-11-13T00:00:00Z",
    registryRun: "19",
    registryAttempt: "2",
    decisions: Object.fromEntries(
      ["consumer", "pilot", "restoration"].map((key) => [
        key,
        {
          reviewer: "owner",
          outcome: "accepted",
          rationale: "Approved verified public evidence.",
          evidence: [
            { sha256: env.MANIFEST_SHA, url: "https://example.test/receipt" },
          ],
        },
      ]),
    ),
  };
  const verify = (overrides) => {
    const bytes = Buffer.from(JSON.stringify({ ...approval, ...overrides }));
    verifyDecision(bytes, sha256(bytes), release, env.MANIFEST_SHA, "pilot", {
      registry: origin,
      observed,
    });
  };
  verify({});
  assert.throws(
    () => verify({ acceptedAt: "2026-11-11T00:00:00Z" }),
    /precedes/u,
  );
  assert.throws(() => verify({ registryAttempt: "1" }), /attempt/u);
  const staged = world.run("stage");
  assert.equal(staged.status, 0, staged.stderr);
  const contents = (name) => readFileSync(join(directory, name));
  const context = { ...JSON.parse(contents("context.json")), registry: origin };
  const providers = [
    {
      phase: "qualification",
      provider: JSON.parse(contents("qualification-provider.json")),
    },
    { phase: "registry", provider: observed },
  ];
  const files = new Map([
    ["release-review.json", contents("release-review.json")],
    ["release-acceptance.json", Buffer.from(JSON.stringify(approval))],
  ]);
  const assets = [...files].map(([name, value]) => ({
    name,
    digest: "sha256:" + sha256(value),
  }));
  const reopen = () =>
    verifyArchivedDecisions(release, env.MANIFEST_SHA, {
      context,
      providers,
      files,
      assets,
    });
  assert.deepEqual(reopen(), approval);
  context.qualification.attempt = "2";
  assert.throws(reopen, /qualification attempt/u);
  context.qualification.attempt = "1";
  files.set(
    "release-review.json",
    Buffer.concat([files.get("release-review.json"), Buffer.from("\n")]),
  );
  assert.throws(reopen, /Changed archived/u);
});

test("the production terminal gate accepts each valid branch and rejects skipped or failed obligations", () => {
  const command = qualification.jobs.qualified.steps[0].run.split("\n")[0];
  const match = /^node --input-type=module -e '(.*)'$/u.exec(command);
  assert.ok(match, "The test must execute the real gate program");
  const needs = (reused) => ({
    resolve: { result: "success", outputs: { reused } },
    product: { result: reused === "true" ? "skipped" : "success" },
    codeql: { result: reused === "true" ? "skipped" : "success" },
    security: { result: "success" },
  });
  const run = (value) =>
    spawnSync(process.execPath, ["--input-type=module", "-e", match[1]], {
      env: { ...process.env, NEEDS_JSON: JSON.stringify(value) },
      windowsHide: true,
    });
  for (const reused of ["true", "false"]) {
    assert.equal(run(needs(reused)).status, 0);
    for (const key of ["resolve", "security"])
      for (const result of ["failure", "skipped", "cancelled", undefined]) {
        const changed = needs(reused);
        changed[key].result = result;
        assert.notEqual(run(changed).status, 0);
      }
  }
  assert.equal(
    qualification.jobs.product.if,
    "inputs.force-fresh && needs.resolve.outputs.reused == 'false'",
  );
  assert.match(qualification.jobs.security.if, /!cancelled\(\)/u);
});

test("candidate cleanup protects its successor, active consumers, native origins and unknown ownership", () => {
  const repo = { id: 11, full_name: "Hadden-Industries/json-quality" };
  const runs = [
    {
      id: 1,
      repository: repo,
      head_repository: repo,
      head_sha: "a".repeat(40),
      path: ".github/workflows/ci.yml",
      event: "pull_request",
      status: "completed",
      conclusion: "success",
    },
  ];
  const artifact = {
    id: 10,
    name: "qualified-producer-1",
    expired: false,
    workflow_run: {
      id: 1,
      repository_id: 11,
      head_repository_id: 11,
      head_sha: runs[0].head_sha,
    },
    digest: "sha256:" + "f".repeat(64),
    size_in_bytes: 123,
  };
  const args = {
    artifacts: [artifact],
    repositoryId: 11,
    selectedIds: new Set([20]),
    selectedRun: 2,
    runs,
    currentRun: 3,
    referencesComplete: true,
  };
  assert.deepEqual(selectSupersededArtifacts(args), [artifact]);
  assert.deepEqual(
    selectSupersededArtifacts({ ...args, protectedIds: [10] }),
    [],
  );
  assert.deepEqual(
    selectSupersededArtifacts({ ...args, referencesComplete: false }),
    [],
  );
  assert.deepEqual(
    selectSupersededArtifacts({ ...args, selectedIds: new Set([10]) }),
    [],
  );
  assert.deepEqual(
    selectSupersededArtifacts({
      ...args,
      artifacts: [{ ...artifact, name: "native-linux-full-1" }],
    }),
    [],
  );
  for (const status of ["in_progress", "completed"])
    assert.deepEqual(
      selectSupersededArtifacts({
        ...args,
        runs: [
          ...runs,
          {
            id: 4,
            path: ".github/workflows/stage-release.yml",
            status,
            conclusion: "failure",
          },
        ],
      }),
      [],
    );
  assert.throws(
    () => candidateArtifacts({ schemaVersion: 2 }, [], {}),
    /release-capable/u,
  );
});
