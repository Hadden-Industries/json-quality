// SPDX-License-Identifier: AGPL-3.0-only
/** Exercise real package admission with offline observations of the external producers. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { npmCli } from "../scripts/qualification-process.js";
import { verifyManifest } from "../scripts/release-contract.js";
import { nativeProvider, verifyOriginal } from "./native-origin-fixture.js";
import { stageCore } from "../scripts/package-stage.js";
import { runNpmPack } from "../scripts/pack.js";
import { freezeRelease } from "../scripts/release-prepare.js";
import { bundleReleaseAssets } from "../scripts/release-assets.js";
import { replayNativeArchive } from "../scripts/archived-release-evidence.js";
import { temporaryDirectory } from "./temporary-directory.js";
import policy from "../assets/node-support.json" with { type: "json" };

const root = fileURLToPath(new URL("../", import.meta.url));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const platforms = ["linux-x64", "win32-x64"];
const matrix = {
  os: policy.platforms,
  node: [policy.minimum, ...policy.compatibilityPins, policy.reference],
};

// Build a separate transport fixture with POSIX mode even on a Windows authoring host.
// The npm file roster is frozen before packing, independently of the archive reader.
function candidate(t) {
  const work = temporaryDirectory(t, "json-freeze-");
  const staged = join(work, "stage");
  const { name, version } = stageCore(root, staged);
  const npm = npmCli();
  const { files } = runNpmPack(staged, { npm });
  const archive = "candidate.tgz";
  const file = join(work, archive);
  createRequire(npm)("tar").c(
    {
      cwd: staged,
      file,
      prefix: "package",
      sync: true,
      gzip: true,
      onWriteEntry(entry) {
        if (entry.path === "native/prebuilt/linux-x64/json-quality-native")
          entry.stat.mode |= 0o111;
      },
    },
    files.map((entry) => entry.path),
  );
  const bytes = readFileSync(file);
  const provenance = {
    schemaVersion: 2,
    name,
    version,
    archive,
    files,
    sourceCommit: "1".repeat(40),
    sourceTree: "2".repeat(40),
    sourceClean: true,
    production: { source: "1".repeat(40) },
    lockSha256: sha(readFileSync(join(root, "package-lock.json"))),
    sha256: sha(bytes),
    integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64"),
    sizes: {
      compressedBytes: bytes.length,
      unpackedBytes: files.reduce((sum, entry) => sum + entry.size, 0),
    },
    components: platforms.map((platform) => {
      const directory = "native/prebuilt/" + platform;
      return {
        platform,
        directory,
        manifestSha256: sha(
          readFileSync(join(staged, directory, "component.json")),
        ),
      };
    }),
  };
  return (services) => {
    const directory = join(work, "freeze-" + services.caseName);
    mkdirSync(directory);
    cpSync(file, join(directory, archive));
    writeFileSync(
      join(directory, archive + ".provenance.json"),
      JSON.stringify(provenance),
    );
    return {
      directory,
      result: freezeRelease(directory, matrix, version, services),
    };
  };
}

/** Alter one Windows record and reindex every enclosing digest, keeping the other producer unchanged. */
function reindexNativeRecord(t, frozen, originalTar, name, mutate) {
  const repacked = JSON.parse(frozen);
  const { subjects, native } = repacked.distribution;
  const windows = native.find((record) => record.platform === "win32-x64");
  const tar = Buffer.from(originalTar);
  function replace(memberName, change) {
    const member = windows.directory + "/" + memberName;
    const original = readFileSync(join(root, member));
    assert.equal(sha(original), windows.origin.files[memberName]);
    const offset = tar.indexOf(original);
    assert.ok(offset > 0);
    const value = JSON.parse(original);
    change(value);
    // json-identity-contract: bytes; owner: Native replay fixture; reason: Preserve producer order and exact tar member length.
    const altered = Buffer.from(JSON.stringify(value, null, 2) + "\n");
    // Equal-length substitutions preserve the original tar headers and offsets.
    assert.equal(altered.length, original.length);
    assert.notDeepEqual(altered, original);
    altered.copy(tar, offset);
    const digest = sha(altered);
    for (const files of [repacked.archive.files, subjects[0].files])
      files.find((entry) => entry.path === member).sha256 = digest;
    windows.origin.files[memberName] = digest;
    return digest;
  }
  const build = "build-evidence.json";
  const updated = replace(name, mutate);
  windows.buildEvidenceSha256 =
    name === build
      ? updated
      : replace(build, (record) => {
          record.artifactFiles[name] = updated;
        });
  const bytes = gzipSync(tar, { level: 1 });
  Object.assign(repacked.archive, {
    size: bytes.length,
    sha256: sha(bytes),
    integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64"),
  });
  for (const record of [...subjects, ...native])
    record.archiveSha256 = repacked.archive.sha256;
  verifyManifest(repacked, { historical: true });
  const directory = temporaryDirectory(t, "offline-native-inputs-");
  writeFileSync(join(directory, repacked.archive.filename), bytes);
  return { directory, repacked, windows };
}

