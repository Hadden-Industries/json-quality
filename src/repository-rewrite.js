// SPDX-License-Identifier: AGPL-3.0-only
// Explicit finite file effects after complete peer and candidate preflight.
import { createHash } from "node:crypto";
import { constants as bufferLimits } from "node:buffer";
import {
  normalizationSequence,
  physicalIdentity,
} from "./source-observation.js";
import { requireIncluded } from "./repository-selection.js";
import { assertRepositoryPath, assertRegularSource } from "./paths.js";
import { realpath, lstat } from "node:fs/promises";
import { relative, sep } from "node:path";

import {
  repositoryMembers,
  repositorySourceContract,
} from "./repository-check.js";
import { recheckRepositorySource } from "./repository-source.js";
import { recheckPolicyObservation } from "./policy-bootstrap.js";
import { recheckNativeAuthorities } from "./native-provider.js";
import {
  recheckRepositoryDiscovery,
  recheckRepositoryWriteDiscovery,
} from "./repository-discovery.js";
import { gitIgnoreBatchLimits, ignoredGitPaths } from "./git-ignore.js";
import { formatSource } from "./native-formatting.js";
import { normalizeSource } from "./native-normalization.js";
import {
  preflightReplacementAccess,
  proveReplacementAccess,
  replaceObservedSource,
} from "./guarded-replacement.js";
import {
  transformResources,
  transformWorkspaceReservation,
} from "./transform-capabilities.js";
import {
  localProtection,
  requirePolicyRewriteBytes,
  requirePolicyRewriteCandidate,
} from "./rewrite-eligibility.js";
import { crossesGitBoundary } from "./selected-authority.js";
import { sourceBytes, sourceText } from "./retained-transform-source.js";
import { exceedsQuota, isCapacityCode } from "./resource-profile.js";
import { isRewriteQualityRefusal } from "./events.js";

/** Resolve an explicit named or all-file selection before candidate work.
 * The public session has already snapshotted caller-owned options. */
function selection(
  /** @type {*} */ operation,
  /** @type {*} */ options,
  /** @type {*} */ controls,
) {
  if (
    !["format", "normalize"].includes(operation) ||
    !options ||
    typeof options !== "object" ||
    Array.isArray(options) ||
    Object.keys(options).some(
      (key) => !["all", "files", "transformControls", "dryRun"].includes(key),
    ) ||
    Object.hasOwn(options, "all") === Object.hasOwn(options, "files") ||
    (Object.hasOwn(options, "all") && options.all !== true) ||
    (Object.hasOwn(options, "files") &&
      (!Array.isArray(options.files) || !options.files.length))
  )
    throw new TypeError(
      "Choose exactly one rewrite selection: nonempty files or all: true.",
    );
  if (options.dryRun !== undefined && typeof options.dryRun !== "boolean")
    throw new TypeError("Expected dryRun boolean.");
  if (Object.hasOwn(options, "all")) return null;
  if (exceedsQuota(options.files.length, controls.maximumWritePaths))
    throw Object.assign(new TypeError("Explicit write-path quota exceeded."), {
      code: "rewrite-capacity",
    });
  const selected = new Set();
  for (const path of options.files) {
    assertRepositoryPath(path);
    if (selected.has(path))
      throw new TypeError("Duplicate explicit write path.");
    selected.add(path);
  }
  return selected;
}

/** Classify known ineligible members only. A missing observation or an
 * ambiguous physical identity is an operational failure, never a skip. */
