// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  laneInput,
  standaloneReceipt,
  consumerProofFixture,
  qualifiedCiFixture,
  frozenPolicyFixtureFiles,
} from "./ci-proof-fixture.js";
import { installedGitFixture } from "./installed-git-fixture.js";
import { ciProofBytes } from "../scripts/ci-command.js";
import { temporaryDirectory } from "./temporary-directory.js";
import {
  bundleReleaseAssets,
  acquireArchiveEvidence,
} from "../scripts/release-assets.js";
import policy from "../assets/node-support.json" with { type: "json" };
import { writerWorld } from "./release-entry-fixture.mjs";
import { sealBundle } from "../scripts/release-records.js";
import { verifyBundle } from "../scripts/release-evidence.js";
import { recoverArchivedAdmission } from "../scripts/archived-release-evidence.js";
import {
  releasePackages,
  sha256,
  sha512,
  jsonBytes,
} from "../scripts/release-contract.js";
import { native } from "../scripts/qualification-process.js";

function originalConsumerUpload(release, { os, node }, index = 0) {
  // The successful second attempt retained the first job's reconciled upload.
  const role = `consumer-${os}-${node}`;
  const identity = {
    run: 71,
    attempt: 1,
    id: 501 + index,
    name: role + "-1-recovery-2",
    digest: "sha256:" + "d".repeat(64),
  };
  return {
    ...identity,
    binding: {
      schemaVersion: 1,
      role,
      repository: "Hadden-Industries/json-quality",
      repositoryId: 11,
      headRepositoryId: 11,
      headSha: release.source.commit,
      workflow: ".github/workflows/qualification.yml",
      runWorkflow: ".github/workflows/release-qualification.yml",
      runId: 71,
      attempt: 1,
      jobId: 52 + index,
      jobName: `product / Qualify ${os} / Node ${node}`,
      checkRunId: 66 + index,
      checkSuiteId: 70,
      artifactId: identity.id,
      artifactDigest: identity.digest,
      name: identity.name,
      size: 1024,
    },
  };
}

test("archive recovery never reseals a previous admission in place", async (t) => {
  const directory = temporaryDirectory(t, "preserved-admission-");
  const index = join(directory, "evidence-index.json");
  writeFileSync(index, "previous admission");
  await assert.rejects(
    async () => recoverArchivedAdmission(directory, {}),
    /empty recovery directory/u,
  );
  assert.equal(readFileSync(index, "utf8"), "previous admission");
});

