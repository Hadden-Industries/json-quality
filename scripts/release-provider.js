// SPDX-License-Identifier: AGPL-3.0-only
/** Thin native GitHub reader; pagination completeness is an admission requirement. */
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { native, budgets } from "./qualification-process.js";
import { releaseCommit } from "./release-promotion-evidence.js";
import { recoveryArtifactNames } from "./release-records.js";
import {
  verifyArchiveObserver,
  verifyArchiveObservation,
  verifyArchiveAcquisitionFailure,
} from "./archive-observation-contract.js";
import {
  readPromotionTransfer,
  restorePromotionTransfer,
  verifyRetainedTransfer,
} from "./promotion-transfer.js";
import {
  cancelledBeforeAssignment,
  sameJobExecution,
} from "./github-job-execution.js";
import {
  packageName,
  legacyPackageNames,
  repository,
} from "./release-identity.js";
import { verifyOwnerTagSignature } from "./release-signing.js";
import { npmLabelOperation } from "./npm-availability.js";
import {
  currentWriterRun,
  readWriterArtifactReceipt,
  verifyWriterArtifactReceipt,
} from "./writer-artifact-receipt.js";
import {
  legacyClosure,
  readWriterReservations,
  verifyWriterReservations,
} from "./release-writer-reservations.js";
import {
  stagePartPath,
  verifyStagePredecessors,
} from "./release-stage-payload.js";
import {
  ubuntuRunner,
  windowsRunner,
  verifyMatrixRunner,
} from "./runner-policy.js";
import {
  regularBytes,
  save,
  jsonBytes,
  sha256,
  workflows,
  effectJournal,
  readJson,
  archiveJobNames,
  verifyRun,
  skippedNativePublicJobName,
  retainedRecoveries,
  releaseTransportMaximumBytes,
  validVersion,
} from "./release-contract.js";
export { evidenceIndex, sealBundle } from "./release-records.js";

/** Native mutations remain one-shot; only their time budget follows the payload. */
export function gh(args, options = {}, invoke = native) {
  let timeout = budgets.read;
  if (args[0] === "release" && args[1] === "upload") timeout = budgets.upload;
  if (args[0] === "release" && args[1] === "download")
    timeout = budgets.collection;
  return invoke("gh", args, { timeout, ...options });
}
export const api = (path, args = [], { deadline } = {}) => {
  const remaining =
    deadline === undefined
      ? budgets.read
      : Math.floor(deadline - performance.now());
  if (remaining <= 0)
    throw Object.assign(
      new Error("GitHub completion observation deadline exhausted"),
      { code: "ETIMEDOUT" },
    );
  try {
    return JSON.parse(
      native(
        process.execPath,
        [
          fileURLToPath(new URL("./github-evidence.js", import.meta.url)),
          `/${path}`,
          ...(args.includes("--paginate") ? ["--paginate"] : []),
          ...(args.includes("Accept: application/sarif+json")
            ? ["--sarif"]
            : []),
        ],
        {
          timeout: Math.min(budgets.read, remaining),
          phase: "github-evidence-read",
          env: {
            ...process.env,
            ...(deadline === undefined
              ? {}
              : {
                  JSON_QUALITY_READ_DEADLINE_MS: String(Date.now() + remaining),
                }),
          },
        },
      ),
    );
  } catch (error) {
    const line = String(error.stderr ?? "")
      .trim()
      .split("\n")
      .at(-1);
    try {
      Object.assign(error, JSON.parse(line).githubEvidenceError);
    } catch {
      /* Preserve the original native failure. */
    }
    throw error;
  }
};
export function optionalApi(path, options) {
  try {
    return api(path, [], options);
  } catch (error) {
    if (error.httpStatus === 404) return null;
    let response;
    try {
      response = JSON.parse(error.stdout);
    } catch {
      throw error;
    }
    if (String(response.status) === "404" && response.message === "Not Found")
      return null;
    throw error;
  }
}
export function id(value) {
  assert.match(String(value), /^[1-9]\d{0,15}$/u);
  return String(value);
}
export function pages(path, key) {
  const result = api(path, ["--paginate", "--slurp"]);
  assert.ok(Array.isArray(result) && result.length && result.length <= 100);
  const values = key ? result.flatMap((page) => page[key]) : result.flat();
  assert.ok(values.length <= 10000);
  if (key) {
    assert.equal(
      result[0].total_count,
      values.length,
      "Incomplete native pagination",
    );
    assert.ok(
      result.every((page) => page.total_count === result[0].total_count),
    );
    assert.equal(
      new Set(values.map((item) => item.id)).size,
      values.length,
      "Duplicate native page entries",
    );
  }
  return values;
}
export function provider(runId, attempt) {
  const run = api(`actions/runs/${id(runId)}/attempts/${id(attempt)}`);
  assert.equal(String(run.id), String(runId));
  assert.equal(String(run.run_attempt), String(attempt));
  const jobs = pages(
    `actions/runs/${id(runId)}/attempts/${id(attempt)}/jobs?per_page=100`,
    "jobs",
  );
  return { run, jobs: { total_count: jobs.length, jobs } };
}
/** Recover original artifact-producing attempts, never mutable latest labels. */
export function producingAttempt(
  observed,
  name,
  read = provider,
  cache = new Map(),
) {
  return originalJobAttempt(observed, name, read, cache);
}
/** Failed writers still have an original execution and retained unknown-effect evidence. */
export function effectAttempt(
  observed,
  name,
  read = provider,
  cache = new Map(),
) {
  return originalJobAttempt(observed, name, read, cache, {
    requireSuccess: false,
  });
}
function originalJobAttempt(
  observed,
  name,
  read,
  cache,
  { requireSuccess = true, maximumAttempts = 8 } = {},
) {
  const { run, jobs } = observed;
  assert.ok(
    run.run_attempt >= 1 && run.run_attempt <= maximumAttempts,
    "Producing-attempt lookup bound exceeded",
  );
  const current = jobs.jobs.find((job) => job.name === name);
  assert.equal(current?.status, "completed");
  if (requireSuccess) assert.equal(current?.conclusion, "success");
  else
    assert.ok(
      ["success", "failure", "cancelled", "timed_out"].includes(
        current?.conclusion,
      ),
    );
  for (let attempt = 1; attempt <= run.run_attempt; attempt++) {
    if (!cache.has(attempt)) cache.set(attempt, read(run.id, attempt));
    const original = cache.get(attempt);
    assert.equal(original.run.id, run.id);
    assert.equal(original.run.run_attempt, attempt);
    assert.equal(original.run.head_sha, run.head_sha);
    assert.equal(original.jobs.total_count, original.jobs.jobs.length);
    assert.equal(
      new Set(original.jobs.jobs.map((job) => job.name)).size,
      original.jobs.jobs.length,
    );
    assert.ok(
      original.jobs.jobs.every(
        (job) =>
          job.run_id === run.id &&
          job.head_sha === run.head_sha &&
          job.run_attempt === attempt,
      ),
    );
    const found = original.jobs.jobs.find((job) => job.name === name);
    if (!found || found.conclusion === "skipped") continue;
    // A successful checkpoint can follow cancellation before scheduling.
    // Effect recovery must still account for every failed writer attempt.
    if (
      (requireSuccess ||
        (name === "complete" &&
          run.path === ".github/workflows/github-release.yml")) &&
      cancelledBeforeAssignment(found)
    )
      continue;
    if (sameJobExecution(found, current)) {
      assert.equal(found.status, "completed");
      assert.equal(found.conclusion, current.conclusion);
      return attempt;
    }
  }
  throw new Error("Original artifact-producing execution unavailable");
}
export const artifactUnavailable = (error) =>
  error?.code === "RELEASE_ARTIFACT_UNAVAILABLE" ||
  [404, 410].includes(error?.httpStatus);

function unavailableArtifact(message) {
  throw Object.assign(new Error(message), {
    code: "RELEASE_ARTIFACT_UNAVAILABLE",
  });
}

function writerReceipt(observed, name, retained, readLog, activeArchive) {
  const [, phase, service] = /^archive-observation-\d+$/u.test(name)
    ? [name, "archive", "complete"]
    : (/^effect-(stage|archive|promote)(?:-(npm|github))?-\d+$/u.exec(name) ??
      []);
  if (!phase || !currentWriterRun(phase, observed.run)) return null;
  writerInventory({ ...observed, phase }, activeArchive);
  const { run } = observed;
  assert.equal(run.head_branch, "main");
  assert.equal(run.head_repository.full_name, repository);
  const job = observed.jobs.jobs.find(
    (entry) => entry.name === (service ?? phase),
  );
  assert.ok(job, "Original writer job is absent");
  if (retained) {
    assert.equal(retained.jobId, job.id);
    verifyWriterArtifactReceipt(retained.receipt, run, job, name);
  }
  let receipt;
  try {
    receipt = readWriterArtifactReceipt(readLog(job.id), run, job, name);
  } catch (error) {
    if (!retained || !artifactUnavailable(error)) throw error;
    return retained;
  }
  const bound = { jobId: job.id, receipt };
  if (retained)
    assert.deepEqual(
      bound,
      retained,
      "Signed upload receipt conflicts with original log",
    );
  return bound;
}

