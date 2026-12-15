// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import contractCohort from "../schemas/contract-cohort.json" with { type: "json" };
import assert from "node:assert/strict";
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { temporaryDirectory } from "./temporary-directory.js";
import { temporaryRepository } from "./temporary-repository.js";
import { fileURLToPath } from "node:url";
import {
  installMinimalConsumer,
  verifyMinimalInstalledFiles,
} from "../scripts/consumer-minimal.js";
import { archiveInventory, sha256 } from "../scripts/release-contract.js";
import { isolatedNpmEnvironment } from "../scripts/release-inventory.js";
import { readPackReport, runNpmPack } from "../scripts/pack.js";
import { stageCore } from "../scripts/package-stage.js";
import { installCurrent } from "../scripts/restore-rehearsal.js";
import {
  MINIMAL_CLI_CASES,
  MINIMAL_CLI_COMMANDS,
  assertInstalledPolicyDigest,
  checkMinimalCliCommands,
  readInstalledCliEvidence,
} from "../scripts/consumer-cli-probe.js";
import { installedNativeComponent } from "../src/installed-component.js";
import { policyProvenance } from "../src/policy-provenance.js";
import { policyInputsDigest } from "../src/policy-inputs.js";
import { validateMinimalCli } from "../scripts/consumer-layouts.js";

test("installed CLI preflight admits the maintained corpus without native execution", () => {
  checkMinimalCliCommands();
});

test("installed CLI preflight refuses stale positive commands while retaining negative cases", () => {
  const command = (args, exitCode = 0) => ({
    argv: ["npm", "exec", "--", "json-quality", ...args],
    exitCode,
  });
  for (const args of [
    ["format", "--root", ".", "--", "authored.json"],
    ["normalize", "--root", ".", "--", "authored.json"],
    ["format", "--", "--write"],
    ["format", "--write", "--dry-run"],
    ["format", "--stdin", "--write"],
    ["check", "--json"],
    ["source"],
  ]) {
    for (const exitCode of [0, 1])
      assert.throws(
        () => checkMinimalCliCommands([command(args, exitCode)]),
        /Installed qualification command is no longer admitted/u,
      );
    checkMinimalCliCommands([command(args, 2)]);
  }
  // A native collision/refusal can still follow syntactically valid arguments.
  checkMinimalCliCommands([
    command(["normalize", "--write", "--", "authored.json"], 2),
    command(["format", "--dry-run", "--", "authored.json"], 1),
    command(["format", "--stdin", "--stdin-filepath", "input.json"]),
    command(["format", "--help"]),
  ]);
});

test("minimal CLI evidence rejects missing, duplicate, stale and substituted observations", () => {
  const corePackage = {
      name: "@hadden-industries/json-quality",
      version: "1.2.3",
      integrity: "sha512-Ynl0ZXM=",
      sha256: "c".repeat(64),
    },
    nativeComponent = {
      platform: "win32-x64",
      directory: "native/prebuilt/win32-x64",
      manifestSha256: "d".repeat(64),
    };
  const receipt = {
    status: "passed",
    packageVersion: "1.2.3",
    cohortVersion: contractCohort.cohortVersion,
    eventSchemaVersion: contractCohort.eventSchemaVersion,
    policy: "package-defaults",
    defaultPolicySha256: "a".repeat(64),
    command: "npm exec -- json-quality",
    cases: [...MINIMAL_CLI_CASES],
    commands: structuredClone(MINIMAL_CLI_COMMANDS),
    generatedLockSha256: "b".repeat(64),
    packageName: "@hadden-industries/json-quality",
    specifier: "file:fixture.tgz",
    routing: "npm-generated-single-archive-lock",
    corePackage,
    nativeComponent,
  };
  validateMinimalCli(
    receipt,
    "1.2.3",
    "producer-archive",
    "a".repeat(64),
    corePackage,
    nativeComponent,
    contractCohort,
  );
  for (const change of [
    (value) => value.cases.pop(),
    (value) => value.cases.push(value.cases[0]),
    (value) => value.commands.pop(),
    (value) => value.commands[0].argv.push("--json"),
    (value) => (value.commands[0].exitCode = 1),
    (value) => (value.cohortVersion = 4),
    (value) => (value.eventSchemaVersion = 6),
    (value) => (value.routing = "anonymous-registry"),
    (value) => (value.defaultPolicySha256 = "f".repeat(64)),
    (value) => delete value.corePackage,
    (value) => delete value.nativeComponent,
    (value) => (value.corePackage.integrity = "sha512-ZGlmZmVyZW50"),
    (value) => (value.corePackage.sha256 = "f".repeat(64)),
    (value) => (value.corePackage.version = "1.2.4"),
    (value) => (value.nativeComponent.manifestSha256 = "sha512-ZGlmZmVyZW50"),
    (value) => (value.nativeComponent.platform = "1.2.4"),
  ]) {
    const corrupted = structuredClone(receipt);
    change(corrupted);
    assert.throws(() =>
      validateMinimalCli(
        corrupted,
        "1.2.3",
        "producer-archive",
        "a".repeat(64),
        corePackage,
        nativeComponent,
        contractCohort,
      ),
    );
  }
});

