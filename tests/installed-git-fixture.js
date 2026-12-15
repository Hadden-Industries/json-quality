// SPDX-License-Identifier: AGPL-3.0-only
// Synthetic lane evidence only. No commit, install or qualification is run here.
import { createHash } from "node:crypto";
import { encodeNativeControl } from "../src/native-control.js";
import { resolveExecutionResources } from "../src/execution-resources.js";
import {
  policyInputsDigest,
  policyResolverFingerprint,
} from "../src/policy-inputs.js";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const resources = resolveExecutionResources({}, {}).wire;
const policy = ".json-quality.json";
const member = "consumer-qualification-value.json";
const blobId = "8a3f6a34aa98d6812c1ff5b7570dbf60cd2c23bb";
const config =
  "9392aa18b4d7ed0adec72718ca33d4b8c62176c778c11a4290eddbe874c1fbf0";

function sourceEvents(index, path, sha256, byteLength, pass) {
  const source = {
    kind: "source",
    sha256,
    byteLength,
    referenceId: "ae607e72-67c4-48f9-bfc1-38aeebe04016:source:" + index,
  };
  const observation = {
    path,
    source,
    scope: "source",
    linkedExpectationsComplete: false,
  };
  return [
    { type: "source", path, source, sha256, byteLength },
    ...(pass
      ? []
      : [
          {
            ...observation,
            type: "finding",
            severity: "error",
            value: null,
            phase: "syntax",
            messageId: "syntax",
            line: "1",
            column: "2",
            endLine: "1",
            endColumn: "2",
            arguments: {},
            ruleId: null,
          },
        ]),
    {
      ...observation,
      type: "terminal",
      parserComplete: pass,
      rulesComplete: true,
      findingCount: pass ? "0" : "1",
      presentationChecked: pass,
      diagnosticsComplete: true,
      domainAdmission: "unassessed",
      qualityPassed: pass,
      semanticRulesApplicable: pass,
      presentationSelected: true,
      formatEligible: pass,
      normalizeEligible: pass,
      expectedMatched: null,
      contractSatisfied: pass,
      sourceSha256: sha256,
      diagnosticSha256: pass
        ? hash("")
        : "2b1a4c8835c2aff6718c9a95ce9e9617c1bdd0bce1c6738f3c9454ac2eea13be",
      managedPeakBytes: "8915696",
      spillTransitionCount: "0",
      scratchPeakBytes: "0",
    },
  ];
}

export function installedGitFixture(
  consumer,
  layout,
  entrySha256 = "6".repeat(64),
  resolver = policyResolverFingerprint(),
  objectSource = undefined,
) {
  const {
    sourceCommit,
    archiveSha256,
    installSource,
    node,
    npm,
    platform,
    nativeComponent,
  } = consumer;
  const { eventSchemaVersion, cohortVersion, defaultPolicySha256 } =
    consumer.minimalCli;
  const { coreSourceInputsSha256 } = consumer.standaloneCli;
  function run(phase) {
    const runId = hash(
      encodeNativeControl([
        "installed-qualification-v1",
        sourceCommit,
        archiveSha256,
        installSource,
        layout,
        platform,
        node,
        npm,
        phase,
      ]),
    );
    const seed = [
      objectSource?.layout ?? layout,
      objectSource?.node ?? node,
      platform,
      sourceCommit,
      phase,
    ].join("/");
    const oid = (role) => hash(seed + "/" + role).slice(0, 40);
    const trusted = oid("trusted");
    const parts = {
      configurationOrigin: {
        kind: "git-blob",
        path: policy,
        commitId: trusted,
        blobId,
      },
      defaultPolicySha256,
      policyResolverInputsSha256: resolver,
      configurationByteLength: "356",
      configurationBytesSha256: config,
    };
    const policyInputsSha256 = policyInputsDigest(cohortVersion, parts);
    const observations = [0, 1].map((exitCode) => {
      const candidate = oid(String(exitCode));
      const requestId =
        "packed-qualification-" +
        hash(encodeNativeControl([runId, exitCode, trusted, candidate]));
      const qualification = {
        trustedCommitId: trusted,
        candidateCommitId: candidate,
        trustedPolicyBlobId: blobId,
        scope: "immutable-git-json",
      };
      const scope = {
        operation: "qualify-git",
        operationScope: {
          kind: "immutable-git-json",
          policy: "trusted-git",
          completeRepositoryCheck: false,
        },
        qualification,
      };
      const pass = exitCode === 0,
        input = pass ? '{\n  "value": 1.00\n}\n' : "{";
      const events = [
        {
          type: "execution",
          ...scope,
          resources,
          ...parts,
          policyInputsSha256,
          coreSourceInputsSha256,
        },
        ...sourceEvents(1, policy, config, "356", true),
        ...sourceEvents(
          2,
          member,
          hash(input),
          String(Buffer.byteLength(input)),
          pass,
        ),
        {
          type: "execution-terminal",
          ...scope,
          inventoryComplete: true,
          linkedExpectationsComplete: true,
          sourceObservationsComplete: true,
          diagnosticsComplete: true,
          domainComplete: false,
          inventoryMemberCount: "2",
          excludedSourceCount: "0",
          prunedDirectoryCount: "0",
          qualityPassed: pass,
          contractSatisfied: pass,
        },
      ];
      return {
        argv: [
          "--trusted-root",
          "<fixture>",
          "--candidate-root",
          "<fixture>",
          "--trusted-commit-id",
          trusted,
          "--candidate-commit-id",
          candidate,
          "--request-id",
          requestId,
        ],
        exitCode,
        stdout: events
          .map(
            (event) =>
              JSON.stringify({
                ...event,
                schemaVersion: eventSchemaVersion,
                requestId,
              }) + "\n",
          )
          .join(""),
      };
    });
    const downgrades = ["selected", "raw"].map((key) => ({
      requestId: "packed-downgrade-" + key + "-" + runId,
      type: "failure",
      operation: "check",
      code: "trusted-scope-required",
      operationScope: {
        kind: key === "raw" ? "stdin" : "selected-files",
        policy: key === "raw" ? "explicit-contract" : "repository",
        completeRepositoryCheck: false,
      },
    }));
    return { phase, downgrades, observations };
  }
  return {
    schemaVersion: 1,
    layout,
    sourceCommit,
    archiveSha256,
    installSource,
    node,
    npm,
    platform,
    nativeComponent: { ...nativeComponent },
    cohortVersion,
    eventSchemaVersion,
    coreSourceInputsSha256,
    entrySha256,
    runs: [run("initial"), run("offline")],
  };
}
