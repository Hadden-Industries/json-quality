// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { packCandidate } from "./pack.js";
import {
  assertNativeNpmRuntime,
  qualificationEslintVersion,
  qualificationEslintOverrides,
} from "./consumer-toolchain.js";
import { native, budgets } from "./qualification-process.js";
import {
  installedFailureCodes,
  runPublicConsumer,
} from "./qualify-installed.js";
import { qualifyPublicApi } from "./qualify-api.js";
import { qualifyStandaloneCli } from "./standalone-cli-probe.js";
import { installedRunId } from "./installed-git-identity.js";
import {
  archivePolicyControls,
  readFrozenInstalledPolicy,
  frozenDefaultPolicyDigest,
} from "./consumer-layouts.js";
import { installMinimalConsumer } from "./consumer-minimal.js";
import {
  checkMinimalCliCommands,
  qualifyInstalledGit,
  qualifyMinimalCli,
  verifyInstalledDowngradeRefusals,
} from "./consumer-cli-probe.js";
import { nodeSupport } from "./node-matrix.js";
import {
  verifyArchive,
  archiveInventory,
  sha256,
  assertNativeExecutableModes,
} from "./release-contract.js";
import {
  recipientEvidence,
  isolatedNpmEnvironment,
  installedInventory,
} from "./release-inventory.js";
import {
  resolveNativeComponent,
  nativePlatforms,
} from "../src/native-packages.js";
import { verifyPackageSize } from "./package-size.js";
import { legacyNativePackages } from "./release-identity.js";
import { nativeInventory } from "./release-distribution.js";

const { values } = parseArgs({
  options: {
    archive: { type: "string" },
    provenance: { type: "string" },
    npm: { type: "string" },
    "expected-node": { type: "string" },
    "expected-npm": { type: "string" },
    "layout-failure-codes": { type: "boolean", default: false },
    "probe-deadline": { type: "string" },
    output: { type: "string" },
    registry: { type: "boolean", default: false },
    layout: { type: "string", default: "root" },
    evidence: { type: "string" },
    signatures: { type: "boolean", default: false },
    publication: { type: "string" },
  },
});
if (
  values["expected-node"] &&
  values["expected-node"] !== process.versions.node
)
  throw new Error(
    "Consumer Node differs from the resolved qualification lane.",
  );
if (Boolean(values.archive) !== Boolean(values.provenance))
  throw new Error("Archive and provenance must be supplied together.");
