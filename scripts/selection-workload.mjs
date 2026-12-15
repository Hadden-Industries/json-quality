// SPDX-License-Identifier: AGPL-3.0-only
// Generate package-owned data without loading any checker implementation.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  lstat,
  mkdir,
  open,
  opendir,
  statfs,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

export const targetNames = ["a.json", "eligible-peer.json"];
export const protectedName = "protected.json";
export const sentinelName = "unrelated/invalid.json";

// Derive the expected projection from the generated scene, never from a
// reported count. These cases are all physical JSON with fixed findings.
export function expectedGit(spec, variant, targets, root) {
  if (
    spec.standalone ||
    spec.exit === 2 ||
    (spec.scope === "selected" && spec.check)
  )
    return [];

  const git = (operation, flags, input, stdout, code = 0) => ({
    executable: "git",
    argv: ["git", "-C", root, operation, ...flags],
    cwd: root,
    operation,
    searchPathMatched: true,
    input: input === null ? null : identify(Buffer.from(input)),
    outputBytes: { stdout, stderr: 0 },
    code,
  });
  const rootCheck = git(
    "rev-parse",
    ["--show-prefix", "--is-inside-work-tree"],
    "",
    6,
  );
  const ignore = (paths) =>
    git(
      "check-ignore",
      ["--stdin", "-z", "--no-index", "--verbose", "--non-matching"],
      paths.join("\0") + "\0",
      paths.reduce((total, path) => total + Buffer.byteLength(path) + 4, 0),
      1,
    );

  if (spec.scope === "selected") {
    const namedList = git(
      "ls-files",
      [
        "--cached",
        "--others",
        "--stage",
        "--full-name",
        "-z",
        "--",
        ...targets.map((path) => ":(literal,icase)" + path),
      ],
      "",
      Buffer.byteLength(targets.join("\0") + "\0"),
    );
    const authority = [rootCheck, namedList];
    const guard = (paths) => [...authority, ignore(paths)];
    const all = guard(targets);
    if (spec.refusal) return [...all, ...all];
    if (!spec.write || !spec.changed)
      return [...all, ...all, ...authority, ...all];
    // Two named writes recheck the still-unwritten suffix before staging and
    // again before replacing; membership checks continue to cover the batch.
    const laterWrites = targets
      .slice(1)
      .flatMap((path) => [...guard([path]), ...guard([path])]);
    return [...all, ...all, ...all, ...all, ...all, ...laterWrites, ...all];
  }

  const index = git("ls-files", ["--stage", "-z"], null, 0);
  const legacy = variant === "baseline";
  const scan = legacy ? [index] : [rootCheck, index];
  const guard = [...scan, ignore(targets)];
  if (spec.check) return [...scan, ...scan];
  if (spec.refusal)
    return legacy
      ? [...scan, ...scan, ...guard]
      : [...scan, ...scan, ...guard, ...guard];
  if (!spec.write) return [...scan, ...scan, ...guard, ...scan, ...guard];
  return legacy
    ? [...scan, ...scan, ...guard, ...scan, ...guard, ...scan]
    : [...scan, ...scan, ...guard, ...guard, ...guard, ...guard, ...guard];
}

