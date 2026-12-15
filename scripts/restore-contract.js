// SPDX-License-Identifier: AGPL-3.0-only
/** Pin the actual public target under release-history-20261117-1.0.2.
 * Independently authenticated provider or owner evidence must supply the candidate and both receipts.
 */
import assert from "node:assert/strict";
import { assertHostedPlatform } from "./ci-host.js";
import {
  validateMinimalCli,
  readFrozenInstalledPolicy,
  frozenDefaultPolicyDigest,
} from "./consumer-layouts.js";
import { isHistorical102 } from "./historical-cli-1-0-2.js";
import { nativePlatforms } from "../src/native-packages.js";
import {
  decisionInstant,
  releasePackages,
  sha256,
} from "./release-contract.js";
import { releaseCommit } from "./release-promotion-evidence.js";
import { requiresCutoverRehearsal } from "./release-identity.js";
import { windowsRunner, ubuntuRunner } from "./runner-policy.js";

export const priorCheckpoint = Object.freeze({
  tag: "release-history-20261117-1.0.2",
  tagSha: "c85c2be004f1a8a5fcc6966c458d244a9a082a0a",
  sha256: "81ec721f5fb7da7b9c7deb94a710231531d7cb640ff070662a7f4e3ebe794701",
});
export const priorTarget = Object.freeze({
  version: "1.0.2",
  manifestSha256:
    "0708a2a7935f1cf12dc7ba821ed643b6a45bb08f48df1c46333b7b7a6b4f6c4e",
  releaseId: 448596014,
});
export const priorTargetSha256 =
  "99d46243e28cbad049bfdfb903ddfa03b7051fdd6ffb32066baa3c07ce266d73";
export const restoreHosts = Object.freeze({
  "win32-x64": windowsRunner(),
  "linux-x64": ubuntuRunner(),
});
const positive = (value) => Number.isSafeInteger(value) && value > 0;

export function verifyRestoreSelection(selection) {
  assert.ok(
    selection,
    "The original two-host restore rehearsal is required before staging",
  );
  for (const key of ["run", "attempt"]) {
    assert.match(selection[key], /^[1-9]\d{0,15}$/u);
    assert.ok(positive(Number(selection[key])));
  }
  assert.deepEqual(
    Object.keys(selection.receipts).sort(),
    Object.keys(restoreHosts).sort(),
    "Both restore host receipts are required",
  );
  for (const hash of Object.values(selection.receipts))
    assert.match(hash, /^[a-f0-9]{64}$/u);
  assert.notEqual(
    selection.receipts["linux-x64"],
    selection.receipts["win32-x64"],
  );
}

/** Only the qualified 1.0.2 family may be the prior default of this migration. */
export function verifyRestoreDefaults(labels, legacy, review) {
  assert.ok(isHistorical102(legacy));
  assert.deepEqual(
    labels.githubLatest,
    { id: priorTarget.releaseId, tag_name: "v1.0.2", prerelease: false },
    "The prior immutable GitHub default changed",
  );
  assert.deepEqual(
    labels.npmLatest,
    Object.fromEntries(
      releasePackages(legacy).map((item) => [item.package, legacy.version]),
    ),
    "A prior package default changed",
  );
  if (review) {
    assert.equal(
      review.priorAvailability.npmLatest[legacy.package],
      legacy.version,
    );
    assert.deepEqual(
      review.priorAvailability.githubLatest,
      labels.githubLatest,
    );
  }
  return labels;
}

export function restoreSubject(
  candidate,
  legacy,
  qualification,
  manifestSha256,
) {
  assert.ok(requiresCutoverRehearsal(candidate));
  assert.equal(candidate.package, legacy.package);
  assert.ok(isHistorical102(legacy));
  assert.equal(
    releaseCommit(legacy),
    "e1a4a4671e6db94ce64bf76c249a1a2851b2e5e7",
  );
  assert.equal(legacy.platformArchives.length, 2);
  assert.match(manifestSha256, /^[a-f0-9]{64}$/u);
  for (const id of [qualification.run, qualification.attempt])
    assert.match(id, /^[1-9]\d{0,15}$/u);
  return {
    qualification: {
      run: qualification.run,
      attempt: qualification.attempt,
      manifestSha256,
    },
    candidate: {
      version: candidate.version,
      source: candidate.source.commit,
      landed: releaseCommit(candidate),
      archiveSha256: candidate.archive.sha256,
      integrity: candidate.archive.integrity,
    },
    restore: {
      ...priorTarget,
      source: legacy.source.commit,
      landed: releaseCommit(legacy),
      archives: Object.fromEntries(
        releasePackages(legacy).map(({ package: name, archive }) => [
          name,
          {
            size: archive.size,
            sha256: archive.sha256,
            integrity: archive.integrity,
          },
        ]),
      ),
    },
  };
}