test("the installed execution digest must match the exact packaged default asset", () => {
  const expected = "a".repeat(64);
  assertInstalledPolicyDigest({ defaultPolicySha256: expected }, expected);
  assert.throws(
    () =>
      assertInstalledPolicyDigest(
        { defaultPolicySha256: "f".repeat(64) },
        expected,
      ),
    /different packaged default policy/iu,
  );
});

const absencePolicy = policyProvenance(
  { kind: "repository-absence", path: ".json-quality.json" },
  null,
);
const installedVersions = {
  ...contractCohort,
  policyInputsSha256: absencePolicy.policyInputsSha256,
};

const verifiedNativeSourceInputs = async () =>
  (await installedNativeComponent()).manifest.sourceInputsSha256;

function rejectSubstitutedNativeComponent(result, expected, read) {
  const events = result.stdout
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(events[0].coreSourceInputsSha256, expected);
  const substituted = (expected === "f".repeat(64) ? "0" : "f").repeat(64);
  for (const event of events)
    if (event.coreSourceInputsSha256 !== undefined)
      event.coreSourceInputsSha256 = substituted;
  const stdout = events.map((event) => JSON.stringify(event)).join("\n") + "\n";
  assert.throws(
    () => read({ ...result, stdout }),
    /different verified native component/u,
  );
}

for (const kind of ["selected-files", "stdin"]) {
  test(
    "installed " +
      kind +
      " check refuses a coherent substitute for the absence policy",
    async (t) => {
      const coreSourceInputsSha256 = await verifiedNativeSourceInputs();
      const root = temporaryDirectory(t, "json-installed-policy-evidence-");
      const path = "authored.json";
      const contents = "{}\n";
      const policyFile = join(root, ".json-quality.json");
      writeFileSync(join(root, path), contents);
      const requestId = "fixture-frozen-policy-" + kind;
      const selected = kind === "selected-files";
      const args = selected
        ? ["--", path]
        : ["--stdin", "--stdin-filepath", path];
      const run = () =>
        spawnSync(
          process.execPath,
          [
            fileURLToPath(new URL("../src/cli.js", import.meta.url)),
            "check",
            "--ndjson",
            "--request-id",
            requestId,
            ...args,
          ],
          {
            cwd: root,
            input: selected ? undefined : contents,
            encoding: "utf8",
            windowsHide: true,
            timeout: 10000,
          },
        );
      const read = (result) =>
        readInstalledCliEvidence(
          result,
          {
            operation: "check",
            requestId,
            kind,
            policy: "repository",
            root: realpathSync(root),
            ...(selected ? { files: [path] } : { stdinPath: path }),
          },
          {
            versions: installedVersions,
            coreSourceInputsSha256,
            defaultPolicySha256: absencePolicy.defaultPolicySha256,
            sources: [[path, contents]],
            terminal: { type: "selection-terminal", qualityPassed: true },
          },
        );
      const original = run();
      assert.equal(original.status, 0, original.stderr);
      read(original);

      writeFileSync(policyFile, "{}\n", { flag: "wx" });
      const withConfiguration = run();
      rmSync(policyFile);
      assert.equal(withConfiguration.status, 0, withConfiguration.stderr);
      const configuredOpening = JSON.parse(
        withConfiguration.stdout.split("\n")[0],
      );
      assert.equal(
        configuredOpening.configurationOrigin.kind,
        "repository-file",
      );
      assert.notEqual(
        configuredOpening.policyInputsSha256,
        absencePolicy.policyInputsSha256,
      );
      assert.throws(() => read(withConfiguration), /frozen policy provenance/u);

      for (const [field, reason] of [
        ["defaultPolicySha256", /different packaged default policy/u],
        ["policyResolverInputsSha256", /different frozen policy inputs/u],
      ]) {
        const events = original.stdout
          .trimEnd()
          .split("\n")
          .map((line) => JSON.parse(line));
        events[0][field] = "f".repeat(64);
        events[0].policyInputsSha256 = policyInputsDigest(
          contractCohort.cohortVersion,
          events[0],
        );
        const stdout =
          events.map((event) => JSON.stringify(event)).join("\n") + "\n";
        assert.throws(() => read({ ...original, stdout }), reason);
      }
    },
  );
}

