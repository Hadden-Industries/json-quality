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
import { createRepositoryReader } from "./github-evidence.js";
import {
  createReceipt,
  selectProof,
  verifyProof,
  repository,
  workflow,
  matrixLanes,
  requireResults,
} from "./ci-proof.js";
import { resolveQualificationMatrix, nodeSupport } from "./node-matrix.js";
import { hostIdentity } from "./ci-host.js";
import { budgets } from "./qualification-process.js";
import { artifactLimits } from "./artifact-policy.js";
import {
  parsePolicyInputInventory,
  policyInputInventoryPath,
} from "../src/policy-inputs.js";
import {
  absencePolicyInputsSha256,
  compactConsumers,
  installedReportVersions,
  policyControlPaths,
  requiredLayouts,
} from "./consumer-layouts.js";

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
  for (const platform of ["win32-x64", "linux-x64"]) {
    const bytes = blob(`native/prebuilt/${platform}/component.json`);
    const manifest = JSON.parse(bytes);
    assert.equal(manifest.platform, platform);
    assert.match(manifest.sourceInputsSha256, /^[a-f0-9]{64}$/u);
    nativeManifestSha256[platform] = digest(bytes);
    nativeSourceInputsSha256[platform] = manifest.sourceInputsSha256;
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
    nativeManifestSha256,
    nativeSourceInputsSha256,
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
const hash = (bytes) =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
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
  const request = createRepositoryReader({
    repository,
    token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
  });
  const historical = new Map();
  return (path, options) => {
    if (!/\/attempts\/\d+\/jobs\?/u.test(path)) return request(path, options);
    if (options?.refresh) historical.delete(path);
    if (!historical.has(path)) historical.set(path, request(path, options));
    return historical.get(path);
  };
}
async function artifacts(read, runId, repositoryId) {
  const inventory = await read(`/actions/runs/${runId}/artifacts?per_page=100`);
  assert.equal(inventory.total_count, inventory.artifacts.length);
  assert.ok(inventory.total_count < 100);
  for (const value of inventory.artifacts) {
    assert.equal(value.workflow_run.id, runId);
    assert.equal(value.workflow_run.repository_id, repositoryId);
  }
  return inventory.artifacts;
}
export async function readRawProof(
  artifact,
  read,
  { originalBytes = false } = {},
) {
  assert.equal(artifact.expired, false);
  assert.match(artifact.digest, /^sha256:[a-f0-9]{64}$/u);
  assert.ok(
    artifact.size_in_bytes > 0 &&
      artifact.size_in_bytes <= artifactLimits.proofBytes,
  );
  const bytes = await read(`/actions/artifacts/${artifact.id}/zip`, {
    raw: true,
    maximumBytes: artifactLimits.proofBytes,
  });
  assert.equal(bytes.length, artifact.size_in_bytes);
  assert.equal(hash(bytes), artifact.digest, "Artifact digest mismatch");
  const receipt = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes),
  );
  return originalBytes ? { receipt, bytes } : receipt;
}
function newestRecords(records, key) {
  const groups = new Map();
  for (const value of records) {
    const name = key(value);
    const prior = groups.get(name);
    if (!prior || value.runAttempt > prior.runAttempt) groups.set(name, value);
    else if (value.runAttempt === prior.runAttempt)
      assert.deepEqual(value, prior, "Conflicting compact receipts");
  }
  return [...groups.values()];
}
export async function observeQualification({
  ctx,
  read,
  resolveMatrix = resolveQualificationMatrix,
  environment = process.env,
  now = Date.now,
}) {
  let result, summary;
  try {
    const selection = await selectProof({ ctx, read, now: now() });
    const receipt = await readRawProof(selection.artifact, read);
    const matrix = await resolveMatrix();
    matrixLanes(matrix);
    const inventory = await artifacts(read, ctx.runId, ctx.repositoryId);
    const hosts = [];
    const suffix = `-${ctx.runId}-${ctx.runAttempt}.json`;
    for (const artifact of inventory.filter(
      ({ name }) => name.startsWith("ci-host-") && name.endsWith(suffix),
    )) {
      const host = await readRawProof(artifact, read);
      assert.equal(artifact.name, `ci-host-${host.lane}${suffix}`);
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
    const consumers = compactConsumers(
      requiredLayouts.map((layout) =>
        JSON.parse(
          readFileSync(
            join(
              process.env.JSON_QUALITY_LAYOUT_OUTPUT,
              `${layout}-result.json`,
            ),
          ),
        ),
      ),
      {
        source: ctx.sha,
        node: process.versions.node,
        npm: nodeSupport.consumerNpm,
        os: process.env.CI_OS,
        defaultPolicySha256: ctx.snapshot.defaultPolicySha256,
        policyInputsSha256: ctx.snapshot.policyInputsSha256,
        policyControlsSha256: ctx.snapshot.policyControlsSha256,
      },
    );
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
      lane: { os: process.env.CI_OS, node: process.versions.node },
      host: {
        ...hostIdentity(),
        node: process.versions.node,
        npm: consumers.root.npm,
      },
      consumers,
      ...(process.env.CI_RELEASE_EVIDENCE === "true"
        ? {
            releaseEvidence: {
              manifestSha256: createHash("sha256")
                .update(
                  readFileSync(
                    join(
                      process.env.JSON_QUALITY_ARCHIVE_DIRECTORY,
                      "release-manifest.json",
                    ),
                  ),
                )
                .digest("hex"),
            },
          }
        : {}),
      transport: Object.fromEntries(
        ["id", "name", "digest", "size_in_bytes", "workflow_run"].map((key) => [
          key,
          transport[key],
        ]),
      ),
      performance: Object.fromEntries(
        ["check", "format"].map((name) => [
          name,
          JSON.parse(
            readFileSync(join(process.env.RUNNER_TEMP, `perf-${name}.json`)),
          ),
        ]),
      ),
    };
    const path = join(
      directory,
      `ci-lane-${record.lane.os}-${record.lane.node}-${ctx.runId}-${ctx.runAttempt}.json`,
    );
    writeFileSync(path, JSON.stringify(record) + "\n", { flag: "wx" });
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
    const inventory = await artifacts(read, ctx.runId, ctx.repositoryId);
    const records = [];
    for (const artifact of inventory.filter((value) =>
      /^ci-lane-[a-z0-9.-]+-\d+-\d+(?:-recovery-[23])?\.json$/u.test(
        value.name,
      ),
    ))
      records.push(await readRawProof(artifact, read));
    const receipt = await createReceipt({
      ctx,
      matrix,
      records: newestRecords(
        records,
        (value) => `${value.lane?.os}/${value.lane?.node}`,
      ),
      needs: JSON.parse(process.env.NEEDS_JSON),
      read,
    });
    if (receipt.schemaVersion === 5) {
      const { captureCiAssurance } = await import("./release-security.js");
      receipt.assurance = captureCiAssurance(receipt, nodeSupport);
    }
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
    writeFileSync(path, JSON.stringify(receipt) + "\n", { flag: "wx" });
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
