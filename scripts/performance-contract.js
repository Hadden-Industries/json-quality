// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";

/** Two ignore passes over documents plus the synthetic policy, 256 paths per process. */
export function expectedIgnoreStarts(files) {
  return 2 * Math.ceil((files + 1) / 256);
}

/** A clean qualification fixture contains every document and one policy file. */
export function validateNoOpSample({ census, terminal }, { operation, files }) {
  const expected = String(files + 1);
  assert.equal(census.inventoryMemberCount, expected);
  assert.equal(census.excludedSourceCount, "0");
  assert.equal(census.prunedDirectoryCount, "0");
  if (operation === "check") {
    assert.equal(terminal.type, "execution-terminal");
    assert.equal(terminal.inventoryMemberCount, expected);
  } else {
    assert.equal(operation, "format");
    assert.equal(terminal.type, "write-terminal");
    assert.equal(terminal.complete, true);
    assert.equal(terminal.selectedPathCount, expected);
    assert.equal(terminal.changedPathCount, "0");
    assert.equal(terminal.writtenPathCount, "0");
  }
}

/** Check both measurements against one frozen component, including the measured process trees. */
export function validateLanePerformance(
  performance,
  { source, node, os, sourceInputsSha256 },
) {
  for (const operation of ["check", "format"]) {
    const report = performance[operation];
    validatePerformance(report, { source, node, os, operation });
    assert.equal(
      report.identities[0].nativeIdentity.coreSourceInputsSha256,
      sourceInputsSha256,
      "Performance native source differs from committed component",
    );
  }
  assert.deepEqual(
    performance.check.identities,
    performance.format.identities,
    "Benchmark identities disagree",
  );
}

/** Check the supervisor receipt before any measured sample can earn credit. */
export function validateProcessDomain(tree, platform, stderr) {
  assert.ok(platform === "win32" || platform === "linux");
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
  assert.ok(
    Number.isFinite(tree.elapsedMs) && tree.elapsedMs >= 0,
    "Process-domain elapsed time",
  );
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
  assert.ok(
    Number.isFinite(tree.peakBytes) && tree.peakBytes > 0,
    "Process-domain peak bytes",
  );
  assert.ok(
    Number.isSafeInteger(tree.samples) && tree.samples > 0,
    "Process-domain sample count",
  );
  assert.ok(
    Number.isSafeInteger(tree.processCount) && tree.processCount > 0,
    "Process-domain process count",
  );
}

export function validatePerformance(report, { source, node, os, operation }) {
  assert.equal(
    report.schemaVersion,
    2,
    "Obsolete process observation contract",
  );
  assert.equal(report.status, "passed");
  assert.equal(report.environment.node, `v${node}`);
  const platform = os.startsWith("windows") ? "win32" : "linux";
  assert.equal(report.environment.platform, platform);
  assert.equal(report.workload.operation, operation);
  assert.ok(["check", "format"].includes(operation));
  const { workload } = report;
  assert.equal(workload.files, operation === "check" ? 30 : 50);
  assert.equal(workload.repetitions, 5);
  assert.equal(workload.warmups, 1);
  for (const key of [
    "changed",
    "nonJsonRecords",
    "excludedFiles",
    "prunedFiles",
  ])
    assert.equal(workload[key], 0);
  assert.match(workload.fixtureSha256, /^[a-f0-9]{64}$/u);
  assert.equal(report.identities.length, 1);
  assert.equal(report.identities[0].variant, "candidate");
  assert.equal(report.identities[0].head, source);
  assert.match(report.identities[0].sourceSha256, /^[a-f0-9]{64}$/u);
  assert.equal(report.samples.length, report.workload.repetitions);
  assert.equal(report.observations.length, report.workload.repetitions + 1);
  for (const [index, sample] of report.samples.entries()) {
    assert.equal(sample.variant, "candidate");
    assert.ok(Number.isFinite(sample.wallMs) && sample.wallMs > 0);
    validateNoOpSample(sample, workload);
    if (operation === "format") {
      assert.equal(
        sample.counts["git-ignore"],
        sample.children.filter((child) => child.role === "git-ignore").length,
      );
      assert.equal(
        sample.counts["git-ignore"],
        expectedIgnoreStarts(workload.files),
        "Formatting ignore batching changed",
      );
    }
    assert.equal(sample.repetition, index);
    assert.deepEqual(sample.identity, report.identities[0].nativeIdentity);
    assert.deepEqual(
      sample.tree,
      Object.fromEntries(
        Object.entries(report.observations[index + 1]).filter(
          ([key]) => !["variant", "repetition"].includes(key),
        ),
      ),
    );
  }
  for (const [index, tree] of report.observations.entries()) {
    assert.equal(tree.variant, "candidate");
    assert.equal(tree.repetition, index - 1);
    validateProcessDomain(tree, platform);
  }
}
