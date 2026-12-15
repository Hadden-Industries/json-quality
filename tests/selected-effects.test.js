// SPDX-License-Identifier: AGPL-3.0-only
// Observe physical effects independently from the writer's terminal.
import {
  observeSelection,
  restoreSelectionHooks,
} from "./selection-observer.mjs";
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  unlinkSync,
  readdirSync,
  statSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import test, { after } from "node:test";
import { temporaryDirectory } from "./temporary-directory.js";
import { temporaryRepository } from "./temporary-repository.js";
import {
  openJsonRepositorySession,
  validateJsonQualityEvent,
} from "../src/index.js";
import { rewriteSelectedFiles } from "../src/selected-rewrite.js";
import { selectedAuthority } from "../src/selected-authority.js";
import { NativeSession } from "../src/native-session.js";

after(restoreSelectionHooks);

test("changed siblings require staging access in every destination directory before admission", async (t) => {
  if (process.geteuid?.() === 0)
    return t.skip(
      "A privileged process bypasses directory write restrictions.",
    );
  const root = temporaryDirectory(t, "write-directory-"),
    directory = join(root, "sub");
  mkdirSync(directory);
  const files = ["a.json", "sub/b.json"];
  for (const path of files) writeFileSync(join(root, path), "1");
  function stagingAccess(allow) {
    if (process.platform !== "win32")
      return chmodSync(directory, allow ? 0o755 : 0o555);
    // Deny only creating files in the disposable directory. Its existing
    // file remains readable and its own access metadata does not change.
    const script = [
      "$ErrorActionPreference = 'Stop'",
      "$directory = [IO.DirectoryInfo]::new($env:JSON_QUALITY_TEST_DIRECTORY)",
      "$acl = $directory.GetAccessControl()",
      "$user = [Security.Principal.WindowsIdentity]::GetCurrent().User",
      "$rule = [Security.AccessControl.FileSystemAccessRule]::new($user, 'CreateFiles', 'Deny')",
      allow
        ? "$acl.RemoveAccessRuleSpecific($rule)"
        : "$acl.AddAccessRule($rule)",
      "$directory.SetAccessControl($acl)",
    ];
    childProcess.execFileSync(
      join(
        process.env.SystemRoot,
        "System32",
        "WindowsPowerShell",
        "v1.0",
        "powershell.exe",
      ),
      ["-NoProfile", "-NonInteractive", "-Command", script.join("\n")],
      {
        env: { ...process.env, JSON_QUALITY_TEST_DIRECTORY: directory },
        windowsHide: true,
        timeout: 30000,
      },
    );
  }
  const invoke = (dryRun) =>
    Array.fromAsync(
      rewriteSelectedFiles({ root, files, operation: "format", dryRun }),
    );
  stagingAccess(false);
  try {
    const preview = await invoke(true);
    assert.equal(preview.at(-1).changedPathCount, "2");
    const refused = await invoke(false);
    assert.equal(refused.at(-1).type, "write-failure");
    assert.equal(refused.at(-1).preflightComplete, false);
    assert.equal(refused.at(-1).writtenPathCount, "0");
    assert.ok(
      !refused.some(
        (e) => e.type === "write-preflight" || e.type === "written",
      ),
    );
    for (const path of files)
      assert.equal(readFileSync(join(root, path), "utf8"), "1");
    assert.deepEqual(readdirSync(directory), ["b.json"]);
  } finally {
    stagingAccess(true);
  }
  // A consumer can pause the writer at preflight. Losing access to a later
  // member at that boundary must still prevent the first replacement.
  let final,
    paused = false;
  try {
    for await (const event of rewriteSelectedFiles({
      root,
      files,
      operation: "format",
      dryRun: false,
    })) {
      if (event.type === "write-preflight") {
        paused = true;
        stagingAccess(false);
      }
      final = event;
    }
    assert.ok(paused);
    assert.equal(final.type, "write-failure");
    assert.equal(final.writtenPathCount, "0");
    assert.equal(final.uncertainPath, null);
    for (const path of files)
      assert.equal(readFileSync(join(root, path), "utf8"), "1");
  } finally {
    stagingAccess(true);
  }
  assert.equal((await invoke(false)).at(-1).writtenPathCount, "2");
  for (const path of files)
    assert.equal(readFileSync(join(root, path), "utf8"), "1\n");
});

