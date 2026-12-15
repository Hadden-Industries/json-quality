// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  renameSync,
} from "node:fs";
import { join } from "node:path";
import { acquireArchivePredecessor } from "../scripts/admit-release-evidence.js";
import {
  acquireRecoveryJournal,
  preparationHistorySources,
  verifyBundle,
} from "../scripts/release-evidence.js";
import {
  effectJournal,
  jsonBytes,
  sealBundle,
  sha256,
  sha512,
} from "../scripts/release-records.js";
import {
  reconcileObserved,
  retainRecovery,
} from "../scripts/release-recovery.js";
import { temporaryDirectory } from "./temporary-directory.js";
import { writerWorld } from "./release-entry-fixture.mjs";
import {
  readHistoryRecord,
  readEffectHistory,
  exportHistoryRecord,
} from "../scripts/release-provider.js";
import writerBaseline from "../assets/release-writer-baseline.json" with { type: "json" };

const controller = "e1a4a4671e6db94ce64bf76c249a1a2851b2e5e7";
const archive = { run: "44088348567", attempt: "1" };
const registry = { run: "44086406246", attempt: "1", controller };

const verificationName = "build-attestation-verification.json";
const intentName = "archive-assets-intent.json";

/** Synthetic current writer interrupted after making its archive request.
 * The registry predecessor has never seen the build verifier output.
 */
function currentArchive(t) {
  const { root, release } = writerWorld(t, "stage");
  const original = join(root, "original-writer"),
    output = join(root, "registry");
  const payload = Buffer.from("registry fixture");
  Object.assign(release.archive, {
    size: payload.length,
    integrity: sha512(payload),
    sha256: sha256(payload),
  });
  for (const entry of [
    ...release.distribution.subjects,
    ...release.distribution.native,
  ])
    entry.archiveSha256 = sha256(payload);
  const manifest = jsonBytes(release),
    manifestSha256 = sha256(manifest);
  for (const directory of [original, output]) {
    mkdirSync(directory);
    writeFileSync(join(directory, "release-manifest.json"), manifest);
    writeFileSync(join(directory, release.archive.filename), payload);
    writeFileSync(join(directory, "context.json"), jsonBytes({ registry }));
    sealBundle(directory, manifestSha256);
  }
  const origin = { run: "66", attempt: "1", controller: "e".repeat(40) };
  const request = {
    state: "intent",
    operation: "archive",
    ...origin,
    version: release.version,
    package: release.package,
    integrity: release.archive.integrity,
    source: release.source.commit,
    manifestSha256,
  };
  const journal = Buffer.from(JSON.stringify(request) + "\n");
  const intent = jsonBytes({
    schemaVersion: 1,
    manifestSha256,
    assets: [
      {
        name: "release-manifest.json",
        size: manifest.length,
        sha256: manifestSha256,
      },
    ],
  });
  const build = {
    schemaVersion: 1,
    controller: origin.controller,
    subjects: [release.archive.filename, "release-manifest.json"].map(
      (file) => ({ file, verification: [{ verified: true }] }),
    ),
  };
  const raw = Buffer.from(JSON.stringify(build) + "\n");
  const journalName = effectJournal("archive", origin);
  writeFileSync(join(original, journalName), journal);
  writeFileSync(join(original, intentName), intent);
  writeFileSync(join(original, verificationName), raw);
  const record = {
    schemaVersion: 1,
    owner: "maksymshostak",
    phase: "archive",
    run: origin.run,
    attempt: origin.attempt,
    version: release.version,
    manifestSha256,
    disposition: "complete-read-only",
    journalSha256: sha256(journal),
    assetsIntentSha256: sha256(intent),
    artifactSha256: "c".repeat(64),
    acceptedAt: "2026-12-15T00:00:00Z",
    rationale: "Read back the immutable release after interrupted publication.",
  };
  const repository = { id: 11, full_name: "Hadden-Industries/json-quality" };
  const run = {
    id: 66,
    run_attempt: 1,
    run_number: 400,
    workflow_id: writerBaseline.workflows.archive.id,
    repository,
    head_repository: repository,
    head_branch: "main",
    head_sha: origin.controller,
    status: "completed",
    conclusion: "failure",
    event: "workflow_dispatch",
    path: ".github/workflows/github-release.yml",
  };
  const job = {
    id: 42,
    name: "archive",
    status: "completed",
    conclusion: "failure",
    run_id: run.id,
    run_attempt: 1,
    head_sha: run.head_sha,
    runner_id: 72,
    started_at: "2026-12-14T01:00:00Z",
    completed_at: "2026-12-14T01:06:00Z",
    steps: [
      {
        name: "Apply admitted release effect",
        status: "completed",
        conclusion: "failure",
        started_at: "2026-12-14T01:00:00Z",
        completed_at: "2026-12-14T01:05:00Z",
      },
    ],
  };
  const receipt = {
    schemaVersion: 1,
    phase: "release-writer-artifact",
    repositoryId: 11,
    headRepositoryId: 11,
    workflow: repository.full_name + "/" + run.path + "@refs/heads/main",
    controller: origin.controller,
    run: 66,
    attempt: 1,
    job: "archive",
    step: 1,
    id: 89,
    name: "effect-archive-1",
    digest: "sha256:" + record.artifactSha256,
    size: 1000,
  };
  const entry = {
    phase: "archive",
    ...origin,
    provider: { run, jobs: { total_count: 1, jobs: [job] } },
    writerReceipt: { jobId: 42, receipt },
    archiveVerificationSha256: null,
    journal: journal.toString("base64"),
    operationEvidence: {
      [intentName]: intent.toString("base64"),
      [verificationName]: raw.toString("base64"),
    },
  };
  const env = {
    GITHUB_SHA: "f".repeat(40),
    GITHUB_REPOSITORY_ID: "11",
    GITHUB_WORKFLOW_REF: receipt.workflow,
    MANIFEST_SHA: manifestSha256,
    RECOVERY_JSON: JSON.stringify(record),
  };
  const download = () => ({
    directory: original,
    identity: { id: 89, digest: receipt.digest },
    writerReceipt: entry.writerReceipt,
  });
  return {
    root,
    original,
    output,
    env,
    download,
    release,
    record,
    entry,
    raw,
    build,
    journalName,
    journal,
    intent,
  };
}

