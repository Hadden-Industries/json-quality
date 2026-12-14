// SPDX-License-Identifier: AGPL-3.0-only
// Write permission is stricter than explicit read permission.
import { isJsonLinesPath } from "./json-paths.js";

/** Explain a local, policy-owned refusal without querying Git or a provider.
 * Callers separately establish physical membership, spelling, exclusions and
 * provider authority. Ancestor rules deliberately use untracked semantics. */
export function localProtection(
  /** @type {string} */ path,
  /** @type {*} */ contract,
  /** @type {(directory:string)=>any} */ directoryContract,
  /** @type {string} */ operation,
) {
  if (isJsonLinesPath(path)) return "stream";
  if (
    contract.allowSourceRewrites !== true ||
    contract.excludeUntrackedSources ||
    contract.expected ||
    contract.formatContract !== "prettier-json"
  )
    return "protected";
  if (
    operation === "normalize" &&
    (contract.normalization !== "NFC" || contract.nfcExemptStringValues?.length)
  )
    return "preserved";
  for (
    let slash = path.indexOf("/");
    slash >= 0;
    slash = path.indexOf("/", slash + 1)
  ) {
    if (directoryContract(path.slice(0, slash + 1)).excludeUntrackedSources)
      return "protected";
  }
  return null;
}
