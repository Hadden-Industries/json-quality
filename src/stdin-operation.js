// SPDX-License-Identifier: AGPL-3.0-only
// Scoped stdin operations share native capture, policy and finite transforms.
import { capacityError, isCapacityCode } from "./resource-profile.js";
import { requireIncluded } from "./repository-selection.js";
import { randomUUID } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { installedNativeComponent } from "./installed-component.js";
import { NativeSession } from "./native-session.js";
import {
  closeOwnedSession,
  createValueSession,
  createTransformValueSession,
} from "./value-session.js";
import { openSelectedExecution } from "./selected-check.js";
import { resolveExecutionResources } from "./execution-resources.js";
import {
  createExecutionDeadline,
  setupBeforeDeadline,
} from "./execution-deadline.js";
import { stdinContract } from "./stdin-contract.js";
export { stdinContract } from "./stdin-contract.js";
import {
  localProtection,
  requireIndependentTargets,
  requirePolicyRewriteBytes,
  requirePolicyRewriteCandidate,
} from "./rewrite-eligibility.js";
import { resolveJsonSourceContract } from "./configuration.js";
import { assertRepositoryPath } from "./paths.js";
import { encodeRequestControl } from "./control-snapshot.js";
import { sourceText } from "./retained-transform-source.js";
import { transformResources } from "./transform-capabilities.js";
import { assertJsonQualityEvent } from "./events.js";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };

/** Check existing ancestors without opening virtual target contents. */
export function assertVirtualSourcePath(
  /** @type {*} */ root,
  /** @type {*} */ path,
) {
  assertRepositoryPath(path);
  let current = root;
  const parts = path.split("/");
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    let stat;
    try {
      stat = lstatSync(current, { bigint: true });
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT")
        return;
      throw error;
    }
    if (
      stat.isSymbolicLink() ||
      (index === parts.length - 1 ? !stat.isFile() : !stat.isDirectory())
    )
      throw new TypeError("Nonregular virtual source path.");
    const actual = relative(
      realpathSync.native(root),
      realpathSync.native(current),
    )
      .split(sep)
      .join("/");
    if (actual !== parts.slice(0, index + 1).join("/"))
      throw new TypeError(
        "Virtual source path must use its actual filesystem spelling.",
      );
    if (index === parts.length - 1) return stat;
  }
}

/** A missing Windows spelling could become the actual bootstrap file when
 * saved. Existing names let pathname metadata distinguish a private file in
 * a case-sensitive directory without opening either virtual file body. */
function virtualRepairPath(
  /** @type {string} */ root,
  /** @type {string} */ path,
) {
  const file = assertVirtualSourcePath(root, path);
  const policyPath = ".json-quality.json";
  if (
    process.platform !== "win32" ||
    path === policyPath ||
    path.toLowerCase() !== policyPath
  )
    return path;
  let policy;
  try {
    policy = lstatSync(join(root, policyPath), { bigint: true });
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== "ENOENT")
      throw error;
  }
  if (
    (!file && !policy) ||
    (file && policy && file.dev === policy.dev && file.ino === policy.ino)
  )
    return policyPath;
  return path;
}