test("selected Git membership bounds stdout independently of diagnostic output", async (t) => {
  const root = temporaryRepository(t, "membership-output-");
  const files = ["a.json"];
  writeFileSync(join(root, files[0]), "1\n");
  childProcess.execFileSync("git", [
    "-C",
    root,
    "-c",
    "core.autocrlf=false",
    "add",
    "--",
    ...files,
  ]);
  const membership = childProcess.execFileSync("git", [
    "-C",
    root,
    "ls-files",
    "--stage",
    "-z",
    "--",
    ...files,
  ]);
  const observe = (maxGitOutputBytes) =>
    selectedAuthority(
      {
        root,
        numericResources: {
          admission: { maxGitTimeMs: 10000, maxGitOutputBytes },
          runtime: { terminationGraceMs: 1000 },
        },
      },
      files,
    );
  assert.equal((await observe(8192)).tracked(files[0]), true);

  const spawn = childProcess.spawn,
    diagnosticBytes = 5120;
  let stdout = membership;
  const fixture = t.mock.method(
    childProcess,
    "spawn",
    (tool, args, options) => {
      if (tool !== "git" || args[2] !== "ls-files")
        return spawn(tool, args, options);
      return spawn(
        process.execPath,
        [
          "-e",
          "process.stdout.write(Buffer.from(process.argv[1], 'base64')); process.stderr.write('x'.repeat(Number(process.argv[2])));",
          stdout.toString("base64"),
          String(diagnosticBytes),
        ],
        options,
      );
    },
  );
  syncBuiltinESMExports();
  try {
    for (const limit of [diagnosticBytes + membership.length, null]) {
      const authority = await observe(limit);
      assert.equal(authority.tracked(files[0]), true);
      await authority.recheck();
    }
    await assert.rejects(observe(diagnosticBytes), {
      code: "native-tool-output-capacity",
    });
    await assert.rejects(observe(diagnosticBytes + membership.length - 1), {
      code: "native-tool-output-capacity",
    });
    stdout = Buffer.alloc(4096, 0x61);
    await assert.rejects(observe(null), {
      code: "native-tool-output-capacity",
    });
  } finally {
    fixture.mock.restore();
    syncBuiltinESMExports();
  }
});

test("full preflight cannot admit a target inside another worktree", async (t) => {
  const root = temporaryRepository(t, "outer-repair-");
  const nested = join(root, "inner");
  mkdirSync(nested);
  const { execFileSync } = await import("node:child_process");
  execFileSync("git", ["init", "--quiet", nested], { windowsHide: true });
  writeFileSync(join(nested, "data.json"), "1");
  writeFileSync(join(root, "control.json"), "1\n");
  const session = await openJsonRepositorySession({ root, retainValues: true });
  try {
    await Array.fromAsync(session.check());
    const last = (
      await Array.fromAsync(
        session.rewrite("format", { files: ["inner/data.json"] }),
      )
    ).at(-1);
    assert.equal(last.type, "write-failure");
    assert.equal(last.writtenPathCount, "0");
    assert.equal(readFileSync(join(nested, "data.json"), "utf8"), "1");
  } finally {
    await session.close();
  }
});
test("a paused no-op write cannot report stale permissions", async (t) => {
  const root = temporaryRepository(t, "noop-recheck-");
  mkdirSync(join(root, ".git", "info"), { recursive: true });
  const path = join(root, "a.json");
  writeFileSync(path, "1\n");
  const { terminal, observed } = await repair(
    root,
    "format",
    ["a.json"],
    false,
    (event) => {
      if (event.type === "write-preflight")
        writeFileSync(join(root, ".git", "info", "exclude"), "a.json\n");
    },
  );
  assert.equal(terminal.type, "write-failure");
  assert.equal(terminal.writtenPathCount, "0");
  assert.deepEqual(observed.replacements, []);
});