// The worker and controller both have the observed counters. A bare false
// stop flag cannot undo a recorded unrelated read or provider invocation.
export function selectionIsolationFailed(
  sample,
  { targets, spec, variant, root, requiredReads },
) {
  const peer = (path) =>
    typeof path !== "string" ||
    (!targets.includes(path) &&
      (targetNames.includes(path) ||
        path === protectedName ||
        path.startsWith("unrelated/")));
  const reads = sample.targetBodyReadBytes,
    providers = sample.native?.providerRegistrations;
  return (
    !Array.isArray(sample.openedTargets) ||
    !reads ||
    requiredReads.some(
      ({ path, bytes }) =>
        !sample.openedTargets.includes(path) ||
        !Object.hasOwn(reads, path) ||
        !Number.isSafeInteger(reads[path]) ||
        reads[path] < bytes,
    ) ||
    sample.openedTargets.some(peer) ||
    Object.keys(reads).some(peer) ||
    (targets.includes(protectedName) &&
      (sample.openedTargets.includes(protectedName) ||
        Object.hasOwn(reads, protectedName))) ||
    sample.unrequestedFixtureOpens !== 0 ||
    (!targets.includes(sentinelName) &&
      sample.unrelatedSentinelBodyReadBytes !== 0) ||
    sample.unrelatedBodyReadBytes !== 0 ||
    sample.unrelatedBodyOpens !== 0 ||
    !Array.isArray(sample.dataDirectories) ||
    sample.dataDirectories.length !== 0 ||
    sample.workerStarts !== 0 ||
    sample.otherProcessStarts !== sample.failureDeliveryStarts ||
    !isDeepStrictEqual(sample.git, expectedGit(spec, variant, targets, root)) ||
    !providers ||
    Object.entries(providers).some(
      ([kind, count]) => kind !== "physical" && count !== 0,
    )
  );
}

/** Bind both normal output and separately delivered refusals to the call
 * the controller actually requested, before considering the observed event. */
export function selectionCommandOptions({ argv, root, id, selected, targets }) {
  const operation = argv[0] === "check-files" ? "check" : argv[0];
  return {
    operation,
    root,
    requestId: id,
    kind: selected ? "selected-files" : "repository",
    policy: "repository",
    selectionBasis: operation === "check" ? undefined : "named",
    dryRun: argv.includes("--dry-run"),
    files: selected || operation !== "check" ? targets : undefined,
  };
}

/** Require positive stream and isolation evidence to continue. Only the
 * separately delivered protected-path failure can await its parent reader. */
export function selectionCallState(
  sample,
  call,
  { pendingDelivery = false } = {},
) {
  const protocol = sample?.eventProtocol;
  if (
    !call ||
    typeof protocol?.schemaValid !== "boolean" ||
    typeof protocol.valid !== "boolean" ||
    (call.selected
      ? typeof sample.stoppedBeforeNextCall !== "boolean"
      : sample.stoppedBeforeNextCall !== undefined) ||
    (sample.progressError !== null && typeof sample.progressError !== "string")
  )
    return "invalid";
  if (
    !protocol.schemaValid ||
    !protocol.valid ||
    sample.stoppedBeforeNextCall ||
    sample.progressError !== null ||
    sample.eventParseComplete !== true ||
    sample.eventIdMismatch !== false ||
    sample.id !== call.id ||
    sample.exit !== (call.spec.exit ?? 0) ||
    !Array.isArray(sample.replacements) ||
    (!call.spec.write && sample.replacements.length !== 0) ||
    (call.selected && selectionIsolationFailed(sample, call))
  )
    return "stopped";
  const inherited =
    call.spec.exit === 2 &&
    sample.exit === 2 &&
    sample.failureDeliveryStarts === 1 &&
    protocol.opening === null &&
    protocol.commandValid === null;
  if (
    inherited &&
    pendingDelivery &&
    sample.final === undefined &&
    sample.stdoutEventBytes === 0 &&
    protocol.first === null &&
    sample.eventCounts &&
    Object.keys(sample.eventCounts).length === 0
  )
    return "ready";
  const correlated = (event) =>
    event?.requestId === call.id && event.schemaVersion === call.schemaVersion;
  if (
    !correlated(sample.final) ||
    !(sample.stdoutEventBytes > 0) ||
    [protocol.opening, protocol.preflight, protocol.executionTerminal].some(
      (event) => event != null && !correlated(event),
    )
  )
    return "stopped";
  if (inherited)
    return sample.final.type === "failure" && sample.eventCounts?.failure === 1
      ? "ready"
      : "stopped";
  if (
    sample.failureDeliveryStarts !== 0 ||
    protocol.commandValid !== (call.schemaVersion === 7 ? true : null)
  )
    return "stopped";
  return "ready";
}

