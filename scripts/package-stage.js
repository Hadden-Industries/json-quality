// SPDX-License-Identifier: AGPL-3.0-only
// Stage the explicit runtime and native trees from the same package root.
import assert from "node:assert/strict";
import {
  cpSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { distribution, nativePlatforms } from "../src/native-packages.js";
import { DEFAULT_PACKAGE_VERIFICATION_LIMITS as bounds } from "../src/package-payload.js";
import { assertRegularDirectory, isPathContained } from "../src/paths.js";
import { projectPolicyInputs } from "./project-policy-inputs.js";
import { verifyStagedNativePair } from "./release-distribution.js";

export function stageCore(root, destination) {
  const metadata = JSON.parse(readFileSync(join(root, "package.json")));
  let files = 0,
    bytes = 0;
  function inspect(path) {
    assert.ok(isPathContained(root, path), "Core input escapes the producer");
    const stat = lstatSync(path);
    assert.ok(!stat.isSymbolicLink(), "Linked core package input");
    if (stat.isDirectory()) {
      for (const name of readdirSync(path)) inspect(join(path, name));
    } else {
      assert.ok(stat.isFile() && ++files <= bounds.maximumMembers);
      bytes += stat.size;
      assert.ok(
        stat.size <= bounds.maximumMemberBytes &&
          bytes <= bounds.maximumExpandedBytes,
      );
    }
  }
  for (const { directory } of Object.values(nativePlatforms))
    assertRegularDirectory(root, directory);
  for (const path of metadata.files) inspect(join(root, path));
  mkdirSync(destination);
  for (const path of metadata.files)
    // A trailing directory separator makes Linux cp create the target as its
    // own parent before errorOnExist is checked. Copy canonical directory paths.
    cpSync(resolve(root, path), resolve(destination, path), {
      recursive: true,
      force: false,
      errorOnExist: true,
    });
  // Ignored payloads can change independently of Git's clean source tree.
  // Validate the actual private copy that npm will consume.
  verifyStagedNativePair(root, undefined, destination);
  const published = { ...metadata };
  delete published.scripts;
  assert.equal(published.optionalDependencies, undefined);
  assert.deepEqual(published.jsonQuality, distribution);
  assert.deepEqual(
    published.files.filter((name) => name.startsWith("native/")).sort(),
    Object.values(nativePlatforms)
      .map(({ directory }) => directory + "/")
      .sort(),
  );
  writeFileSync(
    join(destination, "package.json"),
    JSON.stringify(published, null, 2) + "\n",
  );
  projectPolicyInputs(destination, { write: true });
  return published;
}
