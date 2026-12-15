// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { writerWorld } from "./release-entry-fixture.mjs";
import { temporaryDirectory } from "./temporary-directory.js";
import {
  promoteManifest,
  mergeQualificationContext,
  reuseQualification,
} from "../scripts/release-reuse.js";
import {
  releaseCommit,
  verifyBuildEvidence,
} from "../scripts/release-promotion-evidence.js";
import {
  jsonBytes,
  sha256,
  verifyManifest,
  verifyRun,
} from "../scripts/release-contract.js";
import {
  auditFrozenLock,
  qualifyReleaseAssurance,
} from "../scripts/release-assurance.js";
import {
  consumerProofFixture,
  frozenPolicyFixtureFiles,
  qualifiedCiFixture,
  standaloneReceipt,
} from "./ci-proof-fixture.js";
import { compactLaneBytes, createReceipt } from "../scripts/ci-proof.js";
import { ciProofBytes } from "../scripts/ci-command.js";
import { artifactLimits } from "../scripts/artifact-policy.js";
import { installedGitFixture } from "./installed-git-fixture.js";
import { mkdirSync } from "node:fs";
import { sha512 } from "../scripts/release-contract.js";

import { createQualificationReader } from "../scripts/github-evidence.js";

test("complete reuse admits all original attempts and layouts without invoking a producer", async (t) => {
  const matrix = qualifiedCiFixture().matrix;
  for (let patch = 1; matrix.node.length < 9; patch++) {
    const version = "24.8." + patch;
    if (!matrix.node.includes(version)) matrix.node.push(version);
  }
  const f = qualifiedCiFixture(8, false, matrix);
  assert.equal(f.records.length, 18);
  const world = writerWorld(t, "stage", { schema3: true });
  const release = structuredClone(world.release);
  release.source.commit = f.ctx.sha;
  release.source.tree = f.ctx.snapshot.tree;
  release.version = f.records[0].consumers.root.packageVersion;
  release.matrix = f.matrix;
  release.policy = JSON.parse(
    readFileSync(new URL("../assets/node-support.json", import.meta.url)),
  );
  release.toolchain = {
    node: release.policy.reference,
    npm: release.policy.producerNpm.version,
  };
  const lock = Buffer.from('{"lockfileVersion":3,"packages":{}}\n');
  release.source.lockSha256 = sha256(lock);
  for (const member of frozenPolicyFixtureFiles()) {
    const prior = release.archive.files.find(
      ({ path }) => path === member.path,
    );
    if (prior) Object.assign(prior, member);
    else release.archive.files.push(member);
  }
  const payloads = new Map();
  for (const subject of [
    { package: release.package, archive: release.archive },
    ...release.platformArchives,
  ]) {
    subject.version = release.version;
    const bytes = Buffer.from(subject.package);
    payloads.set(subject.archive.filename, bytes);
    Object.assign(subject.archive, {
      size: bytes.length,
      sha256: sha256(bytes),
      integrity: sha512(bytes),
    });
  }
  release.distribution.packing.source = release.source.commit;
  for (const subject of release.distribution.subjects) {
    const archive =
      subject.package === release.package
        ? release.archive
        : release.platformArchives.find(
            (item) => item.package === subject.package,
          ).archive;
    subject.archiveSha256 = archive.sha256;
    subject.files = archive.files;
  }
  for (const subject of release.distribution.native)
    subject.archiveSha256 = release.archive.sha256;
  verifyManifest(release);
  const manifestBytes = jsonBytes(release);
  for (const { snapshot } of [f.ctx, f.main]) {
    snapshot.cliEntrySha256 = release.archive.files.find(
      ({ path }) => path === "src/cli.js",
    ).sha256;
    snapshot.gitQualificationEntrySha256 = release.archive.files.find(
      ({ path }) => path === "src/qualification-cli.js",
    ).sha256;
    for (const platform of Object.keys(snapshot.nativeManifestSha256)) {
      snapshot.nativeManifestSha256[platform] = release.archive.files.find(
        ({ path }) =>
          path === "native/prebuilt/" + platform + "/component.json",
      ).sha256;
      snapshot.nativeSourceInputsSha256[platform] =
        release.distribution.native.find(
          (component) => component.platform === platform,
        ).sourceInputsSha256;
    }
  }
  for (const lane of f.records) {
    lane.schemaVersion = 5;
    lane.releaseEvidence = { manifestSha256: sha256(manifestBytes) };
    for (const [layout, consumer] of Object.entries(lane.consumers)) {
      consumer.archiveSha256 = release.archive.sha256;
      const path = consumer.nativeComponent.directory + "/component.json";
      consumer.nativeComponent.manifestSha256 = release.archive.files.find(
        (member) => member.path === path,
      ).sha256;
      consumer.minimalCli.nativeComponent.manifestSha256 =
        consumer.nativeComponent.manifestSha256;
      consumer.minimalCli.corePackage.sha256 = release.archive.sha256;
      consumer.minimalCli.corePackage.integrity = release.archive.integrity;
      const source =
        f.ctx.snapshot.nativeSourceInputsSha256[
          consumer.nativeComponent.platform
        ];
      consumer.standaloneCli = standaloneReceipt(
        consumer,
        layout,
        release.archive.files.find((member) => member.path === "src/cli.js")
          .sha256,
        source,
      );
      consumer.immutableGit = installedGitFixture(
        consumer,
        layout,
        f.ctx.snapshot.gitQualificationEntrySha256,
      );
      for (const report of Object.values(lane.performance)) {
        report.identities[0].nativeIdentity.coreSourceInputsSha256 = source;
        for (const sample of [...report.warmups, ...report.samples])
          sample.identity.coreSourceInputsSha256 = source;
      }
    }
  }
  for (const lane of f.records) lane.consumerProof = consumerProofFixture(lane);
  const receipt = await createReceipt({
    ctx: f.ctx,
    matrix: f.matrix,
    records: f.records,
    needs: f.needs,
    read: f.read,
    now: f.now - 1000,
    sleep: async () => {},
  });
  receipt.assurance = {
    policySha256: "a".repeat(64),
    scans: [{ analysis: 1 }],
  };
  const plainBytes = compactLaneBytes(receipt);
  assert.ok(plainBytes.length > artifactLimits.proofBytes);
  const proofBytes = ciProofBytes(receipt);
  assert.ok(proofBytes.length <= artifactLimits.proofBytes);
  t.diagnostic(
    `18 lanes use ${proofBytes.length} bytes on the wire and ${plainBytes.length} bytes expanded.`,
  );
  Object.assign(f.artifact, {
    digest: `sha256:${sha256(proofBytes)}`,
    size_in_bytes: proofBytes.length,
  });
  let calls = 0,
    waits = 0;
  // Exercise the real transport budget, pagination, transient retry, redirect
  // and metadata accounting while keeping provider and ZIP contents offline.
  const reader = (mutate = (value) => value) =>
    createQualificationReader("fixture", {
      now: () => f.now,
      random: () => 0,
      sleep: async () => {
        waits++;
      },
      fetchImpl: async (url) => {
        calls++;
        if (calls === 1) return new Response("", { status: 503 });
        const address = new URL(url);
        const path =
          address.pathname.replace(
            "/repos/Hadden-Industries/json-quality",
            "",
          ) + address.search;
        if (address.hostname === "fixture.blob.core.windows.net")
          return new Response(
            path.includes("/501/") ? proofBytes : Buffer.alloc(100),
          );
        if (path.endsWith("/zip"))
          return new Response(null, {
            status: 302,
            headers: {
              location: "https://fixture.blob.core.windows.net" + path,
            },
          });
        if (path === "/git/ref/heads/main")
          return Response.json({ object: { sha: f.main.sha } });
        const value = await f.read(path);
        if (path.includes("/annotations?")) {
          const page = Number(address.searchParams.get("page"));
          return Response.json(
            page === 10 ? value : Array(100).fill({ title: "unrelated" }),
          );
        }
        if (path.startsWith("/check-runs/"))
          value.output.annotations_count += 900;
        return Response.json(mutate(value, path));
      },
    });
  let transfers = 0;
  const destination = join(world.root, "reused");
  const options = {
    matrix: f.matrix,
    read: reader(),
    snapshot: f.main.snapshot,
    now: () => f.now,
    destination,
    environment: {
      GITHUB_REPOSITORY: "Hadden-Industries/json-quality",
      GITHUB_REPOSITORY_ID: "11",
      GITHUB_RUN_ID: "72",
      GITHUB_RUN_ATTEMPT: "1",
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_REF: "refs/heads/main",
      GITHUB_SHA: f.main.sha,
      RELEASE_VERSION: release.version,
    },
    download: async ({ id, destination: path, read, expectedArtifact }) => {
      if (id === 600) assert.match(expectedArtifact.name, /-recovery-2$/u);
      await read("/actions/artifacts/" + id);
      await read("/actions/artifacts/" + id + "/zip", { raw: true });
      await read("/actions/artifacts/" + id);
      transfers++;
      mkdirSync(path, { recursive: true });
      if (id === 502) {
        writeFileSync(join(path, "release-manifest.json"), manifestBytes);
        writeFileSync(join(path, "build-package-lock.json"), lock);
        for (const [name, bytes] of payloads)
          writeFileSync(join(path, name), bytes);
      } else {
        const lane = f.records[id - 600];
        for (const [operation, report] of Object.entries(lane.performance))
          writeFileSync(
            join(path, "perf-" + operation + ".json"),
            jsonBytes(report),
          );
        for (const layout of ["root", "isolated"]) {
          const files = {
            [`${layout}-result.json`]: {
              ...lane.consumers[layout],
              status: "passed",
              layout,
              nativeToolchain: { npm: release.policy.consumerNpm },
            },
            [`${layout}-inventory.json`]: {
              layout,
              node: lane.lane.node,
              lockSha256: sha256(lock),
            },
            [`${layout}-audit.json`]: {
              auditReportVersion: 2,
              vulnerabilities: {},
              metadata: { vulnerabilities: { total: 0 } },
            },
            [`${layout}-locations.json`]: [{}],
            [`${layout}.cdx.json`]: { bomFormat: "CycloneDX" },
          };
          for (const [name, value] of Object.entries(files))
            writeFileSync(join(path, name), jsonBytes(value));
          writeFileSync(join(path, `${layout}-lock.json`), lock);
        }
      }
    },
  };
  const result = await reuseQualification(options);
  assert.equal(result.reused, "true");
  let audits = 0;
  const current = await qualifyReleaseAssurance(
    destination,
    join(world.root, "current-audits"),
    {
      observe: () =>
        assert.fail(
          "Retained promoted recipients must not be downloaded again",
        ),
      run: (args) => {
        audits++;
        assert.equal(args[0], "audit");
        assert.ok(args.includes("--package-lock-only"));
        return JSON.stringify({
          auditReportVersion: 2,
          vulnerabilities: {},
          metadata: { vulnerabilities: { total: 0 } },
        });
      },
    },
  );
  assert.equal(audits, 1 + f.records.length * 2);
  assert.equal(current.results.length, audits);
  assert.equal(transfers, 1 + f.records.length);
  assert.deepEqual(
    readFileSync(join(destination, "build-qualification.json")),
    proofBytes,
  );
  const promoted = JSON.parse(
    readFileSync(join(destination, "release-manifest.json")),
  );
  const recovered = verifyBuildEvidence(promoted, destination);
  assert.deepEqual(compactLaneBytes(recovered), plainBytes);
  for (const [index, original] of f.records.entries())
    assert.deepEqual(
      compactLaneBytes(recovered.lanes[index]),
      compactLaneBytes(original),
    );
  for (const [name, bytes] of payloads)
    assert.deepEqual(readFileSync(join(destination, name)), bytes);
  assert.equal(waits, 1);
  t.diagnostic(
    `Complete 18-lane partial-rerun admission: ${calls} HTTP requests including redirects and retry.`,
  );
  assert.ok(calls > 128);
  const measured = calls;
  // Probe residual retry margin on this same collection. Even the maximum
  // roster must exhaust before it could authorize another whole collection.
  const remaining = options.read;
  await assert.rejects(
    async () => {
      for (let i = 0; i < measured; i++) await remaining("/git/ref/heads/main");
    },
    { code: "LOOKUP_LIMIT_EXCEEDED" },
  );
  assert.ok(calls > measured);
  const spent = calls;
  await assert.rejects(remaining("/git/ref/heads/main"), {
    code: "LOOKUP_LIMIT_EXCEEDED",
  });
  assert.equal(
    calls,
    spent,
    "An exhausted collection initiated another request",
  );
  // The downloaded proof can be valid in isolation yet come from an
  // entirely different execution. Use fresh Git objects for every layout.
  const substituted = join(world.root, "changed-observations");
  await assert.rejects(
    reuseQualification({
      ...options,
      read: reader(),
      destination: substituted,
      download: async (request) => {
        await options.download(request);
        if (request.id === 502) return;
        for (const layout of ["root", "isolated"]) {
          const path = join(request.destination, layout + "-result.json");
          const value = JSON.parse(readFileSync(path, "utf8"));
          value.immutableGit = installedGitFixture(
            value,
            layout,
            f.ctx.snapshot.gitQualificationEntrySha256,
            undefined,
            { node: "changed-" + value.node },
          );
          writeFileSync(path, jsonBytes(value));
        }
      },
    }),
    /Original consumer digest differs/u,
  );
  assert.equal(existsSync(substituted), false);
  transfers = 0;
  const rejected = join(world.root, "changed-producer");
  await assert.rejects(
    reuseQualification({
      ...options,
      destination: rejected,
      read: reader((value, path) => {
        return path === "/actions/artifacts/502" && transfers > 1
          ? { ...value, digest: `sha256:${"0".repeat(64)}` }
          : value;
      }),
    }),
  );
  assert.equal(
    existsSync(rejected),
    false,
    "A changed original producer cannot be exported after collection",
  );
});