// Reproduce hard stops before the writer's final seal. The original index
// covers admission, while later evidence is authenticated by the selected ZIP.
function interruptedWriter(t) {
  const f = currentArchive(t);
  const { run, attempt, controller } = f.entry;
  const { manifestSha256 } = f.record;
  const put = (name, data) =>
    writeFileSync(join(f.original, name), jsonBytes(data));
  const review = { npmTag: "pilot", priorAvailability: { githubLatest: null } };
  const acceptance = { phase: "pilot" };
  const admission = {
    schemaVersion: 1,
    phase: "archive",
    state: "admitted-read-only",
    origin: { run, attempt },
    controller,
    release: f.release,
    context: { registry },
    scope: {
      manifestSha256,
      reviewSha256: sha256(jsonBytes(review)),
      acceptanceSha256: sha256(jsonBytes(acceptance)),
    },
  };
  const index = JSON.parse(
    readFileSync(join(f.original, "evidence-index.json")),
  );
  for (const [name, data] of [
    ["writer-admission.json", admission],
    ["release-review.json", review],
  ]) {
    put(name, data);
    index.files.push({
      name,
      sha256: sha256(jsonBytes(data)),
      size: jsonBytes(data).length,
    });
  }
  put("evidence-index.json", index);
  put("release-acceptance.json", acceptance);
  const { assets } = JSON.parse(f.intent);
  for (const name of [
    "release-acceptance.json",
    "release-review.json",
    f.release.archive.filename,
  ]) {
    const bytes = readFileSync(join(f.original, name));
    assets.push({ name, size: bytes.length, sha256: sha256(bytes) });
  }
  const intent = { schemaVersion: 1, manifestSha256, assets };
  put(intentName, intent);
  f.record.assetsIntentSha256 = sha256(jsonBytes(intent));
  const verification = "archive-verification-" + run + "-" + attempt + ".json";
  const receipt = {
    schemaVersion: 1,
    releaseId: 123,
    admission: {
      artifactId: 102,
      digest: "sha256:" + "2".repeat(64),
      receiptSha256: sha256(jsonBytes(admission)),
    },
    assets: assets.map((item) => ({
      name: item.name,
      nativeOutputSha256: "f".repeat(64),
    })),
  };
  put(verification, receipt);
  f.entry.archiveAdmission = {
    run,
    attempt,
    controller,
    manifestSha256,
    receiptSha256: sha256(jsonBytes(admission)),
  };
  f.entry.archiveVerificationSha256 = sha256(jsonBytes(receipt));
  f.entry.operationEvidence[intentName] = jsonBytes(intent).toString("base64");
  f.entry.operationEvidence[verification] =
    jsonBytes(receipt).toString("base64");
  const verify = () => verifyBundle(f.original, manifestSha256, f.record);
  return { ...f, verify, receipt, put, verification, assets };
}

