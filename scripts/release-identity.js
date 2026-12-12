// SPDX-License-Identifier: AGPL-3.0-only
/** Trusted repository and package family for release workflows. */
import { nativePlatforms } from "../src/native-packages.js";

export const repository = "Hadden-Industries/json-quality";
export const repositoryUrl = `https://github.com/${repository}`;
export const packageName = "@hadden-industries/json-quality";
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
