// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { nativeProvider } from "./native-origin-fixture.js";
import { acquireNativeProduction } from "../scripts/native-origins.js";
import { budgets } from "../scripts/qualification-budgets.js";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { temporaryDirectory } from "./temporary-directory.js";

test("a late native provider response cannot grant credit or initiate another read", async () => {
  const f = nativeProvider("matched");
  let elapsed = 0;
  await assert.rejects(
    acquireNativeProduction({
      mode: "check",
      origins: f.origins,
      now: () => f.now() + elapsed,
      read: async (path) => {
        const result = await f.read(path);
        elapsed = budgets.collection;
        return result;
      },
    }),
    /Native collection deadline/u,
  );
  assert.deepEqual(f.requests, ["/actions/runs/40/attempts/1"]);
});

test("native pair verification consumes the original budget and cannot replace after expiry", (t) => {
  const root = temporaryDirectory(t, "native-deadline-");
  for (const path of [
    "native",
    "assets",
    "schemas",
    "scripts",
    "src",
    "package.json",
    ".github/workflows/native.yml",
    ".github/workflows/native-producer.yml",
  ])
    cpSync(new URL("../" + path, import.meta.url), join(root, path), {
      recursive: true,
    });
  const fixture = new URL("native-origin-fixture.js", import.meta.url);
  // Keep the real Python verification, extraction and staging calls confined to
  // this copy. Advance the clock only when each subprocess has settled.
  const program = `
    import assert from "node:assert/strict";
    import child from "node:child_process";
    import {readFileSync} from "node:fs";
    import {syncBuiltinESMExports} from "node:module";
    import {nativeProvider} from ${JSON.stringify(fixture.href)};
    import {acquireNativeProduction} from "./scripts/native-origins.js";
    const f=nativeProvider("matched"), start=f.now();
    const spawn=child.spawnSync;
    const calls=[];
    const original=readFileSync("native/production-origins.json");
    let elapsed=0,stageDuration=450000;
    child.spawnSync=(exe,args,options)=>{
      const result=spawn(exe,args,options);
      if(args.includes("--verify-only")||args.includes("--pair")){
        calls.push([args.includes("--pair")?"replace":"verify",options.timeout]);
        elapsed+=stageDuration;
      }
      return result;
    };
    syncBuiltinESMExports();
    for (const mode of ["check","adopt"]) {
      elapsed=0;
      calls.length=0;
      await assert.rejects(acquireNativeProduction({
        ...f,mode,now:()=>start+elapsed,
      }),/Native collection deadline/u);
      assert.deepEqual(calls,[["verify",600000],["verify",450000]]);
      if(mode==="check")assert.deepEqual(f.requests,[]);
      assert.deepEqual(readFileSync("native/production-origins.json"),original);
    }
    // A replacement may finish before the parent observes the late return.
    // Verify its real timeout and bytes separately from the rejected credit.
    stageDuration=400000;
    elapsed=0;
    calls.length=0;
    await assert.rejects(acquireNativeProduction({
      mode:"adopt",selection:f.selection,read:f.read,now:()=>start+elapsed,
    }),/Native collection deadline/u);
    assert.deepEqual(calls,[["verify",600000],["verify",500000],["replace",100000]]);
    assert.deepEqual(JSON.parse(readFileSync("native/production-origins.json")),f.origins);
  `;
  const result = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", program],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 60000 },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});
