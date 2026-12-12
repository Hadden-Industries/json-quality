// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { verifiedComponent } from "./client.mjs";

// Independent fingerprint of icudt79l.dat from the pinned ICU4C source.
// The stub also declares a common data header. Only the full digest proves
// that an entire upstream archive has been linked into a binding.
const header = Buffer.from("9000da271400000000000200436d6e44", "hex");
const archiveBytes = 33_558_160;
const archiveSha256 =
  "208a8392975e81a351fd9e3759f7a2c7a5659c97ef258c7a7435e2d9c31a61ce";

for (const name of [
  "json-quality.node",
  process.platform === "win32"
    ? "json-quality-native.exe"
    : "json-quality-native",
]) {
  test(`${name} excludes the full ICU data archive`, async () => {
    const bytes = await readFile(join(verifiedComponent.directory, name));
    for (
      let offset = bytes.indexOf(header);
      offset >= 0 && offset + archiveBytes <= bytes.length;
      offset = bytes.indexOf(header, offset + 1)
    ) {
      const digest = createHash("sha256")
        .update(bytes.subarray(offset, offset + archiveBytes))
        .digest("hex");
      assert.notEqual(
        digest,
        archiveSha256,
        `Embedded icudt79l.dat at ${offset}`,
      );
    }
  });
}
