// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Measure the clean minimal installation, including npm metadata and shims.
 * The cache is external and symlinks do not add another copy of their targets.
 */
export function installedFootprint(root) {
  let bytes = 0;
  for (const entry of readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    bytes += lstatSync(join(entry.parentPath, entry.name)).size;
    assert.ok(Number.isSafeInteger(bytes));
  }
  return { bytes, targetBytes: 25_000_000, withinTarget: bytes <= 25_000_000 };
}

/** Release budgets apply to the entire two-platform package in decimal bytes. */
export const maximumCompressedBytes = 10_000_000;
export const maximumUnpackedBytes = 20_000_000;

export function verifyPackageSize(compressedBytes, files, declaredBytes) {
  assert.ok(
    Number.isSafeInteger(compressedBytes) &&
      compressedBytes > 0 &&
      compressedBytes <= maximumCompressedBytes,
    "Invalid compressed package length or compressed size exceeds 10 MB",
  );
  let unpackedBytes = 0;
  for (const { size } of files) {
    assert.ok(Number.isSafeInteger(size) && size >= 0, "Invalid member size");
    unpackedBytes += size;
    assert.ok(
      unpackedBytes <= maximumUnpackedBytes,
      "Package unpacked size exceeds 20 MB",
    );
  }
  if (declaredBytes !== undefined)
    assert.equal(
      unpackedBytes,
      declaredBytes,
      "Package inventory size differs",
    );
  return { compressedBytes, unpackedBytes };
}
