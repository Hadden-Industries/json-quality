// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { encodeNativeControl } from "../../src/native-control.js";

test("control admission bounds escaped UTF-8 bytes before encoding", () => {
  const input = {
      text: "a\n\u0000é😀\ud800",
      absent: undefined,
      values: [null, true, false, -0, 1e100],
    },
    expected = Buffer.from(
      '{"text":"a\\n\\u0000é😀\\ud800","values":[null,true,false,0,1e+100]}',
    );
  assert.deepEqual(encodeNativeControl(input, expected.length), expected);
  assert.throws(
    () => encodeNativeControl(input, expected.length - 1),
    /control-envelope-size/,
  );
  assert.throws(
    () => encodeNativeControl({ text: "x".repeat(8 * 1024 * 1024) }, 1048576),
    /control-envelope-size/,
  );
  assert.equal(
    encodeNativeControl({ text: "x".repeat(1048577) }).length,
    1048588,
  );
});

test("control byte charging preserves paired and lone surrogates across blocks", () => {
  const value = "x".repeat(4095) + "😀" + "é".repeat(4095) + "\ud800\\\udc00";
  // json-identity-contract: bytes; owner: Control test; reason: Native control transport must reproduce the platform serializer's exact escapes.
  const expected = Buffer.from(JSON.stringify(value));
  assert.deepEqual(encodeNativeControl(value, expected.length), expected);
  assert.throws(
    () => encodeNativeControl(value, expected.length - 1),
    /control-envelope-size/u,
  );
});

test("control admission refuses executable accessors and custom serializers", () => {
  const getter = Object.defineProperty({}, "value", {
      enumerable: true,
      get() {
        return assert.fail("Control getter executed.");
      },
    }),
    serializer = Object.defineProperty({}, "toJSON", {
      value() {
        assert.fail("Control serializer executed.");
      },
    });
  for (const input of [getter, serializer, new Date(), { value: Infinity }])
    assert.throws(() => encodeNativeControl(input), /native-control-data/);
  const cycle = {};
  cycle.self = cycle;
  assert.throws(() => encodeNativeControl(cycle), /native-control-data/);
});
