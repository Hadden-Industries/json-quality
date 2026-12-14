// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { temporaryDirectory } from "./temporary-directory.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

function run(
  /** @type {string} */ cwd,
  /** @type {string[]} */ args,
  input = "",
) {
  const result = spawnSync(
    process.execPath,
    [cli, "--request-id", "editor", ...args],
    {
      cwd,
      input,
      encoding: "utf8",
      timeout: 30000,
      windowsHide: true,
      env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" },
    },
  );
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

for (const [capacity, limit, flag, override, reason] of [
  [
    "maxRequestBytes",
    64,
    "--max-request-bytes",
    "4096",
    /request-byte-capacity/u,
  ],
  [
    "maxRequestIdCodePoints",
    2,
    "--max-request-id-code-points",
    "64",
    /request-id-capacity/u,
  ],
]) {
  test(
    "editor policy proof checks effective " +
      capacity +
      " with invocation precedence",
    (t) => {
      const root = temporaryDirectory(t, "edited-policy-admission-");
      const policy = ".json-quality.json";
      const path = join(root, policy);
      const input = JSON.stringify({ capacityLimits: { [capacity]: limit } });
      const format = ["format", "--stdin", "--stdin-filepath", policy];
      const check = ["check", "--", "source.json"];
      const controls = [flag, String(override)];
      writeFileSync(join(root, "source.json"), "{}\n");

      const allowed = run(root, [...format, ...controls], input);
      assert.equal(allowed.status, 0, allowed.stderr);
      assert.deepEqual(JSON.parse(allowed.stdout), JSON.parse(input));
      assert.equal(existsSync(path), false);

      // Saving the same candidate must work with the same explicit override.
      writeFileSync(path, allowed.stdout);
      const reopened = run(root, ["check", ...controls, "--", "source.json"]);
      assert.equal(reopened.status, 0, reopened.stderr);
      const unsupported = run(root, check);
      assert.equal(unsupported.status, 2, unsupported.stderr);
      assert.match(unsupported.stderr, reason);
      unlinkSync(path);

      const refused = run(root, format, input);
      assert.equal(
        refused.status,
        2,
        "unexpected editor output bytes " + Buffer.byteLength(refused.stdout),
      );
      assert.equal(refused.stdout, "");
      assert.match(refused.stderr, reason);
      assert.equal(existsSync(path), false);
    },
  );
}
