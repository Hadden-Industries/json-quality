// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import { nativeQualityCachePath } from "../src/installation-controls.js";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  linkSync,
  truncateSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { native, budgets } from "../scripts/qualification-process.js";
import { verifyOwnerTagSignature } from "../scripts/release-signing.js";

test("native tag verification rejects an unapproved valid signer and retains approved rotation keys", (t) => {
  const root = mkdtempSync(join(tmpdir(), "json-owner-signing-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (command, args) => native(command, args, { cwd: root }).trim();
  run("git", ["init", "--quiet"]);
  run("git", ["config", "user.name", "Signing fixture"]);
  run("git", ["config", "user.email", "owner@example.test"]);
  run("git", [
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--allow-empty",
    "--quiet",
    "-m",
    "Fixture source",
  ]);
  const source = run("git", ["rev-parse", "HEAD"]);
  const keys = ["old", "new", "foreign"].map((name) => {
    const path = join(root, name);
    run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", path]);
    return {
      principal: "owner@example.test",
      publicKey: readFileSync(path + ".pub", "utf8")
        .trim()
        .split(" ")
        .slice(0, 2)
        .join(" "),
      path,
    };
  });
  const trust = {
    schemaVersion: 1,
    owner: "maksymshostak",
    keys: keys.slice(0, 2),
  };
  for (const [index, key] of keys.entries()) {
    const tag = `v1.0.${index}`;
    run("git", [
      "-c",
      "gpg.format=ssh",
      "-c",
      `user.signingkey=${key.path}`,
      "tag",
      "-s",
      "-m",
      "Fixture release",
      tag,
    ]);
    const oid = run("git", ["rev-parse", `refs/tags/${tag}`]);
    const verify = () =>
      verifyOwnerTagSignature(tag, oid, source, { trust, cwd: root });
    if (index < 2) assert.equal(verify().owner, "maksymshostak");
    else assert.throws(verify);
    assert.throws(
      () =>
        verifyOwnerTagSignature(tag, oid, "0".repeat(40), { trust, cwd: root }),
      /differs from admitted/u,
    );
  }
});

test("owner tag admission refuses alternate and ambiguous signature formats before native verification", () => {
  const oid = "a".repeat(40),
    source = "b".repeat(40),
    tag = "v1.0.0";
  for (const signature of [
    "-----BEGIN PGP SIGNATURE-----\nYQ==\n-----END PGP SIGNATURE-----\n",
    "-----BEGIN SSH SIGNATURE-----\nYQ==\n-----END SSH SIGNATURE-----\n-----BEGIN PGP SIGNATURE-----\nYQ==\n-----END PGP SIGNATURE-----\n",
    "-----BEGIN SSH SIGNATURE-----\nnot base64\n-----END SSH SIGNATURE-----\n",
  ]) {
    const calls = [];
    assert.throws(
      () =>
        verifyOwnerTagSignature(tag, oid, source, {
          invoke(_command, args) {
            calls.push(args);
            return args[0] === "cat-file" && args[1] === "-t"
              ? "tag\n"
              : `object ${source}\ntype commit\ntag ${tag}\ntagger Owner <owner@example.test> 1 +0000\n\nRelease\n${signature}`;
          },
        }),
      /SSH|signature/,
    );
    assert.ok(
      calls.every((args) => !args.includes("verify-tag")),
      "No alternate verifier may dispatch before format admission",
    );
  }
});
import { ubuntuRunner } from "../scripts/runner-policy.js";
import runtimePolicy from "../assets/node-support.json" with { type: "json" };
import { workflows, expectedJobs } from "../scripts/release-contract.js";
import { MINIMAL_CLI_COMMANDS } from "../scripts/consumer-cli-probe.js";
import {
  historical102Cases,
  historical102Commands,
} from "../scripts/historical-cli-1-0-2.js";
import {
  archiveInventory,
  isPrerelease,
  manualControl,
  packageName,
  repository,
  safeMember,
  sha256,
  sha512,
  validVersion,
  effectJournal,
  jsonBytes,
  npmViewObject,
  retainedRecoveries,
  verifyArchive,
  verifyDecision,
  verifyManifest,
  validateFrozenMatrix,
  verifyProvenance,
  verifyRun,
  verifyNativeStageEvidence,
  verifyShippedLinks,
  releaseArtifactBytes,
  releasePackages,
  releaseNpmTag,
} from "../scripts/release-contract.js";
import {
  journalEffect,
  promotionPlan,
  verifyDraftAssets,
  verifyStageResponse,
  findDraft,
  verifyArchiveSettings,
  verifyCompletedLabels,
  verifyGithubPromotionState,
  recordNoRequest,
  stagePublishArguments,
} from "../scripts/release-effects.js";
import {
  verifyEffectHistory,
  verifyEnvironment,
  verifyTag,
  readEffectHistory,
  readHistoryCheckpoint,
  sealBundle,
  evidenceIndex,
  download,
} from "../scripts/release-provider.js";
import {
  verifyCodeql,
  verifySarif,
  captureCiAssurance,
  verifyOriginalAssurance,
} from "../scripts/release-security.js";
import {
  verifyAudit,
  isolatedNpmEnvironment,
  normalizeFileReferences,
  verifySbom,
  installedInventory,
  stageSourceNativePackages,
  installSourceProduction,
} from "../scripts/release-inventory.js";
import {
  verifyRecoveryRecord,
  reconcilePromotionLabels,
  retainRecovery,
  reconcileObserved,
  verifyArchiveIntent,
} from "../scripts/release-recovery.js";
import {
  verifyPublicMetadata,
  registryBytes,
} from "../scripts/qualify-registry.js";
import {
  verifyReport,
  verifySecurity,
  acquireRecoveryJournal,
  admitRestoration,
  verifyBundle,
  verifyStageFamily,
  controllerReviewFor,
} from "../scripts/release-evidence.js";
import { DEFAULT_PACKAGE_VERIFICATION_LIMITS } from "../src/package-payload.js";
import { legacyNativePackages as nativePackages } from "../scripts/release-identity.js";
import { nodeMatrixFixture } from "./node-matrix-fixture.js";
import { verifyOperationDecision } from "../scripts/release-availability-contract.js";

const source = "a".repeat(40),
  sha = "b".repeat(64);
const bytes = Buffer.from("independent tarball bytes");
test("npm view admits a single npm 12 result and rejects ambiguous or scalar data", () => {
  const metadata = {
    name: "@hadden-industries/json-quality",
    version: "1.0.0-rc.1",
    dist: { integrity: "sha512-example" },
  };
  for (const value of [metadata, { pilot: "1.0.0-rc.1" }]) {
    assert.deepEqual(npmViewObject(JSON.stringify([value])), value);
    assert.deepEqual(npmViewObject(JSON.stringify(value)), value);
  }
  for (const value of [
    [],
    [metadata, metadata],
    [null],
    [[metadata]],
    null,
    "metadata",
    1,
    true,
  ])
    assert.throws(() => npmViewObject(JSON.stringify(value)));
  assert.throws(() => npmViewObject("not JSON"));
});
const policy = JSON.parse(
  readFileSync(new URL("../assets/node-support.json", import.meta.url)),
);
const requiredFiles = [
  "package.json",
  "LICENSE",
  "THIRD-PARTY-NOTICES.md",
  "README.md",
  "src/index.js",
  "src/cli.js",
  "schemas/configuration.schema.json",
  "schemas/effective-policy.schema.json",
  "assets/default-json-quality-policy.json",
  "schemas/event.schema.json",
  "schemas/source-contract.schema.json",
  "schemas/contract-cohort.json",
];
const fixture = () => ({
  schemaVersion: 2,
  package: packageName,
  version: "0.1.0-dev.0",
  source: {
    commit: source,
    tree: "c".repeat(40),
    lockSha256: sha,
    clean: true,
  },
  archive: {
    filename: "candidate.tgz",
    size: bytes.length,
    sha256: sha256(bytes),
    integrity: sha512(bytes),
    files: requiredFiles.map((path) => ({ path, size: 1, sha256: sha })),
  },
  platformArchives: Object.entries(nativePackages).map(([platform, spec]) => ({
    platform,
    package: spec.package,
    version: "0.1.0-dev.0",
    archive: {
      filename: platform + ".tgz",
      size: bytes.length,
      sha256: sha256(bytes),
      integrity: sha512(bytes),
      files: [
        "package.json",
        "LICENSE",
        "component.json",
        "json-quality.node",
        spec.executable,
      ].map((path) => ({ path, size: 1, sha256: sha })),
    },
  })),
  matrix: nodeMatrixFixture(policy),
  policy: structuredClone(policy),
  policySha256: sha,
  toolchain: { node: policy.reference, npm: policy.producerNpm.version },
});
const environment = (phase = "stage") => ({
  GITHUB_REPOSITORY: repository,
  GITHUB_ACTOR: "MaksymShostak",
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_REF: "refs/heads/main",
  GITHUB_WORKFLOW_REF: `${repository}/.github/workflows/${phase === "stage" ? "stage-release.yml" : "promote-release.yml"}@refs/heads/main`,
  GITHUB_SHA: source,
  GITHUB_RUN_ID: "17",
  GITHUB_RUN_ATTEMPT: "2",
  MANIFEST_SHA: sha,
});
function temp(t) {
  const path = mkdtempSync(join(tmpdir(), "json-release-test-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test("release evidence admits bounded native archives above the metadata limit", (t) => {
  const directory = temp(t),
    archive = join(directory, "candidate.tgz");
  writeFileSync(archive, "");
  truncateSync(archive, 20000001);
  const [entry] = evidenceIndex(directory);
  assert.equal(entry.name, "candidate.tgz");
  assert.equal(entry.size, 20000001);
  const release = fixture();
  release.archive.size = entry.size;
  release.archive.files[0].size = 37416808;
  verifyManifest(release);
  const metadata = join(directory, "unexpected.json");
  writeFileSync(metadata, "");
  truncateSync(metadata, entry.size);
  assert.throws(() => evidenceIndex(directory), /oversized evidence/u);
  truncateSync(
    archive,
    DEFAULT_PACKAGE_VERIFICATION_LIMITS.maximumArchiveBytes + 1,
  );
  assert.throws(() => releaseArtifactBytes(archive), /oversized evidence/u);
  release.archive.size =
    DEFAULT_PACKAGE_VERIFICATION_LIMITS.maximumArchiveBytes + 1;
  assert.throws(() => verifyManifest(release), /package transport capability/u);
  release.archive.size = entry.size;
  release.archive.files[0].size =
    DEFAULT_PACKAGE_VERIFICATION_LIMITS.maximumMemberBytes + 1;
  assert.throws(() => verifyManifest(release), /member exceeds/u);
  release.archive.files = Array.from({ length: 5 }, (_, index) => ({
    path: `large-${index}`,
    size: DEFAULT_PACKAGE_VERIFICATION_LIMITS.maximumMemberBytes,
    sha256: sha,
  }));
  assert.throws(() => verifyManifest(release), /expanded bytes exceed/u);
});

test("native SemVer permits intentional zero-major and prerelease identities without accepting ranges", () => {
  for (const version of ["0.1.0", "0.0.1", "1.2.3-alpha.1"])
    assert.equal(validVersion(version), version);
  for (const version of [
    "v1.2.3",
    "1.2.3+build.2",
    "01.2.3",
    "1.2",
    "latest",
    "^1.2.3",
    "1.2.3-01",
    null,
  ])
    assert.throws(() => validVersion(version));
  assert.equal(isPrerelease("0.1.0"), false);
  assert.equal(isPrerelease("0.1.0-rc.1"), true);
});
test("schema and semantic identities independently reject substitutions and unsafe shipment", () => {
  verifyManifest(fixture());
  verifyArchive(bytes, fixture().archive);
  const historical = fixture();
  const linux = ubuntuRunner(historical.policy);
  const earlier = linux === "ubuntu-24.04" ? "ubuntu-26.04" : "ubuntu-24.04";
  historical.matrix.os = historical.matrix.os.map((lane) =>
    lane === linux ? earlier : lane,
  );
  assert.throws(() => verifyManifest(historical));
  historical.policy.platforms = [...historical.matrix.os];
  assert.doesNotThrow(() => verifyManifest(historical));
  const changes = [
    (r) => (r.package = "@other/tool"),
    (r) => (r.source.clean = false),
    (r) => r.archive.files.pop(),
    (r) =>
      r.archive.files.push({ ...r.archive.files[0], path: "PACKAGE.JSON" }),
    (r) => (r.archive.files[0].path = "../escape"),
    (r) => r.matrix.node.splice(0, 1),
    (r) => {
      r.matrix.os = [linux, earlier];
      r.policy.platforms = [...r.matrix.os];
    },
    (r) => (r.toolchain.npm = "0.0.1"),
    (r) => (r.extra = true),
    (r) => r.platformArchives.pop(),
    (r) => (r.platformArchives[1] = structuredClone(r.platformArchives[0])),
    (r) => (r.platformArchives[0].version = "9.9.9"),
    (r) => (r.platformArchives[0].archive.files[0].path = "../escape"),
  ];
  for (const change of changes) {
    const release = fixture();
    change(release);
    assert.throws(() => verifyManifest(release));
  }
  assert.throws(() =>
    verifyArchive(Buffer.from("different"), fixture().archive),
  );
  assert.throws(() =>
    verifyArchive(bytes, {
      ...fixture().archive,
      integrity: sha512(Buffer.from("other")),
    }),
  );
  for (const path of [
    "../bad",
    "/absolute",
    "a/../b",
    "C:/bad",
    "a\\b",
    "a//b",
    "a\n",
  ])
    assert.throws(() => safeMember(path));
});
test("native tar inventory retains bytes and refuses link entries without extracting", async (t) => {
  const directory = temp(t),
    input = join(directory, "package");
  mkdirSync(input);
  writeFileSync(join(input, "README.md"), "payload\r\n");
  const tar = createRequire(process.env.npm_execpath)("tar"),
    archive = join(directory, "input.tgz");
  await tar.c(
    { cwd: directory, gzip: true, file: archive, noDirRecurse: true },
    ["package/README.md"],
  );
  const result = await archiveInventory(archive);
  assert.deepEqual(result.files, [
    { path: "README.md", size: 9, sha256: sha256(Buffer.from("payload\r\n")) },
  ]);
  // The real npm pack corruption tests remain the archive parser's independent adversarial oracle.
});

test("release inventory streams native binary members above the former JSON-sized bound", async (t) => {
  const directory = temp(t),
    input = join(directory, "package");
  mkdirSync(input);
  const binary = randomBytes(36 * 1024 * 1024);
  writeFileSync(join(input, "json-quality.node"), binary);
  writeFileSync(join(input, "package.json"), '{"name":"native-fixture"}\n');
  const archive = join(directory, "native.tgz"),
    tar = createRequire(process.env.npm_execpath)("tar");
  await tar.c({ cwd: directory, gzip: true, file: archive }, [
    "package/json-quality.node",
    "package/package.json",
  ]);
  const result = await archiveInventory(archive);
  assert.equal(
    result.files.find(({ path }) => path === "json-quality.node").sha256,
    sha256(binary),
  );
  assert.equal(result.contents.get("json-quality.node"), null);
  assert.equal(
    JSON.parse(result.contents.get("package.json")).name,
    "native-fixture",
  );
});
test("real hard-link tar members are rejected by the release reader without extraction", async (t) => {
  const root = temp(t);
  mkdirSync(join(root, "package"));
  writeFileSync(join(root, "package", "a"), "payload");
  linkSync(join(root, "package", "a"), join(root, "package", "b"));
  const archive = join(root, "linked.tgz"),
    tar = createRequire(process.env.npm_execpath)("tar");
  await tar.c({ cwd: root, file: archive, gzip: true, noDirRecurse: true }, [
    "package/a",
    "package/b",
  ]);
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'import {archiveInventory} from "./scripts/release-contract.js"; await archiveInventory(process.argv[1]);',
      archive,
    ],
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      encoding: "utf8",
      windowsHide: true,
      timeout: budgets.read,
    },
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Linked or non-file archive member/u);
});
test("installed document links resolve against actual shipment, including reference links", () => {
  const files = [{ path: "README.md" }, { path: "docs/guide.md" }],
    contents = new Map([
      [
        "readme.md",
        Buffer.from(
          "[guide](docs/guide.md) [remote](https://example.test/a) [section](#a)",
        ),
      ],
      ["docs/guide.md", Buffer.from("[home][h]\n[h]: ../README.md\n")],
    ]);
  verifyShippedLinks(files, contents);
  contents.set(
    "docs/guide.md",
    Buffer.from("[unshipped](../scripts/release.js)"),
  );
  assert.throws(() => verifyShippedLinks(files, contents));
});
test("manual effect admission rejects every wrong context before a native request", () => {
  manualControl(environment(), "stage");
  for (const [key, value] of Object.entries({
    GITHUB_REPOSITORY: "attacker/json-quality",
    GITHUB_EVENT_NAME: "push",
    GITHUB_REF: "refs/tags/v1",
    GITHUB_WORKFLOW_REF: `${repository}/.github/workflows/ci.yml@refs/heads/main`,
    GITHUB_SHA: "main",
    GITHUB_RUN_ID: "1\nnext",
  }))
    assert.throws(() =>
      manualControl({ ...environment(), [key]: value }, "stage"),
    );
  verifyEnvironment(
    {
      name: "npm-publication",
      deployment_branch_policy: {
        protected_branches: false,
        custom_branch_policies: true,
      },
    },
    { total_count: 1, branch_policies: [{ name: "main", type: "branch" }] },
    "npm-publication",
  );
  assert.throws(() =>
    verifyEnvironment(
      {
        name: "npm-publication",
        deployment_branch_policy: {
          protected_branches: false,
          custom_branch_policies: true,
        },
      },
      { total_count: 2, branch_policies: [{ name: "main", type: "branch" }] },
      "npm-publication",
    ),
  );
});
function effectStepFixture(conclusion, started_at = "2026-10-18T00:00:00Z") {
  return {
    name: "Apply admitted release effect",
    status: "completed",
    conclusion,
    started_at,
    completed_at: started_at,
  };
}
function recoveryProvider(phase, controller, run, attempt) {
  return {
    run: {
      id: Number(run),
      run_attempt: Number(attempt),
      status: "completed",
      head_sha: controller,
      repository: { full_name: repository },
      head_repository: { full_name: repository },
      path: `.github/workflows/${workflows[phase]}`,
      event: "workflow_dispatch",
      head_branch: "main",
    },
  };
}
function providerFixture() {
  const run = {
    id: 19,
    run_attempt: 2,
    repository: { full_name: repository },
    path: ".github/workflows/stage-release.yml",
    event: "workflow_dispatch",
    head_branch: "main",
    head_sha: source,
    status: "completed",
    conclusion: "success",
  };
  return {
    run,
    jobs: {
      total_count: 2,
      jobs: ["admit", "stage"].map((name, id) => ({
        id: id + 30,
        name,
        status: "completed",
        conclusion: "success",
        head_sha: source,
        run_id: 19,
        run_attempt: 2,
        steps:
          name === "stage"
            ? [
                {
                  name: "Apply admitted release effect",
                  status: "completed",
                  conclusion: "skipped",
                },
              ]
            : [],
      })),
    },
  };
}
for (const phase of ["review", "pilot"])
  test(`current ${phase} acceptance requires a zoned calendar instant`, () => {
    const release = { ...fixture(), schemaVersion: 7, platformArchives: [] };
    const review = phase === "review";
    const graph = review ? "qualification" : "registry";
    const observed = providerFixture();
    const completed = "2024-02-29T23:30:00Z";
    observed.run.path = ".github/workflows/" + workflows[graph];
    observed.run.updated_at = completed;
    const jobs = expectedJobs(graph, release.matrix).map((name, id) => ({
      ...observed.jobs.jobs[0],
      name,
      id: id + 1,
      completed_at: completed,
    }));
    observed.jobs = { jobs, total_count: jobs.length };
    const origin = { run: "19", attempt: "2" };
    const subject = review
      ? { qualification: origin, controller: source, observed }
      : { registry: { ...origin, controller: source }, observed };
    const decisions = review
      ? ["semver", "security", "rights", "retention"]
      : ["consumer", "pilot", "restoration"];
    const verify = (acceptedAt, schemaVersion = 7, kind = phase) => {
      const decision = {
        schemaVersion: review && schemaVersion >= 7 ? 2 : 1,
        phase: kind,
        owner: "maksymshostak",
        source,
        version: release.version,
        manifestSha256: sha,
        acceptedAt,
        ...(review
          ? {
              qualification: origin,
              landedCommit: source,
              controllerSource: source,
              controlDeltaSha256: sha256(Buffer.alloc(0)),
              npmTag: "pilot",
              priorAvailability: {
                npmLatest: { [packageName]: null },
                githubLatest: null,
              },
            }
          : {
              registryRun: origin.run,
              registryAttempt: origin.attempt,
              reviewSha256: sha,
            }),
        decisions: Object.fromEntries(
          decisions.map((name) => [
            name,
            {
              outcome: "accepted",
              reviewer: "owner",
              independent: true,
              rationale: "Reviewed the complete release evidence.",
              evidence: [{ url: "https://example.test/approval", sha256: sha }],
            },
          ]),
        ),
      };
      const raw = jsonBytes(decision);
      return verifyDecision(
        raw,
        sha256(raw),
        { ...release, schemaVersion },
        sha,
        kind,
        subject,
      );
    };
    for (const instant of [
      completed,
      "2024-03-01T01:30:00.000+02:00",
      "2024-02-29T20:00:00-03:30",
    ])
      assert.equal(verify(instant).acceptedAt, instant);
    assert.throws(() => verify("2024-03-01T01:29:59.999+02:00"), /precedes/u);
    for (const invalid of [
      "2024-03-02T12:00:00",
      "2024-03-02",
      "2024-03-02T12:00Z",
      "2024-02-30T12:00:00Z",
      "2025-02-29T23:59:59-03:30",
      "2024-04-31T12:00:00+02:00",
      "2024-03-02T24:00:00Z",
      "2024-03-02T12:00:00+24:00",
      "2024-03-02T12:00:00+02:60",
      "2024-03-02T12:00:00+0200",
      ["2024-03-02T12:00:00Z"],
    ])
      assert.throws(() => verify(invalid), /acceptedAt/u, String(invalid));
    const historical = "2024-03-02T12:00:00";
    assert.equal(verify(historical, 6).acceptedAt, historical);
    if (!review)
      assert.equal(verify(historical, 7, "restoration").acceptedAt, historical);
  });

