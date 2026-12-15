// SPDX-License-Identifier: AGPL-3.0-only
// Prove the existing physical census can admit one closed selection without Git.
// Install the observer before any subject can cache a built-in function.
import {
  observeSelection,
  restoreSelectionHooks,
} from "../selection-observer.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs, {
  cpSync,
  readFileSync,
  readdirSync,
  openAsBlob,
  renameSync,
  rename,
  existsSync,
} from "node:fs";
import { opendir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, toNamespacedPath } from "node:path";
import { lstatSync, realpathSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { once } from "node:events";
import { promisify } from "node:util";
import test, { after } from "node:test";
import { formatSource } from "../../src/native-formatting.js";
import { NativeSession } from "../../src/native-session.js";
import {
  sourceBytes,
  sourceText,
} from "../../src/retained-transform-source.js";
import { transformResources } from "../../src/transform-capabilities.js";
import {
  replaceObservedSource,
  preflightReplacementAccess,
} from "../../src/guarded-replacement.js";
import {
  captureRepositorySource,
  observeRepositorySource,
} from "../../src/repository-source.js";
import {
  openSelectedExecution,
  checkSelectedFiles,
} from "../../src/selected-check.js";
import { temporaryDirectory } from "../temporary-directory.js";
import { temporaryRepository } from "../temporary-repository.js";
import { createRepositorySession } from "../../src/session-surface.js";
import { verifiedComponent } from "./client.mjs";

after(restoreSelectionHooks);

const cachedRead = readFile,
  cachedSync = readFileSync,
  cachedChild = execFileSync;
const original = '{"n":1.00}',
  expected = '{\n  "n": 1.00\n}\n';
const digest = (text) => createHash("sha256").update(text).digest("hex");

test("selection observer detects alternate Node input, traversal and child paths", async (t) => {
  const root = temporaryDirectory(t, "selected-calibration-");
  const copy = temporaryDirectory(t, "selected-copy-");
  const path = join(root, "peer.json");
  await writeFile(path, "{");
  const observer = observeSelection(root);
  try {
    assert.equal(await cachedRead(path, "utf8"), "{");
    assert.ok(observer.opened.splice(0).includes("peer.json"));
    assert.equal(cachedSync(path, "utf8"), "{");
    assert.ok(observer.opened.splice(0).includes("peer.json"));
    const framed = new TextEncoder().encode("!" + path + "!");
    assert.equal(await cachedRead(framed.subarray(1, -1), "utf8"), "{");
    assert.ok(observer.opened.splice(0).includes("peer.json"));
    if (process.platform === "win32") {
      for (const alias of [toNamespacedPath(path), join(root, "PEER.JSON")]) {
        // A case-sensitive NTFS directory need not resolve the second name.
        if (!existsSync(alias)) continue;
        assert.equal(await readFile(alias, "utf8"), "{");
        assert.ok(observer.opened.splice(0).includes("peer.json"), alias);
      }
    }
    assert.equal(await (await openAsBlob(path)).text(), "{");
    assert.ok(observer.opened.splice(0).includes("peer.json"));
    if (typeof fs.openAsBlobSync === "function") {
      assert.equal(await fs.openAsBlobSync(path).text(), "{");
      assert.ok(observer.opened.splice(0).includes("peer.json"));
    }
    cpSync(root, copy, { recursive: true });
    assert.ok(observer.directories.splice(0).includes(""));
    assert.equal(readFileSync(join(copy, "peer.json"), "utf8"), "{");
    assert.deepEqual(readdirSync(root), ["peer.json"]);
    assert.ok(observer.directories.splice(0).includes(""));
    for await (const entry of await opendir(root))
      assert.equal(entry.name, "peer.json");
    assert.ok(observer.directories.splice(0).includes(""));
    const dir = await opendir(root);
    if (typeof dir.entries === "function") {
      assert.equal((await Array.fromAsync(dir.entries())).length, 1);
      assert.ok(observer.directories.includes(""));
    } else await dir.close();
    const moved = join(root, "moved.json");
    assert.throws(() => rename(path, moved), { code: "ERR_INVALID_ARG_TYPE" });
    assert.throws(() => renameSync(moved, path), { code: "ENOENT" });
    await assert.rejects(promisify(rename)(moved, path), { code: "ENOENT" });
    renameSync(path, moved);
    await promisify(rename)(moved, path);
    assert.deepEqual(observer.replacements, ["moved.json", "peer.json"]);
    cachedChild("git", ["--version"], { windowsHide: true });
    assert.ok(
      observer.processes.some((child) => child.spawnargs.includes("--version")),
    );
    const worker = new Worker(
      new URL(
        "data:text/javascript,import {workerData} from 'node:worker_threads';import {readFileSync} from 'node:fs';readFileSync(workerData);",
      ),
      { workerData: path },
    );
    assert.deepEqual(await once(worker, "exit"), [0]);
    assert.equal(observer.workers, 1);
  } finally {
    observer.restore();
  }
});

test("full preflight sees the unrelated body and agrees on the eligible candidate", async (t) => {
  const root = temporaryRepository(t, "selected-control-");
  // Admission uses the same refusal for an unbound target and a failed peer.
  // Observe real successful bindings before interpreting either outcome.
  const bindings = [],
    command = NativeSession.prototype.command;
  t.mock.method(
    NativeSession.prototype,
    "command",
    async function (name, args) {
      const reply = await command.call(this, name, args);
      if (name === "rewrite-bind") bindings.push(args.path);
      return reply;
    },
  );
  await writeFile(join(root, "a.json"), original);
  await writeFile(join(root, "b.json"), "{");
  for (const valid of [false, true]) {
    if (valid) await writeFile(join(root, "b.json"), "{}\n");
    const session = await createRepositorySession(verifiedComponent, {
      root,
      retainValues: true,
    });
    const observer = observeSelection(root);
    try {
      const checked = await Array.fromAsync(session.check());
      assert.equal(checked.at(-1).type, "execution-terminal");
      assert.equal(checked.at(-1).inventoryMemberCount, "2");
      assert.equal(
        checked.find((item) => item.type === "source" && item.path === "b.json")
          .source.sha256,
        digest(valid ? "{}\n" : "{"),
      );
      assert.equal(
        checked.some(
          (item) =>
            item.path === "b.json" &&
            item.type === "finding" &&
            item.phase === "syntax",
        ),
        !valid,
      );
      assert.equal(
        checked.find(
          (item) => item.path === "b.json" && item.type === "terminal",
        ).contractSatisfied,
        valid,
      );
      assert.ok(observer.opened.includes("b.json"));
      assert.ok(
        observer.directories.includes(""),
        "full discovery must visit root",
      );
      assert.ok(
        observer.processes.some((child) =>
          child.spawnargs.includes("ls-files"),
        ),
      );
      const preview = await Array.fromAsync(
        session.rewrite("format", { files: ["a.json"], dryRun: true }),
      );
      const terminal = preview.at(-1);
      assert.deepEqual(bindings.splice(0), ["a.json"]);
      assert.deepEqual(
        preview
          .filter(
            (item) => item.type === "source" && item.scope === "candidate",
          )
          .map((item) => [item.path, item.source.sha256]),
        [["a.json", digest(expected)]],
      );
      assert.equal(
        preview.find(
          (item) => item.type === "terminal" && item.scope === "candidate",
        ).contractSatisfied,
        true,
      );
      assert.equal(terminal.type, "format-preview-terminal");
      assert.equal(terminal.preflightComplete, valid);
      const changes = preview.filter(
        (event) => event.type === "format-preview-change",
      );
      if (valid) {
        assert.equal(terminal.selectedPathCount, "1");
        assert.equal(terminal.changedPathCount, "1");
        assert.deepEqual(
          changes.map((item) => item.path),
          ["a.json"],
        );
        assert.equal(changes[0].changed, true);
        assert.equal(changes[0].sourceSha256, digest(original));
        assert.equal(changes[0].candidateSha256, digest(expected));
      } else {
        assert.equal(terminal.message, "rewrite-peer-preflight-failed");
        assert.deepEqual(changes, []);
      }
      assert.equal(await readFile(join(root, "a.json"), "utf8"), original);
      assert.equal(
        await readFile(join(root, "b.json"), "utf8"),
        valid ? "{}\n" : "{",
      );
      assert.deepEqual(observer.replacements, []);
    } finally {
      observer.restore();
      await session.close();
    }
  }
});

/** Vary registration and delivery independently of the frozen request. */
async function inventory(
  owner,
  requested,
  registered,
  omitBinding,
  leaveOpen = false,
) {
  const { root, core } = owner,
    provider = "selection";
  await core.command("census-provider", {
    id: provider,
    kind: "physical",
    minimum: String(requested.length),
  });
  for (const path of registered) {
    const { observation } = observeRepositorySource(root, path);
    await core.command("census-add", { provider, path, observation });
  }
  await core.command("census-close-inventory", { provider });
  const membership = (
    await core.command("census-check-members", { paths: requested })
  ).result;
  if (
    membership.missingIndex !== null ||
    (await core.command("census-status")).result.inventoryMemberCount !==
      String(requested.length)
  )
    throw new Error("Requested selection differs from inventory");
  for (const path of requested) {
    const member = (await core.command("census-get", { path })).result.member;
    const captured = await captureRepositorySource({
      root,
      member,
      session: core,
      contract: owner.contractFor(path),
      retainValues: true,
    });
    for await (const event of core.events())
      if (event.type === "terminal")
        assert.equal(event.diagnosticsComplete, true);
    if (path !== omitBinding)
      await core.command("census-bind", { path, source: captured.source });
  }
  if (leaveOpen) return;
  await core.command("census-close-provider", { provider });
  assert.equal((await core.command("census-status")).result.complete, true);
}

/** Exercise the one ordinary standalone fixture at the existing native seam.
 * This is a feasibility proof, not a general-purpose selected writer. */
async function formatFixture(root, path) {
  for (let dir = realpathSync.native(root); ; dir = dirname(dir)) {
    assert.equal(
      lstatSync(join(dir, ".git"), { throwIfNoEntry: false }),
      undefined,
      "Fixture must be outside every worktree",
    );
    if (dirname(dir) === dir) break;
  }
  const owner = await openSelectedExecution({ root }, verifiedComponent);
  try {
    const { core, controlStateBytes } = owner;
    const contract = owner.contractFor(path);
    if (
      contract.allowSourceRewrites !== true ||
      contract.excludeUntrackedSources ||
      contract.expected ||
      owner.decide?.(path)
    )
      throw new Error("Protected fixture");
    if (owner.policy.nativeSources?.length)
      throw new Error("Unresolved native authority");
    await inventory(owner, Object.freeze([path]), [path]);
    const member = (await core.command("census-get", { path })).result.member;
    assert.equal(member.sha256, digest(original));
    await core.command("rewrite-open", { operation: "format" });
    await core.command("rewrite-select", { path });
    const retained = await sourceText(
      owner,
      member,
      transformResources(owner.policy.transformControls, undefined),
    );
    assert.equal(retained, original);
    const result = await formatSource(retained, {
      core,
      controlStateBytes,
      parentSource: member.source,
      normalization: contract.normalization,
      allowEmptyKeys: contract.allowEmptyKeys,
      nfcExemptStringValues: contract.nfcExemptStringValues,
      transformControls: owner.policy.transformControls,
      signal: owner.signal,
    });
    try {
      assert.equal(result.text, expected);
      const checked = await core.capture(
        Buffer.from(result.text),
        owner.contractFor(path, member),
        { retainValues: true, transformOf: result.capture.source },
      );
      let terminal;
      for await (const event of core.events())
        if (event.type === "terminal") terminal = event;
      assert.equal(terminal.diagnosticsComplete, true);
      assert.equal(terminal.contractSatisfied, true);
      assert.equal(terminal.formatEligible, true);
      assert.equal(checked.sha256, digest(expected));
      await core.command("rewrite-bind", { path, source: checked.source });
    } finally {
      await result.release();
    }
    const admitted = (await core.command("rewrite-admit")).result;
    assert.equal(admitted.selectedPathCount, "1");
    assert.equal(admitted.changedPathCount, "1");
    const candidate = (await core.command("rewrite-next", { after: "" })).result
      .candidate;
    assert.equal(candidate.path, path);
    assert.equal(candidate.changed, true);
    assert.equal(
      (await core.command("rewrite-next", { after: path })).result.candidate,
      null,
    );
    assert.equal(candidate.sha256, digest(expected));
    assert.equal(candidate.byteLength, String(Buffer.byteLength(expected)));
    await owner.recheck();
    const options = { root, member, binding: verifiedComponent.binding };
    preflightReplacementAccess(options);
    await owner.recheck();
    const written = await replaceObservedSource({
      ...options,
      candidate,
      chunks: sourceBytes(core, candidate.source),
    });
    await core.command("rewrite-written", {
      path,
      observation: written.observation,
    });
    assert.equal(
      (await core.command("rewrite-status")).result.writesComplete,
      true,
    );
    await owner.recheck();
  } finally {
    await owner.close();
  }
}
test("a declared provider with unresolved authority blocks local admission", async (t) => {
  const root = temporaryDirectory(t, "selected-provider-");
  await writeFile(join(root, "a.json"), original);
  await writeFile(
    join(root, ".json-quality.json"),
    JSON.stringify({
      nativeSources: [
        {
          id: "inventory",
          provider: "fixture",
          owner: "Fixture provider",
          reason: "The provider identifies the authority.",
        },
      ],
    }),
  );
  const seen = observeSelection(root);
  try {
    await assert.rejects(
      formatFixture(root, "a.json"),
      /Unresolved native authority/,
    );
  } finally {
    seen.restore();
  }
  assert.deepEqual(seen.replacements, []);
  assert.ok(!seen.opened.includes("a.json"));
  assert.equal(await readFile(join(root, "a.json"), "utf8"), original);
});
test("a protected byte pin prevents the identical standalone replacement", async (t) => {
  const root = temporaryDirectory(t, "selected-protection-"),
    path = "a.json",
    a = join(root, path);
  await writeFile(a, original);
  await writeFile(
    join(root, ".json-quality.json"),
    JSON.stringify({
      exceptions: [
        {
          paths: [path],
          owner: "Fixture generator",
          reason: "The generated bytes are immutable.",
          allowSourceRewrites: false,
          formatContract: "preserved-bytes",
          expected: {
            sha256: digest(original),
            byteLength: String(Buffer.byteLength(original)),
            diagnostics: [],
          },
        },
      ],
    }),
  );
  const checked = await Array.fromAsync(
    checkSelectedFiles({ root, files: [path] }, verifiedComponent),
  );
  assert.equal(checked.at(-1).contractSatisfied, true);
  const seen = observeSelection(root);
  try {
    await assert.rejects(formatFixture(root, path), /Protected fixture/);
  } finally {
    seen.restore();
  }
  assert.deepEqual(seen.replacements, []);
  assert.ok(!seen.opened.includes(path));

  assert.equal(await readFile(a, "utf8"), original);
});
test("closed physical selection verifies a lossless candidate and replaces only the named document", async (t) => {
  const root = temporaryDirectory(t, "selected-native-"),
    path = "a.json",
    a = join(root, path),
    b = join(root, "b.json");
  await writeFile(a, original);
  await writeFile(b, "{");
  const before = await stat(a, { bigint: true });
  const observation = observeSelection(root);
  try {
    assert.equal(await readFile(b, "utf8"), "{");
    assert.deepEqual(observation.opened.splice(0), ["b.json"]);
    observeRepositorySource(root, "b.json");
    assert.ok(
      observation.opened.splice(0).includes("b.json"),
      "descriptor observation must be visible",
    );
    const selected = await Array.fromAsync(
      checkSelectedFiles({ root, files: [path] }, verifiedComponent),
    );
    assert.equal(selected.at(-1).type, "selection-terminal");
    assert.equal(
      selected.find((event) => event.type === "source").source.sha256,
      digest(original),
    );
    assert.ok(observation.opened.includes(path));
    assert.ok(!observation.opened.includes("b.json"));
    observation.opened.length = 0;
    await formatFixture(root, path);
  } finally {
    observation.restore();
  }
  assert.deepEqual(observation.replacements, [path]);
  assert.ok(observation.opened.includes(path));
  assert.ok(!observation.opened.includes("b.json"));
  assert.deepEqual(observation.processes, []);
  assert.equal(observation.workers, 0);
  assert.deepEqual(observation.directories, []);
  assert.notEqual((await stat(a, { bigint: true })).ino, before.ino);
  assert.equal(await readFile(a, "utf8"), expected);
  assert.equal(await readFile(b, "utf8"), "{");
  assert.deepEqual((await readdir(root)).sort(), ["a.json", "b.json"]);
});

test("incomplete registration, substituted membership and unbound peers cannot admit a rewrite", async (t) => {
  const root = temporaryDirectory(t, "selected-incomplete-");
  const requested = Object.freeze(["a.json", "b.json"]);
  for (const path of [...requested, "other.json"])
    await writeFile(join(root, path), original);
  for (const [registered, omit, reason] of [
    [["a.json"], undefined, /differs from inventory/],
    [["a.json", "other.json"], undefined, /differs from inventory/],
    [requested, "b.json", /census-member-missing/],
  ]) {
    const owner = await openSelectedExecution({ root }, verifiedComponent);
    try {
      await assert.rejects(
        inventory(owner, requested, registered, omit),
        reason,
      );
    } finally {
      await owner.close();
    }
  }
  const owner = await openSelectedExecution({ root }, verifiedComponent);
  try {
    await inventory(owner, requested, requested, "b.json", true);
    const status = (await owner.core.command("census-status")).result;
    assert.equal(status.complete, false);
    assert.equal(status.missing, "1");
    await assert.rejects(
      owner.core.command("rewrite-open", { operation: "format" }),
      {
        code: "rewrite-needs-complete-census",
        message: /rewrite-needs-complete-census/,
      },
    );
  } finally {
    await owner.close();
  }
  for (const path of requested)
    assert.equal(await readFile(join(root, path), "utf8"), original);
});
