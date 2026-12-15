// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { installedRunId } from "./installed-git-identity.js";

export const standaloneTarget = "authored.json";
export const standalonePeer = "malformed-peer.json";
export const standaloneBefore = '{"label":"standalone"}\n';
export const standaloneAfter = '{\n  "label": "standalone"\n}\n';
export const standaloneMalformed = '{"broken":\n';
export const dataRootOperand = "<data-root>";
const digest = (text) => createHash("sha256").update(text).digest("hex");

const namedFormat = (root) => [
  "format",
  "--write",
  "--ndjson",
  ...(root ? ["--root", dataRootOperand] : []),
  "--",
  standaloneTarget,
];

export const standaloneRoutes = Object.freeze([
  { name: "direct-cwd", cwd: "data-root", argv: namedFormat(false) },
  { name: "direct-root", cwd: "standalone-cwd", argv: namedFormat(true) },
  { name: "npm-root", cwd: "installation", argv: namedFormat(true) },
]);

export function standaloneRequestId(context, routeName) {
  return (
    "packed-standalone-" + installedRunId(context, "standalone-" + routeName)
  );
}

export function standaloneArgv(route, context) {
  const separator = route.argv.indexOf("--");
  return [
    ...route.argv.slice(0, separator),
    "--request-id",
    standaloneRequestId(context, route.name),
    ...route.argv.slice(separator),
  ];
}

export const standaloneScope = Object.freeze({
  kind: "selected-files",
  policy: "repository",
  completeRepositoryCheck: false,
});

/** Admit the observations only for the enclosing installed layout and frozen lane. */
export function validateStandaloneCli(proof, identity, versions) {
  assert.ok(proof, "Missing standalone CLI proof");
  assert.equal(proof.schemaVersion, 1, "Unsupported standalone CLI proof");
  assert.equal(
    proof.cohortVersion,
    versions.cohortVersion,
    "Standalone CLI reported cohort differs from frozen package",
  );
  assert.equal(
    proof.eventSchemaVersion,
    versions.eventSchemaVersion,
    "Standalone CLI reported event version differs from frozen package",
  );
  for (const key of [
    "layout",
    "sourceCommit",
    "archiveSha256",
    "installSource",
    "generatedLockSha256",
    "node",
    "npm",
    "platform",
    "defaultPolicySha256",
  ])
    assert.equal(
      proof[key],
      identity[key],
      "Standalone CLI " + key + " mismatch",
    );
  assert.deepEqual(proof.nativeComponent, identity.nativeComponent);
  assert.ok(["registry", "producer-archive"].includes(proof.installSource));
  assert.match(proof.generatedLockSha256, /^[a-f0-9]{64}$/u);
  assert.match(proof.policyInputsSha256, /^[a-f0-9]{64}$/u);
  assert.equal(proof.policyInputsSha256, identity.policyInputsSha256);
  if (identity.frozenPolicyInputsSha256 !== undefined)
    assert.equal(
      proof.policyInputsSha256,
      identity.frozenPolicyInputsSha256,
      "Standalone CLI policy inputs differ from frozen absence policy",
    );
  assert.equal(proof.entry.path, "src/cli.js");
  assert.match(proof.entry.sha256, /^[a-f0-9]{64}$/u);
  if (identity.entrySha256 !== undefined)
    assert.equal(
      proof.entry.sha256,
      identity.entrySha256,
      "Standalone CLI entry differs from frozen archive",
    );
  assert.match(proof.coreSourceInputsSha256, /^[a-f0-9]{64}$/u);
  if (identity.coreSourceInputsSha256 !== undefined)
    assert.equal(
      proof.coreSourceInputsSha256,
      identity.coreSourceInputsSha256,
      "Standalone native source differs from the verified component",
    );
  assert.equal(
    proof.observations.length,
    standaloneRoutes.length,
    "Incomplete standalone CLI routes",
  );
  for (const [index, route] of standaloneRoutes.entries()) {
    const observation = proof.observations[index];
    const argv = standaloneArgv(route, identity);
    assert.equal(observation.route, route.name);
    assert.equal(observation.cwd, route.cwd);
    assert.equal(
      observation.requestId,
      standaloneRequestId(identity, route.name),
      "Standalone request differs from the frozen installation and route",
    );
    assert.deepEqual(observation.argv, argv);
    assert.deepEqual(
      observation.npmArgv,
      route.name === "npm-root"
        ? ["exec", "--offline", "--yes=false", "--", "json-quality", ...argv]
        : null,
    );
    assert.equal(observation.exitCode, 0);
    assert.equal(observation.stderrBytes, 0);
    assert.equal(observation.dataRoot, "data-root");
    assert.equal(observation.nodeVersion, identity.node);
    assert.equal(observation.gitAvailable, false);
    assert.equal(observation.gitStarts, 0);
    assert.equal(observation.processStarts, 0);
    assert.equal(observation.workerStarts, 0);
    assert.equal(observation.dataDirectoryReads, 0);
    assert.deepEqual(observation.replacements, [standaloneTarget]);
    assert.equal(observation.operation, "format");
    assert.equal(observation.selectionBasis, "named");
    assert.equal(observation.selectedPathCount, "1");
    assert.equal(observation.changedPathCount, "1");
    assert.equal(observation.peerBodyOpens, 0);
    assert.ok(
      Number.isSafeInteger(observation.targetBodyOpens) &&
        observation.targetBodyOpens > 0,
      "Standalone CLI never opened the selected body",
    );
    assert.equal(observation.entrySha256, proof.entry.sha256);
    assert.equal(
      observation.manifestSha256,
      proof.nativeComponent.manifestSha256,
    );
    assert.equal(
      observation.coreSourceInputsSha256,
      proof.coreSourceInputsSha256,
    );
    assert.deepEqual(observation.scope, standaloneScope);
    assert.equal(observation.terminal, "write-terminal");
    assert.deepEqual(observation.effects, {
      selectedPath: standaloneTarget,
      beforeSha256: digest(standaloneBefore),
      afterSha256: digest(standaloneAfter),
      peerSha256: digest(standaloneMalformed),
      writtenPathCount: "1",
    });
  }
}
