// SPDX-License-Identifier: AGPL-3.0-only
// Deterministic synthetic repositories, raw samples and structural startup gates.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdtemp,
  mkdir,
  readFile,
  realpath,
  writeFile,
  rm,
} from "node:fs/promises";
import { cpus, freemem, totalmem, tmpdir, release } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  supervisorNeverStarted,
  supervisorReceipt,
} from "./performance-domain.js";
import currentCohort from "../schemas/contract-cohort.json" with { type: "json" };
import {
  controllerFields,
  expectedIgnoreStarts,
  hashPerformanceInput,
  hashPerformanceManifests,
  legacyPerformancePaths,
  performancePaths,
  validateNoOpSample,
  validateOrchestrationDomain,
  validateOrchestrationTrial,
  validateTimeline,
} from "./performance-contract.js";
import { gitReadEnvironment } from "../src/repository-discovery.js";
import { resolveExecutionResources } from "../src/execution-resources.js";
import { assertComponentManifest } from "../src/native-component.js";
import { resolveNativeComponent } from "../src/native-packages.js";
import {
  readPackageMetadata,
  readPackageMetadataBytes,
} from "../src/package-payload.js";
import { assertRegularSource } from "../src/paths.js";
import { DEFAULT_JSON_TRANSFORM_LIMITS } from "../src/transform-capabilities.js";

const project = dirname(dirname(fileURLToPath(import.meta.url))),
  { values } = parseArgs({
    options: {
      workload: { type: "string", default: "format" },
      files: { type: "string", default: "50" },
      changed: { type: "string", default: "0" },
      records: { type: "string", default: "0" },
      "excluded-files": { type: "string", default: "0" },
      "pruned-files": { type: "string", default: "0" },
      repetitions: { type: "string", default: "5" },
      baseline: { type: "string" },
      output: { type: "string" },
      "assert-batching": { type: "boolean", default: false },
    },
  }),
  files = Number(values.files),
  changed = Number(values.changed),
  records = Number(values.records),
  excluded = Number(values["excluded-files"]),
  pruned = Number(values["pruned-files"]),
  repetitions = Number(values.repetitions),
  maximumSources =
    resolveExecutionResources().admission.maxPhysicalAndNativeSources,
  bulkFormatting = ["format", "format-preview"].includes(values.workload),
  // The formatter's all-files selection includes the synthetic policy.
  maximumDocuments =
    (bulkFormatting
      ? Math.min(
          maximumSources,
          DEFAULT_JSON_TRANSFORM_LIMITS.maximumWritePaths,
        )
      : maximumSources) - 1;
if (
  !["check", "format", "format-preview", "normalize"].includes(
    values.workload,
  ) ||
  ![files, changed, records, excluded, pruned, repetitions].every(
    Number.isSafeInteger,
  ) ||
  files < 0 ||
  files > maximumDocuments ||
  changed < 0 ||
  changed > files ||
  records < 0 ||
  records > 100000 ||
  excluded < 0 ||
  excluded > 100000 ||
  pruned < 0 ||
  pruned > 100000 ||
  repetitions < 1 ||
  repetitions > 100
)
  throw new TypeError(
    `Invalid bounded benchmark workload (0..${maximumDocuments} JSON documents plus one policy).`,
  );
if (values.workload === "normalize" && files === 0)
  throw new TypeError("Normalization benchmark requires a physical file.");
const scratchParent = resolve(tmpdir()),
  scratch = await mkdtemp(join(scratchParent, "json-quality-benchmark-")),
  root = join(scratch, "fixture"),
  document = (index, dirty) =>
    dirty ? `{"value":${index}}` : `{\n  "value": ${index}\n}\n`,
  samples = [],
  warmups = [],
  observations = [],
  identities = [],
  workload = {
    operation: values.workload,
    files,
    maximumDocuments,
    changed,
    nonJsonRecords: records,
    excludedFiles: excluded,
    prunedFiles: pruned,
    repetitions,
    warmups: 1,
  };
let environment, failure, cleanupError, summaries;
let safeToRemove = true;
const reportContext = () => ({
  schemaVersion: 2,
  workload,
  environment,
  identities,
  warmups,
  samples,
  observations,
});
const record = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const git = (...args) =>
  execFileSync("git", ["-C", root, ...args], {
    windowsHide: true,
    timeout: 30000,
    stdio: "pipe",
    env: gitReadEnvironment(),
  });
