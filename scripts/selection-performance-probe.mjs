// SPDX-License-Identifier: AGPL-3.0-only
// One public CLI invocation per observation, optionally repeated in this process.
import { createHash } from "node:crypto";
import { ChildProcess, spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { basename, isAbsolute, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import {
  observeSelection,
  restoreSelectionHooks,
} from "../tests/selection-observer.mjs";
import { observeNativeWork } from "./selection-native-observer.mjs";

const [subject, root, scratch, serializedCalls, withoutGit, progressPath] =
  process.argv.slice(2);
const calls = JSON.parse(serializedCalls);
// Set process-local scratch before the product imports os.tmpdir users.
for (const name of ["TEMP", "TMP", "TMPDIR"]) process.env[name] = scratch;
if (withoutGit === "true") {
  for (const name of Object.keys(process.env))
    if (/^path$/iu.test(name)) delete process.env[name];
  process.env.PATH = scratch;
  const gitProbe = spawnSync("git", ["--version"], { windowsHide: true });
  if (gitProbe.error?.code !== "ENOENT")
    throw new Error("Git is available in the standalone child's search path");
}
let current, directChildren;
const relativeName = (path) =>
  relative(root, String(path)).replaceAll("\\", "/");
function fixturePath(path) {
  return path && path !== ".." && !path.startsWith("../") && !isAbsolute(path);
}
// Sample the product's separate scratch directory. Native event peaks are
// reported separately and sampling is explicitly a lower bound.
async function scratchBytes(path) {
  let total = 0;
  try {
    for (const entry of await fs.readdir(path, { withFileTypes: true })) {
      const member = join(path, entry.name);
      if (entry.isDirectory()) total += await scratchBytes(member);
      else if (entry.isFile()) total += (await fs.stat(member)).size;
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return total;
}
// Wrap the read boundary used by repository-source.js after installing the
// existing open/rename/directory observer. Other bytes are not estimated.
const open = fs.open;
fs.open = async function (path, ...args) {
  const descriptor = await open.call(this, path, ...args);
  const name = relativeName(path);
  const owner = current;
  if (owner && fixturePath(name)) {
    const read = descriptor.read;
    descriptor.read = async function (...slots) {
      const result = await read.apply(this, slots);
      owner.bodyReadBytes[name] =
        (owner.bodyReadBytes[name] ?? 0) + result.bytesRead;
      return result;
    };
  }
  return descriptor;
};
syncBuiltinESMExports();

const gitProgram = (name = "") => /^git(?:\.exe)?$/iu.test(basename(name));
// Observe launch options before the caller can send the metadata path list.
const searchPath = Object.entries(process.env).find(([name]) =>
  process.platform === "win32" ? /^path$/iu.test(name) : name === "PATH",
)?.[1];
const launch = ChildProcess.prototype.spawn;
ChildProcess.prototype.spawn = function (options) {
  const started = launch.call(this, options);
  if (!current) return started;
  directChildren.add(this);
  if (!gitProgram(this.spawnfile)) return started;
  const search = options.envPairs?.filter((item) =>
    process.platform === "win32"
      ? /^path=/iu.test(item)
      : item.startsWith("PATH="),
  );
  const child = this;
  const entry = {
    executable: child.spawnfile,
    argv: [...child.spawnargs],
    cwd: options.cwd,
    operation: child.spawnargs[3],
    searchPathMatched:
      searchPath === undefined
        ? search?.length === 0
        : search?.length === 1 && search[0].slice(5) === searchPath,
    input: child.stdin ? { bytes: 0, sha256: null } : null,
    outputBytes: { stdout: 0, stderr: 0 },
    code: null,
  };
  current.git.push(entry);
  const inputDigest = entry.input ? createHash("sha256") : null;
  if (inputDigest) {
    for (const method of ["write", "end"]) {
      const transfer = child.stdin[method];
      child.stdin[method] = function (...args) {
        const [chunk, encoding] = args;
        if (typeof chunk === "string" || ArrayBuffer.isView(chunk)) {
          const bytes =
            typeof chunk === "string"
              ? Buffer.from(
                  chunk,
                  typeof encoding === "string" ? encoding : undefined,
                )
              : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
          entry.input.bytes += bytes.length;
          inputDigest.update(bytes);
        }
        return transfer.apply(this, args);
      };
    }
  }
  for (const channel of ["stdout", "stderr"]) {
    const pipe = child[channel];
    if (!pipe) {
      entry.outputBytes[channel] = null;
      continue;
    }
    const emit = pipe.emit;
    pipe.emit = function (event, ...args) {
      // Observe bytes without switching a product pipe to flowing mode.
      if (event === "data")
        entry.outputBytes[channel] += Buffer.byteLength(args[0]);
      return emit.call(this, event, ...args);
    };
  }
  child.once("close", (code) => {
    entry.code = code;
    if (inputDigest) entry.input.sha256 = inputDigest.digest("hex");
  });
  return started;
};
const result = [];
const watched = new Set(["a.json", "eligible-peer.json"]);
const repositoryPaths = [
  ".json-quality.json",
  "a.json",
  "eligible-peer.json",
  "protected.json",
  "unrelated/invalid.json",
];
const { NativeSession } = await import(
  pathToFileURL(join(subject, "src/native-session.js"))
);
const nativeObserver = observeNativeWork(NativeSession, watched);
const eventModule = pathToFileURL(join(subject, "src/events.js"));
const failureWorker = join(subject, "src/cli-failure-worker.js");
const isFailureDelivery = (child) =>
  child.spawnfile === process.execPath &&
  child.spawnargs?.length === 3 &&
  child.spawnargs[0] === process.execPath &&
  child.spawnargs[1] === failureWorker &&
  child.spawnargs[2] === "stdout" &&
  child.exitCode === 0;
const selectedGitOperation = (operation) =>
  ["rev-parse", "ls-files", "check-ignore"].includes(operation);
const emptyDiagnosticDigest = createHash("sha256").digest("hex");

// SourceOutcome hashes the native finding before the CLI adds path, source,
// request metadata and reference descriptors. These physical JSON fixtures
// have one known finding at most; use its observed value ID where applicable.
function nativeDiagnosticDigest(event) {
  let value = "0",
    args = {};
  if (event.phase === "lint") {
    const argument = event.arguments?.value;
    const id = /:value:([1-9][0-9]{0,19})$/u.exec(event.value?.referenceId);
    if (
      !id ||
      event.value.kind !== "value" ||
      argument?.representation !== "decoded-utf8" ||
      argument.reference?.referenceId !== event.value.referenceId ||
      Object.keys(event.arguments).length !== 1 ||
      Object.keys(argument).length !== 2
    )
      return null;
    value = id[1];
    args = { value: { id: value, representation: "decoded-utf8" } };
  } else if (event.value !== null || Object.keys(event.arguments ?? {}).length)
    return null;

  const {
    type,
    severity,
    phase,
    messageId,
    line,
    column,
    endLine,
    endColumn,
    ruleId,
  } = event;
  return createHash("sha256")
    .update(
      // json-identity-contract: bytes; owner: selection benchmark; reason: SourceOutcome commits to this field order in the serialized native finding.
      JSON.stringify({
        type,
        severity,
        value,
        phase,
        messageId,
        line,
        column,
        endLine,
        endColumn,
        arguments: args,
        ruleId,
      }),
    )
    .update("\n")
    .digest("hex");
}

let validatorModules;
try {
  const { runJsonQualityCli } = await import(
    pathToFileURL(join(subject, "src/cli.js"))
  );
  for (const {
    id,
    argv,
    selected,
    targets,
    unrelatedFiles,
    schemaVersion,
    implementation,
  } of calls) {
    const implementationFields = Object.entries(implementation);
    const operation = argv[0] === "check-files" ? "check" : argv[0];
    const dryRun = argv.includes("--dry-run");
    const observation = observeSelection(root);
    const snapshot = {
      id,
      argv,
      git: [],
      gitUnavailable: withoutGit === "true",
      bodyReadBytes: {},
      eventCounts: {},
      candidateCount: 0,
      deliveredCandidates: {},
      written: {},
      normalizationChanges: {},
      sampleScratchPeakBytes: 0,
    };
    current = snapshot;
    directChildren = new Set();
    const originalPaths = selected ? targets : repositoryPaths;
    const sourceSlots = new Uint8Array(
      originalPaths.length + (selected ? 0 : unrelatedFiles),
    );
    const candidateSlots = new Uint8Array(targets.length);
    const protocol = {
      first: null,
      opening: null,
      schemaValid: true,
      commandValid: null,
      implementationValid: true,
      diagnosticMismatch: null,
      executionTerminal: null,
      preflight: null,
      valid: true,
    };
    const originals = createHash("sha256");
    const candidates = createHash("sha256");
    let sourceOpen,
      reader,
      captureScope,
      captureNumber = 0n,
      candidatesStarted = false;
    const nativeWork = nativeObserver.start();
    const eventsDigest = createHash("sha256");
    let last,
      eventIdMismatch = false,
      responseBytes = 0,
      carry = "";
    let nativeManaged = null,
      nativeScratch = null,
      activeSample,
      sampleError;
    const max = (value, datum) =>
      value === null || BigInt(datum) > BigInt(value) ? datum : value;
    function consume(chunk, [{ validateJsonQualityEvent }, command]) {
      let line;
      eventsDigest.update(chunk);
      responseBytes += Buffer.byteLength(chunk);
      carry += chunk.toString();
      while ((line = carry.indexOf("\n")) !== -1) {
        const event = JSON.parse(carry.slice(0, line));
        carry = carry.slice(line + 1);
        // Keep only small witness projections, even for large full checks.
        if (command && protocol.commandValid !== false) {
          try {
            reader ??= command.commandEvidence({
              operation,
              root,
              requestId: id,
              kind: selected ? "selected-files" : "repository",
              policy: "repository",
              selectionBasis: operation === "check" ? undefined : "named",
              dryRun,
              files: selected || operation !== "check" ? targets : undefined,
            });
            reader.accept(event);
          } catch {
            protocol.schemaValid &&= validateJsonQualityEvent(event);
            protocol.commandValid = false;
          }
        } else if (!command) {
          protocol.schemaValid &&= validateJsonQualityEvent(event);
        }
        for (const [key, identity] of implementationFields) {
          if (event[key] !== undefined && event[key] !== identity)
            protocol.implementationValid = false;
        }
        if (["source", "finding", "terminal"].includes(event.type)) {
          protocol.valid &&=
            event.operationScope === undefined &&
            event.record === undefined &&
            event.recordCount === undefined &&
            event.linkage === undefined;
        }
        protocol.first ??= event.type;
        if (event.type === "execution" || event.type === "selection")
          protocol.opening = event;
        if (event.type === "write-preflight") {
          protocol.valid &&= candidateSlots.every(Boolean);
          protocol.preflight = event;
        }
        if (event.type === "execution-terminal") {
          protocol.valid &&= !candidatesStarted;
          protocol.executionTerminal = event;
        }
        if (event.type === "written" || event.type === "format-preview-change")
          protocol.valid &&= protocol.preflight !== null;
        if (event.type === "normalization-preview-change")
          protocol.valid &&= candidatesStarted && protocol.preflight === null;
        if (event.type === "source") {
          const capture = /^([^:]+):source:([1-9][0-9]{0,19})$/u.exec(
            event.source?.referenceId,
          );
          if (capture) {
            captureScope ??= capture[1];
            const number = BigInt(capture[2]);
            protocol.valid &&=
              captureScope === capture[1] && number > captureNumber;
            captureNumber = number;
          } else protocol.valid = false;
          const candidate = event.scope === "candidate";
          protocol.valid &&= candidate
            ? (selected || protocol.executionTerminal !== null) &&
              protocol.preflight === null
            : !candidatesStarted && protocol.executionTerminal === null;
          candidatesStarted ||= candidate;
          const slots = candidate ? candidateSlots : sourceSlots;
          let index = (candidate ? targets : originalPaths).indexOf(event.path);
          if (!selected && !candidate && index === -1) {
            const numbered = /^unrelated\/(\d{6})\.json$/u.exec(event.path);
            if (numbered) index = originalPaths.length + Number(numbered[1]);
          }
          protocol.valid &&=
            !sourceOpen &&
            index >= 0 &&
            index < slots.length &&
            slots[index] === 0;
          if (index >= 0 && index < slots.length) slots[index] = 1;
          protocol.valid &&=
            (event.sha256 === undefined ||
              event.sha256 === event.source?.sha256) &&
            (event.byteLength === undefined ||
              event.byteLength === event.source?.byteLength);
          sourceOpen = {
            path: event.path,
            source: event.source,
            scope: candidate ? "candidate" : "source",
            finding: null,
            diagnosticSha256: emptyDiagnosticDigest,
          };
        } else if (event.type === "finding" || event.type === "terminal") {
          protocol.valid &&= Boolean(
            sourceOpen?.source?.referenceId &&
            sourceOpen.path === event.path &&
            sourceOpen.source.referenceId === event.source?.referenceId &&
            sourceOpen.source.sha256 === event.source?.sha256 &&
            sourceOpen.source.byteLength === event.source?.byteLength &&
            sourceOpen.scope === event.scope,
          );
          if (sourceOpen && event.type === "finding") {
            protocol.valid &&= sourceOpen.finding === null;
            sourceOpen.diagnosticSha256 = nativeDiagnosticDigest(event);
            sourceOpen.finding = [
              event.severity,
              event.phase,
              event.messageId,
              event.ruleId,
              event.line,
              event.column,
              event.endLine,
              event.endColumn,
              event.arguments?.value?.representation ?? null,
              event.value?.kind ?? null,
              event.value == null
                ? null
                : event.arguments?.value?.reference?.referenceId ===
                  event.value.referenceId,
              [
                event.value?.valueKind,
                event.arguments?.value?.reference?.valueKind,
              ].every((kind) => kind === undefined || kind === "string"),
            ];
          }
          if (sourceOpen && event.type === "terminal") {
            protocol.valid &&= event.sourceSha256 === sourceOpen.source?.sha256;
            if (
              sourceOpen.diagnosticSha256 === null ||
              event.diagnosticSha256 !== sourceOpen.diagnosticSha256
            )
              protocol.diagnosticMismatch ??= {
                path: sourceOpen.path,
                scope: sourceOpen.scope,
                expected: sourceOpen.diagnosticSha256,
                observed: event.diagnosticSha256,
              };
            const digest =
              sourceOpen.scope === "candidate" ? candidates : originals;
            digest.update(
              JSON.stringify([
                sourceOpen.path,
                sourceOpen.source?.byteLength,
                sourceOpen.source?.sha256,
                event.diagnosticsComplete,
                event.parserComplete,
                event.rulesComplete,
                event.semanticRulesApplicable,
                event.presentationSelected,
                event.presentationChecked,
                event.formatEligible,
                event.normalizeEligible,
                event.domainAdmission,
                event.linkedExpectationsComplete ?? null,
                event.expectedMatched,
                event.contractSatisfied,
                event.qualityPassed,
                event.findingCount,
                sourceOpen.finding?.[1] === "lint"
                  ? null
                  : event.diagnosticSha256,
                sourceOpen.finding,
              ]),
            );
            sourceOpen = undefined;
          }
        } else {
          protocol.valid &&= !sourceOpen;
        }
        last = event;
        if (event.resources) snapshot.effectiveResources ??= event.resources;
        eventIdMismatch ||=
          event.requestId !== id || event.schemaVersion !== schemaVersion;
        snapshot.eventCounts[event.type] =
          (snapshot.eventCounts[event.type] ?? 0) + 1;
        if (event.coreSourceInputsSha256)
          snapshot.coreSourceInputsSha256 ??= event.coreSourceInputsSha256;
        if (event.excludedSourceCount !== undefined)
          snapshot.census = {
            inventory: event.inventoryMemberCount,
            excluded: event.excludedSourceCount,
            pruned: event.prunedDirectoryCount,
          };
        if (event.managedPeakBytes !== undefined)
          nativeManaged = max(nativeManaged, event.managedPeakBytes);
        if (event.scratchPeakBytes !== undefined)
          nativeScratch = max(nativeScratch, event.scratchPeakBytes);
        const watchedPath = watched.has(event.path);
        if (
          event.type === "source" &&
          event.scope === "candidate" &&
          event.candidateKind !== "logical"
        ) {
          snapshot.candidateCount++;
          if (watchedPath) {
            // A no-op preview has an observed candidate but no change events.
            if (argv[0] === "normalize" && argv.includes("--dry-run"))
              snapshot.normalizationChanges[event.path] ??= [];
            snapshot.deliveredCandidates[event.path] = event;
          }
        } else if (event.type === "written" && watchedPath) {
          snapshot.written[event.path] = event;
        } else if (
          event.type === "normalization-preview-change" &&
          watchedPath
        ) {
          // The fixture contains at most one normalization change per target.
          const changes = (snapshot.normalizationChanges[event.path] ??= []);
          if (changes.length === 0) changes.push(event);
          else protocol.valid = false;
        } else if (event.type === "format-preview-change" && watchedPath) {
          snapshot.candidates ??= {};
          snapshot.candidates[event.path] = event;
        }
      }
    }
    const stdoutWrite = process.stdout.write;
    process.stdout.write = function (chunk, encoding, callback) {
      const delivered = typeof encoding === "function" ? encoding : callback;
      const observe = (modules) => {
        try {
          consume(chunk, modules);
        } catch (error) {
          protocol.schemaValid = false;
          delivered?.(error);
          return;
        }
        delivered?.();
      };
      // The CLI has already loaded this validator before its first event.
      // Resolve the cached export here and retain the original cold import cost.
      validatorModules ??= Promise.all([
        import(eventModule),
        schemaVersion === 7
          ? import(pathToFileURL(join(subject, "src/command-result.js")))
          : undefined,
      ]);
      validatorModules.then(observe, (error) => {
        protocol.schemaValid = false;
        delivered?.(error);
      });
      return true;
    };
    const sampler = setInterval(() => {
      if (activeSample) return;
      activeSample = scratchBytes(scratch)
        .then((bytes) => {
          snapshot.sampleScratchPeakBytes = Math.max(
            bytes,
            snapshot.sampleScratchPeakBytes,
          );
        })
        .catch((error) => {
          sampleError ??= error.message;
        })
        .finally(() => {
          activeSample = undefined;
        });
    }, 50);
    const started = performance.now();
    let progressError;
    const mark = (phase) => {
      if (!progressPath) return;
      try {
        appendFileSync(
          progressPath,
          JSON.stringify({
            phase,
            id,
            elapsedMs: performance.now() - started,
            lastEvent: last?.type ?? null,
            captures:
              nativeWork.originalCaptures.count +
              nativeWork.transformedCaptures.count,
            boundCandidates: nativeWork.boundCandidates.count,
            acknowledged: nativeWork.nativeAcknowledgements,
          }) + "\n",
        );
      } catch (error) {
        progressError ??= error.message;
      }
    };
    mark("started");
    const progress = setInterval(() => mark("running"), 5000);
    try {
      snapshot.exit = await runJsonQualityCli(argv);
    } finally {
      snapshot.commandMs = performance.now() - started;
      clearInterval(sampler);
      clearInterval(progress);
      current = undefined;
      process.stdout.write = stdoutWrite;
      observation.restore();
      snapshot.native = nativeObserver.finish();
    }
    await activeSample;
    snapshot.processHighWaterRssBytes = process.resourceUsage().maxRSS * 1024;
    snapshot.scratchSettled = (await fs.readdir(scratch)).length === 0;
    snapshot.scratchSampleError = sampleError ?? null;
    snapshot.nativeManagedEventPeakBytes = nativeManaged;
    snapshot.nativeScratchEventPeakBytes = nativeScratch;
    snapshot.externalProviderCalls = null;
    snapshot.eventParseComplete = carry.length === 0;
    if (reader && protocol.commandValid !== false) {
      try {
        reader.finish({
          status: snapshot.exit,
          complete: snapshot.eventParseComplete,
        });
        protocol.commandValid = true;
      } catch {
        protocol.commandValid = false;
      }
    }
    protocol.valid &&= !sourceOpen;
    protocol.originalSourceSha256 = originals.digest("hex");
    protocol.candidateSourceSha256 = candidates.digest("hex");
    snapshot.eventProtocol = protocol;
    snapshot.eventIdMismatch = eventIdMismatch;
    snapshot.stdoutEventSha256 = eventsDigest.digest("hex");
    snapshot.stdoutEventBytes = responseBytes;
    snapshot.final = last;
    const opened = observation.opened.filter(fixturePath);
    const unrelated = (name) =>
      name.startsWith("unrelated/") && !targets.includes(name);
    snapshot.bodyOpens = opened.length;
    snapshot.unrelatedBodyOpens = opened.filter(unrelated).length;
    snapshot.openedTargets = [
      ...new Set(opened.filter((name) => !unrelated(name))),
    ];
    snapshot.unrelatedBodyReadBytes = Object.entries(snapshot.bodyReadBytes)
      .filter(([name]) => unrelated(name))
      .reduce((sum, [, count]) => sum + count, 0);
    snapshot.unrelatedSentinelBodyReadBytes =
      snapshot.bodyReadBytes["unrelated/invalid.json"] ?? 0;
    snapshot.targetBodyReadBytes = Object.fromEntries(
      Object.entries(snapshot.bodyReadBytes).filter(
        ([name]) => !unrelated(name),
      ),
    );
    delete snapshot.bodyReadBytes;
    snapshot.dataDirectories = observation.directories.filter(
      (path) => path === "" || fixturePath(path),
    );
    snapshot.replacements = observation.replacements;
    snapshot.workerStarts = observation.workers;
    // The test hooks also include synchronous child calls. A directly
    // launched ChildProcess need not pass through the diagnostics publisher.
    const children = [
      ...new Set([...observation.processes, ...directChildren]),
    ];
    snapshot.childStarts = children.length;
    snapshot.otherProcessStarts = children.length - snapshot.git.length;
    snapshot.failureDeliveryStarts = children.filter(isFailureDelivery).length;
    if (selected) {
      const peer = (path) =>
        path !== ".json-quality.json" &&
        !targets.includes(path) &&
        (watched.has(path) ||
          path === "protected.json" ||
          path.startsWith("unrelated/"));
      snapshot.unrequestedFixtureOpens = opened.filter(peer).length;
      snapshot.stoppedBeforeNextCall = Boolean(
        (targets.includes("protected.json") &&
          (snapshot.openedTargets.includes("protected.json") ||
            Object.hasOwn(snapshot.targetBodyReadBytes, "protected.json"))) ||
        snapshot.unrequestedFixtureOpens ||
        (!targets.includes("unrelated/invalid.json") &&
          snapshot.unrelatedSentinelBodyReadBytes !== 0) ||
        snapshot.unrelatedBodyReadBytes ||
        snapshot.unrelatedBodyOpens ||
        snapshot.dataDirectories.length ||
        snapshot.workerStarts ||
        snapshot.otherProcessStarts !== snapshot.failureDeliveryStarts ||
        snapshot.git.some(
          ({ operation }) => !selectedGitOperation(operation),
        ) ||
        Object.entries(snapshot.native.providerRegistrations).some(
          ([kind, count]) => kind !== "physical" && count > 0,
        ),
      );
    }
    mark("finished");
    snapshot.progressError = progressError ?? null;
    result.push(snapshot);
    if (
      !protocol.schemaValid ||
      !protocol.valid ||
      snapshot.stoppedBeforeNextCall ||
      snapshot.progressError
    )
      break;
  }
} finally {
  ChildProcess.prototype.spawn = launch;
  nativeObserver.restore();
  restoreSelectionHooks();
}
process.stdout.write("@@selection-report@@" + JSON.stringify(result) + "\n");
