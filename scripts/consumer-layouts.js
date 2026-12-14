// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import contractCohort from "../schemas/contract-cohort.json" with { type: "json" };
import { encodeNativeControl } from "../src/native-control.js";
import { policyInputInventoryPath } from "../src/policy-inputs.js";
import {
  historical102Cases,
  historical102Commands,
} from "./historical-cli-1-0-2.js";
import { validateStandaloneCli } from "./standalone-cli-contract.js";
import { packageName } from "./release-identity.js";
import { sha256 } from "./release-records.js";
import {
  MINIMAL_CLI_CASES,
  MINIMAL_CLI_COMMANDS,
} from "./consumer-cli-probe.js";

export const requiredLayouts = Object.freeze(["root", "isolated"]);
const fields = [
  "sourceCommit",
  "controllerCommit",
  "node",
  "npm",
  "platform",
  "architecture",
  "archiveSha256",
  "packageVersion",
  "nativeComponent",
  "publicExports",
  "cliPhysicalFiles",
  "qualification",
  "installSource",
  "minimalCli",
  "standaloneCli",
];

/** Two completed installs of exactly the same transported package/runtime tuple. */
export function compactConsumers(reports, identity) {
  assert.equal(reports.length, requiredLayouts.length);
  const consumers = Object.fromEntries(
    requiredLayouts.map((layout) => {
      const matches = reports.filter((report) => report.layout === layout);
      assert.equal(matches.length, 1, `Missing or duplicate ${layout} result`);
      const report = matches[0];
      assert.equal(report.status, "passed");
      return [
        layout,
        Object.fromEntries(fields.map((key) => [key, report[key]])),
      ];
    }),
  );
  validateConsumers(consumers, identity);
  return consumers;
}

export function validateConsumers(
  consumers,
  { source, node, npm, os, defaultPolicySha256, policyInputsSha256 },
) {
  assert.deepEqual(
    Object.keys(consumers).sort(),
    [...requiredLayouts].sort(),
    "Incomplete installed layouts",
  );
  const shared = ({
    minimalCli: _minimalCli,
    standaloneCli: _standaloneCli,
    ...value
  }) => value;
  assert.deepEqual(
    shared(consumers.root),
    shared(consumers.isolated),
    "Installed layout identities disagree",
  );
  const value = consumers.root;
  assert.equal(value.sourceCommit, source);
  assert.equal(value.controllerCommit, source);
  assert.equal(value.node, node);
  assert.equal(value.npm, npm);
  assert.equal(value.platform, os.startsWith("windows") ? "win32" : "linux");
  assert.equal(value.architecture, "x64");
  assert.match(value.archiveSha256, /^[a-f0-9]{64}$/u);
  assert.equal(value.publicExports, 8);
  assert.equal(value.cliPhysicalFiles, 2);
  assert.equal(value.qualification, "transported archive");
  assert.equal(value.installSource, "producer-archive");
  assert.equal(value.nativeComponent.platform, value.platform + "-x64");
  assert.equal(
    value.nativeComponent.directory,
    "native/prebuilt/" + value.nativeComponent.platform,
  );
  assert.match(value.nativeComponent.manifestSha256, /^[a-f0-9]{64}$/u);
  assert.match(policyInputsSha256, /^[a-f0-9]{64}$/u);
  for (const [layout, consumer] of Object.entries(consumers)) {
    validateStandaloneCli(consumer.standaloneCli, {
      ...consumer,
      layout,
      defaultPolicySha256,
      policyInputsSha256: consumer.minimalCli?.policyInputsSha256,
      frozenPolicyInputsSha256: policyInputsSha256,
      generatedLockSha256: consumer.minimalCli?.generatedLockSha256,
    });
    validateMinimalCli(
      consumer.minimalCli,
      value.packageVersion,
      consumer.installSource,
      defaultPolicySha256,
      {
        name: packageName,
        version: value.packageVersion,
        sha256: value.archiveSha256,
      },
      value.nativeComponent,
    );
  }
  assert.deepEqual(
    consumers.root.standaloneCli.entry,
    consumers.isolated.standaloneCli.entry,
    "Standalone CLI entry differs across layouts",
  );
  assert.equal(
    consumers.root.standaloneCli.coreSourceInputsSha256,
    consumers.isolated.standaloneCli.coreSourceInputsSha256,
  );
  const sharedMinimal = ({
    generatedLockSha256: _generatedLockSha256,
    installedFootprint: _installedFootprint,
    ...value
  }) => value;
  assert.deepEqual(
    sharedMinimal(consumers.root.minimalCli),
    sharedMinimal(consumers.isolated.minimalCli),
  );
}

