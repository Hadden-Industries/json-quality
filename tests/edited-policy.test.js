// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { temporaryDirectory } from "./temporary-directory.js";
import { temporaryRepository } from "./temporary-repository.js";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

test("editor policy bootstrap retries a refused close without restoring success", (t) => {
  const root = temporaryDirectory(t, "edited-policy-close-");
  const scratch = temporaryDirectory(t, "edited-policy-close-scratch-");
  const native = new URL("../src/native-session.js", import.meta.url).href;
  const entry = new URL("../src/cli.js", import.meta.url).href;
  const program = `
    import { NativeSession } from ${JSON.stringify(native)};
    import { runJsonQualityCli } from ${JSON.stringify(entry)};
    const inject = process.argv[1] === "inject";
    const capture = NativeSession.prototype.capture;
    const close = NativeSession.prototype.close;
    let candidate, attempts = 0, refusedWhileLive = false, settled = false;
    NativeSession.prototype.capture = async function (input, contract, options) {
      const captured = await capture.call(this, input, contract, options);
      if (contract?.path === ".json-quality.json" &&
          contract.formatContract === "preserved-bytes" &&
          contract.expected &&
          options?.identity?.sha256 === contract.expected.sha256)
        candidate = this;
      return captured;
    };
    NativeSession.prototype.close = async function () {
      if (this === candidate && ++attempts === 1 && inject) {
        await this.command("metrics");
        refusedWhileLive = true;
        throw new Error("fixture candidate close refused");
      }
      await close.call(this);
      if (this === candidate) settled = true;
    };
    try {
      process.exitCode = await runJsonQualityCli(
        ["format", "--stdin", "--stdin-filepath", ".json-quality.json"],
      );
      console.error("policy-close " + JSON.stringify({
        found: candidate !== undefined, attempts, refusedWhileLive, settled,
      }));
    } finally {
      // RED must preserve the evidence without leaving its live native handle.
      if (candidate && !settled) await close.call(candidate);
    }
  `;
  const input = '{"exclude":["build/**"]}\n';
  for (const [mode, bytes] of [
    ["control", input],
    ["inject", input],
    ["inject", '{"exclude":false}\n'],
  ]) {
    const result = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", program, mode],
      {
        cwd: root,
        input: bytes,
        encoding: "utf8",
        timeout: 30000,
        windowsHide: true,
        env: {
          ...process.env,
          NODE_OPTIONS: "",
          NODE_PATH: "",
          TEMP: scratch,
          TMP: scratch,
          TMPDIR: scratch,
        },
      },
    );
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    const trace = result.stderr
      .split(/\r?\n/u)
      .find((line) => line.startsWith("policy-close "));
    assert.ok(trace, result.stderr);
    const fault = mode === "inject";
    assert.equal(result.status, fault ? 2 : 0, result.stderr);
    assert.equal(
      result.stdout,
      fault ? "" : '{\n  "exclude": [\n    "build/**"\n  ]\n}\n',
    );
    assert.deepEqual(JSON.parse(trace.slice("policy-close ".length)), {
      found: true,
      attempts: fault ? 2 : 1,
      refusedWhileLive: fault,
      settled: true,
    });
    if (fault) assert.match(result.stderr, /cleanup-failed/u);
    assert.deepEqual(readdirSync(scratch), []);
    assert.deepEqual(readdirSync(root), []);
  }
});

