// SPDX-License-Identifier: AGPL-3.0-only
// Acceptance vectors retained from UO 015a356e1fac8bcea3fcfb213954a191ab6f6851.
import test from "node:test";
import assert from "node:assert/strict";
import { ESLint, Linter } from "eslint";
import rule from "../src/eslint/noJsonStringifyIdentity.js";
const ruleId = "json-quality/no-json-stringify-identity";
const config = {
  languageOptions: {
    globals: {
      require: "readonly",
      Buffer: "readonly",
      expect: "readonly",
      console: "readonly",
    },
  },
  plugins: {
    "json-quality": {
      rules: {
        "no-json-stringify-identity": rule,
      },
    },
  },
  rules: {
    [ruleId]: "error",
  },
};
const lint = (code, options) =>
  new Linter().verify(
    code,
    options === undefined
      ? config
      : { ...config, rules: { [ruleId]: ["error", options] } },
  );
const contract = (kind = "bytes") =>
  `// json-identity-contract: ${kind}; owner: Test oracle; reason: Exact representation is the asserted contract.\n`;
for (const [index, vector] of [
  `${contract()}const wire =\nJSON.stringify(value); wire === expected;`,
  "console.log(JSON.stringify(value));",
  "writeFile(path, JSON.stringify(value));",
  "const body = JSON.stringify(value); fetch(url, { body });",
  "JSON.stringify(value, null, 2);",
  "const JSON = { stringify: x => x }; JSON.stringify(a) === b;",
  "function compare(JSON) { return JSON.stringify(a) === b; }",
  "function stringify(x) { return x; } stringify(a) === b;",
  "const Object = { is: () => true }; Object.is(JSON.stringify(a), b);",
  "function expect(x) { return { toBe() {} }; } expect(JSON.stringify(a)).toBe(b);",
  "expect(JSON.stringify(value)).not.toContain('secret');",
  "expect(JSON.stringify(value)).toMatch(/safe/u);",
  "const values = new Map(); values.set('body', JSON.stringify(value));",
  "new Map([['body', JSON.stringify(value)]]);",
  "const a = b; const b = a; a === c;",
  "function first() { const wire = JSON.stringify(a); return wire; } function second() { const wire = 'plain'; return wire === b; }",
  `${contract()}const wire = JSON.stringify(value); wire === expected;`,
  `${contract("digest")}const wire = JSON.stringify(value); const hash = require('node:crypto').createHash('sha256'); hash.update(wire);`,
  `${contract("ordered-tuple")}const wire = JSON.stringify([value.name, value.version]); new Set([wire]);`,
].entries()) {
  test(
    "permits ordinary serialization, shadowing or a local contract: %s" +
      " [" +
      (index + "]"),
    () =>
      ((code) => {
        assert.deepEqual(lint(code), []);
      })(...(Array.isArray(vector) ? vector : [vector])),
  );
}
for (const [index, vector] of [
  "JSON.stringify(a) === b;",
  "a !== JSON.stringify(b);",
  "JSON.stringify(a) == b;",
  "JSON.stringify(a) != b;",
  "JSON['stringify'](a) === b;",
  "JSON?.stringify(a) === b;",
  "const encoded = JSON.stringify(a); encoded === b;",
  "const encoded = JSON.stringify(a); const alias = encoded; alias === b;",
  "let encoded; encoded = JSON.stringify(a); encoded === b;",
  "const stringify = JSON.stringify; stringify(a) === b;",
  "const json = JSON; json.stringify(a) === b;",
  "const { stringify: encode } = JSON; encode(a) === b;",
  "const [encode] = [JSON.stringify]; encode(a) === b;",
  "const { wire } = { wire: JSON.stringify(a) }; wire === b;",
  "const [wire] = [JSON.stringify(a)]; wire === b;",
  "JSON.stringify.call(JSON, a) === b;",
  "JSON.stringify.apply(JSON, [a]) === b;",
  "Object.is(JSON.stringify(a), b);",
  "const same = Object.is; same(JSON.stringify(a), b);",
  "import assert from 'node:assert/strict'; assert.equal(JSON.stringify(a), b);",
  "import { deepStrictEqual as same } from 'node:assert'; same(JSON.stringify(a), b);",
  "const assert = require('node:assert'); assert.notStrictEqual(a, JSON.stringify(b));",
  "const { strictEqual: same } = require('assert'); same(JSON.stringify(a), b);",
  "expect(JSON.stringify(a)).toBe(b);",
  "expect(a).not.toStrictEqual(JSON.stringify(b));",
  "const check = expect; check(JSON.stringify(a)).resolves.toEqual(b);",
  "import { expect as check } from '@jest/globals'; check(JSON.stringify(a)).not.toBe(b);",
  "const values = new Set(); values.add(JSON.stringify(a));",
  "const values = new Set(); const alias = values; alias.has(JSON.stringify(a));",
  "const values = new Set(); values.delete(JSON.stringify(a));",
  "new Set([JSON.stringify(a)]);",
  "const list = [JSON.stringify(a)]; const alias = list; new Set(alias);",
  "new Set(values.map(value => JSON.stringify(value)));",
  "new Map([[JSON.stringify(a), b]]);",
  "new Map(values.map(value => [JSON.stringify(value), value]));",
  "const values = new Map(); values.set(JSON.stringify(a), b);",
  "const values = new Map(); values.get(JSON.stringify(a));",
  "const values = []; values.includes(JSON.stringify(a));",
  "const values = []; values.indexOf(JSON.stringify(a));",
  "const values = []; values.lastIndexOf(JSON.stringify(a));",
  "const values = { [JSON.stringify(a)]: b };",
  "values[JSON.stringify(a)] = b;",
  "String(JSON.stringify(a)) === b;",
  "Buffer.from(JSON.stringify(a)).toString('utf8') === b;",
  "JSON.stringify(a).trim().normalize('NFC') === b;",
  "(JSON.stringify(a) + '\\n') === b;",
  "`${JSON.stringify(a)}\\n` === b;",
  "(condition ? JSON.stringify(a) : 'plain') === b;",
  "(JSON.stringify(a) || 'plain') === b;",
  "(0, JSON.stringify(a)) === b;",
  "(await JSON.stringify(a)) === b;",
  "import { createHash } from 'node:crypto'; createHash('sha256').update(JSON.stringify(a)).digest('hex');",
  "import * as crypto from 'node:crypto'; crypto.createHmac('sha256', 'key').update(JSON.stringify(a));",
].entries()) {
  test(
    "rejects identity through native scopes: %s" + " [" + (index + "]"),
    () =>
      ((code) => {
        const messages = lint(code);
        assert.equal(messages.length, 1);
        assert.partialDeepStrictEqual(messages[0], {
          ruleId,
          messageId: "identity",
          severity: 2,
        });
        assert.equal(messages[0].fix, undefined);
        assert.equal(messages[0].suggestions, undefined);
      })(...(Array.isArray(vector) ? vector : [vector])),
  );
}
for (const [index, vector] of [
  [
    "// json-identity-contract: unknown; owner: Team; reason: Contract.\nJSON.stringify(a) === b;",
    ["identity", "contract"],
  ],
  [
    "// json-identity-contract: bytes; owner: ; reason: Contract.\nJSON.stringify(a) === b;",
    ["identity", "contract"],
  ],
  [
    "// json-identity-contract: bytes; owner: Team; reason: \nJSON.stringify(a) === b;",
    ["identity", "contract"],
  ],
  [
    "/* json-identity-contract: bytes; owner: Team; reason: Contract. */\nJSON.stringify(a) === b;",
    ["identity", "contract"],
  ],
  [`${contract()}\nJSON.stringify(a) === b;`, ["identity", "unused"]],
  [`${contract()}console.log(JSON.stringify(a));`, ["unused"]],
  [`${contract()}JSON.stringify(a) === JSON.stringify(b);`, ["identity"]],
  [`doWork(); ${contract()}JSON.stringify(a) === b;`, ["identity", "unused"]],
].entries()) {
  test(
    "rejects malformed, stale, broad or ambiguous exceptions" +
      " [" +
      (index + "]"),
    () =>
      ((code, expected) => {
        assert.deepEqual(
          lint(code)
            .map(({ messageId }) => messageId)
            .sort(),
          expected.sort(),
        );
      })(...(Array.isArray(vector) ? vector : [vector])),
  );
}
for (const [index, vector] of [
  "globalThis.JSON.stringify(a) === b;",
  "const encode = JSON.stringify.bind(JSON); encode(a) === b;",
  "const same = Object.is.bind(Object); same(JSON.stringify(a), b);",
  "const check = expect(JSON.stringify(a)).toBe.bind(null); check(b);",
  "const json = globalThis.JSON; json.stringify(a) === b;",
  "const check = expect(JSON.stringify(a)).toBe; check(b);",
].entries()) {
  test(
    "follows native global and assertion aliases: %s" + " [" + (index + "]"),
    () =>
      ((code) => {
        assert.deepEqual(
          lint(code).map(({ messageId }) => messageId),
          ["identity"],
        );
      })(...(Array.isArray(vector) ? vector : [vector])),
  );
}
test("reports one diagnostic for a serializer reused at multiple sinks", () => {
  assert.equal(
    lint("const wire = JSON.stringify(a); wire === b; Object.is(wire, c);")
      .length,
    1,
  );
});
for (const [index, vector] of [
  "const holder = {wire: JSON.stringify(a)}; const {wire} = holder; wire === b;",
  "const holder = {wire: JSON.stringify(a)}; holder.wire === b;",
  "const holder = {nested: {wire: JSON.stringify(a)}}; const {nested: {wire}} = holder; wire === b;",
  "const holder = {native: JSON}; const {native: {stringify: encode}} = holder; encode(a) === b;",
  "let encode; ({stringify: encode} = JSON); encode(a) === b;",
  "let wire; ({wire} = {wire: JSON.stringify(a)}); wire === b;",
  "let encode; [encode] = [JSON.stringify]; encode(a) === b;",
  "import { Buffer } from 'node:buffer'; Buffer.from(JSON.stringify(a)).toString() === b;",
  "import { Buffer as Bytes } from 'buffer'; Bytes.from(JSON.stringify(a)).toString() === b;",
  "import * as bytes from 'node:buffer'; bytes.Buffer.from(JSON.stringify(a)).toString() === b;",
  "import bytes from 'node:buffer'; bytes.Buffer.from(JSON.stringify(a)).toString() === b;",
  "const { Buffer: Bytes } = require('node:buffer'); Bytes.from(JSON.stringify(a)).toString() === b;",
].entries()) {
  test(
    "tracks reviewed native binding/carrier gaps: %s" + " [" + (index + "]"),
    () =>
      ((code) => {
        assert.deepEqual(
          lint(code).map(({ messageId }) => messageId),
          ["identity"],
        );
      })(...(Array.isArray(vector) ? vector : [vector])),
  );
}
for (const [index, vector] of [
  "globalThis.toString().includes('x');",
  "const own = globalThis.hasOwnProperty('x'); own.valueOf();",
  "globalThis.constructor();",
  "toString(); constructor();",
  "const JSON = { stringify: x => x }; JSON.stringify(a) === b; globalThis.toString();",
].entries()) {
  test(
    "ignores inherited role-table names without crashing: %s" +
      " [" +
      (index + "]"),
    () =>
      ((code) => {
        assert.deepEqual(lint(code), []);
      })(...(Array.isArray(vector) ? vector : [vector])),
  );
}
for (const [index, vector] of [false, true].entries()) {
  test(
    "bounded alias analysis fails closed instead of silently passing: branching=%s" +
      " [" +
      (index + "]"),
    () =>
      ((branching) => {
        const declarations = ["const v0 = JSON.stringify(a);"];
        for (let index = 1; index < 80; index++)
          declarations.push(
            `const v${index} = v${index - 1}${branching ? ` + v${index - 1}` : ""};`,
          );
        const messages = lint(`${declarations.join("\n")}\nv79 === b;`);
        assert.equal(
          messages.some(({ messageId }) => messageId === "analysisLimit"),
          true,
        );
      })(...(Array.isArray(vector) ? vector : [vector])),
  );
}
for (const [kind, code, lines] of [
  [
    "values",
    `let wire = next;
let next = wire;
wire = JSON.stringify(a);
next = JSON.stringify(b);
(next || wire) === expected;`,
    [3, 4],
  ],
  [
    "serializer roles",
    `let encode = other;
let other = encode;
other = JSON.stringify;
encode(a) === expected;`,
    [4],
  ],
  [
    "collection elements",
    `let list = next;
let next = list;
list = [JSON.stringify(a)];
next = [JSON.stringify(b)];
new Set(list);`,
    [3, 4],
  ],
  [
    "matcher arguments",
    `let check = other;
let other = check;
check = expect(JSON.stringify(a)).toBe;
other = expect(JSON.stringify(b)).toEqual;
check(expected);`,
    [3, 4],
  ],
]) {
  test(`cyclic aliases preserve later writes to ${kind} exactly once`, () => {
    assert.deepEqual(
      lint(code).map(({ messageId, line }) => [messageId, line]),
      lines.map((line) => ["identity", line]),
    );
  });
}

