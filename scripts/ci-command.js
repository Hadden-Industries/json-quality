// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  originalAttemptReader,
  registeredProducer,
} from "./github-job-execution.js";
import { createQualificationReader } from "./github-evidence.js";
import {
  createReceipt,
  requireCurrentCandidate,
  selectProof,
  verifyProof,
  repository,
  workflow,
  matrixLanes,
  requireResults,
} from "./ci-proof.js";
import { resolveQualificationMatrix, nodeSupport } from "./node-matrix.js";
import { hostIdentity } from "./ci-host.js";
import { ciProofBytes } from "./ci-receipt.js";
import { budgets } from "./qualification-process.js";
import {
  acknowledgedArtifactReader,
  readRawProof,
} from "./artifact-upload-binding.js";
import {
  hashPerformanceManifests,
  legacyPerformancePaths,
  performancePaths,
  hashPerformanceInput,
} from "./performance-contract.js";
import {
  parsePolicyInputInventory,
  policyInputInventoryPath,
} from "../src/policy-inputs.js";
import {
  absencePolicyInputsSha256,
  installedReportVersions,
  policyControlPaths,
} from "./consumer-layouts.js";

import { readConsumerProof } from "./consumer-proof.js";
import { regularBytes, save, sha256 } from "./release-records.js";
import { verifyNativeOriginPair } from "./release-distribution.js";

// Read the committed benchmark inputs in one batch, independent of the
// measured worktree. Only Git object IDs are sent to the line-based reader.
function performanceSnapshot(directory, inventory, nativeManifestSha256) {
  const entries = inventory
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const match = /^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/su.exec(entry);
      assert.ok(match, "Unexpected committed benchmark input");
      return { oid: match[1], path: match[2] };
    });
  assert.ok(entries.length, "Empty committed benchmark inventory");
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const objects = execFileSync("git", ["cat-file", "--batch"], {
    cwd: directory,
    windowsHide: true,
    timeout: budgets.read,
    maxBuffer: 8 * 1024 * 1024,
    input: entries.map(({ oid }) => oid + "\n").join(""),
  });
  const hash = createHash("sha256");
  let offset = 0;
  for (const { oid, path } of entries) {
    const end = objects.indexOf(10, offset);
    assert.ok(end > offset, "Missing committed benchmark input");
    const [id, type, length] = objects
      .toString("ascii", offset, end)
      .split(" ");
    assert.equal(id, oid);
    assert.equal(type, "blob");
    offset = end + 1 + Number(length);
    assert.equal(objects[offset], 10, "Incomplete committed benchmark input");
    hashPerformanceInput(hash, path, objects.subarray(end + 1, offset));
    offset++;
  }
  assert.equal(offset, objects.length);
  if (nativeManifestSha256)
    hashPerformanceManifests(hash, nativeManifestSha256);
  return hash.digest("hex");
}

