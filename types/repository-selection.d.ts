/** Discovery and the CLI can hold distinct reservations across an omission
 * event. Preserve any other owner's live charge on both growth and release. */
export declare function adjustDiscoveryReservation(
  /** @type {*} */ session: any,
  /** @type {bigint} */ delta: bigint,
): Promise<void>;
/** Validate only the new profile. Legacy exception selectors keep their own
 * grammar. Reserve the compiled segments before building an operation's index.
 * @param {readonly string[]} patterns
 */
export declare function exclusionReservation(
  patterns: readonly string[],
): bigint;
/** Adapt Markdown Quality's ordered path and ancestor decision to the JSON
 * grammar. A winning pattern explains one omission, even on overlap.
 * @param {readonly string[]} patterns
 * @param {()=>void} [checkpoint]
 */
export declare function createPathDecision(
  patterns: readonly string[],
  checkpoint?: () => void,
): (
  /** @type {string} */ path: string,
  directory?: boolean,
) => Readonly<{
  pattern: string;
  matchedPath: string;
}> | null;
export type PathDecision = ReturnType<typeof createPathDecision>;
/** @typedef {ReturnType<typeof createPathDecision>} PathDecision */
/** @param {PathDecision | undefined} decide
 * @param {string} path
 * @param {string} role
 * @param {"rewrite-protected"} [code]
 */
export declare function requireIncluded(
  decide: PathDecision | undefined,
  path: string,
  role: string,
  code?: "rewrite-protected",
): void;
/** An exact policy obligation cannot disappear under a pruned directory.
 * @param {import("./api-types.js").ReadonlyJsonQualityPolicy} policy
 * @param {()=>void} checkpoint
 */
export declare function repositorySelection(
  policy: import("./api-types.js").ReadonlyJsonQualityPolicy,
  checkpoint: () => void,
):
  | ((
      path: string,
      directory?: boolean,
    ) => Readonly<{
      pattern: string;
      matchedPath: string;
    }> | null)
  | undefined;
/** Keep counts for the initial discovery only. A prune says nothing about
 * unobserved descendants. The core owns membership and provider closure.
 */
export declare class ExclusionReport {
  #private;
  /** @param {string} path @param {NonNullable<ReturnType<PathDecision>>} match @param {boolean} tracked */
  source(
    path: string,
    match: NonNullable<ReturnType<PathDecision>>,
    tracked: boolean,
  ): {
    pattern: string;
    matchedPath: string;
    type: string;
    path: string;
    tracked: boolean;
  };
  /** @param {string} path @param {NonNullable<ReturnType<PathDecision>>} match */
  directory(
    path: string,
    match: NonNullable<ReturnType<PathDecision>>,
  ): {
    pattern: string;
    matchedPath: string;
    type: string;
    path: string;
  };
  /** @param {*} session @param {string} memberCount */
  complete(
    session: any,
    memberCount: string,
  ): Promise<{
    excludedSourceCount: string;
    prunedDirectoryCount: string;
  }>;
}
