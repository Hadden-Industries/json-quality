/** A policy repair must be readable under the same bootstrap byte ceiling. */
export declare function requirePolicyRewriteBytes(
  /** @type {string} */ path: string,
  /** @type {number|string} */ byteLength: number | string,
  /** @type {number|null} */ maximumBytes: number | null,
  /** @type {"input"|"candidate"} */ stage: "input" | "candidate",
): void;
/** Formatting preserves parsed policy. Changing its decoded identities needs
 * a deliberate edit rather than a normalization repair. */
export declare function requirePolicyRewriteCandidate(
  /** @type {string} */ path: string,
  /** @type {string} */ operation: string,
  /** @type {string} */ original: string,
  /** @type {string} */ candidate: string,
  /** @type {number|null} */ maximumBytes: number | null,
): void;
/** A path may be protected by the owning container's policy, even when the
 * document's own contract appears writable. */
export declare function requireIndependentTargets(
  /** @type {*} */ policy: any,
  /** @type {Set<string>} */ names: Set<string>,
): void;
/** Explain a local, policy-owned refusal without querying Git or a provider.
 * Callers separately establish physical membership, spelling, exclusions and
 * provider authority. Ancestor rules deliberately use untracked semantics. */
export declare function localProtection(
  /** @type {string} */ path: string,
  /** @type {*} */ contract: any,
  /** @type {(directory:string)=>any} */ directoryContract: (
    directory: string,
  ) => any,
  /** @type {string} */ operation: string,
): "preserved" | "protected" | "stream" | null;
