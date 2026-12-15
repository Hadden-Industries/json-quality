// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { qualifyStandaloneCli } from "../scripts/standalone-cli-probe.js";
import { budgets } from "../scripts/qualification-budgets.js";
import {
  standaloneRoutes,
  validateStandaloneCli,
} from "../scripts/standalone-cli-contract.js";
import { installedRunId } from "../scripts/installed-git-identity.js";
import { isolatedNpmEnvironment } from "../scripts/release-inventory.js";
import { installedNativeComponent } from "../src/installed-component.js";
import { policyProvenance } from "../src/policy-provenance.js";
import { temporaryDirectory } from "./temporary-directory.js";

async function fixture(t) {
  const packageRoot = fileURLToPath(new URL("../", import.meta.url));
  const { directory, manifest } = await installedNativeComponent();
  const policy = policyProvenance(
    { kind: "repository-absence", path: ".json-quality.json" },
    null,
  );
  const fileDigest = (file) =>
    createHash("sha256").update(readFileSync(file)).digest("hex");
  const scope = temporaryDirectory(t, "json-installed-standalone-");
  const root = join(scope, "installation");
  mkdirSync(root);
  const npmCliPath = process.env.npm_execpath ?? process.execPath;
  const npm = process.env.npm_execpath
    ? JSON.parse(
        readFileSync(
          join(dirname(realpathSync(npmCliPath)), "..", "package.json"),
        ),
      ).version
    : "11.21.2";
  return {
    root,
    packageRoot,
    directory: scope,
    npmCliPath,
    env: {
      ...isolatedNpmEnvironment(scope),
      NPM_CONFIG_OFFLINE: "true",
      // The producer npm also prints its own npx command at notice level.
      // Keep warnings, errors and both unmodified product channels visible.
      NPM_CONFIG_LOGLEVEL: "warn",
    },
    // Exercise the same offline npm command and watchdog as qualify-package.
    // This fixture checks the observed route and file effects.
    timeout: budgets.read,
    versions: manifest.cohort,
    identity: {
      layout: "root",
      sourceCommit: "a".repeat(40),
      archiveSha256: "b".repeat(64),
      installSource: "producer-archive",
      generatedLockSha256: "d".repeat(64),
      node: process.versions.node,
      npm,
      platform: process.platform,
      coreSourceInputsSha256: manifest.sourceInputsSha256,
      defaultPolicySha256: policy.defaultPolicySha256,
      policyInputsSha256: policy.policyInputsSha256,
      nativeComponent: {
        platform: manifest.platform,
        directory: "native/prebuilt/" + manifest.platform,
        manifestSha256: fileDigest(join(directory, "component.json")),
      },
      entrySha256: fileDigest(join(packageRoot, "src", "cli.js")),
    },
  };
}

function prepareNpmBin({ root, packageRoot }) {
  assert.ok(
    process.env.npm_execpath,
    "Standalone npm fixture needs the existing npm CLI",
  );
  const bin = join(root, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    '{"name":"standalone-fixture","private":true}\n',
  );
  const entry = join(packageRoot, "src", "cli.js");
  if (process.platform === "win32") {
    writeFileSync(
      join(bin, "json-quality"),
      `#!/bin/sh\nexec node "${entry}" "$@"\n`,
    );
    writeFileSync(
      join(bin, "json-quality.cmd"),
      `@echo off\r\nnode "${entry}" %*\r\n`,
    );
  } else {
    // The checkout entry is a Node input file, not an executable npm bin.
    const quotedEntry = "'" + entry.replaceAll("'", "'\\''") + "'";
    writeFileSync(
      join(bin, "json-quality"),
      `#!/bin/sh\nexec node ${quotedEntry} "$@"\n`,
      { flag: "wx", mode: 0o755 },
    );
  }
}

test("the standalone installer probe refuses a sibling stage left by a successful child", async (t) => {
  const spawn = childProcess.spawnSync;
  const nextRoute = new Error("Advanced to the next standalone route");
  for (const leak of [false, true]) {
    const options = await fixture(t);
    let runs = 0;
    const mock = t.mock.method(
      childProcess,
      "spawnSync",
      function (executable, args, settings) {
        if (++runs > 1) throw nextRoute;
        const result = Reflect.apply(spawn, this, [executable, args, settings]);
        assert.ifError(result.error);
        assert.equal(result.status, 0, result.stderr + result.stdout);
        if (leak)
          writeFileSync(
            join(settings.cwd, ".authored.json.json-quality-leaked.tmp"),
            "",
            { flag: "wx" },
          );
        return result;
      },
    );
    syncBuiltinESMExports();
    try {
      assert.throws(
        () => qualifyStandaloneCli(options),
        leak ? /Unexpected standalone data-root inventory/u : nextRoute,
      );
      assert.equal(runs, leak ? 1 : 2);
    } finally {
      mock.mock.restore();
      syncBuiltinESMExports();
    }
  }
});

test("the standalone probe rejects a delivered BOM-only record after a valid terminal", async (t) => {
  const options = await fixture(t);
  const spawn = childProcess.spawnSync;
  let runs = 0;
  const mock = t.mock.method(
    childProcess,
    "spawnSync",
    function (executable, args, settings) {
      if (++runs > 1) throw Error("Advanced past a malformed record");
      const result = Reflect.apply(spawn, this, [executable, args, settings]);
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr + result.stdout);
      return { ...result, stdout: result.stdout + "\uFEFF\n" };
    },
  );
  syncBuiltinESMExports();
  try {
    assert.throws(() => qualifyStandaloneCli(options), SyntaxError);
    assert.equal(runs, 1);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

test("actual standalone argv and receipts bind to their installation layout", async (t) => {
  const options = await fixture(t);
  prepareNpmBin(options);
  const proof = qualifyStandaloneCli(options);
  const substituted = { ...options.identity, layout: "isolated" };
  assert.throws(() =>
    validateStandaloneCli(
      { ...proof, layout: "isolated" },
      substituted,
      options.versions,
    ),
  );
  for (const [index, route] of standaloneRoutes.entries()) {
    const observation = proof.observations[index];
    const requestId =
      "packed-standalone-" +
      installedRunId(options.identity, "standalone-" + route.name);
    const separator = observation.argv.indexOf("--");
    assert.deepEqual(observation.argv.slice(separator - 2, separator), [
      "--request-id",
      requestId,
    ]);
    assert.equal(observation.requestId, requestId);
  }
});

test("the standalone probe checks the actual npm working directory after its child succeeds", async (t) => {
  const options = await fixture(t);
  prepareNpmBin(options);
  const spawn = childProcess.spawnSync;
  let forwarded = false;
  const mock = t.mock.method(
    childProcess,
    "spawnSync",
    function (executable, args, settings) {
      const result = Reflect.apply(spawn, this, [executable, args, settings]);
      if (args[1] === "exec") {
        forwarded = true;
        assert.ifError(result.error);
        assert.equal(result.status, 0, result.stderr + result.stdout);
        assert.equal(settings.cwd, options.root);
        writeFileSync(
          join(settings.cwd, ".authored.json.json-quality-leaked.tmp"),
          "",
          { flag: "wx" },
        );
      }
      return result;
    },
  );
  syncBuiltinESMExports();
  try {
    assert.throws(
      () => qualifyStandaloneCli(options),
      /Unexpected standalone npm working-directory inventory/u,
    );
    assert.equal(forwarded, true);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});
