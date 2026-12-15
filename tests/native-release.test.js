// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { restoreRelease } from "../scripts/native-release.js";
import { sha256 } from "../scripts/release-records.js";
import { temporaryDirectory } from "./temporary-directory.js";

const version = "2.0.0";
const linux = "package/native/prebuilt/linux-x64/json-quality-native";
const windows = "package/native/prebuilt/win32-x64/json-quality-native.exe";
const members = [
  [
    "package/package.json",
    JSON.stringify({ name: "@hadden-industries/json-quality", version }),
  ],
  ["package/src/index.js", "export {};"],
  [linux, "linux", 0o755],
  [windows, "windows"],
];
const origins = {
  platforms: {
    "linux-x64": { files: { "json-quality-native": sha256("linux") } },
    "win32-x64": { files: { "json-quality-native.exe": sha256("windows") } },
  },
};

function packageBytes(entries) {
  const script = `
import io, json, sys, tarfile
with tarfile.open(fileobj=sys.stdout.buffer, mode="w|gz") as archive:
    for path, text, *mode in json.load(sys.stdin):
        body = text.encode()
        entry = tarfile.TarInfo(path)
        entry.size = len(body)
        entry.mode = mode[0] if mode else 0o644
        archive.addfile(entry, io.BytesIO(body))
`;
  return execFileSync(
    process.platform === "win32" ? "python" : "python3",
    ["-I", "-B", "-c", script],
    { input: JSON.stringify(entries), windowsHide: true, timeout: 30000 },
  );
}

function fixture(t, entries = members) {
  const scratch = temporaryDirectory(t, "native-release-");
  const bytes = packageBytes(entries);
  const asset = {
    id: 17,
    name: `hadden-industries-json-quality-${version}-${"a".repeat(40)}.tgz`,
    size: bytes.length,
    digest: "sha256:" + sha256(bytes),
    state: "uploaded",
  };
  const release = {
    tag_name: "v" + version,
    immutable: true,
    draft: false,
    assets: [asset],
  };
  const read = async (path, options) => {
    if (path === "/releases/tags/v2.0.0") return release;
    assert.equal(path, "/releases/assets/17");
    assert.deepEqual(options, { raw: true, maximumBytes: bytes.length });
    return bytes;
  };
  return {
    scratch,
    release,
    asset,
    run: () => restoreRelease({ version, origins, scratch, read }),
  };
}

test("immutable package recovery stages both pinned native payloads and skips unrelated files", async (t) => {
  const { run } = fixture(t);
  const paths = await run();
  for (const [platform, expected] of Object.entries(origins.platforms)) {
    assert.deepEqual(readdirSync(paths[platform]), Object.keys(expected.files));
    for (const [name, digest] of Object.entries(expected.files))
      assert.equal(sha256(readFileSync(join(paths[platform], name))), digest);
  }
  if (process.platform !== "win32")
    assert.ok(
      statSync(join(paths["linux-x64"], "json-quality-native")).mode & 0o111,
    );
});

test("only unpublished releases allow continued lookup of the original production run", async (t) => {
  const { release, asset, run, scratch } = fixture(t);
  const missing = (httpStatus) =>
    restoreRelease({
      version,
      origins,
      scratch,
      read: async () => {
        throw Object.assign(new Error("provider"), { httpStatus });
      },
    });
  assert.equal(await missing(404), null);
  await assert.rejects(missing(403), /provider/u);
  release.draft = true;
  assert.equal(await run(), null);
  release.draft = false;
  release.immutable = false;
  await assert.rejects(run(), /immutable/u);
  release.immutable = true;
  release.assets.push({ ...asset });
  await assert.rejects(run(), /one released/u);
  release.assets.pop();
  asset.digest = "sha256:" + "0".repeat(64);
  await assert.rejects(run(), /digest differs/u);
  asset.size = 10_000_001;
  await assert.rejects(run(), /package size/u);
  assert.deepEqual(readdirSync(scratch), []);
});

test("a matching transport digest cannot replace the independent member pins or executable mode", async (t) => {
  for (const entries of [
    members.slice(0, -1),
    [...members, members.at(-1)],
    [...members, [linux + ".extra", "extra"]],
    [...members.slice(0, -1), [windows, "other"]],
    members.map(([name, text]) => [name, text]),
    [...members, ["package/../outside", "outside"]],
  ]) {
    const { run } = fixture(t, entries);
    await assert.rejects(run(), /native-release-extract/u);
  }
});
