// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { failureCliResources } from "../src/cli-discovery.js";
import { resolveExecutionResources } from "../src/execution-resources.js";
import { validateJsonQualityEvent } from "../src/events.js";
import { renderHumanEvent } from "../src/cli-messages.js";
import { temporaryDirectory } from "./temporary-directory.js";
import { temporaryRepository } from "./temporary-repository.js";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };

const root = fileURLToPath(new URL("../", import.meta.url));
const environment = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.startsWith("JSON_QUALITY_"),
    ),
  );
function run(
  args,
  overrides = {},
  status = 2,
  /** @type {string|undefined} */ input = undefined,
) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env: { ...environment(), ...overrides },
    input,
    encoding: "utf8",
    windowsHide: true,
    timeout: 10000,
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, status, result.stdout + result.stderr);
  return result;
}

for (const [selectors, expectedKind, finalType] of [
  [[], "repository", "execution-terminal"],
  [["--", "source.json"], "selected-files", "selection-terminal"],
]) {
  test(
    "policy deadlines exhausted during bootstrap retain typed quota guidance for " +
      expectedKind,
    (t) => {
      const fixture = temporaryRepository(t, "cli-early-policy-deadline-");
      writeFileSync(
        join(fixture, ".json-quality.json"),
        '{\n  "runtimeControls": {\n    "maxCheckTimeMs": 1\n  }\n}\n',
      );
      writeFileSync(join(fixture, "source.json"), "{}\n");
      const command = ["src/cli.js", "check", "--root", fixture, "--ndjson"];
      const success = run(
        [...command, "--max-check-time-ms", "5000", ...selectors],
        {},
        0,
      );
      const complete = JSON.parse(success.stdout.trim().split("\n").at(-1));
      assert.equal(complete.type, finalType);
      assert.equal(complete.contractSatisfied, true);

      const refused = run([...command, ...selectors]);
      const event = JSON.parse(refused.stdout);
      assert.ok(validateJsonQualityEvent(event));
      assert.equal(event.type, "failure");
      assert.equal(event.operationScope.kind, expectedKind);
      assert.equal(event.code, "check-time-capacity");
      assert.match(event.message, /time quota exceeded/u);
      assert.equal(refused.stderr, "");
    },
  );
}

