// SPDX-License-Identifier: AGPL-3.0-only
// Local archival identity and propagation scenarios adapted from Markdown Quality v4.0.1.
import test from "node:test";
import assert from "node:assert/strict";
import { observeArchiveCompletion } from "../scripts/archive-observation.js";

function fixture(stable = true) {
  const prior = { id: 100, tag_name: "v1.0.1", prerelease: false };
  const subject = {
    version: "1.0.2",
    releaseId: 102,
    tagSha: "a".repeat(40),
    stableDefault: stable,
    priorGithubLatest: prior,
    npmTag: stable ? "latest" : "pilot",
    packages: [
      { package: "@hadden-industries/json-quality", priorLatest: "1.0.1" },
    ],
    assets: [
      {
        name: "release-manifest.json",
        size: 9,
        digest: "sha256:" + "b".repeat(64),
        id: 98,
      },
    ],
  };
  const live = {
    id: 102,
    tag_name: "v1.0.2",
    prerelease: !stable,
    immutable: true,
    draft: false,
    assets: structuredClone(subject.assets),
  };
  const calls = [];
  let elapsed = 0;
  const operations = {
    now: () => elapsed,
    wallNow: () => Date.parse("2026-12-15T00:00:00Z") + elapsed,
    sleep: (wait) => {
      elapsed += wait;
    },
    random: () => 0,
    verifyNative: (deadline) => {
      calls.push("native");
      assert.equal(deadline, 300000);
    },
    readTag: () => {
      calls.push("tag");
      return subject.tagSha;
    },
    readRelease: () => {
      calls.push("release");
      return live;
    },
    readLatest: () => {
      calls.push("latest");
      return stable ? live : { ...prior, immutable: true, draft: false };
    },
    readPackageTags: () => {
      calls.push("npm");
      return {
        pilot: subject.version,
        latest: stable ? subject.version : "1.0.1",
      };
    },
    write: () => assert.fail("Observer attempted a provider mutation"),
  };
  return { subject, live, calls, operations, prior };
}

test("archive observation tolerates only the approved prior labels under one native verification", () => {
  const { subject, operations, calls, prior } = fixture();
  const read = operations.readLatest;
  operations.readLatest = () =>
    operations.now() === 0
      ? { ...prior, immutable: true, draft: false }
      : read();
  const result = observeArchiveCompletion(subject, operations);
  assert.equal(result.state, "completed");
  assert.equal(result.latest.id, 102);
  assert.equal(result.observations, 2);
  assert.equal(calls.filter((v) => v === "native").length, 1);
  assert.equal(calls.filter((v) => v === "release").length, 2);
  assert.equal(calls.filter((v) => v === "npm").length, 2);
});
test("1.0.2 readback refuses a different immutable ID even with the expected version", () => {
  const { subject, operations, live } = fixture();
  live.id = 101;
  assert.throws(
    () => observeArchiveCompletion(subject, operations),
    /identity changed/u,
  );
  assert.equal(operations.now(), 0);
});
test("pilot and RC preserve their exact defaults and reject any conflicting identity without waiting", () => {
  for (const version of ["1.0.2", "1.0.2-rc.1"]) {
    const { subject, operations, live } = fixture(false);
    subject.version = version;
    live.tag_name = "v" + version;
    assert.equal(
      observeArchiveCompletion(subject, operations).state,
      "completed",
    );
    for (const override of [
      { readLatest: () => ({ ...live, id: 100 }) },
      { readTag: () => "e".repeat(40) },
      { readPackageTags: () => ({ latest: "1.0.0", pilot: version }) },
      {
        readRelease: () => ({
          ...live,
          assets: [...live.assets, { name: "other" }],
        }),
      },
      {
        readRelease: () => ({
          ...live,
          assets: [{ ...live.assets[0], id: 99 }],
        }),
      },
      { readRelease: () => ({ ...live, prerelease: false }) },
      {
        readRelease: () => {
          throw Object.assign(new Error("denied"), { httpStatus: 403 });
        },
      },
    ])
      assert.throws(() =>
        observeArchiveCompletion(subject, { ...operations, ...override }),
      );
    assert.equal(operations.now(), 0);
  }
});
test("an approved prior view stays unconfirmed at the deadline, retaining the server wait", () => {
  const { subject, operations, prior, calls } = fixture();
  const expected = new Date(operations.wallNow() + 601000).toISOString();
  let reads = 0;
  operations.readLatest = () => {
    if (reads++)
      throw Object.assign(new Error("slow"), {
        retryable: true,
        retryAfterMs: 600000,
      });
    return { ...prior, immutable: true, draft: false };
  };
  const result = observeArchiveCompletion(subject, operations);
  assert.equal(result.state, "completion-unconfirmed");
  assert.equal(result.latest.id, 100);
  assert.equal(result.earliestUsefulRetryAt, expected);
  assert.equal(calls.filter((v) => v === "native").length, 1);
  assert.equal(reads, 2);
  assert.equal(operations.now(), 1000);
  operations.readLatest = () => ({ ...prior, immutable: true, draft: false });
  assert.equal(
    observeArchiveCompletion(subject, { ...operations, verifyNative: () => {} })
      .state,
    "completion-unconfirmed",
  );
  assert.ok(operations.now() <= 301000);
});
import { writerWorld } from "./release-entry-fixture.mjs";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  readJson,
  expectedJobs,
  jsonBytes,
  sha256,
  sha512,
  repository,
} from "../scripts/release-contract.js";
import { journalEffect, sealBundle } from "../scripts/release-records.js";
import { completeArchive } from "../scripts/complete-archive.js";
import {
  authenticatedHistoricalSettlements,
  exportHistoryRecord,
  readEffectHistory,
  verifyEffectHistory,
} from "../scripts/release-provider.js";
import { prepareWriterAdmission } from "../scripts/release-writer-admission.js";

