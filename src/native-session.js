// SPDX-License-Identifier: AGPL-3.0-only
// Internal Node-API transport for the single shared native service. Public API
// and protocol use the same cohort; no alternate checker.
import { encodeNativeControl } from "./native-control.js";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };
import { resourceDefaults } from "./resource-profile.js";

const frameBytes = 65536,
  headerBytes = 5,
  exchangeBytes = 2 * (frameBytes + headerBytes),
  replyDecoder = new TextDecoder("utf-8", { fatal: true });

function writeHeader(
  /** @type {Buffer} */ target,
  /** @type {number} */ offset,
  /** @type {string} */ kind,
  /** @type {number} */ length,
) {
  target[offset] = kind.charCodeAt(0);
  target.writeUInt32LE(length, offset + 1);
}

/** Encode one bounded wire frame, without accepting payload data as control. */
export function nativeFrame(
  /** @type {*} */ kind,
  /** @type {Buffer<ArrayBufferLike>} */ body = Buffer.alloc(0),
) {
  if (!Buffer.isBuffer(body) || body.length > frameBytes)
    throw new Error("native-frame-capacity");
  const result = Buffer.allocUnsafe(headerBytes + body.length);
  writeHeader(result, 0, kind, body.length);
  body.copy(result, headerBytes);
  return result;
}

/** Decode at most two complete bounded response frames from a native exchange. */
export function decodeNativeFrames(
  /** @type {*} */ bytes,
  fragmentedJson = false,
) {
  if (!Buffer.isBuffer(bytes) || bytes.length > exchangeBytes)
    throw new Error("native-response-capacity");
  const /** @type {any[]} */ result = [];
  for (let offset = 0; offset < bytes.length;) {
    if (result.length >= 2 || offset + headerBytes > bytes.length)
      throw new Error("native-response-boundary");
    const kind = String.fromCharCode(bytes[offset]),
      length = bytes.readUInt32LE(offset + 1);
    if (
      !["J", "j", "D"].includes(kind) ||
      length > frameBytes ||
      offset + headerBytes + length > bytes.length
    )
      throw new Error("native-response-boundary");
    const body = bytes.subarray(
      offset + headerBytes,
      offset + headerBytes + length,
    );
    result.push({
      kind,
      value:
        kind === "J" && !fragmentedJson
          ? JSON.parse(replyDecoder.decode(body))
          : body,
    });
    offset += headerBytes + length;
  }
  return result;
}

// Pack a finite writer input in protocol order. The worker applies each
// frame separately, including the normal request, source and reply quotas.
function captureBatch(/** @type {Buffer} */ body, /** @type {Buffer} */ input) {
  const size = body.length + input.length + 3 * headerBytes;
  if (
    input.length > frameBytes ||
    body.length > frameBytes ||
    size > exchangeBytes
  )
    return undefined;
  const batch = Buffer.allocUnsafe(size);
  writeHeader(batch, 0, "c", body.length);
  body.copy(batch, headerBytes);
  const offset = headerBytes + body.length;
  writeHeader(batch, offset, "B", input.length);
  input.copy(batch, offset + headerBytes);
  writeHeader(batch, size - headerBytes, "F", 0);
  return batch;
}

function capturedSource(/** @type {*} */ ready, /** @type {*} */ frame) {
  const result = frame?.value;
  if (
    ready?.type !== "source-ready" ||
    typeof ready.source !== "string" ||
    frame?.kind !== "J" ||
    result?.type !== "source-captured" ||
    result.source !== ready.source ||
    result.requestId !== ready.requestId
  )
    throw new Error("native-source-capture-response");
  return result;
}

/** One configured execution, with serialized bounded exchanges and explicit
 * cleanup. The component has already passed the acquisition/identity boundary.
 * Inputs must cooperate with cancellation; close settles started work first.
 */
