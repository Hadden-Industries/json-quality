// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import test from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { NativeSession as CoreSession } from "../../src/native-session.js";
import {
  NativeSession,
  verifiedComponent,
  nativeTemporaryRoot,
} from "./client.mjs";

const contract = { formatContract: "producer-json-compact-body" };
async function finish(session) {
  let terminal;
  for await (const event of session.events())
    if (event.type === "terminal") terminal = event;
  return terminal;
}

test("bounded transport batches freeze reused producer views across tiny fragments and EOF", async () => {
  const session = new NativeSession(),
    expected = Buffer.from(
      '"' +
        Array.from({ length: 97 }, (_, index) =>
          String.fromCharCode(97 + (index % 26)),
        ).join("") +
        '"',
    );
  function* input() {
    const byte = Buffer.alloc(1);
    byte[0] = 34;
    yield byte;
    for (let index = 0; index < 97; index++) {
      byte[0] = 97 + (index % 26);
      yield byte;
      if (index % 4 === 0) yield Buffer.alloc(0);
    }
    byte[0] = 34;
    yield byte;
    byte[0] = 255;
  }
  try {
    await session.configure();
    const captured = await session.capture(input(), contract, {
      identity: {
        byteLength: String(expected.length),
        sha256: createHash("sha256").update(expected).digest("hex"),
      },
    });
    assert.equal((await finish(session)).contractSatisfied, true);
    assert.deepEqual(
      (await readSource(session, captured.source)).data,
      expected,
    );
  } finally {
    await session.close();
  }
});
function readSource(session, source, byteOffset = "0", maximumBytes = "65536") {
  return session.command("read-source", { source, byteOffset, maximumBytes });
}

function observeExchanges(observe) {
  const { binding } = verifiedComponent;
  return new CoreSession(
    {
      ...verifiedComponent,
      binding: {
        create: binding.create,
        hello: binding.hello,
        cancel: binding.cancel,
        release: binding.release,
        async exchange(handle, bytes) {
          const frames = [];
          for (let offset = 0; offset < bytes.length;) {
            const kind = String.fromCharCode(bytes[offset]),
              size = bytes.readUInt32LE(offset + 1);
            frames.push([kind, size]);
            offset += 5 + size;
          }
          const response = await binding.exchange(handle, bytes);
          return observe(frames, response) ?? response;
        },
      },
    },
    join(nativeTemporaryRoot, "capture-batches-" + randomUUID()),
  );
}

test("in-memory writer captures batch admission, body and EOF within the native limit", async () => {
  const batches = [];
  const session = observeExchanges((frames) => {
    batches.push(frames.map(([kind]) => kind).join(""));
  });
  try {
    await session.configure();
    for (const [length, expected] of [
      [65536, ["cBF"]],
      [65537, ["c", "B", "BF"]],
    ]) {
      const body = Buffer.from('"' + "x".repeat(length - 2) + '"');
      batches.length = 0;
      const captured = await session.capture(body, contract);
      assert.deepEqual(batches, expected);
      assert.equal(
        captured.sha256,
        createHash("sha256").update(body).digest("hex"),
      );
      assert.ok((await finish(session)).contractSatisfied);
    }
    batches.length = 0;
    await session.capture(Buffer.from("0"), {
      ...contract,
      reason: "a".repeat(65536),
    });
    assert.deepEqual(batches, ["C", "c", "BF"]);
    assert.ok((await finish(session)).contractSatisfied);
  } finally {
    await session.close();
  }
});

test("a missing or mismatched response cannot authorize a batched capture", async () => {
  for (const fault of ["missing", "request", "source"]) {
    const session = observeExchanges((frames, response) => {
      if (frames.length !== 3) return;
      const second = response.readUInt32LE(1) + 5;
      if (fault === "missing") return response.subarray(0, second);
      const changed = Buffer.from(response);
      const field = fault === "request" ? '"requestId":"' : '"source":"';
      const index = changed.indexOf(field, fault === "request" ? 0 : second);
      assert.notEqual(index, -1);
      changed[index + field.length] = 48;
      return changed;
    });
    try {
      await session.configure();
      await assert.rejects(
        session.capture(Buffer.from("0"), contract),
        /native-(response-request|source-capture-response)/u,
      );
    } finally {
      await session.close();
    }
  }
});

test("capture coalesces short views within count and byte bounds, including split UTF-8", async () => {
  const frames = [],
    session = observeExchanges((batch) => {
      for (const frame of batch)
        if (frame[0] === "B" || frame[0] === "F") frames.push(frame);
    });
  const expected = Buffer.from('"' + "x".repeat(32 + 65533) + '😀"');
  function* input() {
    for (let i = 0; i < 32; i++) yield expected.subarray(i, i + 1);
    assert.deepEqual(frames, [["B", 32]]);
    yield new DataView(expected.buffer, expected.byteOffset + 32, 1);
    yield expected.subarray(33);
  }
  try {
    await session.configure();
    const captured = await session.capture(input(), contract);
    assert.deepEqual(frames, [
      ["B", 32],
      ["B", 65536],
      ["B", 3],
      ["F", 0],
    ]);
    assert.equal(
      captured.sha256,
      createHash("sha256").update(expected).digest("hex"),
    );
    assert.equal((await finish(session)).contractSatisfied, true);
  } finally {
    await session.close();
  }
});

test("raw source bytes are frozen before grammar and survive subsequent sources", async () => {
  const session = new NativeSession();
  try {
    await session.configure();
    const bytes = Buffer.from(" \n0\t\n"),
      captured = await session.capture([bytes], contract);
    assert.deepEqual((await readSource(session, captured.source)).data, bytes);
    assert.equal((await finish(session)).parserComplete, true);
    await session.capture([Buffer.from("1")], contract);
    await finish(session);
    assert.deepEqual(
      (await readSource(session, captured.source, "1", "3")).data,
      bytes.subarray(1, 4),
    );
    await assert.rejects(
      readSource(session, captured.source, "999"),
      /stream-read-boundary/,
    );
    await assert.rejects(readSource(session, "999"), /unknown-source/);
    assert.deepEqual((await readSource(session, captured.source)).data, bytes);
  } finally {
    await session.close();
  }
});

test("invalid UTF-8 remains exact raw evidence and establishes no JSONL record count", async () => {
  const session = new NativeSession();
  try {
    await session.configure();
    const bytes = Buffer.from([0x30, 0x0a, 0xff]),
      captured = await session.capture([bytes], {
        ...contract,
        format: "jsonl",
      });
    const terminal = await finish(session);
    assert.equal(terminal.parserComplete, false);
    assert.equal(terminal.recordCount, null);
    assert.deepEqual((await readSource(session, captured.source)).data, bytes);
    assert.equal(
      (await session.command("metrics")).result.recordsAdmitted,
      "0",
    );
  } finally {
    await session.close();
  }
});

test("insufficient scratch for the owner marker fails before creating a directory", async () => {
  const session = new NativeSession();
  try {
    await session.configure({
      maxManagedMemoryBytes: "16777216",
      maxTemporaryBytes: "1",
    });
    function* source() {
      yield Buffer.from('"');
      const block = Buffer.alloc(65536, 97);
      for (let index = 0; index < 200; index++) yield block;
      yield Buffer.from('"');
    }
    await assert.rejects(
      session.capture(source(), contract),
      /temporary-reservation/,
    );
  } finally {
    await session.close();
  }
  await assert.rejects(access(session.scratch), { code: "ENOENT" });
});