// The original private stage and both public host observations precede
// owner acceptance. Their API shapes are independent of the admission reader.
function approvalFixture(release, review, env, directory, put) {
  const instant = (minute) =>
    new Date(Date.UTC(2026, 10, 13, 0, minute)).toISOString();
  const context = readJson(join(directory, "context.json"));
  const stage = {
    run: "31",
    attempt: "1",
    phase: "package",
    controller: review.controllerSource,
    reviewSha256: env.REVIEW_SHA,
  };
  context.stage = stage;
  const { version, archive, package: name } = release;
  const subject = {
    package: name,
    version,
    source: release.source.commit,
    integrity: archive.integrity,
  };
  const intent = {
    ...subject,
    state: "intent",
    operation: "stage:" + name,
    manifestSha256: env.MANIFEST_SHA,
    run: stage.run,
    attempt: stage.attempt,
    controller: stage.controller,
    guard: { reviewSha256: env.REVIEW_SHA, npmTag: "pilot" },
    requestedAt: instant(1),
  };
  const request = Buffer.from(JSON.stringify(intent) + "\n");
  const result = {
    stageId: "archive-private-stage",
    state: "staged-awaiting-owner",
  };
  const completed = {
    state: "completed",
    intentSha256: sha256(request),
    result,
    observedAt: instant(2),
  };
  const journal = Buffer.concat([
    request,
    Buffer.from(JSON.stringify(completed) + "\n"),
  ]);
  writeFileSync(join(directory, "stage-31-1.jsonl"), journal);
  const origin = {
    ...stage,
    package: name,
    integrity: archive.integrity,
    stageId: result.stageId,
  };
  context.packageOrigins = { [name]: origin };
  put("stage-outcome.json", {
    schemaVersion: 2,
    manifestSha256: env.MANIFEST_SHA,
    origin: stage,
    origins: context.packageOrigins,
    subject,
    journalSha256: sha256(journal),
    result: {
      ...result,
      stages: [
        { ...result, package: name, version, integrity: archive.integrity },
      ],
    },
  });
  const expected = {
    size: archive.size,
    sha256: archive.sha256,
    integrity: archive.integrity,
  };
  const stagedInspection = {
    schemaVersion: 1,
    status: "verified",
    manifestSha256: env.MANIFEST_SHA,
    reviewSha256: env.REVIEW_SHA,
    run: stage.run,
    attempt: stage.attempt,
    controller: stage.controller,
    journalSha256: sha256(journal),
    acknowledgedAt: instant(2),
    package: name,
    version,
    tag: "pilot",
    stageId: result.stageId,
    expected,
    observed: expected,
    inspectedAt: instant(3),
    defaults: {
      npmLatest: "0.9.0",
      githubLatest: review.priorAvailability.githubLatest,
    },
  };
  context.registry = { run: "32", attempt: "1", controller: "d".repeat(40) };
  const workflow = ".github/workflows/release-registry.yml";
  const jobs = expectedJobs("registry", release.matrix).map((job, i) => ({
    name: job,
    run_id: 32,
    run_attempt: 1,
    id: 50 + i,
    head_sha: context.registry.controller,
    status: "completed",
    conclusion: "success",
    started_at: instant(4),
    completed_at: instant(6),
    check_run_url: `https://api.github.com/repos/${repository}/check-runs/${70 + i}`,
  }));
  put("registry-provider-32-1.json", {
    run: {
      id: 32,
      run_attempt: 1,
      head_sha: context.registry.controller,
      status: "completed",
      conclusion: "success",
      repository: { full_name: repository },
      event: "workflow_dispatch",
      path: workflow,
      head_branch: "main",
      updated_at: instant(6),
    },
    jobs: { jobs, total_count: jobs.length },
  });
  for (const [i, os] of release.matrix.os.entries()) {
    const node = release.policy.reference;
    const jobName = `registry (${os}, ${node})`;
    const index = jobs.findIndex((job) => job.name === jobName);
    assert.ok(index >= 0);
    const role = `registry-${os}-${node}`;
    const identity = {
      id: 100 + i,
      run: 32,
      attempt: 1,
      name: role + "-1",
      digest: "sha256:" + "a".repeat(64),
    };
    const checkRunId = 70 + index;
    context.artifacts.push({
      ...identity,
      binding: {
        schemaVersion: 1,
        repositoryId: 11,
        headRepositoryId: 11,
        checkSuiteId: 91,
        size: 1024,
        name: identity.name,
        role,
        checkRunId,
        jobId: jobs[index].id,
        jobName,
        repository,
        headSha: context.registry.controller,
        runId: 32,
        attempt: 1,
        artifactId: identity.id,
        artifactDigest: identity.digest,
        workflow,
        runWorkflow: workflow,
      },
    });
    const folder = `public-${os}-${node}`;
    mkdirSync(join(directory, folder));
    put(folder + "/registry-channel.json", {
      schemaVersion: 1,
      package: name,
      version,
      tag: "pilot",
      selected: version,
      latest: "0.9.0",
      stage: origin,
      os,
      node,
      run: 32,
      attempt: 1,
      checkRunId,
      observedAt: instant(5),
    });
  }
  put("context.json", context);
  return { context, stagedInspection, acceptedAt: instant(7) };
}

