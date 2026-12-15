// SPDX-License-Identifier: AGPL-3.0-only
// Copied byte-for-byte into the transported consumer; imports resolve there.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  writeFileSync,
  writeSync,
  readFileSync,
  mkdirSync,
  rmSync,
  rmdirSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import * as api from "@hadden-industries/json-quality";
import plugin from "@hadden-industries/json-quality/eslint";
import configuration from "@hadden-industries/json-quality/configuration-schema" with { type: "json" };
import effectivePolicy from "@hadden-industries/json-quality/effective-policy-schema" with { type: "json" };
import sourceContract from "@hadden-industries/json-quality/source-contract-schema" with { type: "json" };
import eventContract from "@hadden-industries/json-quality/event-schema" with { type: "json" };
import platforms from "@hadden-industries/json-quality/native-platforms" with { type: "json" };
import cohort from "@hadden-industries/json-quality/contract-cohort" with { type: "json" };
import { rewriteReason } from "./rewrite-diagnostic.mjs";

// Flush before entering each check so an abrupt exit still identifies it.
// stdout belongs exclusively to the two trusted refusal events.
function checkpoint(name) {
  if (process.argv[3] === "--trace-checks")
    writeSync(2, "probe:" + name + "\n");
}

checkpoint("exports");
assert.equal(
  platforms[process.platform + "-" + process.arch].directory,
  "native/prebuilt/" + process.platform + "-" + process.arch,
);
for (const [platform, engine] of [
  ["linux-x64", "json-quality-engine.so"],
  ["win32-x64", "json-quality-engine.dll"],
])
  assert.equal(platforms[platform].engine, engine);
assert.equal(cohort.componentSchemaVersion, 5);
const root = process.argv[2],
  policyPath = join(root, ".json-quality.json"),
  original = readFileSync(policyPath),
  policy = JSON.parse(original),
  packageRoot = dirname(
    dirname(
      fileURLToPath(import.meta.resolve("@hadden-industries/json-quality")),
    ),
  ),
  cli = join(packageRoot, "src", "cli.js"),
  pin = (bytes) => ({
    byteLength: String(bytes.length),
    sha256: createHash("sha256").update(bytes).digest("hex"),
  });
async function* stream(...items) {
  yield* items;
}
async function repository(options = {}, operation, rewriteOptions) {
  const session = await api.openJsonRepositorySession({ root, ...options }),
    events = [];
  try {
    for await (const event of session.check()) {
      assert.equal(api.validateJsonQualityEvent(event), true);
      events.push(event);
    }
    if (operation)
      for await (const event of session.rewrite(operation, rewriteOptions)) {
        assert.equal(api.validateJsonQualityEvent(event), true);
        events.push(event);
      }
    return events;
  } finally {
    await session.close();
  }
}

