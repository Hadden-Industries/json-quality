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

function fixturePolicy(root, { excludedFiles, prunedFiles }) {
  const bytes = readFileSync(assertRegularSource(root, policyPath));
  const exclusions = [
    ...(excludedFiles ? ["excluded/*.json"] : []),
    ...(prunedFiles ? ["generated/**"] : []),
  ];
  const policy = {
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
  };
  // json-identity-contract: bytes; owner: Benchmark fixture; reason: Compare the exact policy spelling written by the controller.
  const expected = JSON.stringify(policy, null, 2) + "\n";
  assert.equal(
    bytes.toString("utf8"),
    expected,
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
    bytes,
    provenance: {
      ...provenance,
      policyInputsSha256: policyInputsDigest(cohort.cohortVersion, provenance),
    },
  };
}

function formatted(index) {
  return '{\n  "value": ' + index + "\n}\n";
}

/** Check fixture-specific facts beside the full command evidence reader. */
export function performanceSdkFixture(root, identity, operation, workload) {
  const { files, changed, excludedFiles, prunedFiles, fixtureSha256 } =
    workload;
  assert.ok(
    ["check", "format", "format-preview", "normalize"].includes(
      workload.operation,
    ),
  );
  const preview = workload.operation === "format-preview";
  assert.equal(operation, preview ? "format" : workload.operation);
  assert.ok(
    [files, changed, excludedFiles, prunedFiles].every(
      (count) => Number.isSafeInteger(count) && count >= 0,
    ) &&
      changed <= files &&
      excludedFiles <= 100000 &&
      prunedFiles <= 100000 &&
      (operation !== "normalize" || files > 0),
    "Invalid benchmark fixture counts",
  );
  assert.match(fixtureSha256, /^[a-f0-9]{64}$/u);
  assert.match(identity.coreSourceInputsSha256, /^[a-f0-9]{64}$/u);
  const { bytes, provenance } = fixturePolicy(root, workload);
  const corpus = createHash("sha256").update(bytes);
  const opening = {
    ...provenance,
    resources: resolveExecutionResources().wire,
    coreSourceInputsSha256: identity.coreSourceInputsSha256,
  };
  const implementation = {
    coreSourceInputsSha256: identity.coreSourceInputsSha256,
    icuVersion: identity.components.icu,
    unicodeVersion: identity.components.unicode,
  };
  assert.ok(implementation.icuVersion && implementation.unicodeVersion);
  const normalize = operation === "normalize";
  const rewriteEnd = normalize ? 1 : files;
  const expectedSelected = String(normalize ? 1 : files + 1);
  const expectedChanges = normalize ? 0 : changed;
  let originalIndex = -1,
    candidateIndex = normalize ? 0 : -1,
    previewIndex = -1,
    writes = 0,
    omitted = 0,
    pruned = 0,
    active;

  // The native inventories are ordered by path. Advance cursors instead of
  // retaining a map of all original and candidate members.
  function fixtureDocument(index, candidate = false) {
    assert.ok(index < files, "Unexpected benchmark fixture source");
    if (index === -1)
      return {
        path: policyPath,
        byteLength: provenance.configurationByteLength,
        sha256: provenance.configurationBytesSha256,
        dirty: false,
      };
    const path = String(index).padStart(6, "0") + ".json";
    const dirty = index < changed && (!candidate || normalize);
    const authored = dirty ? '{"value":' + index + "}" : formatted(index);
    return {
      path,
      byteLength: String(authored.length),
      sha256: hash(authored),
      dirty,
    };
  }

  return (event, stage) => {
    switch (event.type) {
      case "execution":
        assert.equal(stage, "census");
        assertFields(event, opening, "Performance SDK opening");
        break;
      case "source-excluded":
        assert.equal(stage, "census");
        {
          const entry = /^excluded\/(0|[1-9][0-9]*)\.json$/u.exec(event.path);
          assert.ok(
            entry &&
              Number(entry[1]) < excludedFiles &&
              ++omitted <= excludedFiles,
            "Unexpected benchmark fixture file exclusion",
          );
        }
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
        assert.ok(
          prunedFiles > 0 && ++pruned === 1,
          "Unexpected benchmark fixture directory exclusion",
        );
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
      case "execution-terminal":
        assert.equal(stage, "census");
        assert.equal(active, undefined);
        assert.equal(
          originalIndex,
          files,
          "Incomplete benchmark fixture census",
        );
        assert.equal(
          omitted,
          excludedFiles,
          "Incomplete benchmark fixture file exclusions",
        );
        assert.equal(
          pruned,
          Number(prunedFiles > 0),
          "Incomplete benchmark fixture directory exclusions",
        );
        for (const [directory, count] of [
          ["excluded", excludedFiles],
          ["generated", prunedFiles],
        ])
          for (let index = 0; index < count; index++)
            corpus.update(directory + "/" + index + ".json").update("\0{");
        assert.equal(
          corpus.digest("hex"),
          fixtureSha256,
          "Performance fixture recipe digest",
        );
        break;
      case "source": {
        assert.equal(active, undefined, "Unclosed benchmark fixture source");
        const rewrite = stage === "rewrite";
        const index = rewrite ? candidateIndex++ : originalIndex++;
        const { dirty, ...expected } = fixtureDocument(index, rewrite);
        assertFields(event, expected, "Performance fixture source");
        if (rewrite) {
          assert.ok(operation !== "check" && event.scope === "candidate");
          assert.ok(
            index < rewriteEnd,
            "Unexpected benchmark fixture candidate",
          );
          assert.equal(event.candidateKind, "physical");
          const original = fixtureDocument(index);
          assertFields(
            event,
            {
              sourceByteLength: original.byteLength,
              sourceSha256: original.sha256,
              changed: !normalize && original.dirty,
            },
            "Performance fixture candidate",
          );
        } else {
          assert.equal(stage, "census");
          assert.equal(event.inputKind, "physical");
          assert.equal(event.scope ?? "source", "source");
          if (index >= 0)
            corpus.update(expected.path).update("\0").update(formatted(index));
        }
        active = { path: expected.path, stage, dirty, seen: false };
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
      case "write-preflight":
        assert.equal(stage, "rewrite");
        assert.equal(active, undefined);
        assert.equal(
          candidateIndex,
          rewriteEnd,
          "Incomplete benchmark fixture candidates",
        );
        assertFields(
          event,
          {
            selectedPathCount: expectedSelected,
            changedPathCount: String(expectedChanges),
          },
          "Performance fixture preflight",
        );
        break;
      case "format-preview-change": {
        assert.equal(stage, "rewrite");
        assert.ok(preview);
        assertFields(event, implementation, "Performance SDK component");
        const index = previewIndex++;
        const original = fixtureDocument(index);
        const candidate = fixtureDocument(index, true);
        assertFields(
          event,
          {
            path: original.path,
            changed: original.dirty,
            sourceSha256: original.sha256,
            sourceByteLength: original.byteLength,
            candidateSha256: candidate.sha256,
            candidateByteLength: candidate.byteLength,
          },
          "Performance fixture preview",
        );
        break;
      }
      case "format-preview-terminal":
        assert.equal(stage, "rewrite");
        assert.ok(preview);
        assertFields(event, implementation, "Performance SDK component");
        assert.equal(
          previewIndex,
          files,
          "Incomplete benchmark fixture preview",
        );
        break;
      case "written": {
        assert.equal(stage, "rewrite");
        assert.ok(
          !preview && writes < expectedChanges,
          "Unexpected benchmark fixture write",
        );
        const { path, sha256, byteLength } = fixtureDocument(writes++, true);
        assertFields(
          event,
          { path, sha256, byteLength },
          "Performance fixture write",
        );
        break;
      }
      case "write-terminal":
        assert.equal(stage, "rewrite");
        assert.ok(!preview);
        assert.equal(
          writes,
          expectedChanges,
          "Incomplete benchmark fixture writes",
        );
        break;
      case "value":
      case "nfc-key-collision-risk":
      case "normalization-preview-change":
        assert.fail("Unexpected benchmark fixture event: " + event.type);
        break;
    }
  };
}
