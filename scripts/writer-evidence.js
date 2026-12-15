// SPDX-License-Identifier: AGPL-3.0-only
/** Raw deterministic ZIP transport with provider reconciliation, without project SDK imports. */
import assert from "node:assert/strict";
import {
  appendFileSync,
  copyFileSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { performance } from "node:perf_hooks";
import { createRepositoryReader } from "./github-evidence.js";
import { budgets, native } from "./qualification-process.js";
import { artifactLimits } from "./artifact-policy.js";
import { save, readJson, sha256 } from "./release-records.js";
import { api } from "./release-provider.js";
import { preparePromotionTransfer } from "./promotion-transfer.js";
import { writerArtifactEvent } from "./writer-artifact-receipt.js";

const publish = (values, env) => {
  for (const [key, value] of Object.entries(values)) {
    assert.ok(!/[\r\n]/u.test(String(value)));
    appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
};

function packWriter(directory, path) {
  native(
    process.platform === "win32" ? "python" : "python3",
    [
      fileURLToPath(new URL("./pack-artifact.py", import.meta.url)),
      directory,
      path,
      String(artifactLimits.payloadBytes),
      "--actions",
    ],
    { timeout: budgets.upload, phase: "writer-evidence-pack" },
  );
  const bytes = readFileSync(path);
  return { path, size: bytes.length, digest: "sha256:" + sha256(bytes) };
}

export function prepareWriterEvidence(
  directory,
  name,
  env = process.env,
  { read = api, now = () => performance.now() } = {},
) {
  const started = now();
  assert.match(name, /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,200}$/u);
  const root = mkdtempSync(join(env.RUNNER_TEMP, "writer-evidence-")),
    path = join(root, name);
  const delta = join(root, "promotion");
  let custody;
  if (
    name ===
    "effect-promote-" + env.GITHUB_JOB + "-" + env.GITHUB_RUN_ATTEMPT
  ) {
    try {
      custody = preparePromotionTransfer(directory, delta, env, read, {
        now,
        started,
      });
    } catch {
      // Loss of reference proof must never suppress the original writer journal.
      console.log(
        "Unable to prove compact promotion custody. Retaining full evidence.",
      );
    }
  }
  const record = {
    ...packWriter(custody ? delta : directory, path),
    name,
    ...(custody ? { custody, fallback: directory } : {}),
    run: Number(env.GITHUB_RUN_ID),
    controller: env.GITHUB_SHA,
    repositoryId: Number(env.GITHUB_REPOSITORY_ID),
  };
  const transport = join(root, "transport.json");
  save(transport, record);
  publish({ path, transport }, env);
  return record;
}

/** Spend at most one recovery slot switching to the verified standalone writer tree. */
function retainFullWriter(record, attempt, transport, env) {
  assert.ok(
    attempt < 3,
    "Insufficient custody. Reconcile original writer evidence.",
  );
  const next = join(
    dirname(record.path),
    record.name + "-recovery-" + (attempt + 1),
  );
  const replacement = { ...record, ...packWriter(record.fallback, next) };
  delete replacement.custody;
  delete replacement.fallback;
  writeFileSync(transport, JSON.stringify(replacement), { flush: true });
  publish({ "next-path": next, complete: "false" }, env);
  return null;
}

/** A failed upload is adopted only by exact native name/digest/size/run readback. */
export async function reconcileWriterEvidence(
  transport,
  attempt,
  env = process.env,
  {
    read,
    sleep = delay,
    now = () => performance.now(),
    wallNow = Date.now,
  } = {},
) {
  assert.ok([1, 2, 3].includes(attempt));
  const record = readJson(transport),
    name = attempt === 1 ? record.name : `${record.name}-recovery-${attempt}`;
  const deadline = now() + budgets.read;
  assert.equal(`sha256:${sha256(readFileSync(record.path))}`, record.digest);
  read ??= createRepositoryReader({
    repository: env.GITHUB_REPOSITORY,
    token: env.GH_TOKEN,
    budgetMs: budgets.read,
  });
  let found;
  if (env.UPLOAD_RESULT === "success") {
    assert.match(env.UPLOAD_ID, /^[1-9]\d*$/u);
    assert.equal(
      env.UPLOAD_DIGEST.replace(/^sha256:/u, ""),
      record.digest.slice(7),
    );
    // Acknowledged immutable IDs can briefly precede REST visibility.
    let pending;
    for (;;) {
      if (pending && now() >= deadline) throw pending;
      try {
        found = await read(`/actions/artifacts/${env.UPLOAD_ID}`);
        assert.ok(
          found && typeof found === "object" && !Array.isArray(found),
          "Malformed acknowledged artifact response",
        );
        assert.equal(found.id, Number(env.UPLOAD_ID));
        break;
      } catch (error) {
        if (error.httpStatus !== 404) throw error;
        pending = error;
        const remaining = deadline - now();
        if (remaining <= 0) throw error;
        const hinted = Date.parse(error.retryAt) - wallNow();
        await sleep(
          Math.min(
            remaining,
            Math.max(1000, Number.isFinite(hinted) ? hinted : 0),
          ),
        );
      }
    }
  } else {
    assert.equal(env.UPLOAD_RESULT, "failure");
    for (let observation = 0; observation < 3; observation++) {
      const values = [];
      for (let page = 1; ; page++) {
        const inventory = await read(
          `/actions/runs/${record.run}/artifacts?per_page=100&page=${page}`,
        );
        assert.ok(
          Number.isSafeInteger(inventory.total_count) &&
            inventory.total_count <= 10000,
        );
        values.push(...inventory.artifacts);
        if (values.length >= inventory.total_count) {
          assert.equal(values.length, inventory.total_count);
          break;
        }
        assert.equal(
          inventory.artifacts.length,
          100,
          "Truncated artifact inventory",
        );
      }
      const matching = values.filter((value) => value.name === name);
      assert.ok(matching.length <= 1, "Conflicting original writer artifacts");
      if (matching.length) {
        found = matching[0];
        break;
      }
      if (observation < 2) await sleep(1000 * 2 ** observation);
    }
  }
  if (found) {
    assert.equal(found.name, name);
    assert.equal(found.digest, record.digest);
    assert.equal(found.size_in_bytes, record.size);
    assert.equal(found.expired, false);
    assert.equal(found.workflow_run.id, record.run);
    assert.equal(found.workflow_run.repository_id, record.repositoryId);
    assert.equal(found.workflow_run.head_sha, record.controller);
    if (record.custody) {
      const expiry = Date.parse(found.expires_at);
      if (!(
        expiry >= record.custody.requiredUntil &&
        expiry <= record.custody.expiresAt
      )) {
        return retainFullWriter(record, attempt, transport, env);
      }
    }
    publish(
      {
        "artifact-id": found.id,
        "artifact-digest": found.digest,
        "artifact-name": name,
        complete: "true",
      },
      env,
    );
    if (env.GITHUB_ACTIONS === "true")
      console.log(
        JSON.stringify({
          phase: writerArtifactEvent,
          schemaVersion: 1,
          repositoryId: record.repositoryId,
          headRepositoryId: found.workflow_run.head_repository_id,
          workflow: env.GITHUB_WORKFLOW_REF,
          controller: record.controller,
          run: record.run,
          attempt: Number(env.GITHUB_RUN_ATTEMPT),
          job: env.GITHUB_JOB,
          step: attempt,
          id: found.id,
          name,
          digest: record.digest,
          size: record.size,
        }),
      );
    return found;
  }
  // Leave the final transfer slot independent of any unexpectedly shorter-lived predecessor.
  if (record.custody && attempt === 2)
    return retainFullWriter(record, attempt, transport, env);
  assert.ok(
    attempt < 3,
    "Writer evidence upload unconfirmed; reconcile native artifacts before another release operation",
  );
  const next = join(
    dirname(record.path),
    record.name + `-recovery-${attempt + 1}`,
  );
  copyFileSync(record.path, next);
  publish({ "next-path": next, complete: "false" }, env);
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "prepare")
    prepareWriterEvidence(process.argv[3], process.argv[4]);
  else {
    assert.equal(process.argv[2], "reconcile");
    await reconcileWriterEvidence(process.argv[3], Number(process.argv[4]));
  }
}
