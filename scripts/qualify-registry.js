// SPDX-License-Identifier: AGPL-3.0-only
/** Anonymous exact-version readback; all public behavior reuses qualify-package.js. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { retainRegistryProof } from "./registry-proof.js";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { retryDelay, transientReadError } from "./github-evidence.js";
import { artifactLimits } from "./artifact-policy.js";
import {
  regularBytes,
  save,
  verifyArchive,
  releasePackages,
  releaseNpmTag,
} from "./release-contract.js";
import {
  nativePlatformSpec,
  nativePlatforms,
  distribution,
} from "../src/native-packages.js";
import { verifyBundle } from "./release-evidence.js";
import { budgets, native } from "./qualification-process.js";

export async function registryBytes(
  url,
  maximum,
  fetcher = fetch,
  {
    now = Date.now,
    sleep = delay,
    deadline = now() + budgets.registry,
    collection = { bytes: 0 },
  } = {},
) {
  const location = new URL(url);
  assert.equal(location.origin, "https://registry.npmjs.org");
  assert.ok(!location.username && !location.password);
  for (let attempt = 0; ; attempt++) {
    const remaining = deadline - now();
    assert.ok(
      remaining > 0,
      "Registry availability observation budget exhausted",
    );
    let response;
    try {
      response = await fetcher(location, {
        redirect: "error",
        signal: AbortSignal.timeout(remaining),
      });
      if (response.status === 200) {
        const chunks = [];
        let size = 0;
        for await (const chunk of response.body) {
          size += chunk.byteLength;
          collection.bytes += chunk.byteLength;
          assert.ok(size <= maximum, "Registry response exceeds bound");
          assert.ok(
            collection.bytes <= artifactLimits.collectionBytes,
            "Registry collection exceeds bound",
          );
          assert.ok(
            now() < deadline,
            "Registry availability observation budget exhausted",
          );
          chunks.push(chunk);
        }
        return Buffer.concat(chunks);
      }
      assert.ok(
        [404, 408, 429].includes(response.status) ||
          (response.status >= 500 && response.status <= 599),
        `Public version unavailable: HTTP ${response.status}`,
      );
      await response.body?.cancel?.();
    } catch (error) {
      if (!transientReadError(error)) throw error;
    }
    const wait = retryDelay(response, Math.min(attempt, 6), now(), () => 0);
    assert.ok(
      wait < deadline - now(),
      "Registry availability observation budget exhausted",
    );
    console.error(
      JSON.stringify({
        phase: "registry-observation",
        state: "retry",
        url: location.href,
        attempt: attempt + 1,
        waitMs: wait,
        remainingMs: deadline - now(),
      }),
    );
    await sleep(wait);
  }
}
/** Fetch the package document once, keeping the tags and versions in the same observation. */
export async function readPublicPackage(name, observation, fetcher) {
  const metadata = JSON.parse(
    await registryBytes(
      "https://registry.npmjs.org/" + encodeURIComponent(name),
      artifactLimits.metadataBytes,
      fetcher,
      observation,
    ),
  );
  assert.equal(metadata.name, name);
  const labels = metadata["dist-tags"];
  assert.ok(labels && typeof labels === "object" && !Array.isArray(labels));
  return metadata;
}

/** Public recipients need only the tag projection. */
export async function readPublicTags(name, observation, fetcher) {
  return (await readPublicPackage(name, observation, fetcher))["dist-tags"];
}

