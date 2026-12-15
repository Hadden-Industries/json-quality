// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import {
  inspectGovernance,
  observeAcceptanceCheck,
  governance,
  tagRulesMayOverlap,
} from "../scripts/github-governance.js";
test("tag policy overlap admits proven disjoint namespaces and retains uncertain or overlapping rules", () => {
  const rule = (include, exclude = []) => ({
    conditions: { ref_name: { include, exclude } },
  });
  assert.equal(tagRulesMayOverlap(rule(["refs/tags/docs-*"])), false);
  assert.equal(
    tagRulesMayOverlap(
      rule(["~ALL"], ["refs/tags/v*", "refs/tags/release-history-*"]),
    ),
    false,
  );
  assert.equal(tagRulesMayOverlap(rule(["refs/tags/v1.*"])), true);
  assert.equal(tagRulesMayOverlap(rule(["~ALL"], ["refs/tags/v*"])), true);
  assert.equal(tagRulesMayOverlap({}), true);
});
import { readFileSync } from "node:fs";
import { parse, stringify } from "yaml";
import { checkWorkflows } from "../scripts/check-workflows.js";
import {
  checkActionProjections,
  projectActionVersions,
  readActionCatalog,
} from "../scripts/project-action-versions.mjs";
import { checkNativeWorkflowContract } from "../scripts/native-workflow-contract.js";
import { budgets } from "../scripts/qualification-budgets.js";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

test("complete workflow contracts cover every local action and transfer caller", () => {
  const summary = checkWorkflows();
  assert.ok(
    summary.workflows > 0 &&
      summary.localActions > 0 &&
      summary.transferCallers > 0,
  );
});

test("main full qualification grants the permissions required by nested CI acceptance", () => {
  const path = ".github/workflows/main-qualification.yml";
  const main = parse(
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
  );
  assert.equal(main.jobs.full.permissions["pull-requests"], "read");
  delete main.jobs.full.permissions["security-events"];
  assert.throws(
    () => checkWorkflows({ overrides: { [path]: stringify(main) } }),
    /reusable workflow permission/u,
  );
});

test("source and product admission reject explicit YAML false rather than treating it as omission", () => {
  for (const [path, job, command] of [
    [".github/workflows/ci.yml", "policy", "npm run check:source"],
    [
      ".github/workflows/qualification.yml",
      "producer",
      "npm run test:producer",
    ],
  ]) {
    const workflow = parse(
      readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
    );
    workflow.jobs[job].steps.find((step) => step.run === command).if = false;
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(workflow) } }),
      /source gate|remaining qualification/u,
    );
  }
});

test("native admission blocks proof fan-out without making reuse or manual production depend on it", () => {
  const command = "node scripts/native-origins.js check";
  for (const [file, job, condition] of [
    ["ci", "policy", "github.event_name == 'pull_request'"],
    ["release-qualification", "resolve", "inputs.force-fresh"],
  ]) {
    const path = ".github/workflows/" + file + ".yml";
    const workflow = parse(
      readFileSync(new URL("../" + path, import.meta.url), "utf8"),
    );
    const gate = workflow.jobs[job];
    const step = gate.steps.find((entry) => entry.run === command);
    assert.equal(step?.if, condition);
    assert.equal(gate.permissions.checks, "read");
    step["continue-on-error"] = true;
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(workflow) } }),
      /native admission/u,
    );
  }
});

test("native restoration is a blocking prerequisite in every source and packing checkout", () => {
  for (const [file, job] of [
    ["ci", "policy"],
    ["release-qualification", "resolve"],
    ["qualification", "producer"],
    ["qualification", "qualification"],
    ["installed-qualification", "producer"],
  ]) {
    const path = ".github/workflows/" + file + ".yml";
    const workflow = parse(
      readFileSync(new URL("../" + path, import.meta.url), "utf8"),
    );
    const steps = workflow.jobs[job].steps;
    const restore = steps.find(
      (step) => step.run === "node scripts/restore-native.js",
    );
    const check = () =>
      checkWorkflows({ overrides: { [path]: stringify(workflow) } });
    restore.if = false;
    assert.throws(check, /native restoration/u);
    delete restore.if;
    steps.push(...steps.splice(steps.indexOf(restore), 1));
    assert.throws(check, /native restoration/u);
  }
});

