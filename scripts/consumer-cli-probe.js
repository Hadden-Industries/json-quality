// SPDX-License-Identifier: AGPL-3.0-only
// Dependency-only installed CLI proof: this module never imports the package SDK.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { commandEvidence } from "../src/command-result.js";
import { validateJsonQualityEvent } from "../src/events.js";
import { policyInputsDigest } from "../src/policy-inputs.js";
import { discoverCli } from "../src/cli-discovery.js";
import { gitRequestId } from "./installed-git-identity.js";

const name = "@hadden-industries/json-quality";
export const MINIMAL_CLI_CASES = Object.freeze([
  "version-and-contextual-help",
  "explicit-write-mode-required",
  "format-preview-zero-writes",
  "selected-check-beside-invalid-peer",
  "raw-stdin-transforms-and-check",
  "policy-aware-virtual-input",
  "satisfied-with-generated-lock",
  "presentation-only-format",
  "nfc-only-normalize",
  "zero-write-preview",
  "mixed-format-then-normalize",
  "mixed-normalize-then-format",
  "canonical-key-collision-refusal",
  "invalid-source-zero-writes",
  "generated-lock-write-protected",
  "sparse-global-preserve",
  "ndjson-current-cohort",
  "explicit-repository-controls",
  "retired-cli-name-refusal",
]);
const command = (args, exitCode, binary = "json-quality") => ({
    argv: ["npm", "exec", "--", binary, ...args],
    exitCode,
  }),
  checkCommand = (code, root = true) =>
    command(["check", ...(root ? ["--root", "."] : [])], code),
  rewriteCommand = (verb, code, extra = []) =>
    command(
      [
        verb,
        "--root",
        ".",
        ...(extra.length ? extra : ["--write"]),
        "--",
        "authored.json",
      ],
      code,
    );

const machineCommand = ([operation, ...args], requestId) => [
  operation,
  "--ndjson",
  "--request-id",
  requestId,
  ...args,
];

const checkRequests = Object.freeze({
  literal: {
    requestId: "installed-literal-check",
    args: ["check", "--", "--help.json"],
  },
  selected: {
    requestId: "installed-selected-check",
    args: ["check", "--", "authored.json"],
  },
  raw: {
    requestId: "installed-raw-check",
    args: ["check", "--stdin", "--raw", "--stdin-filepath", "virtual.json"],
  },
  virtual: {
    requestId: "installed-virtual-check",
    args: ["check", "--stdin", "--stdin-filepath", "authored.json"],
  },
  repository: { requestId: "installed-default-check", args: ["check"] },
});

const compactInput = '{"label":"e\\u0301"}';
const formattedInput = '{\n  "label": "e\\u0301"\n}\n';
const normalizedInput = '{\n  "label": "é"\n}\n';
const bulkProfiles = new Map([
  [compactInput, "compact-nfc"],
  [formattedInput, "formatted-nfc"],
]);
const bulkSteps = Object.freeze([
  {
    operation: "check",
    requestId: "installed-bulk-before",
    input: compactInput,
    exit: 1,
  },
  {
    operation: "format",
    requestId: "installed-bulk-format",
    input: compactInput,
    output: formattedInput,
    exit: 0,
  },
  {
    operation: "check",
    requestId: "installed-bulk-between",
    input: formattedInput,
    exit: 1,
  },
  {
    operation: "normalize",
    requestId: "installed-bulk-normalize",
    input: formattedInput,
    output: normalizedInput,
    exit: 0,
  },
  {
    operation: "check",
    requestId: "installed-bulk-after",
    input: normalizedInput,
    exit: 0,
  },
]);

const bulkArgs = ({ operation, requestId, output }) =>
  machineCommand(
    [
      operation,
      ...(output === undefined ? [] : ["--write"]),
      "--all",
      "--root",
      ".",
    ],
    requestId,
  );
const checkArgs = ({ args, requestId }) => machineCommand(args, requestId);

const selectedTerminal = {
  type: "selection-terminal",
  selectedSourceCount: "1",
  completedSourceCount: "1",
  complete: true,
  contractSatisfied: true,
  qualityPassed: true,
  diagnosticsComplete: true,
};

const formatPreviewRequestId = "installed-format-preview";
const formatPreviewArgs = [
  "format",
  "--root",
  ".",
  "--dry-run",
  "--ndjson",
  "--request-id",
  formatPreviewRequestId,
  "--",
  "authored.json",
];

