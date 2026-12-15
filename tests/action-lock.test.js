// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { cpSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { temporaryDirectory } from "./temporary-directory.js";
import {
  ACTION_CATALOG_PATH,
  checkActionProjections,
  writeActionProjections,
  readActionCatalog,
} from "../scripts/project-action-versions.mjs";

const workflow = ".github/workflows/json-quality.yml";
function projectionFixture(t) {
  const root = temporaryDirectory(t, "action-projection-");
  for (const name of [
    ".github/workflows",
    ".github/actions",
    "docs/release/action-versions.json",
  ])
    cpSync(new URL("../" + name, import.meta.url), join(root, name), {
      recursive: true,
    });
  return root;
}

test("unverified enrollment cannot let the SHA projector overwrite a trial or change other workflows", (t) => {
  const root = projectionFixture(t);
  assert.deepEqual(checkActionProjections(root), []);
  const path = join(root, workflow);
  const original = readFileSync(path, "utf8");
  const checkout = readActionCatalog(root).actions["actions/checkout"];
  const proposed = original.replaceAll(
    "@" + checkout.revision + " # " + checkout.tag,
    "@" + checkout.tag,
  );
  assert.notEqual(original, proposed);
  writeFileSync(path, proposed);
  // A directory occupying the provider path represents interrupted setup.
  // Never synthesize a replacement for a provider-generated lock.
  mkdirSync(join(root, ".github/workflows/actions.lock"));
  assert.match(writeActionProjections(root).join("\n"), /actions\.lock/u);
  assert.equal(readFileSync(path, "utf8"), proposed);
});

import { parse, stringify } from "yaml";
import { checkWorkflows } from "../scripts/check-workflows.js";

test("workspace checkout input aliases cannot be hidden behind lower-case defaults", () => {
  const path = ".github/workflows/ci.yml";
  for (const [key, value] of [
    ["Ref", "${{ job.workflow_sha }}"],
    ["REPOSITORY", "other/project"],
    ["Path", "another-directory"],
    ["Persist-Credentials", true],
  ]) {
    const doc = parse(readFileSync(path, "utf8"));
    const checkout = doc.jobs.acceptance.steps.find((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );
    checkout.with[key] = value;
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(doc) } }),
      /workspace checkout/u,
      key,
    );
  }
});

test("the checker and the projector both include a .yaml caller of a local action", (t) => {
  const root = projectionFixture(t);
  cpSync("package.json", join(root, "package.json"));
  const file = ".github/workflows/additional.yaml";
  const write = (checkout) =>
    writeFileSync(
      join(root, file),
      "name: Additional\non: workflow_dispatch\njobs:\n  run:\n    runs-on: ubuntu-26.04\n    steps:\n" +
        checkout +
        "      - uses: ./.github/actions/setup-producer\n",
    );
  write("");
  assert.deepEqual(checkActionProjections(root), []);
  assert.throws(
    () => checkWorkflows({ root }),
    /additional\.yaml.+workspace checkout/u,
  );
  const pin = readActionCatalog(root).actions["actions/checkout"];
  write(
    "      - uses: actions/checkout@" +
      pin.revision +
      " # " +
      pin.tag +
      "\n        with:\n          persist-credentials: false\n",
  );
  assert.deepEqual(checkActionProjections(root), []);
  const { sources } = checkWorkflows({ root, includeSources: true });
  assert.deepEqual(
    sources.filter((s) => s.workflow === "./" + file),
    [
      {
        workflow: "./" + file,
        job: "run",
        repository: "${{ github.repository }}",
        ref: "${{ github.sha }}",
        actions: ["./.github/actions/setup-producer"],
      },
    ],
  );
});