export function download(runId, attempt, name, root, readers = {}) {
  const list = readers.pages ?? pages,
    read = readers.api ?? api;
  const deadline = performance.now() + budgets.collection;
  assert.match(name, /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,200}$/u);
  const run =
    readers.observed?.run ??
    read(`actions/runs/${id(runId)}`, [], { deadline });
  const observe = readers.provider ?? provider;
  const writer = /^archive-observation-\d+$/u.test(name)
    ? [name, "archive", "complete"]
    : /^effect-(stage|archive|promote)(?:-(?:npm|github))?-\d+$/u.exec(name);
  const bound =
    writer && (!readers.api || run.workflow_id)
      ? writerReceipt(
          readers.observed ??
            (currentWriterRun(writer[1], run)
              ? observe(runId, attempt)
              : { run }),
          name,
          readers.writerReceipt,
          readers.jobLog ??
            ((jobId) =>
              readArtifactBinary(
                `actions/jobs/${id(jobId)}/logs`,
                16 * 1024 * 1024,
                deadline,
              )),
          readers.activeArchive,
        )
      : null;
  const ref = readers.promotionReference;
  if (ref) {
    assert.equal(run.id, Number(runId));
    assert.equal(run.run_attempt, ref.attempt);
    assert.equal(ref.attempt, Number(attempt));
    if (bound) assert.equal(bound.receipt.id, ref.id);
  }
  const selectedId = bound?.receipt.id ?? ref?.id;
  const artifacts = selectedId
    ? [read(`actions/artifacts/${id(selectedId)}`, [], { deadline })]
    : (readers.listedArtifacts ??
      list(`actions/runs/${id(runId)}/artifacts?per_page=100`, "artifacts"));
  const names = recoveryArtifactNames(name);
  const matches = artifacts.filter((item) => names.includes(item.name));
  if (!matches.length && !bound && !ref)
    unavailableArtifact("Missing native artifact");
  assert.ok(
    matches.length > 0 && matches.length <= 3,
    "Ambiguous or substituted native artifact",
  );
  assert.equal(
    new Set(matches.map((item) => item.digest)).size,
    1,
    "Conflicting native artifact candidates",
  );
  const assertReceipt = (artifact) => {
    if (ref) {
      assert.equal(artifact.id, ref.id);
      assert.equal(artifact.digest, ref.digest);
      assert.ok(
        names.includes(artifact.name),
        "Unexpected promotion predecessor name",
      );
      assert.equal(artifact.workflow_run.id, run.id);
      assert.equal(artifact.workflow_run.head_sha, run.head_sha);
    }
    if (!bound) return;
    const receipt = bound.receipt;
    assert.equal(artifact.id, receipt.id);
    assert.equal(artifact.name, receipt.name);
    assert.equal(artifact.digest, receipt.digest);
    assert.equal(artifact.size_in_bytes, receipt.size);
    assert.equal(artifact.workflow_run.id, receipt.run);
    assert.equal(artifact.workflow_run.repository_id, receipt.repositoryId);
    assert.equal(
      artifact.workflow_run.head_repository_id,
      receipt.headRepositoryId,
    );
    assert.equal(artifact.workflow_run.head_sha, receipt.controller);
  };
  if (bound || ref) assertReceipt(matches[0]);
  const artifact = matches
    .filter((item) => !item.expired)
    .sort((a, b) => a.id - b.id)[0];
  if (!artifact) unavailableArtifact("Expired native artifact");
  assert.equal(artifact.expired, false);
  assert.match(artifact.digest, /^sha256:[a-f0-9]{64}$/u);
  assert.equal(artifact.workflow_run.id, Number(runId));
  assert.equal(artifact.workflow_run.head_sha, run.head_sha);
  const zip = readers.bytes
    ? readers.bytes(artifact.id)
    : readArtifactBinary(
        `actions/artifacts/${id(artifact.id)}/zip`,
        releaseTransportMaximumBytes,
        deadline,
      );
  assert.ok(
    zip.length <= releaseTransportMaximumBytes,
    "Release artifact transport exceeds bound",
  );
  assert.equal(
    `sha256:${sha256(zip)}`,
    artifact.digest,
    "Native artifact transport digest differs",
  );
  if (bound)
    assert.equal(zip.length, bound.receipt.size, "Native upload size differs");
  const retained = read(`actions/artifacts/${id(artifact.id)}`, [], {
    deadline,
  });
  assert.equal(retained.name, artifact.name);
  assert.equal(retained.digest, artifact.digest);
  assertReceipt(retained);
  if (retained.expired === true) unavailableArtifact("Expired native artifact");
  assert.equal(retained.expired, false);
  readers.retainZip?.(zip, { artifact, writerReceipt: bound });
  // Every machine-consumed artifact includes its attempt in its name.
  assert.ok(name.endsWith(`-${id(attempt)}`), "Unbound artifact attempt");
  const directory = join(root, `${runId}-${name}`);
  const archivePath = join(root, `${artifact.id}.zip`);
  writeFileSync(archivePath, zip, { flag: "wx" });
  extractReleaseArtifact(archivePath, directory, readers.extract);
  const service = /^effect-promote-(npm|github)-\d+$/u.exec(name)?.[1];
  const result = {
    directory,
    ...(service || name.startsWith("admitted-promote-")
      ? { artifact: retained }
      : {}),
    ...(bound ? { writerReceipt: bound } : {}),
    identity: {
      id: artifact.id,
      name: artifact.name,
      digest: artifact.digest,
      run: Number(runId),
      attempt: Number(attempt),
    },
  };
  if (service) {
    const record = readPromotionTransfer(directory, retained, service);
    if (record) {
      assert.equal(record.attempt, Number(attempt));
      const sources = readers.promotionSources ?? new Map();
      const resolve = (ref, role) => {
        if (sources.has(ref.id)) return sources.get(ref.id);
        const predecessor =
          role === "admit" ? "admitted-promote-" : "effect-promote-npm-";
        const source = download(
          runId,
          ref.attempt,
          predecessor + ref.attempt,
          mkdtempSync(join(root, "predecessor-")),
          {
            ...readers,
            observed: observe(runId, ref.attempt),
            promotionReference: ref,
            writerReceipt:
              role === "npm" ? readers.npmReceipt?.(ref.attempt) : undefined,
            retainZip: undefined,
            promotionSources: sources,
          },
        );
        assert.equal(source.identity.id, ref.id);
        sources.set(ref.id, source);
        return source;
      };
      result.directory = restorePromotionTransfer(
        result,
        record,
        resolve(record.admission, "admit"),
        record.npm ? resolve(record.npm, "npm") : undefined,
        directory + "-verified",
      );
      result.promotionTransfer = record;
    }
  }
  return result;
}

export function extractReleaseArtifact(archivePath, directory, extract) {
  mkdirSync(directory);
  (
    extract ??
    ((archivePath, directory, maximum) =>
      native(
        process.platform === "win32" ? "python" : "python3",
        [
          fileURLToPath(new URL("./extract-artifact.py", import.meta.url)),
          archivePath,
          directory,
          String(maximum),
        ],
        { timeout: budgets.collection, phase: "verified-artifact-extraction" },
      ))
  )(archivePath, directory, releaseTransportMaximumBytes);
}