export const MINIMAL_CLI_COMMANDS = Object.freeze([
  command(["--version"], 0),
  command(["--version"], 0, "json-quality-qualify-git"),
  command(["--help"], 0),
  command(["format", "--help"], 0),
  command(["format", "--root", ".", "--", "authored.json"], 2),
  command(["normalize", "--root", ".", "--", "authored.json"], 2),
  command(["check", "--"], 2),
  command(["format", "--write", "--"], 2),
  command(["normalize", "--dry-run", "--"], 2),
  command(checkArgs(checkRequests.literal), 0),
  command(formatPreviewArgs, 0),
  command(checkArgs(checkRequests.selected), 0),
  checkCommand(1),
  command(
    ["format", "--dry-run", "--preflight=repository", "--", "authored.json"],
    1,
  ),
  command(
    ["format", "--stdin", "--raw", "--stdin-filepath", "virtual.json"],
    0,
  ),
  command(
    ["normalize", "--stdin", "--raw", "--stdin-filepath", "virtual.json"],
    0,
  ),
  command(checkArgs(checkRequests.raw), 0),
  command(checkArgs(checkRequests.virtual), 0),
  command(
    ["format", "--stdin", "--root", ".", "--stdin-filepath", "authored.json"],
    0,
  ),
  command(
    [
      "format",
      "--stdin",
      "--root",
      ".",
      "--stdin-filepath",
      "package-lock.json",
    ],
    2,
  ),
  checkCommand(0),
  checkCommand(1),
  rewriteCommand("format", 0),
  checkCommand(0),
  checkCommand(1),
  rewriteCommand("normalize", 0, ["--dry-run"]),
  rewriteCommand("normalize", 0),
  checkCommand(0),
  ...[
    ["format", "normalize"],
    ["normalize", "format"],
  ].flatMap(([first, second]) => [
    checkCommand(1),
    rewriteCommand(first, 0),
    checkCommand(1),
    rewriteCommand(second, 0),
    checkCommand(0, false),
  ]),
  rewriteCommand("normalize", 1),
  checkCommand(1),
  rewriteCommand("format", 1),
  command(["format", "--write", "--root", ".", "--", "package-lock.json"], 2),
  checkCommand(0),
  rewriteCommand("normalize", 2),
  checkCommand(0, false),
  command(checkArgs(checkRequests.repository), 0),
  ...bulkSteps.map((step) => command(bulkArgs(step), step.exit)),
  command(["check", "--json"], 2),
  command(["check-files", "--", "authored.json"], 2),
  command(["check-source"], 2),
  command(["source"], 2),
]);

/** Admit the maintained main-binary corpus before installation or native work.
 * Exit 2 can be an intentional argument refusal or a later operational refusal.
 * Other expected exits must pass the real CLI's argument admission first. */
export function checkMinimalCliCommands(commands = MINIMAL_CLI_COMMANDS) {
  for (const { argv, exitCode } of commands) {
    if (argv[3] !== "json-quality") continue;
    try {
      discoverCli(argv.slice(4));
    } catch (cause) {
      if (exitCode !== 2)
        throw new Error(
          `Installed qualification command is no longer admitted: ${argv.join(" ")}`,
          { cause },
        );
    }
  }
}

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

const byteIdentity = ([path, bytes]) => ({
  path,
  sha256: digest(bytes),
  byteLength: String(Buffer.byteLength(bytes)),
});

const presentationFinding = {
  phase: "presentation",
  messageId: "format-contract",
  ruleId: null,
  line: "1",
  column: "1",
  endColumn: "1",
};
const nfcFinding = (line, column, endColumn) => ({
  phase: "lint",
  messageId: "unnormalized",
  ruleId: "json-quality/nfc-strings",
  line,
  column,
  endColumn,
});
const fixtureFindings = {
  clean: [],
  presentation: [presentationFinding],
  "compact-nfc": [presentationFinding, nfcFinding("1", "10", "19")],
  "formatted-nfc": [nfcFinding("2", "12", "21")],
  syntax: [
    {
      phase: "syntax",
      messageId: "syntax",
      ruleId: null,
      line: "1",
      column: "2",
      endColumn: "2",
    },
  ],
};

/** Fixed fixtures default to a clean assessment. Only fixture specifications
 * select a finding profile, never the received source or aggregate verdict. */
