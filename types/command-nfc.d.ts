export declare function ordinaryNfcFinding(
  /** @type {*} */ event: any,
): boolean;
/** Reserve the page and its index before accepting its first token. */
export declare function tokenReservation(
  /** @type {*} */ source: any,
  /** @type {*} */ event: any,
): 0n | 1280n;
export declare function observeNfcFinding(
  /** @type {*} */ source: any,
  /** @type {*} */ event: any,
  /** @type {bigint} */ value: bigint,
  /** @type {() => never} */ invalid: () => never,
): void;
export declare function observeNfcChange(
  /** @type {*} */ candidate: any,
  /** @type {*} */ event: any,
  /** @type {() => never} */ invalid: () => never,
): void;
/** JSON.stringify uses a two-byte short escape or a six-byte Unicode escape
 * for a single escaped control. Use as many five-byte increments as possible
 * to find the minimum number of escaped bytes needed by the whole candidate. */
export declare function possibleNfcSize(
  /** @type {*} */ candidate: any,
): boolean;
