/** Exact regular-file observation from a BigInt Stats result. Descriptor and
 * pathname are compared independently; bytes alone cannot admit a replacement.
 */
export declare function sourceObservation(/** @type {*} */ stat: any): string;
/** Serialize one ordered physical identity for a bulk SHA-256 comparison.
 * The repository path contract excludes NUL, as do the hash and length. */
export declare function physicalIdentity(
  /** @type {string} */ path: string,
  /** @type {string} */ sha256: string,
  /** @type {string} */ byteLength: string,
): string;
