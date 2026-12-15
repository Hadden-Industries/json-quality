// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parse } from "yaml";
import {
  publicConsumerLocation,
  publicConsumerFailure,
} from "../scripts/qualify-installed.js";
import {
  shortDirectoryPath,
  temporaryDirectory,
} from "./temporary-directory.js";
import { installedGitFixture } from "./installed-git-fixture.js";
import { artifactLimits } from "../scripts/artifact-policy.js";
import { compactConsumers } from "../scripts/consumer-layouts.js";
import { createReceipt } from "../scripts/ci-proof.js";
import {
  verifyLane,
  verifyReport,
} from "../scripts/release-qualification-contract.js";
import {
  consumerProofFixture,
  laneInput,
  standaloneReceipt,
} from "./ci-proof-fixture.js";
import { rewriteReason } from "../scripts/rewrite-diagnostic.mjs";
import {
  diagnosticResult,
  observeFixtures,
} from "../scripts/diagnose-windows-rewrite.js";

test(
  "Windows fixture failures are isolated and temp aliases identify one location",
  { skip: process.platform !== "win32" },
  (t) => {
    const directory = temporaryDirectory(t, "json-quality-rewrite-");
    for (const name of [
      "ordinary",
      "owner",
      "protected",
      "private",
      "reapplied",
      "private-reapplied",
    ])
      mkdirSync(join(directory, name));
    writeFileSync(join(directory, "ordinary", "source.json"), "{}\n");
    // CreateNew must refuse this one case without disturbing its neighbours.
    const existing = join(directory, "owner", "source.json");
    writeFileSync(existing, "unchanged");
    const physical = realpathSync.native(dirname(directory));
    const result = observeFixtures(directory, {
      TMP: shortDirectoryPath(physical),
      RUNNER_TEMP: physical,
      LOCALAPPDATA: directory,
    });
    assert.equal(result.tempMatchesTmp, true);
    assert.equal(result.runnerTemp, true);
    assert.equal(result.profileTemp, false);
    assert.equal(result.files.length, 6);
    assert.equal(result.files[0].name, "ordinary");
    assert.equal(typeof result.files[0].userOwned, "boolean");
    assert.deepEqual(result.files[1], { name: "owner", outcome: "incomplete" });
    assert.equal(result.files[5].name, "private-reapplied");
    assert.equal(result.files[5].userOnly, true);
    assert.equal(readFileSync(existing, "utf8"), "unchanged");
  },
);

test("the Windows comparison reports only verified outcomes and fixed exception categories", () => {
  const failure = {
    outcome: "write-failure",
    stage: "preflight",
    code: "rewrite-failed",
    reason: "access-readback",
  };
  assert.equal(
    rewriteReason("Replacement access metadata differs."),
    failure.reason,
  );
  assert.equal(
    rewriteReason("Apply replacement access metadata: ::warning::private"),
    "apply-access",
  );
  assert.equal(
    rewriteReason("Replacement access metadata differs. extra"),
    "other",
  );
  assert.deepEqual(
    diagnosticResult({ ...failure, message: "private" }),
    failure,
  );
  assert.deepEqual(
    diagnosticResult({ outcome: "formatted", message: "private" }),
    { outcome: "formatted" },
  );
  for (const key of ["outcome", "stage", "code", "reason"])
    assert.throws(() =>
      diagnosticResult({ ...failure, [key]: "::error::private" }),
    );
});

test(
  "Windows qualification retains NTFS scratch or selects an existing fallback",
  { skip: process.platform !== "win32" },
  (t) => {
    const action = parse(
      readFileSync(".github/actions/setup-producer/action.yml", "utf8"),
    );
    const step = action.runs.steps.find(
      (step) => step.id === "windows-scratch",
    );
    const root = temporaryDirectory(t, "windows-qualification-");
    const script = join(root, "select.ps1");
    writeFileSync(script, step.run);
    const fallback = join(root, "Temp");
    mkdirSync(fallback);
    for (const [name, path] of [
      ["existing", root],
      ["fallback", join(root, "missing")],
    ]) {
      const file = join(root, name);
      writeFileSync(file, "");
      const output = execFileSync(
        "pwsh.exe",
        ["-NoProfile", "-NonInteractive", "-File", script],
        {
          env: {
            ...process.env,
            GITHUB_ENV: file,
            LOCALAPPDATA: root,
            TEMP: path,
          },
          windowsHide: true,
          encoding: "utf8",
          timeout: 15000,
        },
      );
      assert.match(output, /Windows rewrite scratch: NTFS/u);
      assert.deepEqual(
        readFileSync(file, "utf8").trim().split(/\r?\n/u),
        name === "existing"
          ? [""]
          : ["TEMP", "TMP", "TMPDIR"].map((key) => key + "=" + fallback),
      );
    }
  },
);

test("the installed launcher distinguishes an actual npm mismatch without exposing retained inputs", (t) => {
  const root = temporaryDirectory(t, "private-layout-input-");
  // Windows may supply an 8.3 temp path while the native loader observes
  // its long spelling. Exercise the real transport allocation before npm.
  const parent = join(root, "É");
  mkdirSync(parent);
  const temporary = shortDirectoryPath(parent);
  const source = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
    windowsHide: true,
  }).trim();
  const summary = join(root, "summary");
  writeFileSync(
    join(root, "private.tgz.provenance.json"),
    JSON.stringify({ archive: "absent.tgz", sourceCommit: source }),
  );
  // Only npm --version can run. No archive is available for installation.
  const options = {
    env: {
      ...process.env,
      TMP: temporary,
      TEMP: temporary,
      TMPDIR: temporary,
      npm_config_cache: join(root, "cache"),
      npm_config_offline: "true",
      EXPECTED_SHA: source,
      EXPECTED_NODE: process.versions.node,
      EXPECTED_NPM: "definitely-wrong",
      CONSUMER_NPM_PATH: process.env.npm_execpath,
      ARCHIVE_DIRECTORY: root,
      GITHUB_STEP_SUMMARY: summary,
    },
    encoding: "utf8",
    windowsHide: true,
    timeout: 30000,
  };
  const result = spawnSync(
    process.execPath,
    ["scripts/qualify-installed.js"],
    options,
  );
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.equal(
    readFileSync(summary, "utf8"),
    "Installed-only root failed (npm-version)\n",
  );
  assert.doesNotMatch(
    result.stdout + result.stderr,
    /private-layout-input-|retained disposable inputs|definitely-wrong/u,
  );
  // The direct package command still reports the underlying failure and its
  // retained input directory to the operator outside the bounded launcher.
  const direct = spawnSync(
    process.execPath,
    [
      "scripts/qualify-package.js",
      "--archive",
      join(root, "absent.tgz"),
      "--provenance",
      join(root, "private.tgz.provenance.json"),
      "--npm",
      options.env.CONSUMER_NPM_PATH,
      "--expected-npm",
      options.env.EXPECTED_NPM,
    ],
    options,
  );
  assert.ifError(direct.error);
  assert.notEqual(direct.status, 0);
  assert.match(direct.stderr, /retained disposable inputs/u);
  const retained = /retained disposable inputs at (.+)/u.exec(direct.stderr)[1];
  assert.equal(dirname(retained), realpathSync.native(parent));
  assert.equal(retained, realpathSync.native(retained));
  assert.match(
    direct.stderr,
    /Consumer npm differs from the frozen qualification policy/u,
  );
});

