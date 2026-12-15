// SPDX-License-Identifier: AGPL-3.0-only
// One retained physical selection. It cannot certify repository completeness.
import { lstatSync } from "node:fs";
import { join } from "node:path";
import {
  openSelectedExecution,
  observeSelectedFiles,
} from "./selected-check.js";
import { selectedAuthority } from "./selected-authority.js";
import { closeOwnedSession } from "./value-session.js";
import { resolveJsonSourceContract } from "./configuration.js";
import { requireIncluded } from "./repository-selection.js";
import {
  captureRepositorySource,
  observeRepositorySource,
} from "./repository-source.js";
import {
  matchesSelectedDescriptor,
  sourceObservation,
} from "./source-observation.js";
import {
  localProtection,
  requireIndependentTargets,
} from "./rewrite-eligibility.js";
import {
  assertNotIgnored,
  rewritePhysicalSources,
} from "./repository-rewrite.js";
import { transformResources } from "./transform-capabilities.js";
import { exceedsQuota } from "./resource-profile.js";
import { assertJsonQualityEvent } from "./events.js";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };

/** Reject known protections before capturing any body. A distinct trusted
 * adapter must resolve cross-document obligations, never an implicit scan. */
function requireLocal(
  /** @type {*} */ owner,
  /** @type {string} */ path,
  /** @type {string} */ operation,
) {
  requireIncluded(owner.decide, path, "Write target", "rewrite-protected");
  const contract = owner.contractFor(path, undefined, true);
  if (
    localProtection(
      path,
      contract,
      (directory) => resolveJsonSourceContract(directory, owner.policy),
      operation,
    )
  )
    throw Object.assign(new Error("Protected write source: " + path), {
      code: "rewrite-protected",
    });
}

/** Freeze the exact inventory before delivery. Bind observed inputs once and
 * independently verify closed membership before entering shared candidate work. */
async function* retainedSelection(
  /** @type {*} */ owner,
  /** @type {*} */ files,
  /** @type {*} */ members,
  /** @type {*} */ operation,
  /** @type {*} */ options,
  /** @type {*} */ evidenceGrowth,
) {
  const { root, core, signal, policy } = owner,
    provider = "selection";
  const { admission } = owner.numericResources;
  const limits = transformResources(
    owner.policyTransformControls,
    options.transformControls,
  );
  let aggregate = 0n;
  for (const member of members) {
    const size = BigInt(member.byteLength);
    aggregate += size;
    if (
      exceedsQuota(size, limits.maximumSourceBytes) ||
      exceedsQuota(size, admission.maxSourceBytes) ||
      exceedsQuota(aggregate, admission.maxTotalSourceBytes)
    )
      throw Object.assign(
        new Error("Selected source byte capacity exceeded."),
        { code: "rewrite-capacity" },
      );
    if (lstatSync(join(root, member.path)).nlink !== 1)
      throw new Error("Cannot replace a hard-linked source: " + member.path);
  }
  const authority = await selectedAuthority(owner, files);
  const contractFor = (/** @type {string} */ path) =>
    resolveJsonSourceContract(path, policy, {
      tracked: authority.tracked(path),
    });
  const execution = {
    ...owner,
    contractFor,
    selectedAuthority: authority,
    targetsPolicy: files.includes(".json-quality.json"),
  };
  // Ignored targets are already ineligible. Do not retain their payloads.
  if (!authority.standalone)
    await assertNotIgnored(
      root,
      execution,
      (async function* () {
        yield* files;
      })(),
      undefined,
      (path) =>
        Object.assign(new Error("Protected ignored source: " + path), {
          code: "rewrite-protected",
        }),
    );
  // Path stat on older Windows Nodes can report device zero. Bracket the
  // descriptor acquisition with the same pathname identity and retain the
  // descriptor's actual volume for all subsequent comparisons.
  for (const member of members) {
    signal.throwIfAborted();
    const verify = () => {
      const current = lstatSync(join(root, member.path), { bigint: true });
      if (
        current.nlink !== 1n ||
        sourceObservation(current) !== member.observation
      )
        throw Object.assign(
          new Error("Selected source changed before capture."),
          { code: "rewrite-stale" },
        );
    };
    verify();
    const opened = observeRepositorySource(root, member.path);
    verify();
    if (!matchesSelectedDescriptor(member.observation, opened.observation))
      throw Object.assign(
        new Error("Opened source differs from selected metadata."),
        { code: "rewrite-stale" },
      );
    member.observation = opened.observation;
  }
  await core.command("census-provider", {
    id: provider,
    kind: "physical",
    minimum: String(files.length),
  });
  for (const { path, observation } of members) {
    signal.throwIfAborted();
    await core.command("census-add", { provider, path, observation });
  }
  await core.command("census-close-inventory", { provider });
  const buffer = Buffer.alloc(65536);
  for (const member of members) {
    const { path } = member;
    const captured = await captureRepositorySource({
      root,
      member,
      session: core,
      signal,
      buffer,
      contract: { ...contractFor(path), path, format: "json" },
      retainValues: true,
    });
    yield {
      type: "source",
      path,
      source: captured.source,
      sha256: captured.sha256,
      byteLength: captured.byteLength,
      scope: "source",
    };
    for await (const event of core.events()) {
      const growth = evidenceGrowth?.(event) ?? 0n;
      if (growth) {
        const byteLength = String(BigInt(execution.controlStateBytes) + growth);
        await core.command("resize-control-state", { byteLength });
        execution.controlStateBytes = byteLength;
      }
      yield { ...event, path, scope: "source" };
    }
    await core.command("census-bind", { path, source: captured.source });
  }
  await core.command("census-close-provider", { provider });
  const status = (await core.command("census-status")).result;
  if (!status.complete || status.inventoryMemberCount !== String(files.length))
    throw new Error("Incomplete selected inventory.");
  // The writer retrieves each requested path from the closed census before
  // selecting it. Equal cardinality alone would not reject a substitution.
  yield* rewritePhysicalSources(execution, { root }, operation, {
    files,
    ...options,
  });
}

