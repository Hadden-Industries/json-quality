// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  resolveJsonQualityPolicy,
  validateJsonQualityEvent,
  openJsonRepositorySession,
  checkJsonFiles,
} from "../src/index.js";
import { repositoryEvents } from "./repository-fixture.js";
import { temporaryRepository } from "./temporary-repository.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
function fixture(t, exclude, files = {}, tracked = [], extra = {}) {
  const root = temporaryRepository(t, "json-exclude-");
  const put = (name, body) => {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), body);
  };
  const policy = (value) =>
    put(
      ".json-quality.json",
      JSON.stringify({ exclude: value, ...extra }, null, 2) + "\n",
    );
  policy(exclude);
  for (const [name, body] of Object.entries(files)) put(name, body);
  execFileSync(
    "git",
    ["-C", root, "add", "--force", "--", ".json-quality.json", ...tracked],
    { windowsHide: true },
  );
  const run = (args, input = "") =>
    spawnSync(process.execPath, [cli, ...args], {
      cwd: root,
      input,
      windowsHide: true,
      encoding: "utf8",
      timeout: 30000,
    });
  return { root, put, policy, run };
}

test("exclude accepts an isolated immutable list and rejects unsafe or ambiguous syntax", () => {
  const list = ["a", "**/dist/**", "a*.json"];
  const policy = resolveJsonQualityPolicy({ exclude: list });
  list.pop();
  assert.deepEqual(policy.exclude, ["a", "**/dist/**", "a*.json"]);
  assert.ok(Object.isFrozen(policy.exclude));
  assert.deepEqual(resolveJsonQualityPolicy().exclude, []);
  for (const exclude of [
    ["x", "x"],
    [""],
    [" "],
    ["../x"],
    ["a//b"],
    ["a/./b"],
    ["a/"],
    ["C:/x"],
    ["/a"],
    ["a\\b"],
    ["a\ud800.json"],
    ["!a"],
    ["a?b"],
    ["a[bc]"],
    ["x{a,b}"],
    ["a**"],
    ["a*b*c"],
    ["a*/b"],
    ["*(test)"],
    ["a\0b"],
    [".json-quality.json"],
    true,
    "*.json",
    null,
  ]) {
    assert.throws(
      () => resolveJsonQualityPolicy({ exclude }),
      /exclude|configuration|control/iu,
      JSON.stringify(exclude),
    );
  }
  assert.throws(() =>
    resolveJsonQualityPolicy({
      exceptions: [
        { paths: ["a"], owner: "owner", reason: "reason", exclude: true },
      ],
    }),
  );
});

test("discovery counts known files once, prunes unseen children and keeps a bad sibling visible", async (t) => {
  const { root, put } = fixture(
    t,
    ["vendor/**", "out.json", "scratch.json", "**/out.json"],
    {
      "src/good.json": "{}\n",
      "vendor/bad.json": "{",
      "vendor/local.json": "{",
      "out.json": "{",
      "scratch.json": "{",
    },
    ["vendor/bad.json", "out.json", "src/good.json"],
  );
  const events = await repositoryEvents({ root });
  for (const e of events) assert.ok(validateJsonQualityEvent(e));
  const pick = (type) => events.filter((e) => e.type === type);
  assert.deepEqual(
    pick("source")
      .map((e) => e.path)
      .sort(),
    [".json-quality.json", "src/good.json"],
  );
  assert.deepEqual(
    pick("source-excluded")
      .map((e) => [e.path, e.pattern, e.tracked])
      .sort(),
    [
      ["out.json", "out.json", true],
      ["scratch.json", "scratch.json", false],
      ["vendor/bad.json", "vendor/**", true],
    ],
  );
  assert.deepEqual(
    pick("directory-excluded").map((e) => [e.path, e.matchedPath]),
    [["vendor", "vendor/"]],
  );
  const terminal = events.at(-1);
  assert.equal(terminal.contractSatisfied, true);
  assert.equal(terminal.inventoryMemberCount, "2");
  assert.equal(terminal.excludedSourceCount, "3");
  assert.equal(terminal.prunedDirectoryCount, "1");
  assert.equal(terminal.schemaVersion, 7);
  put("vendor-old/bad.json", "{");
  assert.equal(
    (await repositoryEvents({ root })).at(-1).contractSatisfied,
    false,
  );
});