test("manual native production rejects a focused profile before checkout or build", () => {
  const load = (name) =>
    parse(
      readFileSync(
        new URL("../.github/workflows/" + name + ".yml", import.meta.url),
        "utf8",
      ),
    );
  const producer = load("native-producer");
  checkNativeWorkflowContract({ producer, wrapper: load("native") });
  const { steps } = producer.jobs.component;
  const [gate] = steps;
  assert.ok(steps.findIndex((step) => step.id === "build") > 0);
  let bash = "bash";
  if (process.platform === "win32") {
    const git = spawnSync("git", ["--exec-path"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 10000,
    });
    assert.equal(git.status, 0);
    bash = resolve(git.stdout.trim(), "../../../bin/bash.exe");
  }
  for (const [production, profile, checks, status] of [
    ["true", "full", "true", 0],
    ["true", "full", "false", 0],
    ["true", "cli-community", "true", 2],
    ["true", "resource-controls", "true", 2],
    ["true", "cli-community", "false", 2],
    ["true", "resource-controls", "false", 2],
    ["false", "cli-community", "true", 0],
    ["false", "resource-controls", "true", 0],
  ]) {
    const result = spawnSync(
      bash,
      ["--noprofile", "--norc", "-eo", "pipefail", "-c", gate.run],
      {
        env: {
          ...process.env,
          BASH_ENV: "",
          PRODUCER_REPOSITORY: governance.repository,
          CALLER_REPOSITORY: governance.repository,
          PRODUCER_SHA: "a".repeat(40),
          CALLER_SHA: "a".repeat(40),
          DESIGNATED_PRODUCTION: production,
          VERIFICATION_PROFILE: profile,
          RUN_CHECKS: checks,
        },
        encoding: "utf8",
        windowsHide: true,
        timeout: 10000,
      },
    );
    assert.ifError(result.error);
    assert.equal(
      result.status,
      status,
      production + " / " + profile + " / " + checks,
    );
    if (status !== 0)
      assert.match(result.stderr, /production requires the full profile/u);
  }
  assert.doesNotMatch(
    producer.jobs.component.env.DESIGNATED_PRODUCTION,
    /verification_profile/u,
  );
});

