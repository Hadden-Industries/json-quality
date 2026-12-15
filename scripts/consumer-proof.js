// SPDX-License-Identifier: AGPL-3.0-only
/** Exact transported bytes are separate from CI's intentionally smaller layout projection. */
import assert from "node:assert/strict";
import { join } from "node:path";
import { compactConsumers, requiredLayouts } from "./consumer-layouts.js";
import { regularBytes, sha256 } from "./release-records.js";
import { validateLanePerformance } from "./performance-contract.js";

const operations = ["check", "format"];
const reportPath = (layout) => layout + "-result.json";
const measurementPath = (operation) => "perf-" + operation + ".json";

/** Require the complete, versioned inventory before granting current credit. */
export function validateConsumerProof(proof) {
  assert.equal(proof?.schemaVersion, 1, "Missing or obsolete consumer proof");
  assert.deepEqual(
    Object.keys(proof.sha256).sort(),
    [
      ...requiredLayouts.map(reportPath),
      ...operations.map(measurementPath),
    ].sort(),
  );
  for (const hash of Object.values(proof.sha256))
    assert.match(hash, /^[a-f0-9]{64}$/u);
}

/** Hash each original byte stream before parsing it. Never reserialize for comparison. */
export function readConsumerProof(
  directory,
  identity,
  { bytes = regularBytes, expected } = {},
) {
  const hashes = {};
  if (expected) validateConsumerProof(expected.consumerProof);
  function read(name) {
    const original = bytes(join(directory, name));
    hashes[name] = sha256(original);
    if (expected)
      assert.equal(
        hashes[name],
        expected.consumerProof.sha256[name],
        "Original consumer digest differs: " + name,
      );
    return JSON.parse(original);
  }
  const reports = requiredLayouts.map((layout) => {
    const report = read(reportPath(layout));
    assert.equal(report.layout, layout);
    return report;
  });
  const consumers = compactConsumers(reports, identity);
  if (expected)
    assert.deepEqual(
      consumers,
      expected.consumers,
      "Installed layout projection differs from receipt",
    );
  const performance = Object.fromEntries(
    operations.map((operation) => [
      operation,
      read(measurementPath(operation)),
    ]),
  );
  validateLanePerformance(performance, identity);
  return {
    reports,
    consumers,
    performance,
    consumerProof: { schemaVersion: 1, sha256: hashes },
  };
}
