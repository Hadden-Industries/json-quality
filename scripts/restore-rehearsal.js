// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from Hadden-Industries/markdown-quality bfea3a46511bbfcb15cde12fb0c01b1c48e611b0.
/** Capture a read-only host receipt. Only the authenticated workflow runs the installed CLI probes. */
import assert from "node:assert/strict";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { native, budgets } from "./qualification-process.js";
import { hostIdentity } from "./ci-host.js";
import { requiresCutoverRehearsal } from "./release-identity.js";
import { resolveNativeComponent } from "../src/native-packages.js";
import { verifyStableAssets } from "./release-asset-identity.js";
import { retainedQualifiedTarget } from "./archived-release-evidence.js";
import { verifyQualifiedTarget } from "./qualified-release-contract.js";
import { api, gh, signedTag } from "./release-provider.js";
import {
  readPublicTags,
  registryBytes,
  verifyPublicMetadata,
} from "./qualify-registry.js";
import {
  verifyBuildEvidence,
  releaseCommit,
} from "./release-promotion-evidence.js";
import {
  acquireQualificationProducer,
  producedArtifacts,
} from "./release-job-artifacts.js";
import {
  verifyManifest,
  verifyArchive,
  decisionInstant,
  releasePackages,
  repository,
  regularBytes,
  save,
  readJson,
  sha256,
  archiveInventory,
} from "./release-contract.js";
import { jsonBytes, sealBundle, listEvidenceFiles } from "./release-records.js";
import { verifyMatrixRunner } from "./runner-policy.js";
import {
  archivePolicyControls,
  readFrozenInstalledPolicy,
} from "./consumer-layouts.js";
import { isolatedNpmEnvironment } from "./release-inventory.js";
import {
  installMinimalConsumer,
  verifyMinimalInstalledFiles,
} from "./consumer-minimal.js";
import { qualifyMinimalCli } from "./consumer-cli-probe.js";
import { qualifyLegacyCli } from "./restore-legacy-cli.js";
import { simulateAvailability } from "./restore-simulation.js";
import {
  priorTarget,
  priorTargetSha256,
  priorCheckpoint,
  restoreHosts,
  verifyRestoreSelection,
  verifyRestoreReceipt,
  verifyRestoreDefaults,
  verifyRestoreLock,
  currentComponent,
  coreIdentity,
  restoreSubject,
} from "./restore-contract.js";

function predecessor() {
  const target = retainedQualifiedTarget(priorCheckpoint, priorTarget);
  // retainedQualifiedTarget already checked the full signed qualification.
  const legacy = JSON.parse(Buffer.from(target.manifest, "base64"));
  const live = api("releases/tags/v1.0.2");
  assert.equal(live.id, priorTarget.releaseId);
  assert.equal(live.tag_name, "v1.0.2");
  assert.equal(live.immutable, true);
  assert.equal(live.draft, false);
  verifyStableAssets(target.release.assets, live.assets);
  assert.equal(
    signedTag(legacy).reference.object.sha,
    target.tag.reference.object.sha,
  );
  gh(["release", "verify", "v1.0.2", "--repo", repository, "--format", "json"]);
  return legacy;
}

/** All three immutable npm subjects must still resolve even though only one companion may install. */
async function observePrior(legacy, review) {
  const npmLatest = {};
  const observation = {
    deadline: Date.now() + budgets.registry,
    collection: { bytes: 0 },
  };
  for (const subject of releasePackages(legacy)) {
    const metadata = JSON.parse(
      await registryBytes(
        "https://registry.npmjs.org/" +
          encodeURIComponent(subject.package) +
          "/1.0.2",
        1048576,
        undefined,
        observation,
      ),
    );
    verifyPublicMetadata(metadata, subject.platform ? subject : legacy);
    npmLatest[subject.package] = (
      await readPublicTags(subject.package, observation)
    ).latest;
  }
  const { id, tag_name, prerelease } = api("releases/latest");
  return verifyRestoreDefaults(
    { npmLatest, githubLatest: { id, tag_name, prerelease } },
    legacy,
    review,
  );
}

async function candidateFromRun(qualification, manifestSha256, scratch) {
  const source = await producedArtifacts(
    qualification.run,
    qualification.attempt,
    "release-qualification.yml",
  );
  const {
    release: candidate,
    reused,
    downloaded: { directory },
  } = await acquireQualificationProducer(source, scratch, manifestSha256);
  if (reused) verifyBuildEvidence(candidate, directory);
  const payload = regularBytes(join(directory, candidate.archive.filename));
  verifyArchive(payload, candidate.archive);
  save(join(scratch, "candidate.tgz"), payload);
  await source.recheck();
  return candidate;
}