test("installed check proof requires the complete correlated stream and exact requested input", async (t) => {
  const coreSourceInputsSha256 = await verifiedNativeSourceInputs();
  const root = temporaryDirectory(t, "json-installed-checked-evidence-");
  const path = "authored.json";
  const physical = '{\n  "physical": true\n}\n';
  const substituted = '{\n  "other": true\n}\n';
  for (const [kind, policy, args, stdin] of [
    ["selected-files", "repository", ["--", path], undefined],
    [
      "stdin",
      "explicit-contract",
      ["--stdin", "--raw", "--stdin-filepath", path],
      '{\n  "raw": true\n}\n',
    ],
    [
      "stdin",
      "repository",
      ["--stdin", "--stdin-filepath", path],
      '{\n  "virtual": true\n}\n',
    ],
  ]) {
    writeFileSync(join(root, path), physical);
    const requestId = "fixture-" + kind + "-" + policy;
    const run = (input) =>
      spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL("../src/cli.js", import.meta.url)),
          "check",
          "--ndjson",
          "--request-id",
          requestId,
          ...args,
        ],
        {
          cwd: root,
          input,
          encoding: "utf8",
          windowsHide: true,
          timeout: 10000,
        },
      );
    const checked = run(stdin);
    const request = {
      operation: "check",
      requestId,
      kind,
      policy,
      ...(stdin === undefined ? { files: [path] } : { stdinPath: path }),
      ...(policy === "repository" ? { root: realpathSync(root) } : {}),
    };
    const evidence = {
      versions: installedVersions,
      coreSourceInputsSha256,
      defaultPolicySha256: absencePolicy.defaultPolicySha256,
      sources: [[path, stdin ?? physical]],
      terminal: {
        type:
          policy === "explicit-contract" ? "terminal" : "selection-terminal",
        qualityPassed: true,
      },
    };
    const read = (result) =>
      readInstalledCliEvidence(result, request, evidence);
    read(checked);
    if (policy === "repository")
      rejectSubstitutedNativeComponent(checked, coreSourceInputsSha256, read);
    const records = checked.stdout
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    if (policy === "explicit-contract")
      assert.ok(
        records.every((event) => event.coreSourceInputsSha256 === undefined),
      );
    const withRecords = (events) => ({
      ...checked,
      stdout: events.map((event) => JSON.stringify(event)).join("\n") + "\n",
    });
    assert.throws(
      () => read(withRecords([records.at(-1)])),
      /command evidence/u,
    );
    const wrongRequest = structuredClone(records);
    wrongRequest[1].requestId = "other-request";
    assert.throws(() => read(withRecords(wrongRequest)), /command evidence/u);
    assert.throws(
      () => read({ ...checked, stdout: checked.stdout.trimEnd() }),
      /final line ending/u,
    );
    if (stdin === undefined) writeFileSync(join(root, path), substituted);
    const wrongInput = run(stdin === undefined ? undefined : substituted);
    assert.equal(wrongInput.status, 0, wrongInput.stdout + wrongInput.stderr);
    assert.throws(() => read(wrongInput), /different inputs|command evidence/u);
  }
});

