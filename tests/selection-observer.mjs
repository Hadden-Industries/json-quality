// SPDX-License-Identifier: AGPL-3.0-only
// Test-only observation of the Node data path, independent of event reporting.
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import childProcess from "node:child_process";
import fs from "node:fs/promises";
import syncFs, { Dir } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { types } from "node:util";

let active;

/** Trace the Node descriptor, file, directory, rename and child APIs below.
 * The open log records API calls, including nested calls, not OS syscalls.
 * It excludes native internals and other processes. Always restore in finally. */
export function observeSelection(root) {
  if (active) throw new Error("Overlapping selection observations.");
  const observation = {
    opened: [],
    directories: [],
    replacements: [],
    processes: [],
    workers: 0,
    visited: new WeakSet(),
    base: canonical(root),
    restore() {
      if (active === observation) active = undefined;
    },
  };
  active = observation;
  return observation;
}

// Use native spelling for existing names, including Windows namespace and
// case aliases. Keep a lexical record of missing or refused paths too.
const canonical = (path) => {
  const absolute = resolve(
    path instanceof URL
      ? fileURLToPath(path)
      : types.isUint8Array(path)
        ? Buffer.from(path.buffer, path.byteOffset, path.byteLength).toString(
            "utf8",
          )
        : String(path),
  );
  try {
    return syncFs.realpathSync.native(absolute);
  } catch {
    return absolute;
  }
};
// Install once at module evaluation. Between serial trials the wrappers
// delegate unchanged, including references captured at subject import.
export const restoreSelectionHooks = installObserver();
function installObserver() {
  const restore = [];
  const local = (path) =>
    relative(active.base, canonical(path)).replaceAll("\\", "/");
  function intercept(target, name, observe) {
    const action = target[name];
    if (typeof action !== "function") return;
    restore.push(() => {
      target[name] = action;
    });
    target[name] = function (...args) {
      if (active) observe.apply(this, args);
      return Reflect.apply(action, this, args);
    };
  }
  const openedPath = (path) => {
    if (
      typeof path === "string" ||
      types.isUint8Array(path) ||
      path instanceof URL
    )
      active.opened.push(local(path));
  };
  // Recursive copies can use a native walker that never creates a JS Dir.
  const copy = (path, _, options) => {
    openedPath(path);
    if (
      options?.recursive &&
      syncFs.statSync(path, { throwIfNoEntry: false })?.isDirectory()
    )
      active.directories.push(local(path));
  };
  for (const api of [syncFs, fs]) {
    intercept(api, "cp", copy);
    for (const name of ["open", "readFile", "copyFile"])
      intercept(api, name, openedPath);
    intercept(api, "readdir", (path) => active.directories.push(local(path)));
    intercept(api, "glob", (_, options) =>
      active.directories.push(local(options?.cwd ?? process.cwd())),
    );
  }
  for (const name of [
    "openSync",
    "readFileSync",
    "createReadStream",
    "openAsBlob",
    "openAsBlobSync",
    "copyFileSync",
  ])
    intercept(syncFs, name, openedPath);
  intercept(syncFs, "cpSync", copy);
  intercept(syncFs, "readdirSync", (path) =>
    active.directories.push(local(path)),
  );
  intercept(syncFs, "globSync", (_, options) =>
    active.directories.push(local(options?.cwd ?? process.cwd())),
  );
  // Discovery caches its byte-oriented opendir function at import. Observe
  // the handle itself so both early and late module loads are covered.

  for (const name of ["read", "readSync", "entries", Symbol.asyncIterator])
    intercept(Dir.prototype, name, function () {
      if (!active.visited.has(this)) {
        active.visited.add(this);
        active.directories.push(local(this.path));
      }
    });
  for (const name of ["execSync", "execFileSync", "spawnSync"])
    intercept(childProcess, name, (file, args) =>
      active.processes.push({
        spawnfile: file,
        spawnargs: [file, ...(Array.isArray(args) ? args : [])],
      }),
    );
  // Count a replacement only after the actual rename resolves.
  const rename = fs.rename,
    moveSync = syncFs.renameSync,
    move = syncFs.rename;
  syncFs.renameSync = (from, to) => {
    moveSync(from, to);
    if (active) active.replacements.push(local(to));
  };
  syncFs.rename = (from, to, callback) => {
    if (typeof callback !== "function") return move(from, to, callback);
    const owner = active;
    return move(from, to, (error) => {
      if (!error && owner && owner === active)
        owner.replacements.push(local(to));
      callback(error);
    });
  };
  fs.rename = async (from, to) => {
    const owner = active;
    await rename(from, to);
    if (owner && owner === active) owner.replacements.push(local(to));
  };
  syncBuiltinESMExports();
  // The diagnostics channel precedes spawn, so the filename can still be unset.
  const child = ({ process }) => active?.processes.push(process);
  // Worker isolates do not inherit these hooks. Any worker start prevents
  // the standalone trial from claiming that every input path was observed.
  const worker = () => {
    if (active) active.workers++;
  };
  subscribe("worker_threads", worker);
  subscribe("child_process", child);
  return () => {
    active = undefined;
    unsubscribe("child_process", child);
    unsubscribe("worker_threads", worker);
    fs.rename = rename;
    syncFs.renameSync = moveSync;
    syncFs.rename = move;
    for (const reset of restore) reset();
    syncBuiltinESMExports();
  };
}
