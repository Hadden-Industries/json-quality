// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { join, dirname } from "node:path";
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { writerWorld } from "./release-entry-fixture.mjs";
import {
  prepareWriterEvidence,
  reconcileWriterEvidence,
} from "../scripts/writer-evidence.js";
import {
  readPromotionTransfer,
  restorePromotionTransfer,
} from "../scripts/promotion-transfer.js";
import { downloadPromotionEvidence } from "../scripts/download-evidence.js";
import {
  download,
  exportHistoryRecord,
  readEffectHistory,
} from "../scripts/release-provider.js";
import { temporaryDirectory } from "./temporary-directory.js";
import { capturePromotionInput } from "../scripts/promotion-transfer.js";
import {
  sealBundle,
  sha256,
  save,
  evidenceIndex,
} from "../scripts/release-records.js";

const start = new Date(Date.now() - 10000),
  end = new Date(start.getTime() + 90 * 86400000).toISOString();
const read = (path) => JSON.parse(readFileSync(path));
function operation(t, pilotRetirement = false) {
  const world = writerWorld(t, "promote", { pilotRetirement });
  const { root, env, directory } = world;
  // Independently compressible, repeated admission bytes available to every service.
  writeFileSync(
    join(directory, "proof.json"),
    JSON.stringify({ subject: "evidence".repeat(20000) }),
  );
  sealBundle(directory, env.MANIFEST_SHA);
  const retain = (id, name, from) => {
    const metadata = world.retainNativeArtifact(id, name, from);
    world.update((state) => {
      const run = state.routes["actions/runs/17/attempts/1"];
      run.created_at = start.toISOString();
      state.routes["actions/runs/17"].created_at = run.created_at;
      for (const entry of [
        state.routes["actions/artifacts/" + id],
        state.routes["actions/runs/17/artifacts?per_page=100"].artifacts.find(
          (x) => x.id === id,
        ),
      ])
        entry.expires_at = end;
    });
    return metadata;
  };
  retain(50, "admitted-promote-1");
  const settle = (service, conclusion = "success") =>
    world.update((state) => {
      const job = state.routes[
        "actions/runs/17/attempts/1/jobs?per_page=100"
      ].jobs.find((j) => j.name === service);
      Object.assign(job, {
        status: "completed",
        conclusion,
        completed_at: "2026-11-13T00:02:00Z",
      });
    });
  const writer = (service, extra = {}) => {
    const origin = {
      ...env,
      GITHUB_JOB: service,
      RUNNER_TEMP: root,
      PROMOTION_INPUT_INDEX: join(root, service + "-input.json"),
      ...extra,
    };
    if (service === "github")
      Object.assign(origin, {
        ACTIONS_ID_TOKEN_REQUEST_URL: "",
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: "",
        NPM_CONTINUATION_ID: "60",
        NPM_CONTINUATION_DIGEST:
          world.state().routes["actions/artifacts/60"].digest,
      });
    const result = world.run("promote-" + service, origin);
    assert.equal(result.status, 0, result.stderr);
    const prepare = (overrides = {}) =>
      prepareWriterEvidence(
        directory,
        "effect-promote-" + service + "-1",
        { ...origin, WRITER_RESULT: "success", ...overrides },
        { read: (path) => world.state().routes[path] },
      );
    return { origin, prepare };
  };
  return { ...world, writer, settle, retain };
}
function unpack(root, record, name) {
  const out = join(root, name);
  mkdirSync(out);
  execFileSync(process.platform === "win32" ? "python" : "python3", [
    "scripts/extract-artifact.py",
    record.path,
    out,
    "20000000",
  ]);
  return out;
}

// Simulate the original becoming visible after admission selected a recovery.
// Both transports contain identical bytes. Only the acknowledged ID is valid.
function showLateAdmission(world) {
  world.update((state) => {
    const admissionMeta = state.routes["actions/artifacts/50"];
    const late = { ...admissionMeta, id: 49 };
    admissionMeta.name += "-recovery-2";
    const listed = state.routes["actions/runs/17/artifacts?per_page=100"];
    listed.artifacts.find(({ id }) => id === 50).name = admissionMeta.name;
    listed.artifacts.unshift(late);
    listed.total_count++;
    state.routes["actions/artifacts/49"] = late;
    state.binary["actions/artifacts/49/zip"] =
      state.binary["actions/artifacts/50/zip"];
  });
}