test("public consumer failures identify only a frame of the exact copied probe", () => {
  const file = join(process.cwd(), "private folder", "consumer-probe.mjs");
  const url = pathToFileURL(file).href;
  assert.equal(
    publicConsumerLocation(
      `::warning::private\n    at other (file:///elsewhere/consumer-probe.mjs:5:4)\n    at repository (${url}:381:16)\n    at async ${url}:402:3`,
      file,
    ),
    "consumer-probe.mjs:381",
  );
  assert.equal(
    publicConsumerLocation(`    at ${url}:12:8`, file),
    "consumer-probe.mjs:12",
  );
  for (const noise of [
    undefined,
    "private",
    `${url}:43:5::warning::private`,
    `${url}:123456:1`,
  ])
    assert.equal(publicConsumerLocation(noise, file), "");
});

test("a consumer that terminates without a stack preserves its last known check and exit", () => {
  const file = join(process.cwd(), "private folder", "consumer-probe.mjs");
  for (const stage of [
    "format-preflight-rewrite-candidate-not-accepted",
    "normalize-preflight-rewrite-peer-preflight-failed",
    "recheck-replacement-rewrite-failed",
  ])
    assert.equal(
      publicConsumerFailure({ stderr: "probe:" + stage, status: 1 }, file),
      stage + " exit 1",
    );
  assert.equal(
    publicConsumerFailure(
      {
        stderr:
          "probe:format\nprobe:format-replacement-rewrite-failed\nprobe:normalize-replacement-private\n",
        status: 1,
      },
      file,
    ),
    "format-replacement-rewrite-failed exit 1",
  );
  assert.equal(
    publicConsumerFailure(
      {
        stderr:
          "probe:exports\r\nprobe:immutable-git\nprobe:private-marker\n::error::private",
        status: 3221225477,
      },
      file,
    ),
    "immutable-git exit 3221225477",
  );
  assert.equal(
    publicConsumerFailure({ code: "ETIMEDOUT", stderr: "" }, file),
    "unobserved timeout",
  );
  assert.equal(
    publicConsumerFailure({ status: 1, stderr: "private" }, file),
    "unobserved exit 1",
  );
});

test("the installed summary keeps only known rewrite exceptions with a validated failure stage", () => {
  const file = join(process.cwd(), "consumer-probe.mjs");
  for (const [detail, expected] of [
    ["stage-policy", " stage-policy"],
    ["private-message", ""],
    ["stage-policy::error::secret", ""],
  ]) {
    const stderr =
      "probe:format-preflight-rewrite-failed\nreason:" + detail + "\n";
    assert.equal(
      publicConsumerFailure({ stderr, status: 1 }, file),
      "format-preflight-rewrite-failed" + expected + " exit 1",
    );
  }
});

test("a stalled public probe reports its checkpoint before the layout deadline", (t) => {
  const cwd = temporaryDirectory(t, "installed-timeout-");
  const launcher = new URL("../scripts/qualify-installed.js", import.meta.url);
  mkdirSync(join(cwd, "scripts"));
  writeFileSync(join(cwd, "package.json"), '{"type":"module"}');
  writeFileSync(
    join(cwd, "sample.tgz.provenance.json"),
    JSON.stringify({ archive: "unused.tgz", sourceCommit: "a".repeat(40) }),
  );
  writeFileSync(
    join(cwd, "consumer-probe.mjs"),
    `
    import { writeSync } from "node:fs";
    // The in-process CLI may be handling cancellation at the deadline.
    process.once("SIGTERM", () => {});
    writeSync(2, "probe:linked\\n::warning::private\\n");
    setTimeout(() => process.exitCode = 1, 10000);
  `,
  );
  writeFileSync(
    join(cwd, "scripts/qualify-package.js"),
    `
    import { runPublicConsumer } from ${JSON.stringify(launcher.href)};
    import { resolve } from "node:path";
    const index = process.argv.indexOf("--probe-deadline");
    if(index < 0) throw new Error("Missing launcher deadline");
    try {
      runPublicConsumer(resolve("consumer-probe.mjs"), process.cwd(), Number(process.argv[index+1]));
    } catch (error) {
      process.exitCode = error.code === "ETIMEDOUT" ? 53 : 1;
    }
  `,
  );
  const program = `import { qualifyInstalledLayouts } from ${JSON.stringify(launcher.href)};
    qualifyInstalledLayouts({archives:process.cwd(), expected:process.versions.node, npm:"unused",
      expectedNpm:"1", source:"a".repeat(40), layoutTimeout:8000});`;
  const result = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", program],
    {
      cwd,
      encoding: "utf8",
      windowsHide: true,
      timeout: 15000,
      env: { ...process.env, GITHUB_STEP_SUMMARY: join(cwd, "summary") },
    },
  );
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.equal(
    result.stdout,
    "Installed-only root failed (public-consumer, linked timeout)\n",
  );
  assert.doesNotMatch(result.stderr, /::warning::private/u);
});

