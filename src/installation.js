// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join, isAbsolute } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import {
  installationResources,
  nativeQualityCachePath,
} from "./installation-controls.js";
import {
  readPackageMetadata as metadata,
  readPackageMetadataBytes,
  verificationResources,
  verifyPackagePayload,
} from "./package-payload.js";
import { assertRegularSource } from "./paths.js";
import { assertComponentManifest } from "./native-component.js";
import {
  distribution,
  nativePlatforms,
  resolveNativeComponent,
  validateNativePlatforms,
} from "./native-packages.js";
import { createExecutionDeadline } from "./execution-deadline.js";

const packageName = "@hadden-industries/json-quality";

/** A consumer bridge may expose public exports only from its isolated install. */
export function assertJsonQualityInstallationRoot(
  /** @type {string | URL} */ toolingRoot,
) {
  const root = realpathSync(
    toolingRoot instanceof URL ? fileURLToPath(toolingRoot) : toolingRoot,
  );
  const expected = assertRegularSource(
    root,
    `node_modules/${packageName}/package.json`,
  );
  const actual = realpathSync(
    fileURLToPath(new URL("../package.json", import.meta.url)),
  );
  if (realpathSync(expected) !== actual)
    throw new Error(
      "JSON tooling must resolve from its isolated installation.",
    );
  return root;
}

/** Admit an exact registry version of this package, including an npm alias.
 * @returns {{kind: "registry", version: string}}
 */
export function parseJsonQualityRegistrySpecifier(
  /** @type {string} */ specifier,
  npmCliPath = process.env.npm_execpath,
) {
  if (!npmCliPath)
    throw new Error("Run installation verification through npm.");
  const parsed = createRequire(npmCliPath)("npm-package-arg").resolve(
    packageName,
    specifier,
  );
  if (parsed.type === "version")
    return { kind: "registry", version: parsed.fetchSpec };
  if (
    parsed.type === "alias" &&
    parsed.subSpec.type === "version" &&
    parsed.subSpec.name === packageName
  )
    return { kind: "registry", version: parsed.subSpec.fetchSpec };
  throw new Error(
    "JSON quality requires one exact registry version of its published package.",
  );
}

/** Verify installed bytes against npm's independently cached locked payload.
 * This reads native npm's cache; it performs no acquisition, extraction or writes.
 * @param {import("./api-types.js").InstallationVerificationOptions} options
 * @returns {Promise<import("./api-types.js").InstallationVerification>}
 */
