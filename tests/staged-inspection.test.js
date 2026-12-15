// SPDX-License-Identifier: AGPL-3.0-only
/** Synthetic private stage. The downloaded file and both public host observations stay offline. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
    tags: async () => ({ latest: "0.9.0" }),
    latest: () => review.priorAvailability.githubLatest,
  };
  return { request, readers, records, read, context, release, review, bytes };
}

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
      tags: async () => ({ latest: "1.2.3" }),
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
  await assert.rejects(inspectStagedTarball(request, readers), /SHA256/u);
  writeFileSync(request.path, bytes);
  const journal = records
    .get("stage-17-1.jsonl")
    .toString()
    .replace('"completed"', '"outcome-unknown"');
  records.set("stage-17-1.jsonl", Buffer.from(journal));
  await assert.rejects(inspectStagedTarball(request, readers));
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
