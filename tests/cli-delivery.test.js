// SPDX-License-Identifier: AGPL-3.0-only
// Consume real process streams and mutate only one piece of evidence at a time.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { validateJsonQualityEvent } from "../src/events.js";
import { commandEvidence } from "../src/command-result.js";
import { normalizationSequence } from "../src/source-observation.js";
import { policyInputsDigest } from "../src/policy-inputs.js";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { temporaryDirectory } from "./temporary-directory.js";
import { temporaryRepository } from "./temporary-repository.js";
import { renderHumanEvent } from "../src/cli-messages.js";
const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

test("qualification discovery owns sink errors and cancellation wins over a prior quality refusal", (t) => {
  const entry = fileURLToPath(
    new URL("./cli-effect-probe.mjs", import.meta.url),
  );
  const root = temporaryDirectory(t, "delivery-late-");
  writeFileSync(join(root, "a.json"), "{");
  for (const fault of ["--help", "--version", "late-cancellation"]) {
    const child = spawnSync(process.execPath, [entry, fault], {
      cwd: root,
      windowsHide: true,
      encoding: "utf8",
      timeout: 10000,
    });
    assert.ifError(child.error);
    assert.equal(child.status, 2, child.stderr + child.stdout);
    if (fault === "late-cancellation") {
      const event = JSON.parse(child.stdout.trim().split("\n").at(-1));
      assert.equal(event.type, "write-failure");
      assert.equal(event.code, "rewrite-cancelled");
      assert.equal(event.writtenPathCount, "0");
      assert.equal(event.uncertainPath, null);
    } else {
      assert.equal(child.stdout, "");
      assert.match(child.stderr, /Discovery sink closed/u);
    }
  }
});

test("resource advice covers real selected-source and diagnostic quotas", (t) => {
  const root = temporaryDirectory(t, "delivery-limits-");
  writeFileSync(join(root, "a.json"), '{"x":1,"x":2,"x":3}');
  writeFileSync(join(root, "b.json"), "{}\n");
  for (const [flag, code] of [
    ["--max-diagnostics", "diagnostic-capacity"],
    ["--max-physical-and-native-sources", "selected-source-capacity"],
  ]) {
    const result = run(root, ["check", flag, "1", "--", "a.json", "b.json"]);
    assert.equal(result.status, 2);
    assert.ok(result.stderr.includes(code), result.stderr);
    assert.match(result.stderr, /resource control/u);
  }
});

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
      list.find(
        (item) => item.type === "execution-terminal",
      ).excludedSourceCount = "42";
    },
    (list) => {
      list.find((item) => item.type === "written").sha256 = "f".repeat(64);
    },
    (list) => {
      list.find((item) => item.type === "written").byteLength = "200";
    },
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

test("the stream reader reconciles selected membership, individual verdicts and findings", async (t) => {
  const { commandEvidence } = await import("../src/command-result.js");
  const root = temporaryDirectory(t, "checked-members-");
  const files = ["one.json", "two.json"];
  for (const name of files) writeFileSync(join(root, name), "{}\n");
  const request = {
    requestId: "members",
    operation: "check",
    kind: "selected-files",
    policy: "repository",
    files,
  };
  const settle = (records, status = 0) => {
    const observer = commandEvidence(request);
    for (const event of records) observer.accept(event);
    return observer.finish({ status, complete: true });
  };
  const check = () =>
    run(root, ["check", "--ndjson", "--request-id", "members", "--", ...files])
      .stdout.trim()
      .split("\n")
      .map(JSON.parse);
  const good = check();
  assert.equal(settle(good).completedSourceCount, "2");
  const reused = structuredClone(good);
  const original = reused.find((event) => event.type === "source").source
    .referenceId;
  for (const event of reused)
    if (event.path === "two.json" && event.source)
      event.source.referenceId = original;
  assert.throws(() => settle(reused));
  const shortened = structuredClone(
    good.filter((item) => item.path !== "two.json"),
  );
  shortened.at(-1).selectedSourceCount = "1";
  shortened.at(-1).completedSourceCount = "1";
  assert.throws(() => settle(shortened));
  for (const key of ["qualityPassed", "contractSatisfied"]) {
    const altered = structuredClone(good);
    altered.find((event) => event.type === "terminal")[key] = false;
    assert.throws(() => settle(altered));
  }
  writeFileSync(join(root, "two.json"), "{");
  const bad = check();
  assert.equal(settle(bad, 1).contractSatisfied, false);
  const truncated = structuredClone(bad);
  truncated.at(-1).diagnosticsComplete = false;
  assert.throws(() => settle(truncated, 1));
  assert.ok(bad.some((item) => item.type === "finding"));
  assert.throws(() =>
    settle(
      bad.filter((item) => item.type !== "finding"),
      1,
    ),
  );
});
test("operational failure can interrupt a candidate but cannot invent dry-run effects", async (t) => {
  const { commandEvidence } = await import("../src/command-result.js");
  const root = temporaryDirectory(t, "incomplete-preview-");
  writeFileSync(join(root, "a.json"), "1");
  const request = {
    requestId: "preview",
    operation: "format",
    kind: "selected-files",
    policy: "repository",
    selectionBasis: "named",
    dryRun: true,
    files: ["a.json"],
  };
  const records = run(root, [
    "format",
    "--dry-run",
    "--ndjson",
    "--request-id",
    "preview",
    "a.json",
  ])
    .stdout.trim()
    .split("\n")
    .map(JSON.parse);
  const settle = (list, status) => {
    const observer = commandEvidence(request);
    for (const event of list) observer.accept(event);
    return observer.finish({ status, complete: true });
  };
  const beginning = records.slice(
    0,
    records.findIndex(
      (event) => event.type === "source" && event.scope === "candidate",
    ) + 1,
  );
  assert.ok(beginning.length);
  const refusal = {
    schemaVersion: 7,
    requestId: "preview",
    type: "write-failure",
    code: "rewrite-capacity",
    message: "diagnostic-capacity",
    stage: "candidate",
    preflightComplete: false,
    complete: false,
    operation: "format",
    selectionBasis: "named",
    operationScope: records[0].operationScope,
    writtenPathCount: "0",
    uncertainPath: null,
  };
  assert.equal(settle([...beginning, refusal], 2).code, "rewrite-capacity");
  const generic = {
    schemaVersion: 7,
    requestId: "preview",
    type: "failure",
    code: "cleanup-failed",
    stage: "cleanup",
    operation: "format",
    selectionBasis: "named",
    operationScope: records[0].operationScope,
    truncated: false,
    message: "Cleanup failed",
    writtenPathCount: "4",
    uncertainPath: "b.json",
  };
  assert.throws(() => settle([...beginning, generic], 2));
  assert.equal(settle(records, 0).changedPathCount, "1");
  for (const change of [
    (list) => {
      for (const event of list)
        if (event.scope === "candidate") event.path = "other.json";
    },
    (list) => {
      list.splice(1, 0, {
        ...list.at(-1),
        operation: "normalize",
        type: "normalization-preview-terminal",
      });
    },
    (list) => {
      const index = list.findIndex((e) => e.scope === "candidate");
      list.splice(index, 0, ...list.filter((e) => e.scope === "candidate"));
    },
    (list) => {
      list.find(
        (item) => item.type === "format-preview-change",
      ).candidateSha256 = "a".repeat(64);
    },
    (list) => {
      list.find(
        (item) => item.type === "format-preview-change",
      ).sourceByteLength = "123";
    },
  ]) {
    const copy = structuredClone(records);
    change(copy);
    assert.throws(() => settle(copy, 0));
  }
});

function replay(request, records, status = 0) {
  const receiver = commandEvidence({
    requestId: "bind",
    policy: "repository",
    ...request,
  });
  for (const event of records) receiver.accept(event);
  return receiver.finish({ status, complete: true });
}

function stream(root, args, stdin) {
  const result = run(
    root,
    [...args, "--request-id", "bind", "--ndjson"],
    stdin,
  );
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return result.stdout.trim().split("\n").map(JSON.parse);
}

test("stdin evidence binds raw contracts and virtual source identity to the request", (t) => {
  const root = temporaryDirectory(t, "stdin-evidence-");
  for (const [policy, flags] of [
    ["repository", ["--stdin-filepath", "data.json"]],
    ["explicit-contract", ["--raw", "--stdin-filepath", "data.json"]],
    ["explicit-contract", ["--raw", "--contract", '{"path":"data.json"}']],
  ]) {
    const request = {
      operation: "check",
      kind: "stdin",
      policy,
      stdinPath: "data.json",
    };
    const records = stream(root, ["check", "--stdin", ...flags], "{}\n");
    const observed = {
      sha256: createHash("sha256").update("{}\n").digest("hex"),
      byteLength: "3",
    };
    replay({ ...request, stdinIdentity: () => observed }, records);
    for (const observation of [
      undefined,
      { ...observed, byteLength: "4" },
      { ...observed, sha256: "0".repeat(64) },
    ])
      assert.throws(() =>
        replay({ ...request, stdinIdentity: () => observation }, records),
      );
    for (const event of records)
      if (event.path) event.path = "package-lock.json";
    assert.throws(() => replay(request, records));
  }
});

test("bulk write failures require the actual acknowledged prefix and pending destination", (t) => {
  const root = temporaryRepository(t, "bulk-failure-");
  for (const name of ["a.json", "b.json"]) writeFileSync(join(root, name), "1");
  const request = {
    operation: "format",
    kind: "repository",
    selectionBasis: "all",
    dryRun: false,
  };
  const records = stream(root, ["format", "--all", "--write"]);
  const first = records.findIndex((item) => item.type === "written");
  assert.ok(first > 0);
  const prefix = records.slice(0, first),
    written = records[first];
  const failure = {
    schemaVersion: 7,
    requestId: "bind",
    type: "write-failure",
    code: "rewrite-failed",
    message: "Unconfirmed",
    stage: "replacement",
    preflightComplete: true,
    complete: false,
    operation: "format",
    selectionBasis: "all",
    operationScope: records.at(-1).operationScope,
    writtenPathCount: "1",
    uncertainPath: "b.json",
    skippedPathCounts: records.at(-1).skippedPathCounts,
  };
  replay(request, records);
  replay(request, [...prefix, written, failure], 2);
  const swappedSkips = structuredClone(failure);
  swappedSkips.skippedPathCounts.stream = "20";
  assert.throws(() => replay(request, [...prefix, written, swappedSkips], 2));
  const cleanup = {
    requestId: "bind",
    schemaVersion: 7,
    type: "failure",
    code: "cleanup-failed",
    stage: "cleanup",
    operation: "format",
    selectionBasis: "all",
    operationScope: failure.operationScope,
    truncated: false,
    message: "Unconfirmed effects",
  };
  assert.throws(() => replay(request, [...prefix, written, cleanup], 2));
  assert.throws(() => replay(request, [...prefix, cleanup], 2));
  replay(
    request,
    [
      ...prefix,
      written,
      { ...cleanup, writtenPathCount: "1", uncertainPath: null },
    ],
    2,
  );
  for (const stage of ["candidate", "preflight", undefined]) {
    const changed = { ...failure, stage };
    if (stage === undefined) delete changed.stage;
    assert.equal(validateJsonQualityEvent(changed), false);
    assert.throws(() => replay(request, [...prefix, written, changed], 2));
  }
  assert.match(
    renderHumanEvent({ ...failure, stage: "candidate" }),
    /confirmed writes 1.*b\.json/u,
  );
  for (const path of ["unrelated.json", "b.json"])
    assert.throws(() =>
      replay(
        request,
        [...prefix, { ...written, path }, { ...failure, uncertainPath: null }],
        2,
      ),
    );
  for (const path of ["unrelated.json", "a.json"])
    assert.throws(() =>
      replay(
        request,
        [...prefix, written, { ...failure, uncertainPath: path }],
        2,
      ),
    );
  assert.throws(() =>
    replay(
      request,
      [...prefix, { ...written, sha256: "0".repeat(64) }, failure],
      2,
    ),
  );
});

