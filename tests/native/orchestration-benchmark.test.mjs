// SPDX-License-Identifier: AGPL-3.0-only
import { budgets } from "../../scripts/qualification-process.js";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { gitReadEnvironment } from "../../src/repository-discovery.js";
import { temporaryDirectory } from "../temporary-directory.js";
import { nativeTemporaryRoot } from "./client.mjs";

const harness = fileURLToPath(
  new URL("../../scripts/bench-orchestration.js", import.meta.url),
);
function benchmark(args, options = {}) {
  return spawnSync(process.execPath, [harness, ...args], {
    encoding: "utf8",
    windowsHide: true,
    timeout: budgets.read,
    ...options,
  });
}

test("benchmark budgets one policy before admitting bulk format workloads", (t) => {
  const unavailable = join(temporaryDirectory(t, "benchmark-cap-"), "missing");
  // Fail as soon as the runner attempts to create a fixture, so the accepted
  // boundary can be observed without allocating a large corpus.
  const options = {
    env: {
      ...process.env,
      TMPDIR: unavailable,
      TEMP: unavailable,
      TMP: unavailable,
    },
  };
  for (const [workload, maximum] of [
    ["format", 4095],
    ["format-preview", 4095],
    ["check", 49999],
    ["normalize", 49999],
  ]) {
    const args = ["--workload", workload, "--files"];
    const excess = benchmark([...args, String(maximum + 1)], options);
    assert.ifError(excess.error);
    assert.equal(excess.status, 1, workload);
    assert.ok(
      excess.stderr.includes(`0..${maximum} JSON documents plus one policy`),
      excess.stderr,
    );
    const accepted = benchmark([...args, String(maximum)], options);
    assert.ifError(accepted.error);
    assert.equal(accepted.status, 1, workload);
    assert.match(accepted.stderr, /ENOENT.+mkdtemp/u);
  }
});

test("benchmark isolates inherited Git authority and records rewrite phases/native identity", async () => {
  const root = await mkdtemp(
      join(nativeTemporaryRoot, "benchmark-git-authority-"),
    ),
    reportPath = join(root, "report.json"),
    git = (...args) =>
      execFileSync("git", ["-C", root, ...args], {
        encoding: "utf8",
        windowsHide: true,
        env: gitReadEnvironment(),
      });
  try {
    git("init", "--quiet", "--template=");
    await writeFile(join(root, "sentinel.txt"), "owned fixture preimage\n");
    git("add", ".");
    git(
      "-c",
      "core.hooksPath=",
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "commit",
      "--quiet",
      "--no-gpg-sign",
      "-m",
      "Fixture",
    );
    const head = git("rev-parse", "HEAD"),
      index = await readFile(join(root, ".git/index"));
    const child = benchmark(
      [
        "--workload",
        "format",
        "--files",
        "1",
        "--changed",
        "1",
        "--repetitions",
        "1",
        "--output",
        reportPath,
      ],
      {
        env: {
          ...process.env,
          GIT_DIR: join(root, ".git"),
          GIT_WORK_TREE: root,
          GIT_INDEX_FILE: join(root, ".git/index"),
        },
      },
    );
    assert.equal(child.status, 0, child.error?.message ?? child.stderr);
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.deepEqual(await readFile(join(root, ".git/index")), index);
    assert.equal(
      await readFile(join(root, "sentinel.txt"), "utf8"),
      "owned fixture preimage\n",
    );
    const report = JSON.parse(await readFile(reportPath, "utf8")),
      sample = report.samples[0];
    assert.equal(sample.terminal.writtenPathCount, "1");
    assert.ok(sample.phases.census["execution-terminal"]);
    assert.ok(sample.phases.rewrite["write-terminal"]);
    assert.match(sample.identity.coreSourceInputsSha256, /^[a-f0-9]{64}$/u);
    assert.deepEqual(sample.identity, report.identities[0].nativeIdentity);
    assert.ok(BigInt(sample.managedPeakBytes) > 0n);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("no-op formatting benchmark requires both permission passes", async (t) => {
  const root = await mkdtemp(join(nativeTemporaryRoot, "benchmark-noop-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const output = join(root, "noop.json");
  const child = benchmark([
    "--workload",
    "format",
    "--files",
    "3",
    "--changed",
    "0",
    "--assert-batching",
    "--repetitions",
    "1",
    "--output",
    output,
  ]);
  assert.equal(child.status, 0, child.error?.message ?? child.stderr);
  const {
    workload,
    samples: [sample],
  } = JSON.parse(await readFile(output, "utf8"));
  assert.equal(workload.maximumDocuments, 4095);
  assert.equal(sample.counts["git-ignore"], 2);
  assert.equal(sample.terminal.writtenPathCount, "0");
});
test("preview benchmark verifies both permission passes and changed candidates without writes", async () => {
  const root = await mkdtemp(join(nativeTemporaryRoot, "benchmark-preview-")),
    output = join(root, "preview.json");
  try {
    const child = benchmark([
      "--workload",
      "format-preview",
      "--files",
      "3",
      "--changed",
      "2",
      "--assert-batching",
      "--repetitions",
      "1",
      "--output",
      output,
    ]);
    assert.equal(child.status, 0, child.error?.message ?? child.stderr);
    const {
      samples: [sample],
    } = JSON.parse(await readFile(output, "utf8"));
    assert.equal(sample.terminal.type, "format-preview-terminal");
    assert.equal(sample.terminal.selectedPathCount, "4");
    assert.equal(sample.terminal.changedPathCount, "2");
    assert.equal(sample.counts["git-ignore"], 2);
    assert.equal(sample.phases.rewrite["format-preview-change"].count, 4);
    assert.equal(sample.phases.rewrite.written, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("failed benchmark retains the common recipe and available environment", async () => {
  const root = await mkdtemp(join(nativeTemporaryRoot, "benchmark-failure-")),
    output = join(root, "failed.json");
  try {
    const child = benchmark([
      "--workload",
      "check",
      "--files",
      "1",
      "--records",
      "3",
      "--repetitions",
      "1",
      "--baseline",
      join(root, "missing"),
      "--output",
      output,
    ]);
    assert.notEqual(child.status, 0);
    const report = JSON.parse(await readFile(output, "utf8"));
    assert.equal(report.status, "failed");
    assert.equal(report.workload.nonJsonRecords, 3);
    assert.equal(report.workload.maximumDocuments, 49999);
    assert.equal(report.workload.warmups, 1);
    assert.match(report.workload.fixtureSha256, /^[a-f0-9]{64}$/u);
    assert.equal(report.environment.node, process.version);
    assert.ok(Array.isArray(report.identities));
    assert.ok(Array.isArray(report.samples));
    assert.ok(report.error.includes("missing"));
    const overCapacity = benchmark(["--workload", "check", "--files", "50000"]);
    assert.notEqual(overCapacity.status, 0);
    assert.match(overCapacity.stderr, /49999 JSON documents plus one policy/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