test("a stop inside the archive callback accepts only the original attempt's bound verification", (t) => {
  const f = interruptedWriter(t);
  assert.deepEqual(f.verify(), f.release);
  for (const change of [
    (proof) => (proof.admission.receiptSha256 = "a".repeat(64)),
    (proof) => (proof.admission.artifactId = 0),
    (proof) => (proof.admission.digest = "invalid"),
    (proof) => proof.assets.pop(),
    (proof) => (proof.assets[0].nativeOutputSha256 = "invalid"),
    (proof) => (proof.releaseId = null),
  ]) {
    const copy = structuredClone(f.receipt);
    change(copy);
    f.put(f.verification, copy);
    assert.throws(f.verify);
  }
  f.put(f.verification, f.receipt);
  f.env.RECOVERY_JSON = JSON.stringify(f.record);
  acquireRecoveryJournal(f.output, f.root, f.env, f.download);
  assert.deepEqual(readFileSync(join(f.output, f.journalName)), f.journal);
  assert.deepEqual(
    readFileSync(join(f.output, f.verification)),
    jsonBytes(f.receipt),
  );
  assert.throws(
    () =>
      reconcileObserved(f.output, join(f.root, "drift"), f.env, {
        provider: () => f.entry.provider,
        api: () => ({ id: 124, immutable: true, draft: false }),
        gh: () =>
          assert.fail("Do not download assets for a substituted release"),
      }),
    /verification names another release/u,
  );
  f.put("archive-verification-66-2.json", f.receipt);
  assert.throws(f.verify, /Unexpected interrupted/u);
});

