// SPDX-License-Identifier: AGPL-3.0-only
/** Local package, matrix and provider responses for the cross-workflow rehearsal. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { npmCli } from "../scripts/qualification-process.js";
import { verifyManifest } from "../scripts/release-contract.js";
import { createReceipt } from "../scripts/ci-proof.js";
import { ciProofBytes } from "../scripts/ci-command.js";
import { installedGitFixture } from "./installed-git-fixture.js";
import { securityScans } from "../scripts/security-scans.js";
import { captureCiAssurance } from "../scripts/release-security.js";
import { nodeSupport } from "../scripts/node-matrix.js";
import { qualificationEslintVersion } from "../scripts/consumer-toolchain.js";
import {
  acquireQualificationProducer,
  producedArtifacts,
} from "../scripts/release-job-artifacts.js";
import { qualificationResult } from "./release-entry-fixture.mjs";
import {
  fixtureCheck,
  qualifiedCiFixture,
  standaloneReceipt,
  consumerProofFixture,
  frozenPolicyFixtureFiles,
} from "./ci-proof-fixture.js";

export const cleanAudit = {
  auditReportVersion: 2,
  vulnerabilities: {},
  metadata: { vulnerabilities: { total: 0 } },
};
export const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const encode = (object) =>
  Buffer.from(JSON.stringify(object, null, 2) + "\n");

// Count the provider boundary independently of receipt and ZIP admission.
// Reopening an upload costs another transfer, not another stored copy.
export function measureReads(read, totals) {
  return async (...args) => {
    totals.requests++;
    const result = await read(...args);
    if (Buffer.isBuffer(result)) totals.transferBytes += result.length;
    return result;
  };
}
const lock = (name) =>
  encode({
    lockfileVersion: 3,
    name,
    version: "1.0.0",
    packages: { "": { name, version: "1.0.0" } },
  });
const producerLock = lock("producer");
const eslint = qualificationEslintVersion();

// Model two distinct generated graphs. Only the tool-enabled consumer
// transports its lock. Both CLI observations refer to the minimal graph.
function installedLock(release, recipient) {
  const name = recipient ?? "json-quality-minimal-consumer";
  const specifier = "file:fixture.tgz";
  return encode({
    name,
    version: "0.0.0",
    lockfileVersion: 3,
    packages: {
      "": {
        name,
        version: "0.0.0",
        devDependencies: {
          [release.package]: specifier,
          ...(recipient ? { eslint } : {}),
        },
      },
      ["node_modules/" + release.package]: {
        version: release.version,
        resolved: specifier,
        integrity: release.archive.integrity,
      },
      ...(recipient ? { "node_modules/eslint": { version: eslint } } : {}),
    },
  });
}
const write = (directory, name, content) =>
  writeFileSync(
    join(directory, name),
    Buffer.isBuffer(content) ? content : encode(content),
  );

/** A synthetic 2.0.0 cutover package uses current policy and native bytes.
 * The unpublished tag and external responses are simulated separately. */
function pack(root, release) {
  const source = join(root, "package");
  const current = new Set(frozenPolicyFixtureFiles().map((item) => item.path));
  for (const name of [
    "src/cli.js",
    "src/qualification-cli.js",
    "assets/native-packages.json",
  ])
    current.add(name);
  const paths = [
    ...new Set([...release.archive.files.map((item) => item.path), ...current]),
  ].sort();
  release.archive.files = paths.map((path) => {
    const bytes =
      current.has(path) || path.startsWith("native/")
        ? readFileSync(path)
        : path === "package.json"
          ? encode({ name: release.package, version: release.version })
          : Buffer.from("Rehearsal member");
    mkdirSync(dirname(join(source, path)), { recursive: true });
    write(source, path, bytes);
    return { path, size: bytes.length, sha256: hash(bytes) };
  });
  const output = join(root, "package.tgz");
  createRequire(npmCli())("tar").c(
    {
      cwd: source,
      file: output,
      gzip: true,
      prefix: "package",
      sync: true,
      onWriteEntry(entry) {
        if (entry.path === "native/prebuilt/linux-x64/json-quality-native")
          entry.stat.mode |= 0o111;
      },
    },
    paths,
  );
  const bytes = readFileSync(output);
  Object.assign(release.archive, {
    size: bytes.length,
    sha256: hash(bytes),
    integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64"),
  });
  release.distribution.subjects[0].files = release.archive.files;
  for (const entry of [
    ...release.distribution.subjects,
    ...release.distribution.native,
  ])
    entry.archiveSha256 = hash(bytes);
  return bytes;
}

function source(directory, release, original) {
  mkdirSync(directory);
  write(directory, "release-manifest.json", release);
  write(directory, "build-package-lock.json", producerLock);
  write(directory, release.archive.filename, original);
}