test("rejected duplicate acknowledgements never increase confirmed replacement counts", (t) => {
  const root = temporaryDirectory(t, "delivery-duplicate-");
  writeFileSync(join(root, "a.json"), "1");
  const probe = fileURLToPath(
    new URL("./cli-effect-probe.mjs", import.meta.url),
  );
  const result = spawnSync(process.execPath, [probe, "duplicate-ack"], {
    cwd: root,
    windowsHide: true,
    encoding: "utf8",
    timeout: 30000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 2, result.stdout + result.stderr);
  const events = result.stdout.trim().split("\n").map(JSON.parse);
  assert.equal(events.filter((e) => e.type === "written").length, 1);
  assert.equal(readFileSync(join(root, "a.json"), "utf8"), "1\n");
  assert.equal(events.at(-1).writtenPathCount, "1");
});

test("raw and virtual checks reject assessment of different bytes after stdin consumption", (t) => {
  const root = temporaryDirectory(t, "delivery-input-");
  const probe = fileURLToPath(
    new URL("./cli-effect-probe.mjs", import.meta.url),
  );
  for (const fault of ["replace-raw", "replace-virtual"]) {
    for (const input of ["{\n", "{"]) {
      const result = spawnSync(process.execPath, [probe, fault], {
        cwd: root,
        input,
        windowsHide: true,
        encoding: "utf8",
        timeout: 30000,
      });
      assert.ifError(result.error);
      assert.equal(result.status, 2, result.stdout + result.stderr);
      const events = result.stdout.trim().split("\n").map(JSON.parse);
      assert.equal(events.at(-1).type, "failure");
      assert.ok(
        !events.some(
          (e) => e.type === "terminal" || e.type === "selection-terminal",
        ),
      );
    }
  }
});

test("raw normalization eligibility must match the admitted contract", (t) => {
  const root = temporaryDirectory(t, "delivery-nfc-contract-");
  const input = '"e\u0301"\n';
  const records = stream(
    root,
    ["check", "--stdin", "--raw", "--contract", '{"normalization":"preserve"}'],
    input,
  );
  const request = {
    operation: "check",
    kind: "stdin",
    policy: "explicit-contract",
  };
  assert.equal(
    replay({ ...request, stdinNormalization: "preserve" }, records)
      .normalizeEligible,
    false,
  );
  assert.throws(() => replay(request, records));
  const ordinary = stream(root, ["check", "--stdin"], "1\n");
  replay(request, ordinary);
  assert.throws(() =>
    replay({ ...request, stdinNormalization: "preserve" }, ordinary),
  );
  assert.throws(() => replay({ ...request, stdinNfcExempt: true }, ordinary));
  writeFileSync(
    join(root, ".json-quality.json"),
    JSON.stringify({
      exceptions: [
        {
          owner: "Fixture",
          reason: "Keep original string identity.",
          paths: ["a.json"],
          normalization: "preserve",
          allowSourceRewrites: false,
        },
      ],
    }),
  );
  const virtual = stream(
    root,
    ["check", "--stdin", "--stdin-filepath", "a.json"],
    input,
  );
  const scoped = { ...request, policy: "repository", stdinPath: "a.json" };
  replay({ ...scoped, stdinNormalization: "preserve" }, virtual);
  assert.throws(() =>
    replay({ ...scoped, stdinNormalization: "NFC" }, virtual),
  );
});

test("NFC evidence reconciles every changed span, candidate identity and remaining quality", (t) => {
  const root = temporaryDirectory(t, "nfc-evidence-");
  writeFileSync(join(root, "a.json"), '{"a":"e\u0301","b":"o\u0308"}');
  const request = {
    operation: "normalize",
    kind: "selected-files",
    files: ["a.json"],
    selectionBasis: "named",
    dryRun: true,
  };
  const records = stream(root, ["normalize", "--dry-run", "a.json"]);
  assert.equal(replay(request, records).qualityPassed, false);
  const changes = records.filter(
    (item) => item.type === "normalization-preview-change",
  );
  assert.equal(changes.length, 2);
  for (const alter of [
    (spans) => spans.splice(0, 1),
    (spans) => Object.assign(spans[1], spans[0]),
    (spans) => {
      spans[1].sourceByteOffset = String(
        BigInt(spans[0].sourceByteOffset) + 1n,
      );
    },
    (spans) => {
      spans[1].sourceByteOffset = "1000";
    },
    (spans) => {
      spans[1].rawByteLength = "0";
    },
    (spans) => spans.reverse(),
  ]) {
    const copy = structuredClone(records),
      spans = copy.filter((e) => e.type === "normalization-preview-change");
    const start = copy.indexOf(spans[0]);
    alter(spans);
    copy.splice(start, 2, ...spans);
    const sequence = normalizationSequence();
    for (const span of spans) sequence.add(span);
    copy.find(
      (e) => e.candidateKind === "physical",
    ).normalizationChangesSha256 = sequence.digest();
    assert.throws(() => replay(request, copy));
  }
  for (const field of ["sha256", "byteLength"]) {
    const opening = structuredClone(
      records.find(
        (item) => item.type === "source" && item.scope === "candidate",
      ),
    );
    delete opening.source[field];
    delete opening[field];
    assert.equal(validateJsonQualityEvent(opening), false);
  }
  for (const mutate of [
    (items, i) => items.splice(i, 1),
    (items, i) => items.splice(i, 0, items[i]),
    (items, i) => items.splice(i, 2, items[i + 1], items[i]),
    (items, i) => {
      items[i].pointer = "/different";
    },
    (items) => {
      items.at(-1).qualityPassed = true;
    },
    (items) => {
      items.at(-1).findingCount = "0";
    },
  ]) {
    const list = structuredClone(records);
    mutate(
      list,
      list.findIndex((item) => item.type === "normalization-preview-change"),
    );
    assert.throws(() => replay(request, list));
  }
});

test("preview byte ranges must be possible for the original diagnostic tokens", (t) => {
  const root = temporaryRepository(t, "physical-nfc-bounds-");
  // A non-ASCII prefix makes UTF-16 columns distinct from byte offsets.
  writeFileSync(
    join(root, "a.json"),
    '{\n  "é": "e\u0301",\n  "b": "o\\u0308"\n}\n',
  );
  for (const all of [false, true]) {
    const records = stream(root, [
      "normalize",
      "--dry-run",
      all ? "--all" : "a.json",
    ]);
    const request = {
      operation: "normalize",
      kind: all ? "repository" : "selected-files",
      files: all ? undefined : ["a.json"],
      dryRun: true,
      selectionBasis: all ? "all" : "named",
    };
    replay(request, records);
    for (const [field, value] of [
      ["sourceByteOffset", "0"],
      ["rawByteLength", "2"],
      ["decodedByteLength", "200"],
    ]) {
      const copy = structuredClone(records),
        spans = copy.filter((e) => e.type === "normalization-preview-change");
      spans[0][field] = value;
      const digest = normalizationSequence();
      for (const span of spans) digest.add(span);
      copy.find(
        (e) => e.candidateKind === "physical",
      ).normalizationChangesSha256 = digest.digest();
      assert.throws(() => replay(request, copy));
    }
    for (const end of ["9999", "empty"]) {
      const copy = structuredClone(records),
        finding = copy.find((e) => e.messageId === "unnormalized");
      finding.endColumn =
        end === "empty" ? String(BigInt(finding.column) + 2n) : end;
      assert.throws(() => replay(request, copy));
    }
  }
});

test("named and repository previews retain ordered token bounds across page boundaries", (t) => {
  const root = temporaryRepository(t, "physical-nfc-pages-");
  const tokens = Array.from({ length: 65 }, (_, i) =>
    i % 2 === 0 ? '"e\u0301"' : '"o\\u0308"',
  );
  writeFileSync(join(root, "a.json"), "[" + tokens.join(", ") + "]\n");
  for (const all of [false, true]) {
    const records = stream(root, [
      "normalize",
      "--dry-run",
      all ? "--all" : "a.json",
    ]);
    const scope = {
      operation: "normalize",
      kind: all ? "repository" : "selected-files",
      files: all ? undefined : ["a.json"],
      dryRun: true,
      selectionBasis: all ? "all" : "named",
    };
    replay(scope, records);
    const spans = records.filter(
      (e) => e.type === "normalization-preview-change",
    );
    assert.equal(spans.length, 65);
    spans[32].sourceByteOffset = String(
      BigInt(spans[32].sourceByteOffset) - 1n,
    );
    const digest = normalizationSequence();
    for (const span of spans) digest.add(span);
    records.find(
      (e) => e.candidateKind === "physical",
    ).normalizationChangesSha256 = digest.digest();
    assert.throws(() => replay(scope, records));
  }
});

test("NFC preview claims fit the candidate and identify the original escaped key", (t) => {
  const root = temporaryDirectory(t, "preview-token-");
  const request = {
    operation: "normalize",
    kind: "selected-files",
    files: ["a.json"],
    dryRun: true,
    selectionBasis: "named",
  };
  const preview = (text) => {
    writeFileSync(join(root, "a.json"), text);
    const records = stream(root, ["normalize", "--dry-run", "a.json"]);
    replay(request, records);
    return records;
  };
  const mutate = (records, index, patch) => {
    const list = structuredClone(records);
    const spans = list.filter((e) => e.type === "normalization-preview-change");
    Object.assign(spans[index], patch);
    const digest = normalizationSequence();
    for (const span of spans) digest.add(span);
    list.find(
      (e) => e.candidateKind === "physical",
    ).normalizationChangesSha256 = digest.digest();
    assert.throws(() => replay(request, list), JSON.stringify(patch));
  };
  const multiple = preview('["e\u0301","o\u0308"]\n');
  mutate(multiple, 0, { normalizedByteLength: "200" });
  mutate(multiple, 0, { decodedByteLength: "2" });
  const hangul = preview('"\u1100\u1161"\n');
  mutate(hangul, 0, { normalizedByteLength: "1" });
  mutate(hangul, 0, { normalizedByteLength: "2" });
  preview('"e\u0301\\t\\u0007\\u0000"\n');
  preview('["e\u0301\\n","o\u0308\\u0001","\\"e\u0301"]\n');
  const keys = preview('{"a~/e\u0301":1}\n');
  assert.equal(
    keys.find((e) => e.type === "normalization-preview-change").pointer,
    "/a~0~1e\u0301",
  );
  for (const pointer of ["/other", ""]) mutate(keys, 0, { pointer });
  const short = preview('"\u0340"');
  const finding = short.find((e) => e.messageId === "unnormalized");
  finding.endColumn = String(BigInt(finding.column) + 4n);
  assert.throws(() => replay(request, short));
});

test("selected finding totals agree with all completed physical and virtual sources when supplied", (t) => {
  const root = temporaryDirectory(t, "selection-count-");
  writeFileSync(join(root, "a.json"), "1\n");
  writeFileSync(join(root, "b.json"), "{");
  for (const [args, input, request, status, count] of [
    [
      ["a.json"],
      undefined,
      { kind: "selected-files", files: ["a.json"] },
      0,
      "0",
    ],
    [
      ["a.json", "b.json"],
      undefined,
      { kind: "selected-files", files: ["a.json", "b.json"] },
      1,
      "1",
    ],
    [
      ["--stdin", "--stdin-filepath", "a.json"],
      "1\n",
      { kind: "stdin", stdinPath: "a.json" },
      0,
      "0",
    ],
    [
      ["--stdin", "--stdin-filepath", "a.json"],
      "{",
      { kind: "stdin", stdinPath: "a.json" },
      1,
      "1",
    ],
  ]) {
    const result = run(
      root,
      ["check", "--ndjson", "--request-id", "bind", ...args],
      input,
    );
    assert.equal(result.status, status, result.stderr + result.stdout);
    const records = result.stdout.trim().split("\n").map(JSON.parse);
    const end = records.at(-1),
      scope = { ...request, operation: "check" };
    assert.equal(end.type, "selection-terminal");
    delete end.findingCount;
    replay(scope, records, status);
    end.findingCount = count;
    assert.ok(validateJsonQualityEvent(end));
    replay(scope, records, status);
    end.findingCount = String(BigInt(count) + 1n);
    assert.ok(validateJsonQualityEvent(end));
    assert.throws(() => replay(scope, records, status));
  }
});

test("physical checks and stdin never assert logical provider linkage", (t) => {
  const root = temporaryRepository(t, "physical-linkage-");
  writeFileSync(join(root, "data.json"), "1\n");
  for (const [args, scope] of [
    [["data.json"], { kind: "selected-files", files: ["data.json"] }],
    [["--all"], { kind: "repository" }],
    [["--stdin"], { kind: "stdin", policy: "explicit-contract" }],
    [
      ["--stdin", "--stdin-filepath", "data.json"],
      { kind: "stdin", stdinPath: "data.json" },
    ],
  ]) {
    const records = stream(root, ["check", ...args], "1\n");
    const request = { ...scope, operation: "check" };
    replay(request, records);
    const end = records.find((e) => e.type === "terminal");
    end.linkage = {
      containerSource: end.source,
      encoding: "utf8",
      value: {
        kind: "value",
        referenceId: end.source.referenceId.split(":")[0] + ":value:1",
      },
    };
    assert.ok(validateJsonQualityEvent(end));
    assert.throws(() => replay(request, records));
  }
});

test("check-only provider evidence must reference a previous container and distinct paths", (t) => {
  const root = temporaryRepository(t, "provider-identity-");
  writeFileSync(join(root, "container.json"), '{\n  "data": "1\\n"\n}\n');
  const entry = new URL("../src/cli.js", import.meta.url).href;
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {runJsonQualityCli} from ${JSON.stringify(entry)};
    import {createHash} from "node:crypto";
    const adapter={logicalProviders:[{
      definition:{id:"embedded",minimumDocuments:2,containerPaths:["container.json"]},
      async *inventory(){for(const path of ["x.json","y.json"])yield {path,containerPath:"container.json",
        pointer:"/data",encoding:"utf8",byteLength:"2",
        sha256:createHash("sha256").update("1\\n").digest("hex")};},
    }]};
    process.exitCode = await runJsonQualityCli(["check","--ndjson","--request-id","bind"],adapter);
  `,
    ],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stdout + child.stderr);
  const records = child.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    root,
    operation: "check",
    kind: "repository",
    hasLogicalProviders: true,
  };
  replay(request, records);
  for (const name of ["container.json", "x.json"]) {
    const copy = structuredClone(records);
    for (const event of copy) if (event.path === "y.json") event.path = name;
    assert.throws(() => replay(request, copy));
  }
  for (const mode of ["self", "different", "future"]) {
    const copy = structuredClone(records);
    const first = copy.find(
      (e) => e.path === "x.json" && e.type === "terminal",
    );
    const second = copy.find(
      (e) => e.path === "y.json" && e.type === "terminal",
    );
    const parent = first.linkage.containerSource;
    parent.referenceId =
      mode === "self"
        ? first.source.referenceId
        : mode === "future"
          ? second.source.referenceId
          : "12345678-0000-0000-0000-000000000000:source:1";
    assert.throws(() => replay(request, copy));
  }
});

test("linked value reuse preserves decoded content and valid optional string metadata", (t) => {
  const root = temporaryRepository(t, "linked-identity-");
  writeFileSync(
    join(root, "container.json"),
    '{\n  "x": "1\\n",\n  "y": "2\\n",\n  "base": "\\u004dQo="\n}\n',
  );
  const entry = new URL("../src/cli.js", import.meta.url).href;
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {runJsonQualityCli} from ${JSON.stringify(entry)};
    import {createHash} from "node:crypto";
    process.exitCode=await runJsonQualityCli(["check","--ndjson","--request-id","bind"],{
      logicalProviders:[{
        definition:{id:"parts",minimumDocuments:4,containerPaths:["container.json"]},
        async *inventory(){for(const [name,key] of [["a","x"],["b","x"],["c","y"],["d","base"]])yield{
          path:name+".json",containerPath:"container.json",pointer:"/"+key,
          encoding:key==="base"?"base64":"utf8",byteLength:"2",
          sha256:createHash("sha256").update(key==="y"?"2\\n":"1\\n").digest("hex")};}
      }]
    });`,
    ],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stdout + child.stderr);
  const records = child.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    operation: "check",
    kind: "repository",
    hasLogicalProviders: true,
  };
  const handle = (items, path) =>
    items.find((e) => e.type === "terminal" && e.path === path).linkage.value;
  assert.equal(
    handle(records, "a.json").referenceId,
    handle(records, "b.json").referenceId,
  );
  replay(request, records);
  Object.assign(handle(records, "d.json"), {
    valueKind: "string",
    closed: true,
    rawByteLength: "11",
    byteLength: "4",
  });
  replay(request, records);
  for (const [name, update] of [
    ["c.json", { referenceId: handle(records, "a.json").referenceId }],
    ["a.json", { nfcAvailable: false }],
    ["a.json", { nfcByteLength: "0" }],
    ["a.json", { rawByteLength: "1" }],
    ["d.json", { rawByteLength: "5" }],
    ["d.json", { rawByteLength: "25" }],
    ["d.json", { rawByteLength: "7" }],
    ["d.json", { rawByteLength: "8" }],
    ["d.json", { nfcAvailable: false }],
    ["d.json", { nfcAvailable: true, nfcByteLength: "99" }],
    ["d.json", { byteLength: "888" }],
    ["d.json", { sourceByteOffset: "99" }],
  ]) {
    const bad = structuredClone(records);
    Object.assign(handle(bad, name), update);
    assert.throws(() => replay(request, bad));
  }
});

