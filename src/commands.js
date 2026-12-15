// SPDX-License-Identifier: AGPL-3.0-only
// Public CLI controls project the same schema-owned admission/runtime vocabulary.
import schema from "../schemas/configuration.schema.json" with { type: "json" };
import { resolveExecutionResources } from "./execution-resources.js";
import { transformResources } from "./transform-capabilities.js";

/** Only the explicitly scoped capacity environment contract is admitted. */
function capacityLimitsEnvironment() {
  if (process.env.JSON_QUALITY_LIMITS !== undefined)
    throw new TypeError(
      "Use JSON_QUALITY_CAPACITY_LIMITS; JSON_QUALITY_LIMITS is not supported.",
    );
  return process.env.JSON_QUALITY_CAPACITY_LIMITS;
}

const capacityNames = Object.keys(schema.$defs.capacityLimits.properties),
  runtimeNames = Object.keys(schema.$defs.runtimeControls.properties);
export const limitFlag = (/** @type {*} */ name) =>
  name.replace(
    /[A-Z]/gu,
    (/** @type {*} */ letter) => "-" + letter.toLowerCase(),
  );
export const RESOURCE_OPTIONS = Object.freeze({
  "capacity-limits": { type: "boolean" },
  ...Object.fromEntries(
    capacityNames.map((name) => [limitFlag(name), { type: "string" }]),
  ),
});
export const RUNTIME_OPTIONS = Object.freeze({
  "runtime-controls": { type: "boolean" },
  ...Object.fromEntries(
    runtimeNames.map((name) => [limitFlag(name), { type: "string" }]),
  ),
});
/** Report malformed control JSON without including parser excerpts. */
export function parseCliControlJson(
  /** @type {string | undefined} */ encoded,
  /** @type {string} */ control,
) {
  if (encoded === undefined) return undefined;
  try {
    return JSON.parse(encoded);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    // eslint-disable-next-line preserve-caught-error -- Parser excerpts can contain the supplied control value.
    throw new SyntaxError(`Invalid JSON control. Check ${control}.`);
  }
}

/** Decode one schema resource scalar, including the unlimited sentinel. */
export function resourceValue(
  /** @type {string} */ value,
  /** @type {string} */ flag,
) {
  if (value === "null") return null;
  if (!/^[1-9][0-9]*$/u.test(value) || !Number.isSafeInteger(Number(value)))
    throw new TypeError("Invalid resource control: " + flag);
  return Number(value);
}
function overrides(/** @type {*} */ values, /** @type {*} */ names) {
  const /** @type {Record<string, any>} */ selected = {};
  for (const name of names) {
    const value = values[limitFlag(name)];
    if (value === undefined) continue;
    selected[name] = resourceValue(value, limitFlag(name));
  }
  return selected;
}
export function resourceCliLimits(
  /** @type {*} */ values,
  encoded = capacityLimitsEnvironment(),
) {
  const base = parseCliControlJson(encoded, "JSON_QUALITY_CAPACITY_LIMITS"),
    selected = overrides(values, capacityNames),
    enabled = values["capacity-limits"],
    hasOverrides = Object.keys(selected).length > 0;
  resolveExecutionResources({}, { capacityLimits: base });
  if (
    hasOverrides &&
    (enabled === false || (enabled === undefined && base === false))
  )
    return {
      ...resolveExecutionResources({}, { capacityLimits: false }).admission,
      ...selected,
    };
  if (enabled === false) return false;
  const merged = { ...(typeof base === "object" ? base : {}), ...selected };
  if (enabled === true) return Object.keys(merged).length ? merged : true;
  return hasOverrides ? merged : base;
}
export function runtimeCliControls(
  /** @type {*} */ values,
  encoded = process.env.JSON_QUALITY_RUNTIME_CONTROLS,
) {
  const base = parseCliControlJson(encoded, "JSON_QUALITY_RUNTIME_CONTROLS");
  resolveExecutionResources({}, { runtimeControls: base });
  const selected = overrides(values, runtimeNames),
    enabled = values["runtime-controls"];
  return enabled === false || (enabled === undefined && base === false)
    ? Object.keys(selected).length
      ? {
          ...resolveExecutionResources({}, { runtimeControls: false }).runtime,
          ...selected,
        }
      : false
    : Object.keys(selected).length
      ? { ...(typeof base === "object" ? base : {}), ...selected }
      : enabled === true
        ? typeof base === "object"
          ? base
          : true
        : base;
}

