// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  constants as fsConstants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, parse, toNamespacedPath } from "node:path";
import { commandEvidence } from "../src/command-result.js";
import { verifyInstalledFixtureAssessments } from "./consumer-cli-probe.js";
import {
  dataRootOperand,
  standaloneAfter,
  standaloneArgv,
  standaloneBefore,
  standaloneMalformed,
  standalonePeer,
  standaloneRequestId,
  standaloneRoutes,
  standaloneScope,
  standaloneTarget,
  validateStandaloneCli,
} from "./standalone-cli-contract.js";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const fileDigest = (path) => digest(readFileSync(path));

function parseLines(text, label) {
  assert.ok(text.endsWith("\n"), `${label} is missing its final line ending`);
  return text
    .slice(0, -1)
    .split("\n")
    .map((line) => JSON.parse(line));
}

function directoryInventory(root) {
  return readdirSync(root)
    .sort()
    .map((name) => [
      name,
      lstatSync(join(root, name)).mode & fsConstants.S_IFMT,
    ]);
}

function assertStandaloneRoot(root) {
  const top = parse(root).root;
  for (let ancestor = root; ; ancestor = dirname(ancestor)) {
    assert.equal(
      lstatSync(join(ancestor, ".git"), { throwIfNoEntry: false }),
      undefined,
      "Standalone qualification data is inside a Git checkout",
    );
    if (ancestor === top) break;
  }
}

function assertStandaloneFixtureInventory(dataRoot, other) {
  const entries = readdirSync(dataRoot, { withFileTypes: true });
  assert.deepEqual(
    entries.map(({ name }) => name).sort(),
    [standaloneTarget, standalonePeer].sort(),
    "Unexpected standalone data-root inventory",
  );
  assert.ok(
    entries.every((entry) => entry.isFile()),
    "Standalone fixture inputs must remain regular files",
  );
  assert.deepEqual(
    readdirSync(other),
    [],
    "Unexpected standalone working-directory inventory",
  );
}