export function verifyInstalledFixtureAssessments(events, sources, candidates) {
  assert.ok(
    !events.some((event) => event.type === "nfc-key-collision-risk"),
    "Installed CLI observed an unexpected fixture diagnostic",
  );
  const findings = events.filter((event) => event.type === "finding");
  let nextFinding = 0;
  const assessment = (scope, [path, , profile = "clean"]) => {
    assert.ok(
      Object.hasOwn(fixtureFindings, profile),
      `Unknown fixture assessment for ${path}`,
    );
    const expected = fixtureFindings[profile];
    const parsed = profile !== "syntax";
    const clean = expected.length === 0;
    const nativeLines = expected.map(
      ({ phase, messageId, ruleId, line, column, endColumn }) => {
        const observed = findings[nextFinding++];
        assert.ok(
          observed,
          "Installed CLI observed different fixture findings",
        );
        const {
          path: observedPath,
          scope: observedScope,
          severity,
          phase: observedPhase,
          messageId: observedMessage,
          ruleId: observedRule,
          line: observedLine,
          column: observedColumn,
          endLine,
          endColumn: observedEndColumn,
          record,
        } = observed;
        assert.deepEqual(
          [
            observedPath,
            observedScope ?? "source",
            severity,
            observedPhase,
            observedMessage,
            observedRule,
            observedLine,
            observedColumn,
            endLine,
            observedEndColumn,
            record,
          ],
          [
            path,
            scope,
            "error",
            phase,
            messageId,
            ruleId,
            line,
            column,
            line,
            endColumn,
            undefined,
          ],
          "Installed CLI observed different fixture findings",
        );
        let value = "0";
        let args = {};
        if (phase === "lint") {
          const argument = observed.arguments?.value;
          const reference = observed.value;
          const id = /:value:([1-9][0-9]*)$/u.exec(reference?.referenceId);
          assert.ok(
            id &&
              reference.kind === "value" &&
              (reference.valueKind === undefined ||
                reference.valueKind === "string") &&
              argument?.representation === "decoded-utf8" &&
              argument.reference?.kind === "value" &&
              argument.reference.referenceId === reference.referenceId &&
              (argument.reference.valueKind === undefined ||
                argument.reference.valueKind === "string"),
            "Installed CLI observed different fixture findings",
          );
          assert.deepEqual(Object.keys(observed.arguments), ["value"]);
          assert.deepEqual(Object.keys(argument).sort(), [
            "reference",
            "representation",
          ]);
          value = id[1];
          args = { value: { id: value, representation: "decoded-utf8" } };
        } else {
          assert.equal(observed.value, null);
          assert.deepEqual(observed.arguments, {});
        }
        // SourceOutcome hashes the ordered native record before projection.
        // The numeric value ID is the only transient field in these findings.
        return (
          JSON.stringify({
            type: "finding",
            severity: "error",
            value,
            phase,
            messageId,
            line,
            column,
            endLine: line,
            endColumn,
            arguments: args,
            ruleId,
          }) + "\n"
        );
      },
    );
    return {
      path,
      scope,
      parserComplete: parsed,
      rulesComplete: true,
      semanticRulesApplicable: parsed,
      presentationSelected: true,
      presentationChecked: parsed,
      diagnosticsComplete: true,
      domainAdmission: "unassessed",
      qualityPassed: clean,
      expectedMatched: null,
      contractSatisfied: clean,
      formatEligible: clean || profile === "formatted-nfc",
      normalizeEligible: clean || profile === "presentation",
      findingCount: String(expected.length),
      diagnosticSha256: digest(nativeLines.join("")),
    };
  };
  const expected = [
    ...sources.map((source) => assessment("source", source)),
    ...candidates.map((candidate) => assessment("candidate", candidate)),
  ];
  assert.equal(
    nextFinding,
    findings.length,
    "Installed CLI observed different fixture findings",
  );
  assert.deepEqual(
    events
      .filter((event) => event.type === "terminal")
      .map((event) =>
        Object.fromEntries(
          Object.keys(expected[0]).map((key) => [
            key,
            key === "scope" ? (event.scope ?? "source") : event[key],
          ]),
        ),
      ),
    expected,
    "Installed CLI observed different fixture source assessments",
  );
}

/** Validate a complete installed stream against the known fixture, never against its self-report. */
export function readInstalledCliEvidence(
  result,
  request,
  {
    versions,
    defaultPolicySha256,
    coreSourceInputsSha256,
    nativeVersions,
    sources,
    terminal: expected,
    candidates = [],
    writes = [],
  },
) {
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.stderr, "");
  assert.ok(
    result.stdout.endsWith("\n"),
    "Installed CLI stream is missing its final line ending",
  );
  const events = result.stdout
    .slice(0, -1)
    .split("\n")
    .map((line) => JSON.parse(line));
  const opening = events[0];
  const originalIdentities = sources.map(byteIdentity);
  assert.match(coreSourceInputsSha256, /^[a-f0-9]{64}$/u);
  const scope = {
    kind: request.kind,
    policy: request.policy,
    completeRepositoryCheck:
      request.kind === "repository" && request.operation === "check",
  };
  const observer = commandEvidence({
    ...request,
    cohortVersion: versions.cohortVersion,
    ...(request.kind === "stdin"
      ? {
          stdinIdentity: () => originalIdentities[0],
          stdinFormat: "json",
          stdinNormalization: "NFC",
        }
      : {}),
  });
  for (const event of events) {
    assert.equal(event.schemaVersion, versions.eventSchemaVersion);
    if (event.operationScope !== undefined)
      assert.deepEqual(event.operationScope, scope);
    observer.accept(event);
    if (
      event.coreSourceInputsSha256 !== undefined ||
      (event === opening && request.policy !== "explicit-contract")
    )
      assert.equal(
        event.coreSourceInputsSha256,
        coreSourceInputsSha256,
        "Installed CLI observed a different verified native component",
      );
    for (const field of ["icuVersion", "unicodeVersion"])
      if (event[field] !== undefined)
        assert.equal(
          event[field],
          nativeVersions?.[field],
          "Installed CLI observed a different verified native version: " +
            field,
        );
  }
  const terminal = observer.finish({ status: result.status, complete: true });
  if (request.policy === "repository") {
    assertInstalledPolicyDigest(opening, defaultPolicySha256);
    assert.deepEqual(
      opening.configurationOrigin,
      {
        kind: "repository-absence",
        path: ".json-quality.json",
      },
      "Installed CLI observed different frozen policy provenance",
    );
    assert.equal(opening.configurationBytesSha256, undefined);
    assert.equal(opening.configurationByteLength, undefined);
    assert.equal(Object.hasOwn(opening, "policySha256"), false);
    assert.match(versions.policyInputsSha256, /^[a-f0-9]{64}$/u);
    assert.equal(
      opening.policyInputsSha256,
      versions.policyInputsSha256,
      "Installed CLI observed different frozen policy inputs",
    );
  }
  for (const [field, value] of Object.entries(expected))
    assert.deepEqual(
      terminal[field],
      value,
      "Installed CLI terminal differs at " + field,
    );
  const sourceIdentities = (candidate) =>
    events
      .filter(
        (event) =>
          event.type === "source" &&
          (event.scope === "candidate") === candidate,
      )
      .map(({ path, source }) => ({
        path,
        sha256: source.sha256,
        byteLength: source.byteLength,
      }));
  assert.deepEqual(
    sourceIdentities(false),
    originalIdentities,
    "Installed CLI checked different inputs",
  );
  assert.deepEqual(
    sourceIdentities(true),
    candidates.map(byteIdentity),
    "Installed CLI selected different candidates",
  );
  verifyInstalledFixtureAssessments(events, sources, candidates);
  assert.deepEqual(
    events
      .filter((event) => event.type === "written")
      .map(({ path, sha256, byteLength }) => ({ path, sha256, byteLength })),
    writes.map(byteIdentity),
    "Installed CLI recorded different writes",
  );
  if (request.kind === "repository") {
    const checked = events.find((event) => event.type === "execution-terminal");
    assert.equal(checked.inventoryMemberCount, String(sources.length));
    assert.equal(checked.excludedSourceCount, "0");
    assert.equal(checked.prunedDirectoryCount, "0");
  }
  return { opening, events };
}

