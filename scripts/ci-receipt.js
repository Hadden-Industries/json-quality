// SPDX-License-Identifier: AGPL-3.0-only
/** Preserve each original lane's compact JSON spelling for upload replay. */
import assert from "node:assert/strict";
import { deflateSync, inflateSync } from "node:zlib";
import { artifactLimits } from "./artifact-policy.js";

const limit = artifactLimits.proofBytes;
const prefix = "zlib-json-v1:";

export function compactLaneBytes(record) {
  return Buffer.from(JSON.stringify(record) + "\n");
}

function checkSize(bytes) {
  assert.ok(bytes.length <= limit, "CI proof exceeds the transport limit");
  return bytes;
}

function mapLanes(receipt, transform) {
  assert.ok(
    receipt.mode === "FULL" &&
      [4, 5].includes(receipt.schemaVersion) &&
      Array.isArray(receipt.lanes) &&
      receipt.lanes.length > 0 &&
      receipt.lanes.length <= 2 * artifactLimits.matrixRuntimes,
    "Invalid aggregate CI proof",
  );
  return { ...receipt, lanes: receipt.lanes.map(transform) };
}

/** Leave individual uploads and already fitting aggregates byte-for-byte unchanged. */
export function ciProofBytes(record) {
  const plain = compactLaneBytes(record);
  if (plain.length <= limit || !Array.isArray(record.lanes))
    return checkSize(plain);
  const packed = mapLanes(record, (lane) => {
    checkSize(compactLaneBytes(lane));
    const { performance } = lane;
    assert.deepEqual(Object.keys(performance).sort(), ["check", "format"]);
    const compressed = deflateSync(compactLaneBytes(performance));
    return { ...lane, performance: prefix + compressed.toString("base64") };
  });
  return checkSize(compactLaneBytes(packed));
}

/** Expand only aggregate measurements. Keep the original artifact bytes for digest checks. */
export function restoreCiReceipt(receipt) {
  if (
    !Array.isArray(receipt.lanes) ||
    !receipt.lanes.some((lane) => typeof lane.performance === "string")
  )
    return receipt;
  checkSize(compactLaneBytes(receipt));
  return mapLanes(receipt, (lane) => {
    const value = lane.performance;
    assert.ok(
      typeof value === "string" && value.startsWith(prefix),
      "Unknown or mixed CI measurement encoding",
    );
    const packed = Buffer.from(value.slice(prefix.length), "base64");
    assert.ok(prefix + packed.toString("base64") === value, "Invalid base64");
    const { buffer, engine } = inflateSync(packed, {
      maxOutputLength: limit,
      info: true,
    });
    assert.equal(
      engine.bytesWritten,
      packed.length,
      "Trailing measurement data",
    );
    const performance = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(buffer),
    );
    assert.deepEqual(Object.keys(performance).sort(), ["check", "format"]);
    assert.ok(
      buffer.equals(compactLaneBytes(performance)),
      "Noncanonical CI measurement bytes",
    );
    const restored = { ...lane, performance };
    checkSize(compactLaneBytes(restored));
    return restored;
  });
}
