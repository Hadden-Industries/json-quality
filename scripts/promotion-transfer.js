// SPDX-License-Identifier: AGPL-3.0-only
/** Promotion-only, additive transports. Legacy full bundles have no transfer descriptor. */
import assert from "node:assert/strict";
import { constants, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { budgets } from "./qualification-budgets.js";
import { verifyWriterArtifactReceipt } from "./writer-artifact-receipt.js";
import {
  effectJournal,
  evidenceIndex,
  listEvidenceFiles,
  regularBytes,
  readJson,
  recoveryArtifactNames,
  save,
  sha256,
} from "./release-records.js";

const descriptor = "promotion-transfer.json",
  index = "evidence-index.json";
const sorted = (entries) =>
  [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
const validId = (value) => Number.isSafeInteger(value) && value > 0;
const digest = (value) => "sha256:" + value.replace(/^sha256:/u, "");
const assertDigest = (value) => assert.match(value, /^sha256:[a-f0-9]{64}$/u);
const identity = (id, digestValue, attempt) => ({
  id: Number(id),
  digest: digest(digestValue),
  attempt: Number(attempt),
});

/** Only explicitly inventoried files can enter a restored writer directory. */
function inventory(directory, manifestSha256) {
  const original = regularBytes(join(directory, index));
  const record = JSON.parse(original);
  assert.equal(record.schemaVersion, 1);
  assert.equal(record.manifestSha256, manifestSha256);
  assert.deepEqual(
    sorted(record.files),
    sorted(evidenceIndex(directory).filter((item) => item.name !== index)),
    "Incomplete promotion inventory",
  );
  return original;
}

const admissionFile = (run, attempt) =>
  `promotion-admission-${run}-${attempt}.json`;

/** Reopen the original writer's admission selection, independent of whether
 * the optional transfer optimization or its fallback supplied the tree. */
export function retainedPromotionAdmission(directory, run, attempt) {
  assert.ok(validId(Number(run)) && validId(Number(attempt)));
  const file = join(directory, admissionFile(run, attempt));
  if (!existsSync(file)) return null;
  const { schemaVersion, ...ref } = readJson(file);
  assert.equal(schemaVersion, 1);
  checkReference(ref, "admit", { attempt: Number(attempt) });
  assert.equal(ref.attempt, Number(attempt));
  assert.equal(
    ref.receiptSha256,
    sha256(regularBytes(join(directory, "writer-admission.json"))),
  );
  return ref;
}

function admissionReference(env, attempt) {
  return {
    ...identity(
      env.ADMISSION_ARTIFACT_ID,
      env.ADMISSION_ARTIFACT_DIGEST,
      attempt,
    ),
    receiptSha256: env.ADMISSION_RECEIPT_SHA,
  };
}

/** Preserve the admitted index before the native service can append its first
 * intent. Record the authenticated upload ID even when no delta will be used. */
export function capturePromotionInput(directory, env) {
  if (env.PROMOTION_INPUT_INDEX)
    save(env.PROMOTION_INPUT_INDEX, inventory(directory, env.MANIFEST_SHA));
  const bytes = regularBytes(join(directory, "writer-admission.json"));
  const receipt = JSON.parse(bytes);
  assert.equal(receipt.phase, "promote");
  assert.equal(sha256(bytes), env.ADMISSION_RECEIPT_SHA);
  const { run, attempt } = receipt.origin;
  assert.equal(run, env.GITHUB_RUN_ID);
  const ref = admissionReference(env, attempt);
  checkReference(ref, "admit", { attempt: Number(env.GITHUB_RUN_ATTEMPT) });
  const prior = retainedPromotionAdmission(directory, run, attempt);
  if (prior)
    assert.deepEqual(prior, ref, "Promotion admission selection changed");
  else
    save(join(directory, admissionFile(run, attempt)), {
      schemaVersion: 1,
      ...ref,
    });
}

function serviceFiles(before, after, record, directory) {
  const journal = effectJournal("promote", record);
  const allowed = new Set([journal, record.service + "-continuation.json"]);
  // Only the acknowledgements named by completed original journal pairs can cross this boundary.
  const lines = regularBytes(join(directory, journal))
    .toString("utf8")
    .trimEnd()
    .split("\n");
  assert.ok(
    lines.length > 0 && lines.length % 2 === 0 && lines.length <= 6,
    "Incomplete promotion journal",
  );
  for (let i = 0; i < lines.length; i += 2) {
    const intent = JSON.parse(lines[i]),
      outcome = JSON.parse(lines[i + 1]);
    assert.equal(intent.service, record.service);
    assert.equal(intent.controller, record.controller);
    assert.equal(intent.manifestSha256, record.manifestSha256);
    assert.equal(intent.run, String(record.run));
    assert.equal(intent.attempt, String(record.attempt));
    assert.equal(outcome.state, "completed");
    assert.equal(outcome.intentSha256, sha256(Buffer.from(lines[i] + "\n")));
    if (outcome.requestAcknowledged) {
      const name = journal + "." + outcome.intentSha256 + ".ack.json";
      const ack = regularBytes(join(directory, name));
      assert.equal(sha256(ack), outcome.acknowledgementSha256);
      assert.equal(JSON.parse(ack).intentSha256, outcome.intentSha256);
      allowed.add(name);
    }
  }
  const previous = new Map(before.map((entry) => [entry.name, entry]));
  // The first service adds the selection. A subsequent service must retain it
  // byte for byte, and legacy compact transfers can still lack this member.
  const selection = admissionFile(record.run, record.admission.attempt);
  if (
    !previous.has(selection) &&
    after.some((item) => item.name === selection)
  ) {
    assert.deepEqual(
      readJson(join(directory, selection)),
      { schemaVersion: 1, ...record.admission },
      "Promotion admission selection changed",
    );
    allowed.add(selection);
  }
  const additions = [];
  for (const item of after) {
    if (previous.has(item.name)) {
      assert.deepEqual(
        item,
        previous.get(item.name),
        "Writer changed admitted evidence",
      );
      previous.delete(item.name);
    } else {
      assert.ok(allowed.delete(item.name), "Unexpected promotion member");
      additions.push(item.name);
    }
  }
  assert.equal(previous.size, 0, "Missing predecessor member");
  assert.equal(allowed.size, 0, "Incomplete promotion service");
  return additions;
}

function checkReference(ref, role, record) {
  assert.ok(
    validId(ref.id) && validId(ref.attempt) && ref.attempt <= record.attempt,
    "Invalid predecessor identity or attempt",
  );
  assertDigest(ref.digest);
  assert.match(
    role === "admit" ? ref.receiptSha256 : ref.continuationSha256,
    /^[a-f0-9]{64}$/u,
  );
}

function checkArtifact(artifact, ref, name, record) {
  assert.equal(artifact.id, ref.id);
  assert.equal(artifact.expired, false);
  assert.equal(artifact.digest, ref.digest);
  assert.ok(
    recoveryArtifactNames(name).includes(artifact.name),
    "Unexpected original artifact",
  );
  assert.equal(artifact.workflow_run.id, record.run);
  assert.equal(artifact.workflow_run.repository_id, record.repositoryId);
  assert.equal(artifact.workflow_run.head_repository_id, record.repositoryId);
  assert.equal(artifact.workflow_run.head_sha, record.controller);
}

/** Co-expiry is a provider fact. All optional reads share the writer step's
 * monotonic cutoff. Never accept a late response as custody proof. */
export function preparePromotionTransfer(
  directory,
  output,
  env,
  read,
  { now = () => performance.now(), started = now() } = {},
) {
  const service = env.GITHUB_JOB;
  if (
    env.WRITER_RESULT !== "success" ||
    !env.PROMOTION_INPUT_INDEX ||
    !["npm", "github"].includes(service)
  )
    return null;
  // Spend at most one quarter of the step's 60-second margin on optional
  // metadata. Preserve the full upload budget plus the remaining margin
  // for full packing, native action startup and reconciliation.
  const deadline = started + (budgets.uploadStep - budgets.upload) / 4;
  const before = regularBytes(env.PROMOTION_INPUT_INDEX);
  const receipt = readJson(join(directory, "writer-admission.json"));
  const record = {
    schemaVersion: 1,
    service,
    repositoryId: Number(env.GITHUB_REPOSITORY_ID),
    run: Number(env.GITHUB_RUN_ID),
    attempt: Number(env.GITHUB_RUN_ATTEMPT),
    controller: env.GITHUB_SHA,
    operationId: env.OPERATION_SHA,
    manifestSha256: env.MANIFEST_SHA,
    admission: admissionReference(env, receipt.origin.attempt),
    predecessorIndexSha256: sha256(before),
    journalSha256: sha256(
      regularBytes(
        join(
          directory,
          effectJournal("promote", {
            service,
            run: env.GITHUB_RUN_ID,
            attempt: env.GITHUB_RUN_ATTEMPT,
          }),
        ),
      ),
    ),
    continuationSha256: sha256(
      regularBytes(join(directory, service + "-continuation.json")),
    ),
  };
  if (service === "github") {
    const npm = regularBytes(join(directory, "npm-continuation.json"));
    record.npm = {
      ...identity(
        env.NPM_CONTINUATION_ID,
        env.NPM_CONTINUATION_DIGEST,
        JSON.parse(npm).origin.attempt,
      ),
      continuationSha256: sha256(npm),
    };
  }
  const lookup = (path) => {
    if (now() >= deadline) return null;
    const result = read(path, [], { deadline });
    return now() < deadline ? result : null;
  };
  const run = lookup("actions/runs/" + record.run);
  if (!run) return null;
  assert.equal(run.id, record.run);
  assert.equal(run.head_sha, record.controller);
  const requiredUntil = Date.parse(run.created_at) + 90 * 86400000;
  let expiresAt = Infinity;
  for (const [role, ref] of [
    ["admit", record.admission],
    ["npm", record.npm],
  ]) {
    if (!ref) continue;
    checkReference(ref, role, record);
    const meta = lookup("actions/artifacts/" + ref.id);
    if (!meta) return null;
    checkArtifact(
      meta,
      ref,
      (role === "admit" ? "admitted-promote-" : "effect-promote-npm-") +
        ref.attempt,
      record,
    );
    expiresAt = Math.min(expiresAt, Date.parse(meta.expires_at));
  }
  if (!(expiresAt >= requiredUntil && expiresAt > Date.now())) return null;
  const observed = inventory(directory, record.manifestSha256);
  const files = serviceFiles(
    JSON.parse(before).files,
    JSON.parse(observed).files,
    record,
    directory,
  );
  mkdirSync(output, { mode: 0o700 });
  record.requiredUntil = requiredUntil;
  save(join(output, descriptor), record);
  save(join(output, index), observed);
  for (const name of files)
    copyFileSync(
      join(directory, name),
      join(output, name),
      constants.COPYFILE_EXCL,
    );
  return { requiredUntil, expiresAt };
}

/** Authenticate the finite predecessor graph before opening a single reference. */
export function readPromotionTransfer(directory, artifact, service) {
  if (!existsSync(join(directory, descriptor))) return null;
  const record = readJson(join(directory, descriptor));
  verifyPromotionReferences(record, service, artifact.id);
  assert.ok(
    Date.parse(artifact.expires_at) >= record.requiredUntil &&
      Date.parse(artifact.expires_at) > Date.now(),
    "Insufficient promotion custody",
  );
  checkArtifact(
    artifact,
    artifact,
    "effect-promote-" + service + "-" + record.attempt,
    record,
  );
  return record;
}

function verifyPromotionReferences(record, service, id) {
  assert.equal(record.schemaVersion, 1, "Unknown promotion transfer");
  assert.ok(
    ["npm", "github"].includes(service) && record.service === service,
    "Unexpected promotion service",
  );
  for (const key of ["run", "attempt", "repositoryId"])
    assert.ok(validId(record[key]));
  assert.ok(validId(record.requiredUntil));
  assert.match(record.controller, /^[a-f0-9]{40}$/u);
  for (const key of [
    "operationId",
    "manifestSha256",
    "predecessorIndexSha256",
    "journalSha256",
    "continuationSha256",
  ])
    assert.match(record[key], /^[a-f0-9]{64}$/u);
  checkReference(record.admission, "admit", record);
  const ids = [id, record.admission.id];
  if (service === "github") {
    checkReference(record.npm, "npm", record);
    assert.ok(record.npm.attempt >= record.admission.attempt);
    ids.push(record.npm.id);
  } else assert.equal(record.npm, undefined, "Cyclic promotion reference");
  assert.equal(new Set(ids).size, ids.length, "Cyclic promotion reference");
}

/** Replay signed transfer identities against the original journal and operation without a live workspace. */
export function verifyRetainedTransfer(entry) {
  const record = entry.promotionTransfer;
  assert.equal(entry.phase, "promote");
  verifyPromotionReferences(
    record,
    entry.service,
    entry.writerReceipt.receipt.id,
  );
  const job = entry.jobs.jobs.find((item) => item.name === entry.service);
  assert.equal(entry.writerReceipt.jobId, job.id);
  verifyWriterArtifactReceipt(
    entry.writerReceipt.receipt,
    entry.run,
    job,
    "effect-promote-" + entry.service + "-" + record.attempt,
  );
  assert.equal(
    record.requiredUntil,
    Date.parse(entry.run.created_at) + 90 * 86400000,
  );
  assert.equal(record.controller, entry.run.head_sha);
  assert.equal(record.run, entry.run.id);
  assert.equal(record.attempt, entry.run.run_attempt);
  assert.equal(record.repositoryId, entry.run.repository.id);
  assert.equal(record.journalSha256, sha256(entry.journal));
  const original = Buffer.from(
    entry.operationEvidence["availability-operation.json"],
    "base64",
  );
  assert.equal(sha256(original), record.operationId);
  assert.equal(JSON.parse(original).manifestSha256, record.manifestSha256);
}

/** Rebuild into new scratch and check the whole index before handing it to any consumer. */
export function restorePromotionTransfer(
  current,
  record,
  admission,
  npm,
  output,
) {
  const { directory, artifact } = current;
  for (const [item, ref, prefix] of [
    [admission, record.admission, "admitted-promote-"],
    [npm, record.npm, "effect-promote-npm-"],
  ]) {
    if (!ref) continue;
    checkArtifact(item.artifact, ref, prefix + ref.attempt, record);
    assert.ok(
      Date.parse(item.artifact.expires_at) >= Date.parse(artifact.expires_at),
      "Insufficient predecessor custody",
    );
  }
  const receiptBytes = regularBytes(
    join(admission.directory, "writer-admission.json"),
  );
  assert.equal(sha256(receiptBytes), record.admission.receiptSha256);
  const receipt = JSON.parse(receiptBytes);
  assert.equal(receipt.phase, "promote");
  assert.equal(receipt.origin.run, String(record.run));
  assert.equal(receipt.origin.attempt, String(record.admission.attempt));
  assert.equal(receipt.controller, record.controller);
  assert.equal(receipt.scope.manifestSha256, record.manifestSha256);
  assert.equal(receipt.scope.operationSha256, record.operationId);
  assert.equal(
    sha256(
      regularBytes(join(admission.directory, "availability-operation.json")),
    ),
    record.operationId,
  );
  let previous = admission.directory;
  let before = inventory(previous, record.manifestSha256);
  if (record.service === "github") {
    const prior = inventory(npm.directory, record.manifestSha256);
    serviceFiles(
      JSON.parse(before).files,
      JSON.parse(prior).files,
      {
        ...record,
        service: "npm",
        admission: record.admission,
        attempt: record.npm.attempt,
      },
      npm.directory,
    );
    previous = npm.directory;
    before = prior;
    assert.equal(
      sha256(regularBytes(join(previous, "npm-continuation.json"))),
      record.npm.continuationSha256,
    );
  }
  assert.equal(
    sha256(before),
    record.predecessorIndexSha256,
    "Predecessor inventory changed",
  );
  const final = readJson(join(directory, index));
  const additions = serviceFiles(
    JSON.parse(before).files,
    final.files,
    record,
    directory,
  );
  const members = listEvidenceFiles(directory);
  assert.deepEqual(
    members.map((item) => item.name).sort(),
    [descriptor, index, ...additions].sort(),
    "Unexpected delta inventory",
  );
  mkdirSync(output, { mode: 0o700 });
  for (const item of [
    ...listEvidenceFiles(previous).filter((item) => item.name !== index),
    ...members.filter((item) => item.name !== descriptor),
  ]) {
    const target = join(output, item.name);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(item.path, target, constants.COPYFILE_EXCL);
  }
  inventory(output, record.manifestSha256);
  assert.equal(
    record.journalSha256,
    sha256(regularBytes(join(output, effectJournal("promote", record)))),
  );
  const continuationBytes = regularBytes(
    join(output, record.service + "-continuation.json"),
  );
  assert.equal(record.continuationSha256, sha256(continuationBytes));
  const continuation = JSON.parse(continuationBytes);
  assert.deepEqual(continuation.origin, {
    run: String(record.run),
    attempt: String(record.attempt),
    service: record.service,
  });
  assert.equal(continuation.operationId, record.operationId);
  if (record.npm)
    assert.equal(
      continuation.npmContinuationSha256,
      record.npm.continuationSha256,
    );
  return output;
}
