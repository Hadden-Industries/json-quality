// SPDX-License-Identifier: AGPL-3.0-only
// Strict, bounded policy bootstrap before effective repository resources exist.
import { capacityError, resourceDefaults } from "./resource-profile.js";
import { createHash, randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import {
  resolvePolicySnapshot,
  defaultPolicyReservationBytes,
} from "./configuration.js";
import { assertRegularDirectory } from "./paths.js";
import { policyProvenance } from "./policy-provenance.js";
import { NativeSession } from "./native-session.js";
import { closeOwnedSession, createValueSession } from "./value-session.js";
import {
  createExecutionDeadline,
  nativeCancellationCause,
} from "./execution-deadline.js";
import {
  observeRepositorySource,
  identifyRepositorySource,
  repositorySourceFragments,
  recheckRepositorySource,
  staleObservation,
} from "./repository-source.js";

const defaultBootstrapTime = resourceDefaults("runtimeControls").maxCheckTimeMs;

/** Freeze the admitted bounded control object. The iterative worklist is part
 * of its conservative node reservation and cannot overflow a JS recursion stack.
 */
export function policyIsAbsent(/** @type {string} */ root) {
  assertRegularDirectory(root, "");
  try {
    lstatSync(join(root, ".json-quality.json"));
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT")
      return true;
    throw error;
  }
  return false;
}

export async function recheckPolicyObservation(
  /** @type {*} */ { root, member, signal },
) {
  signal?.throwIfAborted();
  if (member === null) {
    if (!policyIsAbsent(root))
      throw staleObservation("Configuration appeared after bootstrap.");
  } else await recheckRepositorySource({ root, member, signal });
}

/** Internal composition seam, using the already verified package component.
 * Invocation controls govern bootstrap. The returned independent policy object
 * carries its reservation into the repository controller: adopt that charge in
 * the configured main core before creating its census or pulling source bytes.
 * Closing the bootstrap releases native storage; it does not erase this owned
 * object's accounting obligation. No overlapping native workers are retained.
 */
export async function bootstrapJsonPolicy(
  /** @type {*} */ { root, ...options },
) {
  return bootstrapJsonPolicySource({
    ...options,
    async source(/** @type {*} */ { signal, maximumBytes }) {
      if (policyIsAbsent(root))
        return {
          member: null,
          configurationOrigin: {
            kind: "repository-absence",
            path: ".json-quality.json",
          },
        };
      const observed = observeRepositorySource(root, ".json-quality.json");
      if (
        maximumBytes !== null &&
        BigInt(observed.byteLength) > BigInt(maximumBytes)
      )
        throw capacityError("policy-byte-capacity");
      const member = await identifyRepositorySource({
        root,
        member: observed,
        signal,
      });
      return {
        member,
        configurationOrigin: {
          kind: "repository-file",
          path: ".json-quality.json",
        },
        open: () => repositorySourceFragments({ root, member, signal }),
      };
    },
  });
}

/** Bootstrap the exact private editor result. This proof authorizes no file
 * effects and produces no observation of an installed policy. */
export async function bootstrapPolicyCandidate(
  /** @type {Buffer} */ output,
  /** @type {*} */ { retainedPolicyBytes, ...options },
) {
  const member = {
    path: ".json-quality.json",
    byteLength: String(output.length),
    sha256: createHash("sha256").update(output).digest("hex"),
  };
  return bootstrapJsonPolicySource({
    ...options,
    candidateOwnedBytes: BigInt(retainedPolicyBytes) + BigInt(output.length),
    source: () => ({
      member,
      async *open() {
        yield output;
      },
    }),
  });
}

/** Trusted identified policy transport seam. Filesystem and immutable Git data
 * share the same strict parsing, bounded materialization and schema admission.
 * The producer must establish its independent SHA-256 and verify it at EOF.
 */
export async function bootstrapJsonPolicySource(
  /** @type {*} */ {
    source: identify,
    component,
    resources = {},
    temporaryDirectory,
    signal,
    candidateOwnedBytes = null,
  },
) {
  const began = performance.now();
  const carried = BigInt(candidateOwnedBytes ?? 0);
  signal?.throwIfAborted();
  const core = new NativeSession(
    component,
    join(temporaryDirectory, "json-quality-policy-" + randomUUID()),
  );
  const resizeControl = (/** @type {bigint|number|string} */ bytes) =>
    core.command("resize-control-state", {
      byteLength: String(carried + BigInt(bytes)),
    });
  let /** @type {ReturnType<typeof createExecutionDeadline> | undefined} */ deadline;
  let /** @type {ReturnType<typeof createValueSession> | undefined} */ session;
  const cancel = () => core.cancel();
  try {
    deadline = createExecutionDeadline(
      resources.maxCheckTimeMs === undefined
        ? defaultBootstrapTime
        : resources.maxCheckTimeMs,
      [signal],
      { began },
    );
    const operationDeadline = deadline,
      operationSignal = deadline.signal,
      remaining = operationDeadline.remaining();
    operationSignal.addEventListener("abort", cancel, { once: true });
    session = createValueSession(core);
    const configured = (
      await core.configure({
        ...resources,
        maxCheckTimeMs: remaining === null ? null : String(remaining),
      })
    ).result.resources;
    operationDeadline.remaining();
    // The editor still owns its output and previous policy snapshot while the
    // candidate gets a separate, sequential bootstrap assessment.
    if (carried) await resizeControl(0);
    const { member, open, configurationOrigin } = await identify({
        signal: operationSignal,
        maximumBytes: configured.admission.maxPolicyBytes,
      }),
      ceiling = configured.admission.maxPolicyBytes;
    operationDeadline.remaining();
    const fromWire = (/** @type {*} */ group) =>
      Object.fromEntries(
        Object.entries(group).map(([key, value]) => [
          key,
          value === null ? null : Number(value),
        ]),
      );
    const resolverOptions = {
      capacityLimits: fromWire(configured.admission),
      runtimeControls: fromWire(configured.runtime),
    };
    const resolveOwned = async (
      /** @type {*} */ input,
      /** @type {bigint} */ inputReservation,
    ) => {
      // The input lease is already charged. Reserve additional copy/merge/output
      // workspace before constructing those objects; then retain only output.
      const additional =
        2n * (inputReservation + defaultPolicyReservationBytes) + 1024n;
      await resizeControl(additional);
      operationSignal.throwIfAborted();
      resolverOptions.runtimeControls.maxCheckTimeMs =
        operationDeadline.remaining();
      const resolved = resolvePolicySnapshot(input, resolverOptions);
      operationDeadline.remaining();
      return resolved;
    };
    if (member === null) {
      const resolved = await resolveOwned(undefined, 0n);
      await resizeControl(resolved.managedReservationBytes);
      operationDeadline.remaining();
      return {
        policy: resolved.policy,
        controlStateReservationBytes: String(resolved.managedReservationBytes),
        observation: null,
        provenance: policyProvenance(configurationOrigin, null),
      };
    }
    if (ceiling !== null && BigInt(member.byteLength) > BigInt(ceiling))
      throw capacityError("policy-byte-capacity");
    if (BigInt(member.byteLength) > BigInt(Number.MAX_SAFE_INTEGER))
      throw capacityError("policy-control-object-capacity");
    let source, terminal;
    for await (const event of session.check(
      open(),
      {
        path: member.path,
        format: "json",
        formatContract: "preserved-bytes",
        allowSourceRewrites: false,
        expected: {
          sha256: member.sha256,
          byteLength: member.byteLength,
          diagnostics: [],
        },
      },
      {
        signal: operationSignal,
        identity: { sha256: member.sha256, byteLength: member.byteLength },
      },
    )) {
      if (event.type === "source") source = event.source;
      if (event.type === "terminal") terminal = event;
    }
    if (!terminal?.qualityPassed || !terminal.contractSatisfied)
      throw new Error(
        "Invalid .json-quality.json: shared strict quality admission failed.",
      );
    const rootValue = await session.select(source),
      lease = await session.materializeControl(
        rootValue,
        member.byteLength,
        () => true,
      );
    // On failure the session owner settles this lease with the native core.
    // Do not run a release exchange on a cancelled core and mask the cause.
    const resolved = await resolveOwned(
      lease.value,
      BigInt(lease.managedReservationBytes),
    );
    await lease.release();
    await resizeControl(resolved.managedReservationBytes);
    operationDeadline.remaining();
    return {
      policy: resolved.policy,
      controlStateReservationBytes: String(resolved.managedReservationBytes),
      observation: member,
      provenance:
        candidateOwnedBytes !== null
          ? undefined
          : policyProvenance(configurationOrigin, member),
    };
  } catch (error) {
    throw nativeCancellationCause(deadline?.signal ?? signal, error);
  } finally {
    deadline?.signal.removeEventListener("abort", cancel);
    deadline?.dispose();
    await closeOwnedSession(session ?? core);
  }
}