export function gitSnapshot(directory = process.cwd()) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: directory,
      encoding: "utf8",
      windowsHide: true,
      timeout: budgets.read,
      maxBuffer: 2 * 1024 * 1024,
    }).trim();
  const commit = git("rev-parse", "HEAD");
  const blob = (path) =>
    execFileSync("git", ["cat-file", "blob", commit + ":" + path], {
      cwd: directory,
      windowsHide: true,
      timeout: budgets.read,
      maxBuffer: 2 * 1024 * 1024,
    });
  const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const nativeManifestSha256 = {};
  const nativeSourceInputsSha256 = {};
  const nativeRuntimeVersions = {};
  const legacy = Boolean(git("ls-tree", commit, "--", "native/prebuilt"));
  const origins = legacy
    ? null
    : JSON.parse(blob("native/production-origins.json"));
  if (!legacy) {
    assert.equal(origins.schemaVersion, 2);
    assert.equal(origins.repository, repository);
    verifyNativeOriginPair(origins.platforms);
  }
  const dependencies = legacy
    ? null
    : JSON.parse(blob("native/dependencies.json"));
  for (const platform of ["win32-x64", "linux-x64"]) {
    let components = dependencies;
    if (legacy) {
      const bytes = blob(`native/prebuilt/${platform}/component.json`);
      const manifest = JSON.parse(bytes);
      assert.equal(manifest.platform, platform);
      assert.match(manifest.sourceInputsSha256, /^[a-f0-9]{64}$/u);
      nativeManifestSha256[platform] = digest(bytes);
      nativeSourceInputsSha256[platform] = manifest.sourceInputsSha256;
      components = {
        ...manifest.components,
        nodeApiVersion: manifest.nodeApiVersion,
      };
    } else {
      const origin = origins.platforms[platform];
      nativeManifestSha256[platform] = origin.files["component.json"];
      nativeSourceInputsSha256[platform] = origin.sourceInputsSha256;
    }
    nativeRuntimeVersions[platform] = {
      nodeApiVersion: components.nodeApiVersion,
      components: {
        icu: components.icuVersion,
        unicode: components.unicodeVersion,
        sqlite: components.sqliteVersion,
      },
    };
  }
  const headers = git("cat-file", "commit", commit)
    .split("\n\n")[0]
    .split("\n");
  const defaultPolicyPath = "assets/default-json-quality-policy.json";
  const [, cohortPath] = policyControlPaths;
  const defaultPolicySha256 = digest(blob(defaultPolicyPath));
  const cohortBytes = blob(cohortPath);
  const inventoryBytes = blob(policyInputInventoryPath);
  const inventory = parsePolicyInputInventory(inventoryBytes);
  const { cohortVersion } = installedReportVersions(cohortBytes);
  const policyControlsSha256 = {
    [policyInputInventoryPath]: digest(inventoryBytes),
    [cohortPath]: digest(cohortBytes),
  };
  const policyDigests = new Map([
    [defaultPolicyPath, defaultPolicySha256],
    [cohortPath, policyControlsSha256[cohortPath]],
  ]);
  const policyInputsSha256 = absencePolicyInputsSha256({
    inventory,
    cohortVersion,
    dependencies: inventory.dependencies.length
      ? JSON.parse(blob("package.json")).dependencies
      : undefined,
    memberDigest: (path) => policyDigests.get(path) ?? digest(blob(path)),
  });
  return {
    commit,
    tree: git("rev-parse", commit + "^{tree}"),
    parents: headers
      .filter((line) => line.startsWith("parent "))
      .map((line) => line.slice(7)),
    workflow: git("rev-parse", commit + ":" + workflow),
    defaultPolicySha256,
    policyInputsSha256,
    policyControlsSha256,
    cliEntrySha256: digest(blob("src/cli.js")),
    performanceSourceSha256: performanceSnapshot(
      directory,
      git(
        "ls-tree",
        "-r",
        "-z",
        commit,
        "--",
        ...(legacy ? legacyPerformancePaths : performancePaths),
      ),
      legacy ? null : nativeManifestSha256,
    ),
    gitQualificationEntrySha256: digest(blob("src/qualification-cli.js")),
    nativeManifestSha256,
    nativeSourceInputsSha256,
    nativeRuntimeVersions,
  };
}
function context() {
  return {
    repository: process.env.GITHUB_REPOSITORY,
    repositoryId: Number(process.env.GITHUB_REPOSITORY_ID),
    runId: Number(process.env.GITHUB_RUN_ID),
    runAttempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    sha: process.env.GITHUB_SHA,
    eventName: process.env.GITHUB_EVENT_NAME,
    event: JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH)),
    snapshot: gitSnapshot(),
  };
}

export { ciProofBytes };

export function publishCiResult(values, summary, environment = process.env) {
  const entries = Object.entries(values).map(([key, value]) => {
    assert.match(key, /^[A-Za-z_][A-Za-z0-9_-]*$/u);
    assert.ok(!/[\r\n]/u.test(String(value)));
    return `${key}=${value}\n`;
  });
  if (environment.GITHUB_OUTPUT)
    appendFileSync(environment.GITHUB_OUTPUT, entries.join(""));
  console.log(JSON.stringify({ ...values, summary }));
  if (environment.GITHUB_STEP_SUMMARY)
    appendFileSync(environment.GITHUB_STEP_SUMMARY, summary + "\n");
}
function reader() {
  return createQualificationReader(
    process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
  );
}