test("transported layouts expose only bounded diagnostics even for noisy and unknown child failures", (t) => {
  const cwd = temporaryDirectory(t, "private-qualification-");
  mkdirSync(join(cwd, "scripts"));
  const source = "a".repeat(40);
  writeFileSync(
    join(cwd, "sample.tgz.provenance.json"),
    JSON.stringify({ archive: "absent.tgz", sourceCommit: source }),
  );
  writeFileSync(
    join(cwd, "scripts/qualify-package.js"),
    `
    const code=Number(process.env.FAILURE_CODE);
    if(code===53||code===54)process.stdout.write("format-preflight-rewrite-failed access-readback exit 1 at consumer-probe.mjs:381");
    else console.log("::warning::private-report");
    if(code===54)console.log("::warning::private-report");
    console.error("npm timing private-report Completed in 1ms");
    if(process.argv[process.argv.indexOf("--layout")+1]==="isolated"){
      console.error("::error::secret-fixture "+ "x".repeat(32000));
      process.exitCode=Number(process.env.FAILURE_CODE);
    }
  `,
  );
  const launcher = new URL("../scripts/qualify-installed.js", import.meta.url);
  const program = `import {qualifyInstalledLayouts} from ${JSON.stringify(launcher.href)};
    qualifyInstalledLayouts({archives:process.cwd(),expected:process.versions.node,npm:"unavailable",expectedNpm:"1",source:"a".repeat(40),output:"reports"});`;
  for (const [code, reason] of [
    [43, "recipient-install"],
    [44, "installed-payload"],
    [
      53,
      "public-consumer, format-preflight-rewrite-failed access-readback exit 1 at consumer-probe.mjs:381",
    ],
    [54, "offline-public-consumer"],
    [55, "public-refusals"],
    [56, "offline-public-refusals"],
    [47, "installed-cli"],
    [1, "qualification-process"],
  ]) {
    const summary = join(cwd, "summary-" + code);
    const result = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", program],
      {
        env: {
          ...process.env,
          FAILURE_CODE: String(code),
          GITHUB_STEP_SUMMARY: summary,
        },
        cwd,
        encoding: "utf8",
        windowsHide: true,
        timeout: 15000,
      },
    );
    assert.ifError(result.error);
    assert.notEqual(result.status, 0);
    const expected =
      "Transported root passed\nTransported isolated failed (" + reason + ")\n";
    assert.equal(readFileSync(summary, "utf8"), expected);
    assert.equal(result.stdout, expected);
    assert.doesNotMatch(
      result.stderr,
      /::warning::|secret-fixture|private-report/u,
    );
  }
});

test("the admitted installed corpus includes the required selection cases independently of the producer list", () => {
  const { root } = laneInput();
  const actual = root.minimalCli.commands;
  for (const [exit, ...args] of [
    [2, "check", "--"],
    [2, "format", "--write", "--"],
    [2, "normalize", "--dry-run", "--"],
    [
      0,
      "check",
      "--ndjson",
      "--request-id",
      "installed-literal-check",
      "--",
      "--help.json",
    ],
    [
      0,
      "check",
      "--ndjson",
      "--request-id",
      "installed-selected-check",
      "--",
      "authored.json",
    ],
    [
      0,
      "format",
      "--root",
      ".",
      "--dry-run",
      "--ndjson",
      "--request-id",
      "installed-format-preview",
      "--",
      "authored.json",
    ],
    [1, "format", "--dry-run", "--preflight=repository", "--", "authored.json"],
    [0, "check", "--ndjson", "--request-id", "installed-default-check"],
    [
      1,
      "check",
      "--ndjson",
      "--request-id",
      "installed-bulk-before",
      "--all",
      "--root",
      ".",
    ],
    [
      1,
      "check",
      "--ndjson",
      "--request-id",
      "installed-bulk-between",
      "--all",
      "--root",
      ".",
    ],
    [
      0,
      "check",
      "--ndjson",
      "--request-id",
      "installed-bulk-after",
      "--all",
      "--root",
      ".",
    ],
    [
      0,
      "format",
      "--ndjson",
      "--request-id",
      "installed-bulk-format",
      "--write",
      "--all",
      "--root",
      ".",
    ],
    [
      0,
      "normalize",
      "--ndjson",
      "--request-id",
      "installed-bulk-normalize",
      "--write",
      "--all",
      "--root",
      ".",
    ],
    [
      0,
      "check",
      "--ndjson",
      "--request-id",
      "installed-raw-check",
      "--stdin",
      "--raw",
      "--stdin-filepath",
      "virtual.json",
    ],
    [
      0,
      "check",
      "--ndjson",
      "--request-id",
      "installed-virtual-check",
      "--stdin",
      "--stdin-filepath",
      "authored.json",
    ],
    [2, "check-files", "--", "authored.json"],
    [2, "check-source"],
  ]) {
    const expected = ["npm", "exec", "--", "json-quality", ...args];
    assert.ok(
      actual.some(
        ({ argv, exitCode }) =>
          exitCode === exit &&
          argv.length === expected.length &&
          expected.every((part, i) => argv[i] === part),
      ),
      args.join(" "),
    );
  }
});

test("package report compaction refuses absent standalone installed proof", () => {
  const { fixture, record, reports } = laneInput();
  for (const result of reports) delete result.standaloneCli;
  assert.throws(
    () =>
      compactConsumers(reports, {
        source: fixture.ctx.sha,
        ...record.lane,
        npm: reports[0].npm,
        defaultPolicySha256: fixture.ctx.snapshot.defaultPolicySha256,
        policyInputsSha256: fixture.ctx.snapshot.policyInputsSha256,
        policyControlsSha256: fixture.ctx.snapshot.policyControlsSha256,
        gitQualificationEntrySha256:
          fixture.ctx.snapshot.gitQualificationEntrySha256,
      }),
    /Missing standalone CLI proof/u,
  );
});

test("CI refuses a successful lane that omitted standalone installed proof", async () => {
  const { fixture, record } = laneInput();
  delete record.consumers.root.standaloneCli;
  delete record.consumers.isolated.standaloneCli;
  await assert.rejects(
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    }),
    /Missing standalone CLI proof/u,
  );
});

test("agreement between all installed lanes cannot replace the frozen CLI or component", async () => {
  for (const kind of ["entry", "component"]) {
    const { fixture } = laneInput();
    const wrong = "b".repeat(64);
    for (const { consumers } of fixture.records) {
      for (const layout of Object.values(consumers)) {
        const proof = layout.standaloneCli;
        if (kind === "entry") {
          proof.entry.sha256 = wrong;
          for (const observation of proof.observations)
            observation.entrySha256 = wrong;
        } else {
          layout.nativeComponent.manifestSha256 = wrong;
          layout.immutableGit.nativeComponent.manifestSha256 = wrong;
          layout.minimalCli.nativeComponent.manifestSha256 = wrong;
          proof.nativeComponent.manifestSha256 = wrong;
          for (const observation of proof.observations)
            observation.manifestSha256 = wrong;
        }
      }
    }
    await assert.rejects(
      createReceipt({
        ctx: fixture.ctx,
        matrix: fixture.matrix,
        records: fixture.records,
        needs: fixture.needs,
        read: fixture.read,
        now: fixture.now - 1000,
        sleep: async () => {},
      }),
      /differs from committed/u,
    );
  }
});

test("agreement between installed and performance evidence cannot replace the committed native source", async () => {
  const { fixture, record } = laneInput();
  const receive = () =>
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    });
  assert.equal((await receive()).mode, "FULL");

  const wrong = "f".repeat(64);
  for (const consumer of Object.values(record.consumers)) {
    consumer.standaloneCli.coreSourceInputsSha256 = wrong;
    for (const observation of consumer.standaloneCli.observations)
      observation.coreSourceInputsSha256 = wrong;
    consumer.immutableGit = installedGitFixture(
      consumer,
      consumer.standaloneCli.layout,
    );
  }
  for (const performance of Object.values(record.performance)) {
    performance.identities[0].nativeIdentity.coreSourceInputsSha256 = wrong;
    for (const sample of [...performance.warmups, ...performance.samples])
      sample.identity.coreSourceInputsSha256 = wrong;
  }
  await assert.rejects(receive(), /native source differs from committed/u);
});

