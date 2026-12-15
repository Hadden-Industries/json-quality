// SPDX-License-Identifier: AGPL-3.0-only
/** Local package, matrix and provider responses for the cross-workflow rehearsal. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { npmCli } from "../scripts/qualification-process.js";
import { verifyManifest } from "../scripts/release-contract.js";
import { createReceipt } from "../scripts/ci-proof.js";
import { securityScans } from "../scripts/security-scans.js";
import { captureCiAssurance } from "../scripts/release-security.js";
import { nodeSupport } from "../scripts/node-matrix.js";
import {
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
const lock = (name) =>
  encode({
    lockfileVersion: 3,
    name,
    version: "1.0.0",
    packages: { "": { name, version: "1.0.0" } },
  });
const producerLock = lock("producer");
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
  for (const name of ["src/cli.js", "assets/native-packages.json"])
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
function lane(directory, release, record) {
  mkdirSync(directory);
  const digest = (path) =>
    release.archive.files.find((member) => member.path === path).sha256;
  for (const [layout, consumer] of Object.entries(record.consumers)) {
    const bytes = lock(layout + "-" + record.lane.os + "-" + record.lane.node);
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
      generatedLockSha256: hash(bytes),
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
    for (const sample of report.samples)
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

export async function prepareJourney(world) {
  const fixture = qualifiedCiFixture(2);
  const { root } = world;
  const release = structuredClone(world.release);
  const original = pack(root, release);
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
  function archive(path, metadata) {
    const output = join(root, metadata.id + ".zip");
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
    uploads.set(metadata.id, bytes);
  }
  const producer = join(root, "producer");
  source(producer, release, original);
  archive(producer, records[0].transport);
  for (const snapshot of [ctx.snapshot, main.snapshot]) {
    snapshot.cliEntrySha256 = hash(readFileSync("src/cli.js"));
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
    lane(directory, release, record);
    record.schemaVersion = 5;
    record.releaseEvidence = { manifestSha256: hash(manifest) };
    archive(directory, fixture.consumers[i]);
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
  const proof = encode(receipt);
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
  return { fixture, release, receipt, manifest, original, options, transfers };
}

export function materializeFresh(directory, { fixture, release, original }) {
  const fresh = structuredClone(release);
  fresh.source.commit = fresh.distribution.packing.source = fixture.main.sha;
  verifyManifest(fresh);
  source(directory, fresh, original);
  for (const record of structuredClone(fixture.records)) {
    const path = join(
      directory,
      "candidate-" + record.lane.os + "-" + record.lane.node,
    );
    lane(path, fresh, record);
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
  }
  return fresh;
}