test("sibling projections revisit a shared alias for distinct properties", () => {
  const code = `const pair = {
  left: JSON.stringify(a),
  right: JSON.stringify(b),
};
const common = pair;
let choice;
({right: choice} = common);
({left: choice} = common);
(choice || choice) === expected;`;
  assert.deepEqual(
    lint(code).map(({ messageId, line }) => [messageId, line]),
    [
      ["identity", 2],
      ["identity", 3],
    ],
  );
});

test("direct identifier bindings retain exact frame and step charges", () => {
  const code = `const wire = JSON.stringify(a);
const alias = wire;
alias === expected;`;
  const diagnostics = (options) =>
    lint(code, options).map(({ messageId }) => messageId);
  assert.deepEqual(diagnostics({ maxFrames: 3, maxSteps: 15 }), ["identity"]);
  assert.deepEqual(diagnostics({ maxFrames: 2 }), ["analysisLimit"]);
  assert.deepEqual(diagnostics({ maxSteps: 14 }), [
    "analysisLimit",
    "identity",
  ]);
});

test("scope pruning permits generated alias graphs without any JSON serialization root", () => {
  const declarations = ["const v0 = 'plain';"];
  for (let index = 1; index < 100; index++)
    declarations.push(`const v${index} = v${index - 1} + v${index - 1};`);
  assert.deepEqual(lint(`${declarations.join("\n")}\nv99 === 'plain';`), []);
});

