// SPDX-License-Identifier: AGPL-3.0-only
// Start a fresh process for every load. A cached Node module must never satisfy
// the test and the working directory deliberately contains a valid engine.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { temporaryDirectory } from "../temporary-directory.js";

const platform = process.platform + "-x64";
const component =
  process.env.JSON_QUALITY_NATIVE_TEST_ARTIFACTS ??
  fileURLToPath(
    new URL("../../native/prebuilt/" + platform + "/", import.meta.url),
  );
const engine =
  process.platform === "win32"
    ? "json-quality-engine.dll"
    : "json-quality-engine.so";
const host =
  process.platform === "win32"
    ? "json-quality-native.exe"
    : "json-quality-native";
const addon = "json-quality.node";
const manifest = JSON.parse(readFileSync(join(component, "component.json")));
test("the verified native layout lists one engine and two entry points", () => {
  assert.equal(manifest.schemaVersion, 5);
  assert.deepEqual(
    Object.keys(manifest.artifacts).sort(),
    [engine, host, addon].sort(),
  );
});
for (const role of [addon, host]) {
  for (const state of process.platform === "linux"
    ? ["missing", "changed", "linked"]
    : ["missing", "changed"]) {
    test(
      role + " refuses a " + state + " sibling engine before opening a session",
      (t) => {
        const dir = temporaryDirectory(t, "json-engine-");
        const target = join(dir, role);
        copyFileSync(join(component, role), target);
        if (state === "changed") {
          const bytes = readFileSync(join(component, engine));
          bytes[bytes.length - 1] ^= 1;
          writeFileSync(join(dir, engine), bytes);
        }
        if (state === "linked")
          symlinkSync(join(component, engine), join(dir, engine));
        const result = spawnSync(
          role === addon ? process.execPath : target,
          role === addon
            ? ["--eval", "require(process.argv[1])", target]
            : [join(dir, "session")],
          {
            windowsHide: true,
            cwd: component,
            input: "",
            timeout: 30000,
            encoding: "utf8",
          },
        );
        assert.ifError(result.error);
        assert.equal(result.signal, null);
        assert.equal(result.status, role === addon ? 1 : 2);
        assert.match(
          result.stderr,
          state === "changed"
            ? /native-engine-identity/u
            : /native-engine-open/u,
        );
        assert.equal(result.stdout, "");
      },
    );
  }
}

test("copied clients resolve only their adjacent engine from a Unicode path", (t) => {
  const dir = temporaryDirectory(t, "json-engine-é-");
  for (const name of [engine, addon, host])
    copyFileSync(join(component, name), join(dir, name));
  const command = spawnSync(
    process.execPath,
    [
      "--eval",
      "const client=require(process.argv[1]);const handle=client.create(process.argv[2]);process.stdout.write(client.hello(handle));client.release(handle);",
      join(dir, addon),
      join(dir, "addon-scratch"),
    ],
    { cwd: component, windowsHide: true, timeout: 30000 },
  );
  assert.ifError(command.error);
  assert.equal(command.status, 0, command.stderr.toString());
  assert.equal(
    JSON.parse(command.stdout.subarray(5).toString()).sourceInputsSha256,
    manifest.sourceInputsSha256,
  );
  // Close stdin immediately. A valid host produces a hello before the intentional EOF.
  const proc = spawnSync(join(dir, host), [join(dir, "host-scratch")], {
    cwd: component,
    windowsHide: true,
    input: "",
    timeout: 30000,
    env: { ...process.env, PATH: "" },
  });
  assert.ifError(proc.error);
  assert.equal(proc.status, 2);
  assert.equal(proc.stdout[0], "J".charCodeAt(0));
  const end = 5 + proc.stdout.readUInt32LE(1);
  assert.equal(
    JSON.parse(proc.stdout.subarray(5, end).toString()).sourceInputsSha256,
    manifest.sourceInputsSha256,
  );
  assert.equal(proc.stdout[end], "E".charCodeAt(0));
});

// Each worker gets its own Node environment. Ending one must not unload the
// engine underneath a still-live session, or prevent a later worker opening it.
test(
  "engine lifetime spans overlapping worker environments",
  { timeout: 30000 },
  async (t) => {
    const directory = temporaryDirectory(t, "json-engine-workers-");
    async function start(name) {
      const worker = new Worker(
        `
      const {workerData,parentPort}=require("node:worker_threads");
      const client=require(workerData.addon);
      const handle=client.create(workerData.scratch);
      const hello=()=>parentPort.postMessage(JSON.parse(client.hello(handle).subarray(5).toString()));
      parentPort.once("message",()=>{hello();client.release(handle);});
      hello();
    `,
        {
          eval: true,
          workerData: {
            addon: join(component, addon),
            scratch: join(directory, name),
          },
        },
      );
      t.after(() => worker.terminate());
      const [hello] = await once(worker, "message");
      assert.equal(hello.sourceInputsSha256, manifest.sourceInputsSha256);
      return async () => {
        const next = once(worker, "message"),
          exit = once(worker, "exit");
        worker.postMessage("release");
        const [reply] = await next;
        assert.deepEqual(reply, hello);
        assert.deepEqual(await exit, [0]);
      };
    }
    const first = await start("first"),
      second = await start("second");
    await first();
    const third = await start("third");
    await second();
    await third();
  },
);
