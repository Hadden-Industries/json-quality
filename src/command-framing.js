// SPDX-License-Identifier: AGPL-3.0-only
// Reconcile source and record admission without retaining a record inventory.

function validPriorLine(/** @type {*} */ line, /** @type {bigint} */ record) {
  if (typeof line !== "string" || !/^[1-9][0-9]{0,19}$/u.test(line))
    return false;
  const coordinate = BigInt(line);
  return coordinate >= record && coordinate <= 0xffffffffffffffffn;
}

/** Observe framing facts after the event's source and value identities agree. */
export function observeFraming(
  /** @type {*} */ source,
  /** @type {*} */ event,
  /** @type {() => never} */ invalid,
) {
  const phase = event.type === "finding" ? event.phase : undefined;
  const framed = phase === "framing",
    bytes = phase === "bytes",
    expectation = phase === "expectation",
    syntax = phase === "syntax";
  const blank = framed && event.messageId === "blank-json-line",
    empty = framed && event.messageId === "empty-json-lines";
  const fixedLocation =
    bytes || framed || expectation || phase === "presentation";
  if (
    (!source.lines && (event.record !== undefined || framed)) ||
    (framed && !blank && !empty) ||
    (bytes && event.messageId !== "invalid-utf8-or-bom") ||
    ((fixedLocation || syntax) &&
      (event.value !== null ||
        event.ruleId !== null ||
        Object.keys(event.arguments).length !== 0))
  )
    invalid();

  // These findings are emitted for a source or record as a whole. A syntax
  // refusal also owns no token, but records where the parser stopped.
  if (fixedLocation) {
    const line = event.record ?? "1";
    if (
      event.line !== line ||
      event.endLine !== line ||
      event.column !== "1" ||
      event.endColumn !== "1" ||
      (bytes && event.record === "1")
    )
      invalid();
  }

  // An aggregate expectation may close even a byte-rejected source.
  if (expectation) {
    if (event.record !== undefined) invalid();
    source.recordsClosed = true;
    return;
  }
  if (source.recordsClosed) invalid();
  source.parseRejected ||= bytes || framed || syntax;
  if ((bytes && event.record === undefined) || empty) {
    if (source.sawBodyEvidence || event.record !== undefined) invalid();
    source.failedByteAdmission = bytes;
    source.emptyLines = empty;
    source.recordsClosed = true;
    return;
  }
  source.sawBodyEvidence = true;
  if (!source.lines) return;

  if (event.record === undefined) invalid();
  const record = BigInt(event.record);
  const exclusive = blank ? "blank" : bytes ? "bytes" : false;
  const prior =
    event.type === "nfc-key-collision-risk"
      ? event
      : event.ruleId === "json-quality/nfc-strings" &&
          event.messageId === "collision"
        ? event.arguments
        : undefined;
  if (
    record < source.lastRecord ||
    (record === source.lastRecord && (exclusive || source.exclusiveRecord)) ||
    (event.type !== "value" &&
      (BigInt(event.line) < record || BigInt(event.endLine) < record)) ||
    (prior &&
      (!validPriorLine(prior.priorLine, record) ||
        !validPriorLine(prior.priorEndLine, record)))
  )
    invalid();
  source.lastRecord = record;
  source.exclusiveRecord = exclusive;
  if (blank) source.blankRecords++;
  // After whole-stream UTF-8 admission, a local byte rejection is a BOM
  // followed by nonblank content. A standalone BOM is a blank record.
  if (bytes) source.byteRejectedRecords++;
}

/** Validate a terminal against the accumulated framing and parser evidence. */
export function verifyFraming(
  /** @type {*} */ source,
  /** @type {*} */ event,
  /** @type {() => never} */ invalid,
  /** @type {(() => bigint) | undefined} */ stdinRecordCount = undefined,
) {
  const length = BigInt(source.length);
  if (
    event.semanticRulesApplicable !== event.parserComplete ||
    (event.parserComplete && source.parseRejected) ||
    (length === 0n && (event.parserComplete || source.failedByteAdmission))
  )
    invalid();
  if (!source.lines) {
    if (event.recordCount !== undefined) invalid();
    return;
  }
  if (source.failedByteAdmission) {
    if (event.recordCount !== null) invalid();
    return;
  }

  if (typeof event.recordCount !== "string") invalid();
  const records = BigInt(event.recordCount);
  // Adjacent records need an LF. Each record also needs one input byte
  // unless it emitted a blank finding. A final blank needs a byte of
  // whitespace or a final LF to exist at all.
  const finalBlank =
    source.lastRecord === records && source.exclusiveRecord === "blank";
  const minimumBytes =
    2n * records -
    1n -
    source.blankRecords +
    3n * source.byteRejectedRecords +
    (finalBlank ? 1n : 0n);
  if (
    (records === 0n) !== source.emptyLines ||
    (records === 0n) !== (length === 0n) ||
    records < source.lastRecord ||
    records > length ||
    minimumBytes > length ||
    (stdinRecordCount && records !== stdinRecordCount())
  )
    invalid();
}