function historicalEmbedded(manifest) {
  const historical = structuredClone(manifest);
  historical.schemaVersion = 5;
  for (const record of historical.distribution.native)
    record.origin = { artifactDigest: record.origin.binding.artifactDigest };
  return historical;
}

function observations(caseName) {
  return {
    ...nativeProvider(caseName),
    readToolchain: () => ({
      node: policy.reference,
      npm: policy.producerNpm.version,
    }),
  };
}

test("native staging refuses a two-client payload before replacing a component", (t) => {
  const directory = temporaryDirectory(t, "json-obsolete-native-");
  const source = join(root, "native/prebuilt/linux-x64");
  const manifest = JSON.parse(readFileSync(join(source, "component.json")));
  assert.ok(manifest.artifacts["json-quality-engine.so"]);
  delete manifest.artifacts["json-quality-engine.so"];
  writeFileSync(join(directory, "component.json"), JSON.stringify(manifest));
  cpSync(
    join(source, "build-evidence.json"),
    join(directory, "build-evidence.json"),
  );
  const run = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    ["-B", join(root, "native/stage.py"), "--artifacts", directory],
    { encoding: "utf8", windowsHide: true },
  );
  assert.ifError(run.error);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Expected the engine, addon and standalone host/u);
});

test("native uploads must still be live when the freezer publishes its manifest", async (t) => {
  const freeze = candidate(t);
  const f = observations("expires-at-finalization");
  let time = f.now();
  const attempted = freeze({
    ...f,
    now: () => time,
    readToolchain() {
      const observed = f.readToolchain();
      time = Date.parse(f.origins.platforms["linux-x64"].expiresAt);
      return observed;
    },
  });
  await assert.rejects(attempted.result, /linux-x64.*expired/u);
  for (const name of ["release-manifest.json", "build-package-lock.json"])
    assert.equal(existsSync(join(attempted.directory, name)), false);
});