for (const [mode, mutation] of [
  ["selected", "permission"],
  ["repository named", "permission"],
  ["bulk", "permission"],
  ["selected", "policy freshness"],
])
  test(
    "a later " + mode + " destination is never staged after losing " + mutation,
    async (t) => {
      const root = temporaryRepository(t, "later-stage-recheck-");
      const files = ["a.json", "b.json"];
      for (const path of files) writeFileSync(join(root, path), "1");
      const session =
        mode === "selected"
          ? undefined
          : await openJsonRepositorySession({ root, retainValues: true });
      const observed = observeSelection(root);
      try {
        if (session) await Array.fromAsync(session.check());
        const events = session
          ? session.rewrite(
              "format",
              mode === "bulk" ? { all: true } : { files },
            )
          : rewriteSelectedFiles({
              root,
              operation: "format",
              files,
              dryRun: false,
            });
        let final;
        for await (const event of events) {
          final = event;
          if (event.type === "written" && event.path === "a.json") {
            if (mutation === "permission")
              writeFileSync(join(root, ".git", "info", "exclude"), "b.json\n");
            else writeFileSync(join(root, ".json-quality.json"), "{}\n");
          }
        }
        assert.equal(final.type, "write-failure");
        assert.equal(final.writtenPathCount, "1");
        assert.equal(final.uncertainPath, null);
        assert.deepEqual(observed.replacements, ["a.json"]);
        assert.ok(
          observed.opened.some((path) =>
            path.startsWith(".a.json.json-quality-"),
          ),
        );
        assert.ok(
          !observed.opened.some((path) =>
            path.startsWith(".b.json.json-quality-"),
          ),
        );
        assert.equal(final.code, "rewrite-stale");
        assert.equal(readFileSync(join(root, "a.json"), "utf8"), "1\n");
        assert.equal(readFileSync(join(root, "b.json"), "utf8"), "1");
      } finally {
        observed.restore();
        await session?.close();
      }
    },
  );

test("full preview reports a newly indexed path as stale", async (t) => {
  const root = temporaryRepository(t, "preview-changed-index-");
  writeFileSync(join(root, "a.json"), "1");
  const session = await openJsonRepositorySession({ root, retainValues: true });
  try {
    await Array.fromAsync(session.check());
    let final;
    for await (const event of session.rewrite("format", {
      all: true,
      dryRun: true,
    })) {
      final = event;
      if (event.type === "format-preview-change")
        childProcess.execFileSync("git", ["-C", root, "add", "--", "a.json"], {
          windowsHide: true,
        });
    }
    assert.equal(final.type, "write-failure");
    assert.equal(final.code, "rewrite-stale");
    assert.equal(final.writtenPathCount, "0");
    assert.equal(readFileSync(join(root, "a.json"), "utf8"), "1");
  } finally {
    await session.close();
  }
});

test("a selected preview reports a digest discrepancy as stale after reopening unchanged metadata", async (t) => {
  const root = temporaryDirectory(t, "preview-changed-digest-");
  const path = join(root, "a.json");
  writeFileSync(path, "1");
  const command = NativeSession.prototype.command;
  let rechecking = false,
    changed = false;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      const reply = await command.call(this, name, args);
      if (
        rechecking &&
        name === "rewrite-obs" &&
        reply.result.member?.path === "a.json"
      ) {
        reply.result.member.sha256 = "0".repeat(64);
        changed = true;
      }
      return reply;
    },
  );
  const result = await repair(root, "format", ["a.json"], true, ({ type }) => {
    if (type === "format-preview-change") rechecking = true;
  });
  assert.equal(changed, true);
  assert.equal(result.terminal.type, "write-failure");
  assert.equal(result.terminal.code, "rewrite-stale");
  assert.match(result.terminal.message, /changed after capture/u);
  assert.deepEqual(result.observed.replacements, []);
  assert.equal(readFileSync(path, "utf8"), "1");
});

const digest = (text) => createHash("sha256").update(text).digest("hex");
const cases = [
  ["format", '{"n":1.00}', '{\n  "n": 1.00\n}\n'],
  ["normalize", '{"e\\u0301":"e\\u0301","n":1.00}', '{"é":"é","n":1.00}'],
];

/** Observe one whole request, including admission, cleanup and repeated no-op. */
async function repair(
  root,
  operation,
  files,
  dryRun = false,
  afterEvent = undefined,
) {
  const observed = observeSelection(root),
    events = [];
  try {
    for await (const event of rewriteSelectedFiles({
      root,
      operation,
      files,
      dryRun,
      requestId: "guarded",
    })) {
      assert.equal(
        validateJsonQualityEvent(event),
        true,
        JSON.stringify(event),
      );
      assert.equal(event.requestId, "guarded");
      events.push(event);
      await afterEvent?.(event);
    }
  } finally {
    observed.restore();
  }
  assert.equal(observed.workers, 0);
  assert.ok(!observed.opened.includes("peer.json"));
  assert.deepEqual(observed.directories, []);
  return { observed, events, terminal: events.at(-1) };
}

