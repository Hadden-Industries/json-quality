// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { normalizeSource } from "../../src/native-normalization.js";
import { DEFAULT_JSON_TRANSFORM_LIMITS } from "../../src/transform-capabilities.js";
import {
  NativeSession,
  nativeTemporaryRoot,
  verifiedComponent,
} from "./client.mjs";
const options = {
  component: verifiedComponent,
  temporaryDirectory: nativeTemporaryRoot,
};

test("explicit NFC transformation changes only native-identified string/key literal spans", async () => {
  assert.equal(
    await normalizeSource(' { "e\\u0301": "e\\u0301", "n": 1e2 } ', options),
    ' { "é": "é", "n": 1e2 } ',
  );
  assert.equal(
    await normalizeSource('{"a":"é","n":1.00}', options),
    '{"a":"é","n":1.00}',
  );
});

test("NFC preserves leading U+FEFF in values while enforcing key and file rules", async () => {
  for (const suffix of ["", "x".repeat(65536)]) {
    const source = '["\\uFEFFe\\u0301","\uFEFFe\\u0301' + suffix + '"]';
    const expected = '["\uFEFFé","\uFEFFé' + suffix + '"]';
    assert.equal(await normalizeSource(source, options), expected);
  }
  await assert.rejects(
    normalizeSource('{"\\uFEFFe\\u0301":0}', options),
    /invalid or unsafe/u,
  );
  await assert.rejects(normalizeSource("\uFEFF{}", options));
});

test("NFC preview reads 65536 normalized bytes directly and leases 65537", async () => {
  const prefix = "x".repeat(65534),
    expected = [prefix + "é", prefix + "é!"],
    core = new NativeSession(),
    commands = [];
  try {
    await core.configure();
    await core.command("adopt-control-state", { byteLength: "1" });
    const command = core.command.bind(core);
    core.command = (name, args) => {
      if (name === "read-value" && args.representation === "nfc-utf8")
        commands.push(`read-value@${args.byteOffset}`);
      if (
        [
          "describe-value",
          "reserve-materialization",
          "release-materialization",
        ].includes(name)
      )
        commands.push(name);
      return command(name, args);
    };
    const result = await normalizeSource(
      JSON.stringify(expected).normalize("NFD"),
      {
        core,
        controlStateBytes: "1",
        preview: true,
        transformControls: { maximumOutputBytes: null },
      },
    );
    try {
      assert.equal(result.text, '["' + expected.join('","') + '"]');
      assert.deepEqual(commands, [
        "describe-value",
        "read-value@0",
        "describe-value",
        "reserve-materialization",
        "read-value@0",
        "read-value@65536",
        "release-materialization",
      ]);
      assert.deepEqual(
        result.normalizationChanges.map(
          ({ pointer, normalizedByteLength, normalizedSha256 }) => [
            pointer,
            normalizedByteLength,
            normalizedSha256,
          ],
        ),
        expected.map((value, index) => [
          `/${index}`,
          String(Buffer.byteLength(value)),
          createHash("sha256").update(value).digest("hex"),
        ]),
      );
    } finally {
      await result.release();
    }
  } finally {
    await core.close();
  }
});

test("NFC refuses a short range or an output quota below the normalized byte length", async () => {
  const text = '"e\\u0301"',
    core = new NativeSession();
  try {
    await core.configure();
    await core.command("adopt-control-state", { byteLength: "1" });
    const read = core.read.bind(core);
    core.read = async (...args) => {
      const range = await read(...args);
      return { ...range, data: range.data.subarray(0, -1) };
    };
    await assert.rejects(
      normalizeSource(text, { core, controlStateBytes: "1" }),
      /materialization-length/,
    );
  } finally {
    await core.close();
  }
  await assert.rejects(
    normalizeSource(text, {
      ...options,
      transformControls: { maximumOutputBytes: 1 },
    }),
    /materialization-capacity/,
  );
});

test("normalization collision, unsafe numbers and preservation cannot acquire output", async () => {
  await assert.rejects(
    normalizeSource('{"é":0,"e\\u0301":1}', options),
    /duplicate keys/,
  );
  await assert.rejects(
    normalizeSource('{"n":9007199254740992}', options),
    /invalid or unsafe/,
  );
  await assert.rejects(
    normalizeSource('"e\\u0301"', { ...options, normalization: "preserve" }),
    /cannot be normalized/,
  );
});

test("materializing writer capability refuses before a component or body copy is needed", async () => {
  await assert.rejects(
    normalizeSource(
      "x".repeat(DEFAULT_JSON_TRANSFORM_LIMITS.maximumSourceBytes + 1),
    ),
    /transform-source-capacity/,
  );
  await assert.rejects(
    normalizeSource('"' + String.fromCharCode(0xd800) + '"'),
    /well-formed UTF-16/,
  );
});

test("normalization refuses finite workspace exhaustion before checking source bytes", async () => {
  await assert.rejects(
    normalizeSource('"' + "é".repeat(349000) + '"', {
      ...options,
      runtimeControls: { maxManagedMemoryBytes: 16777216 },
    }),
    /control-state-budget/,
  );
});

test("normalization changes have an independent finite retained-metadata ceiling", async () => {
  const text =
    "[" +
    Array(DEFAULT_JSON_TRANSFORM_LIMITS.maximumNormalizationChanges + 1)
      .fill('"e\\u0301"')
      .join(",") +
    "]";
  await assert.rejects(
    normalizeSource(text, options),
    /transform-change-capacity/,
  );
});