test("legacy full transfers require an unambiguous original admission", (t) => {
  const world = operation(t, true);
  world.writer("npm");
  const legacy = join(world.root, "legacy");
  cpSync(world.directory, legacy, {
    recursive: true,
    filter: (path) => !path.endsWith("promotion-admission-17-1.json"),
  });
  sealBundle(legacy, world.env.MANIFEST_SHA);
  world.retain(60, "effect-promote-npm-1", legacy);
  world.settle("npm");
  world.settle("github", "skipped");
  const summary = join(world.root, "legacy-observation");
  const result = world.independent({
    PROMOTION_OBSERVATION_DIRECTORY: summary,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    read(join(summary, "promotion-observation.json")).admission.id,
    50,
  );
  showLateAdmission(world);
  const ambiguous = world.independent();
  assert.notEqual(ambiguous.status, 0);
  assert.match(ambiguous.stderr, /ambiguous legacy promotion admission/u);
  assert.equal(world.state().mutations.length, 3);
});

test("full promotion services must agree on one admission ID even for byte-identical uploads", (t) => {
  const world = operation(t);
  world.writer("npm");
  world.retain(60, "effect-promote-npm-1", world.directory);
  world.settle("npm");
  world.writer("github");
  const path = join(world.directory, "promotion-admission-17-1.json");
  const ref = read(path);
  assert.equal(ref.id, 50);
  writeFileSync(path, JSON.stringify({ ...ref, id: 49 }));
  sealBundle(world.directory, world.env.MANIFEST_SHA);
  world.retain(61, "effect-promote-github-1", world.directory);
  world.settle("github");
  showLateAdmission(world);
  const result = world.independent();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Conflicting promotion admission references/u);
  assert.equal(world.state().mutations.length, 4);
});

test("a successful npm-only promotion reassembles from one immutable admission and a smaller effect ZIP", (t) => {
  const world = operation(t, true);
  const { prepare } = world.writer("npm");
  const packed = prepare();
  const output = unpack(world.root, packed, "npm-effect");
  assert.ok(!readdirSync(output).includes("proof.json"));
  assert.ok(readdirSync(output).includes("npm-continuation.json"));
  const full = prepare({ WRITER_RESULT: "failure" });
  assert.ok(packed.size * 90 * 24 < full.size * 90 * 24);
  t.diagnostic("Matched writer ZIP bytes " + full.size + " → " + packed.size);
  world.retain(60, "effect-promote-npm-1", output);
  world.settle("npm");
  world.settle("github", "skipped");
  const summary = join(world.root, "receipt");
  const observed = world.independent({
    PROMOTION_OBSERVATION_DIRECTORY: summary,
  });
  assert.equal(observed.status, 0, observed.stderr);
  assert.deepEqual(
    readFileSync(join(observed.output, "proof.json")),
    readFileSync(join(world.directory, "proof.json")),
  );
  assert.equal(
    read(join(observed.output, "promotion-completion-18-1.json")).state,
    "completed",
  );
  assert.deepEqual(readdirSync(summary), ["promotion-observation.json"]);
  const receipt = read(join(summary, "promotion-observation.json"));
  assert.equal(receipt.writers.npm.id, 60);
  assert.equal(receipt.writers.github, null);
  assert.equal(receipt.admission.id, 50);
  assert.equal(receipt.observer.run, "18");
  assert.equal(receipt.origin.run, "17");
  world.update((state) => delete state.binary["actions/jobs/2/logs"]);
  const missing = join(world.root, "missing-log");
  const unavailable = world.independent({
    PROMOTION_OBSERVATION_DIRECTORY: missing,
  });
  assert.notEqual(unavailable.status, 0);
  assert.equal(
    read(join(missing, "promotion-observation.json")).state,
    "completion-unconfirmed",
  );
  assert.equal(world.state().mutations.length, 3);
});