/** Observe real package bytes, subprocess routing and named write effects in disposable data roots. */
export function qualifyStandaloneCli({
  root,
  packageRoot,
  directory,
  npmCliPath,
  env,
  timeout,
  versions,
  identity,
}) {
  const standalone = join(directory, "standalone-data");
  mkdirSync(standalone);
  const entry = realpathSync(join(packageRoot, "src", "cli.js"));
  const npmEntry = realpathSync(npmCliPath);
  const observer = new URL("./standalone-cli-observer.js", import.meta.url);
  const installed = realpathSync(root);
  const manifestPath = join(
    packageRoot,
    identity.nativeComponent.directory,
    "component.json",
  );
  const component = JSON.parse(readFileSync(manifestPath));
  const manifestSha256 = fileDigest(manifestPath);
  const addon = realpathSync(join(dirname(manifestPath), "json-quality.node"));
  assert.equal(manifestSha256, identity.nativeComponent.manifestSha256);
  assert.equal(fileDigest(entry), identity.entrySha256);
  const search = Object.fromEntries(
    Object.entries(env).filter(
      ([key]) =>
        !/^(?:path|node_options|temp|tmp|tmpdir|npm_config_update_notifier|npm_config_script_shell)$/iu.test(
          key,
        ),
    ),
  );
  const node = realpathSync(process.execPath);
  // Node's installation directory can also contain Git. Offer only Node
  // through PATH. npm still needs its host shell to launch the installed bin.
  const bin = join(standalone, "bin");
  mkdirSync(bin);
  const windows = process.platform === "win32";
  const launcher = join(bin, windows ? "node.exe" : "node");
  if (windows) copyFileSync(node, launcher);
  else symlinkSync(node, launcher);
  assert.equal(fileDigest(launcher), fileDigest(node));

  const observations = standaloneRoutes.map((route) => {
    const group = join(standalone, route.name);
    mkdirSync(group);
    const data = join(group, "data");
    const other = join(group, "cwd");
    mkdirSync(data);
    mkdirSync(other);
    const dataRoot = realpathSync(data);
    const targets = {
      "data-root": dataRoot,
      "standalone-cwd": realpathSync(other),
      installation: installed,
    };
    assertStandaloneRoot(dataRoot);
    writeFileSync(join(dataRoot, standaloneTarget), standaloneBefore, {
      flag: "wx",
    });
    writeFileSync(join(dataRoot, standalonePeer), standaloneMalformed, {
      flag: "wx",
    });
    assertStandaloneFixtureInventory(dataRoot, other);
    const trace = join(group, "trace.ndjson");
    const target = join(dataRoot, standaloneTarget);
    const peer = join(dataRoot, standalonePeer);
    const beforeSha256 = fileDigest(target);
    const peerSha256 = fileDigest(peer);
    const requestId = standaloneRequestId(identity, route.name);
    const childArgv = standaloneArgv(route, identity).map((value) =>
      value === dataRootOperand ? dataRoot : value,
    );
    const npmArgv =
      route.name === "npm-root"
        ? [
            "exec",
            "--offline",
            "--yes=false",
            "--",
            "json-quality",
            ...childArgv,
          ]
        : null;
    const cwd = targets[route.cwd];
    const npmInventory = npmArgv ? directoryInventory(cwd) : undefined;
    const result = spawnSync(
      process.execPath,
      npmArgv ? [npmEntry, ...npmArgv] : [entry, ...childArgv],
      {
        cwd,
        timeout,
        windowsHide: true,
        encoding: "utf8",
        maxBuffer: 1024 * 1024,
        env: {
          ...search,
          PATH: bin,
          ...(!windows && npmArgv
            ? { NPM_CONFIG_SCRIPT_SHELL: "/bin/sh" }
            : {}),
          TEMP: group,
          TMP: group,
          TMPDIR: group,
          NODE_OPTIONS: "--import=" + observer.href,
          NPM_CONFIG_UPDATE_NOTIFIER: "false",
          JSON_QUALITY_STANDALONE_TRACE: trace,
          JSON_QUALITY_STANDALONE_PEER: peer,
          JSON_QUALITY_STANDALONE_TARGET: target,
          JSON_QUALITY_STANDALONE_ENTRY: entry,
          JSON_QUALITY_STANDALONE_NPM: npmEntry,
        },
      },
    );
    if (result.error) throw result.error;
    assert.equal(
      result.status,
      0,
      "Standalone format failed: " + result.stderr,
    );
    assert.equal(result.stderr, "");
    assertStandaloneFixtureInventory(dataRoot, other);
    if (npmInventory)
      assert.deepEqual(
        directoryInventory(cwd),
        npmInventory,
        "Unexpected standalone npm working-directory inventory",
      );
    const traceRecords = parseLines(
      readFileSync(trace, "utf8"),
      "Standalone native trace",
    );
    assert.deepEqual(
      traceRecords.map((record) => record.kind),
      npmArgv ? ["npm", "cli"] : ["cli"],
    );
    if (npmArgv) {
      const [launcher] = traceRecords;
      assert.deepEqual(launcher.argv, npmArgv);
      assert.equal(launcher.cwd, installed);
      assert.equal(realpathSync(launcher.node), node);
      assert.equal(launcher.entry, npmEntry);
    }
    const observed = traceRecords.at(-1);
    assert.equal(observed.entry, entry);
    assert.deepEqual(observed.argv, childArgv);
    assert.equal(observed.cwd, cwd);
    assert.ok(
      [node, realpathSync(launcher)].includes(realpathSync(observed.node)),
    );
    // The verified Windows loader can give dlopen an extended-length path.
    assert.deepEqual(observed.loaded.map(toNamespacedPath), [
      toNamespacedPath(addon),
    ]);
    const loadedManifest = fileDigest(
      join(dirname(observed.loaded[0]), "component.json"),
    );
    const events = parseLines(result.stdout, "Standalone CLI stream");
    const stream = commandEvidence({
      operation: "format",
      root: dataRoot,
      cohortVersion: versions.cohortVersion,
      kind: "selected-files",
      policy: "repository",
      requestId,
      selectionBasis: "named",
      dryRun: false,
      files: [standaloneTarget],
    });
    for (const event of events) stream.accept(event);
    stream.finish({
      status: result.status,
      complete: result.signal === null,
    });
    verifyInstalledFixtureAssessments(
      events,
      [[standaloneTarget, standaloneBefore, "presentation"]],
      [[standaloneTarget, standaloneAfter]],
    );
    assert.deepEqual(observed.replacements, [standaloneTarget]);
    for (const event of events) {
      assert.equal(event.schemaVersion, versions.eventSchemaVersion);
      assert.equal(event.requestId, requestId);
      assert.notEqual(event.type, "execution-terminal");
      assert.notEqual(event.type, "failure");
    }
    const opening = events[0];
    const terminal = events.at(-1);
    const preflights = events.filter(
      (event) => event.type === "write-preflight",
    );
    const written = events.filter((event) => event.type === "written");
    assert.equal(opening.type, "selection");
    assert.equal(opening.inputKind, "physical");
    assert.equal(opening.selectedSourceCount, "1");
    assert.equal(realpathSync(opening.root), dataRoot);
    assert.deepEqual(opening.configurationOrigin, {
      kind: "repository-absence",
      path: ".json-quality.json",
    });
    assert.equal(opening.defaultPolicySha256, identity.defaultPolicySha256);
    assert.equal(opening.policyInputsSha256, identity.policyInputsSha256);
    assert.equal(opening.coreSourceInputsSha256, component.sourceInputsSha256);
    assert.equal(preflights.length, 1);
    assert.equal(written.length, 1);
    assert.equal(terminal.type, "write-terminal");
    assert.equal(
      events.filter((event) => event.type === "write-terminal").length,
      1,
    );
    for (const event of [opening, preflights[0], terminal]) {
      assert.equal(event.operation, "format");
      assert.equal(event.selectionBasis, "named");
      assert.deepEqual(event.operationScope, standaloneScope);
    }
    for (const flag of [
      "complete",
      "writesComplete",
      "preflightComplete",
      "sourceObservationsComplete",
    ])
      assert.equal(terminal[flag], true);
    for (const count of [
      "selectedPathCount",
      "changedPathCount",
      "writtenPathCount",
    ])
      assert.equal(terminal[count], "1");
    const after = readFileSync(target, "utf8");
    const afterSha256 = digest(after);
    assert.equal(after, standaloneAfter);
    const originals = events.filter(
      (event) => event.type === "source" && event.scope === "source",
    );
    const candidates = events.filter(
      (event) => event.type === "source" && event.candidateKind === "physical",
    );
    assert.equal(originals.length, 1);
    assert.equal(candidates.length, 1);
    const beforeLength = String(Buffer.byteLength(standaloneBefore));
    assert.equal(originals[0].path, standaloneTarget);
    assert.equal(originals[0].source.sha256, beforeSha256);
    assert.equal(originals[0].source.byteLength, beforeLength);
    assert.equal(candidates[0].sourceSha256, beforeSha256);
    assert.equal(candidates[0].sourceByteLength, beforeLength);
    assert.equal(candidates[0].source.sha256, afterSha256);
    assert.equal(
      candidates[0].source.byteLength,
      String(Buffer.byteLength(after)),
    );
    assert.equal(written[0].path, standaloneTarget);
    assert.equal(written[0].sha256, afterSha256);
    assert.equal(written[0].byteLength, String(Buffer.byteLength(after)));
    assert.equal(fileDigest(peer), peerSha256);
    const redactRoot = (value) =>
      value === dataRoot ? dataRootOperand : value;
    return {
      route: route.name,
      cwd: route.cwd,
      argv: observed.argv.map(redactRoot),
      npmArgv: npmArgv ? traceRecords[0].argv.map(redactRoot) : null,
      exitCode: result.status,
      stderrBytes: Buffer.byteLength(result.stderr),
      dataRoot: "data-root",
      nodeVersion: observed.nodeVersion,
      gitAvailable: observed.gitAvailable,
      gitStarts: observed.gitStarts,
      processStarts: observed.processStarts,
      workerStarts: observed.workerStarts,
      dataDirectoryReads: observed.dataDirectoryReads,
      replacements: observed.replacements,
      operation: terminal.operation,
      selectionBasis: terminal.selectionBasis,
      selectedPathCount: terminal.selectedPathCount,
      changedPathCount: terminal.changedPathCount,
      peerBodyOpens: observed.peerBodyOpens,
      targetBodyOpens: observed.targetBodyOpens,
      entrySha256: fileDigest(observed.entry),
      manifestSha256: loadedManifest,
      coreSourceInputsSha256: opening.coreSourceInputsSha256,
      scope: terminal.operationScope,
      terminal: terminal.type,
      requestId: terminal.requestId,
      effects: {
        selectedPath: written[0].path,
        beforeSha256,
        afterSha256,
        peerSha256,
        writtenPathCount: terminal.writtenPathCount,
      },
    };
  });
  const { entrySha256, ...envelope } = identity;
  const proof = {
    ...envelope,
    schemaVersion: 1,
    cohortVersion: versions.cohortVersion,
    eventSchemaVersion: versions.eventSchemaVersion,
    entry: { path: "src/cli.js", sha256: entrySha256 },
    coreSourceInputsSha256: component.sourceInputsSha256,
    observations,
  };
  validateStandaloneCli(proof, identity, versions);
  return proof;
}