export function fixtureEnvironment() {
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^GIT_/iu.test(key)),
  );
  return {
    ...environment,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
  };
}

// Each small file can consume a full allocation unit. Allow another unit
// per entry for directory growth and recheck during streaming.
export function requiredStorage(logicalBytes, files, blockSize, reserve) {
  assert.ok(blockSize > 0n);
  return (
    BigInt(logicalBytes) +
    BigInt(files) * (2n * blockSize - 1n) +
    BigInt(reserve)
  );
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const identify = (bytes) => ({
  bytes: bytes.length,
  sha256: sha256(bytes),
});

function unchanged(before, after) {
  return ["dev", "ino", "mode", "nlink", "size", "mtimeNs", "ctimeNs"].every(
    (key) => before[key] === after[key],
  );
}

/** Re-read the complete quiescent corpus using one reused fragment buffer. */
export async function verifyUnrelatedCorpus(directory, manifest) {
  const expected = new Map(manifest.map((member) => [member.path, member]));
  assert.equal(
    expected.size,
    manifest.length,
    "Duplicate unrelated manifest path",
  );
  assert.ok(expected.has(sentinelName), "Missing unrelated sentinel identity");
  const top = await lstat(directory, { bigint: true });
  assert.ok(top.isDirectory(), "Unrelated corpus is not a regular directory");
  const handle = await opendir(directory);
  const buffer = Buffer.alloc(65536);
  let bytes = 0,
    sentinel;
  for await (const entry of handle) {
    const path = "unrelated/" + entry.name;
    const wanted = expected.get(path);
    assert.ok(wanted, "Unexpected unrelated corpus member: " + path);
    assert.ok(entry.isFile(), "Nonregular unrelated corpus member: " + path);
    const absolute = join(directory, entry.name);
    const before = await lstat(absolute, { bigint: true });
    assert.ok(
      before.isFile() && before.nlink === 1n,
      "Nonregular unrelated corpus member: " + path,
    );
    assert.equal(
      before.size,
      BigInt(wanted.bytes),
      "Unrelated corpus bytes differ: " + path,
    );
    const file = await open(
      absolute,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
    );
    try {
      const observed = await file.stat({ bigint: true });
      assert.ok(
        observed.isFile() &&
          observed.nlink === 1n &&
          before.ino === observed.ino &&
          (before.dev === observed.dev ||
            (process.platform === "win32" && before.dev === 0n)) &&
          before.size === observed.size &&
          before.mtimeNs === observed.mtimeNs &&
          before.ctimeNs === observed.ctimeNs,
        "Unrelated corpus member changed while opening: " + path,
      );
      const hash = createHash("sha256");
      let length = 0;
      while (true) {
        const { bytesRead } = await file.read(
          buffer,
          0,
          Math.min(buffer.length, wanted.bytes - length + 1),
          null,
        );
        if (!bytesRead) break;
        length += bytesRead;
        assert.ok(
          length <= wanted.bytes,
          "Unrelated corpus bytes differ: " + path,
        );
        hash.update(buffer.subarray(0, bytesRead));
      }
      const digest = hash.digest("hex");
      assert.ok(
        length === wanted.bytes && digest === wanted.sha256,
        "Unrelated corpus bytes differ: " + path,
      );
      assert.ok(
        unchanged(observed, await file.stat({ bigint: true })) &&
          unchanged(before, await lstat(absolute, { bigint: true })),
        "Unrelated corpus member changed during verification: " + path,
      );
      if (path === sentinelName) sentinel = { bytes: length, sha256: digest };
      bytes += length;
    } finally {
      await file.close();
    }
    expected.delete(path);
  }
  assert.equal(
    expected.size,
    0,
    "Missing unrelated corpus member: " + expected.keys().next().value,
  );
  assert.ok(
    unchanged(top, await lstat(directory, { bigint: true })),
    "Unrelated directory changed during verification",
  );
  return { files: manifest.length, bytes, sentinel };
}

/** The exact original and candidate come from the published no-token-change layout. */
export function targetFixture(
  payloadBytes,
  changed,
  index = 0,
  operation = "format",
) {
  const numeric = index === 0 ? "1.00" : "2.0e+1";
  const payload = "x".repeat(payloadBytes);
  const member = payloadBytes ? ',\n  "payload": "' + payload + '"' : "";
  if (operation === "normalize") {
    const text = (label) =>
      '{\n  "n": ' +
      numeric +
      ',\n  "label": "' +
      label +
      '"' +
      member +
      "\n}\n";
    const candidate = Buffer.from(text("é"));
    return {
      original: changed ? Buffer.from(text("e\u0301")) : candidate,
      candidate,
    };
  }
  const candidate = Buffer.from('{\n  "n": ' + numeric + member + "\n}\n");
  const original = changed
    ? Buffer.from(
        '{"n":' +
          numeric +
          (payloadBytes ? ',"payload":"' + payload + '"' : "") +
          "}",
      )
    : candidate;
  return { original, candidate };
}

/** The caller owns an empty disposable root; no files outside it are changed. */
export async function makeSelectionFixture(
  root,
  {
    unrelatedBytes = 0,
    unrelatedFiles = 0,
    payloadBytes = 0,
    changed = true,
    changedPeer = false,
    adverse = true,
    git = true,
    seed = 41,
    scratchReserveBytes = 16 * 1024 * 1024,
    operation = "format",
    attachedCorpus,
  } = {},
) {
  for (const value of [
    unrelatedBytes,
    unrelatedFiles,
    payloadBytes,
    seed,
    scratchReserveBytes,
  ])
    assert.ok(Number.isSafeInteger(value) && value >= 0);
  assert.ok(unrelatedBytes <= 1024 ** 3 && unrelatedFiles <= 10000);
  assert.ok(payloadBytes <= 256 * 1024 && seed <= 2 ** 32 - 1);
  assert.ok(
    unrelatedFiles
      ? unrelatedBytes >= 3 * unrelatedFiles
      : unrelatedBytes === 0,
  );
  const space = await statfs(root, { bigint: true });
  const free = space.bavail * space.bsize;
  assert.ok(
    free >=
      requiredStorage(
        BigInt(attachedCorpus ? 0 : unrelatedBytes) +
          BigInt(3 * payloadBytes + 4096),
        (attachedCorpus ? 0 : unrelatedFiles) + 64,
        space.bsize,
        scratchReserveBytes,
      ),
    "Insufficient fixture volume",
  );
  if (git) {
    // Suppress inherited Git locations, configuration overrides and templates.
    execFileSync("git", ["-C", root, "init", "--quiet", "--template="], {
      env: fixtureEnvironment(),
      windowsHide: true,
      timeout: 30000,
    });
  }
  const manifest = [];
  const seal = (path, body) => manifest.push({ path, ...identify(body) });
  const add = async (path, bytes) => {
    await writeFile(join(root, path), bytes, { flag: "wx" });
    seal(path, bytes);
  };
  const selected = [];
  for (const [index, path] of targetNames.entries()) {
    const { original, candidate } = targetFixture(
      index ? 0 : payloadBytes,
      index ? changedPeer : changed,
      index,
      operation,
    );
    await add(path, original);
    selected.push({
      path,
      original: identify(original),
      candidate: identify(candidate),
    });
  }
  const { original: protectedBytes } = targetFixture(payloadBytes, true);
  const pin = identify(protectedBytes);
  await add(protectedName, protectedBytes);
  const policy = Buffer.from(
    JSON.stringify(
      {
        defaults: {
          formatContract: "prettier-json",
          allowSourceRewrites: true,
        },
        exceptions: [
          {
            paths: [protectedName],
            formatContract: "preserved-bytes",
            allowSourceRewrites: false,
            owner: "Selection performance fixture",
            reason: "Keep the exact pinned original.",
            expected: {
              sha256: pin.sha256,
              byteLength: String(pin.bytes),
              diagnostics: [],
            },
          },
        ],
      },
      null,
      2,
    ) + "\n",
  );
  await add(".json-quality.json", policy);
  const unrelated = join(root, "unrelated");
  if (!attachedCorpus) await mkdir(unrelated);
  await add(sentinelName, Buffer.from(adverse ? "{" : "0\n"));
  const corpus =
    attachedCorpus ??
    (await makeUnrelatedCorpus(unrelated, {
      unrelatedBytes,
      unrelatedFiles,
      seed,
      scratchReserveBytes,
    }));
  assert.equal(corpus.length, unrelatedFiles);
  assert.equal(
    corpus.reduce((total, member) => total + member.bytes, 0),
    unrelatedBytes,
  );
  manifest.push(...corpus);
  const manifestHash = createHash("sha256");
  for (const { path, bytes, sha256 } of manifest) {
    manifestHash
      .update(path)
      .update("\0")
      .update(String(bytes))
      .update("\0")
      .update(sha256);
  }
  return {
    seed,
    changedPeer,
    operation,
    unrelatedBytes,
    unrelatedFiles,
    payloadBytes,
    changed,
    adverse,
    git,
    freeBytesBeforeSetup: String(free),
    policy: identify(policy),
    selected,
    manifest,
    manifestSha256: manifestHash.digest("hex"),
  };
}

/** Stream stable, ordinary JSON inputs into a caller-owned empty directory. */
export async function makeUnrelatedCorpus(
  directory,
  { unrelatedBytes, unrelatedFiles, seed, scratchReserveBytes },
) {
  assert.ok(
    unrelatedFiles
      ? unrelatedBytes >= 3 * unrelatedFiles
      : unrelatedBytes === 0,
  );
  let written = 0,
    lastCheck = 0;
  const checkVolume = async (remainingFiles) => {
    const space = await statfs(directory, { bigint: true });
    assert.ok(
      space.bavail * space.bsize >=
        requiredStorage(
          unrelatedBytes - written,
          remainingFiles,
          space.bsize,
          scratchReserveBytes,
        ),
      "Insufficient corpus volume",
    );
    lastCheck = written;
  };
  const letters = "abcdefghijklmnopqrstuvwxyz",
    manifest = [];
  for (let index = 0; index < unrelatedFiles; index++) {
    if (index % 32 === 0) await checkVolume(unrelatedFiles - index);
    const name = String(index).padStart(6, "0") + ".json";
    const bytes =
      Math.floor(unrelatedBytes / unrelatedFiles) +
      Number(index < unrelatedBytes % unrelatedFiles);
    const block = Buffer.alloc(65536, letters[(seed + index) % letters.length]);
    const hash = createHash("sha256");
    const file = await open(join(directory, name), "wx");
    const append = async (chunk) => {
      for (let offset = 0; offset < chunk.length;) {
        const { bytesWritten } = await file.write(
          chunk,
          offset,
          chunk.length - offset,
        );
        assert.ok(bytesWritten > 0, "Fixture write made no progress");
        offset += bytesWritten;
      }
      hash.update(chunk);
      written += chunk.length;
      if (written - lastCheck >= 8 * 1024 * 1024)
        await checkVolume(unrelatedFiles - index);
    };
    try {
      await append(Buffer.from('"'));
      for (let remaining = bytes - 3; remaining > 0; remaining -= block.length)
        await append(block.subarray(0, Math.min(remaining, block.length)));
      await append(Buffer.from('"\n'));
    } finally {
      await file.close();
    }
    manifest.push({
      path: "unrelated/" + name,
      bytes,
      sha256: hash.digest("hex"),
    });
  }
  await checkVolume(0);
  return manifest;
}
