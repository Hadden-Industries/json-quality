// SPDX-License-Identifier: AGPL-3.0-only
/** Simulated installed observations with the pinned 1.0.2 command and package identities. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { priorTargetSha256 } from "../scripts/restore-contract.js";
import { pythonVersion } from "../scripts/ci-host.js";
import {
  qualifiedCiFixture,
  frozenPolicyFixtureFiles,
} from "./ci-proof-fixture.js";
import history from "./fixtures/release/restore-1.0.2.json" with { type: "json" };

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const encodeRestore = (value) => Buffer.from(JSON.stringify(value));

// Projected from the original authenticated target. Rebuild only the isolated lock fixtures.
export function restorePair({
  release,
  qualification = { run: "61", attempt: "1" },
  manifestSha256 = "b".repeat(64),
  controller = "a".repeat(40),
  acceptedAt = "2026-12-15T00:00:00Z",
  observedAt = "2026-12-14T23:59:55Z",
  simulate,
} = {}) {
  const { legacy, cli } = history;
  assert.equal(history.targetSha256, priorTargetSha256);
  const candidate = release ?? {
    schemaVersion: 7,
    version: "2.0.0",
    package: legacy.package,
    source: { commit: "a".repeat(40) },
    policy: { reference: "26.13.1", consumerNpm: "11.21.2" },
    archive: {
      sha256: "f".repeat(64),
      integrity: "sha512-Q0lB",
      files: frozenPolicyFixtureFiles(),
    },
  };
  const labels = {
    githubLatest: { id: 448596014, tag_name: "v1.0.2", prerelease: false },
    npmLatest: Object.fromEntries(
      [legacy, ...legacy.platformArchives].map((s) => [s.package, "1.0.2"]),
    ),
  };
  const review = {
    qualification,
    manifestSha256,
    acceptedAt,
    controllerSource: controller,
    priorAvailability: {
      githubLatest: structuredClone(labels.githubLatest),
      npmLatest: { [candidate.package]: "1.0.2" },
    },
    restoreRehearsal: { run: "62", attempt: "2", receipts: {} },
  };
  const receipts = {};
  const context = qualifiedCiFixture(1);
  for (const [index, member] of legacy.platformArchives.entries()) {
    const { platform } = member;
    const win = platform === "win32-x64";
    const { minimalCli, policyControls, nativeComponent } =
      context.records.find((lane) =>
        lane.lane.os.startsWith(win ? "windows" : "ubuntu"),
      ).consumers.root;
    if (release) {
      const path = nativeComponent.directory + "/component.json";
      nativeComponent.manifestSha256 = release.archive.files.find(
        (member) => member.path === path,
      ).sha256;
    } else
      candidate.archive.files.push({
        path: nativeComponent.directory + "/component.json",
        sha256: nativeComponent.manifestSha256,
      });
    const key = "node_modules/" + candidate.package;
    const lock = encodeRestore({
      lockfileVersion: 3,
      packages: {
        "": {
          devDependencies: { [candidate.package]: "file:../candidate.tgz" },
        },
        [key]: {
          version: candidate.version,
          integrity: candidate.archive.integrity,
        },
      },
    });
    const legacyLock = {
      lockfileVersion: 3,
      packages: {
        "": { devDependencies: { [legacy.package]: legacy.version } },
      },
    };
    for (const item of [legacy, ...legacy.platformArchives]) {
      legacyLock.packages["node_modules/" + item.package] = {
        version: "1.0.2",
        integrity: item.archive.integrity,
        resolved:
          "https://registry.npmjs.org/" +
          item.package +
          "/-/" +
          item.package.split("/")[1] +
          "-1.0.2.tgz",
        optional: !!item.platform,
      };
    }
    legacyLock.packages[key].optionalDependencies = Object.fromEntries(
      legacy.platformArchives.map((s) => [s.package, s.version]),
    );
    const previous = encodeRestore(legacyLock);
    receipts[platform] = {
      schemaVersion: 1,
      kind: "restore-rehearsal",
      platform,
      host: {
        os: win ? "Windows" : "Linux",
        architecture: "X64",
        python: pythonVersion,
        image: win ? "win25" : "ubuntu26",
        imageVersion: "20261210.1",
      },
      glibc: win ? null : "2.42",
      node: candidate.policy.reference,
      npm: candidate.policy.consumerNpm,
      controller,
      run: 62,
      attempt: index + 1,
      checkRunId: 100 + index,
      observedAt,
      labels: structuredClone(labels),
      subject: {
        qualification: { ...qualification, manifestSha256 },
        candidate: {
          version: candidate.version,
          source: candidate.source.commit,
          landed: candidate.promotion?.releaseCommit ?? candidate.source.commit,
          archiveSha256: candidate.archive.sha256,
          integrity: candidate.archive.integrity,
        },
        restore: {
          version: "1.0.2",
          releaseId: 448596014,
          manifestSha256:
            "0708a2a7935f1cf12dc7ba821ed643b6a45bb08f48df1c46333b7b7a6b4f6c4e",
          source: legacy.source.commit,
          landed: legacy.promotion.releaseCommit,
          archives: Object.fromEntries(
            [legacy, ...legacy.platformArchives].map((item) => [
              item.package,
              {
                size: item.archive.size,
                sha256: item.archive.sha256,
                integrity: item.archive.integrity,
              },
            ]),
          ),
        },
      },
      policyControls,
      locks: {
        candidate: lock.toString("base64"),
        legacy: previous.toString("base64"),
      },
      current: {
        ...minimalCli,
        nativeComponent,
        packageVersion: candidate.version,
        generatedLockSha256: digest(lock),
        specifier: "file:../candidate.tgz",
        corePackage: {
          name: candidate.package,
          version: candidate.version,
          integrity: candidate.archive.integrity,
          sha256: candidate.archive.sha256,
        },
      },
      previous: {
        ...cli,
        generatedLockSha256: digest(previous),
        nativePackage: {
          name: member.package,
          version: member.version,
          integrity: member.archive.integrity,
        },
      },
      simulation: simulate?.(candidate, legacy, platform) ?? {
        kind: "simulated",
        npmTransitions: ["2.0.0", "1.0.2", "2.0.0"],
        interrupted: "outcome-unknown",
        reconciled: "family-effects-settled",
        githubWrites: 0,
        returnState: "completed",
      },
    };
    review.restoreRehearsal.receipts[platform] = digest(
      encodeRestore(receipts[platform]),
    );
  }
  return { candidate, legacy, review, manifestSha256, labels, receipts };
}
