// SPDX-License-Identifier: AGPL-3.0-only
// Trusted source-only qualification over immutable Git objects and one core.
import { createHash, randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { installedNativeComponent } from "./installed-component.js";
import { NativeSession } from "./native-session.js";
import { createValueSession } from "./value-session.js";
import { bootstrapJsonPolicySource } from "./policy-bootstrap.js";
import { resolveExecutionResources } from "./execution-resources.js";
import {
  createExecutionDeadline,
  remainingDuration,
} from "./execution-deadline.js";
import {
  repositorySelection,
  ExclusionReport,
} from "./repository-selection.js";
import { resolveJsonSourceContract } from "./configuration.js";
import { JSON_SUFFIX, jsonSourceFormat } from "./json-paths.js";
import { repositoryMembers } from "./repository-check.js";
import { assertJsonQualityEvent } from "./events.js";
import { encodeNativeControl } from "./native-control.js";
import {
  gitObjectAuthority,
  gitTree,
  gitBlob,
  assertGitJsonBlob,
  assertGitCommit,
} from "./git-objects.js";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };

const names = [
  "trustedRoot",
  "candidateRoot",
  "trustedCommitId",
  "candidateCommitId",
  "capacityLimits",
  "runtimeControls",
  "temporaryDirectory",
  "signal",
  "requestId",
];

/** Deliver cohort-4 events for all tracked candidate JSON under the immutable
 * trusted commit's policy. Candidate policy is ordinary checked data. Checkout
 * bytes and HEAD are outside this scope, so dirty work is never overwritten or
 * misrepresented as qualified. Native/logical adapters and domain validation
 * require their complete trusted repository adapter, not this source-only path.
 * Consume the iterator to its final execution-terminal; early return cancels.
 * The terminal is delivered only after native storage and subprocess cleanup.
 * @param {import("./api-types.js").QualificationOptions} options
 * @returns {AsyncGenerator<import("./api-types.js").JsonQualityEvent>}
 */