async function rewriteProtection(
  /** @type {*} */ root,
  /** @type {*} */ member,
  /** @type {*} */ execution,
  /** @type {string} */ operation,
) {
  if (member.kind !== "physical") return "nonphysical";
  // Case-insensitive filesystems can resolve the canonical bootstrap name
  // to a differently spelled file. Such a target would evade policy-last
  // ordering and the candidate policy ceiling.
  if (
    member.path !== ".json-quality.json" &&
    execution.policyObservation &&
    member.observation === execution.policyObservation.observation
  )
    throw Object.assign(
      new Error(
        "Use canonical .json-quality.json policy spelling before repair.",
      ),
      { code: "rewrite-protected" },
    );
  requireIncluded(
    execution.decide,
    member.path,
    "Write target",
    "rewrite-protected",
  );
  const protection = localProtection(
    member.path,
    execution.contractFor(member.path, { tracked: member.provider === "git" }),
    execution.contractFor,
    operation,
  );
  if (protection) return protection;
  if (!execution.selectedAuthority && crossesGitBoundary(root, member.path))
    return "protected";
  if ((await lstat(assertRegularSource(root, member.path))).nlink !== 1)
    return "protected";
  // Windows Git/index spelling can differ from the actual directory entry.
  // Permission must also survive matching the canonical filesystem spelling;
  // otherwise an uppercase index alias can evade a pruned/protected ancestor.
  // Re-resolve each observed regular source rather than lowercasing policy
  // globs, which would conflate distinct case-sensitive Windows directories.
  if (process.platform === "win32") {
    const actual = relative(
      await realpath(root),
      await realpath(assertRegularSource(root, member.path)),
    )
      .split(sep)
      .join("/");
    requireIncluded(
      execution.decide,
      actual,
      "Write target",
      "rewrite-protected",
    );
    if (actual !== member.path)
      throw new Error(
        "Write target does not match filesystem spelling: " + member.path,
      );
  }
  if (
    (
      await execution.core.command("census-get-authority", {
        path: member.path,
      })
    ).result.authority
  )
    return "protected";
  return null;
}

async function withRewriteReservation(
  /** @type {*} */ execution,
  /** @type {number} */ bytes,
  /** @type {*} */ operation,
) {
  const controlStateBytes = String(
    BigInt(execution.controlStateBytes) + BigInt(bytes),
  );
  await execution.core.command("resize-control-state", {
    byteLength: controlStateBytes,
  });
  let operationFailed = false;
  try {
    return await operation(controlStateBytes);
  } catch (error) {
    operationFailed = true;
    throw error;
  } finally {
    try {
      await execution.core.command("resize-control-state", {
        byteLength: execution.controlStateBytes,
      });
    } catch (error) {
      // A refused native selection may cancel the core. Preserve that primary
      // refusal; the session owner still closes its resources after failure.
      // A cleanup failure must block success; an existing refusal takes priority.
      // eslint-disable-next-line no-unsafe-finally
      if (!operationFailed) throw error;
    }
  }
}

/** Selection and final preview each read fresh ignore decisions. Hold only
 * the current path batch under the reservation, including any split retries.
 */
async function checkIgnoreBatches(
  /** @type {*} */ root,
  /** @type {*} */ execution,
  /** @type {*} */ gitExecutable,
  /** @type {AsyncIterable<string>} */ input,
  /** @type {(paths: string[], ignored: Set<string>) => Promise<void>} */ apply,
) {
  if (execution.selectedAuthority?.standalone) {
    for await (const path of input) await apply([path], new Set());
    return;
  }
  const limits = gitIgnoreBatchLimits(execution.numericResources);
  return withRewriteReservation(
    execution,
    limits.reservationBytes,
    async () => {
      let /** @type {string[]} */ paths = [],
        bytes = 0;
      const flush = async () => {
        const ignored = await ignoredGitPaths(
          root,
          paths,
          execution,
          gitExecutable,
          limits.reservationBytes,
        );
        await apply(paths, ignored);
        paths = [];
        bytes = 0;
      };
      for await (const path of input) {
        const size = Buffer.byteLength(path) + 1;
        if (
          paths.length &&
          (paths.length === limits.maximumPaths ||
            bytes + size > limits.maximumInputBytes)
        )
          await flush();
        paths.push(path);
        bytes += size;
      }
      if (paths.length) await flush();
    },
  );
}