test("CI refuses the same substituted policy input digest in both installed layouts", async () => {
  const { fixture, record } = laneInput();
  const receive = () =>
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    });
  assert.equal((await receive()).mode, "FULL");
  for (const consumer of Object.values(record.consumers)) {
    consumer.minimalCli.policyInputsSha256 = "f".repeat(64);
    consumer.standaloneCli.policyInputsSha256 = "f".repeat(64);
  }
  await assert.rejects(
    receive(),
    /policy inputs differ from frozen absence policy/u,
  );
});

test("release refuses matching self-reported policy input digests that differ from the frozen package", () => {
  const { record, root, release } = laneInput();
  const verify = (report) =>
    verifyReport(report, release, record.lane, "transported archive", "root");
  verify(root);
  const altered = structuredClone(root);
  altered.minimalCli.policyInputsSha256 = "f".repeat(64);
  altered.standaloneCli.policyInputsSha256 = "f".repeat(64);
  assert.throws(
    () => verify(altered),
    /policy inputs differ from frozen absence policy/u,
  );
});

test("release derives the expected policy from the frozen resolver members", () => {
  const { record, root, release } = laneInput();
  const resolver = release.archive.files.find(
    ({ path }) => path === "src/configuration.js",
  );
  resolver.sha256 = "f".repeat(64);
  assert.throws(
    () =>
      verifyReport(root, release, record.lane, "transported archive", "root"),
    /policy inputs differ from frozen absence policy/u,
  );
});

test("fresh and promoted candidate receipts require exact layout bytes, compact fields and both benchmark observations", () => {
  for (const promoted of [false, true]) {
    const { record, release, reports } = laneInput();
    const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
    const data = new Map();
    const put = (name, value) =>
      data.set(name, Buffer.from(JSON.stringify(value) + "\n"));
    const lock = Buffer.from("{}");
    for (const report of reports) {
      const layout = report.layout;
      report.executable = "original";
      put(layout + "-result.json", report);
      put(layout + "-audit.json", {
        auditReportVersion: 2,
        vulnerabilities: {},
        metadata: { vulnerabilities: { total: 0 } },
      });
      put(layout + "-inventory.json", {
        layout,
        node: record.lane.node,
        lockSha256: digest(lock),
      });
      put(layout + "-locations.json", [{}]);
      put(layout + ".cdx.json", { bomFormat: "CycloneDX" });
      data.set(layout + "-lock.json", lock);
    }
    for (const [operation, report] of Object.entries(record.performance))
      put("perf-" + operation + ".json", report);
    const files = [
      "root-result.json",
      "isolated-result.json",
      "perf-check.json",
      "perf-format.json",
    ];
    record.consumerProof = {
      schemaVersion: 1,
      sha256: Object.fromEntries(
        files.map((name) => [name, digest(data.get(name))]),
      ),
    };
    const manifestSha256 = "a".repeat(64);
    const fresh = { run: 71, attempt: 1, manifestSha256 };
    if (promoted) {
      release.promotion = { buildManifestSha256: manifestSha256 };
      record.releaseEvidence = { manifestSha256 };
    }
    const bytes = (path) => {
      assert.ok(data.has(path), "Missing " + path);
      return data.get(path);
    };
    const verify = () => {
      if (!promoted)
        put("fresh-lane.json", {
          schemaVersion: 1,
          ...fresh,
          source: release.source.commit,
          lane: record.lane,
          consumers: record.consumers,
          consumerProof: record.consumerProof,
        });
      verifyLane("", release, record.lane, "transported archive", {
        bytes,
        read: (path) => JSON.parse(bytes(path)),
        ...(promoted
          ? { ciReceipt: { lanes: [record], snapshot: record.snapshot } }
          : { fresh }),
      });
    };
    verify();
    for (const path of files) {
      const original = data.get(path);
      data.set(path, Buffer.concat([original, Buffer.from("\n")]));
      assert.throws(verify, /digest/u, path);
      data.delete(path);
      assert.throws(verify, /Missing/u, path);
      data.set(path, original);
    }
    const saved = record.consumers.isolated.minimalCli.generatedLockSha256;
    record.consumers.isolated.minimalCli.generatedLockSha256 = "1".repeat(64);
    assert.throws(verify, /projection/u);
    record.consumers.isolated.minimalCli.generatedLockSha256 = saved;
    const wrong = structuredClone(record.performance.format);
    wrong.identities[0].nativeIdentity.coreSourceInputsSha256 = "e".repeat(64);
    for (const sample of [...wrong.warmups, ...wrong.samples])
      sample.identity.coreSourceInputsSha256 = "e".repeat(64);
    put("perf-format.json", wrong);
    record.consumerProof.sha256["perf-format.json"] = digest(
      data.get("perf-format.json"),
    );
    assert.throws(verify, /native source/u);
  }
});

