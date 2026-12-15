// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";

const count = (value) => Number.isSafeInteger(value) && value >= 0;
const milliseconds = (value) => Number.isFinite(value) && value >= 0;

/** Only a failed launch with no process or output can skip quiescence. */
export function supervisorNeverStarted(child) {
  return (
    child.pid === 0 &&
    child.status === null &&
    child.signal === null &&
    child.stdout == null &&
    child.stderr == null &&
    ["ENOENT", "EACCES", "ENOEXEC"].includes(child.error?.code)
  );
}

/** Separate the supervisor process from its report of the nested workload.
 * A failed outer process can still return useful measurements. Neither
 * receiver may grant credit until it has recovered and checked both layers.
 */
export function supervisorReceipt(child) {
  const supervisorOutput = {
    status: child.status ?? null,
    signal: child.signal ?? null,
    stdout: child.stdout ?? null,
    stderr: child.stderr ?? null,
    error: child.error
      ? {
          name: child.error.name,
          message: child.error.message,
          code: child.error.code,
          errno: child.error.errno,
          syscall: child.error.syscall,
        }
      : null,
  };
  const diagnostic =
    typeof child.stderr === "string" ? child.stderr.trim() : "";
  let failure;
  if (child.error || child.status !== 0 || child.signal !== null) {
    const status = Number.isInteger(child.status)
      ? `exit ${child.status}`
      : "no exit status";
    const signal = child.signal ? `, signal ${child.signal}` : "";
    failure = new Error(
      [
        `Benchmark supervisor process failed (${status}${signal})`,
        child.error?.message,
        diagnostic,
      ]
        .filter(Boolean)
        .join(": "),
    );
  } else if (!count(child.pid) || child.pid === 0) {
    failure = new Error(
      "Invalid supervisor PID for a completed launch: " + String(child.pid),
    );
  }
  try {
    assert.equal(typeof child.stdout, "string", "Missing supervisor stdout");
    const raw = JSON.parse(child.stdout);
    assert.ok(
      raw && typeof raw === "object" && !Array.isArray(raw),
      "Expected a process observation object",
    );
    const { stdout, stderr, ...tree } = raw;
    return {
      supervisorOutput,
      workloadOutput: { stdout: stdout ?? null, stderr: stderr ?? null },
      tree,
      failure,
    };
  } catch (error) {
    return {
      supervisorOutput,
      failure:
        failure ??
        new Error(
          [`Malformed process observation: ${error.message}`, diagnostic]
            .filter(Boolean)
            .join(": "),
        ),
    };
  }
}

/** Check the supervisor receipt before any measured sample can earn credit. */
export function validateProcessDomain(
  tree,
  platform,
  stderr,
  observedChildStarts = 0,
) {
  assert.ok(platform === "win32" || platform === "linux");
  assert.ok(count(observedChildStarts), "Process-domain observed child count");
  assert.equal(tree.schemaVersion, 1, "Process-domain schema version");
  assert.equal(tree.platform, platform, "Process-domain platform");
  assert.equal(tree.status, "passed", stderr || "Process-domain status");
  assert.equal(tree.cleanup, "passed", "Process-domain cleanup");
  assert.equal(tree.quiescence, "passed", "Process-domain quiescence");
  assert.equal(tree.exitCode, 0, "Process-domain exit code");
  assert.equal(tree.timedOut, false, "Process-domain timeout");
  assert.equal(tree.cancelled, false, "Process-domain cancellation");
  assert.ok(
    !["error", "cleanupError", "failures"].some((key) =>
      Object.hasOwn(tree, key),
    ),
    "Process-domain failure evidence",
  );
  assert.ok(milliseconds(tree.elapsedMs), "Process-domain elapsed time");
  assert.equal(tree.units, "bytes", "Process-domain units");
  assert.equal(tree.driverIncluded, true, "Process-domain driver");
  assert.equal(tree.controllerIncluded, false, "Process-domain controller");
  assert.equal(
    tree.method,
    platform === "win32" ? "windows-job" : "linux-process-group",
    "Process-domain method",
  );
  assert.equal(
    tree.metric,
    platform === "win32" ? "peak-committed-bytes" : "sampled-sum-rss-bytes",
    "Process-domain metric",
  );
  assert.equal(tree.sampleIntervalMs, 10, "Process-domain sampling interval");
  assert.equal(
    tree.processCountMeaning,
    platform === "win32"
      ? "total processes including gated worker"
      : "sampled PID/start-time identities including gated worker; short processes may be missed",
    "Process-domain process count meaning",
  );
  assert.ok(
    count(tree.peakBytes) && tree.peakBytes > 0,
    "Process-domain peak bytes",
  );
  // The observer takes one initial sample and one after exit. Only continuing
  // iterations have a sleep. Missed intervals need not produce a sample.
  assert.ok(
    count(tree.samples) &&
      tree.samples >= 2 &&
      (tree.samples - 2) * tree.sampleIntervalMs <= tree.elapsedMs,
    "Process-domain sample count",
  );
  assert.ok(
    count(tree.domainLeader) && tree.domainLeader > 0,
    "Process-domain leader",
  );
  assert.ok(
    count(tree.processCount) &&
      tree.processCount >= (platform === "win32" ? 2 + observedChildStarts : 1),
    "Process-domain process count",
  );
}