async function selectWritablePaths(
  /** @type {*} */ root,
  /** @type {*} */ execution,
  /** @type {*} */ selected,
  /** @type {*} */ gitExecutable,
  /** @type {*} */ operation,
  /** @type {*} */ maximumWritePaths,
  /** @type {{expectedCount?: string, identities?: any, plan?: {members: number, eligible: Buffer, selected: bigint}}} */ {
    expectedCount,
    identities,
    plan,
  } = {},
) {
  const core = execution.core;
  // Only the pending ignore batch holds its census slots and byte identities.
  const pending = new Map();
  const skipped = {
    protected: 0n,
    preserved: 0n,
    stream: 0n,
    nonphysical: 0n,
    ignored: 0n,
  };
  let eligible = 0n,
    examined = 0;
  const protectedSource = (/** @type {string} */ path) =>
    Object.assign(
      new Error(`Protected or undiscovered write source: ${path}`),
      { code: "rewrite-protected" },
    );
  async function* members() {
    if (selected) {
      for (const path of selected) {
        const member = (await core.command("census-get", { path })).result
          .member;
        if (!member || member.path !== path) throw protectedSource(path);
        yield member;
      }
    } else yield* repositoryMembers(core, execution.signal);
  }
  async function* eligiblePaths() {
    for await (const member of members()) {
      execution.signal?.throwIfAborted();
      const slot = examined++;
      if (plan && slot >= plan.members) throw incompleteEligibilityCensus();
      const reason = await rewriteProtection(
        root,
        member,
        execution,
        operation,
      );
      if (identities && member.kind === "physical") {
        const tuple = physicalIdentity(
          member.path,
          member.sha256,
          member.byteLength,
        );
        identities.checked.update(tuple);
        if (!reason) pending.set(member.path, { slot, tuple });
      }
      if (!reason) yield member.path;
      else if (selected) {
        if (reason === "preserved")
          throw Object.assign(
            new TypeError(
              "Normalization is forbidden by preservation policy: " +
                member.path,
            ),
            { code: "rewrite-protected" },
          );
        throw protectedSource(member.path);
      } else skipped[reason]++;
    }
  }
  await checkIgnoreBatches(
    root,
    execution,
    gitExecutable,
    eligiblePaths(),
    async (paths, ignored) => {
      for (const path of paths) {
        const observed = pending.get(path);
        if (identities) {
          if (!ignored.has(path)) identities.selected.update(observed.tuple);
          pending.delete(path);
        }
        if (ignored.has(path)) {
          if (selected) throw protectedSource(path);
          skipped.ignored++;
          continue;
        }
        eligible++;
        if (!plan && exceedsQuota(eligible, maximumWritePaths))
          throw Object.assign(
            new Error("Eligible write-path quota exceeded."),
            { code: "rewrite-capacity" },
          );
        if (plan) {
          const { slot } = observed;
          plan.eligible[Math.floor(slot / 8)] |= 1 << (slot % 8);
          continue;
        }
        if (expectedCount !== undefined) {
          const { candidate } = (await core.command("rewrite-get", { path }))
            .result;
          if (!candidate)
            throw Object.assign(
              new Error("Write permission changed: " + path),
              { code: "rewrite-stale" },
            );
          continue;
        }
        await selectNativeRewrite(core, path);
      }
    },
  );
  if (plan && examined !== plan.members) throw incompleteEligibilityCensus();
  if (plan) plan.selected = eligible;
  if (expectedCount !== undefined && String(eligible) !== expectedCount)
    throw Object.assign(
      new Error("Write permission changed during preflight."),
      { code: "rewrite-stale" },
    );
  return Object.freeze(
    Object.fromEntries(
      Object.entries(skipped).map(([reason, total]) => [reason, String(total)]),
    ),
  );
}

function incompleteEligibilityCensus() {
  return Object.assign(new Error("Incomplete rewrite eligibility census."), {
    code: "rewrite-stale",
  });
}

async function selectNativeRewrite(
  /** @type {*} */ core,
  /** @type {string} */ path,
) {
  try {
    await core.command("rewrite-select", { path });
  } catch (error) {
    // The native selector also uses this refusal for a parse failure.
    if (nativeRefusalCode(error) === "source-not-positive-retained-document")
      throw Object.assign(
        new Error("rewrite-unsafe-source", { cause: error }),
        { code: "rewrite-unsafe-source" },
      );
    throw error;
  }
}