function archiveWorld(t) {
  const { root, release, directory, env } = writerWorld(t, "stage", {
    schema3: true,
  });
  const put = (name, data) =>
    writeFileSync(join(directory, name), jsonBytes(data));
  const pkg = Buffer.from("one immutable archive");
  const { archive } = release;
  Object.assign(archive, {
    size: pkg.length,
    sha256: sha256(pkg),
    integrity: sha512(pkg),
  });
  for (const entry of [
    ...release.distribution.subjects,
    ...release.distribution.native,
  ])
    entry.archiveSha256 = archive.sha256;
  writeFileSync(join(directory, archive.filename), pkg);
  put("release-manifest.json", release);
  env.MANIFEST_SHA = sha256(jsonBytes(release));
  env.GITHUB_WORKFLOW_REF =
    repository + "/.github/workflows/github-release.yml@refs/heads/main";
  const review = readJson(join(directory, "release-review.json"));
  review.manifestSha256 = env.MANIFEST_SHA;
  put("release-review.json", review);
  env.REVIEW_SHA = sha256(jsonBytes(review));
  const { context, stagedInspection, acceptedAt } = approvalFixture(
    release,
    review,
    env,
    directory,
    put,
  );
  const acceptance = {
    schemaVersion: 1,
    owner: review.owner,
    source: review.source,
    version: review.version,
    manifestSha256: env.MANIFEST_SHA,
    acceptedAt,
    stagedInspection,
    phase: "pilot",
    registryRun: "32",
    registryAttempt: "1",
    reviewSha256: env.REVIEW_SHA,
    decisions: Object.fromEntries(
      ["consumer", "pilot", "restoration"].map((key) => [
        key,
        review.decisions.rights,
      ]),
    ),
  };
  put("release-acceptance.json", acceptance);
  env.ACCEPTANCE_SHA = sha256(jsonBytes(acceptance));
  env.ADMISSION_RECEIPT_SHA = prepareWriterAdmission(
    directory,
    "archive",
    { release, context },
    env,
  ).sha256;
  context.archive = { run: "17", attempt: "1", controller: env.GITHUB_SHA };
  put("context.json", context);
  const aux = [
    "source.tar.gz",
    "THIRD-PARTY-NOTICES.md",
    "release-evidence.zip",
    "release-assets.json",
  ];
  for (const name of aux) writeFileSync(join(directory, name), "fixture");
  put("build-attestation-verification.json", {
    schemaVersion: 1,
    controller: env.GITHUB_SHA,
    subjects: [archive.filename, "release-manifest.json"].map((file) => ({
      file,
      verification: [{ verified: true }],
    })),
  });
  const assets = [
    ...aux,
    archive.filename,
    "release-manifest.json",
    "release-review.json",
    "release-acceptance.json",
  ].map((name) => {
    const data = readFileSync(join(directory, name));
    return { name, sha256: sha256(data), size: data.length };
  });
  const live = {
    id: 102,
    tag_name: "v" + release.version,
    immutable: true,
    draft: false,
    prerelease: true,
    assets: assets.map((a, i) => ({
      id: i + 40,
      name: a.name,
      size: a.size,
      digest: "sha256:" + a.sha256,
    })),
  };
  const base = { schemaVersion: 1, manifestSha256: env.MANIFEST_SHA, assets };
  put("archive-assets-intent.json", base);
  put("archive-outcome.json", { ...base, release: live });
  put("archive-verification-17-1.json", {
    schemaVersion: 1,
    releaseId: 102,
    admission: {
      artifactId: 50,
      digest: "sha256:" + env.ADMISSION_ARTIFACT_DIGEST,
      receiptSha256: env.ADMISSION_RECEIPT_SHA,
    },
    assets: assets.map((item) => ({
      name: item.name,
      nativeOutputSha256: "b".repeat(64),
    })),
  });
  journalEffect(
    join(directory, "archive-17-1.jsonl"),
    release,
    "archive",
    () => ({ id: 102, immutable: true, assets }),
    { env },
  );
  const tags = { latest: "0.9.0", pilot: release.version };
  put("completion.json", {
    schemaVersion: 2,
    manifestSha256: env.MANIFEST_SHA,
    source: release.source.commit,
    version: release.version,
    npmTag: "pilot",
    priorGithubLatest: review.priorAvailability.githubLatest,
    github: live,
    state: "completed-pilot-publication",
    packages: [
      { package: release.package, integrity: archive.integrity, tags },
    ],
  });
  sealBundle(directory, env.MANIFEST_SHA);
  const repositoryIdentity = { id: 11, full_name: repository };
  const run = {
    id: 17,
    run_attempt: 1,
    head_sha: env.GITHUB_SHA,
    path: ".github/workflows/github-release.yml",
    head_branch: "main",
    event: "workflow_dispatch",
    workflow_id: 388241768,
    run_number: 9,
    repository: repositoryIdentity,
    head_repository: repositoryIdentity,
    status: "in_progress",
    conclusion: null,
  };
  const jobs = ["admit", "archive", "complete"].map((name, i) => ({
    id: 20 + i,
    name,
    run_id: 17,
    run_attempt: 1,
    head_sha: run.head_sha,
    runner_id: i + 1,
    started_at: "2026-12-15T00:00:00Z",
    completed_at: "2026-12-15T00:01:00Z",
    status: i === 2 ? "in_progress" : "completed",
    conclusion: i === 2 ? null : "success",
    steps: [
      {
        name: "Apply admitted release effect",
        status: "completed",
        conclusion: "success",
        started_at: "2026-12-15T00:00:10Z",
        completed_at: "2026-12-15T00:00:40Z",
      },
    ],
  }));
  const observed = { run, jobs: { jobs, total_count: 3 } };
  env.EFFECT_ARTIFACT_ID = "200";
  env.EFFECT_ARTIFACT_DIGEST = "d".repeat(64);
  const writerReceipt = {
    jobId: 21,
    receipt: {
      phase: "release-writer-artifact",
      schemaVersion: 1,
      repositoryId: 11,
      headRepositoryId: 11,
      workflow: env.GITHUB_WORKFLOW_REF,
      controller: run.head_sha,
      run: 17,
      attempt: 1,
      job: "archive",
      step: 1,
      id: 200,
      name: "effect-archive-1",
      digest: "sha256:" + env.EFFECT_ARTIFACT_DIGEST,
      size: 200,
    },
  };
  let native = 0;
  const readers = {
    observe: () => observed,
    acquire: () => ({ directory, writerReceipt }),
    operations: (subject) => ({
      verifyNative: () => {
        native++;
      },
      readTag: () => subject.tagSha,
      readRelease: () => live,
      readLatest: () => ({
        ...review.priorAvailability.githubLatest,
        immutable: true,
        draft: false,
      }),
      readPackageTags: () => tags,
    }),
  };
  const execute = (name) =>
    completeArchive(
      join(root, name),
      join(root, name + "-scratch"),
      env,
      readers,
    );
  return {
    env,
    observed,
    jobs,
    directory,
    root,
    writerReceipt,
    readers,
    execute,
    native: () => native,
  };
}