async function checkRequiredAndLinkedSources() {
  const outputDirectory = join(root, "consumer-required-output"),
    output = "consumer-required-output/receipt.json",
    container = "consumer-linked-container.json",
    derived = "consumer-linked-member.json",
    payload = Buffer.from("0\n"),
    requiredOutputs = ["consumer-required-output/*.json"];
  await assert.rejects(
    repository({ requiredOutputs }),
    /Missing required generated JSON: consumer-required-output/u,
  );
  mkdirSync(outputDirectory);
  try {
    writeFileSync(join(root, output), "{}\n");
    const required = await repository({ requiredOutputs });
    assert.equal(required.at(-1).type, "execution-terminal");
    assert.equal(required.at(-1).contractSatisfied, true);
    assert.equal(
      required.find(
        (event) => event.type === "terminal" && event.path === output,
      )?.sourceSha256,
      pin(Buffer.from("{}\n")).sha256,
    );

    let inventories = 0;
    const logicalProviders = [
      {
        definition: {
          id: "consumer-linked",
          minimumDocuments: 1,
          containerPaths: [container],
        },
        inventory() {
          inventories++;
          return stream({
            path: derived,
            containerPath: container,
            pointer: "/payload",
            encoding: "utf8",
            ...pin(payload),
          });
        },
      },
    ];
    const obligations = { root, requiredOutputs, logicalProviders };
    writeFileSync(join(root, container), '{\n  "payload": "0\\n"\n}\n');
    const linked = await repository(obligations);
    assert.equal(inventories, 1);
    const containerSource = linked.find(
      (event) => event.type === "source" && event.path === container,
    );
    const member = linked.find(
      (event) => event.type === "terminal" && event.path === derived,
    );
    assert.equal(linked.at(-1).type, "execution-terminal");
    assert.equal(linked.at(-1).linkedExpectationsComplete, true);
    assert.equal(linked.at(-1).contractSatisfied, true);
    assert.ok(containerSource && member);
    assert.equal(member.sourceSha256, pin(payload).sha256);
    assert.equal(member.contractSatisfied, true);
    assert.equal(member.linkage.encoding, "utf8");
    assert.equal(
      member.linkage.containerSource.referenceId,
      containerSource.source.referenceId,
    );

    // Both invocations must reach their trusted adapter without opening its
    // inventory or claiming a smaller verdict. The caller supplies piped stdin.
    let adapters = 0;
    assert.notEqual(
      process.stdin.isTTY,
      true,
      "Consumer probe requires noninteractive stdin",
    );
    for (const [scope, selector] of [
      ["selected", ["--", container]],
      ["raw", ["--stdin", "--raw"]],
    ]) {
      const code = await api.runJsonQualityCli(
        [
          "check",
          "--ndjson",
          "--request-id",
          "packed-downgrade-" + scope,
          ...selector,
        ],
        () => {
          adapters++;
          return obligations;
        },
      );
      assert.equal(code, 2);
      assert.equal(inventories, 1);
    }
    assert.equal(adapters, 2);

    // Keep length and inventory identity fixed so only the linked bytes differ.
    writeFileSync(join(root, container), '{\n  "payload": "1\\n"\n}\n');
    await assert.rejects(repository(obligations), /source-identity-digest/u);
    assert.equal(inventories, 2);
  } finally {
    rmSync(join(root, container), { force: true });
    rmSync(join(root, output), { force: true });
    rmdirSync(outputDirectory);
  }
}

