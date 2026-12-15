// SPDX-License-Identifier: AGPL-3.0-only
// Adopt OwlAPI's whole-workflow contract checks, using native YAML parsing.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import {
  ACTION_CATALOG_PATH,
  actionLockHold,
  checkActionProjections,
  readActionCatalog,
  workflowConsumers,
} from "./project-action-versions.mjs";
import { budgets } from "./qualification-budgets.js";
import { securityScans } from "./security-scans.js";
import { checkNativeWorkflowContract } from "./native-workflow-contract.js";
import { checkMinimalCliCommands } from "./consumer-cli-probe.js";
import { packageName } from "./release-identity.js";

const repository = fileURLToPath(new URL("../", import.meta.url));

/** Preserve the required check on every ready integration, even if a predecessor was skipped. */
function checkQualificationEntryPoints(workflows) {
  const ci = workflows.get("./.github/workflows/ci.yml");
  const main = workflows.get("./.github/workflows/main-qualification.yml");
  const retention = workflows.get(
    "./.github/workflows/candidate-retention.yml",
  );
  const label = "PR and main qualification contract changed";
  assert.deepEqual(
    ci.on.pull_request,
    {
      branches: ["main"],
      types: ["opened", "reopened", "synchronize", "ready_for_review"],
    },
    label,
  );
  assert.deepEqual(
    ci.concurrency,
    {
      group:
        "deliberate-ci-${{ github.event.pull_request.number || github.run_id }}",
      "cancel-in-progress": "${{ github.event_name == 'pull_request' }}",
    },
    label,
  );
  assert.equal(
    ci.jobs.policy.if,
    "github.event_name != 'pull_request' || github.event.pull_request.draft == false",
    label,
  );
  const acceptance = ci.jobs.acceptance;
  assert.equal(acceptance.name, "CI / acceptance", label);
  assert.equal(acceptance.if, "always()", label);
  assert.deepEqual(
    acceptance.needs,
    ["policy", "product", "native", "dependencies", "codeql"],
    label,
  );
  assert.ok(!acceptance["continue-on-error"], label);
  const valid = (step) =>
    step && !Object.hasOwn(step, "if") && !step["continue-on-error"];
  const record = acceptance.steps.find((step) => step.id === "proof");
  assert.ok(
    valid(record) && record.run === "node scripts/ci-command.js record",
    label,
  );
  assert.equal(record.env.NEEDS_JSON, "${{ toJSON(needs) }}", label);
  const { observe, qualified } = main.jobs;
  assert.equal(
    observe.outputs?.mode,
    "${{ steps.decision.outputs.mode }}",
    label,
  );
  const decision = observe.steps.find((step) => step.id === "decision");
  assert.ok(
    valid(decision) && decision.run === "node scripts/ci-command.js observe",
    label,
  );
  assert.equal(
    qualified?.if,
    "always() && (github.event_name == 'push' || inputs.verification_profile != 'installed-only')",
    label,
  );
  assert.deepEqual(qualified.needs, ["host", "observe", "full"], label);
  assert.equal(qualified.name, "Main / qualification", label);
  assert.equal(observe.name, "Main / reuse decision", label);
  assert.equal(main.jobs.full.name, "Explicit FULL", label);
  assert.equal(
    qualified.steps[0].name,
    "Qualify main (${{ needs.observe.outputs.mode || 'dispatch' }})",
    label,
  );
  assert.ok(
    !qualified["continue-on-error"] &&
      qualified.steps.length === 1 &&
      valid(qualified.steps[0]),
    label,
  );
  assert.deepEqual(
    qualified.steps[0].env,
    { EVENT: "${{ github.event_name }}", NEEDS_JSON: "${{ toJSON(needs) }}" },
    label,
  );
  assert.match(
    retention.jobs.retain.if,
    /github\.event\.workflow_run\.event == 'push' && github\.event\.workflow_run\.conclusion == 'success' && github\.event\.workflow_run\.head_sha == github\.sha/u,
    label,
  );
}
const transferBudgets = new Map([
  ["./.github/actions/upload-evidence", budgets.uploadStep],
  ["./.github/actions/upload-writer-evidence", budgets.uploadStep],
  ["./.github/actions/download-evidence", budgets.collection],
]);
const restoreNative = "node scripts/restore-native.js";
const producerNpmSelection = `npm exec --global --call 'node scripts/qualification-process.js producer-npm'
npm_prefix="$(npm prefix --global)"
if [[ "$RUNNER_OS" == "Windows" ]]; then
  echo "$npm_prefix" >> "$GITHUB_PATH"
else
  echo "$npm_prefix/bin" >> "$GITHUB_PATH"
fi`;
const admittedWriterCondition =
  "${{ !cancelled() && needs.admit.result == 'success' }}";
const githubWriterCondition =
  "${{ !cancelled() && needs.admit.result == 'success' && needs.npm.result == 'success' && needs.npm.outputs.availability == 'npm-and-github' }}";
const stagingWriterCondition = admittedWriterCondition;
const availabilityCompletionGate = `node --input-type=module -e 'import assert from "node:assert/strict"; const n=JSON.parse(process.env.NEEDS_JSON); assert.equal(n.admit.result,"success"); assert.equal(n.npm.result,"success","npm writer did not succeed"); const a=n.npm.outputs.availability; assert.ok(["npm-only","npm-and-github"].includes(a),"Missing admitted availability"); assert.equal(n.github.result,a==="npm-only"?"skipped":"success","Selected GitHub writer did not succeed");'`;
const archiveCompletionGate = `node --input-type=module -e 'import assert from "node:assert/strict"; const needs=JSON.parse(process.env.NEEDS_JSON); assert.equal(needs.archive?.result,"success","Archival writer did not succeed");'`;

/** Narrow writers and full producers must select the same pinned tools before npm reads. */
function checkProducerToolchain(action, path) {
  const steps = action?.runs?.steps ?? [];
  const message = `${path}: pinned producer toolchain must precede every npm consumer`;
  const required = (step) =>
    step && !Object.hasOwn(step, "if") && !step["continue-on-error"];
  for (const [name, pin] of [
    ["node", ".node-version"],
    ["python", ".python-version"],
  ]) {
    const selections = steps.filter((step) =>
      step.uses?.startsWith(`actions/setup-${name}@`),
    );
    assert.equal(selections.length, 1, message);
    assert.ok(required(selections[0]), message);
    assert.equal(selections[0].with?.[`${name}-version-file`], pin, message);
    assert.equal(selections[0].with?.[`${name}-version`], undefined, message);
  }
  const node = steps.findIndex((step) =>
    step.uses?.startsWith("actions/setup-node@"),
  );
  const select = steps.findIndex(
    (step) => step.run?.trim() === producerNpmSelection,
  );
  assert.ok(select > node && required(steps[select]), message);
  assert.ok(
    !steps.slice(0, select).some((step) => /\bnpm\b/u.test(step.run ?? "")),
    message,
  );
}