test("promotion preserves original subjects and exact proof/lock bytes while authorizing the landed commit", (t) => {
  const world = writerWorld(t, "stage", { schema3: true });
  const original = structuredClone(world.release);
  const lock = Buffer.from('{"lockfileVersion":3,"packages":{}}\n');
  original.source.lockSha256 = sha256(lock);
  const manifestBytes = jsonBytes(original);
  const receipt = {
    schemaVersion: 5,
    mode: "FULL",
    repository: "Hadden-Industries/json-quality",
    repositoryId: 11,
    runId: 71,
    runAttempt: 2,
    pullRequest: 17,
    matrix: original.matrix,
    snapshot: {
      commit: original.source.commit,
      tree: original.source.tree,
      parents: ["1".repeat(40), "2".repeat(40)],
    },
    assurance: { policySha256: "a".repeat(64), scans: [{ analysis: 10 }] },
    lanes: original.matrix.os.flatMap((os) =>
      original.matrix.node.map((node) => ({
        lane: { os, node },
        releaseEvidence: { manifestSha256: sha256(manifestBytes) },
        consumers: {
          root: {
            archiveSha256: original.archive.sha256,
            packageVersion: original.version,
          },
        },
      })),
    ),
  };
  // The exact noncompact serialization is deliberately the retained hash subject.
  // eslint-disable-next-line json-quality/no-json-stringify-identity
  const proofBytes = Buffer.from(JSON.stringify(receipt, null, 2) + "\n");
  const promoted = promoteManifest({
    manifestBytes,
    receipt,
    proofBytes,
    releaseSource: "f".repeat(40),
    selection: { run: { id: 71, run_attempt: 2 }, pr: { number: 17 } },
  });
  assert.equal(releaseCommit(promoted), "f".repeat(40));
  assert.equal(promoted.source.commit, original.source.commit);
  assert.deepEqual(promoted.distribution, original.distribution);
  assert.deepEqual(promoted.archive, original.archive);
  for (const [name, bytes] of [
    ["build-manifest.json", manifestBytes],
    ["build-qualification.json", proofBytes],
    ["build-package-lock.json", lock],
  ])
    writeFileSync(join(world.directory, name), bytes);
  assert.deepEqual(verifyBuildEvidence(promoted, world.directory), receipt);
  assert.deepEqual(
    readFileSync(join(world.directory, "build-qualification.json")),
    proofBytes,
  );
  const broken = structuredClone(promoted);
  broken.promotion.tree = "0".repeat(40);
  assert.throws(() => verifyManifest(broken));
  writeFileSync(
    join(world.directory, "build-package-lock.json"),
    "substituted",
  );
  assert.throws(() => verifyBuildEvidence(promoted, world.directory));
});