export function assertInstalledPolicyDigest(
  execution,
  expectedDefaultPolicySha256,
) {
  assert.equal(
    execution.defaultPolicySha256,
    expectedDefaultPolicySha256,
    "CLI execution used a different packaged default policy",
  );
}

/** The packed SDK emits only the two trusted-adapter downgrades on stdout. */
export function verifyInstalledDowngradeRefusals(stdout, suffix = "") {
  assert.ok(
    stdout.endsWith("\n"),
    "Installed downgrade evidence is missing its final line ending",
  );
  const refusals = stdout
    .slice(0, -1)
    .split("\n")
    .map((line) => JSON.parse(line));
  for (const refusal of refusals)
    assert.equal(
      validateJsonQualityEvent(refusal),
      true,
      "Invalid installed downgrade refusal",
    );
  const observations = refusals.map(
    ({ requestId, type, operation, code, operationScope }) => ({
      requestId,
      type,
      operation,
      code,
      operationScope,
    }),
  );
  assert.deepEqual(
    observations,
    [
      {
        requestId: "packed-downgrade-selected" + suffix,
        type: "failure",
        operation: "check",
        code: "trusted-scope-required",
        operationScope: {
          kind: "selected-files",
          policy: "repository",
          completeRepositoryCheck: false,
        },
      },
      {
        requestId: "packed-downgrade-raw" + suffix,
        type: "failure",
        operation: "check",
        code: "trusted-scope-required",
        operationScope: {
          kind: "stdin",
          policy: "explicit-contract",
          completeRepositoryCheck: false,
        },
      },
    ],
    "Installed downgrade refusal differs from the requested check scope",
  );
  return observations;
}

const gitPolicyPath = ".json-quality.json";
const gitValuePath = "consumer-qualification-value.json";

/** Verify the two independently known Git inputs before retaining any report events. */
export function verifyInstalledGitResult(
  result,
  {
    root,
    qualification,
    policyBytes,
    input,
    requestId,
    expected,
    versions,
    coreSourceInputsSha256,
    defaultPolicySha256,
  },
) {
  assert.equal(result.status, expected, result.stderr + result.stdout);
  assert.ok(typeof root === "string" && root.length > 0);
  const passed = expected === 0;
  const { opening, events } = readInstalledCliEvidence(
    result,
    {
      operation: "qualify-git",
      kind: "immutable-git-json",
      policy: "trusted-git",
      requestId,
      qualification,
    },
    {
      versions,
      coreSourceInputsSha256,
      sources: [
        [gitPolicyPath, policyBytes],
        [gitValuePath, input, passed ? "clean" : "syntax"],
      ],
      terminal: {
        type: "execution-terminal",
        qualification,
        inventoryComplete: true,
        linkedExpectationsComplete: true,
        sourceObservationsComplete: true,
        diagnosticsComplete: true,
        domainComplete: false,
        inventoryMemberCount: "2",
        excludedSourceCount: "0",
        prunedDirectoryCount: "0",
        qualityPassed: passed,
        contractSatisfied: passed,
      },
    },
  );
  for (const event of events)
    assert.equal(
      event.root,
      undefined,
      "Installed Git evidence must not expose a fixture root",
    );
  assert.deepEqual(opening.qualification, qualification);
  assert.deepEqual(opening.configurationOrigin, {
    kind: "git-blob",
    path: gitPolicyPath,
    commitId: qualification.trustedCommitId,
    blobId: qualification.trustedPolicyBlobId,
  });
  assert.equal(opening.configurationBytesSha256, digest(policyBytes));
  assert.equal(
    opening.configurationByteLength,
    String(Buffer.byteLength(policyBytes)),
  );
  assertInstalledPolicyDigest(opening, defaultPolicySha256);
  assert.equal(
    policyInputsDigest(versions.cohortVersion, {
      configurationOrigin: { kind: "repository-absence", path: gitPolicyPath },
      defaultPolicySha256,
      policyResolverInputsSha256: opening.policyResolverInputsSha256,
    }),
    versions.policyInputsSha256,
    "Installed Git qualification observed a different frozen policy resolver",
  );
  for (const event of events)
    if (event.type === "terminal")
      assert.equal(event.linkedExpectationsComplete, false);
  return events;
}

