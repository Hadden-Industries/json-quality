/** A layout match selects native presentation checking on the original bytes.
 * Only the native terminal can establish whether they are safe JSON.
 */
export declare function matchesLayout(
  /** @type {Buffer} */ input: Buffer,
  /** @type {ReturnType<typeof import("./execution-deadline.js").createExecutionDeadline>} */ deadline: ReturnType<
    typeof import("./execution-deadline.js").createExecutionDeadline
  >,
): Promise<boolean>;
/** Measure before reserving or allocating. Replacing ASCII whitespace changes
 * the UTF-8 byte length and UTF-16 code-unit count by exactly the same delta.
 */
export declare function measureLayout(
  /** @type {Buffer} */ input: Buffer,
  /** @type {number} */ sourceUnits: number,
  /** @type {number | null} */ maximumOutputBytes: number | null,
  /** @type {ReturnType<typeof import("./execution-deadline.js").createExecutionDeadline>} */ deadline: ReturnType<
    typeof import("./execution-deadline.js").createExecutionDeadline
  >,
): Promise<number>;
/** Use the exact reservation established for this immutable, admitted input. */
export declare function renderLayout(
  /** @type {Buffer} */ input: Buffer,
  /** @type {number} */ length: number,
  /** @type {ReturnType<typeof import("./execution-deadline.js").createExecutionDeadline>} */ deadline: ReturnType<
    typeof import("./execution-deadline.js").createExecutionDeadline
  >,
): Promise<Buffer<ArrayBuffer>>;
