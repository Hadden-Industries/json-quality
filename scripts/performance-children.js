// SPDX-License-Identifier: AGPL-3.0-only
import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { realpathSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { isAbsolute, parse, resolve, sep } from "node:path";

const gitCommands = [
  ["git-root", ["rev-parse", "--show-prefix", "--is-inside-work-tree"]],
  ["git-census", ["ls-files", "--stage", "-z"]],
  [
    "git-ignore",
    [
      "check-ignore",
      "--stdin",
      "-z",
      "--no-index",
      "--verbose",
      "--non-matching",
    ],
  ],
];
const gitEnvironment = new Map([
  ["GIT_NO_REPLACE_OBJECTS", "1"],
  ["GIT_NO_LAZY_FETCH", "1"],
  ["GIT_OPTIONAL_LOCKS", "0"],
  ["GIT_TERMINAL_PROMPT", "0"],
]);
const inheritedGitContext = new Set([
  "PATH",
  "HOME",
  "XDG_CONFIG_HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
]);
const syncMethods = ["spawnSync", "execSync", "execFileSync"];

function matchesGitContext(pairs) {
  const expected = new Map(gitEnvironment);
  for (const key of inheritedGitContext)
    if (process.env[key] !== undefined) expected.set(key, process.env[key]);
  for (const pair of pairs ?? []) {
    const equals = pair.indexOf("=");
    let key = pair.slice(0, equals);
    if (process.platform === "win32") key = key.toUpperCase();
    if (!key.toUpperCase().startsWith("GIT_") && !inheritedGitContext.has(key))
      continue;
    if (expected.get(key) !== pair.slice(equals + 1)) return false;
    expected.delete(key);
  }
  return expected.size === 0;
}

function matchesRoot(directory, cwd, root) {
  if (typeof cwd !== "string" || typeof directory !== "string") return false;
  try {
    const actualCwd = cwd === root ? root : realpathSync.native(cwd);
    if (actualCwd !== root) return false;
    if (directory === root || directory === "") return true;
    if (process.platform === "win32") {
      // Win32 resolves relative arguments from the child's cwd spelling, then
      // follows junctions. Another drive's relative cwd is not observable here.
      const childCwd = resolve(cwd),
        drive = parse(directory).root;
      if (
        drive.endsWith(":") &&
        !childCwd.toUpperCase().startsWith(drive.toUpperCase())
      )
        return false;
      return realpathSync.native(resolve(childCwd, directory)) === root;
    }
    // POSIX traverses the actual cwd, following symlinks before evaluating '..'.
    const target = isAbsolute(directory)
      ? directory
      : actualCwd + sep + directory;
    return realpathSync.native(target) === root;
  } catch {
    return false;
  }
}

function gitCommand(options, root) {
  const [file, flag, directory, ...args] = options.args ?? [];
  if (
    options.file !== "git" ||
    file !== "git" ||
    flag !== "-C" ||
    options.windowsVerbatimArguments ||
    options.detached ||
    options.uid !== undefined ||
    options.gid !== undefined ||
    !matchesRoot(directory, options.cwd, root) ||
    !matchesGitContext(options.envPairs)
  )
    return;
  return gitCommands.find(
    ([, expected]) =>
      args.length === expected.length &&
      expected.every((value, index) => value === args[index]),
  );
}

// Observe the pipe's actual writes, including corked writev batches. Forward
// the same chunks, encodings and callbacks without buffering or draining it.
function observeInput(stream) {
  const hash = createHash("sha256"),
    { _write, _writev } = stream;
  let bytes = 0;
  function record(chunk, encoding) {
    bytes +=
      typeof chunk === "string"
        ? Buffer.byteLength(chunk, encoding)
        : chunk.byteLength;
    hash.update(chunk, encoding);
  }
  stream._write = function (chunk, encoding, callback) {
    record(chunk, encoding);
    return _write.call(this, chunk, encoding, callback);
  };
  stream._writev = function (chunks, callback) {
    for (const { chunk, encoding } of chunks) record(chunk, encoding);
    return _writev.call(this, chunks, callback);
  };
  return () => {
    delete stream._write;
    delete stream._writev;
    if (stream.writableFinished) return { bytes, sha256: hash.digest("hex") };
    return null;
  };
}

/** Observe JS child launches within one isolated measurement worker. */
export function observePerformanceChildren(root, began, children) {
  root = realpathSync.native(root);
  const prototype = childProcess.ChildProcess.prototype,
    spawn = prototype.spawn,
    synchronous = syncMethods.map((name) => [name, childProcess[name]]);
  function start(started, git) {
    const entry = {
      role: git?.[0] ?? "other",
      command: git ? ["git", "-C", "<fixture>", ...git[1]] : null,
      startMs: started - began,
      durationMs: null,
      code: null,
      signal: null,
      input: null,
    };
    children.push(entry);
    return (code, signal) => {
      entry.durationMs = performance.now() - started;
      entry.code = code ?? null;
      entry.signal = signal ?? null;
      return entry;
    };
  }
  prototype.spawn = function (options) {
    const started = performance.now(),
      git = gitCommand(options, root),
      close = start(started, git),
      result = spawn.call(this, options),
      input = this.stdin && observeInput(this.stdin);
    this.once("close", (code, signal) => {
      close(code, signal).input = input?.() ?? null;
    });
    return result;
  };
  for (const [name, run] of synchronous)
    childProcess[name] = function (...args) {
      const close = start(performance.now());
      let result;
      try {
        result = Reflect.apply(run, this, args);
      } catch (error) {
        close(error.status, error.signal);
        throw error;
      }
      close(
        name === "spawnSync" ? result.status : 0,
        name === "spawnSync" ? result.signal : null,
      );
      return result;
    };
  syncBuiltinESMExports();
  // A new isolate has no inherited hooks and cannot earn qualification credit.
  const worker = ({ worker }) => worker.once("exit", start(performance.now()));
  subscribe("worker_threads", worker);
  return () => {
    prototype.spawn = spawn;
    for (const [name, run] of synchronous) childProcess[name] = run;
    syncBuiltinESMExports();
    unsubscribe("worker_threads", worker);
  };
}
