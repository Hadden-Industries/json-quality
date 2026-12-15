// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** Request the filesystem's short spelling when Windows provides one. */
export function shortDirectoryPath(directory) {
  if (process.platform !== "win32") return directory;
  // An 8.3 alias may be unavailable. Carry the original UTF-16 code units
  // over ASCII so redirected Windows PowerShell code pages cannot alter them.
  const encoded = execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "[Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes((New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:PROBE_PATH).ShortPath))",
    ],
    {
      encoding: "ascii",
      env: { ...process.env, PROBE_PATH: directory },
      windowsHide: true,
    },
  ).trim();
  return Buffer.from(encoded, "base64").toString("utf16le");
}

/** Allocate a test-owned directory and clean only its unchanged contained path. */
export function temporaryDirectory(t, prefix, canRemove = () => true) {
  // Match the native spelling reported by child processes even with an 8.3 TEMP.
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => {
    if (!canRemove()) {
      t.diagnostic("Preserved unconfirmed test scratch at " + root);
      return;
    }
    assert.equal(lstatSync(root).isSymbolicLink(), false);
    assert.equal(realpathSync.native(root), root);
    assert.equal(dirname(root), realpathSync.native(tmpdir()));
    rmSync(root, { recursive: true });
  });
  return root;
}