test("stdin with withheld EOF reports deadline capacity in machine and human streams", async (t) => {
  const cwd = temporaryDirectory(t, "cli-stdin-deadline-");
  async function check(machine, eof) {
    const child = spawn(
      process.execPath,
      [
        join(root, "src/cli.js"),
        "check",
        "--stdin",
        "--max-check-time-ms",
        eof ? "5000" : machine ? "600" : "3000",
        ...(machine ? ["--ndjson"] : []),
      ],
      {
        cwd,
        env: environment(),
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.stdin.on("error", () => {});
    const completed = new Promise((done, reject) => {
      child.once("error", reject);
      child.once("close", (status, signal) => done({ status, signal }));
    });
    const watchdog = setTimeout(() => child.kill(), 10000);
    try {
      if (eof) child.stdin.end("{}\n");
      else child.stdin.write("{}\n");
      const { status, signal } = await completed;
      assert.equal(signal, null, stderr);
      return { status, stdout, stderr };
    } finally {
      clearTimeout(watchdog);
      child.stdin.destroy();
    }
  }

  const complete = await check(true, true);
  assert.equal(complete.status, 0, complete.stderr);
  assert.equal(
    JSON.parse(complete.stdout.trim().split("\n").at(-1)).type,
    "terminal",
  );
  const machine = await check(true, false);
  assert.equal(machine.status, 2, machine.stderr);
  const event = JSON.parse(machine.stdout);
  assert.ok(validateJsonQualityEvent(event));
  assert.equal(event.type, "failure");
  assert.equal(event.code, "check-time-capacity");
  assert.match(event.message, /time quota exceeded/u);
  assert.equal(machine.stderr, "");

  const human = await check(false, false);
  assert.equal(human.status, 2);
  assert.equal(human.stdout, "");
  assert.match(human.stderr, /Stdin check; policy explicit contract/u);
  assert.match(human.stderr, /check-time-capacity/u);
  assert.match(human.stderr, /applicable resource control/u);
  assert.doesNotMatch(human.stderr, /Premature close|changed destinations/u);
});

test("the CLI preserves typed causes without attributing a foreign timeout to its own deadline", () => {
  const program = `import { runJsonQualityCli } from "./src/cli.js";
    const mode = process.argv[1];
    process.exitCode = await runJsonQualityCli(["check", "--stdin", "--ndjson"], () => {
      if (mode === "interrupt") process.emit("SIGINT");
      if (mode === "deadline")
        throw Object.assign(new Error("Deadline from resource owner."), { code: "check-time-capacity" });
      if (mode === "foreign-timeout") throw new DOMException("Execution time quota exceeded.", "TimeoutError");
      throw new Error("Execution time quota exceeded.");
    });`;
  for (const [mode, code, message] of [
    ["deadline", "check-time-capacity", "Deadline from resource owner."],
    ["foreign-timeout", "operation-failed", "Execution time quota exceeded."],
    ["lookalike", "operation-failed", "Execution time quota exceeded."],
    ["interrupt", "interrupted", "JSON Quality interrupted."],
  ]) {
    const result = run(["--input-type=module", "-e", program, mode]);
    const event = JSON.parse(result.stdout);
    assert.ok(validateJsonQualityEvent(event));
    assert.equal(event.code, code);
    assert.equal(event.message, message);
    assert.equal(result.stderr, "");
  }
});

const controlledDeadlineClock = `
    const now = performance.now.bind(performance);
    const schedule = globalThis.setTimeout, clear = globalThis.clearTimeout;
    const timers = new Map();
    let advance = 0;
    Object.defineProperty(performance, "now", { value: () => now() + advance });
    globalThis.setTimeout = (tick, delay, ...args) => {
      const handle = schedule(tick, delay, ...args);
      if (delay >= 30000) timers.set(handle, () => tick(...args));
      return handle;
    };
    globalThis.clearTimeout = (handle) => {
      timers.delete(handle);
      clear(handle);
    };
    const expireArmedDeadlines = () => {
      assert.ok(timers.size);
      advance = 120000;
      for (const [handle, tick] of timers) {
        globalThis.clearTimeout(handle);
        tick();
      }
    };
    const expireLatestDeadline = () => {
      const active = [...timers].at(-1);
      assert.ok(active);
      const [handle, tick] = active;
      advance = 120000;
      globalThis.clearTimeout(handle);
      tick();
    };`;

for (const [route, operation, exchange, fault, code] of [
  ["selected", "check", "next", "deadline", "check-time-capacity"],
  ["selected", "format", "next", "deadline", "check-time-capacity"],
  ["selected", "normalize", "next", "deadline", "check-time-capacity"],
  ["repository", "check", "configure", "deadline", "check-time-capacity"],
  ["repository", "check", "capture", "deadline", "check-time-capacity"],
  ["selected", "check", "select-value", "deadline", "check-time-capacity"],
  [
    "repository",
    "check",
    "resize-control-state",
    "deadline",
    "check-time-capacity",
  ],
  ["editor", "format", "next", "deadline", "check-time-capacity"],
  ["selected", "check", "next", "unrelated", "cancelled"],
  ["repository", "check", "next", "cleanup", "cleanup-failed"],
]) {
  test(
    "policy assessment preserves " +
      fault +
      " on " +
      route +
      " " +
      operation +
      " " +
      exchange,
    (t) => {
      const fixture = (
        route === "repository" ? temporaryRepository : temporaryDirectory
      )(t, "cli-policy-assessment-");
      if (route !== "editor") {
        writeFileSync(join(fixture, ".json-quality.json"), "{}\n");
        writeFileSync(join(fixture, "a.json"), "1\n");
      }
      const program = `import assert from "node:assert/strict";
      import { runJsonQualityCli } from "./src/cli.js";
      import { NativeSession } from "./src/native-session.js";
      ${controlledDeadlineClock}
      const [root, route, op, exchange, fault] = process.argv.slice(1);
      const { configure, capture, command, close } = NativeSession.prototype;
      let policyCore, refused, closes = 0, settled = false;
      async function exchangeAtBoundary(name, invoke) {
        if (name !== exchange) return invoke();
        try {
          if (fault === "unrelated")
            throw Object.assign(new Error("Fixture unrelated policy cancellation."), { code: "cancelled" });
          // The prospective editor can already have an outer reporting timer.
          // Expire only the private policy bootstrap's most recently armed timer.
          expireLatestDeadline();
          return await invoke();
        } catch (error) {
          refused = error.code;
          throw error;
        }
      }
      NativeSession.prototype.configure = async function (resources) {
        if (exchange !== "configure" || policyCore) return configure.call(this, resources);
        policyCore = this;
        return exchangeAtBoundary("configure", () => configure.call(this, resources));
      };
      NativeSession.prototype.capture = async function (input, contract, options) {
        if (contract?.path !== ".json-quality.json" ||
            contract.formatContract !== "preserved-bytes" ||
            !contract.expected)
          return capture.call(this, input, contract, options);
        policyCore = this;
        return exchangeAtBoundary("capture", () => capture.call(this, input, contract, options));
      };
      NativeSession.prototype.command = async function (name, args) {
        if (this !== policyCore || name === "configure")
          return command.call(this, name, args);
        return exchangeAtBoundary(name, () => command.call(this, name, args));
      };
      NativeSession.prototype.close = async function () {
        if (this === policyCore && ++closes === 1 && fault === "cleanup")
          throw new Error("Fixture refused policy disposal.");
        await close.call(this);
        if (this === policyCore) settled = true;
      };
      try {
        process.exitCode = await runJsonQualityCli([
          op, "--root", root, "--max-check-time-ms", "60000",
          ...(route === "editor"
            ? ["--stdin", "--quiet", "--stdin-filepath", ".json-quality.json"]
            : ["--ndjson", ...(op === "check" ? [] : ["--dry-run"]),
                ...(route === "selected" ? ["--", "a.json"] : [])]),
        ]);
        console.error("policy " + JSON.stringify({ refused, closes, settled }));
      } finally {
        if (policyCore && !settled) await close.call(policyCore);
      }`;
      const result = run(
        [
          "--input-type=module",
          "-e",
          program,
          fixture,
          route,
          operation,
          exchange,
          fault,
        ],
        {},
        2,
        "{}\n",
      );
      let message;
      if (route === "editor") {
        assert.equal(result.stdout, "");
        const label = ") " + code + ": ";
        const diagnostic = result.stderr
          .split(/\r?\n/u)
          .find((line) => line.includes(label));
        assert.ok(diagnostic, result.stderr);
        message = diagnostic.slice(diagnostic.indexOf(label) + label.length);
      } else {
        const event = JSON.parse(result.stdout);
        assert.ok(validateJsonQualityEvent(event));
        assert.equal(event.type, "failure");
        assert.equal(event.code, code, result.stderr + result.stdout);
        message = event.message;
      }
      if (fault === "deadline") assert.match(message, /time quota exceeded/u);
      if (fault === "cleanup")
        assert.equal(message, "Fixture refused policy disposal.");
      if (fault === "unrelated")
        assert.equal(message, "Fixture unrelated policy cancellation.");
      const trace = result.stderr
        .split(/\r?\n/u)
        .find((line) => line.startsWith("policy "));
      assert.ok(trace, result.stderr);
      assert.deepEqual(JSON.parse(trace.slice("policy ".length)), {
        refused: "cancelled",
        closes: fault === "cleanup" ? 2 : 1,
        settled: true,
      });
    },
  );
}

test("policy assessment forwards the caller abort object after native cancellation", async (t) => {
  const root = temporaryDirectory(t, "cli-policy-parent-");
  const scratch = temporaryDirectory(t, "cli-policy-parent-scratch-");
  writeFileSync(join(root, ".json-quality.json"), "{}\n");
  const { installedNativeComponent } =
    await import("../src/installed-component.js");
  const { bootstrapJsonPolicy } = await import("../src/policy-bootstrap.js");
  const { NativeSession } = await import("../src/native-session.js");
  const controller = new AbortController();
  const reason = new Error("Caller stopped the policy assessment.");
  const command = NativeSession.prototype.command;
  let nativeCode;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      if (name !== "next") return command.call(this, name, args);
      controller.abort(reason);
      try {
        return await command.call(this, name, args);
      } catch (error) {
        nativeCode = error.code;
        throw error;
      }
    },
  );
  await assert.rejects(
    bootstrapJsonPolicy({
      root,
      temporaryDirectory: scratch,
      component: await installedNativeComponent(),
      signal: controller.signal,
    }),
    (error) => error === reason,
  );
  assert.equal(nativeCode, "cancelled");
});