/** No runner credentials or user npm configuration reach either installed program. */
function recipientEnvironment(directory) {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      /^(?:path|systemroot|windir|comspec|pathext|lang|lc_all)$/iu.test(name),
    ),
  );
  return isolatedNpmEnvironment(directory, {
    ...inherited,
    HOME: directory,
    USERPROFILE: directory,
    TEMP: directory,
    TMP: directory,
    TMPDIR: directory,
  });
}

function installPrevious(directory, npm, legacy, platform, env) {
  const root = join(directory, "previous");
  mkdirSync(root);
  native("git", ["init", "-q", root], { env });
  save(join(root, "package.json"), {
    name: "json-quality-restore-recipient",
    version: "0.0.0",
    private: true,
    devDependencies: { [legacy.package]: legacy.version },
  });
  const install = (args) =>
    native(
      process.execPath,
      [
        npm,
        ...args,
        "--engine-strict",
        "--ignore-scripts",
        "--include=optional",
        "--no-audit",
        "--no-fund",
        "--registry=https://registry.npmjs.org/",
      ],
      { env, cwd: root, timeout: budgets.install },
    );
  install(["install", "--package-lock-only"]);
  const bytes = regularBytes(join(root, "package-lock.json"));
  verifyRestoreLock(legacy, JSON.parse(bytes));
  install(["ci"]);
  assert.deepEqual(regularBytes(join(root, "package-lock.json")), bytes);
  const selected = legacy.platformArchives.find(
    (item) => item.platform === platform,
  );
  for (const subject of legacy.platformArchives)
    assert.equal(
      existsSync(join(root, "node_modules", subject.package)),
      subject === selected,
      "Wrong optional native companion installed",
    );
  verifyMinimalInstalledFiles(
    root,
    [legacy, selected].map((subject) => ({
      name: subject.package,
      files: subject.archive.files,
    })),
  );
  const previous = qualifyLegacyCli({
    root,
    npmCliPath: npm,
    env,
    timeout: budgets.read,
    packageVersion: legacy.version,
  });
  return {
    lock: bytes.toString("base64"),
    previous: {
      ...previous,
      packageName: legacy.package,
      corePackage: coreIdentity(legacy),
      routing: "anonymous-registry",
      specifier: legacy.version,
      nativePackage: {
        name: selected.package,
        version: selected.version,
        integrity: selected.archive.integrity,
      },
    },
  };
}

export async function installCurrent(directory, npm, candidate, platform, env) {
  const root = join(directory, "current");
  const inventory = await archiveInventory(
    join(directory, "candidate.tgz"),
    npm,
  );
  assert.deepEqual(inventory.files, candidate.archive.files);
  const policyControls = archivePolicyControls(inventory);
  const versions = readFrozenInstalledPolicy(inventory.files, policyControls);
  const installation = installMinimalConsumer({
    root,
    npmCliPath: npm,
    env,
    packageName: candidate.package,
    specifier: "file:../candidate.tgz",
    corePackage: { ...coreIdentity(candidate), files: inventory.files },
    nativeComponent: currentComponent(candidate, platform),
  });
  const resolved = resolveNativeComponent(
    join(root, "node_modules", candidate.package),
  );
  assert.equal(
    resolved.platform,
    platform,
    "Unexpected selected embedded component",
  );
  const current = qualifyMinimalCli({
    root,
    npmCliPath: npm,
    env,
    timeout: budgets.read,
    packageVersion: candidate.version,
    versions,
    coreSourceInputsSha256: candidate.distribution.native.find(
      (entry) => entry.platform === platform,
    ).sourceInputsSha256,
    nativeVersions: JSON.parse(
      inventory.contents.get(resolved.spec.directory + "/component.json"),
    ).components,
  });
  return {
    lock: regularBytes(join(root, "package-lock.json")).toString("base64"),
    policyControls,
    current: { ...current, ...installation },
  };
}