test("release receives frozen policy descriptors in both installed report paths", () => {
  const { record, root, release } = laneInput();
  release.policy.reference = record.lane.node;
  const inventory = "assets/json-quality-policy-inputs.json";
  const cohort = "schemas/contract-cohort.json";
  const available = (name) =>
    readFileSync(new URL("../" + name, import.meta.url));
  const archived = Buffer.concat([available(inventory), Buffer.from("\n")]);
  const member = release.archive.files.find(({ path }) => path === inventory);
  member.sha256 = createHash("sha256").update(archived).digest("hex");
  member.size = archived.length;
  for (const [qualification, installSource] of [
    ["transported archive", "producer-archive"],
    ["public registry", "registry"],
  ]) {
    const report = structuredClone(root);
    report.qualification = qualification;
    report.installSource = installSource;
    report.standaloneCli.installSource = installSource;
    if (installSource === "registry") {
      report.minimalCli.specifier = report.packageVersion;
      report.minimalCli.routing = "anonymous-registry";
    }
    report.policyControls = {
      [inventory]: archived.toString("base64"),
      [cohort]: available(cohort).toString("base64"),
    };
    const lock = Buffer.from('{"lockfileVersion":3,"packages":{}}');
    const lockSha256 = createHash("sha256").update(lock).digest("hex");
    const files = Object.fromEntries(
      ["root", "isolated"].flatMap((layout) => [
        [
          `${layout}-result.json`,
          {
            ...report,
            layout,
            standaloneCli: standaloneReceipt(
              report,
              layout,
              report.standaloneCli.entry.sha256,
              report.standaloneCli.coreSourceInputsSha256,
            ),
            immutableGit: installedGitFixture(report, layout),
          },
        ],
        [
          `${layout}-audit.json`,
          {
            auditReportVersion: 2,
            vulnerabilities: {},
            metadata: { vulnerabilities: { total: 0 } },
          },
        ],
        [
          `${layout}-inventory.json`,
          { layout, node: record.lane.node, lockSha256, signatures: true },
        ],
        [`${layout}-locations.json`, [{}]],
        [`${layout}.cdx.json`, { bomFormat: "CycloneDX" }],
        [`${layout}-signatures.json`, {}],
      ]),
    );
    const fresh = { run: 71, attempt: 1, manifestSha256: "b".repeat(64) };
    const names = [
      "root-result.json",
      "isolated-result.json",
      "perf-check.json",
      "perf-format.json",
    ];
    files["perf-check.json"] = record.performance.check;
    files["perf-format.json"] = record.performance.format;
    const encode = (path) => Buffer.from(JSON.stringify(files[path]));
    const consumers = Object.fromEntries(
      ["root", "isolated"].map((layout) => [
        layout,
        Object.fromEntries(
          Object.keys(record.consumers[layout]).map((key) => [
            key,
            files[layout + "-result.json"][key],
          ]),
        ),
      ]),
    );
    files["fresh-lane.json"] = {
      schemaVersion: 1,
      ...fresh,
      source: release.source.commit,
      lane: record.lane,
      consumers,
      consumerProof: {
        schemaVersion: 1,
        sha256: Object.fromEntries(
          names.map((name) => [
            name,
            createHash("sha256").update(encode(name)).digest("hex"),
          ]),
        ),
      },
    };
    const verify = () =>
      verifyLane("", release, record.lane, qualification, {
        fresh,
        read: (path) => {
          assert.ok(Object.hasOwn(files, path));
          return files[path];
        },
        bytes: (path) => {
          if (Object.hasOwn(files, path)) return encode(path);
          assert.match(path, /^(?:root|isolated)-lock\.json$/u);
          return lock;
        },
      });
    verify();
    report.policyControls[inventory] = available(inventory).toString("base64");
    assert.throws(verify, /Policy control differs from frozen archive/u);
  }
});

test("CI refuses matching altered policy descriptor bytes in both installed layouts", async () => {
  const { record, fixture } = laneInput();
  const path = "schemas/contract-cohort.json";
  for (const consumer of Object.values(record.consumers)) {
    const control = Buffer.from(consumer.policyControls[path], "base64");
    consumer.policyControls[path] = Buffer.concat([
      control,
      Buffer.from("\n"),
    ]).toString("base64");
  }
  await assert.rejects(
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    }),
    /Report policy control differs from committed source/u,
  );
});

test("current release refuses to replace omitted report policy descriptors with controller files", () => {
  const { record, root, release } = laneInput();
  delete root.policyControls;
  assert.throws(
    () =>
      verifyReport(root, release, record.lane, "transported archive", "root"),
    /Missing report policy controls/u,
  );
});

function replaceFrozenDescriptor({ root, release }, path, mutate) {
  const descriptor = JSON.parse(
    Buffer.from(root.policyControls[path], "base64"),
  );
  mutate(descriptor);
  const bytes = Buffer.from(JSON.stringify(descriptor));
  const sha256 = (value) => createHash("sha256").update(value).digest("hex");
  const member = (name) =>
    release.archive.files.find((entry) => entry.path === name);
  Object.assign(member(path), { sha256: sha256(bytes), size: bytes.length });
  root.policyControls[path] = bytes.toString("base64");
  const inventory = JSON.parse(
    Buffer.from(
      root.policyControls["assets/json-quality-policy-inputs.json"],
      "base64",
    ),
  );
  const cohort = JSON.parse(
    Buffer.from(root.policyControls["schemas/contract-cohort.json"], "base64"),
  );
  const resolver = sha256(
    JSON.stringify([
      "json-quality-policy-resolver-inputs-v2",
      inventory.files.map((name) => [name, member(name).sha256]),
      [],
    ]),
  );
  const digest = sha256(
    JSON.stringify([
      "json-quality-policy-inputs-v1",
      String(cohort.cohortVersion),
      member("assets/default-json-quality-policy.json").sha256,
      resolver,
      "repository-absence",
      ".json-quality.json",
      null,
      null,
      null,
      null,
    ]),
  );
  root.minimalCli.policyInputsSha256 = digest;
  root.standaloneCli.policyInputsSha256 = digest;
  root.immutableGit = installedGitFixture(
    {
      ...root,
      minimalCli: { ...root.minimalCli, cohortVersion: cohort.cohortVersion },
    },
    root.layout,
    undefined,
    resolver,
  );
}

test("embedded release versions are taken from the authenticated archived cohort", () => {
  const input = laneInput();
  const { root, release, record } = input;
  replaceFrozenDescriptor(input, "schemas/contract-cohort.json", (cohort) => {
    cohort.cohortVersion = 9;
  });
  const verify = () =>
    verifyReport(root, release, record.lane, "transported archive", "root", {
      historical: true,
    });
  assert.throws(verify, /reported cohort differs from frozen package/u);
  root.standaloneCli.cohortVersion = 9;
  assert.throws(verify, /reported cohort differs from frozen package/u);
  root.minimalCli.cohortVersion = 9;
  verify();
});

test("release rejects an authenticated inventory the runtime would refuse", () => {
  const input = laneInput();
  const { root, release, record } = input;
  replaceFrozenDescriptor(
    input,
    "assets/json-quality-policy-inputs.json",
    (inventory) => {
      inventory.files = ["assets/default-json-quality-policy.json"];
    },
  );
  assert.throws(
    () =>
      verifyReport(root, release, record.lane, "transported archive", "root"),
    /Incomplete policy input inventory/u,
  );
});