async function admitBulkSelection(
  /** @type {string} */ root,
  /** @type {*} */ execution,
  /** @type {*} */ gitExecutable,
  /** @type {string} */ operation,
  /** @type {*} */ maximumWritePaths,
  /** @type {*} */ identities,
  /** @type {*} */ scope,
) {
  const { core, signal } = execution;
  const { result } = await core.command("census-status");
  if (!result.complete) throw incompleteEligibilityCensus();
  const members = Number(result.inventoryMemberCount);
  const bytes = Math.ceil(members / 8);
  if (
    !Number.isSafeInteger(members) ||
    members < 0 ||
    bytes > bufferLimits.MAX_LENGTH
  )
    throw Object.assign(
      new Error("Rewrite eligibility reservation exceeded."),
      {
        code: "rewrite-capacity",
      },
    );
  await withRewriteReservation(
    execution,
    bytes,
    async (/** @type {string} */ controlStateBytes) => {
      const reserved = { ...execution, controlStateBytes };
      // The native index owns membership and its stable order. Retain one bit
      // per slot under the control-state reservation, never a list of paths.
      const plan = { members, eligible: Buffer.alloc(bytes), selected: 0n };
      scope.skippedPathCounts = await selectWritablePaths(
        root,
        reserved,
        null,
        gitExecutable,
        operation,
        maximumWritePaths,
        { plan, identities },
      );
      if (exceedsQuota(plan.selected, maximumWritePaths))
        throw Object.assign(new Error("Eligible write-path quota exceeded."), {
          code: "rewrite-capacity",
        });
      let slot = 0;
      for await (const member of repositoryMembers(core, signal)) {
        if (slot >= members) throw incompleteEligibilityCensus();
        if (plan.eligible[Math.floor(slot / 8)] & (1 << (slot % 8)))
          await selectNativeRewrite(core, member.path);
        slot++;
      }
      if (slot !== members) throw incompleteEligibilityCensus();
    },
  );
}

async function recheckPhysicalSources(
  /** @type {*} */ root,
  /** @type {*} */ execution,
) {
  const core = execution.core;
  // Preserve every full source rehash and its ordering. The fused indexed
  // cursor removes duplicate native round trips; one buffer is reused only
  // after each source's descriptor and EOF/path checks have settled.
  const buffer = Buffer.alloc(65536);
  let after = "";
  while (true) {
    execution.signal?.throwIfAborted();
    const { member } = (await core.command("rewrite-obs", { after })).result;
    if (!member) break;
    await recheckRepositorySource({
      root,
      member,
      signal: execution.signal,
      buffer,
    });
    after = member.path;
  }
}

async function fresh(
  /** @type {*} */ root,
  /** @type {*} */ execution,
  /** @type {*} */ gitExecutable,
  /** @type {*} */ afterWrites,
) {
  const core = execution.core;
  await recheckPhysicalSources(root, execution);
  const policy =
    execution.policyObservation &&
    (!execution.selectedAuthority || execution.targetsPolicy)
      ? (await core.command("rewrite-get", { path: ".json-quality.json" }))
          .result.candidate
      : null;
  await recheckPolicyObservation({
    root,
    member: policy?.written
      ? { ...execution.policyObservation, ...policy }
      : execution.policyObservation,
    signal: execution.signal,
  });
  if (execution.selectedAuthority) {
    await execution.selectedAuthority.recheck();
    return;
  }
  await recheckNativeAuthorities({
    root,
    session: core,
    signal: execution.signal,
  });
  await (
    afterWrites ? recheckRepositoryWriteDiscovery : recheckRepositoryDiscovery
  )({
    root,
    session: core,
    capacities: execution.resources.admission,
    terminationGraceMs: execution.numericResources.runtime.terminationGraceMs,
    gitExecutable,
    signal: execution.signal,
    contractFor: execution.contractFor,
    decide: execution.decide,
  });
}

async function* candidates(/** @type {*} */ core, /** @type {*} */ signal) {
  let after = "";
  while (true) {
    signal?.throwIfAborted();
    const candidate = (await core.command("rewrite-next", { after })).result
      .candidate;
    if (!candidate) return;
    yield candidate;
    after = candidate.path;
  }
}

async function* changedCandidates(
  /** @type {*} */ core,
  /** @type {*} */ signal,
  /** @type {string} */ count,
) {
  if (count === "0") return;
  let policy;
  for await (const candidate of candidates(core, signal)) {
    if (!candidate.changed) continue;
    if (candidate.path === ".json-quality.json") policy = candidate;
    else yield candidate;
  }
  if (policy) yield policy;
}

