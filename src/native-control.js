// SPDX-License-Identifier: AGPL-3.0-only
// Bound control serialization before allocating a wire string or byte buffer.
// JSON serialization remains the platform implementation; payload JSON never
// enters this control path. Native control parsing has its own accounted owner.

/** Charge JSON string contents without constructing the escaped string.
 * Bound the work between quota checks, even for one large value. A valid
 * surrogate pair always belongs to the same block.
 */
export function chargeStringContents(
  /** @type {string} */ value,
  /** @type {(amount: number) => void} */ add,
) {
  let index = 0;
  while (index < value.length) {
    const end = Math.min(index + 4096, value.length);
    let bytes = 0;
    for (; index < end; index++) {
      const code = value.charCodeAt(index);
      if (code >= 32 && code < 128) bytes += code === 34 || code === 92 ? 2 : 1;
      else if (code < 32)
        bytes +=
          code === 8 || code === 9 || code === 10 || code === 12 || code === 13
            ? 2
            : 6;
      else if (code < 2048) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdfff) {
        const next = value.charCodeAt(index + 1);
        if (code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          index++;
        } else bytes += 6;
      } else bytes += 3;
    }
    add(bytes);
  }
}

/** Count compact JSON bytes before choosing a serialization layout. Accessors,
 * custom serialization and cyclic data are not a control contract.
 */
export function measureNativeControl(
  /** @type {*} */ input,
  /** @type {number | null} */ maximum = null,
  /** @type {()=>Error} */ overflow = () => new Error("control-envelope-size"),
) {
  const ceiling = maximum === null ? Infinity : maximum;
  if (maximum !== null && (!Number.isSafeInteger(maximum) || maximum < 1))
    throw new TypeError("Invalid control byte quota.");
  let bytes = 0;
  const ancestors = new Set();
  const add = (/** @type {*} */ amount) => {
    bytes += amount;
    if (bytes > ceiling) throw overflow();
  };
  const string = (/** @type {*} */ value) => {
    add(2);
    // Each code unit costs at least one output byte. Reject giants before scan.
    if (value.length > ceiling - bytes) throw overflow();
    chargeStringContents(value, add);
  };
  const visit = (/** @type {*} */ value, /** @type {*} */ depth) => {
    if (value === null) return add(4);
    if (typeof value === "string") return string(value);
    if (typeof value === "boolean") return add(value ? 4 : 5);
    if (typeof value === "number" && Number.isFinite(value))
      return add(JSON.stringify(value).length);
    if (typeof value !== "object" || ancestors.has(value))
      throw new TypeError("native-control-data");
    const array = Array.isArray(value);
    if (array && Object.getPrototypeOf(value) !== Array.prototype)
      throw new TypeError("native-control-data");
    if (
      !array &&
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    )
      throw new TypeError("native-control-data");
    for (let current = value; current; current = Object.getPrototypeOf(current))
      if (Object.getOwnPropertyDescriptor(current, "toJSON"))
        throw new TypeError("native-control-data");
    ancestors.add(value);
    add(2);
    let count = 0;
    if (array) {
      if (value.length > ceiling - bytes) throw overflow();
      for (let index = 0; index < value.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(
          value,
          String(index),
        );
        if (descriptor && !Object.hasOwn(descriptor, "value"))
          throw new TypeError("native-control-data");
        if (count++) add(1);
        visit(descriptor?.value ?? null, depth + 1);
      }
    } else {
      for (const key in value) {
        if (!Object.hasOwn(value, key)) continue;
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !Object.hasOwn(descriptor, "value"))
          throw new TypeError("native-control-data");
        if (descriptor.value === undefined) continue;
        if (count++) add(1);
        string(key);
        add(1);
        visit(descriptor.value, depth + 1);
      }
    }
    ancestors.delete(value);
  };
  visit(input, 0);
  return bytes;
}

/** Encode plain control data within the fixed protocol envelope. The caller
 * owns the input objects; this boundary bounds its additional transport copies.
 */
export function encodeNativeControl(
  /** @type {*} */ input,
  /** @type {number | null} */ maximum = null,
  /** @type {(()=>Error)|undefined} */ overflow = undefined,
) {
  const bytes = measureNativeControl(input, maximum, overflow);
  const encoded = Buffer.from(JSON.stringify(input));
  if (encoded.length !== bytes) throw new Error("native-control-serialization");
  return encoded;
}
