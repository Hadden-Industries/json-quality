// SPDX-License-Identifier: AGPL-3.0-only
/** External native provider observations. No live credentials or repository writes. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repository = "Hadden-Industries/json-quality";
const controller = "3".repeat(40);
const wrapper = ".github/workflows/native.yml";
const workflow = ".github/workflows/native-producer.yml";
const root = new URL("../", import.meta.url);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const platforms = ["linux-x64", "win32-x64"];

/** Offline writer tests use fixed transport observations, separate from the real ZIP cases below. */
export function fixtureOrigin(
  platform,
  files,
  sourceInputsSha256,
  zip,
  scope = "full",
) {
  const i = platforms.indexOf(platform);
  return {
    schemaVersion: 2,
    selectedAttempt: 1,
    scope,
    files,
    sourceInputsSha256,
    createdAt: "2026-01-01T00:02:00Z",
    expiresAt: "2026-01-15T00:02:00Z",
    binding: {
      schemaVersion: 1,
      artifactDigest: "sha256:" + (zip ? sha(zip) : String(i + 1).repeat(64)),
      artifactId: 60 + i,
      attempt: 1,
      checkRunId: 70 + i,
      checkSuiteId: 90,
      role: "native-" + platform + "-" + scope,
      runId: 40,
      repository,
      repositoryId: 41,
      headRepositoryId: 41,
      headSha: controller,
      workflow,
      runWorkflow: wrapper,
      jobId: 50 + i,
      jobName: "native / Native / " + platform,
      name: "native-" + platform + "-" + controller + "-" + scope + "-1",
      size: zip?.length ?? 42,
    },
  };
}

// Reviewed producer fixtures from a4fdf415. A changed candidate must never
// silently redefine the file roster of the simulated original jobs.
const originals = {
  "linux-x64":
    "01dfdbc9638224ecc245eb80355f100f02c76831a52c95b2a4923d736c56b889",
  "win32-x64":
    "2fde29e3fb9d1a2d6e9424ec82bf406f56b35dda3a9cac4d0c7655042bf2d27a",
};
export function verifyOriginal(directory, platform) {
  const raw = readFileSync(join(directory, "build-evidence.json"));
  assert.equal(sha(raw), originals[platform]);
  const build = JSON.parse(raw);
  const files = readdirSync(directory, {
    recursive: true,
    withFileTypes: true,
  }).filter((entry) => !entry.isDirectory());
  assert.equal(files.length, Object.keys(build.artifactFiles).length + 1);
  for (const [member, digest] of Object.entries(build.artifactFiles))
    assert.equal(sha(readFileSync(join(directory, member))), digest, member);
  return build;
}

// Build the transport independently of the maintained uploader. The deliberately
// changed ZIPs have correct provider digests and must still fail intake.
function producerZip(platform, scenario) {
  const script = `
import io, json, pathlib, sys, zipfile
source, scenario = pathlib.Path(sys.argv[1]), sys.argv[2]
archive = io.BytesIO()
with zipfile.ZipFile(archive, "w") as out:
    for path in sorted(source.rglob("*")):
        if not path.is_file(): continue
        name = path.relative_to(source).as_posix()
        data = path.read_bytes()
        if name == "json-quality-engine.dll" and scenario == "engine":
            data = bytes([data[0] ^ 1]) + data[1:]
        if name == "build-evidence.json" and source.name == "win32-x64":
            evidence = json.loads(data)
            if scenario == "producer-record":
                evidence["sourceInputs"]["native/build.py"] = "0"*64
                data = json.dumps(evidence).encode()
            if scenario == "two-clients":
                del evidence["artifactFiles"]["json-quality-engine.dll"]
                data = json.dumps(evidence).encode()
        info = zipfile.ZipInfo(name)
        info.external_attr = (0o100755 if name == "json-quality-native" and scenario != "mode" else 0o100644) << 16
        out.writestr(info, data)
    if scenario == "extra" and source.name == "linux-x64":
        out.writestr("unexpected.txt", b"unrecognized")
sys.stdout.buffer.write(archive.getvalue())`;
  const result = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    [
      "-B",
      "-c",
      script,
      fileURLToPath(new URL("native/prebuilt/" + platform, root)),
      scenario,
    ],
    { windowsHide: true, timeout: 30000, maxBuffer: 16000000 },
  );
  assert.equal(result.status, 0, result.stderr?.toString());
  return result.stdout;
}