export async function observeQualification({
  ctx,
  read,
  resolveMatrix = resolveQualificationMatrix,
  environment = process.env,
  now = Date.now,
  sleep,
}) {
  let result, summary;
  const deadline = now() + budgets.collection;
  try {
    read = originalAttemptReader(read);
    const selection = await selectProof({ ctx, read, now: now() });
    const receipt = await readRawProof(selection.artifact, read);
    const matrix = await resolveMatrix();
    matrixLanes(matrix);
    const run = await read(`/actions/runs/${ctx.runId}`);
    assert.equal(run.id, ctx.runId);
    assert.equal(run.event, "push");
    assert.equal(run.path, ".github/workflows/main-qualification.yml");
    assert.equal(run.run_attempt, ctx.runAttempt);
    assert.equal(run.repository.id, ctx.repositoryId);
    assert.equal(run.head_repository.id, ctx.repositoryId);
    assert.equal(run.head_sha, ctx.sha);
    const acknowledge = acknowledgedArtifactReader(read, run, { now });
    const hosts = [];
    const suffix = `-${ctx.runId}-${ctx.runAttempt}.json`;
    for (const os of matrix.os) {
      const job = await registeredProducer(run, "Observe " + os, read, {
        now,
        deadline,
        sleep,
      });
      const artifact = await acknowledge({
        execution: { job, runAttempt: ctx.runAttempt },
        role: "ci-host-" + os,
        workflow: run.path,
        name: `ci-host-${os}${suffix}`,
      });
      const host = await readRawProof(artifact, read);
      assert.equal(artifact.name, `ci-host-${host.lane}${suffix}`);
      assert.equal(host.schemaVersion, 1);
      assert.equal(host.runId, ctx.runId);
      assert.equal(host.runAttempt, ctx.runAttempt);
      assert.equal(host.repositoryId, ctx.repositoryId);
      assert.equal(host.commit, ctx.sha);
      hosts.push(host);
    }
    result = await verifyProof({
      ctx,
      matrix,
      hosts,
      selection,
      receipt,
      read,
      now: now(),
    });
    summary =
      "REUSED: the qualified PR tree, JSON/policy/schema/native/generated inputs, runtime matrix and supported platform contracts match this merge; original runner images remain recorded.";
  } catch (error) {
    const reason = String(error.message)
      .split("\n")[0]
      .replace(/[^a-zA-Z0-9 .,():_-]/gu, "")
      .slice(0, 180);
    result = { mode: "FULL_REQUIRED" };
    summary = `FULL_REQUIRED: ${reason}. Run \`gh workflow run main-qualification.yml --ref main -f verification_profile=full\`. An installed-only run cannot satisfy FULL_REQUIRED. No full suite was launched.`;
  }
  // Publication errors fail the job; they cannot invalidate verified evidence
  // or turn a partially published success into a qualification miss.
  publishCiResult(result, summary, environment);
  return result;
}
async function main(mode) {
  const ctx = context();
  assert.equal(ctx.repository, repository);
  const directory = join(process.env.RUNNER_TEMP, "ci-evidence");
  mkdirSync(directory, { recursive: true });
  if (mode === "lane") {
    const lane = { os: process.env.CI_OS, node: process.versions.node };
    const output = process.env.JSON_QUALITY_LAYOUT_OUTPUT;
    const platform = lane.os.startsWith("windows") ? "win32-x64" : "linux-x64";
    const { consumers, consumerProof, performance } = readConsumerProof(
      output,
      {
        source: ctx.sha,
        ...lane,
        npm: nodeSupport.consumerNpm,
        defaultPolicySha256: ctx.snapshot.defaultPolicySha256,
        policyInputsSha256: ctx.snapshot.policyInputsSha256,
        policyControlsSha256: ctx.snapshot.policyControlsSha256,
        sourceInputsSha256: ctx.snapshot.nativeSourceInputsSha256[platform],
        nativeRuntimeVersions: ctx.snapshot.nativeRuntimeVersions[platform],
        performanceSourceSha256: ctx.snapshot.performanceSourceSha256,
        gitQualificationEntrySha256: ctx.snapshot.gitQualificationEntrySha256,
      },
    );
    const manifestSha256 = sha256(
      regularBytes(
        join(
          process.env.JSON_QUALITY_ARCHIVE_DIRECTORY,
          "release-manifest.json",
        ),
      ),
    );
    if (process.env.CI_FRESH === "true") {
      assert.equal(ctx.eventName, "workflow_dispatch");
      save(join(output, "fresh-lane.json"), {
        schemaVersion: 1,
        run: ctx.runId,
        attempt: ctx.runAttempt,
        source: ctx.sha,
        lane,
        manifestSha256,
        consumers,
        consumerProof,
      });
      publishCiResult(
        {},
        "Fresh installed layouts and both measurements verified. No PR proof emitted.",
      );
      return;
    }
    const transport = await reader()(
      `/actions/artifacts/${Number(process.env.CI_ARCHIVE_ID)}`,
    );
    assert.equal(transport.expired, false);
    assert.equal(transport.workflow_run.id, ctx.runId);
    const record = {
      schemaVersion: process.env.CI_RELEASE_EVIDENCE === "true" ? 5 : 4,
      status: "passed",
      repositoryId: ctx.repositoryId,
      runId: ctx.runId,
      runAttempt: ctx.runAttempt,
      snapshot: ctx.snapshot,
      lane,
      host: {
        ...hostIdentity(),
        node: process.versions.node,
        npm: consumers.root.npm,
      },
      consumers,
      consumerProof,
      ...(process.env.CI_RELEASE_EVIDENCE === "true"
        ? { releaseEvidence: { manifestSha256 } }
        : {}),
      transport: Object.fromEntries(
        ["id", "name", "digest", "size_in_bytes", "workflow_run"].map((key) => [
          key,
          transport[key],
        ]),
      ),
      performance,
    };
    const path = join(
      directory,
      `ci-lane-${record.lane.os}-${record.lane.node}-${ctx.runId}-${ctx.runAttempt}.json`,
    );
    writeFileSync(path, ciProofBytes(record), { flag: "wx" });
    publishCiResult(
      { path },
      "Packed consumer receipt recorded after all lane assertions.",
    );
    return;
  }
  const read = reader();
  if (mode === "record") {
    if (ctx.eventName === "workflow_dispatch") {
      assert.equal(process.env.GITHUB_REF, "refs/heads/main");
      requireResults(JSON.parse(process.env.NEEDS_JSON));
      publishCiResult(
        { mode: "FULL" },
        "FULL: explicit main qualification and all mandatory predecessor graphs succeeded. This record cannot seed PR-result reuse.",
      );
      return;
    }
    const matrix = JSON.parse(process.env.CI_MATRIX);
    const receipt = await createReceipt({
      ctx,
      matrix,
      needs: JSON.parse(process.env.NEEDS_JSON),
      read,
    });
    if (receipt.schemaVersion === 5) {
      const { captureCiAssurance } = await import("./release-security.js");
      receipt.assurance = captureCiAssurance(receipt, nodeSupport);
    }
    await requireCurrentCandidate({ ctx, read });
    if (ctx.event.pull_request.head.repo.id !== ctx.repositoryId) {
      publishCiResult(
        { mode: "FULL", reuse: "INELIGIBLE_FORK" },
        "FULL: approved fork PR qualification and its complete native inventory succeeded. Same-repository main reuse is ineligible; no unused reuse artifact was uploaded.",
      );
      return;
    }
    const path = join(
      directory,
      `ci-proof-${ctx.runId}-${ctx.runAttempt}.json`,
    );
    writeFileSync(path, ciProofBytes(receipt), { flag: "wx" });
    publishCiResult(
      { path, mode: "FULL" },
      "FULL: every mandatory predecessor, frozen runtime lane and original producing attempt was admitted.",
    );
    return;
  }
  if (mode === "observe") {
    await observeQualification({ ctx, read });
    return;
  }
  throw new Error("Expected lane, record or observe");
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  await main(process.argv[2]);
