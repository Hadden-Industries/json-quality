// SPDX-License-Identifier: AGPL-3.0-only
// Public serialized event admission does not mint reference capabilities.
import {
  createPathDecision,
  exclusionReservation,
} from "./repository-selection.js";
import { JSON_SUFFIX } from "./json-paths.js";
import validators from "./generated/events.cjs";
import schema from "../schemas/event.schema.json" with { type: "json" };

const validate =
  /** @type {((value: unknown) => value is import("./api-types.js").JsonQualityEvent) & {errors?: unknown}} */ (
    /** @type {unknown} */ (validators.validateEvent)
  );

const rewriteQualityRefusals = new Set(schema.$defs.rewriteQualityRefusal.enum);

/** Only these typed preflight refusals represent completed quality decisions. */
export function isRewriteQualityRefusal(/** @type {string} */ code) {
  return rewriteQualityRefusals.has(code);
}

/** @param {unknown} event
 * @returns {event is import("./api-types.js").JsonQualityEvent}
 */
export function validateJsonQualityEvent(event) {
  if (!validate(event)) return false;
  for (const name of [event.path, event.uncertainPath, event.pointer])
    if (typeof name === "string" && !name.isWellFormed()) return false;
  if (
    event.operationScope?.completeRepositoryCheck &&
    !["execution", "execution-terminal"].includes(event.type)
  )
    return false;
  if (event.type === "source-excluded" || event.type === "directory-excluded") {
    try {
      if (event.type === "source-excluded" && !JSON_SUFFIX.test(event.path))
        return false;
      const patterns = [event.pattern];
      exclusionReservation(patterns);
      return (
        createPathDecision(patterns)(
          event.path,
          event.type === "directory-excluded",
        )?.matchedPath === event.matchedPath
      );
    } catch {
      return false;
    }
  }
  if (
    event.type === "execution-terminal" &&
    (event.qualification ||
      event.operationScope?.kind === "immutable-git-json") &&
    event.prunedDirectoryCount !== "0"
  )
    return false;
  if (event.type === "selection" || event.type === "selection-terminal") {
    if (
      event.operationScope?.kind !==
      (event.inputKind === "physical" ? "selected-files" : "stdin")
    )
      return false;
    if (
      event.type === "selection-terminal" &&
      event.selectedSourceCount !== event.completedSourceCount
    )
      return false;
    if (
      event.type === "selection-terminal" &&
      (event.contractSatisfied || event.qualityPassed) &&
      !event.diagnosticsComplete
    )
      return false;
  }
  const scoped = event.operationScope;
  if (event.type === "execution-terminal" && event.inventoryMemberCount === "0")
    return false;
  if (event.type === "terminal") {
    if (
      event.semanticRulesApplicable !== event.parserComplete ||
      (!event.parserComplete &&
        (event.qualityPassed ||
          event.formatEligible ||
          event.normalizeEligible))
    )
      return false;
    if (
      event.expectedMatched === null &&
      (event.contractSatisfied !== event.qualityPassed ||
        event.qualityPassed !==
          (event.parserComplete && event.findingCount === "0"))
    )
      return false;
    if (event.expectedMatched === false && event.contractSatisfied)
      return false;
  }
  if (
    event.type === "failure" &&
    ((event.writtenPathCount !== undefined && event.writtenPathCount !== "0") ||
      event.uncertainPath != null) &&
    !["replacement", "cleanup", "delivery"].includes(event.stage ?? "")
  )
    return false;
  if (
    event.type === "terminal" &&
    !event.rulesComplete &&
    (event.qualityPassed ||
      event.contractSatisfied ||
      event.formatEligible ||
      event.normalizeEligible)
  )
    return false;
  if (event.type === "source") {
    if (!event.source) return false;
    const candidate = event.scope === "candidate";
    if (event.inputKind !== undefined && (candidate || scoped || !event.path))
      return false;
    if (candidate !== (event.candidateKind !== undefined)) return false;
    if (event.candidateKind === "physical") {
      if (
        !event.path ||
        !event.source.sha256 ||
        !event.source.byteLength ||
        !event.sourceSha256 ||
        !event.sourceByteLength ||
        event.changed !==
          (event.source.sha256 !== event.sourceSha256 ||
            event.source.byteLength !== event.sourceByteLength)
      )
        return false;
    } else if (
      event.sourceSha256 !== undefined ||
      event.normalizationChangesSha256 !== undefined ||
      event.sourceByteLength !== undefined ||
      event.changed !== undefined
    )
      return false;
    if (
      (event.sha256 !== undefined && event.source.sha256 !== event.sha256) ||
      (event.byteLength !== undefined &&
        event.source.byteLength !== event.byteLength)
    )
      return false;
  }
  if (event.type === "source" || event.type === "terminal") {
    // Source SDK events have no CLI scope. A scoped source is necessarily
    // a stdin check, even when a virtual name supplied its policy.
    return scoped
      ? scoped.kind === "stdin" && event.operation === "check"
      : event.operation === undefined;
  }
  if (event.type === "failure") {
    const repair =
      event.operation === "format" || event.operation === "normalize";
    const physical = repair && scoped?.kind !== "stdin";
    if (
      Boolean(scoped) !== Boolean(event.operation) ||
      (event.operation && !event.stage) ||
      (event.operation === "qualify-git") !==
        (scoped?.kind === "immutable-git-json") ||
      physical !== (event.selectionBasis !== undefined) ||
      (event.selectionBasis === "all" && scoped?.kind !== "repository") ||
      (event.writtenPathCount !== undefined) !==
        (event.uncertainPath !== undefined) ||
      (!physical && event.writtenPathCount !== undefined)
    )
      return false;
  }
  const transform =
    event.operation === "format" || event.operation === "normalize";
  if (event.type === "execution" || event.type === "execution-terminal") {
    if (event.qualification) {
      if (
        scoped?.kind !== "immutable-git-json" ||
        event.operation !== "qualify-git"
      )
        return false;
    } else if (
      scoped?.kind !== "repository" ||
      scoped.completeRepositoryCheck !== (event.operation === "check") ||
      event.operation === "qualify-git"
    )
      return false;
  }
  if (
    event.type === "write-preflight" &&
    ((event.selectionBasis === "all") !==
      (event.checkedPhysicalSha256 !== undefined) ||
      (event.selectionBasis === "all") !==
        (event.selectedPhysicalSha256 !== undefined))
  )
    return false;
  if (event.type === "selection" && transform && event.inputKind !== "physical")
    return false;
  if (
    event.type === "write-preflight" ||
    event.type === "write-failure" ||
    event.type === "write-terminal" ||
    event.type === "format-preview-terminal" ||
    event.type === "normalization-preview-terminal"
  ) {
    if (
      !transform ||
      !["selected-files", "repository"].includes(scoped?.kind ?? "") ||
      scoped?.completeRepositoryCheck
    )
      return false;
    if (
      event.selectedPathCount !== undefined &&
      event.changedPathCount !== undefined &&
      (BigInt(event.changedPathCount) > BigInt(event.selectedPathCount) ||
        (event.selectionBasis === "named" && event.selectedPathCount === "0"))
    )
      return false;
    if (
      event.type === "write-terminal" &&
      event.writtenPathCount !== event.changedPathCount
    )
      return false;
    if (
      (event.type === "format-preview-terminal" ||
        event.type === "normalization-preview-terminal") &&
      (event.preflightComplete
        ? event.code !== undefined || event.message !== undefined
        : event.selectedPathCount !== undefined ||
          event.changedPathCount !== undefined ||
          event.qualityPassed !== undefined ||
          event.findingCount !== undefined)
    )
      return false;
    if (event.selectionBasis !== "all" && event.skippedPathCounts !== undefined)
      return false;
    if (
      event.selectionBasis === "all" &&
      event.preflightComplete &&
      event.skippedPathCounts === undefined
    )
      return false;
  }
  if (
    event.type === "selection" ||
    event.type === "selection-terminal" ||
    event.type === "execution" ||
    event.type === "execution-terminal" ||
    event.type === "write-preflight" ||
    event.type === "write-terminal" ||
    event.type === "write-failure" ||
    event.type === "format-preview-terminal" ||
    event.type === "normalization-preview-terminal"
  ) {
    if (
      transform !== (event.selectionBasis !== undefined) ||
      (scoped?.kind === "selected-files" &&
        transform &&
        event.selectionBasis !== "named")
    )
      return false;
  }
  if (event.type !== "execution") return true;
  const origin = event.configurationOrigin;
  if (!origin) return false;
  if (origin.kind === "git-blob" || origin.kind === "git-absence") {
    const qualification = event.qualification;
    return Boolean(
      qualification &&
      qualification.trustedCommitId === origin.commitId &&
      (origin.kind === "git-blob"
        ? qualification.trustedPolicyBlobId === origin.blobId
        : !Object.hasOwn(qualification, "trustedPolicyBlobId")),
    );
  }
  return !Object.hasOwn(event, "qualification");
}

/** @returns {import("./api-types.js").JsonQualityEvent} */
export function assertJsonQualityEvent(/** @type {*} */ event) {
  if (!validateJsonQualityEvent(event))
    throw new TypeError("Invalid JSON Quality event.", {
      cause: structuredClone(validate.errors),
    });
  return event;
}
