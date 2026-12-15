// SPDX-License-Identifier: AGPL-3.0-only
// Replay the two small immutable Git fixtures at CI and release admission.
// These are the independently expected policy and source bytes, not a local
// checkout of either of the objects named in the observation.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyInstalledGitResult } from "./consumer-cli-probe.js";
import { gitRequestId, installedRunId } from "./installed-git-identity.js";

const policyBytes = Buffer.from(`{
  "schemaVersion": 4,
  "defaults": {
    "formatContract": "prettier-json",
    "allowSourceRewrites": true,
    "normalization": "NFC"
  },
  "exceptions": [
    {
      "paths": [
        ".git/**"
      ],
      "excludeUntrackedSources": true,
      "owner": "Git",
      "reason": "External Git metadata; tracked JSON remains checked."
    }
  ]
}
`);
const policyBlob = createHash("sha1")
  .update("blob " + policyBytes.length + "\0")
  .update(policyBytes)
  .digest("hex");
const inputs = [Buffer.from('{\n  "value": 1.00\n}\n'), Buffer.from("{")];
const root = "<fixture>";

function verifyDowngrades(records, runId) {
  assert.deepEqual(
    records,
    ["selected", "raw"].map((kind) => ({
      requestId: "packed-downgrade-" + kind + "-" + runId,
      type: "failure",
      operation: "check",
      code: "trusted-scope-required",
      operationScope: {
        kind: kind === "raw" ? "stdin" : "selected-files",
        policy: kind === "raw" ? "explicit-contract" : "repository",
        completeRepositoryCheck: false,
      },
    })),
    "Installed downgrade controls changed or missing",
  );
}

export function validateInstalledGit(
  proof,
  identity,
  versions,
  subjects = new Set(),
) {
  assert.ok(proof, "Missing installed Git qualification proof");
  assert.equal(proof.schemaVersion, 1);
  assert.equal(
    proof.cohortVersion,
    versions.cohortVersion,
    "Installed Git reported cohort differs from frozen package",
  );
  assert.equal(proof.eventSchemaVersion, versions.eventSchemaVersion);
  for (const key of [
    "layout",
    "sourceCommit",
    "archiveSha256",
    "installSource",
    "node",
    "npm",
    "platform",
  ])
    assert.equal(
      proof[key],
      identity[key],
      "Installed Git qualification differs at " + key,
    );
  assert.deepEqual(
    proof.nativeComponent,
    identity.nativeComponent,
    "Installed Git native component mismatch",
  );
  assert.match(identity.gitQualificationEntrySha256, /^[a-f0-9]{64}$/u);
  assert.equal(
    proof.entrySha256,
    identity.gitQualificationEntrySha256,
    "Installed Git entry differs from frozen package",
  );
  assert.equal(
    proof.coreSourceInputsSha256,
    identity.coreSourceInputsSha256,
    "Installed Git native source mismatch",
  );
  assert.equal(
    proof.runs?.length,
    2,
    "Missing installed or offline Git qualification",
  );
  for (const [index, run] of proof.runs.entries()) {
    assert.equal(run.phase, ["initial", "offline"][index]);
    verifyDowngrades(run.downgrades, installedRunId(identity, run.phase));
    assert.equal(
      run.observations?.length,
      inputs.length,
      "Missing installed Git outcome",
    );
    const trusted = run.observations[0].argv[5];
    assert.match(trusted, /^[a-f0-9]{40}$/u);
    assert.ok(!subjects.has(trusted), "Repeated installed Git fixture");
    subjects.add(trusted);
    for (const [
      expected,
      { argv, exitCode, stdout },
    ] of run.observations.entries()) {
      const candidate = argv[7];
      assert.match(candidate, /^[a-f0-9]{40}$/u);
      assert.ok(!subjects.has(candidate), "Reused installed Git candidate");
      subjects.add(candidate);
      const requestId = gitRequestId(
        identity,
        run.phase,
        expected,
        trusted,
        candidate,
      );
      assert.deepEqual(argv, [
        "--trusted-root",
        root,
        "--candidate-root",
        root,
        "--trusted-commit-id",
        trusted,
        "--candidate-commit-id",
        candidate,
        "--request-id",
        requestId,
      ]);
      assert.equal(exitCode, expected);
      assert.equal(typeof stdout, "string");
      const qualification = {
        trustedCommitId: trusted,
        candidateCommitId: candidate,
        trustedPolicyBlobId: policyBlob,
        scope: "immutable-git-json",
      };
      verifyInstalledGitResult(
        { stdout, stderr: "", status: exitCode, signal: null },
        {
          root,
          qualification,
          policyBytes,
          input: inputs[expected],
          requestId,
          expected,
          versions,
          coreSourceInputsSha256: identity.coreSourceInputsSha256,
          defaultPolicySha256: identity.defaultPolicySha256,
        },
      );
    }
  }
}