test("provider admission denies missing, duplicate, skipped, stale-attempt and wrong-source jobs", () => {
  verifyRun(providerFixture(), "stage", source, fixture().matrix);
  for (const mutate of [
    (p) => (p.run.event = "push"),
    (p) => (p.run.path = ".github/workflows/ci.yml"),
    (p) => p.jobs.jobs.pop(),
    (p) => (p.jobs.total_count = 3),
    (p) => (p.jobs.jobs[1].name = "admit"),
    (p) => (p.jobs.jobs[1].conclusion = "skipped"),
    (p) => (p.jobs.jobs[1].run_attempt = 1),
    (p) => (p.jobs.jobs[1].head_sha = "d".repeat(40)),
  ]) {
    const p = providerFixture();
    mutate(p);
    assert.throws(() => verifyRun(p, "stage", source, fixture().matrix));
  }
});
test("archive credit requires the exact roster of its producing workflow revision", () => {
  const provider = providerFixture();
  provider.run.path = ".github/workflows/github-release.yml";
  provider.jobs.jobs[1].name = "archive";
  assert.throws(
    () => verifyRun(provider, "archive", source, fixture().matrix),
    /Incomplete provider jobs/u,
  );
  const old = structuredClone(provider);
  old.run.id = 40084806703;
  for (const job of old.jobs.jobs) job.run_id = old.run.id;
  verifyRun(old, "archive", source, fixture().matrix, { historical: true });

  const gate = { ...provider.jobs.jobs[0], id: 99, name: "writer-result" };
  provider.jobs.jobs.push(gate);
  provider.jobs.total_count++;
  assert.throws(() =>
    verifyRun(provider, "archive", source, fixture().matrix, {
      historical: true,
    }),
  );
  const resultOnly = structuredClone(provider);
  resultOnly.run.head_sha = "b79ea3fa6cc7353ee522777ddd5264faf6074165";
  for (const job of resultOnly.jobs.jobs)
    job.head_sha = resultOnly.run.head_sha;
  verifyRun(resultOnly, "archive", resultOnly.run.head_sha, fixture().matrix, {
    historical: true,
  });
  gate.name = "complete";
  verifyRun(provider, "archive", source, fixture().matrix);

  gate.conclusion = "failure";
  assert.throws(() => verifyRun(provider, "archive", source, fixture().matrix));
  provider.run.conclusion = "failure";
  provider.jobs.jobs[1].conclusion = "failure";
  verifyRun(provider, "archive", source, fixture().matrix, {
    reconciled: true,
  });
});
test("native staging admits GitHub's exact skipped matrix display name while core still requires both successful lanes", () => {
  const release = fixture(),
    observed = providerFixture(),
    skippedName =
      "inputs.stage_phase == 'core' && format('native-public ({0})', matrix.os) || 'native-public'";
  observed.jobs.jobs.push({
    ...observed.jobs.jobs[0],
    id: 99,
    name: skippedName,
    conclusion: "skipped",
  });
  observed.jobs.total_count++;
  verifyRun(observed, "stage", source, release.matrix, {
    stagePhase: "natives",
  });
  for (const mutate of [
    (value) => (value.jobs.jobs[2].name += " "),
    (value) => (value.jobs.jobs[2].conclusion = "success"),
    (value) => (value.jobs.jobs[2].run_attempt = 1),
    (value) => (value.jobs.jobs[2].head_sha = "d".repeat(40)),
  ]) {
    const changed = structuredClone(observed);
    mutate(changed);
    assert.throws(() =>
      verifyRun(changed, "stage", source, release.matrix, {
        stagePhase: "natives",
      }),
    );
  }
  assert.throws(() =>
    verifyRun(observed, "stage", source, release.matrix, {
      stagePhase: "core",
    }),
  );
  observed.jobs.jobs.pop();
  for (const [index, os] of release.matrix.os.entries())
    observed.jobs.jobs.push({
      ...observed.jobs.jobs[0],
      id: 100 + index,
      name: `native-public (${os})`,
    });
  observed.jobs.total_count = observed.jobs.jobs.length;
  verifyRun(observed, "stage", source, release.matrix, { stagePhase: "core" });
  observed.jobs.jobs[2].conclusion = "skipped";
  assert.throws(() =>
    verifyRun(observed, "stage", source, release.matrix, {
      stagePhase: "core",
    }),
  );
});
test("native staging retains completed effects when only the later evidence upload fails", () => {
  const observed = providerFixture(),
    release = fixture(),
    stage = observed.jobs.jobs[1];
  observed.run.conclusion = "failure";
  stage.conclusion = "failure";
  stage.steps = [
    {
      name: "Apply admitted release effect",
      status: "completed",
      conclusion: "success",
    },
    {
      name: "Run ./.github/actions/upload-writer-evidence",
      status: "completed",
      conclusion: "failure",
    },
  ];
  observed.jobs.jobs.push({
    ...observed.jobs.jobs[0],
    id: 99,
    name: "native-public",
    conclusion: "skipped",
  });
  observed.jobs.total_count++;
  const original = structuredClone(observed);
  const accepted = verifyRun(observed, "stage", source, release.matrix, {
    stagePhase: "natives",
  });
  assert.equal(accepted.run.conclusion, "failure");
  assert.deepEqual(observed, original);
  for (const mutate of [
    (value) => (value.run.conclusion = "cancelled"),
    (value) => (value.jobs.jobs[0].conclusion = "failure"),
    (value) => (value.jobs.jobs[1].steps[0].conclusion = "failure"),
    (value) => (value.jobs.jobs[1].steps[0].conclusion = "skipped"),
    (value) => (value.jobs.jobs[1].steps[1].name = "Unrelated failed step"),
    (value) => (value.jobs.jobs[1].steps[1].status = "in_progress"),
    (value) => value.jobs.jobs[1].steps.reverse(),
    (value) =>
      value.jobs.jobs[1].steps.push({
        name: "Failed cleanup",
        status: "completed",
        conclusion: "failure",
      }),
    (value) =>
      value.jobs.jobs[1].steps.push({ ...value.jobs.jobs[1].steps[0] }),
  ]) {
    const changed = structuredClone(observed);
    mutate(changed);
    assert.throws(() =>
      verifyRun(changed, "stage", source, release.matrix, {
        stagePhase: "natives",
      }),
    );
  }
  assert.throws(() =>
    verifyRun(observed, "stage", source, release.matrix, {
      stagePhase: "core",
    }),
  );
  assert.throws(() => verifyRun(observed, "stage", source, release.matrix));
});

