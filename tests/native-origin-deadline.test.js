// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { nativeProvider } from "./native-origin-fixture.js";
import { acquireNativeProduction } from "../scripts/native-origins.js";
import { verifyNativeOriginPair } from "../scripts/release-distribution.js";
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

test("the first upload must still be live when the second platform completes", async () => {
  const f = nativeProvider("matched");
  const first = f.origins.platforms["linux-x64"];
  first.expiresAt = new Date(f.now() + 1000).toISOString();
  f.data.get("/actions/artifacts/60").expires_at = first.expiresAt;
  const check = async (elapsed) => {
    let time = f.now();
    return acquireNativeProduction({
      mode: "check",
      origins: f.origins,
      now: () => time,
      read: async (path) => {
        const value = await f.read(path);
        if (path === "/actions/artifacts/61") time += elapsed;
        return value;
      },
    });
  };
  assert.deepEqual(await check(999), f.origins);
  assert.ok(
    f.requests.indexOf("/actions/artifacts/60") <
      f.requests.indexOf("/actions/artifacts/61"),
  );
  await assert.rejects(check(1000), /linux-x64.*expired/u);
  // The retained reader only verifies historical evidence integrity.
  assert.doesNotThrow(() => verifyNativeOriginPair(f.origins.platforms));
});

test("native downloads refuse shortened, extended or shifted lifetimes on either metadata reread", async () => {
  const f = nativeProvider("matched");
  for (const [field, delta] of [
    ["expires_at", -1000],
    ["expires_at", 1000],
    ["created_at", 1000],
  ]) {
    for (const changeAt of [2, 3]) {
      let reads = 0;
      const start = f.requests.length;
      await assert.rejects(
        acquireNativeProduction({
          ...f,
          mode: "freeze",
          read: async (path) => {
            const value = await f.read(path);
            if (path !== "/actions/artifacts/60" || ++reads !== changeAt)
              return value;
            const changed = new Date(
              Date.parse(value[field]) + delta,
            ).toISOString();
            assert.ok(Date.parse(changed) !== Date.parse(value[field]));
            return { ...value, [field]: changed };
          },
        }),
        /Selected original artifact lifetime changed/u,
      );
      assert.equal(reads, changeAt);
      const requests = f.requests.slice(start);
      assert.equal(
        requests.includes("/actions/artifacts/60/zip"),
        changeAt === 3,
      );
      assert.ok(!requests.includes("/actions/artifacts/61"));
    }
  }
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
    import fs,{readFileSync} from "node:fs";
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
    // Saving the request is the last preparation before launching replacement.
    // Expire the first upload during that write, still inside the time budget.
    const write=fs.writeFileSync;
    let pause=1000;
    fs.writeFileSync=(path,...args)=>{
      write(path,...args);
      if(String(path).endsWith("adoption.json"))elapsed+=pause;
    };
    syncBuiltinESMExports();
    const adopt=()=>acquireNativeProduction({
      mode:"adopt",selection:f.selection,read:f.read,now:()=>start+elapsed,
    });
    const linux=f.data.get("/actions/artifacts/60");
    const expires=linux.expires_at;
    linux.expires_at=new Date(start+3000).toISOString();
    stageDuration=1000;
    elapsed=0;
    calls.length=0;
    await assert.rejects(adopt(),/linux-x64.*expired/u);
    assert.deepEqual(calls.map(([kind])=>kind),["verify","verify"]);
    assert.deepEqual(JSON.parse(readFileSync("native/production-origins.json")),f.origins);
    // A different upload may expire after the replacement starts.
    linux.expires_at=expires;
    // Leave enough real child time for slower workers. The synthetic clock
    // advances to the exact cutoff when the replacement process returns.
    f.data.get("/actions/artifacts/61").expires_at=new Date(start+90000).toISOString();
    stageDuration=30000;
    pause=0;
    elapsed=0;
    calls.length=0;
    await assert.rejects(adopt(),/win32-x64.*expired/u);
    assert.deepEqual(calls,[["verify",600000],["verify",600000],["replace",30000]]);
  `;
  const result = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", program],
    { cwd: root, windowsHide: true, encoding: "utf8", timeout: 60000 },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});
