/** Only final command records have an exit status. Intermediate source
 * terminals and repository preflights are interpreted by the stream owner. */
export declare function outcomeExit(/** @type {*} */ event: any): 0 | 1 | 2;
/** Check stream order and correlations against one request. Memory is bounded
 * by the original named request, a single open source and incremental hashes.
 * The native cursor emits paths in byte order, except the policy is written
 * last. Keep only that policy tuple out of order when checking bulk effects. */
export declare function commandEvidence(
  /** @type {*} */ {
    operation,
    requestId,
    kind,
    policy,
    selectionBasis,
    dryRun,
    files,
    qualification,
  }: any,
): {
  accept(/** @type {unknown} */ event: unknown): void;
  finish(
    /** @type {{status:number|null,complete:boolean}} */ {
      status,
      complete,
    }: {
      status: number | null;
      complete: boolean;
    },
  ): any;
};
