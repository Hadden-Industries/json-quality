// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import test from "node:test";
import { createRepositoryReader } from "../scripts/github-evidence.js";
import { repository } from "../scripts/release-identity.js";
import {
  shortDirectoryPath,
  temporaryDirectory,
} from "./temporary-directory.js";

test("a fresh source checkout restores only the pinned pair and reuses it offline", (t) => {
  const cwd = temporaryDirectory(t, "native-checkout-");
  const root = new URL("../", import.meta.url);
  for (const path of [
    "native",
    "scripts",
    "src",
    "assets",
    "schemas",
    "package.json",
  ])
    cpSync(new URL(path, root), join(cwd, path), {
      recursive: true,
      filter: (source) => basename(source) !== "prebuilt",
    });
  const temp = shortDirectoryPath(
    temporaryDirectory(t, "native-restore-temp-"),
  );
  const run = (program) =>
    execFileSync(process.execPath, ["--input-type=module", "-e", program], {
      cwd,
      env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp },
      windowsHide: true,
      timeout: 60000,
      encoding: "utf8",
      stdio: "pipe",
    });
  const fixture = new URL("native-origin-fixture.js", import.meta.url);
  const setup = `
    import {nativeProvider} from ${JSON.stringify(fixture.href)};
    import {restoreNative} from "./scripts/restore-native.js";
    import assert from "node:assert/strict";
    import {existsSync, readFileSync, writeFileSync} from "node:fs";
    const snapshot = nativeProvider("matched");
    const pins = "native/production-origins.json";
    const data = JSON.stringify(snapshot.origins);
    writeFileSync(pins, data);
    const read = async (path) => {
      if (path.startsWith("/releases/tags/")) throw Object.assign(new Error("unpublished"), {httpStatus:404});
      return snapshot.read(path);
    };
  `;
  assert.equal(existsSync(join(cwd, "native/prebuilt")), false);
  run(
    setup +
      `
    const artifact = snapshot.data.get("/actions/artifacts/61");
    const original = artifact.digest;
    artifact.digest = "sha256:" + "0".repeat(64);
    await assert.rejects(restoreNative({read}), /artifact identity changed/u);
    assert.ok(!existsSync("native/prebuilt"));
    artifact.digest = original;
    await restoreNative({read});
    assert.equal(readFileSync(pins, "utf8"), data);
    await restoreNative({read: () => assert.fail("cache hit contacted GitHub")});
  `,
  );
  const member = join(cwd, "native/prebuilt/win32-x64/json-quality.node");
  const bytes = readFileSync(member);
  writeFileSync(member, "stale");
  run(
    setup +
      `
    await assert.rejects(restoreNative({read}), /--replace/u);
    assert.equal(snapshot.requests.length, 0);
    await restoreNative({read, replace: true});
    assert.equal(readFileSync(pins, "utf8"), data);
  `,
  );
  assert.deepEqual(readFileSync(member), bytes);
});

test("public native recovery scopes anonymous reads and isolates release redirects", async () => {
  const calls = [];
  const read = createRepositoryReader({
    repository,
    publicReleases: true,
    fetchImpl: async (url, options) => {
      calls.push(options.headers);
      if (calls.length === 1)
        return Response.redirect(
          "https://release-assets.githubusercontent.com/package",
          302,
        );
      return new Response("package");
    },
  });
  await assert.rejects(read("/actions/artifacts/1"), /Actions read access/u);
  assert.equal(
    (await read("/releases/assets/1", { raw: true })).toString(),
    "package",
  );
  assert.deepEqual(calls, [
    {
      Accept: "application/octet-stream",
      "X-GitHub-Api-Version": "2026-03-10",
    },
    undefined,
  ]);
});
