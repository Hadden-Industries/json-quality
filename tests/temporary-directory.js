// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** Request the filesystem's short spelling when Windows provides one. */
export function shortDirectoryPath(directory) {
  if (process.platform !== "win32") return directory;
  return execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:PROBE_PATH).ShortPath",
    ],
    {
      encoding: "utf8",
      env: { ...process.env, PROBE_PATH: directory },
      windowsHide: true,
    },
  ).trim();
}

/** Allocate a test-owned directory and clean only its unchanged contained path. */
export function temporaryDirectory(t, prefix, canRemove = () => true) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => {
    if (!canRemove()) {
      t.diagnostic("Preserved unconfirmed test scratch at " + root);
      return;
    }
    assert.equal(lstatSync(root).isSymbolicLink(), false);
    assert.equal(realpathSync(root), root);
    assert.equal(dirname(root), realpathSync(tmpdir()));
    rmSync(root, { recursive: true });
  });
  return root;
}