for (const [route, exchange, fault, code, operation = "check"] of [
  ["repository", "configure", "deadline", "check-time-capacity"],
  ["repository", "adopt-control-state", "deadline", "check-time-capacity"],
  ["selected", "configure", "deadline", "check-time-capacity"],
  ["selected", "adopt-control-state", "deadline", "check-time-capacity"],
  ["selected", "adopt-control-state", "interrupt", "interrupted"],
  ["repository", "configure", "unrelated", "cancelled"],
  ["repository", "adopt-control-state", "cleanup", "cleanup-failed"],
  ["selected", "configure", "cleanup", "cleanup-failed"],
  ["selected", "resize-control-state", "deadline", "check-time-capacity"],
  [
    "selected",
    "resize-control-state",
    "deadline",
    "check-time-capacity",
    "format",
  ],
  [
    "selected",
    "resize-control-state",
    "deadline",
    "check-time-capacity",
    "normalize",
  ],
  ["raw", "configure", "deadline", "check-time-capacity"],
  ["raw", "configure", "deadline", "check-time-capacity", "format"],
  ["raw", "adopt-control-state", "deadline", "check-time-capacity", "format"],
  [
    "raw",
    "adopt-control-state",
    "deadline",
    "check-time-capacity",
    "normalize",
  ],
  ["raw", "resize-control-state", "deadline", "check-time-capacity", "format"],
  ["raw", "configure", "cleanup", "cleanup-failed"],
  ["raw", "adopt-control-state", "cleanup", "cleanup-failed", "format"],
  ["raw", "configure", "unrelated", "cancelled"],
]) {
  test(
    "native setup preserves " +
      fault +
      " on " +
      route +
      " " +
      operation +
      " " +
      exchange,
    (t) => {
      const cwd = (route === "raw" ? temporaryDirectory : temporaryRepository)(
        t,
        "cli-native-setup-",
      );
      if (route !== "raw") writeFileSync(join(cwd, "a.json"), "{}\n");
      const program = `import { NativeSession } from "./src/native-session.js";
      import assert from "node:assert/strict";
      import { runJsonQualityCli } from "./src/cli.js";
      ${controlledDeadlineClock}
      const [root, route, exchange, fault, operation] = process.argv.slice(1);
      const { configure, command, close } = NativeSession.prototype;
      let configurations = 0, target, refused, closes = 0, settled = false;
      async function exchangeAtBoundary(name, invoke) {
        if (name !== exchange) return invoke();
        try {
          if (fault === "interrupt") process.emit("SIGINT");
          else if (fault === "unrelated")
            throw Object.assign(new Error("Fixture unrelated cancellation."), { code: "cancelled" });
          else expireArmedDeadlines();
          return await invoke();
        } catch (error) {
          refused = error.code;
          throw error;
        }
      }
      NativeSession.prototype.configure = async function (resources) {
        // Policy routes configure a bootstrap core before the actual owner.
        // Raw stdin configures the operation owner directly.
        if (++configurations !== (route === "raw" ? 1 : 2)) return configure.call(this, resources);
        target = this;
        return exchangeAtBoundary("configure", () => configure.call(this, resources));
      };
      NativeSession.prototype.command = async function (name, args) {
        if (this !== target || name !== exchange || name === "configure")
          return command.call(this, name, args);
        return exchangeAtBoundary(name, () => command.call(this, name, args));
      };
      NativeSession.prototype.close = async function () {
        if (this === target && ++closes === 1 && fault === "cleanup")
          throw new Error("Fixture setup close refused.");
        await close.call(this);
        if (this === target) settled = true;
      };
      try {
        process.exitCode = await runJsonQualityCli([
          operation, "--max-check-time-ms", "60000",
          ...(route === "raw"
            ? ["--stdin", operation === "check" ? "--ndjson" : "--quiet"]
            : ["--ndjson", "--root", root,
                ...(operation !== "check" ? ["--dry-run"] : []),
                ...(route === "selected" ? ["--", "a.json"] : [])]),
        ]);
        console.error("setup " + JSON.stringify({ refused, closes, settled }));
      } finally {
        if (target && !settled) await close.call(target);
      }`;
      const result = run([
        "--input-type=module",
        "-e",
        program,
        cwd,
        route,
        exchange,
        fault,
        operation,
      ]);
      let message;
      if (route === "raw" && operation !== "check") {
        assert.equal(result.stdout, "");
        const label = ") " + code + ": ";
        const diagnostic = result.stderr
          .split(/\r?\n/u)
          .find((line) => line.includes(label));
        assert.ok(diagnostic, result.stderr);
        message = diagnostic.slice(diagnostic.indexOf(label) + label.length);
      } else {
        const event = JSON.parse(result.stdout);
        assert.ok(validateJsonQualityEvent(event));
        assert.equal(event.type, "failure");
        assert.equal(event.operation, operation);
        assert.equal(event.code, code, result.stderr + result.stdout);
        message = event.message;
      }
      if (fault === "deadline") assert.match(message, /time quota exceeded/u);
      if (fault === "interrupt")
        assert.equal(message, "JSON Quality interrupted.");
      if (fault === "unrelated")
        assert.equal(message, "Fixture unrelated cancellation.");
      if (fault === "cleanup")
        assert.match(message, /^Fixture setup close refused\./u);
      const trace = result.stderr
        .trim()
        .split("\n")
        .find((line) => line.startsWith("setup "));
      assert.ok(trace, result.stderr);
      assert.deepEqual(JSON.parse(trace.slice("setup ".length)), {
        refused: "cancelled",
        closes: fault === "cleanup" ? 2 : 1,
        settled: true,
      });
    },
  );
}