test("embedded release rejects mismatched event observations and invalid version vectors", () => {
  const match = laneInput();
  const verify = ({ root, release, record }) =>
    verifyReport(root, release, record.lane, "transported archive", "root");
  match.root.minimalCli.eventSchemaVersion = 6;
  assert.throws(
    () => verify(match),
    /Minimal CLI reported event version differs/u,
  );
  match.root.minimalCli.eventSchemaVersion = 7;
  match.root.standaloneCli.eventSchemaVersion = 6;
  assert.throws(
    () => verify(match),
    /Standalone CLI reported event version differs/u,
  );
  for (const [edit, reason] of [
    [
      (cohort) => {
        cohort.eventSchemaVersion = 8;
      },
      /Unsupported installed report event schema version/u,
    ],
    [
      (cohort) => {
        cohort.cohortVersion = 0;
      },
      /Invalid installed cohort descriptor versions/u,
    ],
    [
      (cohort) => {
        cohort.extra = 1;
      },
      /Invalid installed cohort descriptor fields/u,
    ],
  ]) {
    const input = laneInput();
    const path = "schemas/contract-cohort.json";
    replaceFrozenDescriptor(input, path, edit);
    const { cohortVersion, eventSchemaVersion } = JSON.parse(
      Buffer.from(input.root.policyControls[path], "base64"),
    );
    for (const proof of [input.root.minimalCli, input.root.standaloneCli])
      Object.assign(proof, { cohortVersion, eventSchemaVersion });
    assert.throws(() => verify(input), reason);
  }
});

test("CI refuses a malformed resolver inventory even if reports match its synthetic snapshot", async () => {
  const input = laneInput();
  const { fixture, root } = input;
  const path = "assets/json-quality-policy-inputs.json";
  replaceFrozenDescriptor(input, path, (inventory) => {
    inventory.files = ["assets/default-json-quality-policy.json"];
  });
  const sha256 = input.release.archive.files.find(
    (member) => member.path === path,
  ).sha256;
  fixture.ctx.snapshot.policyControlsSha256[path] = sha256;
  fixture.ctx.snapshot.policyInputsSha256 =
    root.standaloneCli.policyInputsSha256;
  for (const record of fixture.records) {
    for (const consumer of Object.values(record.consumers)) {
      consumer.policyControls[path] = root.policyControls[path];
      consumer.minimalCli.policyInputsSha256 =
        root.minimalCli.policyInputsSha256;
      consumer.standaloneCli.policyInputsSha256 =
        root.standaloneCli.policyInputsSha256;
    }
  }
  await assert.rejects(
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    }),
    /Incomplete policy input inventory/u,
  );
});

test("release refuses a successful report that omitted standalone installed proof", () => {
  const { record, root, release } = laneInput();
  delete root.standaloneCli;
  assert.throws(
    () =>
      verifyReport(root, release, record.lane, "transported archive", "root"),
    /Missing standalone CLI proof/u,
  );
});
test("installed Git proof survives compaction and omission loses current CI and release credit", async () => {
  const { fixture, record, reports, root, release } = laneInput();
  const context = {
    source: fixture.ctx.sha,
    ...record.lane,
    npm: root.npm,
    defaultPolicySha256: fixture.ctx.snapshot.defaultPolicySha256,
    policyInputsSha256: fixture.ctx.snapshot.policyInputsSha256,
    policyControlsSha256: fixture.ctx.snapshot.policyControlsSha256,
    gitQualificationEntrySha256:
      fixture.ctx.snapshot.gitQualificationEntrySha256,
  };
  const receive = () =>
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    });
  const check = (report) =>
    verifyReport(report, release, record.lane, "transported archive", "root");
  check(root);
  const compact = compactConsumers(reports, context);
  const receipt = await receive();
  assert.ok(
    Buffer.byteLength(JSON.stringify(receipt)) <= artifactLimits.proofBytes,
  );
  assert.deepEqual(compact.root.immutableGit, root.immutableGit);
  assert.deepEqual(
    receipt.lanes[0].consumers.root.immutableGit,
    root.immutableGit,
  );
  const missing = structuredClone(root);
  delete missing.immutableGit;
  assert.throws(() => check(missing), /Missing installed Git/u);
  assert.throws(
    () =>
      compactConsumers(
        reports.map((item) => (item === root ? missing : item)),
        context,
      ),
    /Missing installed Git/u,
  );
  delete record.consumers.root.immutableGit;
  await assert.rejects(receive(), /Missing installed Git/u);
});

test("the immutable Git receiver rejects substituted controls at both admission boundaries", async () => {
  const { fixture, record, reports, root, release } = laneInput();
  const context = {
    source: fixture.ctx.sha,
    ...record.lane,
    npm: root.npm,
    defaultPolicySha256: fixture.ctx.snapshot.defaultPolicySha256,
    policyInputsSha256: fixture.ctx.snapshot.policyInputsSha256,
    policyControlsSha256: fixture.ctx.snapshot.policyControlsSha256,
    gitQualificationEntrySha256:
      fixture.ctx.snapshot.gitQualificationEntrySha256,
  };
  const receive = () =>
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    });
  const genuine = record.consumers.root.immutableGit;
  for (const change of [
    (p) => p.runs.pop(),
    (p) => p.runs[1].observations.pop(),
    (p) => {
      p.runs[1] = { ...p.runs[0], phase: "offline" };
    },
    (p) => {
      p.runs[0].downgrades[1].operationScope.policy = "repository";
    },
    (p) => {
      p.runs[1].observations[1].argv[7] = "1".repeat(40);
    },
    (p) => {
      const call = p.runs[0].observations[0];
      call.stdout = call.stdout.trimEnd();
    },
    (p) => {
      const call = p.runs[1].observations[1];
      call.stdout = call.stdout
        .split("\n")
        .filter((line) => !line.includes('"type":"finding"'))
        .join("\n");
    },
    (p) => {
      p.layout = "isolated";
    },
    (p) => {
      p.entrySha256 = "a".repeat(64);
    },
    (p) => {
      p.archiveSha256 = "9".repeat(64);
    },
    (p) => {
      p.coreSourceInputsSha256 = "0".repeat(64);
    },
  ]) {
    const altered = structuredClone(genuine);
    change(altered);
    const report = { ...root, immutableGit: altered };
    assert.throws(() =>
      verifyReport(report, release, record.lane, "transported archive", "root"),
    );
    assert.throws(() =>
      compactConsumers(
        reports.map((item) => (item === root ? report : item)),
        context,
      ),
    );
    record.consumers.root.immutableGit = altered;
    await assert.rejects(receive());
  }
  record.consumers.root.immutableGit = genuine;
  record.consumers.isolated.immutableGit = installedGitFixture(
    record.consumers.isolated,
    "isolated",
    undefined,
    undefined,
    { layout: "root" },
  );
  await assert.rejects(receive(), /Repeated installed Git fixture/u);
});