async function sourceIdentity(source) {
  const legacy =
    execFileSync(
      "git",
      ["-C", source, "ls-files", "--cached", "--", "native/prebuilt"],
      { windowsHide: true, env: gitReadEnvironment() },
    ).length > 0;
  const paths = execFileSync(
    "git",
    [
      "-C",
      source,
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      ...(legacy ? legacyPerformancePaths : performancePaths),
    ],
    { encoding: "utf8", windowsHide: true, env: gitReadEnvironment() },
  )
    .split("\0")
    .filter(Boolean)
    .sort();
  if (!paths.length) throw new Error("Empty benchmark source inventory.");
  const hash = createHash("sha256");
  let cohort;
  for (const path of paths) {
    const bytes = await readFile(join(source, path));
    if (path === "schemas/contract-cohort.json") cohort = JSON.parse(bytes);
    hashPerformanceInput(hash, path, bytes);
  }
  if (!legacy) {
    const manifests = {};
    for (const platform of ["linux-x64", "win32-x64"]) {
      try {
        const path = assertRegularSource(
          source,
          "native/prebuilt/" + platform + "/component.json",
        );
        manifests[platform] = createHash("sha256")
          .update(await readPackageMetadataBytes(path))
          .digest("hex");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    hashPerformanceManifests(hash, manifests);
  }
  const { eventSchemaVersion } = cohort ?? {};
  if (eventSchemaVersion === currentCohort.eventSchemaVersion)
    assert.deepEqual(
      cohort,
      currentCohort,
      "Incompatible current measurement cohort",
    );
  else
    assert.ok(
      [5, 6].includes(eventSchemaVersion),
      "Unsupported historical measurement cohort",
    );
  return {
    eventSchemaVersion,
    sourceSha256: hash.digest("hex"),
    head: execFileSync("git", ["-C", source, "rev-parse", "HEAD"], {
      encoding: "utf8",
      windowsHide: true,
      env: gitReadEnvironment(),
    }).trim(),
  };
}
try {
  environment = {
    node: process.version,
    v8: process.versions.v8,
    platform: process.platform,
    arch: process.arch,
    os: release(),
    cpu: cpus()[0]?.model,
    cores: cpus().length,
    totalMemoryBytes: totalmem(),
    freeMemoryBytes: freemem(),
    git: execFileSync("git", ["--version"], {
      encoding: "utf8",
      windowsHide: true,
      env: gitReadEnvironment(),
    }).trim(),
    loadConditions:
      "uncontrolled local background load; warm native acquisition",
    memoryScope:
      "parent RSS/heap/external, native event peaks, and separately scoped per-sample process-tree observations; overlapping metrics are not additive",
  };
  await mkdir(root);
  git("init", "--quiet", "--template=");
  git("config", "core.autocrlf", "false");
  // json-identity-contract: bytes; owner: Benchmark fixture; reason: Hash the exact synthetic policy bytes written to disk, not semantic object equality.
  const policy =
    JSON.stringify(
      {
        schemaVersion: 4,
        ...(excluded || pruned
          ? {
              exclude: [
                ...(excluded ? ["excluded/*.json"] : []),
                ...(pruned ? ["generated/**"] : []),
              ],
            }
          : {}),
        defaults: {
          formatContract: "prettier-json",
          normalization: "NFC",
          allowSourceRewrites: true,
        },
        exceptions: [
          {
            paths: [".git/**"],
            excludeUntrackedSources: true,
            owner: "Git",
            reason: "Metadata",
          },
        ],
      },
      null,
      2,
    ) + "\n";
  await writeFile(join(root, ".json-quality.json"), policy);
  const fixtureHash = createHash("sha256").update(policy);
  for (let index = 0; index < files; index++) {
    const path = String(index).padStart(6, "0") + ".json",
      text = document(index, false);
    await writeFile(join(root, path), text);
    fixtureHash.update(path).update("\0").update(text);
  }
  if (records) {
    await mkdir(join(root, "non-json"));
    for (let index = 0; index < records; index++)
      await writeFile(
        join(root, "non-json", String(index) + ".txt"),
        "synthetic\n",
      );
  }
  async function omitted(folder, count) {
    if (!count) return;
    await mkdir(join(root, folder));
    for (let i = 0; i < count; i++) {
      const path = folder + "/" + i + ".json";
      await writeFile(join(root, path), "{");
      fixtureHash.update(path).update("\0{");
    }
  }
  await omitted("excluded", excluded);
  // The product enumerates the Git index. Stage known omissions and leave
  // the pruned population untracked so only its parent should be visited.
  git("add", ".");
  await omitted("generated", pruned);
  const variants = values.baseline
    ? [
        ["baseline", resolve(values.baseline)],
        ["candidate", project],
      ]
    : [["candidate", project]];
  workload.fixtureSha256 = fixtureHash.digest("hex");
  // A comparison can use the current probe. Select its contract from the
  // measured cohort, and pin the manifest from that same source directory.
  for (const [variant, source] of variants) {
    const identity = { variant, ...(await sourceIdentity(source)) };
    identities.push(identity);
    if (identity.eventSchemaVersion !== currentCohort.eventSchemaVersion) {
      assert.equal(
        variant,
        "baseline",
        "Candidate requires the current probe protocol",
      );
      continue;
    }
    const { platform, directory } = resolveNativeComponent(source);
    const manifest = await readPackageMetadata(
      join(directory, "component.json"),
      false,
    );
    assertComponentManifest(manifest, platform);
    identity.nativeIdentity = {
      coreSourceInputsSha256: manifest.sourceInputsSha256,
      nodeApiVersion: manifest.nodeApiVersion,
      components: {
        icu: manifest.components.icuVersion,
        unicode: manifest.components.unicodeVersion,
        sqlite: manifest.components.sqliteVersion,
      },
    };
  }
  const requests = new Set();
  for (let repetition = -1; repetition < repetitions; repetition++) {
    for (const [variant, source] of repetition % 2
      ? [...variants].reverse()
      : variants) {
      for (let index = 0; index < changed; index++)
        await writeFile(
          join(root, String(index).padStart(6, "0") + ".json"),
          document(index, true),
        );
      const requestId = randomUUID();
      const identity = identities.find((entry) => entry.variant === variant);
      const current =
        identity.eventSchemaVersion === currentCohort.eventSchemaVersion;
      safeToRemove = false;
      const before = performance.now(),
        child = spawnSync(
          process.env.PYTHON ?? "python",
          [
            join(project, "scripts/observe-process-tree.py"),
            "--timeout",
            "180",
            "--",
            process.execPath,
            // Each measured revision owns its SDK spelling. The probe bytes
            // are included in sourceIdentity for exactly this reason.
            join(source, "scripts/performance-probe.js"),
            source,
            root,
            values.workload,
            JSON.stringify(workload),
            // A historical probe can ignore the trailing request argument.
            requestId,
          ],
          {
            cwd: project,
            windowsHide: true,
            timeout: 195000,
            maxBuffer: 4194304,
            encoding: "utf8",
          },
        );
      const wallMs = performance.now() - before;
      safeToRemove = supervisorNeverStarted(child);
      const {
        tree,
        workloadOutput,
        supervisorOutput,
        failure: outerFailure,
      } = supervisorReceipt(child);
      const attempt = { ...tree, variant, repetition };
      observations.push(attempt);
      try {
        if (!tree) throw outerFailure;
        const { stdout, stderr } = workloadOutput;
        const observation = tree;

        // Retain a parsed observation even if transport or a later admission
        // check fails. Only an entirely admitted report reaches aggregation.
        let result, trial, parseError;
        try {
          assert.equal(typeof stdout, "string", "Missing workload stdout");
          result = JSON.parse(stdout);
          assert.ok(record(result), "Malformed workload observation");
          trial = {
            ...result,
            variant,
            repetition,
            wallMs,
            counts: undefined,
            tree: observation,
          };
          (repetition < 0 ? warmups : samples).push(trial);
        } catch (error) {
          parseError = error;
        }
        if (outerFailure) throw outerFailure;
        if (
          tree.status !== "passed" ||
          tree.cleanup !== "passed" ||
          tree.quiescence !== "passed"
        )
          throw new Error(
            [tree.error, stderr].find(
              (detail) => typeof detail === "string" && detail.trim(),
            ) ?? "Process observation failed",
          );
        if (parseError) throw parseError;
        assert.equal(typeof stderr, "string", "Missing workload stderr");
        assert.ok(
          !controllerFields.some((field) => Object.hasOwn(observation, field)),
          "Benchmark supervisor supplied controller metadata",
        );
        assert.ok(
          Array.isArray(result.children),
          "Missing benchmark child observations",
        );
        // Establish that the domain which finished covers this invocation
        // before retiring its fixture, independently of the SDK outcome.
        if (current) {
          assert.ok(
            !requests.has(result.requestId),
            "Reused performance trial",
          );
          assert.equal(
            result.requestId,
            requestId,
            "Benchmark request ID differs from the planned trial",
          );
        }
        validateOrchestrationDomain(trial, process.platform, {
          historical: !current,
          stderr,
        });
        // The current probe supplies an observed sequence as well as a
        // duration. Require the complete launch sequence before disposal.
        if (current) validateTimeline(trial, workload);
        safeToRemove = true;
        if (current)
          assert.ok(
            !controllerFields.some((field) => Object.hasOwn(result, field)),
            "Benchmark worker supplied controller metadata",
          );
        const counts = Object.fromEntries(
          ["git-root", "git-ignore", "git-census", "other"].map((role) => [
            role,
            result.children.filter((entry) => entry.role === role).length,
          ]),
        );
        trial.counts = counts;
        if (
          (excluded || pruned) &&
          (result.census?.inventoryMemberCount !== String(files + 1) ||
            result.census.excludedSourceCount !== String(excluded) ||
            result.census.prunedDirectoryCount !== String(pruned ? 1 : 0) ||
            (result.phases?.census?.["source-excluded"]?.count ?? 0) !==
              excluded ||
            (result.phases?.census?.["directory-excluded"]?.count ?? 0) !==
              (pruned ? 1 : 0))
        )
          throw new Error(
            "Benchmark exclusion accounting differs from fixture",
          );
        assert.ok(
          result.identity?.coreSourceInputsSha256,
          "Missing benchmark native identity.",
        );
        if (current) {
          assert.deepEqual(
            result.identity,
            identity.nativeIdentity,
            "Benchmark native identity differs from the verified component",
          );
          validateOrchestrationTrial(trial, workload, environment);
          if (
            !changed &&
            !records &&
            !excluded &&
            !pruned &&
            ["check", "format"].includes(values.workload)
          )
            validateNoOpSample(result, workload);
        } else {
          if (identity.nativeIdentity)
            assert.deepEqual(
              result.identity,
              identity.nativeIdentity,
              "Benchmark native identity changed during sampling.",
            );
          identity.nativeIdentity ??= result.identity;
        }
        const preview = values.workload === "format-preview";
        if (
          preview &&
          (result.terminal.selectedPathCount !== String(files + 1) ||
            result.terminal.changedPathCount !== String(changed) ||
            result.phases.rewrite["format-preview-change"]?.count !==
              files + 1 ||
            result.phases.rewrite.written)
        )
          throw new Error("Benchmark preview differs from fixture");
        if (
          values["assert-batching"] &&
          current &&
          (preview || (values.workload === "format" && changed === 0)) &&
          counts["git-ignore"] !== expectedIgnoreStarts(files)
        )
          throw new Error(
            `Ignore startup regression: ${counts["git-ignore"]} children for ${files + 1} eligible paths.`,
          );
        if (current) requests.add(requestId);
      } catch (error) {
        attempt.plannedRequestId = requestId;
        if (workloadOutput) attempt.workloadOutput = workloadOutput;
        attempt.supervisorOutput = supervisorOutput;
        throw error;
      }
    }
  }
  summaries = Object.fromEntries(
    variants.map(([variant]) => {
      const timings = samples
        .filter((sample) => sample.variant === variant)
        .map((sample) => sample.wallMs)
        .sort((a, b) => a - b);
      return [
        variant,
        {
          medianMs: timings[Math.floor(timings.length / 2)],
          p95Ms: timings[Math.ceil(timings.length * 0.95) - 1],
          minMs: timings[0],
          maxMs: timings.at(-1),
        },
      ];
    }),
  );
  for (const [variant, source] of variants)
    if (
      (await sourceIdentity(source)).sourceSha256 !==
      identities.find((entry) => entry.variant === variant).sourceSha256
    )
      throw new Error("Benchmark source changed during sampling.");
} catch (error) {
  failure = error instanceof Error ? error : new Error(String(error));
} finally {
  if (safeToRemove) {
    try {
      const verified = await realpath(scratch);
      assert.equal(
        verified,
        join(await realpath(scratchParent), basename(scratch)),
      );
      assert.ok(
        (await lstat(scratch)).isDirectory(),
        "Benchmark scratch directory changed",
      );
      await rm(scratch, { recursive: true, force: true });
    } catch (error) {
      safeToRemove = false;
      cleanupError =
        "Benchmark fixture cleanup failed: " +
        (error?.message ?? String(error));
      failure ??= new Error(cleanupError);
    }
  }
}

// Do not publish a passing summary while cleanup can still fail.
const report = {
  ...reportContext(),
  ...(failure
    ? {
        status: "failed",
        error: String(failure.stack ?? failure),
        ...(safeToRemove ? {} : { retainedScratch: scratch }),
        ...(cleanupError ? { cleanupError } : {}),
      }
    : {
        status: "passed",
        summaries,
        timingGate: "diagnostic-only; no calibrated platform budget accepted",
      }),
};
if (report.retainedScratch)
  process.stderr.write(
    "Benchmark fixture retained at " + report.retainedScratch + "\n",
  );
if (values.output)
  await writeFile(
    resolve(values.output),
    JSON.stringify(report, null, 2) + "\n",
  );
if (failure) throw failure;
process.stdout.write(
  JSON.stringify({
    workload,
    summaries,
    counts: identities.map(({ variant }) => ({
      variant,
      firstSample: samples.find((sample) => sample.variant === variant).counts,
    })),
  }) + "\n",
);