test("selected native setup forwards the caller's exact abort reason", async (t) => {
  const cwd = temporaryDirectory(t, "selected-parent-setup-");
  writeFileSync(join(cwd, "a.json"), "{}\n");
  const { NativeSession } = await import("../src/native-session.js");
  const { checkJsonFiles } = await import("../src/index.js");
  const configure = NativeSession.prototype.configure;
  const controller = new AbortController();
  const reason = new Error("Caller stopped selected setup.");
  let configurations = 0,
    refused;
  t.mock.method(
    NativeSession.prototype,
    "configure",
    async function (resources) {
      const selected = ++configurations === 2;
      if (selected) controller.abort(reason);
      try {
        return await configure.call(this, resources);
      } catch (error) {
        if (selected) refused = error.code;
        throw error;
      }
    },
  );
  await assert.rejects(
    async () => {
      for await (const event of checkJsonFiles({
        root: cwd,
        files: ["a.json"],
        signal: controller.signal,
      }))
        void event;
    },
    (error) => error === reason,
  );
  assert.equal(configurations, 2);
  assert.equal(refused, "cancelled");
});

test("the first stdin control resize forwards the owner abort before consuming input", async (t) => {
  const scratch = temporaryDirectory(t, "stdin-parent-resize-");
  const { NativeSession } = await import("../src/native-session.js");
  const { executeStdinOperation } = await import("../src/stdin-operation.js");
  const command = NativeSession.prototype.command;
  const controller = new AbortController();
  const reason = new Error("Caller stopped stdin controls.");
  let opened = false,
    refused;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      if (name !== "resize-control-state")
        return command.call(this, name, args);
      controller.abort(reason);
      try {
        return await command.call(this, name, args);
      } catch (error) {
        refused = error.code;
        throw error;
      }
    },
  );
  await assert.rejects(
    executeStdinOperation({
      operation: "format",
      source: (async function* () {
        opened = true;
        yield Buffer.from("{}\n");
      })(),
      temporaryDirectory: scratch,
      signal: controller.signal,
    }),
    (error) => error === reason,
  );
  assert.equal(opened, false);
  assert.equal(refused, "cancelled");
});

test("a write deadline retains the uncertain destination and reports rewrite capacity", (t) => {
  const cwd = temporaryDirectory(t, "cli-rewrite-deadline-");
  const destination = join(cwd, "a.json");
  writeFileSync(destination, "1");
  const program = `import { NativeSession } from "./src/native-session.js";
    import assert from "node:assert/strict";
    import { runJsonQualityCli } from "./src/cli.js";
    ${controlledDeadlineClock}
    const command = NativeSession.prototype.command;
    NativeSession.prototype.command = async function (name, args) {
      // The rename is real. Advance the clock before acknowledging it, then
      // run the active deadline callbacks rather than waiting on cold startup.
      if (name === "rewrite-written") expireArmedDeadlines();
      return command.call(this, name, args);
    };
    process.exitCode = await runJsonQualityCli([
      "format", "--write", "--ndjson", "--root", process.argv[1],
      "--max-check-time-ms", "60000", "--", "a.json",
    ]);`;
  const result = run(["--input-type=module", "-e", program, cwd]);
  const events = result.stdout.trim().split("\n").map(JSON.parse);
  assert.equal(readFileSync(destination, "utf8"), "1\n");
  assert.ok(events.some((event) => event.type === "write-preflight"));
  const final = events.at(-1);
  assert.ok(validateJsonQualityEvent(final));
  assert.equal(final.type, "write-failure");
  assert.equal(final.code, "rewrite-capacity");
  assert.equal(final.writtenPathCount, "0");
  assert.equal(final.uncertainPath, "a.json");
  assert.equal(final.stage, "replacement");
  assert.match(final.message, /time quota exceeded/u);
});