test("independent archive observation binds the actual writer and persists a distinct signed-history receipt", (t) => {
  const f = archiveWorld(t);
  const receipt = f.execute("first");
  assert.equal(receipt.state, "completed");
  assert.equal(receipt.writer.jobId, 21);
  f.observed.run.status = "completed";
  f.observed.run.conclusion = "success";
  f.jobs[2].status = "completed";
  f.jobs[2].conclusion = "success";
  const archiveObservation = {
    receipt,
    upload: {
      jobId: 22,
      receipt: {
        ...f.writerReceipt.receipt,
        job: "complete",
        id: 201,
        name: "archive-observation-1",
      },
    },
  };
  const downloaded = [];
  const history = readEffectHistory({}, join(f.root, "history"), undefined, {
    pages: (path) =>
      path.includes("/github-release.yml/") ? [f.observed.run] : [],
    provider: () => structuredClone(f.observed),
    download: (_run, _attempt, name) => {
      downloaded.push(name);
      return name === "effect-archive-1"
        ? { writerReceipt: f.writerReceipt, directory: f.directory }
        : {
            writerReceipt: archiveObservation.upload,
            directory: join(f.root, "first"),
          };
    },
  });
  assert.deepEqual(downloaded.sort(), [
    "archive-observation-1",
    "effect-archive-1",
  ]);
  const record = exportHistoryRecord(history);
  assert.deepEqual(record.entries[0].archiveObservation, archiveObservation);
  Object.assign(f.env, {
    GITHUB_RUN_ID: "39",
    GITHUB_RUN_ATTEMPT: "2",
    ARCHIVE_RUN: "17",
    ARCHIVE_ATTEMPT: "1",
    GITHUB_WORKFLOW_REF:
      repository +
      "/.github/workflows/verify-archive-completion.yml@refs/heads/main",
  });
  const live = f.execute("second");
  assert.equal(live.observer.run, "39");
  assert.deepEqual(live.writer, receipt.writer);
  const unavailable = () => {
    throw Object.assign(new Error("Unavailable original"), { httpStatus: 410 });
  };
  f.readers.observe = unavailable;
  f.readers.acquire = unavailable;
  assert.throws(() => f.execute("expired"), /Unavailable original/u);
  // Only the signed-history service is stubbed. All receipt binding and
  // explicit observer readback decisions run against the exported record.
  f.readers.history = () => record;
  f.env.ARCHIVE_HISTORY_JSON = "{}";
  f.env.GITHUB_RUN_ATTEMPT = "3";
  const restored = f.execute("restored");
  assert.equal(restored.observer.attempt, "3");
  assert.deepEqual(restored.writer, receipt.writer);
  assert.deepEqual(restored.subject, receipt.subject);
  const wrong = structuredClone(record);
  wrong.entries[0].archiveObservation.receipt.writer.jobId = 99;
  f.readers.history = () => wrong;
  assert.throws(() => f.execute("substitution"), assert.AssertionError);
  assert.equal(f.native(), 3);
});

