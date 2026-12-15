// SPDX-License-Identifier: AGPL-3.0-only
// Both clients and their private engine ship under the same component root.
import { isDeepStrictEqual } from "node:util";
import definitions from "../assets/native-packages.json" with { type: "json" };
import cohort from "../schemas/contract-cohort.json" with { type: "json" };
import { assertRegularDirectory } from "./paths.js";

export const distribution = Object.freeze({
  layout: "embedded-v2",
  cohortVersion: cohort.cohortVersion,
  platforms: "assets/native-packages.json",
});

/** Only the two supported direct-child directories and binary basenames
 * may cross the language-neutral discovery boundary. A map is data, never a
 * search path. Reject unexpected keys even when their platform is inactive.
 */
export function validateNativePlatforms(/** @type {*} */ map) {
  const keys = ["linux-x64", "win32-x64"];
  if (!isDeepStrictEqual(Object.keys(map).sort(), keys))
    throw new Error("Invalid JSON Quality native platforms.");
  for (const key of keys) {
    const linux = key === "linux-x64";
    if (
      !isDeepStrictEqual(map[key], {
        directory: `native/prebuilt/${key}`,
        os: [linux ? "linux" : "win32"],
        cpu: ["x64"],
        ...(linux ? { libc: ["glibc"] } : {}),
        engine: linux ? "json-quality-engine.so" : "json-quality-engine.dll",
        executable: linux ? "json-quality-native" : "json-quality-native.exe",
      })
    )
      throw new Error("Invalid JSON Quality native platform mapping.");
  }
}

validateNativePlatforms(definitions);
/** @type {Readonly<Record<string, {directory: string, os: string[], cpu: string[], libc?: string[], executable: string, engine: string}>>} */
export const nativePlatforms = Object.freeze(structuredClone(definitions));
for (const spec of Object.values(nativePlatforms)) {
  Object.freeze(spec.os);
  Object.freeze(spec.cpu);
  if (spec.libc) Object.freeze(spec.libc);
  Object.freeze(spec);
}

/** Exact filenames shared by installation, startup and release inventories. */
export function nativeArtifactNames(
  /** @type {{engine: string, executable: string}} */ spec,
) {
  return ["json-quality.node", spec.executable, spec.engine];
}

export function nativePlatformSpec() {
  const platform = process.platform + "-" + process.arch;
  const spec = nativePlatforms[platform];
  if (
    !spec ||
    (spec.libc &&
      !(
        /** @type {{header: {glibcVersionRuntime?: string}}} */ (
          process.report.getReport()
        ).header.glibcVersionRuntime
      ))
  )
    throw new Error(`Unsupported JSON Quality native platform: ${platform}`);
  return { platform, spec };
}

/** Resolve through regular ancestors under this installation only. */
export function resolveNativeComponent(/** @type {string} */ coreRoot) {
  const { platform, spec } = nativePlatformSpec();
  const directory = assertRegularDirectory(coreRoot, spec.directory);
  return { platform, spec, directory };
}
