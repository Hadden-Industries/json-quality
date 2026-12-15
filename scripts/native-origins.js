// SPDX-License-Identifier: AGPL-3.0-only
/** Resolve a designated manual native run, then check, freeze or explicitly adopt both trees. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  nativePlatforms,
  nativeArtifactNames,
} from "../src/native-packages.js";
import { acknowledgedArtifactReader } from "./artifact-upload-binding.js";
import {
  originalExecution,
  originalAttemptReader,
} from "./github-job-execution.js";
import { createRepositoryReader } from "./github-evidence.js";
import { downloadEvidence } from "./download-evidence.js";
import { nativeStepNames } from "./native-workflow-contract.js";
import { repository, packageName } from "./release-identity.js";
import { readJson, regularBytes, save, sha256 } from "./release-records.js";
import {
  nativeSourceDigest,
  nativeSourceInputs,
  nativeUploadNames,
  reconcileNativeDistribution,
  verifyNativeOriginPair,
} from "./release-distribution.js";
import { budgets, native } from "./qualification-process.js";
import {
  ubuntuRunner,
  windowsRunner,
  verifyMatrixRunner,
} from "./runner-policy.js";

const wrapper = ".github/workflows/native.yml";
const producer = ".github/workflows/native-producer.yml";
const platforms = Object.keys(nativePlatforms);

function verifyRun(run, selection) {
  assert.equal(run.id, selection.runId);
  assert.equal(run.run_attempt, selection.selectedAttempt);
  assert.equal(
    run.event,
    "workflow_dispatch",
    "Expected manual native production",
  );
  assert.equal(run.path, wrapper);
  assert.equal(run.repository.full_name, repository);
  assert.equal(run.head_repository.full_name, repository);
  assert.equal(run.head_repository.id, run.repository.id);
  assert.equal(run.head_sha, selection.controller);
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, "success");
}

/** Verify the unfiltered directory with staging before interpreting any producer-supplied paths. */
function inspectPayload(
  directory,
  platform,
  inputs,
  dependencies,
  metadata,
  stage,
) {
  const build = readJson(join(directory, "build-evidence.json"));
  assert.equal(build.platform, platform);
  const spec = nativePlatforms[platform];
  // The producer's own file list cannot establish the current package shape.
  for (const name of nativeArtifactNames(spec))
    assert.ok(
      Object.hasOwn(build.artifactFiles, name),
      `Missing original native member: ${name} (${platform}, source ${/^[a-f0-9]{64}$/u.test(build.sourceInputsSha256) ? build.sourceInputsSha256 : "unavailable"})`,
    );
  const files = JSON.parse(stage(["--artifacts", directory, "--verify-only"]));
  const inventory = {
    files: Object.entries(files).map(([path, sha256]) => ({
      path,
      sha256,
      size: statSync(join(directory, path)).size,
    })),
    contents: new Map(
      ["component.json", "build-evidence.json", "notice-inventory.json"].map(
        (path) => [path, regularBytes(join(directory, path))],
      ),
    ),
  };
  const origin = {
    ...metadata,
    sourceInputsSha256: build.sourceInputsSha256,
    files,
  };
  reconcileNativeDistribution(
    {
      platform,
      package: packageName,
      directory: spec.directory,
      archive: { sha256: metadata.binding.artifactDigest.slice(7) },
    },
    inventory,
    inputs,
    dependencies,
    { origin, files },
  );
  return origin;
}

/** Never download native ZIPs during early admission. Original uploads remain mandatory at freeze.
 * An explicit selection is for the adoption command only. Its SHA is the reviewed build commit.
 */
