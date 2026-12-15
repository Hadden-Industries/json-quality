// SPDX-License-Identifier: AGPL-3.0-only
/** Read-only pilot verification, separate from the active SHA projection. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const trial = fileURLToPath(
  new URL("../tests/fixtures/action-lock/", import.meta.url),
);
const workflow = ".github/workflows/json-quality.yml";
const lock = ".github/workflows/actions.lock";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const expectedLock =
  "a00c936c978ded91993b24c70e031345d8aa08f7f7815cb66e3ddf9f4503226e";
const expectedWorkflow =
  "5ad7259975e123186984092094a453e299c98fe65852dc951066cade5776fdcc";

function trialInputs(root) {
  const lockBytes = readFileSync(resolve(root, lock));
  const workflowBytes = readFileSync(resolve(root, workflow));
  assert.equal(hash(lockBytes), expectedLock, "Generated trial lock changed");
  assert.equal(
    hash(workflowBytes),
    expectedWorkflow,
    "Generated trial workflow changed",
  );
  return { lockBytes, workflowBytes };
}

/** This graph is deliberately narrow. Any new child or repository requires a
 * newly verified trial, including children unknown to the current catalogue. */
export function compareResolvedActions(document, actions) {
  const identities = new Map([
    ["actions/checkout", 197814629],
    ["actions/setup-node", 189476904],
  ]);
  const ref = (name) => name + "@" + actions[name].tag;
  const refs = [...identities.keys()].map(ref);
  assert.equal(document.version, "v0.0.3");
  assert.deepEqual(
    document.workflows,
    { [workflow]: refs },
    "Unexpected enrolled workflow or direct dependency",
  );
  assert.deepEqual(
    Object.keys(document.dependencies).sort(),
    [...refs].sort(),
    "Unexpected dependency closure",
  );
  return [...identities].map(([repository, repoId]) => {
    const item = document.dependencies[ref(repository)];
    assert.equal(item.owner_id, 44036562, "Action owner identity changed");
    assert.equal(item.repo_id, repoId, "Action repository identity changed");
    assert.deepEqual(
      item.uses ?? [],
      [],
      "Additional transitive dependencies require review",
    );
    assert.equal(item.ref, actions[repository].tag);
    assert.equal(
      item.commit,
      "sha1-" + actions[repository].revision,
      "Resolved action commit changed",
    );
    return {
      repository,
      ownerId: item.owner_id,
      repoId: item.repo_id,
      revision: item.commit.slice(5),
    };
  });
}

/** Reconstruct the pilot against the supplied review's pins, without reading
 * the current checkout. The caller owns the independent rollback digest. */
export async function replayTrial(root, actions) {
  const { parse } = await import("yaml");
  const { projectActionVersions } =
    await import("./project-action-versions.mjs");
  const { lockBytes, workflowBytes } = trialInputs(root);
  const dependencies = compareResolvedActions(
    parse(lockBytes.toString("utf8")),
    actions,
  );
  const projected = projectActionVersions(workflowBytes.toString("utf8"), {
    file: workflow,
    actions,
    write: true,
  });
  assert.deepEqual(
    projected.used.sort(),
    dependencies.map((item) => item.repository),
  );
  assert.deepEqual(
    projectActionVersions(projected.source, { file: workflow, actions })
      .violations,
    [],
  );
  return {
    workflow,
    dependencies,
    lockSha256: hash(lockBytes),
    rollbackSha256: hash(Buffer.from(projected.source)),
    hosted: false,
  };
}

/** An explicit --compare asks whether the pilot is still equivalent to
 * today's reviewed dependencies and complete workflow, including non-pin edits. */
export async function compareTrial(
  root = trial,
  active = fileURLToPath(new URL("../", import.meta.url)),
) {
  const { readActionCatalog } = await import("./project-action-versions.mjs");
  const result = await replayTrial(root, readActionCatalog(active).actions);
  assert.equal(
    result.rollbackSha256,
    hash(readFileSync(resolve(active, workflow))),
    "Trial changes more than the reviewed action references",
  );
  return result;
}

/** Never install, generate, repair, relock or migrate from a verification path.
 * Only the explicit --verify selection permits native provenance reads.
 * Both native modes use Node built-ins only. */
export function verifyNativeTrial(mode, root, invoke = execFileSync) {
  assert.ok(["--verify-local", "--verify"].includes(mode));
  assert.ok(root, "Supply the isolated native trial directory");
  trialInputs(root);
  let output;
  try {
    output = invoke(
      "gh",
      ["actions-lock", mode, "--fail-on-warning", "--json=valid", workflow],
      {
        cwd: resolve(root),
        shell: false,
        windowsHide: true,
        timeout: 120000,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          GH_PROMPT_DISABLED: "1",
          GH_ACTIONS_LOCK_WORKFLOWS_DIR: "",
          GH_ACTIONS_LOCK_REPO_ROOT: "",
        },
      },
    );
  } catch (error) {
    throw new Error(
      `Native actions-lock ${mode} failed (${error.code ?? error.status ?? "unknown"}). Inspect the native diagnostics.`,
      { cause: error },
    );
  }
  const result = JSON.parse(output);
  assert.equal(result.valid, true, "Native lock verification failed");
  assert.equal(result.cli_version, "v0.5.1");
  assert.equal(result.lockfile_version, "v0.0.3");
  trialInputs(root);
  return {
    workflow,
    lockSha256: expectedLock,
    workflowSha256: expectedWorkflow,
    extensionVersion: result.cli_version,
    coverage: true,
    provenance: mode === "--verify",
    hosted: false,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, root, ...extra] = process.argv.slice(2);
  assert.equal(extra.length, 0);
  try {
    const result =
      mode === "--compare"
        ? await compareTrial(root)
        : verifyNativeTrial(mode, root);
    console.log(JSON.stringify(result));
  } catch (error) {
    // Native execution errors carry captured streams. Do not print their cause.
    console.error(error.message);
    process.exitCode = 1;
  }
}