export async function* qualifyGitJsonSources(options) {
  if (
    !options ||
    typeof options !== "object" ||
    Array.isArray(options) ||
    Object.keys(options).some((key) => !names.includes(key))
  )
    throw new TypeError("Invalid consumer qualification options.");
  for (const key of /** @type {const} */ ([
    "trustedCommitId",
    "candidateCommitId",
  ]))
    if (!/^[a-f0-9]{40}$/u.test(options[key] ?? ""))
      throw new TypeError("Full immutable source commits are required.");
  if (options.signal !== undefined && !(options.signal instanceof AbortSignal))
    throw new TypeError("Expected AbortSignal.");
  for (const key of /** @type {const} */ ([
    "trustedRoot",
    "candidateRoot",
    "temporaryDirectory",
  ]))
    if (
      options[key] !== undefined &&
      (typeof options[key] !== "string" ||
        !isAbsolute(options[key]) ||
        !options[key].isWellFormed())
    )
      throw new TypeError("Expected absolute qualification paths.");
  if (!options.trustedRoot || !options.candidateRoot)
    throw new TypeError("Trusted and candidate roots are required.");
  const deadlines = [];
  try {
    const began = performance.now(),
      invocation = {
        capacityLimits: options.capacityLimits,
        runtimeControls: options.runtimeControls,
      },
      bootstrap = resolveExecutionResources({}, invocation);
    const bootstrapDeadline = createExecutionDeadline(
      bootstrap.runtime.maxCheckTimeMs,
      [options.signal],
    );
    deadlines.push(bootstrapDeadline);
    const operationSignal = bootstrapDeadline.signal;
    operationSignal.throwIfAborted();
    const roots = await Promise.all([
        realpath(options.trustedRoot),
        realpath(options.candidateRoot),
      ]),
      temporaryDirectory = await realpath(
        options.temporaryDirectory ?? tmpdir(),
      ),
      authority = gitObjectAuthority(roots),
      component = await installedNativeComponent(),
      requestId = options.requestId ?? randomUUID();
    if (
      typeof requestId !== "string" ||
      !requestId ||
      !requestId.isWellFormed()
    )
      throw new TypeError("Expected a nonempty well-formed requestId.");
    encodeNativeControl({ requestId });
    const context = (
        /** @type {*} */ root,
        /** @type {*} */ sha,
        /** @type {*} */ capacities,
        signal = operationSignal,
        runtime = bootstrap.runtime,
      ) => ({
        executable: authority.executable,
        root,
        sha,
        capacities,
        signal,
        terminationGraceMs: runtime.terminationGraceMs,
      }),
      policySource = context(
        roots[0],
        options.trustedCommitId,
        bootstrap.wire.admission,
      ),
      admitted = await bootstrapJsonPolicySource({
        component,
        temporaryDirectory,
        resources: bootstrap.native,
        signal: operationSignal,
        async source(/** @type {*} */ { signal, maximumBytes }) {
          await assertGitCommit({ ...policySource, signal });
          let member;
          for await (const entry of gitTree({
            ...policySource,
            signal,
            path: ".json-quality.json",
          })) {
            if (member || entry.path !== ".json-quality.json")
              throw new Error("Invalid trusted policy tree.");
            assertGitJsonBlob(entry);
            member = entry;
          }
          if (!member)
            return {
              member: null,
              configurationOrigin: {
                kind: "git-absence",
                path: ".json-quality.json",
                commitId: options.trustedCommitId,
              },
            };
          if (
            maximumBytes !== null &&
            BigInt(member.byteLength) > BigInt(maximumBytes)
          )
            throw new Error("policy-byte-capacity");
          const hash = createHash("sha256");
          for await (const part of gitBlob({ ...policySource, member, signal }))
            hash.update(part);
          member = { ...member, sha256: hash.digest("hex") };
          return {
            member,
            open: () => gitBlob({ ...policySource, member, signal }),
            configurationOrigin: {
              kind: "git-blob",
              path: ".json-quality.json",
              commitId: options.trustedCommitId,
              blobId: member.oid,
            },
          };
        },
      });
    if (
      admitted.policy.nativeSources?.length ||
      admitted.policy.preserveSourcePresentation?.length ||
      admitted.policy.exceptions.some(
        (/** @type {*} */ rule) => rule.expected?.linkedDocuments,
      )
    )
      throw new Error(
        "Trusted policy requires native/logical admission; use its trusted repository adapter.",
      );
    const selected = resolveExecutionResources(admitted.policy, invocation),
      remaining = remainingDuration(selected.runtime.maxCheckTimeMs, began);
    bootstrapDeadline.dispose();
    const selectedDeadline = createExecutionDeadline(remaining, [
      options.signal,
    ]);
    deadlines.push(selectedDeadline);
    const signal = selectedDeadline.signal,
      core = new NativeSession(
        component,
        join(temporaryDirectory, "json-quality-qualification-" + randomUUID()),
      ),
      values = createValueSession(core),
      cancel = () => core.cancel(),
      qualification = Object.freeze({
        trustedCommitId: options.trustedCommitId,
        candidateCommitId: options.candidateCommitId,
        ...(admitted.observation
          ? { trustedPolicyBlobId: admitted.observation.oid }
          : {}),
        scope: "immutable-git-json",
      });
    const maximumId = selected.admission.maxRequestIdCodePoints;
    let idCharacters = 0;
    for (const point of requestId) {
      void point;
      idCharacters++;
    }
    if (maximumId !== null && idCharacters > maximumId) {
      await values.close();
      throw new Error("request-id-capacity");
    }
    signal.addEventListener("abort", cancel, { once: true });
    let terminal;
    try {
      signal.throwIfAborted();
      await core.configure({
        ...selected.native,
        maxCheckTimeMs: remaining === null ? null : String(remaining),
      });
      await core.command("adopt-control-state", {
        byteLength: admitted.controlStateReservationBytes,
      });
      const decide = repositorySelection(
          admitted.policy,
          selectedDeadline.remaining,
        ),
        omissions = new ExclusionReport();
      const candidate = context(
        roots[1],
        options.candidateCommitId,
        selected.wire.admission,
        signal,
        selected.runtime,
      );
      const rawEvents = async function* () {
        yield {
          type: "execution",
          operation: "qualify-git",
          operationScope: {
            kind: "immutable-git-json",
            policy: "trusted-git",
            completeRepositoryCheck: false,
          },
          resources: selected.wire,
          ...admitted.provenance,
          coreSourceInputsSha256: component.manifest.sourceInputsSha256,
          qualification,
        };
        await core.command("census-provider", {
          id: "git-object",
          kind: "physical",
          minimum: "0",
        });
        await assertGitCommit(candidate);
        for await (const member of gitTree(candidate)) {
          if (!JSON_SUFFIX.test(member.path)) continue;
          assertGitJsonBlob(member);
          const match = decide?.(member.path);
          if (match) {
            yield omissions.source(member.path, match, true);
            continue;
          }
          jsonSourceFormat(member.path);
          const maximum = selected.wire.admission.maxSourceBytes;
          if (maximum !== null && BigInt(member.byteLength) > BigInt(maximum))
            throw new Error("source-byte-capacity");
          await core.command("census-add", {
            provider: "git-object",
            path: member.path,
            observation: JSON.stringify(member),
          });
        }
        await core.command("census-close-inventory", {
          provider: "git-object",
          observation: options.candidateCommitId,
        });
        for await (const indexed of repositoryMembers(core, signal)) {
          const member = JSON.parse(indexed.observation),
            contract = resolveJsonSourceContract(member.path, admitted.policy, {
              tracked: true,
            }),
            captured = await core.capture(
              gitBlob({ ...candidate, member }),
              { ...contract, format: jsonSourceFormat(member.path) },
              { sourceKind: "physical", retainValues: false },
            );
          yield {
            type: "source",
            source: captured.source,
            byteLength: captured.byteLength,
            sha256: captured.sha256,
            path: member.path,
          };
          for await (const event of core.events()) {
            signal.throwIfAborted();
            yield {
              ...event,
              path: member.path,
              scope: "source",
              linkedExpectationsComplete: false,
            };
          }
          await core.command("census-bind", {
            path: member.path,
            source: captured.source,
          });
        }
        await core.command("census-close-provider", { provider: "git-object" });
        authority.recheck();
        signal.throwIfAborted();
        const status = (await core.command("census-status")).result;
        if (!status.complete)
          throw new Error("Incomplete immutable Git census.");
        yield {
          type: "execution-terminal",
          operation: "qualify-git",
          operationScope: {
            kind: "immutable-git-json",
            policy: "trusted-git",
            completeRepositoryCheck: false,
          },
          inventoryComplete: true,
          linkedExpectationsComplete: true,
          sourceObservationsComplete: true,
          diagnosticsComplete: true,
          domainComplete: false,
          inventoryMemberCount: status.inventoryMemberCount,
          ...(await omissions.complete(core, status.inventoryMemberCount)),
          qualityPassed: status.qualityPassed,
          contractSatisfied: status.contractSatisfied,
          qualification,
        };
      };
      for await (const event of values.projectRepositoryEvents(rawEvents())) {
        const projected = Object.freeze(
          assertJsonQualityEvent({
            ...event,
            schemaVersion: cohort.eventSchemaVersion,
            requestId,
          }),
        );
        if (event.type === "execution-terminal") terminal = projected;
        else yield projected;
      }
    } finally {
      signal.removeEventListener("abort", cancel);
      await values.close();
      admitted.policy = undefined;
    }
    signal.throwIfAborted();
    if (terminal) yield terminal;
  } finally {
    for (const deadline of deadlines) deadline.dispose();
  }
}