test("immutable Git observations cannot move between installation contexts or phases", async () => {
  const { fixture, record, reports, root, release } = laneInput();
  const context = {
    source: fixture.ctx.sha,
    ...record.lane,
    npm: root.npm,
    defaultPolicySha256: fixture.ctx.snapshot.defaultPolicySha256,
    policyInputsSha256: fixture.ctx.snapshot.policyInputsSha256,
    policyControlsSha256: fixture.ctx.snapshot.policyControlsSha256,
    gitQualificationEntrySha256:
      fixture.ctx.snapshot.gitQualificationEntrySha256,
  };
  const receive = () =>
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    });
  const check = (report) =>
    verifyReport(report, release, record.lane, "transported archive", "root");
  check(root);
  assert.equal((await receive()).mode, "FULL");
  const original = root.immutableGit.runs;
  const other = record.consumers.isolated.immutableGit.runs;
  const runtime = fixture.records.find(
    (r) => r.lane.os === record.lane.os && r.lane.node !== record.lane.node,
  );
  for (const replacement of [
    other,
    runtime.consumers.root.immutableGit.runs,
    original.map((r, i) => ({ ...r, observations: other[i].observations })),
    original.map((r, i) => ({
      ...r,
      observations: runtime.consumers.root.immutableGit.runs[i].observations,
    })),
    original.map((r, i) => ({
      ...r,
      observations: original[1 - i].observations,
    })),
  ]) {
    const report = structuredClone(root);
    report.immutableGit.runs = replacement;
    assert.throws(() => check(report));
    assert.throws(() =>
      compactConsumers(
        reports.map((item) => (item === root ? report : item)),
        context,
      ),
    );
    const prior = record.consumers.root.immutableGit;
    record.consumers.root.immutableGit = report.immutableGit;
    await assert.rejects(receive());
    record.consumers.root.immutableGit = prior;
  }
  record.consumers.root.immutableGit.runs = other;
  record.consumers.isolated.immutableGit.runs = original;
  await assert.rejects(receive());
});

test("release and CI matrices reject an earlier runtime fixture even under fresh request IDs", async () => {
  const { fixture, record, release } = laneInput();
  const next = fixture.records.find(
    (r) => r.lane.os === record.lane.os && r.lane.node !== record.lane.node,
  );
  const lock = Buffer.from("{}\n");
  function admit(item, observedGitObjects) {
    const reports = {};
    for (const [layout, consumer] of Object.entries(item.consumers)) {
      reports[layout + "-result.json"] = {
        ...consumer,
        status: "passed",
        layout,
        nativeToolchain: { npm: consumer.npm },
      };
      reports[layout + "-audit.json"] = {
        auditReportVersion: 2,
        vulnerabilities: {},
        metadata: { vulnerabilities: { total: 0 } },
      };
      reports[layout + "-inventory.json"] = {
        layout,
        node: item.lane.node,
        lockSha256: createHash("sha256").update(lock).digest("hex"),
      };
      reports[layout + "-locations.json"] = [{}];
      reports[layout + ".cdx.json"] = { bomFormat: "CycloneDX" };
    }
    const fresh = { manifestSha256: "a".repeat(64), run: 1, attempt: 1 };
    reports["fresh-lane.json"] = {
      schemaVersion: 1,
      ...fresh,
      source: release.source.commit,
      lane: item.lane,
      consumers: item.consumers,
      consumerProof: consumerProofFixture(item),
    };
    for (const [operation, report] of Object.entries(item.performance))
      reports[`perf-${operation}.json`] = report;
    verifyLane("", release, item.lane, "transported archive", {
      fresh,
      observedGitObjects,
      read: (path) => reports[path],
      bytes: (path) =>
        path.endsWith("-lock.json")
          ? lock
          : Buffer.from(JSON.stringify(reports[path], null, 2) + "\n"),
    });
  }
  const positive = new Set();
  admit(record, positive);
  admit(next, positive);
  assert.equal(positive.size, 24);
  for (const [layout, consumer] of Object.entries(next.consumers)) {
    consumer.immutableGit = installedGitFixture(
      consumer,
      layout,
      undefined,
      undefined,
      { node: record.lane.node },
    );
  }
  admit(next, new Set());
  const repeated = new Set();
  admit(record, repeated);
  assert.throws(() => admit(next, repeated), /Repeated installed Git fixture/u);
  await assert.rejects(
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    }),
    /Repeated installed Git fixture/u,
  );
});

test("CI performance versions must match the committed platform manifest", async () => {
  const { fixture, record } = laneInput();
  const receive = () =>
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    });
  assert.equal((await receive()).mode, "FULL");
  for (const field of ["icu", "unicode", "sqlite", "nodeApiVersion"]) {
    const prior = structuredClone(record.performance);
    for (const performance of Object.values(record.performance)) {
      for (const identity of [
        performance.identities[0].nativeIdentity,
        ...performance.warmups.map((s) => s.identity),
        ...performance.samples.map((s) => s.identity),
      ]) {
        if (field === "nodeApiVersion") identity.nodeApiVersion = 1;
        else (identity.components ??= {})[field] = "1.0";
      }
    }
    await assert.rejects(receive(), /versions differ from committed/u);
    record.performance = prior;
  }
});

test("standalone route observations cannot be exchanged between layouts", async () => {
  const { fixture, record, reports, root, release } = laneInput();
  const context = {
    source: fixture.ctx.sha,
    ...record.lane,
    npm: root.npm,
    defaultPolicySha256: fixture.ctx.snapshot.defaultPolicySha256,
    policyInputsSha256: fixture.ctx.snapshot.policyInputsSha256,
    policyControlsSha256: fixture.ctx.snapshot.policyControlsSha256,
    gitQualificationEntrySha256:
      fixture.ctx.snapshot.gitQualificationEntrySha256,
  };
  const receive = () =>
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    });
  const check = () =>
    verifyReport(root, release, record.lane, "transported archive", "root");
  check();
  compactConsumers(reports, context);
  assert.equal((await receive()).mode, "FULL");
  const first = record.consumers.root.standaloneCli,
    second = record.consumers.isolated.standaloneCli;
  [first.observations, second.observations] = [
    second.observations,
    first.observations,
  ];
  assert.throws(check);
  assert.throws(() => compactConsumers(reports, context));
  await assert.rejects(receive());
});

test("full CI credit requires the measured sample outcome and timings", async () => {
  const { fixture, record } = laneInput();
  const receive = () =>
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    });
  assert.equal((await receive()).mode, "FULL");
  for (const [operation, change] of [
    [
      "check",
      (sample) => {
        sample.durationMs = -1;
      },
    ],
    [
      "check",
      (sample) => {
        sample.wallMs = null;
      },
    ],
    [
      "format",
      (sample) => {
        sample.terminal = { type: "execution-terminal", complete: false };
      },
    ],
  ]) {
    const report = record.performance[operation];
    const prior = structuredClone(report.samples[0]);
    change(report.samples[0]);
    await assert.rejects(receive());
    report.samples[0] = prior;
  }
});

