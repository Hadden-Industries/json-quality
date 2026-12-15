// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync } from "node:zlib";
import { artifactLimits } from "../scripts/artifact-policy.js";
import {
  ciProofBytes,
  compactLaneBytes,
  restoreCiReceipt,
} from "../scripts/ci-receipt.js";

const limit = artifactLimits.proofBytes;
const wire = (bytes) => "zlib-json-v1:" + deflateSync(bytes).toString("base64");
const aggregate = (...measurements) => ({
  schemaVersion: 4,
  mode: "FULL",
  lanes: measurements.map((performance, index) => ({
    lane: { node: String(index) },
    performance,
    host: { label: "測定" },
  })),
});

test("fitting proofs keep their spelling and larger proofs restore the exact original lane bytes", () => {
  const performance = { format: { samples: ["Δ"] }, check: { warmups: [] } };
  const small = aggregate(performance);
  const original = Buffer.from(
    '{"schemaVersion":4,"mode":"FULL","lanes":[{"lane":{"node":"0"},"performance":{"format":{"samples":["Δ"]},"check":{"warmups":[]}},"host":{"label":"測定"}}]}\n',
  );
  assert.deepEqual(ciProofBytes(small), original);
  assert.equal(restoreCiReceipt(small), small);
  const large = aggregate(
    { ...performance, check: { samples: ["a".repeat(limit / 2)] } },
    { ...performance, check: { samples: ["b".repeat(limit / 2)] } },
  );
  const before = compactLaneBytes(large);
  assert.ok(before.length > limit);
  const encoded = ciProofBytes(large);
  assert.ok(encoded.length < limit);
  const parsed = JSON.parse(encoded);
  assert.match(parsed.lanes[0].performance, /^zlib-json-v1:/u);
  assert.deepEqual(compactLaneBytes(restoreCiReceipt(parsed)), before);
  assert.deepEqual(compactLaneBytes(large), before);
  assert.deepEqual(compactLaneBytes(parsed), encoded);
});

test("a measurement must be one complete canonical stream with both operations", () => {
  const data = Buffer.from('{"check":{},"format":{}}\n');
  const valid = wire(data);
  const packed = deflateSync(data);
  for (const bad of [
    "unknown:" + valid,
    valid + "\n",
    valid.slice(0, -4),
    "zlib-json-v1:" + Buffer.concat([packed, packed]).toString("base64"),
    wire(Buffer.from([0xff])),
    wire("{}\n"),
    wire('{"check":{},"format":{},"format":{}}\n'),
    wire('{"check":{},"format":{},"extra":{}}\n'),
    wire('{"format":{},"check":{}}'),
    { check: {}, format: {} },
  ])
    assert.throws(() => restoreCiReceipt(aggregate(valid, bad)));
  assert.throws(() =>
    restoreCiReceipt(
      aggregate(...Array(2 * artifactLimits.matrixRuntimes + 1).fill(valid)),
    ),
  );
  assert.throws(() => restoreCiReceipt({ ...aggregate(valid), mode: "other" }));
});

test("compression never admits an oversized lane or an over-budget transport", () => {
  const huge = { check: "x".repeat(limit), format: {} };
  const large = aggregate(huge);
  assert.throws(() => ciProofBytes(large.lanes[0]), /transport limit/u);
  assert.throws(() => ciProofBytes(large), /transport limit/u);
  assert.throws(() =>
    restoreCiReceipt(aggregate(wire(compactLaneBytes(huge)))),
  );
  const exact = { check: "", format: {} };
  exact.check = "x".repeat(limit - compactLaneBytes(exact).length);
  assert.equal(compactLaneBytes(exact).length, limit);
  assert.throws(
    () => restoreCiReceipt(aggregate(wire(compactLaneBytes(exact)))),
    /transport limit/u,
  );
  const metadata = "x".repeat(limit);
  const both = { check: {}, format: {} };
  assert.throws(
    () => ciProofBytes({ ...aggregate(both), metadata }),
    /transport limit/u,
  );
  assert.throws(
    () =>
      restoreCiReceipt({
        ...aggregate(wire(compactLaneBytes(both))),
        metadata,
      }),
    /transport limit/u,
  );
});