/** Caller repositories supply Git objects, never executable qualification code. */
function checkSharedQualification(workflow) {
  const message =
    "Shared qualification must retain its producer-owned data-only boundary";
  const job = workflow.jobs.qualify;
  assert.deepEqual(Object.keys(workflow.jobs), ["qualify"], message);
  assert.deepEqual(workflow.permissions, { contents: "read" }, message);
  assert.equal(workflow.env, undefined, message);
  assert.equal(job.permissions, undefined, message);
  assert.equal(job.container, undefined, message);
  assert.equal(job.services, undefined, message);
  assert.equal(
    workflow.defaults?.run?.["working-directory"],
    undefined,
    message,
  );
  assert.equal(job.defaults?.run?.["working-directory"], undefined, message);
  assert.equal(job.defaults?.run?.shell, "bash", message);
  assert.deepEqual(
    job.env,
    {
      JSON_QUALITY_CAPACITY_LIMITS: "${{ inputs.capacity-limits }}",
    },
    message,
  );
  for (const kind of ["trusted", "candidate"])
    for (const suffix of ["repository", "commit-id"]) {
      const input = workflow.on.workflow_call.inputs[`${kind}-${suffix}`];
      assert.equal(input.type, "string", message);
      assert.equal(input.required, true, message);
      assert.equal(input.default, undefined, message);
    }

  // These short bootstrap commands run before producer dependencies exist.
  // Keep their reviewed semantics exact; step names and YAML formatting are free.
  const validate = String.raw`node --input-type=module -e 'if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(process.env.PRODUCER_REPOSITORY ?? "")) throw new Error("Producer repository is required"); for (const key of ["PRODUCER_SHA", "TRUSTED_COMMIT_ID", "CANDIDATE_COMMIT_ID"]) if (!/^[a-f0-9]{40}$/u.test(process.env[key] ?? "")) throw new Error("Full immutable commits are required")'
git config --global core.autocrlf false`;
  const verify = `node --input-type=module -e 'import { execFileSync } from "node:child_process"; import { readFileSync } from "node:fs"; if (execFileSync("git", ["-C", "producer", "rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== process.env.PRODUCER_SHA || JSON.parse(readFileSync("producer/package.json", "utf8")).name !== "${packageName}") throw new Error("Producer identity mismatch")'`;
  const checkout = (kind) => ({
    repository:
      kind === "producer"
        ? "${{ job.workflow_repository }}"
        : `\${{ inputs.${kind}-repository }}`,
    ref:
      kind === "producer"
        ? "${{ job.workflow_sha }}"
        : `\${{ inputs.${kind}-commit-id }}`,
    path: kind,
    "persist-credentials": false,
  });
  const expected = [
    {
      run: validate,
      env: {
        PRODUCER_REPOSITORY: "${{ job.workflow_repository }}",
        PRODUCER_SHA: "${{ job.workflow_sha }}",
        TRUSTED_COMMIT_ID: "${{ inputs.trusted-commit-id }}",
        CANDIDATE_COMMIT_ID: "${{ inputs.candidate-commit-id }}",
      },
    },
    { action: "actions/checkout", with: checkout("producer") },
    { run: verify, env: { PRODUCER_SHA: "${{ job.workflow_sha }}" } },
    {
      action: "actions/setup-node",
      with: {
        "node-version-file": "producer/.node-version",
        "package-manager-cache": false,
      },
    },
    { run: producerNpmSelection, "working-directory": "producer" },
    {
      run: "npm run install:producer-dependencies",
      "working-directory": "producer",
    },
    {
      action: "actions/setup-python",
      with: { "python-version-file": "producer/.python-version" },
    },
    { run: restoreNative, "working-directory": "producer" },
    { action: "actions/checkout", with: checkout("trusted") },
    { action: "actions/checkout", with: checkout("candidate") },
    {
      run: "node producer/src/qualification-cli.js",
      env: {
        JSON_QUALITY_TRUSTED_ROOT: "${{ github.workspace }}/trusted",
        JSON_QUALITY_CANDIDATE_ROOT: "${{ github.workspace }}/candidate",
        JSON_QUALITY_TRUSTED_COMMIT_ID: "${{ inputs.trusted-commit-id }}",
        JSON_QUALITY_CANDIDATE_COMMIT_ID: "${{ inputs.candidate-commit-id }}",
        JSON_QUALITY_RUNTIME_CONTROLS: '{"maxCheckTimeMs":600000}',
        NODE_OPTIONS: "",
        NODE_PATH: "",
        GH_TOKEN: "",
        GITHUB_TOKEN: "",
      },
    },
  ];
  assert.equal(job.steps.length, expected.length, message);
  for (const [index, contract] of expected.entries()) {
    const step = job.steps[index];
    assert.equal(step.if, undefined, message);
    assert.ok(!step["continue-on-error"], message);
    assert.equal(step.shell, undefined, message);
    assert.equal(
      step["working-directory"],
      contract["working-directory"],
      message,
    );
    assert.deepEqual(step.env, contract.env, message);
    assert.deepEqual(step.with, contract.with, message);
    if (contract.action) {
      assert.equal(step.uses?.split("@")[0], contract.action, message);
      assert.equal(step.run, undefined, message);
    } else {
      assert.equal(step.run?.trim(), contract.run, message);
      assert.equal(step.uses, undefined, message);
    }
  }
}

/** A successful check must record only final post-reconciliation upload outputs.
 * Effect journals and direct admission receipts have separate contracts. */