test("the published policy skips its two examples and still checks generator-owned data", async (t) => {
  const { exclude, ...extra } = JSON.parse(
    readFileSync(new URL("../examples/policy.json", import.meta.url), "utf8"),
  );
  const { root } = fixture(
    t,
    exclude,
    {
      "vendor/bad.json5": "{",
      "tests/broken.json": "{",
      "generated/output.json": "{",
    },
    ["vendor/bad.json5", "tests/broken.json"],
    extra,
  );
  const events = await repositoryEvents({ root });
  assert.equal(events.at(-1).excludedSourceCount, "2");
  assert.equal(events.at(-1).contractSatisfied, false);
  assert.ok(
    events.some(
      (e) => e.type === "source" && e.path === "generated/output.json",
    ),
  );
});

test("a missing tracked exclusion still counts, but a symlink mode or conflict must fail", async (t) => {
  const path = "omitted.json";
  const { root } = fixture(t, [path], { [path]: "{", "keep.json": "1\n" }, [
    path,
  ]);
  const git = (args, input) =>
    execFileSync("git", ["-C", root, ...args], {
      windowsHide: true,
      input,
      encoding: "utf8",
    });
  const oid = git(["rev-parse", ":" + path]).trim();
  rmSync(join(root, path));
  assert.equal(
    (await repositoryEvents({ root })).at(-1).excludedSourceCount,
    "1",
  );
  git(["update-index", "--cacheinfo", "120000", oid, path]);
  await assert.rejects(repositoryEvents({ root }), /Nonregular Git JSON/u);
  git(["update-index", "--force-remove", "--", path]);
  git(["update-index", "--index-info"], `100644 ${oid} 2\t${path}\n`);
  await assert.rejects(repositoryEvents({ root }), /Unmerged JSON/u);
});

test("unsupported case and line-oriented names use the same case-sensitive selection", async (t) => {
  const { root, policy } = fixture(
    t,
    ["*.json", "records/*.jsonl", "records/*.ndjson"],
    {
      "upper.JSON": "{",
      "records/private.jsonl": "{",
      "records/stream.ndjson": "{",
      "records/good.json": "0\n",
    },
    ["upper.JSON", "records/private.jsonl"],
  );
  await assert.rejects(repositoryEvents({ root }), /Unqualified JSON dialect/u);
  policy(["upper.JSON", "records/*.jsonl", "records/*.ndjson"]);
  const terminal = (await repositoryEvents({ root })).at(-1);
  assert.equal(terminal.excludedSourceCount, "3");
  assert.equal(terminal.contractSatisfied, true);
});

test("wildcards respect leading dots and a matched directory covers hidden descendants", async (t) => {
  const { root, policy } = fixture(
    t,
    ["**/generated/**", "*.json"],
    {
      ".tools/generated/a.json": "{",
      "src/generated/.secret.json": "{",
      ".hidden.json": "{",
      "src/safe.json": "0\n",
    },
    [".tools/generated/a.json", "src/generated/.secret.json", ".hidden.json"],
  );
  let events = await repositoryEvents({ root });
  assert.equal(events.at(-1).contractSatisfied, false);
  assert.equal(events.at(-1).excludedSourceCount, "1");
  assert.equal(
    events.find((e) => e.type === "source-excluded").matchedPath,
    "src/generated/",
  );
  policy(["**/generated/**", ".tools/generated/**", ".*.json"]);
  events = await repositoryEvents({ root });
  assert.equal(events.at(-1).contractSatisfied, true);
  assert.equal(events.at(-1).excludedSourceCount, "3");
});

