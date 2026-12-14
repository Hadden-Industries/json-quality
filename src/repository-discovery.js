// SPDX-License-Identifier: AGPL-3.0-only
// Stream Git and owned-tree discovery into the execution's adaptive census.
import { capacityError } from "./resource-profile.js";
import { runBoundedTool } from "./bounded-process.js";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { opendir } from "node:fs/promises";

// Node supports raw filename buffers; its Dir overload currently omits this
// encoding. Keep fatal UTF-8 admission instead of accepting replacement names.
const openByteDirectory =
  /** @type {(path: string, options: {bufferSize: number, encoding: "buffer"}) => Promise<{read: () => Promise<import("node:fs").Dirent<Buffer> | null>, close: () => Promise<void>}>} */ (
    /** @type {unknown} */ (opendir)
  );
import { relative, sep, isAbsolute, resolve, posix } from "node:path";
import { sourceObservation } from "./source-observation.js";
import { staleObservation } from "./repository-source.js";
import { observeRegularFile } from "./regular-file-observation.js";
import {
  JSON_SUFFIX,
  isStrictJsonPath,
  isJsonLinesPath,
} from "./json-paths.js";
import {
  assertRepositoryPath,
  assertRegularDirectory,
  assertRegularSource,
  isPathContained,
} from "./paths.js";

const pathDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** Raw Git reads use the selected checkout, without inherited Git directory,
 * replacement, configuration injection or network/lazy-fetch redirection.
 */
export function gitReadEnvironment() {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => !key.toUpperCase().startsWith("GIT_"),
      ),
    ),
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_NO_LAZY_FETCH: "1",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_TERMINAL_PROMPT: "0",
  };
}

/** Read raw Git output with bounded fragments and backpressure.
 * Stdout and stderr share the declared Git-output ceiling. Every exit, error,
 * timeout or interrupted consumer settles the owned process before returning.
 */
async function* gitOutput(
  /** @type {*} */ executable,
  /** @type {*} */ root,
  /** @type {*} */ args,
  /** @type {*} */ capacities,
  /** @type {*} */ signal,
) {
  signal?.throwIfAborted();
  const child = spawn(executable, ["-C", root, ...args], {
    cwd: root,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
    env: gitReadEnvironment(),
  });
  const completed = new Promise((settle) => {
    child.once("error", (error) => settle({ error }));
    child.once("close", (code) => settle({ code }));
  });
  let bytes = 0n,
    /** @type {*} */ failure,
    /** @type {Buffer[]} */ stderr = [],
    timer;
  const fail = (/** @type {*} */ error) => {
    failure ??= error;
    child.kill();
  };
  const admit = (/** @type {*} */ size) => {
    bytes += BigInt(size);
    if (
      capacities.maxGitOutputBytes !== null &&
      bytes > BigInt(capacities.maxGitOutputBytes)
    )
      fail(capacityError("git-output-byte-capacity"));
  };
  const abort = () =>
    fail(signal.reason ?? new Error("Repository discovery cancelled."));
  const checkpoint = () => {
    signal?.throwIfAborted();
    if (failure) throw failure;
  };
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  const deadline = capacities.maxGitTimeMs;
  if (deadline !== null) {
    // Node clamps oversized timers to 1 ms. Rearm long finite admissions rather
    // than turning an accepted long timeout into an immediate failure.
    const began = performance.now();
    const expire = () => {
      const remaining = Number(deadline) - (performance.now() - began);
      if (remaining <= 0) fail(capacityError("git-time-capacity"));
      else timer = setTimeout(expire, Math.min(remaining, 2147483647));
    };
    expire();
  }
  child.stderr.on("data", (part) => {
    admit(part.length);
    if (!failure) stderr.push(part);
  });
  try {
    for await (const chunk of child.stdout) {
      admit(chunk.length);
      checkpoint();
      yield { chunk, checkpoint };
    }
    const result = await completed;
    if (failure) throw failure;
    if (result.error) throw result.error;
    if (result.code !== 0)
      throw new Error(
        `Git discovery failed: ${Buffer.concat(stderr).toString("utf8")}`,
      );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    if (child.exitCode === null) child.kill();
    await completed;
  }
}