export function readArtifactBinary(path, limit, deadline) {
  const remaining =
    deadline === undefined
      ? budgets.collection
      : Math.floor(deadline - performance.now());
  if (remaining <= 0)
    throw Object.assign(new Error("GitHub artifact read deadline exhausted"), {
      code: "ETIMEDOUT",
    });
  try {
    return native(
      process.execPath,
      [
        fileURLToPath(new URL("./github-evidence.js", import.meta.url)),
        `/${path}`,
        "--binary",
      ],
      {
        encoding: null,
        maxBuffer: limit,
        timeout: Math.min(budgets.collection, remaining),
        phase: "artifact-read",
        env: {
          ...process.env,
          JSON_QUALITY_ARTIFACT_MAXIMUM_BYTES: String(limit),
          ...(deadline === undefined
            ? {}
            : {
                JSON_QUALITY_READ_DEADLINE_MS: String(Date.now() + remaining),
              }),
        },
      },
    );
  } catch (error) {
    try {
      Object.assign(
        error,
        JSON.parse(String(error.stderr).trim().split("\n").at(-1))
          .githubEvidenceError,
      );
    } catch {
      /* Native execution errors keep their original classification. */
    }
    throw error;
  }
}
export function currentMain(env) {
  const ref = api("git/ref/heads/main");
  assert.equal(ref.ref, "refs/heads/main");
  assert.equal(
    ref.object.sha,
    env.GITHUB_SHA,
    "Controller main advanced during execution",
  );
  return ref;
}
export function verifyEnvironment(environment, policies, name) {
  assert.equal(environment.name, name);
  assert.deepEqual(environment.deployment_branch_policy, {
    protected_branches: false,
    custom_branch_policies: true,
  });
  assert.equal(policies.total_count, 1);
  assert.equal(policies.branch_policies.length, 1);
  assert.equal(policies.branch_policies[0].name, "main");
  assert.equal(policies.branch_policies[0].type, "branch");
}
export function checkEnvironment(name) {
  assert.ok(
    [
      "npm-publication",
      "github-archival",
      "npm-promotion",
      "github-release",
    ].includes(name),
  );
  const environment = api(`environments/${name}`),
    policies = api(`environments/${name}/deployment-branch-policies`);
  verifyEnvironment(environment, policies, name);
  return { environment, policies };
}
export function verifyTag(reference, annotation, release) {
  assert.equal(reference.ref, `refs/tags/v${release.version}`);
  assert.equal(reference.object.type, "tag");
  assert.equal(annotation.sha, reference.object.sha);
  assert.equal(annotation.tag, `v${release.version}`);
  assert.equal(annotation.object.type, "commit");
  assert.equal(annotation.object.sha, releaseCommit(release));
  assert.equal(annotation.verification?.verified, true);
  assert.equal(annotation.verification.reason, "valid");
}
export function signedTag(release, { deadline } = {}) {
  const reference = api(`git/ref/tags/v${release.version}`, [], { deadline });
  assert.equal(reference.object.type, "tag");
  assert.match(reference.object.sha, /^[a-f0-9]{40}$/u);
  const annotation = api(`git/tags/${reference.object.sha}`, [], { deadline });
  verifyTag(reference, annotation, release);
  verifyOwnerTagSignature(
    `v${release.version}`,
    annotation.sha,
    releaseCommit(release),
    { deadline },
  );
  return { reference, annotation };
}
export function decisionAsset(release, name, directory) {
  assert.ok(
    [
      "release-review.json",
      "release-acceptance.json",
      "release-restoration.json",
    ].includes(name),
  );
  gh([
    "release",
    "download",
    `v${release.version}`,
    "--repo",
    repository,
    "--pattern",
    name,
    "--dir",
    directory,
  ]);
  return regularBytes(join(directory, name));
}
const effectStep = "Apply admitted release effect";
/** Authenticate absence as strictly as a possible write, including retained history. */
function writerInventory(entry, activeArchive = false) {
  const { run, jobs } = entry;
  const phase =
    entry.phase ??
    Object.keys(workflows).find(
      (name) => run.path === `.github/workflows/${workflows[name]}`,
    );
  assert.ok(["stage", "archive", "promote"].includes(phase));
  assert.equal(run.repository.full_name, repository);
  assert.equal(run.path, `.github/workflows/${workflows[phase]}`);
  assert.equal(run.event, "workflow_dispatch");
  assert.match(run.head_sha, /^[a-f0-9]{40}$/u);
  id(run.id);
  assert.ok(
    Number.isSafeInteger(run.run_attempt) &&
      run.run_attempt > 0 &&
      run.run_attempt <= 100,
  );
  if (activeArchive) {
    assert.equal(phase, "archive");
    assert.equal(run.status, "in_progress");
    assert.equal(run.conclusion, null);
  } else
    assert.equal(
      run.status,
      "completed",
      "Another live release producer exists",
    );
  assert.ok(Array.isArray(jobs.jobs) && jobs.jobs.length <= 10000);
  assert.equal(
    jobs.total_count,
    jobs.jobs.length,
    "Incomplete writer job inventory",
  );
  assert.equal(
    new Set(jobs.jobs.map((job) => job.id)).size,
    jobs.jobs.length,
    "Duplicate writer job IDs",
  );
  assert.equal(
    new Set(jobs.jobs.map((job) => job.name)).size,
    jobs.jobs.length,
    "Duplicate writer job names",
  );
  const services =
    phase === "promote" &&
    jobs.jobs.some((job) => ["npm", "github", "complete"].includes(job.name))
      ? ["npm", "github"]
      : [null];
  const allowed = services[0]
    ? ["admit", "npm", "github", "complete"]
    : [
        "admit",
        phase,
        ...(phase === "archive" ? archiveJobNames(run).slice(2) : []),
        ...(phase === "stage"
          ? [
              "native-public",
              skippedNativePublicJobName,
              ...writerNativeLanes(run).map(
                (lane) => `native-public (${lane})`,
              ),
            ]
          : []),
      ];
  if (phase === "archive" && (activeArchive || run.conclusion === "success")) {
    assert.deepEqual(
      jobs.jobs.map((job) => job.name).sort(),
      [...allowed].sort(),
      "Incomplete archive job inventory",
    );
    for (const job of jobs.jobs)
      if (!activeArchive || job.name !== "complete")
        assert.equal(job.conclusion, "success");
  }
  for (const job of jobs.jobs) {
    id(job.id);
    assert.ok(allowed.includes(job.name), "Unexpected writer job");
    if (job.name === skippedNativePublicJobName)
      assert.equal(job.conclusion, "skipped");
    if (phase === "stage" && job.name.startsWith("native-public ("))
      verifyMatrixRunner(
        job,
        writerNativeLanes(run).find(
          (os) => job.name === `native-public (${os})`,
        ),
        Boolean(run.workflow_id && currentWriterRun("stage", run)),
      );
    assert.equal(job.run_id, run.id);
    assert.equal(job.run_attempt, run.run_attempt);
    assert.equal(job.head_sha, run.head_sha);
    if (activeArchive && job.name === "complete") {
      assert.equal(job.status, "in_progress");
      assert.equal(job.conclusion, null);
    } else
      assert.equal(job.status, "completed", "Writer execution is unresolved");
  }
  return { phase, services };
}

const stageRunnerPolicies = new Map();
function writerNativeLanes(run) {
  if (!run.workflow_id) return ["ubuntu-26.04", "windows-2025"];
  if (!stageRunnerPolicies.has(run.head_sha)) {
    const source = api(`contents/assets/node-support.json?ref=${run.head_sha}`);
    assert.equal(source.path, "assets/node-support.json");
    assert.equal(source.encoding, "base64");
    const policy = JSON.parse(Buffer.from(source.content, "base64"));
    stageRunnerPolicies.set(run.head_sha, [
      ubuntuRunner(policy),
      windowsRunner(policy),
    ]);
  }
  return stageRunnerPolicies.get(run.head_sha);
}
export function writerEffect(entry) {
  const { phase, services } = writerInventory(entry);
  assert.ok(
    services.includes(entry.service ?? null),
    "Writer service differs from native history",
  );
  const job = entry.jobs.jobs.find(
    (job) => job.name === (entry.service ?? phase),
  );
  // A complete inventory can prove the writer was never created.
  if (!job) return null;
  const steps = job.steps?.filter((step) => step.name === effectStep);
  if (job.conclusion === "skipped") {
    assert.ok(
      (steps ?? []).every(
        (step) => step.status === "completed" && step.conclusion === "skipped",
      ),
      "Skipped writer contains a possible write",
    );
    return null;
  }
  assert.ok(
    ["success", "failure", "cancelled", "timed_out"].includes(job.conclusion),
    "Writer outcome is unresolved",
  );
  assert.equal(
    steps?.length,
    1,
    "Writer effect history is unavailable or ambiguous",
  );
  const step = steps[0];
  assert.equal(step.status, "completed", "Writer effect is unresolved");
  if (step.conclusion === "skipped") return null;
  assert.equal(
    entry.run.head_branch,
    "main",
    "Possible writer effect is outside main",
  );
  assert.ok(
    ["success", "failure", "cancelled", "timed_out"].includes(step.conclusion),
    "Writer effect outcome is unresolved",
  );
  const started = Date.parse(step.started_at),
    completed = Date.parse(step.completed_at);
  assert.ok(
    Number.isFinite(started) &&
      Number.isFinite(completed) &&
      completed >= started,
    "Writer effect execution times are unavailable",
  );
  return { job, step };
}

/** A complete job list alone cannot account for both original promotion writers. */
export function verifyDeletedWriterRoles(phase, runId, retained) {
  const rows = retained.filter(
    (record) => record.phase === phase && String(record.run) === String(runId),
  );
  const attempts = new Map(
    rows.map(({ provider }) => [provider.run.run_attempt, provider]),
  );
  for (const observed of attempts.values()) {
    const { services } = writerInventory({ ...observed, phase });
    for (const service of services) {
      if (!writerEffect({ ...observed, phase, service: service ?? undefined }))
        continue;
      const origin = originalJobAttempt(
        observed,
        service ?? phase,
        () => assert.fail("Signed inventory omits an original writer attempt"),
        attempts,
        { requireSuccess: false, maximumAttempts: 100 },
      );
      assert.ok(
        rows.some(
          (record) =>
            Number(record.attempt) === origin &&
            record.service === (service ?? undefined),
        ),
        "Signed inventory omits an original writer role",
      );
    }
  }
}
// Serialized version claims never authorize omission. Bind derived subjects to
// the original bytes and exact live entry admitted by this native collector.
const historySubjects = new WeakMap();

/** An interrupted writer may identify the immutable release only in the
 * verification saved inside its journal callback. Preserve that file exactly,
 * or record its observed absence separately from legacy history. */
export function verifyArchiveCapture(entry) {
  const { run, operationEvidence, archiveVerificationSha256: digest } = entry;
  assert.equal(entry.phase, "archive");
  const name = `archive-verification-${run.id}-${run.run_attempt}.json`;
  const encoded = operationEvidence?.[name];
  if (digest === null) {
    assert.equal(encoded, undefined, "Unbound archive verification");
    assert.equal(entry.archiveAdmission, undefined);
    return;
  }
  assert.match(digest, /^[a-f0-9]{64}$/u);
  assert.ok(
    typeof encoded === "string" && encoded,
    "Missing signed archive verification",
  );
  const bytes = Buffer.from(encoded, "base64");
  assert.equal(bytes.toString("base64"), encoded);
  assert.equal(sha256(bytes), digest, "Changed signed archive verification");
  const proof = JSON.parse(bytes);
  const admitted = entry.archiveAdmission;
  assert.equal(proof.schemaVersion, 1);
  assert.ok(Number.isSafeInteger(proof.releaseId) && proof.releaseId > 0);
  assert.equal(admitted.run, String(run.id));
  assert.equal(admitted.controller, run.head_sha);
  assert.match(admitted.attempt, /^[1-9]\d{0,15}$/u);
  assert.ok(Number(admitted.attempt) <= run.run_attempt);
  assert.match(admitted.receiptSha256, /^[a-f0-9]{64}$/u);
  assert.match(admitted.manifestSha256, /^[a-f0-9]{64}$/u);
  assert.equal(proof.admission.receiptSha256, admitted.receiptSha256);
  if (entry.archiveObservation) {
    const { subject } = entry.archiveObservation.receipt;
    assert.equal(subject.verificationSha256, digest);
    assert.equal(subject.releaseId, proof.releaseId);
    assert.equal(subject.manifestSha256, admitted.manifestSha256);
  }
}

