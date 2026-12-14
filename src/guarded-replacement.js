// SPDX-License-Identifier: AGPL-3.0-only
// One guarded file replacement. Batch peer admission belongs to its caller.
import { constants, lstatSync } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import { observeRegularFile } from "./regular-file-observation.js";
import { basename, dirname, join, posix, toNamespacedPath } from "node:path";
import { randomUUID } from "node:crypto";
import { assertRegularSource } from "./paths.js";
import { sourceObservation } from "./source-observation.js";
import {
  observeRepositorySource,
  identifyRepositorySource,
  recheckRepositorySource,
  staleObservation,
} from "./repository-source.js";
import { transformResources } from "./transform-capabilities.js";

/** Match Node's signed BigInt stat representation to the native file identity. */
function nativeIdentity(/** @type {import("node:fs").BigIntStats} */ stat) {
  return [BigInt.asUintN(64, stat.dev), BigInt.asUintN(64, stat.ino)];
}

function observeDestination(/** @type {*} */ root, /** @type {*} */ member) {
  const destination = assertRegularSource(root, member.path),
    stat = observeRegularFile(destination);
  if (sourceObservation(stat) !== member.observation)
    throw staleObservation(`Source changed before replacement: ${member.path}`);
  return { destination, stat };
}

/** Read access metadata during batch admission, only for changed destinations. */
export function preflightReplacementAccess(
  /** @type {*} */ { root, member, binding },
) {
  if (typeof binding?.observeRewriteAccess !== "function")
    throw new Error("The native component lacks guarded replacement support.");
  const { destination, stat } = observeDestination(root, member);
  binding.observeRewriteAccess(
    toNamespacedPath(destination),
    ...nativeIdentity(stat),
    false,
  );
}

const stageName = (/** @type {string} */ destination) =>
  "." + basename(destination) + ".json-quality-" + randomUUID() + ".tmp";

/** Rehearse ownership and access transfer on one empty, private, disposable
 * sibling. Reading the destination cannot prove the OS will permit the
 * transfer. No candidate bytes or destination rename belong to this probe. */
export async function proveReplacementAccess(
  /** @type {*} */ { root, member, binding },
) {
  const { destination, stat } = observeDestination(root, member);
  const stage = join(dirname(destination), stageName(destination));
  const access = binding.observeRewriteAccess(
    toNamespacedPath(destination),
    ...nativeIdentity(stat),
    true,
  );
  let identity, primary;
  try {
    const path = toNamespacedPath(stage);
    identity = binding.createPrivateRewriteStage(path);
    binding.applyRewriteAccess(path, identity.dev, identity.ino, access);
    binding.verifyRewriteAccess(path, identity.dev, identity.ino, access);
  } catch (error) {
    primary = error;
    throw error;
  } finally {
    await releaseStage(stage, identity, access, binding, primary, []);
  }
}

/** Stage an admitted candidate privately. Verify file identity, bytes and
 * supported access metadata across the per-file rename. Callers own batch
 * admission and accounting. Hostile path substitution between observations
 * remains outside the repository writer's supported concurrency model.
 */