/** A nested cwd gives Git a valid but partial ls-files inventory. An empty
 * prefix and a positive worktree answer are both required before claiming
 * repository coverage. Compare bounded bytes without parsing a root name. */
export async function requireWorktreeRoot(
  /** @type {string} */ root,
  /** @type {*} */ capacities,
  /** @type {*} */ gitExecutable,
  /** @type {*} */ signal,
  /** @type {number | null | undefined} */ terminationGraceMs = undefined,
) {
  const actual = repositoryRoot(root, gitExecutable);
  const marker = lstatSync(resolve(actual, ".git"), { throwIfNoEntry: false });
  const failure = () =>
    Object.assign(
      new Error(
        "Repository operations require the actual Git worktree root. Supply --root with root-relative names.",
      ),
      { code: "worktree-root-required" },
    );
  if (
    !marker ||
    marker.isSymbolicLink() ||
    (!marker.isFile() && !marker.isDirectory())
  )
    throw failure();
  const expected = Buffer.from("\ntrue\n");
  let offset = 0;
  try {
    await runBoundedTool(
      gitExecutable ?? "git",
      ["-C", actual, "rev-parse", "--show-prefix", "--is-inside-work-tree"],
      {
        cwd: actual,
        env: gitReadEnvironment(),
        signal,
        timeout:
          capacities.maxGitTimeMs === null
            ? null
            : Number(capacities.maxGitTimeMs),
        terminationGraceMs,
        maximumOutputBytes:
          capacities.maxGitOutputBytes === null
            ? null
            : Number(capacities.maxGitOutputBytes),
        onStdout(/** @type {Buffer} */ chunk) {
          if (!chunk.equals(expected.subarray(offset, offset + chunk.length)))
            throw failure();
          offset += chunk.length;
        },
      },
    );
  } catch (error) {
    if (!signal?.aborted && error instanceof Error && "code" in error) {
      if (error.code === "native-tool-output-capacity")
        throw Object.assign(capacityError("git-output-byte-capacity"), {
          cause: error,
        });
      if (error.code === "native-tool-time-capacity")
        throw Object.assign(capacityError("git-time-capacity"), {
          cause: error,
        });
    }
    throw error;
  }
  if (offset !== expected.length) throw failure();
}

/** Decode one pipe chunk at a time. Each process owns its decoder because a
 * UTF-8 character can span chunks, even when two inventories run concurrently.
 */
export async function* gitRecords(
  /** @type {*} */ executable,
  /** @type {*} */ root,
  /** @type {*} */ args,
  /** @type {*} */ capacities,
  /** @type {*} */ signal,
  /** @type {{ observation?: import("node:crypto").Hash, include?: (entry: string) => boolean }} */
  { observation, include } = {},
) {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let pending = "";
  for await (const { chunk, checkpoint } of gitOutput(
    executable,
    root,
    args,
    capacities,
    signal,
  )) {
    observation?.update(chunk);
    const text = decoder.decode(chunk, { stream: true });
    let start = 0;
    while (start < text.length) {
      const end = text.indexOf("\0", start);
      if (end < 0) {
        pending += text.slice(start);
        break;
      }
      const entry = pending + text.slice(start, end);
      if (!entry.length) throw new Error("Empty Git path record.");
      pending = "";
      checkpoint();
      if (!include || include(entry)) yield entry;
      start = end + 1;
    }
  }
  if (decoder.decode() || pending)
    throw new Error("Truncated Git path record.");
}

// Check every stage record, but avoid an async iterator handoff for each
// unrelated file. The raw inventory digest still includes the whole index.
function jsonStageRecord(/** @type {string} */ entry) {
  if (!entry.includes("\t")) throw new Error("Invalid Git stage record.");
  return JSON_SUFFIX.test(entry);
}

