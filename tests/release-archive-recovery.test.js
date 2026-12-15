// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { acquireArchivePredecessor } from "../scripts/admit-release-evidence.js";
import {
  acquireRecoveryJournal,
  verifyBundle,
} from "../scripts/release-evidence.js";
import {
  effectJournal,
  jsonBytes,
  sealBundle,
  sha256,
  sha512,
} from "../scripts/release-records.js";
import { reconcileObserved } from "../scripts/release-recovery.js";
import { temporaryDirectory } from "./temporary-directory.js";

const controller = "e1a4a4671e6db94ce64bf76c249a1a2851b2e5e7";
const archive = { run: "44088348567", attempt: "1" };
const registry = { run: "44086406246", attempt: "1", controller };

// Real issued coordinates, synthetic data: the provider download boundary
// supplies the already authenticated writer receipt and original extracted bytes.
function fixture(t) {
  const root = temporaryDirectory(t, "archive-readback-");
  const original = join(root, "effect"),
    output = join(root, "admission");
  mkdirSync(original);
  mkdirSync(output);
  const bytes = Buffer.from("test tarball");
  const legacy = JSON.parse(
    readFileSync(
      new URL("./fixtures/release/qualified-1.0.0.json", import.meta.url),
    ),
  );
  const release = JSON.parse(Buffer.from(legacy.manifest, "base64"));
  for (const subject of [release, ...release.platformArchives]) {
    subject.version = "1.0.2";
    Object.assign(subject.archive, {
      size: bytes.length,
      sha256: sha256(bytes),
      integrity: sha512(bytes),
    });
    writeFileSync(join(original, subject.archive.filename), bytes);
  }
  for (const path of [
    "schemas/effective-policy.schema.json",
    "assets/default-json-quality-policy.json",
  ])
    if (!release.archive.files.some((f) => f.path === path))
      release.archive.files.push({ path, size: 1, sha256: "f".repeat(64) });
  const manifest = jsonBytes(release),
    manifestSha256 = sha256(manifest);
  const review = Buffer.from("review"),
    acceptance = Buffer.from("acceptance");
  const put = (name, data) => writeFileSync(join(original, name), data);
  put("release-manifest.json", manifest);
  put("release-review.json", review);
  put("release-acceptance.json", acceptance);
  put(
    "signed-tag.json",
    jsonBytes({ reference: { object: { sha: "b".repeat(40) } } }),
  );
  const context = { registry };
  const admitted = {
    schemaVersion: 1,
    state: "admitted-read-only",
    phase: "archive",
    controller,
    origin: archive,
    release,
    context,
    scope: {
      manifestSha256,
      reviewSha256: sha256(review),
      acceptanceSha256: sha256(acceptance),
    },
  };
  put("writer-admission.json", jsonBytes(admitted));
  put("context.json", jsonBytes(context));
  sealBundle(original, manifestSha256);
  const intent = {
    state: "intent",
    operation: "archive",
    ...archive,
    controller,
    package: release.package,
    integrity: release.archive.integrity,
    source: release.source.commit,
    manifestSha256,
    version: release.version,
  };
  const request = Buffer.from(JSON.stringify(intent) + "\n");
  const inventory = {
    schemaVersion: 1,
    manifestSha256,
    assets: [
      {
        name: "release-manifest.json",
        size: manifest.length,
        sha256: manifestSha256,
      },
    ],
  };
  const record = {
    schemaVersion: 1,
    owner: "maksymshostak",
    phase: "archive",
    ...archive,
    manifestSha256,
    version: release.version,
    disposition: "complete-read-only",
    journalSha256: sha256(request),
    assetsIntentSha256: sha256(jsonBytes(inventory)),
    artifactSha256: "c".repeat(64),
    acceptedAt: "2026-12-15T00:00:00Z",
    rationale: "Read back the immutable release after interrupted publication.",
  };
  put(effectJournal("archive", archive), request);
  put("archive-assets-intent.json", jsonBytes(inventory));
  verifyBundle(original, manifestSha256, record);
  const env = {
    PREVIOUS_RUN: registry.run,
    PREVIOUS_ATTEMPT: registry.attempt,
    MANIFEST_SHA: manifestSha256,
    REVIEW_SHA: sha256(review),
    ACCEPTANCE_SHA: sha256(acceptance),
    RECOVERY_JSON: JSON.stringify(record),
    GITHUB_REPOSITORY_ID: "11",
  };
  const digest = "sha256:" + record.artifactSha256;
  const effect = {
    directory: original,
    identity: { id: 99, digest },
    writerReceipt: {
      jobId: 42,
      receipt: {
        controller,
        run: Number(archive.run),
        attempt: 1,
        job: "archive",
        id: 99,
        digest,
        repositoryId: 11,
        headRepositoryId: 11,
      },
    },
  };
  const calls = [];
  const readers = {
    collect: async () => {
      calls.push("acknowledgement");
      throw new Error("Missing public-registry acknowledgement");
    },
    downloadEffect: (run, attempt, name) => {
      calls.push([run, attempt, name]);
      return effect;
    },
  };
  return {
    output,
    root,
    original,
    env,
    readers,
    calls,
    effect,
    admitted,
    record,
    request,
    manifest,
    inventory,
  };
}