function checkQualificationUploads(workflows) {
  const lane = "${{ matrix.os }}-${{ matrix.node }}";
  for (const [file, jobName, roles] of [
    [
      "ci",
      "acceptance",
      [
        [
          "ci-proof",
          "github.event_name == 'pull_request' && steps.proof.outputs.path != ''",
        ],
      ],
    ],
    ["main-qualification", "host", [["ci-host-${{ matrix.os }}", undefined]]],
    ["qualification", "producer", [["qualified-producer", "success()"]]],
    [
      "qualification",
      "qualification",
      [
        ["ci-lane-" + lane, "inputs.emit-proof && !inputs.release-mode"],
        [
          "consumer-" + lane,
          "(inputs.release-mode || inputs.emit-proof) && success()",
        ],
      ],
    ],
    [
      "release-qualification",
      "resolve",
      [["qualified-producer", "steps.reuse.outputs.reused == 'true'"]],
    ],
    ["release-qualification", "security", [["release-security", "always()"]]],
    ["release-registry", "registry", [["registry-" + lane, "success()"]]],
    ["release-registry", "security", [["public-security", "always()"]]],
    ["release-registry", "qualified", [["public-registry", "always()"]]],
    [
      "restore-rehearsal",
      "rehearse",
      [["restore-${{ matrix.platform }}", undefined]],
    ],
  ]) {
    const path = ".github/workflows/" + file + ".yml";
    const { steps } = workflows.get("./" + path).jobs[jobName];
    const uploads = steps.filter(
      (step) =>
        step.uses === "./.github/actions/upload-evidence" ||
        step.uses?.startsWith("actions/upload-artifact@"),
    );
    const message = path + "/" + jobName + ": invalid upload acknowledgement";
    assert.equal(uploads.length, roles.length, message);
    for (const [i, upload] of uploads.entries()) {
      const notice = steps[steps.indexOf(upload) + 1];
      // An acknowledgement conditional on success cannot detect an upload
      // skipped by an unrelated guard. Check both halves of each handoff.
      const [role, condition] = roles[i];
      assert.equal(upload.if, condition, message);
      assert.ok(
        upload.id &&
          !upload["continue-on-error"] &&
          !notice?.["continue-on-error"],
        message,
      );
      assert.equal(
        notice?.run,
        "node scripts/artifact-upload-binding.js",
        message,
      );
      assert.equal(
        notice.if,
        `steps.${upload.id}.outcome == 'success'`,
        message,
      );
      assert.deepEqual(
        notice.env,
        {
          PRODUCER_CHECK_RUN_ID: "${{ job.check_run_id }}",
          PRODUCER_WORKFLOW: path,
          PRODUCER_ARTIFACT_ROLE: role,
          PRODUCER_ARTIFACT_ID: `\${{ steps.${upload.id}.outputs.artifact-id }}`,
          PRODUCER_ARTIFACT_DIGEST: `\${{ steps.${upload.id}.outputs.artifact-digest }}`,
        },
        message,
      );
    }
  }
  for (const [file, jobName, producer] of [
    ["qualification", "qualification", "product"],
    [
      "release-qualification",
      "security",
      "${{ needs.resolve.outputs.reused == 'true' && 'resolve' || 'product' }}",
    ],
  ]) {
    const { steps } = workflows.get("./.github/workflows/" + file + ".yml")
      .jobs[jobName];
    const downloads = steps.filter(
      (step) => step.uses === "./.github/actions/download-evidence",
    );
    assert.equal(downloads.length, 1, "Missing producer transfer");
    assert.equal(
      downloads[0].env?.QUALIFICATION_PRODUCER,
      producer,
      "Missing producer acknowledgement selection",
    );
  }
  for (const [file, jobs] of [
    ["ci", ["acceptance"]],
    ["main-qualification", ["observe"]],
    ["qualification", ["qualification"]],
    ["release-qualification", ["resolve", "security"]],
    ["release-registry", ["qualified"]],
    ["restore-rehearsal", ["rehearse"]],
    ["candidate-retention", ["retain"]],
  ]) {
    const workflow = workflows.get("./.github/workflows/" + file + ".yml");
    for (const name of jobs)
      assert.equal(
        (workflow.jobs[name].permissions ?? workflow.permissions).checks,
        "read",
        file + "/" + name + " needs checks: read",
      );
  }
}

/** A ./ action runs out of the populated workspace. Reusable workflow calls
 * have their own defining workflow and are checked separately by the caller
 * graph. Never substitute the workflow commit for a candidate checkout. */
function checkWorkspaceSources(workflows, actions) {
  const sources = [];
  for (const [path, workflow] of workflows) {
    for (const [jobName, job] of Object.entries(workflow.jobs)) {
      const steps = job.steps ?? [];
      const local = steps.filter((step) => step.uses?.startsWith("./"));
      if (!local.length) continue;
      const message =
        path +
        "/" +
        jobName +
        ": local actions require one reviewed workspace checkout";
      const checkouts = steps.filter((step) =>
        step.uses?.startsWith("actions/checkout@"),
      );
      const [checkout] = checkouts;
      assert.ok(
        checkouts.length === 1 &&
          steps.indexOf(checkout) < steps.indexOf(local[0]) &&
          !Object.hasOwn(checkout, "if") &&
          !checkout["continue-on-error"] &&
          checkout.with?.["persist-credentials"] === false &&
          !Object.hasOwn(checkout.with, "path"),
        message,
      );
      const repository = checkout.with.repository ?? "${{ github.repository }}";
      const ref = checkout.with.ref ?? "${{ github.sha }}";
      const producer = path === "./.github/workflows/native-producer.yml";
      assert.equal(
        repository,
        producer
          ? "${{ job.workflow_repository }}"
          : "${{ github.repository }}",
        message,
      );
      assert.equal(
        ref,
        producer ? "${{ job.workflow_sha }}" : "${{ github.sha }}",
        message,
      );
      sources.push({
        workflow: path,
        job: jobName,
        repository,
        ref,
        actions: local.map((step) => step.uses),
      });
    }
  }
  for (const [path, action] of actions) {
    assert.ok(
      !action.runs.steps?.some((step) =>
        step.uses?.startsWith("actions/checkout@"),
      ),
      path + ": nested actions cannot replace the workspace checkout",
    );
  }
  return sources;
}

