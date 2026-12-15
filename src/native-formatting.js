// SPDX-License-Identifier: AGPL-3.0-only
// Finite whitespace transformation over independently verified native captures.
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { matchesLayout, measureLayout, renderLayout } from "./json-layout.js";
import { NativeSession } from "./native-session.js";
import { resolveExecutionResources } from "./execution-resources.js";
import { createExecutionDeadline } from "./execution-deadline.js";
import {
  admitTransformSource,
  formatWorkspaceReservation,
  retainedTransformResult,
  transformResources,
} from "./transform-capabilities.js";

async function checked(
  /** @type {*} */ core,
  /** @type {*} */ bytes,
  /** @type {*} */ contract,
  /** @type {*} */ transformOf,
) {
  const source = await core.capture(bytes, contract, {
    retainValues: true,
    transformOf,
  });
  let terminal,
    wrongLayout = false;
  for await (const event of core.events()) {
    if (event.type === "terminal") terminal = event;
    if (event.type === "finding" && event.phase === "presentation")
      wrongLayout = true;
  }
  if (contract.checkPresentation && wrongLayout)
    throw new Error("Formatter produced an invalid JSON layout.");
  if (!terminal?.formatEligible)
    throw new Error("Cannot format invalid or unsafe JSON source.");
  if (contract.checkPresentation && !terminal.presentationChecked)
    throw new Error("Formatter produced an invalid JSON layout.");
  return source;
}

/** Internal verified-component seam. The materializing writer capability is
 * admitted before body copies; a large or complex source may exceed its working
 * allowance even when a scalable read/check succeeds. It never writes a file.
 */
/** @overload
 * @param {string} text
 * @param {{core: unknown, [key: string]: unknown}} options
 * @returns {Promise<ReturnType<typeof retainedTransformResult>>}
 */
/** @overload
 * @param {string} text
 * @param {{core?: undefined, [key: string]: unknown}} options
 * @returns {Promise<string>}
 */
export async function formatSource(
  /** @type {*} */ text,
  /** @type {*} */ {
    component,
    temporaryDirectory,
    allowEmptyKeys,
    normalization = "NFC",
    nfcExemptStringValues,
    allowSourceRewrites,
    owner,
    reason,
    capacityLimits,
    runtimeControls,
    transformControls,
    signal,
    core: executionCore,
    parentSource,
    producerSourceBytes,
    controlStateBytes = "0",
  } = {},
) {
  const controls = transformResources(undefined, transformControls),
    size = admitTransformSource(text, controls),
    // Keep the original compact producer charge for direct serialization.
    // The full output length and native indexed value count still apply.
    sourceBytes = producerSourceBytes ?? size,
    began = performance.now(),
    selected = resolveExecutionResources(
      {},
      { capacityLimits, runtimeControls },
    ),
    core =
      executionCore ??
      new NativeSession(
        component,
        join(temporaryDirectory, "json-quality-format-" + randomUUID()),
      ),
    deadline = createExecutionDeadline(
      selected.runtime.maxCheckTimeMs,
      [signal],
      { began },
    ),
    operationSignal = deadline.signal;
  const abort = () => core.cancel();
  operationSignal.addEventListener("abort", abort, { once: true });
  try {
    operationSignal.throwIfAborted();
    if (!executionCore) await core.configure(selected.native);
    await core.command(
      executionCore ? "resize-control-state" : "adopt-control-state",
      {
        byteLength: String(
          BigInt(controlStateBytes) +
            BigInt(formatWorkspaceReservation(sourceBytes, 0, controls)),
        ),
      },
    );
    const bytes = Buffer.from(text),
      unchanged =
        (controls.maximumOutputBytes === null ||
          size <= controls.maximumOutputBytes) &&
        (await matchesLayout(bytes, deadline)),
      contract = {
        checkPresentation: unchanged,
        normalization,
        allowEmptyKeys,
        nfcExemptStringValues,
        allowSourceRewrites,
        owner,
        reason,
      },
      original = await checked(core, bytes, contract, parentSource),
      facts = (
        await core.command("source-statistics", { source: original.source })
      ).result,
      length = unchanged
        ? size
        : await measureLayout(
            bytes,
            text.length,
            controls.maximumOutputBytes,
            deadline,
          ),
      workspace = formatWorkspaceReservation(
        sourceBytes,
        Number(facts.indexedValues),
        controls,
        length,
      );
    await core.command("resize-control-state", {
      byteLength: String(BigInt(controlStateBytes) + BigInt(workspace)),
    });
    deadline.remaining();
    const result = (/** @type {string} */ output, /** @type {*} */ capture) =>
      executionCore
        ? retainedTransformResult(output, capture, () =>
            core.command("resize-control-state", {
              byteLength: controlStateBytes,
            }),
          )
        : output;
    // Both layout observers agree. Return the original string and retained
    // capture, so no derived bytes or second value index need verification.
    if (unchanged) return result(text, original);
    const formatted = await renderLayout(bytes, length, deadline);
    // The native layout observer is independent of the JS writer. Comparing
    // both captures also verifies ordered membership and exact numeric tokens.
    const derived = await checked(
        core,
        formatted,
        {
          ...contract,
          checkPresentation: true,
          formatContract: "prettier-json",
        },
        original.source,
      ),
      comparison = (
        await core.command("compare-sources", {
          first: original.source,
          second: derived.source,
        })
      ).result;
    if (!comparison.sameMeaning)
      throw new Error("Formatter changed JSON meaning or number lexemes.");
    deadline.remaining();
    const output = formatted.toString("utf8");
    deadline.remaining();
    return result(output, derived);
  } finally {
    deadline.dispose();
    operationSignal.removeEventListener("abort", abort);
    if (!executionCore) await core.close();
  }
}
