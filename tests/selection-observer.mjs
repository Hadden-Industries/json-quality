// SPDX-License-Identifier: AGPL-3.0-only
// Test-only observation of the Node data path, independent of event reporting.
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { relative, resolve } from "node:path";

/** Trace the real descriptor, directory and rename calls used by the writer.
 * Call restore before reading back test expectations, even on failure. */
export function observeSelection(root) {
  const opened = [],
    directories = [],
    replacements = [],
    processes = [];
  const original = new Map();
  const local = (path) => relative(root, resolve(path)).replaceAll("\\", "/");
  function intercept(name, observe) {
    const action = fs[name];
    original.set(name, action);
    fs[name] = async (...args) => {
      const result = await action(...args);
      observe(...args);
      return result;
    };
  }
  for (const name of ["open", "readFile"])
    intercept(name, (path) => {
      if (typeof path === "string") opened.push(local(path));
    });
  for (const name of ["opendir", "readdir"])
    intercept(name, (path) => directories.push(local(path)));
  intercept("rename", (_, path) => replacements.push(local(path)));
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
      for (const [name, action] of original) fs[name] = action;
      syncBuiltinESMExports();
    },
  };
}
