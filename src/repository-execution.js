// SPDX-License-Identifier: AGPL-3.0-only
// Internal repository lifecycle owner composed by the supported session factory.
import { randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import { bootstrapJsonPolicy } from "./policy-bootstrap.js";
import { resolveExecutionResources } from "./execution-resources.js";
import {
  createExecutionDeadline,
  remainingDuration,
  setupBeforeDeadline,
} from "./execution-deadline.js";
import { repositorySelection } from "./repository-selection.js";
import { requireWorktreeRoot } from "./repository-discovery.js";
import { resolveJsonSourceContract } from "./configuration.js";
import { sourcePresentationContract } from "./source-presentation.js";
import { NativeSession } from "./native-session.js";
import { closeOwnedSession } from "./value-session.js";
import { checkRepository } from "./repository-check.js";
import { logicalInventory } from "./logical-inventory.js";
import { encodeNativeControl } from "./native-control.js";

/** Own bootstrap, immutable policy, aggregate elapsed time, retained policy
 * charge, repository checks and cleanup. Providers are trusted injected code.
 * The component comes only from the verified acquisition owner. No installation
 * or download happens here, and no check acquires source-write authority.
 */
export async function createRepositoryExecution(
  /** @type {*} */ {
    root,
    component,
    temporaryDirectory,
    capacityLimits,
    runtimeControls,
    nativeProviders = {},
    logicalProviders = [],
    requiredOutputs = [],
    gitExecutable,
    signal,
    retainValues = false,
  },
) {
  const began = performance.now(),
    invocation = { capacityLimits, runtimeControls };
  root = resolve(root);
  const bootstrap = resolveExecutionResources({}, invocation),
    admitted = await bootstrapJsonPolicy({
      root,
      component,
      temporaryDirectory,
      resources: bootstrap.native,
      signal,
    }),
    selected = resolveExecutionResources(admitted.policy, invocation),
    remaining = remainingDuration(selected.runtime.maxCheckTimeMs, began);
  const core = new NativeSession(
      component,
      join(temporaryDirectory, "json-quality-execution-" + randomUUID()),
    ),
    deadline = createExecutionDeadline(remaining, [signal]),
    operationSignal = deadline.signal,
    context = { policy: admitted.policy, sourcePresentationMatches: new Set() };
  const abort = () => core.cancel();
  operationSignal.addEventListener("abort", abort, { once: true });
  try {
    await setupBeforeDeadline(operationSignal, () =>
      core.configure({
        ...selected.native,
        maxCheckTimeMs: remaining === null ? null : String(remaining),
      }),
    );
    await setupBeforeDeadline(operationSignal, () =>
      core.command("adopt-control-state", {
        byteLength: admitted.controlStateReservationBytes,
      }),
    );
    const decide = repositorySelection(admitted.policy, deadline.remaining);
    operationSignal.throwIfAborted();
    await requireWorktreeRoot(
      root,
      selected.admission,
      gitExecutable,
      operationSignal,
      selected.runtime.terminationGraceMs,
    );
    if (
      Object.keys(nativeProviders).some(
        (name) =>
          !(admitted.policy.nativeSources ?? []).some(
            (/** @type {*} */ definition) => definition.provider === name,
          ),
      )
    )
      throw new TypeError("Undeclared trusted native provider.");
    const supplied = (admitted.policy.nativeSources ?? []).map(
      (/** @type {*} */ definition) => {
        if (
          !Object.hasOwn(nativeProviders, definition.provider) ||
          typeof nativeProviders[definition.provider] !== "function"
        )
          throw new TypeError(
            `Missing trusted native provider: ${definition.provider}`,
          );
        return { definition, provider: nativeProviders[definition.provider] };
      },
    );
    if (!Array.isArray(logicalProviders))
      throw new TypeError("Expected trusted logical inventory factories.");
    logicalProviders = logicalProviders.map((entry) => {
      if (
        !entry ||
        typeof entry !== "object" ||
        Object.keys(entry).some(
          (name) => !["definition", "inventory"].includes(name),
        ) ||
        typeof entry.inventory !== "function"
      )
        throw new TypeError("Expected a trusted logical inventory factory.");
      const definition = JSON.parse(
        encodeNativeControl(entry.definition).toString("utf8"),
      );
      if (
        !Array.isArray(definition?.containerPaths) ||
        !definition.containerPaths.length ||
        definition.containerPaths.some(
          (/** @type {*} */ path) =>
            typeof path !== "string" || !path || !path.isWellFormed(),
        )
      )
        throw new TypeError(
          "Logical provider containerPaths must declare source selectors.",
        );
      return {
        definition,
        inventory: logicalInventory(core, entry.inventory, {
          definition,
          decide,
          resources: selected.wire,
          signal: operationSignal,
        }),
      };
    });
    const contractFor = (
      /** @type {*} */ path,
      /** @type {*} */ source = {},
    ) => {
      // Replaying a dependency starts from its frozen census member, without
      // another inventory call. Resolve the original provider by that identity.
      let definition = source.definition;
      if (!definition && source.identity?.kind === "logical") {
        definition = logicalProviders.find(
          (/** @type {*} */ provider) =>
            provider.definition.id === source.identity.provider,
        )?.definition;
        if (!definition) throw new Error("Missing logical source provider.");
      }
      // Provider presentation is a default. Sparse path contracts keep
      // their established precedence, including exact source-map exceptions.
      const policy = definition?.formatContract
        ? {
            ...admitted.policy,
            defaults: {
              ...admitted.policy.defaults,
              formatContract: definition.formatContract,
            },
          }
        : admitted.policy;
      let contract = resolveJsonSourceContract(path, policy, {
        tracked: source.tracked,
      });
      if (
        source.identity &&
        (definition || ["native", "logical"].includes(source.identity.kind))
      ) {
        contract = sourcePresentationContract(
          contract,
          context,
          source.identity,
        );
      }
      return contract;
    };
    let started = false,
      closed = false;
    return {
      core,
      rewriteBinding: component.binding,
      implementationIdentity: {
        coreSourceInputsSha256: component.manifest.sourceInputsSha256,
        icuVersion: component.manifest.components.icuVersion,
        unicodeVersion: component.manifest.components.unicodeVersion,
      },
      contractFor,
      decide,
      policyObservation: admitted.observation,
      bootstrapPolicyBytes: bootstrap.admission.maxPolicyBytes,
      policyTransformControls: admitted.policy.transformControls,
      controlStateBytes: admitted.controlStateReservationBytes,
      numericResources: {
        admission: selected.admission,
        runtime: selected.runtime,
      },
      resources: selected.wire,
      signal: operationSignal,
      close: async () => {
        closed = true;
        operationSignal.removeEventListener("abort", abort);
        try {
          await core.close();
        } finally {
          deadline.dispose();
          supplied.length = 0;
          nativeProviders = {};
          logicalProviders = [];
          requiredOutputs = [];
          context.sourcePresentationMatches.clear();
          context.policy = undefined;
          admitted.policy = undefined;
        }
      },
      async *events() {
        if (closed) throw new Error("closed-execution");
        if (started) throw new Error("execution-events-already-consumed");
        started = true;
        yield {
          type: "execution",
          resources: selected.wire,
          ...admitted.provenance,
          coreSourceInputsSha256: component.manifest.sourceInputsSha256,
        };
        for await (const event of checkRepository({
          root,
          session: core,
          contractFor,
          // Only an exception in the admitted policy can attach linked
          // document expectations. Provider defaults affect presentation.
          hasLinkedDocuments: admitted.policy.exceptions.some(
            (/** @type {*} */ rule) => rule.expected?.linkedDocuments,
          ),
          decide,
          capacities: selected.wire.admission,
          terminationGraceMs: selected.runtime.terminationGraceMs,
          nativeProviders: supplied,
          logicalProviders,
          requiredOutputs,
          gitExecutable,
          policyObservation: admitted.observation,
          retainValues,
          signal: operationSignal,
        })) {
          if (
            event.type === "execution-terminal" &&
            context.sourcePresentationMatches.size !==
              (admitted.policy.preserveSourcePresentation?.length ?? 0)
          )
            throw new Error("Unmatched source-presentation obligation.");
          yield event;
        }
      },
    };
  } catch (error) {
    deadline.dispose();
    operationSignal.removeEventListener("abort", abort);
    await closeOwnedSession(core);
    throw error;
  }
}

/** Ordinary execution owns its lifetime through final event consumption.
 * Advanced sessions compose the same controller and close explicitly.
 */
export async function* executeRepositoryCheck(/** @type {*} */ options) {
  const execution = await createRepositoryExecution(options);
  try {
    yield* execution.events();
  } finally {
    await execution.close();
  }
}