/** Internal CLI route only. Keep the decisive event until native cleanup and
 * every pending source, policy and permission observation have settled. */
export async function* rewriteSelectedFiles(
  /** @type {*} */ {
    operation,
    files: supplied,
    dryRun,
    transformControls,
    ...input
  },
  /** @type {((event:any)=>bigint)|undefined} */ evidenceGrowth = undefined,
) {
  if (
    !["format", "normalize"].includes(operation) ||
    typeof dryRun !== "boolean"
  )
    throw new TypeError("Expected an explicit selected transform and mode.");
  const owner = await openSelectedExecution(input);
  /** @type {import("./api-types.js").JsonQualityEvent|undefined} */
  let terminal;
  try {
    const limits = transformResources(
      owner.policyTransformControls,
      transformControls,
    );
    if (exceedsQuota(supplied.length, limits.maximumWritePaths))
      throw Object.assign(new Error("Explicit write-path quota exceeded."), {
        code: "rewrite-capacity",
      });
    const { members, files } = await observeSelectedFiles(
      owner,
      supplied,
      (names) => {
        for (const path of names) {
          owner.signal.throwIfAborted();
          requireLocal(owner, path, operation);
        }
        requireIndependentTargets(owner.policy, names);
      },
    );
    const project = (/** @type {*} */ item) =>
      assertJsonQualityEvent({
        ...item,
        requestId: owner.requestId,
        schemaVersion: cohort.eventSchemaVersion,
      });
    yield project({
      type: "selection",
      operation,
      selectionBasis: "named",
      inputKind: "physical",
      root: owner.root,
      operationScope: {
        kind: "selected-files",
        policy: "repository",
        completeRepositoryCheck: false,
      },
      selectedSourceCount: String(files.length),
      resources: owner.resources,
      ...owner.provenance,
      coreSourceInputsSha256:
        owner.implementationIdentity.coreSourceInputsSha256,
    });
    const raw = retainedSelection(
      owner,
      files,
      members,
      operation,
      {
        dryRun,
        transformControls,
      },
      evidenceGrowth,
    );
    for await (const item of owner.values.projectRepositoryEvents(raw)) {
      const event = project(item);
      if (
        [
          "format-preview-terminal",
          "normalization-preview-terminal",
          "write-terminal",
          "write-failure",
        ].includes(event.type)
      )
        terminal = event;
      else yield event;
    }
  } finally {
    if (!terminal) owner.core.cancel();
    await closeOwnedSession(owner).catch((/** @type {*} */ cause) => {
      throw Object.assign(
        new Error(
          "Selected transform cleanup failed. Inspect the requested destinations.",
          { cause },
        ),
        {
          code: "cleanup-failed",
          uncertainPath: terminal?.uncertainPath ?? null,
        },
      );
    });
  }
  if (!terminal) throw new Error("Missing selected transform terminal.");
  // An abort can race the native acknowledgement after a real rename. Keep
  // the writer's confirmed prefix and uncertain path through cancellation.
  if (terminal.type !== "write-failure") owner.signal.throwIfAborted();
  yield terminal;
}