function restoreHistory(entry, record) {
  assert.equal(record.phase, entry.phase);
  assert.equal(record.service, entry.service);
  assert.equal(String(record.run), String(entry.run.id));
  assert.equal(String(record.attempt), String(entry.run.run_attempt));
  assert.equal(record.controller, entry.run.head_sha);
  if (record.availability) entry.availability = record.availability;
  if (record.journal) {
    entry.journal = Buffer.from(record.journal, "base64");
    assert.equal(entry.journal.toString("base64"), record.journal);
  }
  if (record.noEffect) entry.noEffect = record.noEffect;
  if (record.acknowledgements) entry.acknowledgements = record.acknowledgements;
  if (record.archiveAcquisitionFailure) {
    assert.ok(!record.archiveObservation && !entry.archiveObservation);
    verifyArchiveAcquisitionFailure(entry, record.archiveAcquisitionFailure);
    entry.archiveAcquisitionFailure = record.archiveAcquisitionFailure;
  }
  if (record.archiveObservation) {
    assert.ok(!entry.archiveAcquisitionFailure);
    verifyArchiveObservation(entry, record.archiveObservation);
    if (record.writerReceipt)
      assert.deepEqual(
        record.archiveObservation.receipt.writerReceipt,
        record.writerReceipt,
      );
    entry.archiveObservation = record.archiveObservation;
  }
  if (record.operationEvidence)
    entry.operationEvidence = record.operationEvidence;
  if (Object.hasOwn(record, "archiveVerificationSha256")) {
    entry.archiveVerificationSha256 = record.archiveVerificationSha256;
    if (record.archiveAdmission)
      entry.archiveAdmission = record.archiveAdmission;
    verifyArchiveCapture(entry);
  }
  if (record.settlements) entry.settlements = record.settlements;
  if (record.writerReceipt) entry.writerReceipt = record.writerReceipt;
  if (record.promotionTransfer) {
    entry.promotionTransfer = record.promotionTransfer;
    verifyRetainedTransfer(entry);
  }
  if (record.originalAttempt !== undefined)
    entry.originalAttempt = record.originalAttempt;
  return entry;
}

function admitHistorySubject(entry, retainedRecord) {
  if (entry.phase === "promote" || !entry.journal?.length) return;
  assert.ok(
    !entry.noEffect,
    "No-effect marker conflicts with a request journal",
  );
  const records = new TextDecoder("utf-8", { fatal: true })
    .decode(entry.journal)
    .trim()
    .split("\n")
    .map(JSON.parse);
  const intents = records.filter((_, index) => index % 2 === 0);
  // Legacy records without a complete original subject remain unclassified.
  if (
    intents.some((intent) =>
      ["version", "source", "manifestSha256", "integrity"].some(
        (key) => !Object.hasOwn(intent, key),
      ),
    )
  )
    return;
  const effect = writerEffect(entry);
  assert.ok(effect, "Subject evidence has no native writer effect");
  if (retainedRecord) {
    if (!retainedRecord.provider) return;
    const previous = {
      ...retainedRecord.provider,
      phase: entry.phase,
      service: entry.service,
    };
    for (const key of [
      "id",
      "run_attempt",
      "head_sha",
      "event",
      "path",
      "head_branch",
    ])
      assert.equal(
        previous.run[key],
        entry.run[key],
        "Retained writer identity changed",
      );
    const original = writerEffect(previous);
    assert.ok(
      original && sameJobExecution(original.job, effect.job),
      "Retained writer execution changed",
    );
    assert.equal(original.job.conclusion, effect.job.conclusion);
    assert.deepEqual(
      original.step,
      effect.step,
      "Retained writer step changed",
    );
  }
  const packages = new Set(legacyPackageNames);
  let subject;
  for (const [index, intent] of intents.entries()) {
    assert.equal(intent.state, "intent");
    assert.equal(intent.run, String(entry.run.id));
    assert.equal(intent.attempt, String(entry.run.run_attempt));
    assert.equal(intent.controller, entry.run.head_sha);
    assert.equal(intent.service, entry.service);
    assert.ok(packages.has(intent.package), "Unknown historical package");
    if (entry.phase === "stage")
      assert.ok(
        intent.operation === "stage" ||
          intent.operation === `stage:${intent.package}`,
      );
    else {
      assert.equal(entry.phase, "archive");
      assert.equal(intent.package, packageName);
      assert.ok(
        intent.operation === "archive" ||
          /^upload:.+$/u.test(intent.operation) ||
          intent.operation === "github-classification",
      );
    }
    validVersion(intent.version);
    assert.match(intent.source, /^[a-f0-9]{40}$/u);
    assert.match(intent.manifestSha256, /^[a-f0-9]{64}$/u);
    assert.match(intent.integrity, /^sha512-[A-Za-z0-9+/]+={0,2}$/u);
    const identity = {
      version: intent.version,
      source: intent.source,
      manifestSha256: intent.manifestSha256,
    };
    if (subject)
      assert.deepEqual(
        identity,
        subject,
        "Conflicting historical version subjects",
      );
    else subject = identity;
    const outcome = records[index * 2 + 1];
    if (outcome) {
      if (outcome.state === "request-not-sent")
        assert.equal(outcome.requestStarted, false);
      assert.ok(
        ["completed", "outcome-unknown", "request-not-sent"].includes(
          outcome.state,
        ),
      );
      assert.equal(
        outcome.intentSha256,
        sha256(Buffer.from(JSON.stringify(intent) + "\n")),
      );
    }
  }
  historySubjects.set(entry, {
    ...subject,
    sharedAvailability: intents.some(
      (intent) => intent.operation === "github-classification",
    ),
    journalSha256: sha256(entry.journal),
    identity: structuredClone({
      run: entry.run,
      jobs: entry.jobs,
      phase: entry.phase,
      service: entry.service,
      noEffect: entry.noEffect,
      availability: entry.availability,
      settlements: entry.settlements,
    }),
  });
}

function otherVersionHistory(entry, subject) {
  const admitted = historySubjects.get(entry);
  if (!admitted) return false;
  assert.equal(subject.package, packageName);
  validVersion(subject.version);
  assert.deepEqual(
    {
      run: entry.run,
      jobs: entry.jobs,
      phase: entry.phase,
      service: entry.service,
      noEffect: entry.noEffect,
      availability: entry.availability,
      settlements: entry.settlements,
    },
    admitted.identity,
    "Admitted historical writer changed",
  );
  assert.equal(
    sha256(entry.journal),
    admitted.journalSha256,
    "Admitted historical journal changed",
  );
  return admitted.version !== subject.version && !admitted.sharedAvailability;
}

/** A successful rerun of an observer may confirm a read-only recovery.
 * The earlier attempt remains failed and unrelated settlements stay out. */
function observedArchiveSettlements(history) {
  const confirmed = new Map();
  for (const later of history) {
    if (
      later.phase !== "archive" ||
      !later.originalAttempt ||
      later.run.conclusion !== "success" ||
      !later.archiveObservation
    )
      continue;
    const writers = history.filter(
      (entry) =>
        entry.phase === "archive" &&
        entry.run.id === later.run.id &&
        entry.run.run_attempt === later.originalAttempt,
    );
    assert.equal(writers.length, 1, "Missing original archive writer");
    const [writer] = writers;
    if (
      writer.run.conclusion === "success" ||
      !writer.noEffect ||
      !writer.settlements?.length
    )
      continue;
    assert.ok(!writer.journal?.length && !writer.originalAttempt);
    const origin = {
      run: String(writer.run.id),
      attempt: String(later.originalAttempt),
      controller: writer.run.head_sha,
    };
    const publication = later.archiveObservation.receipt.subject.publication;
    const subject = verifyArchiveObserver(
      writer,
      {
        phase: "archive-observer",
        provider: later,
        writerReceipt: writer.writerReceipt,
        archiveObservation: later.archiveObservation,
      },
      origin,
      { os: [] },
      publication,
    );
    assert.deepEqual(writer.noEffect, {
      schemaVersion: 1,
      state: "no-request",
      phase: "archive",
      ...origin,
      manifestSha256: subject.manifestSha256,
    });
    const originals = history.filter(
      (entry) =>
        entry.phase === "archive" &&
        String(entry.run.id) === publication.run &&
        String(entry.run.run_attempt) === publication.attempt,
    );
    assert.equal(originals.length, 1, "Missing original archive publication");
    const [original] = originals;
    assert.equal(original.run.head_sha, publication.controller);
    assert.equal(sha256(original.journal), subject.journalSha256);
    const matching = writer.settlements.filter(
      (record) =>
        record.phase === "archive" &&
        record.disposition === "complete-read-only" &&
        String(record.run) === publication.run &&
        String(record.attempt) === publication.attempt,
    );
    assert.equal(matching.length, 1, "Missing original archive settlement");
    const [record] = matching;
    assert.equal(record.owner, "maksymshostak");
    assert.equal(record.version, subject.version);
    assert.equal(record.manifestSha256, subject.manifestSha256);
    assert.equal(record.journalSha256, subject.journalSha256);
    const key = effectJournal("archive", publication);
    if (confirmed.has(key)) assert.deepEqual(confirmed.get(key), record);
    confirmed.set(key, record);
  }
  return [...confirmed.values()].map((record) => ({
    record,
    observed: undefined,
  }));
}

