// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { writerWorld } from "./release-entry-fixture.mjs";
import {
  releasePackages,
  verifyManifest,
} from "../scripts/release-contract.js";
import { verifyStageFamily } from "../scripts/release-evidence.js";
import { familyOrder } from "../scripts/promotion-family.js";

test("the earlier embedded origin format is inspection-only", (t) => {
  for (const promoted of [false, true]) {
    const { release } = writerWorld(t, "stage", { promoted });
    const legacy = structuredClone(release);
    legacy.schemaVersion = promoted ? 6 : 5;
    for (const member of legacy.distribution.native)
      member.origin = { artifactDigest: member.origin.binding.artifactDigest };
    assert.equal(verifyManifest(legacy, { historical: true }), legacy);
    assert.throws(() => verifyManifest(legacy), /historical embedded/u);
    const changed = structuredClone(legacy);
    changed.distribution.native[0].origin.artifactDigest = "invalid";
    assert.throws(() => verifyManifest(changed, { historical: true }));
    assert.equal(release.schemaVersion, promoted ? 8 : 7);
    assert.throws(() =>
      verifyManifest(
        { ...legacy, schemaVersion: release.schemaVersion },
        { historical: true },
      ),
    );
  }
});

test("one npm subject binds both independently produced platform trees", (t) => {
  const { release } = writerWorld(t, "stage");
  assert.equal(verifyManifest(release).schemaVersion, 7);
  assert.equal(releasePackages(release).length, 1);
  assert.equal(release.distribution.subjects.length, 1);
  assert.equal(release.distribution.native.length, 2);
  const stage = {
    package: release.package,
    version: release.version,
    integrity: release.archive.integrity,
    stageId: "one-stage",
  };
  verifyStageFamily([stage], release);
  assert.deepEqual(familyOrder({ subjects: [stage] }, release), [stage]);
  assert.throws(() => familyOrder({ subjects: [stage, stage] }, release));
  assert.throws(() => verifyStageFamily([], release));
  assert.throws(() => verifyStageFamily([stage, stage], release));
  for (const change of [
    (record) => delete record.distribution.native[0].origin.binding.checkRunId,
    (record) => record.distribution.native[0].origin.binding.runId++,
    (record) => (record.distribution.native[0].origin.scope = "build-only"),
    (record) =>
      (record.distribution.native[0].origin.files["json-quality.node"] =
        "f".repeat(64)),
    (record) => record.distribution.native.pop(),
    (record) => (record.distribution.native[0] = record.distribution.native[1]),
    (record) => (record.distribution.native[0].directory = "../linux-x64"),
    (record) =>
      (record.distribution.native[1].sourceInputsSha256 = "0".repeat(64)),
    (record) => (record.distribution.native[1].archiveSha256 = "0".repeat(64)),
    (record) =>
      (record.distribution.native[0].artifacts["json-quality.node"].bytes += 1),
    (record) => {
      const entry = record.distribution.native.find(
        (n) => n.platform === "linux-x64",
      );
      delete entry.artifacts["json-quality-engine.so"];
    },
    (record) => record.distribution.native[0].notices.pop(),
    (record) => (record.archive.size = 10_000_001),
    (record) => (record.archive.files[0].size = 20_000_001),
    (record) => (record.schemaVersion = 3),
    (record) => (record.distribution.schemaVersion = 1),
  ]) {
    const invalid = structuredClone(release);
    change(invalid);
    assert.throws(() => verifyManifest(invalid));
  }
});