test("only the exact post-publication context and completion can follow the old admission index", (t) => {
  const f = interruptedWriter(t);
  const { run, attempt, controller } = f.entry;
  const { manifestSha256 } = f.record;
  const completed = {
    state: "completed",
    intentSha256: sha256(f.journal),
    result: { id: f.receipt.releaseId, immutable: true, assets: f.assets },
  };
  const journal = Buffer.concat([
    f.journal,
    Buffer.from(JSON.stringify(completed) + "\n"),
  ]);
  writeFileSync(join(f.original, f.journalName), journal);
  f.record.journalSha256 = sha256(journal);
  const context = { registry, archive: { run, attempt, controller } };
  f.put("context.json", context);
  assert.deepEqual(f.verify(), f.release);
  const github = {
    id: f.receipt.releaseId,
    tag_name: "v" + f.release.version,
    draft: false,
    immutable: true,
    prerelease: true,
    assets: f.assets.map((asset, i) => ({
      name: asset.name,
      id: i + 100,
      size: asset.size,
      digest: "sha256:" + asset.sha256,
    })),
  };
  f.put("archive-outcome.json", {
    schemaVersion: 1,
    manifestSha256,
    release: github,
    assets: f.assets,
  });
  assert.deepEqual(f.verify(), f.release);
  const completion = {
    schemaVersion: 2,
    source: f.release.source.commit,
    manifestSha256,
    version: f.release.version,
    npmTag: "pilot",
    state: "completed-pilot-publication",
    github,
    priorGithubLatest: null,
    observedAt: "2026-12-15T00:00:00Z",
    packages: [
      {
        package: f.release.package,
        integrity: f.release.archive.integrity,
        tags: { pilot: f.release.version },
      },
    ],
  };
  f.put("completion.json", completion);
  assert.deepEqual(f.verify(), f.release);
  f.put("completion.json", { ...completion, github: { ...github, id: 124 } });
  assert.throws(f.verify);
  f.put("completion.json", completion);
  f.put("context.json", { ...context, registry: { ...registry, run: "909" } });
  assert.throws(f.verify);
});

test("read-only recovery carries the exact original build verification through a new seal", (t) => {
  const f = currentArchive(t);
  const index = readFileSync(join(f.original, "evidence-index.json"));
  acquireRecoveryJournal(f.output, f.root, f.env, f.download);
  for (const [name, bytes] of [
    [verificationName, f.raw],
    [intentName, f.intent],
    [f.journalName, f.journal],
  ])
    assert.deepEqual(readFileSync(join(f.output, name)), bytes);
  assert.deepEqual(verifyBundle(f.output, f.env.MANIFEST_SHA), f.release);
  assert.deepEqual(
    readFileSync(join(f.original, "evidence-index.json")),
    index,
  );
  acquireRecoveryJournal(f.output, f.root, f.env, () =>
    assert.fail("No duplicate transfer"),
  );
});

test("recovery refuses a foreign controller, incomplete or substituted verification before admission", (t) => {
  const f = currentArchive(t);
  for (const mutate of [
    (build) => (build.controller = f.env.GITHUB_SHA),
    (build) => build.subjects.pop(),
    (build) => (build.subjects[0].verification = []),
    (build) => (build.subjects[1].file = build.subjects[0].file),
  ]) {
    const invalid = structuredClone(f.build);
    mutate(invalid);
    writeFileSync(join(f.original, verificationName), jsonBytes(invalid));
    assert.throws(() =>
      acquireRecoveryJournal(f.output, f.root, f.env, f.download),
    );
    assert.ok(!readdirSync(f.output).includes(f.journalName));
  }
  writeFileSync(join(f.original, verificationName), f.raw);
  writeFileSync(join(f.output, verificationName), jsonBytes(f.build));
  sealBundle(f.output, f.env.MANIFEST_SHA);
  assert.throws(
    () => acquireRecoveryJournal(f.output, f.root, f.env, f.download),
    /original build verification/u,
  );
});

test("a missing build result or an unacknowledged effect cannot be recovered from registry evidence", (t) => {
  const f = currentArchive(t);
  assert.throws(
    () =>
      acquireRecoveryJournal(f.output, f.root, f.env, () => ({
        ...f.download(),
        writerReceipt: undefined,
      })),
    /writer receipt/u,
  );
  renameSync(
    join(f.original, verificationName),
    join(f.root, "held-verification.json"),
  );
  assert.throws(
    () => acquireRecoveryJournal(f.output, f.root, f.env, f.download),
    /Missing original build verification/u,
  );
  assert.ok(!readdirSync(f.output).includes(f.journalName));
});

