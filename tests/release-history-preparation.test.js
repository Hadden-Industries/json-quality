// SPDX-License-Identifier: AGPL-3.0-only
/** Check real CLI readiness and exact target retention after external collection. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { temporaryDirectory } from "./temporary-directory.js";
import { sha256 } from "../scripts/release-records.js";
import { verifyQualifiedTarget } from "../scripts/qualified-release-contract.js";
import { verifyPromotionArchive } from "../scripts/release-evidence.js";

const root = fileURLToPath(new URL("../", import.meta.url));

for (const [phase, conclusion, completion, expected] of [
  ["archive", "success", null, "prepared"],
  ["archive", "success", "missing", "prepared-with-unresolved-effects"],
  ["promote", "success", "success", "prepared"],
  ["promote", "failure", "failure", "prepared-with-unresolved-effects"],
  ["promote", "cancelled", "skipped", "prepared-with-unresolved-effects"],
  ["promote", "success", "skipped", "prepared-with-unresolved-effects"],
])
  test(`${phase} ${conclusion}/${completion}: checkpoint readiness requires complete operation success`, (t) => {
    const work = temporaryDirectory(t, "json-history-preparation-");
    const directory = join(work, "original");
    mkdirSync(directory);
    writeFileSync(join(directory, "release-review.json"), "{}\n");
    if (phase === "promote")
      writeFileSync(
        join(directory, "availability-operation.json"),
        '{"family":{}}\n',
      );
    const runId = phase === "archive" && !completion ? 40084806703 : 17;
    const observed = {
      run: {
        id: runId,
        run_attempt: 1,
        head_sha: "a".repeat(40),
        repository: { full_name: "Hadden-Industries/json-quality" },
        head_branch: "main",
        status: "completed",
        conclusion,
        path: `.github/workflows/${phase === "archive" ? "github-release" : "promote-release"}.yml`,
      },
      jobs: {
        total_count: phase === "archive" ? 2 : 4,
        jobs: (phase === "archive"
          ? ["admit", "archive"]
          : ["admit", "npm", "github", "complete"]
        ).map((name, index) => ({
          id: index + 1,
          name,
          run_id: runId,
          run_attempt: 1,
          head_sha: "a".repeat(40),
          runner_id: index + 1,
          started_at: "2026-11-17T00:00:00Z",
          completed_at: "2026-11-17T00:01:00Z",
          status: "completed",
          conclusion: name === "complete" ? completion : "success",
        })),
      },
    };
    const fixture = join(work, "provider.json");
    writeFileSync(
      fixture,
      JSON.stringify({
        observed,
        directory,
        target: fileURLToPath(
          new URL("./fixtures/release/qualified-1.0.0.json", import.meta.url),
        ),
      }),
    );
    const output = join(work, "prepared");
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        new URL("./release-history-preparation-hook.mjs", import.meta.url).href,
        "scripts/prepare-release-history.js",
        String(runId),
        "1",
        output,
        join(work, "scratch"),
      ],
      {
        cwd: root,
        env: { ...process.env, RELEASE_HISTORY_FIXTURE: fixture },
        encoding: "utf8",
        windowsHide: true,
        timeout: 30000,
      },
    );
    assert.equal(result.error, undefined);
    const readiness = JSON.parse(
      readFileSync(join(output, "checkpoint-readiness.json")),
    );
    assert.equal(
      readiness.state,
      expected,
      JSON.stringify(readiness) + result.stderr,
    );
    assert.equal(result.status, expected === "prepared" ? 0 : 1, result.stderr);
    assert.equal(readiness.originalConclusion, "success");
    const history = JSON.parse(
      readFileSync(join(output, "release-history.json")),
    );
    assert.equal(history.qualifiedTargetRefs.length, 1);
    const target = JSON.parse(
      readFileSync(
        join(
          output,
          "release-targets",
          history.qualifiedTargetRefs[0].manifestSha256 + ".json",
        ),
      ),
    );
    assert.ok(
      target.release.assets.every((asset) => Number.isSafeInteger(asset.id)),
    );
    assert.equal(
      JSON.parse(readFileSync(join(output, "original-operation-provider.json")))
        .run.conclusion,
      conclusion,
    );
  });

function observerRerun(directory, recovery) {
  const target = JSON.parse(
    readFileSync(
      new URL("./fixtures/release/qualified-1.0.0.json", import.meta.url),
    ),
  );
  const { version, source, manifestSha256, release, tag, qualification } =
    target;
  for (const file of qualification.files) {
    const path = join(directory, file.name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(file.bytes, "base64"));
  }
  const context = JSON.parse(readFileSync(join(directory, "context.json")));
  const writer = { run: "17", attempt: "1", controller: source };
  const publication = recovery
    ? { run: "16", attempt: "1", controller: "b".repeat(40) }
    : writer;
  writeFileSync(
    join(directory, "context.json"),
    JSON.stringify({ ...context, archive: publication }),
  );
  writeFileSync(
    join(directory, "security.json"),
    readFileSync(join(directory, "public-security.json")),
  );
  const put = (name, body) => {
    const bytes = Buffer.from(JSON.stringify(body) + "\n");
    writeFileSync(join(directory, name), bytes);
    return sha256(bytes);
  };
  const reviewSha256 = put(
      "release-review.json",
      recovery
        ? { historyCheckpoint: { tag: "release-history-before-publication" } }
        : {},
    ),
    acceptanceSha256 = put("release-acceptance.json", { version });
  const intent = {
    state: "intent",
    operation: recovery === "rerun" ? "github-classification" : "archive",
    ...publication,
    manifestSha256,
    version,
    source,
  };
  const bytes = Buffer.from(JSON.stringify(intent) + "\n");
  const journal = Buffer.concat([
    bytes,
    Buffer.from(
      JSON.stringify({
        state: recovery === "rerun" ? "outcome-unknown" : "completed",
        intentSha256: sha256(bytes),
      }) + "\n",
    ),
  ]);
  writeFileSync(join(directory, `archive-${publication.run}-1.jsonl`), journal);
  const journalSha256 = sha256(journal);
  const admission = {
    artifactId: 137,
    digest: "sha256:" + "a".repeat(64),
    receiptSha256: put("writer-admission.json", {
      schemaVersion: 1,
      phase: "archive",
      state: "admitted-read-only",
      origin: { run: writer.run, attempt: writer.attempt },
      controller: writer.controller,
      scope: { manifestSha256, reviewSha256, acceptanceSha256 },
    }),
  };
  const verificationSha256 = put("archive-verification-17-1.json", {
    schemaVersion: 1,
    admission,
    releaseId: release.id,
  });
  release.draft = false;
  release.assets.forEach((asset, i) => {
    asset.id = i + 1;
  });
  const repo = { id: 11, full_name: "Hadden-Industries/json-quality" };
  const path = ".github/workflows/github-release.yml";
  const workflow = repo.full_name + "/" + path + "@refs/heads/main";
  const attempt = (n) => ({
    run: {
      id: 17,
      run_attempt: n,
      repository: repo,
      head_repository: repo,
      head_sha: source,
      event: "workflow_dispatch",
      path,
      workflow_id: 388241768,
      run_number: 9,
      head_branch: "main",
      status: "completed",
      conclusion: n === 1 ? "failure" : "success",
    },
    jobs: {
      total_count: 3,
      jobs: ["admit", "archive", "complete"].map((name, i) => ({
        id: 10 * n + i,
        run_id: 17,
        run_attempt: n,
        name,
        head_sha: source,
        runner_id: i + 1,
        started_at: "2026-11-17T00:00:00Z",
        completed_at: "2026-11-17T00:01:00Z",
        status: "completed",
        conclusion: name === "complete" && n === 1 ? "timed_out" : "success",
        steps:
          name === "archive"
            ? [
                {
                  name: "Apply admitted release effect",
                  status: "completed",
                  conclusion: "success",
                  started_at: "2026-11-17T00:00:10Z",
                  completed_at: "2026-11-17T00:00:40Z",
                },
              ]
            : [],
      })),
    },
  });
  const original = attempt(1),
    observed = attempt(2);
  observed.jobs.jobs[2].runner_id = 9;
  const writerReceipt = {
    jobId: 11,
    receipt: {
      phase: "release-writer-artifact",
      schemaVersion: 1,
      repositoryId: 11,
      headRepositoryId: 11,
      workflow,
      controller: source,
      run: 17,
      attempt: 1,
      job: "archive",
      step: 1,
      id: 200,
      name: "effect-archive-1",
      digest: "sha256:" + "d".repeat(64),
      size: 200,
    },
  };
  const upload = {
    jobId: 22,
    receipt: {
      ...writerReceipt.receipt,
      attempt: 2,
      job: "complete",
      id: 201,
      name: "archive-observation-2",
    },
  };
  const subject = {
    schemaVersion: 1,
    admission,
    publication,
    releaseId: release.id,
    version,
    manifestSha256,
    reviewSha256,
    acceptanceSha256,
    journalSha256,
    verificationSha256,
    tagSha: tag.reference.object.sha,
    tagSubject: { version, source: { commit: source } },
    assets: release.assets,
    stableDefault: true,
    npmTag: "latest",
    packages: [{ package: "@hadden-industries/json-quality" }],
  };
  const selected = {
    id: release.id,
    tag_name: release.tag_name,
    prerelease: false,
  };
  const receipt = {
    schemaVersion: 1,
    state: "completed",
    subject,
    release: selected,
    latest: selected,
    packages: [
      {
        package: "@hadden-industries/json-quality",
        selected: version,
        latest: version,
      },
    ],
    writer: { ...writer, jobId: 11 },
    writerReceipt,
    observer: { run: "17", attempt: "2", controller: source, workflow },
  };
  if (recovery) {
    put("archive-verification-16-1.json", {
      schemaVersion: 1,
      admission: { ...admission, artifactId: 99 },
      releaseId: release.id,
    });
    const publisher = structuredClone(original);
    Object.assign(publisher.run, { id: 16, head_sha: publication.controller });
    for (const job of publisher.jobs.jobs)
      Object.assign(job, { run_id: 16, head_sha: publication.controller });
    qualification.providers.push({
      phase: "archive",
      provider: publisher,
      origin: publication,
    });
    const assets = release.assets.map(({ name, digest, size }) => ({
      name,
      size,
      sha256: digest.slice(7),
    }));
    const assetsIntentSha256 = put("archive-assets-intent.json", {
      schemaVersion: 1,
      manifestSha256,
      assets,
    });
    const decision = {
      schemaVersion: 1,
      owner: "maksymshostak",
      phase: "archive",
      disposition: "complete-read-only",
      run: publication.run,
      attempt: publication.attempt,
      version,
      manifestSha256,
      journalSha256,
      assetsIntentSha256,
      acceptedAt: "2026-11-18T00:00:00Z",
      rationale: "Read back the immutable archive and confirm labels.",
    };
    const settled = { immutableRelease: release.id, assets };
    if (recovery === "rerun") {
      publisher.jobs.jobs[1].conclusion = "failure";
      settled.classification = {
        state: "applied-observed",
        releaseId: release.id,
        latest: selected,
      };
    } else {
      // The recovery and its observer both succeeded on their first attempt.
      original.run.conclusion = "success";
      original.jobs.jobs[2].conclusion = "success";
      Object.assign(observed, original);
      receipt.observer.attempt = "1";
      upload.jobId = 12;
      Object.assign(upload.receipt, {
        attempt: 1,
        name: "archive-observation-1",
      });
    }
    put("recovery-records.json", [decision]);
    put("recovery-observations.json", [
      { record: decision, observed: settled },
    ]);
    put("no-effect-archive-17-1.json", {
      schemaVersion: 1,
      state: "no-request",
      phase: "archive",
      ...writer,
      manifestSha256,
    });
  }
  put("archive-observation.json", receipt);
  return {
    directory,
    observed,
    original,
    writerReceipt,
    archiveObservation: { receipt, upload },
    release,
    tag,
    artifacts: qualification.artifacts,
    providers: qualification.providers,
    manifestSha256,
    version,
  };
}

function prepareArchive(t, recovery, mutate) {
  const work = temporaryDirectory(t, "json-archive-rerun-"),
    output = join(work, "prepared");
  const f = observerRerun(join(work, "original"), recovery);
  mutate?.(f);
  const fixture = join(work, "provider.json");
  writeFileSync(fixture, JSON.stringify(f));
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      new URL("./release-history-preparation-hook.mjs", import.meta.url).href,
      "scripts/prepare-release-history.js",
      "17",
      String(f.observed.run.run_attempt),
      output,
      join(work, "scratch"),
    ],
    {
      cwd: root,
      env: { ...process.env, RELEASE_HISTORY_FIXTURE: fixture },
      encoding: "utf8",
      windowsHide: true,
      timeout: 30000,
    },
  );
  const readiness = JSON.parse(
    readFileSync(join(output, "checkpoint-readiness.json")),
  );
  if (mutate) return { f, output, readiness, result };
  assert.equal(result.status, 0, JSON.stringify(readiness) + result.stderr);
  assert.equal(readiness.state, "prepared");
  const { entries } = JSON.parse(
    readFileSync(join(output, "release-history.json")),
  );
  const target = JSON.parse(
    readFileSync(join(output, "release-targets", f.manifestSha256 + ".json")),
  );
  const expected = {
    version: f.version,
    manifestSha256: f.manifestSha256,
    releaseId: f.release.id,
  };
  const verified = verifyQualifiedTarget(target, expected);
  return { f, entries, readiness, target, expected, verified };
}

test("archive history qualifies the retained writer only through its successful observer rerun", (t) => {
  const { f, entries, readiness, target, expected, verified } =
    prepareArchive(t);
  assert.equal(readiness.originalWriterAttempt, "1");
  assert.equal(entries.length, 2);
  assert.equal(entries[0].provider.jobs.jobs[2].conclusion, "timed_out");
  assert.equal(entries[1].originalAttempt, 1);
  assert.deepEqual(entries[1].archiveObservation, f.archiveObservation);
  assert.equal(verified.context.archive.attempt, "1");
  const original = verified.providers.find((p) => p.phase === "archive");
  const observer = verified.providers.find(
    (p) => p.phase === "archive-observer",
  );
  assert.equal(original.provider.run.conclusion, "failure");
  assert.equal(observer.provider.run.run_attempt, 2);
  assert.deepEqual(observer.archiveObservation, f.archiveObservation);
  const reads = [];
  const promote = (selected = f.observed, verifiedTarget = verified) =>
    verifyPromotionArchive({
      origin: verified.context.archive,
      matrix: verified.release.matrix,
      readProvider: (phase, origin) => {
        reads.push([phase, origin.attempt]);
        return phase === "archive" ? f.original : selected;
      },
      readTarget: () => verifiedTarget,
      directory: f.directory,
    });
  promote();
  assert.deepEqual(reads, [
    ["archive", "1"],
    ["archive-observer", "2"],
  ]);
  const replaced = structuredClone(f.observed);
  replaced.jobs.jobs[1].runner_id++;
  assert.throws(() => promote(replaced), /changed the archive writer/u);
  assert.throws(() =>
    promote(f.observed, { ...verified, providers: [original] }),
  );
  writeFileSync(join(f.directory, "archive-17-1.jsonl"), "changed");
  assert.throws(() => promote(), /journal/u);
  for (const mutate of [
    (a) => {
      a.provider.jobs.jobs[1].conclusion = "failure";
    },
    (a, b) => {
      b.provider.jobs.jobs[1].runner_id++;
    },
    (a, b) => {
      b.provider.jobs.jobs[2].conclusion = "failure";
    },
    (a, b) => {
      b.archiveObservation.receipt.writer.jobId++;
    },
    (a, b) => {
      b.archiveObservation.receipt.writerReceipt.receipt.digest =
        "sha256:" + "e".repeat(64);
    },
    (a, b) => {
      b.archiveObservation.receipt.subject.manifestSha256 = "e".repeat(64);
    },
    (a, b) => {
      b.archiveObservation.receipt.subject.assets[0].id++;
    },
    (a, b) => {
      b.archiveObservation.receipt.subject.journalSha256 = "e".repeat(64);
    },
    (a, b) => {
      b.archiveObservation.upload.jobId++;
    },
    (a, b) => {
      b.provider.run.run_attempt = 1;
    },
  ]) {
    const changed = structuredClone(target);
    const entries = changed.qualification.providers;
    mutate(
      entries.find((p) => p.phase === "archive"),
      entries.find((p) => p.phase === "archive-observer"),
    );
    assert.throws(() => verifyQualifiedTarget(changed, expected));
  }
  target.qualification.providers.push(observer);
  assert.throws(() => verifyQualifiedTarget(target, expected));
  target.qualification.providers = target.qualification.providers.filter(
    (p) => p.phase !== "archive-observer",
  );
  assert.throws(
    () => verifyQualifiedTarget(target, expected),
    /retained native settlement/u,
  );
});

function promoteRecovered(f, verified, rerun) {
  const reads = [];
  const publisher = f.providers.find(
    (entry) => entry.phase === "archive",
  ).provider;
  assert.throws(
    () =>
      verifyPromotionArchive({
        origin: verified.context.archive,
        matrix: verified.release.matrix,
        directory: f.directory,
        recovery: verified.archiveSettlement,
        readProvider: () => publisher,
      }),
    "A live admission observation cannot prove recovery completion",
  );
  const promote = (target = verified, writer = f.original) =>
    verifyPromotionArchive({
      origin: verified.context.archive,
      matrix: verified.release.matrix,
      directory: f.directory,
      readTarget: () => target,
      readProvider: (phase, origin) => {
        reads.push([phase, origin.run, origin.attempt]);
        return phase === "archive"
          ? publisher
          : phase === "archive-observer"
            ? f.observed
            : writer;
      },
    });
  assert.equal(promote(), publisher);
  assert.deepEqual(reads, [
    ["archive", "16", "1"],
    ["archive-recovery-writer", "17", "1"],
    ...(rerun ? [["archive-observer", "17", "2"]] : []),
  ]);
  assert.throws(() => promote({ ...verified, archiveSettlement: undefined }));
  assert.throws(() =>
    promote({
      ...verified,
      providers: verified.providers.filter(
        (row) => row.phase !== "archive-observer",
      ),
    }),
  );
  const changed = structuredClone(f.original);
  changed.jobs.jobs[1].runner_id++;
  assert.throws(() => promote(verified, changed), assert.AssertionError);
  writeFileSync(join(f.directory, "archive-16-1.jsonl"), "changed");
  assert.throws(() => promote(), /journal/u);
}

test("current read-only recovery of an observer failure qualifies without a prior signed target", (t) => {
  const { f, verified, target, expected } = prepareArchive(t, "first");
  assert.equal(verified.context.archive.run, "16");
  const observer = verified.providers.find(
    (entry) => entry.phase === "archive-observer",
  );
  assert.equal(observer?.provider.run.run_attempt, 1);
  assert.deepEqual(observer.archiveObservation, f.archiveObservation);
  const missing = structuredClone(target);
  missing.qualification.providers = missing.qualification.providers.filter(
    (entry) => entry.phase !== "archive-observer",
  );
  missing.qualification.files = missing.qualification.files.filter(
    (file) => !file.name.startsWith("no-effect-archive-"),
  );
  assert.throws(
    () => verifyQualifiedTarget(missing, expected),
    /successful recovery/u,
  );
  for (const change of [
    (entry) => (entry.provider.jobs.jobs[2].conclusion = "failure"),
    (entry) =>
      (entry.archiveObservation.receipt.state = "completion-unconfirmed"),
    (entry) => entry.archiveObservation.receipt.writer.jobId++,
    (entry) =>
      (entry.archiveObservation.receipt.subject.publication.run = "17"),
  ]) {
    const changed = structuredClone(target);
    change(
      changed.qualification.providers.find(
        (entry) => entry.phase === "archive-observer",
      ),
    );
    assert.throws(() => verifyQualifiedTarget(changed, expected));
  }
  promoteRecovered(f, verified, false);
  target.qualification.files = target.qualification.files.filter(
    (file) => file.name !== "recovery-observations.json",
  );
  assert.throws(
    () => verifyQualifiedTarget(target, expected),
    /retained native settlement/u,
  );
});

test("failed recovery observation preserves the unresolved history without creating a qualified target", (t) => {
  const { output, result, readiness } = prepareArchive(t, "first", (f) => {
    for (const entry of [f.observed, f.original]) {
      entry.run.conclusion = "failure";
      entry.jobs.jobs[2].conclusion = "timed_out";
    }
  });
  assert.equal(result.status, 1);
  assert.equal(readiness.state, "prepared-with-unresolved-effects");
  const history = JSON.parse(
    readFileSync(join(output, "release-history.json")),
  );
  assert.equal(
    history.entries[0].provider.jobs.jobs[2].conclusion,
    "timed_out",
  );
  assert.deepEqual(history.qualifiedTargetRefs, []);
});

test("renewal reuses the whole verified recovery target against the original publication bundle", (t) => {
  const { f, target, verified } = prepareArchive(t, "rerun");
  for (const original of [16, 17]) {
    const name = `archive-verification-${original}-1.json`;
    assert.deepEqual(
      verified.files.get(name),
      readFileSync(join(f.directory, name)),
      "Missing original or recovery verification",
    );
  }
  const work = temporaryDirectory(t, "json-history-renewal-");
  const retained = join(work, "retained.json");
  const directory = join(work, "publication");
  writeFileSync(retained, JSON.stringify(target));
  for (const file of target.qualification.files) {
    if (
      /^(?:recovery-|archive-verification-17-|no-effect-archive-17-)/u.test(
        file.name,
      )
    )
      continue;
    const path = join(directory, file.name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(file.bytes, "base64"));
  }
  writeFileSync(
    join(directory, "security.json"),
    readFileSync(join(directory, "public-security.json")),
  );
  const fixture = join(work, "provider.json");
  writeFileSync(fixture, JSON.stringify({ ...f, directory, retained }));
  const renew = () =>
    spawnSync(
      process.execPath,
      [
        "--import",
        new URL("./release-history-preparation-hook.mjs", import.meta.url).href,
        "--input-type=module",
        "-e",
        `
      import assert from "node:assert/strict";
      import {readFileSync} from "node:fs";
      import {collectQualifiedTarget} from "./scripts/qualified-release-checkpoint.js";
      const {directory,retained}=JSON.parse(readFileSync(process.env.RELEASE_HISTORY_FIXTURE));
      const result=collectQualifiedTarget(directory,directory,{checkpoint:{tag:"signed-recovery"}});
      assert.deepEqual(result.record,JSON.parse(readFileSync(retained)));
    `,
      ],
      {
        cwd: root,
        env: { ...process.env, RELEASE_HISTORY_FIXTURE: fixture },
        encoding: "utf8",
        windowsHide: true,
        timeout: 30000,
      },
    );
  const renewed = renew();
  assert.equal(renewed.status, 0, renewed.stderr);
  writeFileSync(join(directory, "archive-16-1.jsonl"), "changed");
  assert.equal(renew().status, 1);
});

test("expired archive, recovery and observer runs replay only their exact signed inventories", async (t) => {
  const { readPromotedArchiveProvider } =
    await import("../scripts/release-evidence.js");
  const { f, verified } = prepareArchive(t, "rerun");
  const check = (status, target = verified) =>
    verifyPromotionArchive({
      origin: verified.context.archive,
      matrix: verified.release.matrix,
      directory: f.directory,
      readTarget: () => target,
      readProvider: (phase, origin) =>
        readPromotedArchiveProvider(
          phase,
          origin,
          () => target,
          () => {
            throw Object.assign(new Error("Provider refused lookup"), {
              httpStatus: status,
            });
          },
        ),
    });
  for (const status of [404, 410]) assert.equal(check(status).run.id, 16);
  for (const status of [403, 429, 500])
    assert.throws(() => check(status), /Provider refused lookup/u);
  for (const part of ["provider", "recoveryWriter"]) {
    const changed = structuredClone(verified);
    const observer = changed.providers.find(
      (entry) => entry.phase === "archive-observer",
    );
    observer[part].run.run_attempt++;
    assert.throws(() => check(410, changed), assert.AssertionError);
  }
});

test("recovery observer rerun binds its no-request writer without replacing the original classification settlement", (t) => {
  const { f, verified, target, expected, entries } = prepareArchive(t, "rerun");
  assert.equal(verified.context.archive.run, "16");
  assert.equal(entries[0].noEffect.run, "17");
  assert.equal(entries[1].originalAttempt, 1);
  const observer = verified.providers.find(
    (entry) => entry.phase === "archive-observer",
  );
  assert.equal(observer.recoveryWriter.run.id, 17);
  assert.equal(observer.recoveryWriter.run.run_attempt, 1);
  assert.equal(observer.provider.run.run_attempt, 2);
  promoteRecovered(f, verified, true);
  for (const change of [
    (o) => o.recoveryWriter.jobs.jobs[1].runner_id++,
    (o) => (o.archiveObservation.receipt.subject.publication.run = "17"),
    (o) => (o.archiveObservation.receipt.writer.run = "16"),
    (o) => (o.provider.jobs.jobs[2].conclusion = "failure"),
  ]) {
    const changed = structuredClone(target);
    change(
      changed.qualification.providers.find(
        (entry) => entry.phase === "archive-observer",
      ),
    );
    assert.throws(() => verifyQualifiedTarget(changed, expected));
  }
  for (const name of [
    "recovery-observations.json",
    "recovery-records.json",
    "no-effect-archive-17-1.json",
    "archive-verification-17-1.json",
  ]) {
    const changed = structuredClone(target);
    changed.qualification.files = changed.qualification.files.filter(
      (file) => file.name !== name,
    );
    assert.throws(() => verifyQualifiedTarget(changed, expected));
  }
  for (const [name, replace] of [
    ["archive-verification-16-1.json", (original) => original.releaseId++],
    [
      "recovery-observations.json",
      (rows) => {
        delete rows[0].observed.classification;
      },
    ],
    [
      "recovery-records.json",
      (rows) => rows.push({ ...rows[0], journalSha256: "0".repeat(64) }),
    ],
    [
      "no-effect-archive-17-1.json",
      (marker) => {
        marker.run = "16";
      },
    ],
  ]) {
    const changed = structuredClone(target);
    const file = changed.qualification.files.find((file) => file.name === name);
    const value = JSON.parse(Buffer.from(file.bytes, "base64"));
    replace(value);
    const bytes = Buffer.from(JSON.stringify(value) + "\n");
    Object.assign(file, {
      bytes: bytes.toString("base64"),
      size: bytes.length,
      sha256: sha256(bytes),
    });
    assert.throws(() => verifyQualifiedTarget(changed, expected), name);
  }
  target.qualification.providers = target.qualification.providers.filter(
    (entry) => entry.phase !== "archive-observer",
  );
  assert.throws(() => verifyQualifiedTarget(target, expected));
});