/** @returns {Promise<any>} */
async function rawOwner(/** @type {*} */ options) {
  const component = await installedNativeComponent(),
    numericResources = resolveExecutionResources(
      {},
      {
        capacityLimits: options.capacityLimits,
        runtimeControls: options.runtimeControls,
      },
    ),
    directory = options.temporaryDirectory ?? tmpdir();
  if (!isAbsolute(directory))
    throw new TypeError("Temporary directory must be absolute.");
  const requestId = options.requestId ?? randomUUID();
  if (typeof requestId !== "string" || !requestId || !requestId.isWellFormed())
    throw new TypeError("Expected a well-formed request ID.");
  let requestPoints = 0;
  for (const point of requestId) {
    void point;
    if (
      numericResources.admission.maxRequestIdCodePoints !== null &&
      ++requestPoints > numericResources.admission.maxRequestIdCodePoints
    )
      throw capacityError("request-id-capacity");
  }
  const controlStateBytes = String(
    encodeRequestControl(
      { requestId },
      numericResources.admission.maxRequestBytes,
    ).length *
      5 +
      512,
  );
  const core = new NativeSession(
      component,
      join(directory, "json-quality-stdin-" + randomUUID()),
    ),
    values = createValueSession(core),
    deadline = createExecutionDeadline(
      numericResources.runtime.maxCheckTimeMs,
      [options.signal],
    ),
    signal = deadline.signal;
  const abort = () => core.cancel();
  signal.addEventListener("abort", abort, { once: true });
  const close = async () => {
    try {
      await values.close();
    } finally {
      signal.removeEventListener("abort", abort);
      deadline.dispose();
    }
  };
  try {
    await setupBeforeDeadline(signal, () =>
      core.configure(numericResources.native),
    );
    await setupBeforeDeadline(signal, () =>
      core.command("adopt-control-state", {
        byteLength: controlStateBytes,
      }),
    );
    return {
      core,
      values,
      numericResources,
      resources: numericResources.wire,
      controlStateBytes,
      signal,
      requestId,
      close,
      recheck: async () => signal.throwIfAborted(),
    };
  } catch (error) {
    await closeOwnedSession({ close });
    throw error;
  }
}

function scoped(
  /** @type {*} */ event,
  /** @type {*} */ owner,
  /** @type {*} */ scope,
  /** @type {*} */ path,
) {
  return assertJsonQualityEvent({
    ...event,
    schemaVersion: cohort.eventSchemaVersion,
    requestId: owner.requestId,
    ...(path === undefined ? {} : { path }),
    ...(["source", "terminal"].includes(event.type)
      ? { operation: "check", operationScope: scope }
      : {}),
  });
}

/** Enforce the virtual policy file's bootstrap limit as its bytes arrive. */
async function* policyRewriteInput(
  /** @type {AsyncIterable<Uint8Array>} */ input,
  /** @type {string} */ path,
  /** @type {number} */ maximumBytes,
) {
  let length = 0;
  for await (const fragment of input) {
    if (ArrayBuffer.isView(fragment)) {
      length += fragment.byteLength;
      requirePolicyRewriteBytes(path, length, maximumBytes, "input");
    }
    yield fragment;
  }
}

