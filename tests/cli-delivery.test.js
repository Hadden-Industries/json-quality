// SPDX-License-Identifier: AGPL-3.0-only
// Consume real process streams and mutate only one piece of evidence at a time.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { validateJsonQualityEvent } from "../src/events.js";
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { temporaryDirectory } from "./temporary-directory.js";
import { temporaryRepository } from "./temporary-repository.js";
import { renderHumanEvent } from "../src/cli-messages.js";
const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

test("a caller withholding EOF cannot produce a source verdict or hang past its deadline", async (t) => {
  const root = temporaryDirectory(t, "delivery-eof-");
  const child = spawn(
    process.execPath,
    [cli, "check", "--stdin", "--ndjson", "--max-check-time-ms", "500"],
    {
      cwd: root,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 10000,
    },
  );
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.resume();
  child.stdin.on("error", () => {});
  const closed = once(child, "close");
  child.stdin.write("{}\n");
  const [code, signal] = await closed;
  assert.equal(signal, null);
  assert.equal(code, 2);
  assert.doesNotMatch(output, /"type":"terminal"/u);
});

test("failure evidence cannot assert a different operation or grant repository credit", () => {
  const failure = {
    type: "failure",
    schemaVersion: 7,
    requestId: "failure",
    code: "operation-failed",
    message: "Cannot proceed.",
    truncated: false,
  };
  assert.ok(validateJsonQualityEvent(failure));
  const selected = {
    ...failure,
    operation: "format",
    stage: "preflight",
    selectionBasis: "named",
    operationScope: {
      kind: "selected-files",
      policy: "repository",
      completeRepositoryCheck: false,
    },
    writtenPathCount: "0",
    uncertainPath: null,
  };
  assert.ok(validateJsonQualityEvent(selected));
  for (const change of [
    { operation: "qualify-git" },
    { selectionBasis: "all" },
    { operationScope: undefined },
    { operation: "check" },
    { writtenPathCount: undefined },
    {
      operationScope: {
        kind: "repository",
        policy: "repository",
        completeRepositoryCheck: true,
      },
    },
  ])
    assert.equal(validateJsonQualityEvent({ ...selected, ...change }), false);
});
const run = (root, args, input = "") => {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    windowsHide: true,
    encoding: "utf8",
    input,
    timeout: 30000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
};
test("compound human output has one command outcome and identifies the actual preflight", (t) => {
  const root = temporaryRepository(t, "command-result-");
  writeFileSync(join(root, "a.json"), "{}\n");
  writeFileSync(join(root, "b.json"), "{}\n");
  for (const [args, opening, closing] of [
    [["check"], /Repository check/u, /Complete repository contract satisfied/u],
    [
      ["check", "--", "a.json", "b.json"],
      /Selected-file check/u,
      /Selected files checked/u,
    ],
    [
      ["format", "--dry-run", "--", "a.json"],
      /format preview.*selected-files.*named/iu,
      /Formatting preview complete/u,
    ],
    [
      ["format", "--dry-run", "--preflight=repository", "--", "a.json"],
      /format preview.*repository.*named/iu,
      /Formatting preview complete/u,
    ],
    [
      ["normalize", "--dry-run", "--all"],
      /normalize preview.*repository.*all/iu,
      /Normalization preview complete/u,
    ],
  ]) {
    const result = run(root, args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "");
    assert.match(result.stderr.split("\n")[0], opening);
    assert.match(result.stderr, closing);
    assert.doesNotMatch(result.stderr, /Raw source contract/u);
    if (args[0] !== "check")
      assert.doesNotMatch(result.stderr, /Complete repository contract/u);
    const quiet = run(root, ["--quiet", ...args]);
    assert.equal(quiet.status, 0, quiet.stderr);
    assert.equal(quiet.stdout + quiet.stderr, "");
  }
});
test("failure advice follows the code even if a filename resembles an unrelated failure", () => {
  const message = "quota-changed-producer.json";
  const generic = renderHumanEvent({
    type: "failure",
    code: "operation-failed",
    message,
  });
  assert.doesNotMatch(generic, /resource control|regenerate|fresh source/u);
  assert.match(
    renderHumanEvent({ type: "failure", code: "rewrite-protected", message }),
    /producer/u,
  );
  assert.match(
    renderHumanEvent({ type: "failure", code: "rewrite-stale", message }),
    /fresh source/u,
  );
  assert.match(
    renderHumanEvent({ type: "failure", code: "rewrite-capacity", message }),
    /resource control/u,
  );
});
test("an admitted but protected batch reports its scope and zero effects without exposing input", (t) => {
  const root = temporaryDirectory(t, "command-refused-");
  const secret = '{"private":"never print this"}';
  writeFileSync(join(root, "a.json"), secret);
  writeFileSync(join(root, "package-lock.json"), "{}\n");
  const result = run(root, [
    "format",
    "--write",
    "--ndjson",
    "--request-id",
    "closed",
    "--",
    "a.json",
    "package-lock.json",
  ]);
  assert.equal(result.status, 2);
  const last = JSON.parse(result.stdout.trim().split("\n").at(-1));
  assert.equal(last.requestId, "closed");
  assert.equal(last.operation, "format");
  assert.equal(last.operationScope.kind, "selected-files");
  assert.equal(last.selectionBasis, "named");
  assert.equal(last.code, "rewrite-protected");
  assert.equal(last.writtenPathCount, "0");
  assert.equal(last.uncertainPath, null);
  assert.doesNotMatch(result.stdout + result.stderr, /never print this/u);
  assert.equal(readFileSync(join(root, "a.json"), "utf8"), secret);
});
test("a request needs correlated command evidence, a matching process exit and complete delivery", async (t) => {
  const { commandEvidence } = await import("../src/command-result.js");
  const root = temporaryRepository(t, "evidence-");
  writeFileSync(join(root, "a.json"), "1");
  const result = run(root, [
    "format",
    "--write",
    "--preflight=repository",
    "--ndjson",
    "--request-id",
    "effect-1",
    "--",
    "a.json",
  ]);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const events = result.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    requestId: "effect-1",
    operation: "format",
    kind: "repository",
    policy: "repository",
    selectionBasis: "named",
    dryRun: false,
    files: ["a.json"],
  };
  const settle = (records, status = 0, complete = true) => {
    const receiver = commandEvidence(request);
    for (const record of records) receiver.accept(record);
    return receiver.finish({ status, complete });
  };
  assert.equal(settle(events).writtenPathCount, "1");
  assert.throws(() => settle(events, 1));
  assert.throws(() => settle(events, null));
  assert.throws(() => settle(events, 0, false));
  const preflight = events.findIndex((e) => e.type === "execution-terminal");
  assert.ok(preflight > 0);
  for (const records of [
    events.slice(0, preflight + 1),
    events.slice(0, -1),
    [...events, events.at(-1)],
    [...events, events[0]],
    events.filter((e) => e.type !== "written"),
    events.filter((e) => e.type !== "write-preflight"),
    events.filter((e) => e.type !== "execution-terminal"),
  ])
    assert.throws(() => settle(records));
  for (const mutate of [
    (list) => {
      list.at(-1).operationScope.kind = "selected-files";
    },
    (list) => {
      list.at(-1).writtenPathCount = "0";
    },
    (list) => {
      list.at(-1).selectionBasis = "all";
    },
    (list) => {
      list[1].requestId = "wrong";
    },
    (list) => {
      list[0].schemaVersion = 6;
    },
    (list) => {
      list.at(-1).operation = "normalize";
    },
    (list) => {
      list.find((item) => item.type === "written").path = "b.json";
    },
  ]) {
    const copy = structuredClone(events);
    mutate(copy);
    assert.throws(() => settle(copy));
  }
});

