// SPDX-License-Identifier: AGPL-3.0-only
// A command verdict belongs to one correlated, completely delivered stream.
import {
  normalizationSequence,
  physicalIdentity,
} from "./source-observation.js";
import { createHash } from "node:crypto";
import {
  observeNfcChange,
  observeNfcFinding,
  possibleNfcSize,
  ordinaryNfcFinding,
  tokenReservation,
} from "./command-nfc.js";
import { observeFraming, verifyFraming } from "./command-framing.js";
import { isDeepStrictEqual } from "node:util";
import { assertJsonQualityEvent, isRewriteQualityRefusal } from "./events.js";
import { transformResources } from "./transform-capabilities.js";
import { exceedsQuota } from "./resource-profile.js";
import {
  isJsonLinesPath,
  isNpmLockfile,
  isStrictJsonPath,
} from "./json-paths.js";
import { policyInputsDigest } from "./policy-inputs.js";
import { createPathDecision } from "./repository-selection.js";
import { encodeNativeControl } from "./native-control.js";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };

/** Only final command records have an exit status. Intermediate source
 * terminals and repository preflights are interpreted by the stream owner. */
export function outcomeExit(/** @type {*} */ event) {
  switch (event.type) {
    case "terminal":
    case "execution-terminal":
    case "selection-terminal":
      return event.contractSatisfied ? 0 : 1;
    case "write-terminal":
      return 0;
    case "normalization-preview-terminal":
    case "format-preview-terminal":
      return event.preflightComplete ? 0 : 1;
    case "write-failure":
      return isRewriteQualityRefusal(event.code) ? 1 : 2;
    case "failure":
      return 2;
    default:
      throw new Error("Missing command outcome.");
  }
}

const fingerprint = (/** @type {string} */ text) => {
  if (!text.isWellFormed())
    throw new TypeError("Ill-formed evidence identity.");
  return createHash("sha256").update(text).digest();
};

// Match the stable expectation fields, excluding ephemeral value handles.
function diagnosticIdentity(/** @type {*} */ finding) {
  const identity = Object.fromEntries(
    [
      "severity",
      "phase",
      "ruleId",
      "messageId",
      "line",
      "column",
      "endLine",
      "endColumn",
      "record",
    ]
      .filter((field) => Object.hasOwn(finding, field))
      .map((field) => [field, finding[field]]),
  );
  if (finding.arguments?.codePoint !== undefined)
    identity.codePoint = finding.arguments.codePoint;
  return identity;
}

/** Ignore transient handles and resource peaks when comparing unchanged bytes. */
function assessmentDigest(/** @type {*} */ source, /** @type {*} */ terminal) {
  return source.diagnostics
    .update(
      encodeNativeControl([
        terminal.parserComplete,
        terminal.recordCount ?? null,
        terminal.presentationSelected,
        terminal.presentationChecked,
        terminal.qualityPassed,
        terminal.expectedMatched,
        terminal.contractSatisfied,
        terminal.formatEligible,
        terminal.normalizeEligible,
        terminal.findingCount,
      ]),
    )
    .digest();
}

/** Both physical streams are in UTF-8 path order. Match the candidate
 * originals as a subsequence of the checked census in a single forward pass.
 * The owner charges one digest page before each block of 64 members. */
function checkedInventory() {
  /** @type {Buffer[]} */
  const pages = [];
  let count = 0,
    next = 0,
    possiblyPreserved = 0n,
    unsafeOutsidePreservation = false;
  return {
    checked: createHash("sha256"),
    selected: createHash("sha256"),
    remaining: () => BigInt(count - next),
    // An unsafe-selection refusal is emitted before any candidate. If every
    // unsafe possibility could be preserved, reserve one for the selection.
    preservationLimit: (/** @type {boolean} */ reserveUnsafe) =>
      possiblyPreserved -
      (reserveUnsafe && !unsafeOutsidePreservation ? 1n : 0n),
    needsPage: () => count % 64 === 0,
    admit(
      /** @type {string} */ identity,
      /** @type {Buffer} */ assessment,
      /** @type {boolean} */ mayPreserve,
      /** @type {boolean} */ unsafe,
    ) {
      // One eligibility byte per entry fits the reserved 4608-byte block.
      if (count % 64 === 0) pages.push(Buffer.alloc(4096 + 64));
      const page = pages[Math.floor(count / 64)],
        start = (count % 64) * 64;
      fingerprint(identity).copy(page, start);
      assessment.copy(page, start + 32);
      if (mayPreserve) {
        page[4096 + (count % 64)] = 1;
        possiblyPreserved++;
      } else if (unsafe) unsafeOutsidePreservation = true;
      count++;
    },
    select(/** @type {string} */ identity) {
      const expected = fingerprint(identity);
      while (next < count) {
        const index = next++,
          start = (index % 64) * 64;
        if (
          pages[Math.floor(index / 64)]
            .subarray(start, start + 32)
            .equals(expected)
        ) {
          this.selected.update(identity);
          const page = pages[Math.floor(index / 64)];
          if (page[4096 + (index % 64)]) possiblyPreserved--;
          return page.subarray(start + 32, start + 64);
        }
      }
      throw new Error("Bulk candidate was not checked with this identity.");
    },
  };
}

/** Recovery can stop after any acknowledged prefix. Store two fixed digests
 * per changed physical candidate in writer order, never whole paths or bodies.
 * The policy is always the last replacement even when it sorts first. */
function effectOrder() {
  /** @type {Buffer[]} */
  const pages = [];
  let count = 0,
    offset = 0;
  const append = (/** @type {Buffer} */ value) => {
    if (count % 64 === 0) pages.push(Buffer.alloc(4096));
    value.copy(pages[Math.floor(count / 64)], (count % 64) * 64);
    count++;
  };
  let /** @type {Buffer|undefined} */ policy;
  return {
    add(/** @type {string} */ path, /** @type {string} */ identity) {
      const value = Buffer.concat([fingerprint(path), fingerprint(identity)]);
      if (path === ".json-quality.json") policy = value;
      else append(value);
    },
    close() {
      if (policy) append(policy);
    },
    next(
      /** @type {string} */ path,
      /** @type {string|undefined} */ identity = undefined,
    ) {
      if (offset >= count) return false;
      const page = pages[Math.floor(offset / 64)],
        start = (offset % 64) * 64;
      if (!page.subarray(start, start + 32).equals(fingerprint(path)))
        return false;
      if (identity === undefined) return true;
      if (!page.subarray(start + 32, start + 64).equals(fingerprint(identity)))
        return false;
      offset++;
      return true;
    },
  };
}

/** Check stream order and correlations against one request. Original quality
 * needs a lookup only for findings or a failed assessment that can be replaced. */
