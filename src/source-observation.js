// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";

/** Commit to the complete sequence before preview delivery. Length framing
 * keeps pointers containing separators distinct, including escaped NULs. */
export function normalizationSequence() {
  const hash = createHash("sha256");
  return {
    add(/** @type {*} */ change) {
      for (const value of [
        change.sourceByteOffset,
        change.rawByteLength,
        change.valueKind,
        change.pointer,
        change.decodedByteLength,
        change.decodedSha256,
        change.normalizedByteLength,
        change.normalizedSha256,
      ])
        hash
          .update(String(Buffer.byteLength(value)))
          .update(":")
          .update(value);
    },
    digest: () => hash.digest("hex"),
  };
}

/** Exact regular-file observation from a BigInt Stats result. Descriptor and
 * pathname are compared independently; bytes alone cannot admit a replacement.
 */
export function sourceObservation(/** @type {*} */ stat) {
  if (!stat.isFile() || stat.isSymbolicLink())
    throw new Error("Nonregular source observation.");
  return [
    stat.dev,
    stat.ino,
    stat.size,
    stat.mtimeNs,
    stat.ctimeNs,
    stat.mode,
  ].join(":");
}

/** Serialize one ordered physical identity for a bulk SHA-256 comparison.
 * The repository path contract excludes NUL, as do the hash and length. */
export function physicalIdentity(
  /** @type {string} */ path,
  /** @type {string} */ sha256,
  /** @type {string} */ byteLength,
) {
  return path + "\0" + sha256 + "\0" + byteLength + "\0";
}
