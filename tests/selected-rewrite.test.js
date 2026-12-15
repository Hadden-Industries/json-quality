// SPDX-License-Identifier: AGPL-3.0-only
// Observe actual CLI delivery and peer access independently of the reported scope.
import {
  observeSelection,
  restoreSelectionHooks,
} from "./selection-observer.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  linkSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { temporaryDirectory } from "./temporary-directory.js";
import { temporaryRepository } from "./temporary-repository.js";
import { runJsonQualityCli, validateJsonQualityEvent } from "../src/index.js";
import { matchesSelectedDescriptor } from "../src/source-observation.js";

after(restoreSelectionHooks);

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const input = '{"n":1.00}',
  expected = '{\n  "n": 1.00\n}\n';
const digest = (text) => createHash("sha256").update(text).digest("hex");

test(
  "policy and virtual input aliases cannot evade Windows protections",
  { skip: process.platform !== "win32" },
  (t) => {
    const root = temporaryDirectory(t, "policy-spelling-"),
      name = ".Json-quality.json";
    const policy = '{"exclude":["generated.json"]}';
    writeFileSync(join(root, name), policy);
    writeFileSync(join(root, "generated.json"), "{}\n");
    if (!requireCaseAlias(root)) {
      t.skip("This directory distinguishes case.");
      return;
    }
    const editor = spawnSync(
      process.execPath,
      [cli, "format", "--stdin", "--stdin-filepath", "GENERATED.json"],
      {
        cwd: root,
        windowsHide: true,
        encoding: "utf8",
        timeout: 30000,
        input: "1",
      },
    );
    assert.ifError(editor.error);
    assert.equal(editor.status, 2);
    assert.equal(editor.stdout, "");
    invoke(root, ["format", "--write", "--", name], 2);
    assert.equal(readFileSync(join(root, name), "utf8"), policy);
  },
);
function requireCaseAlias(root) {
  try {
    return readFileSync(join(root, ".json-quality.json"), "utf8").length > 0;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

test("all-file formatting charges eligible members and counts each protected or ignored peer once", (t) => {
  const root = temporaryRepository(t, "bulk-eligibility-");
  for (const [name, text] of Object.entries({
    "a.json": input,
    "b.json": "{}\n",
    "ignored.json": "{}\n",
    ".gitignore": "ignored.json\n",
    "records.jsonl": "{}\n",
    "package-lock.json": "{}\n",
  }))
    writeFileSync(join(root, name), text);
  const args = ["format", "--all", "--dry-run", "--transform-controls"];
  const refused = invoke(root, [...args, '{"maximumWritePaths":1}'], 2);
  assert.equal(refused.at(-1).code, "rewrite-capacity");
  assert.equal(refused.at(-1).writtenPathCount, "0");
  assert.ok(!refused.some((item) => item.scope === "candidate"));
  const events = invoke(root, [...args, '{"maximumWritePaths":2}'], 0);
  assert.deepEqual(
    refused.at(-1).skippedPathCounts,
    events.at(-1).skippedPathCounts,
  );
  const writeRefusal = invoke(
    root,
    [
      "format",
      "--all",
      "--write",
      "--transform-controls",
      '{"maximumWritePaths":1}',
    ],
    2,
  );
  assert.deepEqual(
    writeRefusal.at(-1).skippedPathCounts,
    events.at(-1).skippedPathCounts,
  );
  assert.ok(
    !writeRefusal.some(
      (item) => item.scope === "candidate" || item.type === "written",
    ),
  );
  for (const item of [
    events.find((e) => e.type === "write-preflight"),
    events.at(-1),
  ]) {
    assert.equal(item.selectedPathCount, "2");
    assert.equal(item.changedPathCount, "1");
    assert.equal(item.selectionBasis, "all");
    const { skippedPathCounts, ...missing } = item;
    assert.equal(validateJsonQualityEvent(missing), false);
    assert.equal(
      validateJsonQualityEvent({
        ...item,
        selectionBasis: "named",
        skippedPathCounts,
      }),
      false,
    );
    assert.deepEqual(item.skippedPathCounts, {
      protected: "1",
      preserved: "0",
      nonphysical: "0",
      ignored: "1",
      stream: "1",
    });
  }
  assert.equal(readFileSync(join(root, "a.json"), "utf8"), input);
});
function git(root, ...args) {
  execFileSync("git", ["-C", root, ...args], { windowsHide: true });
}
function invoke(root, args, exit, withoutGit = false) {
  const env = { ...process.env };
  if (withoutGit) {
    for (const key of Object.keys(env))
      if (key.toLowerCase() === "path") delete env[key];
    env.PATH = root;
  }
  const result = spawnSync(
    process.execPath,
    [cli, args[0], "--ndjson", "--request-id", "repair", ...args.slice(1)],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000, env },
  );
  assert.ifError(result.error);
  assert.equal(result.status, exit, result.stdout + result.stderr);
  // The minimum runtime warns on first use of path.posix.matchesGlob.
  if (process.versions.node === "22.13.0" && result.stderr !== "") {
    assert.equal(
      result.stderr,
      `(node:${result.pid}) ExperimentalWarning: glob is an experimental feature and might change at any time\n` +
        "(Use `node --trace-warnings ...` to show where the warning was created)\n",
    );
  } else assert.equal(result.stderr, "");
  const events = result.stdout.trim().split("\n").map(JSON.parse);
  for (const event of events) {
    assert.equal(validateJsonQualityEvent(event), true, JSON.stringify(event));
    assert.equal(event.requestId, "repair");
  }
  return events;
}

/** Keep capture independent from candidate bytes and the command's logging. */
async function observe(root, args, expectedExit = 0) {
  const seen = observeSelection(root);
  try {
    assert.equal(
      await runJsonQualityCli([
        args[0],
        "--root",
        root,
        "--quiet",
        ...args.slice(1),
      ]),
      expectedExit,
    );
  } finally {
    seen.restore();
  }
  assert.ok(!seen.opened.includes("peer.json"));
  assert.deepEqual(seen.directories, []);
  assert.equal(seen.workers, 0);
  return seen;
}

test("standalone selected preview preserves spelling without a Git start, stage or unrelated read", async (t) => {
  const root = temporaryDirectory(t, "preview-selection-");
  writeFileSync(join(root, "a.json"), input);
  writeFileSync(join(root, "peer.json"), "{");
  const args = ["format", "--dry-run", "--", "./a.json"];
  const events = invoke(root, args, 0, true);
  const terminal = events.at(-1);
  assert.equal(events[0].type, "selection");
  assert.equal(events[0].operation, "format");
  assert.equal(events[0].root, root);
  assert.equal(terminal.type, "format-preview-terminal");
  assert.equal(terminal.operationScope.kind, "selected-files");
  assert.equal(terminal.operationScope.completeRepositoryCheck, false);
  assert.equal(terminal.selectionBasis, "named");
  assert.equal(terminal.selectedPathCount, "1");
  assert.equal(terminal.changedPathCount, "1");
  assert.ok(
    !events.some(
      (item) => item.type === "execution-terminal" || item.type === "written",
    ),
  );
  const [change] = events.filter(
    (item) => item.type === "format-preview-change",
  );
  assert.equal(change.path, "a.json");
  assert.equal(change.sourceSha256, digest(input));
  assert.equal(change.candidateSha256, digest(expected));
  assert.equal(change.sourceByteLength, String(Buffer.byteLength(input)));
  assert.equal(change.candidateByteLength, String(Buffer.byteLength(expected)));
  const seen = await observe(root, args);
  assert.ok(seen.opened.includes("a.json"));
  assert.ok(!seen.opened.some((path) => path.endsWith(".tmp")));
  assert.deepEqual(seen.processes, []);
  assert.deepEqual(seen.replacements, []);
  assert.equal(readFileSync(join(root, "a.json"), "utf8"), input);
  assert.equal(readFileSync(join(root, "peer.json"), "utf8"), "{");
  assert.deepEqual(readdirSync(root).sort(), ["a.json", "peer.json"]);
});

test("selected Git preview admits literal tracked and untracked paths while full preflight sees a failed peer", async (t) => {
  const root = temporaryRepository(t, "preview-git-");
  const paths = ["-réel [one].json", "untracked.json"];
  for (const name of paths) writeFileSync(join(root, name), input);
  git(root, "--literal-pathspecs", "add", "--", paths[0]);
  writeFileSync(join(root, "peer.json"), "{");
  const args = ["format", "--dry-run", "--", ...paths];
  const preview = invoke(root, args, 0);
  assert.equal(preview.at(-1).changedPathCount, "2");
  const calls = await observe(root, args);
  assert.ok(
    calls.processes.some((child) => child.spawnargs.includes("ls-files")),
  );
  assert.deepEqual(calls.replacements, []);
  const full = invoke(
    root,
    ["format", "--preflight=repository", "--dry-run", "--", ...paths],
    1,
  );
  assert.equal(full.at(-1).code, "rewrite-peer-preflight-failed");
  assert.equal(full.at(-1).selectionBasis, "named");
  assert.equal(full.at(-1).operationScope.kind, "repository");
  assert.ok(
    full.some((item) => item.type === "finding" && item.path === "peer.json"),
  );
  writeFileSync(join(root, "peer.json"), "{}\n");
  const allowed = invoke(
    root,
    ["format", "--preflight", "repository", "--dry-run", "--", ...paths],
    0,
  );
  for (const arm of [allowed, preview])
    assert.deepEqual(
      arm
        .filter((event) => event.type === "format-preview-change")
        .map((event) => [event.path, event.candidateSha256]),
      paths.map((name) => [name, digest(expected)]),
    );
  invoke(root, args, 2, true);
  writeFileSync(join(root, ".gitignore"), "untracked.json\n");
  invoke(root, args, 2);
  assert.equal(readFileSync(join(root, paths[0]), "utf8"), input);
});

test("protected, aliased and ambiguous selections refuse without staging a document", (t) => {
  const root = temporaryDirectory(t, "preview-ambiguous-");
  const a = join(root, "a.json");
  writeFileSync(a, input);
  const args = ["format", "--dry-run", "--", "a.json"];
  for (const name of ["package-lock.json", "owned.json", "hidden.json"]) {
    writeFileSync(join(root, name), "{}\n");
    writeFileSync(
      join(root, ".json-quality.json"),
      JSON.stringify({
        exclude: ["hidden.json"],
        exceptions: [
          {
            paths: ["owned.json"],
            allowSourceRewrites: false,
            formatContract: "preserved-bytes",
            owner: "fixture",
            reason: "Fixed generator output",
            expected: {
              sha256: digest("{}\n"),
              byteLength: "3",
              diagnostics: [],
            },
          },
        ],
      }),
    );
    invoke(root, [...args, name], 2);
  }
  mkdirSync(join(root, "nested"));
  writeFileSync(join(root, "nested", ".git"), "gitdir: ../missing\n");
  writeFileSync(join(root, "nested", "b.json"), input);
  invoke(root, [...args, "nested/b.json"], 2);
  linkSync(a, join(root, "alias.json"));
  invoke(root, args, 2);
  assert.equal(readFileSync(a, "utf8"), input);
});

test("selected presentation checks preserve escaped keys, exact exponents and independent NFC findings", (t) => {
  const root = temporaryDirectory(t, "preview-lossless-");
  const value = '{"\\u0061":1.2300e+2,"text":"e\\u0301"}';
  const after = '{\n  "\\u0061": 1.2300e+2,\n  "text": "e\\u0301"\n}\n';
  writeFileSync(join(root, "authored.json"), value);
  const args = ["format", "--dry-run", "--", "authored.json"];
  const events = invoke(root, args, 0);
  assert.equal(events.at(-1).qualityPassed, false);
  assert.equal(
    events.find((event) => event.type === "format-preview-change")
      .candidateSha256,
    digest(after),
  );
  assert.equal(readFileSync(join(root, "authored.json"), "utf8"), value);
  for (const bad of ["{", '{"k":1,"\\u006b":2}', "9007199254740992"]) {
    writeFileSync(join(root, "last.json"), bad);
    const refused = invoke(root, [...args, "last.json"], 1);
    assert.equal(refused.at(-1).preflightComplete, false);
    assert.ok(
      !refused.some(
        (item) =>
          item.type === "written" || item.type === "format-preview-change",
      ),
    );
  }
});

test("unresolved logical preservation blocks selected container changes before access", async (t) => {
  const root = temporaryDirectory(t, "logical-container-");
  const body = '{"embedded":"e\u0301"}';
  writeFileSync(join(root, "container.json"), body);
  writeFileSync(
    join(root, ".json-quality.json"),
    JSON.stringify({
      preserveSourcePresentation: [
        {
          paths: ["logical/*.json"],
          owner: "Producer",
          reason: "Keep embedded document bytes",
        },
      ],
    }),
  );
  for (const mode of ["--dry-run", "--write"]) {
    const args = ["normalize", mode, "--", "container.json"];
    assert.equal(invoke(root, args, 2).at(-1).code, "rewrite-dependency");
    const seen = await observe(root, args, 2);
    assert.ok(!seen.opened.includes("container.json"));
    assert.deepEqual(seen.replacements, []);
  }
  assert.equal(readFileSync(join(root, "container.json"), "utf8"), body);
});

test("descriptor admission permits only Windows' zero pathname volume discrepancy", () => {
  const prior = "0:8:12:34:56:789";
  assert.ok(matchesSelectedDescriptor(prior, prior, "linux"));
  assert.ok(matchesSelectedDescriptor(prior, "20:8:12:34:56:789", "win32"));
  assert.ok(!matchesSelectedDescriptor(prior, "20:8:12:34:56:789", "linux"));
  assert.ok(
    !matchesSelectedDescriptor(
      "1:8:12:34:56:789",
      "20:8:12:34:56:789",
      "win32",
    ),
  );
  for (const other of [
    "20:9:12:34:56:789",
    "20:8:13:34:56:789",
    "20:8:12:35:56:789",
    "20:8:12:34:57:789",
    "20:8:12:34:56:788",
  ])
    assert.ok(!matchesSelectedDescriptor(prior, other, "win32"));
});

test("authority, links, ignores and byte limits refuse a whole batch before any target descriptor", async (t) => {
  const root = temporaryRepository(t, "early-authority-");
  for (const file of ["first.json", "ignored.json", "linked.json"])
    writeFileSync(join(root, file), input);
  writeFileSync(join(root, ".gitignore"), "ignored.json\n");
  linkSync(join(root, "linked.json"), join(root, "alias.json"));
  for (const [file, ...flags] of [
    ["ignored.json"],
    ["linked.json"],
    ["first.json", "--transform-controls", '{"maximumSourceBytes":2}'],
  ]) {
    const seen = await observe(
      root,
      ["format", "--dry-run", ...flags, "--", ...new Set(["first.json", file])],
      2,
    );
    assert.ok(
      !seen.opened.some((name) => name === "first.json" || name === file),
    );
  }
});

test("selected authority refuses provider-dependent policy, nested roots, and broken Git markers", async (t) => {
  const root = temporaryRepository(t, "preview-boundaries-"),
    child = join(root, "child");
  mkdirSync(child);
  writeFileSync(join(child, "a.json"), input);
  const args = ["format", "--dry-run", "--", "a.json"];
  invoke(child, args, 2);
  assert.ok(!(await observe(child, args, 2)).opened.includes("a.json"));
  const named = ["format", "--dry-run", "--", "child/a.json"];
  invoke(root, named, 0);
  writeFileSync(join(child, ".git"), "gitdir: ../missing\n");
  invoke(child, args, 2);
  invoke(root, named, 2);
  const local = temporaryDirectory(t, "preview-authority-");
  writeFileSync(join(local, "a.json"), input);
  writeFileSync(
    join(local, ".json-quality.json"),
    JSON.stringify({
      nativeSources: [
        {
          id: "fixture",
          provider: "archive",
          owner: "Fixture provider",
          reason: "The provider owns its authority.",
        },
      ],
    }),
  );
  const refused = invoke(local, args, 2);
  assert.equal(refused.at(-1).code, "rewrite-dependency");
  assert.ok(!refused.some((item) => item.type === "source"));
  const seen = await observe(local, args, 2);
  assert.ok(!seen.opened.includes("a.json"));
});

test("a suspended preview rechecks the policy, selected bytes, directory boundary and index", async (t) => {
  const { rewriteSelectedFiles } = await import("../src/selected-rewrite.js");
  for (const mutation of [
    "none",
    "policy",
    "bytes",
    "boundary",
    "index",
    "ignore",
  ]) {
    const root =
      mutation === "index" || mutation === "ignore"
        ? temporaryRepository(t, "preview-recheck-")
        : temporaryDirectory(t, "preview-recheck-");
    const path = join(root, "a.json");
    writeFileSync(path, input);
    let count = 0,
      terminal;
    for await (const item of rewriteSelectedFiles({
      root,
      files: ["a.json"],
      operation: "format",
      dryRun: true,
    })) {
      if (item.type === "format-preview-change") {
        count++;
        if (mutation === "policy")
          writeFileSync(join(root, ".json-quality.json"), "{}\n");
        if (mutation === "bytes") writeFileSync(path, "{}\n");
        if (mutation === "boundary") mkdirSync(join(root, ".git"));
        if (mutation === "index") git(root, "add", "--", "a.json");
        if (mutation === "ignore")
          writeFileSync(join(root, ".gitignore"), "a.json\n");
      }
      terminal = item;
    }
    assert.equal(count, 1);
    assert.equal(
      terminal.type,
      mutation === "none" ? "format-preview-terminal" : "write-failure",
      mutation,
    );
    assert.equal(terminal.complete, mutation === "none");
    if (mutation !== "none")
      assert.equal(terminal.code, "rewrite-stale", mutation);
    assert.equal(
      readFileSync(path, "utf8"),
      mutation === "bytes" ? "{}\n" : input,
    );
  }
});

test("an admitted preview reports stale when its index entry becomes unmerged or nonregular", async (t) => {
  const { rewriteSelectedFiles } = await import("../src/selected-rewrite.js");
  for (const change of ["unmerged", "symlink"]) {
    const root = temporaryRepository(t, "preview-index-"),
      path = join(root, "a.json");
    writeFileSync(path, input);
    writeFileSync(join(root, "b.json"), input);
    const blob = execFileSync(
      "git",
      ["-C", root, "hash-object", "-w", "--", "a.json"],
      { encoding: "utf8", windowsHide: true },
    ).trim();
    git(root, "update-index", "--add", "--cacheinfo", `100644,${blob},a.json`);
    const args = ["format", "--dry-run", "--"];
    assert.equal(
      invoke(root, [...args, "a.json"], 0).at(-1).type,
      "format-preview-terminal",
    );

    let changes = 0,
      terminal;
    for await (const event of rewriteSelectedFiles({
      root,
      files: ["a.json"],
      operation: "format",
      dryRun: true,
    })) {
      if (event.type === "format-preview-change") {
        changes++;
        if (change === "unmerged") {
          execFileSync("git", ["-C", root, "update-index", "--index-info"], {
            input: `0 ${"0".repeat(blob.length)}\ta.json\n100644 ${blob} 1\ta.json\n100644 ${blob} 2\ta.json\n`,
            windowsHide: true,
          });
        } else
          git(
            root,
            "update-index",
            "--add",
            "--cacheinfo",
            `120000,${blob},a.json`,
          );
      }
      terminal = event;
    }
    assert.equal(changes, 1, change);
    assert.equal(terminal.type, "write-failure", change);
    assert.equal(terminal.code, "rewrite-stale", change);
    assert.equal(terminal.writtenPathCount, "0", change);
    assert.equal(readFileSync(path, "utf8"), input);

    const initiallyInvalid = invoke(root, [...args, "a.json"], 2).at(-1);
    assert.equal(initiallyInvalid.type, "failure", change);
    assert.equal(initiallyInvalid.code, "operation-failed", change);
    assert.match(initiallyInvalid.message, /^(Unmerged|Nonregular)/);
    assert.equal(
      invoke(root, [...args, "b.json"], 0).at(-1).type,
      "format-preview-terminal",
    );
  }
});

test("malformed Git index frames preserve their parse failure during rechecks", async () => {
  const { trackedJsonEntry } = await import("../src/repository-discovery.js");
  assert.throws(
    () =>
      trackedJsonEntry("100644 invalid-object-id 2\ta.json", () => {
        assert.fail("A malformed index frame cannot prove changed membership.");
      }),
    /^Error: Unmerged JSON entry: a\.json$/u,
  );
});

test("selected preview respects only applicable path and writer ceilings", (t) => {
  const root = temporaryDirectory(t, "preview-quotas-");
  writeFileSync(join(root, "a.json"), input);
  writeFileSync(join(root, "b.json"), input);
  const status = invoke(
    root,
    [
      "format",
      "--dry-run",
      "--max-request-path-code-points",
      "6",
      "--",
      "a.json",
    ],
    0,
  );
  assert.equal(status.at(-1).changedPathCount, "1");
  const refusal = invoke(
    root,
    [
      "format",
      "--dry-run",
      "--transform-controls",
      '{"maximumWritePaths":1}',
      "--",
      "a.json",
      "b.json",
    ],
    2,
  );
  assert.equal(refusal.at(-1).code, "rewrite-capacity");
});

test("a presentation repair cannot push the policy beyond the next bootstrap allowance", (t) => {
  const root = temporaryRepository(t, "preview-policy-quota-");
  const policy = JSON.stringify({
    exceptions: Array.from({ length: 16 }, (_, i) => ({
      paths: ["case-" + i + ".json"],
      owner: "Producer",
      reason: "Preserve meaning",
      allowSourceRewrites: false,
    })),
  });
  writeFileSync(join(root, ".json-quality.json"), policy);
  writeFileSync(join(root, "data.json"), "{}\n");
  const name = ".json-quality.json";
  const original = readFileSync(join(root, name));
  const limit = String(original.length + 256);
  invoke(root, ["check", "--max-policy-bytes", limit, "--", "data.json"], 0);
  for (const preflight of [[], ["--preflight=repository"]]) {
    const allowed = invoke(
      root,
      ["format", "--dry-run", ...preflight, "--", name],
      0,
    );
    assert.ok(
      Number(
        allowed.find((e) => e.type === "format-preview-change")
          .candidateByteLength,
      ) > Number(limit),
    );
    const refused = invoke(
      root,
      [
        "format",
        "--dry-run",
        "--max-policy-bytes",
        limit,
        ...preflight,
        "--",
        name,
      ],
      2,
    );
    assert.equal(refused.at(-1).code, "rewrite-capacity");
    assert.deepEqual(readFileSync(join(root, name)), original);
  }
});

test("hard links, administrative directories and spelling aliases cannot broaden preflight permission", (t) => {
  const root = temporaryRepository(t, "preview-alias-");
  const original = join(root, "a.json");
  writeFileSync(original, "{}\n");
  if (process.platform === "win32") {
    const report = invoke(root, ["format", "--dry-run", "--", "A.json"], 2);
    assert.ok(!report.some((item) => item.type === "source"));
  }
  linkSync(original, join(root, "linked.json"));
  for (const preflight of [[], ["--preflight=repository"]])
    invoke(root, ["format", "--dry-run", ...preflight, "--", "a.json"], 2);
  const all = invoke(root, ["format", "--dry-run", "--all"], 0).at(-1);
  assert.equal(all.selectedPathCount, "0");
  assert.equal(all.skippedPathCounts.protected, "2");
  const standalone = temporaryDirectory(t, "preview-bare-");
  const admin = join(standalone, "archive.git");
  mkdirSync(admin);
  mkdirSync(join(admin, "objects"));
  writeFileSync(join(admin, "HEAD"), "ref: refs/heads/main\n");
  writeFileSync(join(admin, "data.json"), input);
  invoke(standalone, ["format", "--dry-run", "--", "archive.git/data.json"], 2);
});

test("ordinary directories with Git-like names can still repair selected files", (t) => {
  const root = temporaryDirectory(t, "preview-ordinary-markers-");
  const directory = join(root, "nested");
  mkdirSync(join(root, "HEAD"));
  writeFileSync(join(root, "objects"), "ordinary file\n");
  mkdirSync(directory);
  writeFileSync(join(directory, "HEAD"), "ordinary file\n");
  writeFileSync(join(directory, "objects"), "ordinary file\n");
  mkdirSync(join(directory, "commondir"));
  const files = ["a.json", "nested/b.json"];
  for (const file of files) writeFileSync(join(root, file), input);
  const terminal = invoke(
    root,
    ["format", "--write", "--", ...files],
    0,
    true,
  ).at(-1);
  assert.equal(terminal.type, "write-terminal");
  assert.equal(terminal.writtenPathCount, "2");
  for (const file of files)
    assert.equal(readFileSync(join(root, file), "utf8"), expected);
});

test("selected repair refuses linked Git storage and linked-worktree metadata", (t) => {
  const root = temporaryDirectory(t, "preview-admin-storage-");
  const store = join(root, "storage");
  mkdirSync(store);
  for (const name of ["linked-objects", "linked-worktree"]) {
    const admin = join(root, name);
    mkdirSync(admin);
    writeFileSync(join(admin, "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(admin, "data.json"), input);
    if (name === "linked-objects")
      symlinkSync(
        store,
        join(admin, "objects"),
        process.platform === "win32" ? "junction" : "dir",
      );
    else writeFileSync(join(admin, "commondir"), "../storage\n");
    const events = invoke(
      root,
      ["format", "--write", "--", `${name}/data.json`],
      2,
    );
    assert.ok(
      !events.some(
        (event) => event.type === "source" || event.type === "written",
      ),
    );
    assert.equal(readFileSync(join(admin, "data.json"), "utf8"), input);
  }
});

test("bulk preview rechecks ignored paths even with no selected candidates", async (t) => {
  const root = temporaryRepository(t, "preview-ignored-");
  const rules = join(root, ".git", "info", "exclude");
  mkdirSync(join(root, ".git", "info"), { recursive: true });
  writeFileSync(rules, "a.json\n");
  writeFileSync(join(root, "a.json"), "{}\n");
  const { openJsonRepositorySession } = await import("../src/index.js");
  const session = await openJsonRepositorySession({ root, retainValues: true });
  try {
    await Array.fromAsync(session.check());
    let terminal;
    for await (const event of session.rewrite("format", {
      all: true,
      dryRun: true,
    })) {
      if (event.type === "write-preflight") {
        assert.equal(event.selectedPathCount, "0");
        assert.equal(event.skippedPathCounts.ignored, "1");
        writeFileSync(rules, "");
      }
      terminal = event;
    }
    assert.equal(terminal.type, "write-failure");
    assert.equal(terminal.writtenPathCount, "0");
  } finally {
    await session.close();
  }
});

for (const [operation, source, after] of [
  ["format", input, expected],
  ["normalize", '{"e\\u0301":1.00}', '{"é":1.00}'],
]) {
  test(
    "public " +
      operation +
      " writer accepts only a complete named batch and is idempotent without Git",
    (t) => {
      const root = temporaryDirectory(t, "write-batch-"),
        a = join(root, "a.json"),
        b = join(root, "b.json");
      writeFileSync(a, source);
      writeFileSync(b, operation === "format" ? "{" : '{"é":1,"e\\u0301":2}');
      const args = [operation, "--write", "--", "a.json"];
      const refused = invoke(root, [...args, "b.json"], 1, true);
      assert.equal(refused.at(-1).type, "write-failure");
      assert.equal(refused.at(-1).writtenPathCount, "0");
      assert.equal(readFileSync(a, "utf8"), source);
      const preview = invoke(
        root,
        [operation, "--dry-run", "--", "a.json"],
        0,
        true,
      );
      const proposed = preview.find(
        (event) => event.type === "source" && event.scope === "candidate",
      );
      const written = invoke(root, args, 0, true);
      assert.equal(written.at(-1).operationScope.kind, "selected-files");
      assert.equal(written.at(-1).writtenPathCount, "1");
      assert.equal(
        written.find((event) => event.type === "written").sha256,
        proposed.source.sha256,
      );
      assert.equal(readFileSync(a, "utf8"), after);
      assert.equal(invoke(root, args, 0, true).at(-1).writtenPathCount, "0");
      writeFileSync(a, source);
      writeFileSync(join(root, "package-lock.json"), "{}\n");
      const protectedPeer = invoke(
        root,
        [...args, "package-lock.json"],
        2,
        true,
      );
      assert.ok(!protectedPeer.some((event) => event.type === "written"));
      assert.equal(readFileSync(a, "utf8"), source);
    },
  );
}
test("policy repair refuses non-NFC bootstrap input and permits presentation-only changes to valid policy", (t) => {
  const root = temporaryDirectory(t, "repair-policy-");
  const name = ".json-quality.json",
    file = join(root, name);
  const policy = '{"exclude":["e\\u0301.json"]}';
  writeFileSync(file, policy);
  invoke(root, ["normalize", "--write", "--", name], 2, true);
  assert.equal(readFileSync(file, "utf8"), policy);
  // A bootstrap rejection cannot be used to authorize its own repair.
  writeFileSync(file, '{"exclude":["é.json"]}');
  const preview = invoke(root, ["format", "--dry-run", "--", name], 0, true);
  const outcome = invoke(root, ["format", "--write", "--", name], 0, true).at(
    -1,
  );
  assert.equal(outcome.writtenPathCount, "1");
  assert.equal(
    digest(readFileSync(file)),
    preview.find((item) => item.type === "format-preview-change")
      .candidateSha256,
  );
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
    exclude: ["é.json"],
  });
});