test("target collection uses the authenticated original archive provider only when its matching run is unavailable", async (t) => {
  const { archiveProviderForTarget } =
    await import("../scripts/qualified-release-checkpoint.js");
  const { observed } = archiveWorld(t);
  Object.assign(observed.run, { status: "completed", conclusion: "failure" });
  const origin = { run: "17", attempt: "1", controller: observed.run.head_sha };
  const missing = () => {
    throw Object.assign(new Error("Missing original"), { httpStatus: 404 });
  };
  assert.equal(archiveProviderForTarget(origin, observed, missing), observed);
  assert.throws(
    () => archiveProviderForTarget(origin, undefined, missing),
    /Missing original/u,
  );
  assert.throws(
    () =>
      archiveProviderForTarget(origin, observed, () => {
        throw new Error("Offline");
      }),
    /Offline/u,
  );
  for (const change of [
    { run: "16" },
    { attempt: "2" },
    { controller: "f".repeat(40) },
  ])
    assert.throws(() =>
      archiveProviderForTarget({ ...origin, ...change }, observed, missing),
    );
  const live = structuredClone(observed);
  assert.equal(
    archiveProviderForTarget(origin, observed, () => live),
    live,
  );
  live.run.id = 16;
  assert.throws(() => archiveProviderForTarget(origin, observed, () => live));
});

