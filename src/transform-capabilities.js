// SPDX-License-Identifier: AGPL-3.0-only
// Materializing effects have caller-owned quotas independent of scalable
// checking. Transformation-owned workspace has its own reservation in the same
// ledger. Runtime/OS overhead is measured separately; no read/storage selector.
import {
  capacityError,
  resourceDefaults,
  resolveResourceProfile,
  exceedsQuota,
} from "./resource-profile.js";
export const DEFAULT_JSON_TRANSFORM_LIMITS =
  /** @type {{ readonly [K in keyof Required<import("../types/schemas/configuration.js").TransformControls>]: number }} */ (
    resourceDefaults("transformControls")
  );
export function transformResources(
  /** @type {*} */ policy,
  /** @type {*} */ invocation,
) {
  return resolveResourceProfile(
    DEFAULT_JSON_TRANSFORM_LIMITS,
    policy,
    invocation,
  );
}

/** Refuse before a UTF-8 body copy or formatter/parser is created. */
export function admitTransformSource(
  /** @type {*} */ text,
  /** @type {*} */ controls = DEFAULT_JSON_TRANSFORM_LIMITS,
) {
  if (typeof text !== "string" || !text.isWellFormed())
    throw new TypeError(
      "Transformation requires well-formed UTF-16 source text.",
    );
  const maximum = controls.maximumSourceBytes;
  if (exceedsQuota(text.length, maximum))
    throw capacityError("transform-source-capacity");
  const bytes = Buffer.byteLength(text);
  if (exceedsQuota(bytes, maximum))
    throw capacityError("transform-source-capacity");
  return bytes;
}

/** Reserve writer-owned UTF-16 text, UTF-8 copies and bounded patch metadata before
 * either grows. At most one change can occupy four original source bytes; the
 * independent change ceiling also remains in force. Native read leases retain
 * their separate allocation owner. V8/OS overhead is measured
 * separately from this deliberately conservative managed bookkeeping.
 */
export function transformWorkspaceReservation(
  /** @type {*} */ sourceBytes,
  /** @type {*} */ controls = DEFAULT_JSON_TRANSFORM_LIMITS,
) {
  if (
    !Number.isSafeInteger(sourceBytes) ||
    sourceBytes < 0 ||
    exceedsQuota(sourceBytes, controls.maximumSourceBytes)
  )
    throw capacityError("transform-source-capacity");
  const reservation =
    sourceBytes * 16 +
    Math.min(
      controls.maximumNormalizationChanges ?? Infinity,
      Math.floor(sourceBytes / 4),
    ) *
      512 +
    65536;
  if (!Number.isSafeInteger(reservation))
    throw new Error("transform-workspace-representation");
  return reservation;
}

/** Retain the established admission envelope for source and indexed values.
 * Expanded indentation can exceed it. Cover both UTF-8 buffers and the
 * worst-case two-byte strings before allocating the measured output.
 */
export function formatWorkspaceReservation(
  /** @type {*} */ sourceBytes,
  indexedValues = 0,
  /** @type {*} */ controls = DEFAULT_JSON_TRANSFORM_LIMITS,
  outputBytes = 0,
) {
  if (
    !Number.isSafeInteger(sourceBytes) ||
    sourceBytes < 0 ||
    exceedsQuota(sourceBytes, controls.maximumSourceBytes) ||
    !Number.isSafeInteger(indexedValues) ||
    indexedValues < 0 ||
    !Number.isSafeInteger(outputBytes) ||
    outputBytes < 0
  )
    throw capacityError("transform-workspace-capacity");
  const bytes = Math.max(
    sourceBytes * 24 + indexedValues * 4096 + 8388608,
    3 * (sourceBytes + outputBytes) + 65536,
  );
  if (!Number.isSafeInteger(bytes))
    throw capacityError("transform-workspace-capacity");
  return bytes;
}

/** Internal materialized transform lease within an existing execution. The
 * caller retains the working reservation until it has stored/consumed the
 * output and stopped using the borrowed text. Capture metadata remains stable.
 */
export function retainedTransformResult(
  /** @type {*} */ text,
  /** @type {*} */ capture,
  /** @type {*} */ releaseOwner,
  /** @type {*} */ normalizationChanges = [],
) {
  let released = false,
    releasing;
  return Object.freeze({
    capture: Object.freeze({ ...capture }),
    get normalizationChanges() {
      if (released) throw new Error("released-transform");
      return normalizationChanges;
    },
    get text() {
      if (released) throw new Error("released-transform");
      return text;
    },
    async release() {
      if (released) return;
      releasing ??= releaseOwner();
      try {
        await releasing;
        text = undefined;
        normalizationChanges = undefined;
        released = true;
      } catch (error) {
        releasing = undefined;
        throw error;
      }
    },
  });
}
