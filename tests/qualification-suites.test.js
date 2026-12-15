// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { parse } from "yaml";
import { temporaryDirectory } from "./temporary-directory.js";

const { scripts } = JSON.parse(readFileSync("package.json"));
const workflow = (name) =>
  parse(readFileSync(".github/workflows/" + name + ".yml", "utf8"));

test("both qualification paths select NTFS for Windows rewrite fixtures", (t) => {
  const setup = "./.github/actions/setup-producer";
  for (const job of [
    workflow("qualification").jobs.qualification,
    workflow("installed-qualification").jobs.installed,
  ])
    assert.ok(
      job.steps.some(
        (step) =>
          step.uses === setup &&
          !Object.hasOwn(step, "if") &&
          !step["continue-on-error"],
      ),
    );
  const action = parse(readFileSync(setup + "/action.yml", "utf8"));
  const step = action.runs.steps.find((step) => step.id === "windows-scratch");
  assert.equal(step?.if, "runner.os == 'Windows'");
  assert.equal(step.shell, "pwsh");
  assert.ok(!step["continue-on-error"]);
  if (process.platform !== "win32") return;
  const root = temporaryDirectory(t, "windows-qualification-");
  const script = join(root, "select.ps1");
  writeFileSync(script, step.run);
  const fallback = join(root, "Temp");
  mkdirSync(fallback);
  for (const [name, path] of [
    ["existing", root],
    ["fallback", join(root, "missing")],
  ]) {
    const file = join(root, name);
    writeFileSync(file, "");
    const output = execFileSync(
      "pwsh.exe",
      ["-NoProfile", "-NonInteractive", "-File", script],
      {
        env: {
          ...process.env,
          GITHUB_ENV: file,
          LOCALAPPDATA: root,
          TEMP: path,
        },
        windowsHide: true,
        encoding: "utf8",
        timeout: 15000,
      },
    );
    assert.match(output, /Windows rewrite scratch: NTFS/u);
    assert.deepEqual(
      readFileSync(file, "utf8").trim().split(/\r?\n/u),
      name === "existing"
        ? [""]
        : ["TEMP", "TMP", "TMPDIR"].map((key) => key + "=" + fallback),
    );
  }
});

test("each full CI path invokes one producer audit and retains PR dependency review", (t) => {
  const ci = workflow("ci").jobs;
  assert.ok(
    ci.dependencies.steps.some(
      (step) =>
        step.uses?.startsWith("actions/dependency-review-action@") &&
        step.if === "github.event_name == 'pull_request'",
    ),
  );
  const dir = temporaryDirectory(t, "qualification-audit-");
  const npm = join(dir, "npm.mjs");
  // Replace only npm's network-facing boundary and count actual audit requests.
  writeFileSync(
    npm,
    `import { appendFileSync } from 'node:fs';
 import assert from 'node:assert/strict';
 assert.equal(process.argv[2],"audit");
 appendFileSync(process.env.TRACE,"audit\\n");
 console.log(JSON.stringify({auditReportVersion:2,vulnerabilities:{},metadata:{vulnerabilities:{total:0}}}));`,
  );
  for (const path of ["ci", "release-qualification"]) {
    const jobs = workflow(path).jobs;
    assert.equal(jobs.product.uses, "./.github/workflows/qualification.yml");
    const trace = join(dir, path);
    const calls = [
      ...Object.values(jobs),
      workflow("qualification").jobs.producer,
    ].flatMap((job) => job.steps ?? []);
    for (const step of calls) {
      const command = step.run?.trim() ?? "";
      if (!command.startsWith("npm run ")) continue;
      const expanded = scripts[command.slice(8)] ?? "";
      for (const part of [command, ...expanded.split(" && ")]) {
        if (part !== "npm run audit:dependencies") continue;
        assert.equal(step.if, undefined);
        assert.ok(!step["continue-on-error"]);
        const [node, ...args] = scripts["audit:dependencies"].split(" ");
        assert.equal(node, "node");
        execFileSync(process.execPath, args, {
          env: {
            ...process.env,
            JSON_QUALITY_PRODUCER_NODE: process.execPath,
            JSON_QUALITY_PRODUCER_NPM: npm,
            TRACE: trace,
          },
          stdio: "pipe",
        });
      }
    }
    assert.equal(readFileSync(trace, "utf8"), "audit\n", path);
  }
});