test("completed native-stage custody binds both original requests, outcomes and later package origins", () => {
  const release = fixture(),
    manifestSha = "b".repeat(64),
    origin = {
      run: "17",
      attempt: "1",
      controller: source,
      phase: "natives",
      reviewSha256: "c".repeat(64),
    },
    records = [],
    stages = [],
    origins = {};
  for (const [index, subject] of release.platformArchives.entries()) {
    const intent = {
      state: "intent",
      operation: `stage:${subject.package}`,
      package: subject.package,
      version: release.version,
      source,
      manifestSha256: manifestSha,
      integrity: subject.archive.integrity,
      run: origin.run,
      attempt: origin.attempt,
      controller: origin.controller,
      guard: { reviewSha256: origin.reviewSha256 },
    };
    const stageId = `native-stage-${index}`;
    records.push(intent, {
      state: "completed",
      intentSha256: sha256(Buffer.from(JSON.stringify(intent) + "\n")),
      result: { stageId, state: "staged-awaiting-owner" },
    });
    stages.push({
      package: subject.package,
      version: release.version,
      integrity: subject.archive.integrity,
      stageId,
      state: "staged-awaiting-owner",
    });
    origins[subject.package] = {
      ...origin,
      package: subject.package,
      integrity: subject.archive.integrity,
      stageId,
    };
  }
  const journal = Buffer.from(
      records.map((record) => JSON.stringify(record)).join("\n") + "\n",
    ),
    context = {
      nativeStage: origin,
      stage: { run: "18", phase: "core" },
      packageOrigins: origins,
    },
    outcome = {
      schemaVersion: 2,
      manifestSha256: manifestSha,
      origin,
      origins,
      subject: {
        package: release.package,
        version: release.version,
        source,
        integrity: release.archive.integrity,
      },
      journalSha256: sha256(journal),
      result: {
        state: "staged-awaiting-owner",
        stageId: stages.at(-1).stageId,
        stages,
      },
    },
    files = new Map([
      ["context.json", jsonBytes(context)],
      ["native-stage-outcome.json", jsonBytes(outcome)],
      [effectJournal("stage", origin), journal],
    ]);
  const verify = (values) =>
    verifyNativeStageEvidence(release, origin, manifestSha, (name) => {
      assert.ok(values.has(name));
      return values.get(name);
    });
  assert.deepEqual(verify(files), outcome);
  for (const [name, mutate] of [
    ["native-stage-outcome.json", (value) => value.result.stages.pop()],
    [
      "native-stage-outcome.json",
      (value) =>
        (value.result.stages[1].stageId = value.result.stages[0].stageId),
    ],
    [
      "native-stage-outcome.json",
      (value) => (value.journalSha256 = "0".repeat(64)),
    ],
    [
      "native-stage-outcome.json",
      (value) => (value.origins[stages[0].package].controller = "d".repeat(40)),
    ],
    [
      "context.json",
      (value) => (value.packageOrigins[stages[0].package].stageId = "changed"),
    ],
    ["context.json", (value) => (value.stage.run = origin.run)],
  ]) {
    const changed = new Map(files),
      value = JSON.parse(changed.get(name));
    mutate(value);
    changed.set(name, jsonBytes(value));
    assert.throws(() => verify(changed));
  }
  for (const mutate of [
    (value) => (value[1].state = "outcome-unknown"),
    (value) => (value[0].source = "d".repeat(40)),
    (value) => (value[0].guard.reviewSha256 = "d".repeat(64)),
    (value) => (value[1].intentSha256 = "0".repeat(64)),
    (value) => value.pop(),
  ]) {
    const changed = new Map(files),
      value = structuredClone(records);
    mutate(value);
    const bytes = Buffer.from(
        value.map((record) => JSON.stringify(record)).join("\n") + "\n",
      ),
      metadata = structuredClone(outcome);
    metadata.journalSha256 = sha256(bytes);
    changed.set(effectJournal("stage", origin), bytes);
    changed.set("native-stage-outcome.json", jsonBytes(metadata));
    assert.throws(() => verify(changed));
  }
});

test("durable request intent precedes native execution and unknown outcomes forbid replay", (t) => {
  const path = join(temp(t), "stage.jsonl"),
    release = fixture();
  let calls = 0;
  const outcome = journalEffect(
    path,
    release,
    "stage",
    () => {
      calls++;
      assert.equal(JSON.parse(readFileSync(path, "utf8")).state, "intent");
      return { stageId: "native-stage" };
    },
    { env: environment() },
  );
  assert.equal(outcome.state, "completed");
  assert.equal(calls, 1);
  const p = providerFixture();
  p.jobs.jobs[1].steps = [effectStepFixture("success")];
  // Use the actual journal origin, independently attributed by the provider.
  p.run.id = 17;
  p.run.run_attempt = 2;
  for (const job of p.jobs.jobs) job.run_id = 17;
  p.journal = readFileSync(path);
  assert.equal(
    verifyEffectHistory(
      [p],
      { run: "20", attempt: "1" },
      { package: release.package, version: release.version },
    ).length,
    1,
  );
  for (const change of [
    (entry) => delete entry.journal,
    (entry) =>
      (entry.journal = Buffer.from(
        readFileSync(path, "utf8").split("\n")[0] + "\n",
      )),
    (entry) => (entry.run.status = "in_progress"),
    (entry) => (entry.jobs.total_count = 7),
  ]) {
    const copy = structuredClone(p);
    copy.journal = Buffer.from(p.journal);
    change(copy);
    assert.throws(() =>
      verifyEffectHistory(
        [copy],
        { run: "20", attempt: "1" },
        { package: release.package, version: release.version },
      ),
    );
  }
  const unknown = join(temp(t), "unknown.jsonl");
  assert.throws(() =>
    journalEffect(
      unknown,
      release,
      "stage",
      () => {
        throw new Error("response lost");
      },
      { env: environment() },
    ),
  );
  const records = readFileSync(unknown, "utf8")
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.equal(records[1].state, "outcome-unknown");
});
test("recovery binds original request bytes and cannot become authority to replay an unknown request", (t) => {
  const path = join(temp(t), "stage.jsonl"),
    release = fixture();
  assert.throws(() =>
    journalEffect(
      path,
      release,
      `stage:${release.package}`,
      () => {
        throw new Error("lost response");
      },
      { env: environment() },
    ),
  );
  const journal = readFileSync(path),
    record = {
      schemaVersion: 1,
      owner: "maksymshostak",
      version: release.version,
      manifestSha256: sha,
      phase: "stage",
      run: "17",
      attempt: "2",
      journalSha256: sha256(journal),
      acceptedAt: "2026-10-18T00:00:00Z",
      rationale: "Owner reconciled this exact original native stage.",
    };
  assert.equal(verifyRecoveryRecord(record, release, sha, journal).length, 2);
  for (const change of [
    (r) => (r.owner = "other"),
    (r) => (r.journalSha256 = "a".repeat(64)),
    (r) => (r.attempt = "3"),
    (r) => (r.version = "1.0.0"),
  ]) {
    const copy = structuredClone(record);
    change(copy);
    assert.throws(() => verifyRecoveryRecord(copy, release, sha, journal));
  }
  let called = false;
  assert.throws(() =>
    journalEffect(
      path,
      release,
      "stage",
      () => {
        called = true;
      },
      { env: environment() },
    ),
  );
  assert.equal(called, false);
  const interrupted = Buffer.from(journal.toString().split("\n")[0] + "\n");
  assert.equal(
    verifyRecoveryRecord(
      { ...record, journalSha256: sha256(interrupted) },
      release,
      sha,
      interrupted,
    ).length,
    1,
  );
  const prior = providerFixture();
  prior.run.id = 17;
  for (const job of prior.jobs.jobs) job.run_id = 17;
  prior.jobs.jobs[1].steps = [effectStepFixture("failure")];
  prior.journal = journal;
  assert.throws(() =>
    verifyEffectHistory(
      [prior],
      { run: "20", attempt: "1" },
      { package: release.package, version: release.version },
    ),
  );
  assert.equal(
    verifyEffectHistory(
      [prior],
      { run: "20", attempt: "1" },
      { package: release.package, version: release.version },
      { entries: [{ record, observed: { publicVersion: release.version } }] },
    ).length,
    1,
  );
});
test("native stage responses bind exact package, version, bytes and inspectable stage identity", () => {
  const release = fixture(),
    response = {
      [packageName]: {
        name: packageName,
        version: release.version,
        integrity: release.archive.integrity,
        stageId: "stage-17",
      },
    };
  assert.equal(
    verifyStageResponse(response, release).state,
    "staged-awaiting-owner",
  );
  for (const change of [
    (r) => (r[packageName].version = "0.1.1"),
    (r) => (r[packageName].integrity = sha512(Buffer.from("wrong"))),
    (r) => (r[packageName].stageId = ""),
    (r) => (r.other = {}),
  ]) {
    const copy = structuredClone(response);
    change(copy);
    assert.throws(() => verifyStageResponse(copy, release));
  }
});

test("a staged release requires all three independent native identities in publication order", () => {
  const release = fixture(),
    stages = releasePackages(release).map((subject, index) => ({
      package: subject.package,
      version: subject.version,
      integrity: subject.archive.integrity,
      stageId: `stage-${index}`,
    }));
  verifyStageFamily(stages, release);
  for (const change of [
    (values) => values.pop(),
    (values) => values.reverse(),
    (values) => (values[1].integrity = sha512(Buffer.from("substituted"))),
    (values) => (values[1].stageId = values[0].stageId),
  ]) {
    const copy = structuredClone(stages);
    change(copy);
    assert.throws(() => verifyStageFamily(copy, release));
  }
});