/** Successful authenticated controllers retain settlements across later dispatches. */
export function authenticatedHistoricalSettlements(history) {
  const settled = history.filter(
    (entry) => entry.settlements?.length && entry.run.conclusion === "success",
  );
  for (const entry of settled) {
    const native = entry.jobs.jobs.filter(
      (job) =>
        job.name === skippedNativePublicJobName ||
        job.name.startsWith("native-public"),
    );
    const stagePhase =
      entry.phase === "stage" && native.length
        ? native.every((job) => job.conclusion === "skipped")
          ? "natives"
          : "core"
        : undefined;
    const os = native.flatMap(
      (job) => /^native-public \(([^)]+)\)$/u.exec(job.name)?.[1] ?? [],
    );
    verifyRun(
      entry,
      entry.phase,
      entry.run.head_sha,
      { os },
      {
        historical: true,
        availability: entry.availability ?? "npm-and-github",
        stagePhase,
      },
    );
  }
  const direct = settled.flatMap((entry) =>
    entry.settlements.map((record) => {
      if (record.disposition === "supersede") {
        assert.equal(record.schemaVersion, 1);
        assert.equal(record.owner, "maksymshostak");
        assert.equal(record.phase, "stage");
        id(record.run);
        id(record.attempt);
        validVersion(record.version);
        for (const key of ["journalSha256", "manifestSha256", "reviewSha256"])
          assert.match(record[key], /^[a-f0-9]{64}$/u);
        assert.ok(
          Number.isFinite(Date.parse(record.acceptedAt)) &&
            record.rationale?.trim().length >= 20,
        );
      }
      return {
        record,
        observed:
          record.disposition === "supersede"
            ? { state: "superseded-family-reconciled" }
            : undefined,
      };
    }),
  );
  return [...direct, ...observedArchiveSettlements(history)];
}

export function verifyEffectHistory(
  history,
  current,
  subject,
  recovery = null,
) {
  const scoped = history.filter((entry) => {
    assert.equal(entry.run.repository.full_name, repository);
    for (const value of [entry.run.id, entry.run.run_attempt]) id(value);
    assert.ok(
      !(
        String(entry.run.id) === String(current.run) &&
        String(entry.run.run_attempt) === String(current.attempt)
      ),
      "Current attempt included as history",
    );
    return !otherVersionHistory(entry, subject);
  });
  const evidence = [];
  const reconciliations = [
    ...(recovery?.entries ?? []),
    ...authenticatedHistoricalSettlements(history),
  ];
  for (const entry of scoped) {
    const effect = writerEffect(entry);
    if (!effect) continue;
    if (entry.originalAttempt !== undefined) {
      assert.ok(
        Number.isSafeInteger(entry.originalAttempt) &&
          entry.originalAttempt > 0 &&
          entry.originalAttempt < entry.run.run_attempt,
      );
      const originals = history.filter(
        (record) =>
          record.phase === entry.phase &&
          record.service === entry.service &&
          record.run.id === entry.run.id &&
          record.run.run_attempt === entry.originalAttempt,
      );
      assert.equal(originals.length, 1, "Missing original retained writer");
      const [original] = originals;
      assert.equal(original.originalAttempt, undefined);
      const originalEffect = writerEffect(original);
      assert.ok(
        originalEffect && sameJobExecution(originalEffect.job, effect.job),
        "Retained writer execution differs from its claimed origin",
      );
      assert.deepEqual(originalEffect.step, effect.step);
      assert.ok(!entry.journal && !entry.noEffect && !entry.writerReceipt);
      continue;
    }
    if (entry.noEffect) {
      assert.equal(entry.noEffect.schemaVersion, 1);
      assert.equal(entry.noEffect.state, "no-request");
      assert.equal(entry.noEffect.service, entry.service);
      assert.equal(entry.noEffect.run, String(entry.run.id));
      assert.equal(entry.noEffect.attempt, String(entry.run.run_attempt));
      assert.equal(entry.noEffect.controller, entry.run.head_sha);
      assert.equal(
        entry.run.path,
        `.github/workflows/${workflows[entry.noEffect.phase]}`,
      );
      assert.ok(
        !entry.journal?.length,
        "No-effect marker conflicts with a request journal",
      );
      continue;
    }
    assert.ok(
      entry.journal,
      "A previous effect has no durable outcome; reconcile before continuing",
    );
    const records = entry.journal
      .toString("utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const recoveredJournal = reconciliations.some(
      ({ record }) =>
        String(record.run) === String(entry.run.id) &&
        String(record.attempt) === String(entry.run.run_attempt) &&
        record.journalSha256 === sha256(entry.journal),
    );
    assert.ok(
      records.length > 0 && (records.length % 2 === 0 || recoveredJournal),
      "Unknown/incomplete prior effect",
    );
    for (let index = 0; index < records.length; index += 2) {
      const [intent, outcome] = records.slice(index, index + 2);
      if (outcome?.state === "request-not-sent")
        assert.equal(outcome.requestStarted, false);
      assert.equal(intent.state, "intent");
      const observedRecovery = reconciliations.some(
        ({ record }) =>
          String(record.run) === String(entry.run.id) &&
          String(record.attempt) === String(entry.run.run_attempt) &&
          record.journalSha256 === sha256(entry.journal),
      );
      assert.ok(
        ["completed", "request-not-sent"].includes(outcome?.state) ||
          ((!outcome || outcome.state === "outcome-unknown") &&
            observedRecovery),
        "Unknown prior effect outcome",
      );
      assert.equal(intent.run, String(entry.run.id));
      assert.equal(intent.attempt, String(entry.run.run_attempt));
      assert.equal(intent.controller, entry.run.head_sha);
      assert.equal(intent.service, entry.service);
      if (entry.service) {
        assert.equal(intent.schemaVersion, 2);
        assert.ok(
          intent.operation === "completion-readback" ||
            intent.operation === `${entry.service}-latest` ||
            (entry.service === "npm" &&
              intent.guard?.family &&
              intent.operation ===
                npmLabelOperation(intent.guard.family, intent.package) &&
              intent.guard?.family?.operationId === intent.guard?.operationId),
        );
      }
      for (const { record } of reconciliations.filter(
        ({ record }) =>
          String(record.run) === intent.run &&
          String(record.attempt) === intent.attempt &&
          record.journalSha256 === sha256(entry.journal),
      )) {
        assert.equal(record.owner, "maksymshostak");
        assert.equal(record.manifestSha256, intent.manifestSha256);
        assert.equal(record.version, intent.version);
        assert.equal(
          entry.run.path,
          `.github/workflows/${workflows[record.phase]}`,
        );
      }
      assert.equal(
        outcome?.intentSha256 ??
          sha256(Buffer.from(JSON.stringify(intent) + "\n")),
        sha256(Buffer.from(JSON.stringify(intent) + "\n")),
      );
      if (
        [
          subject.package,
          ...(subject.platformArchives ?? []).map((entry) => entry.package),
        ].includes(intent.package) &&
        intent.version === subject.version
      )
        if (outcome?.state !== "request-not-sent")
          evidence.push({ intent, outcome });
    }
  }
  return evidence;
}
/** Inspect every prior attempt of all writers, not merely the latest successful run. */
const historyTargetReaders = new WeakMap();
const historyWriterClosures = new WeakMap();
export function historyTargetDescriptors(record) {
  return [
    ...(record.qualifiedTargets ?? []).map((target) => ({
      version: target.version,
      manifestSha256: target.manifestSha256,
      releaseId: target.release.id,
    })),
    ...(record.qualifiedTargetRefs ?? []),
  ];
}
/** Resolve only a selected digest-derived file under the already verified signed commit. */
const historyTargetBytes = new WeakMap();

/** Exact authenticated sidecar representation for lossless checkpoint renewal. */
export function originalHistoryTargetBytes(record) {
  const bytes = historyTargetBytes.get(record);
  return bytes && Buffer.from(bytes);
}

export function readHistoryTarget(record, expected) {
  const source = historyTargetReaders.get(record);
  assert.ok(
    source,
    "Target qualification requires an authenticated signed history reader",
  );
  assert.deepEqual(
    historyTargetDescriptors(record),
    source.descriptors,
    "Authenticated target index changed",
  );
  const inline = record.qualifiedTargets?.find(
    (target) =>
      target.version === expected.version &&
      target.manifestSha256 === expected.manifestSha256 &&
      target.release.id === expected.releaseId,
  );
  if (inline) {
    assert.equal(
      sha256(Buffer.from(JSON.stringify(inline))),
      source.inlineDigests.get(inline.manifestSha256),
      "Authenticated inline target changed",
    );
    return inline;
  }
  const refs = record.qualifiedTargetRefs?.filter(
    (target) =>
      target.version === expected.version &&
      target.manifestSha256 === expected.manifestSha256 &&
      target.releaseId === expected.releaseId,
  );
  assert.equal(
    refs?.length,
    1,
    "Complete signed target public qualification is required after provider expiry",
  );
  const ref = refs[0],
    bytes = source.readBytes(
      `contents/release-targets/${ref.manifestSha256}.json?ref=${source.commit}`,
    );
  assert.ok(Buffer.isBuffer(bytes) && bytes.length <= 20000000);
  assert.equal(bytes.length, ref.size);
  assert.equal(sha256(bytes), ref.sha256);
  const target = JSON.parse(bytes);
  assert.equal(target.version, expected.version);
  assert.equal(target.manifestSha256, expected.manifestSha256);
  assert.equal(target.release.id, expected.releaseId);
  historyTargetBytes.set(target, bytes);
  return target;
}