test("a failed observer acquisition survives expiry as a refusal, never as a publication subject", (t) => {
  const f = archiveWorld(t);
  const unavailable = () => {
    throw Object.assign(new Error("Provider unavailable"), { httpStatus: 410 });
  };
  f.readers.acquire = unavailable;
  assert.throws(() => f.execute("refusal"), /Provider unavailable/u);
  const directory = join(f.root, "refusal");
  const receipt = readJson(join(directory, "archive-observation.json"));
  assert.equal(receipt.state, "completion-unconfirmed");
  assert.equal(receipt.subject, undefined);
  Object.assign(f.observed.run, { status: "completed", conclusion: "failure" });
  Object.assign(f.jobs[2], {
    status: "completed",
    conclusion: "failure",
    steps: [
      {
        name: "Run ./.github/actions/upload-writer-evidence",
        status: "completed",
        conclusion: "success",
      },
    ],
  });
  const upload = {
    jobId: 22,
    receipt: {
      ...f.writerReceipt.receipt,
      id: 201,
      name: "archive-observation-1",
      job: "complete",
    },
  };
  const collect = (name, checkpoint, gone = false) =>
    readEffectHistory({}, join(f.root, name), checkpoint, {
      pages: (path) =>
        !gone && path.includes("/github-release.yml/") ? [f.observed.run] : [],
      provider: () => structuredClone(f.observed),
      download: checkpoint
        ? unavailable
        : (_id, _attempt, role) =>
            role === "effect-archive-1"
              ? { directory: f.directory, writerReceipt: f.writerReceipt }
              : { directory, writerReceipt: upload },
      checkpoint: (saved) => saved.entries,
    });
  const record = exportHistoryRecord(collect("acquire"));
  const [entry] = record.entries;
  const verification = "archive-verification-17-1.json";
  const captured = readFileSync(join(f.directory, verification));
  assert.equal(entry.archiveVerificationSha256, sha256(captured));
  assert.equal(
    entry.operationEvidence[verification],
    captured.toString("base64"),
  );
  assert.deepEqual(entry.archiveAdmission, {
    receiptSha256: f.env.ADMISSION_RECEIPT_SHA,
    run: "17",
    attempt: "1",
    controller: f.env.GITHUB_SHA,
    manifestSha256: f.env.MANIFEST_SHA,
  });
  assert.deepEqual(entry.archiveAcquisitionFailure, { receipt, upload });
  assert.equal(entry.archiveObservation, undefined);
  for (const name of [
    "archive-assets-intent.json",
    "build-attestation-verification.json",
  ])
    assert.deepEqual(
      Buffer.from(entry.operationEvidence[name], "base64"),
      readFileSync(join(f.directory, name)),
    );
  for (const gone of [false, true]) {
    const [replay] = collect("expired-" + gone, record, gone);
    assert.deepEqual(replay.archiveAcquisitionFailure, { receipt, upload });
    assert.equal(replay.archiveObservation, undefined);
    assert.deepEqual(replay.operationEvidence, entry.operationEvidence);
    assert.deepEqual(replay.archiveAdmission, entry.archiveAdmission);
    assert.equal(replay.archiveVerificationSha256, sha256(captured));
  }
  const omitted = structuredClone(record);
  delete omitted.entries[0].operationEvidence[verification];
  assert.throws(
    () => collect("omitted", omitted, true),
    /archive verification/iu,
  );
  const replaced = structuredClone(record);
  replaced.entries[0].archiveAdmission.receiptSha256 = "f".repeat(64);
  assert.throws(
    () => collect("replaced", replaced, true),
    assert.AssertionError,
  );
  for (const [index, alter] of [
    (value) => (value.receipt.state = "completed"),
    (value) => (value.receipt.subject = {}),
    (value) => (value.receipt.observer.attempt = "2"),
    (value) => value.upload.jobId++,
  ].entries()) {
    const changed = structuredClone(record);
    alter(changed.entries[0].archiveAcquisitionFailure);
    assert.throws(
      () => collect("changed-" + index, changed, true),
      assert.AssertionError,
    );
  }
  assert.equal(f.native(), 0);
});