for (const [operation, before, after] of cases)
  for (const standalone of [true, false]) {
    test(
      operation +
        " checks all candidates and writes only changed members " +
        (standalone ? "outside Git" : "inside Git"),
      async (t) => {
        const root = (standalone ? temporaryDirectory : temporaryRepository)(
            t,
            "repair-batch-",
          ),
          file = join(root, "a.json"),
          peer = join(root, "peer.json"),
          files = ["a.json", "z.json"];
        writeFileSync(file, before);
        writeFileSync(peer, "{");
        writeFileSync(join(root, "z.json"), "{}\n");
        const original = statSync(file, { bigint: true });
        const preview = await repair(root, operation, files, true);
        assert.equal(preview.terminal.changedPathCount, "1");
        assert.equal(preview.terminal.selectedPathCount, "2");
        assert.equal(preview.terminal.selectionBasis, "named");
        assert.equal(preview.terminal.operationScope.kind, "selected-files");
        assert.deepEqual(preview.observed.replacements, []);
        assert.equal(readFileSync(file, "utf8"), before);
        const candidate = preview.events.find(
          (item) =>
            item.scope === "candidate" &&
            item.type === "source" &&
            item.path === "a.json",
        );
        assert.equal(candidate.source.sha256, digest(after));
        assert.equal(
          candidate.source.byteLength,
          String(Buffer.byteLength(after)),
        );
        const write = await repair(root, operation, files);
        assert.equal(
          write.terminal.type,
          "write-terminal",
          write.terminal.message,
        );
        assert.equal(write.terminal.writtenPathCount, "1");
        assert.equal(write.terminal.changedPathCount, "1");
        assert.deepEqual(write.observed.replacements, ["a.json"]);
        assert.equal(
          write.events.find((event) => event.type === "written").sha256,
          digest(after),
        );
        assert.equal(readFileSync(file, "utf8"), after);
        const replaced = statSync(file, { bigint: true });
        assert.notEqual(replaced.ino, original.ino);
        const repeated = await repair(root, operation, files);
        assert.equal(repeated.terminal.writtenPathCount, "0");
        assert.equal(repeated.terminal.changedPathCount, "0");
        assert.deepEqual(repeated.observed.replacements, []);
        assert.equal(statSync(file, { bigint: true }).ino, replaced.ino);
        assert.equal(readFileSync(peer, "utf8"), "{");
        if (standalone)
          for (const result of [preview, write, repeated])
            assert.equal(result.observed.processes.length, 0);
        if (operation === "normalize") {
          assert.equal(JSON.parse(before)["é"], "é");
          assert.equal(JSON.parse(after)["é"], undefined);
          assert.equal(JSON.parse(after)["é"], "é");
        }
      },
    );
  }
test("a collision in the last eligible document blocks normalization and leaves the protected inventory unchanged", async (t) => {
  const root = temporaryRepository(t, "bulk-nfc-");
  const decomposed = '"e\\u0301"\n';
  const data = {
    "a.json": decomposed,
    "generated.json": "0\n",
    "ignored.json": "0\n",
    "preserve.json": decomposed,
    "package-lock.json": "{}\n",
    "z.json": '{"é":1,"e\\u0301":2}\n',
  };
  for (const [name, text] of Object.entries(data))
    writeFileSync(join(root, name), text);
  writeFileSync(join(root, ".gitignore"), "ignored.json\n");
  const policy = {
    exceptions: [
      {
        paths: ["generated.json"],
        allowSourceRewrites: false,
        owner: "fixture generator",
        reason: "Keep producer-owned output.",
      },
      {
        paths: ["preserve.json"],
        normalization: "preserve",
        owner: "fixture",
        reason: "Keep exact keys.",
      },
    ],
  };
  writeFileSync(
    join(root, ".json-quality.json"),
    JSON.stringify(policy, null, 2) + "\n",
  );
  async function bulk(dryRun) {
    const session = await openJsonRepositorySession({
      root,
      retainValues: true,
    });
    try {
      await Array.fromAsync(session.check());
      return (
        await Array.fromAsync(
          session.rewrite("normalize", { all: true, dryRun }),
        )
      ).at(-1);
    } finally {
      await session.close();
    }
  }
  for (const dryRun of [false, true]) {
    const refusal = await bulk(dryRun);
    assert.equal(
      refusal.type,
      dryRun ? "normalization-preview-terminal" : "write-failure",
    );
    assert.equal(refusal.code, "rewrite-unsafe-source");
    assert.equal(refusal.preflightComplete, false);
    if (!dryRun) assert.equal(refusal.writtenPathCount, "0");
    assert.deepEqual(refusal.skippedPathCounts, {
      protected: "2",
      preserved: "1",
      stream: "0",
      nonphysical: "0",
      ignored: "1",
    });
    for (const [name, text] of Object.entries(data))
      assert.equal(readFileSync(join(root, name), "utf8"), text);
  }
  writeFileSync(join(root, "z.json"), "{}\n");
  const preview = await bulk(true);
  assert.equal(preview.changedPathCount, "1", preview.message);
  assert.equal(preview.skippedPathCounts.preserved, "1");
  assert.equal(preview.skippedPathCounts.protected, "2");
  assert.equal(preview.skippedPathCounts.ignored, "1");
  assert.equal((await bulk(false)).writtenPathCount, "1");
  assert.equal(readFileSync(join(root, "a.json"), "utf8"), '"é"\n');
  assert.equal(readFileSync(join(root, "preserve.json"), "utf8"), decomposed);
  assert.equal((await bulk(false)).writtenPathCount, "0");
});

