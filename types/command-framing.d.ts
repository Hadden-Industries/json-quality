/** Observe framing facts after the event's source and value identities agree. */
export declare function observeFraming(
  /** @type {*} */ source: any,
  /** @type {*} */ event: any,
  /** @type {() => never} */ invalid: () => never,
): void;
/** Validate a terminal against the accumulated framing and parser evidence. */
export declare function verifyFraming(
  /** @type {*} */ source: any,
  /** @type {*} */ event: any,
  /** @type {() => never} */ invalid: () => never,
  /** @type {(() => bigint) | undefined} */ stdinRecordCount?:
    (() => bigint) | undefined,
): void;