export function verifyPublicMetadata(metadata, release) {
  assert.equal(metadata.name, release.package);
  assert.equal(metadata.version, release.version);
  assert.equal(metadata.license, "AGPL-3.0-only");
  assert.equal(metadata.dist.integrity, release.archive.integrity);
  const url = new URL(metadata.dist.tarball);
  assert.equal(url.origin, "https://registry.npmjs.org");
  assert.ok(!url.username && !url.password);
  assert.ok(
    metadata.dist.attestations?.url && metadata.dist.signatures?.length,
    "Native signatures and provenance metadata required",
  );
  if (release.schemaVersion >= 5) {
    assert.equal(metadata.optionalDependencies, undefined);
    assert.deepEqual(metadata.jsonQuality, distribution);
  } else if (release.platformArchives) {
    assert.deepEqual(
      metadata.optionalDependencies,
      Object.fromEntries(
        release.platformArchives.map((entry) => [
          entry.package,
          release.version,
        ]),
      ),
    );
  } else if (release.platform) {
    const spec = nativePlatforms[release.platform];
    for (const key of ["os", "cpu", "libc"])
      assert.deepEqual(
        metadata[key],
        spec[key],
        `Wrong native ${key} selection`,
      );
  }
}
/** Read the selected and default tags together on each reference runtime. */
export async function observeRegistryChannel(
  release,
  context,
  review,
  lane,
  observation,
  { env = process.env, tags = readPublicTags, now = Date.now } = {},
) {
  assert.equal(lane.node, release.policy.reference);
  assert.ok(release.matrix.os.includes(lane.os));
  const tag = releaseNpmTag(review);
  const labels = await tags(release.package, observation);
  const selected = labels[tag],
    latest = labels.latest ?? null;
  assert.equal(selected, release.version, "Unexpected selected npm channel");
  assert.equal(
    latest,
    tag === "latest"
      ? release.version
      : review.priorAvailability.npmLatest[release.package],
    "Unexpected public npm default",
  );
  const run = Number(env.GITHUB_RUN_ID),
    attempt = Number(env.GITHUB_RUN_ATTEMPT),
    checkRunId = Number(env.REGISTRY_CHECK_RUN_ID);
  for (const id of [run, attempt, checkRunId])
    assert.ok(Number.isSafeInteger(id) && id > 0);
  return {
    schemaVersion: 1,
    package: release.package,
    version: release.version,
    tag,
    selected,
    latest,
    stage: context.packageOrigins[release.package],
    os: lane.os,
    node: lane.node,
    run,
    attempt,
    checkRunId,
    observedAt: new Date(now()).toISOString(),
  };
}

async function qualifyRegistry(directory, destination, scratch) {
  const output = join(scratch, "reports");
  mkdirSync(output);
  const release = verifyBundle(directory, process.env.MANIFEST_SHA);
  const context = JSON.parse(regularBytes(join(directory, "context.json")));
  const platform = nativePlatformSpec().platform;
  const observation = {
    deadline: Date.now() + budgets.registry,
    collection: { bytes: 0 },
  };
  for (const subject of releasePackages(release)) {
    const metadata = JSON.parse(
      await registryBytes(
        `https://registry.npmjs.org/${encodeURIComponent(subject.package)}/${encodeURIComponent(release.version)}`,
        1048576,
        undefined,
        observation,
      ),
    );
    verifyPublicMetadata(metadata, subject.platform ? subject : release);
    save(
      join(
        output,
        subject.platform
          ? `registry-metadata-${subject.platform}.json`
          : "registry-metadata.json",
      ),
      metadata,
    );
    if (subject.platform && subject.platform !== platform) continue;
    const archive = await registryBytes(
      metadata.dist.tarball,
      subject.archive.size,
      undefined,
      observation,
    );
    verifyArchive(archive, subject.archive);
    // Public bytes have been independently acquired; install remains an anonymous registry install.
    save(join(scratch, subject.archive.filename), archive);
  }
  const tarball = join(scratch, release.archive.filename);
  // Keep the tag read inside the shared registry lookup budget. Installation
  // runs under its own deadline and never uploads a partial report set.
  const lane = {
    os: process.env.REGISTRY_OS,
    node: process.env.JSON_QUALITY_EXPECTED_NODE,
  };
  if (release.schemaVersion >= 7 && lane.node === release.policy.reference) {
    const review = JSON.parse(
      regularBytes(join(directory, "release-review.json")),
    );
    save(
      join(output, "registry-channel.json"),
      await observeRegistryChannel(release, context, review, lane, observation),
    );
  }
  const proof = join(directory, `${release.archive.filename}.provenance.json`);
  const publication = join(output, "publication.json");
  save(
    publication,
    context.packageOrigins
      ? { release, origins: context.packageOrigins }
      : { release, origin: context.stage },
  );
  const npm = process.env.JSON_QUALITY_CONSUMER_NPM;
  assert.ok(npm);
  assert.ok(
    release.matrix.node.includes(process.env.JSON_QUALITY_EXPECTED_NODE),
  );
  for (const layout of ["root", "isolated"])
    native(
      process.execPath,
      [
        "scripts/qualify-package.js",
        "--archive",
        tarball,
        "--provenance",
        proof,
        "--npm",
        npm,
        "--registry",
        "--layout",
        layout,
        "--evidence",
        output,
        "--publication",
        publication,
        "--signatures",
        "--expected-node",
        process.env.JSON_QUALITY_EXPECTED_NODE,
        "--expected-npm",
        release.policy.consumerNpm,
        "--output",
        join(output, `${layout}-result.json`),
      ],
      { phase: `public-${layout}-consumer`, timeout: budgets.suite },
    );
  retainRegistryProof(output, destination, release, lane);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 4);
  const [directory, destination] = process.argv
    .slice(2)
    .map((value) => resolve(value));
  const scratch = mkdtempSync(join(tmpdir(), "registry-recipient-"));
  try {
    await qualifyRegistry(directory, destination, scratch);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