export async function verifyJsonQualityInstallation({
  toolingRoot,
  npmCliPath = process.env.npm_execpath,
  cachePath,
  installationControls,
  verificationControls,
  signal,
  ...otherOptions
}) {
  if (Object.hasOwn(otherOptions, "limits"))
    throw new TypeError("Use installationControls; limits is not supported.");
  if (Object.hasOwn(otherOptions, "capacityLimits"))
    throw new TypeError(
      "Use installationControls; capacityLimits is not supported.",
    );
  if (Object.hasOwn(otherOptions, "npmExecutable"))
    throw new TypeError("Use npmCliPath; npmExecutable is not supported.");
  if (Object.keys(otherOptions).length)
    throw new TypeError("Invalid installation verification options.");
  if (!npmCliPath)
    throw new Error("Run installation verification through npm.");
  if (signal !== undefined && !(signal instanceof AbortSignal))
    throw new TypeError("Expected AbortSignal.");
  signal?.throwIfAborted();
  const installation = installationResources(installationControls),
    selected = verificationResources(verificationControls),
    deadline = createExecutionDeadline(selected.maximumVerificationTimeMs, [
      signal,
    ]),
    readPackageMetadata = (/** @type {*} */ path) =>
      metadata(path, selected, deadline.signal);
  signal = deadline.signal;
  try {
    const root = realpathSync(toolingRoot);
    const manifest = await readPackageMetadata(
      assertRegularSource(root, "package.json"),
    );
    const lock = await readPackageMetadata(
      assertRegularSource(root, "package-lock.json"),
    );
    const specifier = manifest.devDependencies?.[packageName];
    const coordinate = parseJsonQualityRegistrySpecifier(specifier, npmCliPath);
    const entry = lock.packages?.[`node_modules/${packageName}`];
    if (
      lock.lockfileVersion !== 3 ||
      lock.packages?.[""].devDependencies?.[packageName] !== specifier ||
      !entry ||
      entry.link ||
      !/^sha512-[A-Za-z0-9+/]+={0,2}$/u.test(entry.integrity)
    )
      throw new Error("JSON tooling manifest and lock identity disagree.");
    if (
      entry.version !== coordinate.version ||
      entry.resolved !==
        `https://registry.npmjs.org/${packageName}/-/json-quality-${coordinate.version}.tgz`
    )
      throw new Error(
        "JSON tooling resolved source disagrees with its selector.",
      );
    const npmRequire = createRequire(npmCliPath),
      familyBudget = {
        maximumPackageFamilyFiles: installation.maximumPackageFamilyFiles,
        maximumPackageFamilyBytes: installation.maximumPackageFamilyBytes,
      },
      cache =
        cachePath ?? nativeQualityCachePath(root, npmCliPath, installation),
      installedRoot = join(root, "node_modules", packageName);
    if (!isAbsolute(cache))
      throw new TypeError("Expected an absolute native npm cache path.");
    const installed = await readPackageMetadata(
      assertRegularSource(
        root,
        "node_modules/" + packageName + "/package.json",
      ),
    );
    if (installed.name !== packageName || installed.version !== entry.version)
      throw new Error("Installed JSON quality package metadata differs.");
    if (
      [installed, entry].some(
        (item) =>
          item.dependencies !== undefined ||
          item.optionalDependencies !== undefined ||
          item.bundleDependencies !== undefined ||
          item.bundledDependencies !== undefined,
      ) ||
      Object.keys(lock.packages).some((key) =>
        key.startsWith("node_modules/" + packageName + "/node_modules/"),
      ) ||
      !isDeepStrictEqual(installed.jsonQuality, distribution) ||
      installed.exports?.["./native-platforms"] !==
        "./" + distribution.platforms
    )
      throw new Error("Installed JSON quality distribution differs.");

    const members = new Map();
    const verified = await verifyPackagePayload(npmRequire, {
      cache,
      integrity: entry.integrity,
      installedRoot,
      packageFamilyBudget: familyBudget,
      signal,
      verificationControls: selected,
      onVerifiedMember(/** @type {string} */ name, /** @type {*} */ identity) {
        if (
          name.startsWith("native/") ||
          name.startsWith("schemas/") ||
          name === distribution.platforms ||
          name === "package.json"
        )
          members.set(name, identity);
      },
    });

    // Reconcile small metadata reads with the inventory verified in the single
    // archive pass. Never load the inactive addon to establish its identity.
    async function verifiedMetadata(/** @type {string} */ name) {
      const bytes = await readPackageMetadataBytes(
        assertRegularSource(installedRoot, name),
        selected,
        deadline.signal,
      );
      if (
        createHash("sha256").update(bytes).digest("hex") !==
        members.get(name)?.sha256
      )
        throw new Error(
          "Installed component metadata differs from verified payload.",
        );
      return JSON.parse(bytes.toString("utf8"));
    }
    if (!isDeepStrictEqual(await verifiedMetadata("package.json"), installed))
      throw new Error("Installed JSON quality package metadata changed.");
    validateNativePlatforms(await verifiedMetadata(distribution.platforms));
    const { platform: selectedPlatform } =
      resolveNativeComponent(installedRoot);
    const components = Object.create(null);
    let commonSource;
    for (const [platform, spec] of Object.entries(nativePlatforms)) {
      const prefix = spec.directory + "/";
      const path = prefix + "component.json";
      const component = await verifiedMetadata(path);
      assertComponentManifest(component, platform);
      commonSource ??= component.sourceInputsSha256;
      if (component.sourceInputsSha256 !== commonSource)
        throw new Error("Native components came from different source inputs.");
      const required = ["json-quality.node", spec.executable];
      if (
        !isDeepStrictEqual(
          Object.keys(component.artifacts).sort(),
          required.sort(),
        )
      )
        throw new Error("Unexpected native artifact set.");
      for (const name of required)
        verifyIdentity(members.get(prefix + name), component.artifacts[name]);
      for (const name of [
        "configuration.schema.json",
        "source-contract.schema.json",
        "contract-cohort.json",
      ])
        verifyIdentity(
          members.get("schemas/" + name),
          component.controlSchemas?.[name],
        );
      const built = await verifiedMetadata(prefix + "build-evidence.json");
      if (
        built.platform !== platform ||
        built.sourceInputsSha256 !== commonSource
      )
        throw new Error("Native build identity differs.");
      const files = Object.keys(built.artifactFiles);
      const notices = await verifiedMetadata(prefix + "notice-inventory.json");
      if (
        notices.schemaVersion !== 1 ||
        !Array.isArray(notices.originalFiles) ||
        notices.originalFiles.length === 0
      )
        throw new Error("Invalid component notice inventory.");
      const expected = [
        "component.json",
        ...required,
        "notice-inventory.json",
        "THIRD-PARTY-NOTICES.txt",
      ];
      for (const notice of notices.originalFiles) {
        const name = "notices/" + notice.path;
        verifyIdentity(members.get(prefix + name), notice);
        expected.push(name);
      }
      if (!isDeepStrictEqual(files.sort(), expected.sort()))
        throw new Error("Incomplete or unexpected native payload.");
      const manifestSha256 = members.get(path).sha256;
      for (const name of files) {
        const member = prefix + name;
        if (
          members.get(member)?.sha256 !== built.artifactFiles[name] ||
          name === "build-evidence.json" ||
          name === "package.json"
        )
          throw new Error(
            "Native build member differs from the verified payload.",
          );
        members.delete(member);
      }
      members.delete(prefix + "build-evidence.json");
      components[platform] = {
        directory: spec.directory,
        manifestSha256,
        sourceInputsSha256: commonSource,
        artifacts: component.artifacts,
        fileCount: files.length + 1,
      };
    }
    for (const name of members.keys())
      if (name.startsWith("native/"))
        throw new Error("Unexpected installed native member.");
    return {
      specifier,
      coordinate,
      integrity: entry.integrity,
      fileCount: verified.files,
      native: { selectedPlatform, components },
    };
  } finally {
    deadline.dispose();
  }
}

/** Compare a manifest assertion to bytes already checked against npm's SRI. */
function verifyIdentity(/** @type {*} */ actual, /** @type {*} */ declared) {
  if (
    !actual ||
    actual.sha256 !== declared?.sha256 ||
    !Number.isSafeInteger(declared.bytes) ||
    declared.bytes <= 0 ||
    actual.byteLength !== BigInt(declared.bytes)
  )
    throw new Error("Native component member identity differs.");
}
