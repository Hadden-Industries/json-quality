// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import test from "node:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { qualifyReleaseAssurance } from "../scripts/release-assurance.js";
import { sha256 } from "../scripts/release-records.js";
import { fixtureCheck, qualifiedCiFixture } from "./ci-proof-fixture.js";
import { temporaryDirectory } from "./temporary-directory.js";

test("fresh assurance uses original producing attempts and retains only compact observations", async (t) => {
  const root = temporaryDirectory(t, "json-fresh-assurance-");
  const directory = join(root, "frozen"),
    output = join(root, "security");
  mkdirSync(directory);
  mkdirSync(output);
  const f = qualifiedCiFixture(2);
  const lock = Buffer.from(
    '{"name":"fixture","version":"1.0.0","lockfileVersion":3,"packages":{"":{}}}\n',
  );
  writeFileSync(
    join(directory, "release-manifest.json"),
    JSON.stringify({
      schemaVersion: 3,
      source: { lockSha256: sha256(lock) },
      matrix: f.matrix,
    }),
  );
  writeFileSync(join(directory, "build-package-lock.json"), lock);
  const fresh = (attempt) => ({
    run: {
      ...f.run,
      path: ".github/workflows/release-qualification.yml",
      run_attempt: attempt,
      event: "workflow_dispatch",
      head_branch: "main",
    },
    jobs: {
      total_count: f.records.length,
      jobs: f.records.map(({ lane }, index) => ({
        name: `product / Qualify ${lane.os} / Node ${lane.node}`,
        id: index + 1,
        check_run_url: `https://api.github.com/repos/${f.main.repository}/check-runs/${index + 1}`,
        run_id: f.run.id,
        run_attempt: attempt,
        head_sha: f.run.head_sha,
        runner_id: index + 1,
        started_at: "2026-11-17T00:00:00Z",
        completed_at: "2026-11-17T00:10:00Z",
        status: "completed",
        conclusion: "success",
      })),
    },
  });
  const workspaces = new Set();
  const download = ({ runId: run, expectedArtifact, destination: target }) => {
    const { attempt } = expectedArtifact.binding;
    const workspace = dirname(target);
    const name = expectedArtifact.name;
    assert.equal(Number(run), 71);
    assert.equal(
      attempt,
      1,
      "A retained lane must not be relabelled as attempt 2",
    );
    workspaces.add(workspace);
    mkdirSync(target);
    writeFileSync(join(workspace, `${name}.zip`), "disposable transport");
    for (const layout of ["root", "isolated"]) {
      writeFileSync(join(target, `${layout}-lock.json`), lock);
      writeFileSync(
        join(target, `${layout}-inventory.json`),
        JSON.stringify({ lockSha256: sha256(lock) }),
      );
    }
    return { directory: target };
  };
  const report = {
    auditReportVersion: 2,
    vulnerabilities: {},
    metadata: { vulnerabilities: { total: 0 } },
  };
  const options = {
    environment: {
      GITHUB_RUN_ID: "71",
      GITHUB_RUN_ATTEMPT: "2",
      GITHUB_SHA: f.run.head_sha,
      GITHUB_REPOSITORY_ID: "11",
    },
    now: () => f.now,
    read: async (path) => {
      if (path === "/actions/runs/71") return fresh(2).run;
      if (path === "/actions/runs/71/attempts/1") return fresh(1).run;
      if (path.includes("/jobs?"))
        return fresh(Number(path.split("/")[5])).jobs;
      if (path.startsWith("/check-runs/")) {
        const i = Number(path.split("/")[2]) - 1;
        const { os, node } = f.records[i].lane;
        return fixtureCheck(
          fresh(1).run,
          fresh(1).jobs.jobs[i],
          path.includes("/annotations?"),
          [
            [
              `consumer-${os}-${node}`,
              ".github/workflows/qualification.yml",
              f.consumers[i],
            ],
          ],
        );
      }
      return f.read(path);
    },
    download,
    run: () => JSON.stringify(report),
  };
  await assert.rejects(
    async () =>
      qualifyReleaseAssurance(directory, output, {
        ...options,
        read: async () => {
          throw new Error("Missing original upload metadata");
        },
      }),
    /Missing original upload metadata/u,
  );
  const result = await qualifyReleaseAssurance(directory, output, options);
  assert.equal(result.results.length, 1 + 2 * f.records.length);
  assert.equal(
    result.policySha256,
    sha256(
      readFileSync(
        new URL("../scripts/dependency-audit-policy.js", import.meta.url),
      ),
    ),
  );
  assert.ok(
    readdirSync(output).every(
      (name) => name === "audit-policy.json" || name.endsWith("-audit.json"),
    ),
    "Downloaded ZIPs/recipient directories must not become retained security evidence",
  );
  assert.deepEqual(readdirSync(directory).sort(), [
    "build-package-lock.json",
    "release-manifest.json",
  ]);
  for (const workspace of workspaces)
    assert.equal(existsSync(workspace), false);
  assert.deepEqual(
    readFileSync(join(directory, "build-package-lock.json")),
    lock,
  );
  await assert.rejects(
    qualifyReleaseAssurance(directory, join(root, "failed"), {
      ...options,
      download: (...args) => {
        download(...args);
        throw new Error("interrupted recipient download");
      },
    }),
    /interrupted recipient/u,
  );
  for (const workspace of workspaces)
    assert.equal(
      existsSync(workspace),
      false,
      "Failed collection must also dispose of its transport",
    );
});