test("a known file omission cannot leave a green policy-only check", async (t) => {
  const { root, run } = fixture(
    t,
    ["bad.json", "opaque"],
    { "bad.json": "{", "opaque/hidden.json": "{" },
    ["bad.json"],
  );
  await assert.rejects(
    repositoryEvents({ root }),
    /only .*json-quality\.json/iu,
  );
  const r = run(["check", "--quiet"]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /only .*json-quality\.json/iu);
  assert.equal(run(["format", "--write"]).status, 2);
  execFileSync("git", ["-C", root, "rm", "-q", "--cached", "--", "bad.json"], {
    windowsHide: true,
  });
  rmSync(join(root, "bad.json"));
  const terminal = (await repositoryEvents({ root })).at(-1);
  assert.equal(terminal.contractSatisfied, true);
  assert.equal(terminal.prunedDirectoryCount, "1");
  assert.equal(terminal.excludedSourceCount, "0");
});

test("excluded dialects and large files bypass body admission, never an explicit read or required output", async (t) => {
  const { root, policy, run } = fixture(
    t,
    ["data/**"],
    {
      "data/bad.jsonc": "//",
      "data/bad.json": "{",
      "data/large.json": " ".repeat(8192),
      "good.json": "0\n",
    },
    ["data/bad.jsonc", "data/bad.json"],
  );
  const events = await repositoryEvents({
    root,
    capacityLimits: { maxSourceBytes: 1024 },
  });
  assert.equal(events.at(-1).contractSatisfied, true);
  await assert.rejects(
    repositoryEvents({ root, requiredOutputs: ["data/*.json"] }),
    /required/i,
  );
  assert.ok(
    (await repositoryEvents({ root, requiredOutputs: ["**/good.json"] })).at(-1)
      .contractSatisfied,
  );
  let last;
  for await (const e of checkJsonFiles({ root, files: ["data/bad.json"] }))
    last = e;
  assert.equal(last.type, "selection-terminal");
  assert.equal(last.contractSatisfied, false);
  assert.equal(run(["check", "--", "data/bad.json"]).status, 1);
  assert.equal(run(["check", "--", "data/bad.jsonc"]).status, 2);
  policy([]);
  await assert.rejects(repositoryEvents({ root }), /dialect/iu);
});

test("bulk repair skips exclusions while a named or virtual repair fails before any write", (t) => {
  const { root, run } = fixture(
    t,
    ["raw/**"],
    { "raw/bad.json": "{", "a.json": "[1]", "b.json": "[2]" },
    ["raw/bad.json"],
  );
  for (const operation of ["format", "normalize"])
    for (const mode of ["--dry-run", "--write"]) {
      const r = run([
        operation,
        mode,
        "--preflight=repository",
        "--",
        "a.json",
        "raw/bad.json",
      ]);
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, /raw\/bad\.json/);
      assert.match(r.stderr, /raw\/\*\*/);
      assert.equal(readFileSync(join(root, "a.json"), "utf8"), "[1]");
    }
  const input = ["--stdin", "--stdin-filepath", "raw/bad.json"];
  assert.equal(run(["check", ...input], "0\n").status, 0);
  assert.equal(run(["check", ...input], "{").status, 1);
  const raw = run(["format", "--raw", ...input], "0");
  assert.equal(raw.status, 0, raw.stderr);
  assert.equal(raw.stdout, "0\n");
  for (const op of ["format", "normalize"]) {
    const r = run([op, ...input], "0");
    assert.equal(r.status, 2);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, /raw\/\*\*/);
  }
  const bulk = run(["format", "--write", "--all", "--ndjson"]);
  assert.equal(bulk.status, 0, bulk.stderr + bulk.stdout);
  const terminal = JSON.parse(bulk.stdout.trim().split("\n").at(-1));
  assert.equal(terminal.type, "write-terminal", terminal.message);
  assert.equal(terminal.operationScope.kind, "repository");
  assert.equal(terminal.selectionBasis, "all");
  assert.equal(terminal.writtenPathCount, "2");
  assert.equal(readFileSync(join(root, "a.json"), "utf8"), "[\n  1\n]\n");
  assert.equal(readFileSync(join(root, "raw/bad.json"), "utf8"), "{");
});

