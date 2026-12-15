// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {
  readdirSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { native, budgets } from "./qualification-process.js";
import { installedFootprint } from "./package-size.js";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const identity = ({ name, version, integrity }) => ({
  name,
  version,
  integrity,
});

/** Check frozen archive members before any installed package code may run. */
export function verifyMinimalInstalledFiles(root, packages) {
  for (const expected of packages) {
    assert.ok(Array.isArray(expected.files) && expected.files.length > 0);
    for (const member of expected.files) {
      assert.match(member.sha256, /^[a-f0-9]{64}$/u);
      assert.equal(
        digest(
          readFileSync(join(root, "node_modules", expected.name, member.path)),
        ),
        member.sha256,
        `Minimal installed payload differs: ${expected.name}/${member.path}`,
      );
    }
  }
}

/** Generate one fresh lock, then replay it offline without optional dependencies. */
export function installMinimalConsumer({
  root,
  npmCliPath,
  env,
  packageName,
  specifier,
  corePackage,
  nativeComponent,
}) {
  assert.equal(corePackage.name, packageName);
  assert.match(corePackage.sha256, /^[a-f0-9]{64}$/u);
  assert.equal(typeof corePackage.version, "string");
  assert.match(corePackage.integrity, /^sha512-[A-Za-z0-9+/]+={0,2}$/u);
  assert.ok(Array.isArray(corePackage.files) && corePackage.files.length > 0);
  mkdirSync(root, { recursive: true });
  execFileSync("git", ["init", "-q", root], { windowsHide: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify(
      {
        name: "json-quality-minimal-consumer",
        version: "0.0.0",
        private: true,
        devDependencies: { [packageName]: specifier },
      },
      null,
      2,
    ) + "\n",
  );
  native(
    process.execPath,
    [
      npmCliPath,
      "install",
      "--package-lock-only",
      "--engine-strict",
      "--ignore-scripts",
      "--omit=optional",
      "--no-audit",
      "--no-fund",
      "--registry=https://registry.npmjs.org/",
    ],
    {
      cwd: root,
      env,
      timeout: budgets.install,
      phase: "minimal-cli-native-lock",
    },
  );
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json")));
  assert.deepEqual(lock.packages[""].devDependencies, {
    [packageName]: specifier,
  });
  assert.equal(lock.packages[""].dependencies, undefined);
  assert.equal(lock.packages[""].overrides, undefined);
  assert.deepEqual(
    Object.keys(lock.packages).sort(),
    ["", "node_modules/" + packageName],
    "Minimal install must resolve only JSON Quality",
  );
  const entry = lock.packages[`node_modules/${packageName}`];
  assert.ok(entry, `Minimal lock is missing ${packageName}`);
  const observed = {
    name: packageName,
    version: entry.version,
    integrity: entry.integrity,
  };
  assert.deepEqual(
    observed,
    identity(corePackage),
    `Minimal lock differs from frozen package: ${packageName}`,
  );
  native(
    process.execPath,
    [
      npmCliPath,
      "ci",
      "--offline",
      "--engine-strict",
      "--ignore-scripts",
      "--omit=optional",
      "--no-audit",
      "--no-fund",
    ],
    {
      cwd: root,
      env,
      timeout: budgets.install,
      phase: "minimal-cli-offline-install",
    },
  );
  const modules = join(root, "node_modules");
  const parts = packageName.split("/");
  assert.deepEqual(
    readdirSync(modules).filter(
      (name) => name !== ".bin" && name !== ".package-lock.json",
    ),
    [parts[0]],
  );
  if (parts.length === 2)
    assert.deepEqual(readdirSync(join(modules, parts[0])), [parts[1]]);
  assert.equal(existsSync(join(modules, packageName, "node_modules")), false);
  verifyMinimalInstalledFiles(root, [corePackage]);
  assert.equal(
    digest(
      readFileSync(
        join(
          root,
          "node_modules",
          packageName,
          nativeComponent.directory,
          "component.json",
        ),
      ),
    ),
    nativeComponent.manifestSha256,
  );
  return {
    routing: specifier.startsWith("file:")
      ? "npm-generated-single-archive-lock"
      : "anonymous-registry",
    packageName,
    specifier,
    corePackage: { ...observed, sha256: corePackage.sha256 },
    nativeComponent,
    installedFootprint: installedFootprint(join(root, "node_modules")),
  };
}