test("native workflow keeps source-bound production and focused checks distinct from full qualification", () => {
  const load = (name) =>
    parse(
      readFileSync(
        new URL(`../.github/workflows/${name}.yml`, import.meta.url),
        "utf8",
      ),
    );
  const candidate = {
    producer: load("native-producer"),
    wrapper: load("native"),
  };
  checkNativeWorkflowContract(candidate);
  const { wrapper, producer } = candidate;
  assert.equal(wrapper.on.workflow_dispatch.inputs.production.default, false);
  assert.equal(wrapper.on.workflow_call.inputs.production, undefined);
  assert.equal(producer.on.workflow_call.inputs.production, undefined);
  const upload = (workflow, id) =>
    workflow.jobs.component.steps.find((step) => step.id === id);
  assert.equal(upload(producer, "symbols").with["retention-days"], 30);
  const retention = upload(producer, "payload").with["retention-days"];
  assert.match(retention, /&& 90 \|\| 30/u);
  for (const mutate of [
    ({ producer }) => {
      producer.jobs.component.env.DESIGNATED_PRODUCTION =
        producer.jobs.component.env.DESIGNATED_PRODUCTION.replace(
          " }}",
          " && inputs.verification_profile == 'full' }}",
        );
    },
    ({ producer }) => {
      producer.jobs.component.steps.find(
        (step) => step.run === "npm run test:native",
      ).name = "Different provider step";
    },
    ({ producer }) => {
      producer.jobs.component.steps.find(
        (step) => step.run === "node scripts/artifact-upload-binding.js",
      ).if = "success()";
    },
    ({ producer }) => {
      upload(producer, "symbols")["continue-on-error"] = true;
    },
    ({ producer }) => {
      upload(producer, "payload").with["retention-days"] = 90;
    },
    ({ producer }) => {
      upload(producer, "symbols").with["retention-days"] = retention;
    },
    ({ producer }) => {
      producer.jobs.component.permissions = { contents: "write" };
    },
    ({ wrapper }) => {
      wrapper.on.workflow_call.inputs.production = { type: "boolean" };
    },
    ({ producer }) => {
      producer.jobs.component.env.DESIGNATED_PRODUCTION =
        "${{ github.event.inputs.production == 'true' }}";
    },
    ({ producer }) => {
      producer.jobs.component.steps.find(
        (step) => step.run === "npm run check:policy-inputs",
      ).if = "false";
    },
    ({ producer }) => {
      const steps = producer.jobs.component.steps;
      const index = steps.findIndex(
        (step) => step.run === "npm run check:policy-inputs",
      );
      steps.push(...steps.splice(index, 1));
    },
    ({ producer }) => {
      producer.jobs.component.steps.find(
        (step) => step.run === "npm run check:version",
      )["continue-on-error"] = true;
    },
    ({ producer }) => {
      const steps = producer.jobs.component.steps;
      const index = steps.findIndex(
        (step) => step.run === "npm run check:version",
      );
      steps.push(...steps.splice(index, 1));
    },
    ({ producer }) => {
      producer.on.workflow_call.inputs.verification_profile.default =
        "cli-community";
    },
    ({ wrapper }) => {
      wrapper.jobs.native.with.verification_profile = "full";
    },
    ({ producer }) => {
      producer.jobs.component.steps[0].if = "inputs.run_checks";
    },
    ({ producer }) => {
      producer.jobs.component.steps[0].run = "echo admitted";
    },
    ({ producer }) => {
      producer.jobs.component.steps[1].with.ref = "main";
    },
    ({ producer }) => {
      producer.jobs.component.steps[1].with.repository =
        "${{ github.repository }}";
    },
    ({ producer }) => {
      producer.jobs.component.steps[2].run = "echo verified";
    },
    ({ producer }) => {
      producer.jobs.component.steps.find(
        (step) => step.run === "npm run test:native",
      ).if = "inputs.run_checks";
    },
    ({ producer }) => {
      producer.jobs.component.steps.find(
        (step) => step.env?.CLI_COMMUNITY_TEST_NAMES,
      ).run = "npm test";
    },
    ({ producer }) => {
      producer.jobs.component.steps.find(
        (step) => step.env?.CLI_COMMUNITY_TEST_NAMES,
      ).env.CLI_COMMUNITY_TEST_NAMES = ".*";
    },
    ({ producer }) => {
      producer.jobs.component.steps.find(
        (step) => step.env?.CLI_COMMUNITY_TEST_NAMES,
      ).env.CLI_COMMUNITY_TEST_NAMES = "^(invented test)$";
    },
    ({ producer }) => {
      producer.jobs.sanitizers.if = "inputs.run_checks";
    },
    ({ producer }) => {
      producer.jobs.component.steps.find(
        (step) => step.id === "payload",
      ).with.name = "native-qualified";
    },
    ({ producer }) => {
      producer.jobs.component.steps.find(
        (step) => step.env?.ARTIFACT_ID,
      ).env.ARTIFACT_ID = "unverified-id";
    },
  ]) {
    const changed = structuredClone(candidate);
    mutate(changed);
    assert.throws(() => checkNativeWorkflowContract(changed));
  }
});

