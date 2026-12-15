// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { temporaryDirectory } from "./temporary-directory.js";
import {
  stdinContract,
  executeStdinOperation,
} from "../src/stdin-operation.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
function run(
  /** @type {*} */ args,
  /** @type {*} */ input,
  /** @type {*} */ cwd,
) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    input,
    encoding: "utf8",
    windowsHide: true,
    timeout: 30000,
    env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" },
  });
  assert.equal(result.error, undefined);
  return result;
}

test("policy-aware editor formatting respects the bootstrap ceiling before and after repair", (t) => {
  const root = temporaryDirectory(t, "editor-policy-capacity-");
  const path = ".json-quality.json";
  writeFileSync(join(root, path), "{}\n");
  const paths = Array.from({ length: 390 }, (_, i) => '"' + i + '.json"');
  const input = '{"exclude":[' + paths.join(",") + "]}\n";
  const expected =
    '{\n  "exclude": [\n    ' + paths.join(",\n    ") + "\n  ]\n}\n";
  assert.equal(Buffer.byteLength(input), 4194);
  assert.equal(Buffer.byteLength(expected), 6152);
  const format = (name, bytes, ceiling, extra = []) =>
    run(
      [
        "format",
        "--stdin",
        "--stdin-filepath",
        name,
        "--max-policy-bytes",
        ceiling,
        ...extra,
      ],
      bytes,
      root,
    );
  const oversizedCandidate = format(path, input, "5000");
  assert.equal(oversizedCandidate.status, 2, oversizedCandidate.stderr);
  assert.equal(oversizedCandidate.stdout, "");
  assert.match(oversizedCandidate.stderr, /maxPolicyBytes/u);
  const oversizedOriginal = format(path, " ".repeat(5000) + "{}\n", "5000");
  assert.equal(oversizedOriginal.status, 2, oversizedOriginal.stderr);
  assert.equal(oversizedOriginal.stdout, "");
  assert.match(oversizedOriginal.stderr, /maxPolicyBytes/u);
  for (const result of [
    format(path, input, "6152"),
    format("ordinary.json", input, "5000"),
    format(path, input, "5000", ["--raw"]),
  ]) {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, expected);
  }
  assert.equal(readFileSync(join(root, path), "utf8"), "{}\n");
});

test("policy-aware editor normalization refuses changes to policy identities", (t) => {
  const root = temporaryDirectory(t, "editor-policy-identity-");
  const policy = ".json-quality.json";
  const input = '{"exclude":["e\\u0301.json"]}\n';
  const expected = '{"exclude":["é.json"]}\n';
  writeFileSync(join(root, policy), "{}\n");
  const normalize = (name, bytes, extra = []) =>
    run(
      ["normalize", "--stdin", "--stdin-filepath", name, ...extra],
      bytes,
      root,
    );
  const refused = normalize(policy, input);
  assert.equal(refused.status, 2, refused.stderr);
  assert.equal(refused.stdout, "");
  assert.match(refused.stderr, /Cannot change effective policy/u);
  for (const result of [
    normalize(policy, expected),
    normalize("ordinary.json", input),
    normalize(policy, input, ["--raw"]),
  ]) {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, expected);
  }
  assert.equal(readFileSync(join(root, policy), "utf8"), "{}\n");
});