/** Exercise the real installed qualifier with independent detached fixture objects. */
export function qualifyInstalledGit({
  root,
  context,
  phase,
  packageRoot,
  policyBytes,
  versions,
  coreSourceInputsSha256,
  defaultPolicySha256,
  entrySha256,
}) {
  assert.deepEqual(readFileSync(join(root, gitPolicyPath)), policyBytes);
  // Use only an alternate index and unreferenced Git objects in this disposable
  // repo. Suppress inherited Git locations, configuration and signing defaults.
  const observation = randomUUID();
  const index = join(root, ".git", "consumer-qualification-" + observation);
  const environment = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !/^GIT_/iu.test(name)),
    ),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
    GIT_AUTHOR_NAME: "Package fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Package fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  const git = (args, { input, alternate = false } = {}) =>
    execFileSync("git", ["-C", root, ...args], {
      input,
      encoding: "utf8",
      env: alternate ? { ...environment, GIT_INDEX_FILE: index } : environment,
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 262144,
    }).trim();
  const hashObject = (input) =>
    git(["hash-object", "-w", "--stdin"], { input });
  const add = (name, oid) =>
    git(["update-index", "--add", "--cacheinfo", "100644", oid, name], {
      alternate: true,
    });
  const commit = (text) =>
    git([
      "commit-tree",
      git(["write-tree"], { alternate: true }),
      "--no-gpg-sign",
      "-m",
      text + " " + observation,
    ]);
  const refs = () => git(["for-each-ref", "--format=%(refname) %(objectname)"]);
  const refsBefore = refs();
  const headBefore = git(["symbolic-ref", "HEAD"]);
  const indexBefore = git(["ls-files", "--stage"]);
  const bin = JSON.parse(readFileSync(join(packageRoot, "package.json"))).bin[
    "json-quality-qualify-git"
  ];
  assert.equal(bin, "src/qualification-cli.js");
  const entry = join(packageRoot, bin);
  assert.equal(
    digest(readFileSync(entry)),
    entrySha256,
    "Installed Git qualification entry differs from frozen archive",
  );
  const policyBlob = hashObject(policyBytes);
  const observations = [];
  const good = Buffer.from('{\n  "value": 1.00\n}\n');
  const bad = Buffer.from("{");
  let workingCreated = false;
  try {
    add(gitPolicyPath, policyBlob);
    add(gitValuePath, hashObject(Buffer.from("0\n")));
    const trusted = commit("trusted immutable fixture");
    add(gitValuePath, hashObject(good));
    const candidate = commit("valid immutable fixture");
    add(gitValuePath, hashObject(bad));
    const broken = commit("invalid immutable fixture");
    const commits = [trusted, candidate, broken];
    for (const oid of commits) assert.match(oid, /^[a-f0-9]{40}$/u);
    assert.equal(new Set(commits).size, commits.length);
    // Valid committed data must still pass beside invalid working bytes at the
    // same physical path. All three Git commits contain synthetic JSON only.
    writeFileSync(join(root, gitValuePath), bad, { flag: "wx" });
    workingCreated = true;
    for (const [oid, input, expected] of [
      [candidate, good, 0],
      [broken, bad, 1],
    ]) {
      const requestId = gitRequestId(context, phase, expected, trusted, oid);
      const argv = [
        "--trusted-root",
        root,
        "--candidate-root",
        root,
        "--trusted-commit-id",
        trusted,
        "--candidate-commit-id",
        oid,
        "--request-id",
        requestId,
      ];
      const result = spawnSync(process.execPath, [entry, ...argv], {
        cwd: root,
        env: Object.fromEntries(
          Object.entries(environment).filter(
            ([name]) => !/^JSON_QUALITY_/iu.test(name),
          ),
        ),
        encoding: "utf8",
        timeout: 15000,
        maxBuffer: 2097152,
        windowsHide: true,
      });

      verifyInstalledGitResult(result, {
        root: realpathSync(root),
        qualification: {
          trustedCommitId: trusted,
          candidateCommitId: oid,
          trustedPolicyBlobId: policyBlob,
          scope: "immutable-git-json",
        },
        policyBytes,
        input,
        requestId,
        expected,
        versions,
        coreSourceInputsSha256,
        defaultPolicySha256,
      });
      observations.push({
        argv: argv.map((value) => (value === root ? "<fixture>" : value)),
        exitCode: result.status,
        stdout: result.stdout,
      });
    }
    assert.deepEqual(readFileSync(join(root, gitValuePath)), bad);
    assert.deepEqual(readFileSync(join(root, gitPolicyPath)), policyBytes);
  } finally {
    rmSync(index, { force: true });
    if (workingCreated) rmSync(join(root, gitValuePath));
  }
  assert.equal(git(["ls-files", "--stage"]), indexBefore);
  assert.equal(refs(), refsBefore);
  assert.equal(git(["symbolic-ref", "HEAD"]), headBefore);
  return observations;
}