test("shared qualification rejects caller execution and changes to its immutable data boundary", async (t) => {
  const path = ".github/workflows/json-quality.yml";
  const source = readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const mutations = [
    [
      "executable job container",
      (data) => {
        data.jobs.qualify.container = "caller-controlled-image:latest";
      },
    ],
    [
      "executable job service",
      (data) => {
        data.jobs.qualify.services = {
          caller: { image: "caller-controlled-image:latest" },
        };
      },
    ],
    [
      "candidate dispatcher",
      (data) => {
        data.jobs.qualify.steps.at(-1).run =
          "node candidate/src/qualification-cli.js";
      },
    ],
    [
      "caller dependency install",
      (data) => {
        data.jobs.qualify.steps[5]["working-directory"] = "candidate";
      },
    ],
    [
      "caller-controlled native restore",
      (data) => {
        data.jobs.qualify.steps[7]["working-directory"] = "candidate";
      },
    ],
    [
      "caller credentials in the public native restore",
      (data) => {
        data.jobs.qualify.steps[7].env = { GH_TOKEN: "${{ github.token }}" };
      },
    ],
    [
      "additional caller command",
      (data) => {
        data.jobs.qualify.steps.push({ run: "npm --prefix candidate ci" });
      },
    ],
    [
      "missing immutable input validation",
      (data) => {
        data.jobs.qualify.steps[0].run =
          "git config --global core.autocrlf false";
      },
    ],
    [
      "missing producer identity verification",
      (data) => {
        data.jobs.qualify.steps[2].run = "echo verified";
      },
    ],
    [
      "verification after installation",
      (data) => {
        const steps = data.jobs.qualify.steps;
        [steps[2], steps[5]] = [steps[5], steps[2]];
      },
    ],
    [
      "optional producer verification",
      (data) => {
        data.jobs.qualify.steps[2].if = "false";
      },
    ],
    [
      "ignored producer verification failure",
      (data) => {
        data.jobs.qualify.steps[2]["continue-on-error"] = true;
      },
    ],
    [
      "candidate producer repository",
      (data) => {
        data.jobs.qualify.steps[1].with.repository =
          "${{ inputs.candidate-repository }}";
      },
    ],
    [
      "mutable producer revision",
      (data) => {
        data.jobs.qualify.steps[1].with.ref = "main";
      },
    ],
    [
      "candidate node runtime",
      (data) => {
        data.jobs.qualify.steps[3].with["node-version-file"] =
          "candidate/.node-version";
      },
    ],
    [
      "package manager cache",
      (data) => {
        data.jobs.qualify.steps[3].with["package-manager-cache"] = true;
      },
    ],
    [
      "inherited dispatcher working directory",
      (data) => {
        data.jobs.qualify.defaults.run["working-directory"] = "candidate";
      },
    ],
    [
      "dispatcher working directory override",
      (data) => {
        data.jobs.qualify.steps.at(-1)["working-directory"] = "candidate";
      },
    ],
    [
      "workflow module injection",
      (data) => {
        data.env = { NODE_OPTIONS: "--import ./candidate/preload.js" };
      },
    ],
    [
      "expanded job permissions",
      (data) => {
        data.jobs.qualify.permissions = { contents: "write" };
      },
    ],
    [
      "mutable commit input default",
      (data) => {
        data.on.workflow_call.inputs["candidate-commit-id"].default = "main";
      },
    ],
    [
      "substituted validated identity",
      (data) => {
        data.jobs.qualify.steps[0].env.TRUSTED_COMMIT_ID =
          "${{ inputs.candidate-commit-id }}";
      },
    ],
  ];
  for (const kind of ["trusted", "candidate"]) {
    const checkoutIndex = kind === "trusted" ? 8 : 9;
    for (const [key, value] of [
      ["repository", "${{ job.workflow_repository }}"],
      ["ref", "main"],
      ["path", "producer"],
      ["persist-credentials", true],
    ])
      mutations.push([
        `${kind} checkout ${key}`,
        (data) => {
          data.jobs.qualify.steps[checkoutIndex].with[key] = value;
        },
      ]);
    for (const suffix of ["ROOT", "COMMIT_ID"])
      mutations.push([
        `${kind} substituted ${suffix}`,
        (data) => {
          data.jobs.qualify.steps.at(-1).env[
            `JSON_QUALITY_${kind.toUpperCase()}_${suffix}`
          ] = "candidate";
        },
      ]);
  }
  for (const key of ["NODE_OPTIONS", "NODE_PATH", "GH_TOKEN", "GITHUB_TOKEN"])
    for (const remove of [false, true])
      mutations.push([
        `${key} ${remove ? "inherited" : "injected"}`,
        (data) => {
          const environment = data.jobs.qualify.steps.at(-1).env;
          if (remove) delete environment[key];
          else environment[key] = "caller-controlled";
        },
      ]);
  mutations.push([
    "persisted producer credentials",
    (data) => {
      delete data.jobs.qualify.steps[1].with["persist-credentials"];
    },
  ]);
  for (const [name, change] of mutations)
    await t.test(name, () => {
      const data = parse(source);
      change(data);
      assert.throws(
        () => checkWorkflows({ overrides: { [path]: stringify(data) } }),
        /producer-owned data-only boundary/u,
      );
    });
  const renamed = parse(source);
  for (const step of renamed.jobs.qualify.steps)
    step.name = "Cosmetic step label";
  renamed.on.workflow_call.inputs["candidate-commit-id"].description =
    "Documented immutable candidate identity";
  assert.ok(
    checkWorkflows({ overrides: { [path]: stringify(renamed) } }).workflows > 0,
  );
});

