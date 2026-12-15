// SPDX-License-Identifier: AGPL-3.0-only
// Bind byte-oriented preview changes to the earlier UTF-16 token evidence.
import { createHash } from "node:crypto";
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
    line -
      1n +
      column -
      1n +
      (end - column < 8n ? end - column + 1n : end - column) >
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

// Each literal non-ASCII UTF-16 unit contributes at most two extra UTF-8
// bytes. The remaining units can save one byte per two-unit short escape,
// or three to five per six-unit Unicode escape. With no literal non-ASCII
// byte, at least one escape must decode to a non-ASCII scalar.
function possibleLengths(
  /** @type {bigint} */ width,
  /** @type {bigint} */ raw,
  /** @type {bigint} */ decoded,
) {
  const extra = raw - width;
  const free = width - 2n - (extra + 1n) / 2n;
  const saved = raw - 2n - decoded;
  const escapes = free / 6n;
  return (
    extra >= 0n &&
    free >= 0n &&
    saved >= 0n &&
    (extra !== 0n || (escapes > 0n && saved >= 3n)) &&
    saved <= 2n * escapes + free / 2n - (extra === 0n ? 1n : 0n)
  );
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
    !possibleLengths(width, raw, decoded) ||
    event.decodedSha256 === event.normalizedSha256
  )
    invalid();
  if (event.valueKind === "key") {
    const slash = event.pointer.lastIndexOf("/");
    if (slash < 0) invalid();
    const key = event.pointer
      .slice(slash + 1)
      .replaceAll("~1", "/")
      .replaceAll("~0", "~");
    if (
      BigInt(Buffer.byteLength(key)) !== decoded ||
      createHash("sha256").update(key).digest("hex") !== event.decodedSha256
    )
      invalid();
  }
  // Non-token regions are byte-for-byte unchanged. Each serialized string
  // adds two quotes and zero, one or five escape bytes per decoded byte.
  candidate.minimumSize += normalized + 2n - raw;
  candidate.normalizedBytes += normalized;
  // NFC cannot introduce a quote, backslash or control. Mandatory escaping
  // in the replacement was already necessary in the original spelling.
  candidate.escapeBudget += raw - 2n - decoded;
  candidate.spanEnd = offset + raw;
  candidate.previousLine = line;
  candidate.previousColumn = endColumn;
  candidate.observedSpans++;
}

/** JSON.stringify uses a two-byte short escape or a six-byte Unicode escape
 * for a single escaped control. Use as many five-byte increments as possible
 * to find the minimum number of escaped bytes needed by the whole candidate. */
export function possibleNfcSize(/** @type {*} */ candidate) {
  const extra = BigInt(candidate.candidateSize) - BigInt(candidate.minimumSize);
  return (
    extra >= 0n &&
    extra <= candidate.escapeBudget &&
    extra / 5n + (extra % 5n) <= candidate.normalizedBytes
  );
}
