// SPDX-License-Identifier: AGPL-3.0-only
/** Download once, verify exact native metadata/digest, then bounded extraction. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  renameSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  originalExecution,
  originalAttemptReader,
  registeredProducer,
} from "./github-job-execution.js";
import { acknowledgedArtifactReader } from "./artifact-upload-binding.js";
import { recoveryArtifactNames } from "./release-records.js";
import { createRepositoryReader } from "./github-evidence.js";
import { native, budgets } from "./qualification-process.js";
import {
  readPromotionTransfer,
  restorePromotionTransfer,
} from "./promotion-transfer.js";
import { artifactLimits } from "./artifact-policy.js";

export async function downloadEvidence({
  id,
  destination,
  read,
  runId,
  repositoryId,
  headRepositoryId = repositoryId,
  headSha,
  expectedArtifact,
  requireExecutable,
  producer,
  runAttempt,
  maximum = artifactLimits.payloadBytes,
  now = Date.now,
  sleep,
  deadline = now() + budgets.collection,
}) {
  assert.ok(Number.isSafeInteger(id) && id > 0);
  // Qualification needs outputs can refer to retained jobs. Authenticate that
  // ID against the original check before any archive reaches the installer.
  if (producer !== undefined) {
    assert.equal(expectedArtifact, undefined);
    read = originalAttemptReader(read);
    const run = await read(`/actions/runs/${runId}`);
    assert.equal(run.id, runId);
    assert.equal(run.run_attempt, runAttempt);
    assert.equal(run.head_sha, headSha);
    assert.equal(run.repository.id, repositoryId);
    assert.equal(run.head_repository.id, headRepositoryId);
    const release = run.path === ".github/workflows/release-qualification.yml";
    const jobName = {
      ".github/workflows/ci.yml": "Product / Reference producer",
      ".github/workflows/main-qualification.yml":
        "Explicit FULL / Product / Reference producer",
      ".github/workflows/release-qualification.yml":
        producer === "resolve" ? "resolve" : "product / Reference producer",
    }[run.path];
    assert.ok(
      jobName &&
        (producer === "product" || (release && producer === "resolve")),
    );
    assert.equal(
      run.event,
      run.path === ".github/workflows/ci.yml"
        ? "pull_request"
        : "workflow_dispatch",
    );
    const job = await registeredProducer(run, jobName, read, {
      now,
      deadline,
      sleep,
    });
    const execution = await originalExecution(job, run, read);
    expectedArtifact = await acknowledgedArtifactReader(read, run, { now })({
      execution,
      role: "qualified-producer",
      workflow:
        producer === "resolve"
          ? run.path
          : ".github/workflows/qualification.yml",
      name: new Set(
        recoveryArtifactNames("qualified-producer-" + execution.runAttempt),
      ),
    });
    assert.equal(
      id,
      expectedArtifact.id,
      "Unexpected qualification producer output",
    );
  }
  const admit = (metadata) => {
    if (expectedArtifact) {
      for (const key of [
        "id",
        "name",
        "digest",
        "size_in_bytes",
        "workflow_run",
      ])
        assert.deepEqual(
          metadata[key],
          expectedArtifact[key],
          "Selected original artifact identity changed",
        );
      // Recheck the selected provider window before and after the transfer.
      // Older records may have retained only the immutable byte identity.
      for (const key of ["created_at", "expires_at"])
        if (expectedArtifact[key] !== undefined)
          assert.equal(
            metadata[key],
            expectedArtifact[key],
            "Selected original artifact lifetime changed: " + key,
          );
    }
    assert.equal(metadata.id, id);
    assert.equal(metadata.expired, false);
    assert.match(metadata.digest, /^sha256:[a-f0-9]{64}$/u);
    assert.equal(metadata.workflow_run.id, runId);
    assert.equal(metadata.workflow_run.repository_id, repositoryId);
    assert.equal(metadata.workflow_run.head_repository_id, headRepositoryId);
    assert.equal(metadata.workflow_run.head_sha, headSha);
    assert.ok(
      metadata.size_in_bytes > 0 &&
        metadata.size_in_bytes <= maximum + artifactLimits.envelopeBytes,
    );
  };
  const metadata = await read(`/actions/artifacts/${id}`);
  admit(metadata);
  const size = metadata.size_in_bytes,
    digest = metadata.digest;
  const bytes = await read(`/actions/artifacts/${id}/zip`, {
    raw: true,
    maximumBytes: maximum + artifactLimits.envelopeBytes,
  });
  assert.equal(bytes.length, size);
  assert.equal(
    `sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    digest,
  );
  // Finish the shared network lookup before the separate extraction phase.
  // Provider conflict/expiry must fail before any payload is materialized.
  const retained = await read(`/actions/artifacts/${id}`);
  admit(retained);
  assert.equal(retained.digest, digest);
  assert.equal(retained.size_in_bytes, size);
  assert.ok(
    now() < deadline,
    "Artifact transfer budget exhausted before extraction",
  );
  const scratch = mkdtempSync(
      join(process.env.RUNNER_TEMP || tmpdir(), "artifact-download-"),
    ),
    archive = join(scratch, "payload.zip");
  try {
    writeFileSync(archive, bytes, { flag: "wx" });
    mkdirSync(destination, { recursive: true });
    const remaining = deadline - now();
    assert.ok(
      remaining > 0 && remaining <= budgets.collection,
      "Artifact transfer budget exhausted before extraction",
    );
    native(
      process.platform === "win32" ? "python" : "python3",
      [
        fileURLToPath(new URL("./extract-artifact.py", import.meta.url)),
        archive,
        destination,
        String(maximum),
        ...(requireExecutable ? [requireExecutable] : []),
      ],
      { timeout: remaining, phase: "artifact-extract" },
    );
    return retained;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
/** Only direct job outputs select artifacts during a running promotion. */
export async function downloadPromotionEvidence(options, env) {
  const root = mkdtempSync(join(env.RUNNER_TEMP, "promotion-download-"));
  const fetched = new Map();
  try {
    async function acquire(role) {
      if (fetched.has(role)) return fetched.get(role);
      const prefix =
        role === "admit"
          ? "ADMISSION_ARTIFACT"
          : role.toUpperCase() + "_CONTINUATION";
      const id = Number(env[prefix + "_ID"]);
      const directory = join(root, role);
      const artifact = await downloadEvidence({
        ...options,
        id,
        destination: directory,
      });
      assert.equal(
        artifact.digest,
        "sha256:" + env[prefix + "_DIGEST"].replace(/^sha256:/u, ""),
        "Service output digest changed",
      );
      const source = { directory, artifact };
      const record = readPromotionTransfer(directory, artifact, role);
      if (record) {
        assert.equal(record.operationId, env.OPERATION_SHA);
        assert.equal(record.manifestSha256, env.MANIFEST_SHA);
        assert.equal(record.admission.receiptSha256, env.ADMISSION_RECEIPT_SHA);
        const admission = await acquire("admit");
        const npm = role === "github" ? await acquire("npm") : undefined;
        source.directory = restorePromotionTransfer(
          source,
          record,
          admission,
          npm,
          directory + "-verified",
        );
      }
      fetched.set(role, source);
      return source;
    }
    const selected = env.PROMOTION_PREDECESSOR;
    assert.ok(["npm", "github"].includes(selected));
    assert.equal(
      options.id,
      Number(env[selected.toUpperCase() + "_CONTINUATION_ID"]),
    );
    const result = await acquire(selected);
    renameSync(result.directory, options.destination);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const deadline = Date.now() + budgets.collection - 2000;
  const pull =
    process.env.GITHUB_EVENT_NAME === "pull_request"
      ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"))
          .pull_request
      : null;
  const read = createRepositoryReader({
    repository: process.env.GITHUB_REPOSITORY,
    token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
    budgetMs: budgets.collection,
    deadline: deadline - budgets.pack,
  });
  const options = {
    id: Number(process.argv[2]),
    producer: process.env.QUALIFICATION_PRODUCER,
    runAttempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    destination: resolve(process.argv[3]),
    read,
    runId: Number(process.env.GITHUB_RUN_ID),
    repositoryId: Number(process.env.GITHUB_REPOSITORY_ID),
    headRepositoryId:
      pull?.head.repo.id ?? Number(process.env.GITHUB_REPOSITORY_ID),
    headSha: pull?.head.sha ?? process.env.GITHUB_SHA,
    deadline,
  };
  if (process.env.PROMOTION_PREDECESSOR)
    await downloadPromotionEvidence(options, process.env);
  else await downloadEvidence(options);
}