export async function acquireNativeProduction({
  origins,
  selection,
  read,
  mode,
  now = () => Math.floor(performance.timeOrigin + performance.now()),
}) {
  // Provider expiry uses epoch milliseconds. Anchor elapsed time to the same
  // monotonic clock for setup, both platforms, extraction and final adoption.
  const deadline = now() + budgets.collection;
  const remaining = (livePair) => {
    const observed = now();
    const ms = Math.floor(deadline - observed);
    assert.ok(ms > 0, "Native collection deadline exceeded");
    // Either provider upload may expire after its own successful metadata
    // read. Check the complete pair only at live admission boundaries.
    if (livePair) {
      for (const platform of platforms) {
        const origin = livePair[platform];
        if (!(Date.parse(origin.expiresAt) > observed))
          throw Object.assign(
            new Error(
              `${platform} native artifact ${origin.binding.artifactId} expired at ${origin.expiresAt} (source ${origin.sourceInputsSha256})`,
            ),
            { code: "EVIDENCE_ARTIFACT_EXPIRED" },
          );
      }
    }
    return ms;
  };
  const stage = (args, livePair) => {
    const result = native(
      process.platform === "win32" ? "python" : "python3",
      [
        "-B",
        fileURLToPath(new URL("../native/stage.py", import.meta.url)),
        ...args,
      ],
      {
        phase: "native-production-intake",
        timeout: Math.min(budgets.check, remaining(livePair)),
      },
    );
    remaining();
    return result;
  };
  assert.ok(["check", "freeze", "adopt"].includes(mode));
  const inputs = nativeSourceInputs(process.cwd());
  remaining();
  const dependencies = readJson("native/dependencies.json");
  const sourceInputsSha256 = nativeSourceDigest(inputs);
  remaining();
  if (mode !== "adopt") {
    assert.ok(
      !existsSync("native/production-origins.incomplete.json"),
      "Incomplete native adoption",
    );
    origins ??= readJson("native/production-origins.json");
    assert.equal(
      origins.schemaVersion,
      2,
      "Fresh designated native production required",
    );
    assert.equal(origins.repository, repository);
    verifyNativeOriginPair(origins.platforms);
    const { binding, selectedAttempt, scope } = origins.platforms[platforms[0]];
    selection = {
      runId: binding.runId,
      selectedAttempt,
      controller: binding.headSha,
      scope,
    };
    for (const platform of platforms) {
      const expected = origins.platforms[platform];
      assert.equal(
        expected.sourceInputsSha256,
        sourceInputsSha256,
        platform +
          " Native producer input manifest differs: " +
          sourceInputsSha256,
      );
      if (mode === "check") {
        const directory = nativePlatforms[platform].directory;
        const staged = JSON.parse(
          stage([
            "--artifacts",
            join(process.cwd(), directory),
            "--verify-only",
          ]),
        );
        assert.deepEqual(
          staged,
          expected.files,
          platform + " staged native inventory changed",
        );
      }
    }
  }
  const { runId, selectedAttempt, controller, scope } = selection;
  for (const value of [runId, selectedAttempt])
    assert.ok(Number.isSafeInteger(value) && value > 0);
  assert.match(controller, /^[a-f0-9]{40}$/u);
  assert.ok(["full", "build-only"].includes(scope));
  const request =
    read ??
    createRepositoryReader({
      repository,
      token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
      budgetMs: budgets.collection,
      deadline,
      now,
    });
  read = originalAttemptReader(async (path, options) => {
    remaining();
    const result = await request(path, options);
    remaining();
    return result;
  });
  const attemptPath = `/actions/runs/${runId}/attempts/${selectedAttempt}`;
  const run = await read(attemptPath);
  verifyRun(run, selection);
  // Only accept the reviewed build logic, including the dispatch and retention guards.
  for (const path of [wrapper, producer, "native/build.py"]) {
    const source = await read(`/contents/${path}?ref=${controller}`);
    assert.equal(source.type, "file");
    assert.equal(source.encoding, "base64");
    assert.equal(source.path, path);
    assert.equal(
      sha256(Buffer.from(source.content, "base64")),
      sha256(regularBytes(path)),
      "Native producer source changed: " + path,
    );
  }
  const roster = await read(attemptPath + "/jobs?per_page=100");
  assert.equal(roster.head, controller);
  const sanitizer = roster.byName.get(
    "native / Native / address and undefined behavior sanitizers",
  );
  assert.equal(sanitizer?.status, "completed");
  assert.equal(
    sanitizer.conclusion,
    scope === "full" ? "success" : "skipped",
    "Native sanitizer scope differs",
  );
  const acknowledge = acknowledgedArtifactReader(read, run, { now });
  const result = { schemaVersion: 2, repository, platforms: {} };
  const scratch =
    mode === "check" ? null : mkdtempSync(join(tmpdir(), "native-production-"));
  const sources = {};
  try {
    for (const platform of platforms) {
      const job = roster.byName.get("native / Native / " + platform);
      assert.equal(job?.status, "completed");
      assert.equal(job.conclusion, "success");
      verifyMatrixRunner(
        job,
        platform === "linux-x64" ? ubuntuRunner() : windowsRunner(),
        true,
      );
      const execution = await originalExecution(job, run, read);
      remaining();
      for (const [name, active] of [
        [nativeStepNames.full, scope === "full"],
        [nativeStepNames.buildOnly, scope === "build-only"],
        [nativeStepNames.symbols, platform === "linux-x64"],
        [nativeStepNames.notice, true],
      ]) {
        const steps = execution.job.steps.filter((step) => step.name === name);
        assert.equal(
          steps.length,
          1,
          "Missing or duplicate native verification step",
        );
        assert.equal(
          steps[0].conclusion,
          active ? "success" : "skipped",
          "Native verification scope differs",
        );
      }
      const artifact = await acknowledge({
        execution,
        workflow: producer,
        role: "native-" + platform + "-" + scope,
        name: nativeUploadNames(
          platform,
          controller,
          scope,
          execution.runAttempt,
        ),
      });
      remaining();
      const metadata = {
        schemaVersion: 2,
        binding: artifact.binding,
        selectedAttempt,
        scope,
        createdAt: artifact.created_at,
        expiresAt: artifact.expires_at,
      };
      const expected = origins?.platforms[platform];
      if (mode !== "adopt") {
        const { files, sourceInputsSha256, ...recorded } = expected;
        assert.deepEqual(
          metadata,
          recorded,
          platform + " native provider observation changed",
        );
        assert.ok(files && sourceInputsSha256);
      }
      if (mode === "check") {
        result.platforms[platform] = expected;
        continue;
      }
      const destination = (sources[platform] = join(scratch, platform));
      remaining();
      await downloadEvidence({
        id: artifact.id,
        destination,
        read,
        runId,
        repositoryId: run.repository.id,
        headSha: controller,
        expectedArtifact: artifact,
        deadline,
        now,
        requireExecutable:
          platform === "linux-x64"
            ? nativePlatforms[platform].executable
            : undefined,
      });
      remaining();
      const origin = inspectPayload(
        destination,
        platform,
        inputs,
        dependencies,
        metadata,
        stage,
      );
      remaining();
      if (mode === "freeze")
        assert.deepEqual(
          origin,
          expected,
          platform + " native original changed",
        );
      result.platforms[platform] = origin;
    }
    verifyNativeOriginPair(result.platforms);
    remaining(result.platforms);
    if (mode === "adopt") {
      const adoption = join(scratch, "adoption.json");
      save(adoption, { sources, origins: result });
      stage(["--pair", adoption, "--replace"], result.platforms);
    }
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
  remaining(result.platforms);
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, run, attempt, controller, scope, replace] =
    process.argv.slice(2);
  assert.ok(
    (mode === "check" && process.argv.length === 3) ||
      (mode === "adopt" &&
        process.argv.length === 8 &&
        replace === "--replace"),
    "Expected check or adopt RUN ATTEMPT CONTROLLER full|build-only --replace",
  );
  const result = await acquireNativeProduction({
    mode,
    selection:
      mode === "adopt"
        ? {
            runId: Number(run),
            selectedAttempt: Number(attempt),
            controller,
            scope,
          }
        : undefined,
  });
  for (const [platform, origin] of Object.entries(result.platforms)) {
    const { binding, scope, sourceInputsSha256, createdAt, expiresAt } = origin;
    console.log(
      JSON.stringify({
        platform,
        run: binding.runId,
        attempt: binding.attempt,
        scope,
        artifact: binding.artifactId,
        sourceInputsSha256,
        requestedDays: 90,
        observedDays:
          (Date.parse(expiresAt) - Date.parse(createdAt)) / 86400000,
        createdAt,
        expiresAt,
      }),
    );
  }
}