test("linked aliases retain their value across physical captures, decoding and replacements", (t) => {
  const root = temporaryRepository(t, "linked-aliases-");
  const entry = new URL("../src/cli.js", import.meta.url).href;
  const catalog = [
    ["x.json", "x", "utf8"],
    ["x-alias.json", "x", "utf8"],
    ["y.json", "y", "utf8"],
    ["a.jsonl", "lines", "utf8"],
    ["b.jsonl", "lines", "utf8"],
    ["a.json", "b64", "base64"],
    ["b.json", "b64", "base64"],
  ];
  const container = {
    x: '"e\u0301"\n',
    y: '"o\u0308"\n',
    lines: "1\n2\n",
    b64: "MQo=",
  };
  // The byte spelling is authored independently of the logical inventory.
  writeFileSync(
    join(root, "container.json"),
    '{\n  "x": "\\"e\u0301\\"\\n",\n  "y": "\\"o\u0308\\"\\n",\n  "lines": "1\\n2\\n",\n  "b64": "MQo="\n}\n',
  );
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {runJsonQualityCli} from ${JSON.stringify(entry)};
    import {createHash} from "node:crypto";
    const data=${JSON.stringify(container)};
    const adapter={logicalProviders:[{
      definition:{id:"aliases",minimumDocuments:7,containerPaths:["container.json"]},
      async *inventory(){for(const [path,key,encoding] of ${JSON.stringify(catalog)}){
        const bytes=Buffer.from(data[key],encoding);
        yield{path,containerPath:"container.json",pointer:"/"+key,encoding,
          sha256:createHash("sha256").update(bytes).digest("hex"),byteLength:String(bytes.length)};
      }}
    }]};
    process.exitCode=await runJsonQualityCli(["normalize","--all","--write","--ndjson","--request-id","bind"],adapter);
  `,
    ],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stdout.slice(-600) + child.stderr);
  const records = child.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    operation: "normalize",
    kind: "repository",
    hasLogicalProviders: true,
    selectionBasis: "all",
    dryRun: false,
  };
  replay(request, records);
  const linked = (records, path) =>
    records.filter((e) => e.scope === "candidate" && e.path === path);
  const terminal = (records, path) =>
    linked(records, path).find((e) => e.type === "terminal");
  const changed = structuredClone(records);
  const digest = createHash("sha256").update("2\n").digest("hex");
  for (const path of ["a.json", "b.json"]) {
    for (const event of linked(changed, path)) {
      event.source.sha256 = digest;
      if (event.sha256) event.sha256 = digest;
      if (event.sourceSha256) event.sourceSha256 = digest;
    }
  }
  assert.throws(() => replay(request, changed));
  assert.equal(
    terminal(records, "x.json").linkage.value.referenceId,
    terminal(records, "x-alias.json").linkage.value.referenceId,
  );
  for (const name of ["x-alias.json", "b.jsonl", "b.json"]) {
    const list = structuredClone(records),
      end = terminal(list, name);
    if (name === "x-alias.json") {
      const other = terminal(list, "y.json");
      for (const event of linked(list, name)) {
        event.source.sha256 = other.source.sha256;
        if (event.sha256) event.sha256 = other.source.sha256;
      }
      end.sourceSha256 = other.sourceSha256;
      end.linkage.value = other.linkage.value;
    } else if (name === "b.jsonl") end.recordCount = "1";
    else
      for (const event of linked(list, name)) {
        event.source.byteLength = "3";
        if (event.byteLength) event.byteLength = "3";
      }
    assert.throws(() => replay(request, list), name);
  }
});

function checkLinkedFixture(t, files, links) {
  const root = temporaryRepository(t, "linked-details-");
  for (const [name, input] of Object.entries(files))
    writeFileSync(join(root, name), input);
  const entry = new URL("../src/cli.js", import.meta.url).href;
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {runJsonQualityCli} from ${JSON.stringify(entry)};
    import {createHash} from "node:crypto";
    const links=${JSON.stringify(links)};
    process.exitCode=await runJsonQualityCli(["check","--ndjson","--request-id","bind"],{logicalProviders:[{
      definition:{id:"embedded",minimumDocuments:links.length,containerPaths:[...new Set(links.map(entry=>entry[1]))]},
      async *inventory(){for(const [path,containerPath,pointer,body,record] of links)yield {path,containerPath,pointer,
        ...(record?{record}:{}),encoding:"utf8",byteLength:String(Buffer.byteLength(body)),sha256:createHash("sha256").update(body).digest("hex")};}
    }]});
  `,
    ],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr + child.stdout.slice(-600));
  const records = child.stdout.trim().split("\n").map(JSON.parse);
  const accept = (list, status = 0) =>
    replay(
      { operation: "check", kind: "repository", hasLogicalProviders: true },
      list,
      status,
    );
  accept(records);
  return { records, accept };
}

test("a single record can share its bytes with a document and repeated linked aliases", (t) => {
  const { records, accept } = checkLinkedFixture(
    t,
    { "source.json": '"1\\n"\n' },
    [
      ["one.json", "source.json", "", "1\n"],
      ["two.jsonl", "source.json", "", "1\n"],
      ["three.jsonl", "source.json", "", "1\n"],
    ],
  );
  const values = records.filter((e) => e.linkage).map((e) => e.linkage.value);
  assert.equal(new Set(values.map((value) => value.referenceId)).size, 1);
  accept(records);
  const original = records.find(
    (e) => e.type === "terminal" && e.path === "three.jsonl",
  );
  assert.equal(original.parserComplete, true);
  const index = records.indexOf(original);
  Object.assign(original, {
    parserComplete: false,
    semanticRulesApplicable: false,
    presentationChecked: false,
    formatEligible: false,
    normalizeEligible: false,
    findingCount: "1",
    qualityPassed: false,
    contractSatisfied: false,
  });
  records.splice(index, 0, {
    type: "finding",
    severity: "error",
    messageId: "syntax",
    arguments: {},
    phase: "syntax",
    schemaVersion: 7,
    requestId: "bind",
    line: "1",
    column: "1",
    endLine: "1",
    endColumn: "1",
    ruleId: null,
    record: "1",
    value: null,
    source: original.source,
    path: original.path,
    scope: "source",
    linkedExpectationsComplete: false,
  });
  Object.assign(records.at(-1), {
    qualityPassed: false,
    contractSatisfied: false,
  });
  assert.ok(records.every((e) => validateJsonQualityEvent(e)));
  assert.throws(() => accept(records, 1));
});

test("silent selected sources reserve values before any following diagnostics", (t) => {
  const root = temporaryDirectory(t, "value-floor-");
  for (const [first, body, id] of [
    ["first.json", "1\n", "1"],
    ["first.jsonl", "0\n1\n", "2"],
    ["first.jsonl", '["e\u0301"]\n0\n', "3"],
    ["first.jsonl", '["e\u0301"]\n0\n\n', "3"],
    ["first.jsonl", '["e\u0301"]\n\n0\n{"', "3"],
  ]) {
    writeFileSync(join(root, first), body);
    writeFileSync(join(root, "b.json"), '"e\u0301"\n');
    const request = {
      operation: "check",
      kind: "selected-files",
      files: [first, "b.json"],
    };
    const child = run(root, [
      "check",
      "--ndjson",
      "--request-id",
      "bind",
      first,
      "b.json",
    ]);
    assert.equal(child.status, 1, child.stderr);
    const list = child.stdout.trim().split("\n").map(JSON.parse);
    replay(request, list, 1);
    const finding = list.find(
      (e) => e.messageId === "unnormalized" && e.path === "b.json",
    );
    for (const value of [finding.value, finding.arguments.value.reference])
      value.referenceId = value.referenceId.replace(/[0-9]+$/u, id);
    assert.throws(() => replay(request, list, 1));
  }
});

test("distinct linked handles reconcile decoded bytes and disjoint source intervals", (t) => {
  const { records, accept } = checkLinkedFixture(
    t,
    {
      "source.json":
        '{\n  "x": "1\\n2\\n",\n  "y": "1\\n2\\n",\n  "z": "1\\n"\n}\n',
    },
    [
      ["one.jsonl", "source.json", "/x", "1\n2\n"],
      ["two.jsonl", "source.json", "/y", "1\n2\n"],
      ["other.json", "source.json", "/z", "1\n"],
    ],
  );
  const terminal = (list, path) =>
    list.find((e) => e.linkage && e.path === path);
  const changed = structuredClone(records);
  for (const event of changed)
    if (event.path === "two.jsonl") {
      event.path = "two.json";
      delete event.recordCount;
    }
  assert.throws(() => accept(changed));
  for (const [path, offset, rawByteLength] of [
    ["one.jsonl", "9", "8"],
    ["two.jsonl", "26", "8"],
    ["other.json", "43", "5"],
  ]) {
    Object.assign(terminal(records, path).linkage.value, {
      sourceByteOffset: offset,
      rawByteLength,
    });
  }
  accept(records);
  for (const offset of ["9", "12", "27"]) {
    const copy = structuredClone(records);
    terminal(copy, "other.json").linkage.value.sourceByteOffset = offset;
    assert.throws(() => accept(copy));
  }
  const adjacent = structuredClone(records);
  terminal(adjacent, "two.jsonl").linkage.value.sourceByteOffset = "17";
  assert.throws(() => accept(adjacent));
  const first = terminal(records, "one.jsonl").linkage.value;
  const second = terminal(records, "two.jsonl").linkage.value;
  for (const handle of [first, second])
    Object.assign(handle, { nfcAvailable: true, nfcByteLength: "4" });
  accept(records);
  second.nfcByteLength = "1";
  assert.throws(() => accept(records));
});

test("ordinary diagnostic roles exclude numeric and key handles from linked strings", (t) => {
  const root = temporaryRepository(t, "value-roles-");
  writeFileSync(
    join(root, "a.json"),
    '{"bad":9007199254740993,"bad":1,"data":"1\\n"}',
  );
  const entry = new URL("../src/cli.js", import.meta.url).href;
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {runJsonQualityCli} from ${JSON.stringify(entry)};
    import {createHash} from "node:crypto";
    process.exitCode=await runJsonQualityCli(["check","--ndjson","--request-id","bind"],{logicalProviders:[{
      definition:{id:"part",minimumDocuments:1,containerPaths:["a.json"]},
      async *inventory(){yield {path:"child.json",containerPath:"a.json",pointer:"/data",encoding:"utf8",byteLength:"2",
        sha256:createHash("sha256").update("1\\n").digest("hex")};}
    }]});
  `,
    ],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 1, child.stderr);
  const list = child.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    operation: "check",
    kind: "repository",
    hasLogicalProviders: true,
  };
  replay(request, list, 1);
  for (const role of [
    list.find((e) => e.arguments?.value?.representation === "number-lexeme"),
    list.find((e) => e.messageId === "duplicateKey"),
  ]) {
    const copy = structuredClone(list);
    copy.find((e) => e.linkage).linkage.value = role.value;
    assert.throws(() => replay(request, copy, 1));
  }
  for (const representation of [undefined, "decoded-utf8"]) {
    const copy = structuredClone(list);
    const numbers = copy.filter(
      (e) => e.arguments?.value?.representation === "number-lexeme",
    );
    assert.ok(numbers.length);
    for (const finding of numbers) {
      if (representation)
        finding.arguments.value.representation = representation;
      else delete finding.arguments.value;
      assert.ok(validateJsonQualityEvent(finding));
    }
    copy.find((e) => e.linkage).linkage.value = numbers[0].value;
    assert.throws(() => replay(request, copy, 1));
  }
});

test("intervening parsed documents reserve at least one root per record", (t) => {
  for (const [file, body] of [
    ["b.json", "0\n"],
    ["b.jsonl", "0\n1\n"],
  ]) {
    const { records, accept } = checkLinkedFixture(
      t,
      { "a.json": '{\n  "x": "1\\n"\n}\n', [file]: body, "c.json": '"2\\n"\n' },
      [
        ["one.json", "a.json", "/x", "1\n"],
        ["two.json", "c.json", "", "2\n"],
      ],
    );
    const first = records.find((e) => e.linkage).linkage.value;
    assert.ok(first.referenceId.endsWith(":3"));
    first.referenceId = first.referenceId.slice(0, -1) + "4";
    assert.throws(() => accept(records));
  }
});

test("collision keys and objects cannot be the linked string", (t) => {
  const { records, accept } = checkLinkedFixture(
    t,
    {
      ".json-quality.json":
        '{\n  "defaults": {\n    "normalization": "preserve"\n  }\n}\n',
      "source.json": '{\n  "é": 1,\n  "e\u0301": 2,\n  "x": "1\\n"\n}\n',
    },
    [["child.json", "source.json", "/x", "1\n"]],
  );
  const risk = records.find((e) => e.type === "nfc-key-collision-risk");
  for (const key of ["containerValue", "priorValue", "value"]) {
    const copy = structuredClone(records);
    copy.find((e) => e.linkage).linkage.value = risk[key];
    assert.throws(() => accept(copy));
  }
});

test("linked value IDs and byte spans must leave room for every intervening record", (t) => {
  const { records, accept } = checkLinkedFixture(
    t,
    { "input.jsonl": '["1\\n"]\n0\n"2\\n"\n' },
    [
      ["first.json", "input.jsonl", "/0", "1\n", "1"],
      ["third.json", "input.jsonl", "", "2\n", "3"],
    ],
  );
  const [first, third] = records
    .filter((e) => e.linkage)
    .map((e) => e.linkage.value);
  assert.ok(first.referenceId.endsWith(":2"));
  assert.ok(third.referenceId.endsWith(":4"));
  Object.assign(first, {
    record: "1",
    sourceByteOffset: "1",
    rawByteLength: "5",
  });
  Object.assign(third, {
    record: "3",
    sourceByteOffset: "10",
    rawByteLength: "5",
  });
  accept(records);
  third.referenceId = third.referenceId.slice(0, -1) + "3";
  assert.throws(() => accept(records));
});

test("linked records account for observed values, array parents and preceding siblings", (t) => {
  for (const [body, pointer, offset, id, ordinal] of [
    ['["1\\n"]\n0\n[0,"2\\n"]\n', "/1", "13", "6", "1"],
    ['["1\\n"]\n0\n"2\\n"\n', "", "10", "4", "0"],
  ]) {
    const { records, accept } = checkLinkedFixture(t, { "input.jsonl": body }, [
      ["first.json", "input.jsonl", "/0", "1\n", "1"],
      ["third.json", "input.jsonl", pointer, "2\n", "3"],
    ]);
    const [first, third] = records
      .filter((e) => e.linkage)
      .map((e) => e.linkage.value);
    Object.assign(first, {
      record: "1",
      sourceByteOffset: "1",
      rawByteLength: "5",
    });
    Object.assign(third, {
      record: "3",
      sourceByteOffset: offset,
      rawByteLength: "5",
      ordinal,
    });
    assert.ok(third.referenceId.endsWith(":" + id));
    accept(records);
    if (ordinal === "1") {
      const copy = structuredClone(records);
      copy.find(
        (e) => e.linkage && e.path === "third.json",
      ).linkage.value.sourceByteOffset = "10";
      assert.throws(() => accept(copy));
    }
    third.referenceId = third.referenceId.replace(
      /[0-9]+$/u,
      String(Number(id) - 1),
    );
    assert.throws(() => accept(records));
  }
});

test("a diagnostic leaves room for intervening roots before a later backward link", (t) => {
  const root = temporaryRepository(t, "value-link-band-");
  writeFileSync(join(root, "input.jsonl"), '["e\u0301"]\n0\n"2\\n"\n');
  const entry = new URL("../src/cli.js", import.meta.url).href;
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {runJsonQualityCli} from ${JSON.stringify(entry)};
    import {createHash} from "node:crypto";
    process.exitCode=await runJsonQualityCli(["check","--ndjson","--request-id","bind"],{logicalProviders:[{
      definition:{id:"part",minimumDocuments:1,containerPaths:["input.jsonl"]},
      async *inventory(){yield {path:"child.json",containerPath:"input.jsonl",pointer:"",record:"3",encoding:"utf8",byteLength:"2",
        sha256:createHash("sha256").update("2\\n").digest("hex")};}
    }]});
  `,
    ],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 1, child.stderr + child.stdout.slice(-600));
  const records = child.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    operation: "check",
    kind: "repository",
    hasLogicalProviders: true,
  };
  const value = records.find((e) => e.linkage).linkage.value;
  assert.ok(value.referenceId.endsWith(":4"));
  value.record = "3";
  replay(request, records, 1);
  value.referenceId = value.referenceId.replace(/[0-9]+$/u, "3");
  assert.throws(() => replay(request, records, 1));
});