/** Decode one complete NUL-delimited index record. Both inventory extents
 * reject merge stages and non-file modes before touching the named body.
 * Only a well-formed record can invalidate a prior membership observation. */
export function trackedJsonEntry(
  /** @type {string} */ entry,
  /** @type {(message: string) => Error} */ invalidMembership = (message) =>
    new Error(message),
) {
  const tab = entry.indexOf("\t");
  const path = entry.slice(tab + 1);
  assertRepositoryPath(path);
  const header = entry
    .slice(0, tab)
    .match(/^([0-7]{6}) ((?:[a-f0-9]{40}|[a-f0-9]{64})) ([0-3])$/u);
  if (!header) throw new Error(`Unmerged JSON entry: ${path}`);
  if (header[3] !== "0")
    throw invalidMembership(`Unmerged JSON entry: ${path}`);
  if (!["100644", "100755"].includes(header[1]))
    throw invalidMembership(`Nonregular Git JSON entry: ${path}`);
  return { path, mode: header[1] };
}

/** Unsupported JSON dialects are obligations that fail admission, not filters. */
function assertQualified(/** @type {*} */ path) {
  assertRepositoryPath(path);
  if (!isStrictJsonPath(path) && !isJsonLinesPath(path))
    throw new Error(`Unqualified JSON dialect: ${path}`);
}

/** Directory membership observations exclude access times changed by reading. */
function directoryObservation(/** @type {*} */ stat) {
  return [stat.dev, stat.ino, stat.mtimeNs, stat.ctimeNs, stat.mode].join(":");
}

/** Bind tool authority and the canonical root before either enumeration. */
function repositoryRoot(/** @type {*} */ root, /** @type {*} */ gitExecutable) {
  root = realpathSync(resolve(root));
  assertRegularDirectory(root, "");
  if (
    gitExecutable !== undefined &&
    (!isAbsolute(gitExecutable) ||
      !lstatSync(gitExecutable).isFile() ||
      // Native resolution expands Windows 8.3 names on both sides.
      isPathContained(
        realpathSync.native(root),
        realpathSync.native(gitExecutable),
      ))
  )
    throw new TypeError(
      "Explicit Git must be an absolute external regular executable.",
    );
  return root;
}

/** On Windows the index spelling and the real directory entry can disagree.
 * Never cross a pruned ancestor to inspect the contents beneath it. A missing
 * excluded path is still a known Git omission.
 * @param {string} root @param {string} path
 * @param {import("./repository-selection.js").PathDecision} decide
 * @param {string} [includedFile]
 */
function observedSpelling(root, path, decide, includedFile) {
  let subject = path,
    directory = false;
  if (!includedFile) {
    for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) {
      const parent = path.slice(0, i);
      if (decide(parent, true)) {
        subject = parent;
        directory = true;
        break;
      }
    }
  }
  try {
    const absolute =
      includedFile ??
      (directory
        ? assertRegularDirectory(root, subject)
        : assertRegularSource(root, subject));
    const actual = relative(
      realpathSync.native(root),
      realpathSync.native(absolute),
    )
      .split(sep)
      .join("/");
    if (
      actual !== subject &&
      Boolean(decide(actual, directory)) !== (includedFile === undefined)
    )
      throw new Error(
        `Conflicting repository exclusion for Git path ${subject} and filesystem path ${actual}`,
      );
    return actual;
  } catch (error) {
    if (
      !includedFile &&
      /** @type {NodeJS.ErrnoException} */ (error).code === "ENOENT"
    )
      return subject;
    throw error;
  }
}

/** Reuse the same decision during discovery and post-write rechecks.
 * An existing operational boundary wins before user omission accounting.
 * @param {string} path @param {import("node:fs").Dirent<Buffer>} entry
 * @param {*} contractFor @param {import("./repository-selection.js").PathDecision|undefined} decide
 */
