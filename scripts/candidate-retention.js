// SPDX-License-Identifier: AGPL-3.0-only
/** Keep one qualified main candidate; cleanup never runs in PR or release admission. */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { collectInventory } from "./artifact-storage.js";
import { readFileSync } from "node:fs";
import { readRawProof } from "./artifact-upload-binding.js";
import { gitSnapshot } from "./ci-command.js";
import {
  acceptance,
  newestMatchingCandidate,
  repository,
  originalAttemptReader,
  selectProof,
  verifyProof,
} from "./ci-proof.js";
import { createQualificationReader } from "./github-evidence.js";
import { mergeQualificationContext } from "./release-reuse.js";
import { native } from "./qualification-process.js";
import { budgets } from "./qualification-budgets.js";
import { ubuntuRunner, windowsRunner } from "./runner-policy.js";

const mainWorkflow = ".github/workflows/main-qualification.yml";
const gateName = "Main / qualification";
const hostJobs = [ubuntuRunner(), windowsRunner()].map((os) => "Observe " + os);
const blocksCleanup = (run, currentRun) =>
  run.id !== currentRun &&
  /\/(?:main-qualification|release-qualification|stage-release|release-registry|github-release|promote-release|verify-release-completion|verify-archive-completion|restore-rehearsal)\.yml$/u.test(
    run.path ?? "",
  ) &&
  (run.status !== "completed" || run.conclusion !== "success");

function completedMain(run, ctx) {
  return (
    run.path === mainWorkflow &&
    run.status === "completed" &&
    run.head_branch === "main" &&
    /^[a-f0-9]{40}$/u.test(run.head_sha) &&
    [run.id, run.run_attempt, run.workflow_id].every(
      (id) => Number.isSafeInteger(id) && id > 0,
    ) &&
    [run.repository, run.head_repository].every(
      (repo) => repo?.id === ctx.repositoryId && repo.full_name === repository,
    ) &&
    Date.parse(run.created_at) <= Date.parse(run.updated_at)
  );
}

/** Reopen the exact completed attempt. A run conclusion alone cannot tell
 * an expected refusal from infrastructure failure or a diagnostic dispatch. */
