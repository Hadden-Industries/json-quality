// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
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
    ? "json-quality-engine.dll"
    : "json-quality-engine.so",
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

if (process.platform === "linux") {
  test("published Linux bindings keep loader symbols and record separate local symbols", async () => {
    const directory = verifiedComponent.directory;
    const build = JSON.parse(
      await readFile(join(directory, "build-evidence.json")),
    );
    if (
      process.env.JSON_QUALITY_NATIVE_TEST_ARTIFACTS &&
      process.env.CXXFLAGS?.includes("-fsanitize=")
    ) {
      assert.equal(build.linuxSymbols, undefined);
      return;
    }
    const engine = join(directory, "json-quality-engine.so");
    assert.equal((await stat(engine)).mode & 0o133, 0);
    const exported = execFileSync("nm", ["-D", "--defined-only", engine], {
      encoding: "utf8",
    });
    assert.deepEqual(
      exported
        .trim()
        .split("\n")
        .map((line) => line.trim().split(/\s+/u).at(-1)),
      ["json_quality_engine_v1"],
    );
    for (const name of [
      "json-quality.node",
      "json-quality-native",
      "json-quality-engine.so",
    ]) {
      const file = build.linuxSymbols.files[name + ".debug"];
      assert.ok(file.bytes > 0);
      assert.match(file.sha256, /^[a-f0-9]{64}$/u);
      const sections = execFileSync("readelf", ["-SW", join(directory, name)], {
        encoding: "utf8",
      });
      assert.match(sections, /\.dynsym\s+DYNSYM/u);
      assert.doesNotMatch(sections, /\.symtab\s+SYMTAB/u);
    }
  });
}
