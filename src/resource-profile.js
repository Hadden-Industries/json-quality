// SPDX-License-Identifier: AGPL-3.0-only
// Closed, caller-owned quota selections over schema-projected default profiles.
import schema from "../schemas/configuration.schema.json" with { type: "json" };
import { readControlOptions } from "./control-snapshot.js";

const /** @type {Record<string, any>} */ definitions = structuredClone(
    schema.$defs,
  );
export function resourceDefaults(/** @type {string} */ name) {
  return Object.freeze(
    Object.fromEntries(
      Object.entries(definitions[name].properties).map(([key, rule]) => [
        key,
        rule.default,
      ]),
    ),
  );
}

/** Null is the only unlimited sentinel; representation failures remain errors. */
export function exceedsQuota(/** @type {*} */ value, /** @type {*} */ maximum) {
  return maximum !== null && value > maximum;
}
export function minimumQuota(/** @type {(number | null)[]} */ ...values) {
  const finite = values.filter((value) => value !== null);
  return finite.length ? Math.min(...finite) : null;
}

export function resolveResourceProfile(
  /** @type {Record<string, number>} */ defaults,
  /** @type {*} */ policy,
  /** @type {*} */ invocation,
) {
  const safeProfile = (/** @type {*} */ value) => {
    if (value === undefined || typeof value === "boolean") return value;
    return readControlOptions(value, Object.keys(defaults));
  };
  policy = safeProfile(policy);
  invocation = safeProfile(invocation);
  for (const value of [policy, invocation]) {
    if (value === undefined || typeof value === "boolean") continue;
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      Object.entries(value).some(
        ([name, selected]) =>
          !Object.hasOwn(defaults, name) ||
          (selected !== null &&
            (!Number.isSafeInteger(selected) || selected < 1)),
      )
    )
      throw new TypeError("Invalid resource quota profile.");
  }
  const unlimited = () =>
    Object.fromEntries(Object.keys(defaults).map((name) => [name, null]));
  const selected =
    policy === false
      ? unlimited()
      : {
          ...defaults,
          ...(typeof policy === "object" ? policy : {}),
        };
  if (invocation === false) return unlimited();
  if (invocation === true)
    return {
      ...defaults,
      ...(typeof policy === "object" ? policy : {}),
    };
  return { ...selected, ...(typeof invocation === "object" ? invocation : {}) };
}

// Native quota refusals and their JavaScript counterparts share control IDs.
// Match only those IDs. A filename or free-form diagnostic has no authority.
const capacityCodes = new Set([
  "capacity-exhausted",
  "rewrite-capacity",
  "selected-source-capacity",
  "diagnostic-capacity",
  "source-byte-capacity",
  "source-count-capacity",
  "logical-count-capacity",
  "total-source-byte-capacity",
  "policy-byte-capacity",
  "policy-control-object-capacity",
  "request-byte-capacity",
  "request-path-capacity",
  "request-id-capacity",
  "source-contract-capacity",
  "record-capacity",
  "census-file-capacity",
  "census-logical-capacity",
  "census-path-capacity",
  "check-time-capacity",
  "managed-memory-capacity",
  "control-memory-target",
  "managed-target",
  "temporary-quota",
  "temporary-reservation",
  "nesting-depth-capacity",
  "native-tool-output-capacity",
  "native-output-byte-capacity",
  "native-response-byte-capacity",
  "git-output-byte-capacity",
  "git-time-capacity",
  "cli-output-byte-capacity",
  "control-state-budget",
  "materialization-budget",
  "materialization-capacity",
  "transform-workspace-capacity",
  "transform-source-capacity",
  "transform-change-capacity",
  "transform-output-capacity",
]);
/** Classify an actual owner code without searching exception text. */
export function isCapacityCode(/** @type {string} */ code) {
  return capacityCodes.has(code);
}
/** Preserve a quota's stable identity through CLI and SDK delivery. */
export function capacityError(/** @type {string} */ code) {
  return Object.assign(new Error(code), { code });
}