test(
  "Windows editor policy alias guards apply before and after the spelling exists",
  {
    skip: process.platform !== "win32",
  },
  (t) => {
    const root = temporaryDirectory(t, "editor-policy-alias-");
    const probe = join(root, "sensitivity-probe.tmp");
    writeFileSync(probe, "");
    const insensitive = existsSync(join(root, "SENSITIVITY-PROBE.tmp"));
    unlinkSync(probe);
    if (!insensitive)
      return t.skip("Requires a case-insensitive fixture directory");
    const alias = ".JSON-QUALITY.json";
    const paths = Array.from({ length: 390 }, (_, i) => '"' + i + '.json"');
    const input = '{"exclude":[' + paths.join(",") + "]}\n";
    const nfc = '{"exclude":["e\\u0301.json"]}\n';
    const invoke = (verb, bytes, extra = []) =>
      run([verb, "--stdin", "--stdin-filepath", alias, ...extra], bytes, root);
    for (const installed of [false, true]) {
      if (installed) writeFileSync(join(root, alias), "{}\n");
      const format = invoke("format", input, ["--max-policy-bytes", "5000"]);
      assert.equal(Buffer.byteLength(format.stdout), 0, format.stderr);
      assert.equal(format.status, 2, format.stderr);
      assert.match(format.stderr, /maxPolicyBytes/u);
      const normalize = invoke("normalize", nfc);
      assert.equal(normalize.stdout, "");
      assert.equal(normalize.status, 2, normalize.stderr);
      assert.match(normalize.stderr, /Cannot change effective policy/u);
      assert.equal(existsSync(join(root, alias)), installed);
    }
    assert.equal(readFileSync(join(root, alias), "utf8"), "{}\n");
    const raw = invoke("normalize", nfc, ["--raw"]);
    assert.equal(raw.status, 0, raw.stderr);
    assert.equal(raw.stdout, '{"exclude":["é.json"]}\n');
    for (const protectedName of [alias, ".json-quality.json"]) {
      writeFileSync(
        join(root, alias),
        JSON.stringify({
          exceptions: [
            {
              paths: [protectedName],
              owner: "Editor",
              reason: "Keep this policy",
              allowSourceRewrites: false,
            },
          ],
        }),
      );
      const protectedEdit = invoke("format", "{}");
      assert.equal(
        protectedEdit.status,
        2,
        protectedEdit.stdout + protectedEdit.stderr,
      );
      assert.equal(protectedEdit.stdout, "");
    }
  },
);

test("an editor policy candidate must satisfy the actual bootstrap and effective budget", (t) => {
  const root = temporaryDirectory(t, "editor-effective-policy-");
  const policy = ".json-quality.json";
  const name = "x".repeat(90) + ".json";
  const input = '{"exclude":["' + name + '"]}\n';
  const expected = '{\n  "exclude": [\n    "' + name + '"\n  ]\n}\n';
  assert.equal(Buffer.byteLength(expected), 125);
  const format = (bytes, limit, path = policy, extra = []) =>
    run(
      [
        "format",
        "--stdin",
        "--stdin-filepath",
        path,
        "--max-policy-bytes",
        limit,
        ...extra,
      ],
      bytes,
      root,
    );
  const budget = format(input, "160");
  assert.equal(Buffer.byteLength(budget.stdout), 0, budget.stderr);
  assert.equal(budget.status, 2, budget.stderr);
  assert.match(budget.stderr, /policy-byte-capacity/u);
  const invalid = format('{"exclude":"not-a-list"}\n', "5000");
  assert.equal(invalid.stdout, "");
  assert.equal(invalid.status, 2, invalid.stderr);
  assert.match(invalid.stderr, /exclude|configuration/u);
  for (const control of [
    format(input, "240"),
    format(input, "160", "ordinary.json"),
    format(input, "160", policy, ["--raw"]),
  ]) {
    assert.equal(control.status, 0, control.stderr);
    assert.equal(control.stdout, expected);
  }
  assert.deepEqual(readdirSync(root), []);
  writeFileSync(join(root, policy), expected);
  writeFileSync(join(root, "source.json"), "{}\n");
  const reopened = run(
    ["check", "--max-policy-bytes", "240", "--", "source.json"],
    "",
    root,
  );
  assert.equal(reopened.status, 0, reopened.stderr);
});

test("policy-aware editor output cannot bypass unresolved native or logical ownership", (t) => {
  const root = temporaryDirectory(t, "editor-owner-");
  const input = '{"embedded":"e\u0301"}';
  for (const policy of [
    {
      preserveSourcePresentation: [
        {
          paths: ["logical/*.json"],
          owner: "Producer",
          reason: "Keep embedded document bytes",
        },
      ],
    },
    {
      nativeSources: [
        {
          id: "fixture",
          provider: "archive",
          owner: "Producer",
          reason: "Provider owns its contents",
        },
      ],
    },
  ]) {
    writeFileSync(join(root, ".json-quality.json"), JSON.stringify(policy));
    for (const verb of ["format", "normalize"]) {
      const flagged = run(
        [verb, "--stdin", "--stdin-filepath", "container.json"],
        input,
        root,
      );
      assert.equal(flagged.status, 2, flagged.stdout + flagged.stderr);
      assert.equal(flagged.stdout, "");
      assert.match(flagged.stderr, /provider adapter/iu);
      const raw = run(
        [verb, "--stdin", "--raw", "--stdin-filepath", "container.json"],
        input,
        root,
      );
      assert.equal(raw.status, 0, raw.stderr);
    }
  }
});