/** Reuse the exact signed commit and the validated record that owns its sidecar paths. */
export function readHistoryStagePart(record, part) {
  const source = historyTargetReaders.get(record);
  assert.ok(source, "Stage recovery needs an authenticated signed history");
  assert.ok(
    source.stageParts.get(part.sha256) === part.size,
    "Undeclared signed stage part",
  );
  const bytes = source.readBytes(
    `contents/${stagePartPath(part.sha256)}?ref=${source.commit}`,
  );
  assert.ok(Buffer.isBuffer(bytes));
  assert.equal(bytes.length, part.size);
  assert.equal(
    sha256(bytes),
    part.sha256,
    "Retained stage part digest differs",
  );
  return bytes;
}

export function carryHistoryStages(previous, output, selected) {
  const stages = new Map();
  for (const history of [previous, selected]) {
    for (const ref of history?.stagePredecessors ?? []) {
      const key = `${ref.run}/${ref.attempt}`;
      if (stages.has(key)) {
        assert.deepEqual(
          stages.get(key),
          ref,
          "Conflicting signed stage predecessors",
        );
        continue;
      }
      stages.set(key, ref);
      mkdirSync(join(output, "release-stage-parts"), { recursive: true });
      for (const part of ref.parts) {
        const path = join(output, stagePartPath(part.sha256));
        if (existsSync(path))
          assert.equal(sha256(regularBytes(path)), part.sha256);
        else
          writeFileSync(path, readHistoryStagePart(history, part), {
            flag: "wx",
          });
      }
    }
  }
  return stages.size
    ? { schemaVersion: 3, stagePredecessors: [...stages.values()] }
    : {};
}

export function selectHistoryStage(record, expected) {
  const source = historyTargetReaders.get(record);
  assert.ok(source, "Stage recovery needs an authenticated signed history");
  const selected = source.stages.find((ref) =>
    Object.entries(expected).every(([key, value]) => ref[key] === value),
  );
  assert.ok(
    selected,
    "No complete signed original staging predecessor for this decision",
  );
  writerInventory({ ...selected.provider, phase: "stage" });
  assert.equal(selected.provider.run.head_branch, "main");
  assert.equal(selected.provider.run.head_repository.full_name, repository);
  return structuredClone(selected);
}

/** A new signed stage checkpoint can add custody to an already approved history. */
export function mergeStageWriterHistory(previous, stage) {
  assert.ok(
    historyTargetReaders.has(previous) && historyTargetReaders.has(stage),
  );
  const combined = new Map(
    stage.entries.map((record) => [
      effectJournal(record.phase, record),
      record,
    ]),
  );
  for (const record of previous.entries) {
    const key = effectJournal(record.phase, record);
    const newer = combined.get(key);
    if (!newer) {
      combined.set(key, record);
      continue;
    }
    for (const field of [
      "controller",
      "journal",
      "noEffect",
      "acknowledgements",
      "operationEvidence",
      "archiveObservation",
      "archiveAcquisitionFailure",
      "archiveVerificationSha256",
      "archiveAdmission",
      "settlements",
      "availability",
      "writerReceipt",
      "promotionTransfer",
      "originalAttempt",
    ])
      if (record[field] !== undefined)
        assert.deepEqual(
          newer[field],
          record[field],
          `Signed stage checkpoint changed retained ${field}`,
        );
    if (record.provider) {
      for (const field of [
        "id",
        "workflow_id",
        "run_number",
        "run_attempt",
        "head_sha",
        "path",
        "head_branch",
        "event",
        "status",
        "conclusion",
      ])
        assert.equal(newer.provider.run[field], record.provider.run[field]);
      assert.deepEqual(newer.provider.jobs, record.provider.jobs);
    }
  }
  return [...combined.values()];
}
export function readHistoryRecord(
  checkpoint,
  read = api,
  readBytes = (path) =>
    gh(
      [
        "api",
        "--allow-escape-sequences",
        `repos/${repository}/${path}`,
        "-H",
        "Accept: application/vnd.github.raw+json",
      ],
      { encoding: null, maxBuffer: 20000000 },
    ),
  verifySignature = verifyOwnerTagSignature,
) {
  assert.match(checkpoint.tag, /^release-history-[a-zA-Z0-9._-]{1,100}$/u);
  assert.match(checkpoint.tagSha, /^[a-f0-9]{40}$/u);
  assert.match(checkpoint.sha256, /^[a-f0-9]{64}$/u);
  const ref = read(`git/ref/tags/${checkpoint.tag}`);
  assert.equal(ref.ref, `refs/tags/${checkpoint.tag}`);
  assert.equal(ref.object.type, "tag");
  assert.equal(ref.object.sha, checkpoint.tagSha);
  const tag = read(`git/tags/${checkpoint.tagSha}`);
  assert.equal(tag.sha, checkpoint.tagSha);
  assert.equal(tag.tag, checkpoint.tag);
  assert.equal(tag.verification?.verified, true);
  assert.equal(tag.verification.reason, "valid");
  assert.equal(tag.object.type, "commit");
  assert.match(tag.object.sha, /^[a-f0-9]{40}$/u);
  verifySignature(checkpoint.tag, tag.sha, tag.object.sha);
  const bytes = readBytes(
    `contents/release-history.json?ref=${tag.object.sha}`,
  );
  assert.ok(Buffer.isBuffer(bytes) && bytes.length <= 20000000);
  assert.equal(sha256(bytes), checkpoint.sha256);
  const record = JSON.parse(bytes);
  assert.ok([1, 2, 3].includes(record.schemaVersion));
  assert.equal(record.repository, repository);
  assert.ok(Array.isArray(record.entries) && record.entries.length <= 10000);
  const keys = record.entries.map((entry) => effectJournal(entry.phase, entry));
  assert.equal(new Set(keys).size, keys.length, "Ambiguous retained history");
  if (record.qualifiedTargets !== undefined) {
    assert.ok(
      record.schemaVersion >= 2,
      "Legacy history cannot acquire target qualification scope",
    );
    assert.ok(
      Array.isArray(record.qualifiedTargets) &&
        record.qualifiedTargets.length <= 100,
    );
  }
  if (record.qualifiedTargetRefs !== undefined) {
    assert.ok(record.schemaVersion >= 2);
    assert.ok(
      Array.isArray(record.qualifiedTargetRefs) &&
        record.qualifiedTargetRefs.length <= 10000,
    );
    for (const ref of record.qualifiedTargetRefs) {
      validVersion(ref.version);
      assert.match(ref.manifestSha256, /^[a-f0-9]{64}$/u);
      assert.match(ref.sha256, /^[a-f0-9]{64}$/u);
      assert.ok(Number.isSafeInteger(ref.releaseId) && ref.releaseId > 0);
      assert.ok(
        Number.isSafeInteger(ref.size) && ref.size > 0 && ref.size <= 20000000,
      );
      assert.ok(
        !Object.hasOwn(ref, "path") && !Object.hasOwn(ref, "url"),
        "Signed target paths are derived only from the manifest digest",
      );
      if (ref.settledStages !== undefined) {
        assert.ok(
          Array.isArray(ref.settledStages) && ref.settledStages.length <= 10,
        );
        for (const stage of ref.settledStages) {
          id(stage.run);
          id(stage.attempt);
          assert.match(stage.controller, /^[a-f0-9]{40}$/u);
          assert.match(stage.journalSha256, /^[a-f0-9]{64}$/u);
          assert.ok(
            Array.isArray(stage.subjects) &&
              stage.subjects.length > 0 &&
              stage.subjects.length <= 3,
          );
          for (const subject of stage.subjects) {
            assert.equal(subject.version, ref.version);
            assert.equal(subject.manifestSha256, ref.manifestSha256);
            assert.match(subject.source, /^[a-f0-9]{40}$/u);
            assert.match(subject.integrity, /^sha512-[A-Za-z0-9+/]+={0,2}$/u);
          }
        }
      }
    }
  }
  if (record.stagePredecessors !== undefined) {
    assert.equal(record.schemaVersion, 3);
    verifyStagePredecessors(
      record.stagePredecessors,
      releaseTransportMaximumBytes,
    );
  }
  if (record.writerRunClosures !== undefined) {
    assert.equal(record.schemaVersion, 3);
    assert.ok(Array.isArray(record.writerRunClosures));
  }
  const descriptors = historyTargetDescriptors(record);
  for (const key of ["version", "manifestSha256", "releaseId"])
    assert.equal(
      new Set(descriptors.map((target) => target[key])).size,
      descriptors.length,
      `Ambiguous qualified target ${key}`,
    );
  historyTargetReaders.set(record, {
    commit: tag.object.sha,
    readBytes,
    descriptors: structuredClone(descriptors),
    stages: structuredClone(record.stagePredecessors ?? []),
    stageParts: new Map(
      (record.stagePredecessors ?? []).flatMap((ref) =>
        ref.parts.map((part) => [part.sha256, part.size]),
      ),
    ),
    inlineDigests: new Map(
      (record.qualifiedTargets ?? []).map((target) => [
        target.manifestSha256,
        sha256(Buffer.from(JSON.stringify(target))),
      ]),
    ),
  });
  return record;
}
/** Preserve the historical writer-only return contract. */
export function readHistoryCheckpoint(...args) {
  return readHistoryRecord(...args).entries;
}
export { verifyArchiveObservation };

