/** Read access metadata during batch admission, only for changed destinations. */
export declare function preflightReplacementAccess(
  /** @type {*} */ { root, member, binding }: any,
): void;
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