test("missing evidence stops reuse without publishing outputs or running a fresh path", async (t) => {
  const directory = temporaryDirectory(t, "json-reuse-stop-");
  const snapshot = {
    commit: "a".repeat(40),
    tree: "b".repeat(40),
    parents: ["c".repeat(40), "d".repeat(40)],
    workflow: "e".repeat(40),
    defaultPolicySha256: "f".repeat(64),
  };
  const environment = {
    GITHUB_REPOSITORY: "Hadden-Industries/json-quality",
    GITHUB_REF: "refs/heads/main",
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_SHA: snapshot.commit,
    GITHUB_REPOSITORY_ID: "11",
    GITHUB_RUN_ID: "72",
    GITHUB_RUN_ATTEMPT: "1",
  };
  assert.equal(
    mergeQualificationContext(environment, snapshot).event.before,
    snapshot.parents[0],
  );
  await assert.rejects(
    reuseQualification({
      environment,
      snapshot,
      destination: join(directory, "output"),
      read: async () => {
        throw new Error("Unavailable evidence");
      },
    }),
    /Unavailable evidence/u,
  );
  assert.equal(existsSync(join(directory, "output")), false);
  const entry = fileURLToPath(
    new URL("../scripts/release-reuse.js", import.meta.url),
  );
  const forced = spawnSync(
    process.execPath,
    [entry, join(directory, "output")],
    {
      env: {
        ...process.env,
        FORCE_FRESH: "true",
        GH_TOKEN: "",
        GITHUB_OUTPUT: "",
        GITHUB_STEP_SUMMARY: "",
      },
      encoding: "utf8",
      windowsHide: true,
    },
  );
  assert.equal(forced.status, 0, forced.stderr);
  assert.deepEqual(JSON.parse(forced.stdout).fresh, "true");
});