test("installed bulk proof binds the actual candidate, written bytes and named operation", async (t) => {
  const coreSourceInputsSha256 = await verifiedNativeSourceInputs();
  const root = temporaryRepository(t, "json-installed-bulk-evidence-");
  const path = "authored.json";
  const before = '{"label":"e\\u0301"}';
  const formatted = '{\n  "label": "e\\u0301"\n}\n';
  const normalized = '{\n  "label": "é"\n}\n';
  writeFileSync(join(root, path), before);
  const request = {
    operation: "format",
    requestId: "fixture-bulk",
    kind: "repository",
    policy: "repository",
    selectionBasis: "all",
    root: realpathSync(root),
  };
  const formattedResult = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../src/cli.js", import.meta.url)),
      "format",
      "--write",
      "--all",
      "--ndjson",
      "--request-id",
      request.requestId,
    ],
    { cwd: root, encoding: "utf8", windowsHide: true, timeout: 10000 },
  );
  const evidence = {
    versions: installedVersions,
    coreSourceInputsSha256,
    defaultPolicySha256: absencePolicy.defaultPolicySha256,
    sources: [[path, before, "compact-nfc"]],
    candidates: [[path, formatted, "formatted-nfc"]],
    writes: [[path, formatted]],
    terminal: {
      type: "write-terminal",
      selectedPathCount: "1",
      changedPathCount: "1",
      writtenPathCount: "1",
      qualityPassed: false,
    },
  };
  readInstalledCliEvidence(formattedResult, request, evidence);
  rejectSubstitutedNativeComponent(
    formattedResult,
    coreSourceInputsSha256,
    (result) => readInstalledCliEvidence(result, request, evidence),
  );
  assert.equal(readFileSync(join(root, path), "utf8"), formatted);
  assert.throws(
    () =>
      readInstalledCliEvidence(
        formattedResult,
        { ...request, operation: "normalize" },
        evidence,
      ),
    /command evidence/u,
  );
  assert.throws(
    () =>
      readInstalledCliEvidence(formattedResult, request, {
        ...evidence,
        candidates: [[path, normalized]],
      }),
    /different candidates/u,
  );
  assert.throws(
    () =>
      readInstalledCliEvidence(formattedResult, request, {
        ...evidence,
        writes: [[path, normalized]],
      }),
    /different writes/u,
  );
  assert.throws(
    () =>
      readInstalledCliEvidence(formattedResult, request, {
        ...evidence,
        terminal: { ...evidence.terminal, selectedPathCount: "2" },
      }),
    /terminal differs/u,
  );
});

test("installed named preview uses the same frozen policy and full candidate evidence", async (t) => {
  const { manifest } = await installedNativeComponent();
  const coreSourceInputsSha256 = manifest.sourceInputsSha256;
  const root = temporaryDirectory(t, "json-installed-preview-evidence-");
  const path = "authored.json";
  const before = '{"n":1.00}';
  const after = '{\n  "n": 1.00\n}\n';
  const requestId = "fixture-named-preview";
  writeFileSync(join(root, path), before);
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../src/cli.js", import.meta.url)),
      "format",
      "--ndjson",
      "--request-id",
      requestId,
      "--dry-run",
      "--",
      path,
    ],
    { cwd: root, encoding: "utf8", windowsHide: true, timeout: 10000 },
  );
  const read = (observed) =>
    readInstalledCliEvidence(
      observed,
      {
        operation: "format",
        requestId,
        kind: "selected-files",
        policy: "repository",
        files: [path],
        root: realpathSync(root),
        selectionBasis: "named",
        dryRun: true,
      },
      {
        versions: installedVersions,
        coreSourceInputsSha256,
        nativeVersions: manifest.components,
        defaultPolicySha256: absencePolicy.defaultPolicySha256,
        sources: [[path, before, "presentation"]],
        candidates: [[path, after]],
        terminal: {
          type: "format-preview-terminal",
          complete: true,
          preflightComplete: true,
          sourceObservationsComplete: true,
          selectedPathCount: "1",
          changedPathCount: "1",
        },
      },
    );
  read(result);
  rejectSubstitutedNativeComponent(result, coreSourceInputsSha256, read);
  for (const field of ["icuVersion", "unicodeVersion"]) {
    const events = result.stdout
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    const claims = events.filter((event) => event[field] !== undefined);
    assert.ok(claims.length >= 2, field);
    for (const event of claims) event[field] = "1.0";
    const stdout =
      events.map((event) => JSON.stringify(event)).join("\n") + "\n";
    assert.throws(
      () => read({ ...result, stdout }),
      /different verified native version/u,
    );
  }

  assert.equal(readFileSync(join(root, path), "utf8"), before);
});