function checkImmutableQualification() {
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
  const policyBlob = hashObject(original);
  const path = "consumer-qualification-value.json";
  const good = Buffer.from('{\n  "value": 1.00\n}\n');
  let workingCreated = false;
  try {
    add(".json-quality.json", policyBlob);
    add(path, hashObject(Buffer.from("0\n")));
    const trusted = commit("trusted immutable fixture");
    add(path, hashObject(good));
    const candidate = commit("valid immutable fixture");
    add(path, hashObject(Buffer.from("{")));
    const broken = commit("invalid immutable fixture");
    const commits = [trusted, candidate, broken];
    for (const oid of commits) assert.match(oid, /^[a-f0-9]{40}$/u);
    assert.equal(new Set(commits).size, commits.length);
    // Valid committed data must still pass beside invalid working bytes at the
    // same physical path. All three Git commits contain synthetic JSON only.
    writeFileSync(join(root, path), "{", { flag: "wx" });
    workingCreated = true;
    for (const [oid, expected] of [
      [candidate, 0],
      [broken, 1],
    ]) {
      const requestId = "packed-qualification-" + expected;
      const result = spawnSync(
        process.execPath,
        [
          join(packageRoot, bin),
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
        ],
        {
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
        },
      );
      assert.ifError(result.error);
      assert.equal(result.signal, null);
      assert.equal(result.status, expected, result.stderr + result.stdout);
      assert.equal(result.stderr, "");
      const events = result.stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      for (const event of events) {
        assert.equal(api.validateJsonQualityEvent(event), true);
        assert.equal(event.requestId, requestId);
      }
      const opening = events[0],
        terminal = events.at(-1);
      assert.equal(opening.type, "execution");
      assert.deepEqual(opening.qualification, {
        trustedCommitId: trusted,
        candidateCommitId: oid,
        trustedPolicyBlobId: policyBlob,
        scope: "immutable-git-json",
      });
      assert.deepEqual(terminal.operationScope, {
        kind: "immutable-git-json",
        policy: "trusted-git",
        completeRepositoryCheck: false,
      });
      assert.equal(terminal.type, "execution-terminal");
      assert.equal(terminal.inventoryMemberCount, "2");
      assert.equal(terminal.contractSatisfied, expected === 0);
      if (expected === 0)
        assert.equal(
          events.find(
            (event) => event.type === "terminal" && event.path === path,
          )?.sourceSha256,
          pin(good).sha256,
        );
    }
    assert.equal(readFileSync(join(root, path), "utf8"), "{");
  } finally {
    rmSync(index, { force: true });
    if (workingCreated) rmSync(join(root, path));
  }
  assert.equal(git(["ls-files", "--stage"]), indexBefore);
  assert.equal(refs(), refsBefore);
  assert.equal(git(["symbolic-ref", "HEAD"]), headBefore);
}
try {
  assert.equal(
    await api.normalizeJsonSource(' { "e\\u0301": "e\\u0301", "n": 1e2 } '),
    ' { "é": "é", "n": 1e2 } ',
  );
  assert.equal(
    configuration.properties.schemaVersion.const,
    cohort.configurationSchemaVersion,
  );
  assert.equal(
    eventContract.properties.schemaVersion.const,
    cohort.eventSchemaVersion,
  );
  assert.equal(sourceContract.additionalProperties, false);
  assert.equal(
    effectivePolicy.properties.schemaVersion.const,
    cohort.configurationSchemaVersion,
  );
  assert.equal(cohort.eventSchemaVersion, 7);
  for (const name of [
    "runJsonQuality",
    "checkJsonDocument",
    "checkJsonLines",
    "inspectJsonInventory",
    "formatJsonDocument",
    "readJsonPolicy",
    "admitJsonPolicy",
    "jsonContract",
    "assertIsolatedJsonQuality",
    "jsonQualitySourceCoordinate",
    "qualifyJsonConsumer",
    "JSON_TRANSFORM_CAPABILITIES",
    "JSON_PRODUCER_CAPABILITIES",
    "PACKAGE_VERIFICATION_CAPABILITIES",
  ])
    assert.equal(Object.hasOwn(api, name), false, name);
  for (const suffix of [
    "result-schema",
    "document-request-schema",
    "document-response-schema",
    "src/quality.js",
  ])
    await assert.rejects(import("@hadden-industries/json-quality/" + suffix), {
      code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
    });
  assert.equal(
    typeof plugin.rules["no-json-stringify-identity"].create,
    "function",
  );
  checkpoint("repository");
  assert.equal((await repository()).at(-1).contractSatisfied, true);
  // Compare installed SDK and command decisions using independent fixture names.
  checkpoint("selection");
  const excluded = join(root, "generated", "invalid.json");
  const check = (...args) =>
    spawnSync(
      process.execPath,
      [cli, "check", "--ndjson", "--root", root, ...args],
      { windowsHide: true, encoding: "utf8", timeout: 15000 },
    );
  mkdirSync(join(root, "generated"));
  writeFileSync(excluded, "{");
  execFileSync(
    "git",
    ["-C", root, "add", "--force", "--", "generated/invalid.json"],
    { windowsHide: true },
  );
  try {
    assert.equal(check().status, 1);
    writeFileSync(
      policyPath,
      await api.formatJsonValue({ ...policy, exclude: ["**/generated/**"] }),
    );
    const checked = await repository();
    const result = check();
    assert.equal(result.status, 0, result.stderr);
    const delivered = result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    for (const run of [checked, delivered]) {
      assert.ok(run.every((e) => api.validateJsonQualityEvent(e)));
      const omitted = run.filter((e) => e.type === "source-excluded");
      assert.deepEqual(
        omitted.map((e) => [e.path, e.pattern, e.tracked]),
        [["generated/invalid.json", "**/generated/**", true]],
      );
      assert.equal(
        run.filter((e) => e.type === "directory-excluded").length,
        1,
      );
      assert.equal(run.at(-1).excludedSourceCount, "1");
      assert.equal(run.at(-1).prunedDirectoryCount, "1");
    }
    const selected = spawnSync(
      process.execPath,
      [cli, "check", "--root", root, "--", "generated/invalid.json"],
      { windowsHide: true, timeout: 15000 },
    );
    assert.equal(selected.status, 1);
    const refusal = await repository({}, "format", {
      files: ["source.json", "generated/invalid.json"],
    });
    assert.equal(refusal.at(-1).writtenPathCount, "0");
    assert.equal(readFileSync(excluded, "utf8"), "{");
    writeFileSync(
      policyPath,
      await api.formatJsonValue({
        ...policy,
        exclude: ["generated", "source.json"],
      }),
    );
    assert.equal(check().status, 2);
    await assert.rejects(repository(), /only .*json-quality\.json/iu);
  } finally {
    execFileSync(
      "git",
      ["-C", root, "rm", "-q", "--cached", "--", "generated/invalid.json"],
      { windowsHide: true },
    );
    rmSync(excluded);
    rmdirSync(join(root, "generated"));
    writeFileSync(policyPath, original);
  }
  checkpoint("sessions");
  const oneShot = await api.openJsonRepositorySession({ root });
  try {
    for await (const event of oneShot.check())
      assert.equal(api.validateJsonQualityEvent(event), true);
    await assert.rejects(
      (async () => {
        for await (const event of oneShot.check()) void event;
      })(),
      /already|claim|check/iu,
    );
  } finally {
    await oneShot.close();
  }

  for (const text of [
    '{"a":1,"\\u0061":2}',
    '{"x":9007199254740992}',
    '{"x":"\\ud800"}',
  ]) {
    const session = await api.openJsonSourceSession();
    let terminal;
    try {
      for await (const event of session.check({
        open: () => stream(Buffer.from(text)),
      }))
        terminal = event;
    } finally {
      await session.close();
    }
    assert.equal(terminal.contractSatisfied, false);
  }
  const session = await api.openJsonSourceSession();
  let value;
  try {
    let source;
    for await (const event of session.check({
      open: () => stream(Buffer.from('{\n  "v": 1.00\n}\n')),
    }))
      if (event.type === "source") source = event.source;
    value = await session.select(source, "/v");
    assert.equal(typeof value.referenceId, "string");
    assert.equal(
      typeof session.implementationIdentity.components.unicode,
      "string",
    );
    assert.equal((await session.read(value, "number-lexeme")).byteOffset, "0");
    const streamedPointer = await session.selectByPointerStream(
      source,
      stream(Buffer.from("/v")),
      { identity: pin(Buffer.from("/v")) },
    );
    assert.equal(session.sameReference(value, streamedPointer), true);
    await assert.rejects(session.select({ ...source }), /reference/iu);
    await assert.rejects(
      session.select(JSON.parse(JSON.stringify(source))),
      /reference/iu,
    );
    const foreign = await api.openJsonSourceSession();
    try {
      await assert.rejects(foreign.read(value, "number-lexeme"), /reference/iu);
      foreign.cancel(new Error("packed consumer cancellation"));
    } finally {
      await foreign.close();
    }
    assert.equal(
      (await session.read(value, "number-lexeme")).bytes.toString(),
      "1.00",
    );
    const materialized = await session.materializeControl(
      await session.select(source),
      "1024",
      (object) => object.v === 1,
    );
    assert.deepEqual(materialized.value, { v: 1 });
    await materialized.release();
    assert.throws(() => materialized.value, /lease|released/iu);
    const transferable = await session.materializeControl(
      await session.select(source),
      "1024",
      () => true,
    );
    const transferred = await transferable.transfer();
    assert.deepEqual(transferred.value, { v: 1 });
    assert.match(transferred.managedReservationBytes, /^(0|[1-9][0-9]*)$/u);
    assert.throws(() => transferable.value, /lease|released/iu);
    assert.equal(
      (await session.describe(await session.select(source))).valueKind,
      "object",
    );
  } finally {
    await session.close();
  }
  await assert.rejects(session.read(value, "number-lexeme"), /closed-session/u);

  // Only successful writes are expected in this part of the corpus. Record
  // the public terminal coordinates before asserting, never its free text.
  const rewriteAll = async (operation, check = operation) => {
    const terminal = (await repository({}, operation, { all: true })).at(-1);
    if (terminal.type === "write-failure") {
      checkpoint([check, terminal.stage, terminal.code].join("-"));
      if (process.argv[3] === "--trace-checks")
        writeSync(2, "reason:" + rewriteReason(terminal.message) + "\n");
    }
    assert.equal(terminal.type, "write-terminal", terminal.message);
    return terminal;
  };
  checkpoint("format");
  const numeric = '{"x":1.00e+2,"label":"café"}';
  writeFileSync(join(root, "source.json"), numeric);
  assert.equal((await repository()).at(-1).contractSatisfied, false);
  assert.equal(readFileSync(join(root, "source.json"), "utf8"), numeric);
  await rewriteAll("format");
  assert.match(readFileSync(join(root, "source.json"), "utf8"), /1\.00e\+2/u);
  checkpoint("normalize");
  writeFileSync(
    join(root, "source.json"),
    '{\n  "x": 1.00e+2,\n  "label": "e\\u0301"\n}\n',
  );
  const normalize = await rewriteAll("normalize");
  assert.equal(normalize.selectionBasis, "all");
  assert.equal(normalize.writtenPathCount, "1");
  assert.equal(
    readFileSync(join(root, "source.json"), "utf8"),
    '{\n  "x": 1.00e+2,\n  "label": "é"\n}\n',
  );
  checkpoint("recheck");
  assert.equal((await repository()).at(-1).contractSatisfied, true);
  assert.equal((await rewriteAll("format", "recheck")).writtenPathCount, "0");
  const normalized = readFileSync(join(root, "source.json"));
  assert.equal((await repository()).at(-1).contractSatisfied, true);
  assert.deepEqual(readFileSync(join(root, "source.json")), normalized);

  checkpoint("protected");
  (policy.exceptions ??= []).push({
    paths: ["protected/**"],
    allowSourceRewrites: false,
    owner: "Fixture owner",
    reason: "Protected source preservation.",
  });
  writeFileSync(policyPath, await api.formatJsonValue(policy));
  mkdirSync(join(root, "protected"));
  const protectedBytes = Buffer.from('{"x":1}');
  writeFileSync(join(root, "protected", "data.json"), protectedBytes);
  const protectedEvents = await repository({}, "format", {
    files: ["protected/data.json"],
  });
  assert.equal(protectedEvents.at(-1).type, "write-failure");
  assert.equal(protectedEvents.at(-1).writtenPathCount, "0");
  assert.deepEqual(
    readFileSync(join(root, "protected", "data.json")),
    protectedBytes,
  );
  rmSync(join(root, "protected", "data.json"));
  rmdirSync(join(root, "protected"));
  writeFileSync(policyPath, original);
  checkpoint("collision");
  const collision = Buffer.from('{"é":1,"e\\u0301":2}');
  writeFileSync(join(root, "source.json"), collision);
  const refused = await repository({}, "normalize", { files: ["source.json"] });
  assert.equal(refused.at(-1).type, "write-failure");
  assert.equal(refused.at(-1).writtenPathCount, "0");
  assert.deepEqual(readFileSync(join(root, "source.json")), collision);
  writeFileSync(join(root, "source.json"), "{}\n");

  checkpoint("native");
  const nativePolicy = JSON.parse(original);
  nativePolicy.nativeSources = [
    {
      id: "evidence",
      provider: "owner",
      owner: "Native evidence owner",
      reason: "Transported census proof.",
    },
  ];
  nativePolicy.preserveSourcePresentation = [
    {
      paths: ["native.blob"],
      owner: "Original source owner",
      reason: "Transported original presentation admission.",
    },
  ];
  writeFileSync(policyPath, await api.formatJsonValue(nativePolicy));
  const bytes = Buffer.from(' { "x": 1 }\r\n'),
    identity = { path: "native.blob", ...pin(bytes) };
  writeFileSync(join(root, identity.path), bytes);
  const nativeEvents = await repository({
    nativeProviders: {
      owner: async () => ({
        authorities: stream(identity),
        inventory: stream({
          ...identity,
          source: { ...identity, kind: "content-addressed" },
        }),
        documents: stream({ path: identity.path, chunks: stream(bytes) }),
        close() {},
      }),
    },
  });
  assert.equal(nativeEvents.at(-1).contractSatisfied, true);
  assert.equal(
    nativeEvents.find(
      (event) => event.type === "terminal" && event.path === identity.path,
    ).presentationChecked,
    false,
  );
  await assert.rejects(repository(), /Missing trusted native provider/u);
  writeFileSync(policyPath, original);
  rmSync(join(root, identity.path));

  checkpoint("linked");
  await checkRequiredAndLinkedSources();
  checkpoint("immutable-git");
  checkImmutableQualification();

  checkpoint("eslint");
  const { ESLint } = createRequire(import.meta.url)("eslint"),
    eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: [
        {
          plugins: { "json-quality": plugin },
          rules: { "json-quality/no-json-stringify-identity": "error" },
        },
      ],
    });
  const [lint] = await eslint.lintText(
    "JSON.stringify(a) === JSON.stringify(b);",
    { filePath: "fixture.js" },
  );
  assert.ok(
    lint.messages.some(
      (message) => message.ruleId === "json-quality/no-json-stringify-identity",
    ),
  );

  checkpoint("cli");
  const events = execFileSync(
    process.execPath,
    [cli, "check", "--root", root, "--ndjson"],
    { windowsHide: true, encoding: "utf8", timeout: 15000, maxBuffer: 2097152 },
  )
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(events.at(-1).type, "execution-terminal");
  assert.equal(events.at(-1).contractSatisfied, true);
  assert.equal(events.at(-1).inventoryMemberCount, "2");
  for (const event of events)
    assert.equal(api.validateJsonQualityEvent(event), true);
} finally {
  writeFileSync(policyPath, original);
}