async function confirmsMainGate(run, read) {
  const { jobs, byName, head } = await read(
    `/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
  );
  const push = run.event === "push";
  const gate = byName.get(gateName);
  if (
    head !== run.head_sha ||
    gate?.conclusion !== run.conclusion ||
    !Array.isArray(gate.steps)
  )
    return false;
  const stepName = push
    ? "Qualify main (FULL_REQUIRED)"
    : "Qualify main (dispatch)";
  const matches = gate.steps.filter((step) => step.name === stepName);
  if (matches.length !== 1 || matches[0].conclusion !== run.conclusion)
    return false;
  const required = push
    ? [...hostJobs, "Main / reuse decision"]
    : ["Explicit FULL / " + acceptance];
  if (!required.every((name) => byName.get(name)?.conclusion === "success"))
    return false;
  for (const job of jobs) {
    if (job.status !== "completed") return false;
    if (job !== gate && !["success", "skipped"].includes(job.conclusion))
      return false;
    if (
      job.name.startsWith("Explicit installed-only") &&
      job.conclusion !== "skipped"
    )
      return false;
    for (const step of job.steps ?? [])
      if (
        step.status !== "completed" ||
        (step !== matches[0] &&
          !["success", "skipped"].includes(step.conclusion))
      )
        return false;
  }
  return true;
}

/** Recalculate from each live run inventory. Only immutable completed job
 * observations are shared via originalAttemptReader. Never relabel a failure
 * as successful or drop it from open-PR protection. */
async function cleanupRuns(runs, ctx, read) {
  const blocked = runs.filter((run) => blocksCleanup(run, ctx.runId));
  if (
    !blocked.length ||
    new Set(runs.map((run) => run.id)).size !== runs.length ||
    blocked.some(
      (run) =>
        run.event !== "push" ||
        run.conclusion !== "failure" ||
        !completedMain(run, ctx),
    )
  )
    return runs;
  const groups = new Map();
  for (const run of blocked) {
    const key = run.workflow_id + "/" + run.head_sha;
    const group = groups.get(key) ?? { end: 0, dispatches: [] };
    group.end = Math.max(group.end, Date.parse(run.updated_at));
    groups.set(key, group);
  }
  for (const run of runs) {
    const group = groups.get(run.workflow_id + "/" + run.head_sha);
    if (
      group &&
      run.id !== ctx.runId &&
      run.event === "workflow_dispatch" &&
      run.conclusion === "success" &&
      completedMain(run, ctx) &&
      Date.parse(run.created_at) > group.end
    )
      group.dispatches.push(run);
  }
  // Avoid provider lookups until every blocked SHA has a plausible later
  // dispatch. Multiple pushes of one SHA can share a single later full run.
  if ([...groups.values()].some((group) => !group.dispatches.length))
    return runs;
  for (const push of blocked)
    if (!(await confirmsMainGate(push, read))) return runs;
  for (const { dispatches } of groups.values()) {
    let confirmed = false;
    for (const run of dispatches)
      if (await confirmsMainGate(run, read)) {
        confirmed = true;
        break;
      }
    if (!confirmed) return runs;
  }
  const resolved = new Set(blocked);
  return runs.filter((run) => !resolved.has(run));
}

/** Only complete originals belonging to the authenticated CI run may replace
 * an established candidate. A matching name and digest cannot prove ownership. */
export function candidateArtifacts(receipt, inventory, proofArtifact, run) {
  assert.equal(
    receipt.schemaVersion,
    5,
    "Latest candidate lacks release-capable proof",
  );
  const ids = new Map(inventory.map((a) => [a.id, a]));
  assert.equal(ids.size, inventory.length);
  const selected = [
    proofArtifact,
    receipt.lanes[0].transport,
    ...receipt.uploadBindings.lanes.map(({ consumer }) => ({
      id: consumer.artifactId,
      name: consumer.name,
      size_in_bytes: consumer.size,
      digest: consumer.artifactDigest,
    })),
  ];
  for (const artifact of selected) {
    const current = ids.get(artifact.id);
    assert.equal(current?.expired, false);
    const owner = current.workflow_run;
    if (artifact === receipt.lanes[0].transport)
      assert.deepEqual(
        owner,
        artifact.workflow_run,
        "Replacement artifact ownership differs from the frozen producer",
      );
    assert.deepEqual(
      [
        owner?.id,
        owner?.head_sha,
        owner?.repository_id,
        owner?.head_repository_id,
      ],
      [run.id, run.head_sha, run.repository.id, run.head_repository.id],
      "Replacement artifact ownership changed",
    );
    for (const key of ["name", "size_in_bytes", "digest"])
      assert.equal(current[key], artifact[key]);
  }
  return new Set(selected.map(({ id }) => id));
}

/** Call only after candidateArtifacts has established complete membership. */
function earliestExpiry(inventory, selectedIds) {
  let cutoff = Infinity;
  for (const item of inventory)
    if (selectedIds.has(item.id))
      cutoff = Math.min(cutoff, Date.parse(item.expires_at));
  assert.ok(Number.isFinite(cutoff), "Invalid replacement evidence expiry");
  return cutoff;
}

/** Unknown ownership/use retains bytes; only unused ordinary CI candidates qualify. */
export function selectSupersededArtifacts({
  artifacts,
  selectedIds,
  selectedRun,
  runs,
  currentRun,
  protectedIds = [],
  repositoryId,
  referencesComplete = false,
}) {
  if (
    !referencesComplete ||
    !Number.isSafeInteger(repositoryId) ||
    repositoryId <= 0
  )
    return [];
  if (runs.some((run) => blocksCleanup(run, currentRun))) return [];
  const protectedSet = new Set([...selectedIds, ...protectedIds]);
  const byId = new Map(runs.map((run) => [run.id, run]));
  return artifacts.filter((artifact) => {
    const run = byId.get(artifact.workflow_run?.id);
    return (
      artifact.expired === false &&
      !protectedSet.has(artifact.id) &&
      run?.id < selectedRun &&
      [run.repository, run.head_repository].every(
        (repo) => repo?.id === repositoryId && repo.full_name === repository,
      ) &&
      artifact.workflow_run.repository_id === repositoryId &&
      artifact.workflow_run.head_repository_id === repositoryId &&
      /^[a-f0-9]{40}$/u.test(run.head_sha) &&
      run.head_sha === artifact.workflow_run.head_sha &&
      /^sha256:[a-f0-9]{64}$/u.test(artifact.digest) &&
      Number.isSafeInteger(artifact.size_in_bytes) &&
      artifact.size_in_bytes > 0 &&
      run.path === ".github/workflows/ci.yml" &&
      run.event === "pull_request" &&
      run.status === "completed" &&
      /^(?:(?:qualified-producer-\d+|consumer-[a-z0-9.-]+-\d+\.\d+\.\d+-\d+)(?:-recovery-[23])?|ci-proof-\d+-\d+(?:-recovery-[23])?\.json)$/u.test(
        artifact.name,
      )
    );
  });
}

/** Use bounded native inventories; an incomplete or changing observation prevents deletion. */
export async function retainLatestCandidate({
  environment = process.env,
  read,
  remove,
  snapshot = gitSnapshot(),
  now = Date.now,
}) {
  read = originalAttemptReader(read);
  const ctx = mergeQualificationContext(
    { ...environment, GITHUB_EVENT_NAME: "workflow_dispatch" },
    snapshot,
  );
  assert.equal((await read("/git/ref/heads/main")).object.sha, ctx.sha);
  const selection = await selectProof({ ctx, read, now: now() });
  const receipt = await readRawProof(selection.artifact, read);
  const hosts = receipt.matrix.os.map((lane) => ({
    ...receipt.lanes.find((item) => item.lane.os === lane).host,
    lane,
  }));
  await verifyProof({
    ctx,
    read,
    receipt,
    selection,
    matrix: receipt.matrix,
    hosts,
    now: now(),
  });
  const collect = (base, key) => collectInventory(read, base, key);
  const artifacts = await collect("/actions/artifacts", "artifacts");
  const openPulls = async () => {
    const pulls = [];
    const numbers = new Set();
    for (let page = 1; page <= 10; page++) {
      const items = await read(`/pulls?state=open&per_page=100&page=${page}`);
      assert.ok(Array.isArray(items) && items.length <= 100);
      for (const item of items) {
        assert.ok(
          Number.isSafeInteger(item.number) &&
            item.number > 0 &&
            !numbers.has(item.number),
          "Invalid or duplicate open PR",
        );
        assert.match(item.head.sha, /^[a-f0-9]{40}$/u);
        numbers.add(item.number);
      }
      pulls.push(...items);
      if (items.length < 100) return pulls;
    }
    throw new Error(
      "Open PR inventory exceeds collection bound; no cleanup authorized",
    );
  };
  const protectPulls = (pulls, observedRuns, candidates) => {
    const heads = new Set(pulls.map((pull) => pull.head.sha));
    const active = new Set(
      observedRuns
        .filter((run) => heads.has(run.head_sha))
        .map((run) => run.id),
    );
    return candidates
      .filter((artifact) => active.has(artifact.workflow_run?.id))
      .map(({ id }) => id);
  };
  const selectedIds = candidateArtifacts(
    receipt,
    artifacts,
    selection.artifact,
    selection.run,
  );
  const runs = await collect("/actions/runs", "workflow_runs");
  const protectedIds = protectPulls(await openPulls(), runs, artifacts);
  const selected = selectSupersededArtifacts({
    artifacts,
    repositoryId: ctx.repositoryId,
    selectedIds,
    selectedRun: selection.run.id,
    runs: await cleanupRuns(runs, ctx, read),
    currentRun: Number(environment.GITHUB_RUN_ID),
    referencesComplete: true,
    protectedIds,
  });
  const expires = earliestExpiry(artifacts, selectedIds);
  assert.ok(expires > now(), "Replacement evidence expired before cleanup");
  const result = {
    selectedRun: selection.run.id,
    retainedArtifactIds: [...selectedIds],
    effectiveArtifactExpiry: new Date(expires).toISOString(),
    deleteArtifactIds: selected.map(({ id }) => id),
    state: selected.length
      ? "superseded-unused-candidates"
      : "retained-no-safe-cleanup",
  };
  console.log(JSON.stringify(result));
  for (const artifact of selected) {
    // Reobserve mutable state immediately before each one-shot effect. Do not
    // retry an unknown deletion or broaden cleanup to writer/native evidence.
    assert.equal((await read("/git/ref/heads/main")).object.sha, ctx.sha);
    const replacement = await collect(
      `/actions/runs/${selection.run.id}/artifacts`,
      "artifacts",
    );
    assert.deepEqual(
      candidateArtifacts(
        receipt,
        replacement,
        selection.artifact,
        selection.run,
      ),
      selectedIds,
    );
    const cutoff = earliestExpiry(replacement, selectedIds);
    result.effectiveArtifactExpiry = new Date(cutoff).toISOString();
    assert.ok(cutoff > now(), "Replacement evidence expired during cleanup");
    // Prior consumers can be rerun and new ones can be queued. Share this
    // one live run inventory across all safeguards for the current target.
    const freshRuns = await collect("/actions/runs", "workflow_runs");
    const latest = newestMatchingCandidate(ctx, selection.pr, freshRuns);
    assert.equal(latest?.id, selection.run.id, "Replacement CI run changed");
    assert.equal(latest.run_attempt, selection.run.run_attempt);
    assert.equal(latest.status, "completed");
    assert.equal(latest.conclusion, "success");
    const stillSafe = selectSupersededArtifacts({
      artifacts: [artifact],
      repositoryId: ctx.repositoryId,
      selectedIds,
      selectedRun: selection.run.id,
      runs: await cleanupRuns(freshRuns, ctx, read),
      currentRun: Number(environment.GITHUB_RUN_ID),
      referencesComplete: true,
      protectedIds: protectPulls(await openPulls(), freshRuns, [artifact]),
    });
    assert.equal(stillSafe.length, 1, "Consumer state changed during cleanup");
    const observed = await read(`/actions/artifacts/${artifact.id}`);
    assert.ok(observed, "Target disappeared during cleanup");
    assert.equal(observed.expired, false);
    for (const key of ["id", "name", "digest", "size_in_bytes", "workflow_run"])
      assert.deepEqual(observed[key], artifact[key]);
    if (remove) {
      assert.equal((await read("/git/ref/heads/main")).object.sha, ctx.sha);
      assert.ok(cutoff > now(), "Replacement evidence expired during cleanup");
      console.log(
        JSON.stringify({
          state: "attempting-candidate-deletion",
          artifactId: artifact.id,
        }),
      );
      await remove(artifact.id);
      console.log(
        JSON.stringify({
          state: "candidate-deletion-acknowledged",
          artifactId: artifact.id,
        }),
      );
    }
  }
  if (selected.length)
    console.log(
      JSON.stringify({
        state: remove ? "cleanup-complete" : "selection-revalidated",
        selectedRun: result.selectedRun,
        effectiveArtifactExpiry: result.effectiveArtifactExpiry,
      }),
    );
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(process.env.GITHUB_REPOSITORY, repository);
  assert.equal(process.env.GITHUB_REF, "refs/heads/main");
  assert.equal(
    process.env.GITHUB_WORKFLOW_REF,
    `${repository}/.github/workflows/candidate-retention.yml@refs/heads/main`,
  );
  const read = createQualificationReader(process.env.GH_TOKEN, {
    revalidateInventories: true,
  });
  if (process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    assert.equal(process.env.GITHUB_ACTOR?.toLowerCase(), "maksymshostak");
  } else {
    assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_run");
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH));
    assert.ok(Number.isSafeInteger(event.workflow_run?.id));
    const run = await read(`/actions/runs/${event.workflow_run.id}`);
    assert.equal(run.path, ".github/workflows/main-qualification.yml");
    assert.equal(run.repository.full_name, repository);
    assert.equal(run.repository.id, Number(process.env.GITHUB_REPOSITORY_ID));
    assert.equal(run.head_repository.id, run.repository.id);
    assert.equal(run.event, "push");
    assert.equal(run.head_branch, "main");
    assert.equal(run.head_sha, process.env.GITHUB_SHA);
    assert.equal(run.status, "completed");
    assert.equal(run.conclusion, "success");
  }
  assert.ok([undefined, "--apply"].includes(process.argv[2]));
  await retainLatestCandidate({
    read,
    remove:
      process.argv[2] === "--apply"
        ? (id) =>
            native(
              "gh",
              [
                "api",
                "--method",
                "DELETE",
                `repos/${repository}/actions/artifacts/${id}`,
              ],
              { phase: "superseded-candidate-deletion", timeout: budgets.read },
            )
        : undefined,
  });
}