/** Per-layout lock bytes deliberately differ. The authenticated projection must retain both. */
function lane(directory, release, record, minimalLock) {
  mkdirSync(directory);
  const digest = (path) =>
    release.archive.files.find((member) => member.path === path).sha256;
  for (const [layout, consumer] of Object.entries(record.consumers)) {
    const bytes = installedLock(
      release,
      layout + "-" + record.lane.os + "-" + record.lane.node,
    );
    const component = consumer.nativeComponent;
    component.manifestSha256 = digest(component.directory + "/component.json");
    const native = release.distribution.native.find(
      (entry) => entry.platform === component.platform,
    );
    Object.assign(consumer, {
      sourceCommit: release.source.commit,
      controllerCommit: release.source.commit,
      archiveSha256: release.archive.sha256,
      packageVersion: release.version,
    });
    Object.assign(consumer.minimalCli, {
      packageVersion: release.version,
      nativeComponent: component,
      generatedLockSha256: hash(minimalLock),
    });
    Object.assign(consumer.minimalCli.corePackage, {
      version: release.version,
      sha256: release.archive.sha256,
      integrity: release.archive.integrity,
    });
    consumer.standaloneCli = standaloneReceipt(
      consumer,
      layout,
      digest("src/cli.js"),
      native.sourceInputsSha256,
    );
    consumer.immutableGit = installedGitFixture(
      consumer,
      layout,
      digest("src/qualification-cli.js"),
    );
    write(directory, layout + "-result.json", {
      ...consumer,
      status: "passed",
      layout,
      nativeToolchain: { npm: consumer.npm },
    });
    write(directory, layout + "-lock.json", bytes);
    write(directory, layout + "-inventory.json", {
      layout,
      node: consumer.node,
      lockSha256: hash(bytes),
    });
    write(directory, layout + "-audit.json", cleanAudit);
    write(directory, layout + "-locations.json", [{}]);
    write(directory, layout + ".cdx.json", { bomFormat: "CycloneDX" });
  }
  for (const [operation, report] of Object.entries(record.performance)) {
    const id = report.identities[0];
    id.head = release.source.commit;
    id.nativeIdentity.coreSourceInputsSha256 =
      record.consumers.root.standaloneCli.coreSourceInputsSha256;
    for (const sample of [...report.warmups, ...report.samples])
      sample.identity = structuredClone(id.nativeIdentity);
    write(directory, "perf-" + operation + ".json", report);
  }
  record.consumerProof = consumerProofFixture(record);
}

/** Simulated provider records for compatibility verification. No source scanner is launched. */
export function analysisProvider(commit, reused, now) {
  const reports = securityScans.map(({ category, key, language, os }, i) => ({
    id: i + 1,
    commit_sha: commit,
    ref: reused ? "refs/pull/17/merge" : "refs/heads/main",
    category,
    analysis_key:
      ".github/workflows/" +
      (reused ? "ci" : "release-qualification") +
      ".yml:codeql",
    environment: JSON.stringify({ key, language, os }),
    tool: { name: "CodeQL", version: "2.0.0" },
    created_at: new Date(now - 3000).toISOString(),
    error: "",
    warning: "",
    results_count: 0,
    rules_count: 1,
  }));
  return {
    list: () => reports,
    sarif: (id) => ({
      version: "2.1.0",
      runs: [
        {
          automationDetails: { id: reports[id - 1].category + "/" },
          results: [],
          tool: {
            driver: { name: "CodeQL", semanticVersion: "2.0.0" },
            extensions: [
              {
                name: "fixture-queries",
                semanticVersion: "1.0.0",
                rules: [{ id: "fixture-" + id }],
              },
            ],
          },
        },
      ],
    }),
  };
}

function archive(path, metadata) {
  const output = join(dirname(path), metadata.id + ".zip");
  execFileSync(
    process.platform === "win32" ? "python" : "python3",
    ["scripts/pack-artifact.py", path, output, "30000000"],
    { windowsHide: true, timeout: 30000 },
  );
  const bytes = readFileSync(output);
  Object.assign(metadata, {
    digest: "sha256:" + hash(bytes),
    size_in_bytes: bytes.length,
  });
  return bytes;
}