test("linked string positions and aliases respect JSON Lines delimiters", (t) => {
  const { records, accept } = checkLinkedFixture(
    t,
    { "source.jsonl": '0\n"1\\n2\\n"\n3\n' },
    [
      ["one.jsonl", "source.jsonl", "", "1\n2\n", "2"],
      ["two.jsonl", "source.jsonl", "", "1\n2\n", "2"],
    ],
  );
  const descriptor = (list) => list.find((e) => e.linkage).linkage.value;
  Object.assign(descriptor(records), {
    record: "2",
    sourceByteOffset: "2",
    rawByteLength: "8",
  });
  accept(records);
  const implicit = structuredClone(records);
  delete descriptor(implicit).record;
  accept(implicit);
  for (const e of implicit)
    if (e.linkage)
      e.linkage.value.referenceId = e.linkage.value.referenceId.replace(
        /[0-9]+$/u,
        "1",
      );
  assert.throws(() => accept(implicit));
  for (const change of [
    { sourceByteOffset: "0" },
    { rawByteLength: "6" },
    { ordinal: "200" },
    { referenceId: descriptor(records).referenceId.replace(/[0-9]+$/u, "1") },
    { sourceByteOffset: "4" },
  ]) {
    const copy = structuredClone(records);
    Object.assign(descriptor(copy), change);
    assert.throws(() => accept(copy));
  }
  for (const e of records)
    if (e.path === "two.jsonl") {
      e.path = "two.json";
      delete e.recordCount;
    }
  assert.throws(() => accept(records));
});

test("a linked handle cannot come from an intervening physical capture", (t) => {
  const root = temporaryRepository(t, "linked-range-");
  writeFileSync(join(root, "container.json"), '{\n  "data": "1\\n"\n}\n');
  writeFileSync(join(root, "z.json"), '{\n  "é": 1,\n  "e\u0301": 2\n}\n');
  const entry = new URL("../src/cli.js", import.meta.url).href;
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {runJsonQualityCli} from ${JSON.stringify(entry)};
    import {createHash} from "node:crypto";
    process.exitCode=await runJsonQualityCli(["check","--ndjson","--request-id","bind"],{logicalProviders:[{
      definition:{id:"part",minimumDocuments:1,containerPaths:["container.json"]},
      async *inventory(){yield {path:"child.json",containerPath:"container.json",pointer:"/data",encoding:"utf8",byteLength:"2",
        sha256:createHash("sha256").update("1\\n").digest("hex")};}
    }]});
  `,
    ],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 1, child.stderr);
  const records = child.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    operation: "check",
    kind: "repository",
    hasLogicalProviders: true,
  };
  replay(request, records, 1);
  const other = records.find((e) => e.messageId === "collision").arguments
    .containerValue;
  records.find((e) => e.linkage).linkage.value = other;
  assert.throws(() => replay(request, records, 1));
});

test("selected repairs cannot also justify a preservation skip", (t) => {
  const root = temporaryRepository(t, "selected-and-skipped-");
  writeFileSync(join(root, ".json-quality.json"), "{}\n");
  writeFileSync(join(root, "a.json"), '"e\u0301"\n');
  writeFileSync(join(root, "b.json"), "1\n");
  writeFileSync(join(root, ".gitignore"), "b.json\n");
  const request = {
    operation: "normalize",
    kind: "repository",
    selectionBasis: "all",
    dryRun: true,
  };
  for (const status of [0, 1]) {
    if (status) writeFileSync(join(root, "invalid.jsonl"), "{");
    const result = run(root, [
      "normalize",
      "--all",
      "--dry-run",
      "--ndjson",
      "--request-id",
      "bind",
    ]);
    assert.equal(
      result.status,
      status,
      result.stderr + result.stdout.slice(-300),
    );
    const list = result.stdout.trim().split("\n").map(JSON.parse);
    assert.equal(replay(request, list, status).skippedPathCounts.ignored, "1");
    for (const event of list)
      if (event.skippedPathCounts)
        Object.assign(event.skippedPathCounts, {
          ignored: "0",
          preserved: "1",
        });
    assert.throws(() => replay(request, list, status));
  }
});

test("a normalization write requires an original unnormalized span", (t) => {
  const root = temporaryRepository(t, "normalization-cause-");
  for (const all of [false, true]) {
    writeFileSync(join(root, "a.json"), '"é"\n');
    const request = {
      operation: "normalize",
      kind: all ? "repository" : "selected-files",
      files: all ? undefined : ["a.json"],
      selectionBasis: all ? "all" : "named",
      dryRun: false,
    };
    const records = stream(root, [
      "normalize",
      "--write",
      all ? "--all" : "a.json",
    ]);
    assert.equal(replay(request, records).changedPathCount, "0");
    const copy = structuredClone(records);
    const forged = "7".repeat(64);
    for (const event of copy) {
      if (event.scope === "candidate") {
        event.source.sha256 = forged;
        if (event.type === "source") {
          event.changed = true;
          event.sha256 = forged;
        }
        if (event.type === "terminal") event.sourceSha256 = forged;
      }
      if (event.changedPathCount !== undefined) event.changedPathCount = "1";
    }
    copy.at(-1).writtenPathCount = "1";
    copy.splice(-1, 0, {
      schemaVersion: 7,
      requestId: "bind",
      type: "written",
      operation: "normalize",
      path: "a.json",
      sha256: forged,
      byteLength: "5",
    });
    assert.throws(() => replay(request, copy));
  }
});

test("logical candidates must follow their actual changed parent and cannot replace a physical peer", (t) => {
  const root = temporaryRepository(t, "cli-linked-proof-");
  const embedded = '"e\u0301"\n';
  writeFileSync(
    join(root, "container.json"),
    JSON.stringify({ embedded }, null, 2) + "\n",
  );
  writeFileSync(join(root, "peer.json"), "1\n");
  const entry = new URL("../src/cli.js", import.meta.url).href;
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {runJsonQualityCli} from ${JSON.stringify(entry)};
    import {createHash} from "node:crypto";
    const bytes=Buffer.from(${JSON.stringify(embedded)});
    const adapter={logicalProviders:[{
      definition:{id:"embedded",minimumDocuments:1,containerPaths:["container.json"]},
      async *inventory(){yield {path:"embedded.json",containerPath:"container.json",
        pointer:"/embedded",encoding:"utf8",byteLength:String(bytes.length),
        sha256:createHash("sha256").update(bytes).digest("hex")};},
    }]};
    process.exitCode = await runJsonQualityCli(["normalize","--dry-run","--ndjson",
      "--request-id","bind","--preflight=repository","container.json"],adapter);
  `,
    ],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stdout + child.stderr);
  const list = child.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    operation: "normalize",
    kind: "repository",
    selectionBasis: "named",
    dryRun: true,
    files: ["container.json"],
    hasLogicalProviders: true,
  };
  replay(request, list);
  const isLogical = (event) =>
    event.scope === "candidate" && event.path === "embedded.json";
  assert.ok(list.some(isLogical));
  const originalValue = list.find(
    (e) =>
      e.type === "terminal" &&
      e.path === "embedded.json" &&
      e.scope !== "candidate",
  ).linkage.value;
  for (const change of [
    (link) => {
      link.value = originalValue;
    },
    (link) => {
      link.value.valueKind = "number";
    },
    (link) => {
      link.value.closed = false;
    },
    (link) => {
      link.value.byteLength = "888";
    },
    (link) => {
      link.value.sha256 = "0".repeat(64);
    },
  ]) {
    const records = structuredClone(list);
    const link = records.find(
      (e) => isLogical(e) && e.type === "terminal",
    ).linkage;
    change(link);
    assert.throws(() => replay(request, records));
  }
  for (const candidate of [false, true]) {
    const records = structuredClone(list);
    const parent = records.find(
      (e) =>
        e.path === "container.json" &&
        e.type === "source" &&
        (e.scope === "candidate") === candidate,
    );
    const index = records.findIndex(
      (e) =>
        e.path === "embedded.json" &&
        e.type === "terminal" &&
        (e.scope === "candidate") === candidate,
    );
    const { sha256, byteLength } = parent.source;
    Object.assign(records[index].linkage.containerSource, {
      sha256,
      byteLength,
    });
    replay(request, records);
    for (const change of [
      (link) => {
        link.containerSource.sha256 = "0".repeat(64);
      },
      (link) => {
        link.containerSource.byteLength = "999";
      },
      (link) => {
        link.value.referenceId = "12345678-0000-0000-0000-000000000000:value:1";
      },
    ]) {
      const copy = structuredClone(records);
      change(copy[index].linkage);
      assert.ok(validateJsonQualityEvent(copy[index]));
      assert.throws(() => replay(request, copy));
    }
  }
  assert.throws(() =>
    replay(
      request,
      list.filter((e) => !isLogical(e)),
    ),
  );
  for (const field of ["peer", "parent", "encoding", "original", "candidate"]) {
    const copy = structuredClone(list);
    const alias = copy.find(
      (e) =>
        e.type === "source" &&
        e.path === "container.json" &&
        (field === "candidate"
          ? e.scope === "candidate"
          : e.scope !== "candidate"),
    ).source.referenceId;
    for (const event of copy.filter(isLogical)) {
      if (field === "peer") event.path = "peer.json";
      else if (field === "candidate" || field === "original")
        event.source.referenceId = alias;
      else if (event.type === "terminal") {
        if (field === "parent")
          event.linkage.containerSource.referenceId = "unrelated";
        else event.linkage.encoding = "base64";
      }
    }
    assert.throws(() => replay(request, copy));
  }
});

test("dependent normalization keeps provider presentation and identical logical assessments", (t) => {
  const root = temporaryRepository(t, "provider-compact-");
  const entry = new URL("../src/cli.js", import.meta.url).href;
  for (const [embedded, before, status] of [
    [
      '{\n  "x": 1\n}\n',
      '{\n  "embedded": "{\\n  \\"x\\": 1\\n}\\n",\n  "label": "e\u0301"\n}\n',
      1,
    ],
    [
      '{"x":1}',
      '{\n  "embedded": "{\\"x\\":1}",\n  "label": "e\u0301"\n}\n',
      0,
    ],
  ]) {
    const file = join(root, "container.json");
    writeFileSync(file, before);
    const child = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
      import {runJsonQualityCli} from ${JSON.stringify(entry)};
      import {createHash} from "node:crypto";
      const input=Buffer.from(${JSON.stringify(embedded)});
      process.exitCode=await runJsonQualityCli(["normalize","--all","--write","--ndjson","--request-id","bind"],{
        logicalProviders:[{
          definition:{id:"compact",formatContract:"producer-json-compact-body",minimumDocuments:1,containerPaths:["container.json"]},
          async *inventory(){yield {path:"embedded.json",containerPath:"container.json",pointer:"/embedded",encoding:"utf8",
            sha256:createHash("sha256").update(input).digest("hex"),byteLength:String(input.length)};}
        }]
      });`,
      ],
      { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000 },
    );
    assert.ifError(child.error);
    assert.equal(child.status, status, child.stderr + child.stdout.slice(-600));
    assert.equal(
      readFileSync(file, "utf8"),
      status === 1 ? before : before.normalize("NFC"),
    );
    const records = child.stdout.trim().split("\n").map(JSON.parse);
    const request = {
      operation: "normalize",
      kind: "repository",
      selectionBasis: "all",
      hasLogicalProviders: true,
      dryRun: false,
    };
    replay(request, records, status);
    const ends = records.filter(
      (e) => e.path === "embedded.json" && e.type === "terminal",
    );
    assert.equal(ends.length, 2);
    assert.equal(ends[0].sourceSha256, ends[1].sourceSha256);
    assert.equal(ends[1].contractSatisfied, status === 0);
    if (status === 1) {
      const finding = records.find(
        (e) =>
          e.scope === "candidate" &&
          e.path === "embedded.json" &&
          e.type === "finding",
      );
      finding.column = "99";
      assert.throws(() => replay(request, records, status));
    }
  }
});

test("replayed identical logical JSON Lines preserve the original record count", (t) => {
  const root = temporaryRepository(t, "logical-records-");
  writeFileSync(join(root, "container.json"), '{"embedded":"1\\n2\\n"}');
  const entry = new URL("../src/cli.js", import.meta.url).href;
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {runJsonQualityCli} from ${JSON.stringify(entry)};
    import {createHash} from "node:crypto";
    const adapter={logicalProviders:[{
      definition:{id:"lines",minimumDocuments:1,containerPaths:["container.json"]},
      async *inventory(){yield {path:"inner.jsonl",containerPath:"container.json",
        pointer:"/embedded",encoding:"utf8",byteLength:"4",sha256:createHash("sha256").update("1\\n2\\n").digest("hex")};},
    }]};
    process.exitCode=await runJsonQualityCli(["format","--all","--write","--ndjson","--request-id","bind"],adapter);
  `,
    ],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 30000 },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr + child.stdout.slice(-600));
  const list = child.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    operation: "format",
    kind: "repository",
    hasLogicalProviders: true,
    selectionBasis: "all",
    dryRun: false,
  };
  replay(request, list);
  const terminal = list.find(
    (e) =>
      e.type === "terminal" &&
      e.scope === "candidate" &&
      e.path === "inner.jsonl",
  );
  assert.equal(terminal.recordCount, "2");
  terminal.recordCount = "1";
  assert.throws(() => replay(request, list));
});

