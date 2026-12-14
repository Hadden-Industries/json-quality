/** Only final command records have an exit status. Intermediate source
 * terminals and repository preflights are interpreted by the stream owner. */
export declare function outcomeExit(/** @type {*} */ event: any): 0 | 1 | 2;
/** Check stream order and correlations against one request. Original quality
 * needs a lookup only for findings or a failed assessment that can be replaced. */
export declare function commandEvidence(
  /** @type {*} */ {
    operation,
    root,
    cohortVersion,
    requestId,
    kind,
    policy,
    selectionBasis,
    dryRun,
    files,
    stdinPath,
    stdinFormat,
    stdinIdentity,
    stdinRecordCount,
    stdinExpected,
    stdinPresentation,
    stdinNormalization,
    stdinNfcExempt,
    transformControls,
    hasLogicalProviders,
    hasNativeProviders,
    qualification,
  }: any,
): {
  reservationGrowth(
    /** @type {*} */ event: any,
    /** @type {*} */ policyControls?: any,
  ): bigint;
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
