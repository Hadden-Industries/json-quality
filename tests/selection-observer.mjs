// SPDX-License-Identifier: AGPL-3.0-only
// Test-only observation of the Node data path, independent of event reporting.
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import childProcess from "node:child_process";
import fs from "node:fs/promises";
import syncFs, { Dir } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Trace Node filesystem access and child starts within this test process.
 * The open log records API calls, including nested calls, not OS syscalls.
 * It excludes native internals and other processes. Always restore in finally. */
export function observeSelection(root) {
  const opened = [],
    directories = [],
    replacements = [],
    processes = [];
  const restore = [];
  const local = (path) =>
    relative(
      root,
      resolve(path instanceof URL ? fileURLToPath(path) : String(path)),
    ).replaceAll("\\", "/");
  function intercept(target, name, observe) {
    const action = target[name];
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
  for (const api of [syncFs, fs]) {
    for (const name of ["open", "readFile"]) intercept(api, name, openedPath);
    intercept(api, "readdir", (path) => directories.push(local(path)));
  }
  for (const name of ["openSync", "readFileSync", "createReadStream"])
    intercept(syncFs, name, openedPath);
  intercept(syncFs, "readdirSync", (path) => directories.push(local(path)));
  // Discovery caches its byte-oriented opendir function at import. Observe
  // the handle itself so both early and late module loads are covered.
  const visited = new WeakSet();
  for (const name of ["read", "readSync", Symbol.asyncIterator])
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
  const rename = fs.rename;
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
      for (const reset of restore) reset();
      syncBuiltinESMExports();
    },
  };
}
