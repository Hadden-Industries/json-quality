// SPDX-License-Identifier: AGPL-3.0-only
/** Freeze public continuation separately, retaining the original staging journal bytes. */
import assert from "node:assert/strict";
import {
  projectRegistryAttempt,
  retainRegistryProof,
  verifyRegistryObservation,
} from "./registry-proof.js";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  lanes,
  regularBytes,
  save,
  sha256,
  effectJournal,
} from "./release-contract.js";
import {
  refreshAdmission,
  verifyLane,
  verifySecurity,
} from "./release-evidence.js";
import { sealBundle } from "./release-provider.js";
import { producedArtifacts } from "./release-job-artifacts.js";
import { originalStageJournals } from "./release-public-state.js";

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 4);
  const [directory, scratch] = process.argv.slice(2);
  mkdirSync(scratch, { recursive: true });
  const { release, context } = refreshAdmission(
    directory,
    "registry",
    process.env,
    { historyRoot: scratch },
  );
  const originalJournal = sha256(
    regularBytes(join(directory, effectJournal("stage", context.stage))),
  );
  const originalStages = originalStageJournals(directory, context);
  const { acquire, recheck, observed, earlierJobs } = await producedArtifacts(
    process.env.GITHUB_RUN_ID,
    process.env.GITHUB_RUN_ATTEMPT,
    "release-registry.yml",
    { active: true },
  );
  const observedGitObjects = new Set();
  for (const lane of lanes(release.matrix)) {
    const {
      directory: from,
      identity,
      originalJob,
    } = await acquire(
      `registry (${lane.os}, ${lane.node})`,
      `registry-${lane.os}-${lane.node}`,
      scratch,
    );
    verifyLane(from, release, lane, "public registry", { observedGitObjects });
    if (release.schemaVersion >= 7) {
      const publication = JSON.parse(
        regularBytes(join(from, "publication.json")),
      );
      assert.deepEqual(
        publication,
        { release, origins: context.packageOrigins },
        "Registry publication differs from the original stage",
      );
    }
    const to = join(directory, `public-${lane.os}-${lane.node}`);
    if (release.schemaVersion >= 7 && lane.node === release.policy.reference) {
      verifyRegistryObservation(
        JSON.parse(regularBytes(join(from, "registry-channel.json"))),
        release,
        lane,
        JSON.parse(regularBytes(join(directory, "release-review.json"))),
        context.packageOrigins[release.package],
        identity,
        originalJob,
      );
    }
    retainRegistryProof(from, to, release, lane);
    context.artifacts.push(identity);
  }
  const security = await acquire("security", "public-security", scratch);
  const originalSecurity = security.identity.attempt;
  const bytes = regularBytes(join(security.directory, "security.json"));
  verifySecurity(
    JSON.parse(bytes),
    release,
    process.env.MANIFEST_SHA,
    process.env.GITHUB_RUN_ID,
    originalSecurity,
  );
  save(join(directory, "public-security.json"), bytes);
  context.artifacts.push(security.identity);
  if (release.schemaVersion >= 7 && observed.run.run_attempt > 1)
    context.registryHistory = (await earlierJobs()).map((jobs, i) =>
      projectRegistryAttempt(observed.run, i + 1, jobs, context.artifacts),
    );
  await recheck();
  context.registry = {
    run: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    controller: process.env.GITHUB_SHA,
  };
  // Mutate only the continuation index; never the frozen candidate or original request.
  const { writeFileSync } = await import("node:fs");
  const { jsonBytes } = await import("./release-contract.js");
  writeFileSync(join(directory, "context.json"), jsonBytes(context), {
    flush: true,
  });
  save(join(directory, "registry-reconciliation.json"), {
    schemaVersion: context.packageOrigins ? 2 : 1,
    manifestSha256: process.env.MANIFEST_SHA,
    originalStageJournalSha256: originalJournal,
    stage: context.stage,
    ...(context.packageOrigins
      ? { originalStages, origins: context.packageOrigins }
      : {}),
    registry: context.registry,
    state: "publicly-qualified",
    qualification:
      "anonymous exact-version bytes and native signature/provenance plus all frozen recipients",
  });
  assert.equal(
    sha256(
      regularBytes(join(directory, effectJournal("stage", context.stage))),
    ),
    originalJournal,
  );
  assert.deepEqual(originalStageJournals(directory, context), originalStages);
  sealBundle(directory, process.env.MANIFEST_SHA);
}
