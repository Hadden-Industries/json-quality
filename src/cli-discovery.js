// SPDX-License-Identifier: AGPL-3.0-only
// Discovery is metadata-only. Operational validation precedes context and input.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { assertRepositoryPath } from "./paths.js";
import { jsonSourceFormat } from "./json-paths.js";
import { resolveExecutionResources } from "./execution-resources.js";
import {
  CLI_OPTIONS,
  RESOURCE_OPTIONS,
  RUNTIME_OPTIONS,
  COMMANDS,
  commandHelp,
  admitCommand,
  resourceCliControls,
  resourceValue,
  transformCliControls,
} from "./commands.js";

/** Only the two quota groups support negative boolean flags. */
const negativeOptions = new Set([
  "--no-capacity-limits",
  "--no-runtime-controls",
]);

export function packageVersion() {
  return (
    JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ).version + "\n"
  );
}

/** Retain native token boundaries even on malformed requests. This lets
 * failure delivery distinguish a switch from a consumed value or a literal. */
function tokenize(/** @type {string[]} */ args, /** @type {*} */ options) {
  return parseArgs({
    args,
    options,
    allowPositionals: true,
    allowNegative: true,
    tokens: true,
    strict: false,
  });
}

/** Check the typed declarations against the same tokens used for delivery.
 * With native strict mode, an unknown option would discard those boundaries. */
function requireOptions(
  /** @type {ReturnType<typeof tokenize>} */ parsed,
  /** @type {*} */ options,
  allowPositionals = true,
) {
  const seen = new Set();
  for (const token of parsed.tokens) {
    if (token.kind !== "option") {
      if (!allowPositionals)
        throw new TypeError("Unexpected qualification operand or terminator.");
      continue;
    }
    const { name, rawName, value } = token;
    if (
      !Object.hasOwn(options, name) ||
      (rawName.startsWith("--no-") && !negativeOptions.has(rawName))
    )
      throw new TypeError("Unknown option " + rawName + ".");
    if (seen.has(name))
      throw new TypeError("Repeated option --" + name + ". Supply it once.");
    seen.add(name);
    if (options[name].type === "boolean") {
      if (value !== undefined)
        throw new TypeError("Unexpected value for " + rawName + ".");
    } else if (
      typeof value !== "string" ||
      !value ||
      !value.isWellFormed() ||
      (!token.inlineValue && value.startsWith("-") && value !== "-")
    )
      throw new TypeError(
        "Supply a value for " + rawName + ". Use = for a leading hyphen.",
      );
  }
  return parsed;
}

/** Qualification shares the main command's syntactic admission. */
export function parseCliArguments(
  /** @type {string[]} */ args,
  /** @type {*} */ options,
  allowPositionals = true,
  /** @type {(parsed:ReturnType<typeof tokenize>)=>void} */ onTokens = () => {},
) {
  const parsed = tokenize(args, options);
  onTokens(parsed);
  return requireOptions(parsed, options, allowPositionals);
}

/** Recover only an unambiguous correlation token before admission. A string
 * option consumes its following value even if that value resembles a switch. */
export function cliRequestId(
  /** @type {ReturnType<typeof tokenize>} */ parsed,
) {
  const ids = parsed.tokens.filter(
    (token) => token.kind === "option" && token.name === "request-id",
  );
  const id = ids.length === 1 ? ids[0] : undefined;
  if (
    id?.kind === "option" &&
    id.value?.trim() &&
    id.value.isWellFormed() &&
    (id.inlineValue || !id.value.startsWith("-") || id.value === "-")
  )
    return id.value;
}

/** Invalid resource authority never relaxes the independent failure allowance. */
export function failureCliResources(
  /** @type {string[]} */ args,
  /** @type {*} */ options = CLI_OPTIONS,
  /** @type {ReturnType<typeof tokenize>} */ parsed = tokenize(args, options),
) {
  const tokens = parsed.tokens.filter(
    (token) =>
      token.kind === "option" &&
      (negativeOptions.has(token.rawName) ||
        (Object.hasOwn(options, token.name) &&
          (Object.hasOwn(RESOURCE_OPTIONS, token.name) ||
            Object.hasOwn(RUNTIME_OPTIONS, token.name)))),
  );
  requireOptions({ ...parsed, tokens }, options);
  return resourceCliControls(parsed.values);
}

/** Keep valid finite reporting limits even if another option invalidated the
 * profile. An ambiguous control cannot enable unlimited failure output. */