checkMinimalCliCommands();
const npm = values.npm ?? process.env.npm_execpath;
if (!npm) throw new Error("Run qualification through npm.");
const toolchain = assertNativeNpmRuntime(npm);
// The Windows loader reports long paths even when TEMP uses an 8.3 alias.
// Establish one physical parent for installation, observation and cleanup.
const temporary = realpathSync.native(tmpdir());
const directory = mkdtempSync(join(temporary, "json-quality-transport-"));
// Keep ordinary direct and registry failures unchanged. The installed-layout
// launcher requests a bounded subphase instead of publishing private streams.
let failureCode = installedFailureCodes["archive-source"];
try {
  const { archive, provenance } = values.archive
    ? {
        archive: values.archive,
        provenance: JSON.parse(readFileSync(values.provenance, "utf8")),
      }
    : packCandidate(join(directory, "archives"));
  const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
    windowsHide: true,
  }).trim();
  if (provenance.sourceCommit !== sourceCommit && !values.registry)
    throw new Error("Transported archive belongs to another source commit.");
  failureCode = installedFailureCodes["npm-version"];
  const npmVersion = execFileSync(process.execPath, [npm, "--version"], {
    cwd: directory,
    encoding: "utf8",
    windowsHide: true,
  }).trim();
  if (values["expected-npm"] && values["expected-npm"] !== npmVersion)
    throw new Error(
      "Consumer npm differs from the frozen qualification policy.",
    );
  failureCode = installedFailureCodes["archive-verification"];
  if (!["root", "isolated"].includes(values.layout))
    throw new Error("Unknown recipient layout");
  const consumer =
    values.layout === "isolated"
      ? join(directory, "consumer", "tooling", "json")
      : join(directory, "consumer");
  const fixture = join(directory, "fixture");
  const bytes = readFileSync(archive);
  verifyArchive(bytes, {
    size: bytes.length,
    sha256: provenance.sha256,
    integrity: provenance.integrity,
  });
  const inventory = await archiveInventory(archive, npm);
  assertNativeExecutableModes([
    {
      path: nativePlatforms["linux-x64"].executable,
      mode: inventory.embeddedExecutableMode,
    },
  ]);
  const coreFiles = inventory.files;
  const policyControls = archivePolicyControls(inventory);
  const versions = readFrozenInstalledPolicy(coreFiles, policyControls);
  const sizes = verifyPackageSize(bytes.length, coreFiles);
  if (
    provenance.schemaVersion !== 2 ||
    provenance.sizes?.compressedBytes !== sizes.compressedBytes ||
    provenance.sizes?.unpackedBytes !== sizes.unpackedBytes ||
    provenance.components?.length !== Object.keys(nativePlatforms).length
  )
    throw new Error("Missing unified package evidence");
  for (const [platform, spec] of Object.entries(nativePlatforms)) {
    const component = nativeInventory(inventory, platform);
    const record = provenance.components.find(
      (entry) => entry.platform === platform,
    );
    if (
      !record ||
      record.directory !== spec.directory ||
      record.manifestSha256 !==
        component.files.find((file) => file.path === "component.json")?.sha256
    )
      throw new Error("Transported component differs from producer evidence");
  }
  failureCode = installedFailureCodes["recipient-install"];
  mkdirSync(consumer, { recursive: true });
  mkdirSync(fixture);
  writeFileSync(
    join(consumer, "package.json"),
    JSON.stringify(
      {
        name: "json-quality-release-consumer",
        version: "0.0.0",
        private: true,
        type: "module",
        devDependencies: { eslint: qualificationEslintVersion() },
        dependencies: {
          [provenance.name]: values.registry
            ? provenance.version
            : `file:${archive}`,
        },
        overrides: qualificationEslintOverrides(),
      },
      null,
      2,
    ) + "\n",
  );
  native(
    process.execPath,
    [
      npm,
      "install",
      "--timing",
      "--engine-strict",
      "--ignore-scripts",
      "--omit=optional",
      "--no-audit",
      "--no-fund",
      "--registry=https://registry.npmjs.org/",
    ],
    {
      cwd: consumer,
      windowsHide: true,
      timeout: budgets.install,
      env: isolatedNpmEnvironment(directory),
      phase: `${values.layout}-recipient-install`,
    },
  );
  failureCode = installedFailureCodes["installed-payload"];
  const coreRoot = join(
    consumer,
    "node_modules",
    ...provenance.name.split("/"),
  );
  const selected = resolveNativeComponent(coreRoot);
  const legacy = new Set(
    Object.values(legacyNativePackages).map((spec) => spec.package),
  );
  if (
    (await installedInventory(consumer, npm)).some((entry) =>
      legacy.has(entry.name),
    )
  )
    throw new Error("Unexpected companion package in the installed graph");
  for (const member of coreFiles) {
    if (sha256(readFileSync(join(coreRoot, member.path))) !== member.sha256)
      throw new Error(`Installed payload differs: ${member.path}`);
  }
  const nativeComponent = provenance.components.find(
    (value) => value.platform === selected.platform,
  );
  // The actual installed binary must complete protocol 5 without an npm shim.
  const python =
    process.env.JSON_QUALITY_PYTHON ??
    (process.platform === "win32" ? "python" : "python3");
  const direct = JSON.parse(
    native(
      python,
      [
        fileURLToPath(
          new URL("../tests/native/stdio_probe.py", import.meta.url),
        ),
        join(selected.directory, selected.spec.executable),
        join(selected.directory, "component.json"),
        directory,
        String(process.pid),
        "ordinary",
      ],
      { phase: "installed-standalone", cwd: consumer, timeout: budgets.read },
    ),
  );
  const manifest = JSON.parse(
    readFileSync(join(selected.directory, "component.json")),
  );
  if (
    direct.ordinary?.contractSatisfied !== true ||
    direct.ordinary.returncode !== 0 ||
    direct.executableSha256 !==
      manifest.artifacts[selected.spec.executable].sha256 ||
    direct.engineSha256 !== manifest.artifacts[selected.spec.engine].sha256 ||
    direct.sourceInputsSha256 !== manifest.sourceInputsSha256
  )
    throw new Error("Installed standalone verification failed");
  if (process.platform === "linux") {
    const { accessSync, constants } = await import("node:fs");
    accessSync(
      join(selected.directory, selected.spec.executable),
      constants.X_OK,
    );
  }
  failureCode = installedFailureCodes["public-api"];
  if (process.versions.node === nodeSupport.reference)
    await qualifyPublicApi({
      directory,
      archive,
      npm,
      installedRoot: coreRoot,
      files: coreFiles,
    });
  execFileSync("git", ["init", "-q", fixture], { windowsHide: true });
  const fixturePolicy = Buffer.from(
    JSON.stringify(
      {
        schemaVersion: 4,
        defaults: {
          formatContract: "prettier-json",
          allowSourceRewrites: true,
          normalization: "NFC",
        },
        exceptions: [
          {
            paths: [".git/**"],
            excludeUntrackedSources: true,
            owner: "Git",
            reason: "External Git metadata; tracked JSON remains checked.",
          },
        ],
      },
      null,
      2,
    ) + "\n",
  );
  writeFileSync(join(fixture, ".json-quality.json"), fixturePolicy);
  writeFileSync(join(fixture, "source.json"), "{}\n");
  // One maintained public corpus is copied into the isolated installation.
  const corpus = readFileSync(new URL("./consumer-probe.mjs", import.meta.url));
  const probe = join(consumer, "consumer-probe.mjs");
  writeFileSync(probe, corpus);
  copyFileSync(
    new URL("./rewrite-diagnostic.mjs", import.meta.url),
    join(consumer, "rewrite-diagnostic.mjs"),
  );
  // The trusted wrapper must actually refuse a smaller scope. A child exit
  // alone cannot establish which two requests reached the refusal boundary.
  const qualificationEntrySha256 = coreFiles.find(
    ({ path }) => path === "src/qualification-cli.js",
  )?.sha256;
  const gitContext = {
    layout: values.layout,
    sourceCommit: provenance.sourceCommit,
    archiveSha256: provenance.sha256,
    installSource: values.registry ? "registry" : "producer-archive",
    node: process.versions.node,
    npm: npmVersion,
    platform: process.platform,
  };
  const checkPublicConsumer = (phase, probePhase, refusalsPhase) => {
    failureCode = installedFailureCodes[probePhase];
    const suffix = "-" + installedRunId(gitContext, phase);
    const output = runPublicConsumer(
      probe,
      fixture,
      values["layout-failure-codes"]
        ? Number(values["probe-deadline"] ?? Date.now() + budgets.suite)
        : undefined,
      suffix,
    );
    failureCode = installedFailureCodes[refusalsPhase];
    const downgrades = verifyInstalledDowngradeRefusals(output, suffix);
    failureCode = installedFailureCodes[probePhase];
    try {
      const observations = qualifyInstalledGit({
        root: fixture,
        phase,
        context: gitContext,
        packageRoot: coreRoot,
        policyBytes: fixturePolicy,
        versions,
        coreSourceInputsSha256: direct.sourceInputsSha256,
        defaultPolicySha256: frozenDefaultPolicyDigest(coreFiles),
        entrySha256: qualificationEntrySha256,
      });
      return { phase, downgrades, observations };
    } catch (error) {
      if (values["layout-failure-codes"])
        process.stdout.write("immutable-git process-error");
      throw error;
    }
  };
  const initialGit = checkPublicConsumer(
    "initial",
    "public-consumer",
    "public-refusals",
  );
  failureCode = installedFailureCodes["installed-payload"];
  const lock = JSON.parse(readFileSync(join(consumer, "package-lock.json")));
  if (
    lock.packages["node_modules/@hadden-industries/json-quality"].integrity !==
    provenance.integrity
  )
    throw new Error("Installed archive integrity differs.");
  failureCode = installedFailureCodes["minimal-install"];
  const minimalRoot =
    values.layout === "isolated"
      ? join(directory, "minimal-consumer", "tooling", "json")
      : join(directory, "minimal-consumer");
  const minimalInstallation = installMinimalConsumer({
    root: minimalRoot,
    npmCliPath: npm,
    env: isolatedNpmEnvironment(directory),
    packageName: provenance.name,
    specifier: values.registry ? provenance.version : `file:${archive}`,
    corePackage: {
      name: provenance.name,
      version: provenance.version,
      integrity: provenance.integrity,
      sha256: provenance.sha256,
      files: coreFiles,
    },
    nativeComponent,
  });
  failureCode = installedFailureCodes["installed-cli"];
  const minimalCli = qualifyMinimalCli({
    root: minimalRoot,
    npmCliPath: npm,
    env: isolatedNpmEnvironment(directory),
    timeout: budgets.read,
    packageVersion: provenance.version,
    versions,
    coreSourceInputsSha256: direct.sourceInputsSha256,
    nativeVersions: manifest.components,
  });
  assert.equal(
    minimalCli.policyInputsSha256,
    versions.policyInputsSha256,
    "Installed CLI policy inputs differ from frozen absence policy",
  );
  failureCode = installedFailureCodes["standalone-cli"];
  const standaloneCli = qualifyStandaloneCli({
    root: minimalRoot,
    packageRoot: join(
      minimalRoot,
      "node_modules",
      ...provenance.name.split("/"),
    ),
    directory,
    npmCliPath: npm,
    env: isolatedNpmEnvironment(directory),
    timeout: budgets.read,
    versions,
    identity: {
      layout: values.layout,
      sourceCommit: provenance.sourceCommit,
      archiveSha256: provenance.sha256,
      installSource: values.registry ? "registry" : "producer-archive",
      generatedLockSha256: minimalCli.generatedLockSha256,
      coreSourceInputsSha256: direct.sourceInputsSha256,
      node: process.versions.node,
      npm: npmVersion,
      platform: process.platform,
      defaultPolicySha256: frozenDefaultPolicyDigest(coreFiles),
      policyInputsSha256: minimalCli.policyInputsSha256,
      nativeComponent,
      entrySha256: coreFiles.find(({ path }) => path === "src/cli.js")?.sha256,
    },
  });
  // Replay the native lock offline before a second real public-export probe.
  failureCode = installedFailureCodes["offline-reinstall"];
  native(
    process.execPath,
    [
      npm,
      "ci",
      "--timing",
      "--offline",
      "--engine-strict",
      "--ignore-scripts",
      "--omit=optional",
      "--no-audit",
      "--no-fund",
    ],
    {
      cwd: consumer,
      windowsHide: true,
      timeout: budgets.install,
      env: isolatedNpmEnvironment(directory),
      phase: `${values.layout}-offline-reinstall`,
    },
  );
  const offlineGit = checkPublicConsumer(
    "offline",
    "offline-public-consumer",
    "offline-public-refusals",
  );
  if (values.evidence) {
    failureCode = installedFailureCodes["recipient-evidence"];
    await recipientEvidence({
      directory: consumer,
      npm,
      output: values.evidence,
      layout: values.layout,
      signatures: values.signatures,
      isolationRoot: directory,
      publication: values.publication
        ? JSON.parse(readFileSync(values.publication))
        : undefined,
      expectedArchive: [
        {
          path: archive,
          name: provenance.name,
          version: provenance.version,
          integrity: provenance.integrity,
        },
      ],
    });
  }
  failureCode = installedFailureCodes["report-output"];
  const report = {
    status: "passed",
    sourceCommit: provenance.sourceCommit,
    controllerCommit: sourceCommit,
    archiveSha256: provenance.sha256,
    node: process.versions.node,
    executable: process.execPath,
    platform: process.platform,
    architecture: process.arch,
    npm: npmVersion,
    nativeToolchain: toolchain,
    packageVersion: provenance.version,
    installSource: values.registry ? "registry" : "producer-archive",
    nativeComponent,
    qualification: values.registry ? "public registry" : "transported archive",
    layout: values.layout,
    publicExports: 8,
    sizes,
    cliPhysicalFiles: 2,
    minimalCli: { ...minimalCli, ...minimalInstallation },
    standaloneCli,
    policyControls,
  };
  report.immutableGit = {
    schemaVersion: 1,
    ...gitContext,
    nativeComponent,
    cohortVersion: versions.cohortVersion,
    eventSchemaVersion: versions.eventSchemaVersion,
    coreSourceInputsSha256: direct.sourceInputsSha256,
    entrySha256: qualificationEntrySha256,
    runs: [initialGit, offlineGit],
  };
  if (values.output)
    writeFileSync(values.output, JSON.stringify(report, null, 2) + "\n", {
      flag: "wx",
    });
  if (!values["layout-failure-codes"])
    process.stdout.write(JSON.stringify(report) + "\n");
  failureCode = installedFailureCodes.cleanup;
  const resolved = realpathSync.native(directory);
  if (resolved !== directory || dirname(resolved) !== temporary)
    throw new Error("Unsafe qualification cleanup path.");
  rmSync(resolved, { recursive: true });
} catch (error) {
  if (values["layout-failure-codes"]) process.exitCode = failureCode ?? 1;
  else {
    process.stderr.write(
      `Qualification failed; retained disposable inputs at ${directory}\n`,
    );
    throw error;
  }
}