export async function prepareJourney(world) {
  const fixture = qualifiedCiFixture(2);
  const { root } = world;
  const release = structuredClone(world.release);
  const original = pack(root, release);
  const minimalLock = installedLock(release);
  const { ctx, main, records, matrix } = fixture;
  main.sha = main.snapshot.commit = main.event.after = world.env.GITHUB_SHA;
  release.matrix = matrix;
  release.policy = nodeSupport;
  release.toolchain = {
    node: nodeSupport.reference,
    npm: nodeSupport.producerNpm.version,
  };
  Object.assign(release.source, {
    commit: ctx.sha,
    tree: ctx.snapshot.tree,
    lockSha256: hash(producerLock),
  });
  release.distribution.packing.source = ctx.sha;
  verifyManifest(release);
  const manifest = encode(release);
  const uploads = new Map();
  const producer = join(root, "producer");
  source(producer, release, original);
  const transport = records[0].transport;
  uploads.set(transport.id, archive(producer, transport));
  for (const snapshot of [ctx.snapshot, main.snapshot]) {
    snapshot.cliEntrySha256 = hash(readFileSync("src/cli.js"));
    snapshot.gitQualificationEntrySha256 = hash(
      readFileSync("src/qualification-cli.js"),
    );
    for (const component of release.distribution.native) {
      snapshot.nativeManifestSha256[component.platform] = hash(
        readFileSync(component.directory + "/component.json"),
      );
      snapshot.nativeSourceInputsSha256[component.platform] =
        component.sourceInputsSha256;
    }
  }
  for (const [i, record] of records.entries()) {
    const directory = join(root, "lane-" + i);
    lane(directory, release, record, minimalLock);
    record.schemaVersion = 5;
    record.releaseEvidence = { manifestSha256: hash(manifest) };
    const recipient = fixture.consumers[i];
    uploads.set(recipient.id, archive(directory, recipient));
  }
  const receipt = await createReceipt({
    ...fixture,
    now: fixture.now - 1000,
    sleep: async () => assert.fail("Unexpected provider polling"),
  });
  receipt.assurance = captureCiAssurance(
    receipt,
    nodeSupport,
    analysisProvider(ctx.sha, true, fixture.now),
  );
  const proof = ciProofBytes(receipt);
  Object.assign(fixture.artifact, {
    digest: "sha256:" + hash(proof),
    size_in_bytes: proof.length,
  });
  const transfers = [];
  const options = {
    matrix,
    snapshot: main.snapshot,
    now: () => fixture.now,
    destination: join(root, "reused"),
    environment: {
      GITHUB_REPOSITORY: ctx.repository,
      GITHUB_REPOSITORY_ID: "11",
      GITHUB_RUN_ID: "72",
      GITHUB_RUN_ATTEMPT: "3",
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_REF: "refs/heads/main",
      GITHUB_SHA: main.sha,
      RELEASE_VERSION: release.version,
    },
    read: async (path) => {
      if (path === "/git/ref/heads/main") return { object: { sha: main.sha } };
      if (path === "/actions/artifacts/501/zip") return proof;
      const transfer = /^\/actions\/artifacts\/(\d+)\/zip$/u.exec(path);
      if (transfer && uploads.has(Number(transfer[1]))) {
        const id = Number(transfer[1]);
        transfers.push(id);
        return uploads.get(id);
      }
      return fixture.read(path);
    },
  };
  return {
    fixture,
    release,
    receipt,
    manifest,
    original,
    options,
    transfers,
    minimalLock,
  };
}