test("the issued failed archive reopens its original registry evidence for immutable readback without an upload notice", async (t) => {
  const f = fixture(t);
  const index = readFileSync(join(f.original, "evidence-index.json"));
  await acquireArchivePredecessor(f.output, f.root, f.env, f.readers);
  assert.deepEqual(f.calls, [
    [archive.run, archive.attempt, "effect-archive-1"],
  ]);
  assert.deepEqual(
    readdirSync(f.output).filter((name) => name.startsWith("writer-admission")),
    ["writer-admission-44088348567-1.json"],
  );
  assert.deepEqual(
    readFileSync(join(f.output, "writer-admission-44088348567-1.json")),
    readFileSync(join(f.original, "writer-admission.json")),
  );
  acquireRecoveryJournal(f.output, f.root, f.env, () =>
    assert.fail("Duplicate download"),
  );
  assert.deepEqual(
    readFileSync(join(f.original, "evidence-index.json")),
    index,
  );
  assert.deepEqual(
    readFileSync(join(f.output, effectJournal("archive", archive))),
    f.request,
  );
  const operations = [];
  const live = {
    id: 123,
    draft: false,
    immutable: true,
    assets: f.inventory.assets.map((a) => ({
      name: a.name,
      size: a.size,
      digest: "sha256:" + a.sha256,
    })),
  };
  const recovery = reconcileObserved(
    f.output,
    join(f.root, "readback"),
    f.env,
    {
      provider: () => ({
        run: {
          id: Number(archive.run),
          run_attempt: 1,
          event: "workflow_dispatch",
          path: ".github/workflows/github-release.yml",
          repository: { full_name: "Hadden-Industries/json-quality" },
          head_repository: { full_name: "Hadden-Industries/json-quality" },
          head_branch: "main",
          head_sha: controller,
          status: "completed",
          conclusion: "failure",
        },
      }),
      api: () => live,
      gh: (args) => {
        operations.push(args[1]);
        if (args[1] === "download")
          writeFileSync(join(args.at(-1), "release-manifest.json"), f.manifest);
        return "{}";
      },
      observeReleaseAttestation: () => {
        operations.push("attestation");
      },
      verifyNativeAssets: () => {
        operations.push("assets");
        return [
          { name: "release-manifest.json", nativeOutputSha256: "a".repeat(64) },
        ];
      },
    },
  );
  assert.equal(recovery.archive.observed.immutableRelease, 123);
  assert.deepEqual(operations, ["download", "attestation", "verify", "assets"]);
});

test("current runs and unrelated recoveries require a registry acknowledgement without fallback", async (t) => {
  const f = fixture(t);
  for (const change of [
    { RECOVERY_JSON: "" },
    { PREVIOUS_RUN: "44086406247" },
    { PREVIOUS_ATTEMPT: "2" },
    ...[
      { run: "44088348568" },
      { attempt: "2" },
      { phase: "stage" },
      { version: "1.0.3" },
      { disposition: "repeat" },
    ].map((patch) => ({
      RECOVERY_JSON: JSON.stringify({ ...f.record, ...patch }),
    })),
  ]) {
    const env = { ...f.env, ...change };
    f.calls.length = 0;
    await assert.rejects(
      acquireArchivePredecessor(f.output, f.root, env, f.readers),
      /Missing public-registry acknowledgement/u,
    );
    assert.deepEqual(f.calls, ["acknowledgement"]);
    assert.deepEqual(readdirSync(f.output), []);
  }
});

test("read-only recovery refuses changed writer receipts, decision bytes, registry origin, journals and asset intents", async (t) => {
  const f = fixture(t);
  for (const change of [
    { ACCEPTANCE_SHA: "e".repeat(64) },
    { REVIEW_SHA: "d".repeat(64) },
    { GITHUB_REPOSITORY_ID: "12" },
    ...[
      "journalSha256",
      "assetsIntentSha256",
      "artifactSha256",
      "manifestSha256",
    ].map((key) => ({
      RECOVERY_JSON: JSON.stringify({ ...f.record, [key]: "f".repeat(64) }),
    })),
  ]) {
    await assert.rejects(
      acquireArchivePredecessor(
        f.output,
        f.root,
        { ...f.env, ...change },
        f.readers,
      ),
      assert.AssertionError,
    );
    assert.deepEqual(readdirSync(f.output), []);
  }
  for (const patch of [
    { controller: "b".repeat(40) },
    { attempt: 2 },
    { job: "admit" },
    { id: 199 },
  ]) {
    const effect = structuredClone(f.effect);
    Object.assign(effect.writerReceipt.receipt, patch);
    await assert.rejects(
      acquireArchivePredecessor(f.output, f.root, f.env, {
        ...f.readers,
        downloadEffect: () => effect,
      }),
      assert.AssertionError,
    );
  }
  f.admitted.context.registry = { ...registry, run: "44086406247" };
  writeFileSync(
    join(f.original, "writer-admission.json"),
    jsonBytes(f.admitted),
  );
  sealBundle(f.original, f.env.MANIFEST_SHA);
  await assert.rejects(
    acquireArchivePredecessor(f.output, f.root, f.env, f.readers),
    assert.AssertionError,
  );
  assert.deepEqual(readdirSync(f.output), []);
});