function rerunAfterCancellation(t) {
  const f = archiveWorld(t);
  const receipt = f.execute("first");
  const later = structuredClone(f.observed);
  Object.assign(f.observed.run, {
    status: "completed",
    conclusion: "cancelled",
  });
  Object.assign(f.jobs[2], {
    status: "completed",
    conclusion: "cancelled",
    runner_id: 0,
    steps: [],
  });
  Object.assign(later.run, {
    status: "completed",
    conclusion: "success",
    run_attempt: 2,
  });
  for (const job of later.jobs.jobs) {
    job.id += 100;
    job.run_attempt = 2;
    job.status = "completed";
    job.conclusion = "success";
  }
  receipt.observer.attempt = "2";
  const upload = {
    jobId: 122,
    receipt: {
      ...f.writerReceipt.receipt,
      id: 201,
      attempt: 2,
      name: "archive-observation-2",
      job: "complete",
    },
  };
  const collect = (name) => {
    const directory = join(f.root, name + "-receipt");
    mkdirSync(directory);
    writeFileSync(
      join(directory, "archive-observation.json"),
      jsonBytes(receipt),
    );
    return readEffectHistory({}, join(f.root, name), undefined, {
      pages: (path) =>
        path.includes("/github-release.yml/") ? [later.run] : [],
      provider: (_id, attempt) =>
        structuredClone(attempt === 1 ? f.observed : later),
      download: (_id, _attempt, role) => {
        if (role === "effect-archive-1")
          return { directory: f.directory, writerReceipt: f.writerReceipt };
        assert.equal(role, "archive-observation-2");
        return { directory, writerReceipt: upload };
      },
    });
  };
  return { f, receipt, later, upload, collect };
}

test("a conclusively unassigned observer cannot hide a successful rerun or excuse a missing writer execution", (t) => {
  const { f, collect } = rerunAfterCancellation(t);
  const [original, later] = collect("observed");
  assert.equal(original.archiveObservation, undefined);
  assert.equal(later.originalAttempt, 1);
  assert.equal(later.archiveObservation.receipt.observer.attempt, "2");
  f.jobs[2].runner_name = "ambiguous";
  assert.throws(() => collect("ambiguous"), /execution identity/u);
  delete f.jobs[2].runner_name;
  f.jobs[1].runner_id = 0;
  assert.throws(() => collect("writer"), /execution identity/u);
});

test("a successful observer rerun preserves exactly the verified recovery settlement", (t) => {
  const { f, receipt, later, upload } = rerunAfterCancellation(t);
  const origin = { ...receipt.subject.publication, run: "16" };
  const publication = structuredClone(f.observed);
  publication.phase = "archive";
  publication.run.id = 16;
  for (const job of publication.jobs.jobs) job.run_id = 16;
  const first = JSON.parse(
    readFileSync(join(f.directory, "archive-17-1.jsonl"), "utf8").split(
      "\n",
    )[0],
  );
  const intent = { ...first, ...origin, operation: "github-classification" };
  publication.journal = Buffer.from(JSON.stringify(intent) + "\n");
  const decision = {
    schemaVersion: 1,
    phase: "archive",
    disposition: "complete-read-only",
    owner: "maksymshostak",
    run: "16",
    attempt: "1",
    manifestSha256: intent.manifestSha256,
    version: intent.version,
    journalSha256: sha256(publication.journal),
  };
  receipt.subject.publication = origin;
  receipt.subject.journalSha256 = decision.journalSha256;
  const recovery = {
    ...f.observed,
    phase: "archive",
    writerReceipt: f.writerReceipt,
    noEffect: {
      schemaVersion: 1,
      state: "no-request",
      phase: "archive",
      run: "17",
      attempt: "1",
      controller: f.env.GITHUB_SHA,
      manifestSha256: intent.manifestSha256,
    },
    settlements: [decision, { ...decision, run: "999" }],
  };
  const confirmed = {
    ...later,
    phase: "archive",
    originalAttempt: 1,
    archiveObservation: { receipt, upload },
  };
  const history = [publication, recovery, confirmed];
  const check = () =>
    verifyEffectHistory(
      history,
      { run: "100", attempt: "1" },
      { package: intent.package, version: intent.version },
    );
  assert.deepEqual(
    authenticatedHistoricalSettlements(history).map((s) => s.record),
    [decision],
  );
  assert.equal(check()[0].intent.operation, "github-classification");
  assert.equal(recovery.run.conclusion, "cancelled");
  assert.equal(confirmed.settlements, undefined);
  const checkpoint = exportHistoryRecord(history);
  const replay = readEffectHistory(
    {},
    join(f.root, "signed"),
    {},
    {
      checkpoint: () => checkpoint.entries,
      pages: () => [],
    },
  );
  assert.deepEqual(
    authenticatedHistoricalSettlements(replay).map((s) => s.record),
    [decision],
  );
  for (const mutate of [
    (h) => h[2].jobs.jobs[1].runner_id++,
    (h) => h[2].archiveObservation.receipt.writer.jobId++,
    (h) => (h[2].archiveObservation.receipt.subject.publication.run = "999"),
    (h) => (h[1].noEffect.manifestSha256 = "a".repeat(64)),
    (h) => h[1].writerReceipt.receipt.id++,
    (h) => (h[0].journal = Buffer.from("other")),
  ]) {
    const bad = structuredClone(history);
    bad[0].journal = Buffer.from(bad[0].journal);
    mutate(bad);
    assert.throws(() =>
      verifyEffectHistory(
        bad,
        { run: "100", attempt: "1" },
        { package: intent.package, version: intent.version },
      ),
    );
  }
});

