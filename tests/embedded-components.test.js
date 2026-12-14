// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import test from "node:test";
import {
  nativePlatforms,
  resolveNativeComponent,
  validateNativePlatforms,
} from "../src/native-packages.js";
import { mkdirSync, symlinkSync } from "node:fs";
import { temporaryDirectory } from "./temporary-directory.js";

test("the inactive map entry cannot redirect a direct native host", () => {
  for (const change of [
    (map) => {
      map["linux-x64"].directory = "../linux-x64";
    },
    (map) => {
      map["win32-x64"].executable = "../other.exe";
    },
    (map) => {
      map["linux-x64"].engine = "../outside.so";
    },
    (map) => {
      delete map["win32-x64"].engine;
    },
    (map) => {
      delete map["linux-x64"].libc;
    },
    (map) => {
      map["other-x64"] = map["linux-x64"];
    },
  ]) {
    const altered = structuredClone(nativePlatforms);
    change(altered);
    assert.throws(() => validateNativePlatforms(altered));
  }
});

test("an embedded component cannot be reached through a redirected ancestor", (t) => {
  const root = temporaryDirectory(t, "json-quality-native-map-");
  const redirected = join(root, "substitute");
  mkdirSync(join(redirected, "prebuilt", process.platform + "-x64"), {
    recursive: true,
  });
  symlinkSync(
    redirected,
    join(root, "native"),
    process.platform === "win32" ? "junction" : "dir",
  );
  assert.throws(() => resolveNativeComponent(root), /Nonregular source path/);
});

test("the public platform map locates the active executable without npm resolution", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const manifest = JSON.parse(readFileSync(join(root, "package.json")));
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), []);
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json")));
  assert.deepEqual(Object.keys(lock.packages[""].dependencies ?? {}), []);
  for (const name of ["ajv", "prettier"]) {
    assert.ok(manifest.devDependencies[name]);
    assert.equal(lock.packages["node_modules/" + name].dev, true);
  }
  assert.equal(manifest.optionalDependencies, undefined);
  assert.deepEqual(Object.keys(manifest.bin).sort(), [
    "json-quality",
    "json-quality-qualify-git",
  ]);
  assert.equal(manifest.jsonQuality.layout, "embedded-v2");
  assert.equal(manifest.jsonQuality.cohortVersion, 10);
  const map = JSON.parse(
    readFileSync(join(root, manifest.exports["./native-platforms"])),
  );
  assert.deepEqual(Object.keys(map).sort(), ["linux-x64", "win32-x64"]);
  const { directory, platform, spec } = resolveNativeComponent(root);
  assert.equal(platform, process.platform + "-x64");
  assert.equal(directory, join(root, "native", "prebuilt", platform));
  assert.equal(spec.directory, map[platform].directory);
  assert.equal(
    spec.engine,
    process.platform === "win32"
      ? "json-quality-engine.dll"
      : "json-quality-engine.so",
  );
  assert.equal(
    spec.executable,
    process.platform === "win32"
      ? "json-quality-native.exe"
      : "json-quality-native",
  );
});