test("bulk preview refuses a changed ignore selection with identical skip counts", async (t) => {
  const root = temporaryRepository(t, "bulk-ignore-swap-"),
    ignore = join(root, ".git", "info", "exclude");
  for (const path of ["a.json", "b.json"])
    writeFileSync(join(root, path), "0\n");
  writeFileSync(ignore, "a.json\n");
  const session = await openJsonRepositorySession({ root, retainValues: true });
  try {
    const checked = await Array.fromAsync(session.check());
    assert.equal(checked.at(-1).contractSatisfied, true);
    const command = NativeSession.prototype.command;
    let enumerations = 0;
    t.mock.method(NativeSession.prototype, "command", function (name, args) {
      if (name === "census-next" && args.after === "" && ++enumerations === 2)
        writeFileSync(ignore, "b.json\n");
      return command.call(this, name, args);
    });
    const events = await Array.fromAsync(
      session.rewrite("format", { all: true, dryRun: true }),
    );
    const terminal = events.at(-1);
    assert.equal(enumerations, 3);
    assert.equal(terminal.type, "write-failure");
    assert.equal(terminal.code, "rewrite-stale");
    assert.equal(terminal.skippedPathCounts.ignored, "1");
    assert.equal(terminal.writtenPathCount, "0");
    assert.deepEqual(
      events
        .filter(({ type }) => type === "format-preview-change")
        .map(({ path }) => path),
      ["b.json"],
    );
    for (const path of ["a.json", "b.json"])
      assert.equal(readFileSync(join(root, path), "utf8"), "0\n");
  } finally {
    await session.close();
  }
});

for (const mutation of ["none", "bytes", "ignore"])
  test(
    "a bulk peer refusal retains fresh observations after provisional delivery: " +
      mutation,
    async (t) => {
      const root = temporaryRepository(t, "preview-refused-peer-");
      const path = join(root, "a.json");
      const original = '"e\\u0301"\n';
      const changed = '"different"\n';
      writeFileSync(path, original);
      writeFileSync(join(root, "package-lock.json"), "{");
      const session = await openJsonRepositorySession({
        root,
        retainValues: true,
      });
      try {
        const check = (await Array.fromAsync(session.check())).at(-1);
        assert.equal(check.type, "execution-terminal");
        assert.equal(check.contractSatisfied, false);
        let candidate, final;
        for await (const event of session.rewrite("normalize", {
          all: true,
          dryRun: true,
        })) {
          final = event;
          if (
            event.type !== "terminal" ||
            event.scope !== "candidate" ||
            event.path !== "a.json"
          )
            continue;
          assert.equal(candidate, undefined);
          assert.equal(event.normalizeEligible, true);
          candidate = event;
          if (mutation === "bytes") writeFileSync(path, changed);
          if (mutation === "ignore")
            writeFileSync(join(root, ".git", "info", "exclude"), "a.json\n");
        }
        assert.ok(candidate);
        assert.equal(final.preflightComplete, false);
        if (mutation === "none") {
          assert.equal(final.type, "normalization-preview-terminal");
          assert.equal(final.code, "rewrite-peer-preflight-failed");
          assert.equal(final.sourceObservationsComplete, true);
        } else {
          assert.equal(final.type, "write-failure");
          assert.equal(final.code, "rewrite-stale");
          assert.equal(final.complete, false);
          assert.equal(final.writtenPathCount, "0");
        }
        assert.equal(
          readFileSync(path, "utf8"),
          mutation === "bytes" ? changed : original,
        );
      } finally {
        await session.close();
      }
    },
  );

