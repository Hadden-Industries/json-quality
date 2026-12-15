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

function observerRerun(directory) {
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
  const publication = { run: "17", attempt: "1", controller: source };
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
  const reviewSha256 = put("release-review.json", {}),
    acceptanceSha256 = put("release-acceptance.json", { version });
  const journalSha256 = put("archive-17-1.jsonl", {
    ...publication,
    manifestSha256,
  });
  const verificationSha256 = put("archive-verification-17-1.json", {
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
    writer: { ...publication, jobId: 11 },
    writerReceipt,
    observer: { run: "17", attempt: "2", controller: source, workflow },
  };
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

test("archive history qualifies the retained writer only through its successful observer rerun", (t) => {
  const work = temporaryDirectory(t, "json-archive-rerun-"),
    output = join(work, "prepared");
  const f = observerRerun(join(work, "original"));
  const fixture = join(work, "provider.json");
  writeFileSync(fixture, JSON.stringify(f));
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      new URL("./release-history-preparation-hook.mjs", import.meta.url).href,
      "scripts/prepare-release-history.js",
      "17",
      "2",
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
  assert.equal(result.status, 0, JSON.stringify(readiness) + result.stderr);
  assert.equal(readiness.state, "prepared");
  assert.equal(readiness.originalWriterAttempt, "1");
  const { entries } = JSON.parse(
    readFileSync(join(output, "release-history.json")),
  );
  assert.equal(entries.length, 2);
  assert.equal(entries[0].provider.jobs.jobs[2].conclusion, "timed_out");
  assert.equal(entries[1].originalAttempt, 1);
  assert.deepEqual(entries[1].archiveObservation, f.archiveObservation);
  const target = JSON.parse(
    readFileSync(join(output, "release-targets", f.manifestSha256 + ".json")),
  );
  const expected = {
    version: f.version,
    manifestSha256: f.manifestSha256,
    releaseId: f.release.id,
  };
  const verified = verifyQualifiedTarget(target, expected);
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