test("policy-aware editor repairs refuse reverse linked documents before output", (t) => {
  const root = temporaryDirectory(t, "linked-editor-");
  const identity = (text) => ({
    sha256: createHash("sha256").update(text).digest("hex"),
    byteLength: String(Buffer.byteLength(text)),
  });
  writeFileSync(
    join(root, ".json-quality.json"),
    JSON.stringify({
      exceptions: [
        {
          paths: ["container.json"],
          owner: "Producer",
          reason: "Keep embedded document bytes",
          allowSourceRewrites: false,
          expected: {
            ...identity('{"embedded":"{}"}'),
            diagnostics: [],
            linkedDocuments: [
              {
                path: "inner.json",
                pointer: "/embedded",
                encoding: "utf8",
                ...identity("{}"),
              },
            ],
          },
        },
      ],
    }),
  );
  for (const verb of ["format", "normalize"]) {
    const invoke = (name) =>
      run([verb, "--stdin", "--stdin-filepath", name], '{"a":"e\u0301"}', root);
    const control = invoke("ordinary.json");
    assert.equal(control.status, 0, control.stderr);
    assert.ok(control.stdout.length);
    const denied = invoke("inner.json");
    assert.equal(denied.status, 2, denied.stdout + denied.stderr);
    assert.equal(denied.stdout, "");
    assert.match(denied.stderr, /linked|adapter/iu);
  }
});

test("stdin filename admission preserves raw contracts and refuses contradictory framing before acquisition", () => {
  assert.deepEqual(stdinContract({}, "source.json"), {
    path: "source.json",
    format: "json",
  });
  assert.equal(stdinContract({}, "records.ndjson").format, "jsonl");
  const contract = { path: "retained-raw-name", format: "json" };
  assert.deepEqual(stdinContract(contract), contract);
  for (const [selected, path] of [
    [{ path: "a.json" }, "b.json"],
    [{ format: "jsonl" }, "a.json"],
    [{}, "../a.json"],
    [{}, "a.json5"],
  ])
    assert.throws(() => stdinContract(selected, path));
});

test("CLI mode admission refuses legacy writes and mixed stdin reporting without opening a repository", (t) => {
  const root = temporaryDirectory(t, "json-cli-admission-");
  const path = join(root, "source.json"),
    bytes = '{"value":1}\n';
  writeFileSync(path, bytes);
  for (const args of [
    ["format", "--", "source.json"],
    ["normalize", "--", "source.json"],
    ["format", "--stdin", "--write"],
    ["normalize", "--stdin", "--dry-run"],
    ["format", "--stdin", "--ndjson"],
    ["check", "--stdin", "--", "source.json"],
    ["check", "--stdin", "--contract", "{}"],
    [
      "check",
      "--stdin",
      "--raw",
      "--root",
      root,
      "--stdin-filepath",
      "source.json",
    ],
  ]) {
    const result = run(args, bytes, root);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(readFileSync(path, "utf8"), bytes);
    assert.deepEqual(readdirSync(root), ["source.json"]);
  }
});