/** Resolve ignores before selected capture and at each final permission check. */
export async function assertNotIgnored(
  /** @type {string} */ root,
  /** @type {*} */ execution,
  /** @type {AsyncIterable<string>} */ names,
  /** @type {*} */ gitExecutable,
  /** @type {(path:string)=>Error} */ refusal,
) {
  await checkIgnoreBatches(
    root,
    execution,
    gitExecutable,
    names,
    async (batch, ignored) => {
      for (const path of batch) if (ignored.has(path)) throw refusal(path);
    },
  );
}

/** A preview may batch the final check. Actual writes supply only the member
 * about to be replaced after verifying the batch before the first stage.
 */
async function assertWritePermissions(
  /** @type {*} */ root,
  /** @type {Iterable<any> | AsyncIterable<any>} */ members,
  /** @type {*} */ execution,
  /** @type {*} */ gitExecutable,
  /** @type {string} */ operation,
) {
  const changed = (/** @type {string} */ path) =>
    Object.assign(new Error(`Write permission changed: ${path}`), {
      code: "rewrite-stale",
    });
  async function* paths() {
    for await (const member of members) {
      execution.signal?.throwIfAborted();
      if (await rewriteProtection(root, member, execution, operation))
        throw changed(member.path);
      yield member.path;
    }
  }
  await assertNotIgnored(root, execution, paths(), gitExecutable, changed);
}

async function* candidateMembers(/** @type {*} */ execution) {
  const { core, signal } = execution;
  for await (const { path } of candidates(core, signal))
    yield (await core.command("census-get", { path })).result.member;
}

function nativeRefusalCode(/** @type {unknown} */ error) {
  return /** @type {NodeJS.ErrnoException} */ (error)?.code ?? "";
}

/** Internal effect owner for one closed physical or repository census. It
 * never collects file bodies/candidates in JS. Policy is formatted last so its
 * frozen observation governs every earlier effect. Failure reports confirmed
 * writes and an uncertain current path; no batch-atomicity claim is made.
 */
