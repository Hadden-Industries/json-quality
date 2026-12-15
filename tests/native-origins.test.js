// SPDX-License-Identifier: AGPL-3.0-only
/** Exercise staging against both complete component trees in a disposable copy. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  shortDirectoryPath,
  temporaryDirectory,
} from "./temporary-directory.js";
import { nativeProvider } from "./native-origin-fixture.js";
import { acquireNativeProduction } from "../scripts/native-origins.js";

test("early admission reads metadata only and preserves a provider cap and build-only scope", async () => {
  const fixture = nativeProvider("matched", "build-only");
  const check = () => acquireNativeProduction({ ...fixture, mode: "check" });
  const result = await check();
  for (const origin of Object.values(result.platforms)) {
    assert.equal(origin.scope, "build-only");
    assert.equal(
      (Date.parse(origin.expiresAt) - Date.parse(origin.createdAt)) / 86400000,
      14,
    );
  }
  const { data } = fixture;
  const first = data.get("/actions/artifacts/60");
  first.id = 200;
  await assert.rejects(check(), /200 !== 60/u);
  first.id = 60;
  first.expired = true;
  await assert.rejects(check(), /expired/u);
  first.expired = false;
  const attempt = "/actions/runs/40/attempts/";
  for (const origin of Object.values(fixture.origins.platforms))
    origin.selectedAttempt = 2;
  data.set(attempt + "2", { ...data.get(attempt + "1"), run_attempt: 2 });
  const jobs = data
    .get(attempt + "1/jobs?per_page=100")
    .jobs.map((job) => ({ ...job, run_attempt: 2, id: job.id + 300 }));
  data.set(attempt + "2/jobs?per_page=100", { jobs, total_count: jobs.length });
  const retained = await check();
  assert.equal(retained.platforms["win32-x64"].binding.attempt, 1);
  assert.equal(retained.platforms["win32-x64"].binding.jobId, 51);
  data.delete(attempt + "1/jobs?per_page=100");
  await assert.rejects(
    check(),
    /Unexpected provider read .*attempts\/1\/jobs/u,
  );
  assert.ok(!fixture.requests.some((path) => path.endsWith("/zip")));
});

const platforms = ["win32-x64", "linux-x64"];
const root = new URL("../", import.meta.url);

test("adoption resolves the original checks and writes only the exact reviewed pair", (t) => {
  const directory = temporaryDirectory(t, "adopt-");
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
    cpSync(new URL(path, root), join(directory, path), { recursive: true });
  const fixture = new URL("native-origin-fixture.js", import.meta.url);
  const program = `
    import {nativeProvider} from ${JSON.stringify(fixture.href)};
    import {acquireNativeProduction} from "./scripts/native-origins.js";
    import assert from "node:assert/strict";
    const {selection,read,origins,now}=nativeProvider("matched","build-only");
    const result=await acquireNativeProduction({mode:"adopt",selection,read,now});
    assert.deepEqual(result,origins);
  `;
  const temp = shortDirectoryPath(temporaryDirectory(t, "native-adopt-temp-"));
  const run = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", program],
    {
      cwd: directory,
      env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp },
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
    },
  );
  assert.ifError(run.error);
  assert.equal(run.status, 0, run.stderr);
  const pair = JSON.parse(
    readFileSync(join(directory, "native/production-origins.json")),
  );
  assert.equal(pair.schemaVersion, 2);
  for (const platform of platforms) {
    const origin = pair.platforms[platform];
    assert.equal(origin.scope, "build-only");
    for (const [member, digest] of Object.entries(origin.files))
      assert.equal(
        createHash("sha256")
          .update(
            readFileSync(join(directory, "native/prebuilt", platform, member)),
          )
          .digest("hex"),
        digest,
      );
  }
});

function stageFixture(t) {
  const directory = temporaryDirectory(t, "native-pair-");
  for (const path of ["native", "assets/native-packages.json", "schemas"])
    cpSync(new URL(path, root), join(directory, path), { recursive: true });
  const sources = {};
  const origins = {
    schemaVersion: 2,
    repository: "Hadden-Industries/json-quality",
    platforms: {},
  };
  for (const platform of platforms) {
    const source = (sources[platform] = join(directory, platform));
    cpSync(join(directory, "native/prebuilt", platform), source, {
      recursive: true,
    });
    const files = {};
    for (const entry of readdirSync(source, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!entry.isFile()) continue;
      const path = join(entry.parentPath, entry.name);
      files[path.slice(source.length + 1).replaceAll("\\", "/")] = createHash(
        "sha256",
      )
        .update(readFileSync(path))
        .digest("hex");
    }
    origins.platforms[platform] = {
      files,
      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
    };
  }
  const run = (...args) =>
    spawnSync(
      process.platform === "win32" ? "python" : "python3",
      ["native/stage.py", ...args],
      { cwd: directory, encoding: "utf8", windowsHide: true, timeout: 30000 },
    );
  const request = () => {
    writeFileSync(
      join(directory, "request.json"),
      JSON.stringify({ sources, origins }),
    );
  };
  const pair = (...args) => {
    request();
    return run("--pair", "request.json", ...args);
  };
  // Inject filesystem failures in a disposable Python child while exercising
  // the actual pair owner, including its preflight and cleanup paths.
  const interrupt = (fault) => {
    request();
    return spawnSync(
      process.platform === "win32" ? "python" : "python3",
      [
        "-B",
        "-c",
        `
import json, os, sys
from pathlib import Path
sys.path.insert(0,str(Path("native").resolve()))
import stage
request=json.loads(Path("request.json").read_text())
marker=Path("native/production-origins.incomplete.json").resolve()
${fault}
stage.stage_pair(request, True)
`,
      ],
      { cwd: directory, encoding: "utf8", windowsHide: true, timeout: 30000 },
    );
  };
  return { directory, sources, origins, run, pair, interrupt };
}

test("archive restoration survives upload expiry and cannot change the selected origins", (t) => {
  const { directory, sources, origins, run } = stageFixture(t);
  const target = join(directory, "native/production-origins.json");
  const file = join(directory, "native/prebuilt/win32-x64/component.json");
  for (const origin of Object.values(origins.platforms))
    origin.expiresAt = "2020-01-01T00:00:00Z";
  writeFileSync(target, JSON.stringify(origins));
  const pins = readFileSync(target);
  const restore = () => {
    writeFileSync(
      join(directory, "restore.json"),
      JSON.stringify({ sources, origins }),
    );
    return run("--restore-pair", "restore.json", "--replace");
  };
  const original = readFileSync(file);
  writeFileSync(file, "stale");
  const selected = origins.platforms["linux-x64"];
  selected.expiresAt = "2099-01-01T00:00:00Z";
  assert.match(restore().stderr, /restoration pins changed/u);
  assert.equal(readFileSync(file, "utf8"), "stale");
  selected.expiresAt = "2020-01-01T00:00:00Z";
  const result = restore();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readFileSync(file), original);
  assert.deepEqual(readFileSync(target), pins);
});

test("locked pair intake refuses either unavailable expiry before writing any payload", (t) => {
  const { directory, origins, pair } = stageFixture(t);
  const marker = join(directory, "native/production-origins.incomplete.json");
  const target = join(directory, "native/production-origins.json");
  const original = readFileSync(target);
  const sentinel = join(directory, "native/prebuilt/win32-x64/component.json");
  writeFileSync(sentinel, "old component");
  for (const [platform, expiry] of [
    ["win32-x64", "2020-01-01T00:00:00Z"],
    ["linux-x64", "2020-01-01T00:00:00Z"],
    ["linux-x64", "2099-01-01T00:00:00"],
    ["win32-x64", undefined],
  ]) {
    const item = origins.platforms[platform];
    const saved = item.expiresAt;
    item.expiresAt = expiry;
    const refused = pair("--replace");
    assert.ifError(refused.error);
    assert.notEqual(refused.status, 0);
    assert.match(
      refused.stderr,
      new RegExp(platform + " native artifact (?:expired|expiry)", "u"),
    );
    assert.equal(existsSync(marker), false);
    assert.equal(readFileSync(sentinel, "utf8"), "old component");
    assert.deepEqual(readFileSync(target), original);
    item.expiresAt = saved;
  }
});

test("expiry during copy stops the pair even if the wall clock rolls back and preserves the incomplete marker", (t) => {
  const { directory, origins, interrupt, pair } = stageFixture(t);
  const marker = join(directory, "native/production-origins.incomplete.json");
  const target = join(directory, "native/production-origins.json");
  const original = readFileSync(target);
  origins.platforms["linux-x64"].expiresAt = new Date(
    Date.now() + 86400000,
  ).toISOString();
  const refused = interrupt(`
import time
copy=stage.shutil.copyfile
elapsed=time.monotonic_ns
wall=time.time_ns
def expire_during_transfer(source,destination):
    copy(source,destination)
    print("copied",flush=True)
    time.monotonic_ns=lambda:elapsed()+2*86400*10**9
    time.time_ns=lambda:wall()-3600*10**9
stage.shutil.copyfile=expire_during_transfer
`);
  assert.ifError(refused.error);
  assert.match(refused.stderr, /linux-x64 native artifact expired/u);
  assert.equal(refused.stdout.trim(), "copied");
  assert.deepEqual(readFileSync(target), original);
  const pending = readFileSync(marker);
  assert.deepEqual(JSON.parse(pending), origins);
  const retry = interrupt(`
import time
wall=time.time_ns
time.time_ns=lambda:wall()+2*86400*10**9
`);
  assert.match(retry.stderr, /linux-x64 native artifact expired/u);
  origins.platforms["linux-x64"].expiresAt =
    origins.platforms["win32-x64"].expiresAt;
  assert.match(pair("--replace").stderr, /different incomplete/u);
  assert.deepEqual(readFileSync(marker), pending);
  assert.deepEqual(readFileSync(target), original);
});

test("the locked commit refuses expiry at the final origin readback", (t) => {
  const { directory, origins, interrupt } = stageFixture(t);
  const marker = join(directory, "native/production-origins.incomplete.json");
  const target = join(directory, "native/production-origins.json");
  const original = readFileSync(target);
  origins.platforms["win32-x64"].expiresAt = "2099-01-01T00:00:00Z";
  origins.platforms["linux-x64"].expiresAt = "2099-01-02T00:00:00Z";
  const refused = interrupt(`
import time
from datetime import datetime
read=Path.read_text
def expire_on_readback(self,*args,**kwargs):
    result=read(self,*args,**kwargs)
    if self==marker:
        deadline=datetime.fromisoformat("2099-01-01T00:00:00Z")
        time.time_ns=lambda:int(deadline.timestamp())*10**9
        print("read back",flush=True)
    return result
Path.read_text=expire_on_readback
`);
  assert.ifError(refused.error);
  assert.match(refused.stdout, /read back/u);
  assert.match(refused.stderr, /win32-x64 native artifact expired/u);
  assert.deepEqual(readFileSync(target), original);
  assert.deepEqual(JSON.parse(readFileSync(marker)), origins);
});

test("native staging rejects an extra notice even when both producer inventories agree", (t) => {
  const { sources, run } = stageFixture(t);
  const source = sources["win32-x64"];
  const inventory = join(source, "notice-inventory.json");
  const build = join(source, "build-evidence.json");
  const notices = JSON.parse(readFileSync(inventory)),
    evidence = JSON.parse(readFileSync(build));
  const additional = Buffer.from("not part of any admitted dependency");
  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
  writeFileSync(join(source, "notices/extra.txt"), additional);
  notices.originalFiles.push({
    path: "extra.txt",
    sha256: sha(additional),
    bytes: additional.length,
  });
  writeFileSync(inventory, JSON.stringify(notices));
  evidence.artifactFiles["notice-inventory.json"] = sha(
    readFileSync(inventory),
  );
  evidence.artifactFiles["notices/extra.txt"] = sha(additional);
  writeFileSync(build, JSON.stringify(evidence));
  const result = run("--artifacts", source, "--verify-only");
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unexpected producer notice inventory/u);
});

for (const platform of platforms)
  test(
    "a directory at an expected " +
      platform +
      " target prevents either tree changing",
    (t) => {
      const { directory, pair } = stageFixture(t);
      const target = join(
        directory,
        "native/prebuilt",
        platform,
        "json-quality.node",
      );
      renameSync(target, join(directory, "original.node"));
      mkdirSync(target);
      const sentinel = join(
        directory,
        "native/prebuilt/win32-x64/THIRD-PARTY-NOTICES.txt",
      );
      writeFileSync(sentinel, "old payload");
      const result = pair("--replace");
      assert.ifError(result.error);
      assert.notEqual(result.status, 0);
      assert.ok(
        readFileSync(sentinel, "utf8") === "old payload",
        "First payload changed before preflight completed",
      );
      assert.equal(
        existsSync(
          join(directory, "native/production-origins.incomplete.json"),
        ),
        false,
      );
      assert.deepEqual(readdirSync(target), []);
    },
  );

test("a failed pending marker write leaves no partial adoption and the same verified inputs retry cleanly", (t) => {
  const { directory, pair, interrupt } = stageFixture(t);
  const before = readdirSync(join(directory, "native")).sort();
  const result = interrupt(`
original_open=Path.open
def failing_open(self,mode="r",*args,**kwargs):
    output=original_open(self,mode,*args,**kwargs)
    if "x" in mode:
        write=output.write
        def partial(data):
            write(data[:4])
            output.flush()
            raise OSError("fixture: partial marker write")
        output.write=partial
    return output
Path.open=failing_open
`);
  assert.ifError(result.error);
  assert.match(result.stderr, /fixture: partial marker write/u);
  assert.deepEqual(readdirSync(join(directory, "native")).sort(), before);
  const retried = pair("--replace");
  assert.equal(retried.status, 0, retried.stderr);
});

test("a conflicting marker arriving during publication is preserved before any payload copy", (t) => {
  const { directory, interrupt } = stageFixture(t);
  const sentinel = join(
    directory,
    "native/prebuilt/win32-x64/THIRD-PARTY-NOTICES.txt",
  );
  writeFileSync(sentinel, "prior");
  const result = interrupt(`
flush=os.fsync
def concurrent_marker(fd):
    flush(fd)
    marker.write_text("other operation")
os.fsync=concurrent_marker
`);
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.equal(
    readFileSync(
      join(directory, "native/production-origins.incomplete.json"),
      "utf8",
    ),
    "other operation",
  );
  assert.equal(readFileSync(sentinel, "utf8"), "prior");
  assert.ok(
    !readdirSync(join(directory, "native")).some((name) =>
      name.startsWith(".native-pair-"),
    ),
  );
});

// A second independent process starts at an exact publication boundary.
// The outer fixture owns and waits for every child, with no scheduler sleeps.
const contend = `
import subprocess
def contender(*args):
    child = subprocess.run([sys.executable, "-B", "native/stage.py", *args, "--replace"],
                           capture_output=True, text=True, timeout=8)
    print(json.dumps({"status": child.returncode, "stderr": child.stderr}), flush=True)
`;

test("overlapping same-pair and single-tree updates cannot erase an interrupted owner's marker", (t) => {
  const { directory, origins, interrupt, pair } = stageFixture(t);
  const marker = join(directory, "native/production-origins.incomplete.json");
  const target = join(directory, "native/production-origins.json");
  const before = readFileSync(target);
  const interrupted = interrupt(
    contend +
      `
def interrupted_copy(source, destination):
    contender("--pair", "request.json")
    contender("--artifacts", request["sources"]["linux-x64"])
    destination.write_bytes(b"partial")
    os._exit(73)
stage.shutil.copyfile=interrupted_copy
`,
  );
  assert.ifError(interrupted.error);
  assert.equal(interrupted.status, 73, interrupted.stderr);
  const results = interrupted.stdout.trim().split(/\r?\n/u).map(JSON.parse);
  assert.equal(results.length, 2);
  for (const result of results) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /exclusive native staging lock/u);
  }
  assert.deepEqual(readFileSync(target), before);
  assert.deepEqual(JSON.parse(readFileSync(marker)), origins);
  const retry = pair("--replace");
  assert.equal(retry.status, 0, retry.stderr);
  assert.equal(existsSync(marker), false);
  assert.deepEqual(JSON.parse(readFileSync(target)), origins);
});

test("the staging lock covers single-tree publication and the pair's final rename", (t) => {
  const { interrupt } = stageFixture(t);
  const single = interrupt(
    contend +
      `
def stop_at_copy(*args):
    contender("--pair", "request.json")
    os._exit(74)
stage.shutil.copyfile=stop_at_copy
sys.argv=["stage.py", "--artifacts",request["sources"]["win32-x64"],"--replace"]
stage.main()
`,
  );
  assert.ifError(single.error);
  assert.equal(single.status, 74, single.stderr);
  assert.match(
    JSON.parse(single.stdout).stderr,
    /exclusive native staging lock/u,
  );
  const final = interrupt(
    contend +
      `
replace=Path.replace
def at_commit(self, target):
    if self == marker:
        contender("--pair", "request.json")
    return replace(self,target)
Path.replace=at_commit
`,
  );
  assert.ifError(final.error);
  assert.equal(final.status, 0, final.stderr);
  const [conflict, owner] = final.stdout.trim().split(/\r?\n/u).map(JSON.parse);
  assert.match(conflict.stderr, /exclusive native staging lock/u);
  assert.equal(owner.state, "staged");
});

test("death immediately after marker publication cannot strand a second link", (t) => {
  const { directory, origins, interrupt, pair } = stageFixture(t);
  const marker = join(directory, "native/production-origins.incomplete.json");
  const result = interrupt(`
def die_before_cleanup(self,*args):
    if marker.is_file():
        os._exit(75)
    raise AssertionError("marker was not published")
stage.tempfile.TemporaryDirectory.__exit__=die_before_cleanup
`);
  assert.ifError(result.error);
  assert.equal(result.status, 75, result.stderr);
  assert.deepEqual(JSON.parse(readFileSync(marker)), origins);
  assert.equal(statSync(marker).nlink, 1);
  const retried = pair("--replace");
  assert.equal(retried.status, 0, retried.stderr);
  assert.equal(existsSync(marker), false);
});

test("an interruption at the first copy leaves a complete restartable marker", (t) => {
  const { directory, origins, interrupt, pair } = stageFixture(t);
  const target = join(directory, "native/production-origins.json");
  const marker = join(directory, "native/production-origins.incomplete.json");
  const old = readFileSync(target);
  const result = interrupt(`
def stop_before_copy(*args):
    raise KeyboardInterrupt("fixture: stop before copy")
stage.shutil.copyfile=stop_before_copy
`);
  assert.ifError(result.error);
  assert.match(result.stderr, /fixture: stop before copy/u);
  assert.deepEqual(readFileSync(target), old);
  assert.deepEqual(JSON.parse(readFileSync(marker)), origins);
  const retry = pair("--replace");
  assert.equal(retry.status, 0, retry.stderr);
  assert.deepEqual(JSON.parse(readFileSync(target)), origins);
  assert.equal(existsSync(marker), false);
});

test("staging refuses even a self-enrolled unexpected producer member", (t) => {
  const { sources, run } = stageFixture(t);
  const source = sources["win32-x64"];
  const file = join(source, "build-evidence.json");
  const evidence = JSON.parse(readFileSync(file));
  writeFileSync(join(source, "unexpected"), "not shipped");
  evidence.artifactFiles.unexpected = createHash("sha256")
    .update("not shipped")
    .digest("hex");
  writeFileSync(file, JSON.stringify(evidence));
  const result = run("--artifacts", source, "--replace");
  assert.match(result.stderr, /Unexpected producer member/u);
  assert.notEqual(result.status, 0);
});

test("pair adoption preflights both trees and resumes only the same interrupted update", (t) => {
  const { directory, origins, sources, pair } = stageFixture(t);
  const marker = join(directory, "native/production-origins.incomplete.json");
  const target = join(directory, "native/production-origins.json");
  const old = readFileSync(target);
  const first = join(directory, "native/prebuilt/win32-x64/component.json");
  writeFileSync(first, "old component");
  assert.match(pair().stderr, /explicit --replace/u);
  const extra = join(sources["linux-x64"], "unexpected");
  writeFileSync(extra, "preserve");
  assert.match(pair("--replace").stderr, /Producer artifact drift/u);
  assert.equal(readFileSync(extra, "utf8"), "preserve");
  assert.equal(readFileSync(first, "utf8"), "old component");
  assert.deepEqual(readFileSync(target), old);
  assert.equal(existsSync(marker), false);
  sources["linux-x64"] = join(directory, "fresh-linux");
  cpSync(join(directory, "native/prebuilt/linux-x64"), sources["linux-x64"], {
    recursive: true,
  });
  writeFileSync(marker, JSON.stringify({ ...origins, schemaVersion: 1 }));
  assert.match(pair("--replace").stderr, /different incomplete/u);
  writeFileSync(marker, JSON.stringify(origins));
  const result = pair("--replace");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(marker), false);
  assert.deepEqual(JSON.parse(readFileSync(target)), origins);
  assert.deepEqual(
    readFileSync(first),
    readFileSync(join(sources["win32-x64"], "component.json")),
  );
});