for (const [route, args] of [
  ["main", ["src/cli.js", "check", "--ndjson"]],
  ["qualification", ["src/qualification-cli.js", "--request-id", "quota"]],
]) {
  test(`${route} failure output retains an ambient byte quota when runtime JSON is malformed`, () => {
    const { stdout, stderr } = run(args, {
      JSON_QUALITY_CAPACITY_LIMITS: '{"maxToolOutputBytes":1}',
      JSON_QUALITY_RUNTIME_CONTROLS: "{",
    });
    assert.equal(stdout + stderr, "");
  });

  test(`${route} failure output retains an ambient deadline when capacity JSON is malformed`, () => {
    const { stdout, stderr } = run(args, {
      JSON_QUALITY_CAPACITY_LIMITS: "{",
      JSON_QUALITY_RUNTIME_CONTROLS: '{"maxCheckTimeMs":1}',
    });
    assert.equal(stdout + stderr, "");
  });
}

test("failure budget precedence is independent across capacity and runtime controls", () => {
  const { admission, runtime } = resolveExecutionResources();
  const defaults = [admission.maxToolOutputBytes, runtime.maxCheckTimeMs];
  const inputs = [
    [
      {
        JSON_QUALITY_CAPACITY_LIMITS: '{"maxToolOutputBytes":1}',
        JSON_QUALITY_RUNTIME_CONTROLS: "{",
      },
      [
        [[], [1, defaults[1]]],
        [["--no-capacity-limits"], [null, defaults[1]]],
        [
          ["--max-tool-output-bytes", "null"],
          [null, defaults[1]],
        ],
        [
          ["--max-tool-output-bytes", "30", "--max-check-time-ms", "37"],
          [30, 37],
        ],
        [
          ["--no-capacity-limits", "--no-capacity-limits"],
          [1, defaults[1]],
        ],
        [
          ["--no-capacity-limits", "--no-max-source-bytes=2"],
          [1, defaults[1]],
        ],
        [
          ["--max-tool-output-bytes", "null", "--max-source-bytes", "0"],
          [1, defaults[1]],
        ],
      ],
    ],
    [
      {
        JSON_QUALITY_CAPACITY_LIMITS: "{",
        JSON_QUALITY_RUNTIME_CONTROLS: '{"maxCheckTimeMs":1}',
      },
      [
        [[], [defaults[0], 1]],
        [["--no-runtime-controls"], [defaults[0], null]],
        [
          ["--max-check-time-ms", "null"],
          [defaults[0], null],
        ],
        [
          ["--max-tool-output-bytes", "30", "--max-check-time-ms", "37"],
          [30, 37],
        ],
        [
          ["--no-runtime-controls", "--no-runtime-controls"],
          [defaults[0], 1],
        ],
        [
          ["--no-runtime-controls", "--no-max-check-time-ms=20"],
          [defaults[0], 1],
        ],
        [
          ["--max-check-time-ms", "null", "--termination-grace-ms", "0"],
          [defaults[0], 1],
        ],
      ],
    ],
    [
      {
        JSON_QUALITY_CAPACITY_LIMITS: "false",
        JSON_QUALITY_RUNTIME_CONTROLS: "{",
      },
      [
        [[], [null, defaults[1]]],
        [["--capacity-limits"], defaults],
        [["--no-runtime-controls"], [null, defaults[1]]],
      ],
    ],
    [
      {
        JSON_QUALITY_CAPACITY_LIMITS: "{",
        JSON_QUALITY_RUNTIME_CONTROLS: "false",
      },
      [
        [[], [defaults[0], null]],
        [["--runtime-controls"], defaults],
        [["--no-capacity-limits"], [defaults[0], null]],
      ],
    ],
  ];
  for (const [variables, cases] of inputs) {
    const program = `import {failureBudget} from './src/cli-discovery.js';
      const observed = ${JSON.stringify(cases.map(([flags]) => flags))}.map(flags => {
        const {admission, runtime} = failureBudget(['check', ...flags]);
        return [admission.maxToolOutputBytes, runtime.maxCheckTimeMs];
      });
      process.stdout.write(JSON.stringify(observed));`;
    const { stdout } = run(
      ["--input-type=module", "-e", program],
      variables,
      0,
    );
    assert.deepEqual(
      JSON.parse(stdout),
      cases.map(([, expected]) => expected),
    );
  }
});

test("policy snapshot and resolution refusals preserve typed quota guidance", async () => {
  const { snapshotControl } = await import("../src/control-snapshot.js");
  for (const [controls, code] of [
    [{ maximumBytes: 1 }, "policy-byte-capacity"],
    [{ maximumDepth: 1 }, "policy-nesting-capacity"],
    [{ maximumManagedBytes: 1 }, "policy-managed-memory-capacity"],
    [{ deadline: 0 }, "policy-check-time-capacity"],
  ]) {
    assert.throws(() => snapshotControl({ nested: { a: 1 } }, controls), {
      code,
    });
    assert.match(
      renderHumanEvent({ type: "failure", message: "Limit reached", code }),
      /resource control/iu,
    );
  }
  const args = [
    "src/cli.js",
    "check",
    "--root",
    "assets",
    "--max-policy-bytes",
    "1",
  ];
  const limited = run([
    ...args,
    "--ndjson",
    "--",
    "default-json-quality-policy.json",
  ]);
  assert.equal(JSON.parse(limited.stdout).code, "policy-byte-capacity");
  assert.match(
    run([...args, "--", "default-json-quality-policy.json"]).stderr,
    /resource control/iu,
  );
  run(
    [
      "src/cli.js",
      "check",
      "--root",
      "assets",
      "--",
      "default-json-quality-policy.json",
    ],
    {},
    0,
  );
});