test("raw events explain the first match and counts without exposing excluded bytes", async (t) => {
  const { root, run } = fixture(
    t,
    ["a.json", "vendor", "**/a.json"],
    {
      "a.json": "private-value",
      "vendor/nested/fixture.json": "private-value",
      "good.json": "0\n",
    },
    ["a.json", "vendor/nested/fixture.json"],
  );
  const machine = run(["check", "--ndjson"]);
  assert.equal(machine.status, 0, machine.stderr);
  assert.doesNotMatch(machine.stdout, /private-value/u);
  const events = machine.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const terminal = events.at(-1),
    omitted = events.filter((e) => e.type === "source-excluded");
  assert.equal(terminal.excludedSourceCount, String(omitted.length));
  assert.equal(terminal.prunedDirectoryCount, "1");
  assert.deepEqual(
    omitted.map((e) => [e.path, e.pattern, e.matchedPath]),
    [
      ["a.json", "a.json", "a.json"],
      ["vendor/nested/fixture.json", "vendor", "vendor/"],
    ],
  );
  for (const event of events)
    assert.equal(validateJsonQualityEvent(event), true);
  for (const altered of [
    { schemaVersion: 5 },
    { source: "1" },
    { tracked: "true" },
    { matchedPath: "wrong/" },
    { path: ".json-quality.json" },
    { pattern: "../outside" },
  ])
    assert.equal(
      validateJsonQualityEvent({ ...omitted[0], ...altered }),
      false,
    );
  for (const field of ["excludedSourceCount", "prunedDirectoryCount"]) {
    const copy = { ...terminal };
    delete copy[field];
    assert.equal(validateJsonQualityEvent(copy), false);
    assert.equal(
      validateJsonQualityEvent({ ...terminal, [field]: "-1" }),
      false,
    );
  }
  const human = run(["check"]);
  assert.match(
    human.stderr,
    /2 sources checked, 2 known files excluded, 1 directory pruned/u,
  );
  assert.doesNotMatch(human.stderr, /private-value|fixture\.json/u);
  assert.equal(run(["check", "--quiet"]).stderr, "");
  const limited = run(["check", "--ndjson", "--max-tool-output-bytes", "100"]);
  assert.equal(limited.status, 2);
  assert.doesNotMatch(limited.stdout, /execution-terminal/);
  const stream = await repositoryEvents({ root });
  assert.equal(stream[0].policyInputsSha256, events[0].policyInputsSha256);
});

test("exact protected and linked obligations cannot disappear under a directory exclusion", async (t) => {
  const make = (path, linkedDocuments) => ({
    paths: [path],
    owner: "fixture",
    reason: "independent bytes",
    allowSourceRewrites: false,
    expected: {
      byteLength: "2",
      sha256: "a".repeat(64),
      diagnostics: [],
      linkedDocuments,
    },
  });
  const linked = [
    {
      path: "raw/embedded.json",
      pointer: "/data",
      encoding: "utf8",
      sha256: "b".repeat(64),
      byteLength: "1",
    },
  ];
  for (const rule of [make("raw/fixture.json"), make("good.json", linked)]) {
    const { root } = fixture(t, ["raw"], { "good.json": "0\n" }, [], {
      exceptions: [rule],
    });
    await assert.rejects(
      repositoryEvents({ root }),
      /excluded.*raw.*pattern raw/u,
    );
  }
});