function treeDecision(path, entry, contractFor, decide) {
  const directory = entry.isDirectory();
  if (
    contractFor(directory ? path + "/" : path).excludeUntrackedSources ||
    (entry.isSymbolicLink() && contractFor(path + "/").excludeUntrackedSources)
  )
    return "boundary";
  if (entry.isSymbolicLink())
    throw new Error(`Nonregular JSON discovery path: ${path}`);
  if (!decide || (!directory && !JSON_SUFFIX.test(path))) return null;
  if (!directory && !entry.isFile())
    throw new Error(`Nonregular source path: ${path}`);
  return decide(path, directory);
}

/** Discover all required physical sources without retaining a JS inventory.
 * The trusted caller supplies policy matching and a configured native session.
 * Provider inventory closure does not assert that any source has been checked.
 */
export async function* discoverRepositorySources(
  /** @type {*} */ {
    root,
    session,
    contractFor,
    capacities,
    gitExecutable,
    requiredOutputs = [],
    decide,
    omissions,
    controlStateBytes,
    signal,
  },
) {
  if (typeof contractFor !== "function")
    throw new TypeError("Trusted policy matcher required.");
  root = repositoryRoot(root, gitExecutable);
  const command = (/** @type {*} */ name, /** @type {*} */ fields = {}) => {
    signal?.throwIfAborted();
    return session.command(name, fields);
  };
  for (const id of ["git", "tree"])
    await command("census-provider", { id, kind: "physical", minimum: "0" });
  // Only an individually omitted tracked file can reappear in the tree.
  // Reserve exact path keys in small batches against the live native ledger.
  const excludedFiles = new Set();
  let charge = 0n,
    reserved = 0n;
  try {
    const gitHash = createHash("sha256");
    for await (const entry of gitRecords(
      gitExecutable ?? "git",
      root,
      ["ls-files", "--stage", "-z"],
      capacities,
      signal,
      { observation: gitHash, include: jsonStageRecord },
    )) {
      const { path, mode } = trackedJsonEntry(entry);
      const match = decide?.(path);
      if (match) {
        const slash = path.lastIndexOf("/");
        const pruned = slash >= 0 && decide(path.slice(0, slash), true);
        const observed =
          process.platform === "win32"
            ? observedSpelling(root, path, decide)
            : path;
        if (!pruned) {
          if (excludedFiles.has(observed))
            throw new Error(`Duplicate excluded Git source: ${path}`);
          charge += 256n + 2n * BigInt(observed.length);
          if (charge > reserved) {
            const next = charge + 4096n;
            await command("resize-control-state", {
              byteLength: String(BigInt(controlStateBytes) + next),
            });
            reserved = next;
          }
          // A retained substring could otherwise pin the whole decoded chunk
          // beyond its byte reservation. Keep just the well-formed path.
          excludedFiles.add(Buffer.from(observed).toString("utf8"));
        }
        yield omissions.source(path, match, true);
        continue;
      }
      assertQualified(path);
      const absolute = assertRegularSource(root, path, mode);
      if (decide && process.platform === "win32")
        observedSpelling(root, path, decide, absolute);
      await command("census-add", {
        provider: "git",
        path,
        observation: sourceObservation(observeRegularFile(absolute)),
      });
    }
    await command("census-close-inventory", {
      provider: "git",
      observation: gitHash.digest("hex"),
    });
    await command("census-enqueue-directory", { provider: "tree", path: "" });
    while (true) {
      const { directory } = (
        await command("census-take-directory", { provider: "tree" })
      ).result;
      if (directory === null) break;
      const absolute = assertRegularDirectory(root, directory),
        before = lstatSync(absolute, { bigint: true }),
        handle = await openByteDirectory(absolute, {
          bufferSize: 16,
          encoding: "buffer",
        });
      try {
        while (true) {
          const entry = await handle.read();
          if (!entry) break;
          const name = pathDecoder.decode(entry.name),
            path = directory ? directory + "/" + name : name;
          signal?.throwIfAborted();
          const match = treeDecision(path, entry, contractFor, decide);
          if (match === "boundary") continue;
          if (match) {
            if (entry.isDirectory()) yield omissions.directory(path, match);
            else if (!excludedFiles.has(path))
              yield omissions.source(path, match, false);
            continue;
          }
          if (entry.isDirectory())
            await command("census-enqueue-directory", {
              provider: "tree",
              path,
            });
          else if (JSON_SUFFIX.test(path)) {
            assertQualified(path);
            const absolute = assertRegularSource(root, path);
            await command("census-add", {
              provider: "tree",
              path,
              observation: sourceObservation(observeRegularFile(absolute)),
            });
          }
        }
      } finally {
        await handle.close();
      }
      const after = lstatSync(assertRegularDirectory(root, directory), {
        bigint: true,
      });
      if (
        before.dev !== after.dev ||
        before.ino !== after.ino ||
        before.mtimeNs !== after.mtimeNs
      )
        throw new Error(`Directory changed during discovery: ${directory}`);
      await command("census-close-directory", {
        provider: "tree",
        path: directory,
        observation: directoryObservation(after),
      });
    }
    await command("census-close-inventory", { provider: "tree" });
  } finally {
    excludedFiles.clear();
    if (reserved && !signal?.aborted)
      await session.command("resize-control-state", {
        byteLength: controlStateBytes,
      });
  }
  // Required patterns are bounded caller control data. Iterate the indexed
  // census for each obligation rather than materializing the file inventory.
  for (const pattern of requiredOutputs) {
    if (typeof pattern !== "string")
      throw new TypeError("Required output pattern must be a string.");
    let after = "",
      found = false;
    while (true) {
      const { member } = (await command("census-next", { after })).result;
      if (!member) break;
      if (posix.matchesGlob(member.path, pattern)) {
        found = true;
        break;
      }
      after = member.path;
    }
    if (!found) throw new Error(`Missing required generated JSON: ${pattern}`);
  }
}