async function capture(destination, scratch, env) {
  const platform = env.RESTORE_PLATFORM;
  assert.equal(env.GITHUB_REPOSITORY, repository);
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(platform, process.platform + "-" + process.arch);
  assert.equal(env.CI_OS, restoreHosts[platform]);
  const host = hostIdentity(env);
  const glibc =
    process.platform === "linux"
      ? process.report.getReport().header.glibcVersionRuntime
      : null;
  if (platform === "linux-x64") assert.ok(glibc);
  const qualification = {
    run: env.QUALIFICATION_RUN,
    attempt: env.QUALIFICATION_ATTEMPT,
  };
  const manifestSha256 = env.MANIFEST_SHA;
  const candidate = await candidateFromRun(
    qualification,
    manifestSha256,
    scratch,
  );
  const legacy = predecessor();
  const subject = restoreSubject(
    candidate,
    legacy,
    qualification,
    manifestSha256,
  );
  const labels = await observePrior(legacy);
  const npm = env.JSON_QUALITY_CONSUMER_NPM;
  const child = recipientEnvironment(scratch);
  const version = native(process.execPath, [npm, "--version"], {
    env: child,
    cwd: scratch,
  }).trim();
  assert.equal(process.versions.node, candidate.policy.reference);
  assert.equal(version, candidate.policy.consumerNpm);
  const current = await installCurrent(
    scratch,
    npm,
    candidate,
    platform,
    child,
  );
  const previous = installPrevious(scratch, npm, legacy, platform, child);
  const simulation = simulateAvailability(candidate, legacy, scratch);
  assert.deepEqual(await observePrior(legacy), labels);
  const receipt = {
    schemaVersion: 1,
    kind: "restore-rehearsal",
    platform,
    host,
    glibc,
    subject,
    labels,
    node: process.versions.node,
    npm: version,
    run: Number(env.GITHUB_RUN_ID),
    attempt: Number(env.GITHUB_RUN_ATTEMPT),
    controller: env.GITHUB_SHA,
    checkRunId: Number(env.REHEARSAL_CHECK_RUN_ID),
    observedAt: new Date().toISOString(),
    current: current.current,
    policyControls: current.policyControls,
    previous: previous.previous,
    locks: { candidate: current.lock, legacy: previous.lock },
    simulation,
  };
  verifyRestoreReceipt(receipt, {
    candidate,
    legacy,
    qualification,
    manifestSha256,
    labels,
    platform,
  });
  const bytes = jsonBytes(receipt);
  mkdirSync(destination);
  save(join(destination, "restore-" + platform + ".json"), bytes);
  appendFileSync(
    env.GITHUB_STEP_SUMMARY,
    `Rehearsed ${platform} against candidate ${manifestSha256} and immutable 1.0.2. Receipt SHA-256 ${sha256(bytes)}. Label changes were simulated only.\n`,
  );
}

/** Verify both owner-selected receipt digests and reopen every host-specific original. */
export function reopenRestorePair({
  candidate,
  legacy,
  review,
  manifestSha256,
  labels,
  read,
}) {
  const selected = review.restoreRehearsal;
  verifyRestoreSelection(selected);
  assert.equal(review.manifestSha256, manifestSha256);
  verifyRestoreDefaults(labels, legacy, review);
  const checks = new Set();
  let selectedHost = false;
  for (const platform of Object.keys(restoreHosts)) {
    const bytes = read(platform);
    assert.equal(
      sha256(bytes),
      selected.receipts[platform],
      "Reviewed restore receipt changed: " + platform,
    );
    const receipt = verifyRestoreReceipt(JSON.parse(bytes), {
      candidate,
      legacy,
      qualification: review.qualification,
      manifestSha256,
      labels,
      platform,
    });
    assert.equal(String(receipt.run), selected.run);
    assert.ok(receipt.attempt <= Number(selected.attempt));
    if (receipt.attempt === Number(selected.attempt)) selectedHost = true;
    assert.equal(receipt.controller, review.controllerSource);
    assert.ok(
      decisionInstant(receipt.observedAt, "observedAt") <=
        decisionInstant(review.acceptedAt),
      "Rehearsal postdates owner review",
    );
    checks.add(receipt.checkRunId);
  }
  assert.equal(
    checks.size,
    2,
    "A single job cannot prove both restore platforms",
  );
  assert.ok(selectedHost, "No host executed on the selected rehearsal attempt");
}

