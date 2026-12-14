// SPDX-License-Identifier: AGPL-3.0-only
// Test-only observation of the Node data path, independent of event reporting.
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import childProcess from "node:child_process";
import fs from "node:fs/promises";
import syncFs, { Dir } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Trace the Node descriptor, file, directory, rename and child APIs below.
 * The open log records API calls, including nested calls, not OS syscalls.
 * It excludes native internals and other processes. Always restore in finally. */
export function observeSelection(root) {
  const opened = [],
    directories = [],
    replacements = [],
    processes = [];
  const restore = [];
  // Use native spelling for existing names, including Windows namespace and
  // case aliases. Keep a lexical record of missing or refused paths too.
  const canonical = (path) => {
    const absolute = resolve(
      path instanceof URL ? fileURLToPath(path) : String(path),
    );
    try {
      return syncFs.realpathSync.native(absolute);
    } catch {
      return absolute;
    }
  };
  const base = canonical(root);
  const local = (path) => relative(base, canonical(path)).replaceAll("\\", "/");
  function intercept(target, name, observe) {
    const action = target[name];
    if (typeof action !== "function") return;
    restore.push(() => {
      target[name] = action;
    });
    target[name] = function (...args) {
      observe.apply(this, args);
      return Reflect.apply(action, this, args);
    };
  }
  const openedPath = (path) => {
    if (
      typeof path === "string" ||
      Buffer.isBuffer(path) ||
      path instanceof URL
    )
      opened.push(local(path));
  };
  // Recursive copies can use a native walker that never creates a JS Dir.
  const copy = (path, _, options) => {
    openedPath(path);
    if (
      options?.recursive &&
      syncFs.statSync(path, { throwIfNoEntry: false })?.isDirectory()
    )
      directories.push(local(path));
  };
  for (const api of [syncFs, fs]) {
    intercept(api, "cp", copy);
    for (const name of ["open", "readFile", "copyFile"])
      intercept(api, name, openedPath);
    intercept(api, "readdir", (path) => directories.push(local(path)));
    intercept(api, "glob", (_, options) =>
      directories.push(local(options?.cwd ?? process.cwd())),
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
  intercept(syncFs, "readdirSync", (path) => directories.push(local(path)));
  intercept(syncFs, "globSync", (_, options) =>
    directories.push(local(options?.cwd ?? process.cwd())),
  );
  // Discovery caches its byte-oriented opendir function at import. Observe
  // the handle itself so both early and late module loads are covered.
  const visited = new WeakSet();
  for (const name of ["read", "readSync", "entries", Symbol.asyncIterator])
    intercept(Dir.prototype, name, function () {
      if (!visited.has(this)) {
        visited.add(this);
        directories.push(local(this.path));
      }
    });
  for (const name of ["execSync", "execFileSync", "spawnSync"])
    intercept(childProcess, name, (file, args) =>
      processes.push({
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
    replacements.push(local(to));
  };
  syncFs.rename = (from, to, callback) =>
    move(from, to, (error) => {
      if (!error) replacements.push(local(to));
      callback(error);
    });
  fs.rename = async (from, to) => {
    await rename(from, to);
    replacements.push(local(to));
  };
  syncBuiltinESMExports();
  // The diagnostics channel precedes spawn, so the filename can still be unset.
  const child = ({ process }) => processes.push(process);
  subscribe("child_process", child);
  return {
    opened,
    directories,
    replacements,
    processes,
    restore() {
      unsubscribe("child_process", child);
      fs.rename = rename;
      syncFs.renameSync = moveSync;
      syncFs.rename = move;
      for (const reset of restore) reset();
      syncBuiltinESMExports();
    },
  };
}