/** Verify Git index membership and every walked directory remain unchanged.
 * The repository execution owner must finish this and source byte rechecks
 * before publishing overall success; census membership alone is insufficient.
 */
export async function recheckRepositoryDiscovery(
  /** @type {*} */ {
    root,
    session,
    capacities,
    gitExecutable,
    signal,
    terminationGraceMs,
  },
) {
  root = repositoryRoot(root, gitExecutable);
  await recheckGitInventory(
    root,
    session,
    capacities,
    gitExecutable,
    signal,
    terminationGraceMs,
  );
  let after = null;
  while (true) {
    signal?.throwIfAborted();
    const /** @type {{directory: any}} */ { directory } = (
        await session.command("census-next-closed-directory", {
          provider: "tree",
          after,
        })
      ).result;
    if (!directory) break;
    const absolute = assertRegularDirectory(root, directory.path);
    if (
      directoryObservation(lstatSync(absolute, { bigint: true })) !==
      directory.observation
    )
      throw staleObservation(
        `Directory changed after discovery: ${directory.path}`,
      );
    after = directory.path;
  }
}

async function recheckGitInventory(
  /** @type {*} */ root,
  /** @type {*} */ session,
  /** @type {*} */ capacities,
  /** @type {*} */ gitExecutable,
  /** @type {*} */ signal,
  /** @type {number | null | undefined} */ terminationGraceMs,
) {
  try {
    await requireWorktreeRoot(
      root,
      capacities,
      gitExecutable,
      signal,
      terminationGraceMs,
    );
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "worktree-root-required"
    )
      throw staleObservation("Git worktree changed after discovery.", error);
    throw error;
  }
  const hash = createHash("sha256");
  // The initial pass admitted every NUL record and its UTF-8. Rehash every
  // byte (including non-JSON entries) and reject any difference at EOF.
  for await (const { chunk } of gitOutput(
    gitExecutable ?? "git",
    root,
    ["ls-files", "--stage", "-z"],
    capacities,
    signal,
  ))
    hash.update(chunk);
  const before = (
    await session.command("census-provider-observation", { provider: "git" })
  ).result.observation;
  if (hash.digest("hex") !== before)
    throw staleObservation("Git inventory changed after discovery.");
}

