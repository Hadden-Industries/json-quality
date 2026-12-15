// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import childProcess, { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import test from "node:test";
import {
  discoverRepositorySources as discover,
  gitRecords,
  recheckRepositoryDiscovery,
  requireWorktreeRoot,
} from "../../src/repository-discovery.js";
import {
  captureRepositorySource,
  recheckRepositorySource,
} from "../../src/repository-source.js";
import { NativeSession, nativeTemporaryRoot } from "./client.mjs";
import { temporaryRepository } from "../temporary-repository.js";

const probeLimits = { maxGitTimeMs: null, maxGitOutputBytes: null };

function replaceWorktreeProbe(t, start) {
  const spawn = childProcess.spawn;
  const fixture = t.mock.method(
    childProcess,
    "spawn",
    (tool, args, options) => {
      if (tool !== "git" || args[2] !== "rev-parse")
        return spawn(tool, args, options);
      return start((script) =>
        spawn(process.execPath, ["-e", script], options),
      );
    },
  );
  syncBuiltinESMExports();
  t.after(() => {
    fixture.mock.restore();
    syncBuiltinESMExports();
  });
}

test("the worktree probe admits its exact reply with bounded combined diagnostics", async (t) => {
  const root = temporaryRepository(t, "worktree-reply-");
  await requireWorktreeRoot(root, { ...probeLimits, maxGitOutputBytes: 6 });
  let program =
    "process.stdout.write('\\ntrue\\n'); process.stderr.write('x'.repeat(8192));";
  replaceWorktreeProbe(t, (start) => start(program));
  await requireWorktreeRoot(root, probeLimits);
  await requireWorktreeRoot(root, { ...probeLimits, maxGitOutputBytes: 8198 });
  await assert.rejects(
    requireWorktreeRoot(root, { ...probeLimits, maxGitOutputBytes: 8197 }),
    { code: "git-output-byte-capacity" },
  );
  program = "process.stdout.write('\\ntrue\\ntrailing');";
  await assert.rejects(requireWorktreeRoot(root, probeLimits), {
    code: "worktree-root-required",
  });
});

test("a worktree probe timeout settles an owned process after the configured grace", async (t) => {
  const root = temporaryRepository(t, "worktree-timeout-");
  const signals = [];
  replaceWorktreeProbe(t, (start) => {
    const child = start("setTimeout(() => {}, 800);");
    const kill = child.kill.bind(child);
    child.kill = (signal) => {
      signals.push({ signal: signal ?? "SIGTERM", at: performance.now() });
      return signal === "SIGKILL" ? kill(signal) : true;
    };
    return child;
  });
  const grace = 40;
  await assert.rejects(
    requireWorktreeRoot(
      root,
      { ...probeLimits, maxGitTimeMs: 200 },
      undefined,
      undefined,
      grace,
    ),
    { code: "git-time-capacity" },
  );
  assert.deepEqual(
    signals.map(({ signal }) => signal),
    ["SIGTERM", "SIGKILL"],
  );
  assert.ok(signals[1].at - signals[0].at >= grace - 1);
});

test(
  "cancelling a worktree probe kills a POSIX child that ignores SIGTERM",
  {
    skip: process.platform === "win32",
  },
  async (t) => {
    const root = temporaryRepository(t, "worktree-cancel-");
    const controller = new AbortController();
    const reason = new Error("fixture cancelled the worktree probe");
    let child;
    replaceWorktreeProbe(t, (start) => {
      child = start(
        "process.on('SIGTERM', () => {}); process.stdout.write('\\n'); setTimeout(() => {}, 800);",
      );
      child.stdout.once("data", () => controller.abort(reason));
      return child;
    });
    await assert.rejects(
      requireWorktreeRoot(root, probeLimits, undefined, controller.signal, 40),
      (error) => error === reason,
    );
    assert.equal(child.signalCode, "SIGKILL");
  },
);

// These fixtures exercise census admission with no configured exclusions.
async function discoverRepositorySources(options) {
  for await (const event of discover(options)) assert.fail(event.type);
}

test("Git record decoding preserves raw observations, split Unicode and independent streams", async (t) => {
  const root = temporaryRepository(t, "repository-git-records-");
  async function read(input) {
    // Git's raw blob output gives the real pipe arbitrary record boundaries.
    const oid = execFileSync(
      "git",
      ["-C", root, "hash-object", "-w", "--stdin"],
      {
        input,
        windowsHide: true,
        encoding: "utf8",
      },
    ).trim();
    const observation = createHash("sha256");
    const entries = [];
    for await (const entry of gitRecords(
      "git",
      root,
      ["cat-file", "blob", oid],
      { maxGitTimeMs: null, maxGitOutputBytes: input.length },
      undefined,
      { observation },
    ))
      entries.push(entry);
    assert.equal(
      observation.digest("hex"),
      createHash("sha256").update(input).digest("hex"),
    );
    return entries;
  }
  const entries = [
    "\uFEFFfirst",
    "a".repeat(65526) + "🐈",
    "é東京".repeat(25000),
    "\uFEFFlast",
  ];
  const payload = (records) => Buffer.from(records.join("\0") + "\0");
  const reverse = [...entries].reverse();
  assert.deepEqual(
    await Promise.all([read(payload(entries)), read(payload(reverse))]),
    [entries, reverse],
  );
  await assert.rejects(
    read(Buffer.from("first\0\0")),
    /Empty Git path record/u,
  );
  await assert.rejects(
    read(Buffer.from("first\0last")),
    /Truncated Git path record/u,
  );
  await assert.rejects(
    read(Buffer.from([0x61, 0, 0xf0, 0x9f])),
    /encoded data/u,
  );
  await assert.rejects(read(Buffer.from([0xff, 0])), /encoded data/u);
});

