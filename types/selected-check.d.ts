/** Private verified-component seam shared with policy-aware virtual input.
 * No source bodies or complete repository inventories are opened here.
 * @returns {Promise<any>}
 */
export declare function openSelectedExecution(
  /** @type {*} */ input: any,
  /** @type {*} */ component?: any,
): Promise<any>;
/** Reserve and snapshot a whole literal batch, then establish exact physical
 * names before opening any selected body. Checks intentionally allow excluded reads. */
export declare function observeSelectedFiles(
  /** @type {*} */ owner: any,
  /** @type {*} */ suppliedFiles: any,
  /** @type {((names:Set<string>)=>void)|undefined} */ authorize?:
    ((names: Set<string>) => void) | undefined,
): Promise<{
  files: any;
  members: {
    path: any;
    observation: string;
    byteLength: string;
  }[];
}>;
/** Internal identified-component test/composition seam, never a package export. */
export declare function checkSelectedFiles(
  /** @type {*} */ input: any,
  /** @type {*} */ component?: any,
): AsyncGenerator<
  import("../types/schemas/event.js").JsonQualityEvent,
  void,
  unknown
>;
/** Check only the explicitly selected physical sources under root policy.
 * This operation never certifies complete repository acceptance.
 * @param {import("./api-types.js").FileCheckOptions} options
 * @returns {AsyncGenerator<import("./api-types.js").JsonQualityEvent>}
 */
export declare function checkJsonFiles(
  options: import("./api-types.js").FileCheckOptions,
): AsyncGenerator<import("./api-types.js").JsonQualityEvent>;