test("archive readback rejects even a well-shaped build result absent from the immutable evidence index", (t) => {
  const f = currentArchive(t);
  const { manifestSha256 } = f.record;
  const index = jsonBytes({
    schemaVersion: 2,
    source: f.release.source.commit,
    manifestSha256,
    evidence: {
      filename: "release-evidence.zip",
      files: [
        { name: verificationName, size: f.raw.length, sha256: sha256(f.raw) },
      ],
    },
  });
  const asset = {
    name: "release-assets.json",
    size: index.length,
    sha256: sha256(index),
  };
  const intent = jsonBytes({
    schemaVersion: 1,
    manifestSha256,
    assets: [asset],
  });
  writeFileSync(join(f.original, intentName), intent);
  f.env.RECOVERY_JSON = JSON.stringify({
    ...f.record,
    assetsIntentSha256: sha256(intent),
  });
  acquireRecoveryJournal(f.output, f.root, f.env, f.download);
  writeFileSync(
    join(f.output, "signed-tag.json"),
    jsonBytes({ reference: { object: { sha: "9".repeat(40) } } }),
  );
  const calls = [];
  const readback = () =>
    reconcileObserved(
      f.output,
      temporaryDirectory(t, "verify-recovery-"),
      f.env,
      {
        provider: () => f.entry.provider,
        api: () => ({
          id: 125,
          draft: false,
          immutable: true,
          prerelease: true,
          assets: [
            {
              name: asset.name,
              size: asset.size,
              digest: "sha256:" + asset.sha256,
            },
          ],
        }),
        gh: (args) => {
          calls.push(args[1]);
          assert.ok(["download", "verify"].includes(args[1]));
          if (args[1] === "download")
            writeFileSync(join(args.at(-1), asset.name), index);
          return "{}";
        },
        observeReleaseAttestation: () => calls.push("attestation"),
        verifyNativeAssets: () => {
          calls.push("assets");
          return [{ name: asset.name, nativeOutputSha256: "a".repeat(64) }];
        },
      },
    );
  writeFileSync(join(f.output, verificationName), jsonBytes(f.build));
  assert.throws(readback, /immutable archive build verification/u);
  assert.deepEqual(calls, ["download"]);
  writeFileSync(join(f.output, verificationName), f.raw);
  assert.equal(readback().archive.observed.immutableRelease, 125);
  assert.deepEqual(calls, [
    "download",
    "download",
    "attestation",
    "verify",
    "assets",
  ]);
});

// Keep signed-record parsing and digest checks real. Only GitHub's immutable
// responses and the independent owner signature check are fixture boundaries.
function historyReader(f, entry) {
  const bytes = jsonBytes({
    schemaVersion: 2,
    repository: "Hadden-Industries/json-quality",
    entries: entry ? [entry] : [],
  });
  const checkpoint = {
    tag: "release-history-fixture",
    tagSha: "1".repeat(40),
    sha256: sha256(bytes),
  };
  const commit = "2".repeat(40);
  f.env.RECOVERY_JSON = JSON.stringify({
    ...f.record,
    historyCheckpoint: checkpoint,
  });
  return (reference) =>
    readHistoryRecord(
      reference,
      (path) =>
        path.startsWith("git/ref/")
          ? {
              ref: "refs/tags/" + checkpoint.tag,
              object: { type: "tag", sha: checkpoint.tagSha },
            }
          : {
              sha: checkpoint.tagSha,
              tag: checkpoint.tag,
              verification: { verified: true, reason: "valid" },
              object: { type: "commit", sha: commit },
            },
      (path) => {
        assert.equal(path, "contents/release-history.json?ref=" + commit);
        return bytes;
      },
      (tag, oid, target) =>
        assert.deepEqual(
          [tag, oid, target],
          [checkpoint.tag, checkpoint.tagSha, commit],
        ),
    );
}
const unavailable = () => {
  throw Object.assign(new Error("Expired original upload"), {
    httpStatus: 410,
  });
};