test("workflow contracts reject broken metadata, callers and shared deadline drift", async (t) => {
  const upload = ".github/actions/upload-evidence/action.yml";
  const download = ".github/actions/download-evidence/action.yml";
  const ci = ".github/workflows/ci.yml";
  const qualification = ".github/workflows/qualification.yml";
  const transfer = (data) =>
    data.jobs.producer.steps.find(
      (step) => step.uses === "./.github/actions/upload-evidence",
    );
  for (const [name, path, change, expected] of [
    [
      "explicit false release setup",
      ".github/workflows/stage-release.yml",
      (data) => {
        data.jobs.stage.steps.find(
          (step) => step.uses === "./.github/actions/setup-writer",
        ).if = false;
      },
      /release dependency setup/u,
    ],
    [
      "uploader before dependencies",
      qualification,
      (data) => {
        const steps = data.jobs.producer.steps;
        steps.unshift(...steps.splice(steps.indexOf(transfer(data)), 1));
      },
      /SDK upload requires/u,
    ],
    [
      "skipped source admission",
      ci,
      (data) => {
        data.jobs.policy.steps.find(
          (step) => step.run === "npm run check:source",
        ).if = "false";
      },
      /one blocking source gate/u,
    ],
    [
      "disconnected source admission",
      ci,
      (data) => {
        data.jobs.product.needs = [];
      },
      /one blocking source gate/u,
    ],
    [
      "composite timeout",
      download,
      (data) => {
        data.runs.steps[0]["timeout-minutes"] = 5;
      },
      /composite-step timeout/u,
    ],
    [
      "shell credential boundary",
      upload,
      (data) => {
        data.runs = { using: "composite", steps: [] };
      },
      /native action credentials/u,
    ],
    [
      "missing native entry",
      upload,
      (data) => {
        data.runs.main = "missing.mjs";
      },
      /missing native entry/u,
    ],
    [
      "missing input",
      qualification,
      (data) => {
        delete transfer(data).with.path;
      },
      /missing required input path/u,
    ],
    [
      "undeclared input",
      qualification,
      (data) => {
        transfer(data).with.unknown = "value";
      },
      /undeclared input unknown/u,
    ],
    [
      "deadline drift",
      qualification,
      (data) => {
        transfer(data)["timeout-minutes"] = 1;
      },
      /deadline drift/u,
    ],
    [
      "unknown action",
      qualification,
      (data) => {
        transfer(data).uses = "./.github/actions/missing";
      },
      /unresolved local action/u,
    ],
    [
      "unknown reusable workflow",
      ci,
      (data) => {
        data.jobs.product.uses = "./.github/workflows/missing.yml";
      },
      /unknown reusable workflow/u,
    ],
    [
      "mutable external action",
      ci,
      (data) => {
        data.jobs.policy.steps[0].uses = "actions/checkout@v7";
      },
      /full reviewed SHA/u,
    ],
    [
      "direct shell SDK",
      ci,
      (data) => {
        data.jobs.acceptance.steps.push({
          run: "node scripts/upload-evidence.js upload proof.json 30",
        });
      },
      /shell SDK upload/u,
    ],
  ])
    await t.test(name, () => {
      const data = parse(
        readFileSync(new URL("../" + path, import.meta.url), "utf8"),
      );
      change(data);
      assert.throws(
        () => checkWorkflows({ overrides: { [path]: stringify(data) } }),
        expected,
      );
    });
  const duplicate =
    readFileSync(new URL("../" + ci, import.meta.url), "utf8") +
    "\nname: duplicate\n";
  assert.throws(
    () => checkWorkflows({ overrides: { [ci]: duplicate } }),
    /invalid YAML/u,
  );
});

test("upload entry refuses missing artifact credentials before starting transport", () => {
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(
        new URL(
          "../.github/actions/upload-evidence/action.mjs",
          import.meta.url,
        ),
      ),
    ],
    {
      encoding: "utf8",
      windowsHide: true,
      timeout: budgets.read,
      env: {
        ...process.env,
        ACTIONS_RUNTIME_TOKEN: "",
        ACTIONS_RESULTS_URL: "",
      },
    },
  );
  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    /Artifact uploads require the native JavaScript action runtime/u,
  );
  assert.equal(result.stdout, "");
});