test("trusted context syntax failures retain their original attribution", () => {
  const message = "Could not parse provider configuration";
  const program = `import {runJsonQualityCli} from './src/cli.js';
    process.exitCode = await runJsonQualityCli(['check', '--ndjson'], () => {
      throw new SyntaxError(${JSON.stringify(message)});
    });`;
  const { stdout, stderr } = run(["--input-type=module", "-e", program]);
  assert.equal(stderr, "");
  const event = JSON.parse(stdout);
  assert.ok(validateJsonQualityEvent(event));
  assert.equal(event.stage, "input");
  assert.equal(event.message, message);
});

test("malformed CLI JSON names its control without exposing its value", () => {
  const invalid = "sensitive-fixture-value";
  const check = ["src/cli.js", "check", "--ndjson"];
  const format = ["src/cli.js", "format", "--dry-run", "--ndjson"];
  for (const [args, variables, control] of [
    [[...check, "--stdin", "--raw", "--contract", invalid], {}, "--contract"],
    [
      [...format, "--transform-controls", invalid, "--", "a.json"],
      {},
      "--transform-controls",
    ],
    [
      [...format, "--", "a.json"],
      { JSON_QUALITY_TRANSFORM_CONTROLS: invalid },
      "JSON_QUALITY_TRANSFORM_CONTROLS",
    ],
    [
      check,
      { JSON_QUALITY_CAPACITY_LIMITS: invalid },
      "JSON_QUALITY_CAPACITY_LIMITS",
    ],
    [
      ["src/qualification-cli.js", "--request-id", "runtime-syntax"],
      { JSON_QUALITY_RUNTIME_CONTROLS: invalid },
      "JSON_QUALITY_RUNTIME_CONTROLS",
    ],
  ]) {
    const { stdout, stderr } = run(args, variables);
    const event = JSON.parse(stdout);
    assert.ok(validateJsonQualityEvent(event));
    assert.equal(stderr, "");
    assert.match(event.message, /Invalid JSON control/);
    assert.ok(event.message.includes(control), event.message);
    assert.ok(!event.message.includes(invalid), event.message);
  }
});

test("a native logical source quota classifies a selected preview failure", (t) => {
  const fixture = temporaryDirectory(t, "rewrite-quota-");
  writeFileSync(join(fixture, "a.json"), '{"n":1}');
  const preview = (limit, status) =>
    run(
      [
        "src/cli.js",
        "format",
        "--root",
        fixture,
        "--dry-run",
        "--ndjson",
        "--max-native-logical-and-transformed-sources",
        String(limit),
        "--",
        "a.json",
      ],
      {},
      status,
    );
  const admitted = JSON.parse(preview(8, 0).stdout.trim().split("\n").at(-1));
  assert.equal(admitted.type, "format-preview-terminal");
  assert.equal(admitted.changedPathCount, "1");
  const refused = JSON.parse(preview(1, 2).stdout.trim().split("\n").at(-1));
  assert.ok(validateJsonQualityEvent(refused));
  assert.equal(refused.type, "write-failure");
  assert.equal(refused.code, "rewrite-capacity");
  assert.equal(refused.writtenPathCount, "0");
});

test("quota advice relies on typed resource owner codes", () => {
  const event = {
    schemaVersion: cohort.eventSchemaVersion,
    requestId: "source-quota",
    type: "failure",
    message: "temporary-quota",
    truncated: false,
  };
  const advice = /review the applicable resource control/;
  for (const code of [
    "source-byte-capacity",
    "logical-count-capacity",
    "native-tool-time-capacity",
    "temporary-quota",
    "temporary-reservation",
    "control-memory-target",
    "managed-target",
    "materialization-budget",
    "materialization-capacity",
  ])
    assert.match(
      renderHumanEvent({ ...event, code, message: "refused" }),
      advice,
    );
  for (const code of [
    "rewrite-failed",
    "source-capacity.json",
    "source-length-unexpected",
    "frame-buffer-capacity",
  ])
    assert.doesNotMatch(renderHumanEvent({ ...event, code }), advice);
});

test("malformed failure controls retain explicit re-enablement over disabled environment defaults", () => {
  const disabled = {
    JSON_QUALITY_CAPACITY_LIMITS: "false",
    JSON_QUALITY_RUNTIME_CONTROLS: "false",
  };
  const enabled = ["--capacity-limits", "--runtime-controls"];
  const malformed = ["--max-source-bytes", "0"];
  const finite = ["--max-tool-output-bytes", "1", "--max-check-time-ms", "37"];
  const cases = [
    enabled,
    [...enabled, ...malformed],
    ["--capacity-limits", ...malformed],
    ["--runtime-controls", ...malformed],
    [...enabled, ...malformed, ...finite],
    ["--no-capacity-limits", "--no-runtime-controls"],
    [...malformed, "--", ...enabled],
    [...malformed, "--root", "--capacity-limits"],
  ];
  const probe = `import {failureBudget} from './src/cli-discovery.js';
    const budgets = ${JSON.stringify(cases)}.map(args => {
      const {admission, runtime} = failureBudget(['check', ...args]);
      return [admission.maxToolOutputBytes, runtime.maxCheckTimeMs];
    });
    process.stdout.write(JSON.stringify(budgets));`;
  const { admission, runtime } = resolveExecutionResources();
  const defaults = [admission.maxToolOutputBytes, runtime.maxCheckTimeMs];
  const output = run(["--input-type=module", "-e", probe], disabled, 0);
  assert.deepEqual(JSON.parse(output.stdout), [
    defaults,
    defaults,
    [admission.maxToolOutputBytes, null],
    [null, runtime.maxCheckTimeMs],
    [1, 37],
    [null, null],
    [null, null],
    [null, null],
  ]);
  for (const entry of [
    ["src/cli.js", "check", "--ndjson"],
    ["src/qualification-cli.js"],
  ]) {
    const { stdout, stderr } = run(
      [...entry, ...enabled, ...malformed, "--max-tool-output-bytes", "1"],
      disabled,
    );
    assert.equal(stdout + stderr, "");
  }
});