test("real repository discovery rescues tracked boundaries and includes ignored owned JSON", async () => {
  const root = await mkdtemp(join(nativeTemporaryRoot, "repository-census-"));
  const session = new NativeSession();
  try {
    for (const directory of ["external/.hidden", "generated", "owned/nested"])
      await mkdir(join(root, directory), { recursive: true });
    for (const path of [
      "external/.hidden/tracked.json",
      "external/omitted.json",
      "generated/ignored.json",
      "owned/nested/ordinary.json",
    ])
      await writeFile(join(root, path), "0");
    await writeFile(join(root, ".gitignore"), "generated/\nexternal/\n");
    const git = (args) =>
      execFileSync("git", ["-C", root, ...args], {
        windowsHide: true,
        encoding: "utf8",
      });
    git(["init", "--quiet"]);
    git(["add", "--force", "external/.hidden/tracked.json"]);
    assert.equal(git(["ls-files"]), "external/.hidden/tracked.json\n");
    const configured = await session.configure();
    await discoverRepositorySources({
      root,
      session,
      capacities: configured.result.resources.admission,
      contractFor: (path) => ({
        excludeUntrackedSources:
          path.startsWith(".git/") || path.startsWith("external/"),
      }),
      requiredOutputs: ["generated/*.json"],
    });
    const found = [];
    let after = "";
    while (true) {
      const { member } = (await session.command("census-next", { after }))
        .result;
      if (!member) break;
      found.push(member.path);
      after = member.path;
    }
    assert.deepEqual(found, [
      "external/.hidden/tracked.json",
      "generated/ignored.json",
      "owned/nested/ordinary.json",
    ]);
    const status = (await session.command("census-status")).result;
    assert.equal(status.complete, false);
    assert.equal(status.inventoryMemberCount, "3");
    assert.equal(status.missing, "3");
    for (const path of found) {
      const { member } = (
        await session.command("census-next", { after: path.slice(0, -1) })
      ).result;
      assert.equal(member.path, path);
      const captured = await captureRepositorySource({
        root,
        member,
        session,
        contract: { formatContract: "producer-json-compact-body" },
      });
      for await (const event of session.events())
        if (event.type === "terminal")
          assert.equal(event.contractSatisfied, true);
      await session.command("census-bind", { path, source: captured.source });
    }
    for (const provider of ["git", "tree"])
      await session.command("census-close-provider", { provider });
    assert.equal(
      (await session.command("census-status")).result.complete,
      true,
    );
    const { member } = (await session.command("census-next", { after: "" }))
      .result;
    await recheckRepositoryDiscovery({
      root,
      session,
      capacities: configured.result.resources.admission,
    });
    await recheckRepositorySource({ root, member });
    await writeFile(join(root, member.path), "1");
    await assert.rejects(
      recheckRepositorySource({ root, member }),
      /Source changed/,
    );
  } finally {
    await session.close();
    await rm(root, { recursive: true, force: true });
  }
});

for (const change of ["directory", "Git", "non-JSON Git"]) {
  test(`the ${change} census is rechecked after discovery`, async () => {
    const root = await mkdtemp(
      join(nativeTemporaryRoot, "repository-freshness-"),
    );
    const session = new NativeSession();
    try {
      execFileSync("git", ["-C", root, "init", "--quiet"], {
        windowsHide: true,
      });
      await writeFile(join(root, "one.json"), "0");
      if (change === "non-JSON Git")
        await writeFile(join(root, "資料.txt"), "unchanged bytes");
      const configured = await session.configure();
      const options = {
        root,
        session,
        capacities: configured.result.resources.admission,
        contractFor: (path) => ({
          excludeUntrackedSources: path.startsWith(".git/"),
        }),
      };
      await discoverRepositorySources(options);
      await recheckRepositoryDiscovery(options);
      if (change === "directory")
        await writeFile(join(root, "extra.json"), "0");
      else
        execFileSync(
          "git",
          ["-C", root, "add", change === "Git" ? "one.json" : "資料.txt"],
          {
            windowsHide: true,
          },
        );
      await assert.rejects(
        recheckRepositoryDiscovery(options),
        /changed after discovery/,
      );
    } finally {
      await session.close();
      await rm(root, { recursive: true, force: true });
    }
  });
}

test("a file changed after discovery cannot become a checked census member", async () => {
  const root = await mkdtemp(join(nativeTemporaryRoot, "repository-mutation-"));
  const session = new NativeSession();
  try {
    execFileSync("git", ["-C", root, "init", "--quiet"], { windowsHide: true });
    await writeFile(join(root, "one.json"), "0");
    const configured = await session.configure();
    await discoverRepositorySources({
      root,
      session,
      capacities: configured.result.resources.admission,
      contractFor: (path) => ({
        excludeUntrackedSources: path.startsWith(".git/"),
      }),
    });
    const { member } = (await session.command("census-next", { after: "" }))
      .result;
    assert.equal(member.path, "one.json");
    await writeFile(join(root, "one.json"), "true");
    await assert.rejects(
      captureRepositorySource({ root, member, session }),
      /Source changed/,
    );
    assert.equal((await session.command("census-status")).result.missing, "1");
  } finally {
    await session.close();
    await rm(root, { recursive: true, force: true });
  }
});