/** Stage intake obtains both acknowledged originals before permitting a writer admission. */
export async function admitRestoreRehearsal(
  directory,
  scratch,
  candidate,
  env = process.env,
) {
  if (!requiresCutoverRehearsal(candidate)) return;
  const reviewBytes = regularBytes(join(directory, "release-review.json"));
  assert.equal(
    sha256(reviewBytes),
    env.REVIEW_SHA,
    "The selected owner review changed",
  );
  const review = JSON.parse(reviewBytes);
  const selection = review.restoreRehearsal;
  verifyRestoreSelection(selection);
  const { observed, acquire, recheck } = await producedArtifacts(
    selection.run,
    selection.attempt,
    "restore-rehearsal.yml",
    { environment: env },
  );
  assert.equal(observed.run.head_sha, env.GITHUB_SHA);
  assert.ok(
    Date.parse(observed.run.updated_at) <= decisionInstant(review.acceptedAt),
    "Rehearsal completed after the owner review",
  );
  assert.equal(observed.jobs.jobs.length, 2);
  const bytes = {},
    bindings = {};
  for (const [platform, lane] of Object.entries(restoreHosts)) {
    const jobName = "Rehearse / " + platform;
    const selectedJob = observed.jobs.jobs.find((job) => job.name === jobName);
    verifyMatrixRunner(selectedJob, lane, true);
    const original = await acquire(jobName, "restore-" + platform, scratch);
    const job = original.originalJob;
    verifyMatrixRunner(job, lane, true);
    const name = "restore-" + platform + ".json";
    assert.deepEqual(
      listEvidenceFiles(original.directory).map((entry) => entry.name),
      [name],
    );
    const raw = regularBytes(join(original.directory, name));
    const receipt = JSON.parse(raw);
    const binding = original.identity.binding;
    assert.equal(receipt.checkRunId, binding.checkRunId);
    assert.equal(receipt.attempt, binding.attempt);
    assert.equal(receipt.controller, binding.headSha);
    const time = decisionInstant(receipt.observedAt, "observedAt");
    assert.ok(
      time >= Date.parse(job.started_at) &&
        Math.floor(time / 1000) <=
          Math.floor(Date.parse(job.completed_at) / 1000),
    );
    assert.ok(
      Date.parse(job.completed_at) <= decisionInstant(review.acceptedAt),
    );
    bytes[platform] = raw;
    bindings[platform] = binding;
  }
  const legacy = predecessor();
  const labels = await observePrior(legacy, review);
  reopenRestorePair({
    candidate,
    legacy,
    review,
    manifestSha256: env.MANIFEST_SHA,
    labels,
    read: (platform) => bytes[platform],
  });
  await recheck();
  for (const platform of Object.keys(bytes))
    save(join(directory, "restore-" + platform + ".json"), bytes[platform]);
  save(join(directory, "restore-bindings.json"), {
    schemaVersion: 1,
    bindings,
  });
  sealBundle(directory, env.MANIFEST_SHA);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "capture") {
    assert.equal(args.length, 1);
    const work = mkdtempSync(join(tmpdir(), "restore-rehearsal-"));
    try {
      await capture(resolve(args[0]), work, process.env);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  } else {
    assert.ok(
      mode === "verify" && args.length === 4,
      "Expected verify MANIFEST ORIGINAL_1_0_2_TARGET DIRECTORY REVIEW_SHA",
    );
    const [manifest, target, directory, reviewSha] = args;
    const raw = regularBytes(target);
    assert.equal(sha256(raw), priorTargetSha256);
    const legacy = verifyQualifiedTarget(JSON.parse(raw), priorTarget).release;
    const manifestBytes = regularBytes(manifest);
    const reviewBytes = regularBytes(join(directory, "release-review.json"));
    assert.equal(sha256(reviewBytes), reviewSha, "The owner review changed");
    const review = JSON.parse(reviewBytes);
    const candidate = verifyManifest(JSON.parse(manifestBytes));
    assert.equal(review.phase, "review");
    assert.equal(review.schemaVersion, 2);
    assert.equal(review.owner, "maksymshostak");
    assert.equal(review.version, candidate.version);
    assert.equal(review.source, candidate.source.commit);
    assert.equal(review.landedCommit, releaseCommit(candidate));
    const labels = readJson(join(directory, "restore-linux-x64.json")).labels;
    reopenRestorePair({
      candidate,
      legacy,
      review,
      manifestSha256: sha256(manifestBytes),
      labels,
      read: (platform) =>
        regularBytes(join(directory, "restore-" + platform + ".json")),
    });
    console.log(
      "Both rehearsal receipts matched the supplied review and pinned 1.0.2 qualification. No service state changed.",
    );
  }
}