test("identity scaling on repeated reads preserves late serializer findings", (t) => {
  for (const size of [3000, 6000, 12000]) {
    const body =
      "JSON.parse(input);\nconst mode = 0;\n" +
      "if (mode === 2) {}\n".repeat(size);
    assert.deepEqual(lint(body, { maxSteps: 1 }), []);
    const linter = new Linter();
    const { messages } = linter.verifyAndFix(
      body + "JSON.stringify(a) === b;",
      config,
      { fix: false, stats: true },
    );
    assert.deepEqual(
      messages.map((m) => m.messageId),
      ["identity"],
    );
    t.diagnostic(
      `${size} repeated comparisons: ${linter.getTimes().passes[0].rules[ruleId].total.toFixed(1)} ms in the rule`,
    );
  }
  assert.deepEqual(
    lint("ordinary(x);\n".repeat(64) + "JSON.stringify(a) === b;", {
      maxSteps: 32,
    }).map((m) => m.messageId),
    ["identity"],
  );
});

test("identity-analysis capacity can be raised or explicitly bypassed without disabling the guard", () => {
  const declarations = ["const v0 = JSON.stringify(a);"];
  for (let index = 1; index < 80; index++)
    declarations.push(`const v${index} = v${index - 1};`);
  const code = `${declarations.join("\n")}\nv79 === b;`;
  assert.deepEqual(
    lint(code, { maxFrames: 128, maxSteps: 1000000 }).map(
      ({ messageId }) => messageId,
    ),
    ["identity"],
  );
  assert.deepEqual(
    lint(code, false).map(({ messageId }) => messageId),
    ["identity"],
  );
  assert.ok(
    lint(code, { maxSteps: 1 }).some(
      ({ messageId }) => messageId === "analysisLimit",
    ),
  );
});
test("indexed wide destructuring retains late origins and bounded analysis", () => {
  const size = 2000;
  const code =
    `const values = {${Array.from({ length: size }, (_, i) => `p${i}:${i === size - 1 ? "JSON.stringify(input)" : "0"}`).join(",")}};\nconst {${Array.from({ length: size }, (_, i) => `p${i}:v${i}`).join(",")}}=values;\n` +
    Array.from({ length: size }, (_, i) => `v${i} === expected;`).join("\n");
  assert.deepEqual(
    lint(code).map((m) => m.messageId),
    ["identity"],
  );
  assert.ok(
    lint(code, { maxSteps: 64 }).some((m) => m.messageId === "analysisLimit"),
  );
  assert.deepEqual(
    lint(
      "const {a:[wire = 'fallback']}={a:[JSON.stringify(input)]};wire===expected;",
    ).map((m) => m.messageId),
    ["identity"],
  );
});