export function materializeFresh(
  directory,
  { fixture, release, original, minimalLock, options },
) {
  const fresh = structuredClone(release);
  fresh.source.commit = fresh.distribution.packing.source = fixture.main.sha;
  verifyManifest(fresh);
  source(directory, fresh, original);
  const root = dirname(directory);
  const records = structuredClone(fixture.records);
  const instant = Date.parse(qualificationResult(fresh, 73, 3).run.updated_at);
  const workflow = ".github/workflows/qualification.yml";
  const producer = "product / Reference producer";
  const job = ({ os, node }) => `product / Qualify ${os} / Node ${node}`;
  const role = ({ os, node }) => `consumer-${os}-${node}`;
  const upload = (path, id, role) => {
    const metadata = {
      id,
      name: role + "-1",
      expired: false,
      created_at: new Date(instant - 3000).toISOString(),
      expires_at: new Date(instant + 86400000).toISOString(),
      workflow_run: {
        id: 73,
        repository_id: 11,
        head_repository_id: 11,
        head_sha: fresh.source.commit,
      },
    };
    return { role, metadata, bytes: archive(path, metadata) };
  };
  const products = new Map([
    [producer, upload(directory, 800, "qualified-producer")],
  ]);
  let invalid;
  for (const [index, record] of records.entries()) {
    const path = join(root, "fresh-lane-" + index);
    lane(path, fresh, record, minimalLock);
    write(path, "fresh-lane.json", {
      schemaVersion: 1,
      source: fresh.source.commit,
      manifestSha256: hash(encode(fresh)),
      run: 73,
      attempt: 1,
      lane: record.lane,
      consumers: record.consumers,
      consumerProof: record.consumerProof,
    });
    products.set(
      job(record.lane),
      upload(path, 801 + index, role(record.lane)),
    );
    if (index === 0) {
      // The provider authenticates this ZIP too. Only the original receipt
      // exposes the change to its semantically identical consumer result.
      const report = join(path, "isolated-result.json");
      writeFileSync(report, "\n", { flag: "a" });
      invalid = upload(path, 900, role(record.lane));
    }
  }
  const recipientIds = records.map(
    (record) => products.get(job(record.lane)).metadata.id,
  );
  const environment = { ...options.environment, GITHUB_RUN_ID: "73" };

  // Only provider responses are simulated. The selected attempt relabels
  // the original product jobs but does not rerun them.
  const reads = { requests: 0, transferBytes: 0 };
  function session(active, fault) {
    const selected = new Map(products);
    if (fault === "invalid") selected.set(job(records[0].lane), invalid);
    const uploads = new Map(
      Array.from(selected.values(), (entry) => [entry.metadata.id, entry]),
    );
    const transfers = [];
    function provider(attempt) {
      const { run, jobs } = qualificationResult(fresh, 73, attempt);
      Object.assign(run, {
        repository: fixture.run.repository,
        head_repository: fixture.run.repository,
        check_suite_id: 300 + attempt,
      });
      if (attempt < 3) run.conclusion = "failure";
      else if (active)
        Object.assign(run, { status: "in_progress", conclusion: null });
      for (const [index, row] of jobs.jobs.entries()) {
        const id = attempt * 1000 + index + 1;
        Object.assign(row, {
          id,
          check_run_url: `https://api.github.com/repos/${run.repository.full_name}/check-runs/${id}`,
          runner_id: index + 1,
          started_at: new Date(instant - 8000).toISOString(),
          completed_at: new Date(instant - 2000).toISOString(),
        });
        if (row.name === "security" || row.name === "qualified") {
          if (attempt < 3) row.conclusion = "failure";
          else if (active)
            Object.assign(row, {
              status: "in_progress",
              conclusion: null,
              completed_at: null,
            });
        }
      }
      return { run, jobs };
    }
    const first = provider(1);
    const read = async (path) => {
      if (path === "/actions/runs/73") return provider(3).run;
      const attempt =
        /^\/actions\/runs\/73\/attempts\/([123])(\/jobs\?per_page=100)?$/u.exec(
          path,
        );
      if (attempt)
        return provider(Number(attempt[1]))[attempt[2] ? "jobs" : "run"];
      const check = /^\/check-runs\/(\d+)(\/annotations\?.*)?$/u.exec(path);
      if (check) {
        const current = first.jobs.jobs.find(
          (entry) => entry.id === Number(check[1]),
        );
        assert.ok(
          current,
          "Only original attempt checks can select fresh uploads",
        );
        const item = selected.get(current.name);
        return fixtureCheck(first.run, current, Boolean(check[2]), [
          [item.role, workflow, item.metadata],
        ]);
      }
      const artifact = /^\/actions\/artifacts\/(\d+)(\/zip)?$/u.exec(path);
      assert.ok(artifact, "Unexpected fresh provider read " + path);
      const id = Number(artifact[1]);
      if (fault === "missing" && id === recipientIds[0])
        throw new Error("Missing original fresh recipient");
      const item = uploads.get(id);
      assert.ok(item);
      if (!artifact[2]) return item.metadata;
      transfers.push({ id, digest: item.metadata.digest });
      return item.bytes;
    };
    return {
      read: fault ? read : measureReads(read, reads),
      environment,
      now: () => instant,
      transfers,
    };
  }
  async function assemble(manifestSha256, audited) {
    const completed = session(false);
    const inputs = await producedArtifacts(
      73,
      3,
      "release-qualification.yml",
      completed,
    );
    const { downloaded } = await acquireQualificationProducer(
      inputs,
      root,
      manifestSha256,
    );
    assert.equal(downloaded.identity.attempt, 1);
    for (const { lane } of records) {
      const item = await inputs.acquire(job(lane), role(lane), root, workflow);
      assert.equal(item.identity.attempt, 1);
      renameSync(
        item.directory,
        join(downloaded.directory, `candidate-${lane.os}-${lane.node}`),
      );
    }
    await inputs.recheck();
    assert.equal(completed.transfers[0].id, 800);
    assert.deepEqual(
      completed.transfers.slice(1),
      audited,
      "Recipient uploads changed after audit",
    );
    renameSync(
      join(directory, "current-audit"),
      join(downloaded.directory, "current-audit"),
    );
    return downloaded.directory;
  }
  return {
    release: fresh,
    reads,
    uploadBytes: [...products.values()].reduce(
      (total, item) => total + item.bytes.length,
      0,
    ),
    recipientIds,
    active: (fault) => session(true, fault),
    assemble,
  };
}
