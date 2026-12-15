// SPDX-License-Identifier: AGPL-3.0-only
// Observe only repository boundaries and literal Git metadata for named repairs.
import { lstatSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { runBoundedTool } from "./bounded-process.js";
import {
  gitReadEnvironment,
  trackedJsonEntry,
  requireWorktreeRoot,
} from "./repository-discovery.js";
import { assertRegularDirectory } from "./paths.js";
import { staleObservation, observedPathError } from "./repository-source.js";

/** Only ENOENT proves absence. A malformed marker must never imply standalone. */
function marker(/** @type {string} */ directory) {
  const stat = lstatSync(join(directory, ".git"), {
    bigint: true,
    throwIfNoEntry: false,
  });
  if (!stat) return undefined;
  if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()))
    throw new Error(
      "Ambiguous .git boundary. Supply the actual worktree root.",
    );
  return [stat.dev, stat.ino, stat.isFile() ? stat.ctimeNs : "directory"].join(
    ":",
  );
}

/** Administrative Git directories can exist without a .git child, including
 * the separate metadata directory of a linked worktree. Refuse compatible
 * links without following them. Ordinary names of the wrong type grant no
 * administrative authority. */
function administrative(/** @type {string} */ directory) {
  const head = lstatSync(join(directory, "HEAD"), { throwIfNoEntry: false });
  if (!head?.isFile() && !head?.isSymbolicLink()) return false;
  const objects = lstatSync(join(directory, "objects"), {
    throwIfNoEntry: false,
  });
  if (objects?.isDirectory() || objects?.isSymbolicLink()) return true;
  const common = lstatSync(join(directory, "commondir"), {
    throwIfNoEntry: false,
  });
  return Boolean(common?.isFile() || common?.isSymbolicLink());
}

/** A nested worktree or administration directory owns its own write policy,
 * even when a wider repository inventory happened to find the file. */
export function crossesGitBoundary(
  /** @type {string} */ root,
  /** @type {string} */ path,
) {
  let directory = root;
  for (const part of path.split("/").slice(0, -1)) {
    directory = join(directory, part);
    if (marker(directory) || administrative(directory)) return true;
  }
  return false;
}

/** Follow real ancestry for boundary detection only. Never look for parent policy. */
function classify(
  /** @type {string} */ root,
  /** @type {string[]} */ files,
  /** @type {(message:string)=>Error} */ boundaryError,
) {
  for (const name of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CEILING_DIRECTORIES",
  ])
    if (process.env[name] !== undefined)
      throw new Error(
        "Conflicting Git context. Run from a clean worktree environment.",
      );
  assertRegularDirectory(root, "");
  const actual = realpathSync.native(root),
    own = marker(actual);
  for (let parent = actual; ; parent = dirname(parent)) {
    if (parent !== actual && marker(parent))
      throw boundaryError(
        "Supply the Git worktree root with --root and use root-relative names.",
      );
    // A Git administrative or bare repository has no .git child marker.
    if (administrative(parent))
      throw boundaryError(
        "Cannot repair sources inside a Git administrative directory.",
      );
    if (parent === dirname(parent) || own) break;
  }
  for (const path of files)
    if (crossesGitBoundary(actual, path))
      throw boundaryError(
        "Intervening Git boundary. Select the nested worktree root explicitly.",
      );
  return { actual, own };
}

/** Git's index and untracked output must identify every requested name exactly
 * once. Literal, case-insensitive pathspecs reveal competing index spellings.
 * NUL framing preserves spaces and punctuation with no glob expansion. */
async function metadata(
  /** @type {*} */ owner,
  /** @type {string[]} */ files,
  /** @type {{actual:string,own:string|undefined}|undefined} */ previous = undefined,
) {
  const {
    root,
    signal,
    numericResources: { admission, runtime },
  } = owner;
  const changed = "Selected worktree or Git membership changed.";
  const boundaryError = previous
    ? staleObservation
    : (/** @type {string} */ message) => new Error(message);
  let actual, own;
  try {
    ({ actual, own } = classify(root, files, boundaryError));
  } catch (error) {
    throw previous ? observedPathError(error, changed) : error;
  }
  if (previous && (actual !== previous.actual || own !== previous.own))
    throw staleObservation(changed);
  const index = new Map();
  if (!own) return { actual, own, index };
  const query = async (
    /** @type {string[]} */ args,
    /** @type {number} */ maximum,
  ) => {
    const { stdout } = await runBoundedTool("git", ["-C", root, ...args], {
      cwd: root,
      env: gitReadEnvironment(),
      captureOutput: true,
      discardStderr: true,
      signal,
      timeout: admission.maxGitTimeMs,
      terminationGraceMs: runtime.terminationGraceMs,
      maximumOutputBytes: admission.maxGitOutputBytes,
      maximumStdoutBytes: maximum,
    });
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      stdout,
    );
  };
  try {
    await requireWorktreeRoot(
      root,
      admission,
      undefined,
      signal,
      runtime.terminationGraceMs,
    );
  } catch (error) {
    if (
      previous &&
      error instanceof Error &&
      "code" in error &&
      error.code === "worktree-root-required"
    )
      throw staleObservation(changed, error);
    throw error;
  }
  // Keep the command line and its output workspace bounded without imposing
  // a total file limit. Each accepted index row needs one path and at most
  // a six-digit mode, a SHA-256 object ID, stage and framing characters.
  let start = 0;
  while (start < files.length) {
    let end = start,
      size = 0;
    while (end < files.length) {
      const cost = Buffer.byteLength(files[end]) + 96;
      if (end > start && size + cost > 12000) break;
      size += cost;
      end++;
    }
    const batch = files.slice(start, end);
    const output = await query(
      [
        "ls-files",
        "--cached",
        "--others",
        "--stage",
        "--full-name",
        "-z",
        "--",
        ...batch.map((path) => ":(literal,icase)" + path),
      ],
      size + 1024,
    );
    if (!output && previous) throw staleObservation(changed);
    if (!output.endsWith("\0"))
      throw new Error(
        "Missing Git membership. Check the exact file and index spelling.",
      );
    const expected = new Set(batch);
    for (const entry of output.slice(0, -1).split("\0")) {
      const tab = entry.indexOf("\t"),
        path = entry.slice(tab + 1),
        stage = tab < 0 ? "" : entry.slice(0, tab);
      if (tab >= 0) trackedJsonEntry(entry, boundaryError);
      if (!expected.delete(path))
        throw boundaryError(
          "Ambiguous, nonregular or unmerged Git membership. Check the exact file and index spelling.",
        );
      index.set(path, stage);
    }
    if (expected.size)
      throw boundaryError("Incomplete Git membership for selected paths.");
    start = end;
  }
  return { actual, own, index };
}

/** Retain one observation per selection. Changes invalidate any pending effect. */
export async function selectedAuthority(
  /** @type {*} */ owner,
  /** @type {string[]} */ files,
) {
  const first = await metadata(owner, files);
  return {
    standalone: !first.own,
    tracked: (/** @type {string} */ path) => Boolean(first.index.get(path)),
    async recheck() {
      const current = await metadata(owner, files, first);
      if (
        files.some((path) => first.index.get(path) !== current.index.get(path))
      )
        throw staleObservation("Selected worktree or Git membership changed.");
    },
  };
}