test("history preparation carries a listed archive writer from the signed recovery after upload expiry", (t) => {
  const f = interruptedWriter(t);
  const readBaseline = historyReader(f);
  const checkpoint = JSON.parse(f.env.RECOVERY_JSON).historyCheckpoint;
  const previous = readBaseline(checkpoint);
  assert.deepEqual(previous.entries, []);
  const readRecovery = historyReader(f, f.entry);
  const record = JSON.parse(f.env.RECOVERY_JSON);
  acquireRecoveryJournal(f.output, f.root, f.env, unavailable, readRecovery);
  retainRecovery(f.output, record);
  writeFileSync(
    join(f.output, "context.json"),
    jsonBytes({
      registry,
      archive: {
        run: record.run,
        attempt: record.attempt,
        controller: f.entry.controller,
      },
    }),
  );
  const sources = preparationHistorySources(
    f.output,
    previous,
    null,
    11,
    readRecovery,
  );
  assert.deepEqual(sources.archiveRecovery.entry.provider, f.entry.provider);
  let downloads = 0;
  const history = readEffectHistory({}, f.root, checkpoint, {
    ...sources,
    pages: (path) =>
      path.includes("/github-release.yml/") ? [f.entry.provider.run] : [],
    provider: () => f.entry.provider,
    download: (run, attempt, name) => {
      assert.deepEqual([run, attempt, name], [66, 1, "effect-archive-1"]);
      downloads++;
      return unavailable();
    },
  });
  assert.equal(downloads, 1);
  const [restored] = exportHistoryRecord(history).entries;
  assert.deepEqual(restored.writerReceipt, f.entry.writerReceipt);
  assert.deepEqual(restored.operationEvidence, f.entry.operationEvidence);
  assert.equal(restored.journal, f.entry.journal);
  assert.equal(
    restored.archiveVerificationSha256,
    f.entry.archiveVerificationSha256,
  );
  assert.deepEqual(restored.archiveAdmission, f.entry.archiveAdmission);
  writeFileSync(
    join(f.output, f.verification),
    jsonBytes({ ...f.receipt, releaseId: 124 }),
  );
  assert.throws(
    () => preparationHistorySources(f.output, previous, null, 11, readRecovery),
    /Signed archive recovery bytes differ/u,
  );
  writeFileSync(join(f.output, f.verification), jsonBytes(f.receipt));
  writeFileSync(join(f.output, verificationName), jsonBytes(f.build));
  assert.throws(
    () => preparationHistorySources(f.output, previous, null, 11, readRecovery),
    /Signed archive recovery bytes differ/u,
  );
});

test("signed recovery retains the writer's only observed release ID after a hard stop before journal completion", (t) => {
  const f = interruptedWriter(t);
  assert.equal(JSON.parse(f.journal).operation, "archive");
  assert.equal(JSON.parse(f.journal).result, undefined);
  acquireRecoveryJournal(
    f.output,
    f.root,
    f.env,
    unavailable,
    historyReader(f, f.entry),
  );
  assert.deepEqual(
    readFileSync(join(f.output, f.verification)),
    jsonBytes(f.receipt),
  );
  assert.deepEqual(verifyBundle(f.output, f.env.MANIFEST_SHA), f.release);
  assert.throws(
    () =>
      reconcileObserved(f.output, join(f.root, "signed-drift"), f.env, {
        provider: () => f.entry.provider,
        api: () => ({ id: 124, immutable: true, draft: false }),
        gh: () => assert.fail("Do not download a different release"),
      }),
    /verification names another release/u,
  );
});