export class NativeSession {
  #binding;
  #handle;
  #owner;
  #sequence = 0n;
  /** @type {number | null} */ #maximumControlBytes = 4096;
  /** @type {number | null} */ #maximumReplyBytes =
    resourceDefaults("capacityLimits").maxToolOutputBytes;
  /** @type {*} */ #pending;
  /** @type {*} */ #closing;
  #closed = false;
  #released = false;
  constructor(/** @type {*} */ component, /** @type {*} */ scratch) {
    this.#binding = component.binding;
    this.#handle = this.#binding.create(scratch);
    try {
      const frames = decodeNativeFrames(this.#binding.hello(this.#handle));
      this.hello = Object.freeze(frames[0]?.value);
      const manifest = component.manifest;
      if (
        frames.length !== 1 ||
        frames[0].kind !== "J" ||
        this.hello?.protocolVersion !== cohort.nativeProtocolVersion ||
        this.hello.sourceInputsSha256 !== manifest.sourceInputsSha256 ||
        this.hello.icu !== manifest.components.icuVersion ||
        this.hello.unicode !== manifest.components.unicodeVersion ||
        this.hello.sqlite !== manifest.components.sqliteVersion ||
        !/^[a-f0-9]{32}$/u.test(this.hello.owner)
      )
        throw new Error("native-session-cohort");
      this.#owner = this.hello.owner;
    } catch (error) {
      this.#binding.release(this.#handle);
      this.#closed = true;
      throw error;
    }
  }
  /** @template T
   * @param {() => T | Promise<T>} operation
   * @returns {Promise<T>}
   */
  #exclusive(operation) {
    if (this.#closed || this.#closing)
      return Promise.reject(new Error("closed-session"));
    if (this.#pending)
      return Promise.reject(new Error("concurrent-native-request"));
    const pending = Promise.resolve().then(operation);
    this.#pending = pending;
    return pending.finally(() => {
      if (this.#pending === pending) this.#pending = undefined;
    });
  }
  #request(/** @type {*} */ command, /** @type {*} */ fields) {
    for (const key of ["protocolVersion", "owner", "requestId", "command"])
      if (Object.hasOwn(fields, key))
        throw new TypeError("reserved-native-envelope-field");
    const requestId = String(++this.#sequence),
      body = encodeNativeControl(
        {
          ...fields,
          protocolVersion: cohort.nativeProtocolVersion,
          owner: this.#owner,
          requestId,
          command,
        },
        this.#maximumControlBytes,
      );
    return { requestId, body };
  }
  async #command(
    /** @type {{requestId: string, body: Buffer}} */ { requestId, body },
  ) {
    let frames;
    for (let offset = 0; offset < body.length; offset += frameBytes)
      frames = decodeNativeFrames(
        await this.#binding.exchange(
          this.#handle,
          nativeFrame(
            offset + frameBytes < body.length ? "C" : "c",
            body.subarray(offset, offset + frameBytes),
          ),
        ),
      );
    if (!frames) throw new Error("native-response-boundary");
    if (frames[0]?.kind === "j") {
      const parts = [];
      let length = 0;
      while (true) {
        if (
          frames.length !== 1 ||
          !["j", "J"].includes(frames[0].kind) ||
          !Buffer.isBuffer(frames[0].value)
        )
          throw new Error("native-fragment-boundary");
        const part = frames[0].value;
        length += part.length;
        if (
          this.#maximumReplyBytes !== null &&
          length > this.#maximumReplyBytes
        )
          throw new Error("native-response-byte-capacity");
        parts.push(part);
        if (frames[0].kind === "J") break;
        frames = decodeNativeFrames(
          await this.#binding.exchange(this.#handle, nativeFrame("R")),
          true,
        );
      }
      const value = JSON.parse(
        replyDecoder.decode(Buffer.concat(parts, length)),
      );
      frames = [{ kind: "J", value }];
    }
    const result = frames.find(({ kind }) => kind === "J")?.value;
    if (result?.requestId !== requestId)
      throw new Error("native-response-request");
    if (result.type === "request-refused") {
      const /** @type {NodeJS.ErrnoException} */ error = new Error(result.code);
      error.code = result.code;
      throw error;
    }
    return { result, data: frames.find(({ kind }) => kind === "D")?.value };
  }
  command(/** @type {*} */ command, /** @type {*} */ fields = {}) {
    return this.#exclusive(() => this.#command(this.#request(command, fields)));
  }
  async configure(/** @type {*} */ resources = {}) {
    const configured = await this.command("configure", resources);
    const maximum = configured.result.resources.admission.maxRequestBytes;
    // Always retain enough envelope space for the quota-exempt close command;
    // the native service still admits every ordinary request against its quota.
    this.#maximumControlBytes =
      maximum === null ? null : Math.max(4096, Number(maximum));
    const replyMaximum =
      configured.result.resources.admission.maxToolOutputBytes;
    this.#maximumReplyBytes =
      replyMaximum === null ? null : Number(replyMaximum);
    return configured;
  }
  capture(
    /** @type {*} */ input,
    /** @type {*} */ contract = {},
    /** @type {*} */ {
      includeValueEvents = false,
      retainValues = includeValueEvents,
      identity,
      sourceKind,
      transformOf,
    } = {},
  ) {
    return this.#exclusive(async () => {
      const request = this.#request(
        transformOf === undefined ? "begin-source" : "begin-source-transform",
        {
          parentSource: transformOf,
          contract,
          includeValueEvents,
          retainValues,
          identity,
          sourceKind,
        },
      );
      // Only a writer-owned Buffer is already in hand. Never pull a stream
      // until the native service has admitted its contract and identity.
      if (Buffer.isBuffer(input)) {
        const batch = captureBatch(request.body, input);
        if (batch) {
          const [start, finish] = decodeNativeFrames(
            await this.#binding.exchange(this.#handle, batch),
          );
          if (
            start?.kind !== "J" ||
            start.value?.requestId !== request.requestId
          )
            throw new Error("native-response-request");
          return capturedSource(start.value, finish);
        }
        input = [input];
      }
      const { result: ready } = await this.#command(request);
      // One native stream-index entry per body. Freeze producer views into
      // the frame before advancing, and reuse it only after exchange settles.
      // Leave space for EOF so a short source still needs just one exchange.
      let /** @type {Buffer | undefined} */ batch,
        length = 0,
        fragments = 0;
      const flush = async (finish = false) => {
        if (!batch || !length)
          return this.#binding.exchange(this.#handle, nativeFrame("F"));
        writeHeader(batch, 0, "B", length);
        const end = headerBytes + length;
        if (finish) writeHeader(batch, end, "F", 0);
        const output = await this.#binding.exchange(
          this.#handle,
          batch.subarray(0, finish ? end + headerBytes : end),
        );
        length = fragments = 0;
        if (!finish && output.length)
          throw new Error("unexpected-source-fragment-response");
        return output;
      };
      for await (const part of input) {
        if (!ArrayBuffer.isView(part))
          throw new TypeError("source-fragment-type");
        const bytes = Buffer.from(
          part.buffer,
          part.byteOffset,
          part.byteLength,
        );
        for (let offset = 0; offset < bytes.length;) {
          const count = Math.min(frameBytes - length, bytes.length - offset);
          if (!batch) batch = Buffer.allocUnsafe(count + 2 * headerBytes);
          else if (length + count + 2 * headerBytes > batch.length) {
            const larger = Buffer.allocUnsafe(frameBytes + 2 * headerBytes);
            batch.copy(larger, headerBytes, headerBytes, headerBytes + length);
            batch = larger;
          }
          bytes.copy(batch, headerBytes + length, offset, offset + count);
          length += count;
          offset += count;
          // Keep the original bounds on producer read-ahead and worker hops.
          fragments++;
          if (
            length + fragments * headerBytes >= frameBytes ||
            fragments === 32
          )
            await flush();
        }
      }
      const frames = decodeNativeFrames(await flush(true));
      if (frames.length !== 1)
        throw new Error("native-source-capture-response");
      return capturedSource(ready, frames[0]);
    });
  }
  async *events() {
    while (true) {
      const { result } = await this.command("next");
      if (result.type !== "events" || !Array.isArray(result.events))
        throw new Error("native-events-response");
      for (const event of result.events) {
        yield event;
        if (event.type === "terminal") return;
      }
    }
  }
  read(
    /** @type {*} */ value,
    /** @type {*} */ representation,
    byteOffset = "0",
    maximumBytes = "65536",
  ) {
    return this.command("read-value", {
      value,
      representation,
      byteOffset,
      maximumBytes,
    });
  }
  cancel() {
    if (!this.#closed) this.#binding.cancel(this.#handle);
  }
  close() {
    if (this.#closing) return this.#closing;
    if (this.#released) return Promise.resolve();
    this.#closing = (async () => {
      if (this.#pending) {
        this.cancel();
        try {
          await this.#pending;
        } catch {
          /* Cleanup remains available after failure. */
        }
      }
      this.#closed = true;
      try {
        await this.#command(this.#request("close", {}));
        this.#binding.release(this.#handle);
        this.#released = true;
      } finally {
        // Keep the handle owned after a failed close so cleanup can be retried.
        // Releasing an active native session would hide the original fault.
        this.#closing = undefined;
      }
    })();
    return this.#closing;
  }
}