test("two compact writers reconstruct one verified cold operation and refuse altered or expired inputs", async (t) => {
  const world = operation(t);
  const { root, env } = world;
  const npm = world.writer("npm").prepare();
  const from = unpack(root, npm, "npm");
  const npmArtifact = world.retain(60, "effect-promote-npm-1", from);
  world.settle("npm");
  const github = world.writer("github").prepare();
  const second = unpack(root, github, "github");
  assert.ok(!readdirSync(second).includes("npm-continuation.json"));
  const githubArtifact = world.retain(61, "effect-promote-github-1", second);
  world.settle("github");
  const requests = [];
  const active = async (name, alter = () => {}, role = "github") => {
    const state = world.state();
    alter(state);
    const destination = join(root, name);
    const options = {
      id: role === "github" ? 61 : 60,
      destination,
      runId: 17,
      repositoryId: 11,
      headSha: env.GITHUB_SHA,
      read: async (path) => {
        const route = path.slice(1);
        if (route.endsWith("/zip")) {
          requests.push(route);
          return Buffer.from(state.binary[route], "base64");
        }
        return state.routes[route];
      },
    };
    await downloadPromotionEvidence(options, {
      ...env,
      PROMOTION_PREDECESSOR: role,
      RUNNER_TEMP: root,
      NPM_CONTINUATION_ID: "60",
      NPM_CONTINUATION_DIGEST: npmArtifact.digest,
      GITHUB_CONTINUATION_ID: "61",
      GITHUB_CONTINUATION_DIGEST: githubArtifact.digest,
    });
    return destination;
  };
  const live = await active("current");
  assert.equal(new Set(requests).size, 3);
  assert.equal(requests.length, 3);
  assert.deepEqual(
    readFileSync(join(live, "evidence-index.json")),
    readFileSync(join(world.directory, "evidence-index.json")),
  );
  await assert.rejects(
    active(
      "expired",
      (state) => (state.routes["actions/artifacts/50"].expired = true),
    ),
  );
  await assert.rejects(
    active(
      "short",
      (state) =>
        (state.routes["actions/artifacts/60"].expires_at = new Date(
          start.getTime() + 1000,
        ).toISOString()),
    ),
    /custody/u,
  );
  showLateAdmission(world);
  const summary = join(root, "observation");
  const observed = world.independent({
    PROMOTION_OBSERVATION_DIRECTORY: summary,
  });
  assert.equal(observed.status, 0, observed.stderr);
  assert.equal(
    read(join(summary, "promotion-observation.json")).admission.id,
    50,
  );
  assert.equal(
    read(join(summary, "promotion-observation.json")).writers.github.id,
    61,
  );
  assert.equal(world.state().mutations.length, 4);
  // The history and recovery paths start with only the final original artifact.
  const state = world.state();
  const provider = {
    run: state.routes["actions/runs/17"],
    jobs: state.routes["actions/runs/17/attempts/1/jobs?per_page=100"],
  };
  const history = join(root, "history");
  mkdirSync(history);
  const requested = [];
  const acquired = download(17, 1, "effect-promote-github-1", history, {
    api: (path) => state.routes[path],
    provider: () => provider,
    pages: (path) => state.routes[path].artifacts,
    jobLog: (id) =>
      Buffer.from(state.binary["actions/jobs/" + id + "/logs"], "base64"),
    bytes: (id) => {
      requested.push(id);
      assert.notEqual(id, 49, "Ignored the acknowledged recovery ID");
      return Buffer.from(
        state.binary["actions/artifacts/" + id + "/zip"],
        "base64",
      );
    },
  });
  assert.deepEqual(requested.sort(), [50, 60, 61]);
  assert.deepEqual(
    readFileSync(join(acquired.directory, "evidence-index.json")),
    readFileSync(join(live, "evidence-index.json")),
  );
  const entry = {
    ...provider,
    phase: "promote",
    service: "github",
    writerReceipt: acquired.writerReceipt,
    promotionTransfer: acquired.promotionTransfer,
  };
  entry.journal = readFileSync(
    join(acquired.directory, "promote-github-17-1.jsonl"),
  );
  entry.operationEvidence = {
    "availability-operation.json": readFileSync(
      join(acquired.directory, "availability-operation.json"),
    ).toString("base64"),
  };
  const signed = exportHistoryRecord([entry]);
  assert.deepEqual(
    signed.entries[0].promotionTransfer,
    acquired.promotionTransfer,
  );
  // The trust boundary supplies the already authenticated checkpoint after live providers expire.
  const replay = () =>
    readEffectHistory(
      {},
      history,
      {},
      { pages: () => [], checkpoint: () => signed.entries },
    );
  assert.deepEqual(replay()[0].journal, entry.journal);
  signed.entries[0].journal = Buffer.from("changed").toString("base64");
  assert.throws(replay);
  const descriptor = join(second, "promotion-transfer.json");
  const original = read(descriptor);
  const artifact = state.routes["actions/artifacts/61"];
  const admission = unpack(root, { path: join(root, "50.zip") }, "admission");
  const prior = await active("prior", undefined, "npm");
  const restore = (name) =>
    restorePromotionTransfer(
      { directory: second, artifact },
      readPromotionTransfer(second, artifact, "github"),
      { directory: admission, artifact: state.routes["actions/artifacts/50"] },
      { directory: prior, artifact: state.routes["actions/artifacts/60"] },
      join(root, name),
    );
  restore("control");
  for (const [mutate, reason] of [
    [(record) => (record.npm.id = 61), /Cyclic/u],
    [
      (record) => (record.admission.digest = "sha256:" + "0".repeat(64)),
      /equal/u,
    ],
    [(record) => (record.operationId = "f".repeat(64)), /equal/u],
    [
      (record) => (record.predecessorIndexSha256 = "a".repeat(64)),
      /inventory changed/u,
    ],
    [(record) => (record.npm.attempt = 2), /predecessor identity/u],
  ]) {
    const modified = structuredClone(original);
    mutate(modified);
    writeFileSync(descriptor, JSON.stringify(modified));
    assert.throws(() => restore("invalid"), reason);
  }
  writeFileSync(descriptor, JSON.stringify(original));
  writeFileSync(join(second, "unknown.json"), "{}");
  assert.throws(() => restore("unknown"), /Unexpected delta/u);
});

