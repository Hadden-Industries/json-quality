// SPDX-License-Identifier: AGPL-3.0-only
/** Shared native-shaped CI provider fixture for admission and promotion journeys. */
import contractCohort from "../schemas/contract-cohort.json" with { type: "json" };
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { policyProvenance } from "../src/policy-provenance.js";
import { encodeNativeControl } from "../src/native-control.js";
import { policyInputInventoryPath } from "../src/policy-inputs.js";
import { nodeSupport } from "../scripts/node-matrix.js";
import { jobNames, repository, workflow } from "../scripts/ci-proof.js";
import { pythonVersion } from "../scripts/ci-host.js";
import { ubuntuRunner, ubuntuRunnerPattern } from "../scripts/runner-policy.js";
import { nodeMatrixFixture } from "./node-matrix-fixture.js";
import { installedGitFixture } from "./installed-git-fixture.js";
import {
  MINIMAL_CLI_CASES,
  MINIMAL_CLI_COMMANDS,
} from "../scripts/consumer-cli-probe.js";
const sha = (value) => value.repeat(40);
const currentImage = `ubuntu${ubuntuRunnerPattern.exec(ubuntuRunner())[1]}`;
const policyFixture = policyProvenance(
  { kind: "repository-absence", path: ".json-quality.json" },
  null,
);