test("logical consumers cannot swallow a refused capture or declare an excluded member", async (t) => {
  const { root, policy } = fixture(t, ["raw"], {
    "good.json": "{}\n",
    "raw/data.json": "{",
  });
  const definition = {
    id: "derived",
    containerPaths: ["**/*.json"],
    minimumDocuments: 0,
  };
  for (const op of ["read", "entry", "container"]) {
    const options = {
      root,
      logicalProviders: [
        {
          definition,
          inventory: async function* (access) {
            if (op === "read") {
              await assert.rejects(
                access.capturedSource("raw/data.json"),
                /excluded/u,
              );
              return;
            }
            yield {
              path: op === "entry" ? "raw/derived.json" : "derived.json",
              containerPath: op === "entry" ? "good.json" : "raw/data.json",
              pointer: "",
              encoding: "utf8",
              byteLength: "1",
              sha256: "b".repeat(64),
            };
          },
        },
      ],
    };
    await assert.rejects(repositoryEvents(options), /Logical .*excluded: raw/u);
  }
  policy(["unrelated"]);
  assert.ok(
    (
      await repositoryEvents({
        root,
        logicalProviders: [
          {
            definition,
            inventory: async function* () {
              yield* [];
            },
          },
        ],
      })
    ).at(-1).inventoryComplete,
  );
});

test(
  "exclusion decisions respect Windows Git aliases in both directions",
  { skip: process.platform !== "win32" },
  async (t) => {
    for (const [prefix, filter] of [
      ["DATA", "data/**"],
      ["DATA", "DATA/**"],
      ["DATA", "DATA/item.json"],
    ]) {
      const { root } = fixture(t, [filter], {
        "good.json": "0\n",
        "data/item.json": "[1]",
      });
      const git = (args) =>
        execFileSync("git", ["-C", root, ...args], {
          windowsHide: true,
          encoding: "utf8",
        }).trim();
      const blob = git(["hash-object", "-w", "--", "data/item.json"]);
      git([
        "update-index",
        "--add",
        "--cacheinfo",
        "100644",
        blob,
        prefix + "/item.json",
      ]);
      await assert.rejects(
        repositoryEvents({ root }, "format", { all: true }),
        /Conflicting repository exclusion/u,
      );
      assert.equal(readFileSync(join(root, "data/item.json"), "utf8"), "[1]");
    }
  },
);

test("locks are ordinarily checked, intentionally excludable and never generic write targets", async (t) => {
  const { root, policy, run } = fixture(
    t,
    ["**/package-lock.json", "x/npm-shrinkwrap.json"],
    {
      "package-lock.json": "{",
      "x/npm-shrinkwrap.json": "{",
      "src.json": "true\n",
    },
    ["package-lock.json", "x/npm-shrinkwrap.json"],
  );
  const terminal = (await repositoryEvents({ root })).at(-1);
  assert.equal(terminal.excludedSourceCount, "2");
  assert.equal(terminal.contractSatisfied, true);
  assert.equal(run(["check", "--", "package-lock.json"]).status, 1);
  assert.equal(
    run([
      "format",
      "--write",
      "--preflight=repository",
      "--",
      "x/npm-shrinkwrap.json",
    ]).status,
    2,
  );
  policy([]);
  assert.equal(
    (await repositoryEvents({ root })).at(-1).contractSatisfied,
    false,
  );
});

test("pruning never visits contents and never supplies an invented omitted count", async (t) => {
  const { root, put } = fixture(t, ["vendor/**"], { "good.json": "0\n" });
  for (let i = 0; i < 60; i++) put(`vendor/d${i}/private.jsonc`, "invalid");
  const terminal = (
    await repositoryEvents({
      root,
      capacityLimits: { maxPhysicalAndNativeSources: 2 },
    })
  ).at(-1);
  assert.equal(terminal.inventoryMemberCount, "2");
  assert.equal(terminal.excludedSourceCount, "0");
  assert.equal(terminal.prunedDirectoryCount, "1");
  const controller = new AbortController();
  const session = await openJsonRepositorySession({
    root,
    signal: controller.signal,
  });
  try {
    await assert.rejects(async () => {
      for await (const event of session.check()) {
        if (event.type === "directory-excluded")
          controller.abort(new Error("stop discovery"));
        assert.notEqual(event.type, "execution-terminal");
      }
    }, /stop discovery|cancel/u);
  } finally {
    await session.close();
  }
});
