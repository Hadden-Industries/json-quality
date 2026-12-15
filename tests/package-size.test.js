// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { verifyPackageSize } from "../scripts/package-size.js";

test("the two archive ceilings are inclusive and independent", () => {
  const files = [{ size: 12_500_000 }, { size: 7_500_000 }];
  assert.deepEqual(verifyPackageSize(10_000_000, files), {
    compressedBytes: 10_000_000,
    unpackedBytes: 20_000_000,
  });
  assert.throws(() => verifyPackageSize(10_000_001, files), /compressed/u);
  assert.throws(
    () => verifyPackageSize(1, [...files, { size: 1 }]),
    /unpacked/u,
  );
  assert.throws(() => verifyPackageSize(1, [{ size: -1 }]), /member/u);
  assert.throws(() => verifyPackageSize(1, files, 19_999_999), /inventory/u);
});