function run(
  /** @type {string} */ cwd,
  /** @type {string[]} */ args,
  input = "",
) {
  const result = spawnSync(
    process.execPath,
    [cli, "--request-id", "editor", ...args],
    {
      cwd,
      input,
      encoding: "utf8",
      timeout: 30000,
      windowsHide: true,
      env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" },
    },
  );
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

for (const [capacity, limit, flag, override, reason] of [
  [
    "maxRequestBytes",
    64,
    "--max-request-bytes",
    "4096",
    /request-byte-capacity/u,
  ],
  [
    "maxRequestIdCodePoints",
    2,
    "--max-request-id-code-points",
    "64",
    /request-id-capacity/u,
  ],
]) {
  test(
    "editor policy proof checks effective " +
      capacity +
      " with invocation precedence",
    (t) => {
      const root = temporaryDirectory(t, "edited-policy-admission-");
      const policy = ".json-quality.json";
      const path = join(root, policy);
      const input = JSON.stringify({ capacityLimits: { [capacity]: limit } });
      const format = ["format", "--stdin", "--stdin-filepath", policy];
      const check = ["check", "--", "source.json"];
      const controls = [flag, String(override)];
      writeFileSync(join(root, "source.json"), "{}\n");

      const allowed = run(root, [...format, ...controls], input);
      assert.equal(allowed.status, 0, allowed.stderr);
      assert.deepEqual(JSON.parse(allowed.stdout), JSON.parse(input));
      assert.equal(existsSync(path), false);

      // Saving the same candidate must work with the same explicit override.
      writeFileSync(path, allowed.stdout);
      const reopened = run(root, ["check", ...controls, "--", "source.json"]);
      assert.equal(reopened.status, 0, reopened.stderr);
      const unsupported = run(root, check);
      assert.equal(unsupported.status, 2, unsupported.stderr);
      assert.match(unsupported.stderr, reason);
      unlinkSync(path);

      const refused = run(root, format, input);
      assert.equal(
        refused.status,
        2,
        "unexpected editor output bytes " + Buffer.byteLength(refused.stdout),
      );
      assert.equal(refused.stdout, "");
      assert.match(refused.stderr, reason);
      assert.equal(existsSync(path), false);
    },
  );
}

const pin = (/** @type {string} */ text) => ({
  sha256: createHash("sha256").update(text).digest("hex"),
  byteLength: String(Buffer.byteLength(text)),
});

for (const linked of [false, true]) {
  const obligation = linked ? "linked document" : "protected source";
  test("editor policy proof refuses an excluded " + obligation, (t) => {
    const repository = temporaryRepository(t, "edited-policy-use-");
    const editorRoot = temporaryDirectory(t, "edited-policy-standalone-");
    const policy = ".json-quality.json";
    const policyPath = join(repository, policy);
    const path = linked ? "container.json" : "pinned.json";
    const source = linked ? '{\n  "data": "0\\n"\n}\n' : "0\n";
    const excluded = linked ? "derived" : "pinned.json";
    const reason = linked
      ? /Linked document is excluded: derived\/pinned\.json/u
      : /Protected source is excluded: pinned\.json/u;
    const expected = {
      ...pin(source),
      diagnostics: [],
      ...(linked
        ? {
            linkedDocuments: [
              {
                path: "derived/pinned.json",
                pointer: "/data",
                encoding: "utf8",
                ...pin("0\n"),
              },
            ],
          }
        : {}),
    };
    const fixture = {
      exclude: [excluded],
      exceptions: [
        {
          paths: [path],
          owner: "Fixture",
          reason: "Exact bytes",
          allowSourceRewrites: false,
          expected,
        },
      ],
    };
    writeFileSync(join(repository, path), source);
    writeFileSync(join(repository, "ordinary.json"), "{}\n");
    writeFileSync(policyPath, JSON.stringify(fixture, null, 2) + "\n");
    const unsupported = run(repository, ["check"]);
    assert.equal(unsupported.status, 2, unsupported.stderr);
    assert.match(unsupported.stderr, reason);
    const readable = run(repository, [
      "check",
      "--",
      linked ? "ordinary.json" : path,
    ]);
    assert.equal(readable.status, 0, readable.stderr);

    const format = ["format", "--stdin", "--stdin-filepath", policy];
    const control = { ...fixture, exclude: ["unrelated"] };
    const allowed = run(editorRoot, format, JSON.stringify(control));
    assert.equal(allowed.status, 0, allowed.stderr);
    assert.deepEqual(JSON.parse(allowed.stdout), control);
    writeFileSync(policyPath, allowed.stdout);
    const reopened = run(repository, ["check"]);
    if (linked) {
      assert.equal(reopened.status, 2, reopened.stderr);
      assert.match(reopened.stderr, /Missing required logical document/u);
    } else assert.equal(reopened.status, 0, reopened.stderr);

    const refused = run(editorRoot, format, JSON.stringify(fixture));
    assert.equal(
      refused.status,
      2,
      "unexpected editor output bytes " + Buffer.byteLength(refused.stdout),
    );
    assert.equal(refused.stdout, "");
    assert.match(refused.stderr, reason);
    assert.equal(existsSync(join(editorRoot, policy)), false);
  });
}
