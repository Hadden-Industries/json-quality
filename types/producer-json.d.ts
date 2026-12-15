export declare const DEFAULT_JSON_PRODUCER_LIMITS: Readonly<{
  maximumEncodedBytes: number;
}>;
/** Admit plain JSON data without evaluating accessors/custom serialization or
 * accepting native JSON.stringify's lossy unsupported-value conversions. Input
 * objects and reflection metadata belong to the producer; this helper does not
 * promise scalable traversal of a pre-existing JavaScript object graph.
 */
export declare function prepareProducerSource(
  /** @type {*} */ value: any,
  /** @type {*} */ producerControls: any,
  /** @type {*} */ transformControls?: any,
  format?: boolean,
): {
  text: string;
  compactBytes: number;
};
/** Compact serialization with the same producer admission and byte quota. */
export declare function serializeProducerJson(
  /** @type {*} */ value: any,
  /** @type {*} */ producerControls: any,
  /** @type {*} */ transformControls?: any,
): string;
