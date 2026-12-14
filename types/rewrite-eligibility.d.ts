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
