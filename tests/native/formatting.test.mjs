// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { formatSource } from "../../src/native-formatting.js";
import {
  NativeSession,
  nativeTemporaryRoot,
  verifiedComponent,
} from "./client.mjs";

const options = {
  component: verifiedComponent,
  temporaryDirectory: nativeTemporaryRoot,
};
test("finite writer uses native admission, independent layout and meaning checks", async () => {
  const input = ' {"number":1,"text":"é","values":[true,null,false]} ',
    expected =
      '{\n  "number": 1,\n  "text": "é",\n  "values": [\n    true,\n    null,\n    false\n  ]\n}\n';
  assert.equal(
    await formatSource(input, {
      ...options,
      capacityLimits: { maxPhysicalAndNativeSources: 1 },
    }),
    expected,
  );
  assert.equal(await formatSource(expected, options), expected);
});

test("writer refuses unsafe input or insufficient working space without returning transformed data", async () => {
  await assert.rejects(
    formatSource('{"same":0,"same":1}', options),
    /Cannot format/,
  );
  assert.equal(await formatSource('"é"', options), '"é"\n');
  await assert.rejects(
    formatSource("0", {
      ...options,
      runtimeControls: { maxManagedMemoryBytes: 16777216 },
    }),
    /control-state-budget/,
  );
  await assert.rejects(
    formatSource('"' + "x".repeat(2097152) + '"'),
    /transform-source-capacity/,
  );
});

test("unchanged layout uses one retained, presentation-checked capture and releases its workspace", async () => {
  const text = '{\n  "😀": [\n    1.00,\n    {},\n    "e\\u0301"\n  ]\n}\n',
    size = Buffer.byteLength(text),
    core = new NativeSession();
  try {
    await core.configure({ maxTotalSourceBytes: String(size) });
    await core.command("adopt-control-state", { byteLength: "1" });
    const capture = core.capture.bind(core);
    core.capture = (chunks, contract, options) => {
      assert.equal(contract.checkPresentation, true);
      assert.equal(options.retainValues, true);
      return capture(chunks, contract, options);
    };
    const result = await formatSource(text, {
      core,
      controlStateBytes: "1",
      transformControls: { maximumOutputBytes: size },
    });
    assert.equal(result.text, text);
    assert.equal(result.capture.byteLength, String(size));
    const metrics = async () => (await core.command("metrics")).result;
    assert.equal((await metrics()).logicalSources, "0");
    await result.release();
    assert.equal((await metrics()).controlStateReservationBytes, "1");
    assert.throws(() => result.text, /released-transform/u);
  } finally {
    await core.close();
  }
  await assert.rejects(
    formatSource(text, {
      ...options,
      transformControls: { maximumOutputBytes: size - 1 },
    }),
    /transform-output-capacity/u,
  );
  for (const unsafe of [
    '{\n  "x": 0,\n  "x": 1\n}\n',
    "9007199254740993\n",
    "tru\n",
  ])
    await assert.rejects(formatSource(unsafe, options), /Cannot format/u);
});

test("independent native checks refuse malformed layout and changed number tokens", async () => {
  for (const [candidate, error] of [
    ["[1.00]\n", /invalid JSON layout/u],
    ["[\n  1\n]\n", /meaning or number lexemes/u],
  ]) {
    const core = new NativeSession();
    try {
      await core.configure();
      await core.command("adopt-control-state", { byteLength: "1" });
      const capture = core.capture.bind(core);
      core.capture = (chunks, contract, options) =>
        capture(
          contract.checkPresentation ? [Buffer.from(candidate)] : chunks,
          contract,
          options,
        );
      await assert.rejects(
        formatSource("[1.00]", { core, controlStateBytes: "1" }),
        error,
      );
    } finally {
      await core.close();
    }
  }
});