/** Check every local caller before expensive hosted fan-out, including dormant release paths. */
export function checkWorkflows({
  root = repository,
  overrides = {},
  includeSources = false,
} = {}) {
  const hold = actionLockHold(root);
  assert.ok(!hold, hold);
  const actionVersions = readActionCatalog(root).actions;
  checkMinimalCliCommands();
  const read = (path) => {
    const document = parseDocument(
      overrides[path] ?? readFileSync(resolve(root, path), "utf8"),
      { uniqueKeys: true },
    );
    assert.equal(document.errors.length, 0, `${path}: invalid YAML`);
    return document.toJS();
  };
  const scripts = read("package.json").scripts;
  const scriptReferences = (path, command) => {
    for (const [, name] of command.matchAll(/\bnpm run ([a-z][a-z0-9:-]*)/gu))
      assert.ok(
        Object.hasOwn(scripts, name),
        `${path}: undeclared npm script ${name}`,
      );
  };
  for (const [name, command] of Object.entries(scripts))
    scriptReferences(`package.json/scripts/${name}`, command);
  const actions = new Map();
  const pinned = (path, uses) => {
    if (!uses || uses.startsWith("./")) return;
    assert.match(
      uses,
      /^[\w.-]+\/[\w./-]+@[a-f0-9]{40}$/u,
      `${path}: external action needs a full reviewed SHA`,
    );
    const [action, revision] = uses.split("@");
    const name = action.split("/").slice(0, 2).join("/");
    assert.equal(
      actionVersions[name]?.revision,
      revision,
      `${path}: ${name} drifts from ${ACTION_CATALOG_PATH}`,
    );
  };
  const checkoutRevision = (path, step) => {
    if (!step.uses?.startsWith("actions/checkout@")) return;
    // The runner maps differently cased inputs to the same INPUT_* key.
    // Require canonical spelling before interpreting any omitted values.
    for (const key of Object.keys(step.with ?? {}))
      assert.equal(
        key,
        key.toLowerCase(),
        `${path}: noncanonical workspace checkout input ${key}`,
      );
    const ref = String(step.with?.ref ?? "");
    assert.ok(
      !ref.includes("${{") || !/\b(?:steps|needs)\s*(?:\.|\[)/iu.test(ref),
      `${path}: output-derived checkout revision; project reviewed literal pins from their canonical build configuration`,
    );
  };
  for (const entry of readdirSync(resolve(root, ".github/actions"), {
    withFileTypes: true,
  })) {
    if (!entry.isDirectory()) continue;
    const path = `.github/actions/${entry.name}/action.yml`;
    const action = read(path);
    assert.ok(
      ["composite", "node24"].includes(action.runs?.using),
      `${path}: unsupported action runtime`,
    );
    if (action.runs.using === "node24") {
      assert.ok(
        existsSync(
          resolve(root, ".github/actions", entry.name, action.runs.main),
        ),
        `${path}: missing native entry`,
      );
    } else {
      assert.ok(
        Array.isArray(action.runs.steps),
        `${path}: missing composite steps`,
      );
      for (const step of action.runs.steps) {
        pinned(path, step.uses);
        checkoutRevision(path, step);
        assert.ok(
          !Object.hasOwn(step, "timeout-minutes"),
          `${path}: composite-step timeout is unsupported`,
        );
        if (step.run) {
          assert.ok(step.shell, `${path}: composite command needs a shell`);
          scriptReferences(path, step.run);
        }
      }
    }
    actions.set(`./.github/actions/${entry.name}`, action);
  }
  assert.equal(
    actions.get("./.github/actions/upload-evidence")?.runs.using,
    "node24",
    "SDK uploads require native action credentials",
  );
  const workflows = new Map();
  for (const path of workflowConsumers(root))
    workflows.set("./" + path, read(path));
  // Maintained callers own the source gate; the reusable producer runs only
  // the remaining phase. Do not replace this dependency with a skip flag.
  for (const [path, workflow] of workflows)
    for (const job of Object.values(workflow.jobs ?? {})) {
      if (job.uses !== "./.github/workflows/qualification.yml") continue;
      const gates = [job.needs].flat().filter((name) => {
        const gate = workflow.jobs[name];
        const checks = gate?.steps?.filter(
          (step) => step.run === "npm run check:source",
        );
        return (
          checks?.length === 1 &&
          !Object.hasOwn(checks[0], "if") &&
          !checks[0]["continue-on-error"] &&
          !gate["continue-on-error"]
        );
      });
      assert.ok(
        gates.length === 1 &&
          (!Object.hasOwn(job, "if") ||
            (path === "./.github/workflows/release-qualification.yml" &&
              job.if ===
                "inputs.force-fresh && needs.resolve.outputs.reused == 'false'")) &&
          !job["continue-on-error"],
        `${path}: package qualification requires one blocking source gate`,
      );
    }
  const referenceProducer = workflows.get(
    "./.github/workflows/qualification.yml",
  ).jobs.producer;
  for (const command of [
    "npm run audit:dependencies",
    "npm run test:producer",
  ]) {
    const checks = referenceProducer.steps.filter(
      (step) => step.run === command,
    );
    assert.ok(
      checks.length === 1 &&
        !Object.hasOwn(checks[0], "if") &&
        !checks[0]["continue-on-error"] &&
        !referenceProducer["continue-on-error"],
      "Reusable producer must run the complete remaining qualification phase",
    );
  }
  checkSharedQualification(
    workflows.get("./.github/workflows/json-quality.yml"),
  );
  checkNativeWorkflowContract({
    producer: workflows.get("./.github/workflows/native-producer.yml"),
    wrapper: workflows.get("./.github/workflows/native.yml"),
  });
  // Every job starts from a separate checkout. The native producer builds
  // from source and installed-only consumers execute the transported package.
  for (const [file, name, consumer] of [
    ["ci", "policy", "node scripts/native-origins.js check"],
    [
      "release-qualification",
      "resolve",
      "node scripts/native-origins.js check",
    ],
    ["qualification", "producer", "npm run test:producer"],
    ["qualification", "qualification", "node scripts/qualify-runtime.js"],
    ["installed-qualification", "producer", "npm run pack:package-family"],
  ]) {
    const workflow = workflows.get(`./.github/workflows/${file}.yml`);
    const job = workflow.jobs[name];
    const permissions = job.permissions ?? workflow.permissions;
    const steps = job.steps;
    const setup = steps.findIndex(
      (step) => step.uses === "./.github/actions/setup-producer",
    );
    const restores = steps.filter((step) => step.run === restoreNative);
    const [restore] = restores;
    const index = steps.indexOf(restore);
    assert.ok(
      restores.length === 1 &&
        setup >= 0 &&
        setup < index &&
        index < steps.findIndex((step) => step.run?.startsWith(consumer)) &&
        !Object.hasOwn(restore, "if") &&
        !restore["continue-on-error"] &&
        !restore["working-directory"] &&
        restore.env?.GH_TOKEN === "${{ github.token }}" &&
        permissions?.contents === "read" &&
        permissions.actions === "read",
      `${file}/${name}: verified native restoration must follow dependency setup and precede checkout use`,
    );
  }
  for (const [workflow, job, condition] of [
    ["ci", "policy", "github.event_name == 'pull_request'"],
    ["release-qualification", "resolve", "inputs.force-fresh"],
  ]) {
    const gate = workflows.get("./.github/workflows/" + workflow + ".yml").jobs[
      job
    ];
    const checks = gate.steps.filter(
      (step) => step.run === "node scripts/native-origins.js check",
    );
    const [step] = checks;
    assert.ok(
      checks.length === 1 &&
        step.if === condition &&
        !step["continue-on-error"] &&
        step.env?.GH_TOKEN === "${{ github.token }}" &&
        gate.permissions?.checks === "read" &&
        gate.steps.indexOf(step) <
          gate.steps.findIndex((entry) => entry.run === "npm run check:source"),
      workflow + ": blocking native admission must precede source checks",
    );
  }
  assert.equal(
    workflows.get("./.github/workflows/qualification.yml").jobs.producer
      .permissions?.checks,
    "read",
  );
  function inputs(path, supplied, declared = {}) {
    for (const [key, value] of Object.entries(supplied ?? {})) {
      assert.ok(
        Object.hasOwn(declared, key),
        `${path}: undeclared input ${key}`,
      );
      const type = declared[key].type;
      // GitHub evaluates expressions at dispatch. Literal workflow_call inputs
      // already have a YAML type and must match the called workflow's contract.
      if (
        type &&
        !(typeof value === "string" && /^\s*\$\{\{[\s\S]*\}\}\s*$/u.test(value))
      )
        assert.ok(
          typeof value === type &&
            (type !== "number" || Number.isFinite(value)),
          `${path}: input type ${key} must be ${type}`,
        );
    }
    for (const [key, value] of Object.entries(declared))
      if (value.required && !Object.hasOwn(value, "default"))
        assert.ok(
          supplied?.[key] !== undefined && supplied[key] !== "",
          `${path}: missing required input ${key}`,
        );
  }
  const checkedActions = new Set();
  const checkLocalAction = (path, trail = []) => {
    const action = actions.get(path);
    assert.ok(action, `${path}: unresolved local action`);
    assert.ok(!trail.includes(path), `${path}: recursive local action`);
    if (checkedActions.has(path)) return;
    for (const step of action.runs.steps ?? []) {
      if (!step.uses?.startsWith("./")) continue;
      checkLocalAction(step.uses, [...trail, path]);
      inputs(path, step.with, actions.get(step.uses).inputs);
      // Composite steps cannot declare timeout-minutes. Keep bounded transfers
      // visible to the owning workflow, which enforces their step deadlines.
      assert.ok(
        !transferBudgets.has(step.uses),
        `${path}: bounded transfer requires a workflow step`,
      );
    }
    checkedActions.add(path);
  };
  for (const path of actions.keys()) checkLocalAction(path);
  checkQualificationEntryPoints(workflows);
  const scans = workflows.get("./.github/workflows/security.yml").jobs.codeql;
  assert.deepEqual(
    scans.strategy.matrix.include,
    securityScans,
    "Security scan projection drift",
  );
  assert.equal(scans.name, "Scan ${{ matrix.key }}");
  assert.equal(scans["runs-on"], "${{ matrix.os }}");
  const init = scans.steps.findIndex((step) =>
    step.uses?.startsWith("github/codeql-action/init@"),
  );
  const build = scans.steps.findIndex((step) =>
    step.run?.includes("python native/build.py"),
  );
  const analyze = scans.steps.findIndex((step) =>
    step.uses?.startsWith("github/codeql-action/analyze@"),
  );
  assert.ok(
    init >= 0 && build > init && analyze > build,
    "CodeQL must trace a clean native build",
  );
  assert.equal(
    scans.steps[init].with["build-mode"],
    "${{ matrix.build-mode }}",
  );
  assert.equal(scans.steps[analyze].with.category, "${{ matrix.category }}");
  assert.ok(
    !scans.steps.some((step) => step.run?.includes("native/stage.py")),
    "Scan outputs are not production components",
  );
  // A single provider queue preserves waiting requests. It does not confer
  // authority or relax freshness checks at the subsequent write boundary.
  for (const name of [
    "release-qualification",
    "stage-release",
    "github-release",
    "promote-release",
    "candidate-retention",
  ]) {
    const request = workflows.get("./.github/workflows/" + name + ".yml");
    if (name === "candidate-retention") {
      const storageLabel = "Read-only storage report contract changed";
      const operation = request.on.workflow_dispatch.inputs.operation;
      assert.equal(operation.default, "report", storageLabel);
      assert.deepEqual(operation.options, ["report", "apply"], storageLabel);
      const { storage, retain } = request.jobs;
      assert.deepEqual(
        storage.permissions,
        {
          contents: "read",
          actions: "read",
          "pull-requests": "read",
        },
        storageLabel,
      );
      const main =
        "github.repository == 'Hadden-Industries/json-quality' && github.ref == 'refs/heads/main' && ";
      assert.equal(
        storage.if,
        main +
          "github.event_name == 'workflow_dispatch' && inputs.operation == 'report'",
        storageLabel,
      );
      assert.equal(
        retain.if,
        main +
          "((github.event_name == 'workflow_dispatch' && inputs.operation == 'apply' && github.actor == 'MaksymShostak') || (github.event_name == 'workflow_run' && github.event.workflow_run.event == 'push' && github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.head_sha == github.sha))",
        storageLabel,
      );
      assert.deepEqual(
        storage.steps.filter((step) => step.run).map((step) => step.run),
        ["node scripts/artifact-storage.js"],
        storageLabel,
      );
      assert.equal(
        retain.steps.at(-1).run,
        "node scripts/candidate-retention.js --apply",
        storageLabel,
      );
    }
    const label = name + ": release mutation queue changed";
    assert.deepEqual(
      request.concurrency,
      {
        group: "json-quality-release-mutation",
        "cancel-in-progress": false,
        queue: "max",
      },
      label,
    );
    for (const job of Object.values(request.jobs))
      assert.equal(job.concurrency, undefined, label);
  }
  const promotion = workflows.get("./.github/workflows/promote-release.yml");
  const producerSteps = actions.get("./.github/actions/setup-producer")?.runs
    .steps;
  assert.ok(
    producerSteps?.some(
      (step) =>
        step.run === "npm run install:producer-dependencies" &&
        !Object.hasOwn(step, "if") &&
        !step["continue-on-error"],
    ),
    "Release producer must install its frozen dependencies unconditionally",
  );
  for (const name of ["setup-producer", "setup-writer"])
    checkProducerToolchain(
      actions.get(`./.github/actions/${name}`),
      `.github/actions/${name}/action.yml`,
    );
  const writerSetup = actions.get("./.github/actions/setup-writer");
  assert.ok(
    writerSetup?.runs?.steps?.length > 0,
    "Narrow writer setup is required",
  );
  assert.ok(
    !writerSetup.runs.steps.some((step) =>
      /(?:npm (?:ci|install|run install:producer)|install:producer-dependencies)/u.test(
        step.run ?? "",
      ),
    ),
    "Narrow writers cannot install the project graph",
  );
  assert.equal(
    scripts["execute:release-action"],
    "node scripts/release-command.js",
    "Release effects must retain startup failures",
  );
  // A stdlib-only result assertion can run before expensive setup, but no npm,
  // acquisition or downloaded code may use this exception.
  const isCompletionGate = (path, name, step) =>
    path === "promote-release.yml" &&
    name === "complete" &&
    step.name === "Require successful selected availability writers" &&
    step.run?.trim() === availabilityCompletionGate &&
    step.env?.NEEDS_JSON === "${{ toJSON(needs) }}" &&
    !Object.hasOwn(step, "if") &&
    !step["continue-on-error"];
  const requireDependencySetup = (path, name, job, requiredSetup) => {
    const steps = job.steps ?? [];
    const setup = steps.findIndex((step) => step.uses === requiredSetup);
    assert.ok(
      setup >= 0 &&
        !Object.hasOwn(steps[setup], "if") &&
        !steps[setup]["continue-on-error"],
      `${path}/${name}: release dependency setup is required for its authority`,
    );
    assert.ok(
      !steps
        .slice(0, setup)
        .some(
          (step) =>
            (step.run || step.uses?.startsWith("./.github/actions/")) &&
            !isCompletionGate(path, name, step),
        ),
      `${path}/${name}: release commands must follow dependency setup`,
    );
    return setup;
  };
  for (const [path, name, action] of [
    ["release-qualification.yml", "resolve", "setup-producer"],
    ["release-qualification.yml", "security", "setup-producer"],
    ["release-registry.yml", "admit", "setup-producer"],
    ["release-registry.yml", "registry", "setup-producer"],
    ["release-registry.yml", "security", "setup-producer"],
    ["restore-rehearsal.yml", "rehearse", "setup-producer"],
    ["prepare-release-history.yml", "prepare", "setup-producer"],
    ["verify-release-completion.yml", "observe", "setup-writer"],
  ])
    requireDependencySetup(
      path,
      name,
      workflows.get(`./.github/workflows/${path}`).jobs[name],
      `./.github/actions/${action}`,
    );
  for (const [path, writer, environment] of [
    ["stage-release.yml", "stage", "npm-publication"],
    ["github-release.yml", "archive", "github-archival"],
    ["promote-release.yml", "github", "github-release"],
  ]) {
    const workflow = workflows.get(`./.github/workflows/${path}`);
    assert.equal(workflow.jobs[writer].environment, environment);
    const admit = workflow.jobs.admit;
    const admission = admit.steps.filter((step) => step.id === "admission");
    const phase = writer === "github" ? "promote" : writer;
    const admissionMessage = `${path}: read-only release admission must authenticate predecessor and writer history`;
    assert.equal(
      admit.if,
      "github.repository == 'Hadden-Industries/json-quality' && github.ref == 'refs/heads/main'",
      admissionMessage,
    );
    assert.equal(admit.environment, undefined, admissionMessage);
    assert.ok(!admit["continue-on-error"], admissionMessage);
    assert.deepEqual(
      admit.permissions,
      {
        contents: "read",
        actions: "read",
        ...(phase === "promote"
          ? { "security-events": "read" }
          : { checks: "read" }),
      },
      `${path}: read-only release admission reserves draft visibility for the GitHub writer`,
    );
    assert.equal(admission.length, 1, admissionMessage);
    const [preflight] = admission;
    assert.ok(
      !Object.hasOwn(preflight, "if") && !preflight["continue-on-error"],
      admissionMessage,
    );
    assert.deepEqual(
      preflight.env,
      { GH_TOKEN: "${{ github.token }}" },
      admissionMessage,
    );
    assert.equal(
      preflight.run,
      "npm run admit:release-evidence -- " +
        phase +
        ' "${{ runner.temp }}/admitted" "${{ runner.temp }}/admission"',
      admissionMessage,
    );
    assert.ok(
      admit.steps.findIndex(
        (step) =>
          step.id === "admitted" &&
          step.uses === "./.github/actions/upload-evidence",
      ) > admit.steps.indexOf(preflight),
      admissionMessage,
    );
    assert.equal(
      admit.outputs?.["receipt-sha256"],
      "${{ steps.admission.outputs.receipt-sha256 }}",
      admissionMessage,
    );
    if (phase === "archive") {
      const message = "Archive result requires a separate read-only observer";
      const gate = workflow.jobs.complete;
      assert.deepEqual(
        Object.keys(workflow.jobs).sort(),
        ["admit", "archive", "complete"],
        message,
      );
      assert.equal(gate.if, admittedWriterCondition, message);
      assert.deepEqual(gate.needs, ["admit", "archive"], message);
      const [step] = gate.steps;
      assert.ok(
        step?.name === "Require a successful archival writer" &&
          !Object.hasOwn(step, "if") &&
          !step["continue-on-error"] &&
          step.run?.trim() === archiveCompletionGate,
        message,
      );
      assert.deepEqual(
        step.env,
        { NEEDS_JSON: "${{ toJSON(needs) }}" },
        message,
      );
      const archive = workflow.jobs.archive;
      assert.deepEqual(
        archive.outputs,
        {
          "artifact-id": "${{ steps.effect.outputs.artifact-id }}",
          "artifact-digest": "${{ steps.effect.outputs.artifact-digest }}",
        },
        message,
      );
      assert.equal(
        archive.steps.find((s) => s.id === "effect")?.uses,
        "./.github/actions/upload-writer-evidence",
        message,
      );
      const explicit = workflows.get(
        "./.github/workflows/verify-archive-completion.yml",
      );
      assert.deepEqual(Object.keys(explicit.jobs), ["observe"], message);
      assert.equal(
        explicit.jobs.observe.if,
        "github.repository == 'Hadden-Industries/json-quality' && github.ref == 'refs/heads/main' && github.actor == 'MaksymShostak'",
        message,
      );
      assert.deepEqual(
        explicit.permissions,
        { contents: "read", actions: "read", attestations: "read" },
        message,
      );
      for (const field of ["archive_run", "archive_attempt"])
        assert.equal(
          explicit.on.workflow_dispatch.inputs[field].required,
          true,
          message,
        );
      assert.deepEqual(
        Object.keys(explicit.on),
        ["workflow_dispatch"],
        message,
      );
      for (const [job, steps, env] of [
        [
          gate,
          gate.steps.slice(1),
          {
            ADMISSION_ARTIFACT_ID: "${{ needs.admit.outputs.artifact-id }}",
            ADMISSION_ARTIFACT_DIGEST:
              "${{ needs.admit.outputs.artifact-digest }}",
            EFFECT_ARTIFACT_ID: "${{ needs.archive.outputs.artifact-id }}",
            EFFECT_ARTIFACT_DIGEST:
              "${{ needs.archive.outputs.artifact-digest }}",
            ADMISSION_RECEIPT_SHA: "${{ needs.admit.outputs.receipt-sha256 }}",
          },
        ],
        [
          explicit.jobs.observe,
          explicit.jobs.observe.steps,
          {
            ARCHIVE_RUN: "${{ inputs.archive_run }}",
            ARCHIVE_ATTEMPT: "${{ inputs.archive_attempt }}",
            ARCHIVE_HISTORY_JSON: "${{ inputs.history_json }}",
          },
        ],
      ]) {
        assert.deepEqual(
          job === gate
            ? job.permissions
            : (job.permissions ?? explicit.permissions),
          { contents: "read", actions: "read", attestations: "read" },
          message,
        );
        assert.ok(
          job.environment === undefined &&
            !job["continue-on-error"] &&
            !job.env &&
            steps.length === 4,
          message,
        );
        const [checkout, setup, observe, upload] = steps;
        assert.ok(
          checkout.uses?.startsWith("actions/checkout@") &&
            checkout.with["fetch-depth"] === 0 &&
            checkout.with["persist-credentials"] === false,
          message,
        );
        assert.equal(setup.uses, "./.github/actions/setup-producer", message);
        assert.equal(
          observe.run,
          'node scripts/complete-archive.js "${{ runner.temp }}/archive-observation" "${{ runner.temp }}/archive-observation-scratch"',
          message,
        );
        assert.deepEqual(
          observe.env,
          { GH_TOKEN: "${{ github.token }}", ...env },
          message,
        );
        assert.ok(
          steps.every(
            (s) =>
              !s["continue-on-error"] &&
              (s === upload ? s.if === "always()" : !Object.hasOwn(s, "if")),
          ),
          message,
        );
        assert.equal(
          upload.uses,
          "./.github/actions/upload-writer-evidence",
          message,
        );
        assert.deepEqual(
          upload.with,
          {
            name: "archive-observation-${{ github.run_attempt }}",
            path: "${{ runner.temp }}/archive-observation",
            "retention-days": 90,
          },
          message,
        );
      }
    }
    for (const key of ["json", "sha"]) {
      const input = `stage_inventory_${key}`;
      assert.equal(
        workflow.env?.[`STAGE_INVENTORY_${key.toUpperCase()}`],
        `\${{ inputs.${input} }}`,
      );
      assert.equal(workflow.on.workflow_dispatch.inputs[input].required, true);
    }
    for (const [name, job] of Object.entries(workflow.jobs)) {
      if (phase === "archive" && name === "complete") continue;
      const steps = job.steps ?? [],
        privileged =
          name === writer || (path === "promote-release.yml" && name === "npm"),
        requiredSetup = privileged
          ? "./.github/actions/setup-writer"
          : "./.github/actions/setup-producer",
        setup = requireDependencySetup(path, name, job, requiredSetup);
      if (name === "admit" || privileged)
        assert.equal(
          steps.find((step) => step.uses?.startsWith("actions/checkout@"))
            ?.with?.["fetch-depth"],
          0,
          `${path}/${name}: signed release admission requires Git history`,
        );
      assert.equal(
        job.permissions.contents,
        name === writer && writer !== "stage" ? "write" : "read",
        `${path}/${name}: draft visibility belongs to the GitHub writer`,
      );
      assert.ok(
        !steps
          .slice(setup + 1)
          .some((step) => step.uses?.startsWith("actions/setup-node@")),
        `${path}/${name}: publisher runtime must remain the installed producer`,
      );
      const effect = steps.findIndex(
        (step) => step.name === "Apply admitted release effect",
      );
      assert.equal(
        effect >= 0,
        privileged,
        `${path}/${name}: expected release writer effect`,
      );
      if (effect < 0) continue;
      assert.ok(
        !job["continue-on-error"],
        `${path}/${name}: writer failures must block the workflow`,
      );
      assert.equal(
        job.if,
        path === "stage-release.yml"
          ? stagingWriterCondition
          : path === "promote-release.yml" && name === "github"
            ? githubWriterCondition
            : admittedWriterCondition,
        `${path}/${name}: writer requires cancellation-aware admitted prerequisites`,
      );
      assert.ok(
        !Object.hasOwn(steps[effect], "if") &&
          !steps[effect]["continue-on-error"],
        `${path}/${name}: admitted effect cannot be disabled or softened`,
      );
      if (writer !== "github")
        assert.ok(
          steps[effect].run.startsWith(
            `node scripts/release-command.js ${writer} `,
          ),
          `${path}: effect must use the startup-safe dispatcher`,
        );
      assert.ok(
        steps
          .slice(effect + 1)
          .some(
            (step) =>
              step.uses === "./.github/actions/upload-writer-evidence" &&
              step.if === "always()" &&
              !step["continue-on-error"],
          ),
        `${path}/${name}: failed publisher evidence must be retained`,
      );
      for (const [key, output] of [
        ["ADMISSION_ARTIFACT_ID", "artifact-id"],
        ["ADMISSION_ARTIFACT_DIGEST", "artifact-digest"],
        ["ADMISSION_RECEIPT_SHA", "receipt-sha256"],
      ])
        assert.equal(
          job.env?.[key],
          `\${{ needs.admit.outputs.${output} }}`,
          `${path}/${name}: writer admission identity is required`,
        );
    }
  }
  assert.deepEqual(Object.keys(promotion.jobs).sort(), [
    "admit",
    "complete",
    "github",
    "npm",
  ]);
  for (const service of ["admit", "npm", "github", "complete"]) {
    const job = promotion.jobs[service];
    assert.equal(
      job.permissions.contents,
      service === "github" ? "write" : "read",
    );
    assert.equal(
      job.permissions["id-token"],
      service === "npm" ? "write" : undefined,
    );
    assert.ok(
      !Object.keys({ ...promotion.env, ...job.env }).some((key) =>
        /^(?:NPM_TOKEN|NODE_AUTH_TOKEN|ACTIONS_ID_TOKEN_REQUEST_)/u.test(key),
      ),
      "Promotion cannot inject service credentials",
    );
    const steps = job.steps ?? [];
    assert.ok(
      !steps.some((step) =>
        Object.keys(step.env ?? {}).some((key) =>
          /^(?:NPM_TOKEN|NODE_AUTH_TOKEN|ACTIONS_ID_TOKEN_REQUEST_)/u.test(key),
        ),
      ),
    );
    if (["npm", "github"].includes(service)) {
      assert.equal(
        job.environment,
        service === "npm" ? "npm-promotion" : "github-release",
      );
      const effect = steps.find(
        (step) => step.name === "Apply admitted release effect",
      );
      assert.ok(
        effect.run.startsWith(
          `node scripts/release-command.js promote-${service} `,
        ),
        "Wrong service dispatcher",
      );
      assert.ok(
        !steps.some((step) => step.run && step !== effect),
        "Additional promotion command needs explicit authority review",
      );
      assert.equal(steps.find((step) => step.id === "effect").if, "always()");
      assert.equal(
        steps.find((step) => step.id === "effect").with["retention-days"],
        90,
      );
    }
  }
  for (const service of ["npm", "github"]) {
    const job = promotion.jobs[service],
      effect = job.steps.find(
        (step) => step.name === "Apply admitted release effect",
      );
    assert.equal(
      effect.env.PROMOTION_INPUT_INDEX,
      "${{ runner.temp }}/promotion-input.json",
    );
    assert.equal(
      job.outputs["artifact-digest"],
      "${{ steps.effect.outputs.artifact-digest }}",
    );
    assert.equal(
      job.steps.find((step) => step.id === "effect").with["writer-result"],
      "${{ steps." + effect.id + ".outcome }}",
    );
  }
  for (const job of [promotion.jobs.github, promotion.jobs.complete]) {
    assert.equal(
      job.env.NPM_CONTINUATION_ID,
      "${{ needs.npm.outputs.artifact-id }}",
    );
    assert.equal(
      job.env.NPM_CONTINUATION_DIGEST,
      "${{ needs.npm.outputs.artifact-digest }}",
    );
  }
  assert.equal(promotion.jobs.github.env.PROMOTION_PREDECESSOR, "npm");
  assert.equal(
    promotion.jobs.complete.env.PROMOTION_PREDECESSOR,
    "${{ needs.github.outputs.artifact-id && 'github' || 'npm' }}",
  );
  assert.equal(
    promotion.jobs.complete.env.GITHUB_CONTINUATION_DIGEST,
    "${{ needs.github.outputs.artifact-digest }}",
  );
  for (const job of [
    promotion.jobs.complete,
    workflows.get("./.github/workflows/verify-release-completion.yml").jobs
      .observe,
  ]) {
    const observation = job.steps.find((step) =>
      step.run?.startsWith("node scripts/complete-promotion.js "),
    );
    assert.equal(
      observation?.env?.PROMOTION_OBSERVATION_DIRECTORY,
      "${{ runner.temp }}/promotion-observation",
    );
    const upload = job.steps.find((step) =>
      step.uses?.startsWith("./.github/actions/upload-"),
    );
    assert.equal(
      upload?.with.path,
      observation.env.PROMOTION_OBSERVATION_DIRECTORY,
    );
    assert.equal(upload.with["retention-days"], 90);
    assert.equal(upload.if, "always()");
  }
  assert.equal(promotion.jobs.github.if, githubWriterCondition);
  assert.equal(
    promotion.jobs.complete.if,
    admittedWriterCondition,
    "Completion must inspect skipped or failed writers without starting on cancellation",
  );
  assert.ok(
    !promotion.jobs.complete["continue-on-error"],
    "Completion failure must block the workflow",
  );
  const completionSteps = promotion.jobs.complete.steps;
  assert.ok(
    isCompletionGate("promote-release.yml", "complete", completionSteps[0]),
    "Availability completion gate must be unconditional and precede dependency setup",
  );
  assert.deepEqual(promotion.jobs.complete.needs, ["admit", "npm", "github"]);
  assert.deepEqual(promotion.jobs.github.needs, ["admit", "npm"]);
  const staging = workflows.get("./.github/workflows/stage-release.yml");
  for (const name of ["admit", "stage"]) {
    const checkouts = staging.jobs[name].steps.filter((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );
    const [checkout] = checkouts;
    assert.ok(
      checkouts.length === 1 &&
        checkout.with?.ref === "${{ github.sha }}" &&
        !Object.hasOwn(checkout, "if") &&
        !checkout["continue-on-error"],
      `stage-release.yml/${name}: must check out the exact dispatch SHA`,
    );
  }
  for (const [input, key, binding] of [
    [
      "qualification_run",
      "QUALIFICATION_RUN",
      "${{ inputs.qualification_run }}",
    ],
    [
      "qualification_attempt",
      "QUALIFICATION_ATTEMPT",
      "${{ inputs.qualification_attempt }}",
    ],
    ["manifest_sha", "MANIFEST_SHA", "${{ inputs.manifest_sha }}"],
    ["review_json", "REVIEW_JSON", "${{ inputs.review_json }}"],
    ["review_sha", "REVIEW_SHA", "${{ inputs.review_sha }}"],
  ]) {
    assert.equal(staging.on.workflow_dispatch.inputs[input].required, true);
    assert.equal(staging.on.workflow_dispatch.inputs[input].type, "string");
    assert.equal(staging.env[key], binding);
  }
  assert.equal(
    workflows
      .get("./.github/workflows/release-registry.yml")
      .jobs.admit.steps.find((step) =>
        step.uses?.startsWith("actions/checkout@"),
      )?.with?.["fetch-depth"],
    0,
    "Registry stage recovery requires Git history",
  );
  assert.equal(staging.env.STAGE_PHASE, "package");
  assert.deepEqual(Object.keys(staging.jobs).sort(), ["admit", "stage"]);
  assert.deepEqual(staging.jobs.stage.needs, ["admit"]);
  for (const input of [
    "stage_phase",
    "native_stage_run",
    "native_stage_attempt",
    "continuation_review_json",
    "continuation_review_sha",
  ])
    assert.equal(staging.on.workflow_dispatch.inputs[input], undefined);
  const receipt = workflows
    .get("./.github/workflows/ci.yml")
    ?.jobs.acceptance.steps.find(
      (step) => step.with?.path === "${{ steps.proof.outputs.path }}",
    );
  const producer = workflows
    .get("./.github/workflows/qualification.yml")
    ?.jobs.producer.steps.find((step) => step.id === "archive");
  const horizon = receipt?.with?.["retention-days"];
  assert.ok(
    Number.isSafeInteger(horizon) && horizon > 0,
    "PR proof retention horizon is missing",
  );
  assert.equal(
    String(producer?.with?.["retention-days"]).replace(/\s+/gu, ""),
    "${{(inputs.release-mode||inputs.emit-proof)&&" + horizon + "||1}}",
    "PR producer retention must cover the compact reuse-proof horizon",
  );
  let callers = 0;
  // A called workflow may override its own defaults, but cannot exceed the
  // caller's token ceiling. Check nested calls even when their job is skipped.
  const access = (permissions, scope) =>
    permissions === "write-all"
      ? 2
      : permissions === "read-all"
        ? 1
        : ({ none: 0, read: 1, write: 2 }[permissions?.[scope]] ?? 0);
  const checkCalledPermissions = (path, ceiling, trail = []) => {
    assert.ok(!trail.includes(path), `${path}: recursive reusable workflow`);
    const called = workflows.get(path);
    for (const job of Object.values(called.jobs ?? {})) {
      const requested = job.permissions ?? called.permissions ?? ceiling;
      // The sentinel represents every unspecified scope for read-all/write-all;
      // named scopes come from the documents, so newly added scopes are covered.
      const scopes = new Set([
        ...Object.keys(typeof requested === "object" ? requested : {}),
        ...Object.keys(typeof ceiling === "object" ? ceiling : {}),
        "*",
      ]);
      for (const scope of scopes)
        assert.ok(
          access(requested, scope) <= access(ceiling, scope),
          `${path}: reusable workflow permission ${scope} exceeds caller ceiling`,
        );
      if (job.uses?.startsWith("./.github/workflows/"))
        checkCalledPermissions(job.uses, requested, [...trail, path]);
    }
  };
  for (const [path, workflow] of workflows) {
    for (const name of workflow.on?.workflow_run?.workflows ?? [])
      assert.ok(
        [...workflows.values()].some((producer) => producer.name === name),
        `${path}: workflow_run selects an unknown workflow name ${name}`,
      );
    for (const job of Object.values(workflow.jobs ?? {})) {
      pinned(path, job.uses);
      if (job.uses?.startsWith("./")) {
        const called = workflows.get(job.uses);
        assert.ok(
          called?.on?.workflow_call !== undefined,
          `${path}: unknown reusable workflow ${job.uses}`,
        );
        inputs(path, job.with, called.on.workflow_call?.inputs);
        const ceiling = job.permissions ?? workflow.permissions;
        if (ceiling !== undefined) checkCalledPermissions(job.uses, ceiling);
      }
      for (const [index, step] of (job.steps ?? []).entries()) {
        if (step.run) scriptReferences(path, step.run);
        pinned(path, step.uses);
        checkoutRevision(path, step);
        assert.ok(
          !/scripts\/(?:upload-evidence\.js|ci-command\.js upload)/u.test(
            step.run ?? "",
          ),
          `${path}: shell SDK upload lacks action credentials`,
        );
        if (!step.uses?.startsWith("./")) continue;
        const action = actions.get(step.uses);
        assert.ok(action, `${path}: unresolved local action ${step.uses}`);
        inputs(path, step.with, action.inputs);
        if (step.uses === "./.github/actions/upload-evidence") {
          const preceding = job.steps.slice(0, index);
          const setup = preceding.findLastIndex(
            (prior) =>
              (prior.uses === "./.github/actions/setup-producer" ||
                (path === "./.github/workflows/json-quality.yml" &&
                  prior["working-directory"] === "producer" &&
                  prior.run === "npm run install:producer-dependencies")) &&
              !prior["continue-on-error"] &&
              (!Object.hasOwn(prior, "if") ||
                (typeof prior.if === "string" &&
                  !["false", "${{ false }}"].includes(prior.if) &&
                  prior.if === step.if)),
          );
          // Consumer runtime selection is safe: the native uploader retains the
          // producer executable pair instead of invoking the replacement PATH Node.
          assert.ok(
            setup >= 0 &&
              !preceding
                .slice(setup + 1)
                .some(
                  (prior) => prior.uses === "./.github/actions/setup-writer",
                ),
            `${path}: SDK upload requires prior frozen producer dependencies on the same path`,
          );
        }
        if (transferBudgets.has(step.uses)) {
          callers++;
          assert.equal(
            step["timeout-minutes"] * 60000,
            transferBudgets.get(step.uses),
            `${path}: transfer deadline drift`,
          );
        }
      }
    }
  }
  // Resolve the underlying action and its setup before checking its receipt.
  checkQualificationUploads(workflows);
  assert.ok(callers > 0);
  const sources = checkWorkspaceSources(workflows, actions);
  return {
    ...(includeSources ? { sources } : {}),
    workflows: workflows.size,
    localActions: actions.size,
    transferCallers: callers,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const summary = checkWorkflows();
  const violations = checkActionProjections();
  if (violations.length) throw new Error(violations.join("\n"));
  console.log(JSON.stringify(summary));
}
