// SPDX-License-Identifier: AGPL-3.0-only
// Bind byte-oriented preview changes to the earlier UTF-16 token evidence.
const perPage = 32n;
export function ordinaryNfcFinding(/** @type {*} */ event) {
  return (
    event.type === "finding" &&
    event.phase === "lint" &&
    event.ruleId === "json-quality/nfc-strings" &&
    event.messageId === "unnormalized"
  );
}

/** Reserve the page and its index before accepting its first token. */
export function tokenReservation(
  /** @type {*} */ source,
  /** @type {*} */ event,
) {
  return source?.retainSpans &&
    ordinaryNfcFinding(event) &&
    source.nfcCount % perPage === 0n
    ? 1280n
    : 0n;
}

export function observeNfcFinding(
  /** @type {*} */ source,
  /** @type {*} */ event,
  /** @type {bigint} */ value,
  /** @type {() => never} */ invalid,
) {
  const line = BigInt(event.line),
    column = BigInt(event.column),
    end = BigInt(event.endColumn);
  const prior = source.lastNfc;
  // A JSON string spans a single physical line. An empty string is NFC.
  // Even the shortest spelling needs two quotes and a non-ASCII scalar.
  if (
    event.line !== event.endLine ||
    end < column + 3n ||
    line - 1n + column - 1n + (end - column === 3n ? 4n : end - column) >
      BigInt(source.length) ||
    (prior &&
      (value <= prior.value ||
        (event.record === prior.record &&
          (line < prior.line || (line === prior.line && column <= prior.end)))))
  )
    invalid();
  source.lastNfc = { value, record: event.record, line, end };
  if (source.retainSpans) {
    const pages = (source.spans ??= []);
    const slot = Number(source.nfcCount % perPage) * 3;
    if (slot === 0) pages.push(new BigUint64Array(Number(perPage) * 3));
    const page = pages.at(-1);
    page[slot] = line;
    page[slot + 1] = column;
    page[slot + 2] = end;
  }
  source.nfcCount++;
}

export function observeNfcChange(
  /** @type {*} */ candidate,
  /** @type {*} */ event,
  /** @type {() => never} */ invalid,
) {
  const index = candidate.observedSpans;
  if (index >= candidate.nfcCount || !candidate.spans) invalid();
  const /** @type {BigUint64Array} */ page =
      candidate.spans[Number(index / perPage)];
  const slot = Number(index % perPage) * 3;
  const line = page[slot],
    column = page[slot + 1],
    endColumn = page[slot + 2];
  const offset = BigInt(event.sourceByteOffset),
    raw = BigInt(event.rawByteLength),
    decoded = BigInt(event.decodedByteLength),
    normalized = BigInt(event.normalizedByteLength);
  const previousLine = BigInt(candidate.previousLine ?? 1n);
  const sameLine = line === previousLine;
  const gap = sameLine
    ? column - BigInt(candidate.previousColumn ?? 1n)
    : line - previousLine + column - 1n;
  const prefix = offset - candidate.spanEnd;
  const width = endColumn - column;
  // One UTF-16 unit occupies one to three source bytes. CRLF and skipped
  // line contents can increase a cross-line gap. Escaping a decoded byte
  // costs at most six bytes, and never shrinks the raw spelling.
  if (
    prefix < gap ||
    (sameLine && prefix > 3n * gap) ||
    raw < width ||
    raw > 3n * (width - 2n) + 2n ||
    offset + raw > BigInt(candidate.length) ||
    decoded < 2n ||
    normalized === 0n ||
    raw < decoded + 2n ||
    raw > 6n * decoded + 2n ||
    event.decodedSha256 === event.normalizedSha256
  )
    invalid();
  candidate.spanEnd = offset + raw;
  candidate.previousLine = line;
  candidate.previousColumn = endColumn;
  candidate.observedSpans++;
}
