// SPDX-License-Identifier: AGPL-3.0-only
// Producer-only compilation. Exported schemas remain the acceptance authority;
// generated CommonJS is Ajv's supported standalone format, consumed by ESM.
import { Ajv2020 as Ajv } from "ajv/dist/2020.js";
import equal from "ajv/dist/runtime/equal.js";
import length from "ajv/dist/runtime/ucs2length.js";
import standalone from "ajv/dist/standalone/index.js";
import { _ } from "ajv/dist/compile/codegen/index.js";
import { _Code } from "ajv/dist/compile/codegen/code.js";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Emitted as complete functions in the standalone modules. Inputs are JSON
// data from the control snapshot or the serialized event boundary.
export function codePointLength(text) {
  let count = 0;
  for (let index = 0; index < text.length; index++) {
    if (text.codePointAt(index) > 0xffff) index++;
    count++;
  }
  return count;
}

export function jsonEqual(left, right) {
  const stack = [];
  for (;;) {
    if (left !== right) {
      if (
        !left ||
        !right ||
        typeof left !== "object" ||
        typeof right !== "object"
      )
        return false;
      const array = Array.isArray(left);
      if (array !== Array.isArray(right)) return false;
      const keys = array ? null : Object.keys(left);
      const size = array ? left.length : keys.length;
      if (size !== (array ? right.length : Object.keys(right).length))
        return false;
      if (size) stack.push({ left, right, keys, remaining: size });
    }
    if (!stack.length) return true;
    const frame = stack.at(-1);
    const index = --frame.remaining;
    const key = frame.keys ? frame.keys[index] : index;
    if (!Object.hasOwn(frame.right, key)) return false;
    left = frame.left[key];
    right = frame.right[key];
    if (index === 0) stack.pop();
  }
}

// Equal path rules must have the same first selector. A shared selector alone
// proves nothing, so compare the entire JSON values within each group. Store
// one-based links to visit pairs in Ajv's descending i, then descending j order.
export function duplicatePathRule(items, equal) {
  if (items.length < 2) return null;
  const latest = new Map();
  const previous = new Uint32Array(items.length);
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const path = item?.paths?.[0] ?? item?.path;
    // allErrors also checks uniqueness for malformed items. Keep non-string
    // keys together so object identity cannot hide a structural duplicate.
    const key = typeof path === "string" ? path : undefined;
    previous[i] = latest.get(key) ?? 0;
    latest.set(key, i + 1);
  }
  for (let i = items.length - 1; i > 0; i--)
    for (let j = previous[i] - 1; j >= 0; j = previous[j] - 1)
      if (equal(items[i], items[j])) return [i, j];
  return null;
}

// Only the closed, typed NFC pin schema uses this specialised uniqueness
// implementation. Length-delimited scalar fields preserve object-key-order
// independence and distinguish an absent record from a present selector.
export function duplicateNfcPin(items) {
  const seen = new Map();
  let duplicate = null;
  for (let i = 0; i < items.length; i++) {
    const pin = items[i];
    if (
      !pin ||
      typeof pin !== "object" ||
      ![pin.pointer, pin.sha256, pin.byteLength].every(
        (value) => typeof value === "string",
      ) ||
      (pin.record !== undefined &&
        (!pin.record ||
          typeof pin.record.pointer !== "string" ||
          typeof pin.record.value !== "string"))
    )
      continue;
    const fields = [pin.pointer, pin.sha256, pin.byteLength];
    if (pin.record !== undefined)
      fields.push(pin.record.pointer, pin.record.value);
    const key = fields.map((value) => value.length + ":" + value).join("");
    if (seen.has(key)) duplicate = [i, seen.get(key)];
    seen.set(key, i);
  }
  return duplicate;
}