test("completed peer refusals still bind the last NFC preview and well-formed pointer", (t) => {
  const root = temporaryRepository(t, "cli-refused-nfc-");
  writeFileSync(join(root, "a.json"), '{"�":"e\u0301"}');
  writeFileSync(join(root, "bad.json"), "{");
  const result = run(root, [
    "normalize",
    "--dry-run",
    "--preflight=repository",
    "--ndjson",
    "--request-id",
    "bind",
    "a.json",
  ]);
  const list = result.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    operation: "normalize",
    kind: "repository",
    selectionBasis: "named",
    dryRun: true,
    files: ["a.json"],
  };
  assert.equal(replay(request, list, 1).code, "rewrite-peer-preflight-failed");
  assert.throws(() =>
    replay(
      request,
      list.filter(
        (e) =>
          e.scope !== "candidate" && e.type !== "normalization-preview-change",
      ),
      1,
    ),
  );
  const applied = run(root, [
    "normalize",
    "--write",
    "--preflight=repository",
    "--ndjson",
    "--request-id",
    "bind",
    "a.json",
  ]);
  const effect = applied.stdout.trim().split("\n").map(JSON.parse);
  const applyRequest = { ...request, dryRun: false };
  assert.equal(
    replay(applyRequest, effect, 1).code,
    "rewrite-peer-preflight-failed",
  );
  assert.throws(() =>
    replay(
      applyRequest,
      effect.filter((e) => e.scope !== "candidate"),
      1,
    ),
  );
  const span = list.find((e) => e.type === "normalization-preview-change");
  assert.equal(span.pointer, "/�");
  assert.throws(() =>
    replay(
      request,
      list.filter((e) => e !== span),
      1,
    ),
  );
  for (const pointer of ["/other", "/\ud800"]) {
    span.pointer = pointer;
    assert.throws(() => replay(request, list, 1));
  }
  assert.equal(validateJsonQualityEvent(span), false);
});

test("a complete repair cannot leave a failed contract on an unselected peer", (t) => {
  const root = temporaryRepository(t, "cli-peer-contract-");
  writeFileSync(join(root, "a.json"), "1\n");
  writeFileSync(join(root, "b.json"), "2\n");
  const list = stream(root, [
    "format",
    "--dry-run",
    "--preflight=repository",
    "a.json",
  ]);
  const request = {
    operation: "format",
    kind: "repository",
    selectionBasis: "named",
    dryRun: true,
    files: ["a.json"],
  };
  replay(request, list);
  const peer = list.find((e) => e.type === "terminal" && e.path === "b.json");
  const plainRequest = { ...request, hasLogicalProviders: false };
  replay(plainRequest, list);
  const nonphysical = structuredClone(list);
  delete nonphysical.find(
    (e) =>
      e.type === "source" && e.path === "a.json" && e.scope !== "candidate",
  ).inputKind;
  assert.throws(() => replay(plainRequest, nonphysical));
  peer.contractSatisfied = false;
  list.find((e) => e.type === "execution-terminal").contractSatisfied = false;
  assert.throws(() => replay(request, list));
});

test("a malformed raw source cannot pass unpinned quality, its contract or repair eligibility", (t) => {
  const root = temporaryDirectory(t, "malformed-evidence-");
  const result = run(
    root,
    ["check", "--stdin", "--ndjson", "--request-id", "bind"],
    "{",
  );
  const list = result.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    operation: "check",
    kind: "stdin",
    policy: "explicit-contract",
  };
  assert.equal(replay(request, list, 1).parserComplete, false);
  const invented = structuredClone(list);
  Object.assign(invented.at(-1), {
    expectedMatched: true,
    contractSatisfied: true,
  });
  assert.throws(() => replay(request, invented));
  const {
    severity,
    phase,
    ruleId,
    messageId,
    line,
    column,
    endLine,
    endColumn,
  } = list.find((event) => event.type === "finding");
  const stdinExpected = {
    sha256: list[0].source.sha256,
    byteLength: "1",
    diagnostics: [
      { severity, phase, ruleId, messageId, line, column, endLine, endColumn },
    ],
  };
  const pinned = stream(
    root,
    [
      "check",
      "--stdin",
      "--raw",
      "--contract",
      JSON.stringify({ allowSourceRewrites: false, expected: stdinExpected }),
    ],
    "{",
  );
  assert.equal(
    replay({ ...request, stdinExpected }, pinned).qualityPassed,
    false,
  );
  assert.throws(() =>
    replay(
      { ...request, stdinExpected: { ...stdinExpected, diagnostics: [] } },
      pinned,
    ),
  );
  for (const prop of [
    "qualityPassed",
    "contractSatisfied",
    "formatEligible",
    "normalizeEligible",
    "semanticRulesApplicable",
  ]) {
    const copy = structuredClone(list);
    copy.at(-1)[prop] = true;
    assert.equal(validateJsonQualityEvent(copy.at(-1)), false);
    assert.throws(() =>
      replay(request, copy, prop === "contractSatisfied" ? 0 : 1),
    );
  }
});

test("stdin cannot claim a physical inventory or incomplete rule verdict", (t) => {
  const root = temporaryDirectory(t, "cli-stdin-rules-");
  const records = stream(root, ["check", "--stdin"], "1\n");
  const request = {
    operation: "check",
    kind: "stdin",
    policy: "explicit-contract",
  };
  replay(request, records);
  for (const [type, field, value] of [
    ["source", "inputKind", "physical"],
    ["terminal", "rulesComplete", false],
  ]) {
    const copy = structuredClone(records);
    const event = copy.find((e) => e.type === type);
    event[field] = value;
    assert.equal(validateJsonQualityEvent(event), false);
    assert.throws(() => replay(request, copy));
  }
});

test("preview identity is consistent from opening through every change and terminal", (t) => {
  const root = temporaryDirectory(t, "cli-preview-identity-");
  writeFileSync(join(root, "a.json"), '{"a":"e\u0301"}');
  for (const operation of ["format", "normalize"]) {
    const records = stream(root, [operation, "--dry-run", "a.json"]);
    const request = {
      operation,
      kind: "selected-files",
      files: ["a.json"],
      dryRun: true,
      selectionBasis: "named",
    };
    replay(request, records);
    for (const [part, field, value] of [
      ["terminal", "coreSourceInputsSha256", "0".repeat(64)],
      ["change", "coreSourceInputsSha256", "f".repeat(64)],
      ["change", "icuVersion", "1.1"],
      ["terminal", "unicodeVersion", "1.1"],
    ]) {
      const copy = structuredClone(records);
      copy.find((e) => e.type.endsWith("preview-" + part))[field] = value;
      assert.throws(() => replay(request, copy));
    }
  }
});

test("a named repair reserves replacement pages only for targets and no index for zero providers", async (t) => {
  const { NativeSession } = await import("../src/native-session.js");
  const { runJsonQualityCli } = await import("../src/cli.js");
  const root = temporaryRepository(t, "cli-reserve-named-");
  writeFileSync(join(root, "a.json"), "1\n");
  writeFileSync(join(root, "b.json"), "2\n");
  const command = NativeSession.prototype.command;
  let base, held;
  const charged = [];
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      if (name === "adopt-control-state") base = held = BigInt(args.byteLength);
      if (base !== undefined && name === "resize-control-state")
        held = BigInt(args.byteLength);
      if (name === "census-bind") charged.push([args.path, held - base]);
      return command.call(this, name, args);
    },
  );
  assert.equal(
    await runJsonQualityCli(
      [
        "format",
        "--quiet",
        "--root",
        root,
        "--preflight=repository",
        "--write",
        "b.json",
      ],
      { logicalProviders: [] },
    ),
    0,
  );
  const namedIndex = 4096n + 1024n;
  assert.deepEqual(charged, [
    ["a.json", namedIndex],
    ["b.json", namedIndex + 4608n],
  ]);
});

test("repair evidence is reserved alongside the native census before replacement", async (t) => {
  const { NativeSession } = await import("../src/native-session.js");
  const { runJsonQualityCli } = await import("../src/cli.js");
  const root = temporaryRepository(t, "cli-reserve-");
  const path = join(root, "a.json");
  writeFileSync(path, "1");
  const command = NativeSession.prototype.command;
  let base,
    charged,
    refuse = true;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      if (name === "adopt-control-state") base = BigInt(args.byteLength);
      if (
        base !== undefined &&
        name === "resize-control-state" &&
        BigInt(args.byteLength) === base + 2n * 4608n + 1024n
      ) {
        charged = true;
        if (refuse)
          return command.call(this, name, { byteLength: String(2n ** 40n) });
      }
      return command.call(this, name, args);
    },
  );
  const run = () =>
    runJsonQualityCli([
      "format",
      "--quiet",
      "--root",
      root,
      "--write",
      "--all",
    ]);
  assert.equal(await run(), 2);
  assert.ok(charged);
  assert.equal(readFileSync(path, "utf8"), "1");
  refuse = false;
  charged = false;
  assert.equal(await run(), 0);
  assert.ok(charged);
  assert.equal(readFileSync(path, "utf8"), "1\n");
});

test("JSON Lines requires ordered record identities for local findings and none for closure", (t) => {
  const root = temporaryDirectory(t, "delivery-record-");
  const request = {
    operation: "check",
    kind: "stdin",
    stdinPath: "a.jsonl",
    stdinFormat: "jsonl",
  };
  const refusal = (input) => {
    const result = run(
      root,
      [
        "check",
        "--stdin",
        "--stdin-filepath",
        "a.jsonl",
        "--ndjson",
        "--request-id",
        "bind",
      ],
      input,
    );
    assert.equal(result.status, 1, result.stdout + result.stderr);
    const events = result.stdout.trim().split("\n").map(JSON.parse);
    replay(request, events, 1);
    return events;
  };
  const events = refusal("0\n{\n\n{\n");
  const findings = events.filter((e) => e.type === "finding");
  assert.deepEqual(
    findings.map((e) => e.record),
    ["2", "3", "4"],
  );
  for (const finding of findings) {
    const copy = structuredClone(events);
    delete copy[events.indexOf(finding)].record;
    assert.throws(() => replay(request, copy, 1));
  }
  const reversed = structuredClone(events);
  reversed[events.indexOf(findings.at(-1))].record = "2";
  assert.throws(() => replay(request, reversed, 1));
  const blanks = refusal("0\n\n\n");
  for (const [index, record] of [
    [0, "1"],
    [1, "2"],
  ]) {
    const bad = structuredClone(blanks);
    bad.filter((e) => e.type === "finding")[index].record = record;
    assert.throws(() => replay(request, bad, 1));
  }
  const same = refusal('{"x":"e\u0301","y":"e\u0301"}\n');
  assert.ok(same.filter((e) => e.record === "1").length >= 2);
  const rejectedRecord = refusal("{}\n\ufeff{}\n{\n");
  const byteIndex = rejectedRecord.findIndex(
    (e) => e.messageId === "invalid-utf8-or-bom",
  );
  const syntaxIndex = rejectedRecord.findIndex((e) => e.phase === "syntax");
  assert.equal(rejectedRecord[byteIndex].record, "2");
  assert.equal(rejectedRecord[syntaxIndex].record, "3");
  for (const syntaxFirst of [false, true]) {
    const copy = structuredClone(rejectedRecord);
    const syntax = copy[syntaxIndex];
    Object.assign(syntax, { record: "2", line: "2", endLine: "2" });
    assert.ok(validateJsonQualityEvent(syntax));
    if (syntaxFirst)
      [copy[byteIndex], copy[syntaxIndex]] = [syntax, copy[byteIndex]];
    assert.throws(() => replay(request, copy, 1));
  }
  for (const bytes of ["", Buffer.from([255])]) {
    const whole = refusal(bytes);
    const finding = whole.find((e) => e.type === "finding");
    assert.equal(finding.record, undefined);
    finding.record = "1";
    assert.throws(() => replay(request, whole, 1));
  }
  const expected = {
    sha256: createHash("sha256").update("1\n").digest("hex"),
    byteLength: "2",
    diagnostics: [],
  };
  const result = run(
    root,
    [
      "check",
      "--stdin",
      "--raw",
      "--stdin-filepath",
      "a.jsonl",
      "--contract",
      JSON.stringify({ allowSourceRewrites: false, expected }),
      "--ndjson",
      "--request-id",
      "bind",
    ],
    "2\n",
  );
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const list = result.stdout.trim().split("\n").map(JSON.parse);
  const raw = {
    ...request,
    policy: "explicit-contract",
    stdinExpected: expected,
  };
  replay(raw, list, 1);
  const mismatch = list.find((e) => e.phase === "expectation");
  assert.equal(mismatch.record, undefined);
  mismatch.record = "1";
  assert.throws(() => replay(raw, list, 1));
});

test("byte-admission and JSON Lines framing locations must match the captured stream", (t) => {
  const root = temporaryDirectory(t, "fixed-record-");
  for (const [path, input, field, replacement] of [
    ["a.jsonl", "{}\n\ufeff{}\n", "record", "1"],
    ["a.jsonl", "{}\n\ufeff{}\n", "line", "1"],
    ["a.jsonl", "\ufeff1\n", "column", "2"],
    ["a.jsonl", "", "endLine", "2"],
    ["a.jsonl", "", "nonempty", "6"],
    ["a.json", "\ufeff1\n", "columns", "2"],
    ["a.json", Buffer.from([255]), "columns", "2"],
  ]) {
    const request = {
      operation: "check",
      kind: "selected-files",
      files: [path],
    };
    writeFileSync(join(root, path), input);
    const child = run(root, [
      "check",
      path,
      "--ndjson",
      "--request-id",
      "bind",
    ]);
    assert.equal(child.status, 1, child.stderr);
    const list = child.stdout.trim().split("\n").map(JSON.parse);
    replay(request, list, 1);
    if (field === "nonempty") {
      for (const event of list)
        if (event.source) event.source.byteLength = replacement;
    } else if (field === "columns") {
      const finding = list.find((e) => e.type === "finding");
      assert.equal(finding.messageId, "invalid-utf8-or-bom");
      Object.assign(finding, { column: replacement, endColumn: replacement });
      assert.ok(validateJsonQualityEvent(finding));
    } else list.find((e) => e.type === "finding")[field] = replacement;
    assert.throws(() => replay(request, list, 1));
  }
});

