// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync, execSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join, sep } from "node:path";
import test from "node:test";
import { Worker } from "node:worker_threads";
import { observePerformanceChildren } from "../scripts/performance-children.js";
import { gitReadEnvironment } from "../src/repository-discovery.js";
import { temporaryDirectory } from "./temporary-directory.js";

const rootCommand = ["rev-parse", "--show-prefix", "--is-inside-work-tree"],
  censusCommand = ["ls-files", "--stage", "-z"],
  ignoreCommand = [
    "check-ignore",
    "--stdin",
    "-z",
    "--no-index",
    "--verbose",
    "--non-matching",
  ];

function digest(bytes) {
  return {
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

async function git(
  root,
  args,
  chunks = null,
  cwd = root,
  env = gitReadEnvironment(),
) {
  const child = spawn("git", ["-C", root, ...args], {
    cwd,
    env,
    stdio: [chunks ? "pipe" : "ignore", "pipe", "pipe"],
  });
  child.stdout.resume();
  child.stderr.resume();
  if (chunks) {
    child.stdin.cork();
    for (const chunk of chunks) child.stdin.write(chunk);
    child.stdin.end();
  }
  return once(child, "close");
}

test("the performance observer binds Git commands to the canonical fixture and actual stdin", async (t) => {
  const scratch = temporaryDirectory(t, "json-quality-performance-children-"),
    root = join(scratch, "fixture"),
    alias = join(scratch, "alias"),
    other = join(scratch, "other");
  mkdirSync(root);
  mkdirSync(other);
  symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir");
  for (const cwd of [root, other])
    execFileSync("git", ["init", "--quiet"], {
      cwd,
      env: gitReadEnvironment(),
    });
  const full = Buffer.from(
      [
        ".json-quality.json",
        ...Array.from(
          { length: 50 },
          (_, index) => String(index).padStart(6, "0") + ".json",
        ),
        "",
      ].join("\0"),
    ),
    partial = Buffer.from("000000.json\u0000"),
    observations = [],
    restore = observePerformanceChildren(
      alias,
      performance.now(),
      observations,
    );
  try {
    assert.deepEqual(await git(alias, rootCommand, [], root), [0, null]);
    assert.deepEqual(await git(root, censusCommand, null, alias), [0, null]);
    assert.deepEqual(
      await git(alias, ignoreCommand, [full.subarray(0, 7), full.subarray(7)]),
      [1, null],
    );
    assert.deepEqual(await git(root, ignoreCommand, [partial]), [1, null]);
    assert.deepEqual(await git(root, ignoreCommand), [1, null]);
    assert.deepEqual(await git(other, rootCommand, [], root), [0, null]);
    assert.deepEqual(await git(root, rootCommand, [], other), [0, null]);
    assert.deepEqual(
      await git(root, rootCommand, [], root, {
        ...gitReadEnvironment(),
        GIT_OPTIONAL_LOCKS: "1",
      }),
      [0, null],
    );
    assert.deepEqual(
      await git(root, ["rev-parse", "--is-inside-work-tree"], [], root),
      [0, null],
    );
  } finally {
    restore();
  }
  const [discovery, census, complete, shortened, missing, ...others] =
    observations;
  assert.deepEqual(discovery.command, [
    "git",
    "-C",
    "<fixture>",
    ...rootCommand,
  ]);
  assert.equal(discovery.role, "git-root");
  assert.deepEqual(discovery.input, digest(Buffer.alloc(0)));
  assert.deepEqual(census.command, [
    "git",
    "-C",
    "<fixture>",
    ...censusCommand,
  ]);
  assert.equal(census.role, "git-census");
  assert.equal(census.input, null);
  for (const record of [complete, shortened, missing]) {
    assert.equal(record.role, "git-ignore");
    assert.deepEqual(record.command, [
      "git",
      "-C",
      "<fixture>",
      ...ignoreCommand,
    ]);
    assert.equal(record.code, 1);
    assert.equal(record.signal, null);
    assert.ok(record.startMs >= 0 && record.durationMs >= 0);
  }
  assert.deepEqual(complete.input, digest(full));
  assert.deepEqual(shortened.input, digest(partial));
  assert.notDeepEqual(complete.input, shortened.input);
  assert.equal(missing.input, null);
  assert.equal(others.length, 4);
  for (const record of others) {
    assert.equal(record.role, "other");
    assert.equal(record.command, null);
  }
});

test("the observer resolves Git -C from the child's working directory", async (t) => {
  const scratch = temporaryDirectory(t, "json-quality-performance-relative-"),
    root = join(scratch, "fixture"),
    nested = join(root, "nested"),
    other = join(scratch, "other"),
    otherNested = join(other, "nested"),
    junction = process.platform === "win32" ? "junction" : "dir";
  mkdirSync(nested, { recursive: true });
  mkdirSync(otherNested, { recursive: true });
  symlinkSync(otherNested, join(root, "cross-link"), junction);
  symlinkSync(root, join(other, "cwd-link"), junction);
  symlinkSync(root, join(root, "child-cwd-link"), junction);
  symlinkSync(nested, join(other, "root-link"), junction);
  for (const cwd of [scratch, root, other])
    execFileSync("git", ["init", "--quiet"], {
      cwd,
      env: gitReadEnvironment(),
    });

  const cases = [
    { target: ".", cwd: root },
    { target: "..", cwd: root },
    { target: ".", cwd: join(other, "cwd-link") },
    { target: "..", cwd: join(other, "cwd-link") },
    { target: "..", cwd: join(root, "child-cwd-link") },
    { target: "", cwd: root },
    { target: "cross-link" + sep + "..", cwd: root },
    { target: other + sep + "root-link" + sep + "..", cwd: root },
  ];
  const env = gitReadEnvironment(),
    observations = [],
    originalCwd = process.cwd();
  // The benchmark runs in a different directory from the Git child.
  process.chdir(nested);
  try {
    const expected = cases.map(({ target, cwd }) => {
      const [top, prefix] = execFileSync(
        "git",
        ["-C", target, "rev-parse", "--show-toplevel", "--show-prefix"],
        { cwd, env, encoding: "utf8" },
      ).split(/\r?\n/u);
      return realpathSync.native(top) === root && prefix === ""
        ? "git-root"
        : "other";
    });
    assert.deepEqual(expected.slice(0, 3), ["git-root", "other", "git-root"]);
    const restore = observePerformanceChildren(
      root,
      performance.now(),
      observations,
    );
    try {
      for (const { target, cwd } of cases)
        assert.deepEqual(await git(target, rootCommand, [], cwd, env), [
          0,
          null,
        ]);
    } finally {
      restore();
    }
    assert.deepEqual(
      observations.map(({ role }) => role),
      expected,
    );
  } finally {
    process.chdir(originalCwd);
  }
});

test("the performance observer records synchronous helpers, other async children and new worker isolates", async (t) => {
  const root = temporaryDirectory(t, "json-quality-performance-helpers-"),
    observations = [],
    restore = observePerformanceChildren(root, performance.now(), observations);
  try {
    assert.equal(spawnSync("git", ["--version"]).status, 0);
    assert.match(
      execFileSync("git", ["--version"], { encoding: "utf8" }),
      /^git version /u,
    );
    assert.match(
      execSync("git --version", { encoding: "utf8" }),
      /^git version /u,
    );
    assert.deepEqual(await git(root, ["--version"]), [0, null]);
    assert.deepEqual(await once(new Worker("", { eval: true }), "exit"), [0]);
  } finally {
    restore();
  }
  assert.equal(observations.length, 5);
  for (const record of observations) {
    assert.equal(record.role, "other");
    assert.equal(record.command, null);
    assert.equal(record.code, 0);
    assert.equal(record.signal, null);
    assert.ok(record.startMs >= 0 && record.durationMs >= 0);
  }
  assert.equal(spawnSync("git", ["--version"]).status, 0);
  assert.equal(observations.length, 5);
});