test("frozen audit uses original locks without install, scripts or mutation", () => {
  const lock = Buffer.from('{"lockfileVersion":3,"packages":{}}\n');
  const report = {
    auditReportVersion: 2,
    vulnerabilities: {},
    metadata: { vulnerabilities: { total: 0 } },
  };
  let calls = 0;
  assert.deepEqual(
    auditFrozenLock(
      lock,
      { name: "fixture" },
      {
        run: (args, options) => {
          calls++;
          assert.deepEqual(args, [
            "audit",
            "--package-lock-only",
            "--ignore-scripts",
            "--json",
            "--audit-level=none",
            "--include=dev",
            "--include=optional",
            "--include=peer",
          ]);
          assert.equal(options.env.NPM_CONFIG_IGNORE_SCRIPTS, "true");
          assert.deepEqual(
            readFileSync(join(options.cwd, "package-lock.json")),
            lock,
          );
          return JSON.stringify(report);
        },
      },
    ),
    report,
  );
  assert.equal(calls, 1);
  assert.throws(
    () =>
      auditFrozenLock(
        lock,
        {},
        {
          run: () =>
            JSON.stringify({ ...report, vulnerabilities: { bad: {} } }),
        },
      ),
    /Unresolved/u,
  );
});

test("promoted qualification admits only explicitly skipped fresh jobs and successful remaining gates", () => {
  const names = ["resolve", "product", "codeql", "security", "qualified"];
  const provider = {
    run: {
      id: 71,
      run_attempt: 1,
      repository: { full_name: "Hadden-Industries/json-quality" },
      path: ".github/workflows/release-qualification.yml",
      event: "workflow_dispatch",
      head_branch: "main",
      head_sha: "a".repeat(40),
      status: "completed",
      conclusion: "success",
    },
    jobs: {
      total_count: 5,
      jobs: names.map((name) => ({
        name,
        run_id: 71,
        run_attempt: 1,
        head_sha: "a".repeat(40),
        status: "completed",
        conclusion: ["product", "codeql"].includes(name)
          ? "skipped"
          : "success",
      })),
    },
  };
  verifyRun(
    provider,
    "qualification",
    "a".repeat(40),
    {},
    { reusedQualification: true },
  );
  provider.jobs.jobs.find(({ name }) => name === "security").conclusion =
    "skipped";
  assert.throws(() =>
    verifyRun(
      provider,
      "qualification",
      "a".repeat(40),
      {},
      { reusedQualification: true },
    ),
  );
});
