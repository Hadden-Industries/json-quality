// SPDX-License-Identifier: AGPL-3.0-only
/** Freeze one npm archive and reconcile both embedded native inventories. */
import assert from "node:assert/strict";
import { appendFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  acquireNativeProduction,
  nativeInventory,
  nativeSourceInputs,
  reconcileNativeDistribution,
} from "./release-distribution.js";
import { provider, download } from "./release-provider.js";
import { fileURLToPath } from "node:url";
import {
  archiveInventory,
  assertNativeExecutableModes,
  readJson,
  regularBytes,
  releaseArtifactBytes,
  save,
  sha256,
  verifyArchive,
  verifyManifest,
  verifyShippedLinks,
  validVersion,
  manualControl,
} from "./release-contract.js";
import { nativePlatforms, distribution } from "../src/native-packages.js";
import { verifyPackageSize } from "./package-size.js";
import {
  native,
  npmCommand,
  producerToolchain,
} from "./qualification-process.js";

function readProducerVersions() {
  return {
    node: native(producerToolchain().executable, [
      "-p",
      "process.versions.node",
    ]).trim(),
    npm: npmCommand(["--version"]).trim(),
  };
}

/** Freeze the actual archive against observed producer inputs and the policy-owned toolchain. */
export async function freezeRelease(
  directory,
  matrix,
  version,
  {
    provider: observe = provider,
    download: acquire = download,
    origins = readJson("native/production-origins.json"),
    readToolchain = readProducerVersions,
  } = {},
) {
  validVersion(version);
  const proofs = readdirSync(directory).filter((name) =>
    name.endsWith(".tgz.provenance.json"),
  );
  assert.equal(proofs.length, 1);
  const provenance = readJson(join(directory, proofs[0]));
  assert.equal(provenance.version, version);
  const archive = join(directory, provenance.archive),
    bytes = releaseArtifactBytes(archive);
  const { files, contents, embeddedExecutableMode } =
    await archiveInventory(archive);
  assertNativeExecutableModes([
    {
      path: nativePlatforms["linux-x64"].executable,
      mode: embeddedExecutableMode,
    },
  ]);
  assert.deepEqual(
    files.map(({ path, size }) => ({ path, size })),
    provenance.files
      .map(({ path, size }) => ({ path, size }))
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
  );
  verifyShippedLinks(files, contents);
  const manifest = JSON.parse(contents.get("package.json"));
  assert.equal(manifest.name, provenance.name);
  assert.equal(manifest.version, version);
  assert.equal(provenance.schemaVersion, 2);
  assert.deepEqual(manifest.jsonQuality, distribution);
  assert.equal(manifest.optionalDependencies, undefined);
  assert.deepEqual(verifyPackageSize(bytes.length, files), provenance.sizes);
  verifyArchive(bytes, {
    size: bytes.length,
    sha256: provenance.sha256,
    integrity: provenance.integrity,
  });
  assert.deepEqual(
    provenance.components.map((entry) => entry.platform).sort(),
    Object.keys(nativePlatforms).sort(),
  );
  const nativeDistribution = [];
  const inputs = nativeSourceInputs(process.cwd());
  const dependencies = readJson("native/dependencies.json");
  for (const entry of provenance.components) {
    const { platform } = entry;
    const spec = nativePlatforms[platform];
    assert.equal(entry.directory, spec.directory);
    const inventory = nativeInventory({ files, contents }, platform);
    assert.equal(
      entry.manifestSha256,
      inventory.files.find((file) => file.path === "component.json")?.sha256,
    );
    const subject = {
      platform,
      directory: spec.directory,
      package: provenance.name,
      version,
      archive: { sha256: provenance.sha256 },
    };
    const scratch = mkdtempSync(join(tmpdir(), "json-native-origin-"));
    try {
      const original = acquireNativeProduction(
        origins.platforms[entry.platform],
        scratch,
        { provider: observe, download: acquire },
      );
      nativeDistribution.push(
        reconcileNativeDistribution(
          subject,
          inventory,
          inputs,
          dependencies,
          original,
        ),
      );
      save(join(directory, `native-production-${entry.platform}.json`), {
        provider: original.provider,
        artifact: original.artifact,
        origin: original.origin,
        files: original.files,
      });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
  const policyBytes = regularBytes(
      new URL("../assets/node-support.json", import.meta.url),
    ),
    policy = JSON.parse(policyBytes);
  const release = {
    schemaVersion: 5,
    package: provenance.name,
    version,
    source: {
      commit: provenance.sourceCommit,
      tree: provenance.sourceTree,
      lockSha256: provenance.lockSha256,
      clean: provenance.sourceClean,
    },
    archive: {
      filename: provenance.archive,
      size: bytes.length,
      sha256: provenance.sha256,
      integrity: provenance.integrity,
      files,
    },
    platformArchives: [],
    distribution: {
      schemaVersion: 2,
      packing: provenance.production,
      subjects: [
        { package: provenance.name, archiveSha256: provenance.sha256, files },
      ],
      native: nativeDistribution,
    },
    matrix,
    policy,
    policySha256: sha256(policyBytes),
    toolchain: readToolchain(),
  };
  verifyManifest(release);
  verifyArchive(bytes, release.archive);
  const producerLock = regularBytes("package-lock.json");
  assert.equal(sha256(producerLock), release.source.lockSha256);
  save(join(directory, "build-package-lock.json"), producerLock);
  save(join(directory, "release-manifest.json"), release);
  return release;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [operation, ...arguments_] = process.argv.slice(2);
  assert.ok(
    (operation === "resolve-matrix" && arguments_.length === 0) ||
      (operation === "freeze-manifest" && arguments_.length === 1),
    "Expected freeze-manifest DIRECTORY or resolve-matrix.",
  );
  if (operation === "resolve-matrix") {
    manualControl(process.env, "qualification");
    const { resolveQualificationMatrix } = await import("./node-matrix.js");
    const version = validVersion(process.env.RELEASE_VERSION);
    assert.equal(readJson("package.json").version, version);
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `matrix=${JSON.stringify(await resolveQualificationMatrix())}\n`,
    );
  } else {
    await freezeRelease(
      arguments_[0],
      JSON.parse(process.env.RELEASE_MATRIX),
      process.env.RELEASE_VERSION || readJson("package.json").version,
    );
  }
}
