export declare function resourceDefaults(
  /** @type {string} */ name: string,
): Readonly<{
  [k: string]: any;
}>;
/** Null is the only unlimited sentinel; representation failures remain errors. */
export declare function exceedsQuota(
  /** @type {*} */ value: any,
  /** @type {*} */ maximum: any,
): boolean;
export declare function minimumQuota(
  /** @type {(number | null)[]} */ ...values: (number | null)[]
): number | null;
export declare function resolveResourceProfile(
  /** @type {Record<string, number>} */ defaults: Record<string, number>,
  /** @type {*} */ policy: any,
  /** @type {*} */ invocation: any,
): any;
/** Classify an actual owner code without searching exception text. */
export declare function isCapacityCode(
  /** @type {string} */ code: string,
): boolean;
/** Preserve a quota's stable identity through CLI and SDK delivery. */
export declare function capacityError(
  /** @type {string} */ code: string,
): Error & {
  code: string;
};