test("partial platform staging records its real subject and refuses replay after response loss", (t) => {
  const release = fixture(),
    subjects = releasePackages(release),
    path = join(temp(t), "family.jsonl"),
    env = environment("stage");
  journalEffect(
    path,
    { ...release, ...subjects[0] },
    `stage:${subjects[0].package}`,
    () => ({ stageId: "first" }),
    { env },
  );
  assert.throws(() =>
    journalEffect(
      path,
      { ...release, ...subjects[1] },
      `stage:${subjects[1].package}`,
      () => {
        throw new Error("lost response");
      },
      { env },
    ),
  );
  let executed = false;
  assert.throws(
    () =>
      journalEffect(
        path,
        release,
        `stage:${release.package}`,
        () => {
          executed = true;
        },
        { env },
      ),
    /Unknown request/u,
  );
  assert.equal(executed, false);
  const records = readFileSync(path, "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(records[0].package, subjects[0].package);
  assert.equal(records[2].package, subjects[1].package);
});

function bundleFixture(directory, version = "0.1.0-dev.0") {
  mkdirSync(directory);
  const release = fixture();
  release.version = version;
  for (const entry of release.platformArchives) entry.version = version;
  const manifest = jsonBytes(release);
  writeFileSync(join(directory, "release-manifest.json"), manifest);
  writeFileSync(join(directory, release.archive.filename), bytes);
  for (const entry of release.platformArchives)
    writeFileSync(join(directory, entry.archive.filename), bytes);
  const digest = sha256(manifest);
  sealBundle(directory, digest);
  return { release, digest };
}

test("bundle admission binds the manifest and archives to the evidence index", (t) => {
  const directory = join(temp(t), "admitted");
  const { release, digest } = bundleFixture(directory);
  assert.deepEqual(verifyBundle(directory, digest), release);
  const path = join(directory, "evidence-index.json");
  const index = JSON.parse(readFileSync(path, "utf8"));
  for (const name of [
    "release-manifest.json",
    ...releasePackages(release).map(({ archive }) => archive.filename),
  ]) {
    const changed = structuredClone(index);
    changed.files.find((entry) => entry.name === name).sha256 = "0".repeat(64);
    writeFileSync(path, jsonBytes(changed));
    assert.throws(
      () => verifyBundle(directory, digest),
      (error) =>
        error.code === "ERR_ASSERTION" &&
        error.message.startsWith(`Indexed SHA256 differs: ${name}`),
    );
  }

  writeFileSync(
    join(directory, release.archive.filename),
    Buffer.alloc(bytes.length),
  );
  sealBundle(directory, digest);
  assert.throws(
    () => verifyBundle(directory, digest),
    /Tarball SHA256 differs/u,
  );
});

test("interrupted archival imports only owner-bound intent and journal without resealing original evidence", (t) => {
  const root = temp(t),
    directory = join(root, "admitted"),
    original = join(root, "original");
  const { release, digest } = bundleFixture(directory);
  bundleFixture(original);
  const index = readFileSync(join(original, "evidence-index.json"));
  const name = effectJournal("archive", { run: "17", attempt: "2" });
  assert.throws(() =>
    journalEffect(
      join(original, name),
      release,
      "archive",
      () => {
        throw new Error("lost");
      },
      { env: { ...environment("archive"), MANIFEST_SHA: digest } },
    ),
  );
  // A hard stop leaves the final intent without either completion or unknown outcome.
  const journal = Buffer.from(
    readFileSync(join(original, name), "utf8").split("\n")[0] + "\n",
  );
  writeFileSync(join(original, name), journal);
  const intent = jsonBytes({
    schemaVersion: 1,
    manifestSha256: digest,
    assets: [
      { name: "LICENSE", size: 7, sha256: sha256(Buffer.from("license")) },
    ],
  });
  writeFileSync(join(original, "archive-assets-intent.json"), intent);
  writeFileSync(join(original, "LICENSE"), "license");
  const record = {
    schemaVersion: 1,
    owner: "maksymshostak",
    phase: "archive",
    version: release.version,
    manifestSha256: digest,
    run: "17",
    attempt: "2",
    disposition: "complete-read-only",
    journalSha256: sha256(journal),
    assetsIntentSha256: sha256(intent),
    artifactSha256: sha,
    acceptedAt: "2026-10-24T10:00:00Z",
    rationale:
      "Observe the immutable archive without repeating any publication request.",
  };
  assert.throws(() => verifyBundle(original, digest), /Unindexed/u);
  assert.deepEqual(verifyBundle(original, digest, record), release);
  const env = { MANIFEST_SHA: digest, RECOVERY_JSON: JSON.stringify(record) };
  acquireRecoveryJournal(directory, root, env, () => ({
    directory: original,
    identity: { digest: `sha256:${sha}` },
  }));
  assert.deepEqual(readFileSync(join(directory, name)), journal);
  assert.deepEqual(
    readFileSync(join(directory, "archive-assets-intent.json")),
    intent,
  );
  assert.deepEqual(readFileSync(join(original, "evidence-index.json")), index);
  assert.deepEqual(verifyBundle(directory, digest), release);
  writeFileSync(
    join(directory, "context.json"),
    jsonBytes({ registry: { run: "13", attempt: "1" } }),
  );
  const live = {
    id: 123,
    immutable: true,
    draft: false,
    assets: [
      {
        name: "LICENSE",
        size: 7,
        digest: `sha256:${sha256(Buffer.from("license"))}`,
      },
    ],
  };
  writeFileSync(
    join(directory, "signed-tag.json"),
    jsonBytes({ reference: { object: { sha: "a".repeat(40) } } }),
  );
  const commands = [];
  const readers = {
    provider: (run, attempt) =>
      recoveryProvider(
        "archive",
        environment("archive").GITHUB_SHA,
        run,
        attempt,
      ),
    api: () => live,
    observeReleaseAttestation: (request) => {
      assert.equal(request.tagSha, "a".repeat(40));
      assert.equal(request.releaseId, live.id);
      assert.deepEqual(request.assets, JSON.parse(intent).assets);
      commands.push("readiness");
    },
    gh: (args) => {
      assert.ok(
        ["download", "verify"].includes(args[1]),
        "Recovery attempted a release mutation",
      );
      commands.push(args[1]);
      if (args[1] === "download")
        writeFileSync(join(args.at(-1), "LICENSE"), "license");
      return "{}";
    },
    verifyNativeAssets: (version, downloaded, assets) => {
      commands.push("assets");
      assert.equal(version, release.version);
      assert.equal(
        readFileSync(join(downloaded, "LICENSE"), "utf8"),
        "license",
      );
      assert.deepEqual(assets, JSON.parse(intent).assets);
      return assets.map(({ name }) => ({ name, nativeOutputSha256: sha }));
    },
  };
  const recovered = reconcileObserved(
    directory,
    join(root, "readback"),
    env,
    readers,
  );
  assert.deepEqual(commands, ["download", "readiness", "verify", "assets"]);
  assert.equal(recovered.archive.observed.immutableRelease, 123);
  assert.equal(recovered.archive.observed.attestations.length, 1);
  assert.deepEqual(
    JSON.parse(readFileSync(join(directory, "context.json"))).archive,
    { run: "17", attempt: "2", controller: environment("archive").GITHUB_SHA },
  );
  assert.deepEqual(readFileSync(join(directory, name)), journal);
  live.assets[0].digest = `sha256:${"d".repeat(64)}`;
  assert.throws(() =>
    reconcileObserved(directory, join(root, "bad-readback"), env, readers),
  );
  assert.throws(() =>
    verifyArchiveIntent(
      directory,
      { ...record, assetsIntentSha256: "c".repeat(64) },
      digest,
    ),
  );
  assert.throws(() =>
    verifyBundle(original, digest, { ...record, disposition: "repeat" }),
  );
  writeFileSync(join(original, "foreign.json"), "{}");
  assert.throws(
    () => verifyBundle(original, digest, record),
    /Unexpected interrupted/u,
  );
  rmSync(join(original, "foreign.json"));
  writeFileSync(
    join(original, release.archive.filename),
    "tampered indexed archive",
  );
  assert.throws(() => verifyBundle(original, digest, record));
});

test("controller forward-fix authority is confined to observed read-only archival", () => {
  const original = { controllerSource: source },
    env = { REVIEW_SHA: sha, MANIFEST_SHA: "c".repeat(64) };
  const reviewed = {
    owner: "maksymshostak",
    originalReviewSha256: sha,
    manifestSha256: env.MANIFEST_SHA,
  };
  const recovery = {
    archive: {
      record: { disposition: "complete-read-only", controllerReview: reviewed },
      observed: { immutableRelease: 123, assets: [{ name: "LICENSE" }] },
    },
  };
  assert.equal(
    controllerReviewFor(original, env, "archive", recovery),
    reviewed,
  );
  for (const phase of ["stage", "registry", "promote"])
    assert.equal(controllerReviewFor(original, env, phase, recovery), original);
  for (const key of ["owner", "originalReviewSha256", "manifestSha256"]) {
    const bad = structuredClone(recovery);
    bad.archive.record.controllerReview[key] = "substituted";
    assert.throws(() => controllerReviewFor(original, env, "archive", bad));
  }
  const missingObservation = structuredClone(recovery);
  missingObservation.archive.observed.immutableRelease = null;
  assert.throws(() =>
    controllerReviewFor(original, env, "archive", missingObservation),
  );
});

test("read-only archive completion emits no-request without claiming an original effect", (t) => {
  const directory = temp(t),
    env = environment("archive");
  recordNoRequest(directory, "archive", env);
  recordNoRequest(directory, "archive", env);
  const marker = JSON.parse(
    readFileSync(join(directory, "no-effect-archive-17-2.json")),
  );
  assert.equal(marker.state, "no-request");
  assert.equal(marker.controller, env.GITHUB_SHA);
  assert.equal(marker.run, "17");
  const journal = join(directory, "archive-17-2.jsonl");
  writeFileSync(journal, "original unknown intent\n");
  assert.throws(() => recordNoRequest(directory, "archive", env), /conflicts/u);
  assert.equal(readFileSync(journal, "utf8"), "original unknown intent\n");
});
test("expired partial pilot custody uses the exact reviewed signed-history effect without replay", async (t) => {
  for (const scenario of [
    "clean archive",
    "carried journal without operation",
    "available ordinary promotion",
  ])
    await t.test(scenario, (subtest) => {
      const root = temp(subtest),
        directory = join(root, "admitted");
      const { release, digest } = bundleFixture(directory, "1.2.0");
      const env = {
        ...environment("promote"),
        MANIFEST_SHA: digest,
        REVIEW_SHA: sha,
        PROMOTION_SERVICE: "npm",
      };
      const marker = { id: 10, tag_name: "v1.2.0", prerelease: false };
      const family = {
        schemaVersion: 2,
        operation: "retire-pilot",
        stableVersion: "1.2.0",
        retiredVersion: "1.2.0",
        subjects: [...release.platformArchives, release].map((subject) => ({
          package: subject.package,
          selected: true,
          prior: "1.2.0",
          target: null,
          removalApproved: true,
        })),
        github: { selected: false, prior: marker, target: marker },
      };
      const target = {
        version: release.version,
        manifestSha256: digest,
        releaseId: marker.id,
      };
      const operation = {
        schemaVersion: 2,
        phase: "availability",
        owner: "maksymshostak",
        source: release.source.commit,
        version: release.version,
        manifestSha256: digest,
        originalReviewSha256: sha,
        controllerSource: env.GITHUB_SHA,
        sourceReleaseId: marker.id,
        acceptedAt: new Date().toISOString(),
        rationale:
          "Retire the exact accepted pilot family without changing stable defaults.",
        family,
        targets: [target],
        retiredTarget: { ...target, prerelease: false },
        historyCheckpoint: {
          tag: "release-history-fixture",
          tagSha: "c".repeat(40),
          sha256: "d".repeat(64),
        },
      };
      const originalDecision = structuredClone(operation);
      if (scenario === "available ordinary promotion") {
        originalDecision.family = {
          ...family,
          operation: "promote",
          subjects: family.subjects.map((subject) => ({
            ...subject,
            prior: "1.1.0",
            target: "1.2.0",
            integrity: release.archive.integrity,
          })),
          github: {
            selected: true,
            prior: { id: 9, tag_name: "v1.1.0", prerelease: false },
            target: marker,
            targetPrior: marker,
          },
        };
      }
      const operationBytes = jsonBytes(originalDecision),
        operationId = sha256(operationBytes);
      verifyOperationDecision(operationBytes, operationId, release, env);
      const originalDirectory = join(root, "original-custody");
      mkdirSync(originalDirectory);
      const original = {
        phase: "promote",
        service: "npm",
        run: env.GITHUB_RUN_ID,
        attempt: env.GITHUB_RUN_ATTEMPT,
        operationId,
        manifestSha256: digest,
      };
      const name = effectJournal("promote", original);
      const subject = release.platformArchives[0];
      assert.throws(
        () =>
          journalEffect(
            join(originalDirectory, name),
            { ...release, ...subject },
            `npm-${scenario === "available ordinary promotion" ? "latest" : "pilot"}:${subject.package}`,
            (acknowledge) => {
              acknowledge();
              throw new Error("lost response");
            },
            {
              env,
              guard: {
                operationId,
                family: { ...originalDecision.family, operationId },
              },
            },
          ),
        /lost response/,
      );
      const journal = readFileSync(join(originalDirectory, name));
      const intentSha = sha256(
        Buffer.from(journal.toString().split("\n")[0] + "\n"),
      );
      const acknowledgementName = `${name}.${intentSha}.ack.json`;
      const acknowledgement = readFileSync(
        join(originalDirectory, acknowledgementName),
      );
      original.journalSha256 = sha256(journal);
      const recovery = {
        ...original,
        schemaVersion: 1,
        owner: "maksymshostak",
        version: release.version,
        acceptedAt: new Date().toISOString(),
        rationale:
          "Settle original pilot removal by independent native readback before continuing.",
      };
      const remaining = structuredClone(operation);
      remaining.originalEffect = original;
      remaining.family.subjects[0].prior = null;
      remaining.family.subjects[0].noOpApproved = true;
      env.OPERATION_JSON = JSON.stringify(remaining);
      env.OPERATION_SHA = sha256(Buffer.from(env.OPERATION_JSON));
      env.RECOVERY_JSON = JSON.stringify(recovery);
      const history = {
        entries: [
          {
            ...original,
            journal: journal.toString("base64"),
            operationEvidence: {
              "availability-operation.json": operationBytes.toString("base64"),
            },
            acknowledgements: {
              [acknowledgementName]: acknowledgement.toString("base64"),
            },
          },
        ],
      };
      if (scenario !== "clean archive") {
        writeFileSync(join(directory, name), journal);
        if (scenario === "available ordinary promotion")
          writeFileSync(
            join(directory, "availability-operation.json"),
            operationBytes,
          );
        sealBundle(directory, digest);
      }
      let reads = 0;
      const acquireOriginal = () =>
        acquireRecoveryJournal(
          directory,
          root,
          env,
          () => {
            throw Object.assign(new Error("expired native artifact"), {
              httpStatus: 404,
            });
          },
          (checkpoint) => {
            // Only the authenticated history transport is substituted; native signature/index
            // admission has independent real-crypto and digest-binding regressions.
            assert.deepEqual(checkpoint, operation.historyCheckpoint);
            reads++;
            return history;
          },
        );
      if (scenario === "available ordinary promotion") {
        assert.throws(acquireOriginal, /retire-pilot/);
        return;
      }
      acquireOriginal();
      assert.equal(reads, 1);
      assert.deepEqual(readFileSync(join(directory, name)), journal);
      assert.deepEqual(
        readFileSync(join(directory, acknowledgementName)),
        acknowledgement,
      );
      assert.deepEqual(
        readFileSync(
          join(
            directory,
            "recovery-operations",
            operationId,
            "availability-operation.json",
          ),
        ),
        operationBytes,
      );
      assert.deepEqual(verifyBundle(directory, digest), release);
      const rejected = join(root, "rejected");
      bundleFixture(rejected, "1.2.0");
      assert.throws(
        () =>
          acquireRecoveryJournal(
            rejected,
            join(root, "rejected-work"),
            {
              ...env,
              RECOVERY_JSON: JSON.stringify({
                ...recovery,
                operationId: "0".repeat(64),
              }),
            },
            () => {
              throw Object.assign(new Error("expired native artifact"), {
                httpStatus: 404,
              });
            },
            () => {
              throw new Error(
                "Mismatched effects must refuse before history lookup",
              );
            },
          ),
        /differs from the reviewed/,
      );
    });
});

test("promotion admission acquires original unknown journal independently of its archival predecessor", (t) => {
  const root = temp(t),
    directory = join(root, "admitted"),
    original = join(root, "original");
  const { release, digest } = bundleFixture(directory);
  bundleFixture(original);
  const name = effectJournal("promote", { run: "17", attempt: "2" });
  assert.throws(() =>
    journalEffect(
      join(original, name),
      release,
      "npm-latest",
      () => {
        throw new Error("lost response");
      },
      { env: { ...environment("promote"), MANIFEST_SHA: digest } },
    ),
  );
  sealBundle(original, digest);
  const journal = readFileSync(join(original, name));
  const record = {
    schemaVersion: 1,
    owner: "maksymshostak",
    version: release.version,
    manifestSha256: digest,
    phase: "promote",
    run: "17",
    attempt: "2",
    journalSha256: sha256(journal),
    acceptedAt: "2026-10-18T00:00:00Z",
    rationale:
      "Owner observed the exact successful npm label after response loss.",
    targetVersion: release.version,
  };
  const env = { MANIFEST_SHA: digest, RECOVERY_JSON: JSON.stringify(record) };
  let downloads = 0;
  acquireRecoveryJournal(
    directory,
    root,
    env,
    (run, attempt, artifact, scratch) => {
      downloads++;
      assert.deepEqual(
        [run, attempt, artifact],
        ["17", "2", "effect-promote-2"],
      );
      assert.equal(scratch, join(root, "recovery-acquisition"));
      return { directory: original };
    },
  );
  assert.deepEqual(readFileSync(join(directory, name)), journal);
  assert.deepEqual(verifyBundle(directory, digest), release);
  acquireRecoveryJournal(directory, root, env, () => {
    throw new Error("must reuse admitted bytes");
  });
  assert.equal(downloads, 1);
  const bad = join(root, "bad");
  bundleFixture(bad);
  assert.throws(() =>
    acquireRecoveryJournal(
      bad,
      root,
      {
        ...env,
        RECOVERY_JSON: JSON.stringify({ ...record, journalSha256: sha }),
      },
      () => ({ directory: original }),
    ),
  );
});

test("owner abandonment settles only attempted old-version stages without admitting an incomplete family or replay", (t) => {
  const root = temp(t),
    original = join(root, "original"),
    current = join(root, "current"),
    old = bundleFixture(original),
    next = bundleFixture(current, "0.2.0-dev.0"),
    subject = old.release.platformArchives[0],
    env = { ...environment(), MANIFEST_SHA: old.digest },
    journalPath = join(
      original,
      effectJournal("stage", { run: "17", attempt: "2" }),
    );
  assert.throws(() =>
    journalEffect(
      journalPath,
      { ...old.release, ...subject },
      `stage:${subject.package}`,
      () => {
        throw new Error("lost first platform response");
      },
      { env },
    ),
  );
  sealBundle(original, old.digest);
  const journal = readFileSync(journalPath),
    record = {
      schemaVersion: 1,
      owner: "maksymshostak",
      phase: "stage",
      run: "17",
      attempt: "2",
      version: old.release.version,
      manifestSha256: old.digest,
      journalSha256: sha256(journal),
      acceptedAt: "2026-10-24T00:00:00Z",
      rationale:
        "Owner abandons the incomplete old family after independently observing the approved first native package.",
      disposition: "abandon-family",
      stages: [{ package: subject.package, stageId: "actual-first-stage" }],
    },
    currentEnv = {
      MANIFEST_SHA: next.digest,
      RECOVERY_JSON: JSON.stringify(record),
    };
  acquireRecoveryJournal(current, root, currentEnv, () => ({
    directory: original,
  }));
  const reads = [],
    readers = {
      provider: (run, attempt) =>
        recoveryProvider("stage", env.GITHUB_SHA, run, attempt),
      npmCommand: (args) => {
        reads.push(args[1]);
        return JSON.stringify({
          name: subject.package,
          version: old.release.version,
          dist: {
            integrity: subject.archive.integrity,
            signatures: [{}],
            attestations: { url: "https://registry.npmjs.org/attestation" },
          },
        });
      },
    };
  const recovery = reconcileObserved(
    current,
    join(root, "readback"),
    currentEnv,
    readers,
  );
  assert.deepEqual(reads, [`${subject.package}@${old.release.version}`]);
  assert.equal(recovery.stage.observed.state, "abandoned-family-observed");
  assert.equal(recovery.stage.observed.stages.length, 1);
  assert.throws(() => readFileSync(join(current, "stage-outcome.json")), {
    code: "ENOENT",
  });
  const prior = providerFixture();
  prior.run.id = 17;
  for (const job of prior.jobs.jobs) job.run_id = 17;
  prior.jobs.jobs[1].steps = [
    effectStepFixture("failure", "2026-10-24T00:00:00Z"),
  ];
  prior.journal = journal;
  assert.throws(() =>
    verifyEffectHistory([prior], { run: "20", attempt: "1" }, next.release),
  );
  assert.deepEqual(
    verifyEffectHistory(
      [prior],
      { run: "20", attempt: "1" },
      next.release,
      recovery,
    ),
    [],
  );
  sealBundle(current, next.digest);
  verifyBundle(current, next.digest);
  const retained = readFileSync(
    join(current, "recovery-subjects", old.digest, "release-manifest.json"),
  );
  assert.equal(sha256(retained), old.digest);
  assert.throws(() =>
    reconcileObserved(
      current,
      join(root, "unattempted"),
      {
        ...currentEnv,
        RECOVERY_JSON: JSON.stringify({
          ...record,
          stages: [
            ...record.stages,
            { package: old.release.package, stageId: "unattempted" },
          ],
        }),
      },
      readers,
    ),
  );
});

test("recovery conserves completed sibling stage IDs while admitting owner-observed unknown IDs", (t) => {
  const root = temp(t),
    directory = join(root, "family"),
    { release, digest } = bundleFixture(directory),
    [first, second] = release.platformArchives,
    env = { ...environment(), MANIFEST_SHA: digest },
    path = join(directory, effectJournal("stage", { run: "17", attempt: "2" }));
  journalEffect(
    path,
    { ...release, ...first },
    `stage:${first.package}`,
    () => ({ stageId: "native-completed-first" }),
    { env },
  );
  assert.throws(() =>
    journalEffect(
      path,
      { ...release, ...second },
      `stage:${second.package}`,
      () => {
        throw new Error("lost second platform response");
      },
      { env },
    ),
  );
  const record = {
    schemaVersion: 1,
    owner: "maksymshostak",
    phase: "stage",
    run: "17",
    attempt: "2",
    version: release.version,
    manifestSha256: digest,
    journalSha256: sha256(readFileSync(path)),
    acceptedAt: "2026-10-24T00:00:00Z",
    rationale:
      "Owner independently observed both public stages and abandons this incomplete family.",
    disposition: "abandon-family",
    stages: [
      { package: first.package, stageId: "incorrect-first-id" },
      { package: second.package, stageId: "owner-observed-second" },
    ],
  };
  let reads = 0;
  const readers = {
    provider: (run, attempt) =>
      recoveryProvider("stage", env.GITHUB_SHA, run, attempt),
    npmCommand: (args) => {
      reads++;
      const subject = release.platformArchives.find(
        (entry) => `${entry.package}@${release.version}` === args[1],
      );
      return JSON.stringify({
        name: subject.package,
        version: release.version,
        dist: {
          integrity: subject.archive.integrity,
          signatures: [{}],
          attestations: { url: "https://registry.npmjs.org/attestation" },
        },
      });
    },
  };
  assert.throws(
    () =>
      reconcileObserved(
        directory,
        join(root, "wrong"),
        { MANIFEST_SHA: digest, RECOVERY_JSON: JSON.stringify(record) },
        readers,
      ),
    /contradicts the original completed outcome/u,
  );
  assert.equal(reads, 0);
  record.stages[0].stageId = "native-completed-first";
  const recovery = reconcileObserved(
    directory,
    join(root, "right"),
    { MANIFEST_SHA: digest, RECOVERY_JSON: JSON.stringify(record) },
    readers,
  );
  assert.deepEqual(
    recovery.stage.observed.stages.map((entry) => entry.stageId),
    ["native-completed-first", "owner-observed-second"],
  );
  assert.equal(reads, 2);
});
test("post-publication restoration decisions are admitted from exact owner input without changing immutable assets", (t) => {
  const directory = join(temp(t), "admitted"),
    { release, digest } = bundleFixture(directory);
  const decision = {
    schemaVersion: 1,
    phase: "restoration",
    owner: "maksymshostak",
    source,
    version: release.version,
    manifestSha256: digest,
    acceptedAt: "2026-10-18T00:00:00Z",
    targetVersion: "0.0.1",
    reviewSha256: sha,
    registryRun: "15",
    registryAttempt: "1",
    decisions: Object.fromEntries(
      ["consumer", "pilot", "restoration"].map((name) => [
        name,
        {
          outcome: "accepted",
          rationale: "Owner assessed the exact qualified restoration target.",
          reviewer: "owner",
          evidence: [
            {
              url: "https://github.com/Hadden-Industries/json-quality/releases/tag/v0.0.1",
              sha256: sha,
            },
          ],
        },
      ]),
    ),
  };
  const text = jsonBytes(decision).toString("utf8"),
    env = {
      RESTORATION_JSON: text,
      RESTORATION_SHA: sha256(Buffer.from(text)),
      RESTORE_VERSION: "0.0.1",
      MANIFEST_SHA: digest,
    };
  admitRestoration(directory, release, env);
  assert.equal(
    readFileSync(join(directory, "release-restoration.json"), "utf8"),
    text,
  );
  verifyBundle(directory, digest);
  assert.throws(() =>
    admitRestoration(directory, release, {
      ...env,
      RESTORATION_JSON: text + " ",
    }),
  );
  assert.throws(() =>
    admitRestoration(directory, release, { ...env, RESTORE_VERSION: "0.0.2" }),
  );
});
test("expired effect artifacts use signed digest-bound checkpoints without forgetting unknown outcomes", (t) => {
  const root = temp(t),
    release = fixture(),
    path = join(root, "stage.jsonl");
  journalEffect(path, release, "stage", () => ({ stageId: "stage-17" }), {
    env: { ...environment(), GITHUB_RUN_ATTEMPT: "1" },
  });
  const journal = readFileSync(path),
    record = {
      schemaVersion: 1,
      repository,
      entries: [
        {
          phase: "stage",
          run: "17",
          attempt: "1",
          controller: source,
          journal: journal.toString("base64"),
        },
      ],
      retainedComment: "x".repeat(1100000),
    };
  const checkpointBytes = jsonBytes(record),
    checkpoint = {
      tag: "release-history-20261018",
      tagSha: "c".repeat(40),
      sha256: sha256(checkpointBytes),
    };
  const responses = {
    [`git/ref/tags/${checkpoint.tag}`]: {
      ref: `refs/tags/${checkpoint.tag}`,
      object: { type: "tag", sha: checkpoint.tagSha },
    },
    [`git/tags/${checkpoint.tagSha}`]: {
      sha: checkpoint.tagSha,
      tag: checkpoint.tag,
      object: { type: "commit", sha: source },
      verification: { verified: true, reason: "valid" },
    },
  };
  const readRaw = (path) => {
    assert.equal(path, `contents/release-history.json?ref=${source}`);
    return checkpointBytes;
  };
  const nativeCheckpoint = () =>
    readHistoryCheckpoint(
      checkpoint,
      (path) => responses[path],
      readRaw,
      (tag, oid, commit) => {
        assert.deepEqual(
          [tag, oid, commit],
          [checkpoint.tag, checkpoint.tagSha, source],
        );
      },
    );
  const observed = providerFixture();
  observed.run.id = 17;
  observed.run.run_attempt = 1;
  for (const job of observed.jobs.jobs) {
    job.run_id = 17;
    job.run_attempt = 1;
  }
  observed.jobs.jobs[1].steps = [effectStepFixture("success")];
  const readers = {
    pages: (path) =>
      path.includes("/artifacts?")
        ? [{ name: "effect-stage-1", expired: true }]
        : path.includes("stage-release.yml")
          ? [{ id: 17, run_attempt: 1 }]
          : [],
    provider: () => structuredClone(observed),
    checkpoint: nativeCheckpoint,
    download: () => {
      throw new Error("expired archive must not be downloaded");
    },
  };
  const history = readEffectHistory(
    { GITHUB_RUN_ID: "20", GITHUB_RUN_ATTEMPT: "1" },
    root,
    checkpoint,
    readers,
  );
  assert.deepEqual(history[0].journal, journal);
  assert.equal(
    verifyEffectHistory(
      history,
      { run: "20", attempt: "1" },
      { package: release.package, version: release.version },
    ).length,
    1,
  );
  assert.throws(() => readEffectHistory({}, root, undefined, readers));
  assert.throws(() =>
    readHistoryCheckpoint(
      { ...checkpoint, sha256: sha },
      (path) => responses[path],
      readRaw,
      () => {},
    ),
  );
  responses[`git/tags/${checkpoint.tagSha}`].verification.verified = false;
  assert.throws(nativeCheckpoint);
  responses[`git/tags/${checkpoint.tagSha}`].verification.verified = true;
  const unknown = journal.toString().split("\n")[0] + "\n";
  const unresolved = readEffectHistory({}, root, checkpoint, {
    ...readers,
    checkpoint: () => [
      {
        ...record.entries[0],
        journal: Buffer.from(unknown).toString("base64"),
      },
    ],
  });
  assert.throws(() =>
    verifyEffectHistory(
      unresolved,
      { run: "20", attempt: "1" },
      { package: release.package, version: release.version },
    ),
  );
  assert.throws(() =>
    readEffectHistory({}, root, checkpoint, {
      ...readers,
      checkpoint: () => [],
    }),
  );
});
test("signed history retains completely expired provider runs and rejects missing or conflicting inventories", (t) => {
  const root = temp(t),
    observed = providerFixture();
  const record = {
    phase: "stage",
    run: String(observed.run.id),
    attempt: String(observed.run.run_attempt),
    controller: observed.run.head_sha,
    provider: observed,
  };
  const readers = {
    pages: () => [],
    checkpoint: () => [record],
    provider: () => {
      throw new Error("Expired provider must come from the signed checkpoint");
    },
  };
  const history = readEffectHistory({}, root, {}, readers);
  assert.equal(history.length, 1);
  assert.deepEqual(history[0].run, observed.run);
  assert.deepEqual(history[0].jobs, observed.jobs);
  for (const mutate of [
    (value) => delete value.provider,
    (value) => {
      value.controller = "f".repeat(40);
    },
    (value) => {
      value.provider.jobs.total_count++;
    },
  ]) {
    const value = structuredClone(record);
    mutate(value);
    assert.throws(() =>
      readEffectHistory(
        {},
        root,
        {},
        { ...readers, checkpoint: () => [value] },
      ),
    );
  }
});

test("promotion requires explicit prior-label absence and rejects prerelease or concurrent latest", () => {
  const release = fixture();
  release.version = "0.1.0";
  assert.deepEqual(
    promotionPlan(release, { pilot: "0.1.0" }, { latest: null }),
    { before: null, after: "0.1.0" },
  );
  assert.deepEqual(
    promotionPlan(
      release,
      { latest: "0.1.0" },
      { latest: "0.1.0" },
      release.version,
      null,
      { reviewedTag: "latest" },
    ),
    { before: "0.1.0", after: "0.1.0" },
  );
  assert.throws(() => promotionPlan(release, { pilot: "0.1.0" }, {}));
  assert.throws(() =>
    promotionPlan(
      release,
      { pilot: "0.1.0", latest: "1.0.0" },
      { latest: null },
    ),
  );
  assert.throws(() =>
    promotionPlan(fixture(), { pilot: "0.1.0-dev.0" }, { latest: null }),
  );
  assert.throws(() =>
    promotionPlan(release, { pilot: "0.1.1" }, { latest: null }),
  );
});
test("restoration recovery preserves original prior labels after npm has already applied the target", () => {
  const release = fixture();
  release.version = "1.2.0";
  for (const entry of release.platformArchives) entry.version = release.version;
  const expected = { latest: "1.1.0", githubLatest: "v1.1.0" };
  const recovery = {
    observed: { npmLatest: "1.0.0", githubLatest: "v1.1.0" },
    priorLabels: expected,
  };
  assert.deepEqual(
    promotionPlan(
      release,
      { pilot: "1.2.0", latest: "1.0.0" },
      expected,
      "1.0.0",
      recovery,
    ),
    { before: "1.1.0", after: "1.0.0" },
  );
  assert.throws(() =>
    promotionPlan(
      release,
      { pilot: "1.2.0", latest: "1.0.0" },
      { ...expected, latest: "1.0.0" },
      "1.0.0",
      recovery,
    ),
  );
  assert.throws(() =>
    promotionPlan(
      release,
      { pilot: "1.2.0", latest: "1.0.1" },
      expected,
      "1.0.0",
      recovery,
    ),
  );
});
test("GitHub repair preserves original X while guarding owner-authorized current Y against concurrent Z", () => {
  const expected = { latest: "1.1.0", githubLatest: "v1.1.0" },
    recovery = {
      record: {
        githubAction: "repair-current-label",
        expectedGithubLatest: "v1.2.0",
      },
      observed: { npmLatest: "1.0.0", githubLatest: "v1.2.0" },
      priorLabels: expected,
    };
  verifyGithubPromotionState("v1.2.0", expected, "1.0.0", recovery);
  assert.throws(() =>
    verifyGithubPromotionState("v1.3.0", expected, "1.0.0", recovery),
  );
  assert.equal(recovery.priorLabels.githubLatest, "v1.1.0");
});
test("successive recovery decisions retain each original record instead of replacing prior reconciliation", (t) => {
  const root = temp(t),
    first = { phase: "promote", run: "17", attempt: "1", journalSha256: sha },
    second = { ...first, run: "18" };
  retainRecovery(root, first);
  retainRecovery(root, second);
  retainRecovery(root, first);
  assert.deepEqual(retainedRecoveries(root), [first, second]);
  assert.throws(() =>
    retainRecovery(root, { ...first, journalSha256: "c".repeat(64) }),
  );
  assert.deepEqual(retainedRecoveries(root), [first, second]);
});
test("second partial GitHub repair uses the latest owner guard while retaining the first original labels", (t) => {
  const root = temp(t),
    directory = join(root, "admitted"),
    { release } = bundleFixture(directory);
  release.version = "1.2.0";
  for (const entry of release.platformArchives) entry.version = release.version;
  writeFileSync(join(directory, "release-manifest.json"), jsonBytes(release));
  const manifestSha = sha256(jsonBytes(release));
  const origin = (run) => ({
    ...environment("promote"),
    GITHUB_RUN_ID: run,
    GITHUB_RUN_ATTEMPT: "1",
    MANIFEST_SHA: manifestSha,
  });
  const journalA = join(directory, "promote-17-1.jsonl"),
    journalB = join(directory, "promote-18-1.jsonl");
  journalEffect(journalA, release, "npm-latest", () => ({ latest: "1.0.0" }), {
    env: origin("17"),
    before: "1.1.0",
  });
  assert.throws(() =>
    journalEffect(
      journalA,
      release,
      "github-latest",
      () => {
        throw new Error("lost A");
      },
      { env: origin("17"), before: "v1.1.0" },
    ),
  );
  assert.throws(() =>
    journalEffect(
      journalB,
      release,
      "github-latest",
      () => {
        throw new Error("lost B");
      },
      { env: origin("18"), before: "v1.1.0" },
    ),
  );
  const common = {
    schemaVersion: 1,
    owner: "maksymshostak",
    phase: "promote",
    attempt: "1",
    version: release.version,
    manifestSha256: manifestSha,
    acceptedAt: "2026-10-18T00:00:00Z",
    rationale:
      "Owner reconciled exact original requests before guarded repair.",
    targetVersion: "1.0.0",
    githubAction: "repair-current-label",
  };
  const first = {
      ...common,
      run: "17",
      journalSha256: sha256(readFileSync(journalA)),
      expectedGithubLatest: "v1.1.0",
    },
    second = {
      ...common,
      run: "18",
      journalSha256: sha256(readFileSync(journalB)),
      expectedGithubLatest: "v1.2.0",
    };
  retainRecovery(directory, first);
  let reads = 0;
  const readers = {
    provider: (run, attempt) =>
      recoveryProvider("promote", source, run, attempt),
    npmCommand: () => {
      reads++;
      return '{"latest":"1.0.0"}';
    },
    optionalApi: () => ({ tag_name: "v1.2.0" }),
  };
  const result = reconcileObserved(
    directory,
    join(root, "scratch"),
    { MANIFEST_SHA: manifestSha, RECOVERY_JSON: JSON.stringify(second) },
    readers,
  );
  assert.equal(reads, 1, "Historical guard must not be reasserted");
  assert.deepEqual(result.promote.priorLabels, {
    latest: "1.1.0",
    githubLatest: "v1.1.0",
  });
  assert.equal(result.promote.observed.githubLatest, "v1.2.0");
  assert.deepEqual(retainedRecoveries(directory), [first, second]);
  assert.throws(() =>
    reconcileObserved(
      directory,
      join(root, "changed"),
      { MANIFEST_SHA: manifestSha },
      { ...readers, optionalApi: () => ({ tag_name: "v1.3.0" }) },
    ),
  );
});
test("successive npm-only recoveries retain original labels and observe only the selected continuation", (t) => {
  const root = temp(t),
    directory = join(root, "admitted"),
    { release } = bundleFixture(directory),
    target = "1.0.0-rc.1";
  release.version = "1.0.0-rc.2";
  for (const entry of release.platformArchives) entry.version = release.version;
  writeFileSync(join(directory, "release-manifest.json"), jsonBytes(release));
  const manifestSha = sha256(jsonBytes(release));
  const guard = {
    availability: "npm-only",
    targetVersion: target,
    githubState: {
      latest: null,
      affected: {
        id: 2,
        tag_name: `v${release.version}`,
        prerelease: true,
        immutable: true,
        draft: false,
      },
      target: {
        id: 1,
        tag_name: `v${target}`,
        prerelease: true,
        immutable: true,
        draft: false,
      },
    },
  };
  const journalA = join(directory, "promote-17-1.jsonl"),
    journalB = join(directory, "promote-18-1.jsonl");
  for (const [journal, run, operation] of [
    [journalA, "17", "npm-latest"],
    [journalB, "18", "completion-readback"],
  ])
    assert.throws(() =>
      journalEffect(
        journal,
        release,
        operation,
        () => {
          throw new Error("lost acknowledgement");
        },
        {
          env: {
            ...environment("promote"),
            GITHUB_RUN_ID: run,
            GITHUB_RUN_ATTEMPT: "1",
            MANIFEST_SHA: manifestSha,
          },
          before: release.version,
          guard,
        },
      ),
    );
  const originals = [readFileSync(journalA), readFileSync(journalB)];
  const common = {
    schemaVersion: 1,
    owner: "maksymshostak",
    phase: "promote",
    attempt: "1",
    version: release.version,
    manifestSha256: manifestSha,
    acceptedAt: "2026-10-28T00:00:00Z",
    rationale:
      "Owner reconciled original npm-only requests without repeating a write.",
    targetVersion: target,
    availability: "npm-only",
    expectedGithubLatest: null,
  };
  const first = { ...common, run: "17", journalSha256: sha256(originals[0]) },
    second = { ...common, run: "18", journalSha256: sha256(originals[1]) };
  retainRecovery(directory, first);
  let reads = 0;
  const readers = {
    provider: (run, attempt) =>
      recoveryProvider("promote", source, run, attempt),
    npmCommand: () => {
      reads++;
      return JSON.stringify({ latest: target });
    },
    optionalApi: () => null,
  };
  const result = reconcileObserved(
    directory,
    join(root, "scratch"),
    {
      MANIFEST_SHA: manifestSha,
      RECOVERY_JSON: JSON.stringify(second),
    },
    readers,
  );
  assert.equal(
    reads,
    1,
    "Retained historical records must not reassert live labels",
  );
  assert.deepEqual(result.promote.priorLabels, {
    latest: release.version,
    githubLatest: null,
  });
  assert.equal(result.entries[0].observed.state, "retained-original");
  assert.equal(result.promote.observed.githubState.latest, null);
  assert.deepEqual(retainedRecoveries(directory), [first, second]);
  assert.deepEqual(readFileSync(journalA), originals[0]);
  assert.deepEqual(readFileSync(journalB), originals[1]);
  assert.throws(
    () =>
      reconcileObserved(
        directory,
        join(root, "changed"),
        { MANIFEST_SHA: manifestSha },
        {
          ...readers,
          optionalApi: () => ({ tag_name: "vconcurrent" }),
        },
      ),
    /GitHub latest changed/,
  );
});
test("native artifact lookup matches literal names and only two recovery suffixes", (t) => {
  const root = temp(t);
  const zip = Buffer.from("exact original archive");
  const name = "candidate.v1-1";
  const artifact = (artifactName) => ({
    id: 501,
    name: artifactName,
    expired: false,
    digest: `sha256:${sha256(zip)}`,
    workflow_run: { id: 17, head_sha: source },
  });
  const transport = (artifactName) => ({
    pages: () => [artifact(artifactName)],
    api: (path) =>
      path.startsWith("actions/artifacts/")
        ? artifact(artifactName)
        : { head_sha: source },
    bytes: () => zip,
    extract: (archive, destination) => {
      assert.deepEqual(readFileSync(archive), zip);
      writeFileSync(join(destination, "observed"), "verified bytes");
    },
  });
  for (const artifactName of [
    name,
    `${name}-recovery-2`,
    `${name}-recovery-3`,
  ]) {
    const result = download(17, 1, name, temp(t), transport(artifactName));
    assert.equal(result.identity.name, artifactName);
    assert.equal(
      readFileSync(join(result.directory, "observed"), "utf8"),
      "verified bytes",
    );
  }
  for (const artifactName of [
    "candidateXv1-1-recovery-2",
    `${name}-recovery-1`,
    `${name}-recovery-4`,
    `${name}-recovery-2-extra`,
    `other-${name}`,
    `${name}-recovery-2\n`,
  ])
    assert.throws(
      () => download(17, 1, name, root, transport(artifactName)),
      /Missing native artifact/u,
    );
});

test("native predecessor download and writer-history acquisition have disjoint filesystem roots", (t) => {
  const root = temp(t),
    release = fixture(),
    journalPath = join(root, "original.jsonl");
  journalEffect(
    journalPath,
    release,
    "stage",
    () => ({ stageId: "stage-17" }),
    { env: { ...environment(), GITHUB_RUN_ATTEMPT: "1" } },
  );
  const journal = readFileSync(journalPath),
    zip = Buffer.alloc(33 * 1024 * 1024, 42),
    name = "effect-stage-1";
  const artifact = {
    id: 501,
    name,
    expired: false,
    digest: `sha256:${sha256(zip)}`,
    workflow_run: { id: 17, head_sha: source },
  };
  const transport = {
    pages: () => [artifact],
    api: (path) =>
      path.startsWith("actions/artifacts/") ? artifact : { head_sha: source },
    bytes: () => zip,
    extract: (archive, destination, maximum) => {
      assert.ok(
        maximum >= zip.length,
        "Admitted family exceeds legacy 32 MiB capture",
      );
      assert.deepEqual(
        readFileSync(archive),
        zip,
        "Extraction must consume the very bytes whose digest was verified",
      );
      writeFileSync(join(destination, "stage-17-1.jsonl"), journal);
    },
  };
  const original = download(17, 1, name, root, transport);
  const observed = providerFixture();
  observed.run.id = 17;
  observed.run.run_attempt = 1;
  observed.jobs.jobs.forEach((job) => {
    job.run_id = 17;
    job.run_attempt = 1;
  });
  observed.jobs.jobs[1].steps = [effectStepFixture("success")];
  const history = readEffectHistory({}, root, undefined, {
    pages: (path) =>
      path.includes("/artifacts?")
        ? [artifact]
        : path.includes("stage-release.yml")
          ? [{ id: 17, run_attempt: 1 }]
          : [],
    provider: () => structuredClone(observed),
    download: (run, attempt, artifactName, directory) =>
      download(run, attempt, artifactName, directory, transport),
  });
  assert.deepEqual(
    readFileSync(join(original.directory, "stage-17-1.jsonl")),
    journal,
  );
  assert.deepEqual(history[0].journal, journal);
  assert.equal(
    verifyEffectHistory(
      history,
      { run: "20", attempt: "1" },
      { package: packageName, version: release.version },
    ).length,
    1,
  );
});
test("immutable draft asset admission rejects missing, extra, duplicate and substituted content", () => {
  const expected = [{ name: "candidate.tgz", size: 7, sha256: sha }],
    observed = [{ name: "candidate.tgz", size: 7, digest: `sha256:${sha}` }];
  verifyDraftAssets(expected, observed);
  for (const entries of [
    [],
    [...observed, ...observed],
    [{ ...observed[0], digest: `sha256:${"d".repeat(64)}` }],
    [...observed, { name: "extra", size: 0, digest: `sha256:${sha}` }],
  ])
    assert.throws(() => verifyDraftAssets(expected, entries));
});
test("archival finds the unique draft through the draft-capable release list and binds owner settings readback", () => {
  const release = fixture(),
    draft = { id: 91, tag_name: `v${release.version}`, draft: true };
  assert.equal(
    findDraft(release, (path) => {
      assert.equal(path, "releases?per_page=100");
      return [{ id: 90, tag_name: "v0.0.0", draft: false }, draft];
    }).id,
    91,
  );
  for (const entries of [[], [draft, draft], [{ ...draft, draft: false }]])
    assert.throws(() => findDraft(release, () => entries));
  const responseJson = '{"enabled":true}',
    now = Date.parse("2026-10-18T00:00:00Z"),
    decision = {
      immutableReleases: {
        responseJson,
        checkedAt: "2026-10-17T23:30:00Z",
        evidence: {
          url: `https://api.github.com/repos/${repository}/immutable-releases`,
          sha256: sha256(Buffer.from(responseJson)),
        },
      },
    };
  verifyArchiveSettings(decision, now);
  for (const mutate of [
    (d) => (d.immutableReleases.checkedAt = "2026-10-17T22:00:00Z"),
    (d) => (d.immutableReleases.checkedAt = "2026-10-18T00:00:01Z"),
    (d) => (d.immutableReleases.evidence.sha256 = sha),
    (d) => (d.immutableReleases.responseJson = '{"enabled":false}'),
  ]) {
    const copy = structuredClone(decision);
    mutate(copy);
    assert.throws(() => verifyArchiveSettings(copy, now));
  }
});
test("unknown promotion permits only explicit owner repair of the observed GitHub label and never npm replay", () => {
  const record = { targetVersion: "1.0.0" },
    records = [{ operation: "npm-latest" }, { operation: "github-latest" }];
  assert.throws(() =>
    reconcilePromotionLabels(
      record,
      records,
      { latest: "1.0.0" },
      { tag_name: "v0.9.0" },
    ),
  );
  const repair = {
    ...record,
    githubAction: "repair-current-label",
    expectedGithubLatest: "v0.9.0",
  };
  assert.deepEqual(
    reconcilePromotionLabels(
      repair,
      records,
      { latest: "1.0.0" },
      { tag_name: "v0.9.0" },
    ),
    { npmLatest: "1.0.0", githubLatest: "v0.9.0" },
  );
  assert.throws(() =>
    reconcilePromotionLabels(
      repair,
      records,
      { latest: "0.9.0" },
      { tag_name: "v0.9.0" },
    ),
  );
  assert.throws(() =>
    reconcilePromotionLabels(
      repair,
      records,
      { latest: "1.0.0" },
      { tag_name: "v0.9.1" },
    ),
  );
  assert.deepEqual(
    reconcilePromotionLabels(
      { ...repair, expectedGithubLatest: null },
      records,
      { latest: "1.0.0" },
      null,
    ),
    { npmLatest: "1.0.0", githubLatest: null },
  );
});
test("completion refuses labels changed during a recovered promotion's fresh audits", () => {
  assert.deepEqual(
    verifyCompletedLabels(
      "1.0.0",
      { latest: "1.0.0" },
      { tag_name: "v1.0.0", immutable: true },
    ),
    {
      npm: { latest: "1.0.0" },
      github: { tag_name: "v1.0.0", immutable: true },
    },
  );
  assert.throws(() =>
    verifyCompletedLabels(
      "1.0.0",
      { latest: "1.0.1" },
      { tag_name: "v1.0.0", immutable: true },
    ),
  );
  assert.throws(() =>
    verifyCompletedLabels(
      "1.0.0",
      { latest: "1.0.0" },
      { tag_name: "v1.0.1", immutable: true },
    ),
  );
  assert.throws(() =>
    verifyCompletedLabels(
      "1.0.0",
      { latest: "1.0.0" },
      { tag_name: "v1.0.0", immutable: false },
    ),
  );
});
test("completed native continuations retain exact historical settlements across versions and reject all live status variants", (t) => {
  const root = temp(t),
    release = fixture(),
    originalPath = join(root, "stage.jsonl"),
    continuationPath = join(root, "promote.jsonl");
  const original = providerFixture();
  original.run.id = 17;
  original.jobs.jobs.forEach((job) => (job.run_id = 17));
  original.jobs.jobs[1].steps = [effectStepFixture("failure")];
  assert.throws(() =>
    journalEffect(
      originalPath,
      release,
      "stage",
      () => {
        throw new Error("lost response");
      },
      { env: environment() },
    ),
  );
  original.journal = readFileSync(originalPath);
  const continuation = providerFixture();
  continuation.phase = "promote";
  continuation.run.id = 18;
  continuation.run.path = ".github/workflows/promote-release.yml";
  continuation.jobs.jobs.forEach((job) => (job.run_id = 18));
  continuation.jobs.jobs[1].name = "promote";
  continuation.jobs.jobs[1].steps = [
    effectStepFixture("success", "2026-10-18T00:01:00Z"),
  ];
  continuation.settlements = [
    {
      schemaVersion: 1,
      owner: "maksymshostak",
      phase: "stage",
      run: "17",
      attempt: "2",
      version: release.version,
      manifestSha256: sha,
      journalSha256: sha256(original.journal),
    },
  ];
  journalEffect(
    continuationPath,
    release,
    "completion-readback",
    () => ({ publicVersion: release.version }),
    { env: { ...environment("promote"), GITHUB_RUN_ID: "18" } },
  );
  continuation.journal = readFileSync(continuationPath);
  assert.equal(
    verifyEffectHistory(
      [original, continuation],
      { run: "20", attempt: "1" },
      { package: packageName, version: "1.0.0" },
    ).length,
    0,
  );
  const failed = structuredClone(continuation);
  failed.run.conclusion = "failure";
  assert.throws(() =>
    verifyEffectHistory(
      [original, failed],
      { run: "20", attempt: "1" },
      { package: packageName, version: "1.0.0" },
    ),
  );
  for (const status of [
    "queued",
    "requested",
    "waiting",
    "pending",
    "in_progress",
    "future-unknown",
  ])
    assert.throws(() =>
      verifyEffectHistory(
        [{ ...original, run: { ...original.run, status } }],
        { run: "20", attempt: "1" },
        { package: packageName, version: "1.0.0" },
      ),
    );
});
test("signed source tags must be annotated, verified and name the original candidate commit", () => {
  const release = fixture(),
    reference = {
      ref: `refs/tags/v${release.version}`,
      object: { type: "tag", sha: "e".repeat(40) },
    },
    annotation = {
      sha: "e".repeat(40),
      tag: `v${release.version}`,
      object: { type: "commit", sha: source },
      verification: { verified: true, reason: "valid" },
    };
  verifyTag(reference, annotation, release);
  assert.throws(() =>
    verifyTag(
      { ...reference, object: { type: "commit", sha: source } },
      annotation,
      release,
    ),
  );
  assert.throws(() =>
    verifyTag(
      reference,
      { ...annotation, verification: { verified: false } },
      release,
    ),
  );
});
test("CodeQL gate uses exact-source native analyses and query inventories, including newest failures", () => {
  const linux = ubuntuRunner();
  const analyses = [
    ["actions", "actions", linux, "/language:actions"],
    [
      "javascript-typescript",
      "javascript-typescript",
      linux,
      "/language:javascript-typescript",
    ],
    ["python", "python", linux, "/language:python"],
    ["cpp-linux", "c-cpp", linux, "/language:c-cpp/platform:linux"],
    [
      "cpp-windows",
      "c-cpp",
      "windows-2025",
      "/language:c-cpp/platform:windows",
    ],
  ].map(([key, language, os, category], id) => ({
    id: id + 1,
    commit_sha: source,
    ref: "refs/heads/main",
    category,
    analysis_key: ".github/workflows/security.yml:codeql",
    environment: JSON.stringify({ key, language, os }),
    tool: { name: "CodeQL", version: "2.0.0" },
    error: "",
    warning: "",
    results_count: 0,
    rules_count: 1,
  }));
  assert.equal(verifyCodeql(analyses, source).length, 5);
  const archivedRunner =
    linux === "ubuntu-24.04" ? "ubuntu-26.04" : "ubuntu-24.04";
  const archivedPolicy = {
    ...runtimePolicy,
    platforms: runtimePolicy.platforms.map((lane) =>
      lane === linux ? archivedRunner : "windows-2025-vs2026",
    ),
  };
  const archived = analyses.map((analysis) => {
    const environment = JSON.parse(analysis.environment);
    return {
      ...analysis,
      environment: JSON.stringify({
        ...environment,
        os: environment.os === linux ? archivedRunner : "windows-2025-vs2026",
      }),
    };
  });
  assert.throws(() => verifyCodeql(archived, source));
  assert.equal(verifyCodeql(archived, source, archivedPolicy).length, 5);
  for (const change of [
    (a) => a.pop(),
    (a) => (a[0].results_count = 1),
    (a) => (a[0].warning = "incomplete"),
    (a) => {
      const environment = JSON.parse(a[0].environment);
      a[0].environment = JSON.stringify({ ...environment, os: archivedRunner });
    },
    (a) => (a[0].commit_sha = "e".repeat(40)),
    (a) => (a[0].rules_count = 0),
  ]) {
    const copy = structuredClone(analyses);
    change(copy);
    assert.throws(() => verifyCodeql(copy, source));
  }
  assert.throws(() =>
    verifyCodeql(
      [{ ...analyses[0], id: 100, warning: "new failure" }, ...analyses],
      source,
    ),
  );
  const sarif = {
    version: "2.1.0",
    runs: [
      {
        automationDetails: { id: "/language:actions/" },
        tool: {
          driver: { name: "CodeQL", semanticVersion: "2.0.0" },
          extensions: [
            {
              name: "actions-queries",
              semanticVersion: "1.0.0",
              rules: [{ id: "rule-1" }],
            },
          ],
        },
        results: [],
      },
    ],
  };
  assert.equal(verifySarif(sarif, analyses[0]).findings, 0);
  const original = {
    pullRequest: 17,
    snapshot: { commit: source },
    executions: [
      "actions",
      "javascript-typescript",
      "python",
      "cpp-linux",
      "cpp-windows",
    ].map((key) => ({
      job: {
        name: `CodeQL / Scan ${key}`,
        started_at: "2026-11-17T00:00:00Z",
        completed_at: "2026-11-17T00:10:00Z",
      },
    })),
  };
  const prAnalyses = analyses.map((analysis) => ({
    ...analysis,
    ref: "refs/pull/17/merge",
    analysis_key: ".github/workflows/ci.yml:codeql",
    created_at: "2026-11-17T00:05:00Z",
  }));
  const captured = captureCiAssurance(original, undefined, {
    list: () => prAnalyses,
    sarif: (id) => {
      const value = structuredClone(sarif);
      value.runs[0].automationDetails.id = `${prAnalyses.find((analysis) => analysis.id === id).category}/`;
      return value;
    },
  });
  assert.equal(captured.scans.length, 5);
  verifyOriginalAssurance(captured, captured);
  for (const change of [
    (value) => {
      value.scans[0].queryPacks[0].version = "3.0.0";
    },
    (value) => {
      value.scans[0].rules = ["new-rule"];
    },
  ]) {
    const changed = structuredClone(captured);
    change(changed);
    assert.throws(
      () => verifyOriginalAssurance(captured, changed),
      /inventory changed/u,
    );
  }
  const late = structuredClone(prAnalyses);
  late[0].created_at = "2026-11-18T00:00:00Z";
  assert.throws(
    () => verifyCodeql(late, source, undefined, original),
    /producing interval/u,
  );
  const wrongRef = structuredClone(prAnalyses);
  wrongRef[0].ref = "refs/pull/18/merge";
  assert.throws(() => verifyCodeql(wrongRef, source, undefined, original));
  sarif.runs[0].results.push({ message: { text: "finding" } });
  assert.throws(() => verifySarif(sarif, analyses[0]));
});
test("native audit and anonymous config deny findings and inherited token/config fallback", (t) => {
  verifyAudit({
    auditReportVersion: 2,
    metadata: { vulnerabilities: { total: 0 } },
    vulnerabilities: {},
  });
  assert.throws(() =>
    verifyAudit({
      auditReportVersion: 2,
      metadata: { vulnerabilities: { total: 1 } },
      vulnerabilities: { low: {} },
    }),
  );
  assert.throws(() =>
    verifyAudit({
      auditReportVersion: 2,
      metadata: { vulnerabilities: { total: 0, low: 1 } },
      vulnerabilities: {},
    }),
  );
  const env = isolatedNpmEnvironment(temp(t), {
    npm_config_userconfig: "secret",
    NPM_TOKEN: "secret",
    NODE_AUTH_TOKEN: "secret",
    PATH: "native",
  });
  assert.equal(env.PATH, "native");
  assert.ok(
    !env.NPM_TOKEN && !env.NODE_AUTH_TOKEN && !env.npm_config_userconfig,
  );
  assert.equal(env.NPM_CONFIG_IGNORE_SCRIPTS, "true");
});
test("native SBOM location, edge, integrity and license conservation survives only the bound file URI repair", (t) => {
  const directory = temp(t),
    location = "node_modules/@fixture/lib",
    name = "@fixture/lib",
    version = "1.0.0",
    archive = join(directory, "archive with spaces.tgz");
  mkdirSync(join(directory, location), { recursive: true });
  writeFileSync(
    join(directory, location, "package.json"),
    JSON.stringify({ name, version, license: "MIT" }),
  );
  writeFileSync(archive, bytes);
  const lock = {
    packages: {
      "": {},
      [location]: {
        version,
        integrity: sha512(bytes),
        resolved: `file:${archive.replaceAll("\\", "/")}`,
      },
    },
  };
  const component = {
    "bom-ref": `${name}@${version}`,
    name,
    version,
    purl: "pkg:npm/%40fixture/lib@1.0.0",
    licenses: [{ license: { id: "MIT" } }],
    hashes: [
      {
        alg: "SHA-512",
        content: Buffer.from(sha512(bytes).slice(7), "base64").toString("hex"),
      },
    ],
    externalReferences: [{ type: "distribution", url: `file:${archive}` }],
    properties: [{ name: "preserve:identity", value: "exact" }],
  };
  const bom = {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    metadata: { component: { "bom-ref": "root", name: "consumer" } },
    components: [component],
    dependencies: [
      { ref: "root", dependsOn: [component["bom-ref"]] },
      { ref: component["bom-ref"], dependsOn: [] },
    ],
  };
  const inventory = [
    { ref: "root", location: "", dependsOn: [component["bom-ref"]] },
    { ref: component["bom-ref"], location, name, version, dependsOn: [] },
  ];
  const result = normalizeFileReferences(bom, lock, directory, {
    path: archive,
    name,
    version,
    integrity: sha512(bytes),
  });
  assert.equal(result.changes.length, 1);
  assert.ok(result.bom.components[0].externalReferences[0].url.includes("%20"));
  assert.equal(component.externalReferences[0].url, `file:${archive}`);
  assert.deepEqual(result.bom.components[0].properties, component.properties);
  verifySbom(result.bom, lock, directory, inventory);
  for (const change of [
    (b) => b.components.pop(),
    (b) => (b.components[0].licenses = [{ license: { id: "GPL-3.0-only" } }]),
    (b) => (b.dependencies[1].dependsOn = ["root"]),
    (b) => b.components.push({ ...component, "bom-ref": "unexpected" }),
  ]) {
    const copy = structuredClone(result.bom);
    change(copy);
    assert.throws(() => verifySbom(copy, lock, directory, inventory));
  }
  assert.throws(() =>
    normalizeFileReferences(bom, lock, directory, {
      path: archive,
      name,
      version,
      integrity: sha512(Buffer.from("substitution")),
    }),
  );
});
test("registry metadata and bounded transport reject substituted bytes, redirects and oversized responses", async () => {
  const release = fixture(),
    metadata = {
      name: packageName,
      version: release.version,
      license: "AGPL-3.0-only",
      optionalDependencies: Object.fromEntries(
        release.platformArchives.map((entry) => [
          entry.package,
          release.version,
        ]),
      ),
      dist: {
        integrity: release.archive.integrity,
        tarball: "https://registry.npmjs.org/package.tgz",
        signatures: [{}],
        attestations: { url: "https://registry.npmjs.org/attestation" },
      },
    };
  verifyPublicMetadata(metadata, release);
  assert.throws(() =>
    verifyPublicMetadata(
      {
        ...metadata,
        dist: { ...metadata.dist, tarball: "https://attacker.test/payload" },
      },
      release,
    ),
  );
  const fetcher = async (_url, options) => {
    assert.equal(options.redirect, "error");
    return {
      status: 200,
      body: (async function* () {
        yield Buffer.from("too large");
      })(),
    };
  };
  await assert.rejects(
    registryBytes("https://registry.npmjs.org/a", 2, fetcher),
  );
  await assert.rejects(registryBytes("https://attacker.test/a", 100, fetcher));
});

function legacyFixture() {
  const release = fixture();
  release.policy = {
    schemaVersion: 1,
    minimums: ["22.13.0", "24.0.0", "26.0.0"],
    reference: "24.21.0",
    platforms: ["ubuntu-24.04", "windows-2025"],
    producerNpm: { version: "12.2.1", range: ">=12.2.0 <13" },
    consumerNpm: "11.21.1",
  };
  release.matrix = {
    os: [...release.policy.platforms],
    node: [
      "22.13.0",
      "22.23.4",
      "24.0.0",
      "24.21.0",
      "24.22.1",
      "26.0.0",
      "26.12.1",
    ],
  };
  release.toolchain = { node: "24.21.0", npm: "12.2.1" };
  release.archive.files = release.archive.files.filter(
    ({ path }) =>
      ![
        "schemas/effective-policy.schema.json",
        "assets/default-json-quality-policy.json",
      ].includes(path),
  );
  return release;
}

test("release regression: archived runtime policies retain every original floor and family", () => {
  const release = legacyFixture();
  const original = structuredClone(release);
  assert.throws(() => verifyManifest(release));
  verifyManifest(release, { historical: true });
  const secondPolicy = legacyFixture();
  secondPolicy.policy = structuredClone(fixture().policy);
  secondPolicy.matrix = structuredClone(fixture().matrix);
  secondPolicy.toolchain = structuredClone(fixture().toolchain);
  verifyManifest(secondPolicy, { historical: true });
  assert.throws(() => verifyManifest(secondPolicy));
  validateFrozenMatrix(release.matrix, release.policy);
  assert.deepEqual(release, original);
  for (const path of [
    "schemas/configuration.schema.json",
    "schemas/event.schema.json",
    "schemas/contract-cohort.json",
  ]) {
    const changed = structuredClone(release);
    changed.archive.files = changed.archive.files.filter(
      (file) => file.path !== path,
    );
    assert.throws(() => verifyManifest(changed, { historical: true }));
  }
  for (const path of [
    "schemas/effective-policy.schema.json",
    "assets/default-json-quality-policy.json",
  ]) {
    const modern = fixture();
    modern.archive.files = modern.archive.files.filter(
      (file) => file.path !== path,
    );
    assert.throws(() => verifyManifest(modern));
    assert.throws(() => verifyManifest(modern, { historical: true }));
  }
  for (const missing of [
    ...release.policy.minimums,
    release.policy.reference,
  ]) {
    const changed = structuredClone(release);
    changed.matrix.node = changed.matrix.node.filter(
      (node) => node !== missing,
    );
    assert.throws(() => verifyManifest(changed, { historical: true }));
    assert.throws(() => validateFrozenMatrix(changed.matrix, changed.policy));
  }
  for (const unexpected of ["22.12.0", "23.0.0", "25.0.0", "27.0.0"]) {
    const changed = structuredClone(release);
    changed.matrix.node.push(unexpected);
    assert.throws(() => verifyManifest(changed, { historical: true }));
    assert.throws(() => validateFrozenMatrix(changed.matrix, changed.policy));
  }
});

test("release regression: original recipients keep their frozen export and CLI contract", () => {
  const release = legacyFixture(),
    lane = { os: "windows-2025", node: release.policy.reference },
    report = {
      status: "passed",
      sourceCommit: release.source.commit,
      archiveSha256: release.archive.sha256,
      node: lane.node,
      platform: "win32",
      architecture: "x64",
      npm: release.policy.consumerNpm,
      nativeToolchain: { npm: release.policy.consumerNpm },
      qualification: "public registry",
      layout: "root",
      publicExports: 6,
      cliPhysicalFiles: 2,
      packageVersion: release.version,
      installSource: "registry",
      nativePackage: {
        name: release.platformArchives[1].package,
        version: release.version,
        integrity: release.platformArchives[1].archive.integrity,
      },
    };
  assert.throws(() =>
    verifyReport(report, release, lane, "public registry", "root"),
  );
  verifyReport(report, release, lane, "public registry", "root", {
    historical: true,
  });
  for (const [key, value] of Object.entries({
    sourceCommit: "f".repeat(40),
    archiveSha256: "e".repeat(64),
    node: "22.13.0",
    platform: "linux",
    npm: "12.2.2",
    publicExports: 7,
    cliPhysicalFiles: 1,
    packageVersion: "9.9.9",
    installSource: "producer-archive",
    minimalCli: { status: "passed" },
  }))
    assert.throws(() =>
      verifyReport(
        { ...report, [key]: value },
        release,
        lane,
        "public registry",
        "root",
        { historical: true },
      ),
    );
  assert.throws(() =>
    verifyReport(
      {
        ...report,
        nativePackage: {
          ...report.nativePackage,
          integrity: "sha512-ZGlmZmVyZW50",
        },
      },
      release,
      lane,
      "public registry",
      "root",
      { historical: true },
    ),
  );
  const modern = fixture();
  assert.throws(() =>
    verifyReport(
      {
        ...report,
        node: modern.policy.reference,
        npm: modern.policy.consumerNpm,
        nativeToolchain: { npm: modern.policy.consumerNpm },
      },
      modern,
      { ...lane, node: modern.policy.reference },
      "public registry",
      "root",
      { historical: true },
    ),
  );
});

test("release regression: historical provider graphs remain exact and fresh qualification requires every CodeQL job", () => {
  const release = legacyFixture(),
    provider = providerFixture();
  provider.run.path = ".github/workflows/release-qualification.yml";
  const names = expectedJobs("qualification", release.matrix);
  provider.jobs.jobs = names
    .filter((name) => !name.startsWith("codeql /"))
    .map((name, index) => ({ ...provider.jobs.jobs[0], id: index + 1, name }));
  provider.jobs.total_count = provider.jobs.jobs.length;
  verifyRun(provider, "qualification", source, release.matrix, {
    historical: true,
  });
  assert.throws(() =>
    verifyRun(provider, "qualification", source, release.matrix),
  );
  const twoScans = structuredClone(provider);
  for (const name of [
    "codeql / Scan actions",
    "codeql / Scan javascript-typescript",
  ])
    twoScans.jobs.jobs.push({
      ...twoScans.jobs.jobs[0],
      id: twoScans.jobs.jobs.length + 1,
      name,
    });
  twoScans.jobs.total_count = twoScans.jobs.jobs.length;
  verifyRun(twoScans, "qualification", source, release.matrix, {
    historical: true,
  });
  assert.throws(() =>
    verifyRun(twoScans, "qualification", source, release.matrix),
  );
  for (const mutate of [
    (p) => p.jobs.jobs.pop(),
    (p) => (p.jobs.jobs[1].name = "resolve"),
    (p) => (p.jobs.jobs[1].conclusion = "skipped"),
    (p) =>
      p.jobs.jobs.push({ ...p.jobs.jobs[0], name: "codeql / Scan actions" }),
  ]) {
    const changed = structuredClone(provider);
    mutate(changed);
    changed.jobs.total_count = changed.jobs.jobs.length;
    assert.throws(() =>
      verifyRun(changed, "qualification", source, release.matrix, {
        historical: true,
      }),
    );
  }
});

test("release regression: original two-language security evidence cannot qualify a fresh release", () => {
  const release = legacyFixture(),
    record = {
      schemaVersion: 1,
      source,
      manifestSha256: sha,
      run: "19",
      attempt: "2",
      analyses: ["actions", "javascript-typescript"].map((language, index) => ({
        id: index + 1,
        commit_sha: source,
        ref: "refs/heads/main",
        category: `/language:${language}`,
        analysis_key: "dynamic/github-code-scanning/codeql:analyze",
        tool: { name: "CodeQL" },
        error: "",
        warning: "",
        results_count: 0,
        rules_count: 1,
        environment: JSON.stringify({ language }),
      })),
      scans: [1, 2].map((analysis) => ({
        analysis,
        findings: 0,
        rules: ["rule"],
        queryPacks: [{ name: "queries" }],
      })),
    };
  const check = (value, manifest = release) =>
    verifySecurity(value, manifest, sha, "19", "2", { historical: true });
  check(record);
  assert.throws(() => verifySecurity(record, release, sha, "19", "2"));
  assert.throws(() => check(record, fixture()));
  for (const mutate of [
    (r) => (r.source = "f".repeat(40)),
    (r) => (r.manifestSha256 = "e".repeat(64)),
    (r) => (r.run = "20"),
    (r) => (r.attempt = "3"),
    (r) => (r.schemaVersion = 2),
    (r) => (r.analyses[0].commit_sha = "f".repeat(40)),
    (r) => (r.analyses[0].analysis_key = "unknown"),
    (r) => (r.analyses[0].results_count = 1),
    (r) => (r.analyses[0].warning = "incomplete"),
    (r) => (r.analyses[0].category = "/language:python"),
    (r) => (r.scans[0].analysis = 9),
    (r) => (r.scans[0].findings = 1),
    (r) => r.scans.pop(),
  ]) {
    const changed = structuredClone(record);
    mutate(changed);
    assert.throws(() => check(changed));
  }
});

test("release regression: source installation retains override context before production observation", async (t) => {
  const directory = temp(t),
    install = join(directory, "source-install"),
    source = fileURLToPath(new URL("../", import.meta.url)),
    npm = process.env.npm_execpath;
  mkdirSync(install);
  const metadata = JSON.parse(readFileSync(join(source, "package.json"))),
    original = readFileSync(join(source, "package-lock.json")),
    cache = nativeQualityCachePath(source, npm),
    env = {
      ...isolatedNpmEnvironment(directory),
      NPM_CONFIG_CACHE: cache,
      NPM_CONFIG_OFFLINE: "true",
    };
  const lock = installSourceProduction(source, install, env);
  assert.deepEqual(lock, original);
  assert.deepEqual(readFileSync(join(install, "package-lock.json")), original);
  const observed = JSON.parse(readFileSync(join(install, "package.json")));
  assert.equal(Object.hasOwn(observed, "devDependencies"), false);
  assert.equal(Object.hasOwn(observed, "scripts"), false);
  assert.deepEqual(observed.overrides, metadata.overrides);
  const inventory = await installedInventory(install, npm),
    bom = JSON.parse(
      native(
        process.execPath,
        [npm, "sbom", "--omit=dev", "--sbom-format=cyclonedx"],
        { cwd: install, env },
      ),
    );
  verifySbom(bom, JSON.parse(lock), install, inventory);
  assert.deepEqual(
    inventory.map((node) => [node.name, node.location, node.dependsOn]),
    [[metadata.name, "", []]],
  );
  assert.deepEqual(bom.components, []);
});

test("native source inventory conserves the selected optional platform while the lock records both platforms", async (t) => {
  const directory = temp(t),
    output = join(directory, "source-install"),
    npm = process.env.npm_execpath;
  const metadata = {
    name: "source-platform-fixture",
    version: "1.0.0",
    license: "AGPL-3.0-only",
    optionalDependencies: {},
  };
  for (const [platform, spec] of Object.entries(nativePackages)) {
    const path = join(directory, "native", "prebuilt", platform);
    mkdirSync(path, { recursive: true });
    writeFileSync(
      join(path, "package.json"),
      jsonBytes({
        name: spec.package,
        version: "1.0.0",
        license: "AGPL-3.0-only",
        os: spec.os,
        cpu: spec.cpu,
        ...(spec.libc ? { libc: spec.libc } : {}),
      }),
    );
    metadata.optionalDependencies[spec.package] =
      `file:native/prebuilt/${platform}`;
  }
  writeFileSync(join(directory, "package.json"), jsonBytes(metadata));
  const run = (cwd, args) =>
    native(
      process.execPath,
      [
        npm,
        ...args,
        "--ignore-scripts",
        "--offline",
        "--no-audit",
        "--no-fund",
      ],
      { cwd, env: isolatedNpmEnvironment(directory) },
    );
  run(directory, ["install", "--package-lock-only"]);
  mkdirSync(output);
  writeFileSync(join(output, "package.json"), jsonBytes(metadata));
  const original = readFileSync(join(directory, "package-lock.json"));
  writeFileSync(join(output, "package-lock.json"), original);
  stageSourceNativePackages(directory, output);
  run(output, ["ci", "--omit=dev"]);
  const inventory = await installedInventory(output, npm),
    bom = JSON.parse(
      run(output, ["sbom", "--omit=dev", "--sbom-format=cyclonedx"]),
    );
  assert.equal(inventory.length, 2);
  assert.equal(inventory.filter((entry) => entry.location).length, 1);
  verifySbom(bom, JSON.parse(original), output, inventory);
  run(output, ["ls", "--omit=dev", "--all", "--json"]);
  assert.deepEqual(readFileSync(join(output, "package-lock.json")), original);
});
test("real command failure and timeout retain native diagnostics and finite classification", () => {
  assert.throws(
    () =>
      native(
        process.execPath,
        [
          "-e",
          "process.stdout.write('native-out');process.stderr.write('native-err');process.exit(7)",
        ],
        { phase: "failure-fixture" },
      ),
    (error) =>
      error.facts.exit === 7 &&
      error.stdout.includes("native-out") &&
      error.stderr.includes("native-err"),
  );
  assert.throws(
    () =>
      native(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
        phase: "deadline-fixture",
        timeout: 50,
      }),
    (error) => error.facts.timeout,
  );
  assert.throws(() => native(process.execPath, [], { timeout: 0 }));
  assert.equal(budgets.install, 1200000);
  assert.equal(budgets.suite, 1800000);
});
test("consumer reports cannot substitute a source, lane, registry boundary or schema observation", () => {
  const release = fixture(),
    lane = { os: "windows-2025", node: policy.reference },
    report = {
      status: "passed",
      sourceCommit: source,
      archiveSha256: release.archive.sha256,
      node: lane.node,
      platform: "win32",
      architecture: "x64",
      npm: policy.consumerNpm,
      nativeToolchain: { npm: policy.consumerNpm },
      qualification: "public registry",
      layout: "isolated",
      publicExports: 7,
      cliPhysicalFiles: 2,
      packageVersion: release.version,
      installSource: "registry",
      minimalCli: {
        status: "passed",
        packageVersion: release.version,
        cohortVersion: 6, // Historical two-package consumer.
        policy: "package-defaults",
        defaultPolicySha256: sha,
        command: "npm exec -- json-quality",
        cases: [...historical102Cases],
        commands: structuredClone(historical102Commands),
        generatedLockSha256: "b".repeat(64),
        packageName: "@hadden-industries/json-quality",
        specifier: release.version,
        routing: "anonymous-registry",
        corePackage: {
          name: "@hadden-industries/json-quality",
          version: release.version,
          integrity: release.archive.integrity,
          sha256: release.archive.sha256,
        },
        nativePackage: {
          name: nativePackages["win32-x64"].package,
          version: release.version,
          integrity: release.platformArchives[1].archive.integrity,
        },
      },
      nativePackage: {
        name: nativePackages["win32-x64"].package,
        version: release.version,
        integrity: release.platformArchives[1].archive.integrity,
      },
    };
  verifyReport(report, release, lane, "public registry", "isolated");
  for (const mutate of [
    (value) => (value.commands = structuredClone(MINIMAL_CLI_COMMANDS)),
    (value) => delete value.corePackage,
    (value) => delete value.nativePackage,
    (value) => (value.corePackage.integrity = "sha512-ZGlmZmVyZW50"),
    (value) => (value.corePackage.sha256 = "f".repeat(64)),
    (value) => (value.corePackage.version = "9.9.9"),
    (value) => (value.nativePackage.integrity = "sha512-ZGlmZmVyZW50"),
    (value) => (value.nativePackage.version = "9.9.9"),
  ]) {
    const substituted = structuredClone(report);
    mutate(substituted.minimalCli);
    assert.throws(() =>
      verifyReport(substituted, release, lane, "public registry", "isolated"),
    );
  }
  assert.throws(
    () =>
      verifyReport(
        {
          ...report,
          minimalCli: {
            ...report.minimalCli,
            defaultPolicySha256: "f".repeat(64),
          },
        },
        release,
        lane,
        "public registry",
        "isolated",
      ),
    /default policy/iu,
  );
  for (const files of [
    release.archive.files.filter(
      ({ path }) => path !== "assets/default-json-quality-policy.json",
    ),
    [
      ...release.archive.files,
      release.archive.files.find(
        ({ path }) => path === "assets/default-json-quality-policy.json",
      ),
    ],
  ])
    assert.throws(
      () =>
        verifyReport(
          report,
          { ...release, archive: { ...release.archive, files } },
          lane,
          "public registry",
          "isolated",
        ),
      /default policy asset/iu,
    );
  for (const [key, value] of Object.entries({
    sourceCommit: "e".repeat(40),
    node: "22.13.0",
    platform: "linux",
    qualification: "transported archive",
    publicExports: 4,
    packageVersion: "different-version",
    installSource: "producer-archive",
  }))
    assert.throws(() =>
      verifyReport(
        { ...report, [key]: value },
        release,
        lane,
        "public registry",
        "isolated",
      ),
    );
});
test("owner decisions bind exact bytes and independent security evidence without changing candidate source", () => {
  const release = fixture();
  const decision = {
    schemaVersion: 1,
    phase: "review",
    owner: "maksymshostak",
    source,
    version: release.version,
    manifestSha256: sha,
    acceptedAt: "2026-10-18T00:00:00Z",
    decisions: Object.fromEntries(
      ["semver", "security", "rights", "retention"].map((name) => [
        name,
        {
          outcome: "accepted",
          rationale: "Specific reviewed release evidence was accepted.",
          reviewer: "owner",
          independent: name === "security",
          evidence: [{ url: "https://example.test/review", sha256: sha }],
        },
      ]),
    ),
  };
  const encode = (value) => Buffer.from(JSON.stringify(value));
  const raw = encode(decision);
  verifyDecision(raw, sha256(raw), release, sha, "review");
  assert.equal(releaseNpmTag(decision), "pilot");
  const latest = { ...decision, npmTag: "latest" },
    latestRaw = encode(latest);
  verifyDecision(latestRaw, sha256(latestRaw), release, sha, "review");
  const argumentsFor = stagePublishArguments("release-input", release, latest);
  assert.ok(argumentsFor.includes("--tag=latest"));
  for (const argument of [
    "--ignore-scripts",
    "--provenance",
    "--access=public",
    "--registry=https://registry.npmjs.org/",
  ])
    assert.ok(argumentsFor.includes(argument));
  assert.ok(
    stagePublishArguments("release-input", release, decision).includes(
      "--tag=pilot",
    ),
  );
  assert.throws(() =>
    verifyDecision(raw, "c".repeat(64), release, sha, "review"),
  );
  for (const change of [
    (d) => (d.manifestSha256 = "d".repeat(64)),
    (d) => (d.decisions.security.independent = false),
    (d) => delete d.decisions.retention,
    (d) => (d.decisions.rights.evidence = []),
    (d) => (d.npmTag = "unreviewed"),
    (d) => (d.npmTag = null),
  ]) {
    const copy = structuredClone(decision);
    change(copy);
    const raw = encode(copy);
    assert.throws(() =>
      verifyDecision(raw, sha256(raw), release, sha, "review"),
    );
  }
});
test("native verified provenance must retain the original publisher workflow, control commit and attempt", () => {
  const release = fixture(),
    origin = { run: "12", attempt: "3", controller: "c".repeat(40) };
  const statement = {
    _type: "https://in-toto.io/Statement/v1",
    predicateType: "https://slsa.dev/provenance/v1",
    predicate: {
      buildDefinition: {
        buildType:
          "https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1",
        externalParameters: {
          workflow: {
            ref: "refs/heads/main",
            repository: `https://github.com/${repository}`,
            path: ".github/workflows/stage-release.yml",
          },
        },
        resolvedDependencies: [
          {
            uri: `git+https://github.com/${repository}@refs/heads/main`,
            digest: { gitCommit: origin.controller },
          },
        ],
        internalParameters: { github: { event_name: "workflow_dispatch" } },
      },
      runDetails: {
        builder: { id: "https://github.com/actions/runner/github-hosted" },
        metadata: {
          invocationId: `https://github.com/${repository}/actions/runs/12/attempts/3`,
        },
      },
    },
  };
  const audit = (value) => ({
    invalid: [],
    missing: [],
    verified: [
      {
        name: packageName,
        version: release.version,
        registry: "https://registry.npmjs.org/",
        attestationBundles: [
          {
            predicateType: "https://slsa.dev/provenance/v1",
            bundle: {
              dsseEnvelope: {
                payload: Buffer.from(JSON.stringify(value)).toString("base64"),
              },
            },
          },
        ],
      },
    ],
  });
  assert.equal(
    verifyProvenance(audit(statement), release, origin).publisher.attempt,
    "3",
  );
  for (const change of [
    (s) =>
      (s.predicate.buildDefinition.externalParameters.workflow.path =
        ".github/workflows/promote-release.yml"),
    (s) =>
      (s.predicate.buildDefinition.resolvedDependencies[0].digest.gitCommit =
        source),
    (s) =>
      (s.predicate.runDetails.metadata.invocationId = `https://github.com/${repository}/actions/runs/12/attempts/4`),
  ]) {
    const copy = structuredClone(statement);
    change(copy);
    assert.throws(() => verifyProvenance(audit(copy), release, origin));
  }
});