test("qualification executes a disjoint serial inventory and defaults new files in both directories to runtime", async (t) => {
  const producer = workflow("qualification").jobs.producer;
  assert.ok(
    producer.steps.some((step) => step.run === "npm run test:producer"),
  );
  const { qualificationTestPartitions, runQualificationSuite } =
    await import("../scripts/qualification-suites.js");
  const all = [
    ...readdirSync("tests")
      .filter((name) => name.endsWith(".test.js"))
      .map((name) => "tests/" + name),
    ...readdirSync("tests/native")
      .filter((name) => name.endsWith(".test.mjs"))
      .map((name) => "tests/native/" + name),
  ];
  const parts = qualificationTestPartitions();
  assert.deepEqual([...parts.producer, ...parts.runtime].sort(), all.sort());
  assert.ok(
    parts.producer.includes("tests/release-workflow-contracts.test.js"),
  );
  assert.ok(parts.runtime.includes("tests/installation.test.js"));
  for (const file of [
    "tests/native-origin-deadline.test.js",
    "tests/native-origins.test.js",
  ])
    assert.ok(parts.runtime.includes(file), file);
  assert.ok(parts.runtime.includes("tests/native/git-qualification.test.mjs"));
  assert.ok(
    all
      .filter((path) => path.startsWith("tests/native/"))
      .every((path) => parts.runtime.includes(path)),
  );
  const cwd = temporaryDirectory(t, "qualification-suites-");
  mkdirSync(join(cwd, "tests/native"), { recursive: true });
  const files = [
    "tests/release-workflow-contracts.test.js",
    "tests/release-new.test.js",
    "tests/native/new.test.mjs",
  ];
  for (const path of files)
    writeFileSync(
      join(cwd, path),
      `import {appendFileSync} from "node:fs"; appendFileSync("trace",${JSON.stringify(path + "\n")});`,
    );
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.GITHUB_STEP_SUMMARY;
  runQualificationSuite("producer", { cwd, env });
  assert.equal(readFileSync(join(cwd, "trace"), "utf8"), files[0] + "\n");
  runQualificationSuite("runtime", { cwd, env });
  assert.deepEqual(
    readFileSync(join(cwd, "trace"), "utf8").trim().split("\n").sort(),
    files.sort(),
  );
});

test("fresh and PR lanes record both measurements before retaining the complete original evidence", () => {
  const steps = workflow("qualification").jobs.qualification.steps;
  const receipt = steps.find((step) => step.id === "receipt");
  const measurement = steps.find((step) =>
    step.run?.includes("bench-orchestration.js"),
  );
  const upload = steps.find((step) => step.with?.name?.startsWith("consumer-"));
  assert.equal(receipt.if, "inputs.release-mode || inputs.emit-proof");
  assert.equal(receipt.env.CI_FRESH, "${{ inputs.release-mode }}");
  assert.equal(receipt.env.JSON_QUALITY_LAYOUT_OUTPUT, upload.with.path);
  assert.ok(
    steps.indexOf(measurement) < steps.indexOf(receipt) &&
      steps.indexOf(receipt) < steps.indexOf(upload),
  );
  for (const [operation, files] of [
    ["check", 30],
    ["format", 50],
  ]) {
    const command = measurement.run
      .split("\n")
      .find((line) =>
        line.includes(
          "--workload " + operation + " --files " + files + " --repetitions 5",
        ),
      );
    assert.ok(
      command?.endsWith(
        '--output "' + upload.with.path + "/perf-" + operation + '.json"',
      ),
    );
    if (operation === "format")
      assert.ok(command.includes("--assert-batching"));
  }
});

test("installed-only reruns consume the original one-day archive, summarize both layouts and fail on lost input", (t) => {
  const { producer, installed } = workflow("installed-qualification").jobs;
  const upload = producer.steps.find((step) => step.id === "archive");
  assert.equal(Number(upload.with["retention-days"]), 1);
  assert.equal(
    installed.steps.some((step) => step.uses?.includes("upload-evidence")),
    false,
  );
  const download = installed.steps.find((step) =>
    step.uses?.endsWith("download-evidence"),
  );
  assert.equal(
    download.with["artifact-id"],
    "${{ needs.producer.outputs.archive-id }}",
  );
  assert.ok(!download["continue-on-error"]);
  const step = installed.steps.find(
    (step) => step.run === "node scripts/qualify-installed.js",
  );
  assert.ok(step);
  const cwd = temporaryDirectory(t, "installed-rerun-");
  mkdirSync(join(cwd, "scripts"));
  // The real launcher must hand both recipients the same archived subject. Avoid network installation here.
  writeFileSync(
    join(cwd, "scripts/qualify-package.js"),
    `
 const args=process.argv.slice(2);
 const value=key=>args[args.indexOf("--"+key)+1];
 if(!value("archive").endsWith("original.tgz")||value("expected-node")!==process.versions.node)process.exit(1);
 console.log(JSON.stringify({layout:value("layout"),status:"passed",noise:"::error::private result"}));
 `,
  );
  const archive = join(cwd, "archive");
  mkdirSync(archive);
  writeFileSync(
    join(archive, "original.tgz.provenance.json"),
    JSON.stringify({ archive: "original.tgz", sourceCommit: "a".repeat(40) }),
  );
  const summary = join(cwd, "summary");
  const run = (attempt) =>
    execFileSync(
      process.execPath,
      [join(process.cwd(), "scripts/qualify-installed.js")],
      {
        cwd,
        encoding: "utf8",
        stdio: "pipe",
        env: {
          ...process.env,
          GITHUB_STEP_SUMMARY: summary,
          GITHUB_RUN_ATTEMPT: String(attempt),
          EXPECTED_SHA: "a".repeat(40),
          EXPECTED_NODE: process.versions.node,
          EXPECTED_NPM: "12",
          CONSUMER_NPM_PATH: "npm",
          ARCHIVE_DIRECTORY: attempt > 2 ? join(cwd, "expired") : archive,
        },
      },
    );
  for (const attempt of [1, 2])
    assert.doesNotMatch(run(attempt), /private result/u);
  assert.throws(() => run(3), /ENOENT|unavailable/u);
  const result = readFileSync(summary, "utf8");
  for (const layout of ["root", "isolated"])
    assert.equal(result.split(layout + " passed").length, 3);
  assert.doesNotMatch(result, /private result/u);
});
