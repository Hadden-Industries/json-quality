/** Internal CLI route only. Keep the decisive event until native cleanup and
 * every pending source, policy and permission observation have settled. */
export declare function rewriteSelectedFiles(
  /** @type {*} */ {
    operation,
    files: supplied,
    dryRun,
    transformControls,
    ...input
  }: any,
  /** @type {((event:any)=>bigint)|undefined} */ evidenceGrowth?:
    ((event: any) => bigint) | undefined,
): AsyncGenerator<
  import("../types/schemas/event.js").JsonQualityEvent,
  void,
  unknown
>;