for (const promoted of [false, true])
  test(
    (promoted ? "promoted" : "fresh") +
      " recovered canonical evidence survives cold replay without workspace, ZIP or extracted mirror",
    (t) => {
      const { release, directory } = writerWorld(t, "stage", { promoted });
      const { matrix, records, ctx } = qualifiedCiFixture();
      const files = release.archive.files;
      release.matrix = matrix;
      release.policy = policy;
      release.toolchain = {
        node: policy.reference,
        npm: policy.producerNpm.version,
      };
      release.version = records[0].consumers.root.packageVersion;
      release.source.commit = release.distribution.packing.source = ctx.sha;
      for (const member of frozenPolicyFixtureFiles()) {
        const prior = files.find((entry) => entry.path === member.path);
        if (prior) Object.assign(prior, member);
        else files.push(member);
      }
      const root = temporaryDirectory(t, "restore-canonical-");
      const source = join(root, "source"),
        work = join(root, "work");
      mkdirSync(source);
      mkdirSync(work);
      // The synthetic package is opaque to this transport check. The separate
      // native freeze tests exercise the real npm tarball inventory.
      const payload = Buffer.from("synthetic archive");
      Object.assign(release.archive, {
        size: payload.length,
        sha256: sha256(payload),
        integrity: sha512(payload),
      });
      for (const entry of [
        ...release.distribution.subjects,
        ...release.distribution.native,
      ])
        entry.archiveSha256 = sha256(payload);
      const build = { ...release, schemaVersion: 7 };
      delete build.promotion;
      const manifest = jsonBytes(build);
      let digest = sha256(manifest);
      const standalone = new Map([
        ["release-manifest.json", manifest],
        [release.archive.filename, payload],
        ["source.tar.gz", Buffer.from("source")],
        ["THIRD-PARTY-NOTICES.md", Buffer.from("rights")],
        ["release-review.json", Buffer.from("owner-review")],
        ["release-acceptance.json", Buffer.from("acceptance")],
      ]);
      const required = new Map([
        [
          "context.json",
          jsonBytes({
            registry: { run: "123", attempt: "1" },
            qualification: { run: promoted ? "72" : "71", attempt: "2" },
            artifacts: promoted
              ? []
              : records.map(({ lane }, index) =>
                  originalConsumerUpload(release, lane, index),
                ),
            consumerEvidence: {
              schemaVersion: 1,
              fresh: promoted
                ? []
                : records.map(({ lane }) => ({ lane, attempt: 1 })),
            },
          }),
        ],
        ["stage-42-1.jsonl", Buffer.from('{"state":"outcome-unknown"}\n')],
        [
          "public-lane/root-lock.json",
          jsonBytes({ lockfileVersion: 3, packages: {} }),
        ],
        [
          "public-lane/isolated-lock.json",
          jsonBytes({ lockfileVersion: 3, packages: {} }),
        ],
        ["archive-assets-intent.json", Buffer.alloc(131072, 97)],
      ]);
      // Model fresh and promoted lane receipts alongside the public continuation. The
      // archived verifier reopens both consumer layouts and both measurements.
      const cli = files.find((file) => file.path === "src/cli.js");
      const qualifier = files.find(
        (file) => file.path === "src/qualification-cli.js",
      );
      for (const record of records) {
        const { lane, consumers, performance } = record;
        const prefix = `candidate-${lane.os}-${lane.node}/`;
        const native = release.distribution.native.find(
          (entry) => entry.platform === consumers.root.nativeComponent.platform,
        );
        for (const [layout, consumer] of Object.entries(consumers)) {
          consumer.archiveSha256 = release.archive.sha256;
          const manifestHash = files.find(
            (file) => file.path === native.directory + "/component.json",
          ).sha256;
          consumer.nativeComponent.manifestSha256 = manifestHash;
          consumer.minimalCli.nativeComponent.manifestSha256 = manifestHash;
          consumer.minimalCli.corePackage.sha256 = release.archive.sha256;
          consumer.minimalCli.corePackage.integrity = release.archive.integrity;
          consumer.standaloneCli = standaloneReceipt(
            consumer,
            layout,
            cli.sha256,
            native.sourceInputsSha256,
          );
          consumer.immutableGit = installedGitFixture(
            consumer,
            layout,
            qualifier.sha256,
          );
          required.set(
            prefix + layout + "-result.json",
            jsonBytes({
              ...consumer,
              status: "passed",
              layout,
              nativeToolchain: { npm: consumer.npm },
            }),
          );
        }
        for (const [operation, report] of Object.entries(performance)) {
          report.identities[0].nativeIdentity.coreSourceInputsSha256 =
            native.sourceInputsSha256;
          for (const sample of [...report.warmups, ...report.samples])
            sample.identity.coreSourceInputsSha256 = native.sourceInputsSha256;
          required.set(
            prefix + "perf-" + operation + ".json",
            jsonBytes(report),
          );
        }
        record.consumerProof = consumerProofFixture(record);
        if (!promoted)
          required.set(
            prefix + "fresh-lane.json",
            jsonBytes({
              schemaVersion: 1,
              source: release.source.commit,
              lane,
              manifestSha256: digest,
              run: 71,
              attempt: 1,
              consumers,
              consumerProof: record.consumerProof,
            }),
          );
      }
      if (promoted) {
        const receipt = JSON.parse(
          readFileSync(join(directory, "build-qualification.json")),
        );
        receipt.matrix = matrix;
        Object.assign(receipt.snapshot, {
          commit: ctx.sha,
          nativeRuntimeVersions: ctx.snapshot.nativeRuntimeVersions,
          performanceSourceSha256: ctx.snapshot.performanceSourceSha256,
        });
        receipt.lanes = records.map(
          ({ lane, consumers, performance, consumerProof }) => ({
            lane,
            consumers,
            performance,
            consumerProof,
            releaseEvidence: { manifestSha256: digest },
          }),
        );
        const proof = ciProofBytes(receipt);
        required.set("build-manifest.json", manifest);
        required.set("build-qualification.json", proof);
        required.set(
          "build-package-lock.json",
          readFileSync(join(directory, "build-package-lock.json")),
        );
        Object.assign(release.promotion, {
          buildCommit: ctx.sha,
          buildManifestSha256: digest,
          proofSha256: sha256(proof),
        });
        const promotedManifest = jsonBytes(release);
        standalone.set("release-manifest.json", promotedManifest);
        digest = sha256(promotedManifest);
      }
      for (const [name, bytes] of [...standalone, ...required]) {
        mkdirSync(join(source, name, ".."), { recursive: true });
        writeFileSync(join(source, name), bytes);
      }
      const { bundle, assets } = bundleReleaseAssets(
        source,
        release,
        work,
        digest,
      );
      const provider = assets.map(({ name, size, sha256 }) => ({
        name,
        size,
        digest: "sha256:" + sha256,
      }));
      const prepare = (name) => {
        const directory = join(root, name);
        mkdirSync(directory);
        for (const file of [
          "release-manifest.json",
          "release-assets.json",
          release.archive.filename,
          "release-review.json",
          "release-acceptance.json",
        ])
          copyFileSync(join(bundle, file), join(directory, file));
        return directory;
      };
      const temporary = [];
      const acquire = (name, destination) => {
        assert.equal(name, "release-evidence.zip");
        temporary.push(destination);
        copyFileSync(join(bundle, name), join(destination, name));
      };
      const python = process.platform === "win32" ? "python" : "python3";
      const transfer = (operation, src, dest) =>
        native(python, [
          fileURLToPath(
            new URL(
              "../scripts/" + operation + "-artifact.py",
              import.meta.url,
            ),
          ),
          src,
          dest,
          "10000000",
          ...(operation === "pack" ? ["--actions"] : []),
        ]);
      const output = prepare("reconstructed");
      const index = acquireArchiveEvidence(
        output,
        release,
        provider,
        [...required.keys()],
        { acquire },
      );
      assert.ok(temporary.every((path) => !existsSync(path)));
      sealBundle(output, digest);
      const compact = join(root, "compact.zip");
      transfer("pack", output, compact);
      const cold = join(root, "cold");
      mkdirSync(cold);
      transfer("extract", compact, cold);
      assert.deepEqual(verifyBundle(cold, digest), release);
      assert.equal(existsSync(join(cold, "release-evidence.zip")), false);
      assert.equal(existsSync(join(cold, "verified-evidence")), false);
      assert.deepEqual(
        JSON.parse(readFileSync(join(cold, "release-assets.json"))),
        index,
      );
      for (const [name, bytes] of required)
        assert.deepEqual(readFileSync(join(cold, name)), bytes);
      // Materialize the previous transport shape separately. Never edit the original
      // indexed bundle or the cold evidence as part of the size comparison.
      const baseline = prepare("prior-transport");
      for (const [name, bytes] of required) {
        mkdirSync(join(baseline, name, ".."), { recursive: true });
        writeFileSync(join(baseline, name), bytes);
      }
      const outer = join(baseline, "release-evidence.zip");
      copyFileSync(join(bundle, "release-evidence.zip"), outer);
      const mirror = join(baseline, "verified-evidence");
      mkdirSync(mirror);
      transfer("extract", outer, mirror);
      sealBundle(baseline, digest);
      const before = join(root, "prior.zip");
      transfer("pack", baseline, before);
      const oldSize = readFileSync(before).length,
        newSize = readFileSync(compact).length;
      assert.ok(newSize < oldSize);
      t.diagnostic(
        "Matched recovery transport bytes before " +
          oldSize +
          ", after " +
          newSize,
      );
      const refused = prepare("refused");
      assert.throws(
        () =>
          acquireArchiveEvidence(refused, release, provider, ["context.json"], {
            acquire,
            extract(archive, destination) {
              transfer("extract", archive, destination);
              writeFileSync(
                join(destination, "archive-assets-intent.json"),
                Buffer.alloc(131072, 98),
              );
            },
          }),
        /member digest differs/u,
      );
      assert.equal(existsSync(join(refused, "context.json")), false);
      assert.ok(temporary.every((path) => !existsSync(path)));
      assert.deepEqual(
        readFileSync(outer),
        readFileSync(join(bundle, "release-evidence.zip")),
      );
    },
  );

