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
import { laneInput, standaloneReceipt } from "./ci-proof-fixture.js";
import { temporaryDirectory } from "./temporary-directory.js";
import {
  bundleReleaseAssets,
  acquireArchiveEvidence,
} from "../scripts/release-assets.js";
import { releasePackages, sha256 } from "../scripts/release-contract.js";
import { native } from "../scripts/qualification-process.js";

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
  // The successful second attempt retained the first job's reconciled upload.
  const role = `consumer-${os}-${node}`;
  const identity = {
    run: 71,
    attempt: 1,
    id: 501,
    name: role + "-1-recovery-2",
    digest: "sha256:" + "d".repeat(64),
  };
  const original = {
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
      jobId: 52,
      jobName: `product / Qualify ${os} / Node ${node}`,
      checkRunId: 66,
      checkSuiteId: 70,
      artifactId: identity.id,
      artifactDigest: identity.digest,
      name: identity.name,
      size: 1024,
    },
  };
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
        acquire: (file) => copyFileSync(join(bundle, file), join(output, file)),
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
    ["missing", [identity]],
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
