#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto";
import { isMainModule } from "./module-entry.js";
import {
  RESOURCE_OPTIONS,
  RUNTIME_OPTIONS,
  resourceCliControls,
} from "./commands.js";
import {
  cliRequestId,
  packageVersion,
  parseCliArguments,
  failureBudget,
} from "./cli-discovery.js";
import { resolveExecutionResources } from "./execution-resources.js";
import { createExecutionDeadline } from "./execution-deadline.js";

const qualificationOptions = {
  ...RESOURCE_OPTIONS,
  ...RUNTIME_OPTIONS,
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
  "request-id": { type: "string" },
  "trusted-root": { type: "string" },
  "candidate-root": { type: "string" },
  "trusted-commit-id": { type: "string" },
  "candidate-commit-id": { type: "string" },
};

/** Stream immutable Git NDJSON with backpressure and a final cleaned-up verdict.
 * Output failure, cancellation or missing execution-terminal returns 2. The
 * source-only scope is declared in execution events; no candidate code runs.
 */
export async function runJsonQualificationCli(/** @type {*} */ args) {
  let parsed,
    /** @type {ReturnType<typeof parseCliArguments> | undefined} */ tokens;
  const usage =
    "Usage: json-quality-qualify-git --trusted-root PATH --candidate-root PATH --trusted-commit-id COMMIT --candidate-commit-id COMMIT\n";
  try {
    parsed = parseCliArguments(args, qualificationOptions, false, (value) => {
      tokens = value;
    });
    const /** @type {Record<string, any>} */ values = parsed.values;
    if ((values.help || values.version) && parsed.tokens.length !== 1)
      throw new TypeError("Use --help or --version alone.");
    const environmentKeys = [
      "JSON_QUALITY_TRUSTED_ROOT",
      "JSON_QUALITY_CANDIDATE_ROOT",
      "JSON_QUALITY_TRUSTED_COMMIT_ID",
      "JSON_QUALITY_CANDIDATE_COMMIT_ID",
      "JSON_QUALITY_TRUSTED_SHA",
      "JSON_QUALITY_CANDIDATE_SHA",
    ];
    if (
      values.help ||
      values.version ||
      (!args.length &&
        !environmentKeys.some((name) => process.env[name] !== undefined))
    ) {
      const text = values.version
        ? packageVersion()
        : usage +
          "Checks immutable Git JSON under trusted commit policy; emits versioned NDJSON.\n" +
          "No candidate scripts, installs, native/logical providers or domain validation.\n" +
          "Discovery: --help (-h), --version (-v). --request-id ID identifies events.\n" +
          "With no arguments, qualification runs when supplied by JSON_QUALITY_TRUSTED_ROOT, JSON_QUALITY_CANDIDATE_ROOT, JSON_QUALITY_TRUSTED_COMMIT_ID and JSON_QUALITY_CANDIDATE_COMMIT_ID.\n" +
          "Resource options: " +
          Object.keys({ ...RESOURCE_OPTIONS, ...RUNTIME_OPTIONS })
            .map((name) => "--" + name)
            .join(", ") +
          "\n" +
          "--no-capacity-limits and --no-runtime-controls disable quotas; individual controls accept N|null.\n";
      await new Promise((done, reject) => {
        const failed = (/** @type {*} */ error) => reject(error);
        process.stdout.once("error", failed);
        process.stdout.write(text, (error) => {
          if (error) {
            // The stream's error event may follow its callback. Keep the
            // one-time listener installed for that event on a failed sink.
            reject(error);
          } else {
            process.stdout.removeListener("error", failed);
            done(undefined);
          }
        });
      });
      return 0;
    }
  } catch (error) {
    const { writeCliFailure } = await import("./cli-failure.js");
    const resources = failureBudget(args, qualificationOptions, tokens);
    await writeCliFailure(
      new Error(
        String(error instanceof Error ? error.message : error) + "\n" + usage,
      ),
      {
        requestId: (tokens && cliRequestId(tokens)) ?? randomUUID(),
        resources,
      },
    );
    return 2;
  }
  let /** @type {*} */ qualifyGitJsonSources,
    /** @type {*} */ encodeNativeControl,
    /** @type {*} */ commandEvidence,
    /** @type {*} */ outcomeExit,
    /** @type {*} */ evidence;
  const caller = new AbortController(),
    failureCaller = new AbortController(),
    began = performance.now(),
    interrupt = () => {
      const error = new Error("Qualification interrupted.");
      caller.abort(error);
      failureCaller.abort(error);
    },
    outputError = (/** @type {*} */ error) => {
      outputFailed = true;
      caller.abort(error);
    };
  let requestId = randomUUID(),
    signal = caller.signal,
    outputBytes = 0n,
    /** @type {any} */ maximumOutput = null,
    /** @type {any} */ deadline,
    /** @type {any} */ failureResources = failureBudget(
      args,
      qualificationOptions,
      tokens,
    ),
    outputFailed = false,
    exitCode,
    delivered = false,
    terminal;
  process.stdout.on("error", outputError);
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  const write = async (/** @type {*} */ bytes) => {
      signal.throwIfAborted();
      await new Promise((done, reject) => {
        const abort = () => {
          reject(signal.reason);
          process.stdout.destroy();
        };
        signal.addEventListener("abort", abort, { once: true });
        process.stdout.write(bytes, (error) => {
          signal.removeEventListener("abort", abort);
          if (error) reject(error);
          else done(undefined);
        });
      }).catch((error) => {
        outputError(error);
        throw error;
      });
    },
    emit = async (/** @type {*} */ event) => {
      evidence.accept(event);
      const bytes = Buffer.concat([
        encodeNativeControl(
          event,
          maximumOutput === null ? null : Number(maximumOutput),
        ),
        Buffer.from("\n"),
      ]);
      outputBytes += BigInt(bytes.length);
      if (maximumOutput !== null && outputBytes > BigInt(maximumOutput))
        throw new Error("cli-output-byte-capacity");
      await write(bytes);
    };
  try {
    const /** @type {Record<string, any>} */ values = parsed.values;
    requestId = values["request-id"] ?? requestId;
    const controls = resourceCliControls(values),
      resources = resolveExecutionResources({}, controls);
    failureResources = resources;
    [
      { qualifyGitJsonSources },
      { encodeNativeControl },
      { commandEvidence, outcomeExit },
    ] = await Promise.all([
      import("./qualification.js"),
      import("./native-control.js"),
      import("./command-result.js"),
    ]);
    if (
      process.env.JSON_QUALITY_TRUSTED_SHA !== undefined ||
      process.env.JSON_QUALITY_CANDIDATE_SHA !== undefined
    )
      throw new TypeError(
        "Use JSON_QUALITY_TRUSTED_COMMIT_ID and JSON_QUALITY_CANDIDATE_COMMIT_ID.",
      );
    maximumOutput = resources.wire.admission.maxToolOutputBytes;
    deadline = createExecutionDeadline(
      resources.runtime.maxCheckTimeMs,
      [caller.signal],
      { began },
    );
    signal = deadline.signal;
    const subject = {
      ...controls,
      signal,
      requestId,
      trustedRoot:
        values["trusted-root"] ?? process.env.JSON_QUALITY_TRUSTED_ROOT,
      candidateRoot:
        values["candidate-root"] ?? process.env.JSON_QUALITY_CANDIDATE_ROOT,
      trustedCommitId:
        values["trusted-commit-id"] ??
        process.env.JSON_QUALITY_TRUSTED_COMMIT_ID,
      candidateCommitId:
        values["candidate-commit-id"] ??
        process.env.JSON_QUALITY_CANDIDATE_COMMIT_ID,
    };
    evidence = commandEvidence({
      operation: "qualify-git",
      requestId,
      kind: "immutable-git-json",
      policy: "trusted-git",
      qualification: subject,
    });
    for await (const event of qualifyGitJsonSources(subject)) {
      if (terminal)
        throw new Error("Unexpected evidence after qualification terminal.");
      if (event.type === "execution") {
        if (!event.resources) throw new Error("execution-resources-missing");
        maximumOutput = event.resources.admission.maxToolOutputBytes;
        failureResources = event.resources;
        deadline.dispose();
        deadline = createExecutionDeadline(
          event.resources.runtime.maxCheckTimeMs,
          [caller.signal],
          { began },
        );
        signal = deadline.signal;
      }
      if (event.type === "execution-terminal") terminal = event;
      else await emit(event);
    }
    if (!terminal) throw new Error("Incomplete Git qualification.");
    await emit(terminal);
    delivered = true;
    exitCode = outcomeExit(terminal);
    evidence.finish({
      status: exitCode,
      complete: !outputFailed && !signal.aborted,
    });
  } catch (error) {
    caller.abort(error);
    // A failed/aborted sink is already incomplete. Never retry it or block cleanup.
    if (!delivered && !outputFailed && !process.stdout.destroyed) {
      const { writeCliFailure } = await import("./cli-failure.js");
      outputBytes += await writeCliFailure(error, {
        requestId,
        machine: true,
        code: "qualification-failed",
        details: {
          stage: "check",
          operation: "qualify-git",
          operationScope: {
            kind: "immutable-git-json",
            policy: "trusted-git",
            completeRepositoryCheck: false,
          },
        },
        resources: failureResources,
        usedOutputBytes: outputBytes,
        signal: failureCaller.signal,
      });
    }
    exitCode = 2;
  } finally {
    deadline?.dispose();
    process.stdout.removeListener("error", outputError);
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
  }
  return exitCode;
}

if (isMainModule(import.meta.url))
  process.exitCode = await runJsonQualificationCli(process.argv.slice(2));
