// SPDX-License-Identifier: AGPL-3.0-only
/** Rehydrate the pinned native trees from the immutable, self-contained npm release. */
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { nativePlatforms } from "../src/native-packages.js";
import { native } from "./qualification-process.js";
import { packageName } from "./release-identity.js";
import { save, sha256 } from "./release-records.js";
import {
  maximumCompressedBytes,
  maximumUnpackedBytes,
} from "./package-size.js";

export async function restoreRelease({ version, origins, scratch, read }) {
  assert.match(version, /^\d+\.\d+\.\d+(?:-[\w-]+(?:\.[\w-]+)*)?$/u);
  const tag = "v" + version;
  let release;
  try {
    release = await read("/releases/tags/" + tag);
  } catch (error) {
    if (error.httpStatus === 404) return null;
    throw error;
  }
  assert.equal(release.tag_name, tag);
  if (release.draft === true) return null;
  assert.equal(release.draft, false);
  assert.equal(release.immutable, true, "Expected an immutable GitHub release");

  // The archive name retains the packing commit, even for promoted releases.
  const stem =
    packageName.replace("@", "").replace("/", "-") + "-" + version + "-";
  const matches = release.assets.filter(
    ({ name }) =>
      name.startsWith(stem) &&
      /^[a-f0-9]{40}\.tgz$/u.test(name.slice(stem.length)),
  );
  assert.equal(matches.length, 1, "Expected one released JSON Quality package");
  const [asset] = matches;
  assert.ok(Number.isSafeInteger(asset.id) && asset.id > 0);
  assert.equal(asset.state, "uploaded");
  assert.match(asset.digest, /^sha256:[a-f0-9]{64}$/u);
  assert.ok(
    Number.isSafeInteger(asset.size) &&
      asset.size > 0 &&
      asset.size <= maximumCompressedBytes,
    "Invalid released package size",
  );
  const bytes = await read("/releases/assets/" + asset.id, {
    raw: true,
    maximumBytes: asset.size,
  });
  assert.equal(bytes.length, asset.size, "Released package length differs");
  assert.equal(
    "sha256:" + sha256(bytes),
    asset.digest,
    "Released package digest differs",
  );

  const directory = mkdtempSync(join(realpathSync(scratch), "release-"));
  const pins = join(directory, "pins.json");
  const files = Object.fromEntries(
    Object.keys(nativePlatforms).map((platform) => [
      platform,
      origins.platforms[platform].files,
    ]),
  );
  save(pins, { packageName, version, files, maximumUnpackedBytes });
  native(
    process.platform === "win32" ? "python" : "python3",
    [
      "-I",
      "-B",
      fileURLToPath(new URL("./extract-native-release.py", import.meta.url)),
      pins,
    ],
    { phase: "native-release-extract", input: bytes },
  );
  return Object.fromEntries(
    Object.keys(files).map((platform) => [platform, join(directory, platform)]),
  );
}
