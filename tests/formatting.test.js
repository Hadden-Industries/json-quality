// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { tokenize } from "@humanwhocodes/momoa";
import { execFileSync } from "node:child_process";
import { channel } from "node:diagnostics_channel";
import { format as referenceFormat } from "prettier";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { temporaryRepository } from "./temporary-repository.js";
import {
  formatJsonSource,
  formatJsonValue,
  jsonFormatOptions,
} from "../src/index.js";
import { createExecutionDeadline } from "../src/execution-deadline.js";
import {
  matchesLayout,
  measureLayout,
  renderLayout,
} from "../src/json-layout.js";
import { checkFixture } from "./source-fixture.js";

test("a changed document formats in process under an external tool deadline", async () => {
  const children = [];
  const observed = channel("child_process.spawn");
  const record = ({ process }) => children.push(process.spawnfile);
  observed.subscribe(record);
  try {
    assert.equal(
      await formatJsonSource("[true]", {
        capacityLimits: { maxToolTimeMs: 1 },
      }),
      "[\n  true\n]\n",
    );
    assert.deepEqual(children, []);
  } finally {
    observed.unsubscribe(record);
  }
});

test("the public options describe the fixed JSON layout", async () => {
  assert.deepEqual(await jsonFormatOptions(), {
    tabWidth: 2,
    useTabs: false,
    endOfLine: "lf",
    trailingComma: "none",
  });
});

test("the writer preserves raw tokens and matches the development reference", async () => {
  const values = [
    "[]",
    "{}",
    "-0",
    "1.00e+2",
    "1.20E-07",
    "false",
    "null",
    '"\\u0061\\/a"',
    '"\\u000A"',
    '"\\ud83d\\udc08"',
    '"東京🐈"',
    String.raw`"\\\" ,:{}[]"`,
    '"e\\u0301"',
    '"\u2028"',
    '"\uFEFF"',
  ];
  for (const [i, value] of values.entries()) {
    const text = `\r\n{"z": ${value}, "1": [ \t{}, [],${values[(i + 3) % values.length]} ], "0": true}\t`;
    const expected = await referenceFormat(text, {
      parser: "json-stringify",
      tabWidth: 2,
      endOfLine: "lf",
    });
    const result = await formatJsonSource(text);
    assert.equal(result, expected);
    assert.equal(await formatJsonSource(result), result);
    const tokens = (input) =>
      tokenize(input).map(({ loc }) =>
        input.slice(loc.start.offset, loc.end.offset),
      );
    assert.deepEqual(tokens(result), tokens(text));
  }
});

test("output limits count UTF-8 bytes including layout and the final LF", async () => {
  const input = '["😀"]';
  const expected = '[\n  "😀"\n]\n';
  const limit = Buffer.byteLength(expected);
  assert.equal(
    await formatJsonSource(input, {
      transformControls: { maximumOutputBytes: limit },
    }),
    expected,
  );
  await assert.rejects(
    formatJsonSource(input, {
      transformControls: { maximumOutputBytes: limit - 1 },
    }),
    /transform-output-capacity/,
  );
});

test("long escape runs and whitespace preserve string state across scheduling boundaries", async () => {
  const token = '"' + "\\\\".repeat(65535) + '\\" }, [ : 😀"';
  const input = " ".repeat(65536) + "[" + token + ",{}]";
  const formatted = "[\n  " + token + ",\n  {}\n]\n";
  assert.equal(await formatJsonSource(input), formatted);
  assert.equal(await formatJsonSource(formatted), formatted);
});

test("long strings preserve split UTF-8, escaped quotes and exact output limits", async () => {
  const token =
    '"' +
    "a".repeat(65533) +
    "😀" +
    "b".repeat(65529) +
    '\\" ] , : ' +
    "終".repeat(256) +
    '"';
  const input = "[" + token + ",true]\n",
    expected = "[\n  " + token + ",\n  true\n]\n",
    maximumOutputBytes = Buffer.byteLength(expected);
  assert.equal(
    await formatJsonSource(input, {
      transformControls: { maximumOutputBytes },
    }),
    expected,
  );
  assert.equal(await formatJsonSource(expected), expected);
  await assert.rejects(
    formatJsonSource(input, {
      transformControls: { maximumOutputBytes: 65537 },
    }),
    /transform-output-capacity/u,
  );
});

test("layout matching distinguishes equal-sized whitespace and preserves string bytes", async (t) => {
  const deadline = createExecutionDeadline(null);
  t.after(() => deadline.dispose());
  const text = '{\n  "a": [\n    "😀 \\" ,:{}[]",\n    {}\n  ]\n}\n';
  assert.equal(await matchesLayout(Buffer.from(text), deadline), true);
  const literal = text.replace("{}", "{ }");
  assert.equal(await matchesLayout(Buffer.from(literal), deadline), true);
  assert.equal(await formatJsonSource(literal), literal);
  for (const changed of [
    " " + text,
    text.replace("\n  ", "   "),
    text.replace("\n  ", "\n \t"),
    text.replace(": ", ":\n"),
    text.replace(": ", ":  "),
    text.replace("{}\n", "{ }\n"),
    text.replace("\n}", " }"),
    text.replace("{\n", "{\r\n"),
    text.replaceAll("\n", "\r\n"),
    text.slice(0, -1),
    text + "\n",
  ]) {
    assert.equal(await matchesLayout(Buffer.from(changed), deadline), false);
    assert.equal(await formatJsonSource(changed), text);
  }
});