export function commandEvidence(
  /** @type {*} */ {
    operation,
    root,
    cohortVersion = cohort.cohortVersion,
    requestId,
    kind,
    policy,
    selectionBasis,
    dryRun,
    files,
    stdinPath,
    stdinFormat,
    stdinIdentity,
    stdinRecordCount,
    stdinExpected,
    stdinPresentation,
    stdinNormalization,
    stdinNfcExempt,
    transformControls,
    hasLogicalProviders = false,
    hasNativeProviders = false,
    qualification,
  },
) {
  const repair = operation === "format" || operation === "normalize",
    raw = kind === "stdin" && policy === "explicit-contract",
    knownStdin = raw || (kind === "stdin" && stdinNormalization !== undefined),
    full = kind === "repository" || kind === "immutable-git-json",
    first = full ? "execution" : raw ? "source" : "selection",
    count =
      kind === "stdin" ? "1" : files?.length ? String(files.length) : undefined,
    preview =
      operation === "normalize"
        ? "normalization-preview-terminal"
        : "format-preview-terminal",
    inventory = selectionBasis === "all" ? checkedInventory() : undefined,
    effects = repair && !dryRun ? effectOrder() : undefined,
    /** @type {Set<string>} */ omissions = new Set(),
    /** @type {Set<string>} */ omittedPaths = new Set(),
    assessments = new Map(),
    providers =
      kind === "repository" && (hasLogicalProviders || hasNativeProviders),
    linkedInputs = providers && hasLogicalProviders ? new Map() : undefined,
    linkedValues = linkedInputs ? new Map() : undefined,
    decodedInputs = linkedInputs ? new Map() : undefined,
    nonStrings = linkedInputs ? new Set() : undefined,
    candidates = repair ? createHash("sha256") : undefined,
    results = repair ? createHash("sha256") : undefined;
  let opened = false,
    /** @type {ReturnType<typeof createPathDecision>|undefined} */ excludedBy,
    observedRoot = root,
    /** @type {string|undefined} */ configurationHash,
    /** @type {string|undefined} */ configurationLength,
    defaultPolicyOnly = false,
    policyAssessed = false,
    /** @type {string|undefined} */ previousGitOmission,
    /** @type {Map<string,any>|undefined} */ targets,
    repositoryDone = false,
    finished = false,
    /** @type {any} */ source,
    /** @type {any} */ preflight,
    /** @type {any} */ terminal,
    /** @type {any} */ lastCandidate,
    /** @type {ReturnType<typeof normalizationSequence>|undefined} */ sequence,
    /** @type {string|undefined} */ previousWrite,
    /** @type {string|undefined} */ previousPreview,
    sources = 0n,
    originalFindings = 0n,
    physicalInputs = 0n,
    streamInputs = 0n,
    mandatoryProtected = 0n,
    /** @type {string|undefined} */ previousPhysical,
    physicalClosed = false,
    remainingFindings = 0n,
    remainingFailures = 0n,
    outstandingContracts = 0n,
    /** @type {string|undefined} */ implementation,
    /** @type {string|undefined} */ trustedPolicyBlob,
    /** @type {string|undefined} */ captureScope,
    captureNumber = 0n,
    highestValue = 0n,
    /** @type {string|undefined} */ icuVersion,
    /** @type {string|undefined} */ unicodeVersion,
    outstandingLogical = 0n,
    reservedPhysical = 0n,
    eligible = true,
    unsafeOriginal = false,
    physical = 0n,
    changed = 0n,
    written = 0n,
    previews = 0n,
    changes = 0n,
    excluded = 0n,
    pruned = 0n,
    quality = true,
    satisfied = true;
  const invalid = () => {
    finished = true;
    throw new Error("Incomplete or contradictory command evidence.");
  };
  const checkScope = (/** @type {*} */ event) => {
    const scope = event.operationScope;
    if (event.root !== undefined && event.root !== observedRoot) invalid();
    if (
      event.operation !== operation ||
      scope?.kind !== kind ||
      scope?.policy !== policy ||
      event.selectionBasis !== selectionBasis
    )
      invalid();
  };
  const checkSkips = (/** @type {*} */ event) => {
    if (!inventory) return;
    const skips = event.skippedPathCounts;
    if (preflight && !isDeepStrictEqual(skips, preflight.skippedPathCounts))
      invalid();
    if (!skips) return;
    // Counts describe the finished eligibility census, even if a subsequent
    // limit, access check or candidate failure stops the write.
    if (!repositoryDone) invalid();
    const selected =
      sources -
      Object.values(skips).reduce((total, value) => total + BigInt(value), 0n);
    if (
      sources - physicalInputs !== BigInt(skips.nonphysical) ||
      streamInputs !== BigInt(skips.stream) ||
      mandatoryProtected > BigInt(skips.protected) ||
      BigInt(skips.preserved) >
        inventory.preservationLimit(event.code === "rewrite-unsafe-source") ||
      selected < physical ||
      selected - physical > inventory.remaining()
    )
      invalid();
    return selected;
  };
  const ordered = (
    /** @type {string|undefined} */ prior,
    /** @type {string} */ path,
  ) =>
    prior === undefined ||
    Buffer.compare(Buffer.from(prior), Buffer.from(path)) < 0;
  // Paths exclude control characters. NUL separates every field even when a
  // literal filename includes other punctuation used by the event transport.
  const tuple = (/** @type {*} */ ...parts) => parts.join("\0") + "\0";
  const closeSequence = () => {
    if (
      sequence &&
      (lastCandidate.observedSpans !== lastCandidate.nfcCount ||
        !possibleNfcSize(lastCandidate) ||
        sequence.digest() !== lastCandidate.normalizationChangesSha256)
    )
      invalid();
    sequence = undefined;
  };
  // The native admission decision can reject an unrepaired peer only after
  // every selected and dependent candidate has been assessed and bound.
  const completedRefusal = (
    /** @type {*} */ event,
    /** @type {bigint|undefined} */ selected,
  ) => {
    if (!isRewriteQualityRefusal(event.code)) return;
    verifyCaptureOrder();
    if (
      inventory &&
      (selected === undefined ||
        (event.code === "rewrite-peer-preflight-failed"
          ? selected !== physical
          : selected === 0n))
    )
      invalid();
    if (event.code === "rewrite-unsafe-source") {
      if (preflight || lastCandidate || physical !== 0n || !unsafeOriginal)
        invalid();
      return;
    }
    if (event.code === "rewrite-candidate-not-accepted") {
      if (preflight || !lastCandidate || eligible) invalid();
      return;
    }
    if (event.code !== "rewrite-peer-preflight-failed") return;
    closeSequence();
    if (
      preflight ||
      !full ||
      !eligible ||
      outstandingLogical !== 0n ||
      outstandingContracts === 0n ||
      (count !== undefined && String(physical) !== count) ||
      (dryRun && operation === "normalize" && changed !== changes)
    )
      invalid();
  };
  const recovery = (/** @type {*} */ event) => {
    const path = event.uncertainPath;
    if (
      preflight &&
      !dryRun &&
      (event.writtenPathCount === undefined || path === undefined)
    )
      invalid();
    if (
      event.writtenPathCount !== undefined &&
      (!repair || event.writtenPathCount !== String(written))
    )
      invalid();
    if (
      path !== undefined &&
      path !== null &&
      (!preflight ||
        dryRun ||
        written >= changed ||
        !effects?.next(path) ||
        (targets &&
          (!targets.get(path)?.changed || targets.get(path)?.written)))
    )
      invalid();
    if (
      dryRun &&
      event.type === "failure" &&
      event.writtenPathCount !== undefined
    )
      invalid();
    if (
      event.type === "write-failure" &&
      (Boolean(preflight) !== event.preflightComplete ||
        (dryRun && event.stage === "replacement"))
    )
      invalid();
  };
  function beginSource(/** @type {*} */ event) {
    const candidate = event.scope === "candidate";
    let unchangedAssessment;
    // The value session projects one scope and the native capture counter.
    // Internal transformations may leave gaps. An old identifier cannot
    // describe a second source, even one whose bytes happen to match.
    const ref = /^([^:]+):source:([1-9][0-9]{0,19})$/u.exec(
      event.source.referenceId,
    );
    if (!ref) return invalid();
    captureScope ??= ref[1];
    if (ref[1] !== captureScope || BigInt(ref[2]) <= captureNumber) invalid();
    captureNumber = BigInt(ref[2]);
    if (
      source ||
      preflight ||
      (repositoryDone && !candidate) ||
      (candidate && (!repair || (full && !repositoryDone))) ||
      (!full && candidate && String(sources) !== count)
    )
      invalid();
    if (kind === "stdin") {
      checkScope(event);
      if (event.path !== stdinPath) invalid();
      if (stdinIdentity) {
        const input = stdinIdentity();
        if (
          !input ||
          input.sha256 !== event.source.sha256 ||
          input.byteLength !== event.source.byteLength
        )
          invalid();
      }
    } else if (event.operationScope) invalid();
    if (
      !candidate &&
      (kind === "selected-files" ||
        (kind === "repository" && event.inputKind === "physical")) &&
      event.path === ".json-quality.json" &&
      (!configurationHash ||
        configurationHash !== event.source.sha256 ||
        configurationLength !== event.source.byteLength)
    )
      invalid();
    if (
      kind === "selected-files" &&
      !candidate &&
      event.path !== files[Number(sources)]
    )
      invalid();
    const target = targets?.get(event.path);
    if (!candidate && full) {
      omittedPaths.clear();
      // Discovery closes before the ordered census is delivered. A reported
      // exclusion rule cannot also admit a checked path or its descendant.
      if (omissions.size) {
        excludedBy = createPathDecision([...omissions]);
        omissions.clear();
      }
      if (excludedBy?.(event.path)) invalid();
      if (event.inputKind === "physical" || kind === "immutable-git-json") {
        if (
          physicalClosed ||
          !event.path ||
          !ordered(previousPhysical, event.path)
        )
          invalid();
        previousPhysical = event.path;
        if (isJsonLinesPath(event.path)) streamInputs++;
      } else {
        if (!hasNativeProviders && !hasLogicalProviders) invalid();
        physicalClosed = true;
      }
    }
    if (inventory && !candidate && event.inputKind === "physical") {
      if (!event.source.sha256 || event.source.byteLength === undefined)
        invalid();
      inventory.checked.update(
        physicalIdentity(
          event.path,
          event.source.sha256,
          event.source.byteLength,
        ),
      );
      physicalInputs++;
    }
    if (!candidate && target) {
      if (target.original) invalid();
      target.physical = !full || event.inputKind === "physical";
      target.original = event.source.sha256;
      target.originalLength = event.source.byteLength;
    }
    if (candidate) {
      closeSequence();
      if (event.candidateKind === "logical") {
        if (!full || target) invalid();
      } else {
        if (
          !isStrictJsonPath(event.path) ||
          isNpmLockfile(event.path) ||
          !ordered(lastCandidate?.path, event.path)
        )
          invalid();
        const checked = inventory?.select(
          physicalIdentity(
            event.path,
            event.sourceSha256,
            event.sourceByteLength,
          ),
        );
        const prior = assessments.get(fingerprint(event.path).toString("hex"));
        if (event.changed && !prior?.needsRepair) invalid();
        if (
          targets &&
          (!target?.repairable ||
            target.candidate ||
            target.original !== event.sourceSha256 ||
            target.originalLength !== event.sourceByteLength)
        )
          invalid();
        if (!event.changed) {
          unchangedAssessment = checked ?? target?.assessment;
          if (!unchangedAssessment) invalid();
        }
        if (target)
          Object.assign(target, {
            candidate: event.source.sha256,
            length: event.source.byteLength,
            changed: event.changed,
          });
        lastCandidate = {
          path: event.path,
          normalizationChangesSha256: event.normalizationChangesSha256,
          candidateSize: BigInt(event.source.byteLength),
          minimumSize: BigInt(event.sourceByteLength),
          normalizedBytes: 0n,
          escapeBudget: 0n,
          nfcCount: prior?.nfcCount ?? 0n,
          spans: prior?.spans,
          observedSpans: 0n,
          spanEnd: 0n,
          changed: event.changed,
          original: event.sourceSha256,
          length: event.sourceByteLength,
        };
        physical++;
        if (event.changed) changed++;
        if (dryRun && operation === "normalize") {
          if (!event.normalizationChangesSha256) invalid();
          sequence = normalizationSequence();
        } else if (event.normalizationChangesSha256 !== undefined) invalid();
        if (dryRun && operation === "format") {
          candidates?.update(
            tuple(
              event.path,
              event.sourceSha256,
              event.sourceByteLength,
              event.source.sha256,
              event.source.byteLength,
              event.changed,
            ),
          );
        } else if (!dryRun && event.changed) {
          const value = tuple(
            event.path,
            event.source.sha256,
            event.source.byteLength,
          );
          effects?.add(event.path, value);
        }
      }
    }
    source = {
      path: event.path,
      physical: !full || event.inputKind === "physical",
      candidateKind: event.candidateKind,
      scope: event.scope ?? "source",
      id: event.source.referenceId,
      sha256: event.source.sha256,
      length: event.source.byteLength,
      findings: 0n,
      diagnostics: repair ? createHash("sha256") : undefined,
      unchangedAssessment,
      qualityFindings: 0n,
      lines:
        kind === "stdin"
          ? stdinFormat === "jsonl"
          : isJsonLinesPath(event.path),
      failedByteAdmission: false,
      parseRejected: false,
      sawBodyEvidence: false,
      blankRecords: 0n,
      byteRejectedRecords: 0n,
      syntaxWithoutValue: 0n,
      emptyLines: false,
      lastRecord: 0n,
      recordsClosed: false,
      exclusiveRecord: false,
      presentation: false,
      nfcCount: 0n,
      retainSpans:
        dryRun &&
        operation === "normalize" &&
        !candidate &&
        (!full || event.inputKind === "physical") &&
        (!targets || target) &&
        isStrictJsonPath(event.path),
      valueFloor: highestValue,
      firstValue: undefined,
      lastNfc: undefined,
      mismatch: false,
      repairable: true,
      onlyOrdinaryNfc: true,
      onlyPresentation: true,
      expectedIndex: 0,
      diagnosticsMatch: true,
    };
  }
  // The core allocates increasing IDs across captures. Diagnostics may be
  // ordered by location within a capture, so remember a boundary rather
  // than retaining an ever-growing set of handles.
  function valueNumber(/** @type {*} */ value) {
    const prefix = captureScope + ":value:";
    if (
      value?.kind !== "value" ||
      !value.referenceId.startsWith(prefix) ||
      !/^[1-9][0-9]{0,19}$/u.test(value.referenceId.slice(prefix.length))
    )
      return invalid();
    return BigInt(value.referenceId.slice(prefix.length));
  }
  function observeValue(/** @type {*} */ owner, /** @type {bigint} */ number) {
    if (number <= owner.valueFloor) invalid();
    if (owner.firstValue === undefined || number < owner.firstValue)
      owner.firstValue = number;
    if (owner.lastValue === undefined || number > owner.lastValue)
      owner.lastValue = number;
    if (number > highestValue) highestValue = number;
  }
  // A backward link can supply the first observed handle of an earlier
  // container. Reconcile all observed intervals in capture order before
  // credit, even when one or more intermediate sources emitted no handles.
  function verifyCaptureOrder() {
    if (!linkedInputs) return;
    let last = 0n;
    for (const owner of linkedInputs.values()) {
      if (owner.firstValue !== undefined && owner.firstValue <= last) invalid();
      // Even if no value event was projected, parsing allocated at least
      // one root for every successful document or record.
      if (owner.reservedRoots) {
        const preceding = last;
        const records = BigInt(owner.reservedRoots);
        if (owner.minRootBase !== undefined && owner.minRootBase < preceding)
          invalid();
        last = (owner.maxRootBase ?? preceding) + records;
        if (last < preceding + records) last = preceding + records;
        // Distinct links follow the native token allocation order. Repeated
        // aliases share one entry. Use the minimum feasible interval when
        // a descriptor omits the spelling or position.
        if (owner.tokens) {
          owner.tokens.sort((/** @type {*} */ a, /** @type {*} */ b) =>
            a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
          );
          let cursor = 0,
            end = -1n,
            previousSuffix = 0n,
            low = 1n,
            high = records,
            previousId = 0n;
          for (const token of owner.tokens) {
            // Record assignments must fit both the token order and the
            // physical bytes. Every intervening record needs a root ID,
            // one value byte and LF. Even neighbors require a separator.
            if (token.low > low) low = token.low;
            const siblings = BigInt(token.siblings),
              prefix = BigInt(token.prefix);
            const byId = BigInt(token.id) - preceding - siblings;
            let upper = token.high < byId ? BigInt(token.high) : byId;
            // Merge record evidence from forward diagnostics and later
            // provider links. Token IDs increase in physical record order.
            const ranges = owner.recordRanges;
            if (ranges) {
              while (cursor < ranges.length && ranges[cursor].max < token.id)
                cursor++;
              const prior = ranges[cursor - 1],
                next = ranges[cursor];
              if (prior) {
                if (prior.record > low) low = prior.record;
                const extra = BigInt(token.id) - prior.max - siblings;
                const limit = prior.record + (extra > 0n ? extra : 0n);
                if (limit < upper) upper = limit;
              }
              if (next) {
                if (next.record < upper) upper = next.record;
                const skip = BigInt(next.min) - token.id;
                const least = next.record - (skip > 0n ? skip : 0n);
                if (least > low) low = least;
              }
            }
            let minimum = 2n * (low - 1n) + prefix;
            if (previousId) {
              // A new record cannot borrow the previous record's container
              // or siblings. Include its own prefix and the previous suffix.
              const distance = BigInt(token.id) - previousId - siblings;
              const limit = high + (distance > 0n ? distance : 0n);
              if (upper > limit) upper = limit;
              const gap =
                low > high
                  ? 2n * (low - high) - 1n + previousSuffix + prefix
                  : 1n;
              if (end + gap > minimum) minimum = end + gap;
            }
            const start = BigInt(token.sourceByteOffset ?? minimum);
            if (start < minimum) invalid();
            if (previousId && token.sourceByteOffset !== undefined) {
              const spare = start - end + 1n - previousSuffix - prefix;
              const limit = high + (spare > 0n ? spare / 2n : 0n);
              if (upper > limit) upper = limit;
            }
            if (upper < low) invalid();
            previousId = token.id;
            high = upper;
            end = start + token.span;
            previousSuffix = token.suffix;
            if (
              end + previousSuffix + 2n * (records - high) >
              BigInt(owner.length)
            )
              invalid();
            const following = previousId + records - high;
            if (following > last) last = following;
          }
        }
      }
      if (owner.lastValue !== undefined && owner.lastValue > last)
        last = owner.lastValue;
    }
  }
  function nonStringDiagnostic(/** @type {*} */ event) {
    const representation = event.arguments?.value?.representation;
    return (
      event.type === "finding" &&
      (event.ruleId === "json/no-unsafe-values" ||
        event.ruleId === "json-quality/no-unsafe-integers" ||
        representation === "number-lexeme" ||
        representation === "source-json" ||
        ["duplicateKey", "emptyKey", "whitespace", "collision"].includes(
          event.messageId,
        ))
    );
  }
  function verifyEventValues(/** @type {*} */ event) {
    for (const reference of [
      event.reference,
      event.parent,
      event.name,
      event.value,
      event.priorValue,
      event.containerValue,
      event.arguments?.value?.reference,
      event.arguments?.priorValue,
      event.arguments?.containerValue,
    ])
      if (reference != null) {
        const id = valueNumber(reference);
        observeValue(source, id);
        if (event.record !== undefined) {
          const record = BigInt(event.record);
          const base =
            id -
            record +
            source.blankRecords +
            source.byteRejectedRecords +
            source.syntaxWithoutValue;
          if (source.valueRecord !== record) {
            source.valueRecord = record;
            source.previousRootBase = source.maxRootBase ?? source.valueFloor;
            if (linkedInputs)
              (source.recordRanges ??= []).push({ record, min: id, max: id });
          }
          if (source.recordRanges) {
            const range = source.recordRanges.at(-1);
            if (id < range.min) range.min = id;
            if (id > range.max) range.max = id;
          }
          if (base < source.previousRootBase) source.rootConflict = true;
          if (source.minRootBase === undefined || base < source.minRootBase)
            source.minRootBase = base;
          if (source.maxRootBase === undefined || base > source.maxRootBase)
            source.maxRootBase = base;
        }
      }
    const collision =
      event.type === "nfc-key-collision-risk"
        ? event
        : event.ruleId === "json-quality/nfc-strings" &&
            event.messageId === "collision"
          ? event.arguments
          : undefined;
    if (nonStrings) {
      if (event.value && nonStringDiagnostic(event))
        nonStrings.add(valueNumber(event.value));
      // Native collision reports refer to two keys and their containing
      // object. None of those values can supply a logical string.
      if (collision) {
        nonStrings.add(valueNumber(event.value));
        nonStrings.add(valueNumber(collision.priorValue));
        nonStrings.add(valueNumber(collision.containerValue));
      }
      if (event.type === "value") {
        if (event.kind !== "string")
          nonStrings.add(valueNumber(event.reference));
        if (event.parent) nonStrings.add(valueNumber(event.parent));
        if (event.name) nonStrings.add(valueNumber(event.name));
      }
    }
    if (
      collision &&
      !(
        valueNumber(collision.containerValue) <
          valueNumber(collision.priorValue) &&
        valueNumber(collision.priorValue) < valueNumber(event.value)
      )
    )
      invalid();
    if (
      event.arguments?.value?.reference &&
      event.arguments.value.reference.referenceId !== event.value?.referenceId
    )
      invalid();
  }
  // Both the original and the replacement reference a previously observed
  // container in the same capture scope. Metadata is optional on a handle,
  // but any supplied bytes must describe that exact container.
  function verifyContainer(/** @type {*} */ event, /** @type {*} */ owner) {
    const link = event.linkage;
    const { containerSource: container, value } = link;
    const number = valueNumber(value);
    const decoded = BigInt(source.length);
    const length =
      link.encoding === "base64" ? 4n * ((decoded + 2n) / 3n) : decoded;
    // The string token includes its quotes. Each decoded UTF-8 byte needs
    // at least one source byte and at most one six-byte escape.
    const span = BigInt(value.rawByteLength ?? length + 2n);
    if (
      !owner?.parsed ||
      nonStrings?.has(number) ||
      (source.firstValue !== undefined && number >= source.firstValue) ||
      (container.sha256 !== undefined && container.sha256 !== owner.sha256) ||
      (container.byteLength !== undefined &&
        container.byteLength !== owner.length) ||
      (value.valueKind !== undefined && value.valueKind !== "string") ||
      value.closed === false ||
      value.sha256 === null ||
      (value.record !== undefined &&
        (owner.recordCount == null ||
          BigInt(value.record) > BigInt(owner.recordCount))) ||
      span < length + 2n ||
      span > 6n * length + 2n ||
      BigInt(value.sourceByteOffset ?? 0) + span > BigInt(owner.length) ||
      (value.byteLength !== undefined && BigInt(value.byteLength) !== length) ||
      (link.encoding === "utf8" &&
        value.sha256 !== undefined &&
        value.sha256 !== source.sha256)
    )
      invalid();
    // Two logical names may select the same string, but its source cannot
    // change when a replacement capture receives a new reference.
    const key = fingerprint(value.referenceId).toString("hex");
    const parent = fingerprint(container.referenceId).toString("hex");
    let bound = linkedValues?.get(key);
    if (!bound) {
      bound = { parent, length, id: number };
      (owner.tokens ??= []).push(bound);
    }
    if (bound.parent !== parent || bound.length !== length) invalid();
    const alias = decodedInputs?.get(source.sha256) ?? {
      sha256: source.sha256,
      length: source.length,
    };
    if (
      (bound[link.encoding] && bound[link.encoding] !== alias) ||
      alias.length !== source.length
    )
      invalid();
    decodedInputs?.set(source.sha256, alias);
    const grammar = source.lines ? "linesParsed" : "documentParsed";
    if (alias[grammar] !== undefined && alias[grammar] !== event.parserComplete)
      invalid();
    alias[grammar] = event.parserComplete;
    if (
      alias.byteRejection !== undefined &&
      alias.byteRejection !== source.failedByteAdmission
    )
      invalid();
    alias.byteRejection = source.failedByteAdmission;
    // The same bytes may be assessed as an ordinary document and as JSON
    // Lines. The framing count is comparable only across the latter views.
    if (source.lines) {
      if (alias.records !== undefined && alias.records !== event.recordCount)
        invalid();
      alias.records = event.recordCount;
    }
    if (alias.documentParsed !== undefined && alias.linesParsed !== undefined) {
      if (
        alias.records === "1"
          ? alias.documentParsed !== alias.linesParsed
          : alias.documentParsed &&
            (alias.linesParsed ||
              alias.records === null ||
              alias.records === "0")
      )
        invalid();
    }
    bound[link.encoding] = alias;
    for (const field of [
      "rawByteLength",
      "sourceByteOffset",
      "record",
      "ordinal",
      "sha256",
      "nfcAvailable",
      "nfcByteLength",
    ]) {
      const observed =
        field === "sha256" && link.encoding === "utf8"
          ? source.sha256
          : value[field];
      if (observed === undefined) continue;
      if (bound[field] !== undefined && bound[field] !== observed) invalid();
      bound[field] = observed;
    }
    if (
      (bound.nfcAvailable === false && bound.nfcByteLength !== undefined) ||
      (bound.nfcByteLength !== undefined &&
        (bound.nfcByteLength === "0") !== (length === 0n))
    )
      invalid();
    // Availability can depend on the policy, but NFC length belongs to the
    // same decoded bytes regardless of which handle supplied them.
    if (bound.utf8 && bound.nfcByteLength !== undefined) {
      if (
        bound.utf8.nfcLength !== undefined &&
        bound.utf8.nfcLength !== bound.nfcByteLength
      )
        invalid();
      bound.utf8.nfcLength = bound.nfcByteLength;
    }
    // Each LF between UTF-8 records has to be escaped in the containing
    // JSON string. Adjacent parsed container records each cost a value
    // and a delimiter on the appropriate side of the linked token.
    const records = BigInt(bound.utf8?.records ?? 0);
    const minimum = length + 2n + (records > 0n ? records - 1n : 0n);
    const raw = BigInt(bound.rawByteLength ?? minimum);
    const total = BigInt(owner.recordCount ?? 1),
      available = BigInt(owner.length) - raw;
    const position = BigInt(bound.record ?? 1);
    const ordinal = BigInt(bound.ordinal ?? 0);
    // A non-first sibling needs an enclosing collection, all preceding
    // values and their separators, then a closing bracket after this value.
    const prefix = ordinal === 0n ? 0n : 2n * ordinal + 1n;
    const suffix = ordinal === 0n ? 0n : 1n;
    const offset = BigInt(
      bound.sourceByteOffset ?? 2n * (position - 1n) + prefix,
    );
    bound.prefix = prefix;
    bound.suffix = suffix;
    bound.span = raw;
    bound.siblings = ordinal === 0n ? 0n : ordinal + 1n;
    bound.low =
      bound.record !== undefined
        ? position
        : bound.sourceByteOffset === undefined
          ? 1n
          : total - (available - offset - suffix) / 2n;
    bound.high =
      bound.record !== undefined
        ? position
        : bound.sourceByteOffset === undefined
          ? total
          : 1n + (offset - prefix) / 2n;
    if (bound.low < 1n) bound.low = 1n;
    if (bound.high > total) bound.high = total;
    if (
      raw < minimum ||
      number < owner.valueFloor + position + bound.siblings ||
      offset < prefix ||
      offset + suffix > available ||
      available < 2n * (total - 1n) + prefix + suffix ||
      (bound.record !== undefined
        ? offset < 2n * (position - 1n) + prefix ||
          available - offset < 2n * (total - position) + suffix
        : (offset - prefix) / 2n + (available - offset - suffix) / 2n <
          total - 1n)
    )
      invalid();
    linkedValues?.set(key, bound);
    // A parsed value shorter than a quoted multibyte scalar is ASCII.
    if (
      bound.base64 ||
      length === 0n ||
      (length <= 3n && (bound.utf8?.documentParsed || bound.utf8?.linesParsed))
    ) {
      if (
        bound.nfcAvailable === false ||
        (bound.nfcByteLength !== undefined &&
          BigInt(bound.nfcByteLength) !== length)
      )
        invalid();
    }
    if (bound.base64) {
      // A canonical base64 character is literal, a two-byte escaped slash,
      // or a six-byte Unicode escape. Padding and the partially used final
      // digit cannot be slashes. Maximize the five-byte escape increments
      // to minimize both the number of characters needed and slash count.
      const extra = raw - length - 2n;
      const slashes = extra % 5n,
        unicode = extra / 5n;
      const padding = (3n - (BigInt(bound.base64.length) % 3n)) % 3n;
      const possible = length - padding - (padding ? 1n : 0n);
      const parsed = bound.base64.documentParsed || bound.base64.linesParsed;
      // A parsed JSON value in at most three bytes can only use ASCII.
      // None of those valid spellings encodes a slash sextet.
      if (
        unicode + slashes > length ||
        slashes > possible ||
        (parsed && BigInt(bound.base64.length) <= 3n && slashes !== 0n)
      )
        invalid();
    }
    observeValue(owner, number);
    return bound;
  }
  function endSource(/** @type {*} */ event) {
    if (kind === "stdin") checkScope(event);
    else if (event.operationScope) invalid();
    if (
      !source ||
      (event.linkage && (!linkedInputs || source.physical)) ||
      (defaultPolicyOnly && event.expectedMatched !== null) ||
      source.id !== event.source.referenceId ||
      source.sha256 !== event.sourceSha256 ||
      (event.source.sha256 !== undefined &&
        event.source.sha256 !== source.sha256) ||
      (event.source.byteLength !== undefined &&
        event.source.byteLength !== source.length) ||
      source.path !== event.path ||
      source.scope !== (event.scope ?? "source") ||
      !event.rulesComplete ||
      !event.diagnosticsComplete ||
      event.formatEligible !==
        (event.parserComplete && source.onlyOrdinaryNfc) ||
      event.qualityPassed !==
        (event.parserComplete && source.qualityFindings === 0n) ||
      (event.expectedMatched === false) !== source.mismatch ||
      (event.expectedMatched === true &&
        event.contractSatisfied === source.presentation) ||
      String(source.findings) !== event.findingCount
    )
      invalid();
    // Unknown repository exceptions can disable NFC. A resolved contract or
    // an admitted NFC candidate fixes the answer in both directions.
    const permitted = knownStdin
      ? stdinNormalization !== "preserve" && !stdinNfcExempt
      : (defaultPolicyOnly && source.physical) ||
          (operation === "normalize" && source.candidateKind === "physical")
        ? true
        : undefined;
    const possible = event.parserComplete && source.onlyPresentation;
    if (
      event.normalizeEligible
        ? !possible || permitted === false
        : possible && permitted === true
    )
      invalid();
    verifyFraming(
      source,
      event,
      invalid,
      kind === "stdin" ? stdinRecordCount : undefined,
    );
    // Preserved bytes may have a pinned presentation instead of a layout
    // assessment. Ordinary parsed originals and all physical candidates must
    // have completed the presentation check before yielding a verdict.
    if (
      !event.presentationSelected ||
      (event.parserComplete &&
        !event.presentationChecked &&
        (event.expectedMatched === null || source.candidateKind === "physical"))
    )
      invalid();
    if (knownStdin) {
      if (
        event.parserComplete &&
        event.presentationChecked !== (stdinPresentation !== "preserved-bytes")
      )
        invalid();
      const expectedMatch = stdinExpected
        ? source.diagnosticsMatch &&
          source.expectedIndex === stdinExpected.diagnostics.length &&
          source.sha256 === stdinExpected.sha256 &&
          source.length === stdinExpected.byteLength
        : null;
      if (event.expectedMatched !== expectedMatch) invalid();
    }
    // A failed peer record does not undo the roots of successful records.
    // A syntactically rejected record with a projected value also consumed
    // an ID, even when it did not reach a complete parse.
    const reservedRoots = source.lines
      ? BigInt(event.recordCount ?? 0) -
        source.blankRecords -
        source.byteRejectedRecords -
        source.syntaxWithoutValue
      : event.parserComplete
        ? 1n
        : 0n;
    if (source.rootConflict || reservedRoots < 0n) invalid();
    const minimum = (source.maxRootBase ?? source.valueFloor) + reservedRoots;
    if (minimum > highestValue) highestValue = minimum;
    const assessment = repair ? assessmentDigest(source, event) : undefined;
    if (repair || providers) {
      if (
        source.unchangedAssessment &&
        !source.unchangedAssessment.equals(assessment)
      )
        invalid();
      const failures = event.qualityPassed ? 0n : 1n;
      const key = fingerprint(source.path).toString("hex");
      const reference = fingerprint(source.id).toString("hex");
      const parent = event.linkage?.containerSource.referenceId;
      if (source.scope === "candidate") {
        const prior = assessments.get(key);
        const logical = source.candidateKind === "logical";
        if (
          logical !== Boolean(parent) ||
          (linkedInputs && !prior) ||
          (prior &&
            (prior.replacement ||
              prior.kind !== source.candidateKind ||
              (!logical && !prior.repairable)))
        )
          invalid();
        if (logical) {
          if (
            !prior?.parent?.changed ||
            prior.parent.replacement?.reference !==
              fingerprint(parent).toString("hex") ||
            prior.encoding !== event.linkage.encoding ||
            outstandingLogical === 0n
          )
            invalid();
          const replacement = verifyContainer(event, prior.parent.replacement);
          const original = prior.linkedValue;
          if (
            !original ||
            (original.replacement && original.replacement !== replacement) ||
            (replacement.original && replacement.original !== original)
          )
            invalid();
          original.replacement = replacement;
          replacement.original = original;
          if (prior.sha256 === source.sha256) {
            if (
              prior.length !== source.length ||
              !prior.assessment.equals(assessment)
            )
              invalid();
          } else if (operation === "format" || prior.encoding === "base64")
            invalid();
          outstandingLogical--;
        } else if (
          operation === "format" &&
          event.formatEligible &&
          source.nfcCount !== (prior?.nfcCount ?? 0n)
        )
          invalid();
        if (prior) {
          if (!prior.satisfied) outstandingContracts--;
          prior.replacement = {
            reference,
            reservedRoots,
            recordRanges: source.recordRanges,
            minRootBase: source.minRootBase,
            maxRootBase: source.maxRootBase,
            valueFloor: source.valueFloor,
            firstValue: source.firstValue,
            lastValue: source.lastValue,
            sha256: source.sha256,
            length: source.length,
            parsed: event.parserComplete,
            recordCount: event.recordCount,
          };
          linkedInputs?.set(reference, prior.replacement);
          prior.changed = prior.sha256 !== source.sha256;
          if (prior.changed) outstandingLogical += prior.children;
          remainingFindings -= prior.findings;
          remainingFailures -= prior.failures;
          if (!linkedInputs) assessments.delete(key);
        }
      } else if (
        providers ||
        failures ||
        source.findings ||
        parent ||
        !event.contractSatisfied
      ) {
        if (!event.contractSatisfied) outstandingContracts++;
        const owner =
          parent && linkedInputs?.get(fingerprint(parent).toString("hex"));
        if (assessments.has(key) || linkedInputs?.has(reference)) invalid();
        const linkedValue = parent ? verifyContainer(event, owner) : undefined;
        if (!repair) {
          // Check-only receipts need path uniqueness and backward references,
          // without retaining the writer's mutable replacement information.
          assessments.set(key, true);
          linkedInputs?.set(reference, {
            reservedRoots,
            recordRanges: source.recordRanges,
            minRootBase: source.minRootBase,
            maxRootBase: source.maxRootBase,
            valueFloor: source.valueFloor,
            firstValue: source.firstValue,
            lastValue: source.lastValue,
            sha256: source.sha256,
            length: source.length,
            parsed: event.parserComplete,
            recordCount: event.recordCount,
          });
        } else {
          const entry = {
            kind: source.physical ? "physical" : parent ? "logical" : "native",
            reservedRoots,
            recordRanges: source.recordRanges,
            minRootBase: source.minRootBase,
            maxRootBase: source.maxRootBase,
            valueFloor: source.valueFloor,
            firstValue: source.firstValue,
            lastValue: source.lastValue,
            linkedValue,
            repairable:
              !isNpmLockfile(source.path) &&
              event.parserComplete &&
              source.repairable &&
              event.expectedMatched === null,
            parent: owner,
            assessment: parent ? assessment : undefined,
            parsed: event.parserComplete,
            recordCount: event.recordCount,
            encoding: event.linkage?.encoding,
            sha256: source.sha256,
            length: source.length,
            nfcCount: source.nfcCount,
            spans: source.spans,
            needsRepair:
              operation === "normalize"
                ? source.nfcCount > 0n
                : source.presentation,
            children: 0n,
            satisfied: event.contractSatisfied,
            findings: source.findings,
            failures,
          };
          if (owner) owner.children++;
          assessments.set(key, entry);
          linkedInputs?.set(reference, entry);
        }
      }
      remainingFindings += source.findings;
      remainingFailures += failures;
    }
    if (source.scope !== "candidate") {
      if (
        kind === "repository" &&
        source.physical &&
        configurationHash &&
        (source.path === ".json-quality.json" ||
          (process.platform === "win32" &&
            source.path.toLowerCase() === ".json-quality.json")) &&
        source.sha256 === configurationHash &&
        source.length === configurationLength
      )
        policyAssessed = true;
      if (
        kind === "repository" &&
        !source.physical &&
        (event.linkage ? !hasLogicalProviders : !hasNativeProviders)
      )
        invalid();
      const target = targets?.get(source.path);
      if (target) {
        target.assessment = assessment;
        target.repairable =
          target.physical &&
          !isNpmLockfile(source.path) &&
          event.parserComplete &&
          source.repairable &&
          event.expectedMatched === null;
      }
      // The writer classifies streams before any protection. A non-stream
      // lockfile or expected-byte source is protected, including when both
      // restrictions apply to the same physical member.
      const document = repair && source.physical && !source.lines;
      const protectedDocument =
        document &&
        (isNpmLockfile(source.path) || event.expectedMatched !== null);
      const unsafe = !event.parserComplete || !source.repairable;
      if (inventory && protectedDocument) mandatoryProtected++;
      if (inventory && document && !protectedDocument)
        inventory.admit(
          physicalIdentity(source.path, source.sha256, source.length),
          assessment,
          operation === "normalize" &&
            !defaultPolicyOnly &&
            !event.normalizeEligible,
          unsafe,
        );
      if (
        repair &&
        document &&
        !protectedDocument &&
        (!targets || targets.has(source.path)) &&
        unsafe
      )
        unsafeOriginal = true;
      sources++;
      originalFindings += source.findings;
      quality &&= event.qualityPassed;
      satisfied &&= event.contractSatisfied;
    } else {
      eligible &&=
        source.candidateKind === "physical"
          ? event.parserComplete &&
            (operation === "format"
              ? event.formatEligible
              : event.normalizeEligible)
          : event.contractSatisfied;
    }
    source = undefined;
    if (raw) terminal = event;
  }
  function accept(/** @type {*} */ event) {
    assertJsonQualityEvent(event);
    if (finished || terminal || event.requestId !== requestId) invalid();
    // rewrite-bind runs immediately after the candidate terminal. A rejected
    // candidate cannot be followed by preview spans or another candidate.
    if (
      !eligible &&
      event.type !== "failure" &&
      event.type !== "write-failure" &&
      !(
        dryRun &&
        event.type === preview &&
        event.code === "rewrite-candidate-not-accepted"
      )
    )
      invalid();
    if (event.type === "failure") {
      if (opened && event.operation === undefined) invalid();
      if (event.operation !== undefined) checkScope(event);
      recovery(event);
      terminal = event;
      return;
    }
    if (!opened) {
      if (event.type !== first) invalid();
      if (!raw) {
        observedRoot ??= event.root;
        if (
          event.root !== observedRoot ||
          policyInputsDigest(cohortVersion, event) !== event.policyInputsSha256
        )
          invalid();
        configurationHash = event.configurationBytesSha256;
        configurationLength = event.configurationByteLength;
      }
      checkScope(event);
      implementation = event.coreSourceInputsSha256;
      defaultPolicyOnly =
        event.configurationOrigin?.kind === "repository-absence" ||
        event.configurationOrigin?.kind === "git-absence";
      trustedPolicyBlob = event.qualification?.trustedPolicyBlobId;
      if (first === "selection" && event.selectedSourceCount !== count)
        invalid();
      // The selected owner has already admitted the batch. Repository mode
      // charges the target index before exposing this opening to the reader.
      if (repair && files?.length) {
        targets = new Map();
        for (const path of files) {
          if (targets.has(path)) invalid();
          targets.set(path, {});
        }
      }
      opened = true;
    } else if (event.type === "execution" || event.type === "selection")
      invalid();
    if (
      event.coreSourceInputsSha256 !== undefined &&
      event.coreSourceInputsSha256 !== implementation
    )
      invalid();
    if (event.icuVersion !== undefined || event.unicodeVersion !== undefined) {
      icuVersion ??= event.icuVersion;
      unicodeVersion ??= event.unicodeVersion;
      if (
        icuVersion !== event.icuVersion ||
        unicodeVersion !== event.unicodeVersion
      )
        invalid();
    }
    if (event.type === "execution" || event.type === "execution-terminal") {
      checkScope(event);
      if (event.qualification?.trustedPolicyBlobId !== trustedPolicyBlob)
        invalid();
      if (
        qualification &&
        (event.qualification?.trustedCommitId !==
          qualification.trustedCommitId ||
          event.qualification?.candidateCommitId !==
            qualification.candidateCommitId)
      )
        invalid();
    }
    switch (event.type) {
      case "execution":
      case "selection":
        return;
      case "source":
        beginSource(event);
        return;
      case "terminal":
        endSource(event);
        return;
      case "finding":
      case "value":
      case "nfc-key-collision-risk":
        if (
          !source ||
          source.id !== event.source.referenceId ||
          source.scope !== (event.scope ?? "source") ||
          (event.source.sha256 !== undefined &&
            event.source.sha256 !== source.sha256) ||
          (event.source.byteLength !== undefined &&
            event.source.byteLength !== source.length) ||
          source.path !== event.path
        )
          invalid();
        verifyEventValues(event);
        observeFraming(source, event, invalid);
        if (
          source.lines &&
          event.type === "finding" &&
          event.phase === "syntax"
        ) {
          const rejected = BigInt(event.record);
          if (source.syntaxRecord === rejected) invalid();
          source.syntaxRecord = rejected;
          if (source.valueRecord !== rejected) source.syntaxWithoutValue++;
        }
        if (event.type === "finding") {
          if (source.mismatch) invalid();
          source.findings++;
          source.diagnostics
            ?.update(encodeNativeControl(diagnosticIdentity(event)))
            .update("\n");
          const presentation = event.phase === "presentation";
          const ordinaryNfc = ordinaryNfcFinding(event);
          if (ordinaryNfc)
            observeNfcFinding(source, event, valueNumber(event.value), invalid);
          source.repairable &&= presentation || ordinaryNfc;
          source.onlyOrdinaryNfc &&= ordinaryNfc;
          source.onlyPresentation &&= presentation;
          if (
            event.phase === "expectation" &&
            event.messageId === "expected-bytes-or-diagnostics-mismatch"
          ) {
            source.mismatch = true;
          } else {
            source.qualityFindings++;
            if (event.phase === "presentation") source.presentation = true;
            else if (knownStdin && stdinExpected) {
              const expected =
                stdinExpected.diagnostics[source.expectedIndex++];
              source.diagnosticsMatch &&= isDeepStrictEqual(
                expected,
                diagnosticIdentity(event),
              );
            }
          }
        }
        return;
      case "source-excluded":
      case "directory-excluded":
        if (
          !full ||
          repositoryDone ||
          source ||
          sources !== 0n ||
          defaultPolicyOnly
        )
          invalid();
        if (kind === "immutable-git-json") {
          // A frozen Git tree emits only tracked omissions in byte order.
          if (
            event.type !== "source-excluded" ||
            !event.tracked ||
            !ordered(previousGitOmission, event.path)
          )
            invalid();
          previousGitOmission = event.path;
        } else {
          const identity = fingerprint(event.path).toString("hex");
          if (omittedPaths.has(identity)) invalid();
          omittedPaths.add(identity);
        }
        omissions.add(event.pattern);
        if (event.type === "source-excluded") excluded++;
        else pruned++;
        return;
      case "execution-terminal":
      case "selection-terminal":
        checkScope(event);
        verifyCaptureOrder();
        if (
          source ||
          repositoryDone ||
          !event.diagnosticsComplete ||
          event.type !== (full ? "execution-terminal" : "selection-terminal") ||
          (event.findingCount !== undefined &&
            event.findingCount !== String(originalFindings)) ||
          event.qualityPassed !== quality ||
          event.contractSatisfied !== satisfied
        )
          invalid();
        if (full) {
          if (
            (kind === "repository" && configurationHash && !policyAssessed) ||
            (policyAssessed && sources === 1n && excluded !== 0n) ||
            sources === 0n ||
            event.inventoryMemberCount !== String(sources) ||
            event.excludedSourceCount !== String(excluded) ||
            event.prunedDirectoryCount !== String(pruned)
          )
            invalid();
          repositoryDone = true;
        } else if (
          repair ||
          event.completedSourceCount !== String(sources) ||
          event.completedSourceCount !== count
        )
          invalid();
        if (!repair) terminal = event;
        return;
      case "write-failure": {
        checkScope(event);
        const selected = checkSkips(event);
        if (
          !repair ||
          (isRewriteQualityRefusal(event.code) &&
            (dryRun ||
              source ||
              (full && !repositoryDone) ||
              (!full && String(sources) !== count)))
        )
          invalid();
        completedRefusal(event, selected);
        recovery(event);
        terminal = event;
        return;
      }
      default:
        break;
    }
    if (
      !repair ||
      source ||
      event.operation !== operation ||
      (full && !repositoryDone) ||
      (!full && String(sources) !== count)
    )
      invalid();
    if (event.type === "write-preflight") {
      checkScope(event);
      verifyCaptureOrder();
      const selected = checkSkips(event);
      closeSequence();
      effects?.close();
      if (!eligible || outstandingLogical !== 0n || outstandingContracts !== 0n)
        invalid();
      if (inventory) {
        if (
          selected !== physical ||
          inventory.checked.digest("hex") !== event.checkedPhysicalSha256 ||
          inventory.selected.digest("hex") !== event.selectedPhysicalSha256
        )
          invalid();
      }
      if (
        preflight ||
        (count !== undefined && count !== event.selectedPathCount) ||
        String(physical) !== event.selectedPathCount ||
        String(changed) !== event.changedPathCount
      )
        invalid();
      preflight = event;
      return;
    }
    if (event.type === "written") {
      const target = targets?.get(event.path);
      if (
        !preflight ||
        dryRun ||
        previousWrite === ".json-quality.json" ||
        (event.path !== ".json-quality.json" &&
          !ordered(previousWrite, event.path)) ||
        (targets &&
          (!target?.changed ||
            target.candidate !== event.sha256 ||
            target.length !== event.byteLength))
      )
        invalid();
      previousWrite = event.path;
      if (target) target.written = true;
      if (
        !effects?.next(
          event.path,
          tuple(event.path, event.sha256, event.byteLength),
        )
      )
        invalid();
      if (++written > changed) invalid();
      return;
    }
    if (
      event.type === "format-preview-change" ||
      event.type === "normalization-preview-change"
    ) {
      if (!dryRun || (targets && !targets.has(event.path))) invalid();
      if (event.type === "format-preview-change") {
        if (
          !preflight ||
          operation !== "format" ||
          !ordered(previousPreview, event.path)
        )
          invalid();
        results?.update(
          tuple(
            event.path,
            event.sourceSha256,
            event.sourceByteLength,
            event.candidateSha256,
            event.candidateByteLength,
            event.changed,
          ),
        );
        if (event.changed) changes++;
        previews++;
      } else {
        if (
          operation !== "normalize" ||
          preflight ||
          !sequence ||
          !lastCandidate?.changed ||
          event.path !== lastCandidate.path ||
          event.sourceSha256 !== lastCandidate.original ||
          event.sourceByteLength !== lastCandidate.length
        )
          invalid();
        observeNfcChange(lastCandidate, event, invalid);
        sequence?.add(event);
        if (event.path !== previousPreview) changes++;
      }
      previousPreview = event.path;
      return;
    }
    if (event.type !== (dryRun ? preview : "write-terminal")) invalid();
    checkScope(event);
    const selected = checkSkips(event);
    completedRefusal(event, selected);
    if (event.preflightComplete) {
      if (
        !preflight ||
        event.qualityPassed !== (remainingFailures === 0n) ||
        event.findingCount !== String(remainingFindings) ||
        preflight.selectedPathCount !== event.selectedPathCount ||
        preflight.changedPathCount !== event.changedPathCount
      )
        invalid();
      if (dryRun) {
        if (
          changes !== changed ||
          (operation === "format" && previews !== physical)
        )
          invalid();
      } else if (String(written) !== event.writtenPathCount) invalid();
      if (candidates?.digest("hex") !== results?.digest("hex")) invalid();
    } else if (preflight || !dryRun) invalid();
    terminal = event;
  }
  return {
    // The CLI repository owner reserves these bytes before yielding each
    // original terminal. Only provider executions retain a full link index.
    // A selected operation charges its finite request up front instead.
    reservationGrowth(
      /** @type {*} */ event,
      /** @type {*} */ policyControls = undefined,
    ) {
      if (
        event.type === "finding" ||
        event.type === "nfc-key-collision-risk" ||
        event.type === "value"
      ) {
        const role =
          linkedInputs &&
          (event.type !== "finding" || nonStringDiagnostic(event));
        const range =
          linkedInputs &&
          event.record !== undefined &&
          (event.type === "value" || (event.value && event.value !== "0")) &&
          source?.valueRecord !== BigInt(event.record);
        // A formatting candidate can repeat the original collision roles.
        return (
          tokenReservation(source, event) +
          (range ? (repair ? 1024n : 512n) : 0n) +
          (role ? (repair ? 1024n : 512n) : 0n)
        );
      }
      if (kind === "repository") {
        // Reserve a block of 16 fixed-width omission keys before insertion.
        // All exclusions precede the first checked source.
        if (
          event.type === "source-excluded" ||
          event.type === "directory-excluded"
        )
          return omittedPaths.size % 16 === 0 ? 4096n : 0n;
        if (event.type === "source" && omittedPaths.size) {
          const pages = BigInt(Math.ceil(omittedPaths.size / 16));
          omittedPaths.clear();
          return -4096n * pages;
        }
      }
      if (repair && full && event.type === "execution" && files?.length) {
        if (
          exceedsQuota(
            files.length,
            transformResources(policyControls, transformControls)
              .maximumWritePaths,
          )
        )
          throw Object.assign(
            new Error("Explicit write-path quota exceeded."),
            { code: "rewrite-capacity" },
          );
        // The CLI already owns the literal strings. Charge the index and
        // retained originals independently from the later rewrite snapshot.
        return 4096n + 1024n * BigInt(files.length);
      }
      if (!full || event.type !== "terminal") return 0n;
      // Each linked original can add a value-to-container association and
      // one more for its candidate. Reserve both before the first insert.
      const links =
        linkedInputs && event.linkage ? (repair ? 3072n : 1536n) : 0n;
      if (!repair) return linkedInputs ? 1024n + links : providers ? 256n : 0n;
      let growth = providers
        ? (linkedInputs ? 2560n : 2048n) + links
        : !event.qualityPassed ||
            !event.contractSatisfied ||
            event.findingCount !== "0"
          ? 1024n
          : 0n;
      const possible =
        source?.physical &&
        !isNpmLockfile(source.path) &&
        event.expectedMatched === null &&
        !isJsonLinesPath(source.path);
      if (inventory && possible && inventory.needsPage()) growth += 4608n;
      if (
        !dryRun &&
        possible &&
        (!targets || targets.has(source.path)) &&
        reservedPhysical++ % 64n === 0n
      )
        growth += 4608n;
      return growth;
    },
    accept(/** @type {unknown} */ event) {
      try {
        accept(event);
      } catch (error) {
        finished = true;
        throw error;
      }
    },
    finish(
      /** @type {{status:number|null,complete:boolean}} */ { status, complete },
    ) {
      if (
        finished ||
        !terminal ||
        !complete ||
        status !== outcomeExit(terminal)
      )
        invalid();
      finished = true;
      return terminal;
    },
  };
}