test("a later record BOM preserves JSON Lines framing and a completed negative verdict", (t) => {
  const root = temporaryRepository(t, "lines-bom-");
  const data = "{}\n\ufeff{}\n";
  writeFileSync(join(root, "events.jsonl"), data);
  for (const args of [
    ["--stdin", "--raw", "--stdin-filepath", "events.jsonl"],
    ["--stdin", "--stdin-filepath", "events.jsonl"],
    ["events.jsonl"],
    ["--all"],
  ]) {
    const result = run(root, ["check", "--ndjson", ...args], data);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    const events = result.stdout.trim().split("\n").map(JSON.parse);
    assert.equal(
      events.find(
        (e) => e.type === "finding" && e.messageId === "invalid-utf8-or-bom",
      ).record,
      "2",
    );
    assert.equal(events.find((e) => e.type === "terminal").recordCount, "2");
    assert.equal(events.at(-1).contractSatisfied, false);
  }
});

test("ordinary checks cannot omit presentation while a preserved-byte contract can", (t) => {
  const root = temporaryDirectory(t, "checked-original-");
  const request = {
    operation: "check",
    kind: "stdin",
    policy: "explicit-contract",
  };
  const records = stream(root, ["check", "--stdin"], "1\n");
  replay(request, records);
  for (const key of ["presentationSelected", "presentationChecked"]) {
    const copy = structuredClone(records);
    copy.at(-1)[key] = false;
    assert.throws(() => replay(request, copy));
  }
  const input = "1",
    stdinExpected = {
      byteLength: "1",
      sha256: createHash("sha256").update(input).digest("hex"),
      diagnostics: [],
    };
  const pinned = stream(
    root,
    [
      "check",
      "--stdin",
      "--raw",
      "--contract",
      JSON.stringify({
        allowSourceRewrites: false,
        formatContract: "preserved-bytes",
        expected: stdinExpected,
      }),
    ],
    input,
  );
  assert.equal(
    replay(
      { ...request, stdinExpected, stdinPresentation: "preserved-bytes" },
      pinned,
    ).presentationChecked,
    false,
  );
  assert.throws(() => replay({ ...request, stdinExpected }, pinned));
  const formatted = run(
    root,
    [
      "check",
      "--stdin",
      "--raw",
      "--ndjson",
      "--request-id",
      "bind",
      "--contract",
      JSON.stringify({ allowSourceRewrites: false, expected: stdinExpected }),
    ],
    input,
  );
  assert.equal(formatted.status, 1);
  const checked = formatted.stdout.trim().split("\n").map(JSON.parse);
  assert.equal(
    replay({ ...request, stdinExpected }, checked, 1).presentationChecked,
    true,
  );
  assert.throws(() =>
    replay(
      { ...request, stdinExpected, stdinPresentation: "preserved-bytes" },
      checked,
      1,
    ),
  );
});

test("a completed preview refusal cannot be replaced by a failed write", (t) => {
  const root = temporaryDirectory(t, "preview-write-refusal-");
  writeFileSync(join(root, "bad.json"), "{");
  for (const operation of ["format", "normalize"]) {
    const request = {
      operation,
      kind: "selected-files",
      files: ["bad.json"],
      selectionBasis: "named",
    };
    for (const dryRun of [false, true]) {
      const result = run(root, [
        operation,
        dryRun ? "--dry-run" : "--write",
        "--ndjson",
        "--request-id",
        "bind",
        "bad.json",
      ]);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      const list = result.stdout.trim().split("\n").map(JSON.parse);
      assert.equal(
        replay({ ...request, dryRun }, list, 1).code,
        "rewrite-unsafe-source",
      );
      assert.throws(() => replay({ ...request, dryRun: !dryRun }, list, 1));
    }
  }
});

test("exclusion decisions consistently report rewrite protection", (t) => {
  const root = temporaryRepository(t, "excluded-target-code-");
  writeFileSync(
    join(root, ".json-quality.json"),
    JSON.stringify({ exclude: ["generated.json"] }, null, 2) + "\n",
  );
  writeFileSync(join(root, "ordinary.json"), "{}\n");
  writeFileSync(join(root, "generated.json"), "1");
  for (const flags of [[], ["--preflight=repository"]]) {
    const result = run(root, [
      "format",
      "--dry-run",
      "--ndjson",
      ...flags,
      "--",
      "generated.json",
    ]);
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.equal(
      JSON.parse(result.stdout.trim().split("\n").at(-1)).code,
      "rewrite-protected",
    );
  }
  const editor = run(
    root,
    ["format", "--stdin", "--stdin-filepath", "generated.json"],
    "1",
  );
  assert.equal(editor.status, 2);
  assert.equal(editor.stdout, "");
  assert.match(editor.stderr, /rewrite-protected/u);
  assert.equal(readFileSync(join(root, "generated.json"), "utf8"), "1");
});

test("NFC output allowance covers the JSON quotes as well as decoded bytes", (t) => {
  const root = temporaryDirectory(t, "nfc-encoded-");
  const input = '"e\u0301"\n';
  const invoke = (maximumOutputBytes) =>
    run(
      root,
      [
        "normalize",
        "--stdin",
        "--transform-controls",
        JSON.stringify({ maximumOutputBytes }),
      ],
      input,
    );
  const limited = invoke(3);
  assert.equal(limited.status, 2);
  assert.equal(limited.stdout, "");
  assert.match(limited.stderr, /transform-output-capacity/u);
  assert.match(limited.stderr, /resource control/iu);
  const allowed = invoke(5);
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.equal(allowed.stdout, '"é"\n');
});

test("an oversized rewrite options snapshot names the request budget", (t) => {
  const root = temporaryRepository(t, "options-budget-");
  const paths = Array.from(
    { length: 20 },
    (_, i) => i + "x".repeat(100) + ".json",
  );
  for (const path of paths) writeFileSync(join(root, path), "1\n");
  const invoke = (limit) =>
    run(root, [
      "format",
      "--dry-run",
      "--ndjson",
      "--preflight=repository",
      "--max-request-bytes",
      limit,
      "--",
      ...paths,
    ]);
  const refused = invoke("2048");
  assert.equal(refused.status, 2, refused.stderr);
  const output = refused.stdout.trim().split("\n").map(JSON.parse);
  assert.equal(output.at(-2).type, "execution-terminal");
  assert.equal(output.at(-1).code, "request-byte-capacity");
  const accepted = invoke("4096");
  assert.equal(accepted.status, 0, accepted.stderr + accepted.stdout);
});

test("candidate evidence must include the final presentation assessment", (t) => {
  const root = temporaryDirectory(t, "checked-layout-");
  writeFileSync(join(root, "a.json"), '{"a":"e\u0301"}');
  for (const operation of ["format", "normalize"]) {
    const records = stream(root, [operation, "--dry-run", "a.json"]);
    const request = {
      operation,
      kind: "selected-files",
      files: ["a.json"],
      dryRun: true,
      selectionBasis: "named",
    };
    replay(request, records);
    for (const key of ["presentationSelected", "presentationChecked"]) {
      const copy = structuredClone(records);
      copy.find((e) => e.scope === "candidate" && e.type === "terminal")[key] =
        false;
      assert.throws(() => replay(request, copy));
    }
  }
});

test("document and JSON Lines evidence cannot exchange framing or invent record counts", (t) => {
  const root = temporaryDirectory(t, "stdin-framing-");
  for (const [args, stdinPath, stdinFormat, input, status, count] of [
    [["--stdin-filepath", "a.jsonl"], "a.jsonl", "jsonl", "1\n2", 0, "2"],
    [["--stdin-filepath", "a.jsonl"], "a.jsonl", "jsonl", "1\n2\n", 0, "2"],
    [["--stdin-filepath", "a.json"], "a.json", "json", "1\n", 0, undefined],
    [
      ["--raw", "--contract", '{"format":"jsonl"}'],
      undefined,
      "jsonl",
      "",
      1,
      "0",
    ],
    [
      ["--raw", "--stdin-filepath", "a.ndjson"],
      "a.ndjson",
      "jsonl",
      Buffer.from([255]),
      1,
      null,
    ],
    [
      ["--raw", "--contract", '{"format":"jsonl"}'],
      undefined,
      "jsonl",
      "{\n",
      1,
      "1",
    ],
    [
      ["--raw", "--contract", '{"path":"ordinary.jsonl","format":"json"}'],
      "ordinary.jsonl",
      "json",
      "1\n",
      0,
      undefined,
    ],
  ]) {
    const result = run(
      root,
      ["check", "--stdin", "--request-id", "bind", "--ndjson", ...args],
      input,
    );
    assert.equal(result.status, status, result.stdout + result.stderr);
    const records = result.stdout.trim().split("\n").map(JSON.parse);
    const request = {
      kind: "stdin",
      operation: "check",
      policy: args.includes("--raw") ? "explicit-contract" : "repository",
      stdinPath,
      stdinFormat,
    };
    replay(request, records, status);
    const original = records.find((e) => e.type === "terminal");
    assert.equal(original.recordCount, count);
    if (stdinFormat === "jsonl" && original.parserComplete) {
      const changed = structuredClone(records);
      const terminal = changed.find((e) => e.type === "terminal");
      terminal.recordCount = String(Buffer.byteLength(input));
      assert.ok(validateJsonQualityEvent(terminal));
      assert.throws(() => replay(request, changed, status));
    }
    for (const replacement of [undefined, null, "0", "9999"]) {
      if (replacement === count) continue;
      const changed = structuredClone(records),
        terminal = changed.find((e) => e.type === "terminal");
      if (replacement === undefined) delete terminal.recordCount;
      else terminal.recordCount = replacement;
      assert.throws(() => replay(request, changed, status));
    }
  }
});

test("the evidence reader cannot admit an npm-owned lockfile for repair", (t) => {
  const root = temporaryRepository(t, "cli-lock-proof-");
  writeFileSync(join(root, "a.json"), "1");
  const list = stream(root, ["format", "--dry-run", "a.json"]);
  for (const name of ["package-lock.json", "nested/npm-shrinkwrap.json"]) {
    const copy = structuredClone(list);
    for (const item of copy) if (item.path === "a.json") item.path = name;
    assert.throws(() =>
      replay(
        {
          operation: "format",
          kind: "selected-files",
          files: [name],
          selectionBasis: "named",
          dryRun: true,
        },
        copy,
      ),
    );
  }
});

test("a typed candidate refusal cannot stand for missing or eligible candidates", (t) => {
  const root = temporaryDirectory(t, "command-refusal-");
  writeFileSync(join(root, "a.json"), "1");
  const list = stream(root, ["format", "--dry-run", "a.json"]);
  const request = {
    operation: "format",
    kind: "selected-files",
    files: ["a.json"],
    selectionBasis: "named",
    dryRun: true,
  };
  const refused = {
    ...list.at(-1),
    preflightComplete: false,
    code: "rewrite-candidate-not-accepted",
    message: "rejected",
  };
  for (const name of [
    "changedPathCount",
    "selectedPathCount",
    "qualityPassed",
    "findingCount",
  ])
    delete refused[name];
  assert.ok(validateJsonQualityEvent(refused));
  for (const limit of [
    list.findIndex((e) => e.scope === "candidate"),
    list.findIndex((e) => e.type === "write-preflight"),
  ])
    assert.throws(() => replay(request, [...list.slice(0, limit), refused], 1));
});

test("a repaired result cannot replace an unrepairable original or claim an intermediate scope", (t) => {
  const root = temporaryRepository(t, "repair-original-");
  for (const all of [false, true]) {
    writeFileSync(join(root, "a.json"), "1");
    const records = stream(root, [
      "format",
      "--dry-run",
      all ? "--all" : "a.json",
    ]);
    const request = {
      operation: "format",
      kind: all ? "repository" : "selected-files",
      files: all ? undefined : ["a.json"],
      selectionBasis: all ? "all" : "named",
      dryRun: true,
    };
    replay(request, records);
    const damaged = structuredClone(records);
    Object.assign(
      damaged.find((e) => e.type === "terminal" && e.scope !== "candidate"),
      {
        parserComplete: false,
        semanticRulesApplicable: false,
        formatEligible: false,
        normalizeEligible: false,
      },
    );
    assert.throws(() => replay(request, damaged));
    for (const type of ["finding", "format-preview-change"]) {
      const copy = structuredClone(records);
      const changed = copy.find((e) => e.type === type);
      changed.operationScope = {
        kind: "stdin",
        policy: "explicit-contract",
        completeRepositoryCheck: false,
      };
      assert.equal(validateJsonQualityEvent(changed), false);
      assert.throws(() => replay(request, copy));
    }
  }
});

test("early refusal evidence requires the actual cause and the accounted bulk prefix", (t) => {
  const root = temporaryRepository(t, "refusal-cause-");
  writeFileSync(join(root, "a.json"), "1\n");
  writeFileSync(join(root, "b.json"), "2\n");
  const list = stream(root, ["format", "--dry-run", "a.json", "b.json"]);
  const request = {
    operation: "format",
    kind: "selected-files",
    files: ["a.json", "b.json"],
    selectionBasis: "named",
    dryRun: true,
  };
  const refused = {
    ...list.at(-1),
    preflightComplete: false,
    code: "rewrite-unsafe-source",
    message: "rejected",
  };
  for (const name of [
    "changedPathCount",
    "selectedPathCount",
    "qualityPassed",
    "findingCount",
  ])
    delete refused[name];
  assert.throws(() =>
    replay(
      request,
      [
        ...list.slice(
          0,
          list.findIndex((e) => e.scope === "candidate"),
        ),
        refused,
      ],
      1,
    ),
  );
  const candidates = list.slice(
    0,
    list.findIndex((e) => e.type === "write-preflight"),
  );
  candidates.find(
    (e) => e.type === "terminal" && e.scope === "candidate",
  ).formatEligible = false;
  assert.throws(() =>
    replay(
      request,
      [...candidates, { ...refused, code: "rewrite-candidate-not-accepted" }],
      1,
    ),
  );
  writeFileSync(join(root, "b.json"), "{");
  const bulk = {
    ...request,
    kind: "repository",
    files: undefined,
    selectionBasis: "all",
  };
  for (const mode of ["--dry-run", "--write"]) {
    const result = run(root, [
      "format",
      mode,
      "--all",
      "--ndjson",
      "--request-id",
      "bind",
    ]);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    const all = result.stdout.trim().split("\n").map(JSON.parse);
    const command = { ...bulk, dryRun: mode === "--dry-run" };
    assert.equal(replay(command, all, 1).code, "rewrite-unsafe-source");
    for (const skips of [
      undefined,
      { ...all.at(-1).skippedPathCounts, protected: "20" },
      { ...all.at(-1).skippedPathCounts, protected: "2" },
    ]) {
      const copy = structuredClone(all);
      if (skips) copy.at(-1).skippedPathCounts = skips;
      else delete copy.at(-1).skippedPathCounts;
      assert.throws(() => replay(command, copy, 1));
    }
  }
});