test("independent failure controls reject malformed authority and ignore literal file tokens", () => {
  const selected = resolveExecutionResources(
    {},
    failureCliResources([
      "check",
      "--stdin",
      "--no-capacity-limits",
      "--max-check-time-ms",
      "37",
      "--unknown",
    ]),
  );
  assert.equal(selected.admission.maxToolOutputBytes, null);
  assert.equal(selected.runtime.maxCheckTimeMs, 37);
  assert.notEqual(
    resolveExecutionResources(
      {},
      failureCliResources(["check", "--", "--no-capacity-limits"]),
    ).admission.maxToolOutputBytes,
    null,
  );
  for (const args of [
    ["--max-tool-output-bytes", "0"],
    ["--max-check-time-ms", "null", "--max-check-time-ms", "2"],
    ["--runtime-controls=invalid", "--no-capacity-limits"],
    ["--no-runtime-controls=invalid", "--no-capacity-limits"],
  ])
    assert.throws(() => failureCliResources(args), TypeError);
  assert.notEqual(
    resolveExecutionResources(
      {},
      failureCliResources(["--root", "--no-capacity-limits"]),
    ).admission.maxToolOutputBytes,
    null,
  );
});

test("early CLI failures honor finite output refusal and full null or unlimited diagnostics", () => {
  const finite = run([
    "src/cli.js",
    "check",
    "--stdin",
    "--raw",
    "--ndjson",
    "--max-tool-output-bytes",
    "1",
    "--contract",
    "{",
  ]);
  assert.equal(finite.stdout, "");
  assert.equal(finite.stderr, "");
  const marker = "x".repeat(7000);
  for (const controls of [
    ["--max-tool-output-bytes", "null"],
    ["--no-capacity-limits", "--no-runtime-controls"],
    ["--max-tool-output-bytes", "20000"],
  ]) {
    const result = run([
      "src/cli.js",
      "check",
      "--stdin",
      "--ndjson",
      ...controls,
      "--unknown-" + marker,
    ]);
    const event = JSON.parse(result.stdout);
    assert.equal(event.schemaVersion, 7);
    assert.equal(event.truncated, false);
    assert.ok(event.message.includes(marker));
    assert.ok(validateJsonQualityEvent(event));
    assert.equal(result.stderr, "");
  }
  const literal = run([
    "src/cli.js",
    "check",
    "--max-tool-output-bytes",
    "1",
    "--contract",
    "{}",
    "--",
    "--no-capacity-limits",
  ]);
  assert.equal(literal.stdout + literal.stderr, "");
});

test("argument rejection chooses NDJSON only for a parsed machine option", () => {
  for (const args of [
    ["check", "--invalid-option", "--", "--ndjson"],
    ["check", "--root", "--ndjson", "--invalid-option"],
    ["check", "--no-ndjson"],
  ]) {
    const result = run(["src/cli.js", ...args]);
    assert.equal(result.stdout, "", args.join(" "));
    assert.ok(result.stderr, args.join(" "));
  }
  const machine = run([
    "src/cli.js",
    "check",
    "--request-id",
    "early",
    "--ndjson",
    "--invalid-option",
  ]);
  const event = JSON.parse(machine.stdout);
  assert.equal(event.requestId, "early");
  assert.equal(Object.hasOwn(event, "operationScope"), false);
  const repeated = run([
    "src/cli.js",
    "check",
    "--ndjson",
    "--all",
    "--all",
    "--max-tool-output-bytes",
    "1",
  ]);
  assert.equal(repeated.stdout + repeated.stderr, "");
  assert.equal(event.schemaVersion, 7);
  assert.equal(event.type, "failure");
  assert.equal(machine.stderr, "");
});

test("duplicate or invalid controls do not discard an independent failure output limit", () => {
  for (const entry of [
    ["src/cli.js", "check", "--ndjson"],
    ["src/qualification-cli.js"],
  ]) {
    for (const controls of [
      ["--max-source-bytes", "123", "--max-source-bytes", "123"],
      ["--max-check-time-ms", "invalid"],
      ["--max-check-time-ms", "50", "--max-check-time-ms", "100"],
    ]) {
      const result = run([
        ...entry,
        "--unknown",
        "--max-tool-output-bytes",
        "1",
        ...controls,
      ]);
      assert.equal(result.stdout + result.stderr, "");
    }
  }
});

test("qualification discovery and operational failures use caller output quotas", () => {
  const invalid = run([
    "src/qualification-cli.js",
    "--request-id",
    "quota-test",
    "--max-tool-output-bytes",
    "200",
    "--max-source-bytes",
    "0",
  ]);
  assert.ok(Buffer.byteLength(invalid.stdout + invalid.stderr) <= 200);
  const marker = "x".repeat(7000);
  const finite = run([
    "src/qualification-cli.js",
    "--max-tool-output-bytes",
    "1",
    "--unknown-" + marker,
  ]);
  assert.equal(finite.stdout + finite.stderr, "");
  const unlimited = run([
    "src/qualification-cli.js",
    "--max-tool-output-bytes",
    "null",
    "--unknown-" + marker,
  ]);
  assert.ok(unlimited.stderr.includes(marker));
  const operation = run([
    "src/qualification-cli.js",
    "--max-tool-output-bytes",
    "1",
  ]);
  assert.equal(operation.stdout + operation.stderr, "");
  const admitted = run([
    "src/qualification-cli.js",
    "--max-tool-output-bytes",
    "null",
  ]);
  assert.equal(JSON.parse(admitted.stdout).code, "qualification-failed");
});