test("raw stdin transforms preserve numeric lexemes and keep formatting separate from NFC", (t) => {
  const root = temporaryDirectory(t, "json-cli-stdin-raw-");
  const input = '{"z":1.2300,"a":"e\u0301"}\n';
  const formatted = run(
    ["format", "--stdin", "--raw", "--stdin-filepath", "virtual.json"],
    input,
    root,
  );
  assert.equal(formatted.status, 0, formatted.stderr);
  const preserved = run(
    [
      "format",
      "--stdin",
      "--raw",
      "--contract",
      JSON.stringify({
        normalization: "preserve",
        allowSourceRewrites: false,
        owner: "Raw stream owner",
        reason: "Preserve decoded input values without checkout authority.",
      }),
    ],
    input,
    root,
  );
  assert.equal(preserved.status, 0, preserved.stderr);
  assert.equal(preserved.stdout, formatted.stdout);
  assert.equal(formatted.stdout, '{\n  "z": 1.2300,\n  "a": "e\u0301"\n}\n');
  const normalized = run(
    ["normalize", "--stdin", "--raw", "--stdin-filepath", "virtual.json"],
    input,
    root,
  );
  assert.equal(normalized.status, 0, normalized.stderr);
  assert.equal(normalized.stdout, input.replace("e\u0301", "é"));
  assert.deepEqual(readdirSync(root), []);
});

test("stdin transforms refuse malformed values, NFC collisions and expected-byte substitutions without source output", (t) => {
  const root = temporaryDirectory(t, "json-cli-stdin-refusal-");
  for (const [verb, bytes] of [
    ["format", "{"],
    ["normalize", '{"e\u0301":1,"é":2}\n'],
    ["format", Buffer.from([0xc0, 0xaf])],
  ]) {
    const result = run([verb, "--stdin"], bytes, root);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, "");
  }
  const input = "{}\n";
  const substituted = run(
    [
      "format",
      "--stdin",
      "--raw",
      "--contract",
      JSON.stringify({
        expected: {
          sha256: "0".repeat(64),
          byteLength: String(Buffer.byteLength(input)),
          diagnostics: [],
        },
      }),
    ],
    input,
    root,
  );
  assert.equal(substituted.status, 1, substituted.stderr);
  assert.equal(substituted.stdout, "");
  assert.deepEqual(readdirSync(root), []);
});

test("policy-aware stdin checks virtual bytes without reading or rewriting a bad target or peer", (t) => {
  const root = temporaryDirectory(t, "json-cli-stdin-policy-");
  writeFileSync(join(root, "virtual.json"), "invalid target\n");
  writeFileSync(join(root, "peer.json"), "invalid peer\n");
  const checked = run(
    ["check", "--stdin", "--stdin-filepath", "virtual.json", "--ndjson"],
    "{}\n",
    root,
  );
  assert.equal(checked.status, 0, checked.stderr);
  const terminal = JSON.parse(checked.stdout.trim().split("\n").at(-1));
  assert.equal(terminal.type, "selection-terminal");
  assert.equal(terminal.schemaVersion, 7);
  assert.equal(terminal.inputComplete, true);
  assert.equal(Object.hasOwn(terminal, "sourceObservationsComplete"), false);
  assert.equal(terminal.operationScope.kind, "stdin");
  assert.equal(terminal.operationScope.policy, "repository");
  assert.equal(terminal.operationScope.completeRepositoryCheck, false);
  const formatted = run(
    ["format", "--stdin", "--stdin-filepath", "virtual.json"],
    '{"value":1}\n',
    root,
  );
  assert.equal(formatted.status, 0, formatted.stderr);
  assert.equal(formatted.stdout, '{\n  "value": 1\n}\n');
  assert.equal(
    readFileSync(join(root, "virtual.json"), "utf8"),
    "invalid target\n",
  );
  assert.equal(readFileSync(join(root, "peer.json"), "utf8"), "invalid peer\n");
  assert.deepEqual(readdirSync(root).sort(), ["peer.json", "virtual.json"]);
});

test("stdin output cannot acquire protected producer paths or bypass writer quotas", (t) => {
  const root = temporaryDirectory(t, "json-cli-stdin-protection-");
  writeFileSync(join(root, "package-lock.json"), "{}\n");
  for (const args of [
    [
      "format",
      "--stdin",
      "--root",
      root,
      "--stdin-filepath",
      "package-lock.json",
    ],
    [
      "normalize",
      "--stdin",
      "--raw",
      "--contract",
      '{"normalization":"preserve"}',
    ],
    [
      "format",
      "--stdin",
      "--root",
      root,
      "--stdin-filepath",
      "node_modules/generated.json",
    ],
    ["format", "--stdin", "--transform-controls", '{"maximumSourceBytes":1}'],
  ]) {
    const result = run(args, '{"value":1}\n', root);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, "");
  }
  assert.equal(readFileSync(join(root, "package-lock.json"), "utf8"), "{}\n");
});