test("hundreds of retained proof members produce ten independently verifiable release assets", (t) => {
  const root = mkdtempSync(join(tmpdir(), "json-quality-release-assets-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const input = join(root, "input"),
    scratch = join(root, "scratch");
  mkdirSync(input);
  mkdirSync(scratch);
  const release = {
    package: "@hadden-industries/json-quality",
    version: "1.0.0-rc.2",
    source: { commit: "a".repeat(40) },
    archive: { filename: "core.tgz" },
    platformArchives: ["linux-x64", "win32-x64"].map((platform) => ({
      package: `@hadden-industries/json-quality-${platform}`,
      version: "1.0.0-rc.2",
      archive: { filename: `${platform}.tgz` },
    })),
  };
  const direct = [
    ...releasePackages(release).map((subject) => subject.archive.filename),
    "source.tar.gz",
    "release-manifest.json",
    "release-review.json",
    "release-acceptance.json",
    "THIRD-PARTY-NOTICES.md",
  ];
  for (const name of direct) writeFileSync(join(input, name), name);
  // The restricted original remains with the writer. Public custody uses
  // only the acknowledged identity and interpreted inspection record.
  writeFileSync(join(input, "stage-native-88-1-0.json"), "private response");
  const failure = "stage-native-89-1-0.json";
  writeFileSync(
    join(input, failure),
    JSON.stringify({
      schemaVersion: 1,
      category: "npm-stage-failed",
      code: "E403",
    }),
  );
  const nested = join(input, "public-lane");
  mkdirSync(nested);
  for (let i = 0; i < 618; i++)
    writeFileSync(join(nested, `proof-${i}.json`), JSON.stringify({ lane: i }));
  writeFileSync(join(input, "evidence-index.json"), "previous admission index");
  const manifestSha = "b".repeat(64);
  const { bundle, assets } = bundleReleaseAssets(
    input,
    release,
    scratch,
    manifestSha,
  );
  assert.equal(assets.length, 10);
  assert.equal(readdirSync(bundle).length, 10);
  const manifest = JSON.parse(
    readFileSync(join(bundle, "release-assets.json")),
  );
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(manifest.manifestSha256, manifestSha);
  assert.equal(manifest.evidence.files.length, 618);
  assert.ok(existsSync(join(input, failure)));
  assert.ok(!manifest.evidence.files.some((entry) => entry.name === failure));
  assert.equal(
    readFileSync(join(input, "stage-native-88-1-0.json"), "utf8"),
    "private response",
  );
  for (const asset of assets) {
    const bytes = readFileSync(join(bundle, asset.name));
    assert.equal(sha256(bytes), asset.sha256);
    assert.equal(bytes.length, asset.size);
  }
  const extracted = join(root, "extracted");
  mkdirSync(extracted);
  native(process.platform === "win32" ? "python" : "python3", [
    fileURLToPath(new URL("../scripts/extract-artifact.py", import.meta.url)),
    join(bundle, "release-evidence.zip"),
    extracted,
    "1048576",
  ]);
  const index = JSON.parse(
    readFileSync(join(extracted, "evidence-index.json")),
  );
  assert.equal(existsSync(join(extracted, failure)), false);
  assert.deepEqual(index.files, manifest.evidence.files);
  assert.equal(index.manifestSha256, manifestSha);
  assert.equal(index.source, release.source.commit);
  assert.deepEqual(readdirSync(extracted).sort(), [
    "evidence-index.json",
    "public-lane",
  ]);
  for (const entry of index.files) {
    const bytes = readFileSync(join(extracted, entry.name));
    assert.deepEqual(bytes, readFileSync(join(input, entry.name)));
    assert.equal(sha256(bytes), entry.sha256);
    assert.equal(bytes.length, entry.size);
  }
  writeFileSync(join(input, "driver.log"), "diagnostic");
  const refused = join(root, "refused");
  mkdirSync(refused);
  assert.throws(
    () => bundleReleaseAssets(input, release, refused, manifestSha),
    /failed/,
  );
});

test("archived admission reopens complete fresh reports before returning a subset of a reindexed ZIP", (t) => {
  const root = temporaryDirectory(t, "qualification-replay-");
  const { record, reports, release } = laneInput();
  const { os, node } = record.lane;
  release.matrix = { os: [os], node: [node] };
  release.platformArchives = [];
  const archive = Buffer.from("core");
  Object.assign(release.archive, {
    filename: "core.tgz",
    size: archive.length,
    sha256: sha256(archive),
  });
  const input = join(root, "input");
  const lane = join(input, "candidate-" + os + "-" + node);
  mkdirSync(lane, { recursive: true });
  for (const name of [
    "source.tar.gz",
    "release-review.json",
    "release-acceptance.json",
    "THIRD-PARTY-NOTICES.md",
    "core.tgz",
  ])
    writeFileSync(join(input, name), archive);
  const manifest = Buffer.from(JSON.stringify(release));
  writeFileSync(join(input, "release-manifest.json"), manifest);
  const manifestSha256 = sha256(manifest);
  const write = (name, value) =>
    writeFileSync(join(lane, name), JSON.stringify(value) + "\n");
  const files = {};
  for (const report of reports) {
    report.archiveSha256 = release.archive.sha256;
    report.minimalCli.corePackage.sha256 = release.archive.sha256;
    record.consumers[report.layout].archiveSha256 = release.archive.sha256;
    report.standaloneCli = standaloneReceipt(report, report.layout);
    record.consumers[report.layout].standaloneCli = report.standaloneCli;
    report.immutableGit = installedGitFixture(report, report.layout);
    record.consumers[report.layout].immutableGit = report.immutableGit;
    files[report.layout + "-result.json"] = report;
  }
  for (const [operation, report] of Object.entries(record.performance))
    files["perf-" + operation + ".json"] = report;
  for (const [name, value] of Object.entries(files)) write(name, value);
  const hashes = Object.fromEntries(
    Object.keys(files).map((name) => [
      name,
      sha256(readFileSync(join(lane, name))),
    ]),
  );
  const receipt = {
    schemaVersion: 1,
    source: release.source.commit,
    lane: record.lane,
    manifestSha256,
    run: 71,
    attempt: 1,
    consumers: record.consumers,
    consumerProof: { schemaVersion: 1, sha256: hashes },
  };
  const original = originalConsumerUpload(release, record.lane);
  const retain = (attempt, artifacts = [original]) => {
    write("fresh-lane.json", { ...receipt, attempt });
    writeFileSync(
      join(input, "context.json"),
      JSON.stringify({
        qualification: { run: "71", attempt: "2" },
        consumerEvidence: {
          schemaVersion: 1,
          fresh: [{ lane: record.lane, attempt }],
        },
        artifacts,
      }),
    );
  };
  const replay = (name, packingRelease = release) => {
    const scratch = join(root, name);
    mkdirSync(scratch);
    const { bundle, assets } = bundleReleaseAssets(
      input,
      packingRelease,
      scratch,
      manifestSha256,
    );
    const output = join(scratch, "output");
    mkdirSync(output);
    for (const file of ["release-manifest.json", "release-assets.json"])
      copyFileSync(join(bundle, file), join(output, file));
    return acquireArchiveEvidence(
      output,
      release,
      assets.map((item) => ({
        name: item.name,
        size: item.size,
        digest: "sha256:" + item.sha256,
      })),
      ["context.json"],
      {
        acquire: (file, destination) =>
          copyFileSync(join(bundle, file), join(destination, file)),
      },
    );
  };
  retain(1, [
    { ...original, run: 70, binding: { ...original.binding, runId: 70 } },
    original,
    { run: 72, name: "public-security-1" },
  ]);
  replay("valid");
  const second = structuredClone(original);
  second.binding.role += "-other";
  second.name = second.binding.name = second.binding.role + "-1";
  second.binding.jobId++;
  second.binding.checkRunId++;
  retain(1, [original, second]);
  assert.throws(
    () => replay("shared-id"),
    /Duplicate original consumer upload ID/u,
  );
  second.id = ++second.binding.artifactId;
  for (const field of ["jobId", "checkRunId"]) {
    second.binding[field]--;
    retain(1, [original, second]);
    assert.throws(
      () => replay("shared-" + field),
      /Duplicate original consumer upload/u,
    );
    second.binding[field]++;
  }
  // Both the receipt and its redundant index can agree on the wrong attempt.
  // Rebuild the ZIP and both inventories so only the retained binding differs.
  retain(2);
  assert.throws(() => replay("relabelled"), /original consumer upload/u);
  for (const [name, artifacts] of [
    ["missing", [{ ...original, binding: undefined }]],
    ["duplicate", [original, structuredClone(original)]],
    ["foreign-run", [{ ...original, run: 72 }]],
    ["changed-attempt", [{ ...original, attempt: 2 }]],
    [
      "foreign-check",
      [{ ...original, binding: { ...original.binding, runId: 72 } }],
    ],
    [
      "wrong-job",
      [{ ...original, binding: { ...original.binding, jobName: "security" } }],
    ],
    ["changed-digest", [{ ...original, digest: "sha256:" + "c".repeat(64) }]],
  ]) {
    retain(1, artifacts);
    assert.throws(() => replay(name), /original consumer upload/u, name);
    assert.equal(existsSync(join(root, name, "output", "context.json")), false);
  }
  retain(1);
  assert.throws(
    () => replay("downgrade", { ...release, schemaVersion: 3 }),
    /proof inventory version/u,
  );
  write("isolated-result.json", {
    ...files["isolated-result.json"],
    executable: "different",
  });
  assert.throws(() => replay("changed"), /digest differs: isolated-result/u);
});
