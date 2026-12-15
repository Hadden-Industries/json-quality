// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { commandEvidence } from "../src/command-result.js";
import { validateJsonQualityEvent } from "../src/events.js";
import { temporaryDirectory } from "./temporary-directory.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

function receipt(
  t,
  path,
  input,
  { raw = false, contract = {}, status = 1 } = {},
) {
  const root = temporaryDirectory(t, "cli-source-framing-");
  const request = {
    operation: "check",
    requestId: "framing",
    ...(raw
      ? {
          kind: "stdin",
          policy: "explicit-contract",
          stdinPath: path,
          stdinFormat: path.endsWith(".jsonl") ? "jsonl" : "json",
          stdinExpected: contract.expected,
          stdinPresentation: contract.formatContract,
          stdinNormalization: contract.normalization,
          stdinIdentity: () => ({
            sha256: createHash("sha256").update(input).digest("hex"),
            byteLength: String(Buffer.byteLength(input)),
          }),
        }
      : { kind: "selected-files", policy: "repository", files: [path] }),
  };
  if (!raw) writeFileSync(join(root, path), input);
  const args = raw
    ? [
        "--stdin",
        "--raw",
        "--stdin-filepath",
        path,
        "--contract",
        JSON.stringify(contract),
      ]
    : ["--", path];
  const child = spawnSync(
    process.execPath,
    [cli, "check", "--ndjson", "--request-id", request.requestId, ...args],
    {
      cwd: root,
      encoding: "utf8",
      input: raw ? input : undefined,
      timeout: 30000,
      windowsHide: true,
    },
  );
  assert.ifError(child.error);
  assert.equal(child.status, status, child.stdout + child.stderr);
  const events = child.stdout.trim().split("\n").map(JSON.parse);
  const replay = (records = events, exit = status) => {
    const reader = commandEvidence(request);
    for (const event of records) {
      assert.ok(validateJsonQualityEvent(event));
      reader.accept(event);
    }
    return reader.finish({ status: exit, complete: true });
  };
  replay();
  return { events, replay };
}

test("whole-document byte refusal excludes body findings but permits a closing expectation", (t) => {
  const path = "a.json";
  const original = receipt(t, path, "{");
  const syntax = original.events.find((event) => event.phase === "syntax");
  const expected = {
    sha256: createHash("sha256").update("1\n").digest("hex"),
    byteLength: "2",
    diagnostics: [],
  };
  const aggregate = receipt(t, path, "\ufeff1\n", {
    raw: true,
    contract: { allowSourceRewrites: false, expected },
  });
  assert.deepEqual(
    aggregate.events
      .filter((event) => event.type === "finding")
      .map((event) => event.phase),
    ["bytes", "expectation"],
  );

  for (const input of ["\ufeff1\n", Buffer.from([255])]) {
    const { events, replay } = receipt(t, path, input);
    const byteIndex = events.findIndex((event) => event.phase === "bytes");
    for (const after of [false, true]) {
      const changed = structuredClone(events);
      changed.splice(byteIndex + Number(after), 0, {
        ...syntax,
        source: changed[byteIndex].source,
      });
      changed.find((event) => event.type === "terminal").findingCount = "2";
      assert.throws(() => replay(changed), /evidence/iu);
    }
  }
});

test("byte, blank and syntax rejection contradict successful parser completion", (t) => {
  for (const [path, input, phase] of [
    ["a.jsonl", "1\n\ufeff2\n", "bytes"],
    ["a.jsonl", "1\n\n", "framing"],
    ["a.jsonl", "1\n{\n", "syntax"],
    ["a.json", "{", "syntax"],
  ]) {
    const { events, replay } = receipt(t, path, input);
    assert.ok(events.some((event) => event.phase === phase));
    const terminal = events.find((event) => event.type === "terminal");
    assert.equal(terminal.parserComplete, false);
    Object.assign(terminal, {
      parserComplete: true,
      semanticRulesApplicable: true,
      presentationChecked: true,
    });
    assert.throws(() => replay(), /evidence/iu);
  }
});

