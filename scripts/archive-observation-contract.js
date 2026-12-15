// SPDX-License-Identifier: AGPL-3.0-only
/** Provider-independent checks shared by live history and signed checkpoints. */
import assert from "node:assert/strict";
import { repository } from "./release-identity.js";
import { verifyWriterArtifactReceipt } from "./writer-artifact-receipt.js";

function verifyObserverUpload(entry, record) {
  const { run, jobs } = entry;
  assert.equal(entry.phase, "archive");
  const { receipt, upload } = record;
  const job = jobs.jobs.find((item) => item.name === "complete");
  assert.equal(job?.status, "completed");
  assert.equal(upload.jobId, job.id);
  verifyWriterArtifactReceipt(
    upload.receipt,
    run,
    job,
    `archive-observation-${run.run_attempt}`,
  );
  assert.equal(receipt.schemaVersion, 1);
  assert.deepEqual(receipt.observer, {
    run: String(run.id),
    attempt: String(run.run_attempt),
    controller: run.head_sha,
    workflow: `${repository}/.github/workflows/github-release.yml@refs/heads/main`,
  });
  return { run, jobs, receipt, upload, job };
}

/** A failure before acquisition has no authenticated publication subject.
 * Its only claim is that this observer failed to obtain one. */
export function verifyArchiveAcquisitionFailure(entry, record) {
  const { receipt, job } = verifyObserverUpload(entry, record);
  assert.ok(["failure", "cancelled", "timed_out"].includes(job.conclusion));
  assert.deepEqual(Object.keys(receipt).sort(), [
    "earliestUsefulRetryAt",
    "observedAt",
    "observer",
    "schemaVersion",
    "state",
  ]);
  assert.ok(
    ["completion-unconfirmed", "contradiction"].includes(receipt.state),
  );
  assert.ok(Number.isFinite(Date.parse(receipt.observedAt)));
  assert.ok(
    receipt.earliestUsefulRetryAt === null ||
      Number.isFinite(Date.parse(receipt.earliestUsefulRetryAt)),
  );
}

/** A post-publication receipt is a separate native upload, never a member
 * retroactively inserted in the release it observes. Signed history carries
 * the observer and writer bindings together while keeping their roles distinct. */
export function verifyArchiveObservation(entry, record) {
  const { run, jobs, receipt, upload, job } = verifyObserverUpload(
    entry,
    record,
  );
  assert.ok(
    receipt.subject && receipt.writer && receipt.writerReceipt,
    "Missing archive subject",
  );
  assert.equal(receipt.writer.run, String(run.id));
  assert.equal(receipt.writer.controller, run.head_sha);
  assert.ok(Number(receipt.writer.attempt) <= run.run_attempt);
  assert.equal(receipt.writerReceipt.jobId, receipt.writer.jobId);
  assert.equal(receipt.writerReceipt.receipt.run, run.id);
  assert.equal(
    String(receipt.writerReceipt.receipt.attempt),
    receipt.writer.attempt,
  );
  assert.equal(receipt.writerReceipt.receipt.job, "archive");
  assert.equal(receipt.subject.schemaVersion, 1);
  const writer = jobs.jobs.find((row) => row.name === "archive");
  assert.equal(writer?.conclusion, "success");
  assert.equal(receipt.writerReceipt.receipt.controller, run.head_sha);
  if (Number(receipt.writer.attempt) === run.run_attempt) {
    assert.equal(writer.id, receipt.writer.jobId);
    verifyWriterArtifactReceipt(
      receipt.writerReceipt.receipt,
      run,
      writer,
      `effect-archive-${run.run_attempt}`,
    );
  }
  assert.notEqual(receipt.writerReceipt.receipt.id, upload.receipt.id);
  assert.equal(receipt.subject.tagSubject.version, receipt.subject.version);
  for (const key of [
    "manifestSha256",
    "reviewSha256",
    "acceptanceSha256",
    "journalSha256",
    "verificationSha256",
  ])
    assert.match(receipt.subject[key], /^[a-f0-9]{64}$/u);
  assert.match(receipt.subject.tagSha, /^[a-f0-9]{40}$/u);
  if (job.conclusion === "success") {
    assert.equal(receipt.state, "completed");
    assert.equal(receipt.release.id, receipt.subject.releaseId);
    assert.equal(receipt.release.tag_name, "v" + receipt.subject.version);
    assert.equal(receipt.release.prerelease, !receipt.subject.stableDefault);
    assert.deepEqual(
      receipt.packages,
      receipt.subject.packages.map((pkg) => ({
        package: pkg.package,
        selected: receipt.subject.version,
        latest:
          receipt.subject.npmTag === "latest"
            ? receipt.subject.version
            : pkg.priorLatest,
      })),
      "Archive completion labels differ from the selected operation",
    );
    assert.deepEqual(
      receipt.latest,
      receipt.subject.stableDefault
        ? receipt.release
        : receipt.subject.priorGithubLatest,
    );
  } else
    assert.ok(
      ["completion-unconfirmed", "contradiction", "completed"].includes(
        receipt.state,
      ),
    );
}
