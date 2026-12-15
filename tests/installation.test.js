// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
  rmSync,
  renameSync,
  statSync,
  cpSync,
  readdirSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { temporaryDirectory } from "./temporary-directory.js";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import {
  parseJsonQualityRegistrySpecifier,
  verifyJsonQualityInstallation,
} from "../src/installation.js";
import { readPackReport } from "../scripts/pack.js";
import {
  nativePlatforms,
  nativePlatformSpec,
  resolveNativeComponent,
} from "../src/native-packages.js";

const name = "@hadden-industries/json-quality";
const git = "git+https://github.com/Hadden-Industries/json-quality.git#";
const npm = process.env.npm_execpath;
assert.ok(npm, "Run the maintained tests through npm.");
const npmRequire = createRequire(npm);

test("source coordinates admit exact published versions and aliases only", () => {
  assert.deepEqual(parseJsonQualityRegistrySpecifier("1.2.3"), {
    kind: "registry",
    version: "1.2.3",
  });
  assert.deepEqual(
    parseJsonQualityRegistrySpecifier(`npm:${name}@1.2.3-rc.1`),
    {
      kind: "registry",
      version: "1.2.3-rc.1",
    },
  );
  for (const value of [
    "*",
    ">=1.2.3",
    "^1.2.3",
    "latest",
    "file:../json-quality",
    git + "a".repeat(40),
    git + "main",
    git + "abc123",
    git + "a".repeat(40) + "::path:subdirectory",
    "git+https://github.com/example/other.git#" + "a".repeat(40),
    "npm:other@1.2.3",
  ])
    assert.throws(() => parseJsonQualityRegistrySpecifier(value));
});

