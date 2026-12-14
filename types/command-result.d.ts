/** Only final command records have an exit status. Intermediate source
 * terminals and repository preflights are interpreted by the stream owner. */
export declare function outcomeExit(/** @type {*} */ event: any): 0 | 1 | 2;
/** Check streaming evidence against the caller's original request. Keep
 * counters and one source identity, never a repository-sized event collection.
 * The producer calls accept after validation and before delivery. A consumer
 * must also reconcile the real child status and EOF through finish. */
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