export function resourceCliControls(
  /** @type {*} */ values,
  encoded = process.env.JSON_QUALITY_RUNTIME_CONTROLS,
) {
  const capacityLimits = resourceCliLimits(values),
    runtimeControls = runtimeCliControls(values, encoded);
  resolveExecutionResources({}, { capacityLimits, runtimeControls });
  return { capacityLimits, runtimeControls };
}

/** The same public operations drive discovery, help and dispatch. */
export const COMMANDS = Object.freeze({
  check: "Check a repository, named physical files or stdin.",
  format: "Format strict JSON without changing strings or number tokens.",
  normalize: "Apply NFC to keys and string values, refusing key collisions.",
});
export const CLI_OPTIONS = Object.freeze({
  ...RESOURCE_OPTIONS,
  ...RUNTIME_OPTIONS,
  "transform-controls": { type: "string" },
  "dry-run": { type: "boolean" },
  write: { type: "boolean" },
  all: { type: "boolean" },
  preflight: { type: "string" },
  stdin: { type: "boolean" },
  raw: { type: "boolean" },
  "stdin-filepath": { type: "string" },
  version: { type: "boolean", short: "v" },
  quiet: { type: "boolean" },
  "diagnostic-display-level": { type: "string" },
  root: { type: "string" },
  ndjson: { type: "boolean" },
  contract: { type: "string" },
  "request-id": { type: "string" },
  help: { type: "boolean", short: "h" },
});
export function transformCliControls(/** @type {*} */ values) {
  const option = values["transform-controls"],
    selected =
      option === undefined || option === null
        ? parseCliControlJson(
            process.env.JSON_QUALITY_TRANSFORM_CONTROLS,
            "JSON_QUALITY_TRANSFORM_CONTROLS",
          )
        : parseCliControlJson(option, "--transform-controls");
  transformResources(undefined, selected);
  return selected;
}

/** Give each rejected operation the same synopsis as its contextual help. */
function usage(/** @type {string} */ command) {
  return (
    "Usage: json-quality " +
    command +
    (command === "check"
      ? " [--root PATH] [--all | -- A.json ... | --stdin]"
      : " (--write | --dry-run) [--root PATH] (--all | [--preflight=repository] -- A.json ...)\n       json-quality " +
        command +
        " --stdin [--stdin-filepath A.json] [--raw]")
  );
}