export function frozenPolicyFixtureFiles() {
  const read = (path) => readFileSync(new URL("../" + path, import.meta.url));
  const inventory = JSON.parse(read(policyInputInventoryPath));
  return [policyInputInventoryPath, ...inventory.files].map((path) => {
    const bytes = read(path);
    return {
      path,
      size: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  });
}
function performanceFixture(
  source,
  node,
  os,
  operation,
  coreSourceInputsSha256,
  versions,
) {
  const windows = os.startsWith("windows");
  const format = operation === "format";
  const files = format ? 50 : 30;
  const members = files + 1;
  const scan = ["git-root", "git-census"];
  const roles = [...scan, ...scan];
  if (format) roles.push(...scan, "git-ignore", ...scan, ...scan, "git-ignore");
  const commands = {
    "git-root": ["rev-parse", "--show-prefix", "--is-inside-work-tree"],
    "git-census": ["ls-files", "--stage", "-z"],
    "git-ignore": [
      "check-ignore",
      "--stdin",
      "-z",
      "--no-index",
      "--verbose",
      "--non-matching",
    ],
  };
  const children = roles.map((role, index) => ({
    role,
    command: ["git", "-C", "<fixture>", ...commands[role]],
    input:
      role === "git-census"
        ? null
        : role === "git-root"
          ? { bytes: 0, sha256: createHash("sha256").digest("hex") }
          : {
              bytes: 619,
              sha256:
                "f0a9a2c6da41acc765b948949b344c9f3d9c65490d52183fde406d62a41e94bb",
            },
    signal: null,
    startMs: [0, 3, 29, 29.5, 31, 32, 33, 48, 49, 51, 52, 53][index],
    durationMs: 0.5,
    code: role === "git-ignore" ? 1 : 0,
  }));
  const repetitions = 5;
  const tree = {
    schemaVersion: 1,
    platform: windows ? "win32" : "linux",
    status: "passed",
    cleanup: "passed",
    quiescence: "passed",
    exitCode: 0,
    timedOut: false,
    cancelled: false,
    elapsedMs: 120,
    units: "bytes",
    driverIncluded: true,
    controllerIncluded: false,
    method: windows ? "windows-job" : "linux-process-group",
    metric: windows ? "peak-committed-bytes" : "sampled-sum-rss-bytes",
    peakBytes: 1024,
    samples: 12,
    domainLeader: 100,
    sampleIntervalMs: 10,
    processCountMeaning: windows
      ? "total processes including gated worker"
      : "sampled PID/start-time identities including gated worker; short processes may be missed",
    processCount: 2 + children.length,
  };
  const phase = (count, firstMs, lastMs = firstMs) => ({
    count,
    firstMs,
    lastMs,
  });
  const census = {
    type: "execution-terminal",
    operation: "check",
    operationScope: {
      kind: "repository",
      policy: "repository",
      completeRepositoryCheck: true,
    },
    inventoryComplete: true,
    linkedExpectationsComplete: true,
    sourceObservationsComplete: true,
    diagnosticsComplete: true,
    domainComplete: false,
    qualityPassed: true,
    contractSatisfied: true,
    inventoryMemberCount: String(members),
    excludedSourceCount: "0",
    prunedDirectoryCount: "0",
  };
  const originalPhysicalSha256 = format
    ? "788c1ae613df698c043551065a19a1182fb4f24e9f98ae6b7e51dbe68f5934c9"
    : "a8123f2420ee0684ebf5d6fbdc6d59da91c8ffbdf624b27aa6c37871455ffabe";
  const subject = {
    operation: "format",
    selectionBasis: "all",
    operationScope: {
      kind: "repository",
      policy: "repository",
      completeRepositoryCheck: false,
    },
    selectedPathCount: String(members),
    changedPathCount: "0",
    skippedPathCounts: {
      protected: "0",
      preserved: "0",
      stream: "0",
      nonphysical: "0",
      ignored: "0",
    },
    preflightComplete: true,
  };
  const outcomes = (repetition) => {
    const seed = createHash("sha256")
      .update([source, node, os, operation, repetition].join("/"))
      .digest("hex");
    const requestId = [
      seed.slice(0, 8),
      seed.slice(8, 12),
      seed.slice(12, 16),
      seed.slice(16, 20),
      seed.slice(20, 32),
    ].join("-");
    const session = {
      requestId,
      schemaVersion: contractCohort.eventSchemaVersion,
    };
    return {
      requestId,
      originalPhysicalSha256,
      candidatePhysicalSha256: format
        ? originalPhysicalSha256
        : createHash("sha256").digest("hex"),
      census: { ...session, ...structuredClone(census) },
      ...(format
        ? {
            preflight: {
              ...session,
              ...structuredClone(subject),
              type: "write-preflight",
              checkedPhysicalSha256: originalPhysicalSha256,
              selectedPhysicalSha256: originalPhysicalSha256,
            },
          }
        : {}),
      terminal: format
        ? {
            ...session,
            ...structuredClone(subject),
            type: "write-terminal",
            writtenPathCount: "0",
            qualityPassed: true,
            findingCount: "0",
            writesComplete: true,
            sourceObservationsComplete: true,
            complete: true,
          }
        : { ...session, ...structuredClone(census) },
    };
  };
  const phases = {
    census: {
      execution: phase(1, 1),
      source: phase(members, 16, 24),
      terminal: phase(members, 20, 28),
      "execution-terminal": phase(1, 30),
    },
    ...(operation === "format"
      ? {
          rewrite: {
            source: phase(members, 35, 43),
            terminal: phase(members, 40, 47),
            "write-preflight": phase(1, 50),
            "write-terminal": phase(1, 60),
          },
        }
      : {}),
  };
  const trial = (repetition) => ({
    variant: "candidate",
    repetition,
    wallMs: 150,
    runtime: { node: `v${node}`, platform: tree.platform, arch: "x64" },
    durationMs: 80,
    children: structuredClone(children),
    counts: {
      "git-root": format ? 5 : 2,
      "git-ignore": format ? 2 : 0,
      "git-census": format ? 5 : 2,
      other: 0,
    },
    phases: structuredClone(phases),
    ...outcomes(repetition),
    peak: { rss: 1024, heapUsed: 512, external: 0, arrayBuffers: 0 },
    managedPeakBytes: "0",
    scratchPeakBytes: "0",
    identity: { coreSourceInputsSha256, ...structuredClone(versions) },
    tree: { ...tree },
  });
  return {
    schemaVersion: 2,
    status: "passed",
    environment: { node: `v${node}`, platform: tree.platform, arch: "x64" },
    workload: {
      operation,
      files,
      maximumDocuments: format ? 4095 : 49999,
      changed: 0,
      warmups: 1,
      repetitions,
      nonJsonRecords: 0,
      excludedFiles: 0,
      prunedFiles: 0,
      fixtureSha256: format
        ? "13404c451765ccc2ff9b5f400c5dafe78a9fc8c76c00ac48fa4b75cc7e2eacc0"
        : "4ed471918b78a3802cfafcdf8e93004d5de7680a58103929ac61a07f8e4f43d0",
    },
    summaries: {
      candidate: { minMs: 150, medianMs: 150, p95Ms: 150, maxMs: 150 },
    },
    identities: [
      {
        variant: "candidate",
        eventSchemaVersion: contractCohort.eventSchemaVersion,
        head: source,
        sourceSha256: "e".repeat(64),
        nativeIdentity: {
          coreSourceInputsSha256,
          ...structuredClone(versions),
        },
      },
    ],
    warmups: [trial(-1)],
    samples: Array.from({ length: repetitions }, (_, repetition) =>
      trial(repetition),
    ),
    observations: Array.from({ length: repetitions + 1 }, (_, index) => ({
      variant: "candidate",
      repetition: index - 1,
      ...tree,
    })),
  };
}
/** Independent original bytes written by the package-report and benchmark fixtures. */
export function consumerProofFixture(record) {
  const files = {
    ...Object.fromEntries(
      Object.entries(record.consumers).map(([layout, value]) => [
        layout + "-result.json",
        {
          ...value,
          status: "passed",
          layout,
          nativeToolchain: { npm: value.npm },
        },
      ]),
    ),
    ...Object.fromEntries(
      Object.entries(record.performance).map(([operation, report]) => [
        "perf-" + operation + ".json",
        report,
      ]),
    ),
  };
  return {
    schemaVersion: 1,
    sha256: Object.fromEntries(
      Object.entries(files).map(([name, value]) => [
        name,
        createHash("sha256")
          // json-identity-contract: bytes; owner: CI fixture; reason: Match the original report archive spelling including the final newline.
          .update(JSON.stringify(value, null, 2) + "\n")
          .digest("hex"),
      ]),
    ),
  };
}

export function laneInput() {
  const fixture = qualifiedCiFixture();
  const record = fixture.records[0];
  const reports = Object.entries(record.consumers).map(([layout, result]) => ({
    ...result,
    nativeToolchain: { npm: result.npm },
    layout,
    status: "passed",
  }));
  const root = reports.find(({ layout }) => layout === "root");
  const release = {
    schemaVersion: 7,
    distribution: {
      native: [
        {
          platform: root.nativeComponent.platform,
          sourceInputsSha256:
            fixture.ctx.snapshot.nativeSourceInputsSha256[
              root.nativeComponent.platform
            ],
        },
      ],
    },
    version: root.packageVersion,
    source: { commit: root.sourceCommit },
    policy: { consumerNpm: root.npm },
    archive: {
      sha256: root.archiveSha256,
      integrity: root.minimalCli.corePackage.integrity,
      files: [
        { path: "src/cli.js", sha256: "7".repeat(64) },
        { path: "src/qualification-cli.js", sha256: "6".repeat(64) },
        ...frozenPolicyFixtureFiles(),
        {
          path: root.nativeComponent.directory + "/component.json",
          sha256: root.nativeComponent.manifestSha256,
        },
      ],
    },
  };
  return { fixture, record, reports, root, release };
}

export function qualifiedCiFixture(
  attempt = 1,
  fork = false,
  matrix = nodeMatrixFixture(),
) {
  const now = Date.parse("2026-10-27T12:00:00Z"),
    repo = { id: 11, full_name: repository, default_branch: "main" };

  const policyControls = Object.fromEntries(
    [policyInputInventoryPath, "schemas/contract-cohort.json"].map((path) => [
      path,
      readFileSync(new URL("../" + path, import.meta.url)).toString("base64"),
    ]),
  );
  const snapshot = {
    commit: sha("1"),
    tree: sha("2"),
    parents: [sha("3"), sha("4")],
    workflow: sha("5"),
    defaultPolicySha256: policyFixture.defaultPolicySha256,
    policyInputsSha256: policyFixture.policyInputsSha256,
    policyControlsSha256: Object.fromEntries(
      Object.entries(policyControls).map(([path, body]) => [
        path,
        createHash("sha256").update(Buffer.from(body, "base64")).digest("hex"),
      ]),
    ),
    cliEntrySha256: "7".repeat(64),
    performanceSourceSha256: "e".repeat(64),
    gitQualificationEntrySha256: "6".repeat(64),
    nativeRuntimeVersions: Object.fromEntries(
      ["linux-x64", "win32-x64"].map((platform) => {
        const { nodeApiVersion, components } = JSON.parse(
          readFileSync(
            new URL(
              "../native/prebuilt/" + platform + "/component.json",
              import.meta.url,
            ),
          ),
        );
        return [
          platform,
          {
            nodeApiVersion,
            components: {
              icu: components.icuVersion,
              unicode: components.unicodeVersion,
              sqlite: components.sqliteVersion,
            },
          },
        ];
      }),
    ),
    nativeManifestSha256: {
      "linux-x64": "d".repeat(64),
      "win32-x64": "d".repeat(64),
    },
    nativeSourceInputsSha256: {
      "linux-x64": "d".repeat(64),
      "win32-x64": "c".repeat(64),
    },
  };
  const pr = {
    number: 17,
    state: "closed",
    merged: true,
    merged_at: new Date(now - 100).toISOString(),
    // API 2026-03-10 omits merge_commit_sha from both PR responses.
    base: { ref: "main", sha: sha("3"), repo },
    head: {
      sha: sha("4"),
      repo: fork ? { id: 12, full_name: "contributor/json-quality" } : repo,
    },
  };
  const ctx = {
    repository,
    repositoryId: 11,
    runId: 71,
    runAttempt: attempt,
    sha: snapshot.commit,
    eventName: "pull_request",
    snapshot,
    event: { number: 17, pull_request: pr },
  };
  const run = {
    id: 71,
    run_attempt: attempt,
    check_suite_id: 43,
    repository: repo,
    head_repository: pr.head.repo,
    event: "pull_request",
    path: workflow,
    head_sha: pr.head.sha,
    status: "completed",
    conclusion: "success",
    run_started_at: new Date(now - 10000).toISOString(),
    updated_at: new Date(now - 100).toISOString(),
  };
  const original = jobNames(matrix).map((name, index) => ({
    id: index + 1,
    check_run_url: `https://api.github.com/repos/${repository}/check-runs/${index + 1}`,
    name,
    run_id: 71,
    run_attempt: 1,
    head_sha: run.head_sha,
    runner_id: index + 1,
    status: "completed",
    conclusion: "success",
    started_at: new Date(now - 9000).toISOString(),
    completed_at: new Date(now - 2000).toISOString(),
  }));
  const jobs = original.map((value) => ({
    ...value,
    id: value.id + 100,
    check_run_url: `https://api.github.com/repos/${repository}/check-runs/${value.id + 100}`,
    ...(attempt > 1 && value.name === "CI / acceptance"
      ? { runner_id: 200 }
      : {}),
    run_attempt: attempt,
  }));
  const artifact = {
    id: 501,
    size_in_bytes: 100,
    name: `ci-proof-71-${attempt}.json`,
    digest: "sha256:" + "a".repeat(64),
    expired: false,
    created_at: new Date(now - 500).toISOString(),
    expires_at: new Date(now + 86400000).toISOString(),
    workflow_run: {
      id: 71,
      repository_id: 11,
      head_repository_id: pr.head.repo.id,
      head_sha: run.head_sha,
    },
  };
  const hosts = matrix.os.map((lane) => ({
    lane,
    os: lane.startsWith("windows") ? "Windows" : "Linux",
    architecture: "X64",
    image: lane.startsWith("windows") ? "win25" : currentImage,
    imageVersion: "20261020.1.0",
    python: pythonVersion,
  }));
  const transport = {
    id: 502,
    name: "qualified-producer-1",
    digest: "sha256:" + "d".repeat(64),
    size_in_bytes: 1024,
    workflow_run: {
      id: 71,
      repository_id: 11,
      head_repository_id: pr.head.repo.id,
      head_sha: run.head_sha,
    },
  };
  const records = matrix.os.flatMap((os) =>
    matrix.node.map((node) => ({
      schemaVersion: 4,
      status: "passed",
      repositoryId: 11,
      runId: 71,
      runAttempt: 1,
      snapshot,
      lane: { os, node },
      host: {
        ...hosts.find((host) => host.lane === os),
        node,
        npm: nodeSupport.consumerNpm,
      },
      transport,
      performance: Object.fromEntries(
        ["check", "format"].map((operation) => [
          operation,
          performanceFixture(
            snapshot.commit,
            node,
            os,
            operation,
            snapshot.nativeSourceInputsSha256[
              os.startsWith("windows") ? "win32-x64" : "linux-x64"
            ],
            snapshot.nativeRuntimeVersions[
              os.startsWith("windows") ? "win32-x64" : "linux-x64"
            ],
          ),
        ]),
      ),
      consumers: Object.fromEntries(
        ["root", "isolated"].map((layout) => [
          layout,
          withStandaloneReceipt(
            {
              sourceCommit: snapshot.commit,
              controllerCommit: snapshot.commit,
              node,
              npm: nodeSupport.consumerNpm,
              platform: os.startsWith("windows") ? "win32" : "linux",
              architecture: "x64",
              archiveSha256: "e".repeat(64),
              packageVersion: "1.0.0-rc.1",
              nativeComponent: {
                platform: os.startsWith("windows") ? "win32-x64" : "linux-x64",
                directory:
                  "native/prebuilt/" +
                  (os.startsWith("windows") ? "win32-x64" : "linux-x64"),
                manifestSha256: "d".repeat(64),
              },
              publicExports: 8,
              cliPhysicalFiles: 2,
              policyControls: { ...policyControls },
              qualification: "transported archive",
              installSource: "producer-archive",
              minimalCli: {
                status: "passed",
                packageVersion: "1.0.0-rc.1",
                cohortVersion: contractCohort.cohortVersion,
                eventSchemaVersion: contractCohort.eventSchemaVersion,
                policy: "package-defaults",
                defaultPolicySha256: snapshot.defaultPolicySha256,
                policyInputsSha256: snapshot.policyInputsSha256,
                command: "npm exec -- json-quality",
                cases: [...MINIMAL_CLI_CASES],
                commands: structuredClone(MINIMAL_CLI_COMMANDS),
                generatedLockSha256: "b".repeat(64),
                packageName: "@hadden-industries/json-quality",
                specifier: "file:fixture.tgz",
                routing: "npm-generated-single-archive-lock",
                corePackage: {
                  name: "@hadden-industries/json-quality",
                  version: "1.0.0-rc.1",
                  integrity: "sha512-Ynl0ZXM=",
                  sha256: "e".repeat(64),
                },
                nativeComponent: {
                  platform: os.startsWith("windows")
                    ? "win32-x64"
                    : "linux-x64",
                  directory:
                    "native/prebuilt/" +
                    (os.startsWith("windows") ? "win32-x64" : "linux-x64"),
                  manifestSha256: "d".repeat(64),
                },
              },
            },
            layout,
            snapshot.nativeSourceInputsSha256,
          ),
        ]),
      ),
    })),
  );
  for (const record of records)
    record.consumerProof = consumerProofFixture(record);
  const needs = Object.fromEntries(
    ["policy", "product", "native", "dependencies", "codeql"].map((name) => [
      name,
      { result: "success" },
    ]),
  );
  const main = {
    ...ctx,
    runId: 72,
    runAttempt: 1,
    sha: sha("6"),
    snapshot: { ...snapshot, commit: sha("6") },
    eventName: "push",
    event: {
      ref: "refs/heads/main",
      after: sha("6"),
      before: sha("3"),
      forced: false,
      created: false,
      deleted: false,
      repository: repo,
    },
  };
  const qualification = ".github/workflows/qualification.yml";
  const consumers = records.map(({ lane: { os, node } }, i) => ({
    ...artifact,
    id: 600 + i,
    name: `consumer-${os}-${node}-1${i === 0 ? "-recovery-2" : ""}`,
    digest: "sha256:" + "b".repeat(64),
  }));
  function laneProof(i) {
    // json-identity-contract: bytes; owner: Actions artifact fixture; reason: SHA-256 covers uploaded file including newline.
    const bytes = Buffer.from(JSON.stringify(records[i]) + "\n");
    const { os, node } = records[i].lane;
    return {
      bytes,
      metadata: {
        ...artifact,
        id: 700 + i,
        name: `ci-lane-${os}-${node}-71-1.json`,
        size_in_bytes: bytes.length,
        digest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
      },
    };
  }
  const read = async (path) => {
    const attemptPath = /^\/actions\/runs\/71\/attempts\/(\d+)$/u.exec(path);
    if (attemptPath) return { ...run, run_attempt: Number(attemptPath[1]) };
    const proofPath = /^\/actions\/artifacts\/(7\d\d)(\/zip)?$/u.exec(path);
    if (proofPath) {
      const { metadata, bytes } = laneProof(Number(proofPath[1]) - 700);
      return proofPath[2] ? bytes : metadata;
    }
    const consumer = consumers.find(
      (c) => path === "/actions/artifacts/" + c.id,
    );
    if (consumer) return consumer;
    if (path === `/commits/${main.sha}/pulls?per_page=100`) return [pr];
    if (path === "/pulls/17") return pr;
    if (path.startsWith("/actions/workflows/ci.yml/runs?"))
      return { total_count: 1, workflow_runs: [run] };
    if (path === "/actions/runs/71/artifacts?per_page=100")
      return { total_count: 1, artifacts: [artifact] };
    const check = /^\/check-runs\/(\d+)(\/annotations\?.*)?$/u.exec(path);
    if (check) {
      const current = [...original, ...jobs].find(
        (job) => job.id === Number(check[1]),
      );
      if (!current) throw new Error("Missing check");
      const i = records.findIndex(
        ({ lane }) =>
          current.name === `Product / Qualify ${lane.os} / Node ${lane.node}`,
      );
      const uploads = [];
      if (i >= 0) {
        const { os, node } = records[i].lane;
        uploads.push(
          [`ci-lane-${os}-${node}`, qualification, laneProof(i).metadata],
          [`consumer-${os}-${node}`, qualification, consumers[i]],
        );
      } else if (current.name === "Product / Reference producer")
        uploads.push(["qualified-producer", qualification, transport]);
      else if (current.name === "CI / acceptance")
        uploads.push(["ci-proof", workflow, artifact]);
      return fixtureCheck(run, current, Boolean(check[2]), uploads);
    }
    if (path === "/actions/artifacts/501") return artifact;
    if (path === "/actions/artifacts/502")
      return { ...transport, expired: false, expires_at: artifact.expires_at };
    if (path === "/actions/runs/71/jobs?filter=latest&per_page=100")
      return { total_count: jobs.length, jobs };
    if (path === "/actions/runs/71/attempts/1/jobs?per_page=100")
      return { total_count: original.length, jobs: original };
    if (path === `/actions/runs/71/attempts/${attempt}/jobs?per_page=100`)
      return { total_count: jobs.length, jobs };
    const middle = /^\/actions\/runs\/71\/attempts\/(\d+)\/jobs\?/u.exec(path);
    if (middle && Number(middle[1]) < attempt)
      return {
        total_count: original.length,
        jobs: original.map((job) => ({
          ...job,
          run_attempt: Number(middle[1]),
        })),
      };
    if (path === "/actions/runs/71") return run;
    if (path === `/git/commits/${snapshot.commit}`)
      return {
        sha: snapshot.commit,
        tree: { sha: snapshot.tree },
        parents: snapshot.parents.map((sha) => ({ sha })),
      };
    throw new Error(`Unexpected fixture read ${path}`);
  };
  return {
    ctx,
    main,
    now,
    matrix,
    pr,
    run,
    jobs,
    artifact,
    hosts,
    consumers,
    records,
    needs,
    read,
  };
}

/** Synthetic standalone observations for reader tests. No installed qualification is claimed. */
export function standaloneReceipt(
  consumer,
  layout,
  entrySha256 = "7".repeat(64),
  coreSourceInputsSha256 = "d".repeat(64),
) {
  const scope = {
    kind: "selected-files",
    policy: "repository",
    completeRepositoryCheck: false,
  };
  const named = ["format", "--write", "--ndjson", "--", "authored.json"];
  const explicit = [
    "format",
    "--write",
    "--ndjson",
    "--root",
    "<data-root>",
    "--",
    "authored.json",
  ];
  const effect = {
    selectedPath: "authored.json",
    beforeSha256:
      "e219079b0814c3d9619e70029b6eed31413e59aa1200be0d51235e1d4e9bba03",
    afterSha256:
      "16787bd2de7f9ccc538b45dd7be86ec87e07d443eea47dd7539eca2a3b6b0590",
    peerSha256:
      "ee3bb016ee1b1e395152b5db18af8d7e785aa19a2ab541c9bd9d13dfa8a2a0f0",
    writtenPathCount: "1",
  };
  return {
    schemaVersion: 1,
    cohortVersion: contractCohort.cohortVersion,
    eventSchemaVersion: contractCohort.eventSchemaVersion,
    layout,
    sourceCommit: consumer.sourceCommit,
    archiveSha256: consumer.archiveSha256,
    installSource: consumer.installSource,
    generatedLockSha256: consumer.minimalCli.generatedLockSha256,
    node: consumer.node,
    npm: consumer.npm,
    platform: consumer.platform,
    nativeComponent: { ...consumer.nativeComponent },
    entry: { path: "src/cli.js", sha256: entrySha256 },
    coreSourceInputsSha256,
    defaultPolicySha256: consumer.minimalCli.defaultPolicySha256,
    policyInputsSha256: consumer.minimalCli.policyInputsSha256,
    observations: [
      ["direct-cwd", "data-root", named, null],
      ["direct-root", "standalone-cwd", explicit, null],
      [
        "npm-root",
        "installation",
        explicit,
        ["exec", "--offline", "--yes=false", "--", "json-quality", ...explicit],
      ],
    ].map(([route, cwd, args, npm]) => {
      const requestId =
        "packed-standalone-" +
        createHash("sha256")
          .update(
            encodeNativeControl([
              "installed-qualification-v1",
              consumer.sourceCommit,
              consumer.archiveSha256,
              consumer.installSource,
              layout,
              consumer.platform,
              consumer.node,
              consumer.npm,
              "standalone-" + route,
            ]),
          )
          .digest("hex");
      const argv = [
        ...args.slice(0, -2),
        "--request-id",
        requestId,
        ...args.slice(-2),
      ];
      const npmArgv = npm ? [...npm.slice(0, 5), ...argv] : null;
      return {
        route,
        cwd,
        argv,
        npmArgv,
        exitCode: 0,
        stderrBytes: 0,
        dataRoot: "data-root",
        nodeVersion: consumer.node,
        gitAvailable: false,
        gitStarts: 0,
        processStarts: 0,
        workerStarts: 0,
        dataDirectoryReads: 0,
        replacements: ["authored.json"],
        operation: "format",
        selectionBasis: "named",
        selectedPathCount: "1",
        changedPathCount: "1",
        peerBodyOpens: 0,
        targetBodyOpens: 1,
        entrySha256,
        manifestSha256: consumer.nativeComponent.manifestSha256,
        coreSourceInputsSha256,
        scope: { ...scope },
        terminal: "write-terminal",
        requestId,
        effects: { ...effect },
      };
    }),
  };
}

function withStandaloneReceipt(consumer, layout, nativeSourceInputsSha256) {
  const result = {
    ...consumer,
    standaloneCli: standaloneReceipt(
      consumer,
      layout,
      undefined,
      nativeSourceInputsSha256[consumer.nativeComponent.platform],
    ),
  };
  return { ...result, immutableGit: installedGitFixture(result, layout) };
}

/** Actions-shaped check and annotation responses, independent of the notice encoder. */
export function fixtureCheck(run, job, annotations, uploads) {
  if (!annotations)
    return {
      id: job.id,
      app: { id: 15368 },
      check_suite: { id: run.check_suite_id },
      head_sha: run.head_sha,
      details_url: `https://github.com/${repository}/actions/runs/${run.id}/job/${job.id}`,
      status: "completed",
      conclusion: "success",
      output: { annotations_count: uploads.length },
    };
  return uploads.map(([role, path, artifact]) => ({
    title: "json-quality-native-artifact-v1",
    annotation_level: "notice",
    path,
    start_line: 1,
    end_line: 1,
    message: JSON.stringify({
      artifactDigest: artifact.digest,
      artifactId: artifact.id,
      attempt: job.run_attempt,
      checkRunId: job.id,
      role,
      runId: run.id,
    }),
  }));
}