test("governance drift identifies missing protection and expected native check source", async () => {
  const desired = structuredClone(governance);
  const responses = {
    "": {
      ...desired.repositorySettings,
      full_name: desired.repository,
      default_branch: "main",
    },
    "/rulesets?per_page=100&includes_parents=true": [
      { id: 7, name: desired.ruleset.name },
      ...(desired.tagRulesets ?? []).map((rule, index) => ({
        id: 8 + index,
        name: rule.name,
        target: "tag",
        source_type: "Repository",
      })),
    ],
    "/rulesets/7": desired.ruleset,
    "/actions/permissions": desired.actions,
    "/actions/permissions/selected-actions": desired.selectedActions,
    "/actions/permissions/workflow": desired.workflowPermissions,
    "/actions/permissions/fork-pr-contributor-approval": desired.forkApproval,
    "/code-scanning/default-setup": desired.codeqlDefaultSetup,
    "/actions/permissions/artifact-and-log-retention": desired.retention,
  };
  for (const [index, rule] of (desired.tagRulesets ?? []).entries())
    responses[`/rulesets/${8 + index}`] = rule;
  const read = async (path) => {
    assert.ok(Object.hasOwn(responses, path), path);
    return responses[path];
  };
  assert.equal((await inspectGovernance(read)).status, "CONFIGURED");
  desired.ruleset.rules.find(
    (rule) => rule.type === "required_status_checks",
  ).parameters.required_status_checks[0].integration_id = 1;
  assert.deepEqual((await inspectGovernance(read)).differences, ["ruleset"]);
  responses["/rulesets?per_page=100&includes_parents=true"] = [];
  assert.deepEqual((await inspectGovernance(read)).differences, [
    "ruleset",
    "tagRulesets",
  ]);
});

test("signing refs grant owner creation without granting ref replacement or deletion", () => {
  const rules = governance.tagRulesets;
  assert.equal(rules?.length, 2);
  const creation = rules.find((rule) =>
    rule.rules.some(({ type }) => type === "creation"),
  );
  const preservation = rules.find((rule) =>
    rule.rules.some(({ type }) => type === "update"),
  );
  for (const rule of rules) {
    assert.equal(rule.target, "tag");
    assert.equal(rule.enforcement, "active");
    assert.deepEqual(rule.conditions.ref_name, {
      include: ["refs/tags/v*", "refs/tags/release-history-*"],
      exclude: [],
    });
  }
  assert.deepEqual(creation.rules, [{ type: "creation" }]);
  assert.deepEqual(creation.bypass_actors, [
    { actor_type: "User", actor_id: 6131830, bypass_mode: "always" },
  ]);
  assert.deepEqual(preservation.bypass_actors, []);
  assert.deepEqual(preservation.rules, [
    { type: "update" },
    { type: "deletion" },
  ]);
});
function bootstrapFixture() {
  const workflowSha = "a".repeat(40),
    integrationSha = "b".repeat(40);
  const responses = {
    "/actions/workflows/ci.yml/runs?event=pull_request&per_page=100": {
      workflow_runs: [
        {
          id: 10,
          check_suite_id: 20,
          event: "pull_request",
          path: ".github/workflows/ci.yml",
          head_sha: "c".repeat(40),
          conclusion: "failure",
          repository: { full_name: governance.repository },
          head_repository: { full_name: governance.repository },
        },
      ],
    },
    "/actions/runs/10/jobs?filter=latest&per_page=100": {
      total_count: 1,
      jobs: [
        {
          run_id: 10,
          name: "CI / acceptance",
          conclusion: "failure",
          check_run_url: `https://api.github.com/repos/${governance.repository}/check-runs/30`,
        },
      ],
    },
    "/check-runs/30": {
      id: 30,
      name: "CI / acceptance",
      head_sha: integrationSha,
      conclusion: "failure",
      app: { id: governance.actionsAppId },
      check_suite: { id: 20 },
    },
    [`/contents/.github/workflows/ci.yml?ref=${integrationSha}`]: {
      sha: workflowSha,
    },
  };
  return {
    workflowSha,
    responses,
    read: async (path) => {
      if (!Object.hasOwn(responses, path))
        throw new Error(`Unexpected read: ${path}`);
      return responses[path];
    },
  };
}

test("failed native acceptance can bootstrap protection without admitting a failed merge", async () => {
  const fixture = bootstrapFixture();
  assert.deepEqual(
    await observeAcceptanceCheck(fixture.read, fixture.workflowSha),
    { runId: 10, checkId: 30 },
  );
  const checks = governance.ruleset.rules.find(
    (rule) => rule.type === "required_status_checks",
  ).parameters;
  assert.equal(checks.strict_required_status_checks_policy, true);
  assert.deepEqual(checks.required_status_checks, [
    { context: "CI / acceptance", integration_id: governance.actionsAppId },
  ]);
});