/** Run from the graph root whose npm-generated lock is part of discovery. */
export function qualifyMinimalCli({
  root,
  npmCliPath,
  env,
  timeout,
  packageVersion,
  versions,
  coreSourceInputsSha256,
  nativeVersions,
}) {
  const metadataBytes = readFileSync(join(root, "package.json")),
    metadata = JSON.parse(metadataBytes),
    installed = join(root, "node_modules", ...name.split("/")),
    installedMetadata = JSON.parse(
      readFileSync(join(installed, "package.json")),
    ),
    bin = join(
      root,
      "node_modules",
      ".bin",
      process.platform === "win32" ? "json-quality.cmd" : "json-quality",
    );
  assert.deepEqual(
    Object.keys(metadata).sort(),
    ["devDependencies", "name", "private", "version"].sort(),
  );
  assert.deepEqual(Object.keys(metadata.devDependencies), [name]);
  assert.equal(installedMetadata.version, packageVersion);
  assert.equal(installedMetadata.bin["json-quality"], "src/cli.js");
  assert.equal(
    installedMetadata.bin["json-quality-qualify-git"],
    "src/qualification-cli.js",
  );
  assert.equal(
    Object.hasOwn(installedMetadata.bin, "json-quality-qualify"),
    false,
  );
  assert.ok(existsSync(bin));
  if (process.platform === "win32")
    assert.match(
      readFileSync(bin, "utf8"),
      /@hadden-industries[\\/]json-quality[\\/]src[\\/]cli\.js/u,
    );
  else
    assert.equal(
      realpathSync(bin),
      realpathSync(join(installed, "src", "cli.js")),
    );
  assert.equal(existsSync(join(root, ".json-quality.json")), false);
  assert.equal(existsSync(join(root, "node_modules", "eslint")), false);
  const defaultPolicySha256 = digest(
      readFileSync(
        join(installed, "assets", "default-json-quality-policy.json"),
      ),
    ),
    lockBytes = readFileSync(join(root, "package-lock.json")),
    authored = join(root, "authored.json"),
    policy = join(root, ".json-quality.json"),
    cases = [],
    commands = [];
  const run = (args, expected, { input, binary = "json-quality" } = {}) => {
    checkMinimalCliCommands([command(args, expected, binary)]);
    const result = spawnSync(
      process.execPath,
      [
        npmCliPath,
        "exec",
        "--offline",
        "--yes=false",
        "--registry=https://registry.npmjs.org/",
        "--",
        binary,
        ...args,
      ],
      {
        cwd: root,
        env: { ...env, NPM_CONFIG_UPDATE_NOTIFIER: "false" },
        windowsHide: true,
        encoding: "utf8",
        timeout,
        maxBuffer: 2097152,
        input,
      },
    );
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    assert.equal(
      result.status,
      expected,
      `${args.join(" ")}\n${result.stderr}\n${result.stdout}`,
    );
    assert.deepEqual(readFileSync(join(root, "package-lock.json")), lockBytes);
    commands.push({
      argv: ["npm", "exec", "--", binary, ...args],
      exitCode: result.status,
    });
    return result;
  };
  const check = (code) => run(["check", "--root", "."], code);
  const rewrite = (operation, code, extra = []) =>
    run(
      [
        operation,
        "--root",
        ".",
        ...(extra.length ? extra : ["--write"]),
        "--",
        "authored.json",
      ],
      code,
    );
  const prepare = (text) => writeFileSync(authored, text);
  const observedRoot = realpathSync(root);
  const repositorySources = (text) => [
    ["authored.json", text, bulkProfiles.get(text)],
    ["package-lock.json", lockBytes],
    ["package.json", metadataBytes],
  ];
  const checkedRepository = (qualityPassed) => ({
    type: "execution-terminal",
    qualityPassed,
    contractSatisfied: qualityPassed,
    diagnosticsComplete: true,
    sourceObservationsComplete: true,
  });
  const prove = (args, exitCode, request, evidence, input) => {
    const policyAware = request.policy === "repository";
    if (policyAware) assert.equal(existsSync(policy), false);
    const result = run(args, exitCode, { input });
    if (policyAware) assert.equal(existsSync(policy), false);
    return readInstalledCliEvidence(result, request, {
      versions,
      defaultPolicySha256,
      coreSourceInputsSha256,
      nativeVersions,
      ...evidence,
    });
  };
  const proveCheck = (
    probe,
    { kind, policy = "repository", sources, terminal, input },
  ) =>
    prove(
      checkArgs(probe),
      0,
      {
        operation: "check",
        requestId: probe.requestId,
        kind,
        policy,
        root: policy === "repository" ? observedRoot : undefined,
        stdinPath: kind === "stdin" ? sources[0][0] : undefined,
        files:
          kind === "selected-files" ? sources.map(([path]) => path) : undefined,
      },
      { sources, terminal },
      input,
    );
  try {
    for (const binary of ["json-quality", "json-quality-qualify-git"])
      assert.equal(
        run(["--version"], 0, { binary }).stdout,
        `${packageVersion}\n`,
      );
    const rootHelp = run(["--help"], 0).stdout;
    const formatHelp = run(["format", "--help"], 0).stdout;
    assert.notEqual(formatHelp, rootHelp);
    assert.match(formatHelp, /--write/u);
    assert.match(formatHelp, /--dry-run/u);
    cases.push("version-and-contextual-help");
    const previewInput = '{"n":1.00}';
    prepare(previewInput);
    const original = readFileSync(authored);
    for (const verb of ["format", "normalize"]) {
      run([verb, "--root", ".", "--", "authored.json"], 2);
      assert.deepEqual(readFileSync(authored), original);
    }
    for (const args of [
      ["check", "--"],
      ["format", "--write", "--"],
      ["normalize", "--dry-run", "--"],
    ]) {
      run(args, 2);
      assert.deepEqual(readFileSync(authored), original);
    }
    const literal = join(root, "--help.json");
    writeFileSync(literal, "{}\n", { flag: "wx" });
    try {
      proveCheck(checkRequests.literal, {
        kind: "selected-files",
        sources: [["--help.json", "{}\n"]],
        terminal: {
          ...selectedTerminal,
          inputKind: "physical",
          sourceObservationsComplete: true,
        },
      });
    } finally {
      rmSync(literal);
    }
    cases.push("explicit-write-mode-required");
    prove(
      formatPreviewArgs,
      0,
      {
        operation: "format",
        requestId: formatPreviewRequestId,
        kind: "selected-files",
        policy: "repository",
        root: observedRoot,
        selectionBasis: "named",
        dryRun: true,
        files: ["authored.json"],
      },
      {
        sources: [["authored.json", previewInput, "presentation"]],
        candidates: [["authored.json", '{\n  "n": 1.00\n}\n']],
        terminal: {
          type: "format-preview-terminal",
          complete: true,
          preflightComplete: true,
          sourceObservationsComplete: true,
          qualityPassed: true,
          selectedPathCount: "1",
          changedPathCount: "1",
        },
      },
    );
    assert.deepEqual(readFileSync(authored), original);
    cases.push("format-preview-zero-writes");
    prepare("{}\n");
    const peer = join(root, "invalid-peer.json");
    writeFileSync(peer, '{"broken":');
    try {
      proveCheck(checkRequests.selected, {
        kind: "selected-files",
        sources: [["authored.json", "{}\n"]],
        terminal: {
          ...selectedTerminal,
          inputKind: "physical",
          sourceObservationsComplete: true,
        },
      });
      check(1);
      run(
        [
          "format",
          "--dry-run",
          "--preflight=repository",
          "--",
          "authored.json",
        ],
        1,
      );
      assert.equal(readFileSync(peer, "utf8"), '{"broken":');
      assert.equal(readFileSync(authored, "utf8"), "{}\n");
    } finally {
      rmSync(peer);
    }
    cases.push("selected-check-beside-invalid-peer");
    assert.equal(
      run(
        ["format", "--stdin", "--raw", "--stdin-filepath", "virtual.json"],
        0,
        {
          input: '{"n":1.00,"label":"e\\u0301"}',
        },
      ).stdout,
      '{\n  "n": 1.00,\n  "label": "e\\u0301"\n}\n',
    );
    assert.equal(
      run(
        ["normalize", "--stdin", "--raw", "--stdin-filepath", "virtual.json"],
        0,
        {
          input: '{"n":1.00,"label":"e\\u0301"}',
        },
      ).stdout,
      '{"n":1.00,"label":"é"}',
    );
    const rawInput = '{\n  "raw": true\n}\n';
    proveCheck(checkRequests.raw, {
      kind: "stdin",
      policy: "explicit-contract",
      input: rawInput,
      sources: [["virtual.json", rawInput]],
      terminal: {
        type: "terminal",
        contractSatisfied: true,
        diagnosticsComplete: true,
        qualityPassed: true,
        parserComplete: true,
      },
    });
    assert.equal(readFileSync(authored, "utf8"), "{}\n");
    assert.equal(existsSync(join(root, "virtual.json")), false);
    cases.push("raw-stdin-transforms-and-check");
    const virtualInput = '{\n  "virtual": true\n}\n';
    proveCheck(checkRequests.virtual, {
      kind: "stdin",
      input: virtualInput,
      sources: [["authored.json", virtualInput]],
      terminal: {
        ...selectedTerminal,
        inputKind: "stdin",
        inputComplete: true,
        sourceObservationsComplete: undefined,
      },
    });
    assert.equal(
      run(
        [
          "format",
          "--stdin",
          "--root",
          ".",
          "--stdin-filepath",
          "authored.json",
        ],
        0,
        { input: '{"n":1.00}' },
      ).stdout,
      '{\n  "n": 1.00\n}\n',
    );
    assert.equal(
      run(
        [
          "format",
          "--stdin",
          "--root",
          ".",
          "--stdin-filepath",
          "package-lock.json",
        ],
        2,
        { input: "{}\n" },
      ).stdout,
      "",
    );
    assert.equal(readFileSync(authored, "utf8"), "{}\n");
    assert.deepEqual(readFileSync(join(root, "package-lock.json")), lockBytes);
    cases.push("policy-aware-virtual-input");
    prepare("{}\n");
    check(0);
    cases.push("satisfied-with-generated-lock");
    prepare('{"label":"café"}');
    check(1);
    rewrite("format", 0);
    check(0);
    cases.push("presentation-only-format");
    prepare('{\n  "label": "e\\u0301"\n}\n');
    check(1);
    const previewBefore = readFileSync(authored);
    rewrite("normalize", 0, ["--dry-run"]);
    assert.deepEqual(readFileSync(authored), previewBefore);
    rewrite("normalize", 0);
    check(0);
    cases.push("nfc-only-normalize", "zero-write-preview");
    for (const order of [
      ["format", "normalize"],
      ["normalize", "format"],
    ]) {
      prepare('{"label":"e\\u0301"}');
      check(1);
      rewrite(order[0], 0);
      check(1);
      rewrite(order[1], 0);
      run(["check"], 0);
      cases.push(`mixed-${order.join("-then-")}`);
    }
    prepare('{"é":1,"e\\u0301":2}');
    const collision = readFileSync(authored);
    rewrite("normalize", 1);
    assert.deepEqual(readFileSync(authored), collision);
    cases.push("canonical-key-collision-refusal");
    prepare('{"broken":');
    const invalid = readFileSync(authored);
    check(1);
    rewrite("format", 1);
    assert.deepEqual(readFileSync(authored), invalid);
    cases.push("invalid-source-zero-writes");
    prepare("{}\n");
    run(["format", "--write", "--root", ".", "--", "package-lock.json"], 2);
    cases.push("generated-lock-write-protected");
    writeFileSync(
      policy,
      '{\n  "schemaVersion": 4,\n  "defaults": {\n    "normalization": "preserve"\n  }\n}\n',
    );
    prepare('{\n  "label": "e\\u0301"\n}\n');
    check(0);
    const preserved = readFileSync(authored);
    rewrite("normalize", 2);
    assert.deepEqual(readFileSync(authored), preserved);
    cases.push("sparse-global-preserve");
    rmSync(policy);
    prepare("{}\n");
    run(["check"], 0);
    const { opening: execution } = proveCheck(checkRequests.repository, {
      kind: "repository",
      sources: repositorySources("{}\n"),
      terminal: checkedRepository(true),
    });
    cases.push("ndjson-current-cohort");
    prepare(compactInput);
    for (const step of bulkSteps) {
      const { operation, requestId, input, output, exit } = step;
      const writes = output !== undefined;
      const terminal = writes
        ? {
            type: "write-terminal",
            complete: true,
            writesComplete: true,
            preflightComplete: true,
            sourceObservationsComplete: true,
            qualityPassed: operation === "normalize",
            selectedPathCount: "2",
            changedPathCount: "1",
            writtenPathCount: "1",
            skippedPathCounts: {
              protected: "1",
              ignored: "0",
              preserved: "0",
              stream: "0",
              nonphysical: "0",
            },
          }
        : checkedRepository(exit === 0);
      prove(
        bulkArgs(step),
        exit,
        {
          operation,
          requestId,
          kind: "repository",
          policy: "repository",
          root: observedRoot,
          selectionBasis: writes ? "all" : undefined,
        },
        {
          sources: repositorySources(input),
          terminal,
          candidates: writes
            ? [
                ["authored.json", output, bulkProfiles.get(output)],
                ["package.json", metadataBytes],
              ]
            : [],
          writes: writes ? [["authored.json", output]] : [],
        },
      );
      for (const [path, bytes] of repositorySources(output ?? input))
        assert.deepEqual(
          readFileSync(join(root, path)),
          Buffer.from(bytes),
          "Installed bulk command changed unexpected bytes: " + path,
        );
    }
    cases.push("explicit-repository-controls");
    run(["check", "--json"], 2);
    run(["check-files", "--", "authored.json"], 2);
    run(["check-source"], 2);
    run(["source"], 2);
    cases.push("retired-cli-name-refusal");
    assert.deepEqual(cases, MINIMAL_CLI_CASES);
    assert.deepEqual(commands, MINIMAL_CLI_COMMANDS);
    const cohort = JSON.parse(
      readFileSync(join(installed, "schemas", "contract-cohort.json")),
    );
    assert.equal(cohort.cohortVersion, versions.cohortVersion);
    assert.equal(cohort.eventSchemaVersion, versions.eventSchemaVersion);
    return {
      status: "passed",
      packageVersion,
      cohortVersion: cohort.cohortVersion,
      eventSchemaVersion: execution.schemaVersion,
      policy: "package-defaults",
      defaultPolicySha256,
      policyInputsSha256: execution.policyInputsSha256,
      command: "npm exec -- json-quality",
      cases,
      commands,
      generatedLockSha256: digest(lockBytes),
    };
  } finally {
    if (existsSync(policy)) rmSync(policy);
  }
}