export function nativeProvider(caseName, scope = "full") {
  const origins = { schemaVersion: 2, repository, platforms: {} };
  const jobs = [];
  const data = new Map();
  const run = {
    id: 40,
    run_attempt: 1,
    event: caseName === "pr" ? "pull_request" : "workflow_dispatch",
    path: wrapper,
    head_sha: controller,
    status: "completed",
    conclusion: "success",
    check_suite_id: 90,
    repository: { id: 41, full_name: repository },
    head_repository: { id: 41, full_name: repository },
  };
  data.set("/actions/runs/40/attempts/1", run);
  for (const [i, platform] of platforms.entries()) {
    const build = verifyOriginal(
      fileURLToPath(new URL("native/prebuilt/" + platform, root)),
      platform,
    );
    const zip = producerZip(platform, caseName);
    const buildBytes = readFileSync(
      new URL("native/prebuilt/" + platform + "/build-evidence.json", root),
    );
    const files = {
      "build-evidence.json": sha(buildBytes),
      ...build.artifactFiles,
    };
    const origin = (origins.platforms[platform] = fixtureOrigin(
      platform,
      files,
      build.sourceInputsSha256,
      zip,
      scope,
    ));
    // The real Python adoption subprocess sees the system clock. Use a fixed
    // future provider epoch here while preserving historical writer fixtures.
    origin.createdAt = "2099-01-01T00:02:00Z";
    origin.expiresAt = "2099-01-15T00:02:00Z";
    const { binding: b } = origin;
    jobs.push({
      id: b.jobId,
      name: b.jobName,
      run_id: 40,
      run_attempt: 1,
      head_sha: controller,
      status: "completed",
      conclusion: "success",
      check_run_url: `https://api.github.com/repos/${repository}/check-runs/${70 + i}`,
      runner_id: 100 + i,
      labels: [i === 0 ? "ubuntu-26.04" : "windows-2025"],
      started_at: "2099-01-01T00:01:00Z",
      completed_at: "2099-01-01T00:03:00Z",
      steps: [
        {
          name: "Retain Linux symbols outside the npm payload",
          conclusion: platform === "linux-x64" ? "success" : "skipped",
        },
        {
          name: "Qualify both bindings and public installed resolution",
          conclusion: scope === "full" ? "success" : "skipped",
        },
        {
          name: "Identify production-only evidence",
          conclusion: scope === "full" ? "skipped" : "success",
        },
        {
          name: "Acknowledge designated production under the original check",
          conclusion: "success",
        },
      ],
    });
    data.set("/check-runs/" + (70 + i), {
      id: 70 + i,
      app: { id: 15368 },
      check_suite: { id: 90 },
      head_sha: controller,
      details_url: `https://github.com/${repository}/actions/runs/40/job/${50 + i}`,
      status: "completed",
      conclusion: "success",
      output: { annotations_count: 1 },
    });
    data.set("/check-runs/" + (70 + i) + "/annotations?per_page=100&page=1", [
      {
        title: "json-quality-native-artifact-v1",
        annotation_level: "notice",
        path: workflow,
        start_line: 1,
        end_line: 1,
        message: JSON.stringify({
          artifactDigest: b.artifactDigest,
          artifactId: 60 + i,
          attempt: 1,
          checkRunId: 70 + i,
          role: b.role,
          runId: 40,
        }),
      },
    ]);
    data.set("/actions/artifacts/" + (60 + i), {
      id: 60 + i,
      name: b.name,
      digest: b.artifactDigest,
      expired: false,
      size_in_bytes: zip.length,
      created_at: origin.createdAt,
      expires_at: origin.expiresAt,
      workflow_run: {
        id: 40,
        repository_id: 41,
        head_repository_id: 41,
        head_sha: controller,
      },
    });
    data.set("/actions/artifacts/" + (60 + i) + "/zip", zip);
  }
  jobs.push({
    id: 52,
    name: "native / Native / address and undefined behavior sanitizers",
    run_id: 40,
    run_attempt: 1,
    head_sha: controller,
    status: "completed",
    conclusion: scope === "full" ? "success" : "skipped",
  });
  data.set("/actions/runs/40/attempts/1/jobs?per_page=100", {
    total_count: jobs.length,
    jobs,
  });
  for (const path of [wrapper, workflow, "native/build.py"])
    data.set("/contents/" + path + "?ref=" + controller, {
      type: "file",
      path,
      encoding: "base64",
      content: readFileSync(new URL(path, root)).toString("base64"),
    });
  const requests = [];
  return {
    caseName,
    origins,
    data,
    requests,
    selection: { runId: 40, selectedAttempt: 1, controller, scope },
    now: () => Date.parse("2099-01-02T00:00:00Z"),
    read: async (path) => {
      requests.push(path);
      assert.ok(data.has(path), "Unexpected provider read " + path);
      return data.get(path);
    },
  };
}