test("cancelled or substituted original writers never initiate a completion read", (t) => {
  const f = archiveWorld(t);
  f.jobs[1].conclusion = "cancelled";
  assert.throws(() => f.execute("cancelled"), /owner reconciliation/u);
  f.jobs[1].conclusion = "success";
  f.env.EFFECT_ARTIFACT_ID = "201";
  assert.throws(() => f.execute("wrong-upload"), assert.AssertionError);
  f.env.EFFECT_ARTIFACT_ID = "200";
  f.env.ADMISSION_RECEIPT_SHA = "b".repeat(64);
  assert.throws(
    () => f.execute("wrong-admission"),
    /Archive admission changed/u,
  );
  assert.equal(f.native(), 0);
  f.env.ADMISSION_RECEIPT_SHA = sha256(
    readFileSync(join(f.directory, "writer-admission.json")),
  );
  const verification = join(f.directory, "build-attestation-verification.json");
  const body = readJson(verification);
  body.subjects.pop();
  writeFileSync(verification, jsonBytes(body));
  sealBundle(f.directory, f.env.MANIFEST_SHA);
  assert.throws(
    () => f.execute("missing-subject"),
    /Incomplete native verification/u,
  );
  assert.equal(f.native(), 0);
});

test("replay rejects changed qualification, registry and public inspection evidence before live reads", (t) => {
  const f = archiveWorld(t);
  const release = readJson(join(f.directory, "release-manifest.json"));
  const os = release.matrix.os[0],
    node = release.policy.reference;
  const cases = [
    [
      "qualification-provider.json",
      (record) => record.run.run_attempt++,
      /Observed qualification attempt differs/u,
    ],
    [
      "registry-provider-32-1.json",
      (record) => record.run.run_attempt++,
      /Observed registry attempt differs/u,
    ],
    [
      "context.json",
      (record) => (record.stage.controller = "e".repeat(40)),
      /Archive admission changed stage/u,
    ],
    [
      "stage-outcome.json",
      (record) => (record.journalSha256 = "b".repeat(64)),
      assert.AssertionError,
    ],
    [
      `public-${os}-${node}/registry-channel.json`,
      (record) => record.checkRunId++,
      /Public channel differs/u,
    ],
  ];
  for (const [index, [name, change, reason]] of cases.entries()) {
    const path = join(f.directory, name),
      original = readFileSync(path),
      record = JSON.parse(original);
    change(record);
    writeFileSync(path, jsonBytes(record));
    sealBundle(f.directory, f.env.MANIFEST_SHA);
    assert.throws(() => f.execute("changed-" + index), reason);
    writeFileSync(path, original);
  }
  assert.equal(f.native(), 0);
  sealBundle(f.directory, f.env.MANIFEST_SHA);
  f.env.GITHUB_WORKFLOW_REF =
    repository +
    "/.github/workflows/verify-archive-completion.yml@refs/heads/main";
  f.env.ARCHIVE_RUN = "17";
  f.env.ARCHIVE_ATTEMPT = "1";
  f.env.GITHUB_RUN_ID = "53";
  f.env.GITHUB_SHA = "b".repeat(40);
  f.observed.run.status = "completed";
  f.observed.run.conclusion = "success";
  f.jobs[2].status = "completed";
  f.jobs[2].conclusion = "success";
  const replay = f.execute("fresh-observer");
  assert.equal(replay.state, "completed");
  assert.equal(replay.observer.controller, "b".repeat(40));
  assert.equal(replay.writer.controller, release.source.commit);
  assert.equal(f.native(), 1);
});
