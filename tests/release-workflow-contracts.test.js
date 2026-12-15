// SPDX-License-Identifier: AGPL-3.0-only
/** Exercise the real workflow validator with provider-valid bootstrap regressions. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { parse, stringify } from "yaml";
import { checkWorkflows } from "../scripts/check-workflows.js";

const read = (path) =>
  parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

test("every acknowledged role requires its intended upload guard", () => {
  for (const [file, job, id] of [
    ["ci", "acceptance", "proofUpload"],
    ["main-qualification", "host", "probe"],
    ["qualification", "producer", "archive"],
    ["qualification", "qualification", "laneUpload"],
    ["qualification", "qualification", "consumer"],
    ["release-qualification", "resolve", "archive"],
    ["release-qualification", "security", "securityUpload"],
    ["release-registry", "registry", "registryUpload"],
    ["release-registry", "security", "securityUpload"],
    ["release-registry", "qualified", "publicUpload"],
  ]) {
    const path = ".github/workflows/" + file + ".yml";
    const document = read(path);
    document.jobs[job].steps.find((step) => step.id === id).if = false;
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
      /upload (guard|acknowledgement)/u,
      file + " " + id,
    );
  }
});

test("manual retention defaults to a bounded read-only storage report", () => {
  const path = ".github/workflows/candidate-retention.yml";
  const flow = read(path);
  for (const change of [
    (f) => (f.on.workflow_dispatch.inputs.operation.default = "apply"),
    (f) => (f.jobs.storage.permissions.actions = "write"),
    (f) =>
      (f.jobs.storage.steps.at(-1).run =
        "node scripts/candidate-retention.js --apply"),
    (f) => (f.jobs.retain.if = f.jobs.retain.if.replace("'apply'", "'report'")),
    (f) => (f.jobs.retain.if += " || inputs.operation == 'report'"),
    (f) => (f.jobs.storage.if = "always() || " + f.jobs.storage.if),
  ]) {
    const doc = structuredClone(flow);
    change(doc);
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(doc) } }),
      /storage report/u,
    );
  }
});

test("the release mutation queue keeps pending work without cancelling live writers", () => {
  for (const name of [
    "release-qualification",
    "stage-release",
    "github-release",
    "promote-release",
    "candidate-retention",
  ]) {
    const path = ".github/workflows/" + name + ".yml";
    const flow = read(path);
    assert.deepEqual(flow.concurrency, {
      group: "json-quality-release-mutation",
      "cancel-in-progress": false,
      queue: "max",
    });
    for (const change of [
      (f) => delete f.concurrency.queue,
      (f) => (f.concurrency.group = "other"),
      (f) => (f.concurrency["cancel-in-progress"] = true),
      (f) => (Object.values(f.jobs)[0].concurrency = { ...flow.concurrency }),
    ]) {
      const doc = structuredClone(flow);
      change(doc);
      assert.throws(
        () => checkWorkflows({ overrides: { [path]: stringify(doc) } }),
        /release mutation queue/u,
      );
    }
  }
});

test("release setup admits the maintained producer and narrow writer", () => {
  assert.ok(checkWorkflows().localActions >= 5);
});

for (const action of ["setup-producer", "setup-writer"])
  test(`${action} rejects disabled, replaced or late producer toolchains`, async (t) => {
    const path = `.github/actions/${action}/action.yml`;
    for (const [name, change] of [
      [
        "disabled Node selection",
        (steps) =>
          (steps.find((s) => s.uses?.startsWith("actions/setup-node@")).if =
            false),
      ],
      [
        "different Node pin",
        (steps) =>
          (steps.find((s) => s.uses?.startsWith("actions/setup-node@")).with[
            "node-version-file"
          ] = "consumer/.node-version"),
      ],
      [
        "disabled Python selection",
        (steps) =>
          (steps.find((s) => s.uses?.startsWith("actions/setup-python@")).if =
            false),
      ],
      [
        "different Python pin",
        (steps) =>
          (steps.find((s) => s.uses?.startsWith("actions/setup-python@")).with[
            "python-version-file"
          ] = "consumer/.python-version"),
      ],
      [
        "disabled npm selection",
        (steps) =>
          (steps.find((s) =>
            s.run?.includes("scripts/qualification-process.js producer-npm"),
          ).if = false),
      ],
      [
        "soft failed npm selection",
        (steps) =>
          (steps.find((s) =>
            s.run?.includes("scripts/qualification-process.js producer-npm"),
          )["continue-on-error"] = true),
      ],
      [
        "missing npm selection",
        (steps) =>
          steps.splice(
            steps.findIndex((s) =>
              s.run?.includes("scripts/qualification-process.js producer-npm"),
            ),
            1,
          ),
      ],
      [
        "registry read before npm selection",
        (steps) =>
          steps.splice(2, 0, {
            run: "npm view @hadden-industries/json-quality version",
            shell: "bash",
          }),
      ],
      [
        "runtime replacement after npm selection",
        (steps) =>
          steps.push({
            uses: steps.find((s) => s.uses?.startsWith("actions/setup-node@"))
              .uses,
            with: { "node-version": "22.13.0", "package-manager-cache": false },
          }),
      ],
    ])
      await t.test(name, () => {
        const document = read(path);
        change(document.runs.steps);
        assert.throws(
          () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
          /toolchain/u,
        );
      });
  });

test("producer graph installation cannot be explicitly disabled or softened", () => {
  const path = ".github/actions/setup-producer/action.yml";
  for (const change of [
    (step) => (step.if = false),
    (step) => (step["continue-on-error"] = true),
  ]) {
    const document = read(path);
    change(
      document.runs.steps.find(
        (step) => step.run === "npm run install:producer-dependencies",
      ),
    );
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
      /frozen dependencies/u,
    );
  }
});

test("qualification uploads bind each digest to the matching output and original check", () => {
  const path = ".github/workflows/qualification.yml";
  const document = read(path);
  const lane = document.jobs.qualification;
  const notice = lane.steps.find((step) =>
    step.env?.PRODUCER_ARTIFACT_ROLE?.startsWith("ci-lane-"),
  );
  assert.ok(notice, "Missing lane upload notice");
  notice.env.PRODUCER_ARTIFACT_DIGEST =
    "${{ steps.consumer.outputs.artifact-digest }}";
  assert.throws(
    () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
    /upload acknowledgement/u,
  );
  const ci = ".github/workflows/ci.yml";
  const workflow = read(ci);
  delete workflow.jobs.acceptance.permissions.checks;
  assert.throws(
    () => checkWorkflows({ overrides: { [ci]: stringify(workflow) } }),
    /checks: read/u,
  );
});

test("writer evidence loss and disabled completion cannot leave a green operation", () => {
  for (const [workflow, name] of [
    ["stage-release.yml", "stage"],
    ["github-release.yml", "archive"],
    ["promote-release.yml", "npm"],
    ["promote-release.yml", "github"],
  ]) {
    const path = `.github/workflows/${workflow}`;
    const document = read(path);
    document.jobs[name].steps.find(
      (step) => step.uses === "./.github/actions/upload-writer-evidence",
    )["continue-on-error"] = true;
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
      /publisher evidence/u,
    );
  }
  const path = ".github/workflows/promote-release.yml";
  for (const change of [
    (job) => {
      job.if = false;
    },
    (job) => {
      job["continue-on-error"] = true;
    },
    (job) => {
      job.steps[0].if = false;
    },
    (job) => {
      job.steps[0]["continue-on-error"] = true;
    },
    (job) => {
      job.steps[0].env.NEEDS_JSON = "{}";
    },
  ]) {
    const document = read(path);
    change(document.jobs.complete);
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
      /Completion|completion|dependency setup/u,
    );
  }
});

test("read-only release consumers cannot use npm before their dependency setup", () => {
  for (const [workflow, job, setup] of [
    ["release-qualification.yml", "resolve", "setup-producer"],
    ["release-qualification.yml", "security", "setup-producer"],
    ["release-registry.yml", "admit", "setup-producer"],
    ["release-registry.yml", "registry", "setup-producer"],
    ["release-registry.yml", "security", "setup-producer"],
    ["prepare-release-history.yml", "prepare", "setup-producer"],
    ["verify-release-completion.yml", "observe", "setup-writer"],
  ]) {
    const path = `.github/workflows/${workflow}`;
    const document = read(path);
    const steps = document.jobs[job].steps;
    const index = steps.findIndex(
      (step) => step.uses === `./.github/actions/${setup}`,
    );
    const [original] = steps.splice(index, 1);
    steps.splice(steps.findIndex((step) => step.run) + 1, 0, original);
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
      /follow dependency setup/u,
      `${workflow}/${job}`,
    );
  }
});

test("release writers and their effect steps cannot be disabled or softened", () => {
  for (const [workflow, name] of [
    ["stage-release.yml", "stage"],
    ["github-release.yml", "archive"],
    ["promote-release.yml", "npm"],
    ["promote-release.yml", "github"],
  ])
    for (const change of [
      (job) => (job.if = false),
      (job) => (job["continue-on-error"] = true),
      (job) => {
        job.steps = job.steps.filter(
          (step) => step.name !== "Apply admitted release effect",
        );
      },
      (job) =>
        (job.steps.find(
          (step) => step.name === "Apply admitted release effect",
        ).if = false),
      (job) =>
        (job.steps.find(
          (step) => step.name === "Apply admitted release effect",
        )["continue-on-error"] = true),
    ]) {
      const path = `.github/workflows/${workflow}`;
      const document = read(path);
      change(document.jobs[name]);
      assert.throws(
        () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
        /writer|effect/u,
        `${workflow}/${name}`,
      );
    }
});

test("staging cannot relabel a qualification attempt as the writer attempt", () => {
  const path = ".github/workflows/stage-release.yml";
  for (const field of [
    "QUALIFICATION_ATTEMPT",
    "QUALIFICATION_RUN",
    "MANIFEST_SHA",
  ]) {
    const document = read(path);
    document.env[field] = "${{ github.run_attempt }}";
    assert.throws(() =>
      checkWorkflows({ overrides: { [path]: stringify(document) } }),
    );
  }
});

test("every staging job must check out the exact dispatch SHA", () => {
  const path = ".github/workflows/stage-release.yml";
  for (const name of ["admit", "stage"]) {
    for (const change of [
      (step) => {
        delete step.with.ref;
      },
      (step) => {
        step.with.ref = "main";
      },
      (step) => {
        step.if = false;
      },
    ]) {
      const document = read(path);
      const checkout = document.jobs[name].steps.find((step) =>
        step.uses?.startsWith("actions/checkout@"),
      );
      change(checkout);
      assert.throws(
        () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
        /must check out the exact dispatch SHA/u,
        name,
      );
    }
  }
});

test("protected writers require unsoftened read-only history admission", () => {
  const path = ".github/workflows/stage-release.yml";
  for (const change of [
    (admit) => {
      admit.permissions["id-token"] = "write";
    },
    (admit) => {
      admit.steps = admit.steps.filter((step) => step.id !== "admission");
    },
    (admit) => {
      admit.steps.find((step) => step.id === "admission").if = false;
    },
    (admit) => {
      admit.steps.find((step) => step.id === "admission")["continue-on-error"] =
        true;
    },
  ]) {
    const document = read(path);
    change(document.jobs.admit);
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
      /read-only release admission/u,
    );
  }
});

test("archival fails when its required writer is skipped or unsuccessful", () => {
  const path = ".github/workflows/github-release.yml";
  const document = read(path);
  const gate = document.jobs.complete;
  assert.ok(gate, "Missing independent archive completion");
  const explicit = ".github/workflows/verify-archive-completion.yml";
  const observer = read(explicit);
  observer.jobs.observe.if = false;
  assert.throws(
    () => checkWorkflows({ overrides: { [explicit]: stringify(observer) } }),
    /Archive result/u,
  );
  const command = /^node --input-type=module -e '(.+)'$/u.exec(
    gate.steps[0].run.trim(),
  )[1];
  for (const result of ["success", "skipped", "failure", "cancelled"]) {
    const observed = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", command],
      {
        env: {
          ...process.env,
          NEEDS_JSON: JSON.stringify({ archive: { result } }),
        },
      },
    );
    assert.equal(observed.status, result === "success" ? 0 : 1);
  }
  for (const change of [
    (job) => {
      job.if = false;
    },
    (job) => {
      job.steps[0].if = false;
    },
    (job) => {
      job.steps[0]["continue-on-error"] = true;
    },
    (job) => job.steps.splice(3, 1),
    (job) => (job.permissions.contents = "write"),
    (job) => (job.permissions["id-token"] = "write"),
    (job) => (job.environment = "github-archival"),
  ]) {
    const modified = read(path);
    change(modified.jobs.complete);
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(modified) } }),
      /Archive result/u,
    );
  }
});

test("availability completion executes its actual result gate before acquiring evidence", () => {
  const workflow = read(".github/workflows/promote-release.yml");
  const steps = workflow.jobs.complete.steps;
  const index = steps.findIndex(
    (step) => step.name === "Require successful selected availability writers",
  );
  assert.ok(index >= 0, "An explicitly skipped writer must fail completion");
  assert.ok(
    index <
      steps.findIndex(
        (step) => step.uses === "./.github/actions/setup-producer",
      ),
  );
  const gate = steps[index];
  assert.equal(gate.env.NEEDS_JSON, "${{ toJSON(needs) }}");
  assert.equal(gate.if, undefined);
  const code = /^node --input-type=module -e '([\s\S]+)'\s*$/u.exec(
    gate.run,
  )?.[1];
  assert.ok(code);
  for (const [availability, npm, github, success] of [
    ["npm-and-github", "success", "success", true],
    ["npm-only", "success", "skipped", true],
    ["npm-and-github", "success", "skipped", false],
    ["npm-and-github", "skipped", "skipped", false],
    ["npm-and-github", "failure", "skipped", false],
    ["npm-and-github", "success", "failure", false],
    ["npm-only", "success", "success", false],
    ["", "success", "skipped", false],
  ]) {
    const needs = {
      admit: { result: "success" },
      npm: { result: npm, outputs: { availability } },
      github: { result: github },
    };
    const result = spawnSync(
      process.execPath,
      ["--input-type=module", "--eval", code],
      {
        env: { ...process.env, NEEDS_JSON: JSON.stringify(needs) },
        encoding: "utf8",
        windowsHide: true,
        timeout: 10000,
      },
    );
    assert.equal(result.error, undefined);
    assert.equal(result.status === 0, success, result.stderr);
  }
});

test("composite action dependencies resolve completely and cannot hide transfer deadlines", () => {
  const path = ".github/actions/setup-writer/action.yml";
  for (const step of [
    { uses: "./.github/actions/missing" },
    { uses: "./.github/actions/setup-writer" },
    {
      uses: "./.github/actions/download-evidence",
      with: { "artifact-id": "17", path: "retained" },
    },
  ]) {
    const document = read(path);
    document.runs.steps.push(step);
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
      /local action|recursive|workflow step/u,
    );
  }
});

test("workflow callers reject unresolved local paths and mistyped literal inputs", () => {
  const path = ".github/workflows/release-qualification.yml";
  for (const change of [
    (doc) => {
      doc.jobs.resolve.steps.push({ uses: "./missing-action" });
    },
    (doc) => {
      doc.jobs.product.with["release-mode"] = "false";
    },
    (doc) => {
      doc.jobs.product.with.version = 102;
    },
  ]) {
    const document = read(path);
    change(document);
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
      /local action|input type/u,
    );
  }
});
