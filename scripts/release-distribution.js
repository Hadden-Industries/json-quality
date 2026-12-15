// SPDX-License-Identifier: AGPL-3.0-only
/** Reconcile distributed native payloads and rights with their original production.
 * GitHub authenticates the producer; member digests establish reuse of those bytes.
 */
import {
  repository as releaseRepository,
  packageName,
  isEmbeddedRelease,
  hasPairedOrigins,
} from "./release-identity.js";
import assert from "node:assert/strict";
import { existsSync, lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  listEvidenceFiles,
  readJson,
  sha256,
  regularBytes,
  recoveryArtifactNames,
} from "./release-records.js";
import { assertRegularDirectory } from "../src/paths.js";
import { assertComponentManifest } from "../src/native-component.js";
import {
  nativeArtifactNames,
  nativePlatforms,
} from "../src/native-packages.js";

/** Same owned source census as native/build.py; additions must not escape reuse checks. */
export function nativeSourceInputs(root) {
  const paths = [
    "assets/native-packages.json",
    "native/CMakeLists.txt",
    "native/dependencies.json",
    "native/icu-windows.props.in",
    "native/build.py",
    ...[
      ["core", ".hpp"],
      ["bindings", ".cpp"],
    ].flatMap(([directory, extension]) =>
      readdirSync(join(root, "native", directory))
        .filter((name) => name.endsWith(extension))
        .map((name) => `native/${directory}/${name}`),
    ),
    ...[
      "configuration.schema.json",
      "source-contract.schema.json",
      "contract-cohort.json",
    ].map((name) => `schemas/${name}`),
  ];
  return Object.fromEntries(
    paths.sort().map((path) => [path, sha256(regularBytes(join(root, path)))]),
  );
}

/** Hash the producer's canonical, sorted path-to-digest input map for freeze and replay. */
export function nativeSourceDigest(sourceInputs) {
  return sha256(
    Buffer.from(
      JSON.stringify(
        Object.fromEntries(
          Object.keys(sourceInputs)
            .sort()
            .map((path) => [path, sourceInputs[path]]),
        ),
      ),
    ),
  );
}

/** Scope a previously validated archive to one fixed component prefix. */
export function nativeInventory(inventory, platform) {
  const prefix = nativePlatforms[platform].directory + "/";
  const files = inventory.files
    .filter((file) => file.path.startsWith(prefix))
    .map((file) => ({ ...file, path: file.path.slice(prefix.length) }));
  const contents = new Map(
    files.map(({ path }) => [
      path.toLowerCase(),
      inventory.contents.get((prefix + path).toLowerCase()),
    ]),
  );
  return { files, contents };
}

