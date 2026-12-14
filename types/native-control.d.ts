/** Charge JSON string contents without constructing the escaped string.
 * Bound the work between quota checks, even for one large value. A valid
 * surrogate pair always belongs to the same block.
 */
export declare function chargeStringContents(
  /** @type {string} */ value: string,
  /** @type {(amount: number) => void} */ add: (amount: number) => void,
): void;
/** Count compact JSON bytes before choosing a serialization layout. Accessors,
 * custom serialization and cyclic data are not a control contract.
 */
export declare function measureNativeControl(
  /** @type {*} */ input: any,
  /** @type {number | null} */ maximum?: number | null,
  /** @type {()=>Error} */ overflow?: () => Error,
): number;
/** Encode plain control data within the fixed protocol envelope. The caller
 * owns the input objects; this boundary bounds its additional transport copies.
 */
export declare function encodeNativeControl(
  /** @type {*} */ input: any,
  /** @type {number | null} */ maximum?: number | null,
  /** @type {(()=>Error)|undefined} */ overflow?: (() => Error) | undefined,
): Buffer<ArrayBuffer>;