test("the complete standalone route survives compaction and both acceptance boundaries", async () => {
  const { fixture, record, reports, root, release } = laneInput();
  const context = {
    source: fixture.ctx.sha,
    ...record.lane,
    npm: root.npm,
    defaultPolicySha256: fixture.ctx.snapshot.defaultPolicySha256,
    policyInputsSha256: fixture.ctx.snapshot.policyInputsSha256,
    policyControlsSha256: fixture.ctx.snapshot.policyControlsSha256,
    gitQualificationEntrySha256:
      fixture.ctx.snapshot.gitQualificationEntrySha256,
  };
  const compact = compactConsumers(reports, context);
  assert.deepEqual(compact.root.standaloneCli, root.standaloneCli);
  assert.equal(compact.isolated.standaloneCli.layout, "isolated");
  verifyReport(root, release, record.lane, "transported archive", "root");
  const receipt = await createReceipt({
    ctx: fixture.ctx,
    matrix: fixture.matrix,
    records: fixture.records,
    needs: fixture.needs,
    read: fixture.read,
    now: fixture.now - 1000,
    sleep: async () => {},
  });
  assert.equal(receipt.mode, "FULL");
  assert.deepEqual(
    receipt.lanes[0].consumers.root.standaloneCli,
    root.standaloneCli,
  );
});

test("current readers refuse substituted or missing standalone observations", () => {
  const { fixture, record, reports, root, release } = laneInput();
  const context = {
    source: fixture.ctx.sha,
    ...record.lane,
    npm: root.npm,
    defaultPolicySha256: fixture.ctx.snapshot.defaultPolicySha256,
    policyInputsSha256: fixture.ctx.snapshot.policyInputsSha256,
    policyControlsSha256: fixture.ctx.snapshot.policyControlsSha256,
    gitQualificationEntrySha256:
      fixture.ctx.snapshot.gitQualificationEntrySha256,
  };
  for (const change of [
    (proof) => {
      proof.archiveSha256 = "f".repeat(64);
    },
    (proof) => {
      proof.nativeComponent.platform = "unrelated-platform";
    },
    (proof) => {
      proof.eventSchemaVersion--;
    },
    (proof) => {
      proof.layout = "isolated";
    },
    (proof) => {
      proof.observations.pop();
    },
    (proof) => {
      proof.observations[0].argv[0] = "check-files";
    },
    (proof) => {
      proof.observations[2].npmArgv = null;
    },
    (proof) => {
      proof.observations[0].gitStarts = 1;
    },
    (proof) => {
      proof.observations[0].peerBodyOpens = 1;
    },
    (proof) => {
      proof.observations[1].replacements = [];
    },
    (proof) => {
      proof.observations[1].selectionBasis = "all";
    },
    (proof) => {
      proof.observations[1].workerStarts = 1;
    },
    (proof) => {
      proof.observations[1].dataDirectoryReads = 1;
    },
    (proof) => {
      proof.observations[0].effects.writtenPathCount = "2";
    },
    (proof) => {
      proof.observations[0].scope.completeRepositoryCheck = true;
    },
  ]) {
    const substituted = structuredClone(reports);
    const changed = substituted.find((result) => result.layout === "root");
    change(changed.standaloneCli);
    assert.throws(() => compactConsumers(substituted, context));
    assert.throws(() =>
      verifyReport(
        changed,
        release,
        record.lane,
        "transported archive",
        "root",
      ),
    );
  }
  const changed = structuredClone(root);
  changed.standaloneCli.entry.sha256 = "f".repeat(64);
  for (const observation of changed.standaloneCli.observations)
    observation.entrySha256 = "f".repeat(64);
  assert.throws(
    () =>
      verifyReport(
        changed,
        release,
        record.lane,
        "transported archive",
        "root",
      ),
    /entry differs from frozen archive/u,
  );
});

test("observer distinguishes Git absent from a Git start attempt and counts physical opens", async (t) => {
  const root = temporaryDirectory(t, "json-quality-observer-");
  const entry = join(root, "fixture.mjs");
  const peer = join(root, "peer.json");
  const target = join(root, "target.json");
  const records = join(root, "observed.ndjson");
  const search = join(root, "empty-search");
  mkdirSync(search);
  writeFileSync(peer, "{");
  writeFileSync(target, "{}");
  writeFileSync(
    entry,
    'import { open } from "node:fs/promises";\nimport { spawnSync } from "node:child_process";\n' +
      "const file = await open(process.argv[2]);\nawait file.close();\n" +
      "const peer = await open(process.argv[3]);\nawait peer.close();\n" +
      'if (spawnSync("git", ["--version"]).error?.code !== "ENOENT") process.exitCode = 1;\n',
  );
  const observer = new URL(
    "../scripts/standalone-cli-observer.js",
    import.meta.url,
  );
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(?:path|node_options)$/iu.test(key),
    ),
  );
  const child = spawnSync(
    process.execPath,
    ["--import", observer.href, entry, target, peer],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 5000,
      env: {
        ...env,
        PATH: search,
        JSON_QUALITY_STANDALONE_TRACE: records,
        JSON_QUALITY_STANDALONE_ENTRY: realpathSync(entry),
        JSON_QUALITY_STANDALONE_TARGET: target,
        JSON_QUALITY_STANDALONE_PEER: peer,
      },
    },
  );
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
  const trace = JSON.parse(readFileSync(records, "utf8"));
  assert.equal(trace.kind, "cli");
  assert.equal(trace.gitAvailable, false);
  assert.equal(trace.gitStarts, 1);
  assert.equal(trace.peerBodyOpens, 1);
  assert.equal(trace.targetBodyOpens, 1);
});

test("native provenance, installation route and minimal lock are independent of standalone self-reports", async () => {
  const { record, fixture, root, release } = laneInput();
  const invalid = structuredClone(root);
  const forged = invalid.standaloneCli;
  forged.coreSourceInputsSha256 = "b".repeat(64);
  for (const item of forged.observations)
    item.coreSourceInputsSha256 = forged.coreSourceInputsSha256;
  const check = (value) =>
    verifyReport(value, release, record.lane, "transported archive", "root");
  assert.throws(() => check(invalid));
  for (const field of ["installSource", "generatedLockSha256"]) {
    const copy = structuredClone(root);
    copy.standaloneCli[field] =
      field === "installSource" ? "registry" : "c".repeat(64);
    assert.throws(() => check(copy));
  }
  for (const consumer of Object.values(record.consumers)) {
    const proof = consumer.standaloneCli;
    proof.coreSourceInputsSha256 = "b".repeat(64);
    for (const item of proof.observations)
      item.coreSourceInputsSha256 = proof.coreSourceInputsSha256;
  }
  await assert.rejects(
    createReceipt({
      ctx: fixture.ctx,
      matrix: fixture.matrix,
      records: fixture.records,
      needs: fixture.needs,
      read: fixture.read,
      now: fixture.now - 1000,
      sleep: async () => {},
    }),
    /native source/iu,
  );
});