test("repairable drift beside a valid protected peer keeps the existing ignore batches", async (t) => {
  const root = temporaryRepository(t, "preview-valid-peer-");
  writeFileSync(join(root, "a.json"), '"e\\u0301"\n');
  writeFileSync(join(root, "package-lock.json"), "{}\n");
  const session = await openJsonRepositorySession({ root, retainValues: true });
  const observed = observeSelection(root);
  try {
    const check = (await Array.fromAsync(session.check())).at(-1);
    assert.equal(check.contractSatisfied, false);
    const terminal = (
      await Array.fromAsync(
        session.rewrite("normalize", { all: true, dryRun: true }),
      )
    ).at(-1);
    assert.equal(terminal.type, "normalization-preview-terminal");
    assert.equal(terminal.preflightComplete, true);
    assert.equal(terminal.changedPathCount, "1");
    assert.equal(
      observed.processes.filter(({ spawnargs }) =>
        spawnargs?.includes("check-ignore"),
      ).length,
      2,
    );
  } finally {
    observed.restore();
    await session.close();
  }
});

test("a failing logical candidate rechecks its container after provisional delivery", async (t) => {
  for (const mutate of [false, true]) {
    const root = temporaryRepository(t, "preview-refused-link-");
    const path = "a.json";
    const member = "embedded.json";
    const input = '"e\u0301"\n';
    const identity = {
      sha256: digest(input),
      byteLength: String(Buffer.byteLength(input)),
    };
    const container = '{\n  "data": "\\"e\u0301\\"\\n"\n}\n';
    writeFileSync(join(root, path), container);
    writeFileSync(
      join(root, ".json-quality.json"),
      JSON.stringify(
        {
          exceptions: [
            {
              paths: [member],
              normalization: "preserve",
              formatContract: "preserved-bytes",
              allowSourceRewrites: false,
              owner: "Fixture",
              reason: "Exact logical member bytes",
              expected: { ...identity, diagnostics: [] },
            },
          ],
        },
        null,
        2,
      ) + "\n",
    );
    const session = await openJsonRepositorySession({
      root,
      retainValues: true,
      logicalProviders: [
        {
          definition: {
            id: "embedded",
            minimumDocuments: 1,
            containerPaths: [path],
          },
          async *inventory() {
            yield {
              path: member,
              containerPath: path,
              pointer: "/data",
              encoding: "utf8",
              ...identity,
            };
          },
        },
      ],
    });
    try {
      const before = await Array.fromAsync(session.check());
      assert.equal(
        before.find(
          (event) => event.type === "terminal" && event.path === member,
        )?.contractSatisfied,
        true,
      );
      let candidate, final;
      for await (const event of session.rewrite("normalize", {
        files: [path],
        dryRun: true,
      })) {
        final = event;
        if (
          event.type !== "terminal" ||
          event.scope !== "candidate" ||
          event.path !== member
        )
          continue;
        assert.equal(event.contractSatisfied, false);
        candidate = event;
        if (mutate) writeFileSync(join(root, path), "{}\n");
      }
      assert.ok(candidate);
      if (mutate) {
        assert.equal(final.type, "write-failure");
        assert.equal(final.code, "rewrite-stale");
        assert.equal(final.writtenPathCount, "0");
      } else {
        assert.equal(final.type, "normalization-preview-terminal");
        assert.equal(final.code, "rewrite-candidate-not-accepted");
        assert.equal(final.sourceObservationsComplete, true);
      }
      assert.equal(
        readFileSync(join(root, path), "utf8"),
        mutate ? "{}\n" : container,
      );
    } finally {
      await session.close();
    }
  }
});

test("a lost acknowledgement identifies the uncertain destination and retains the confirmed prefix", async (t) => {
  const root = temporaryDirectory(t, "repair-ack-"),
    files = ["a.json", "b.json", "c.json"];
  for (const file of files) writeFileSync(join(root, file), "1");
  const original = NativeSession.prototype.command;
  let attempts = 0;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      if (name === "rewrite-written" && ++attempts === 2)
        throw new Error("lost acknowledgement");
      return original.call(this, name, args);
    },
  );
  const { terminal, events, observed } = await repair(root, "format", files);
  assert.equal(terminal.type, "write-failure");
  assert.equal(terminal.uncertainPath, "b.json");
  assert.equal(terminal.writtenPathCount, "1");
  assert.deepEqual(
    events.filter((e) => e.type === "written").map((e) => e.path),
    ["a.json"],
  );
  assert.deepEqual(observed.replacements, ["a.json", "b.json"]);
  assert.deepEqual(readdirSync(root).sort(), files);
  assert.deepEqual(
    files.map((name) => readFileSync(join(root, name), "utf8")),
    ["1\n", "1\n", "1"],
  );
});