async function installation(
  t,
  source = "1.2.3",
  { nativeBinary = false } = {},
) {
  const root = temporaryDirectory(t, "json-quality-installation-");
  const producer = join(root, "producer");
  mkdirSync(producer);
  const manifest = {
    name,
    version: "1.2.3",
    type: "module",
    jsonQuality: {
      layout: "embedded-v2",
      cohortVersion: 10,
      platforms: "assets/native-packages.json",
    },
    exports: { "./native-platforms": "./assets/native-packages.json" },
    files: [
      "index.js",
      "src/check.js",
      "assets/native-packages.json",
      "native/prebuilt",
      "schemas",
    ],
  };
  for (const path of [
    "assets/native-packages.json",
    "native/prebuilt",
    "schemas/contract-cohort.json",
    "schemas/configuration.schema.json",
    "schemas/source-contract.schema.json",
  ]) {
    cpSync(new URL("../" + path, import.meta.url), join(producer, path), {
      recursive: true,
    });
  }
  const payload = "export const approved = true;\n";
  const implementation = "export const checked = true;\n";
  const binary = nativeBinary
    ? join(
        process.env.JSON_QUALITY_NATIVE_TEST_ARTIFACTS ??
          fileURLToPath(
            new URL(
              "../native/prebuilt/" +
                process.platform +
                "-" +
                process.arch +
                "/",
              import.meta.url,
            ),
          ),
        "json-quality.node",
      )
    : null;
  if (nativeBinary) {
    manifest.files.push("native-component.node");
    copyFileSync(binary, join(producer, "native-component.node"));
  }
  writeFileSync(join(producer, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(producer, "index.js"), payload);
  mkdirSync(join(producer, "src"));
  writeFileSync(join(producer, "src/check.js"), implementation);
  const packed = readPackReport(
    execFileSync(
      process.env.JSON_QUALITY_PRODUCER_NODE ?? process.execPath,
      [
        process.env.JSON_QUALITY_PRODUCER_NPM ?? npm,
        "pack",
        "--ignore-scripts",
        "--json",
        "--pack-destination",
        root,
      ],
      { cwd: producer, encoding: "utf8", windowsHide: true },
    ),
  );
  const bytes = readFileSync(join(root, packed.filename));
  const cachePath = join(root, "cache");
  await npmRequire("cacache").put(
    join(cachePath, "_cacache"),
    "independent-packed-fixture",
    bytes,
  );
  const integrity = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  const toolingRoot = join(root, "consumer");
  const installedRoot = join(toolingRoot, "node_modules", name);
  cpSync(producer, installedRoot, { recursive: true });
  writeFileSync(
    join(toolingRoot, "package.json"),
    JSON.stringify({ private: true, devDependencies: { [name]: source } }),
  );
  const lock = {
    lockfileVersion: 3,
    packages: {
      "": { devDependencies: { [name]: source } },
      [`node_modules/${name}`]: {
        version: "1.2.3",
        resolved: source.startsWith(git)
          ? source
          : "https://registry.npmjs.org/@hadden-industries/json-quality/-/json-quality-1.2.3.tgz",
        integrity,
      },
    },
  };
  const { spec } = nativePlatformSpec();
  const nativeRoot = join(installedRoot, spec.directory);
  writeFileSync(join(toolingRoot, "package-lock.json"), JSON.stringify(lock));
  // Fixture bookkeeping is not part of the closed public verifier request.
  return Object.defineProperties(
    { toolingRoot, cachePath },
    {
      installedRoot: { value: installedRoot },
      nativeRoot: { value: nativeRoot },
      lock: { value: lock },
    },
  );
}

test("native packed fixture validates cached bytes independently of installed files", async (t) => {
  const context = await installation(t);
  const result = await verifyJsonQualityInstallation(context);
  assert.equal(result.fileCount, 35);
  writeFileSync(
    join(context.installedRoot, "index.js"),
    "export const approved = false;\n",
  );
  await assert.rejects(
    verifyJsonQualityInstallation(context),
    /payload differs/u,
  );
});

test("verification quotas can be removed individually and together without weakening integrity", async (t) => {
  const context = await installation(t);
  await assert.rejects(
    verifyJsonQualityInstallation({
      ...context,
      verificationControls: { maximumArchiveBytes: 1 },
    }),
    /archive byte limit/,
  );
  assert.equal(
    (
      await verifyJsonQualityInstallation({
        ...context,
        verificationControls: { maximumArchiveBytes: null },
      })
    ).fileCount,
    35,
  );
  assert.equal(
    (
      await verifyJsonQualityInstallation({
        ...context,
        installationControls: false,
        verificationControls: false,
      })
    ).fileCount,
    35,
  );
  writeFileSync(join(context.installedRoot, "index.js"), "changed\n");
  await assert.rejects(
    verifyJsonQualityInstallation({
      ...context,
      installationControls: false,
      verificationControls: false,
    }),
    /payload differs/,
  );
});

test("unlimited verification reads metadata past the former fixed allocation", async (t) => {
  const context = await installation(t),
    path = join(context.toolingRoot, "package.json"),
    manifest = JSON.parse(readFileSync(path));
  manifest.padding = "x".repeat(1048577);
  writeFileSync(path, JSON.stringify(manifest));
  await assert.rejects(
    verifyJsonQualityInstallation(context),
    /metadata resource limit/,
  );
  assert.equal(
    (
      await verifyJsonQualityInstallation({
        ...context,
        verificationControls: false,
      })
    ).fileCount,
    35,
  );
});

test("one SRI covers both the selected and inactive component", async (t) => {
  const context = await installation(t);
  const { native } = await verifyJsonQualityInstallation(context);
  const { platform } = nativePlatformSpec();
  assert.equal(native.selectedPlatform, platform);
  assert.deepEqual(Object.keys(native.components).sort(), [
    "linux-x64",
    "win32-x64",
  ]);
  for (const [key, spec] of Object.entries(nativePlatforms)) {
    const component = native.components[key];
    assert.equal(component.directory, spec.directory);
    assert.equal(component.fileCount, 14);
    assert.deepEqual(
      Object.keys(component.artifacts).sort(),
      ["json-quality.node", spec.engine, spec.executable].sort(),
    );
    for (const name of [spec.executable, spec.engine]) {
      const file = join(context.installedRoot, spec.directory, name);
      const bytes = readFileSync(file);
      assert.equal(
        component.artifacts[name].sha256,
        createHash("sha256").update(bytes).digest("hex"),
      );
      writeFileSync(file, "changed native payload");
      await assert.rejects(
        verifyJsonQualityInstallation(context),
        /payload differs/u,
      );
      writeFileSync(file, bytes);
    }
  }
});

test("missing embedded components fail without an acquisition fallback", async (t) => {
  const context = await installation(t);
  rmSync(context.nativeRoot, { recursive: true });
  await assert.rejects(
    verifyJsonQualityInstallation(context),
    /payload differs/u,
  );
});

test("a missing active component cannot resolve from an ancestor", async (t) => {
  const context = await installation(t);
  const ancestor = join(
    context.toolingRoot,
    "..",
    "native",
    "prebuilt",
    nativePlatformSpec().platform,
  );
  mkdirSync(dirname(ancestor), { recursive: true });
  renameSync(context.nativeRoot, ancestor);
  assert.throws(() => resolveNativeComponent(context.installedRoot));
});

test("a nested installation always selects its own component", async (t) => {
  const context = await installation(t);
  const nested = join(
    context.toolingRoot,
    "node_modules",
    "parent",
    "node_modules",
    name,
  );
  mkdirSync(dirname(nested), { recursive: true });
  renameSync(context.installedRoot, nested);
  assert.equal(
    resolveNativeComponent(nested).directory,
    join(nested, nativePlatformSpec().spec.directory),
  );
});

test("the verified archive refuses a lock that silently restores companions", async (t) => {
  const context = await installation(t);
  context.lock.packages["node_modules/" + name].optionalDependencies = {
    [name + "-linux-x64"]: "1.2.3",
  };
  writeFileSync(
    join(context.toolingRoot, "package-lock.json"),
    JSON.stringify(context.lock),
  );
  await assert.rejects(
    verifyJsonQualityInstallation(context),
    /distribution differs/u,
  );
});

test("the verified archive refuses undeclared installations and restored runtime dependencies", async (t) => {
  const context = await installation(t);
  const entry = context.lock.packages["node_modules/" + name];
  const lock = join(context.toolingRoot, "package-lock.json");
  entry.dependencies = { arbitrary: "1.0.0" };
  writeFileSync(lock, JSON.stringify(context.lock));
  await assert.rejects(
    verifyJsonQualityInstallation(context),
    /distribution differs/u,
  );
  delete entry.dependencies;
  writeFileSync(lock, JSON.stringify(context.lock));
  mkdirSync(join(context.installedRoot, "node_modules", "arbitrary"), {
    recursive: true,
  });
  await assert.rejects(
    verifyJsonQualityInstallation(context),
    /Unexpected installed dependency directory/u,
  );
});

test("a real native binary member is streamed under package transport quotas", async (t) => {
  const context = await installation(t, "1.2.3", { nativeBinary: true });
  assert.equal(
    (
      await verifyJsonQualityInstallation({
        ...context,
        installationControls: { maximumPackageFamilyBytes: null },
      })
    ).fileCount,
    36,
  );
  const binary = join(context.installedRoot, "native-component.node");
  const bytes = readFileSync(binary);
  bytes[0] ^= 1;
  writeFileSync(binary, bytes);
  await assert.rejects(
    verifyJsonQualityInstallation({ ...context, installationControls: false }),
    /payload differs/,
  );
});

test("installation verification rejects unknown controls and honors pre-aborted cancellation", async () => {
  await assert.rejects(
    verifyJsonQualityInstallation({
      toolingRoot: "absent",
      npmExecutable: "npm",
    }),
    /Use npmCliPath/,
  );
  await assert.rejects(
    verifyJsonQualityInstallation({
      toolingRoot: "absent",
      capacityLimits: false,
    }),
    /Use installationControls/,
  );
  await assert.rejects(
    verifyJsonQualityInstallation({ toolingRoot: "absent", backend: "other" }),
    /verification options/,
  );
  const controller = new AbortController();
  controller.abort(new Error("deliberate stop"));
  await assert.rejects(
    verifyJsonQualityInstallation({
      toolingRoot: "absent",
      signal: controller.signal,
    }),
    /deliberate stop/,
  );
});

test("family quotas count both embedded trees once", async (t) => {
  const context = await installation(t);
  const bytes = readdirSync(context.installedRoot, {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile())
    .reduce(
      (sum, entry) => sum + statSync(join(entry.parentPath, entry.name)).size,
      0,
    );
  for (const installationControls of [
    { maximumPackageFamilyFiles: 35, maximumPackageFamilyBytes: bytes },
    { maximumPackageFamilyFiles: null, maximumPackageFamilyBytes: bytes },
    true,
    false,
  ])
    assert.equal(
      (
        await verifyJsonQualityInstallation({
          ...context,
          installationControls,
        })
      ).fileCount,
      35,
    );
  for (const installationControls of [
    { maximumPackageFamilyFiles: 34 },
    { maximumPackageFamilyBytes: bytes - 1 },
  ])
    await assert.rejects(
      verifyJsonQualityInstallation({
        ...context,
        installationControls,
        verificationControls: false,
      }),
      /resource limit/,
    );
});

test("a Git source is refused even when a matching packed cache fixture exists", async (t) => {
  const context = await installation(t, git + "a".repeat(40));
  await assert.rejects(
    verifyJsonQualityInstallation(context),
    /exact registry version/u,
  );
});

test("a registry declaration rejects Git and non-registry resolved archives", async (t) => {
  const context = await installation(t);
  const entry = context.lock.packages[`node_modules/${name}`];
  const commit = "a".repeat(40);
  const save = () =>
    writeFileSync(
      join(context.toolingRoot, "package-lock.json"),
      JSON.stringify(context.lock),
    );
  for (const resolved of [
    `git+https://github.com/Hadden-Industries/json-quality.git#${commit}`,
    `git+http://github.com/Hadden-Industries/json-quality.git#${commit}`,
    `git://github.com/Hadden-Industries/json-quality.git#${commit}`,
    `https://github.com/Hadden-Industries/json-quality.git#${commit}`,
    `github:Hadden-Industries/json-quality#${commit}`,
    `git+ssh://other@github.com/Hadden-Industries/json-quality.git#${commit}`,
    `git+ssh://git@github.com/other/json-quality.git#${commit}`,
    `git+ssh://git@github.com/Hadden-Industries/other.git#${commit}`,
    `git+ssh://git@github.example/Hadden-Industries/json-quality.git#${commit}`,
    `git+ssh://git@github.com/Hadden-Industries/json-quality.git#${"b".repeat(40)}`,
    `git+https://github.com/Hadden-Industries/json-quality.git#${commit}::path:subdirectory`,
    "git+https://github.com/Hadden-Industries/json-quality.git#main",
    "git+https://github.com/Hadden-Industries/json-quality.git#semver:^1.0.0",
    "not a source coordinate",
    "file:archives/json-quality.tgz",
    "https://registry.npmjs.org.attacker.test/json-quality.tgz",
  ]) {
    entry.resolved = resolved;
    save();
    await assert.rejects(
      verifyJsonQualityInstallation(context),
      /resolved source/u,
    );
  }
});

test("default verification uses the selected npm CLI's native cache configuration", async (t) => {
  const context = await installation(t);
  const previous = process.env.npm_config_cache;
  process.env.npm_config_cache = context.cachePath;
  try {
    assert.equal(
      (
        await verifyJsonQualityInstallation({
          toolingRoot: context.toolingRoot,
        })
      ).fileCount,
      35,
    );
  } finally {
    if (previous === undefined) delete process.env.npm_config_cache;
    else process.env.npm_config_cache = previous;
  }
});

for (const headerOptions of [
  { path: "package/../outside.js", type: "File" },
  {
    path: "package/index.js",
    type: "SymbolicLink",
    linkpath: "../../outside.js",
  },
]) {
  test(`cache payload rejects unsafe archive member ${headerOptions.path} (${headerOptions.type}) without extraction`, async (t) => {
    const context = await installation(t);
    const header = new (npmRequire("tar").Header)({
      ...headerOptions,
      mode: 0o644,
      size: 0,
    });
    header.encode();
    const bytes = gzipSync(Buffer.concat([header.block, Buffer.alloc(1024)]));
    await npmRequire("cacache").put(
      join(context.cachePath, "_cacache"),
      "unsafe-independent-fixture",
      bytes,
    );
    context.lock.packages[`node_modules/${name}`].integrity =
      `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
    writeFileSync(
      join(context.toolingRoot, "package-lock.json"),
      JSON.stringify(context.lock),
    );
    await assert.rejects(
      verifyJsonQualityInstallation(context),
      /repository-relative|non-file/u,
    );
    assert.equal(
      readFileSync(join(context.installedRoot, "index.js"), "utf8"),
      "export const approved = true;\n",
    );
  });
}

test("payload bounds can be raised or bypassed without waiving file identity", async (t) => {
  const context = await installation(t);
  await assert.rejects(
    verifyJsonQualityInstallation({
      ...context,
      installationControls: { maximumPackageFamilyFiles: 1 },
    }),
    /resource limit/u,
  );
  assert.equal(
    (
      await verifyJsonQualityInstallation({
        ...context,
        installationControls: { maximumPackageFamilyFiles: 40 },
      })
    ).fileCount,
    35,
  );
  assert.equal(
    (
      await verifyJsonQualityInstallation({
        ...context,
        installationControls: false,
      })
    ).fileCount,
    35,
  );
  writeFileSync(join(context.installedRoot, "unexpected.js"), "unexpected\n");
  await assert.rejects(
    verifyJsonQualityInstallation({ ...context, installationControls: false }),
    /payload differs/u,
  );
});

for (const type of ["SolarisACL", "SparseFile", "ExtendedHeader"]) {
  test(`cached payload rejects ignored ${type} members before installed-file comparison`, async (t) => {
    const context = await installation(t);
    const chunks = [];
    const add = (path, memberType, payload) => {
      const header = new (npmRequire("tar").Header)({
        path,
        type: memberType,
        mode: 0o644,
        size: payload.length,
      });
      header.encode();
      chunks.push(
        header.block,
        payload,
        Buffer.alloc((512 - (payload.length % 512)) % 512),
      );
    };
    for (const path of ["package.json", "index.js", "src/check.js"])
      add(
        `package/${path}`,
        "File",
        readFileSync(join(context.installedRoot, path)),
      );
    add("package/../outside", type, Buffer.alloc(9000, 65));
    chunks.push(Buffer.alloc(1024));
    const bytes = gzipSync(Buffer.concat(chunks));
    await npmRequire("cacache").put(
      join(context.cachePath, "_cacache"),
      "ignored-member-independent-fixture",
      bytes,
    );
    context.lock.packages[`node_modules/${name}`].integrity =
      `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
    writeFileSync(
      join(context.toolingRoot, "package-lock.json"),
      JSON.stringify(context.lock),
    );
    await assert.rejects(
      verifyJsonQualityInstallation({
        ...context,
        installationControls: false,
      }),
      /Unsupported or oversized package archive member/u,
    );
    assert.equal(
      readFileSync(join(context.installedRoot, "index.js"), "utf8"),
      "export const approved = true;\n",
    );
  });
}
