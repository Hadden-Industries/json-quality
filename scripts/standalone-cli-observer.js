// SPDX-License-Identifier: AGPL-3.0-only
// Runs in the installed child and independently records its effective process route.
import { appendFileSync, existsSync, realpathSync } from "node:fs";
import { basename, delimiter, dirname, join } from "node:path";

const {
  JSON_QUALITY_STANDALONE_TRACE: trace,
  JSON_QUALITY_STANDALONE_PEER: peer,
  JSON_QUALITY_STANDALONE_TARGET: target,
  JSON_QUALITY_STANDALONE_ENTRY: expectedEntry,
  JSON_QUALITY_STANDALONE_NPM: expectedNpm,
} = process.env;
const entry =
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]);
if (entry === expectedNpm) {
  appendFileSync(
    trace,
    JSON.stringify({
      kind: "npm",
      entry,
      argv: process.argv.slice(2),
      cwd: process.cwd(),
      node: process.execPath,
    }) + "\n",
  );
} else if (entry === expectedEntry) {
  // Install the calibrated source observer before the installed entry
  // imports its dependencies. Do not instrument the npm parent as a writer.
  const { observeSelection, restoreSelectionHooks } =
    await import("../tests/selection-observer.mjs");
  const observation = observeSelection(dirname(target));
  const loaded = [];
  const dlopen = process.dlopen;
  process.dlopen = function (module, filename, ...args) {
    const result = Reflect.apply(dlopen, this, [module, filename, ...args]);
    // Node may supply a Windows namespace path. The JavaScript realpath
    // implementation can fail on its drive prefix even after a valid load.
    loaded.push(realpathSync.native(filename));
    return result;
  };

  const executableNames =
    process.platform === "win32"
      ? [
          "git",
          ...String(process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
            .split(";")
            .filter(Boolean)
            .map((extension) => "git" + extension),
        ]
      : ["git"];
  const search = (process.env.PATH ?? "").split(delimiter);
  if (process.platform === "win32") search.unshift(process.cwd());
  const gitAvailable = search.some((directory) =>
    executableNames.some((name) => existsSync(join(directory, name))),
  );
  process.once("exit", () => {
    observation.restore();
    restoreSelectionHooks();
    appendFileSync(
      trace,
      JSON.stringify({
        kind: "cli",
        entry,
        argv: process.argv.slice(2),
        cwd: process.cwd(),
        node: process.execPath,
        nodeVersion: process.versions.node,
        loaded,
        gitAvailable,
        gitStarts: observation.processes.filter((child) =>
          /^(?:git)(?:\.(?:exe|cmd|bat|com))?$/iu.test(
            basename(child.spawnfile ?? ""),
          ),
        ).length,
        processStarts: observation.processes.length,
        workerStarts: observation.workers,
        dataDirectoryReads: observation.directories.filter((dir) => dir === "")
          .length,
        peerBodyOpens: observation.opened.filter(
          (path) => path === basename(peer),
        ).length,
        targetBodyOpens: observation.opened.filter(
          (path) => path === basename(target),
        ).length,
        replacements: observation.replacements,
      }) + "\n",
    );
  });
}