test("event readers retain historical truncated diagnostics and accept complete extended messages", () => {
  const event = {
    schemaVersion: cohort.eventSchemaVersion,
    requestId: "failure-test",
    type: "failure",
    code: "operation-failed",
    message: "x".repeat(9000) + "\u001b[31m",
    truncated: false,
  };
  assert.ok(validateJsonQualityEvent(event));
  assert.ok(
    validateJsonQualityEvent({
      ...event,
      message: "x".repeat(2048),
      truncated: true,
    }),
  );
  assert.equal(validateJsonQualityEvent({ ...event, message: "" }), false);
  assert.equal(validateJsonQualityEvent({ ...event, message: 4 }), false);
  const human = renderHumanEvent(event);
  assert.ok(human.includes("x".repeat(9000)));
  assert.ok(human.includes("\\u001b[31m"));
  assert.ok(!human.includes("\u001b"));
});

test("a closed failure sink remains exit 2 without an unhandled error or a replay", async () => {
  const program = `import {writeCliFailure} from './src/cli-failure.js';
    import {resolveExecutionResources} from './src/execution-resources.js';
    const options={requestId:'closed-sink',machine:true,resources:resolveExecutionResources({}, {capacityLimits:false,runtimeControls:{maxCheckTimeMs:1000}})};
    const first=await writeCliFailure(new Error('x'.repeat(1048576)),options);
    const second=await writeCliFailure(new Error('must-not-replay'),options);
    process.stderr.write(JSON.stringify({first:String(first),second:String(second)}));process.exitCode=2;`;
  const child = spawn(
    process.execPath,
    ["--input-type=module", "-e", program],
    {
      cwd: root,
      env: environment(),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let diagnostic = "";
  child.stderr.on("data", (bytes) => {
    diagnostic += bytes;
  });
  child.stdout.destroy();
  const watchdog = setTimeout(() => child.kill(), 5000);
  try {
    const code = await new Promise((done, reject) => {
      child.once("error", reject);
      child.once("close", done);
    });
    assert.equal(code, 2, diagnostic);
    assert.deepEqual(JSON.parse(diagnostic), { first: "0", second: "0" });
  } finally {
    clearTimeout(watchdog);
  }
});

function blockedProgram(kind, duration) {
  const controls = [
    "--max-tool-output-bytes",
    "null",
    "--max-check-time-ms",
    duration,
  ];
  if (kind === "main")
    return `import {runJsonQualityCli} from './src/cli.js'; process.exitCode=await runJsonQualityCli(${JSON.stringify(["check", ...controls])},()=>{throw new Error('blocked-'+ 'x'.repeat(2*1024*1024));});`;
  return `import {runJsonQualificationCli} from './src/qualification-cli.js'; process.exitCode=await runJsonQualificationCli([...${JSON.stringify(controls)},'--trusted-root',process.cwd()+'/'+'x'.repeat(2*1024*1024),'--candidate-root',process.cwd(),'--trusted-commit-id','a'.repeat(40),'--candidate-commit-id','b'.repeat(40)]);`;
}

test("real blocked failure pipes honor finite deadlines and null beyond the old one-second ceiling", async () => {
  for (const kind of ["main", "qualification"])
    for (const duration of ["80", "null"]) {
      const began = performance.now();
      const child = spawn(
        process.execPath,
        ["--input-type=module", "-e", blockedProgram(kind, duration)],
        {
          cwd: root,
          env: environment(),
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      const target = kind === "main" ? child.stderr : child.stdout;
      const other = kind === "main" ? child.stdout : child.stderr;
      let otherOutput = "",
        output = "",
        closed = false;
      other.on("data", (bytes) => {
        otherOutput += bytes;
      });
      const finished = new Promise((done, reject) => {
        child.once("error", reject);
        child.once("close", (code, signal) => {
          closed = true;
          done({ code, signal });
        });
      });
      const exited = new Promise((done) => child.once("exit", done));
      const watchdog = setTimeout(() => child.kill(), 8000);
      try {
        if (duration === "null") {
          await new Promise((done) => setTimeout(done, 1700));
          assert.equal(
            closed,
            false,
            `${kind} unlimited delivery terminated before draining`,
          );
          target.on("data", (bytes) => {
            output += bytes;
          });
        } else {
          target.pause();
          await exited;
          assert.ok(
            performance.now() - began < 4000,
            `${kind} finite failure delivery did not stop`,
          );
          target.resume();
        }
        const result = await finished;
        assert.equal(result.signal, null, otherOutput);
        assert.equal(result.code, 2, otherOutput);
        if (duration === "null") {
          assert.ok(
            output.includes("x".repeat(2 * 1024 * 1024)),
            `${kind} incomplete error output`,
          );
          if (kind === "qualification")
            assert.ok(validateJsonQualityEvent(JSON.parse(output)));
        } else
          assert.ok(
            performance.now() - began < 4000,
            `${kind} finite failure delivery did not stop`,
          );
      } finally {
        clearTimeout(watchdog);
        if (!closed) child.kill();
      }
    }
});
