// SPDX-License-Identifier: AGPL-3.0-only
/** Trusted repository and package family for release workflows. */
import { nativePlatforms } from "../src/native-packages.js";

export const repository = "Hadden-Industries/json-quality";
export const repositoryUrl = `https://github.com/${repository}`;
export const packageName = "@hadden-industries/json-quality";
/** Version the native proof independently from the single-package layout and CI receipts. */
export const currentManifest = Object.freeze({ fresh: 7, promoted: 8 });
export const hasPairedOrigins = (release) =>
  release.schemaVersion === currentManifest.fresh ||
  release.schemaVersion === currentManifest.promoted;
/** Only this stable cutover replaces the pinned three-package 1.0.2 default. */
export const requiresCutoverRehearsal = (release) =>
  hasPairedOrigins(release) && release.version === "2.0.0";
export const isEmbeddedRelease = (release) =>
  [5, 6].includes(release.schemaVersion) || hasPairedOrigins(release);
export const releasePackageNames = Object.freeze([packageName]);

/** Original publication identities are admitted only by historical readers. */
export const legacyNativePackages = Object.fromEntries(
  Object.entries(nativePlatforms).map(([platform, spec]) => [
    platform,
    { ...spec, package: packageName + "-" + platform },
  ]),
);
export const legacyPackageNames = Object.freeze([
  ...Object.values(legacyNativePackages).map((spec) => spec.package),
  packageName,
]);