export async function replaceObservedSource(
  /** @type {*} */ {
    root,
    member,
    candidate,
    chunks,
    signal,
    transformControls,
    binding,
    beforeRename,
    onRenameAttempt,
  },
) {
  const controls = transformResources(undefined, transformControls);
  if (
    !candidate ||
    typeof candidate.byteLength !== "string" ||
    !/^[1-9][0-9]{0,19}$/u.test(candidate.byteLength) ||
    (controls.maximumOutputBytes !== null &&
      BigInt(candidate.byteLength) > BigInt(controls.maximumOutputBytes)) ||
    !/^[a-f0-9]{64}$/u.test(candidate.sha256)
  )
    throw new TypeError("Expected admitted bounded replacement identity.");
  signal?.throwIfAborted();
  await recheckRepositorySource({ root, member, signal });
  const { destination, stat: before } = observeDestination(root, member);
  const leaf = stageName(destination),
    stage = join(dirname(destination), leaf),
    stageRelative = posix.join(posix.dirname(member.path), leaf);
  let descriptor,
    stageIdentity,
    access,
    renamed = false,
    primary;
  try {
    access = binding.observeRewriteAccess(
      toNamespacedPath(destination),
      ...nativeIdentity(before),
      true,
    );
    stageIdentity = binding.createPrivateRewriteStage(toNamespacedPath(stage));
    descriptor = await open(
      stage,
      constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0),
    );
    const opened = await descriptor.stat({ bigint: true }),
      [openedDevice, openedInode] = nativeIdentity(opened);
    if (
      !opened.isFile() ||
      opened.nlink !== 1n ||
      opened.size !== 0n ||
      openedDevice !== stageIdentity.dev ||
      openedInode !== stageIdentity.ino
    )
      throw new Error("Replacement stage changed before writing.");
    let length = 0;
    for await (const fragment of chunks) {
      signal?.throwIfAborted();
      if (!ArrayBuffer.isView(fragment) || fragment.byteLength > 65536)
        throw new TypeError("Expected bounded replacement fragments.");
      const bytes = Buffer.from(
        fragment.buffer,
        fragment.byteOffset,
        fragment.byteLength,
      );
      length += bytes.length;
      if (BigInt(length) > BigInt(candidate.byteLength))
        throw new Error("Replacement exceeded its admitted identity.");
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesWritten } = await descriptor.write(
          bytes,
          offset,
          bytes.length - offset,
        );
        if (!bytesWritten)
          throw new Error("Replacement staging made no progress.");
        offset += bytesWritten;
      }
    }
    if (String(length) !== candidate.byteLength)
      throw new Error("Incomplete replacement staging.");
    await descriptor.sync();
    await descriptor.close();
    descriptor = undefined;
    const staged = await identifyRepositorySource({
      root,
      member: observeRepositorySource(root, stageRelative),
      signal,
    });
    if (
      staged.byteLength !== candidate.byteLength ||
      staged.sha256 !== candidate.sha256
    )
      throw new Error(
        "Actual staged bytes differ from the admitted replacement.",
      );
    await beforeRename?.();
    await recheckRepositorySource({ root, member, signal });
    if (sourceObservation(observeRegularFile(stage)) !== staged.observation)
      throw new Error("Replacement stage changed before rename.");
    signal?.throwIfAborted();
    binding.applyRewriteAccess(
      toNamespacedPath(stage),
      stageIdentity.dev,
      stageIdentity.ino,
      access,
    );
    binding.verifyRewriteAccess(
      toNamespacedPath(destination),
      ...nativeIdentity(before),
      access,
    );
    // Permission to create the stage could have changed while producing it.
    // Keep an observed refusal on the known side of the rename boundary.
    preflightReplacementAccess({ root, member, binding });
    signal?.throwIfAborted();
    onRenameAttempt?.();
    await rename(stage, destination);
    renamed = true;
    binding.verifyRewriteAccess(
      toNamespacedPath(destination),
      stageIdentity.dev,
      stageIdentity.ino,
      access,
    );
    const actual = await identifyRepositorySource({
      root,
      member: observeRepositorySource(root, member.path),
      signal,
    });
    if (
      actual.sha256 !== candidate.sha256 ||
      actual.byteLength !== candidate.byteLength
    )
      throw staleObservation("Committed source changed after replacement.");
    return {
      path: member.path,
      byteLength: candidate.byteLength,
      sha256: candidate.sha256,
      observation: actual.observation,
    };
  } catch (error) {
    primary = error;
    throw error;
  } finally {
    const /** @type {any[]} */ cleanupErrors = [];
    try {
      await descriptor?.close();
    } catch (cleanup) {
      cleanupErrors.push(cleanup);
    }
    await releaseStage(
      stage,
      renamed ? undefined : stageIdentity,
      access,
      binding,
      primary,
      cleanupErrors,
    );
  }
}

async function releaseStage(
  /** @type {string} */ stage,
  /** @type {*} */ stageIdentity,
  /** @type {*} */ access,
  /** @type {*} */ binding,
  /** @type {unknown} */ primary,
  /** @type {unknown[]} */ cleanupErrors,
) {
  if (stageIdentity)
    try {
      const current = lstatSync(stage, {
        bigint: true,
        throwIfNoEntry: false,
      });
      if (current) {
        const [device, inode] = nativeIdentity(current);
        if (
          !current.isFile() ||
          current.nlink !== 1n ||
          inode !== stageIdentity.ino ||
          (device !== stageIdentity.dev &&
            !(process.platform === "win32" && device === 0n))
        )
          cleanupErrors.push(
            new Error("Replacement stage identity changed before cleanup."),
          );
        else await rm(stage, { force: true });
      }
    } catch (cleanup) {
      cleanupErrors.push(cleanup);
    }
  if (access)
    try {
      binding.releaseRewriteAccess(access);
    } catch (cleanup) {
      cleanupErrors.push(cleanup);
    }
  if (cleanupErrors.length)
    // Cleanup failure must block success; the primary failure is preserved.
    throw new AggregateError(
      primary ? [primary, ...cleanupErrors] : cleanupErrors,
      `Replacement cleanup failed; inspect owned stage ${stage}.`,
    );
}
