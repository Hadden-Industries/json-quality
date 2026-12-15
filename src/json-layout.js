// SPDX-License-Identifier: AGPL-3.0-only
// Only the native checker admits grammar, keys and numbers. This pass copies
// admitted UTF-8 bytes verbatim except for the four JSON spaces outside strings.
import { capacityError } from "./resource-profile.js";
import { constants } from "node:buffer";
import { setImmediate } from "node:timers/promises";
import { indentWidth } from "./format-options.js";

const quantum = 64 * 1024;
const quote = 0x22,
  backslash = 0x5c,
  comma = 0x2c,
  colon = 0x3a;
const openArray = 0x5b,
  closeArray = 0x5d,
  openObject = 0x7b,
  closeObject = 0x7d;

async function walk(
  /** @type {Buffer} */ input,
  /** @type {number} */ maximum,
  /** @type {ReturnType<typeof import("./execution-deadline.js").createExecutionDeadline>} */ deadline,
  /** @type {Buffer | undefined} */ output,
  compare = false,
) {
  let quoted = false,
    escaped = false,
    searchAt = 0,
    depth = 0,
    previous = 0;
  let offset = 0,
    nextInput = quantum,
    nextOutput = quantum;
  deadline.remaining();
  for (let index = 0; index < input.length; index++) {
    // Whitespace, escaped strings and expanded indentation can each dominate
    // the work. Yield on either stream so cancellation can be delivered.
    if (index >= nextInput || (output && offset >= nextOutput)) {
      await setImmediate();
      deadline.remaining();
      nextInput = index + quantum;
      nextOutput = offset + quantum;
    }
    const byte = input[index];
    if (quoted) {
      // Avoid a view and search for short strings. In a long string, bytes
      // up to the next quote can be copied together unless the run ends in
      // a backslash. Leave those runs to the ordinary escape state machine.
      if (index >= searchAt && !escaped) {
        const stop = output
          ? Math.min(nextInput, index + nextOutput - offset)
          : nextInput;
        const window = input.subarray(index, stop);
        const found = window.indexOf(quote);
        const count = found < 0 ? window.length : found;
        searchAt = index + count + 64;
        if (count && input[index + count - 1] !== backslash) {
          if (offset + count > maximum)
            throw capacityError("transform-output-capacity");
          if (output) input.copy(output, offset, index, index + count);
          offset += count;
          index += count - 1;
          continue;
        }
      }
      if (escaped) escaped = false;
      else if (byte === backslash) escaped = true;
      else if (byte === quote) quoted = false;
    } else {
      if (byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d) {
        // A matching gap consists of spaces, with at most one leading LF.
        // The next token determines the required width and first byte.
        if (compare && byte !== 0x20 && !(byte === 0x0a && index === offset))
          return 0;
        continue;
      }
      const closing = byte === closeObject || byte === closeArray;
      const opening = previous === openObject || previous === openArray;
      if (closing) depth--;
      // A closing delimiter immediately after an opener is an empty container.
      if (
        (closing && !opening) ||
        (opening && !closing) ||
        previous === comma
      ) {
        const end = offset + 1 + depth * indentWidth;
        if (compare && (index !== end || input[offset] !== 0x0a)) return 0;
        if (end >= maximum) throw capacityError("transform-output-capacity");
        if (output) {
          output[offset++] = 0x0a;
          while (end - offset > quantum) {
            output.fill(0x20, offset, offset + quantum);
            offset += quantum;
            await setImmediate();
            deadline.remaining();
          }
          output.fill(0x20, offset, end);
        }
        offset = end;
      } else if (previous === colon) {
        if (compare && input[offset] !== 0x20) return 0;
        if (offset >= maximum) throw capacityError("transform-output-capacity");
        if (output) output[offset] = 0x20;
        offset++;
      }
      if (compare && index !== offset) return 0;
      if (byte === openObject || byte === openArray) depth++;
      quoted = byte === quote;
      if (quoted) searchAt = index + 64;
      previous = byte;
    }
    if (offset >= maximum) throw capacityError("transform-output-capacity");
    if (output) output[offset] = byte;
    offset++;
  }
  deadline.remaining();
  if (compare && offset + 1 !== input.length) return 0;
  if (offset >= maximum) throw capacityError("transform-output-capacity");
  if (output) output[offset] = 0x0a;
  return offset + 1;
}

/** A layout match selects native presentation checking on the original bytes.
 * Only the native terminal can establish whether they are safe JSON.
 */
export async function matchesLayout(
  /** @type {Buffer} */ input,
  /** @type {ReturnType<typeof import("./execution-deadline.js").createExecutionDeadline>} */ deadline,
) {
  return (
    input.at(-1) === 0x0a &&
    (await walk(input, Infinity, deadline, undefined, true)) === input.length
  );
}

/** Measure before reserving or allocating. Replacing ASCII whitespace changes
 * the UTF-8 byte length and UTF-16 code-unit count by exactly the same delta.
 */
export function measureLayout(
  /** @type {Buffer} */ input,
  /** @type {number} */ sourceUnits,
  /** @type {number | null} */ maximumOutputBytes,
  /** @type {ReturnType<typeof import("./execution-deadline.js").createExecutionDeadline>} */ deadline,
) {
  const maximum = Math.min(
    maximumOutputBytes ?? Infinity,
    constants.MAX_LENGTH,
    constants.MAX_STRING_LENGTH + input.length - sourceUnits,
  );
  return walk(input, maximum, deadline, undefined);
}

/** Use the exact reservation established for this immutable, admitted input. */
export async function renderLayout(
  /** @type {Buffer} */ input,
  /** @type {number} */ length,
  /** @type {ReturnType<typeof import("./execution-deadline.js").createExecutionDeadline>} */ deadline,
) {
  deadline.remaining();
  const output = Buffer.alloc(length);
  if ((await walk(input, length, deadline, output)) !== length)
    throw new Error("Inconsistent JSON layout length.");
  return output;
}
