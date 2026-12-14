// SPDX-License-Identifier: AGPL-3.0-only
// One owned native-tool process, bounded diagnostics and cooperative cancellation.
import { spawn } from "node:child_process";
import { createExecutionDeadline } from "./execution-deadline.js";
import { resourceDefaults } from "./resource-profile.js";

const defaultGrace = resourceDefaults("runtimeControls").terminationGraceMs;

export async function runBoundedTool(
  /** @type {*} */ executable,
  /** @type {*} */ args,
  /** @type {*} */ {
    input,
    signal,
    timeout,
    maximumOutputBytes,
    maximumStdoutBytes = null,
    terminationGraceMs = defaultGrace,
    acceptedExitCodes = [0],
    cwd,
    captureOutput = false,
    discardStderr = false,
    onStdout,
    env,
  },
) {
  signal?.throwIfAborted();
  if (
    (timeout !== null && (!Number.isSafeInteger(timeout) || timeout < 1)) ||
    (maximumOutputBytes !== null &&
      (!Number.isSafeInteger(maximumOutputBytes) || maximumOutputBytes < 1)) ||
    (maximumStdoutBytes !== null &&
      (!Number.isSafeInteger(maximumStdoutBytes) || maximumStdoutBytes < 1)) ||
    (terminationGraceMs !== null &&
      (!Number.isSafeInteger(terminationGraceMs) || terminationGraceMs < 1))
  )
    throw new TypeError("Expected positive native-tool quotas or null.");
  const child = spawn(executable, args, {
    cwd,
    env,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let /** @type {any} */ failure,
    outputBytes = 0n,
    stdoutBytes = 0n,
    /** @type {*} */ termination;
  const /** @type {Buffer[] | null} */ stdoutChunks = captureOutput ? [] : null;
  const /** @type {Buffer[] | null} */ stderrChunks =
      captureOutput && !discardStderr ? [] : null;
  const stop = (/** @type {*} */ error) => {
      failure ??= error;
      if (stdoutChunks) stdoutChunks.length = 0;
      if (stderrChunks) stderrChunks.length = 0;
      child.kill();
      // A POSIX child may ignore SIGTERM; settle its pipes before returning.
      if (!termination && terminationGraceMs !== null) {
        termination = createExecutionDeadline(terminationGraceMs);
        termination.signal.addEventListener(
          "abort",
          () => child.kill("SIGKILL"),
          { once: true },
        );
      }
    },
    deadline = createExecutionDeadline(timeout, [signal]),
    abort = () =>
      stop(
        signal?.aborted
          ? (signal.reason ?? new Error("Native tool cancelled."))
          : Object.assign(
              new Error("Native tool time capacity exceeded.", {
                cause: deadline.signal.reason,
              }),
              { code: "native-tool-time-capacity" },
            ),
      );
  deadline.signal.addEventListener("abort", abort, { once: true });
  if (deadline.signal.aborted) abort();
  try {
    return await new Promise((resolve, reject) => {
      child.once("error", (error) => {
        failure ??= error;
      });
      child.stdin.on("error", stop);
      for (const output of [child.stdout, child.stderr])
        output.on("error", stop).on("data", (chunk) => {
          if (failure) return;
          const bytes = BigInt(chunk.length),
            fromStdout = output === child.stdout;
          outputBytes += bytes;
          if (fromStdout) stdoutBytes += bytes;
          if (
            (maximumOutputBytes !== null &&
              outputBytes > BigInt(maximumOutputBytes)) ||
            (maximumStdoutBytes !== null &&
              stdoutBytes > BigInt(maximumStdoutBytes))
          ) {
            const /** @type {NodeJS.ErrnoException} */ error = new Error(
                "Native tool output capacity exceeded.",
              );
            error.code = "native-tool-output-capacity";
            stop(error);
          } else if (fromStdout) {
            try {
              onStdout?.(chunk);
              stdoutChunks?.push(chunk);
            } catch (error) {
              stop(error);
            }
          } else stderrChunks?.push(chunk);
        });
      child.once("close", (code) => {
        try {
          if (failure) reject(failure);
          else if (!acceptedExitCodes.includes(code))
            reject(
              Object.assign(
                new Error(
                  `Native tool failed with exit ${code}.` +
                    (stderrChunks?.length
                      ? " " + Buffer.concat(stderrChunks).toString("utf8")
                      : ""),
                ),
                { code: "native-tool-exit", exitCode: code },
              ),
            );
          else
            resolve({
              code,
              stdout: stdoutChunks ? Buffer.concat(stdoutChunks) : undefined,
              stderr: stderrChunks ? Buffer.concat(stderrChunks) : undefined,
            });
        } catch (error) {
          reject(error);
        }
      });
      child.stdin.end(input);
    });
  } finally {
    deadline.dispose();
    termination?.dispose();
    deadline.signal.removeEventListener("abort", abort);
  }
}
