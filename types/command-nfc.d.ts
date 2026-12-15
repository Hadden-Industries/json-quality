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