test("signed archive recovery rejects missing, relabelled and contradictory publication proof", (t) => {
  const f = interruptedWriter(t);
  for (const change of [
    (entry) => delete entry.operationEvidence[f.verification],
    (entry) => delete entry.archiveVerificationSha256,
    (entry) => (entry.archiveVerificationSha256 = null),
    (entry) => (entry.archiveVerificationSha256 = "a".repeat(64)),
    (entry) => (entry.archiveAdmission.controller = f.env.GITHUB_SHA),
    (entry) => (entry.archiveAdmission.receiptSha256 = "a".repeat(64)),
    (entry) => (entry.archiveAdmission.run = "67"),
    (entry) => (entry.archiveAdmission.attempt = "2"),
    (entry) => (entry.archiveAdmission.manifestSha256 = "f".repeat(64)),
    (entry) =>
      (entry.operationEvidence["archive-verification-66-2.json"] =
        entry.operationEvidence[f.verification]),
    ...[
      (proof) => proof.assets.pop(),
      (proof) => (proof.releaseId = null),
      (proof) => (proof.admission.digest = "invalid"),
    ].map((mutate) => (entry) => {
      const proof = structuredClone(f.receipt);
      mutate(proof);
      entry.operationEvidence[f.verification] =
        jsonBytes(proof).toString("base64");
      entry.archiveVerificationSha256 = sha256(jsonBytes(proof));
    }),
  ]) {
    const entry = structuredClone(f.entry);
    change(entry);
    const scratch = temporaryDirectory(t, "signed-archive-");
    assert.throws(
      () =>
        acquireRecoveryJournal(
          f.output,
          scratch,
          f.env,
          unavailable,
          historyReader(f, entry),
        ),
      String(change),
    );
    assert.ok(!readdirSync(f.output).includes(f.journalName));
    assert.ok(!readdirSync(f.output).includes(f.verification));
  }
});

test("only the signed original writer can restore archive verification after transport expiry", (t) => {
  const f = currentArchive(t);
  const restored = acquireRecoveryJournal(
    f.output,
    f.root,
    f.env,
    unavailable,
    historyReader(f, f.entry),
  );
  assert.deepEqual(restored.entry, f.entry);
  assert.deepEqual(verifyBundle(f.output, f.env.MANIFEST_SHA), f.release);
  for (const [name, bytes] of [
    [verificationName, f.raw],
    [intentName, f.intent],
    [f.journalName, f.journal],
  ])
    assert.deepEqual(readFileSync(join(f.output, name)), bytes);
});

test("archive expiry cannot use an unrelated check, missing verification or a conflicting live transport", (t) => {
  const f = currentArchive(t);
  assert.throws(
    () => acquireRecoveryJournal(f.output, f.root, f.env, unavailable),
    /Expired original/u,
  );
  for (const change of [
    (entry) => delete entry.operationEvidence[verificationName],
    (entry) => delete entry.operationEvidence[intentName],
    (entry) => entry.writerReceipt.jobId++,
    (entry) =>
      (entry.writerReceipt.receipt.digest = "sha256:" + "d".repeat(64)),
    (entry) => (entry.provider.run.head_sha = f.env.GITHUB_SHA),
    (entry) => (entry.journal = Buffer.from("other").toString("base64")),
    (entry) =>
      (entry.operationEvidence[verificationName] = jsonBytes({
        ...f.build,
        controller: f.env.GITHUB_SHA,
      }).toString("base64")),
    (entry) =>
      (entry.operationEvidence[intentName] = jsonBytes({
        ...JSON.parse(f.intent),
        assets: [],
      }).toString("base64")),
  ]) {
    const entry = structuredClone(f.entry);
    change(entry);
    const scratch = temporaryDirectory(t, "interrupted-readback-");
    assert.throws(() =>
      acquireRecoveryJournal(
        f.output,
        scratch,
        f.env,
        unavailable,
        historyReader(f, entry),
      ),
    );
    assert.ok(!readdirSync(f.output).includes(f.journalName));
  }
  assert.throws(
    () =>
      acquireRecoveryJournal(
        f.output,
        f.root,
        f.env,
        () => {
          throw Object.assign(new Error("Forbidden"), { httpStatus: 403 });
        },
        () => assert.fail("Unexpected fallback"),
      ),
    /Forbidden/u,
  );
});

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
