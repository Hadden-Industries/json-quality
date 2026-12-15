/** Commit to the complete sequence before preview delivery. Length framing
 * keeps pointers containing separators distinct, including escaped NULs. */
export declare function normalizationSequence(): {
  add(/** @type {*} */ change: any): void;
  digest: () => string;
};
/** Exact regular-file observation from a BigInt Stats result. Descriptor and
 * pathname are compared independently; bytes alone cannot admit a replacement.
 */
export declare function sourceObservation(/** @type {*} */ stat: any): string;
/** Before opening a selected path only older Windows pathname stats may
 * report zero instead of the actual volume. All other fields must match. */
export declare function matchesSelectedDescriptor(
  /** @type {string} */ admitted: string,
  /** @type {string} */ opened: string,
  platform?: NodeJS.Platform,
): boolean;
/** Serialize one ordered physical identity for a bulk SHA-256 comparison.
 * The repository path contract excludes NUL, as do the hash and length. */
export declare function physicalIdentity(
  /** @type {string} */ path: string,
  /** @type {string} */ sha256: string,
  /** @type {string} */ byteLength: string,
): string;