export function currentComponent(candidate, platform) {
  const directory = nativePlatforms[platform].directory;
  const manifest = candidate.archive.files.find(
    (member) => member.path === directory + "/component.json",
  );
  assert.match(manifest?.sha256, /^[a-f0-9]{64}$/u);
  return { platform, directory, manifestSha256: manifest.sha256 };
}

export const coreIdentity = (release) => ({
  name: release.package,
  version: release.version,
  sha256: release.archive.sha256,
  integrity: release.archive.integrity,
});

/** A native npm lock retains both optional choices. Only the matching one may install. */
export function verifyRestoreLock(legacy, lock) {
  assert.equal(lock.lockfileVersion, 3);
  assert.deepEqual(lock.packages[""].devDependencies, {
    [legacy.package]: legacy.version,
  });
  assert.deepEqual(
    lock.packages["node_modules/" + legacy.package].optionalDependencies,
    Object.fromEntries(
      legacy.platformArchives.map((subject) => [
        subject.package,
        legacy.version,
      ]),
    ),
  );
  for (const { package: name, archive } of releasePackages(legacy)) {
    const entry = lock.packages["node_modules/" + name];
    assert.equal(entry.version, legacy.version);
    assert.equal(
      entry.integrity,
      archive.integrity,
      "Legacy archive integrity changed: " + name,
    );
    assert.equal(
      entry.resolved,
      `https://registry.npmjs.org/${name}/-/${name.split("/")[1]}-${legacy.version}.tgz`,
    );
    if (name !== legacy.package) assert.equal(entry.optional, true);
  }
}

/** Reopen the compact original on a different host without running either installed product. */
export function verifyRestoreReceipt(
  receipt,
  { candidate, legacy, qualification, manifestSha256, labels, platform },
) {
  assert.equal(receipt.schemaVersion, 1);
  assert.equal(receipt.kind, "restore-rehearsal");
  assert.equal(receipt.platform, platform, "Restore platform differs");
  assert.ok(Object.hasOwn(restoreHosts, platform));
  assertHostedPlatform(receipt.host, restoreHosts[platform]);
  if (platform === "linux-x64") assert.match(receipt.glibc, /^\d+\.\d+$/u);
  else assert.equal(receipt.glibc, null);
  assert.equal(receipt.node, candidate.policy.reference);
  assert.equal(receipt.npm, candidate.policy.consumerNpm);
  assert.deepEqual(
    receipt.subject,
    restoreSubject(candidate, legacy, qualification, manifestSha256),
    "Different candidate or prior archive",
  );
  assert.deepEqual(receipt.labels, verifyRestoreDefaults(labels, legacy));
  decisionInstant(receipt.observedAt, "observedAt");
  assert.match(receipt.controller, /^[a-f0-9]{40}$/u);
  for (const key of ["run", "attempt", "checkRunId"])
    assert.ok(positive(receipt[key]));
  const component = currentComponent(candidate, platform);
  const versions = readFrozenInstalledPolicy(
    candidate.archive.files,
    receipt.policyControls,
  );
  validateMinimalCli(
    receipt.current,
    candidate.version,
    "producer-archive",
    frozenDefaultPolicyDigest(candidate.archive.files),
    coreIdentity(candidate),
    component,
    versions,
  );
  assert.equal(receipt.current.specifier, "file:../candidate.tgz");
  assert.equal(receipt.current.policyInputsSha256, versions.policyInputsSha256);
  const selected = legacy.platformArchives.find(
    (item) => item.platform === platform,
  );
  validateMinimalCli(
    receipt.previous,
    legacy.version,
    "registry",
    frozenDefaultPolicyDigest(legacy.archive.files),
    coreIdentity(legacy),
    {
      name: selected.package,
      version: legacy.version,
      integrity: selected.archive.integrity,
    },
  );
  assert.equal(receipt.previous.standaloneCli, undefined);
  assert.equal(receipt.standaloneCli, undefined);
  for (const [layout, report] of [
    ["legacy", receipt.previous],
    ["candidate", receipt.current],
  ]) {
    const bytes = Buffer.from(receipt.locks[layout], "base64");
    assert.equal(
      sha256(bytes),
      report.generatedLockSha256,
      "Restore lock differs",
    );
    const lock = JSON.parse(bytes);
    if (layout === "legacy") verifyRestoreLock(legacy, lock);
    else {
      assert.equal(lock.lockfileVersion, 3);
      assert.deepEqual(lock.packages[""].devDependencies, {
        [candidate.package]: receipt.current.specifier,
      });
      const entry = lock.packages["node_modules/" + candidate.package];
      assert.deepEqual(Object.keys(lock.packages).sort(), [
        "",
        "node_modules/" + candidate.package,
      ]);
      assert.equal(entry.version, candidate.version);
      assert.equal(entry.integrity, candidate.archive.integrity);
    }
  }
  assert.deepEqual(receipt.simulation, {
    kind: "simulated",
    npmTransitions: [candidate.version, legacy.version, candidate.version],
    interrupted: "outcome-unknown",
    reconciled: "family-effects-settled",
    githubWrites: 0,
    returnState: "completed",
  });
  return receipt;
}
