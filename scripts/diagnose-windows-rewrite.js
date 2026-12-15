// SPDX-License-Identifier: AGPL-3.0-only
/** Reproduce the first format outside the consumer corpus. This is diagnostic
 * evidence only. A successful reproduction cannot satisfy the layout gate. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { installMinimalConsumer } from "./consumer-minimal.js";
import { archiveInventory, verifyArchive } from "./release-contract.js";
import { packageName } from "./release-identity.js";
import { isolatedNpmEnvironment } from "./release-inventory.js";
import { budgets } from "./qualification-budgets.js";
import { isRewriteReason } from "./rewrite-diagnostic.mjs";
import schema from "../schemas/event.schema.json" with { type: "json" };

const cases = [
  "ordinary",
  "owner",
  "protected",
  "private",
  "reapplied",
  "private-reapplied",
];
const failure = schema.oneOf.find(
  (event) => event.properties?.type?.const === "write-failure",
).properties;

/** Reconstruct public records from booleans and known values only. */
function flags(input, names) {
  return Object.fromEntries(
    names.map((name) => {
      assert.equal(typeof input[name], "boolean");
      return [name, input[name]];
    }),
  );
}

export function diagnosticResult(input) {
  if (input.outcome === "formatted") return { outcome: "formatted" };
  assert.ok(
    input.outcome === "write-failure" &&
      failure.stage.enum.includes(input.stage) &&
      failure.code.enum.includes(input.code) &&
      isRewriteReason(input.reason),
  );
  return {
    outcome: "write-failure",
    stage: input.stage,
    code: input.code,
    reason: input.reason,
  };
}

function command(file, args, cwd) {
  return execFileSync(file, args, {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
    windowsHide: true,
    timeout: budgets.read,
    killSignal: "SIGKILL",
    maxBuffer: 65536,
  });
}

/** Compare the actual scratch parent, including aliases expanded by Windows.
 * The PowerShell helper owns creation of the experimental files. */
export function observeFixtures(directory, env = process.env) {
  const actual = realpathSync.native(dirname(directory));
  const matches = (path) => {
    if (!path) return false;
    try {
      return realpathSync.native(path) === actual;
    } catch {
      return false;
    }
  };
  const observed = JSON.parse(
    command(
      "pwsh.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        fileURLToPath(
          new URL("./windows-rewrite-fixtures.ps1", import.meta.url),
        ),
      ],
      directory,
    ),
  );
  return {
    ...observed,
    tempMatchesTmp: matches(env.TMP),
    runnerTemp: matches(env.RUNNER_TEMP),
    profileTemp: matches(env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Temp")),
  };
}

async function diagnose(directory) {
  const {
    ARCHIVE_DIRECTORY: archives,
    CONSUMER_NPM_PATH: npm,
    EXPECTED_NODE: node,
    EXPECTED_NPM: version,
    EXPECTED_SHA: source,
  } = process.env;
  assert.equal(process.platform, "win32");
  assert.equal(process.versions.node, node);
  assert.equal(
    command(process.execPath, [npm, "--version"], directory).trim(),
    version,
  );
  const proofs = readdirSync(archives).filter((name) =>
    name.endsWith(".tgz.provenance.json"),
  );
  assert.equal(proofs.length, 1);
  const proof = JSON.parse(readFileSync(join(archives, proofs[0]), "utf8"));
  assert.equal(proof.sourceCommit, source);
  assert.equal(proof.name, packageName);
  assert.equal(basename(proof.archive), proof.archive);
  assert.equal(proofs[0], proof.archive + ".provenance.json");
  const archive = join(archives, proof.archive);
  verifyArchive(readFileSync(archive), {
    ...proof,
    size: proof.sizes.compressedBytes,
  });
  const { files } = await archiveInventory(archive, npm);
  const consumer = join(directory, "consumer");
  installMinimalConsumer({
    root: consumer,
    npmCliPath: npm,
    env: isolatedNpmEnvironment(directory),
    packageName,
    specifier: "file:" + archive,
    corePackage: { ...proof, files },
    nativeComponent: proof.components.find(
      (component) => component.platform === "win32-x64",
    ),
  });
  const probe = join(consumer, "rewrite-diagnostic.mjs");
  copyFileSync(new URL("./rewrite-diagnostic.mjs", import.meta.url), probe);
  // Keep the corpus policy and payload; omit its preceding API and CLI operations.
  for (const name of cases) {
    const root = join(directory, name);
    mkdirSync(root);
    command("git", ["init", "-q", root], directory);
    writeFileSync(
      join(root, ".json-quality.json"),
      JSON.stringify(
        {
          schemaVersion: 4,
          defaults: {
            formatContract: "prettier-json",
            allowSourceRewrites: true,
            normalization: "NFC",
          },
          exceptions: [
            {
              paths: [".git/**"],
              excludeUntrackedSources: true,
              owner: "Git",
              reason: "External Git metadata; tracked JSON remains checked.",
            },
          ],
        },
        null,
        2,
      ) + "\n",
    );
  }
  writeFileSync(join(directory, "ordinary", "source.json"), "{}\n", {
    flag: "wx",
  });
  const observation = observeFixtures(directory);
  console.log(
    "Rewrite environment " +
      JSON.stringify({
        node,
        npm: version,
        sha256: proof.sha256,
        ...flags(observation, [
          "ntfs",
          "administrator",
          "defaultOwnerIsUser",
          "defaultOwnerIsAdmins",
          "tempMatchesTmp",
          "runnerTemp",
          "profileTemp",
          "sameVolumeAsCheckout",
        ]),
      }),
  );
  for (const [index, name] of cases.entries()) {
    let metadata = {};
    try {
      assert.equal(observation.files[index].name, name);
      const root = join(directory, name);
      metadata = flags(observation.files[index], [
        "userOwned",
        "adminOwned",
        "protected",
        "inherited",
        "userOnly",
        "autoBefore",
        "autoAfter",
        "sameOwner",
        "sameGroup",
        "sameRules",
        "sameProtection",
      ]);
      writeFileSync(join(root, "source.json"), '{"x":1.00e+2,"label":"café"}', {
        flag: "r+",
      });
      const result = diagnosticResult(
        JSON.parse(command(process.execPath, [probe, root], consumer)),
      );
      console.log(
        "Rewrite comparison " +
          JSON.stringify({ name, ...metadata, ...result }),
      );
    } catch {
      console.log(
        "Rewrite comparison " +
          JSON.stringify({ name, ...metadata, outcome: "incomplete" }),
      );
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const parent = realpathSync.native(tmpdir());
  const directory = mkdtempSync(join(parent, "json-quality-rewrite-"));
  try {
    await diagnose(directory);
  } catch {
    console.log("Windows rewrite comparison incomplete");
    process.exitCode = 1;
  }
  if (
    dirname(directory) !== parent ||
    realpathSync.native(directory) !== directory
  )
    throw new Error("Windows rewrite scratch changed");
  rmSync(directory, { recursive: true });
}
