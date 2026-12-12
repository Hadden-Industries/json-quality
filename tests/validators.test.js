// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { Ajv2020 as Ajv } from "ajv/dist/2020.js";
import configuration from "../schemas/configuration.schema.json" with { type: "json" };
import source from "../schemas/source-contract.schema.json" with { type: "json" };
import effective from "../schemas/effective-policy.schema.json" with { type: "json" };
import event from "../schemas/event.schema.json" with { type: "json" };
import configValidators from "../src/generated/configuration.cjs";
import sourceValidators from "../src/generated/source-contract.cjs";
import eventValidators from "../src/generated/events.cjs";
import {
  defaultJsonQualityPolicy,
  resolveJsonQualityPolicy,
} from "../src/configuration.js";
import {
  duplicateNfcPin,
  jsonEqual,
  codePointLength,
} from "../scripts/build-validators.js";

const pin = { pointer: "/a~1b", sha256: "a".repeat(64), byteLength: "2" };
test("malformed objects with shadowed names get ordinary schema diagnostics", () => {
  for (const field of ["valueOf", "toString", "constructor", "__proto__"]) {
    const value = {
      paths: ["a.json"],
      owner: "test",
      reason: "probe",
      [field]: {},
    };
    assert.throws(
      () =>
        resolveJsonQualityPolicy({
          preserveSourcePresentation: [value, structuredClone(value)],
        }),
      (error) =>
        error instanceof TypeError &&
        /Invalid JSON configuration/u.test(error.message) &&
        /additionalProperties/u.test(error.message),
    );
  }
});
const contract = (pins) => ({
  allowSourceRewrites: false,
  owner: "Oracle",
  reason: "Exact preserved bytes",
  nfcExemptStringValues: pins,
});

test("standalone validators preserve acceptance of the exported schemas", () => {
  const oracle = new Ajv({ strict: true, allErrors: true }).addSchema(
    configuration,
    "configuration.schema.json",
  );
  const vectors = [
    [
      configuration,
      configValidators.validateConfiguration,
      [
        {},
        { schemaVersion: 4 },
        { exclude: [] },
        { exclude: ["**/fixtures/**", "generated.json"] },
        { exclude: [1] },
        { exclude: ["a", "a"] },
        { ...defaultJsonQualityPolicy },
        { unknown: true },
        { defaults: { normalization: "preserve" } },
      ],
    ],
    [
      effective,
      configValidators.validatePolicy,
      [
        defaultJsonQualityPolicy,
        {},
        { ...defaultJsonQualityPolicy, schemaVersion: 3 },
      ],
    ],
    [
      source,
      sourceValidators.validateSourceContract,
      [
        {},
        { format: "jsonl" },
        { unknown: true },
        { normalization: "bad" },
        { allowEmptyKeys: ["/", "/"] },
        ...[
          [pin],
          [pin, { ...pin }],
          [
            pin,
            {
              byteLength: pin.byteLength,
              sha256: pin.sha256,
              pointer: pin.pointer,
            },
          ],
          [pin, { ...pin, pointer: "/other" }],
          [pin, { ...pin, sha256: "b".repeat(64) }],
          [
            { ...pin, record: { pointer: "/id", value: "x:0:" } },
            { ...pin, record: { value: "x:0:", pointer: "/id" } },
          ],
          [{ ...pin, record: null }],
          [{ ...pin, unknown: true }],
          [{ ...pin, byteLength: 2 }],
          [
            { ...pin, pointer: "/\u0000:3:a" },
            { ...pin, pointer: "/\u0000:3:b" },
          ],
        ].map(contract),
      ],
    ],
    [
      event,
      eventValidators.validateEvent,
      [
        null,
        {},
        { type: "unknown" },
        {
          type: "selection-terminal",
          selectedSourceCount: "1",
          completedSourceCount: "0",
        },
      ],
    ],
  ];
  for (const [schema, compiled, inputs] of vectors) {
    const expected = oracle.compile(schema);
    for (const input of inputs)
      assert.equal(compiled(input), expected(input), JSON.stringify(input));
  }
});

test("self-contained JSON operations match the schema rules for lengths and equality", () => {
  const oracle = new Ajv({ strict: true });
  for (const value of [
    "",
    "A",
    "e\u0301",
    "東京",
    "😀",
    "😀\ud800",
    "\udc00\ud800",
    "\u0000",
  ]) {
    assert.equal(codePointLength(value), Array.from(value).length);
    const length = codePointLength(value);
    const check = oracle.compile({
      type: "string",
      minLength: length,
      maxLength: length,
    });
    assert.ok(check(value));
    assert.equal(check(value + "a"), false);
  }
  const unique = oracle.compile({ type: "array", uniqueItems: true });
  const data = [
    null,
    false,
    0,
    -0,
    1,
    "1",
    "😀",
    [],
    {},
    [1, 2],
    [2, 1],
    { a: [true], b: 2 },
    { b: 2, a: [true] },
    { b: 2, c: [true] },
  ];
  for (const a of data)
    for (const b of data) assert.equal(jsonEqual(a, b), !unique([a, b]));
  for (const field of ["valueOf", "toString", "constructor", "__proto__"]) {
    const obj = { [field]: { x: 1 } };
    assert.ok(jsonEqual(obj, structuredClone(obj)));
    assert.equal(jsonEqual(obj, { [field]: { x: 2 } }), false);
  }
  let a = 1,
    b = 1;
  for (let i = 0; i < 10000; i++) {
    a = [a];
    b = [b];
  }
  assert.ok(jsonEqual(a, b));
});

test("standalone diagnostics preserve duplicate locations, parameters and order", () => {
  const oracle = new Ajv({ strict: true, allErrors: true }).compile(
    configuration,
  );
  const record = { owner: "test", reason: "r", paths: ["a.json", "b.json"] };
  for (const input of [
    {
      preserveSourcePresentation: [
        record,
        { paths: record.paths, reason: "r", owner: "test" },
      ],
    },
    {
      preserveSourcePresentation: [
        record,
        { ...record, paths: ["a.json", "a.json"], reason: "" },
      ],
    },
  ]) {
    assert.equal(oracle(input), false);
    assert.equal(configValidators.validateConfiguration(input), false);
    assert.deepEqual(
      configValidators.validateConfiguration.errors,
      oracle.errors,
    );
  }
});

test("indexed pin uniqueness retains Ajv duplicate positions and tuple boundaries", () => {
  const oracle = new Ajv({ strict: true }).compile({
    ...configuration.$defs.nfcExemptStringValuePins,
    $defs: configuration.$defs,
  });
  for (const pins of [
    [pin, pin, pin],
    [pin, { ...pin, pointer: "/b" }, pin],
    [pin, { ...pin, pointer: "/b" }, { ...pin, pointer: "/b" }, pin],
  ]) {
    assert.equal(oracle(pins), false);
    assert.deepEqual(duplicateNfcPin(pins), [
      oracle.errors[0].params.i,
      oracle.errors[0].params.j,
    ]);
    assert.equal(
      sourceValidators.validateSourceContract(contract(pins)),
      false,
    );
    assert.deepEqual(
      sourceValidators.validateSourceContract.errors.find(
        (e) => e.keyword === "uniqueItems",
      ).params,
      oracle.errors[0].params,
    );
  }
  const many = Array.from({ length: 2000 }, (_, i) => ({
    ...pin,
    pointer: `/${i}`,
  }));
  assert.equal(sourceValidators.validateSourceContract(contract(many)), true);
  assert.equal(
    sourceValidators.validateSourceContract(
      contract([...many, { ...many.at(-1) }]),
    ),
    false,
  );
});