/** The real archive inventory supplies independently streamed digests, including notice bodies. */
export function reconcileNativeDistribution(
  subject,
  inventory,
  sourceInputs,
  dependencies,
  original,
) {
  const { platform } = subject;
  assert.ok(nativePlatforms[platform]);
  const files = new Map(inventory.files.map((file) => [file.path, file]));
  const json = (path) => JSON.parse(inventory.contents.get(path));
  const build = json("build-evidence.json"),
    component = json("component.json"),
    notices = json("notice-inventory.json");
  assert.equal(build.platform, platform);
  assert.equal(component.platform, platform);
  assert.deepEqual(
    build.sourceInputs,
    sourceInputs,
    "Native producer input manifest differs from candidate inputs",
  );
  const digest = nativeSourceDigest(sourceInputs);
  assert.equal(build.sourceInputsSha256, digest);
  assert.equal(component.sourceInputsSha256, digest);
  assert.deepEqual(
    component.components,
    Object.fromEntries(
      Object.entries(dependencies).filter(([key]) => key !== "sources"),
    ),
  );
  const selected = Object.entries(dependencies.sources).filter(
    ([, value]) => !value.platform || value.platform === platform,
  );
  assert.deepEqual(
    build.dependencies.map(({ name }) => name).sort(),
    selected.map(([name]) => name).sort(),
    "Missing linked/build component",
  );
  for (const [name, expected] of selected) {
    const actual = build.dependencies.find((value) => value.name === name);
    for (const key of ["url", "sha256", "role"])
      assert.equal(
        actual[key],
        expected[key],
        `Changed native component ${name}`,
      );
  }
  if (subject.directory) {
    assertComponentManifest(component, platform);
    if (platform === "linux-x64") {
      const { files: symbols, tools } = build.linuxSymbols;
      assert.deepEqual(
        Object.keys(symbols).sort(),
        nativeArtifactNames(nativePlatforms[platform])
          .map((name) => name + ".debug")
          .sort(),
      );
      assert.deepEqual(Object.keys(tools).sort(), ["objcopy", "strip"]);
      for (const hash of Object.values(tools))
        assert.match(hash, /^[a-f0-9]{64}$/u);
      for (const { bytes, sha256: hash } of Object.values(symbols)) {
        assert.match(hash, /^[a-f0-9]{64}$/u);
        assert.ok(Number.isSafeInteger(bytes) && bytes > 0);
      }
    } else assert.equal(build.linuxSymbols, undefined);
    assert.equal(subject.directory, nativePlatforms[platform].directory);
    assert.deepEqual(
      [...files.keys()].sort(),
      ["build-evidence.json", ...Object.keys(build.artifactFiles)].sort(),
    );
  }
  for (const [path, expected] of Object.entries(build.artifactFiles))
    assert.equal(
      files.get(path)?.sha256,
      expected,
      `Packed native member differs: ${path}`,
    );
  for (const [path, expected] of Object.entries(component.artifacts)) {
    assert.equal(files.get(path)?.sha256, expected.sha256);
    assert.equal(files.get(path)?.size, expected.bytes);
  }
  assert.equal(notices.schemaVersion, 1);
  // These are the reviewed top-level notices in the selected dependencies.
  // The SQLite source dedication is generated separately by collect_notices.
  const expectedNotices = ["sqlite-dedication.txt"];
  for (const [key, dependency] of selected) {
    const candidates =
      dependency.format === "file" ? [dependency.filename] : dependency.include;
    for (const path of candidates)
      if (
        !path.includes("/") &&
        /^(?:licen[sc]e|copying|copyright|notice|authors)(?:[._-]|$)/iu.test(
          path,
        )
      )
        expectedNotices.push(key + "/" + path);
  }
  assert.deepEqual(
    notices.originalFiles.map((entry) => entry.path).sort(),
    expectedNotices.sort(),
    "Native notice roster differs from selected dependencies",
  );
  for (const notice of notices.originalFiles) {
    assert.ok(
      Number.isSafeInteger(notice.bytes) &&
        notice.bytes > 0 &&
        notice.bytes <= 1048576,
    );
    if (notice.path === "nodeLicense/LICENSE")
      assert.equal(notice.sha256, dependencies.sources.nodeLicense.sha256);
    assert.equal(
      files.get(`notices/${notice.path}`)?.sha256,
      notice.sha256,
      `Missing distributed notice ${notice.path}`,
    );
    assert.equal(files.get(`notices/${notice.path}`)?.size, notice.bytes);
  }
  assert.ok(
    original?.origin && original.files,
    "Authenticated original native producer required",
  );
  // Exact original build evidence prevents substituting another successful build.
  for (const path of [
    "build-evidence.json",
    ...Object.keys(build.artifactFiles),
  ])
    assert.equal(
      files.get(path)?.sha256,
      original.files[path],
      `Shipped bytes differ from original producer: ${path}`,
    );
  return {
    package: subject.package,
    ...(subject.directory ? { directory: subject.directory } : {}),
    platform,
    archiveSha256: subject.archive.sha256,
    sourceInputsSha256: digest,
    origin: original.origin,
    buildEvidenceSha256: files.get("build-evidence.json").sha256,
    components: build.dependencies,
    artifacts: component.artifacts,
    notices: notices.originalFiles,
  };
}

/** A native component uses this exact producer slot and its admitted recovery names. */
export function nativeUploadNames(platform, controller, scope, attempt) {
  return new Set(
    recoveryArtifactNames(
      `native-${platform}-${controller}-${scope}-${attempt}`,
    ),
  );
}

/** Recheck the retained upload and member observations without live provider access.
 * The caller authenticates the containing manifest through CI, immutable assets or signed history.
 */