test("indexed contract attachment preserves independent, ambiguous and unused comments", () => {
  const body = Array.from(
    { length: 2000 },
    (_, i) =>
      `${contract()}const wire${i}=JSON.stringify(input); wire${i}===expected;`,
  ).join("\n");
  assert.deepEqual(lint(body), []);
  const ambiguous =
    "/* json-identity-contract: bytes; owner: A; reason: First. */ /* json-identity-contract: bytes; owner: B; reason: Second. */\nJSON.stringify(input) === expected;";
  assert.deepEqual(
    lint(ambiguous)
      .map((m) => m.messageId)
      .sort(),
    ["contract", "contract", "identity"],
  );
  assert.deepEqual(
    lint(contract() + "ordinary(input);").map((m) => m.messageId),
    ["unused"],
  );
});

test("repository config enables the guard for source, scripts and tests without autofixes", async () => {
  const eslint = new ESLint();
  for (const filePath of [
    "src/guard-probe.js",
    "scripts/guard-probe.mjs",
    "tests/guard-probe.test.js",
    "scripts/guard-probe.cjs",
  ]) {
    const effective = await eslint.calculateConfigForFile(filePath);
    assert.deepEqual(effective.rules[ruleId], [2]);
    assert.equal(effective.linterOptions.reportUnusedDisableDirectives, 2);
    const [result] = await eslint.lintText(
      "const a = JSON.stringify({ b: 1 }); a === '{}';",
      {
        filePath,
      },
    );
    assert.equal(
      result.messages.some((message) => message.ruleId === ruleId),
      true,
    );
  }
  assert.equal(rule.meta.fixable, undefined);
  const [unused] = await eslint.lintText(
    "// eslint-disable-next-line json-quality/no-json-stringify-identity\nvoid 0;",
    {
      filePath: "scripts/guard-probe.mjs",
    },
  );
  assert.equal(
    unused.messages.some(
      (message) =>
        message.severity === 2 &&
        message.message.includes("Unused eslint-disable directive"),
    ),
    true,
  );
});