test("interruption and cleanup failure retain physical recovery evidence and withhold success", (t) => {
  const entry = fileURLToPath(
    new URL("./cli-effect-probe.mjs", import.meta.url),
  );
  for (const fault of ["interrupt", "cleanup"]) {
    const root = temporaryDirectory(t, "delivery-recovery-");
    writeFileSync(join(root, "a.json"), "1");
    const result = spawnSync(process.execPath, [entry, fault], {
      cwd: root,
      windowsHide: true,
      encoding: "utf8",
      timeout: 30000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.equal(readFileSync(join(root, "a.json"), "utf8"), "1\n");
    const events = result.stdout.trim().split("\n").map(JSON.parse);
    assert.ok(events.every((e) => e.requestId === "recovery"));
    assert.ok(!events.some((e) => e.type === "write-terminal"));
    const last = events.at(-1);
    assert.equal(
      events.filter((e) => e.type === "write-failure" || e.type === "failure")
        .length,
      1,
    );
    assert.equal(last.operation, "format");
    assert.equal(last.writtenPathCount, fault === "interrupt" ? "0" : "1");
    assert.equal(last.uncertainPath, fault === "interrupt" ? "a.json" : null);
    assert.equal(
      last.code,
      fault === "interrupt" ? "rewrite-cancelled" : "cleanup-failed",
    );
    assert.equal(last.stage, fault === "interrupt" ? "replacement" : "cleanup");
  }
});