/** After explicit owned replacements, mtime changes are expected. Re-enumerate
 * every original directory with bounded reads, verify its object identity and
 * every relevant child against the independently closed census. New JSON or
 * unexcluded directories refuse completion; peer bytes are rehashed separately.
 */
export async function recheckRepositoryWriteDiscovery(
  /** @type {*} */ {
    root,
    session,
    capacities,
    gitExecutable,
    signal,
    terminationGraceMs,
    contractFor,
    decide,
  },
) {
  root = repositoryRoot(root, gitExecutable);
  await recheckGitInventory(
    root,
    session,
    capacities,
    gitExecutable,
    signal,
    terminationGraceMs,
  );
  let after = null;
  while (true) {
    signal?.throwIfAborted();
    const /** @type {{directory: any}} */ { directory } = (
        await session.command("census-next-closed-directory", {
          provider: "tree",
          after,
        })
      ).result;
    if (!directory) break;
    const absolute = assertRegularDirectory(root, directory.path);
    const before = lstatSync(absolute, { bigint: true });
    if (
      directory.observation.split(":").slice(0, 2).join(":") !==
      [before.dev, before.ino].join(":")
    )
      throw staleObservation(
        `Directory object changed after discovery: ${directory.path}`,
      );
    const handle = await openByteDirectory(absolute, {
      bufferSize: 16,
      encoding: "buffer",
    });
    // The queue fits the existing 64 KiB control-fragment workspace. Small
    // request budgets keep their exact singleton envelope; otherwise 4 KiB
    // leaves fixed envelope headroom well beyond this 256-byte path batch.
    const maximumInputBytes =
      capacities.maxRequestBytes === null || capacities.maxRequestBytes >= 4096
        ? 256
        : 0;
    let /** @type {string[]} */ paths = [],
      bytes = 0;
    const flush = async () => {
      if (!paths.length) return;
      signal?.throwIfAborted();
      const { missingIndex } = (
        await session.command("census-check-members", { paths })
      ).result;
      if (missingIndex !== null) {
        if (
          !Number.isSafeInteger(missingIndex) ||
          missingIndex < 0 ||
          missingIndex >= paths.length
        )
          throw new Error("Invalid census membership reply.");
        throw staleObservation(
          `New JSON source during replacement: ${paths[missingIndex]}`,
        );
      }
      paths = [];
      bytes = 0;
    };
    try {
      while (true) {
        const entry = await handle.read();
        if (!entry) break;
        signal?.throwIfAborted();
        const name = pathDecoder.decode(entry.name),
          path = directory.path ? directory.path + "/" + name : name;
        if (treeDecision(path, entry, contractFor, decide)) continue;
        if (entry.isDirectory()) {
          assertRegularDirectory(root, path);
          if (
            (await session.command("rewrite-directory", { path })).result
              .observation === null
          )
            throw staleObservation(`New directory during replacement: ${path}`);
        } else if (JSON_SUFFIX.test(path)) {
          assertQualified(path);
          assertRegularSource(root, path);
          // Qualified paths exclude controls/backslashes and are well-formed
          // UTF-8. This upper bound admits quotes without allocating wire text.
          const size = 2 + 2 * Buffer.byteLength(path);
          if (
            paths.length &&
            (paths.length === 16 || bytes + size > maximumInputBytes)
          )
            await flush();
          if (size > maximumInputBytes) {
            // Batching cannot impose a new path or request quota. Retain the
            // previously admitted singleton exchange for oversized names.
            if (!(await session.command("census-get", { path })).result.member)
              throw staleObservation(
                `New JSON source during replacement: ${path}`,
              );
          } else {
            paths.push(path);
            bytes += size;
          }
        }
      }
      await flush();
    } finally {
      await handle.close();
    }
    if (
      directoryObservation(before) !==
      directoryObservation(lstatSync(absolute, { bigint: true }))
    )
      throw staleObservation(
        `Directory changed during replacement recheck: ${directory.path}`,
      );
    after = directory.path;
  }
}