for (const independent of [false, true])
  test(`${independent ? "independent" : "active"} outage during completion preserves the last observations and retry hint offline`, (t) => {
    const world = operation(t, true);
    world.writer("npm");
    const npm = world.retain(60, "effect-promote-npm-1", world.directory);
    world.settle("npm");
    world.settle("github", "skipped");
    const summary = join(world.root, "unconfirmed");
    const retryAt = new Date(Date.now() + 600000).toISOString();
    world.update((state) => {
      state.observationOutage = { retryAt };
    });
    const result = independent
      ? world.independent({ PROMOTION_OBSERVATION_DIRECTORY: summary })
      : world.run("complete", {
          PROMOTION_OBSERVATION_DIRECTORY: summary,
          NPM_RESULT: "success",
          GITHUB_RESULT: "skipped",
          NPM_CONTINUATION_ID: "60",
          NPM_CONTINUATION_DIGEST: npm.digest,
          GITHUB_CONTINUATION_ID: "",
          ACTIONS_ID_TOKEN_REQUEST_URL: "",
          ACTIONS_ID_TOKEN_REQUEST_TOKEN: "",
        });
    assert.ifError(result.error);
    assert.notEqual(result.status, 0);
    const state = world.state();
    assert.ok(
      state.observationOutage.offlineAt,
      "The live label check must actually reach the outage",
    );
    const receipt = read(join(summary, "promotion-observation.json"));
    assert.equal(receipt.state, "completion-unconfirmed");
    assert.deepEqual(receipt.lastConfirmed, {
      packages: state.npm,
      github: null,
    });
    assert.ok(Date.parse(receipt.earliestUsefulRetryAt) >= Date.parse(retryAt));
    assert.equal(receipt.error.httpStatus, 429);
    assert.deepEqual(receipt.writers.npm, {
      id: 60,
      digest: npm.digest,
      attempt: 1,
    });
    assert.equal(receipt.writers.github, null);
    assert.equal(receipt.admission.id, 50);
    assert.equal(state.calls.length, state.observationOutage.offlineAt);
    assert.equal(state.mutations.length, 3);
    const saved = read(
      join(
        independent ? result.output : world.directory,
        `promotion-completion-${independent ? 18 : 17}-1.json`,
      ),
    );
    assert.deepEqual(saved.lastConfirmed, receipt.lastConfirmed);
    assert.equal(saved.earliestUsefulRetryAt, receipt.earliestUsefulRetryAt);
  });

