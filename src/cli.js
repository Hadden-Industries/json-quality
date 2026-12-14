#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// Discovery is lightweight; operational owners load only after command admission.
import { capacityError } from "./resource-profile.js";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { isMainModule } from "./module-entry.js";
import { cliRequestId, discoverCli, failureBudget } from "./cli-discovery.js";
import { parseCliControlJson } from "./commands.js";
import { jsonSourceFormat } from "./json-paths.js";

import {
  renderHumanEvent,
  escapeHumanText,
  humanDisplayControls,
} from "./cli-messages.js";

/** Type the cause at the CLI-owned deadline, without interpreting errors from
 * the trusted context or source providers as operation time exhaustion. */
function reportDeadlineCause(/** @type {unknown} */ reason) {
  return reason instanceof DOMException && reason.name === "TimeoutError"
    ? Object.assign(new Error(reason.message, { cause: reason }), {
        code: "check-time-capacity",
      })
    : reason;
}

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
    /** @type {string|undefined} */ stdinFormat,
    /** @type {{sha256:string,byteLength:string}|undefined} */ consumedInput,
    lineBreaks = 0n,
    trailingRecord = false,
    /** @type {*} */ pendingTerminal,
    /** @type {*} */ assertEvent,
    /** @type {*} */ evidence,
    /** @type {*} */ outcome,
    /** @type {*} */ details,
    stage = "admission",
    confirmed = 0n,
    failureReported = false,
    /** @type {*} */ encodeControl,
    exitCode = 2;
  const began = performance.now(),
    caller = new AbortController(),
    interrupt = () =>
      caller.abort(
        Object.assign(new Error("JSON Quality interrupted."), {
          code: "interrupted",
        }),
      ),
    onOutputError = (/** @type {*} */ error) => {
      outputFailure ??= error;
      caller.abort(error);
    },
    stop = () => {
      caller.abort(reportDeadlineCause(reportSignal.reason));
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
    }).catch((error) => {
      onOutputError(error);
      throw error;
    });
    if (outputFailure) throw outputFailure;
  };
  const account = (/** @type {*} */ bytes) => {
    outputBytes += BigInt(bytes.length);
    if (outputCeiling !== null && outputBytes > BigInt(outputCeiling))
      throw Object.assign(
        new Error("CLI output exceeded maxToolOutputBytes."),
        { code: "cli-output-byte-capacity" },
      );
    return bytes;
  };
  const ready = async (/** @type {*} */ owner) => {
    const resources = owner.resources;
    if (!resources) throw new Error("Missing operation resources.");
    failureResources = resources;
    const opening = !reportDeadline;
    if (opening) {
      const { createExecutionDeadline, remainingDuration } =
        await import("./execution-deadline.js");
      const maximum = resources.runtime.maxCheckTimeMs;
      try {
        reportDeadline = createExecutionDeadline(
          remainingDuration(maximum === null ? null : Number(maximum), began),
          // Normal session closure revokes the owner's signal before delivery of
          // the held terminal. CLI delivery has its own deadline and cancellation.
          [caller.signal],
        );
      } catch (error) {
        throw reportDeadlineCause(error);
      }
      reportSignal = reportDeadline.signal;
      reportSignal.addEventListener("abort", stop, { once: true });
      if (reportSignal.aborted) {
        stop();
        caller.signal.throwIfAborted();
      }
    }
    outputCeiling = resources.admission.maxToolOutputBytes;
    // Virtual checks have their own selection opening. Byte-only transforms
    // and raw checks need human context before the first read.
    if (
      opening &&
      values.stdin &&
      !machine &&
      !values.quiet &&
      (operation !== "check" || route === "raw")
    ) {
      const description = renderHumanEvent(
        {
          type: "operation",
          operation,
          operationScope: details.operationScope,
          root: owner.root,
          ...owner.provenance,
        },
        humanDisplayControls(resources),
      );
      await write(account(Buffer.from(description)), process.stderr);
    }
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
  const hold = (/** @type {*} */ event) => {
    if (pendingTerminal) throw new Error("Duplicate command terminal.");
    pendingTerminal = event;
  };
  const emit = async (/** @type {*} */ original) => {
    if (pendingTerminal && original !== pendingTerminal)
      throw new Error("Unexpected event after command terminal.");
    if (original.resources) await ready({ resources: original.resources });
    const event = scopeEvent(original);
    assertEvent ??= (await import("./events.js")).assertJsonQualityEvent;
    if (event.scope === "candidate") stage = "candidate";
    if (event.type === "write-preflight")
      stage = values.write ? "replacement" : "candidate";
    if (evidence) evidence.accept(event);
    else assertEvent(event);
    if (event.type === "written") confirmed++;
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
          mode: values.write ? "write" : "preview",
          level: values["diagnostic-display-level"] ?? "info",
          ...humanDisplayControls(failureResources),
        }),
      );
    if (bytes.length)
      await write(account(bytes), machine ? process.stdout : process.stderr);
  };
  const failure = async (/** @type {*} */ error) => {
    if (outputFailure || failureReported) return;
    failureReported = true;
    try {
      const { writeCliFailure } = await import("./cli-failure.js");
      failureResources ??= failureBudget(args, undefined, parsedTokens);
      const cleanup = stage === "cleanup" || error?.code === "cleanup-failed";
      const deadline = error?.code === "check-time-capacity";
      const recovery =
        pendingTerminal?.type === "write-failure" ? pendingTerminal : undefined;
      const recoveringWrite =
        recovery ||
        (details?.selectionBasis &&
          values.write &&
          (stage === "replacement" || confirmed > 0n));
      const writeFailure =
        !cleanup && recovery && (deadline || error?.code === "interrupted")
          ? {
              ...recovery,
              code: deadline ? "rewrite-capacity" : "rewrite-cancelled",
              message: deadline
                ? "Execution time quota exceeded. Inspect the reported effects before retrying."
                : "Operation interrupted. Inspect the reported effects before retrying.",
              stage: recovery.preflightComplete
                ? values.write
                  ? "replacement"
                  : "candidate"
                : "preflight",
            }
          : undefined;
      outputBytes += await writeCliFailure(error, {
        requestId,
        machine,
        resources: failureResources,
        usedOutputBytes: outputBytes,
        // A healthy reporting pipe must survive operation cancellation.
        // Its own deadline still bounds the single recovery attempt.
        signal: caller.signal.aborted ? undefined : caller.signal,
        code: cleanup
          ? "cleanup-failed"
          : deadline
            ? recoveringWrite
              ? "rewrite-capacity"
              : "check-time-capacity"
            : undefined,
        writeFailure,
        details: {
          ...details,
          stage: cleanup ? "cleanup" : stage,
          ...(details?.selectionBasis && values.write
            ? {
                writtenPathCount: String(confirmed),
                uncertainPath:
                  recovery?.uncertainPath ?? error?.uncertainPath ?? null,
              }
            : {}),
        },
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
    // A check may report a source only after the actual pipe reached EOF.
    const hash = operation === "check" ? createHash("sha256") : undefined;
    let length = 0n;
    for await (const chunk of process.stdin) {
      caller.signal.throwIfAborted();
      if (!(chunk instanceof Uint8Array))
        throw new TypeError("Stdin must supply raw UTF-8 bytes.");
      if (hash) {
        hash.update(chunk);
        length += BigInt(chunk.length);
      }
      if (stdinFormat === "jsonl" && chunk.length) {
        for (let i = chunk.indexOf(10); i !== -1; i = chunk.indexOf(10, i + 1))
          lineBreaks++;
        trailingRecord = chunk.at(-1) !== 10;
      }
      yield chunk;
    }
    caller.signal.throwIfAborted();
    if (hash)
      consumedInput = {
        sha256: hash.digest("hex"),
        byteLength: String(length),
      };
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
    const kind =
      route === "repository"
        ? "repository"
        : route === "selected"
          ? "selected-files"
          : "stdin";
    const policy = route === "raw" ? "explicit-contract" : "repository";
    details = {
      operation,
      operationScope: { kind, policy, completeRepositoryCheck: false },
      ...(selectionBasis ? { selectionBasis } : {}),
    };
    const { commandEvidence, outcomeExit } =
      await import("./command-result.js");
    outcome = outcomeExit;
    const { resolveExecutionResources } =
      await import("./execution-resources.js");
    const invocation = resolveExecutionResources({}, controls);
    failureResources = invocation;
    if (
      values.contract !== undefined &&
      invocation.admission.maxRequestBytes !== null &&
      Buffer.byteLength(values.contract) > invocation.admission.maxRequestBytes
    )
      throw capacityError("source-contract-capacity");
    let contract;
    if (route === "raw") {
      const { stdinContract } = await import("./stdin-contract.js");
      contract = stdinContract(
        values.contract === undefined
          ? {}
          : parseCliControlJson(values.contract, "--contract"),
        values["stdin-filepath"],
      );
      if (operation !== "check" && contract.format === "jsonl")
        throw new TypeError("JSONL supports checking only.");
    }
    if (values.stdin && process.stdin.isTTY)
      throw new TypeError("Stdin requires a pipe or redirected file.");
    if (values.stdin)
      stdinFormat =
        route === "virtual"
          ? jsonSourceFormat(values["stdin-filepath"])
          : (contract?.format ?? "json");
    stage = "input";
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
      throw Object.assign(
        new TypeError(
          "Selected or raw input cannot replace a trusted repository adapter's obligations.",
        ),
        { code: "trusted-scope-required" },
      );
    if (route !== "raw") {
      operationRoot = resolve(adapter.root ?? values.root ?? process.cwd());
      if (
        adapter.root !== undefined &&
        values.root !== undefined &&
        resolve(values.root) !== operationRoot
      )
        throw new TypeError("The trusted repository adapter fixes the root.");
    }
    const bindEvidence = (/** @type {*} */ admitted) => {
      evidence = commandEvidence({
        operation,
        root: operationRoot,
        requestId,
        kind,
        policy,
        selectionBasis,
        dryRun: Boolean(values["dry-run"]),
        files,
        hasLogicalProviders: Boolean(adapter.logicalProviders?.length),
        hasNativeProviders: Boolean(
          adapter.nativeProviders &&
          Object.keys(adapter.nativeProviders).length,
        ),
        transformControls,
        stdinExpected: admitted?.expected,
        stdinPresentation: admitted?.formatContract,
        stdinNormalization: admitted?.normalization ?? "NFC",
        stdinNfcExempt: Boolean(admitted?.nfcExemptStringValues?.length),
        stdinIdentity: () => consumedInput,
        stdinPath: route === "raw" ? admitted?.path : values["stdin-filepath"],
        stdinFormat,
        stdinRecordCount: () => lineBreaks + (trailingRecord ? 1n : 0n),
      });
    };
    if (!values.stdin || (operation === "check" && route === "raw"))
      bindEvidence(contract);
    stage = operation === "check" ? "check" : "preflight";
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
        if (event.type === "terminal") hold(event);
        else await emit(event);
      }
    } else if (values.stdin) {
      const { executeStdinOperation } = await import("./stdin-operation.js");
      const result = await executeStdinOperation(
        {
          operation,
          source: input(),
          path: values["stdin-filepath"],
          ...(route === "virtual" ? { root: operationRoot } : {}),
          contract,
          ...controls,
          transformControls,
          signal: caller.signal,
          requestId,
        },
        { emit, ready, admitCheck: bindEvidence },
      );
      if (result.terminal) {
        pendingTerminal = result.terminal;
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
        root: operationRoot,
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
          hold(event);
        else await emit(event);
      }
    } else {
      const { openCommandRepositorySession } = await import("./sessions.js");
      session = await openCommandRepositorySession(
        {
          ...adapter,
          root: operationRoot,
          ...controls,
          signal: caller.signal,
          requestId,
          retainValues: operation !== "check",
        },
        evidence?.reservationGrowth,
      );
      await ready(session);
      for await (const event of session.check()) {
        if (event.type === "execution-terminal" && operation === "check")
          hold(event);
        else await emit(event);
      }
      if (operation !== "check")
        for await (const event of session.rewrite(operation, {
          ...(values.all
            ? { all: true }
            : { files: /** @type {[string,...string[]]} */ (files) }),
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
            hold(event);
          else await emit(event);
        }
    }
    if (pendingTerminal) {
      stage = "cleanup";
      // Retain a refused close for the cleanup-only retry in the catch path.
      await session?.close();
      session = undefined;
      stage = "delivery";
      if (caller.signal.aborted) throw caller.signal.reason;
      await emit(pendingTerminal);
      failureReported = true;
      exitCode = outcome(pendingTerminal);
      evidence.finish({
        status: exitCode,
        complete: !outputFailure && !caller.signal.aborted,
      });
    } else if (!values.stdin || operation === "check")
      throw new Error("Missing complete operation delivery.");
  } catch (error) {
    exitCode = 2;
    // Closing a pipe can replace the thrown I/O error with premature close.
    // Preserve the actual abort reason before any further cleanup can run.
    let cause =
      caller.signal.aborted &&
      stage !== "cleanup" &&
      /** @type {NodeJS.ErrnoException|undefined} */ (error)?.code !==
        "cleanup-failed"
        ? caller.signal.reason
        : error;
    try {
      await session?.close();
    } catch (cleanup) {
      stage = "cleanup";
      cause = new AggregateError(
        [cause, cleanup],
        "The operation and its cleanup failed. Inspect the selected destinations before retrying.",
      );
    }
    await failure(cause);
  } finally {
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