test("installed bulk check binds the observed NFC finding to its actual fixture member", async (t) => {
  const { manifest } = await installedNativeComponent();
  const root = temporaryRepository(t, "json-installed-bulk-findings-");
  const original = '{\n  "label": "e\\u0301"\n}\n';
  const metadata = '{\n  "label": "an ordinary clean metadata string"\n}\n';
  writeFileSync(join(root, "authored.json"), original);
  writeFileSync(join(root, "package.json"), metadata);
  const request = {
    operation: "check",
    requestId: "fixture-bulk-findings",
    kind: "repository",
    policy: "repository",
    root: realpathSync(root),
  };
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("../src/cli.js", import.meta.url)),
      "check",
      "--all",
      "--ndjson",
      "--request-id",
      request.requestId,
    ],
    { cwd: root, encoding: "utf8", windowsHide: true, timeout: 10000 },
  );
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const evidence = {
    versions: installedVersions,
    coreSourceInputsSha256: manifest.sourceInputsSha256,
    defaultPolicySha256: absencePolicy.defaultPolicySha256,
    sources: [
      ["authored.json", original, "formatted-nfc"],
      ["package.json", metadata],
    ],
    terminal: {
      type: "execution-terminal",
      qualityPassed: false,
      contractSatisfied: false,
    },
  };
  const read = (observed) =>
    readInstalledCliEvidence(observed, request, evidence);
  read(result);
  const events = result.stdout
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  const [authored, clean] = events.filter((event) => event.type === "terminal");
  const findingIndex = events.findIndex((event) => event.type === "finding");
  assert.equal(events[findingIndex].path, "authored.json");
  assert.equal(authored.findingCount, "1");
  assert.equal(clean.findingCount, "0");
  const [finding] = events.splice(findingIndex, 1);
  const referenceId = finding.value.referenceId.replace(/:\d+$/u, ":100");
  finding.value.referenceId = referenceId;
  finding.arguments.value.reference.referenceId = referenceId;
  events.splice(events.indexOf(clean), 0, {
    ...finding,
    path: clean.path,
    source: clean.source,
  });
  for (const field of [
    "qualityPassed",
    "contractSatisfied",
    "formatEligible",
    "normalizeEligible",
    "findingCount",
    "diagnosticSha256",
  ])
    [authored[field], clean[field]] = [clean[field], authored[field]];
  const replay = (mutator) => ({
    ...result,
    stdout: mutator.map((event) => JSON.stringify(event)).join("\n") + "\n",
  });
  assert.throws(
    () => read(replay(events)),
    /different fixture (source assessments|findings)/u,
  );
  const invalidLocation = result.stdout
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  Object.assign(
    invalidLocation.find((event) => event.type === "finding"),
    { line: "1", endLine: "1" },
  );
  assert.throws(
    () => read(replay(invalidLocation)),
    /different fixture findings/u,
  );
});

test("the restore rehearsal qualifies a real candidate against its packaged native versions", async (t) => {
  const directory = temporaryDirectory(t, "json-restore-current-");
  const source = join(directory, "core");
  const npm = process.env.npm_execpath;
  const metadata = stageCore(
    fileURLToPath(new URL("../", import.meta.url)),
    source,
  );
  const packed = runNpmPack(source, { npm, destination: directory });
  const archive = join(directory, "candidate.tgz");
  const payload = readFileSync(join(directory, packed.filename));
  writeFileSync(archive, payload, { flag: "wx" });
  const { files } = await archiveInventory(archive, npm);
  const { manifest } = await installedNativeComponent();
  const candidate = {
    package: metadata.name,
    version: metadata.version,
    archive: { files, sha256: sha256(payload), integrity: packed.integrity },
    distribution: { native: [manifest] },
  };
  const result = await installCurrent(
    directory,
    npm,
    candidate,
    manifest.platform,
    {
      ...isolatedNpmEnvironment(directory),
      // Producer npm 12 announces each exec on stderr. Keep warnings and errors.
      NPM_CONFIG_LOGLEVEL: "warn",
      NPM_CONFIG_OFFLINE: "true",
      NPM_CONFIG_UPDATE_NOTIFIER: "false",
    },
  );
  assert.equal(result.current.status, "passed");
  assert.deepEqual(result.current.cases, MINIMAL_CLI_CASES);
  assert.deepEqual(result.current.commands, MINIMAL_CLI_COMMANDS);
  assert.equal(
    result.current.generatedLockSha256,
    sha256(Buffer.from(result.lock, "base64")),
  );
});