test("optional promotion custody reads share one short allowance and fall back before upload", (t) => {
  const world = operation(t);
  world.writer("npm");
  world.retain(60, "effect-promote-npm-1", world.directory);
  world.settle("npm");
  const { origin } = world.writer("github");
  const state = world.state();
  const started = 1000;
  for (const stop of [2, 3]) {
    let time = started;
    const calls = [];
    const packed = prepareWriterEvidence(
      world.directory,
      "effect-promote-github-1",
      { ...origin, WRITER_RESULT: "success" },
      {
        now: () => time,
        read: (path, args, options) => {
          calls.push({ path, deadline: options?.deadline });
          time =
            calls.length === stop
              ? (options?.deadline ?? started + 60000)
              : time + 10;
          return state.routes[path];
        },
      },
    );
    assert.equal(
      packed.custody,
      undefined,
      "A late custody response must not authorize a delta",
    );
    assert.equal(calls.length, stop);
    const deadline = calls[0].deadline;
    assert.ok(deadline > started && deadline <= started + 15000);
    assert.ok(calls.every((call) => call.deadline === deadline));
    const restored = unpack(world.root, packed, "deadline-" + stop);
    assert.deepEqual(evidenceIndex(restored), evidenceIndex(world.directory));
  }
  assert.equal(world.state().mutations.length, 4);
});