test("partly parsed JSON Lines still need bytes for nonblank records and delimiters", (t) => {
  for (const [input, count, forged] of [
    ["1\n{\n", "2", "4"],
    ["1\n\n", "2", "3"],
    ["1\n\n1", "3", "4"],
    ["\n\n", "2", undefined],
    ["1\n\ufeff2\n", "2", "4"],
  ]) {
    const { events, replay } = receipt(t, "a.jsonl", input);
    const terminal = events.find((event) => event.type === "terminal");
    assert.equal(terminal.recordCount, count);
    if (forged) {
      terminal.recordCount = forged;
      assert.throws(() => replay(), /evidence/iu);
    }
  }
});

test("JSON Lines token coordinates can advance over CR but cannot precede their record", (t) => {
  for (const input of ["1\n{\n", "1\n\r{\n"]) {
    const { events, replay } = receipt(t, "a.jsonl", input);
    const finding = events.find((event) => event.phase === "syntax");
    assert.equal(finding.record, "2");
    assert.equal(finding.line, input.includes("\r") ? "3" : "2");
    Object.assign(finding, { line: "1", endLine: "1" });
    assert.throws(() => replay(), /evidence/iu);
  }
});

test("an ordinary JSON document with an exact empty input identity cannot parse", (t) => {
  const empty = receipt(t, "a.json", "", { raw: true });
  assert.ok(empty.events.some((event) => event.phase === "syntax"));
  const good = receipt(t, "a.json", "1\n", { raw: true, status: 0 });
  const source = empty.events.find((event) => event.type === "source");
  const terminal = structuredClone(
    good.events.find((event) => event.type === "terminal"),
  );
  terminal.source = source.source;
  terminal.sourceSha256 = source.source.sha256;
  assert.throws(() => empty.replay([source, terminal], 0), /evidence/iu);
});

test("byte, framing, syntax, presentation and expectation findings cannot claim tokens", (t) => {
  const bom = "\ufeff1\n";
  const expected = {
    sha256: createHash("sha256").update(bom).digest("hex"),
    byteLength: String(Buffer.byteLength(bom)),
    diagnostics: [
      {
        severity: "error",
        phase: "bytes",
        ruleId: null,
        messageId: "invalid-utf8-or-bom",
        line: "1",
        column: "1",
        endLine: "1",
        endColumn: "1",
      },
    ],
  };
  const contract = { allowSourceRewrites: false, expected };
  for (const [path, input, phase, options] of [
    ["a.json", bom, "bytes", { raw: true, contract, status: 0 }],
    ["a.jsonl", "1\n\ufeff2\n", "bytes"],
    ["a.jsonl", "1\n\n", "framing"],
    ["a.jsonl", "", "framing"],
    ["a.json", "{", "syntax"],
    ["a.json", "1", "presentation"],
    ["a.json", "2\n", "expectation", { raw: true, contract }],
  ]) {
    const { events, replay } = receipt(t, path, input, options);
    const index = events.findIndex((event) => event.phase === phase);
    assert.ok(index >= 0, phase);
    const value = {
      kind: "value",
      referenceId: events[index].source.referenceId.replace(
        /:source:\d+$/u,
        ":value:1",
      ),
    };
    for (const fields of [{ value }, { arguments: { priorValue: value } }]) {
      const copy = structuredClone(events);
      Object.assign(copy[index], fields);
      assert.throws(() => replay(copy), /evidence/iu);
    }
  }
});

test("both NFC collision representations keep prior coordinates inside the record", (t) => {
  for (const [normalization, phase] of [
    ["preserve", "risk"],
    ["NFC", "finding"],
  ]) {
    for (const carriage of ["", "\r"]) {
      const input = "1\n{" + carriage + '"é":1,"e\u0301":2}\n';
      const { events, replay } = receipt(t, "a.jsonl", input, {
        raw: true,
        contract: { normalization },
        status: normalization === "preserve" && !carriage ? 0 : 1,
      });
      const collision = events.find((event) =>
        phase === "risk"
          ? event.type === "nfc-key-collision-risk"
          : event.messageId === "collision",
      );
      assert.equal(collision.record, "2");
      const previous = collision.arguments ?? collision;
      const line = carriage ? "3" : "2";
      assert.equal(previous.priorLine, line);
      assert.equal(previous.priorEndLine, line);
      for (const key of ["priorLine", "priorEndLine"]) {
        previous[key] = "1";
        assert.throws(() => replay(), /evidence/iu);
        previous[key] = line;
      }
    }
  }
});