export function verifyNativeOriginPair(platforms) {
  assert.deepEqual(
    Object.keys(platforms).sort(),
    Object.keys(nativePlatforms).sort(),
  );
  const origins = Object.values(platforms);
  for (const [platform, origin] of Object.entries(platforms)) {
    assert.equal(
      origin.schemaVersion,
      2,
      "Fresh designated native production required",
    );
    const {
      binding,
      selectedAttempt,
      scope,
      createdAt,
      expiresAt,
      sourceInputsSha256,
    } = origin;
    assert.equal(binding.schemaVersion, 1);
    assert.ok(["full", "build-only"].includes(scope));
    assert.equal(binding.repository, releaseRepository);
    assert.equal(binding.repositoryId, binding.headRepositoryId);
    for (const id of [
      binding.repositoryId,
      binding.jobId,
      binding.runId,
      binding.checkRunId,
      binding.checkSuiteId,
      binding.artifactId,
      binding.size,
      binding.attempt,
      selectedAttempt,
    ])
      assert.ok(Number.isSafeInteger(id) && id > 0);
    assert.ok(binding.attempt <= selectedAttempt);
    assert.equal(binding.runWorkflow, ".github/workflows/native.yml");
    assert.equal(binding.workflow, ".github/workflows/native-producer.yml");
    assert.equal(binding.jobName, "native / Native / " + platform);
    assert.equal(binding.role, "native-" + platform + "-" + scope);
    assert.match(binding.headSha, /^[a-f0-9]{40}$/u);
    assert.match(binding.artifactDigest, /^sha256:[a-f0-9]{64}$/u);
    assert.match(sourceInputsSha256, /^[a-f0-9]{64}$/u);
    assert.ok(
      nativeUploadNames(platform, binding.headSha, scope, binding.attempt).has(
        binding.name,
      ),
    );
    assert.ok(Date.parse(expiresAt) > Date.parse(createdAt));
    for (const name of [
      "build-evidence.json",
      "component.json",
      "notice-inventory.json",
      "THIRD-PARTY-NOTICES.txt",
      ...nativeArtifactNames(nativePlatforms[platform]),
    ])
      assert.match(origin.files[name], /^[a-f0-9]{64}$/u);
    const first = origins[0];
    for (const key of ["selectedAttempt", "scope", "sourceInputsSha256"])
      assert.equal(origin[key], first[key], "Mixed native production pair");
    for (const key of ["repositoryId", "runId", "headSha"])
      assert.equal(
        binding[key],
        first.binding[key],
        "Mixed native production pair",
      );
  }
  for (const key of ["jobId", "checkRunId", "artifactId"])
    assert.equal(
      new Set(origins.map((origin) => origin.binding[key])).size,
      2,
      "Duplicate native production identity",
    );
}

/** Check the selected pair against this checkout before any download or use. */
export function verifyNativeSourcePair(root, origins) {
  assert.ok(
    !existsSync(join(root, "native/production-origins.incomplete.json")),
    "Incomplete native adoption",
  );
  assert.equal(origins.schemaVersion, 2);
  assert.equal(origins.repository, releaseRepository);
  verifyNativeOriginPair(origins.platforms);
  const inputs = nativeSourceInputs(root);
  const digest = nativeSourceDigest(inputs);
  for (const origin of Object.values(origins.platforms))
    assert.equal(
      origin.sourceInputsSha256,
      digest,
      "Native producer inputs changed",
    );
  return inputs;
}

/** Bind a restored cache or private packaging stage to the source-controlled pair.
 * The release freezer independently authenticates the original producer uploads.
 */
export function verifyStagedNativePair(
  root,
  origins = readJson(join(root, "native/production-origins.json")),
  payloadRoot = root,
) {
  const inputs = verifyNativeSourcePair(root, origins);
  const dependencies = readJson(join(root, "native/dependencies.json"));
  for (const [platform, spec] of Object.entries(nativePlatforms)) {
    const origin = origins.platforms[platform];
    const directory = assertRegularDirectory(payloadRoot, spec.directory);
    const members = listEvidenceFiles(directory);
    assert.deepEqual(
      members.map(({ name }) => name).sort(),
      Object.keys(origin.files).sort(),
      platform + " staged native inventory changed",
    );
    const contents = new Map();
    const files = members.map(({ name, path }) => {
      const info = lstatSync(path);
      assert.equal(info.nlink, 1, "Linked native package member");
      if (
        process.platform !== "win32" &&
        platform === "linux-x64" &&
        name === spec.executable
      )
        assert.ok(info.mode & 0o111, "Linux native host must be executable");
      const bytes = regularBytes(path);
      if (name.endsWith(".json")) contents.set(name, bytes);
      return { path: name, size: bytes.length, sha256: sha256(bytes) };
    });
    reconcileNativeDistribution(
      {
        platform,
        directory: spec.directory,
        package: packageName,
        archive: { sha256: origin.binding.artifactDigest.slice(7) },
      },
      { files, contents },
      inputs,
      dependencies,
      { origin, files: origin.files },
    );
  }
  return origins;
}