test("package freeze requires both original engines, source inputs and exact build records", async (t) => {
  const freeze = candidate(t);
  for (const [name, reason] of [
    ["pr", /manual native production/u],
    [
      "extra",
      (error) => /Producer artifact drift: unexpected.txt/u.test(error.stderr),
    ],
    [
      "mode",
      (error) => /Original Linux host is not executable/u.test(error.stderr),
    ],
    [
      "two-clients",
      /Missing original native member: json-quality-engine\.dll \(win32-x64, source [a-f0-9]{64}\)/u,
    ],
    [
      "engine",
      (error) =>
        /Producer artifact drift: json-quality-engine.dll/u.test(error.stderr),
    ],
    [
      "producer-record",
      (error) => /does not match the current native/u.test(error.stderr),
    ],
  ]) {
    const { directory, result } = freeze(observations(name));
    await assert.rejects(result, reason);
    assert.equal(existsSync(join(directory, "release-manifest.json")), false);
  }
  // Change only a real candidate input. Keep both pinned producer records and
  // the packed archive unchanged, so a byte-only comparison cannot catch it.
  const changed = temporaryDirectory(t, "json-native-source-");
  const original = verifyOriginal(
    join(root, "native/prebuilt/linux-x64"),
    "linux-x64",
  );
  for (const name of [
    ...Object.keys(original.sourceInputs),
    "package-lock.json",
  ])
    cpSync(join(root, name), join(changed, name));
  const script = join(changed, "native/build.py");
  writeFileSync(script, "\n# candidate input drift\n", { flag: "a" });
  const previous = process.cwd();
  try {
    process.chdir(changed);
    const drift = freeze(observations("source"));
    await assert.rejects(
      drift.result,
      /Native producer input manifest differs/u,
    );
    assert.equal(
      existsSync(join(drift.directory, "release-manifest.json")),
      false,
    );
  } finally {
    process.chdir(previous);
  }
  const { directory, result } = freeze(observations("matched"));
  const manifest = await result;
  assert.deepEqual(
    JSON.parse(readFileSync(join(directory, "release-manifest.json"))),
    manifest,
  );
  assert.deepEqual(manifest.platformArchives, []);
  assert.deepEqual(
    manifest.distribution.native.map((entry) => entry.platform),
    platforms,
  );
  for (const [i, platform] of platforms.entries()) {
    const receipt = manifest.distribution.native[i].origin;
    assert.equal(receipt.binding.artifactId, 60 + i);
    assert.equal(receipt.binding.jobId, 50 + i);
    assert.equal(receipt.binding.checkRunId, 70 + i);
    assert.equal(receipt.binding.jobName, "native / Native / " + platform);
    assert.deepEqual(
      receipt.files["build-evidence.json"],
      manifest.distribution.native[i].buildEvidenceSha256,
    );
  }
  // The trusted outer reference comes from the just-observed freeze. No
  // historical GitHub or owner signature is simulated by this offline replay.
  const digest = sha(readFileSync(join(directory, "release-manifest.json")));
  for (const name of [
    "release-review.json",
    "release-acceptance.json",
    "source.tar.gz",
    "THIRD-PARTY-NOTICES.md",
  ])
    writeFileSync(join(directory, name), "fixture");
  const scratch = temporaryDirectory(t, "offline-native-");
  const { bundle } = bundleReleaseAssets(directory, manifest, scratch, digest);
  const frozen = readFileSync(join(bundle, "release-manifest.json"));
  assert.equal(sha(frozen), digest);
  // Replay must use the archived producer's inputs even after the local
  // checkout has changed. Agreement between the two manifest claims alone
  // does not establish that either one describes the archived build.
  process.chdir(changed);
  try {
    await replayNativeArchive(bundle, JSON.parse(frozen));
    await replayNativeArchive(bundle, historicalEmbedded(manifest));
    const substituted = JSON.parse(frozen);
    for (const record of substituted.distribution.native) {
      const wrong = "f".repeat(64);
      assert.notEqual(record.sourceInputsSha256, wrong);
      record.sourceInputsSha256 = wrong;
      record.origin.sourceInputsSha256 = wrong;
    }
    await assert.rejects(
      replayNativeArchive(bundle, substituted),
      /Archived native source digest differs/u,
    );
  } finally {
    process.chdir(previous);
  }
  const changedManifest = JSON.parse(frozen);
  changedManifest.distribution.native[0].origin.files["json-quality.node"] =
    "f".repeat(64);
  await assert.rejects(
    replayNativeArchive(bundle, changedManifest),
    /Archived native members/u,
  );
  const payload = join(bundle, manifest.archive.filename);
  const data = readFileSync(payload);
  const originalTar = gunzipSync(data);
  const engine = "json-quality-engine.dll";
  const build = "build-evidence.json";
  const component = "component.json";
  const wrong = "f".repeat(64);
  for (const [scenario, name, mutate, reason] of [
    [
      "source inputs",
      build,
      (b) => {
        b.sourceInputs["native/build.py"] = wrong;
      },
      /Archived native source digest differs.*win32-x64/u,
    ],
    [
      "build member digest",
      build,
      (b) => {
        b.artifactFiles[engine] = wrong;
      },
      /Archived native file inventory/u,
    ],
    [
      "build member roster",
      build,
      (b) => {
        b.artifactFiles["THIRD-PARTY-MISSING.txt"] =
          b.artifactFiles["THIRD-PARTY-NOTICES.txt"];
        delete b.artifactFiles["THIRD-PARTY-NOTICES.txt"];
      },
      /Archived native file inventory/u,
    ],
    [
      "engine digest",
      component,
      (c) => {
        c.artifacts[engine].sha256 = wrong;
      },
      /Archived native binaries/u,
    ],
    [
      "engine length",
      component,
      (c) => {
        c.artifacts[engine].bytes++;
      },
      /Archived native binaries/u,
    ],
    [
      "notice length",
      "notice-inventory.json",
      (n) => {
        n.originalFiles[0].bytes++;
      },
      /Archived native notices/u,
    ],
    [
      "producer dependency",
      build,
      (b) => {
        b.dependencies[0].sha256 = wrong;
      },
      /Archived native dependencies/u,
    ],
    [
      "control schema",
      component,
      (c) => {
        c.controlSchemas["contract-cohort.json"].bytes++;
      },
      /Archived native controls/u,
    ],
    [
      "runtime component versions",
      component,
      (c) => {
        c.components.icuVersion = "00.0";
      },
      /Archived native component versions/u,
    ],
  ])
    await t.test("reindexed " + scenario, async (child) => {
      const { directory, repacked, windows } = reindexNativeRecord(
        child,
        frozen,
        originalTar,
        name,
        mutate,
      );
      await assert.rejects(replayNativeArchive(directory, repacked), reason);
      if (scenario === "build member digest")
        await assert.rejects(
          replayNativeArchive(directory, historicalEmbedded(repacked)),
          reason,
        );
      if (scenario === "notice length") {
        // Even concordant summaries must match the streamed notice bytes.
        windows.notices[0].bytes++;
        verifyManifest(repacked, { historical: true });
        await assert.rejects(replayNativeArchive(directory, repacked), reason);
      }
    });
  data[17] ^= 1;
  writeFileSync(payload, data);
  await assert.rejects(
    replayNativeArchive(bundle, manifest),
    /Tarball SHA256 differs/u,
  );
});
