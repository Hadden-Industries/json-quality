#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Discovery is lightweight; operational owners load only after command admission.
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { isMainModule } from "./module-entry.js";
import { cliRequestId, discoverCli, failureBudget } from "./cli-discovery.js";

import {
  renderHumanEvent,
  escapeHumanText,
  humanDisplayControls,
} from "./cli-messages.js";

/** Backpressured CLI delivery; a terminal is never a substitute for cleanup. */
export async function runJsonQualityCli(
  /** @type {string[]} */ args,
  /** @type {import("./api-types.js").CliContext | (() => import("./api-types.js").CliContext | Promise<import("./api-types.js").CliContext>)} */ context = {},
) {
  let machine = false,
    /** @type {*} */ parsedTokens,
    /** @type {*} */ route,
    /** @type {*} */ selectionBasis,
    /** @type {string} */ requestId = randomUUID(),
    /** @type {*} */ session,
    /** @type {*} */ outputFailure,
    /** @type {*} */ reportDeadline,
    /** @type {*} */ reportSignal,
    /** @type {*} */ outputCeiling = null,
    /** @type {*} */ failureResources,
    outputBytes = 0n,
    /** @type {*} */ operation,
    /** @type {*} */ values = {},
    /** @type {*} */ operationRoot,
    /** @type {*} */ operationPath,
    /** @type {*} */ pendingTerminal,
    /** @type {*} */ assertEvent,
    /** @type {*} */ encodeControl,
    exitCode = 2;
  const began = performance.now(),
    caller = new AbortController(),
    interrupt = () => caller.abort(new Error("JSON Quality interrupted.")),
    onOutputError = (/** @type {*} */ error) => {
      outputFailure ??= error;
      caller.abort(error);
    },
    stop = () => {
      caller.abort(
        reportSignal?.reason ?? new Error("JSON Quality interrupted."),
      );
      session?.cancel(caller.signal.reason);
      if (!process.stdin.destroyed) process.stdin.destroy();
    };
  process.stdout.on("error", onOutputError);
  process.stderr.on("error", onOutputError);
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  const stopInput = () => {
    session?.cancel(caller.signal.reason);
    if (!process.stdin.destroyed) process.stdin.destroy();
  };
  caller.signal.addEventListener("abort", stopInput, { once: true });

  const write = async (/** @type {*} */ bytes, /** @type {*} */ target) => {
    const signal = reportSignal ?? caller.signal;
    signal.throwIfAborted();
    if (outputFailure) throw outputFailure;
    await new Promise((done, reject) => {
      const abort = () => {
        reject(signal.reason);
        target.destroy();
      };
      signal.addEventListener("abort", abort, { once: true });
      target.write(bytes, (/** @type {*} */ error) => {
        signal.removeEventListener("abort", abort);
        if (error) reject(error);
        else done(undefined);
      });
    });
    if (outputFailure) throw outputFailure;
  };
  const account = (/** @type {*} */ bytes) => {
    outputBytes += BigInt(bytes.length);
    if (outputCeiling !== null && outputBytes > BigInt(outputCeiling))
      throw new Error("cli-output-byte-capacity");
    return bytes;
  };
  const ready = async (/** @type {*} */ owner) => {
    const resources = owner.resources;
    if (!resources) throw new Error("Missing operation resources.");
    failureResources = resources;
    if (!reportDeadline) {
      const { createExecutionDeadline, remainingDuration } =
        await import("./execution-deadline.js");
      const maximum = resources.runtime.maxCheckTimeMs;
      reportDeadline = createExecutionDeadline(
        remainingDuration(maximum === null ? null : Number(maximum), began),
        // Normal session closure revokes the owner's signal before delivery of
        // the held terminal. CLI delivery has its own deadline and cancellation.
        [caller.signal],
      );
      reportSignal = reportDeadline.signal;
      reportSignal.addEventListener("abort", stop, { once: true });
    }
    outputCeiling = resources.admission.maxToolOutputBytes;
  };
  const scopeEvent = (/** @type {*} */ event) => {
    // The repository SDK exposes a complete check. Inside a CLI repair it
    // is subordinate to the requested preview or write, even on success.
    if (event.type === "execution" || event.type === "execution-terminal")
      return {
        ...event,
        root: operationRoot,
        operation,
        ...(selectionBasis ? { selectionBasis } : {}),
        operationScope: {
          kind: "repository",
          policy: "repository",
          completeRepositoryCheck: operation === "check",
        },
      };
    if (route === "raw" && operation === "check") {
      return {
        ...event,
        ...(operationPath !== undefined ? { path: operationPath } : {}),
        ...(["source", "terminal"].includes(event.type)
          ? {
              operation,
              operationScope: {
                kind: "stdin",
                policy: "explicit-contract",
                completeRepositoryCheck: false,
              },
            }
          : {}),
      };
    }
    return event;
  };
  const emit = async (/** @type {*} */ original) => {
    if (original.resources) await ready({ resources: original.resources });
    const event = scopeEvent(original);
    assertEvent ??= (await import("./events.js")).assertJsonQualityEvent;
    assertEvent(event);
    let bytes;
    if (machine) {
      encodeControl ??= (await import("./native-control.js"))
        .encodeNativeControl;
      bytes = Buffer.concat([
        encodeControl(
          event,
          outputCeiling === null ? null : Number(outputCeiling),
        ),
        Buffer.from("\n"),
      ]);
    } else
      bytes = Buffer.from(
        renderHumanEvent(event, {
          quiet: values.quiet ?? false,
          level: values["diagnostic-display-level"] ?? "info",
          ...humanDisplayControls(failureResources),
        }),
      );
    if (bytes.length)
      await write(account(bytes), machine ? process.stdout : process.stderr);
  };
  const failure = async (/** @type {*} */ error) => {
    if (outputFailure || caller.signal.aborted) return;
    try {
      const { writeCliFailure } = await import("./cli-failure.js");
      failureResources ??= failureBudget(args, undefined, parsedTokens);
      outputBytes += await writeCliFailure(error, {
        requestId,
        machine,
        resources: failureResources,
        usedOutputBytes: outputBytes,
        signal: caller.signal,
      });
    } catch {
      // Delivery failure cannot become a successful result or a replayed sink.
    }
  };
  async function* input() {
    if (process.stdin.isTTY)
      throw new TypeError(
        "Stdin requires a pipe or redirected file; use COMMAND --help.",
      );
    for await (const chunk of process.stdin) {
      caller.signal.throwIfAborted();
      if (!(chunk instanceof Uint8Array))
        throw new TypeError("Stdin must supply raw UTF-8 bytes.");
      yield chunk;
    }
    caller.signal.throwIfAborted();
  }
  try {
    const parsed = discoverCli(args, (tokens) => {
      parsedTokens = tokens;
      requestId = cliRequestId(tokens) ?? requestId;
      machine = tokens.tokens.some(
        (t) =>
          t.kind === "option" &&
          t.rawName === "--ndjson" &&
          t.value === undefined,
      );
    });
    ({ command: operation, values } = parsed);
    machine = values.ndjson ?? false;
    if (parsed.discovery !== undefined) {
      await write(
        Buffer.from(
          parsed.discovery.endsWith("\n")
            ? parsed.discovery
            : parsed.discovery + "\n",
        ),
        process.stdout,
      );
      return 0;
    }
    const files = parsed.positionals;
    route = parsed.route;
    const { controls, transformControls } = parsed;
    if (operation !== "check" && !values.stdin)
      selectionBasis = values.all ? "all" : "named";
    const { resolveExecutionResources } =
      await import("./execution-resources.js");
    const invocation = resolveExecutionResources({}, controls);
    failureResources = invocation;
    if (
      values.contract !== undefined &&
      invocation.admission.maxRequestBytes !== null &&
      Buffer.byteLength(values.contract) > invocation.admission.maxRequestBytes
    )
      throw new Error("source-contract-capacity");
    let contract;
    if (route === "raw") {
      const { stdinContract } = await import("./stdin-contract.js");
      contract = stdinContract(
        values.contract === undefined ? {} : JSON.parse(values.contract),
        values["stdin-filepath"],
      );
      if (operation !== "check" && contract.format === "jsonl")
        throw new TypeError("JSONL supports checking only.");
    }
    if (values.stdin && process.stdin.isTTY)
      throw new TypeError("Stdin requires a pipe or redirected file.");
    const supplied = typeof context === "function" ? await context() : context;
    const { readControlOptions } = await import("./control-snapshot.js");
    /** @type {import("./api-types.js").CliContext} */
    let adapter;
    try {
      adapter = readControlOptions(supplied, [
        "root",
        "requiredOutputs",
        "nativeProviders",
        "logicalProviders",
      ]);
    } catch (cause) {
      throw new TypeError("Invalid trusted repository CLI context.", { cause });
    }
    if (route !== "repository" && Object.keys(adapter).length)
      throw new TypeError(
        "Selected or raw input cannot replace a trusted repository adapter's obligations.",
      );
    // Refuse pending transform routes until their independent selection and
    // effect checks are available. Never widen them to repository work.
    if (
      operation !== "check" &&
      ((route === "selected" &&
        (operation !== "format" || !values["dry-run"])) ||
        (operation === "normalize" && values.all))
    )
      throw new TypeError(
        "This transform selection is not available in this development build.",
      );
    if (operation === "check" && route === "raw") {
      const { openJsonSourceSession } = await import("./sessions.js");
      operationPath = contract?.path;
      session = await openJsonSourceSession({
        ...controls,
        signal: caller.signal,
      });
      await ready(session);
      for await (const event of session.check(
        { open: () => input() },
        contract,
        { requestId, retainValues: false },
      )) {
        if (event.type === "terminal") pendingTerminal = event;
        else await emit(event);
      }
    } else if (values.stdin) {
      const { executeStdinOperation } = await import("./stdin-operation.js");
      const result = await executeStdinOperation(
        {
          operation,
          source: input(),
          path: values["stdin-filepath"],
          ...(route === "virtual"
            ? { root: resolve(values.root ?? process.cwd()) }
            : {}),
          contract,
          ...controls,
          transformControls,
          signal: caller.signal,
          requestId,
        },
        { emit, ready },
      );
      if (result.terminal) {
        await emit(result.terminal);
        exitCode = result.terminal.contractSatisfied ? 0 : 1;
      } else if (result.refused) {
        await write(
          account(Buffer.from(escapeHumanText(result.message, null) + "\n")),
          process.stderr,
        );
        exitCode = 1;
      } else {
        await write(account(result.output), process.stdout);
        if (!values.quiet)
          await write(
            account(
              Buffer.from(
                "Stdin " +
                  operation +
                  " completed; remaining quality findings " +
                  result.findingCount +
                  "; repository-wide obligations were not assessed.\n",
              ),
            ),
            process.stderr,
          );
        exitCode = 0;
      }
    } else if (route === "selected") {
      const common = {
        root: resolve(values.root ?? process.cwd()),
        files,
        ...controls,
        signal: caller.signal,
        requestId,
      };
      const events =
        operation === "check"
          ? (await import("./selected-check.js")).checkJsonFiles(common)
          : (await import("./selected-rewrite.js")).rewriteSelectedFiles({
              ...common,
              operation,
              transformControls,
              dryRun: Boolean(values["dry-run"]),
            });
      for await (const event of events) {
        if (
          [
            "selection-terminal",
            "format-preview-terminal",
            "normalization-preview-terminal",
            "write-terminal",
            "write-failure",
          ].includes(event.type)
        )
          pendingTerminal = event;
        else await emit(event);
      }
    } else {
      const { openJsonRepositorySession } = await import("./sessions.js");
      operationRoot = resolve(adapter.root ?? values.root ?? process.cwd());
      if (
        adapter.root !== undefined &&
        values.root !== undefined &&
        resolve(values.root) !== operationRoot
      )
        throw new TypeError("The trusted repository adapter fixes the root.");
      session = await openJsonRepositorySession({
        ...adapter,
        root: operationRoot,
        ...controls,
        signal: caller.signal,
        requestId,
        retainValues: operation !== "check",
      });
      await ready(session);
      for await (const event of session.check()) {
        if (event.type === "execution-terminal" && operation === "check")
          pendingTerminal = event;
        else await emit(event);
      }
      if (operation !== "check")
        for await (const event of session.rewrite(operation, {
          files: files.length ? files : undefined,
          transformControls,
          dryRun: values["dry-run"],
        })) {
          if (
            [
              "write-terminal",
              "write-failure",
              "normalization-preview-terminal",
              "format-preview-terminal",
            ].includes(event.type)
          )
            pendingTerminal = event;
          else await emit(event);
        }
    }
    if (pendingTerminal) {
      await session?.close();
      session = undefined;
      await emit(pendingTerminal);
      if (pendingTerminal.type === "write-failure") {
        const { isRewriteQualityRefusal } = await import("./events.js");
        exitCode = isRewriteQualityRefusal(pendingTerminal.code) ? 1 : 2;
      } else
        exitCode = [
          "normalization-preview-terminal",
          "format-preview-terminal",
        ].includes(pendingTerminal.type)
          ? !pendingTerminal.complete
            ? 2
            : pendingTerminal.preflightComplete
              ? 0
              : 1
          : pendingTerminal.type === "write-terminal" ||
              pendingTerminal.contractSatisfied
            ? 0
            : 1;
    } else if (!values.stdin)
      throw new Error("Missing complete operation delivery.");
  } catch (error) {
    exitCode = 2;
    await failure(error);
  } finally {
    try {
      await session?.close();
    } catch (error) {
      exitCode = 2;
      await failure(error);
    }
    reportSignal?.removeEventListener("abort", stop);
    reportDeadline?.dispose();
    caller.signal.removeEventListener("abort", stopInput);
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
    process.stdout.removeListener("error", onOutputError);
    process.stderr.removeListener("error", onOutputError);
  }
  return outputFailure ? 2 : exitCode;
}
if (isMainModule(import.meta.url))
  process.exitCode = await runJsonQualityCli(process.argv.slice(2));