export function validateMinimalCli(
  value,
  packageVersion,
  installSource,
  expectedDefaultPolicySha256,
  expectedCorePackage,
  expectedNativePackage,
) {
  assert.equal(value.status, "passed");
  assert.equal(value.packageVersion, packageVersion);
  assert.equal(
    value.cohortVersion,
    expectedNativePackage?.platform ? contractCohort.cohortVersion : 6,
  );
  assert.equal(value.policy, "package-defaults");
  assert.equal(value.command, "npm exec -- json-quality");
  assert.equal(value.packageName, packageName);
  const embedded = expectedNativePackage?.platform !== undefined;
  if (embedded) {
    assert.equal(value.nativePackage, undefined);
    assert.deepEqual(value.nativeComponent, expectedNativePackage);
  } else assert.deepEqual(value.nativePackage, expectedNativePackage);
  assert.match(value.corePackage.integrity, /^sha512-[A-Za-z0-9+/]+={0,2}$/u);
  assert.deepEqual(
    value.corePackage,
    {
      ...expectedCorePackage,
      integrity: expectedCorePackage.integrity ?? value.corePackage.integrity,
    },
    "Minimal CLI core differs from its frozen input",
  );
  assert.deepEqual(
    value.cases,
    embedded ? MINIMAL_CLI_CASES : historical102Cases,
  );
  assert.deepEqual(
    value.commands,
    embedded ? MINIMAL_CLI_COMMANDS : historical102Commands,
  );
  assert.match(value.generatedLockSha256, /^[a-f0-9]{64}$/u);
  assert.match(value.defaultPolicySha256, /^[a-f0-9]{64}$/u);
  assert.match(expectedDefaultPolicySha256, /^[a-f0-9]{64}$/u);
  assert.equal(
    value.defaultPolicySha256,
    expectedDefaultPolicySha256,
    "Minimal CLI default policy differs from its frozen input",
  );
  assert.equal(
    value.routing,
    installSource === "registry"
      ? "anonymous-registry"
      : embedded
        ? "npm-generated-single-archive-lock"
        : "npm-generated-lock-with-transported-file-archives",
  );
  if (installSource === "registry")
    assert.equal(value.specifier, packageVersion);
  else assert.ok(value.specifier.startsWith("file:"));
}

function frozenMemberDigest(files, path, description = path) {
  assert.ok(Array.isArray(files), "Missing frozen archive file inventory");
  const matches = files.filter((member) => member.path === path);
  assert.equal(matches.length, 1, `Missing or duplicate frozen ${description}`);
  assert.match(matches[0].sha256, /^[a-f0-9]{64}$/u);
  return matches[0].sha256;
}

const defaultPolicyPath = "assets/default-json-quality-policy.json";

export function frozenDefaultPolicyDigest(files) {
  return frozenMemberDigest(files, defaultPolicyPath, "default policy asset");
}

/** Derive the CLI's repository-absence claim from source or package identities. */
export function absencePolicyInputsSha256({
  inventory,
  cohortVersion,
  dependencies,
  memberDigest,
}) {
  assert.equal(inventory.schemaVersion, 1);
  assert.ok(
    Array.isArray(inventory.files) &&
      inventory.files.includes(defaultPolicyPath),
  );
  assert.ok(Array.isArray(inventory.dependencies));
  assert.ok(Number.isSafeInteger(cohortVersion) && cohortVersion > 0);
  const resolverInputs = inventory.files.map((path) => [
    path,
    memberDigest(path),
  ]);
  const resolverDependencies = inventory.dependencies.map((name) => {
    const version = dependencies?.[name];
    assert.ok(
      typeof version === "string" && version.length,
      "Missing frozen policy dependency " + name,
    );
    return [name, version];
  });
  const resolver = sha256(
    encodeNativeControl([
      "json-quality-policy-resolver-inputs-v2",
      resolverInputs,
      resolverDependencies,
    ]),
  );
  return sha256(
    encodeNativeControl([
      "json-quality-policy-inputs-v1",
      String(cohortVersion),
      memberDigest(defaultPolicyPath),
      resolver,
      "repository-absence",
      ".json-quality.json",
      null,
      null,
      null,
      null,
    ]),
  );
}

/** A controller descriptor is interchangeable with archive bytes only at the same digest. */
export function frozenAbsencePolicyInputsSha256(
  files,
  readPolicyControl = (path) =>
    readFileSync(new URL("../" + path, import.meta.url)),
) {
  const readFrozen = (path) => {
    const bytes = readPolicyControl(path);
    assert.equal(
      sha256(bytes),
      frozenMemberDigest(files, path),
      `Policy control differs from frozen archive: ${path}`,
    );
    return JSON.parse(bytes);
  };
  const inventory = readFrozen(policyInputInventoryPath);
  const { cohortVersion } = readFrozen("schemas/contract-cohort.json");
  return absencePolicyInputsSha256({
    inventory,
    cohortVersion,
    dependencies: inventory.dependencies.length
      ? readFrozen("package.json").dependencies
      : undefined,
    memberDigest: (path) => frozenMemberDigest(files, path),
  });
}