test("short or unknown custody preserves full evidence, including one-shot fallback after upload", async (t) => {
  const world = operation(t, true);
  const { prepare, origin } = world.writer("npm");
  const packed = prepare();
  const transport = join(dirname(packed.path), "transport.json");
  assert.ok(packed.custody);
  const found = {
    ...world.state().routes["actions/artifacts/50"],
    id: 60,
    name: packed.name,
    digest: packed.digest,
    size_in_bytes: packed.size,
    expires_at: new Date(Date.parse(end) + 1000).toISOString(),
  };
  const response = await reconcileWriterEvidence(
    transport,
    1,
    {
      ...origin,
      UPLOAD_ID: "60",
      UPLOAD_DIGEST: packed.digest,
      UPLOAD_RESULT: "success",
    },
    { read: async () => found },
  );
  assert.equal(response, null);
  const full = read(transport);
  assert.ok(!full.custody);
  const fallback = unpack(world.root, full, "fallback");
  assert.ok(readdirSync(fallback).includes("proof.json"));
  world.retain(61, "effect-promote-npm-1-recovery-2", fallback);
  world.settle("npm");
  world.settle("github", "skipped");
  showLateAdmission(world);
  const summary = join(world.root, "fallback-observation");
  const result = world.independent({
    PROMOTION_OBSERVATION_DIRECTORY: summary,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    read(join(summary, "promotion-observation.json")).admission.id,
    50,
  );
  assert.equal(world.state().mutations.length, 3);
  world.update(
    (state) => delete state.routes["actions/artifacts/50"].expires_at,
  );
  assert.equal(prepare().custody, undefined);
  world.update((state) => {
    state.routes["actions/artifacts/50"].expired = true;
  });
  const expired = world.independent();
  assert.notEqual(expired.status, 0);
  assert.match(expired.stderr, /Expired native artifact/u);
  assert.equal(world.state().mutations.length, 3);
});

test("an interrupted promotion keeps the full unknown outcome and permits only observation", (t) => {
  const world = operation(t, true);
  world.update((state) => {
    state.failAfterNpmWrites = 1;
  });
  const env = {
    ...world.env,
    RUNNER_TEMP: world.root,
    GITHUB_JOB: "npm",
    PROMOTION_INPUT_INDEX: join(world.root, "first-index.json"),
    WRITER_RESULT: "failure",
  };
  const failed = world.run("promote-npm", env);
  assert.notEqual(failed.status, 0);
  const transfer = prepareWriterEvidence(
    world.directory,
    "effect-promote-npm-1",
    env,
    {
      read: () =>
        assert.fail("Failed writers must not depend on original custody"),
    },
  );
  const output = unpack(world.root, transfer, "failed");
  const original = readFileSync(
    join(world.directory, "promote-npm-17-1.jsonl"),
  );
  assert.match(original.toString(), /outcome-unknown/u);
  assert.deepEqual(
    readFileSync(join(output, "promote-npm-17-1.jsonl")),
    original,
  );
  assert.ok(readdirSync(output).includes("writer-admission.json"));
  world.retain(60, "effect-promote-npm-1", output);
  world.settle("npm", "failure");
  world.settle("github", "skipped");
  world.update((state) => {
    delete state.failAfterNpmWrites;
  });
  showLateAdmission(world);
  const receipt = join(world.root, "failed-observation");
  const result = world.independent({
    PROMOTION_OBSERVATION_DIRECTORY: receipt,
  });
  assert.notEqual(result.status, 0);
  assert.equal(
    read(join(receipt, "promotion-observation.json")).state,
    "writer-operation-incomplete",
  );
  assert.equal(
    read(join(receipt, "promotion-observation.json")).admission.id,
    50,
  );
  assert.equal(world.state().mutations.length, 1);
});

test("2.0.0 transfer fixture retains exact service bytes with fewer uploaded bytes and byte-hours", (t) => {
  // Exercise the transport independently of npm and release authorization.
  const root = temporaryDirectory(t, "promotion-storage-");
  const input = join(root, "admission");
  mkdirSync(input);
  const controller = "1".repeat(40);
  const subject = { version: "2.0.0", source: { commit: controller } };
  save(join(input, "release-manifest.json"), subject);
  const manifestSha256 = sha256(
    readFileSync(join(input, "release-manifest.json")),
  );
  save(join(input, "availability-operation.json"), {
    manifestSha256,
    source: controller,
    version: subject.version,
  });
  const operationId = sha256(
    readFileSync(join(input, "availability-operation.json")),
  );
  save(join(input, "writer-admission.json"), {
    phase: "promote",
    controller,
    origin: { run: "1", attempt: "1" },
    scope: { manifestSha256, operationSha256: operationId },
  });
  for (const name of ["report-root.json", "report-isolated.json"])
    save(join(input, name), {
      workloads: Array.from({ length: 1600 }, (_, i) =>
        sha256(Buffer.from(String(i))),
      ),
    });
  sealBundle(input, manifestSha256);
  const admission = {
    id: 50,
    name: "admitted-promote-1",
    digest: "sha256:" + "a".repeat(64),
    expired: false,
    expires_at: end,
    workflow_run: {
      id: 1,
      repository_id: 11,
      head_repository_id: 11,
      head_sha: controller,
    },
  };
  const env = {
    ...process.env,
    MANIFEST_SHA: manifestSha256,
    ADMISSION_ARTIFACT_ID: "50",
    ADMISSION_ARTIFACT_DIGEST: admission.digest,
    ADMISSION_RECEIPT_SHA: sha256(
      readFileSync(join(input, "writer-admission.json")),
    ),
    OPERATION_SHA: operationId,
    GITHUB_REPOSITORY_ID: "11",
    GITHUB_SHA: controller,
    GITHUB_RUN_ID: "1",
    GITHUB_RUN_ATTEMPT: "2",
    GITHUB_JOB: "npm",
    GITHUB_OUTPUT: join(root, "out"),
    RUNNER_TEMP: root,
    PROMOTION_INPUT_INDEX: join(root, "before.json"),
  };
  const pack = (from, result) =>
    prepareWriterEvidence(
      from,
      "effect-promote-npm-2",
      { ...env, WRITER_RESULT: result },
      {
        read: (key) =>
          key === "actions/runs/1"
            ? { created_at: start.toISOString(), head_sha: controller, id: 1 }
            : admission,
      },
    );
  const base = unpack(root, pack(input, "failure"), "original");
  capturePromotionInput(input, env);
  const origin = { service: "npm", run: "1", attempt: "2" };
  const line =
    JSON.stringify({ ...origin, controller, manifestSha256, state: "intent" }) +
    "\n";
  writeFileSync(
    join(input, "promote-npm-1-2.jsonl"),
    line +
      JSON.stringify({
        state: "completed",
        intentSha256: sha256(Buffer.from(line)),
      }) +
      "\n",
  );
  save(join(input, "npm-continuation.json"), { origin, operationId });
  sealBundle(input, manifestSha256);
  const compact = pack(input, "success"),
    full = pack(input, "failure");
  const directory = unpack(root, compact, "effect");
  const artifact = {
    ...admission,
    id: 60,
    name: compact.name,
    digest: compact.digest,
  };
  const record = readPromotionTransfer(directory, artifact, "npm");
  const restored = restorePromotionTransfer(
    { directory, artifact },
    record,
    { directory: base, artifact: admission },
    undefined,
    join(root, "restored"),
  );
  assert.deepEqual(evidenceIndex(restored), evidenceIndex(input));
  assert.ok(compact.size < full.size);
  t.diagnostic(
    "Matched 2.0.0 ZIP bytes " +
      full.size +
      " → " +
      compact.size +
      "; projected 90-day byte-hours " +
      full.size * 2160 +
      " → " +
      compact.size * 2160,
  );
});
