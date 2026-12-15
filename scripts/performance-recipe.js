// SPDX-License-Identifier: AGPL-3.0-only
// Independently derive the authored orchestration inputs without opening them.
import { createHash } from "node:crypto";
import { resolveExecutionResources } from "../src/execution-resources.js";
import { physicalIdentity } from "../src/source-observation.js";
import { DEFAULT_JSON_TRANSFORM_LIMITS } from "../src/transform-capabilities.js";

const operations = ["check", "format", "format-preview", "normalize"];
const maximumSources =
  resolveExecutionResources().admission.maxPhysicalAndNativeSources;
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const formatsAll = (operation) =>
  operation === "format" || operation === "format-preview";

/** Reject untrusted counts before computing identities or expanding transcripts. */
export function assertPerformanceWorkload(workload) {
  if (!workload || typeof workload !== "object" || Array.isArray(workload))
    throw new TypeError("Invalid bounded benchmark workload.");
  const {
    operation,
    files,
    maximumDocuments,
    changed,
    nonJsonRecords,
    excludedFiles,
    prunedFiles,
    repetitions,
    warmups,
  } = workload;
  // The formatter's all-files selection includes the synthetic policy.
  const maximum =
    (formatsAll(operation)
      ? Math.min(
          maximumSources,
          DEFAULT_JSON_TRANSFORM_LIMITS.maximumWritePaths,
        )
      : maximumSources) - 1;
  if (
    !operations.includes(operation) ||
    maximumDocuments !== maximum ||
    ![
      files,
      changed,
      nonJsonRecords,
      excludedFiles,
      prunedFiles,
      repetitions,
    ].every(count) ||
    files > maximum ||
    changed > files ||
    nonJsonRecords > 100000 ||
    excludedFiles > 100000 ||
    prunedFiles > 100000 ||
    repetitions < 1 ||
    repetitions > 100 ||
    warmups !== 1
  )
    throw new TypeError(
      "Invalid bounded benchmark workload (0.." +
        maximum +
        " JSON documents plus one policy).",
    );
  if (operation === "normalize" && files === 0)
    throw new TypeError("Normalization benchmark requires a physical file.");
}

export function policyText({ excludedFiles, prunedFiles }) {
  const policy = {
    schemaVersion: 4,
    ...(excludedFiles || prunedFiles
      ? {
          exclude: [
            ...(excludedFiles ? ["excluded/*.json"] : []),
            ...(prunedFiles ? ["generated/**"] : []),
          ],
        }
      : {}),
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
  // Match the controller's authored policy spelling, including its final LF.
  return JSON.stringify(policy, null, 2) + "\n";
}

export function performanceDocument(index, dirty = false) {
  return dirty ? '{"value":' + index + "}" : '{\n  "value": ' + index + "\n}\n";
}

export function performanceDocumentPath(index) {
  return String(index).padStart(6, "0") + ".json";
}

function frame(path, text) {
  return physicalIdentity(
    path,
    createHash("sha256").update(text).digest("hex"),
    String(Buffer.byteLength(text)),
  );
}

/** Return the clean fixture digest and each operation's ordered physical digest. */
export function performanceRecipe(workload) {
  assertPerformanceWorkload(workload);
  const { operation, files, changed, excludedFiles, prunedFiles } = workload;
  const all = formatsAll(operation);
  const policy = policyText(workload);
  const policyIdentity = frame(".json-quality.json", policy);
  const fixture = createHash("sha256").update(policy);
  const originals = createHash("sha256").update(policyIdentity);
  const candidates = createHash("sha256");
  if (all) candidates.update(policyIdentity);
  for (let index = 0; index < files; index++) {
    const path = performanceDocumentPath(index);
    const formatted = performanceDocument(index);
    const clean = frame(path, formatted);
    const original =
      index < changed ? frame(path, performanceDocument(index, true)) : clean;
    fixture.update(path).update("\0").update(formatted);
    originals.update(original);
    if (all) candidates.update(clean);
    else if (operation === "normalize" && index === 0)
      candidates.update(original);
  }
  // These bodies exist in the fixture but are not part of its admitted JSON
  // inventory. The recipe separately records the count of synthetic text files.
  for (const [directory, count] of [
    ["excluded", excludedFiles],
    ["generated", prunedFiles],
  ])
    for (let index = 0; index < count; index++)
      fixture.update(directory + "/" + index + ".json").update("\0{");
  return {
    fixtureSha256: fixture.digest("hex"),
    originalPhysicalSha256: originals.digest("hex"),
    candidatePhysicalSha256: candidates.digest("hex"),
  };
}