test("check bootstrap refuses foreign producers, changed workflows and incomplete inventory", async (t) => {
  for (const [name, change] of [
    ["foreign App", (r) => (r["/check-runs/30"].app.id = 1)],
    ["foreign suite", (r) => (r["/check-runs/30"].check_suite.id = 1)],
    ["wrong check name", (r) => (r["/check-runs/30"].name = "other")],
    [
      "changed workflow",
      (r) =>
        (r[`/contents/.github/workflows/ci.yml?ref=${"b".repeat(40)}`].sha =
          "d".repeat(40)),
    ],
    [
      "fork source",
      (r) =>
        (r[
          "/actions/workflows/ci.yml/runs?event=pull_request&per_page=100"
        ].workflow_runs[0].head_repository.full_name = "elsewhere/fork"),
    ],
    [
      "truncated jobs",
      (r) =>
        (r["/actions/runs/10/jobs?filter=latest&per_page=100"].total_count = 2),
    ],
    [
      "foreign check URL",
      (r) =>
        (r[
          "/actions/runs/10/jobs?filter=latest&per_page=100"
        ].jobs[0].check_run_url =
          "https://api.github.com/repos/elsewhere/fork/check-runs/30"),
    ],
  ])
    await t.test(name, async () => {
      const fixture = bootstrapFixture();
      change(fixture.responses);
      await assert.rejects(
        observeAcceptanceCheck(fixture.read, fixture.workflowSha),
        { code: "ERR_ASSERTION" },
      );
    });
});

test("workflow admission rejects a disabled main verdict and missing ready updates", () => {
  for (const [file, mutate] of [
    ["ci.yml", (w) => w.on.pull_request.types.splice(2, 1)],
    ["ci.yml", (w) => (w.jobs.acceptance.if = "success()")],
    ["main-qualification.yml", (w) => (w.jobs.qualified.steps[0].if = false)],
    [
      "main-qualification.yml",
      (w) => (w.jobs.qualified.steps[0].name = "Qualify main"),
    ],
    [
      "main-qualification.yml",
      (w) => (w.jobs.qualified["continue-on-error"] = true),
    ],
    ["main-qualification.yml", (w) => (w.jobs.observe.outputs.mode = "REUSED")],
    ["candidate-retention.yml", (w) => (w.jobs.retain.if = "always()")],
  ]) {
    const path = ".github/workflows/" + file;
    const doc = parse(
      readFileSync(new URL("../" + path, import.meta.url), "utf8"),
    );
    mutate(doc);
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(doc) } }),
      /qualification contract/u,
    );
  }
});