/** Live intake and publication require both originals. Archived verification is time-independent. */
export function requireLiveNativeOrigins(platforms, nowMilliseconds) {
  let cutoff = Infinity;
  for (const platform of Object.keys(nativePlatforms)) {
    const origin = platforms[platform];
    const expires = Date.parse(origin.expiresAt);
    if (!(expires > nowMilliseconds))
      throw Object.assign(
        new Error(
          `${platform} native artifact ${origin.binding.artifactId} expired at ${origin.expiresAt} (source ${origin.sourceInputsSha256})`,
        ),
        { code: "EVIDENCE_ARTIFACT_EXPIRED" },
      );
    cutoff = Math.min(cutoff, expires);
  }
  return cutoff;
}

/** Manifest consumers bind inventory subjects to the exact frozen archive census. */
export function verifyDistributionInventory(release) {
  const distribution = release.distribution;
  const embedded = isEmbeddedRelease(release);
  assert.equal(distribution?.schemaVersion, embedded ? 2 : 1);
  if (hasPairedOrigins(release))
    verifyNativeOriginPair(
      Object.fromEntries(
        distribution.native.map(({ platform, origin }) => [platform, origin]),
      ),
    );
  if (embedded) {
    assert.deepEqual(release.platformArchives, []);
    assert.deepEqual(
      distribution.native.map((record) => record.platform).sort(),
      Object.keys(nativePlatforms).sort(),
    );
    assert.equal(
      new Set(distribution.native.map((record) => record.sourceInputsSha256))
        .size,
      1,
    );
    assert.match(distribution.native[0].sourceInputsSha256, /^[a-f0-9]{64}$/u);
    for (const { path } of release.archive.files)
      if (path.startsWith("native/"))
        assert.ok(
          Object.values(nativePlatforms).some((spec) =>
            path.startsWith(spec.directory + "/"),
          ),
          "Unknown native directory",
        );
  }
  assert.equal(distribution.packing.source, release.source.commit);
  assert.deepEqual(
    distribution.subjects.map((value) => value.package).sort(),
    [
      release.package,
      ...release.platformArchives.map((value) => value.package),
    ].sort(),
  );
  for (const subject of [
    { package: release.package, archive: release.archive },
    ...release.platformArchives,
  ]) {
    const record = distribution.subjects.find(
      (value) => value.package === subject.package,
    );
    assert.equal(record.archiveSha256, subject.archive.sha256);
    assert.deepEqual(record.files, subject.archive.files);
  }
  assert.equal(distribution.native.length, 2);
  const subjects = embedded
    ? Object.entries(nativePlatforms).map(([platform, spec]) => ({
        platform,
        package: release.package,
        directory: spec.directory,
        archive: {
          sha256: release.archive.sha256,
          files: nativeInventory(
            { files: release.archive.files, contents: new Map() },
            platform,
          ).files,
        },
      }))
    : release.platformArchives;
  for (const subject of subjects) {
    const records = distribution.native.filter(
      (value) =>
        value.package === subject.package &&
        value.platform === subject.platform,
    );
    assert.equal(records.length, 1);
    const record = records[0];
    assert.equal(record.platform, subject.platform);
    if (embedded) {
      assert.equal(record.directory, subject.directory);
      const artifacts = nativeArtifactNames(
        nativePlatforms[subject.platform],
      ).sort();
      assert.deepEqual(Object.keys(record.artifacts).sort(), artifacts);
      assert.deepEqual(
        subject.archive.files.map((file) => file.path).sort(),
        [
          "build-evidence.json",
          "component.json",
          "notice-inventory.json",
          "THIRD-PARTY-NOTICES.txt",
          ...artifacts,
          ...record.notices.map((notice) => "notices/" + notice.path),
        ].sort(),
        "Incomplete embedded component inventory",
      );
    }
    assert.equal(record.archiveSha256, subject.archive.sha256);
    const files = new Map(
      subject.archive.files.map((value) => [value.path, value]),
    );
    assert.equal(
      record.buildEvidenceSha256,
      files.get("build-evidence.json")?.sha256,
    );
    for (const [path, value] of Object.entries(record.artifacts)) {
      assert.equal(value.sha256, files.get(path)?.sha256);
      assert.equal(value.bytes, files.get(path)?.size);
    }
    for (const notice of record.notices)
      assert.equal(notice.sha256, files.get(`notices/${notice.path}`)?.sha256);
    assert.ok(record.components.length > 0 && record.notices.length > 0);
    if (hasPairedOrigins(release)) {
      assert.equal(record.origin.sourceInputsSha256, record.sourceInputsSha256);
      assert.deepEqual(
        record.origin.files,
        Object.fromEntries(
          subject.archive.files.map(({ path, sha256 }) => [path, sha256]),
        ),
        "Archived native members differ from authenticated production",
      );
    } else assert.match(record.origin.artifactDigest, /^sha256:[a-f0-9]{64}$/u);
  }
  return distribution;
}