test("public request ID capacity is independent of the number of native commands", (t) => {
  const root = temporaryRepository(t, "request-sequence-");
  writeFileSync(join(root, "a.json"), "1\n");
  for (const args of [
    ["format", "--dry-run", "a.json"],
    ["normalize", "--dry-run", "--all"],
    ["check", "--all"],
    ["check", "a.json"],
    ["check", "--stdin"],
  ]) {
    const result = run(
      root,
      [
        ...args,
        "--request-id",
        "x",
        "--max-request-id-code-points",
        "1",
        "--ndjson",
      ],
      "1\n",
    );
    assert.equal(result.status, 0, result.stderr + result.stdout);
    for (const event of result.stdout.trim().split("\n").map(JSON.parse)) {
      assert.equal(event.requestId, "x");
      if (event.resources)
        assert.equal(event.resources.admission.maxRequestIdCodePoints, "1");
    }
  }
});

test("oversized literal selections retain the request-byte quota identity", (t) => {
  const root = temporaryDirectory(t, "request-literal-");
  const names = Array.from(
    { length: 12 },
    (_, i) => i + "z".repeat(100) + ".json",
  );
  for (const name of names) writeFileSync(join(root, name), "1\n");
  for (const args of [["format", "--dry-run"], ["check"]]) {
    const invoke = (limit) =>
      run(root, [
        ...args,
        "--ndjson",
        "--max-request-bytes",
        limit,
        "--",
        ...names,
      ]);
    const refusal = invoke("1000");
    assert.equal(refusal.status, 2, refusal.stdout);
    assert.equal(JSON.parse(refusal.stdout).code, "request-byte-capacity");
    const good = invoke("4096");
    assert.equal(good.status, 0, good.stdout);
  }
});

test("full evidence must contain the observed physical policy and each omission only once", (t) => {
  const root = temporaryRepository(t, "physical-policy-");
  const policy = ".json-quality.json";
  writeFileSync(
    join(root, policy),
    JSON.stringify({ exclude: ["excluded.json", "pruned/**"] }, null, 2) + "\n",
  );
  writeFileSync(join(root, "member.json"), "1\n");
  writeFileSync(join(root, "excluded.json"), "2\n");
  mkdirSync(join(root, "pruned"));
  const result = run(root, ["check", "--ndjson", "--request-id", "bind"]);
  const list = result.stdout.trim().split("\n").map(JSON.parse);
  const request = { operation: "check", kind: "repository", root };
  assert.equal(replay(request, list, result.status).inventoryMemberCount, "2");
  for (const [type, field] of [
    ["source-excluded", "excludedSourceCount"],
    ["directory-excluded", "prunedDirectoryCount"],
  ]) {
    const copy = structuredClone(list);
    const omission = copy.find((e) => e.type === type);
    assert.ok(omission);
    copy.splice(1, 0, structuredClone(omission));
    copy.at(-1)[field] = "2";
    assert.throws(() => replay(request, copy, result.status));
  }
  const one = list.filter((e) => e.path !== policy);
  const terminal = one.at(-1);
  const member = one.find((e) => e.type === "terminal");
  Object.assign(terminal, {
    qualityPassed: member.qualityPassed,
    contractSatisfied: member.contractSatisfied,
    inventoryMemberCount: "1",
  });
  assert.throws(() => replay(request, one, member.contractSatisfied ? 0 : 1));
});

test("a clean document cannot be relabelled as format ineligible", (t) => {
  const root = temporaryDirectory(t, "checked-format-");
  writeFileSync(join(root, "a.json"), "1\n");
  const list = stream(root, ["format", "--dry-run", "a.json"]);
  const request = {
    root,
    operation: "format",
    kind: "selected-files",
    files: ["a.json"],
    selectionBasis: "named",
    dryRun: true,
  };
  replay(request, list);
  for (const event of list)
    if (event.type === "terminal") event.formatEligible = false;
  const refused = {
    ...list.at(-1),
    preflightComplete: false,
    code: "rewrite-candidate-not-accepted",
    message: "rejected",
  };
  for (const field of [
    "changedPathCount",
    "selectedPathCount",
    "qualityPassed",
    "findingCount",
  ])
    delete refused[field];
  assert.throws(() =>
    replay(
      request,
      [
        ...list.slice(
          0,
          list.findIndex((e) => e.type === "write-preflight"),
        ),
        refused,
      ],
      1,
    ),
  );
});

test("the CLI charges omitted identities alongside discovery and releases both before assessment", async (t) => {
  const { NativeSession } = await import("../src/native-session.js");
  const { runJsonQualityCli } = await import("../src/cli.js");
  const root = temporaryRepository(t, "omission-budget-");
  const names = Array.from({ length: 18 }, (_, i) => "skip" + i + ".json");
  for (const name of names) writeFileSync(join(root, name), "{");
  writeFileSync(join(root, "member.json"), "1\n");
  writeFileSync(
    join(root, ".json-quality.json"),
    JSON.stringify({ exclude: ["skip*.json"] }, null, 2) + "\n",
  );
  execFileSync("git", ["-C", root, "add", "--", ...names], {
    windowsHide: true,
  });
  const command = NativeSession.prototype.command;
  const charges = [];
  let base, beforeFirstBind;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      if (name === "adopt-control-state") base = BigInt(args.byteLength);
      if (name === "resize-control-state" && base !== undefined)
        charges.push(BigInt(args.byteLength) - base);
      if (name === "census-bind" && beforeFirstBind === undefined)
        beforeFirstBind =
          BigInt(
            (await command.call(this, "metrics")).result
              .controlStateReservationBytes,
          ) - base;
      return command.call(this, name, args);
    },
  );
  assert.equal(
    await runJsonQualityCli(["check", "--quiet", "--root", root]),
    0,
  );
  assert.ok(
    charges.some((charge) => charge > 8192n),
    charges.map(String).join(","),
  );
  assert.equal(beforeFirstBind, 0n);
});

test("checked sources cannot be reported as exclusions or pruned under absent policy", (t) => {
  const root = temporaryRepository(t, "exclusion-overlap-");
  writeFileSync(join(root, "a.json"), "1\n");
  writeFileSync(join(root, "excluded.json"), "2\n");
  const request = { operation: "check", kind: "repository", root };
  const absent = stream(root, ["check"]);
  replay(request, absent);
  writeFileSync(
    join(root, ".json-quality.json"),
    JSON.stringify({ exclude: ["excluded.json"] }, null, 2) + "\n",
  );
  const result = run(root, ["check", "--request-id", "bind", "--ndjson"]);
  const present = result.stdout.trim().split("\n").map(JSON.parse);
  const omit = present.find((e) => e.type === "source-excluded");
  assert.ok(omit);
  replay(request, present, result.status);
  const fake = structuredClone(absent);
  fake.splice(1, 0, omit);
  fake.at(-1).excludedSourceCount = "1";
  assert.throws(() => replay(request, fake));
  const collision = structuredClone(present);
  Object.assign(
    collision.find((e) => e.type === "source-excluded"),
    { path: "a.json", pattern: "a.json", matchedPath: "a.json" },
  );
  assert.throws(() => replay(request, collision, result.status));
});

test("collision, argument and value handles belong to the observed capture", async (t) => {
  const root = temporaryDirectory(t, "command-value-scope-");
  const request = {
    operation: "check",
    kind: "stdin",
    policy: "explicit-contract",
  };
  const foreign = (ref) => {
    ref.referenceId = "12345678-0000-0000-0000-000000000000:value:1";
  };
  for (const [normalization, status] of [
    ["preserve", 0],
    ["NFC", 1],
  ]) {
    const result = run(
      root,
      [
        "check",
        "--stdin",
        "--raw",
        "--ndjson",
        "--request-id",
        "bind",
        "--contract",
        JSON.stringify({ normalization }),
      ],
      '{\n  "é": 1,\n  "e\u0301": 2\n}\n',
    );
    assert.equal(result.status, status, result.stderr + result.stdout);
    const records = result.stdout.trim().split("\n").map(JSON.parse);
    const scope = { ...request, stdinNormalization: normalization };
    replay(scope, records, status);
    const index = records.findIndex(
      (e) => e.type === "nfc-key-collision-risk" || e.messageId === "collision",
    );
    for (const key of ["value", "containerValue", "priorValue"]) {
      const copy = structuredClone(records),
        event = copy[index];
      foreign(key === "value" ? event.value : (event.arguments ?? event)[key]);
      assert.ok(validateJsonQualityEvent(event));
      assert.throws(() => replay(scope, copy, status));
    }
    for (const key of ["value", "containerValue"]) {
      const copy = structuredClone(records),
        event = copy[index];
      const data = event.arguments ?? event;
      data.priorValue = key === "value" ? event.value : data.containerValue;
      assert.throws(() => replay(scope, copy, status));
    }
  }
  const { openJsonSourceSession } = await import("../src/sessions.js");
  const session = await openJsonSourceSession();
  const list = [];
  try {
    for await (const event of session.check(
      {
        async *open() {
          yield Buffer.from('{\n  "a": 1\n}\n');
        },
      },
      {},
      { requestId: "bind", includeValueEvents: true },
    )) {
      list.push(
        ["source", "terminal"].includes(event.type)
          ? {
              ...event,
              operation: "check",
              operationScope: {
                kind: "stdin",
                policy: "explicit-contract",
                completeRepositoryCheck: false,
              },
            }
          : event,
      );
    }
  } finally {
    await session.close();
  }
  replay(request, list);
  for (const key of ["reference", "parent", "name"]) {
    const copy = structuredClone(list);
    const event = copy.find((e) => e.type === "value" && e[key]);
    foreign(event[key]);
    assert.ok(validateJsonQualityEvent(event));
    assert.throws(() => replay(request, copy));
  }
});

test("formatting cannot erase ordinary NFC findings or change their value scope", (t) => {
  const root = temporaryRepository(t, "format-nfc-");
  for (const all of [false, true]) {
    writeFileSync(join(root, "a.json"), '{"label":"e\u0301"}');
    const records = stream(root, [
      "format",
      "--write",
      all ? "--all" : "a.json",
    ]);
    const request = {
      operation: "format",
      kind: all ? "repository" : "selected-files",
      files: all ? undefined : ["a.json"],
      dryRun: false,
      selectionBasis: all ? "all" : "named",
    };
    assert.equal(replay(request, records).findingCount, "1");
    const index = records.findIndex(
      (e) => e.type === "finding" && e.scope === "candidate",
    );
    assert.equal(records[index].messageId, "unnormalized");
    const copy = structuredClone(records);
    copy.splice(index, 1);
    Object.assign(
      copy.find((e) => e.type === "terminal" && e.scope === "candidate"),
      {
        qualityPassed: true,
        contractSatisfied: true,
        normalizeEligible: true,
        findingCount: "0",
      },
    );
    Object.assign(copy.at(-1), { qualityPassed: true, findingCount: "0" });
    assert.throws(() => replay(request, copy));
    for (const field of [(e) => e.value, (e) => e.arguments.value.reference]) {
      const altered = structuredClone(records);
      field(altered[index]).referenceId =
        "12345678-0000-0000-0000-000000000000:value:1";
      assert.throws(() => replay(request, altered));
    }
  }
});

test("NFC findings have distinct candidate locations and capture-local values", (t) => {
  const root = temporaryDirectory(t, "candidate-values-");
  writeFileSync(join(root, "a.json"), '["e\u0301","o\u0308"]');
  const records = stream(root, ["format", "--write", "a.json"]);
  const request = {
    operation: "format",
    kind: "selected-files",
    files: ["a.json"],
    dryRun: false,
    selectionBasis: "named",
  };
  replay(request, records);
  const original = records.find(
    (e) => e.messageId === "unnormalized" && e.scope !== "candidate",
  );
  const candidates = (list) =>
    list.filter(
      (e) => e.messageId === "unnormalized" && e.scope === "candidate",
    );
  assert.equal(candidates(records).length, 2);
  for (const change of [
    ([first]) => {
      first.value = first.arguments.value.reference = original.value;
    },
    ([first, second]) => Object.assign(second, first),
    ([first, second]) => {
      second.value = second.arguments.value.reference = first.value;
    },
    ([first, second]) => {
      for (const key of ["line", "column", "endLine", "endColumn"])
        second[key] = first[key];
    },
    ([first, second]) => {
      Object.assign(second, {
        line: first.line,
        column: String(BigInt(first.column) + 1n),
        endLine: first.endLine,
        endColumn: first.endColumn,
      });
      assert.ok(validateJsonQualityEvent(second));
    },
  ]) {
    const copy = structuredClone(records);
    change(candidates(copy));
    assert.throws(() => replay(request, copy));
  }
});

test("eligible physical originals bound bulk preservation skips even with a policy file", (t) => {
  const root = temporaryRepository(t, "possible-preservation-");
  writeFileSync(join(root, ".json-quality.json"), "{}\n");
  writeFileSync(join(root, "a.json"), "1\n");
  writeFileSync(join(root, ".gitignore"), "a.json\n");
  const request = {
    operation: "normalize",
    kind: "repository",
    selectionBasis: "all",
    dryRun: false,
  };
  for (const status of [0, 1]) {
    if (status) writeFileSync(join(root, "bad.jsonl"), "{");
    const result = run(root, [
      "normalize",
      "--all",
      "--write",
      "--ndjson",
      "--request-id",
      "bind",
    ]);
    assert.equal(
      result.status,
      status,
      result.stderr + result.stdout.slice(-400),
    );
    const records = result.stdout.trim().split("\n").map(JSON.parse);
    assert.equal(
      replay(request, records, status).skippedPathCounts.ignored,
      "1",
    );
    for (const e of records)
      if (e.skippedPathCounts)
        Object.assign(e.skippedPathCounts, { ignored: "0", preserved: "1" });
    assert.throws(() => replay(request, records, status));
  }
});