test("indentation expansion is rejected while measuring and both passes can be interrupted", async (t) => {
  const deadline = createExecutionDeadline(null);
  t.after(() => deadline.dispose());
  const nested = Buffer.from("[".repeat(8000) + "0" + "]".repeat(8000));
  await assert.rejects(
    measureLayout(nested, nested.length, 65536, deadline),
    /transform-output-capacity/u,
  );
  const bytes = Buffer.from(" ".repeat(131072) + "true");
  for (const phase of ["match", "measure", "render"]) {
    const controller = new AbortController();
    const active = createExecutionDeadline(null, [controller.signal]);
    t.after(() => active.dispose());
    const input = Buffer.from("[".repeat(320) + "0" + "]".repeat(320));
    const length = await measureLayout(input, input.length, null, deadline);
    const pending =
      phase === "match"
        ? matchesLayout(Buffer.from('"' + "x".repeat(131072) + '"\n'), active)
        : phase === "measure"
          ? measureLayout(bytes, bytes.length, null, active)
          : renderLayout(input, length, active);
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
  }
  let now = 0;
  const timed = createExecutionDeadline(10000, [], { now: () => now });
  t.after(() => timed.dispose());
  const pending = measureLayout(bytes, bytes.length, null, timed);
  now = 10001;
  await assert.rejects(pending, { name: "TimeoutError" });
});

test("API formatting and native preservation checking ignore consumer formatter settings", async (t) => {
  const root = temporaryRepository(t, "json-quality-formatter-config-");
  writeFileSync(
    join(root, ".prettierrc.json"),
    '{"parser":"babel","useTabs":true,"tabWidth":8,"endOfLine":"crlf"}',
  );
  writeFileSync(
    join(root, ".editorconfig"),
    "root = true\n[*]\nindent_style = tab\n",
  );
  const output = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `const {formatJsonSource} = await import(process.argv[1]); process.stdout.write(await formatJsonSource('{"outer":{"n":1.00e+2}}'));`,
      new URL("../src/index.js", import.meta.url).href,
    ],
    { cwd: root, encoding: "utf8", windowsHide: true },
  );
  assert.equal(output, '{\n  "outer": {\n    "n": 1.00e+2\n  }\n}\n');
  const options = await jsonFormatOptions();
  options.tabWidth = 9;
  assert.equal((await jsonFormatOptions()).tabWidth, 2);
});

test("public printer preserves token spelling, order and unnormalized source values", async () => {
  const source = '{"z":1.00e+2,"x":"e\\u0301","a":[2,1]}';
  const defaultPrinted = await formatJsonSource(source);
  const preservation = {
    contract: {
      normalization: "preserve",
      allowSourceRewrites: false,
      owner: "Fixture owner",
      reason: "Keep the independent decomposed literal.",
    },
  };
  const printed = await formatJsonSource(source, preservation);
  assert.equal(defaultPrinted, printed);
  const tokens = (text) =>
    tokenize(text).map((token) =>
      text.slice(token.loc.start.offset, token.loc.end.offset),
    );
  assert.deepEqual(tokens(printed), tokens(source));
  assert.equal(await formatJsonSource(printed, preservation), printed);
  assert.ok(
    (await checkFixture(Buffer.from(printed))).findings.some(
      (f) =>
        f.ruleId === "json-quality/nfc-strings" &&
        f.messageId === "unnormalized",
    ),
  );
});

test("public value printer rejects lossy values without invoking their accessors", async () => {
  let calls = 0;
  const getter = Object.defineProperty({}, "x", {
    enumerable: true,
    get() {
      calls++;
      return 1;
    },
  });
  const custom = {
    toJSON() {
      calls++;
      return {};
    },
  };
  const sparse = Array(2);
  const cyclic = {};
  cyclic.self = cyclic;
  const extended = [1];
  extended.extra = 2;
  const symbolic = { [Symbol("hidden")]: 1 };
  const hidden = Object.defineProperty({}, "x", { value: 1 });
  class CustomArray extends Array {
    toJSON() {
      calls++;
      return { replaced: true };
    }
  }
  for (const value of [
    undefined,
    NaN,
    Infinity,
    1n,
    new Date(),
    getter,
    custom,
    sparse,
    cyclic,
    extended,
    symbolic,
    hidden,
    [undefined],
    new CustomArray(1, 2),
    -0,
    { negativeZero: -0 },
  ])
    await assert.rejects(formatJsonValue(value), TypeError);
  assert.equal(calls, 0);
  assert.equal(
    await formatJsonValue({ z: 1, a: ["é", null] }),
    '{\n  "z": 1,\n  "a": [\n    "é",\n    null\n  ]\n}\n',
  );
});

test("pure formatting retains strict syntax and resource admission", async () => {
  for (const source of [
    '{"x":1,}',
    "//comment\n{}",
    "{} {}",
    "\uFEFF{}",
    "{x:1}",
  ])
    await assert.rejects(formatJsonSource(source));
  await assert.rejects(
    formatJsonSource("{}", { capacityLimits: { maxSourceBytes: 1 } }),
  );
  await assert.rejects(formatJsonSource("{}", { parser: "json5" }));
  assert.equal(await formatJsonSource("{}", { capacityLimits: false }), "{}\n");
});
