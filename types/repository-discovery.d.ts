/** Raw Git reads use the selected checkout, without inherited Git directory,
 * replacement, configuration injection or network/lazy-fetch redirection.
 */
export declare function gitReadEnvironment(): {
  GIT_NO_REPLACE_OBJECTS: string;
  GIT_NO_LAZY_FETCH: string;
  GIT_OPTIONAL_LOCKS: string;
  GIT_TERMINAL_PROMPT: string;
};
/** A nested cwd gives Git a valid but partial ls-files inventory. An empty
 * prefix and a positive worktree answer are both required before claiming
 * repository coverage. Compare bounded bytes without parsing a root name. */
export declare function requireWorktreeRoot(
  /** @type {string} */ root: string,
  /** @type {*} */ capacities: any,
  /** @type {*} */ gitExecutable: any,
  /** @type {*} */ signal: any,
  /** @type {number | null | undefined} */ terminationGraceMs?:
    number | null | undefined,
): Promise<void>;
/** Decode one pipe chunk at a time. Each process owns its decoder because a
 * UTF-8 character can span chunks, even when two inventories run concurrently.
 */
export declare function gitRecords(
  /** @type {*} */ executable: any,
  /** @type {*} */ root: any,
  /** @type {*} */ args: any,
  /** @type {*} */ capacities: any,
  /** @type {*} */ signal: any,
  /** @type {{ observation?: import("node:crypto").Hash, include?: (entry: string) => boolean }} */
  {
    observation,
    include,
  }?: {
    observation?: import("node:crypto").Hash;
    include?: (entry: string) => boolean;
  },
): AsyncGenerator<string, void, unknown>;
/** Decode one complete NUL-delimited index record. Both inventory extents
 * reject merge stages and non-file modes before touching the named body.
 * Only a well-formed record can invalidate a prior membership observation. */
export declare function trackedJsonEntry(
  /** @type {string} */ entry: string,
  /** @type {(message: string) => Error} */ invalidMembership?: (
    message: string,
  ) => Error,
): {
  path: string;
  mode: string;
};
/** Discover all required physical sources without retaining a JS inventory.
 * The trusted caller supplies policy matching and a configured native session.
 * Provider inventory closure does not assert that any source has been checked.
 */
export declare function discoverRepositorySources(
  /** @type {*} */ {
    root,
    session,
    contractFor,
    capacities,
    gitExecutable,
    requiredOutputs,
    decide,
    omissions,
    controlStateBytes,
    signal,
  }: any,
): AsyncGenerator<any, void, unknown>;
/** Verify Git index membership and every walked directory remain unchanged.
 * The repository execution owner must finish this and source byte rechecks
 * before publishing overall success; census membership alone is insufficient.
 */
export declare function recheckRepositoryDiscovery(
  /** @type {*} */ {
    root,
    session,
    capacities,
    gitExecutable,
    signal,
    terminationGraceMs,
  }: any,
): Promise<void>;
/** After explicit owned replacements, mtime changes are expected. Re-enumerate
 * every original directory with bounded reads, verify its object identity and
 * every relevant child against the independently closed census. New JSON or
 * unexcluded directories refuse completion; peer bytes are rehashed separately.
 */
export declare function recheckRepositoryWriteDiscovery(
  /** @type {*} */ {
    root,
    session,
    capacities,
    gitExecutable,
    signal,
    terminationGraceMs,
    contractFor,
    decide,
  }: any,
): Promise<void>;