test("native npm binds its dependency-only generated lock and installed bytes to frozen packages", async (t) => {
  const directory = temporaryDirectory(t, "json-minimal-lock-routing-"),
    npmCliPath = process.env.npm_execpath,
    env = isolatedNpmEnvironment(directory),
    core = "@fixture/json-minimal-core";
  assert.ok(npmCliPath);
  const npm = (args, cwd) =>
    execFileSync(process.execPath, [npmCliPath, ...args], {
      cwd,
      env,
      encoding: "utf8",
      windowsHide: true,
    });
  const pack = (name) => {
    const source = join(directory, name.split("/").at(-1));
    mkdirSync(source);
    writeFileSync(
      join(source, "package.json"),
      JSON.stringify({ name, version: "1.2.3" }),
    );
    writeFileSync(join(source, "payload.js"), "// frozen executable payload\n");
    writeFileSync(join(source, "defaults.json"), "{}\n");
    mkdirSync(join(source, "native"));
    writeFileSync(join(source, "native", "component.json"), "{}\n");
    // Fixture archives use the qualified producer's keyed npm pack report;
    // dependency resolution, installation and inventory retain the consumer npm.
    const { filename } = readPackReport(
      execFileSync(
        process.env.JSON_QUALITY_PRODUCER_NODE ?? process.execPath,
        [
          process.env.JSON_QUALITY_PRODUCER_NPM ?? npmCliPath,
          "pack",
          "--ignore-scripts",
          "--json",
          "--pack-destination",
          directory,
        ],
        { cwd: source, env, encoding: "utf8", windowsHide: true },
      ),
    );
    return join(directory, filename);
  };
  const coreArchive = pack(core),
    seed = join(directory, "seed");
  mkdirSync(seed);
  writeFileSync(
    join(seed, "package.json"),
    JSON.stringify({
      name: "transport-installer",
      version: "0.0.0",
      private: true,
      dependencies: { [core]: `file:${coreArchive}` },
    }),
  );
  npm(
    ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund"],
    seed,
  );
  const root = join(directory, "minimal");
  const seedLock = readFileSync(join(seed, "package-lock.json")),
    frozenLock = JSON.parse(seedLock),
    frozen = await Promise.all(
      [[core, coreArchive]].map(async ([name, archive]) => ({
        name,
        version: "1.2.3",
        integrity: frozenLock.packages[`node_modules/${name}`].integrity,
        sha256: sha256(readFileSync(archive)),
        files: (await archiveInventory(archive, npmCliPath)).files,
      })),
    ),
    options = {
      root,
      npmCliPath,
      env,
      packageName: core,
      specifier: `file:${coreArchive}`,
      corePackage: frozen[0],
      nativeComponent: {
        platform: "win32-x64",
        directory: "native",
        manifestSha256: sha256(Buffer.from("{}\n")),
      },
    };
  // npm still resolves the real same-version archives. A different frozen SRI
  // must fail before the offline install creates any executable package tree.
  for (const key of ["corePackage"])
    for (const [field, substituted] of [
      ["integrity", "sha512-ZGlmZmVyZW50"],
      ["version", "1.2.4"],
    ]) {
      const refusedRoot = join(directory, `refused-${key}-${field}`);
      assert.throws(
        () =>
          installMinimalConsumer({
            ...options,
            root: refusedRoot,
            [key]: { ...options[key], [field]: substituted },
          }),
        /Minimal lock differs from frozen package/u,
      );
      assert.equal(existsSync(join(refusedRoot, "node_modules")), false);
    }
  const result = installMinimalConsumer(options);
  assert.deepEqual(result.corePackage, {
    name: core,
    version: "1.2.3",
    integrity: frozen[0].integrity,
    sha256: frozen[0].sha256,
  });
  assert.deepEqual(result.nativeComponent, options.nativeComponent);
  assert.equal(result.routing, "npm-generated-single-archive-lock");
  const manifest = JSON.parse(readFileSync(join(root, "package.json"))),
    lock = JSON.parse(readFileSync(join(root, "package-lock.json")));
  assert.deepEqual(
    Object.keys(manifest).sort(),
    ["name", "version", "private", "devDependencies"].sort(),
  );
  assert.deepEqual(
    Object.keys(lock.packages).sort(),
    ["", `node_modules/${core}`].sort(),
  );
  assert.equal(
    resolve(root, lock.packages[`node_modules/${core}`].resolved.slice(5)),
    coreArchive,
  );
  assert.ok(
    existsSync(join(root, "node_modules", core, "native", "component.json")),
  );
  // Matching metadata and default bytes cannot hide changed core/native code.
  verifyMinimalInstalledFiles(root, frozen);
  for (const expected of frozen) {
    const payload = join(root, "node_modules", expected.name, "payload.js"),
      original = readFileSync(payload);
    writeFileSync(payload, "// substituted executable payload\n");
    assert.throws(
      () => verifyMinimalInstalledFiles(root, frozen),
      /Minimal installed payload differs/u,
    );
    writeFileSync(payload, original);
  }
  verifyMinimalInstalledFiles(root, frozen);
});
