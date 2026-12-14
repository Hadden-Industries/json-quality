/** Resolve ignores before selected capture and at each final permission check. */
export declare function assertNotIgnored(
  /** @type {string} */ root: string,
  /** @type {*} */ execution: any,
  /** @type {AsyncIterable<string>} */ names: AsyncIterable<string>,
  /** @type {*} */ gitExecutable: any,
  /** @type {(path:string)=>Error} */ refusal: (path: string) => Error,
): Promise<void>;
/** Internal effect owner for one closed physical or repository census. It
 * never collects file bodies/candidates in JS. Policy is formatted last so its
 * frozen observation governs every earlier effect. Failure reports confirmed
 * writes and an uncertain current path; no batch-atomicity claim is made.
 */
export declare function rewritePhysicalSources(
  /** @type {*} */ execution: any,
  /** @type {*} */ { root, gitExecutable }: any,
  /** @type {*} */ operation: any,
  /** @type {*} */ options?: any,
): AsyncGenerator<any, void, unknown>;
