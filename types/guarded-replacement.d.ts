/** Read access metadata during batch admission, only for changed destinations. */
export declare function preflightReplacementAccess(
  /** @type {*} */ { root, member, binding }: any,
): void;
/** Rehearse ownership and access transfer on one empty, private, disposable
 * sibling. Reading the destination cannot prove the OS will permit the
 * transfer. No candidate bytes or destination rename belong to this probe. */
export declare function proveReplacementAccess(
  /** @type {*} */ { root, member, binding }: any,
): Promise<void>;
/** Stage an admitted candidate privately. Verify file identity, bytes and
 * supported access metadata across the per-file rename. Callers own batch
 * admission and accounting. Hostile path substitution between observations
 * remains outside the repository writer's supported concurrency model.
 */
export declare function replaceObservedSource(
  /** @type {*} */ {
    root,
    member,
    candidate,
    chunks,
    signal,
    transformControls,
    binding,
    beforeRename,
    onRenameAttempt,
  }: any,
): Promise<{
  path: any;
  byteLength: any;
  sha256: any;
  observation: any;
}>;