test("stdin transform rechecks policy absence before exposing a derived source", async (t) => {
  const root = temporaryDirectory(t, "json-cli-stdin-fresh-");
  async function* source() {
    yield Buffer.from("{}\n");
  }
  await assert.rejects(
    () =>
      executeStdinOperation(
        {
          operation: "format",
          source: source(),
          root,
          path: "virtual.json",
        },
        {
          ready() {
            writeFileSync(join(root, ".json-quality.json"), "{}\n");
          },
        },
      ),
    /Configuration appeared/u,
  );
  assert.deepEqual(readdirSync(root), [".json-quality.json"]);
});

test("raw source filename context keeps terminal scope distinct from repository acceptance", (t) => {
  const root = temporaryDirectory(t, "json-cli-source-name-");
  const result = run(
    [
      "check",
      "--stdin",
      "--raw",
      "--stdin-filepath",
      "virtual.json",
      "--ndjson",
    ],
    "{}\n",
    root,
  );
  assert.equal(result.status, 0, result.stderr);
  const terminal = JSON.parse(result.stdout.trim().split("\n").at(-1));
  assert.equal(terminal.type, "terminal");
  assert.equal(terminal.schemaVersion, 7);
  assert.equal(terminal.path, "virtual.json");
  assert.deepEqual(terminal.operationScope, {
    kind: "stdin",
    policy: "explicit-contract",
    completeRepositoryCheck: false,
  });
  assert.deepEqual(readdirSync(root), []);
});

test("unnamed stdin checking uses the raw default contract", (t) => {
  const root = temporaryDirectory(t, "json-cli-stdin-unnamed-");
  writeFileSync(join(root, ".json-quality.json"), "{");
  const result = run(["check", "--stdin", "--ndjson"], "0\n", root);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(result.stderr, "");
  const terminal = JSON.parse(result.stdout.trim().split("\n").at(-1));
  assert.equal(terminal.type, "terminal");
  assert.equal(terminal.contractSatisfied, true);
  assert.equal(Object.hasOwn(terminal, "path"), false);
  assert.equal(terminal.operationScope.kind, "stdin");
  assert.equal(terminal.operationScope.policy, "explicit-contract");
  assert.equal(readFileSync(join(root, ".json-quality.json"), "utf8"), "{");
});

test("stdin transform cancellation settles native storage before refusing output", async (t) => {
  const root = temporaryDirectory(t, "json-cli-stdin-cancel-root-");
  const scratch = temporaryDirectory(t, "json-cli-stdin-cancel-scratch-");
  const controller = new AbortController();
  async function* source() {
    yield Buffer.from('{"open":');
    controller.abort(new Error("stdin cancellation fixture"));
    controller.signal.throwIfAborted();
  }
  let returned = false;
  await assert.rejects(async () => {
    await executeStdinOperation({
      operation: "format",
      source: source(),
      temporaryDirectory: scratch,
      signal: controller.signal,
    });
    returned = true;
  });
  assert.equal(controller.signal.aborted, true);
  assert.equal(returned, false);
  assert.deepEqual(readdirSync(scratch), []);
  assert.deepEqual(readdirSync(root), []);
});

test("stdin preserves total-source quota when the cancelled native lease settles on close", (t) => {
  const root = temporaryDirectory(t, "json-cli-stdin-total-quota-");
  const args = ["format", "--stdin", "--quiet", "--max-total-source-bytes"];
  const withinQuota = run([...args, "9"], "{}\n", root);
  assert.equal(withinQuota.status, 0, withinQuota.stderr);
  assert.equal(withinQuota.stdout, "{}\n");
  assert.equal(withinQuota.stderr, "");

  const refused = run([...args, "6"], "{}\n", root);
  assert.equal(refused.status, 2, refused.stderr);
  assert.equal(refused.stdout, "");
  assert.match(refused.stderr, /total-source-byte-capacity/u);
  assert.match(refused.stderr, /applicable resource control/u);
  assert.doesNotMatch(refused.stderr, /cleanup-failed/u);
  assert.deepEqual(readdirSync(root), []);
});