test("a new worktree boundary after batch preflight prevents the first rename", async (t) => {
  const root = temporaryDirectory(t, "repair-root-change-"),
    path = join(root, "value.json");
  writeFileSync(path, "1");
  const { terminal, observed } = await repair(
    root,
    "format",
    ["value.json"],
    false,
    (event) => {
      if (event.type === "write-preflight") mkdirSync(join(root, ".git"));
    },
  );
  assert.equal(terminal.type, "write-failure");
  assert.equal(terminal.writtenPathCount, "0");
  assert.deepEqual(observed.replacements, []);
  assert.equal(readFileSync(path, "utf8"), "1");
});

test("a policy change in the same process governs fresh SDK sessions", async (t) => {
  const root = temporaryRepository(t, "fresh-session-"),
    config = join(root, ".json-quality.json"),
    a = join(root, "a.json");
  writeFileSync(a, "1");
  for (const protectedNow of [false, true, false]) {
    if (protectedNow)
      writeFileSync(
        config,
        JSON.stringify(
          {
            exceptions: [
              {
                paths: ["a.json"],
                allowSourceRewrites: false,
                owner: "fixture",
                reason: "External producer",
              },
            ],
          },
          null,
          2,
        ) + "\n",
      );
    else if (readFileSync(a, "utf8") === "1\n") unlinkSync(config);
    const session = await openJsonRepositorySession({
      root,
      retainValues: true,
    });
    try {
      await Array.fromAsync(session.check());
      const last = (
        await Array.fromAsync(session.rewrite("format", { files: ["a.json"] }))
      ).at(-1);
      assert.equal(
        last.type,
        protectedNow ? "write-failure" : "write-terminal",
        last.message,
      );
      assert.equal(readFileSync(a, "utf8"), "1\n");
    } finally {
      await session.close();
    }
  }
});

test("a policy appearing during staging blocks the rename and leaves no private stage", async (t) => {
  const root = temporaryDirectory(t, "stage-policy-");
  writeFileSync(join(root, "a.json"), "1");
  const original = NativeSession.prototype.command;
  let intervened = false,
    admitted = false;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      if (name === "read-source" && !intervened && admitted) {
        writeFileSync(join(root, ".json-quality.json"), "{}\n");
        intervened = true;
      }
      return original.call(this, name, args);
    },
  );
  const { terminal, observed } = await repair(
    root,
    "format",
    ["a.json"],
    false,
    (event) => {
      if (event.type === "write-preflight") admitted = true;
    },
  );
  assert.equal(intervened, true);
  assert.equal(terminal.type, "write-failure");
  assert.equal(terminal.writtenPathCount, "0");
  assert.equal(terminal.uncertainPath, null);
  assert.equal(readFileSync(join(root, "a.json"), "utf8"), "1");
  assert.deepEqual(readdirSync(root).sort(), [".json-quality.json", "a.json"]);
  assert.deepEqual(observed.replacements, []);
});
test("an explicitly empty eligible set is a counted no-op for both repository transforms", async (t) => {
  const root = temporaryRepository(t, "bulk-empty-");
  const lock = join(root, "package-lock.json");
  writeFileSync(lock, "{}\n");
  const before = statSync(lock, { bigint: true });
  for (const operation of ["format", "normalize"])
    for (const dryRun of [false, true]) {
      const session = await openJsonRepositorySession({
        root,
        retainValues: true,
      });
      try {
        await Array.fromAsync(session.check());
        const last = (
          await Array.fromAsync(
            session.rewrite(operation, { all: true, dryRun }),
          )
        ).at(-1);
        assert.equal(last.complete, true, last.message);
        assert.equal(last.skippedPathCounts.protected, "1");
        assert.equal(last.selectedPathCount, "0");
        assert.equal(last.changedPathCount, "0");
        if (!dryRun) assert.equal(last.writtenPathCount, "0");
      } finally {
        await session.close();
      }
    }
  assert.equal(statSync(lock, { bigint: true }).ino, before.ino);
});
test("the public session snapshots names before the caller can replace the selection", async (t) => {
  const root = temporaryRepository(t, "sdk-snapshot-");
  const a = join(root, "a.json"),
    b = join(root, "b.json");
  writeFileSync(a, "1");
  writeFileSync(b, "{}\n");
  const session = await openJsonRepositorySession({ root, retainValues: true });
  try {
    await Array.fromAsync(session.check());
    const options = { files: ["a.json"] };
    const result = session.rewrite("format", options);
    options.files[0] = "b.json";
    const events = await Array.fromAsync(result);
    assert.equal(events.at(-1).type, "write-terminal", events.at(-1).message);
    assert.deepEqual(
      events.filter((e) => e.type === "written").map((e) => e.path),
      ["a.json"],
    );
    assert.equal(readFileSync(a, "utf8"), "1\n");
  } finally {
    await session.close();
  }
});

