// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmod,
  mkdtemp,
  writeFile,
  readFile,
  readdir,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { replaceObservedSource } from "../../src/guarded-replacement.js";
import {
  identifyRepositorySource,
  observeRepositorySource,
} from "../../src/repository-source.js";
import { nativeTemporaryRoot, verifiedComponent } from "./client.mjs";
import { fileAccess } from "./file-access-fixture.mjs";

const identity = (text) => ({
  byteLength: String(Buffer.byteLength(text)),
  sha256: createHash("sha256").update(text).digest("hex"),
});
async function fixture(run) {
  const root = await mkdtemp(join(nativeTemporaryRoot, "guarded-write-"));
  try {
    await writeFile(join(root, "value.json"), "0\n");
    const member = await identifyRepositorySource({
      root,
      member: observeRepositorySource(root, "value.json"),
    });
    await run({ root, member, binding: verifiedComponent.binding });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("guarded replacement preserves an explicit filesystem access policy", async () => {
  await fixture(async ({ root, binding }) => {
    const inherited =
      process.platform === "linux" ? fileAccess(root, true, "default") : null;
    const path = join(root, "value.json"),
      expected = fileAccess(path, true),
      member = await identifyRepositorySource({
        root,
        member: observeRepositorySource(root, "value.json"),
      }),
      before = await stat(path);
    assert.ok(expected.length > 0);
    assert.notEqual(expected, inherited);
    await replaceObservedSource({
      root,
      member,
      binding,
      candidate: identity("1\n"),
      chunks: [Buffer.from("1\n")],
    });
    const after = await stat(path);
    assert.equal(await readFile(path, "utf8"), "1\n");
    assert.equal(fileAccess(path), expected);
    assert.equal(after.uid, before.uid);
    assert.equal(after.gid, before.gid);
    assert.deepEqual(await readdir(root), ["value.json"]);
  });
});

test("guarded replacement keeps the stage private while producing bytes", async () => {
  await fixture(async (options) => {
    const original = join(options.root, "value.json");
    if (process.platform !== "win32") await chmod(original, 0o644);
    const member = await identifyRepositorySource({
      root: options.root,
      member: observeRepositorySource(options.root, "value.json"),
    });
    async function* chunks() {
      yield Buffer.from("1");
      const names = await readdir(options.root),
        stage = join(
          options.root,
          names.find((name) => name !== "value.json"),
        );
      assert.equal(await readFile(stage, "utf8"), "1");
      if (process.platform === "win32") {
        const security = fileAccess(stage),
          owner = security.slice(2, security.indexOf("G:")),
          dacl = security.split("D:")[1];
        assert.match(dacl, /^P/u);
        assert.equal((dacl.match(/\(/gu) ?? []).length, 1);
        assert.ok(dacl.endsWith(`;${owner})`));
      } else assert.equal((await stat(stage)).mode & 0o777, 0o600);
      yield Buffer.from("\n");
    }
    await replaceObservedSource({
      ...options,
      member,
      candidate: identity("1\n"),
      chunks: chunks(),
    });
    assert.equal(await readFile(original, "utf8"), "1\n");
  });
});

test("guarded replacement verifies staged bytes, preserves permissions and reports the committed identity", async () => {
  await fixture(async (options) => {
    const path = join(options.root, "value.json"),
      access = process.platform === "win32" ? fileAccess(path) : null,
      before = (await stat(path)).mode & 0o777,
      written = await replaceObservedSource({
        ...options,
        candidate: identity("1\n"),
        chunks: [Buffer.from("1"), Buffer.from("\n")],
      });
    if (access !== null) assert.equal(fileAccess(path), access);
    assert.deepEqual(written, {
      path: "value.json",
      ...identity("1\n"),
      observation: observeRepositorySource(options.root, "value.json")
        .observation,
    });
    assert.equal(
      await readFile(join(options.root, "value.json"), "utf8"),
      "1\n",
    );
    assert.equal(
      (await stat(join(options.root, "value.json"))).mode & 0o777,
      before,
    );
    assert.deepEqual(await readdir(options.root), ["value.json"]);
  });
});

test("changed original identity and false candidate bytes cannot acquire a rename", async () => {
  await fixture(async (options) => {
    await assert.rejects(
      replaceObservedSource({
        ...options,
        candidate: identity("1\n"),
        chunks: [Buffer.from("2\n")],
      }),
      /staged bytes differ/,
    );
    assert.equal(
      await readFile(join(options.root, "value.json"), "utf8"),
      "0\n",
    );
    await writeFile(join(options.root, "other"), "0\n");
    await rename(join(options.root, "other"), join(options.root, "value.json"));
    await assert.rejects(
      replaceObservedSource({
        ...options,
        candidate: identity("1\n"),
        chunks: [Buffer.from("1\n")],
      }),
      /Source changed/,
    );
    assert.deepEqual(await readdir(options.root), ["value.json"]);
  });
});

test("producer interruption cleans only its own stage and leaves the original bytes", async () => {
  await fixture(async (options) => {
    async function* interrupted() {
      yield Buffer.from("1");
      throw new Error("fixture interruption");
    }
    await assert.rejects(
      replaceObservedSource({
        ...options,
        candidate: identity("1\n"),
        chunks: interrupted(),
      }),
      /fixture interruption/,
    );
    assert.equal(
      await readFile(join(options.root, "value.json"), "utf8"),
      "0\n",
    );
    assert.deepEqual(await readdir(options.root), ["value.json"]);
  });
});
