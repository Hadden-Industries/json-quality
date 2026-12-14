// SPDX-License-Identifier: AGPL-3.0-only
// A command verdict belongs to one correlated, completely delivered stream.
import { physicalIdentity } from "./source-observation.js";
import { createHash } from "node:crypto";
import { assertJsonQualityEvent, isRewriteQualityRefusal } from "./events.js";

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

/** Check stream order and correlations against one request. Memory is bounded
 * by the original named request, a single open source and incremental hashes.
 * The native cursor emits paths in byte order, except the policy is written
 * last. Keep only that policy tuple out of order when checking bulk effects. */
export function commandEvidence(
  /** @type {*} */ {
    operation,
    requestId,
    kind,
    policy,
    selectionBasis,
    dryRun,
    files,
    qualification,
  },
) {
  const repair = operation === "format" || operation === "normalize",
    raw = kind === "stdin" && policy === "explicit-contract",
    full = kind === "repository" || kind === "immutable-git-json",
    first = full ? "execution" : raw ? "source" : "selection",
    count =
      kind === "stdin" ? "1" : files?.length ? String(files.length) : undefined,
    targets =
      repair && files?.length
        ? new Map(files.map((/** @type {string} */ name) => [name, {}]))
        : undefined,
    preview =
      operation === "normalize"
        ? "normalization-preview-terminal"
        : "format-preview-terminal",
    inventory =
      selectionBasis === "all"
        ? { checked: createHash("sha256"), selected: createHash("sha256") }
        : undefined,
    candidates = repair ? createHash("sha256") : undefined,
    results = repair ? createHash("sha256") : undefined;
  let opened = false,
    repositoryDone = false,
    finished = false,
    /** @type {any} */ source,
    /** @type {any} */ preflight,
    /** @type {any} */ terminal,
    /** @type {any} */ lastCandidate,
    /** @type {string|undefined} */ policyTuple,
    /** @type {string|undefined} */ previousWrite,
    /** @type {string|undefined} */ previousPreview,
    sources = 0n,
    physicalInputs = 0n,
    eligible = true,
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
    if (
      event.operation !== operation ||
      scope?.kind !== kind ||
      scope?.policy !== policy ||
      event.selectionBasis !== selectionBasis
    )
      invalid();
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
  const recovery = (/** @type {*} */ event) => {
    const path = event.uncertainPath;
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
    if (
      source ||
      preflight ||
      (repositoryDone && !candidate) ||
      (candidate && (!repair || (full && !repositoryDone))) ||
      (!full && candidate && String(sources) !== count)
    )
      invalid();
    if (kind === "stdin") checkScope(event);
    else if (event.operationScope) invalid();
    if (
      kind === "selected-files" &&
      !candidate &&
      event.path !== files[Number(sources)]
    )
      invalid();
    const target = targets?.get(event.path);
    if (inventory && !candidate && event.inputKind === "physical") {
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
      target.original = event.source.sha256;
      target.originalLength = event.source.byteLength;
    }
    if (candidate) {
      if (event.candidateKind === "logical") {
        if (!full || target) invalid();
      } else {
        if (!ordered(lastCandidate?.path, event.path)) invalid();
        inventory?.selected.update(
          physicalIdentity(
            event.path,
            event.sourceSha256,
            event.sourceByteLength,
          ),
        );
        if (
          targets &&
          (!target ||
            target.candidate ||
            target.original !== event.sourceSha256 ||
            target.originalLength !== event.sourceByteLength)
        )
          invalid();
        if (target)
          Object.assign(target, {
            candidate: event.source.sha256,
            length: event.source.byteLength,
            changed: event.changed,
          });
        lastCandidate = {
          path: event.path,
          changed: event.changed,
          original: event.sourceSha256,
          length: event.sourceByteLength,
        };
        physical++;
        if (event.changed) changed++;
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
          if (event.path === ".json-quality.json") policyTuple = value;
          else candidates?.update(value);
        }
      }
    }
    source = {
      path: event.path,
      candidateKind: event.candidateKind,
      scope: event.scope ?? "source",
      id: event.source.referenceId,
      sha256: event.source.sha256,
      findings: 0n,
    };
  }
  function endSource(/** @type {*} */ event) {
    if (kind === "stdin") checkScope(event);
    else if (event.operationScope) invalid();
    if (
      !source ||
      source.id !== event.source.referenceId ||
      source.sha256 !== event.sourceSha256 ||
      source.path !== event.path ||
      source.scope !== (event.scope ?? "source") ||
      !event.diagnosticsComplete ||
      String(source.findings) !== event.findingCount
    )
      invalid();
    if (source.scope !== "candidate") {
      sources++;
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
    if (event.type === "failure") {
      if (event.operation !== undefined) checkScope(event);
      recovery(event);
      terminal = event;
      return;
    }
    if (!opened) {
      if (event.type !== first) invalid();
      checkScope(event);
      if (first === "selection" && event.selectedSourceCount !== count)
        invalid();
      opened = true;
    } else if (event.type === "execution" || event.type === "selection")
      invalid();
    if (event.type === "execution" || event.type === "execution-terminal") {
      checkScope(event);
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
          source.path !== event.path
        )
          invalid();
        if (event.type === "finding") source.findings++;
        return;
      case "source-excluded":
      case "directory-excluded":
        if (!full || repositoryDone || source) invalid();
        if (event.type === "source-excluded") excluded++;
        else pruned++;
        return;
      case "execution-terminal":
      case "selection-terminal":
        checkScope(event);
        if (
          source ||
          repositoryDone ||
          event.type !== (full ? "execution-terminal" : "selection-terminal") ||
          event.qualityPassed !== quality ||
          event.contractSatisfied !== satisfied
        )
          invalid();
        if (full) {
          if (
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
      case "write-failure":
        checkScope(event);
        if (
          !repair ||
          (isRewriteQualityRefusal(event.code) &&
            (source ||
              (full && !repositoryDone) ||
              (!full && String(sources) !== count)))
        )
          invalid();
        recovery(event);
        terminal = event;
        return;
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
      if (!eligible) invalid();
      if (inventory) {
        const skips = event.skippedPathCounts;
        let skipped = 0n;
        for (const count of Object.values(skips)) skipped += BigInt(count);
        if (
          sources !== physical + skipped ||
          sources - physicalInputs !== BigInt(skips.nonphysical) ||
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
      results?.update(tuple(event.path, event.sha256, event.byteLength));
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
          !lastCandidate?.changed ||
          event.path !== lastCandidate.path ||
          event.sourceSha256 !== lastCandidate.original ||
          event.sourceByteLength !== lastCandidate.length
        )
          invalid();
        if (event.path !== previousPreview) changes++;
      }
      previousPreview = event.path;
      return;
    }
    if (event.type !== (dryRun ? preview : "write-terminal")) invalid();
    checkScope(event);
    if (event.preflightComplete) {
      if (
        !preflight ||
        preflight.selectedPathCount !== event.selectedPathCount ||
        preflight.changedPathCount !== event.changedPathCount
      )
        invalid();
      if (selectionBasis === "all") {
        for (const [name, value] of Object.entries(preflight.skippedPathCounts))
          if (event.skippedPathCounts?.[name] !== value) invalid();
      }
      if (dryRun) {
        if (
          changes !== changed ||
          (operation === "format" && previews !== physical)
        )
          invalid();
      } else if (String(written) !== event.writtenPathCount) invalid();
      if (policyTuple) candidates?.update(policyTuple);
      if (candidates?.digest("hex") !== results?.digest("hex")) invalid();
    } else if (preflight || !dryRun) invalid();
    terminal = event;
  }
  return {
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
