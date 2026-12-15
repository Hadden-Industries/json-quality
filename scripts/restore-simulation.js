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
import { jsonBytes, sha256, regularBytes } from "./release-records.js";

/** A synthetic marker stands in for the not-yet-published candidate in this closed fixture.
 * Nothing from this simulation constitutes a provider identity, settlement or owner approval.
 */
export function simulateAvailability(release, legacy, directory) {
  const fixture = {
    id: Number.MAX_SAFE_INTEGER,
    tag_name: "v" + release.version,
    prerelease: false,
  };
  const github = { ...fixture, draft: false, immutable: true };
  const name = release.package;
  let latest = legacy.version;
  const npmTransitions = [];
  const operations = {
    readPackageTags(pkg) {
      assert.equal(pkg, name);
      return { latest };
    },
    readGithubState() {
      return { latest: github, target: github };
    },
    assertCurrent() {
      assert.deepEqual(github, { ...fixture, draft: false, immutable: true });
    },
  };
  const make = (phase, from, to, restore = false) => {
    const family = {
      schemaVersion: 2,
      operation: restore ? "scoped-restore" : "promote",
      operationId: sha256(
        jsonBytes({ fixture: phase, from: from.version, to: to.version }),
      ),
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
      },
    };
    return {
      family,
      release,
      env: { PROMOTION_SERVICE: "npm" },
      journal: join(directory, "simulated-" + phase + ".jsonl"),
    };
  };
  const move = (input, interrupted = false) =>
    applyNpmFamily(input, {
      ...operations,
      writePackageLabel(pkg, target) {
        assert.equal(pkg, name);
        latest = target;
        npmTransitions.push(target);
        if (interrupted) throw new Error("Simulated lost npm response");
      },
    });
  const first = make("original", legacy, release);
  assert.equal(move(first).state, "completed");
  const original = regularBytes(first.journal);
  const originalEffect = {
    phase: "promote",
    service: "npm",
    operationId: first.family.operationId,
    journalSha256: sha256(original),
  };
  const undo = make("restore", release, legacy, true);
  verifyScopedRestoration(
    { originalEffect, family: undo.family, acceptedAt: "2000-01-01T00:01:00Z" },
    release,
    {
      record: { ...originalEffect, acceptedAt: "2000-01-01T00:00:00Z" },
      observed: { state: "family-effects-settled" },
    },
    original,
  );
  assert.throws(() => move(undo, true), /Simulated lost npm response/u);
  const journal = regularBytes(undo.journal)
    .toString("utf8")
    .trim()
    .split("\n")
    .map(JSON.parse);
  assert.equal(journal.length, 2);
  assert.equal(journal[1].state, "outcome-unknown");
  const reconciled = observeFamilyCompletion(undo.family, operations, {
    npmOnly: true,
  });
  assert.equal(reconciled.state, "completed");
  const back = make("return", legacy, release);
  assert.equal(move(back).state, "completed");
  let githubWrites = 0;
  const returned = applyGithubFamily(
    {
      ...back,
      env: { PROMOTION_SERVICE: "github" },
      journal: join(directory, "simulated-classification.jsonl"),
      continuation: { operationId: back.family.operationId },
    },
    {
      ...operations,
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
    interrupted: journal[1].state,
    reconciled: reconciled.state,
    githubWrites,
    returnState: returned.state,
  };
}
