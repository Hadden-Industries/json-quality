// SPDX-License-Identifier: AGPL-3.0-only
// A command verdict belongs to one correlated, completely delivered stream.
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

/** Check streaming evidence against the caller's original request. Keep
 * counters and one source identity, never a repository-sized event collection.
 * The producer calls accept after validation and before delivery. A consumer
 * must also reconcile the real child status and EOF through finish. */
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
  const repair = operation === "format" || operation === "normalize";
  const raw = kind === "stdin" && policy === "explicit-contract";
  const full = kind === "repository" || kind === "immutable-git-json";
  const first = full ? "execution" : raw ? "source" : "selection";
  const count =
    kind === "stdin" ? "1" : files?.length ? String(files.length) : undefined;
  const targets = repair && files?.length ? new Set(files) : undefined;
  const preview =
    operation === "normalize"
      ? "normalization-preview-terminal"
      : "format-preview-terminal";
  const invalid = () => {
    finished = true;
    throw new Error("Incomplete or contradictory command evidence.");
  };
  let opened = false,
    repositoryDone = false,
    finished = false,
    /** @type {any} */ source,
    /** @type {any} */ preflight,
    /** @type {any} */ terminal,
    /** @type {string|undefined} */ previousWrite,
    /** @type {string|undefined} */ previousPreview,
    sources = 0n,
    candidates = 0n,
    written = 0n,
    previews = 0n,
    changes = 0n;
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
  function accept(/** @type {*} */ event) {
    assertJsonQualityEvent(event);
    if (finished || terminal || event.requestId !== requestId) invalid();
    if (event.type === "failure") {
      if (event.operation !== undefined) checkScope(event);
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
        event.type === "execution-terminal" &&
        event.inventoryMemberCount !== String(sources)
      )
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
    if (event.type === "source") {
      if (
        source ||
        preflight ||
        (repositoryDone && event.scope !== "candidate")
      )
        invalid();
      if (event.scope === "candidate" && (!repair || (full && !repositoryDone)))
        invalid();
      if (kind === "stdin") checkScope(event);
      else if (event.operationScope) invalid();
      if (
        kind === "selected-files" &&
        event.scope !== "candidate" &&
        event.path !== files[Number(sources)]
      )
        invalid();
      source = event;
      return;
    }
    if (event.type === "terminal") {
      if (kind === "stdin") checkScope(event);
      else if (event.operationScope) invalid();
      if (
        !source ||
        source.source.referenceId !== event.source.referenceId ||
        source.source.sha256 !== event.sourceSha256 ||
        source.path !== event.path ||
        (source.scope ?? "source") !== (event.scope ?? "source") ||
        !event.diagnosticsComplete
      )
        invalid();
      if (source.scope === "candidate") candidates++;
      else sources++;
      source = undefined;
      if (raw) {
        terminal = event;
      }
      return;
    }
    if (
      event.type === "execution-terminal" ||
      event.type === "selection-terminal"
    ) {
      checkScope(event);
      if (
        source ||
        repositoryDone ||
        event.type !== (full ? "execution-terminal" : "selection-terminal")
      )
        invalid();
      if (!full && event.completedSourceCount !== String(sources)) invalid();
      if (full) repositoryDone = true;
      if (!repair) terminal = event;
      else if (!full) invalid();
      return;
    }
    if (
      event.type === "write-preflight" ||
      event.type === "write-terminal" ||
      event.type === "write-failure" ||
      event.type === preview
    ) {
      checkScope(event);
      if (!repair || source || (full && !repositoryDone)) invalid();
      if (kind === "selected-files" && String(sources) !== count) invalid();
      if (event.type === "write-failure") {
        if (
          event.writtenPathCount !== String(written) ||
          (event.uncertainPath &&
            targets &&
            !targets.has(event.uncertainPath)) ||
          Boolean(preflight) !== event.preflightComplete
        )
          invalid();
        terminal = event;
        return;
      }
      if (event.type === "write-preflight") {
        if (
          preflight ||
          (count !== undefined && count !== event.selectedPathCount) ||
          candidates < BigInt(event.selectedPathCount)
        )
          invalid();
        preflight = event;
        return;
      }
      if (dryRun !== (event.type === preview)) invalid();
      if (event.preflightComplete) {
        if (
          !preflight ||
          preflight.selectedPathCount !== event.selectedPathCount ||
          preflight.changedPathCount !== event.changedPathCount
        )
          invalid();
        if (selectionBasis === "all") {
          for (const [name, value] of Object.entries(
            preflight.skippedPathCounts,
          ))
            if (event.skippedPathCounts?.[name] !== value) invalid();
        }
        if (dryRun) {
          if (
            String(changes) !== event.changedPathCount ||
            (operation === "format" &&
              String(previews) !== event.selectedPathCount)
          )
            invalid();
        } else if (String(written) !== event.writtenPathCount) invalid();
      } else if (preflight) invalid();
      terminal = event;
      return;
    }
    if (event.type === "written") {
      if (
        !preflight ||
        dryRun ||
        event.operation !== operation ||
        (targets && !targets.has(event.path)) ||
        previousWrite === ".json-quality.json" ||
        (previousWrite !== undefined &&
          event.path !== ".json-quality.json" &&
          Buffer.compare(Buffer.from(previousWrite), Buffer.from(event.path)) >=
            0)
      )
        invalid();
      previousWrite = event.path;
      if (++written > BigInt(preflight.changedPathCount)) invalid();
      return;
    }
    if (
      event.type === "format-preview-change" ||
      event.type === "normalization-preview-change"
    ) {
      if (
        !dryRun ||
        event.operation !== operation ||
        !repair ||
        source ||
        (targets && !targets.has(event.path))
      )
        invalid();
      if (event.type === "format-preview-change") {
        if (
          !preflight ||
          operation !== "format" ||
          (previousPreview !== undefined &&
            Buffer.compare(
              Buffer.from(previousPreview),
              Buffer.from(event.path),
            ) >= 0)
        )
          invalid();
        if (event.changed) changes++;
        previews++;
      } else {
        if (operation !== "normalize" || preflight) invalid();
        if (event.path !== previousPreview) changes++;
      }
      previousPreview = event.path;
      return;
    }
    if (
      ["value", "finding", "nfc-key-collision-risk"].includes(event.type) &&
      (!source || source.source.referenceId !== event.source.referenceId)
    )
      invalid();
    if (
      preflight ||
      (repositoryDone &&
        event.type !== "finding" &&
        event.type !== "value" &&
        event.type !== "nfc-key-collision-risk")
    )
      invalid();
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
