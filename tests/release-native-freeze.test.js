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
  readdirSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { stageCore } from "../scripts/package-stage.js";
import { runNpmPack } from "../scripts/pack.js";
import { npmCli } from "../scripts/qualification-process.js";
import { freezeRelease } from "../scripts/release-prepare.js";
import { temporaryDirectory } from "./temporary-directory.js";
import policy from "../assets/node-support.json" with { type: "json" };

const root = fileURLToPath(new URL("../", import.meta.url));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const platforms = ["linux-x64", "win32-x64"];
// Reviewed producer fixtures from 4df3fae5. A changed candidate must never
// silently redefine the file roster of the simulated original jobs.
const originals = {
  "linux-x64":
    "d484233c20d05ebf66547bf6dc67dcd5755c297dc020569844131f0f79286d58",
  "win32-x64":
    "46c70f0ceb86ffecbf326de55ec6edf6918347f409ba4ecf695094851da4c695",
};
function verifyOriginal(directory, platform) {
  const raw = readFileSync(join(directory, "build-evidence.json"));
  assert.equal(sha(raw), originals[platform]);
  const build = JSON.parse(raw);
  const files = readdirSync(directory, {
    recursive: true,
    withFileTypes: true,
  }).filter((entry) => !entry.isDirectory());
  assert.equal(files.length, Object.keys(build.artifactFiles).length + 1);
  for (const [member, digest] of Object.entries(build.artifactFiles))
    assert.equal(sha(readFileSync(join(directory, member))), digest, member);
  return build;
}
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

function observations(caseName) {
  const repository = "Hadden-Industries/json-quality";
  const controller = "3".repeat(40);
  const workflow = ".github/workflows/native.yml";
  const origins = {
    schemaVersion: 1,
    repository,
    platforms: Object.fromEntries(
      platforms.map((platform, i) => [
        platform,
        {
          controller,
          workflow,
          run: "40",
          attempt: "1",
          job: "native / Native / " + platform,
          jobId: 50 + i,
          artifactName: "native-" + platform + "-" + controller + "-full-1",
          artifactId: 60 + i,
          artifactDigest: "sha256:" + String(i + 1).repeat(64),
        },
      ]),
    ),
  };
  const jobs = Object.values(origins.platforms).map((origin) => ({
    id: origin.jobId,
    name: origin.job,
    run_id: 40,
    run_attempt: 1,
    head_sha: controller,
    status: "completed",
    conclusion: "success",
  }));
  return {
    caseName,
    origins,
    readToolchain: () => ({
      node: policy.reference,
      npm: policy.producerNpm.version,
    }),
    provider: () => ({
      run: {
        id: 40,
        run_attempt: 1,
        repository: { full_name: repository },
        head_repository: { full_name: repository },
        path: workflow,
        head_sha: controller,
        status: "completed",
        conclusion: "success",
      },
      jobs: { total_count: 2, jobs },
    }),
    download(run, attempt, name, scratch) {
      assert.deepEqual([run, attempt], ["40", "1"]);
      const platform = platforms.find(
        (key) => origins.platforms[key].artifactName === name,
      );
      assert.ok(platform);
      const origin = origins.platforms[platform];
      const directory = join(scratch, "original");
      cpSync(join(root, "native/prebuilt", platform), directory, {
        recursive: true,
      });
      const build = verifyOriginal(directory, platform);
      if (platform === "win32-x64") {
        const evidence = join(directory, "build-evidence.json");
        if (caseName === "engine") {
          const path = join(directory, "json-quality-engine.dll");
          const bytes = readFileSync(path);
          assert.equal(
            sha(bytes),
            build.artifactFiles["json-quality-engine.dll"],
          );
          bytes[0] ^= 1;
          writeFileSync(path, bytes);
        } else if (caseName === "producer-record") {
          build.sourceInputs["native/build.py"] = "0".repeat(64);
          writeFileSync(evidence, JSON.stringify(build));
        } else if (caseName === "two-clients") {
          delete build.artifactFiles["json-quality-engine.dll"];
          writeFileSync(evidence, JSON.stringify(build));
        }
      }
      return {
        directory,
        identity: { id: origin.artifactId, digest: origin.artifactDigest },
      };
    },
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

test("package freeze requires both original engines, source inputs and exact build records", async (t) => {
  const freeze = candidate(t);
  for (const [name, reason] of [
    ["two-clients", /Missing original native member: json-quality-engine.dll/u],
    [
      "engine",
      /Shipped bytes differ from original producer: json-quality-engine.dll/u,
    ],
    [
      "producer-record",
      /Shipped bytes differ from original producer: build-evidence.json/u,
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
    const receipt = JSON.parse(
      readFileSync(join(directory, "native-production-" + platform + ".json")),
    );
    assert.equal(receipt.artifact.id, 60 + i);
    assert.equal(receipt.origin.jobId, 50 + i);
    assert.deepEqual(
      receipt.files["build-evidence.json"],
      manifest.distribution.native[i].buildEvidenceSha256,
    );
  }
});