test("workspace actions follow the reviewed checkout even when the candidate and workflow commits differ", () => {
  for (const [name, job] of [
    ["ci", "acceptance"],
    ["main-qualification", "observe"],
    ["qualification", "qualification"],
    ["release-qualification", "resolve"],
    ["github-release", "archive"],
    ["promote-release", "npm"],
  ]) {
    const path = ".github/workflows/" + name + ".yml";
    const document = parse(
      readFileSync(new URL("../" + path, import.meta.url), "utf8"),
    );
    const steps = document.jobs[job].steps;
    assert.ok(
      steps.some((step) => step.uses?.startsWith("./.github/actions/")),
    );
    const checkout = steps.find((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );
    assert.ok(checkout);
    checkout.with.ref = "${{ job.workflow_sha }}";
    assert.throws(
      () => checkWorkflows({ overrides: { [path]: stringify(document) } }),
      /workspace checkout/u,
      name,
    );
  }
});

import {
  compareTrial,
  replayTrial,
  compareResolvedActions,
  verifyNativeTrial,
} from "../scripts/verify-action-lock.mjs";
const trial = fileURLToPath(
  new URL("./fixtures/action-lock/", import.meta.url),
);
// Independently recorded 2026-12-15 pilot inputs and original pinned bytes.
// Neither the generated lock nor a later Dependabot update defines these pins.
const reviewed = {
  "actions/checkout": {
    tag: "v7.0.1",
    revision: "3d3c42e5aac5ba805825da76410c181273ba90b1",
  },
  "actions/setup-node": {
    tag: "v7.1.0",
    revision: "949feb2413d6458794dcd2491c4babbbce0c15c1",
  },
};
const rollbackSha256 =
  "653b2bd4b3b268ab9fdfc0fd05e5c2fb9a490d0b71e9c9e5f8194cec189ae4e0";

function rollbackFixture(t) {
  const root = temporaryDirectory(t, "action-rollback-");
  mkdirSync(join(root, ".github/actions"), { recursive: true });
  mkdirSync(join(root, "docs/release"), { recursive: true });
  writeFileSync(
    join(root, ACTION_CATALOG_PATH),
    JSON.stringify({ schemaVersion: 1, actions: reviewed }),
  );
  cpSync(join(trial, workflow), join(root, workflow));
  return root;
}

test("generated pilot resolves the two reviewed repository identities and projects back to the exact original workflow", async () => {
  const result = await replayTrial(trial, reviewed);
  assert.equal(result.workflow, workflow);
  assert.equal(result.hosted, false);
  assert.equal(
    result.lockSha256,
    "a00c936c978ded91993b24c70e031345d8aa08f7f7815cb66e3ddf9f4503226e",
  );
  assert.equal(result.rollbackSha256, rollbackSha256);
  assert.deepEqual(result.dependencies, [
    {
      repository: "actions/checkout",
      ownerId: 44036562,
      repoId: 197814629,
      revision: "3d3c42e5aac5ba805825da76410c181273ba90b1",
    },
    {
      repository: "actions/setup-node",
      ownerId: 44036562,
      repoId: 189476904,
      revision: "949feb2413d6458794dcd2491c4babbbce0c15c1",
    },
  ]);
});

test("a later active catalogue advances independently while explicit pilot comparison detects drift", async (t) => {
  const active = rollbackFixture(t);
  const target = join(active, workflow);
  assert.deepEqual(writeActionProjections(active), []);
  assert.equal(
    (await compareTrial(trial, active)).rollbackSha256,
    rollbackSha256,
  );
  const previous = readFileSync(target, "utf8");
  writeFileSync(target, previous + "# subsequent workflow edit\n");
  assert.deepEqual(checkActionProjections(active), []);
  await assert.rejects(
    compareTrial(trial, active),
    /more than the reviewed action references/u,
  );
  writeFileSync(target, previous);
  const catalog = readActionCatalog(active);
  const next = { tag: "v99.1.0", revision: "e".repeat(40) };
  catalog.actions["actions/checkout"] = next;
  writeFileSync(join(active, ACTION_CATALOG_PATH), JSON.stringify(catalog));
  assert.deepEqual(writeActionProjections(active), []);
  assert.deepEqual(checkActionProjections(active), []);
  assert.ok(
    readFileSync(target, "utf8").includes(
      "actions/checkout@" + next.revision + " # " + next.tag,
    ),
  );
  await assert.rejects(compareTrial(trial, active), /direct dependency/u);
  assert.equal(
    (await replayTrial(trial, reviewed)).rollbackSha256,
    rollbackSha256,
  );
});
test("missing graph entries, substituted repositories or new transitive dependencies hold the pilot", () => {
  const lock = join(trial, ".github/workflows/actions.lock");
  const document = parse(readFileSync(lock, "utf8"));
  for (const [change, reason] of [
    [
      (d) => delete d.dependencies["actions/setup-node@v7.1.0"],
      /dependency closure/u,
    ],
    [
      (d) => d.dependencies["actions/setup-node@v7.1.0"].owner_id++,
      /owner identity/u,
    ],
    [
      (d) => d.dependencies["actions/checkout@v7.0.1"].repo_id++,
      /repository identity/u,
    ],
    [
      (d) =>
        (d.dependencies["actions/setup-node@v7.1.0"].commit =
          "sha1-" + "e".repeat(40)),
      /commit changed/u,
    ],
    [
      (d) =>
        (d.dependencies["actions/checkout@v7.0.1"].uses = [
          "unapproved/missing@v1",
        ]),
      /transitive dependencies/u,
    ],
    [
      (d) => (d.workflows[".github/workflows/ci.yml"] = []),
      /enrolled workflow/u,
    ],
  ]) {
    const changed = structuredClone(document);
    change(changed);
    assert.throws(() => compareResolvedActions(changed, reviewed), reason);
  }
  assert.equal(compareResolvedActions(document, reviewed).length, 2);
});
test("native offline coverage cannot claim connected provenance or hosted proof", () => {
  const commands = [];
  // The actual portable binary was exercised separately. No extension,
  // credentials or network are needed to exercise our dispatch decisions.
  const invoke = (name, args, options) => {
    commands.push([name, ...args]);
    assert.equal(options.shell, false);
    return JSON.stringify({
      valid: true,
      cli_version: "v0.5.1",
      lockfile_version: "v0.0.3",
    });
  };
  const local = verifyNativeTrial("--verify-local", trial, invoke);
  assert.equal(local.coverage, true);
  assert.equal(local.provenance, false);
  assert.equal(local.hosted, false);
  assert.deepEqual(commands, [
    [
      "gh",
      "actions-lock",
      "--verify-local",
      "--fail-on-warning",
      "--json=valid",
      workflow,
    ],
  ]);
  const connected = verifyNativeTrial("--verify", trial, invoke);
  assert.equal(connected.provenance, true);
  assert.equal(connected.hosted, false);
  assert.deepEqual(commands[1], [
    "gh",
    "actions-lock",
    "--verify",
    "--fail-on-warning",
    "--json=valid",
    workflow,
  ]);
  for (const mode of [
    "--relock",
    "--ignore-local-actions",
    "--migrate-local-actions",
    undefined,
  ])
    assert.throws(() => verifyNativeTrial(mode, trial, invoke));
  assert.equal(commands.length, 2);
  assert.throws(
    () =>
      verifyNativeTrial("--verify", trial, () => {
        throw new Error("native failed");
      }),
    /Native actions-lock --verify failed/u,
  );
  assert.throws(
    () => verifyNativeTrial("--verify-local", trial, () => '{"valid":false}'),
    /verification failed/u,
  );
});

test("copied pilot rolls back to complete reviewed projections without rewriting the original trial", (t) => {
  const root = rollbackFixture(t);
  const target = join(root, workflow);
  assert.ok(
    checkActionProjections(root).some((message) => message.includes(workflow)),
  );
  assert.deepEqual(writeActionProjections(root), []);
  assert.equal(
    createHash("sha256").update(readFileSync(target)).digest("hex"),
    rollbackSha256,
  );
  assert.deepEqual(checkActionProjections(root), []);
  assert.deepEqual(writeActionProjections(root), []);
});

test("workspace checkout inventory separates caller and producer commits for local actions", () => {
  const { sources } = checkWorkflows({ includeSources: true });
  const fixture = {
    "${{ github.sha }}": "b".repeat(40),
    "${{ job.workflow_sha }}": "c".repeat(40),
  };
  for (const [file, job, expected] of [
    ["ci", "acceptance", "b"],
    ["main-qualification", "observe", "b"],
    ["qualification", "qualification", "b"],
    ["release-qualification", "resolve", "b"],
    ["native-producer", "component", "c"],
    ["github-release", "archive", "b"],
    ["promote-release", "github", "b"],
  ]) {
    const source = sources.find(
      (item) =>
        item.workflow === "./.github/workflows/" + file + ".yml" &&
        item.job === job,
    );
    assert.ok(source.actions.length > 0);
    assert.equal(fixture[source.ref], expected.repeat(40));
  }
});

test("a native verification cannot pass on changing trial bytes", (t) => {
  const root = projectionFixture(t);
  cpSync(trial, root, { recursive: true });
  assert.throws(
    () =>
      verifyNativeTrial("--verify-local", root, () => {
        writeFileSync(join(root, workflow), "changed");
        return JSON.stringify({
          valid: true,
          cli_version: "v0.5.1",
          lockfile_version: "v0.0.3",
        });
      }),
    /Generated trial workflow changed/u,
  );
});

test("the authentic but unenrolled pilot cannot supersede active pins", (t) => {
  const root = projectionFixture(t);
  const target = join(root, workflow);
  cpSync(trial, root, { recursive: true });
  assert.throws(() => checkWorkflows({ root }), /actions\.lock/u);
  const violations = writeActionProjections(root);
  assert.ok(violations.some((v) => v.includes("actions.lock")));
  assert.deepEqual(readFileSync(target), readFileSync(join(trial, workflow)));
});
