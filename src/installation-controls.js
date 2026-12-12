// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from "node:child_process";
import {
  resourceDefaults,
  resolveResourceProfile,
} from "./resource-profile.js";

/** Quotas for the complete package, including both native components. */
export function installationResources(/** @type {*} */ selected) {
  return resolveResourceProfile(
    resourceDefaults("installationControls"),
    undefined,
    selected,
  );
}

/** Query the selected npm CLI's cache under installation-specific controls. */
export function nativeQualityCachePath(
  /** @type {*} */ toolingRoot,
  /** @type {*} */ npmCliPath,
  /** @type {*} */ selected = undefined,
) {
  const controls = installationResources(selected);
  // npm 12 protects the cache setting from `config get`. A lifecycle caller
  // already supplies its resolved cache directory alongside the selected CLI.
  const cache = process.env.npm_config_cache;
  if (cache && npmCliPath === process.env.npm_execpath) {
    if (
      controls.maxCacheOutputBytes !== null &&
      Buffer.byteLength(cache) > controls.maxCacheOutputBytes
    )
      throw new Error("npm cache path exceeds the installation output limit.");
    return cache;
  }
  return execFileSync(
    process.execPath,
    [npmCliPath, "config", "get", "cache"],
    {
      cwd: toolingRoot,
      encoding: "utf8",
      windowsHide: true,
      timeout: controls.maxCacheLookupTimeMs ?? 0,
      maxBuffer: controls.maxCacheOutputBytes ?? Infinity,
    },
  ).trim();
}
