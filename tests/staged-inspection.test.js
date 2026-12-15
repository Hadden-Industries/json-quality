// SPDX-License-Identifier: AGPL-3.0-only
/** Synthetic private stage. The downloaded file and both public host observations stay offline. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  observeRegistryChannel,
  readPublicTags,
} from "../scripts/qualify-registry.js";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { parse } from "yaml";
import { join } from "node:path";
import test from "node:test";
import { temporaryDirectory } from "./temporary-directory.js";
import { npmCli } from "../scripts/qualification-process.js";
import { writerWorld } from "./release-entry-fixture.mjs";
import { inspectStagedTarball } from "../scripts/verify-staged-tarball.js";
import {
  verifyPublicAcceptance,
  retainRegistryProof,
} from "../scripts/registry-proof.js";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("registry workflow identifies the original check and sends only successful lane reports", () => {
  const workflow = parse(
    readFileSync(
      new URL("../.github/workflows/release-registry.yml", import.meta.url),
      "utf8",
    ),
  );
  const steps = workflow.jobs.registry.steps;
  const qualify = steps.find((step) =>
    step.run?.startsWith("node scripts/qualify-registry.js "),
  );
  assert.equal(qualify.env.REGISTRY_CHECK_RUN_ID, "${{ job.check_run_id }}");
  assert.equal(qualify.env.REGISTRY_OS, "${{ matrix.os }}");
  const upload = steps.find((step) => step.id === "registryUpload");
  assert.equal(upload.if, "success()");
  assert.equal(upload.with.path, "${{ runner.temp }}/registry");
  assert.equal(upload.with["retention-days"], 30);
  assert.ok(steps.indexOf(upload) > steps.indexOf(qualify));
});
const raw = (value) => Buffer.from(JSON.stringify(value) + "\n");
const instant = (minute) =>
  new Date(Date.UTC(2026, 11, 15, 12, minute)).toISOString();

function packageMetadata(name, labels = { latest: "0.9.0" }) {
  return {
    name,
    "dist-tags": labels,
    versions: Object.fromEntries(
      Object.values(labels).map((version) => [version, { name, version }]),
    ),
  };
}

function staged(t, tag = "pilot") {
  const { directory, release, env } = writerWorld(t, "stage", { npmTag: tag });
  const source = temporaryDirectory(t, "stage-source-");
  const path = join(directory, "private.tgz");
  const linux = "native/prebuilt/linux-x64/json-quality-native";
  for (const entry of release.archive.files) {
    const body = entry.path.startsWith("native/")
      ? readFileSync(new URL("../" + entry.path, import.meta.url))
      : entry.path === "package.json"
        ? raw({ name: release.package, version: release.version })
        : Buffer.from("synthetic");
    const file = join(source, entry.path);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, body);
    entry.size = body.length;
    entry.sha256 = hash(body);
  }
  release.archive.files.sort((a, b) => (a.path < b.path ? -1 : 1));
  createRequire(npmCli())("tar").c(
    {
      cwd: source,
      file: path,
      gzip: true,
      prefix: "package",
      sync: true,
      onWriteEntry(entry) {
        if (entry.path === linux) entry.stat.mode |= 0o111;
      },
    },
    release.archive.files.map((entry) => entry.path),
  );
  const bytes = readFileSync(path);
  const integrity =
    "sha512-" + createHash("sha512").update(bytes).digest("base64");
  Object.assign(release.archive, {
    size: bytes.length,
    sha256: hash(bytes),
    integrity,
  });
  for (const entry of [
    ...release.distribution.subjects,
    ...release.distribution.native,
  ])
    entry.archiveSha256 = hash(bytes);
  const manifestSha256 = hash(raw(release));
  const review = JSON.parse(
    readFileSync(join(directory, "release-review.json")),
  );
  review.manifestSha256 = manifestSha256;
  const reviewSha256 = hash(raw(review));
  const stageId = "fixture-private-id";
  const stage = {
    run: "17",
    attempt: "1",
    controller: env.GITHUB_SHA,
    phase: "package",
    reviewSha256,
  };
  const subject = {
    package: release.package,
    version: release.version,
    source: release.source.commit,
    integrity,
  };
  const packageOrigins = {
    [release.package]: {
      ...stage,
      package: release.package,
      integrity,
      stageId,
    },
  };
  const intent = {
    ...subject,
    state: "intent",
    operation: "stage:" + release.package,
    manifestSha256,
    run: stage.run,
    attempt: stage.attempt,
    controller: stage.controller,
    guard: { reviewSha256, npmTag: tag },
    requestedAt: instant(1),
  };
  const completed = {
    state: "completed",
    intentSha256: hash(raw(intent)),
    result: { stageId, state: "staged-awaiting-owner" },
    observedAt: instant(2),
  };
  const journal = Buffer.concat([raw(intent), raw(completed)]);
  const context = {
    ...JSON.parse(readFileSync(join(directory, "context.json"))),
    stage,
    packageOrigins,
  };
  const outcome = {
    schemaVersion: 2,
    manifestSha256,
    origin: stage,
    origins: packageOrigins,
    subject,
    journalSha256: hash(journal),
    result: {
      ...completed.result,
      stages: [
        {
          ...completed.result,
          package: release.package,
          version: release.version,
          integrity,
        },
      ],
    },
  };
  const records = new Map([
    ["stage-17-1.jsonl", journal],
    ["stage-outcome.json", raw(outcome)],
    ["release-review.json", raw(review)],
    ["release-manifest.json", raw(release)],
    ["context.json", raw(context)],
  ]);
  records.set(
    "qualification-provider.json",
    readFileSync(join(directory, "qualification-provider.json")),
  );
  const read = (name) => {
    assert.ok(records.has(name), "Missing " + name);
    return records.get(name);
  };
  const request = {
    manifestSha256,
    reviewSha256,
    run: "17",
    attempt: "1",
    stageId,
    tag,
    path,
  };
  const readers = {
    read,
    now: () => Date.parse(instant(3)),
    fetcher: async () => new Response(raw(packageMetadata(release.package))),
    latest: () => review.priorAvailability.githubLatest,
  };
  return { request, readers, records, read, context, release, review, bytes };
}

test("private inspection checks the exact published version even after pilot moves or disappears", async (t) => {
  const { request, readers, release } = staged(t);
  for (const labels of [
    { latest: "0.9.0" },
    { latest: "0.9.0", pilot: "0.8.0" },
  ]) {
    const metadata = packageMetadata(release.package, labels);
    metadata.versions[release.version] = {
      name: release.package,
      version: release.version,
    };
    let reads = 0;
    const observation = {};
    await assert.rejects(
      inspectStagedTarball(request, {
        ...readers,
        observation,
        fetcher: async (url) => {
          assert.equal(
            url.href,
            "https://registry.npmjs.org/" + encodeURIComponent(release.package),
          );
          reads++;
          return new Response(raw(metadata));
        },
      }),
      /already public/u,
    );
    assert.equal(reads, 1);
    assert.equal(observation.category, "version-public");
    assert.equal(observation.expected.present, false);
    assert.equal(observation.observed.present, true);
    assert.equal(observation.observed.version, release.version);
  }
});

test("unavailable or contradictory public version inventories cannot prove a private stage", async (t) => {
  const { request, readers, release } = staged(t);
  for (const versions of [
    undefined,
    null,
    [],
    {},
    { "0.9.0": null },
    { "0.9.0": { name: release.package, version: "0.9.1" } },
    { "0.8.0": { name: release.package, version: "0.8.0" } },
  ]) {
    const observation = {};
    const metadata = { ...packageMetadata(release.package), versions };
    await assert.rejects(
      inspectStagedTarball(request, {
        ...readers,
        observation,
        fetcher: async () => new Response(raw(metadata)),
      }),
    );
    assert.equal(observation.category, "npm-inventory");
  }
});

test("refusals retain bounded compared identities without private paths or provider responses", async (t) => {
  const { request, readers, release, review } = staged(t);
  const refusal = async (change, overrides, category) => {
    const observation = {};
    await assert.rejects(
      inspectStagedTarball(
        { ...request, ...change },
        { ...readers, ...overrides, observation },
      ),
    );
    assert.equal(observation.status, "refused");
    assert.equal(observation.category, category);
    assert.ok(raw(observation).length < 4096);
    assert.doesNotMatch(
      raw(observation).toString(),
      /private\.tgz|private-response|fixture-private-id|private-other-id/u,
    );
    return observation;
  };
  const stage = await refusal(
    { stageId: "private-other-id" },
    {},
    "stage-selection",
  );
  assert.equal(
    stage.expected.stageIdSha256,
    hash(Buffer.from(request.stageId)),
  );
  assert.equal(
    stage.observed.stageIdSha256,
    hash(Buffer.from("private-other-id")),
  );
  const metadata = {
    ...packageMetadata(release.package, { latest: "1.2.3" }),
    extra: "private-response",
  };
  const npm = await refusal(
    {},
    { fetcher: async () => new Response(raw(metadata)) },
    "npm-default",
  );
  assert.equal(npm.expected.latest, "0.9.0");
  assert.equal(npm.observed.latest, "1.2.3");
  const github = await refusal(
    {},
    {
      latest: () => ({
        id: 9,
        tag_name: "v1.2.3",
        prerelease: false,
        body: "private-response",
      }),
    },
    "github-default",
  );
  assert.deepEqual(github.expected, review.priorAvailability.githubLatest);
  assert.deepEqual(github.observed, {
    id: 9,
    tag_name: "v1.2.3",
    prerelease: false,
  });
  const unavailable = await refusal(
    {},
    {
      latest: () => {
        throw new Error("private-response");
      },
    },
    "github-lookup",
  );
  assert.equal(unavailable.observed, null);
});

function ownerCommand(t) {
  const { request, records } = staged(t);
  const directory = temporaryDirectory(t, "private-inspection-");
  for (const [name, data] of records)
    writeFileSync(join(directory, name), data);
  // Deliberately omit the downloaded file. Even an unexpected admission
  // cannot proceed from the fixture to the live registry.
  const output = join(directory, "refusal.json");
  const parameters = (destination) => [
    directory,
    request.manifestSha256,
    request.reviewSha256,
    request.run,
    request.attempt,
    "wrong-private-id",
    request.tag,
    join(directory, "private.tgz"),
    destination,
  ];
  const logs = join(directory, "private logs");
  mkdirSync(logs);
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !/^(?:npm_|JSON_QUALITY_PRODUCER_|NODE_OPTIONS|GH_TOKEN|GITHUB_TOKEN)/iu.test(
          key,
        ),
    ),
  );
  const user = join(directory, "user.npmrc"),
    global = join(directory, "global.npmrc");
  for (const file of [user, global]) writeFileSync(file, "");
  Object.assign(env, {
    npm_config_logs_dir: logs,
    npm_config_cache: join(directory, "cache"),
    npm_config_userconfig: user,
    npm_config_globalconfig: global,
    npm_config_timing: "true",
    npm_config_update_notifier: "false",
    npm_config_offline: "true",
  });
  const launch = (args, destination, toolchain = {}) =>
    spawnSync(process.execPath, [...args, ...parameters(destination)], {
      env: { ...env, ...toolchain },
      encoding: "utf8",
      windowsHide: true,
      timeout: 15000,
    });
  return { request, output, logs, launch };
}

test("the documented owner command keeps stage identifiers and paths out of output and npm logs", (t) => {
  const { scripts } = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url)),
  );
  assert.ok(
    !Object.values(scripts).some((command) =>
      command.includes("verify-staged-tarball.js"),
    ),
    "An npm script would log private inspection arguments",
  );
  const { request, output, logs, launch } = ownerCommand(t);
  const docs = readFileSync(
    new URL("../docs/release-operations.md", import.meta.url),
    "utf8",
  );
  assert.ok(
    docs.includes(
      'node scripts/verify-staged-tarball.js --npm-cli "NPM_CLI" "STAGE_DIRECTORY" "MANIFEST_SHA" "REVIEW_SHA" "RUN" "ATTEMPT" "STAGE_ID" "TAG" "TARBALL" "RECEIPT"',
    ),
  );
  const result = launch(
    ["scripts/verify-staged-tarball.js", "--npm-cli", npmCli()],
    output,
  );
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  const bytes = readFileSync(output);
  const receipt = JSON.parse(bytes);
  assert.equal(receipt.status, "refused");
  assert.equal(receipt.category, "stage-selection");
  assert.equal(result.stdout.length, 0, "The command echoed private arguments");
  assert.deepEqual(readdirSync(logs), []);
  assert.equal(
    receipt.expected.stageIdSha256,
    hash(Buffer.from(request.stageId)),
  );
  assert.equal(
    receipt.observed.stageIdSha256,
    hash(Buffer.from("wrong-private-id")),
  );
  assert.doesNotMatch(
    result.stdout + result.stderr + bytes.toString(),
    /private-inspection-|private\.tgz|wrong-private-id|fixture-private-id/u,
  );
  // Direct Node callers can also select the toolchain through the child environment.
  const previousOutput = output + ".previous";
  const previous = launch(
    ["scripts/verify-staged-tarball.js"],
    previousOutput,
    { npm_execpath: npmCli() },
  );
  assert.ifError(previous.error);
  assert.equal(previous.status, 1);
  assert.deepEqual(readFileSync(previousOutput), bytes);
});

test("receipt creation failure preserves an existing result and never prints the destination or a stack", (t) => {
  const { output, launch } = ownerCommand(t);
  const prior = Buffer.from("previous private receipt");
  writeFileSync(output, prior);
  for (const destination of [
    output,
    join(output, "..", "missing-private-directory", "receipt.json"),
  ]) {
    const result = launch(
      ["scripts/verify-staged-tarball.js", "--npm-cli", npmCli()],
      destination,
    );
    assert.ifError(result.error);
    assert.doesNotMatch(result.stderr, /private-inspection-|EEXIST|ENOENT/u);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.equal(
      result.stderr.trim(),
      "Could not save the inspection receipt. Stop approval and choose a new private receipt path.",
    );
    assert.deepEqual(readFileSync(output), prior);
  }
});

test("owner inspects the exact downloaded stage against its acknowledgement before approval", async (t) => {
  const { request, readers, records, bytes } = staged(t);
  const receipt = await inspectStagedTarball(request, readers);
  assert.equal(receipt.status, "verified");
  assert.equal(receipt.stageId, request.stageId);
  assert.equal(receipt.observed.size, bytes.length);
  assert.equal(receipt.observed.sha256, hash(bytes));
  assert.equal(receipt.inspectedAt, instant(3));
  assert.deepEqual(receipt.expected, receipt.observed);
  for (const change of [
    { stageId: "other" },
    { tag: "latest" },
    { attempt: "2" },
  ])
    await assert.rejects(
      inspectStagedTarball({ ...request, ...change }, readers),
    );
  await assert.rejects(
    inspectStagedTarball(request, {
      ...readers,
      now: () => Date.parse(instant(1)),
    }),
    /acknowledgement/u,
  );
  await assert.rejects(
    inspectStagedTarball(request, {
      ...readers,
      fetcher: async () =>
        new Response(
          raw(packageMetadata(receipt.package, { latest: "1.2.3" })),
        ),
    }),
    /npm default/u,
  );
  await assert.rejects(
    inspectStagedTarball(request, { ...readers, latest: () => null }),
    /GitHub default/u,
  );
  const changed = Buffer.from(bytes);
  changed[24] ^= 1;
  writeFileSync(request.path, changed);
  const mismatch = {};
  await assert.rejects(
    inspectStagedTarball(request, { ...readers, observation: mismatch }),
    /SHA256/u,
  );
  assert.equal(mismatch.category, "archive");
  assert.equal(mismatch.expected.sha256, hash(bytes));
  assert.equal(mismatch.observed.sha256, hash(changed));
  writeFileSync(request.path, bytes);
  const journal = records
    .get("stage-17-1.jsonl")
    .toString()
    .replace('"completed"', '"outcome-unknown"');
  records.set("stage-17-1.jsonl", Buffer.from(journal));
  const lost = {};
  await assert.rejects(
    inspectStagedTarball(request, { ...readers, observation: lost }),
  );
  assert.equal(lost.category, "stage-acknowledgement");
  assert.equal(lost.observed.journalSha256, hash(Buffer.from(journal)));
  assert.notEqual(lost.observed.journalSha256, lost.expected.journalSha256);
});

for (const tag of ["pilot", "latest"])
  test(
    tag + " acceptance binds both reference observations and every job start",
    async (t) => {
      const { request, readers, records, read, release, context, review } =
        staged(t, tag);
      const stagedInspection = await inspectStagedTarball(request, readers);
      const acceptance = {
        manifestSha256: request.manifestSha256,
        reviewSha256: request.reviewSha256,
        registryRun: "23",
        registryAttempt: "1",
        acceptedAt: instant(7),
        stagedInspection,
      };
      context.registry = {
        run: "23",
        attempt: "1",
        controller: context.stage.controller,
      };
      const jobs = [];
      const registry = {
        run: { id: 23, run_attempt: 1, head_sha: context.stage.controller },
        jobs: { jobs },
      };
      const repository = "Hadden-Industries/json-quality";
      const names = [];
      for (const [index, os] of release.matrix.os.entries()) {
        const node = release.policy.reference;
        for (const version of release.matrix.node)
          jobs.push({
            name: `registry (${os}, ${version})`,
            runner_id: 940 + index,
            run_id: 23,
            run_attempt: 1,
            id: 50 + index,
            head_sha: context.stage.controller,
            status: "completed",
            conclusion: "success",
            started_at: instant(4),
            completed_at: instant(6),
            check_run_url: `https://api.github.com/repos/${repository}/check-runs/${70 + index}`,
          });
        const role = `registry-${os}-${node}`;
        const name = role + "-1";
        const digest = "sha256:" + "b".repeat(64);
        const workflow = ".github/workflows/release-registry.yml";
        context.artifacts.push({
          id: 80 + index,
          run: 23,
          attempt: 1,
          name,
          digest,
          binding: {
            schemaVersion: 1,
            repositoryId: 11,
            headRepositoryId: 11,
            checkSuiteId: 91,
            size: 1024,
            name,
            role,
            checkRunId: 70 + index,
            jobId: 50 + index,
            jobName: `registry (${os}, ${node})`,
            repository,
            headSha: context.stage.controller,
            runId: 23,
            attempt: 1,
            artifactId: 80 + index,
            artifactDigest: digest,
            workflow,
            runWorkflow: workflow,
          },
        });
        const observation = {
          schemaVersion: 1,
          package: release.package,
          version: release.version,
          tag,
          selected: release.version,
          latest: tag === "latest" ? release.version : "0.9.0",
          stage: context.packageOrigins[release.package],
          os,
          node,
          run: 23,
          attempt: 1,
          checkRunId: 70 + index,
          observedAt: instant(5),
        };
        const key = `public-${os}-${node}/registry-channel.json`;
        const options = {
          env: {
            GITHUB_RUN_ID: "23",
            GITHUB_RUN_ATTEMPT: "1",
            REGISTRY_CHECK_RUN_ID: String(70 + index),
          },
          now: () => Date.parse(instant(5)),
          tags: async (name) =>
            readPublicTags(name, undefined, async (url) => {
              assert.equal(url.origin, "https://registry.npmjs.org");
              return new Response(
                raw({
                  name,
                  "dist-tags": {
                    latest: observation.latest,
                    [tag]: release.version,
                  },
                }),
              );
            }),
        };
        assert.deepEqual(
          await observeRegistryChannel(
            release,
            context,
            review,
            { os, node },
            undefined,
            options,
          ),
          observation,
        );
        await assert.rejects(
          observeRegistryChannel(
            release,
            context,
            review,
            { os, node },
            undefined,
            {
              ...options,
              tags: async () => ({ latest: "9.9.9", pilot: release.version }),
            },
          ),
          /npm/u,
        );
        names.push(key);
        records.set(key, raw(observation));
      }
      const verify = () =>
        verifyPublicAcceptance(release, context, acceptance, read, registry);
      verify();
      const later = structuredClone(registry);
      later.run.run_attempt = 2;
      const repeated = structuredClone(context);
      repeated.registry.attempt = "2";
      const verifyLater = () =>
        verifyPublicAcceptance(
          release,
          repeated,
          { ...acceptance, registryAttempt: "2" },
          read,
          later,
        );
      for (const job of later.jobs.jobs) {
        job.run_attempt = 2;
        job.id += 1000;
        job.check_run_url += "1";
      }
      assert.throws(verifyLater, /earlier registry/u);
      const { projectRegistryAttempt } =
        await import("../scripts/registry-proof.js");
      const prior = jobs.filter((job) =>
        job.name.endsWith(", " + release.policy.reference + ")"),
      );
      const project = (records) =>
        projectRegistryAttempt(
          later.run,
          1,
          { jobs: records, total_count: records.length },
          repeated.artifacts,
        );
      repeated.registryHistory = [project(prior)];
      verifyLater();
      const displayed = later.jobs.jobs.find(
        (job) => job.name === prior[0].name,
      );
      displayed.runner_id++;
      assert.throws(verifyLater, /original registry execution/u);
      displayed.runner_id--;
      displayed.completed_at = instant(7);
      assert.throws(verifyLater, /original registry execution/u);
      displayed.completed_at = instant(6);
      // The first attempt's admission remains relevant even after every job reruns.
      const early = {
        ...prior[0],
        id: 501,
        name: "admit",
        started_at: instant(2),
        conclusion: "failure",
      };
      repeated.registryHistory = [project([early, ...prior])];
      assert.throws(verifyLater, /precede/u);
      const rebased = structuredClone(context);
      rebased.registry.attempt = "2";
      for (const item of rebased.artifacts.filter(
        (artifact) => artifact.run === 23,
      )) {
        item.attempt = item.binding.attempt = 2;
        item.name = item.binding.name = item.binding.role + "-2";
        item.binding.jobId += 1000;
        item.binding.checkRunId = item.binding.checkRunId * 10 + 1;
      }
      const readAgain = (name) => {
        if (!names.includes(name)) return read(name);
        const channel = JSON.parse(read(name));
        return raw({
          ...channel,
          attempt: 2,
          checkRunId: channel.checkRunId * 10 + 1,
        });
      };
      const fullRerun = (first) => {
        rebased.registryHistory = [
          projectRegistryAttempt(
            later.run,
            1,
            { jobs: [first], total_count: 1 },
            rebased.artifacts,
          ),
        ];
        return verifyPublicAcceptance(
          release,
          rebased,
          { ...acceptance, registryAttempt: "2" },
          readAgain,
          later,
        );
      };
      fullRerun({ ...early, started_at: instant(4) });
      fullRerun({ ...early, conclusion: "cancelled", runner_id: 0, steps: [] });
      assert.throws(() => fullRerun(early), /precede/u);
      assert.throws(
        () => fullRerun({ ...early, started_at: null }),
        /started_at/u,
      );
      for (const name of ["admit", "security", "qualified"]) {
        jobs.push({ name, conclusion: "success", started_at: instant(2) });
        assert.throws(verify, /precede/u);
        jobs.at(-1).started_at = instant(4);
        verify();
        jobs.pop();
      }
      stagedInspection.inspectedAt = instant(3).slice(0, -1);
      assert.throws(verify, /inspectedAt/u);
      stagedInspection.inspectedAt = instant(3);
      const [first, second] = context.artifacts.filter(
        (item) => item.run === 23,
      );
      const retained = structuredClone(second);
      for (const change of [
        () => {
          second.id = second.binding.artifactId = first.id;
        },
        () => {
          second.binding.headRepositoryId++;
        },
        () => {
          second.binding.size = 0;
        },
        () => {
          second.attempt = second.binding.attempt = 0;
        },
      ]) {
        change();
        assert.throws(verify);
        Object.assign(second, structuredClone(retained));
      }
      for (const key of names) {
        const saved = records.get(key);
        records.delete(key);
        assert.throws(verify, /Missing public/u);
        for (const patch of [
          { latest: "9.9.9" },
          { selected: "0.1.1" },
          { checkRunId: 777 },
          { observedAt: instant(8) },
          { observedAt: instant(5).slice(0, -1) },
          { stage: { stageId: "other" } },
        ]) {
          records.set(key, raw({ ...JSON.parse(saved), ...patch }));
          assert.throws(verify);
        }
        records.set(key, saved);
      }
      jobs[0].started_at = instant(2);
      assert.throws(verify, /precede/u);
      jobs[0].started_at = instant(4);
      stagedInspection.inspectedAt = instant(5);
      assert.throws(verify, /precede/u);
      stagedInspection.inspectedAt = instant(3);
      stagedInspection.observed.size++;
      assert.throws(verify, /inspection/u);
    },
  );

test("registry transfer requires an exact complete public report set and never accepts a tarball", (t) => {
  const source = temporaryDirectory(t, "public-lane-");
  const destination = join(temporaryDirectory(t, "collected-"), "lane");
  const release = {
    schemaVersion: 7,
    policy: { reference: "26.13.1" },
    platformArchives: [],
  };
  const lane = { node: "26.13.1", os: "windows-2025" };
  const retain = () => retainRegistryProof(source, destination, release, lane);
  const expected = [
    "publication.json",
    "registry-metadata.json",
    "registry-channel.json",
  ];
  for (const layout of ["root", "isolated"]) {
    for (const member of [
      "result",
      "recipient-package",
      "lock",
      "dependencies",
      "audit",
      "native.cdx",
      "inventory",
      "locations",
      "signatures",
    ])
      expected.push(layout + "-" + member + ".json");
    expected.push(layout + ".cdx.json");
  }
  for (const name of expected.slice(1)) writeFileSync(join(source, name), name);
  assert.throws(retain, /Missing/u);
  writeFileSync(join(source, expected[0]), expected[0]);
  retain();
  assert.deepEqual(readdirSync(destination).sort(), expected.sort());
  writeFileSync(join(source, "package.tgz"), "transient");
  assert.throws(retain, /unexpected/u);
});