test("formatting cannot skip a physical file for normalization preservation", (t) => {
  const root = temporaryRepository(t, "skip-preserved-");
  writeFileSync(join(root, "a.json"), "1\n");
  writeFileSync(join(root, ".gitignore"), "a.json\n");
  const request = {
    operation: "format",
    kind: "repository",
    selectionBasis: "all",
    dryRun: true,
  };
  for (const status of [0, 1]) {
    if (status) writeFileSync(join(root, "bad.jsonl"), "{");
    const result = run(root, [
      "format",
      "--all",
      "--dry-run",
      "--ndjson",
      "--request-id",
      "bind",
    ]);
    assert.equal(result.status, status, result.stderr + result.stdout);
    const records = result.stdout.trim().split("\n").map(JSON.parse);
    const end = replay(request, records, status);
    assert.equal(end.skippedPathCounts.ignored, "1");
    for (const event of records)
      if (event.skippedPathCounts)
        Object.assign(event.skippedPathCounts, {
          ignored: "0",
          preserved: "1",
        });
    assert.throws(() => replay(request, records, status));
  }
});

test("an unchanged candidate preserves the original assessment even when a remaining finding is allowed", (t) => {
  const root = temporaryRepository(t, "unchanged-assessment-");
  const path = join(root, "a.json");
  for (const all of [false, true]) {
    const request = {
      operation: "format",
      kind: all ? "repository" : "selected-files",
      files: all ? undefined : ["a.json"],
      dryRun: true,
      selectionBasis: all ? "all" : "named",
    };
    const preview = () =>
      stream(root, ["format", "--dry-run", all ? "--all" : "a.json"]);
    writeFileSync(path, '{\n  "label": "e\u0301"\n}\n');
    const unresolved = preview();
    assert.equal(replay(request, unresolved).findingCount, "1");
    writeFileSync(path, "1\n");
    const clean = preview();
    assert.equal(replay(request, clean).changedPathCount, "0");
    writeFileSync(path, "1");
    const before = preview();
    const source = clean.find((e) => e.type === "source");
    const where = clean.findIndex((e) => e.type === "terminal");
    Object.assign(clean[where], {
      formatEligible: false,
      findingCount: "1",
      contractSatisfied: false,
      qualityPassed: false,
    });
    clean.splice(where, 0, {
      ...before.find((e) => e.type === "finding"),
      source: source.source,
    });
    if (all)
      Object.assign(
        clean.find((e) => e.type === "execution-terminal"),
        { qualityPassed: false, contractSatisfied: false },
      );
    assert.throws(() => replay(request, clean));
  }
});

test("request ID capacity has the same typed result for raw, virtual, selected and repository checks", (t) => {
  const root = temporaryRepository(t, "request-id-quota-");
  writeFileSync(join(root, "a.json"), "1\n");
  for (const selector of [
    [],
    ["--stdin"],
    ["--stdin", "--stdin-filepath", "a.json"],
    ["a.json"],
  ]) {
    const result = run(
      root,
      [
        "check",
        "--ndjson",
        "--request-id",
        "long",
        "--max-request-id-code-points",
        "1",
        ...selector,
      ],
      "1\n",
    );
    assert.equal(result.status, 2);
    assert.equal(JSON.parse(result.stdout).code, "request-id-capacity");
  }
});

test("evidence reserves the named map before examining target entries", () => {
  let reads = 0;
  const files = ["one.json", "two.json"];
  Object.defineProperty(files, 0, {
    get() {
      reads++;
      return "one.json";
    },
  });
  const receiver = commandEvidence({
    operation: "format",
    requestId: "bind",
    kind: "repository",
    policy: "repository",
    files,
    dryRun: true,
    selectionBasis: "named",
    transformControls: { maximumWritePaths: 1 },
  });
  assert.equal(reads, 0);
  assert.throws(() => receiver.reservationGrowth({ type: "execution" }), {
    code: "rewrite-capacity",
  });
  assert.equal(reads, 0);
});

test("selection openings bind repository presence to the actual configuration evidence", (t) => {
  const root = temporaryDirectory(t, "selection-provenance-");
  writeFileSync(join(root, "a.json"), "1\n");
  for (const present of [false, true]) {
    if (present) writeFileSync(join(root, ".json-quality.json"), "{}\n");
    const records = stream(root, ["format", "--dry-run", "a.json"]);
    const request = {
      operation: "format",
      kind: "selected-files",
      files: ["a.json"],
      selectionBasis: "named",
      dryRun: true,
    };
    replay(request, records);
    for (const origin of [
      {
        kind: "git-absence",
        path: ".json-quality.json",
        commitId: "0".repeat(40),
      },
      {
        kind: present ? "repository-absence" : "repository-file",
        path: ".json-quality.json",
      },
    ]) {
      const copy = structuredClone(records);
      copy[0].configurationOrigin = origin;
      assert.equal(validateJsonQualityEvent(copy[0]), false);
      assert.throws(() => replay(request, copy));
    }
    for (const field of [
      "configurationByteLength",
      "configurationBytesSha256",
    ]) {
      const opening = structuredClone(records[0]);
      if (present) delete opening[field];
      else
        opening[field] =
          field === "configurationByteLength" ? "1" : "2".repeat(64);
      assert.equal(validateJsonQualityEvent(opening), false);
    }
  }
});

test("a repository check cannot replace a checked physical path with a duplicate", (t) => {
  const root = temporaryRepository(t, "physical-order-");
  writeFileSync(join(root, "a.json"), "1\n");
  writeFileSync(join(root, "b.json"), "2\n");
  const records = stream(root, ["check"]);
  const request = { operation: "check", kind: "repository" };
  replay(request, records);
  const unmarked = structuredClone(records);
  for (const event of unmarked)
    if (event.path === "b.json") {
      event.path = "a.json";
      delete event.inputKind;
    }
  assert.throws(() => replay(request, unmarked));
  for (const name of ["a.json", "0.json"]) {
    const changed = structuredClone(records);
    for (const event of changed) if (event.path === "b.json") event.path = name;
    assert.throws(() => replay(request, changed));
  }
});

test("policy absence cannot grant an expected negative or reattribute a diagnostic", (t) => {
  const root = temporaryDirectory(t, "absent-expected-");
  writeFileSync(join(root, "a.json"), "{");
  for (const virtual of [false, true]) {
    const options = virtual
      ? ["--stdin", "--stdin-filepath", "a.json"]
      : ["a.json"];
    const result = run(
      root,
      ["check", "--ndjson", "--request-id", "bind", ...options],
      "{",
    );
    const list = result.stdout.trim().split("\n").map(JSON.parse);
    const request = {
      operation: "check",
      kind: virtual ? "stdin" : "selected-files",
      ...(virtual ? { stdinPath: "a.json" } : { files: ["a.json"] }),
    };
    assert.equal(list[0].configurationOrigin.kind, "repository-absence");
    replay(request, list, 1);
    for (const changes of [
      { scope: "candidate" },
      { sha256: "a".repeat(64) },
      { byteLength: "9" },
    ]) {
      const copy = structuredClone(list);
      const finding = copy.find((e) => e.type === "finding");
      if (changes.scope) finding.scope = changes.scope;
      else Object.assign(finding.source, changes);
      assert.throws(() => replay(request, copy, 1));
    }
    const terminal = list.find((e) => e.type === "terminal");
    Object.assign(terminal, { expectedMatched: true, contractSatisfied: true });
    list.at(-1).contractSatisfied = true;
    assert.throws(() => replay(request, list, 0));
  }
});

test("bulk refusal distinguishes skipped streams from unsafe originals and respects the remaining suffix", (t) => {
  const root = temporaryRepository(t, "bulk-refusal-suffix-");
  writeFileSync(join(root, "a.json"), "1\n");
  writeFileSync(join(root, "b.json"), "2\n");
  writeFileSync(join(root, "bad.jsonl"), "{");
  const result = run(root, [
    "format",
    "--all",
    "--dry-run",
    "--request-id",
    "bind",
    "--ndjson",
  ]);
  const records = result.stdout.trim().split("\n").map(JSON.parse);
  const request = {
    operation: "format",
    kind: "repository",
    dryRun: true,
    selectionBasis: "all",
    hasLogicalProviders: false,
  };
  assert.equal(
    replay(request, records, 1).code,
    "rewrite-peer-preflight-failed",
  );
  const originals = records.slice(
    0,
    records.findIndex((event) => event.scope === "candidate"),
  );
  const unsafe = { ...records.at(-1), code: "rewrite-unsafe-source" };
  assert.throws(() => replay(request, [...originals, unsafe], 1));
  const rejected = {
    ...records.at(-1),
    code: "rewrite-candidate-not-accepted",
  };
  const last = records.filter(
    (event) => event.scope === "candidate" && event.path === "b.json",
  );
  assert.equal(last.at(-1).type, "terminal");
  last.at(-1).formatEligible = false;
  assert.throws(() => replay(request, [...originals, ...last, rejected], 1));
});

test("the invocation root, policy identity and declared physical bytes must agree", (t) => {
  const root = temporaryRepository(t, "command-roots-");
  const path = ".json-quality.json";
  writeFileSync(join(root, path), "{}\n");
  for (const [kind, args] of [
    ["selected-files", [path]],
    ["repository", ["--all"]],
    ["stdin", ["--stdin", "--stdin-filepath", path]],
  ]) {
    const records = stream(
      root,
      ["check", ...args],
      kind === "stdin" ? "1\n" : "",
    );
    const request = {
      root,
      operation: "check",
      kind,
      ...(kind === "stdin"
        ? { stdinPath: path }
        : kind === "selected-files"
          ? { files: [path] }
          : {}),
    };
    replay(request, records);
    for (const index of [0, records.length - 1]) {
      const copy = structuredClone(records);
      copy[index].root = join(root, "different");
      assert.throws(() => replay(request, copy));
    }
    if (kind === "stdin") continue;
    for (const field of [
      "configurationBytesSha256",
      "configurationByteLength",
      "policyInputsSha256",
    ]) {
      const copy = structuredClone(records);
      copy[0][field] =
        field === "configurationByteLength" ? "0" : "0".repeat(64);
      assert.throws(() => replay(request, copy));
      if (field !== "policyInputsSha256") {
        copy[0].policyInputsSha256 = policyInputsDigest(
          cohort.cohortVersion,
          copy[0],
        );
        assert.throws(() => replay(request, copy));
      }
    }
    const absent = structuredClone(records);
    absent[0].configurationOrigin.kind = "repository-absence";
    delete absent[0].configurationBytesSha256;
    delete absent[0].configurationByteLength;
    absent[0].policyInputsSha256 = policyInputsDigest(
      cohort.cohortVersion,
      absent[0],
    );
    assert.throws(() => replay(request, absent));
  }
});

test("candidate eligibility must match the delivered diagnostic classes", (t) => {
  const root = temporaryDirectory(t, "command-candidate-findings-");
  writeFileSync(join(root, "a.json"), '{"a":"e\u0301"}');
  for (const operation of ["format", "normalize"]) {
    const records = stream(root, [operation, "--dry-run", "a.json"]);
    const request = {
      operation,
      kind: "selected-files",
      files: ["a.json"],
      dryRun: true,
      selectionBasis: "named",
    };
    replay(request, records);
    const finding = records.find(
      (e) => e.type === "finding" && e.scope === "candidate",
    );
    const other = records.find(
      (e) =>
        e.type === "finding" &&
        e.scope !== "candidate" &&
        e.phase !== finding.phase,
    );
    assert.ok(other);
    const swapped = { ...other, source: finding.source, scope: finding.scope };
    assert.ok(validateJsonQualityEvent(swapped));
    assert.throws(() =>
      replay(
        request,
        records.map((e) => (e === finding ? swapped : e)),
      ),
    );
  }
});

test("bulk evidence binds physical identities, candidate eligibility and skipped counts", async (t) => {
  const { commandEvidence } = await import("../src/command-result.js");
  const root = temporaryRepository(t, "bulk-stream-");
  writeFileSync(join(root, "a.json"), "1\n");
  writeFileSync(join(root, "package-lock.json"), "{}\n");
  const result = run(root, [
    "format",
    "--dry-run",
    "--all",
    "--ndjson",
    "--request-id",
    "bulk",
  ]);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const records = result.stdout.trim().split("\n").map(JSON.parse);
  const settle = (list) => {
    const observer = commandEvidence({
      requestId: "bulk",
      hasLogicalProviders: false,
      operation: "format",
      kind: "repository",
      policy: "repository",
      selectionBasis: "all",
      dryRun: true,
    });
    for (const event of list) observer.accept(event);
    return observer.finish({ status: 0, complete: true });
  };
  assert.equal(settle(records).selectedPathCount, "1");
  for (const name of ["a.json", "0.json"]) {
    const copy = structuredClone(records);
    for (const entry of copy)
      if (entry.path === "package-lock.json") entry.path = name;
    const hash = createHash("sha256");
    for (const entry of copy)
      if (entry.type === "source" && entry.inputKind === "physical")
        hash.update(
          [entry.path, entry.source.sha256, entry.source.byteLength, ""].join(
            "\0",
          ),
        );
    copy.find((e) => e.type === "write-preflight").checkedPhysicalSha256 =
      hash.digest("hex");
    assert.throws(() => settle(copy));
  }
  for (const mutate of [
    (list) => {
      const candidate = list.find(
        (e) => e.type === "source" && e.scope === "candidate",
      );
      for (const item of list)
        if (item.scope === "candidate" || item.type === "format-preview-change")
          item.path = "renamed.json";
      list.find((e) => e.type === "write-preflight").selectedPhysicalSha256 =
        createHash("sha256")
          .update(
            [
              "renamed.json",
              candidate.sourceSha256,
              candidate.sourceByteLength,
              "",
            ].join("\0"),
          )
          .digest("hex");
    },
    (list) => {
      for (const item of list)
        if (item.scope === "candidate" || item.type === "format-preview-change")
          item.path = "renamed.json";
    },
    (list) => {
      for (const item of list)
        if (item.skippedPathCounts) item.skippedPathCounts.protected = "7";
    },
    (list) => {
      for (const item of list)
        if (item.scope === "candidate" && item.type === "terminal") {
          item.parserComplete = false;
          item.formatEligible = false;
        }
    },
    (list) => {
      for (const item of list)
        if (
          item.type === "source" &&
          item.scope !== "candidate" &&
          item.path === "a.json"
        )
          item.path = "unseen.json";
    },
  ]) {
    const copy = structuredClone(records);
    mutate(copy);
    assert.throws(() => settle(copy));
  }
});