/** Describe scope, delivery and control syntax without inspecting the environment. */
export function commandHelp(
  /** @type {string | undefined} */ command = undefined,
) {
  const writer = command !== "check";
  return [
    ...(command
      ? [
          usage(command),
          COMMANDS[/** @type {keyof typeof COMMANDS} */ (command)],
        ]
      : [
          "Usage: json-quality <" +
            Object.keys(COMMANDS).join("|") +
            "> [options] [-- literal/path.json ...]",
          ...Object.entries(COMMANDS).map(
            ([name, description]) => "  " + name + "  " + description,
          ),
          "Discovery accepts --help (-h), COMMAND --help or --version (-v) alone.",
          "Without arguments this command shows help. json-quality-qualify-git can instead use its environment.",
        ]),
    ...(!command || command === "check"
      ? [
          "Bare check and check --all require a Git repository and include providers, required outputs and freshness.",
          "Use check -- A.json for selected inputs. Explicit checks include paths excluded from discovery.",
          "JSONL and NDJSON support checking only. A selected check does not assess repository-wide obligations.",
          'Example: json-quality check --root . -- "data/my file.json"',
        ]
      : []),
    ...(writer
      ? [
          "Filesystem transforms require --write or --dry-run and exactly one selection, literal files or --all.",
          "Named files use selected preflight, including outside Git. --preflight=repository checks the whole repository and limits effects to those names.",
          "--all requires Git and selects all eligible documents. A protected or excluded named peer refuses the batch.",
          "Preview proposes changes. Write can leave findings. Run check again for a fresh quality verdict.",
          "NFC can change external references even when all keys remain unique.",
          "Example: json-quality " +
            (command ?? "format") +
            " --dry-run -- data.json",
          "Example: json-quality " +
            (command ?? "normalize") +
            " --dry-run --all",
          "--transform-controls JSON or JSON_QUALITY_TRANSFORM_CONTROLS selects writer quotas.",
        ]
      : []),
    "Paths are literal and relative to --root PATH (default cwd). Use the worktree root for Git repairs. No parent policy search or glob expansion.",
    "Use ./data/a.json or .\\data\\a.json on Windows. Quote spaces and put -- before leading hyphens.",
    "--stdin reads piped UTF-8. A virtual --stdin-filepath selects policy-aware stdin without reading or replacing that file.",
    "Unnamed stdin is raw. Use --raw for identity and framing only or --contract JSON. A stdin --root needs a virtual path and excludes --raw.",
    "Human reports use stderr. --quiet and --diagnostic-display-level info|warning|error affect human display only.",
    "--ndjson emits versioned events on stdout. Stdin transforms emit source bytes only. Never redirect output over the input.",
    "Supply --request-id ID for correlation. Require complete output, the applicable final terminal and exit 0. Exit 1 means a quality refusal, 2 an incomplete or invalid operation.",
    "--capacity-limits and --runtime-controls enable controls. --no-capacity-limits and --no-runtime-controls disable the selected quotas.",
    "Capacity controls: " +
      capacityNames
        .map((name) => "--" + limitFlag(name) + " N|null")
        .join(", "),
    "Runtime controls: " +
      runtimeNames.map((name) => "--" + limitFlag(name) + " N|null").join(", "),
    "JSON_QUALITY_CAPACITY_LIMITS and JSON_QUALITY_RUNTIME_CONTROLS supply the same typed controls.",
    "",
  ].join("\n");
}

/** Resolve one operation before a context factory or any input reader runs. */
export function admitCommand(
  /** @type {string} */ command,
  /** @type {*} */ values,
  /** @type {string[]} */ files,
  terminated = false,
) {
  const has = (/** @type {string} */ name) => values[name] !== undefined;
  const fail = (/** @type {string} */ message) => {
    throw new TypeError(message + "\n" + usage(command));
  };
  const writer = command !== "check";
  if (
    has("diagnostic-display-level") &&
    !["info", "warning", "error"].includes(values["diagnostic-display-level"])
  )
    fail("--diagnostic-display-level must be info, warning or error.");
  if (values.ndjson && (has("quiet") || has("diagnostic-display-level")))
    fail("Display controls cannot be combined with --ndjson.");
  if (has("root") && !values.root.trim())
    fail("Supply a nonempty --root path.");
  if (has("request-id") && !values["request-id"].trim())
    fail("Supply a nonempty request ID.");
  if (
    !writer &&
    (has("write") ||
      has("dry-run") ||
      has("transform-controls") ||
      has("preflight"))
  )
    fail(
      "Write, preview, preflight and transform controls apply only to format or normalize.",
    );
  if (values.stdin) {
    if (files.length || terminated || values.all || has("preflight"))
      fail("--stdin accepts one input and no filesystem selectors.");
    if (values.write || values["dry-run"] || (writer && values.ndjson))
      fail(
        "Stdin transforms output source only. Remove --write, --dry-run and --ndjson.",
      );
    if (has("root") && (!has("stdin-filepath") || values.raw))
      fail("Policy-aware stdin requires --stdin-filepath and excludes --raw.");
    if (has("contract") && !values.raw)
      fail("--contract requires explicit --raw input.");
    return values.raw || !has("stdin-filepath") ? "raw" : "virtual";
  }
  if (has("stdin-filepath") || has("contract") || values.raw)
    fail("--stdin-filepath, --raw and --contract require --stdin.");
  if (values.all && (files.length || terminated || has("preflight")))
    fail("--all cannot be combined with names, -- or --preflight.");
  if (has("preflight") && (values.preflight !== "repository" || !files.length))
    fail("Use --preflight=repository with named files only.");
  if (writer && Boolean(values.write) === Boolean(values["dry-run"]))
    fail("Filesystem transforms require exactly one of --write and --dry-run.");
  if (writer && !files.length && !values.all)
    fail("Supply literal files or explicitly select --all.");
  return files.length && !has("preflight") ? "selected" : "repository";
}