export function failureBudget(
  /** @type {string[]} */ args,
  /** @type {*} */ options = CLI_OPTIONS,
  /** @type {ReturnType<typeof tokenize>} */ parsed = tokenize(args, options),
) {
  try {
    return resolveExecutionResources(
      {},
      failureCliResources(args, options, parsed),
    );
  } catch {
    // A bare affirmative switch can restore defaults over a disabled ambient
    // group. Only the valid profile above can grant an explicit disable.
    const /** @type {Record<string, boolean>} */ enabled = {};
    for (const token of parsed.tokens)
      if (
        token.kind === "option" &&
        token.value === undefined &&
        Object.hasOwn(options, token.name) &&
        (token.rawName === "--capacity-limits" ||
          token.rawName === "--runtime-controls")
      )
        enabled[token.name] = true;
    let base = resolveExecutionResources();
    try {
      base = resolveExecutionResources({}, resourceCliControls(enabled));
    } catch {
      /* Invalid ambient controls cannot authorize higher limits. */
    }
    const { admission, runtime } = base;
    for (const token of parsed.tokens) {
      if (
        token.kind !== "option" ||
        typeof token.value !== "string" ||
        !Object.hasOwn(options, token.name)
      )
        continue;
      const { name, value } = token;
      if (!["max-tool-output-bytes", "max-check-time-ms"].includes(name))
        continue;
      let limit;
      try {
        limit = resourceValue(value, name);
      } catch {
        continue;
      }
      if (limit === null) continue;
      if (name === "max-tool-output-bytes")
        admission.maxToolOutputBytes = Math.min(
          admission.maxToolOutputBytes ?? limit,
          limit,
        );
      else
        runtime.maxCheckTimeMs = Math.min(
          runtime.maxCheckTimeMs ?? limit,
          limit,
        );
    }
    return resolveExecutionResources(
      {},
      { capacityLimits: admission, runtimeControls: runtime },
    );
  }
}

/** CLI conveniences stop here. SDK and evidence identities remain canonical. */
function literal(/** @type {string} */ input, writer = false) {
  let path = process.platform === "win32" ? input.replaceAll("\\", "/") : input;
  if (path.startsWith("./")) path = path.slice(2);
  if (!path || !path.isWellFormed())
    throw new TypeError("Invalid literal path encoding.");
  try {
    assertRepositoryPath(path);
  } catch (cause) {
    throw new TypeError(
      "Invalid repository-relative path. Supply literal root-relative names without parent segments.",
      { cause },
    );
  }
  if (jsonSourceFormat(path) !== "json" && writer)
    throw new TypeError("JSONL and NDJSON support checking only.");
  return path;
}

/** Resolve an invocation to exactly one command, input and preflight scope. */
export function discoverCli(
  /** @type {string[]} */ args,
  /** @type {(parsed:ReturnType<typeof tokenize>)=>void} */ onTokens = () => {},
) {
  let parsed;
  try {
    parsed = parseCliArguments(args, CLI_OPTIONS, true, onTokens);
  } catch (error) {
    throw new TypeError(
      String(error instanceof Error ? error.message : error) +
        "\n" +
        commandHelp().split("\n")[0] +
        "\nUse json-quality COMMAND --help for accepted options.",
      { cause: error },
    );
  }
  const /** @type {Record<string, any>} */ values = parsed.values;
  const [command, ...operands] = parsed.positionals;
  if (!args.length)
    return { command, values, positionals: [], discovery: commandHelp() };
  if (command !== undefined && !Object.hasOwn(COMMANDS, command)) {
    const guidance =
      command === "check-files"
        ? "Use check -- A.json or check --stdin --stdin-filepath A.json."
        : command === "check-source"
          ? "Use check --stdin or check --stdin --raw --contract JSON."
          : "Use json-quality --help to choose a command.";
    throw new TypeError(
      "Unknown command " + JSON.stringify(command) + ". " + guidance,
    );
  }
  if (values.help || values.version) {
    if (
      !(args.length === 1 && parsed.tokens.length === 1) &&
      !(
        values.help &&
        args.length === 2 &&
        command &&
        args[0] === command &&
        ["-h", "--help"].includes(args[1])
      )
    )
      throw new TypeError("Use --help, COMMAND --help or --version alone.");
    return {
      command,
      values,
      positionals: [],
      discovery: values.version ? packageVersion() : commandHelp(command),
    };
  }
  if (
    !command ||
    parsed.tokens.find((t) => t.kind !== "option")?.kind !== "positional"
  )
    throw new TypeError(
      "Choose a command first.\n" + commandHelp().split("\n")[0],
    );
  const delimiter = parsed.tokens.find(
    (token) => token.kind === "option-terminator",
  );
  if (delimiter && delimiter.index === args.length - 1)
    throw new TypeError("Empty selection after --. Supply literal files.");
  const route = admitCommand(command, values, operands, Boolean(delimiter));
  const writer = command !== "check";
  const positionals = operands.map((path) => literal(path, writer));
  if (new Set(positionals).size !== positionals.length)
    throw new TypeError("Duplicate literal file path.");
  if (values["stdin-filepath"] !== undefined)
    values["stdin-filepath"] = literal(values["stdin-filepath"], writer);
  const controls = resourceCliControls(values),
    transformControls = writer ? transformCliControls(values) : undefined;
  return { command, values, positionals, route, controls, transformControls };
}