export function validatorCompiler(
  configuration,
  { allErrors = false, pins = [] } = {},
) {
  const ajv = new Ajv({
    strict: true,
    allErrors,
    discriminator: true,
    inlineRefs: false,
    code: { source: true, optimize: 2, lines: true },
  });
  // Ajv interns function references per compiler. Register their standalone
  // code before compilation, leaving the development compiler itself intact.
  for (const [ref, implementation] of [
    [equal.default, jsonEqual],
    [length.default, codePointLength],
  ]) {
    ajv.scope.value("func", {
      ref,
      code: new _Code("(" + implementation.toString() + ")"),
    });
  }
  const original = ajv.getKeyword("uniqueItems");
  const selected = new Set([
    configuration.$defs.nfcExemptStringValuePins,
    ...pins,
  ]);
  ajv.removeKeyword("uniqueItems");
  ajv.addKeyword({
    ...original,
    code(context) {
      const { items } = context.parentSchema;
      const pin = selected.has(context.parentSchema);
      const pathRule =
        items?.type === "object" &&
        (items.properties?.paths || items.properties?.path);
      if (!pin && !pathRule) return original.code(context);
      if (!context.schema) return;
      const { gen, data } = context;
      const implementation = pin ? duplicateNfcPin : duplicatePathRule;
      const helper = gen.scopeValue("func", {
        ref: implementation,
        code: new _Code("(" + implementation.toString() + ")"),
      });
      const indices = gen.const(
        "duplicates",
        pin
          ? _`${helper}(${data})`
          : _`${helper}(${data}, ${gen.scopeValue("func", { ref: equal.default })})`,
      );
      context.setParams({ i: _`${indices}[0]`, j: _`${indices}[1]` });
      context.fail(_`${indices} !== null`);
    },
  });
  ajv.addSchema(configuration, "configuration.schema.json");
  return ajv;
}

export async function buildValidators({ check = false } = {}) {
  const schema = (name) =>
    JSON.parse(
      readFileSync(
        new URL(`../schemas/${name}.schema.json`, import.meta.url),
        "utf8",
      ),
    );
  const configuration = schema("configuration");
  const nfc = {
    ...configuration.$defs.nfcExemptStringValuePins,
    $defs: configuration.$defs,
  };
  // Every exported event branch has a unique required type tag. Ajv verifies
  // that disjointness at build time; dispatch selects the identical oneOf
  // branch without evaluating every other variant. Public schema bytes stay
  // unchanged and differential tests use the unannotated exported schema.
  const events = schema("event");
  events.discriminator = { propertyName: "type" };
  const recipes = [
    [
      "configuration",
      true,
      {
        validateConfiguration: configuration,
        validatePolicy: schema("effective-policy"),
      },
    ],
    [
      "source-contract",
      false,
      { validateSourceContract: schema("source-contract") },
    ],
    ["events", false, { validateEvent: events }],
  ];
  const directory = new URL("../src/generated/", import.meta.url);
  if (!check) mkdirSync(directory, { recursive: true });
  for (const [name, allErrors, exports] of recipes) {
    const compiler = validatorCompiler(configuration, {
      allErrors,
      pins: [nfc],
    });
    const validators = {};
    for (const [name, value] of Object.entries(exports)) {
      const validate = compiler.compile(value);
      validators[name] = validate.schema.$id ?? `urn:json-quality:${name}`;
      if (!validate.schema.$id) compiler.addSchema(value, validators[name]);
    }
    const text =
      "// SPDX-License-Identifier: AGPL-3.0-only\n// @ts-nocheck\n// Generated from exported schemas; run npm run build:validators.\n" +
      standalone(compiler, validators) +
      "\n";
    if (/\b(?:require|import)\b/u.test(text))
      throw new Error("Unexpected import in standalone validator: " + name);
    const path = new URL(name + ".cjs", directory);
    if (check) {
      if (readFileSync(path, "utf8") !== text)
        throw new Error("Generated validator drift: " + name);
    } else writeFileSync(path, text);
  }
  return { validators: recipes.length, check };
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(
    JSON.stringify(
      await buildValidators({ check: process.argv.includes("--check") }),
    ),
  );