for (const fault of ["owner close", "untyped lease release"])
  test("stdin quota retains a separate failure for " + fault, async (t) => {
    const root = temporaryDirectory(t, "stdin-quota-cleanup-root-");
    const scratch = temporaryDirectory(t, "stdin-quota-cleanup-scratch-");
    const { NativeSession } = await import("../src/native-session.js");
    const close = NativeSession.prototype.close;
    let closes = 0;
    let settled = false;
    let injected = false;
    t.mock.method(NativeSession.prototype, "close", async function () {
      if (++closes === 1 && fault === "owner close") {
        injected = true;
        throw new Error("fixture disposal failure");
      }
      await close.call(this);
      settled = true;
    });
    if (fault === "untyped lease release") {
      const capture = NativeSession.prototype.capture;
      const command = NativeSession.prototype.command;
      let quotaRefused = false;
      t.mock.method(
        NativeSession.prototype,
        "capture",
        async function (...args) {
          try {
            return await capture.apply(this, args);
          } catch (error) {
            quotaRefused = error?.code === "total-source-byte-capacity";
            throw error;
          }
        },
      );
      t.mock.method(NativeSession.prototype, "command", function (name, args) {
        if (quotaRefused && name === "resize-control-state") {
          injected = true;
          throw new Error("cancelled");
        }
        return command.call(this, name, args);
      });
    }

    await assert.rejects(
      executeStdinOperation({
        operation: "format",
        source: (async function* () {
          yield Buffer.from("{}\n");
        })(),
        temporaryDirectory: scratch,
        capacityLimits: { maxTotalSourceBytes: 6 },
      }),
      (error) => {
        assert.ok(error instanceof AggregateError);
        assert.equal(error.code, "cleanup-failed");
        assert.equal(error.errors[0].code, "total-source-byte-capacity");
        if (fault === "owner close")
          assert.ok(
            error.errors.some((cause) => cause.code === "cleanup-failed"),
          );
        else assert.equal(error.errors[1].code, undefined);
        return true;
      },
    );
    assert.equal(injected, true);
    assert.equal(settled, true);
    assert.equal(closes, fault === "owner close" ? 2 : 1);
    assert.deepEqual(readdirSync(scratch), []);
    assert.deepEqual(readdirSync(root), []);
  });

test("broken stdin transform output exits incomplete after genuine native cleanup", async (t) => {
  const root = temporaryDirectory(t, "json-cli-stdin-pipe-root-");
  const scratch = temporaryDirectory(t, "json-cli-stdin-pipe-scratch-");
  // One genuine source exceeds the pipe buffer; no unrelated commands create volume.
  const input = '{"value":"' + "x".repeat(1024 * 1024) + '"}\n';
  // Admit this finite formatter workspace so the test reaches its output sink;
  // insufficient-workspace refusal is a separate contract from broken delivery.
  const child = spawn(
    process.execPath,
    [
      cli,
      "format",
      "--stdin",
      "--quiet",
      "--max-managed-memory-bytes",
      "67108864",
    ],
    {
      cwd: root,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_OPTIONS: "",
        NODE_PATH: "",
        NODE_DISABLE_COMPILE_CACHE: "1",
        TEMP: scratch,
        TMP: scratch,
        TMPDIR: scratch,
      },
    },
  );
  let sawOutput = false,
    stdinError;
  let stderr = "";
  child.stdin.on("error", (error) => {
    stdinError = error;
  });
  child.stderr.on("data", (bytes) => {
    stderr += bytes.toString("utf8");
  });
  child.stdout.once("data", () => {
    sawOutput = true;
    child.stdout.destroy();
  });
  const stopping = setTimeout(() => child.kill(), 30000);
  let result;
  try {
    const closed = new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve({ code, signal }));
    });
    child.stdin.end(input);
    result = await closed;
  } finally {
    clearTimeout(stopping);
  }
  assert.equal(stdinError, undefined, stderr);
  assert.equal(sawOutput, true, stderr);
  assert.equal(result.signal, null, stderr);
  assert.equal(result.code, 2, stderr);
  assert.deepEqual(readdirSync(scratch), []);
  assert.deepEqual(readdirSync(root), []);
});