/** Internal CLI source operation. It returns source bytes only after cleanup. */
export async function executeStdinOperation(
  /** @type {*} */ options,
  /** @type {*} */ { emit, ready, admitCheck } = {},
) {
  const {
    operation,
    source,
    path,
    root,
    contract: declared = {},
    transformControls,
    ...controls
  } = options;
  const policyAware = root !== undefined;
  if (source?.[Symbol.asyncIterator] === undefined)
    throw new TypeError("Expected a raw byte stream.");
  if (!["check", "format", "normalize"].includes(operation))
    throw new TypeError("Unsupported stdin operation.");
  if (policyAware && path === undefined)
    throw new TypeError("Policy-aware stdin requires --stdin-filepath.");
  if (policyAware && Object.keys(declared).length)
    throw new TypeError("Explicit contracts cannot replace repository policy.");
  let owner, view, transformed;
  let result, targetPath;
  /** @type {unknown[]} */
  const failures = [];
  try {
    owner = policyAware
      ? await openSelectedExecution({ root, ...controls })
      : await rawOwner(controls);
    await ready?.(owner);
    const scope = {
      kind: "stdin",
      policy: policyAware ? "repository" : "explicit-contract",
      completeRepositoryCheck: false,
    };
    if (policyAware) {
      targetPath = path;
      if (operation === "check") assertVirtualSourcePath(owner.root, path);
      else {
        targetPath = virtualRepairPath(owner.root, path);
        for (const name of new Set([path, targetPath]))
          requireIncluded(
            owner.decide,
            name,
            "Stdin transform",
            "rewrite-protected",
          );
      }
    }
    const contract = policyAware
      ? owner.contractFor(path, undefined, true)
      : stdinContract(declared, path);
    if (contract.expected?.linkedDocuments !== undefined)
      throw new TypeError(
        "Linked-document obligations require the full repository check.",
      );
    const encoded = encodeRequestControl(
      contract,
      owner.numericResources.admission.maxRequestBytes,
    );
    const baseBytes =
      BigInt(owner.controlStateBytes) + BigInt(encoded.length) * 5n + 4096n;
    const { core, signal } = owner;
    await setupBeforeDeadline(signal, () =>
      core.command("resize-control-state", {
        byteLength: String(baseBytes),
      }),
    );
    const execution = { ...owner, controlStateBytes: String(baseBytes) };
    if (operation !== "check") {
      // The literal editor name and the canonical policy can be aliases.
      // Neither spelling may grant a permission denied by the other.
      let prohibited;
      if (policyAware) {
        const policy = owner.policy;
        const names = new Set([path, targetPath]);
        requireIndependentTargets(policy, names);
        for (const name of names) {
          prohibited = localProtection(
            name,
            name === path ? contract : owner.contractFor(name, undefined, true),
            (directory) => resolveJsonSourceContract(directory, policy),
            operation,
          );
          if (prohibited) break;
        }
      } else
        prohibited =
          contract.format === "jsonl" ||
          (operation === "normalize" &&
            (contract.normalization === "preserve" ||
              contract.nfcExemptStringValues?.length));
      if (prohibited)
        throw new TypeError(
          "The selected source policy does not permit this stdin transform.",
        );
    }
    if (operation === "check") {
      admitCheck?.(contract);
      await emit?.(
        assertJsonQualityEvent({
          type: "selection",
          operation,
          schemaVersion: cohort.eventSchemaVersion,
          requestId: owner.requestId,
          root: owner.root,
          operationScope: scope,
          inputKind: "stdin",
          selectedSourceCount: "1",
          resources: owner.resources,
          ...owner.provenance,
          coreSourceInputsSha256:
            owner.implementationIdentity.coreSourceInputsSha256,
        }),
      );
    }
    /** @type {*} */
    let captured;
    let terminal, originalSource;
    view = createTransformValueSession(owner.core, {
      onCapture(/** @type {*} */ value) {
        captured = value;
      },
    });
    // Original layout is repairable. Disabling only presentation checks retains
    // strict syntax, numeric/Unicode safety and selected byte/diagnostic pins.
    // With that preflight contract, formatEligible admits ordinary NFC findings
    // for either repair; operation-specific eligibility belongs to the candidate.
    const originalContract =
      operation === "check"
        ? contract
        : { ...contract, checkPresentation: false };
    const input =
      policyAware &&
      operation !== "check" &&
      targetPath === ".json-quality.json" &&
      owner.bootstrapPolicyBytes !== null
        ? policyRewriteInput(source, targetPath, owner.bootstrapPolicyBytes)
        : source;
    for await (const event of view.check(input, originalContract, {
      retainValues: operation !== "check",
      signal: owner.signal,
    })) {
      if (event.type === "source") originalSource = event.source;
      if (event.type === "terminal") terminal = event;
      if (
        operation === "check" ||
        event.type === "finding" ||
        event.type === "nfc-key-collision-risk"
      )
        await emit?.(scoped(event, owner, scope, contract.path));
    }
    if (!terminal || !captured)
      throw new Error("Incomplete stdin source assessment.");
    if (!terminal.rulesComplete || !terminal.diagnosticsComplete)
      throw new Error("Incomplete stdin source diagnostics.");
    if (operation === "check") {
      if (policyAware) assertVirtualSourcePath(owner.root, path);
      await owner.recheck();
      result = {
        terminal: assertJsonQualityEvent({
          type: "selection-terminal",
          operation,
          schemaVersion: cohort.eventSchemaVersion,
          requestId: owner.requestId,
          operationScope: scope,
          inputKind: "stdin",
          selectedSourceCount: "1",
          completedSourceCount: "1",
          complete: true,
          diagnosticsComplete: terminal.diagnosticsComplete,
          qualityPassed: terminal.qualityPassed,
          contractSatisfied: terminal.contractSatisfied,
          policyObservationComplete: true,
          inputComplete: true,
        }),
      };
    } else {
      const eligibility =
        operation === "format" ? "formatEligible" : "normalizeEligible";
      if (!terminal.formatEligible)
        result = {
          refused: true,
          message:
            "The complete input assessment refused the requested transform.",
        };
      else {
        const transformLimits = transformResources(
          policyAware ? owner.policy.transformControls : undefined,
          transformControls,
        );
        const text = await sourceText(execution, captured, transformLimits);
        transformed = await (
          operation === "format"
            ? (await import("./native-formatting.js")).formatSource
            : (await import("./native-normalization.js")).normalizeSource
        )(text, {
          core: owner.core,
          parentSource: captured.source,
          controlStateBytes: String(baseBytes),
          capacityLimits: owner.numericResources.admission,
          runtimeControls: owner.numericResources.runtime,
          transformControls: transformLimits,
          signal: owner.signal,
          allowEmptyKeys: contract.allowEmptyKeys,
          normalization: contract.normalization,
          nfcExemptStringValues: contract.nfcExemptStringValues,
          allowSourceRewrites: contract.allowSourceRewrites,
          owner: contract.owner,
          reason: contract.reason,
        });
        if (policyAware)
          requirePolicyRewriteCandidate(
            targetPath,
            operation,
            text,
            transformed.text,
            owner.bootstrapPolicyBytes,
          );
        const output = Buffer.from(transformed.text);
        let checked;
        for await (const event of view.check(output, contract, {
          retainValues: false,
          signal: owner.signal,
          transformOf: originalSource,
        })) {
          if (event.type === "terminal") checked = event;
        }
        if (!checked) throw new Error("Incomplete stdin candidate assessment.");
        if (!checked.rulesComplete || !checked.diagnosticsComplete)
          throw new Error("Incomplete stdin candidate diagnostics.");
        if (
          !checked[eligibility] ||
          (contract.expected !== undefined && checked.expectedMatched !== true)
        )
          result = {
            refused: true,
            message:
              "The derived source does not satisfy its transform contract.",
          };
        else {
          if (policyAware && virtualRepairPath(owner.root, path) !== targetPath)
            throw new Error("Virtual policy path changed during repair.");
          await owner.recheck();
          result = {
            output,
            qualityPassed: checked.qualityPassed,
            findingCount: checked.findingCount,
          };
        }
      }
    }
  } catch (error) {
    failures.push(error);
  } finally {
    // No success or source payload escapes before every owned resource settles.
    let /** @type {{error: unknown}|undefined} */ releaseFailure;
    try {
      await transformed?.release();
    } catch (error) {
      releaseFailure = { error };
    }
    try {
      if (view) await closeOwnedSession(view);
    } catch (error) {
      failures.push(error);
    }
    try {
      if (owner) await closeOwnedSession(owner);
    } catch (error) {
      failures.push(error);
    }
    if (releaseFailure) {
      const { error } = releaseFailure;
      const primary = failures[0];
      // A refused native quota can cancel the core before its workspace can
      // be resized. Only a settled owner makes this release refusal harmless.
      const settledQuotaRefusal =
        failures.length === 1 &&
        primary instanceof Error &&
        "code" in primary &&
        typeof primary.code === "string" &&
        isCapacityCode(primary.code) &&
        error instanceof Error &&
        "code" in error &&
        error.code === "cancelled";
      if (!settledQuotaRefusal) failures.push(error);
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length)
    throw Object.assign(
      new AggregateError(
        failures,
        failures
          .map((error) =>
            String(error instanceof Error ? error.message : error),
          )
          .join("; "),
      ),
      { code: "cleanup-failed" },
    );
  controls.signal?.throwIfAborted();
  if (!result) throw new Error("Missing complete stdin operation result.");
  if (targetPath === ".json-quality.json" && result.output) {
    await owner.bootstrapEditedPolicy(result.output);
    if (virtualRepairPath(owner.root, path) !== targetPath)
      throw new Error("Virtual policy path changed during repair.");
  }
  return result;
}
