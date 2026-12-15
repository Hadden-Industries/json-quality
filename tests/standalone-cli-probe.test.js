// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { qualifyStandaloneCli } from "../scripts/standalone-cli-probe.js";
import { installedNativeComponent } from "../src/installed-component.js";
import { policyProvenance } from "../src/policy-provenance.js";
import { temporaryDirectory } from "./temporary-directory.js";

test("the standalone installer probe refuses a sibling stage left by a successful child", async (t) => {
  const packageRoot = fileURLToPath(new URL("../", import.meta.url));
  const { directory, manifest } = await installedNativeComponent();
  const policy = policyProvenance(
    { kind: "repository-absence", path: ".json-quality.json" },
    null,
  );
  const fileDigest = (file) =>
    createHash("sha256").update(readFileSync(file)).digest("hex");
  const spawn = childProcess.spawnSync;
  const nextRoute = new Error("Advanced to the next standalone route");
  for (const leak of [false, true]) {
    const root = temporaryDirectory(t, "json-installed-sibling-stage-");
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
        () =>
          qualifyStandaloneCli({
            root,
            packageRoot,
            directory: root,
            npmCliPath: process.env.npm_execpath ?? process.execPath,
            env: process.env,
            timeout: 10000,
            versions: manifest.cohort,
            identity: {
              layout: "root",
              sourceCommit: "a".repeat(40),
              archiveSha256: "b".repeat(64),
              installSource: "producer-archive",
              generatedLockSha256: "d".repeat(64),
              node: process.versions.node,
              npm: "11.21.2",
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
          }),
        leak ? /Unexpected standalone data-root inventory/u : nextRoute,
      );
      assert.equal(runs, leak ? 1 : 2);
    } finally {
      mock.mock.restore();
      syncBuiltinESMExports();
    }
  }
});
