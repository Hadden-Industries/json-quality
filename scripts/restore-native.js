// SPDX-License-Identifier: AGPL-3.0-only
/** Materialize a checkout's pinned components. Never select new production origins. */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { nativePlatforms } from "../src/native-packages.js";
import { downloadEvidence } from "./download-evidence.js";
import { createRepositoryReader } from "./github-evidence.js";
import { restoreRelease } from "./native-release.js";
import { budgets, native } from "./qualification-process.js";
import {
  requireLiveNativeOrigins,
  verifyNativeSourcePair,
  verifyStagedNativePair,
} from "./release-distribution.js";
import { repository } from "./release-identity.js";
import { readJson, save } from "./release-records.js";

async function restoreUploads({ origins, scratch, read, deadline }) {
  requireLiveNativeOrigins(origins.platforms, Date.now());
  const sources = {};
  for (const [platform, spec] of Object.entries(nativePlatforms)) {
    const { binding, createdAt, expiresAt } = origins.platforms[platform];
    const destination = join(scratch, platform);
    // Keep the full provider run record stable across the two transfer
    // barriers, including fields outside the source-controlled binding.
    const metadata = await read("/actions/artifacts/" + binding.artifactId);
    await downloadEvidence({
      id: binding.artifactId,
      destination,
      read,
      deadline,
      runId: binding.runId,
      repositoryId: binding.repositoryId,
      headSha: binding.headSha,
      requireExecutable: platform === "linux-x64" ? spec.executable : undefined,
      expectedArtifact: {
        id: binding.artifactId,
        name: binding.name,
        digest: binding.artifactDigest,
        size_in_bytes: binding.size,
        workflow_run: metadata.workflow_run,
        created_at: createdAt,
        expires_at: expiresAt,
      },
    });
    sources[platform] = destination;
  }
  requireLiveNativeOrigins(origins.platforms, Date.now());
  return sources;
}

export async function restoreNative({ replace = false, release, read } = {}) {
  const root = process.cwd();
  const origins = readJson("native/production-origins.json");
  if (
    !replace &&
    Object.values(nativePlatforms).some(({ directory }) =>
      existsSync(directory),
    )
  ) {
    assert.equal(
      release,
      undefined,
      "Use --replace to restore a specific release over an existing cache",
    );
    try {
      verifyStagedNativePair(root, origins);
      return "the local cache";
    } catch (cause) {
      throw new Error(
        "Local native payloads differ. Review them before running restore-native.js --replace.",
        { cause },
      );
    }
  }

  verifyNativeSourcePair(root, origins);
  const deadline = Date.now() + budgets.collection;
  read ??= createRepositoryReader({
    repository,
    token: process.env.GH_TOKEN || process.env.GITHUB_TOKEN,
    publicReleases: true,
    budgetMs: budgets.collection,
    deadline,
  });
  // Python resolves Windows 8.3 aliases before comparing the staging paths.
  const scratch = mkdtempSync(
    join(realpathSync.native(tmpdir()), "json-quality-native-"),
  );
  try {
    const version = release ?? readJson("package.json").version;
    const published = await restoreRelease({ version, origins, scratch, read });
    if (release !== undefined)
      assert.ok(published, "Requested release is unavailable");
    const sources =
      published ?? (await restoreUploads({ origins, scratch, read, deadline }));
    const request = join(scratch, "restore.json");
    save(request, { origins, sources });
    native(
      process.platform === "win32" ? "python" : "python3",
      [
        "-B",
        "native/stage.py",
        "--restore-pair",
        request,
        ...(replace ? ["--replace"] : []),
      ],
      {
        phase: "native-restore",
        timeout: Math.min(deadline - Date.now(), budgets.check),
      },
    );
    verifyStagedNativePair(root, origins);
    return published
      ? "GitHub Release v" + version
      : "pinned GitHub Actions artifacts";
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { replace: { type: "boolean" }, release: { type: "string" } },
  });
  console.log(
    "Verified both native components from " +
      (await restoreNative(values)) +
      ".",
  );
}