test("review-ready updates and skip-resistant acceptance remain explicit", () => {
  const read = (name) =>
    parse(
      readFileSync(
        new URL(`../.github/workflows/${name}`, import.meta.url),
        "utf8",
      ),
    );
  const ci = read("ci.yml");
  assert.ok(
    ci.jobs.policy.steps.some((step) => step.run === "npm run check:source"),
  );
  assert.deepEqual(ci.on.pull_request, {
    branches: ["main"],
    types: ["opened", "reopened", "synchronize", "ready_for_review"],
  });
  assert.deepEqual(Object.keys(ci.on).sort(), [
    "pull_request",
    "workflow_call",
  ]);
  assert.equal(ci.jobs.acceptance.if, "always()");
  assert.equal(
    ci.jobs.policy.if,
    "github.event_name != 'pull_request' || github.event.pull_request.draft == false",
  );
  assert.deepEqual(ci.concurrency, {
    group:
      "deliberate-ci-${{ github.event.pull_request.number || github.run_id }}",
    "cancel-in-progress": "${{ github.event_name == 'pull_request' }}",
  });
  const guard = ci.jobs.acceptance.steps[0];
  assert.equal(
    guard.if,
    "github.event_name == 'pull_request' && github.event.pull_request.draft",
  );
  assert.match(guard.run, /exit 1/u);
  assert.deepEqual(ci.jobs.acceptance.needs, [
    "policy",
    "product",
    "native",
    "dependencies",
    "codeql",
  ]);
  assert.deepEqual(Object.keys(read("qualification.yml").on), [
    "workflow_call",
  ]);
  const main = read("main-qualification.yml");
  assert.equal(
    main.jobs.full.if,
    "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && (inputs.verification_profile || 'full') == 'full'",
  );
  assert.equal(main.jobs.full.uses, "./.github/workflows/ci.yml");
  assert.equal(
    main.jobs.observe.outputs.mode,
    "${{ steps.decision.outputs.mode }}",
  );
  assert.equal(
    main.jobs.observe.steps.find((s) => s.id === "decision").run,
    "node scripts/ci-command.js observe",
  );
  const gate = main.jobs.qualified;
  assert.equal(
    gate.if,
    "always() && (github.event_name == 'push' || inputs.verification_profile != 'installed-only')",
  );
  assert.deepEqual(gate.needs, ["host", "observe", "full"]);
  const [step] = gate.steps;
  assert.equal(
    step.name,
    "Qualify main (${{ needs.observe.outputs.mode || 'dispatch' }})",
  );
  assert.deepEqual(step.env, {
    EVENT: "${{ github.event_name }}",
    NEEDS_JSON: "${{ toJSON(needs) }}",
  });
  const program = step.run
    .trim()
    .match(/^node --input-type=module -e '(.+)'$/u)[1];
  const invoke = (event, needs) =>
    spawnSync(process.execPath, ["--input-type=module", "-e", program], {
      env: { ...process.env, EVENT: event, NEEDS_JSON: JSON.stringify(needs) },
      windowsHide: true,
    });
  const push = {
    host: { result: "success" },
    observe: { result: "success", outputs: { mode: "REUSED" } },
    full: { result: "skipped" },
  };
  assert.equal(invoke("push", push).status, 0);
  for (const mode of [undefined, "FULL_REQUIRED", "FULL", "UNKNOWN"]) {
    const changed = structuredClone(push);
    changed.observe.outputs.mode = mode;
    assert.equal(invoke("push", changed).status, 1);
  }
  for (const name of ["host", "observe"]) {
    const changed = structuredClone(push);
    changed[name].result = "failure";
    assert.equal(invoke("push", changed).status, 1);
  }
  const manual = {
    host: { result: "skipped" },
    observe: { result: "skipped" },
    full: { result: "success" },
  };
  assert.equal(invoke("workflow_dispatch", manual).status, 0);
  manual.full.result = "skipped";
  assert.equal(invoke("workflow_dispatch", manual).status, 1);
  assert.match(
    read("candidate-retention.yml").jobs.retain.if,
    /github\.event\.workflow_run\.event == 'push'/u,
  );
  const checks = governance.ruleset.rules.find(
    (rule) => rule.type === "required_status_checks",
  ).parameters;
  assert.equal(checks.strict_required_status_checks_policy, true);
  assert.deepEqual(checks.required_status_checks, [
    { context: "CI / acceptance", integration_id: 15368 },
  ]);
  assert.deepEqual(governance.ruleset.bypass_actors, []);
});

test("workflow contracts reject a well-formed Action SHA outside the catalog", () => {
  const path = ".github/workflows/ci.yml";
  const sha = readActionCatalog().actions["actions/checkout"].revision;
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const changed = source.replace(
    `actions/checkout@${sha}`,
    `actions/checkout@${"0".repeat(40)}`,
  );
  assert.notEqual(changed, source);
  assert.throws(
    () => checkWorkflows({ overrides: { [path]: changed } }),
    /actions\/checkout drifts from docs\/release\/action-versions\.json/u,
  );
});

test("Action projections keep subpaths and release comments on CRLF files", () => {
  const { actions } = readActionCatalog();
  const { revision, tag } = actions["github/codeql-action"];
  const stale = `steps:\r\n  - uses: github/codeql-action/init@${"0".repeat(40)} # v1\r\n  - uses: ./.github/actions/setup-producer\r\n`;
  const file = "fixture.yml";
  const projected = projectActionVersions(stale, {
    file,
    actions,
    write: true,
  });
  assert.equal(
    projected.source,
    stale.replace(`${"0".repeat(40)} # v1`, `${revision} # ${tag}`),
  );
  assert.deepEqual(
    projectActionVersions(projected.source, { file, actions }).violations,
    [],
  );
  assert.deepEqual(checkActionProjections(), []);
});
