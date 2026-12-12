export declare const DEFAULT_JSON_TRANSFORM_LIMITS: {
  readonly [
    K in keyof Required<
      import("../types/schemas/configuration.js").TransformControls
    >
  ]: number;
};
export declare function transformResources(
  /** @type {*} */ policy: any,
  /** @type {*} */ invocation: any,
): any;
/** Refuse before a UTF-8 body copy or formatter/parser is created. */
export declare function admitTransformSource(
  /** @type {*} */ text: any,
  /** @type {*} */ controls?: any,
): number;
/** Reserve writer-owned UTF-16 text, UTF-8 copies and bounded patch metadata before
 * either grows. At most one change can occupy four original source bytes; the
 * independent change ceiling also remains in force. Native read leases retain
 * their separate allocation owner. V8/OS overhead is measured
 * separately from this deliberately conservative managed bookkeeping.
 */
export declare function transformWorkspaceReservation(
  /** @type {*} */ sourceBytes: any,
  /** @type {*} */ controls?: any,
): number;
/** Retain the established admission envelope for source and indexed values.
 * Expanded indentation can exceed it. Cover both UTF-8 buffers and the
 * worst-case two-byte strings before allocating the measured output.
 */
export declare function formatWorkspaceReservation(
  /** @type {*} */ sourceBytes: any,
  indexedValues?: number,
  /** @type {*} */ controls?: any,
  outputBytes?: number,
): number;
/** Internal materialized transform lease within an existing execution. The
 * caller retains the working reservation until it has stored/consumed the
 * output and stopped using the borrowed text. Capture metadata remains stable.
 */
export declare function retainedTransformResult(
  /** @type {*} */ text: any,
  /** @type {*} */ capture: any,
  /** @type {*} */ releaseOwner: any,
  /** @type {*} */ normalizationChanges?: any,
): Readonly<{
  capture: any;
  readonly normalizationChanges: any;
  readonly text: any;
  release(): Promise<void>;
}>;
