// SPDX-License-Identifier: AGPL-3.0-only
/** Exercise real one-shot family readers and journals with exclusively in-memory label operations. */
import assert from "node:assert/strict";
import { join } from "node:path";
import {
  applyNpmFamily,
  applyGithubFamily,
  observeFamilyCompletion,
} from "./promotion-family.js";
import { verifyScopedRestoration } from "./release-availability-contract.js";
import {
  verifyRecoveryRecord,
  reconcilePromotionLabels,
} from "./release-recovery.js";
import { priorTarget } from "./restore-contract.js";
import { releaseCommit } from "./release-promotion-evidence.js";
import { jsonBytes, sha256, regularBytes } from "./release-records.js";

/** A synthetic marker stands in for the not-yet-published candidate in this closed fixture.
 * Nothing from this simulation constitutes a provider identity, settlement or owner approval.
 */
export function simulateAvailability(
  release,
  legacy,
  directory,
  { readRecovery = (state) => state } = {},
) {
  assert.equal(legacy.version, priorTarget.version);
  const prior = {
    id: priorTarget.releaseId,
    tag_name: "v" + legacy.version,
    prerelease: false,
  };
  const fixture = {
    id: Number.MAX_SAFE_INTEGER,
    tag_name: "v" + release.version,
    prerelease: false,
  };
  const immutable = (identity) => ({
    ...identity,
    draft: false,
    immutable: true,
  });
  const manifestSha256 = sha256(jsonBytes(release));
  const controller = releaseCommit(release);
  const name = release.package;
  let latest = legacy.version;
  const npmTransitions = [];
  const operations = (family) => ({
    readPackageTags(pkg) {
      assert.equal(pkg, name);
      return { latest };
    },
    readGithubState() {
      return {
        latest: immutable(fixture),
        target: immutable(family.github.selected ? fixture : prior),
        affected: immutable(family.github.selected ? prior : fixture),
      };
    },
    assertCurrent() {
      assert.equal(sha256(jsonBytes(release)), manifestSha256);
    },
  });
  const make = (phase, run, from, to, restore = false) => {
    const family = {
      schemaVersion: 2,
      operation: restore ? "scoped-restore" : "promote",
      subjects: [
        {
          package: name,
          selected: true,
          prior: from.version,
          target: to.version,
          integrity: to.archive.integrity,
        },
      ],
      github: {
        selected: !restore,
        prior: fixture,
        target: fixture,
        targetPrior: fixture,
        noOpApproved: true,
        guards: [prior, fixture],
      },
    };
    return {
      family: {
        ...family,
        operationId: sha256(
          jsonBytes({ fixture: phase, manifestSha256, family }),
        ),
      },
      release,
      env: {
        PROMOTION_SERVICE: "npm",
        GITHUB_RUN_ID: run,
        GITHUB_RUN_ATTEMPT: "1",
        GITHUB_SHA: controller,
        MANIFEST_SHA: manifestSha256,
      },
      journal: join(directory, "simulated-" + phase + ".jsonl"),
    };
  };
  const move = (input, interrupted = false) =>
    applyNpmFamily(input, {
      ...operations(input.family),
      writePackageLabel(pkg, target) {
        assert.equal(pkg, name);
        latest = target;
        npmTransitions.push(target);
        if (interrupted) throw new Error("Simulated lost npm response");
      },
    });
  // The simulated owner selects exact journal bytes before reading the
  // resulting labels. No readback may issue another write or change scope.
  const settle = (input, interrupted = false) => {
    const journal = regularBytes(input.journal);
    const effect = {
      phase: "promote",
      service: "npm",
      run: input.env.GITHUB_RUN_ID,
      attempt: input.env.GITHUB_RUN_ATTEMPT,
      manifestSha256,
      operationId: input.family.operationId,
      journalSha256: sha256(journal),
    };
    const record = {
      ...effect,
      schemaVersion: 1,
      owner: "maksymshostak",
      version: release.version,
      acceptedAt: new Date().toISOString(),
      rationale: "Simulated readback of one exact npm request without replay.",
    };
    const readers = operations(input.family);
    const snapshot = {
      packages: { [name]: readers.readPackageTags(name) },
      github: readers.readGithubState(),
    };
    const { packages, github } = interrupted
      ? readRecovery(snapshot)
      : snapshot;
    const records = verifyRecoveryRecord(
      record,
      release,
      manifestSha256,
      regularBytes(input.journal),
    );
    assert.equal(records.length, 2);
    const [intent, outcome] = records;
    assert.equal(intent.controller, controller);
    assert.deepEqual(intent.guard.family, input.family);
    assert.equal(outcome.state, interrupted ? "outcome-unknown" : "completed");
    const observed = reconcilePromotionLabels(
      record,
      records,
      packages,
      github.latest,
      github.target,
    );
    assert.equal(observed.state, "family-effects-settled");
    for (const value of [github.target, github.affected]) {
      assert.equal(
        value.immutable,
        true,
        "Expected an immutable guarded release",
      );
      assert.equal(value.draft, false);
    }
    const completion = observeFamilyCompletion(
      input.family,
      {
        readPackageTags: (pkg) => packages[pkg],
        readGithubState: () => github,
      },
      { npmOnly: true },
    );
    assert.equal(completion.state, "completed");
    return { effect, record, observed, journal, outcome };
  };
  const first = make("original", "1", legacy, release);
  assert.equal(move(first).state, "completed");
  const original = settle(first);
  const undo = make("restore", "2", release, legacy, true);
  verifyScopedRestoration(
    {
      originalEffect: original.effect,
      family: undo.family,
      acceptedAt: new Date().toISOString(),
    },
    release,
    original,
    original.journal,
  );
  assert.throws(() => move(undo, true), /Simulated lost npm response/u);
  const reconciled = settle(undo, true);
  const back = make("return", "3", legacy, release);
  assert.equal(move(back).state, "completed");
  let githubWrites = 0;
  const returned = applyGithubFamily(
    {
      ...back,
      env: { ...back.env, PROMOTION_SERVICE: "github" },
      journal: join(directory, "simulated-classification.jsonl"),
      continuation: { operationId: back.family.operationId },
    },
    {
      ...operations(back.family),
      writeGithubLatest() {
        githubWrites++;
        throw new Error("Excluded classification changed");
      },
    },
  );
  assert.equal(returned.state, "completed");
  assert.deepEqual(npmTransitions, [
    release.version,
    legacy.version,
    release.version,
  ]);
  return {
    kind: "simulated",
    npmTransitions,
    interrupted: reconciled.outcome.state,
    reconciled: reconciled.observed.state,
    githubWrites,
    returnState: returned.state,
  };
}
