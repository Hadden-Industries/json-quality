// SPDX-License-Identifier: AGPL-3.0-only
// Check the known fixture before reducing SDK observations into timing phases.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };
import { resolveExecutionResources } from "../src/execution-resources.js";
import { assertRegularSource } from "../src/paths.js";
import {
  policyInputsDigest,
  policyResolverFingerprint,
} from "../src/policy-inputs.js";

const policyPath = ".json-quality.json";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const cleanDiagnostics = hash("");
const presentationFinding = {
  type: "finding",
  severity: "error",
  value: null,
  phase: "presentation",
  messageId: "format-contract",
  line: "1",
  column: "1",
  endLine: "1",
  endColumn: "1",
  arguments: {},
  ruleId: null,
};
// SourceOutcome hashes the native finding before the zero value ID is projected.
const dirtyDiagnostics = hash(
  JSON.stringify({ ...presentationFinding, value: "0" }) + "\n",
);

function assertFields(event, expected, context) {
  for (const [field, value] of Object.entries(expected))
    assert.deepEqual(event[field], value, context + " " + field);
}

function fixturePolicy(root) {
  const bytes = readFileSync(assertRegularSource(root, policyPath));
  const policy = JSON.parse(bytes.toString("utf8"));
  const exclusions = ["excluded/*.json", "generated/**"].filter((pattern) =>
    policy.exclude?.includes(pattern),
  );
  assert.deepEqual(
    policy,
    {
      schemaVersion: 4,
      ...(exclusions.length ? { exclude: exclusions } : {}),
      defaults: {
        formatContract: "prettier-json",
        normalization: "NFC",
        allowSourceRewrites: true,
      },
      exceptions: [
        {
          paths: [".git/**"],
          excludeUntrackedSources: true,
          owner: "Git",
          reason: "Metadata",
        },
      ],
    },
    "Unexpected benchmark fixture policy",
  );
  const provenance = {
    configurationOrigin: { kind: "repository-file", path: policyPath },
    configurationByteLength: String(bytes.length),
    configurationBytesSha256: hash(bytes),
    defaultPolicySha256: hash(
      readFileSync(
        new URL("../assets/default-json-quality-policy.json", import.meta.url),
      ),
    ),
    policyResolverInputsSha256: policyResolverFingerprint(),
  };
  return {
    exclusions,
    provenance: {
      ...provenance,
      policyInputsSha256: policyInputsDigest(cohort.cohortVersion, provenance),
    },
  };
}

/** Match the two authored spellings without reopening measured target bodies. */
function fixtureDocument(path, byteLength, sha256, provenance) {
  if (path === policyPath) {
    assert.equal(
      byteLength,
      provenance.configurationByteLength,
      "Performance policy length",
    );
    assert.equal(
      sha256,
      provenance.configurationBytesSha256,
      "Performance policy bytes",
    );
    return false;
  }
  assert.match(
    path,
    /^[0-9]{6}\.json$/u,
    "Unexpected benchmark fixture source",
  );
  const index = Number(path.slice(0, 6));
  const compact = '{"value":' + index + "}";
  const dirty = byteLength === String(compact.length);
  const authored = dirty ? compact : '{\n  "value": ' + index + "\n}\n";
  assert.equal(
    byteLength,
    String(authored.length),
    "Performance fixture source length",
  );
  assert.equal(sha256, hash(authored), "Performance fixture source bytes");
  return dirty;
}

/** Check fixture-specific facts beside the full command evidence reader. */
export function performanceSdkFixture(root, identity, operation = "check") {
  assert.ok(["check", "format", "normalize"].includes(operation));
  assert.match(identity.coreSourceInputsSha256, /^[a-f0-9]{64}$/u);
  const { exclusions, provenance } = fixturePolicy(root);
  const opening = {
    ...provenance,
    resources: resolveExecutionResources().wire,
    coreSourceInputsSha256: identity.coreSourceInputsSha256,
  };
  let active;
  return (event, stage) => {
    switch (event.type) {
      case "execution":
        assert.equal(stage, "census");
        assertFields(event, opening, "Performance SDK opening");
        break;
      case "source-excluded":
        assert.equal(stage, "census");
        assert.ok(exclusions.includes("excluded/*.json"));
        assert.match(event.path, /^excluded\/(?:0|[1-9][0-9]*)\.json$/u);
        assertFields(
          event,
          {
            pattern: "excluded/*.json",
            matchedPath: event.path,
            tracked: true,
          },
          "Performance fixture file exclusion",
        );
        break;
      case "directory-excluded":
        assert.equal(stage, "census");
        assert.ok(exclusions.includes("generated/**"));
        assertFields(
          event,
          {
            path: "generated",
            pattern: "generated/**",
            matchedPath: "generated/",
          },
          "Performance fixture directory exclusion",
        );
        break;
      case "source": {
        assert.equal(active, undefined, "Unclosed benchmark fixture source");
        const { path, byteLength, sha256 } = event;
        const dirty = fixtureDocument(path, byteLength, sha256, provenance);
        if (stage === "rewrite") {
          assert.ok(operation !== "check" && event.scope === "candidate");
          assert.equal(event.candidateKind, "physical");
          const originalDirty = fixtureDocument(
            path,
            event.sourceByteLength,
            event.sourceSha256,
            provenance,
          );
          if (operation === "format") {
            assert.equal(
              dirty,
              false,
              "Performance format candidate remains compact",
            );
            assert.equal(
              event.changed,
              originalDirty,
              "Performance format candidate change",
            );
          } else {
            assert.equal(path, "000000.json");
            assert.equal(
              sha256,
              event.sourceSha256,
              "Performance NFC candidate bytes",
            );
            assert.equal(
              event.changed,
              false,
              "Performance NFC candidate change",
            );
          }
        } else {
          assert.equal(stage, "census");
          assert.equal(event.inputKind, "physical");
          assert.equal(event.scope ?? "source", "source");
        }
        active = { path, stage, dirty, seen: false };
        break;
      }
      case "finding":
        assert.ok(
          active?.dirty &&
            !active.seen &&
            active.path === event.path &&
            active.stage === stage,
          "Unexpected benchmark fixture finding",
        );
        assertFields(
          event,
          { ...presentationFinding, record: undefined },
          "Performance fixture finding",
        );
        active.seen = true;
        break;
      case "terminal": {
        assert.ok(
          active && active.path === event.path && active.stage === stage,
          "Unexpected benchmark fixture source terminal",
        );
        const { dirty, seen } = active;
        assert.equal(seen, dirty, "Missing benchmark fixture finding");
        assertFields(
          event,
          {
            parserComplete: true,
            rulesComplete: true,
            semanticRulesApplicable: true,
            presentationSelected: true,
            presentationChecked: true,
            diagnosticsComplete: true,
            domainAdmission: "unassessed",
            qualityPassed: !dirty,
            expectedMatched: null,
            contractSatisfied: !dirty,
            formatEligible: !dirty,
            normalizeEligible: true,
            findingCount: dirty ? "1" : "0",
            diagnosticSha256: dirty ? dirtyDiagnostics : cleanDiagnostics,
            recordCount: undefined,
            linkage: undefined,
          },
          "Performance fixture assessment",
        );
        active = undefined;
        break;
      }
      case "value":
      case "nfc-key-collision-risk":
      case "normalization-preview-change":
        assert.fail("Unexpected benchmark fixture event: " + event.type);
        break;
    }
  };
}