test("an unchanged peer losing permission during the first stage blocks every rename", async (t) => {
  const root = temporaryRepository(t, "stage-ignore-");
  mkdirSync(join(root, ".git", "info"), { recursive: true });
  writeFileSync(join(root, "a.json"), "1");
  writeFileSync(join(root, "b.json"), "2\n");
  let admitted = false,
    intervened = false;
  const command = NativeSession.prototype.command;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      if (admitted && name === "read-source" && !intervened) {
        writeFileSync(join(root, ".git", "info", "exclude"), "b.json\n");
        intervened = true;
      }
      return command.call(this, name, args);
    },
  );
  const result = await repair(
    root,
    "format",
    ["a.json", "b.json"],
    false,
    (event) => {
      if (event.type === "write-preflight") admitted = true;
    },
  );
  assert.equal(intervened, true);
  assert.deepEqual(result.observed.replacements, []);
  assert.equal(result.terminal.type, "write-failure");
  assert.equal(result.terminal.writtenPathCount, "0");
  assert.equal(readFileSync(join(root, "a.json"), "utf8"), "1");
});

test("cancellation during the native acknowledgement still reports the uncertain destination", async (t) => {
  const root = temporaryDirectory(t, "interrupted-writer-"),
    path = join(root, "a.json");
  writeFileSync(path, "1");
  const controller = new AbortController(),
    command = NativeSession.prototype.command;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      if (name === "rewrite-written") {
        controller.abort(new Error("Cancelled after rename"));
        throw controller.signal.reason;
      }
      return command.call(this, name, args);
    },
  );
  const items = await Array.fromAsync(
    rewriteSelectedFiles({
      root,
      files: ["a.json"],
      operation: "format",
      dryRun: false,
      signal: controller.signal,
    }),
  );
  const last = items.at(-1);
  assert.equal(last.type, "write-failure");
  assert.equal(last.uncertainPath, "a.json");
  assert.equal(last.writtenPathCount, "0");
  assert.equal(readFileSync(path, "utf8"), "1\n");
});
test("path-count refusal precedes copying oversized or sparse caller lists", async (t) => {
  const root = temporaryRepository(t, "sdk-quota-");
  writeFileSync(join(root, "a.json"), "{}\n");
  const session = await openJsonRepositorySession({ root, retainValues: true });
  try {
    await Array.fromAsync(session.check());
    assert.throws(
      () =>
        session.rewrite("format", {
          files: new Array(10000),
          transformControls: { maximumWritePaths: 1 },
        }),
      { code: "rewrite-capacity" },
    );
  } finally {
    await session.close();
  }
});
test("a completed preview returns its temporary selection reservation", async (t) => {
  const root = temporaryRepository(t, "sdk-charge-");
  writeFileSync(join(root, "a.json"), "{}\n");
  let core;
  const command = NativeSession.prototype.command;
  t.mock.method(NativeSession.prototype, "command", function (name, args) {
    if (name === "census-add") core = this;
    return command.call(this, name, args);
  });
  const session = await openJsonRepositorySession({ root, retainValues: true });
  try {
    await Array.fromAsync(session.check());
    const charge = async () =>
      (await core.command("metrics")).result.controlStateReservationBytes;
    const before = await charge();
    assert.ok(BigInt(before) > 0n);
    const preview = await Array.fromAsync(
      session.rewrite("format", { files: ["a.json"], dryRun: true }),
    );
    assert.equal(preview.at(-1).type, "format-preview-terminal");
    assert.equal(await charge(), before);
  } finally {
    await session.close();
  }
});

test("cancellation during the final reservation release withholds a successful rewrite", async (t) => {
  const root = temporaryRepository(t, "release-cancel-");
  writeFileSync(join(root, "a.json"), "1\n");
  const controller = new AbortController(),
    command = NativeSession.prototype.command;
  let completed = false,
    aborted = false;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      const result = await command.call(this, name, args);
      if (name === "rewrite-status") completed = true;
      if (completed && name === "resize-control-state") {
        controller.abort(new Error("cancelled during release"));
        aborted = true;
      }
      return result;
    },
  );
  const session = await openJsonRepositorySession({
    root,
    retainValues: true,
    signal: controller.signal,
  });
  try {
    await Array.fromAsync(session.check());
    await assert.rejects(
      Array.fromAsync(
        session.rewrite("format", { files: ["a.json"], dryRun: true }),
      ),
      /cancelled during release/u,
    );
    assert.equal(aborted, true);
  } finally {
    await session.close();
  }
});