export function readEffectHistory(
  env,
  root,
  checkpoint,
  readers = {},
  subject = null,
) {
  if (subject) {
    assert.equal(subject.package, packageName);
    validVersion(subject.version);
  }
  const list = readers.pages ?? pages;
  const observe = readers.provider ?? provider;
  const acquire = readers.download ?? download;
  const signed =
    checkpoint && !readers.checkpoint ? readHistoryRecord(checkpoint) : null;
  let retained = checkpoint
    ? (signed?.entries ?? readers.checkpoint(checkpoint))
    : undefined;
  const closures = new Map(
    (signed?.writerRunClosures ?? readers.writerRunClosures ?? []).map(
      (closure) => [`${closure.phase}/${closure.run.id}`, closure],
    ),
  );
  const acquisition = join(root, "writer-history");
  mkdirSync(acquisition, { recursive: true });
  const history = [];
  const protectedWriter =
    env.GITHUB_ACTIONS === "true" &&
    ["stage", "archive", "promote"].some(
      (phase) =>
        env.GITHUB_WORKFLOW_REF ===
        `${repository}/.github/workflows/${workflows[phase]}@refs/heads/main`,
    );
  for (const phase of ["stage", "archive", "promote"]) {
    const runs = list(
      `actions/workflows/${workflows[phase]}/runs?per_page=100`,
      "workflow_runs",
    );
    if (protectedWriter) {
      const deleted = verifyWriterReservations(
        phase,
        runs,
        retained ?? [],
        [...closures.values()],
        readWriterReservations(phase, api),
      );
      for (const runId of deleted)
        verifyDeletedWriterRoles(phase, runId, retained ?? []);
    }
    for (const run of runs) {
      const observedAt = new Date().toISOString();
      if (
        run.workflow_id &&
        !currentWriterRun(phase, run) &&
        legacyClosure(run, observedAt)
      )
        closures.set(`${phase}/${run.id}`, { phase, run, observedAt });
      const attempts = new Map();
      const readAttempt = (runId, attempt) => {
        assert.equal(runId, run.id);
        if (!attempts.has(attempt)) {
          const observed = observe(runId, attempt);
          assert.equal(observed.run.id, runId);
          assert.equal(observed.run.run_attempt, attempt);
          writerInventory({ ...observed, phase });
          attempts.set(attempt, observed);
        }
        return attempts.get(attempt);
      };
      assert.ok(run.run_attempt <= 100, "History attempt bound exceeded");
      for (let attempt = 1; attempt <= run.run_attempt; attempt++) {
        if (
          String(run.id) === env.GITHUB_RUN_ID &&
          String(attempt) === env.GITHUB_RUN_ATTEMPT
        )
          continue;
        const observed = readAttempt(run.id, attempt);
        const { services } = writerInventory({ ...observed, phase });
        for (const service of services) {
          const entry = structuredClone(observed);
          entry.phase = phase;
          if (service) entry.service = service;
          const effect = writerEffect(entry);
          if (effect) {
            if (
              phase === "archive" &&
              archiveJobNames(run).includes("complete")
            ) {
              const observer = entry.jobs.jobs.find(
                (job) => job.name === "complete",
              );
              const prior = retained?.find(
                (record) =>
                  record.phase === "archive" &&
                  String(record.run) === String(run.id) &&
                  Number(record.attempt) === attempt,
              );
              assert.ok(
                !(
                  prior?.archiveObservation && prior?.archiveAcquisitionFailure
                ),
              );
              const saved =
                prior?.archiveObservation ?? prior?.archiveAcquisitionFailure;
              const uploaded = observer?.steps?.some(
                (step) =>
                  step.name ===
                    "Run ./.github/actions/upload-writer-evidence" &&
                  step.conclusion === "success",
              );
              if (observer?.conclusion === "success" || uploaded) {
                const first = originalJobAttempt(
                  observed,
                  "complete",
                  readAttempt,
                  attempts,
                  { requireSuccess: false, maximumAttempts: 100 },
                );
                if (first === attempt) {
                  let observation;
                  try {
                    const result = acquire(
                      run.id,
                      attempt,
                      `archive-observation-${attempt}`,
                      acquisition,
                      {
                        observed,
                        api,
                        pages: list,
                        writerReceipt: saved?.upload,
                      },
                    );
                    const receipt = readJson(
                      join(result.directory, "archive-observation.json"),
                    );
                    observation = { receipt, upload: result.writerReceipt };
                  } catch (error) {
                    if (!artifactUnavailable(error) || !saved) throw error;
                    observation = saved;
                  }
                  if (saved)
                    assert.deepEqual(
                      observation,
                      saved,
                      "Archive observation conflicts with signed history",
                    );
                  if (observation.receipt.subject) {
                    assert.ok(!prior?.archiveAcquisitionFailure);
                    verifyArchiveObservation(entry, observation);
                    entry.archiveObservation = observation;
                  } else {
                    assert.ok(!prior?.archiveObservation);
                    verifyArchiveAcquisitionFailure(entry, observation);
                    entry.archiveAcquisitionFailure = observation;
                  }
                }
              }
            }
            // A partial rerun can relabel a retained successful/failed job.
            // Its immutable journal was already admitted at the original attempt.
            if (attempt > 1) {
              const origin = originalJobAttempt(
                observed,
                service ?? phase,
                readAttempt,
                attempts,
                {
                  requireSuccess: false,
                  maximumAttempts: 100,
                },
              );
              if (origin < attempt) {
                const original = writerEffect({
                  ...readAttempt(run.id, origin),
                  phase,
                  ...(service ? { service } : {}),
                });
                assert.deepEqual(
                  effect.step,
                  original?.step,
                  "Retained writer effect observation changed",
                );
                entry.originalAttempt = origin;
                history.push(entry);
                continue;
              }
            }
            const records = (retained ?? []).filter(
              (record) =>
                record.phase === phase &&
                record.service === entry.service &&
                String(record.run) === String(run.id) &&
                String(record.attempt) === String(attempt),
            );
            assert.ok(records.length <= 1, "Ambiguous retained writer history");
            const retainedRecord = records[0];
            if (subject && retainedRecord && phase !== "promote") {
              const cached = restoreHistory(
                structuredClone(entry),
                retainedRecord,
              );
              admitHistorySubject(cached, retainedRecord);
              if (otherVersionHistory(cached, subject)) {
                history.push(cached);
                continue;
              }
            }
            const name = `effect-${phase}${service ? `-${service}` : ""}-${attempt}`;
            let acquired;
            try {
              let listedArtifacts;
              if (!run.workflow_id || !currentWriterRun(phase, run)) {
                listedArtifacts = list(
                  `actions/runs/${id(run.id)}/artifacts?per_page=100`,
                  "artifacts",
                );
                const names = recoveryArtifactNames(name);
                const matches = listedArtifacts.filter((item) =>
                  names.includes(item.name),
                );
                assert.ok(matches.length <= 3, "Ambiguous historical artifact");
                assert.ok(
                  new Set(matches.map((item) => item.digest)).size <= 1,
                  "Conflicting historical artifact candidates",
                );
                if (!matches.some((item) => !item.expired))
                  unavailableArtifact("Historical effect artifact unavailable");
              }
              acquired = acquire(run.id, attempt, name, acquisition, {
                observed,
                pages: list,
                api,
                writerReceipt: retainedRecord?.writerReceipt,
                npmReceipt: (original) =>
                  (retained ?? []).find(
                    (item) =>
                      item.phase === "promote" &&
                      item.service === "npm" &&
                      Number(item.run) === run.id &&
                      Number(item.attempt) === original,
                  )?.writerReceipt,
                listedArtifacts,
              });
            } catch (error) {
              if (!artifactUnavailable(error)) throw error;
              assert.ok(
                checkpoint,
                "Historical effect artifact unavailable; admit a signed history checkpoint",
              );
              retained ??= (readers.checkpoint ?? readHistoryCheckpoint)(
                checkpoint,
              );
              const records = retained.filter(
                (item) =>
                  item.phase === phase &&
                  item.service === entry.service &&
                  String(item.run) === String(run.id) &&
                  String(item.attempt) === String(attempt),
              );
              assert.equal(
                records.length,
                1,
                "Missing exact historical attempt in checkpoint",
              );
              const record = records[0];
              restoreHistory(entry, record);
              if (subject) admitHistorySubject(entry, record);
              history.push(entry);
              continue;
            }
            const { directory } = acquired;
            if (acquired.writerReceipt)
              entry.writerReceipt = acquired.writerReceipt;
            if (entry.archiveObservation)
              assert.deepEqual(
                entry.archiveObservation.receipt.writerReceipt,
                entry.writerReceipt,
                "Archive observation names another writer upload",
              );
            const journal = join(
              directory,
              effectJournal(phase, {
                run: run.id,
                attempt,
                ...(service ? { service } : {}),
              }),
            );
            if (existsSync(journal)) entry.journal = regularBytes(journal);
            const journalName = effectJournal(phase, {
              run: run.id,
              attempt,
              ...(service ? { service } : {}),
            });
            const acknowledgements = Object.fromEntries(
              readdirSync(directory)
                .filter(
                  (name) =>
                    name.startsWith(journalName + ".") &&
                    /^[a-f0-9]{64}\.ack\.json$/u.test(
                      name.slice(journalName.length + 1),
                    ),
                )
                .map((name) => [
                  name,
                  regularBytes(join(directory, name)).toString("base64"),
                ]),
            );
            if (Object.keys(acknowledgements).length)
              entry.acknowledgements = acknowledgements;
            const marker = join(
              directory,
              `no-effect-${phase}${service ? `-${service}` : ""}-${run.id}-${attempt}.json`,
            );
            if (existsSync(marker)) entry.noEffect = readJson(marker);
            entry.settlements = retainedRecoveries(directory);
            if (phase === "archive" && entry.writerReceipt) {
              const evidence = {};
              const verification = `archive-verification-${run.id}-${attempt}.json`;
              for (const member of [
                "archive-assets-intent.json",
                "build-attestation-verification.json",
              ]) {
                const path = join(directory, member);
                if (existsSync(path))
                  evidence[member] = regularBytes(path).toString("base64");
              }
              entry.archiveVerificationSha256 = null;
              if (existsSync(join(directory, verification))) {
                const bytes = regularBytes(join(directory, verification));
                const admission = regularBytes(
                  join(directory, "writer-admission.json"),
                );
                const {
                  origin,
                  controller,
                  scope,
                  phase: admittedPhase,
                } = JSON.parse(admission);
                assert.equal(admittedPhase, "archive");
                entry.archiveAdmission = {
                  receiptSha256: sha256(admission),
                  run: origin.run,
                  attempt: origin.attempt,
                  controller,
                  manifestSha256: scope.manifestSha256,
                };
                entry.archiveVerificationSha256 = sha256(bytes);
                evidence[verification] = bytes.toString("base64");
              }
              if (Object.keys(evidence).length)
                entry.operationEvidence = evidence;
              verifyArchiveCapture(entry);
              if (
                retainedRecord &&
                Object.hasOwn(retainedRecord, "archiveVerificationSha256")
              ) {
                assert.equal(
                  entry.archiveVerificationSha256,
                  retainedRecord.archiveVerificationSha256,
                );
                assert.deepEqual(
                  entry.archiveAdmission,
                  retainedRecord.archiveAdmission,
                );
              }
              if (retainedRecord?.operationEvidence)
                assert.deepEqual(
                  entry.operationEvidence,
                  retainedRecord.operationEvidence,
                  "Archive recovery evidence conflicts with signed history",
                );
            }
            if (
              service &&
              existsSync(join(directory, "availability-operation.json"))
            )
              entry.operationEvidence = {
                "availability-operation.json": regularBytes(
                  join(directory, "availability-operation.json"),
                ).toString("base64"),
              };
            if (service && existsSync(join(directory, "npm-continuation.json")))
              entry.availability = readJson(
                join(directory, "npm-continuation.json"),
              ).availability;
            if (acquired.promotionTransfer) {
              entry.promotionTransfer = acquired.promotionTransfer;
              verifyRetainedTransfer(entry);
            }
            if (retainedRecord?.promotionTransfer)
              assert.deepEqual(
                entry.promotionTransfer,
                retainedRecord.promotionTransfer,
                "Signed promotion references changed",
              );
            if (retainedRecord?.journal && entry.journal)
              assert.equal(
                entry.journal.toString("base64"),
                retainedRecord.journal,
                "Original history bytes conflict with signed checkpoint",
              );
            assert.ok(
              !(retainedRecord?.noEffect && entry.journal?.length) &&
                !(retainedRecord?.journal && entry.noEffect),
              "No-effect evidence conflicts with signed checkpoint",
            );
            if (subject) admitHistorySubject(entry);
          }
          history.push(entry);
        }
      }
    }
  }
  const seen = new Set(
    history.map((entry) =>
      effectJournal(entry.phase, {
        run: entry.run.id,
        attempt: entry.run.run_attempt,
        service: entry.service,
      }),
    ),
  );
  // Expired/deleted runs disappear from provider enumeration. The signed
  // checkpoint's original native inventory must remain in the union.
  for (const record of retained ?? []) {
    const key = effectJournal(record.phase, record);
    if (seen.has(key)) continue;
    if (
      String(record.run) === env.GITHUB_RUN_ID &&
      String(record.attempt) === env.GITHUB_RUN_ATTEMPT
    )
      continue;
    assert.ok(["stage", "archive", "promote"].includes(record.phase));
    assert.ok(
      record.provider,
      "Checkpoint lacks original provider inventory for an expired run",
    );
    const entry = structuredClone(record.provider);
    assert.equal(String(entry.run.id), String(record.run));
    assert.equal(String(entry.run.run_attempt), String(record.attempt));
    assert.equal(entry.run.repository.full_name, repository);
    assert.equal(
      entry.run.path,
      `.github/workflows/${workflows[record.phase]}`,
    );
    assert.equal(entry.run.head_sha, record.controller);
    assert.equal(entry.jobs.total_count, entry.jobs.jobs.length);
    assert.ok(
      entry.jobs.jobs.every(
        (job) =>
          job.run_id === entry.run.id && job.head_sha === entry.run.head_sha,
      ),
    );
    entry.phase = record.phase;
    if (record.service) entry.service = record.service;
    restoreHistory(entry, record);
    if (subject) admitHistorySubject(entry, record);
    history.push(entry);
    seen.add(key);
  }
  historyWriterClosures.set(history, [...closures.values()]);
  return history;
}
/** Read-only export before expiration; only an owner-admitted signed tag is reusable. */
/** Export original writer bytes and inventories without inferring settlement from labels. */
export function exportHistoryRecord(history, qualifiedTargets = []) {
  const writerRunClosures = historyWriterClosures.get(history) ?? [];
  return {
    schemaVersion: writerRunClosures.length ? 3 : 2,
    repository,
    entries: history.map((entry) => ({
      phase: entry.phase,
      ...(entry.service ? { service: entry.service } : {}),
      ...(entry.availability ? { availability: entry.availability } : {}),
      run: String(entry.run.id),
      attempt: String(entry.run.run_attempt),
      controller: entry.run.head_sha,
      provider: { run: entry.run, jobs: entry.jobs },
      ...(entry.originalAttempt !== undefined
        ? { originalAttempt: entry.originalAttempt }
        : {}),
      ...(entry.writerReceipt ? { writerReceipt: entry.writerReceipt } : {}),
      ...(entry.promotionTransfer
        ? { promotionTransfer: entry.promotionTransfer }
        : {}),
      ...(entry.journal ? { journal: entry.journal.toString("base64") } : {}),
      ...(entry.acknowledgements
        ? { acknowledgements: entry.acknowledgements }
        : {}),
      ...(entry.noEffect ? { noEffect: entry.noEffect } : {}),
      ...(entry.settlements?.length ? { settlements: entry.settlements } : {}),
      ...(entry.archiveObservation
        ? { archiveObservation: entry.archiveObservation }
        : {}),
      ...(entry.archiveAcquisitionFailure
        ? { archiveAcquisitionFailure: entry.archiveAcquisitionFailure }
        : {}),
      ...(Object.hasOwn(entry, "archiveVerificationSha256")
        ? { archiveVerificationSha256: entry.archiveVerificationSha256 }
        : {}),
      ...(entry.archiveAdmission
        ? { archiveAdmission: entry.archiveAdmission }
        : {}),
      ...(entry.operationEvidence
        ? { operationEvidence: entry.operationEvidence }
        : {}),
    })),
    ...(qualifiedTargets.length ? { qualifiedTargets } : {}),
    ...(writerRunClosures.length ? { writerRunClosures } : {}),
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv[2], "history");
  assert.ok(
    [5, 6].includes(process.argv.length),
    "Use release-provider.js history OUTPUT SCRATCH [PRIOR_CHECKPOINT_JSON]",
  );
  const [output, scratch, priorCheckpoint] = process.argv.slice(3);
  mkdirSync(scratch, { recursive: true });
  const previous = priorCheckpoint
    ? readHistoryRecord(readJson(priorCheckpoint))
    : null;
  const history = readEffectHistory(
    {},
    scratch,
    priorCheckpoint ? readJson(priorCheckpoint) : undefined,
    previous
      ? {
          checkpoint: () => previous.entries,
          writerRunClosures: previous.writerRunClosures,
        }
      : {},
  );
  // Keep unknown and incomplete records verbatim. Export never declares them resolved.
  const refs = [];
  if (previous) {
    const parent = join(dirname(output), "release-targets");
    mkdirSync(parent, { recursive: true });
    for (const expected of historyTargetDescriptors(previous)) {
      const target = readHistoryTarget(previous, expected),
        bytes = originalHistoryTargetBytes(target) ?? jsonBytes(target);
      const path = join(parent, `${expected.manifestSha256}.json`);
      if (existsSync(path)) assert.deepEqual(regularBytes(path), bytes);
      else save(path, bytes);
      refs.push({
        version: target.version,
        manifestSha256: target.manifestSha256,
        releaseId: target.release.id,
        size: bytes.length,
        sha256: sha256(bytes),
        ...(expected.settledStages
          ? { settledStages: expected.settledStages }
          : {}),
      });
    }
  }
  save(output, {
    ...exportHistoryRecord(history),
    ...carryHistoryStages(previous, dirname(output)),
    ...(previous?.stageCancellations
      ? { stageCancellations: previous.stageCancellations }
      : {}),
    ...(refs.length ? { qualifiedTargetRefs: refs } : {}),
  });
}
export function recordProvider(directory, name, value) {
  save(join(directory, name), value);
}