export async function* rewritePhysicalSources(
  /** @type {*} */ execution,
  /** @type {*} */ { root, gitExecutable },
  /** @type {*} */ operation,
  /** @type {*} */ options = {},
) {
  const controls = transformResources(
      execution.policyTransformControls,
      options.transformControls,
    ),
    selected = selection(operation, options, controls),
    core = execution.core,
    /** @type {*} */ scope = {
      operationScope: Object.freeze({
        kind: execution.selectedAuthority ? "selected-files" : "repository",
        policy: "repository",
        completeRepositoryCheck: false,
      }),
      selectionBasis: selected ? "named" : "all",
    };
  let written = 0n,
    uncertainPath = null,
    preflightComplete = false,
    afterWrites = false,
    candidateFindings = 0n;

  // A changed ignore file may neither alter a JSON observation nor change
  // the index. Replay bulk selection to detect a newly eligible name even
  // when the original candidate set was empty.
  const recheckTargets = async (
    /** @type {string} */ selectedPathCount,
    /** @type {*} */ currentExecution = execution,
  ) => {
    if (!selected) {
      const current = await selectWritablePaths(
        root,
        currentExecution,
        selected,
        gitExecutable,
        operation,
        controls.maximumWritePaths,
        { expectedCount: selectedPathCount },
      );
      for (const [reason, count] of Object.entries(scope.skippedPathCounts))
        if (current[reason] !== count)
          throw Object.assign(new Error("Rewrite eligibility changed."), {
            code: "rewrite-stale",
          });
    } else if (selectedPathCount !== "0")
      await assertWritePermissions(
        root,
        candidateMembers(currentExecution),
        currentExecution,
        gitExecutable,
        operation,
      );
  };

  async function* bindCandidate(
    /** @type {*} */ member,
    /** @type {string} */ source,
  ) {
    let terminal;
    for await (const event of core.events()) {
      if (event.type === "terminal") terminal = event;
      yield { ...event, path: member.path, scope: "candidate" };
    }
    if (!terminal) throw new Error("Missing rewrite candidate assessment.");
    if (options.dryRun) {
      const eligible =
        member.kind === "physical"
          ? terminal[
              operation === "format" ? "formatEligible" : "normalizeEligible"
            ]
          : terminal.contractSatisfied;
      // Binding can end the native session. Complete the freshness and
      // permission checks after delivery when a quality refusal is possible.
      if (!eligible) {
        await fresh(root, execution, gitExecutable, false);
        const { result } = await core.command("rewrite-status");
        const { controlStateReservationBytes } = (await core.command("metrics"))
          .result;
        // A physical transform can still hold its workspace until binding.
        await recheckTargets(result.selectedPathCount, {
          ...execution,
          controlStateBytes: controlStateReservationBytes,
        });
      }
      candidateFindings += BigInt(terminal.findingCount);
    }
    await core.command("rewrite-bind", { path: member.path, source });
  }

  try {
    if (selected)
      for (const path of selected)
        requireIncluded(
          execution.decide,
          path,
          "Write target",
          "rewrite-protected",
        );
    await core.command("rewrite-open", { operation });
    await fresh(root, execution, gitExecutable, false);
    const identities = selected
      ? undefined
      : { checked: createHash("sha256"), selected: createHash("sha256") };
    if (identities)
      await admitBulkSelection(
        root,
        execution,
        gitExecutable,
        operation,
        controls.maximumWritePaths,
        identities,
        scope,
      );
    else
      await selectWritablePaths(
        root,
        execution,
        selected,
        gitExecutable,
        operation,
        controls.maximumWritePaths,
      );
    for await (const candidate of candidates(core, execution.signal)) {
      const member = (
          await core.command("census-get", { path: candidate.path })
        ).result.member,
        contract = execution.contractFor(member.path, {
          tracked: member.provider === "git",
        }),
        capacityLimits = execution.numericResources.admission;
      requirePolicyRewriteBytes(
        member.path,
        member.byteLength,
        execution.bootstrapPolicyBytes,
        "input",
      );
      let /** @type {string | undefined} */ text = await sourceText(
          execution,
          member,
          controls,
        ),
        /** @type {ReturnType<typeof import("./transform-capabilities.js").retainedTransformResult> | undefined} */ transformed =
          await (operation === "format" ? formatSource : normalizeSource)(
            text,
            {
              core,
              parentSource: member.source,
              controlStateBytes: execution.controlStateBytes,
              capacityLimits,
              runtimeControls: execution.numericResources.runtime,
              transformControls: controls,
              signal: execution.signal,
              allowEmptyKeys: contract.allowEmptyKeys,
              normalization: contract.normalization,
              nfcExemptStringValues: contract.nfcExemptStringValues,
              preview: options.dryRun === true,
            },
          );
      requirePolicyRewriteCandidate(
        member.path,
        operation,
        text,
        transformed.text,
        execution.bootstrapPolicyBytes,
      );
      // Selected complete policy applies again after transformation. Preflight
      // writer parsing never substitutes for this final source obligation.
      const postReservation =
          BigInt(execution.controlStateBytes) +
          BigInt(
            transformWorkspaceReservation(
              Math.max(
                Buffer.byteLength(text),
                Buffer.byteLength(transformed.text),
              ),
              controls,
            ),
          ),
        heldReservation = BigInt(
          (await core.command("metrics")).result.controlStateReservationBytes,
        );
      if (postReservation > heldReservation)
        await core.command("resize-control-state", {
          byteLength: String(postReservation),
        });
      const captured = await core.capture(
        Buffer.from(transformed.text),
        { ...contract, path: member.path, format: "json" },
        { retainValues: true, transformOf: transformed.capture.source },
      );
      const sequence =
        options.dryRun && operation === "normalize"
          ? normalizationSequence()
          : undefined;
      if (sequence)
        for (const change of transformed.normalizationChanges)
          sequence.add(change);
      yield {
        type: "source",
        source: captured.source,
        byteLength: captured.byteLength,
        sha256: captured.sha256,
        path: member.path,
        candidateKind: "physical",
        ...(sequence ? { normalizationChangesSha256: sequence.digest() } : {}),
        sourceByteLength: member.byteLength,
        sourceSha256: member.sha256,
        changed:
          captured.sha256 !== member.sha256 ||
          captured.byteLength !== member.byteLength,
        scope: "candidate",
      };
      yield* bindCandidate(member, captured.source);
      if (options.dryRun && operation === "normalize")
        for (const change of transformed.normalizationChanges)
          yield {
            type: "normalization-preview-change",
            operation,
            path: member.path,
            sourceSha256: member.sha256,
            sourceByteLength: member.byteLength,
            ...change,
            ...execution.implementationIdentity,
          };
      text = undefined;
      await transformed.release();
      transformed = undefined;
    }
    while (true) {
      const member = (await core.command("rewrite-dependent")).result.member;
      if (!member) break;
      const link = member.linkage,
        source = (
          await core.command("rewrite-map-source", {
            source: link.containerSource,
          })
        ).result.source,
        value = (
          await core.command("rewrite-corresponding-value", {
            source,
            value: link.value,
          })
        ).result.value.id,
        context = { identity: member },
        contract = repositorySourceContract(
          member.path,
          execution.contractFor(member.path, context),
          context,
        ),
        captured = (
          await core.command("begin-linked-source", {
            value,
            encoding: link.encoding,
            contract: { ...contract, allowSourceRewrites: false },
            retainValues: true,
          })
        ).result;
      yield {
        type: "source",
        source: captured.source,
        byteLength: captured.byteLength,
        sha256: captured.sha256,
        path: member.path,
        candidateKind: "logical",
        scope: "candidate",
      };
      yield* bindCandidate(member, captured.source);
    }
    // Admission may end the native session on a failed peer. Revalidate
    // after the last provisional event while the observations are available.
    await fresh(root, execution, gitExecutable, false);
    if (options.dryRun) {
      const { result: original } = await core.command("census-status");
      if (!original.contractSatisfied) {
        const { result: current } = await core.command("rewrite-status");
        // The native total includes both bound candidates and untouched
        // peers, including expectation mismatches. Candidate findings alone
        // do not indicate a failing peer or require another ignore pass.
        if (BigInt(current.findingCount) !== candidateFindings)
          await recheckTargets(current.selectedPathCount);
      }
    }
    const admitted = (await core.command("rewrite-admit")).result;
    // The full batch must support creating a private sibling and preserving
    // access before preflight can be announced. Repeat after any pause and
    // at the first rename. Preview and unchanged files need no write access.
    const checkBatchAccess = async (proveTransfer = false) => {
      for await (const { path } of changedCandidates(
        core,
        execution.signal,
        admitted.changedPathCount,
      )) {
        const member = (await core.command("census-get", { path })).result
          .member;
        const destination = {
          root,
          member,
          binding: execution.rewriteBinding,
        };
        if (proveTransfer) await proveReplacementAccess(destination);
        else preflightReplacementAccess(destination);
      }
    };
    const recheckAdmittedTargets = () =>
      recheckTargets(admitted.selectedPathCount);
    const probed = !options.dryRun && admitted.changedPathCount !== "0";
    if (probed) {
      await recheckAdmittedTargets();
      await checkBatchAccess(true);
    }
    preflightComplete = true;
    yield {
      type: "write-preflight",
      ...(identities
        ? {
            checkedPhysicalSha256: identities.checked.digest("hex"),
            selectedPhysicalSha256: identities.selected.digest("hex"),
          }
        : {}),
      ...scope,
      operation,
      selectedPathCount: admitted.selectedPathCount,
      changedPathCount: admitted.changedPathCount,
      preflightComplete: true,
    };
    if (options.dryRun) {
      if (operation === "format") {
        for await (const candidate of candidates(core, execution.signal)) {
          const member = (
            await core.command("census-get", { path: candidate.path })
          ).result.member;
          yield {
            type: "format-preview-change",
            operation,
            path: candidate.path,
            changed: candidate.changed,
            sourceSha256: member.sha256,
            sourceByteLength: member.byteLength,
            candidateSha256: candidate.sha256,
            candidateByteLength: candidate.byteLength,
            ...execution.implementationIdentity,
          };
        }
      }
      // Consumers may pause between provisional records of either operation.
      await fresh(root, execution, gitExecutable, false);
      await recheckAdmittedTargets();
      const status = (await core.command("rewrite-status")).result;
      yield {
        type:
          operation === "format"
            ? "format-preview-terminal"
            : "normalization-preview-terminal",
        ...scope,
        operation,
        ...execution.implementationIdentity,
        selectedPathCount: status.selectedPathCount,
        changedPathCount: status.changedPathCount,
        complete: true,
        preflightComplete: true,
        sourceObservationsComplete: true,
        qualityPassed: status.qualityPassed,
        findingCount: status.findingCount,
      };
      return;
    }
    // Re-read indexed candidates for effects, with the mutable policy last.
    for await (const candidate of changedCandidates(
      core,
      execution.signal,
      admitted.changedPathCount,
    )) {
      const member = (
        await core.command("census-get", { path: candidate.path })
      ).result.member;
      // The caller can pause after preflight or any acknowledged write.
      // Recheck the whole selection before the first stage, then the current
      // destination before each later stage and again at the rename boundary.
      const recheckPermissions = afterWrites
        ? () =>
            assertWritePermissions(
              root,
              [member],
              execution,
              gitExecutable,
              operation,
            )
        : async () => {
            await recheckAdmittedTargets();
            await checkBatchAccess();
          };
      // Empty access probes also change directory timestamps. Compare the
      // actual entries using the same discovery check as staged writes.
      await fresh(root, execution, gitExecutable, afterWrites || probed);
      await recheckPermissions();
      const committed = await replaceObservedSource({
        root,
        member,
        candidate,
        chunks: sourceBytes(core, candidate.source, execution.signal),
        beforeRename: async () => {
          // The verified private stage has changed the directory timestamp.
          // Reconcile directory entries as for a prior owned replacement.
          await fresh(root, execution, gitExecutable, true);
          await recheckPermissions();
        },
        onRenameAttempt: () => {
          uncertainPath = member.path;
        },
        signal: execution.signal,
        transformControls: controls,
        binding: execution.rewriteBinding,
      });
      await core.command("rewrite-written", {
        path: member.path,
        observation: committed.observation,
      });
      written++;
      afterWrites = true;
      uncertainPath = null;
      yield {
        type: "written",
        operation,
        path: member.path,
        byteLength: committed.byteLength,
        sha256: committed.sha256,
      };
    }
    await fresh(root, execution, gitExecutable, afterWrites);
    await recheckAdmittedTargets();
    const status = (await core.command("rewrite-status")).result;
    if (!status.writesComplete)
      throw new Error("Incomplete repository replacement.");
    yield {
      type: "write-terminal",
      ...scope,
      operation,
      selectedPathCount: status.selectedPathCount,
      changedPathCount: status.changedPathCount,
      writtenPathCount: status.writtenPathCount,
      qualityPassed: status.qualityPassed,
      findingCount: status.findingCount,
      complete: true,
      writesComplete: true,
      preflightComplete: true,
      sourceObservationsComplete: true,
    };
  } catch (error) {
    // The verified binding and request-refused frames both carry typed codes.
    const observedCode = nativeRefusalCode(error);
    const code =
      observedCode === "source-stale" ? "rewrite-stale" : observedCode;
    const cancelled = execution.signal?.aborted === true;
    const qualityRefused =
      !cancelled && !preflightComplete && isRewriteQualityRefusal(code);
    if (qualityRefused && options.dryRun) {
      yield {
        type:
          operation === "format"
            ? "format-preview-terminal"
            : "normalization-preview-terminal",
        ...scope,
        operation,
        ...execution.implementationIdentity,
        complete: true,
        preflightComplete: false,
        sourceObservationsComplete: true,
        code,
        message: code,
      };
      return;
    }
    yield {
      type: "write-failure",
      ...scope,
      stage: preflightComplete
        ? options.dryRun
          ? "candidate"
          : "replacement"
        : "preflight",
      code: cancelled
        ? "rewrite-cancelled"
        : isCapacityCode(code)
          ? "rewrite-capacity"
          : qualityRefused ||
              [
                "rewrite-capacity",
                "rewrite-protected",
                "rewrite-stale",
                "rewrite-dependency",
              ].includes(code)
            ? code
            : "rewrite-failed",
      operation,
      complete: false,
      preflightComplete,
      writtenPathCount: String(written),
      uncertainPath,
      message: qualityRefused
        ? code
        : String(error instanceof Error ? error.message : error),
    };
  }
}
