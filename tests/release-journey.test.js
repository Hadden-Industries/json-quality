// SPDX-License-Identifier: AGPL-3.0-only
/** Nonpublishing rehearsal. Provider runs and installed observations are simulated. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { reuseQualification } from "../scripts/release-reuse.js";
import { qualifyReleaseAssurance } from "../scripts/release-assurance.js";
import { verifyLane } from "../scripts/release-qualification-contract.js";
import {
  verifyBuildEvidence,
  releaseCommit,
} from "../scripts/release-promotion-evidence.js";
import {
  prepareStageRequest,
  preflightDispatch,
} from "../scripts/release-dispatch-preflight.js";
import { prepareWriterAdmission } from "../scripts/release-writer-admission.js";
import { captureStageInventory } from "../scripts/release-stage-inventory.js";
import { inspectStagedTarball } from "../scripts/verify-staged-tarball.js";
import { qualificationResult, writerWorld } from "./release-entry-fixture.mjs";
import { restorePair, encodeRestore } from "./restore-pair-fixture.js";
import { reopenRestorePair } from "../scripts/restore-rehearsal.js";
import { simulateAvailability } from "../scripts/restore-simulation.js";
import { qualifySecurity } from "../scripts/release-security.js";
import { nodeSupport } from "../scripts/node-matrix.js";
import { downloadEvidence } from "../scripts/download-evidence.js";
import {
  prepareJourney,
  materializeFresh,
  measureReads,
  cleanAudit,
  hash,
  encode,
  analysisProvider,
} from "./release-journey-fixture.mjs";

test("simulated partial rerun preserves original ZIPs, holds missing evidence and admits only separately selected fresh work", async (t) => {
  const writer = writerWorld(t, "stage", { cutover: true });
  const journey = await prepareJourney(writer);
  const { fixture, options, transfers, receipt, manifest, original } = journey;
  const held = join(writer.root, "held");
  const expire = async (path, ...args) => {
    const response = await options.read(path, ...args);
    return path === "/actions/artifacts/600"
      ? { ...response, expired: true }
      : response;
  };
  await assert.rejects(
    reuseQualification({ ...options, destination: held, read: expire }),
    { code: "EVIDENCE_ARTIFACT_EXPIRED" },
  );
  assert.equal(existsSync(held), false);
  assert.deepEqual(
    transfers,
    [],
    "Unavailable evidence must stop before any release package transfer",
  );
  const reuseReads = { requests: 0, transferBytes: 0 };
  const result = await reuseQualification({
    ...options,
    read: measureReads(options.read, reuseReads),
  });
  assert.deepEqual(result, {
    reused: "true",
    source: fixture.ctx.sha,
    originalRun: 71,
    originalAttempt: 2,
  });
  assert.deepEqual(transfers, [502, ...fixture.records.map((_, i) => 600 + i)]);
  const promoted = JSON.parse(
    readFileSync(join(options.destination, "release-manifest.json")),
  );
  assert.deepEqual(verifyBuildEvidence(promoted, options.destination), receipt);
  assert.deepEqual(
    readFileSync(join(options.destination, "build-manifest.json")),
    manifest,
  );
  assert.equal(promoted.schemaVersion, 8);
  assert.equal(promoted.version, "2.0.0");
  assert.equal(releaseCommit(promoted), writer.env.GITHUB_SHA);
  assert.notEqual(promoted.source.commit, releaseCommit(promoted));
  assert.ok(receipt.lanes.every((lane) => lane.runAttempt === 1));
  assert.equal(receipt.runAttempt, 2);

  const directory = join(writer.root, "fresh");
  const fresh = spawnSync(
    process.execPath,
    ["scripts/release-reuse.js", directory],
    {
      env: {
        ...options.environment,
        GITHUB_RUN_ID: "73",
        FORCE_FRESH: "true",
        GITHUB_OUTPUT: join(writer.root, "fresh-mode"),
        npm_execpath: process.env.npm_execpath,
      },
      encoding: "utf8",
      windowsHide: true,
      timeout: 30000,
    },
  );
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(JSON.parse(fresh.stdout).fresh, "true");
  assert.deepEqual(
    readFileSync(join(writer.root, "fresh-mode"), "utf8")
      .trimEnd()
      .split(/\r?\n/u)
      .sort(),
    ["fresh=true", "reused=false"],
    "The Actions output must enable both fresh qualification jobs",
  );
  assert.equal(
    existsSync(directory),
    false,
    "Fresh selection alone cannot produce a qualified release",
  );
  const uploaded = materializeFresh(directory, journey);
  const separate = () => {
    for (const { lane } of fixture.records)
      assert.equal(
        existsSync(join(directory, `candidate-${lane.os}-${lane.node}`)),
        false,
        "Fresh producer must not embed recipient uploads",
      );
  };
  separate();
  const rebuilt = uploaded.release;
  assert.equal(rebuilt.schemaVersion, 7);
  assert.equal(rebuilt.promotion, undefined);
  assert.equal(rebuilt.source.commit, releaseCommit(promoted));
  // A fresh run is a separate provider world so it cannot replay the promoted stage.
  const freshWorld = writerWorld(t, "stage", { cutover: true });
  const inspections = [];
  for (const [release, root, world] of [
    [promoted, options.destination, writer],
    [rebuilt, directory, freshWorld],
  ]) {
    assert.deepEqual(
      readFileSync(join(root, release.archive.filename)),
      original,
    );
    const review = qualifySecurity(
      root,
      analysisProvider(
        release.source.commit,
        Boolean(release.promotion),
        fixture.now,
      ),
    );
    assert.equal(review.source, release.source.commit);
    assert.equal(review.scans.length, receipt.assurance.scans.length);
    if (release.promotion)
      assert.equal(
        review.original.proofSha256,
        hash(readFileSync(join(root, "build-qualification.json"))),
      );
    else assert.equal(review.original, undefined);
    const auditRequests = [];
    if (!release.promotion) {
      for (const [fault, reason] of [
        ["missing", /Missing original fresh recipient/u],
        ["invalid", /Original consumer digest differs: isolated-result.json/u],
      ]) {
        const output = join(writer.root, "blocked-" + fault);
        await assert.rejects(
          qualifyReleaseAssurance(root, output, {
            ...uploaded.active(fault),
            run: () => {
              auditRequests.push("unexpected");
              return JSON.stringify(cleanAudit);
            },
          }),
          reason,
        );
        assert.deepEqual(auditRequests, []);
        assert.equal(existsSync(output), false);
        separate();
      }
    }
    const active = release.promotion ? {} : uploaded.active();
    const audits = await qualifyReleaseAssurance(
      root,
      join(root, "current-audit"),
      {
        ...active,
        run: (args, { cwd }) => {
          assert.equal(args[0], "audit");
          assert.ok(args.includes("--package-lock-only"));
          auditRequests.push(
            JSON.parse(readFileSync(join(cwd, "package-lock.json"))).name,
          );
          return JSON.stringify(cleanAudit);
        },
      },
    );
    assert.equal(auditRequests.length, 1 + 2 * fixture.records.length);
    assert.equal(new Set(auditRequests).size, 1 + 2 * fixture.records.length);
    assert.equal(audits.results.length, auditRequests.length);
    if (!release.promotion) {
      separate();
      assert.deepEqual(
        active.transfers.map((item) => item.id),
        uploaded.recipientIds,
      );
    }
    const manifestSha256 = hash(
      readFileSync(join(root, "release-manifest.json")),
    );
    const assembled = release.promotion
      ? root
      : await uploaded.assemble(manifestSha256, active.transfers);
    assert.deepEqual(
      readFileSync(join(assembled, release.archive.filename)),
      original,
    );
    assert.equal(
      hash(readFileSync(join(assembled, "build-package-lock.json"))),
      audits.results[0].graphLockSha256,
    );
    assert.deepEqual(
      JSON.parse(
        readFileSync(join(assembled, "current-audit", "audit-policy.json")),
      ),
      audits,
    );
    const minimal = JSON.parse(journey.minimalLock);
    assert.deepEqual(Object.keys(minimal.packages), [
      "",
      "node_modules/" + release.package,
    ]);
    assert.equal(
      minimal.packages["node_modules/" + release.package].integrity,
      release.archive.integrity,
    );
    for (const [index, { lane }] of fixture.records.entries()) {
      const path = join(assembled, "candidate-" + lane.os + "-" + lane.node);
      const originalReceipt = release.promotion
        ? { ciReceipt: receipt }
        : { fresh: { run: 73, attempt: 1, manifestSha256 } };
      verifyLane(path, release, lane, "transported archive", originalReceipt);
      const layouts = ["root", "isolated"].map((layout) => {
        const bytes = readFileSync(join(path, layout + "-result.json"));
        const lock = readFileSync(join(path, layout + "-lock.json"));
        const { minimalCli, standaloneCli } = JSON.parse(bytes);
        assert.notEqual(
          minimalCli.generatedLockSha256,
          hash(lock),
          "A minimal CLI installation has no ESLint graph",
        );
        assert.equal(minimalCli.generatedLockSha256, hash(journey.minimalLock));
        assert.equal(
          standaloneCli.generatedLockSha256,
          hash(journey.minimalLock),
        );
        assert.ok(JSON.parse(lock).packages["node_modules/eslint"]);
        const inventory = JSON.parse(
          readFileSync(join(path, layout + "-inventory.json")),
        );
        assert.equal(inventory.lockSha256, hash(lock));
        const audit = audits.results.find(
          (row) => row.name === `${lane.os}-${lane.node}-${layout}`,
        );
        assert.equal(audit.graphLockSha256, inventory.lockSha256);
        return hash(lock);
      });
      assert.notEqual(layouts[0], layouts[1]);
      if (index === 0) {
        const isolated = join(path, "isolated-result.json");
        const bytes = readFileSync(isolated);
        const frozen = JSON.parse(bytes);
        try {
          writeFileSync(isolated, Buffer.concat([bytes, Buffer.from("\n")]));
          assert.deepEqual(JSON.parse(readFileSync(isolated)), frozen);
          assert.throws(
            () =>
              verifyLane(
                path,
                release,
                lane,
                "transported archive",
                originalReceipt,
              ),
            /digest differs: isolated-result/u,
          );
        } finally {
          writeFileSync(isolated, bytes);
        }
        verifyLane(path, release, lane, "transported archive", originalReceipt);
      }
    }
    inspections.push(
      await stageAndInspect(
        world,
        assembled,
        release,
        manifestSha256,
        inspections[0],
      ),
    );
  }
  t.diagnostic(
    "Simulated " +
      fixture.records.length +
      " lanes, " +
      transfers.length +
      " original CI ZIPs, " +
      uploaded.recipientIds.length +
      " fresh recipient ZIPs reopened after audit, " +
      (1 + 2 * fixture.records.length) +
      " frozen audits per route, one acknowledged stage per independent provider.",
  );
  assert.deepEqual(inspections[0].observed, inspections[1].observed);
  assert.ok(reuseReads.transferBytes >= original.length);
  assert.ok(uploaded.reads.transferBytes > uploaded.uploadBytes);
  t.diagnostic(
    "Simulated successful evidence reads " +
      JSON.stringify({
        ciReuse: reuseReads,
        freshAssuranceAndAssembly: uploaded.reads,
        freshProducerAndRecipientZipBytes: uploaded.uploadBytes,
      }),
  );
  for (const key of ["manifestSha256", "reviewSha256", "journalSha256"])
    assert.notEqual(inspections[0][key], inspections[1][key], key);
});

async function stageAndInspect(
  world,
  directory,
  release,
  manifestSha256,
  otherInspection,
) {
  const qualification = { run: release.promotion ? "72" : "73", attempt: "3" };
  const controller = releaseCommit(release);
  const observed = qualificationResult(release, Number(qualification.run), 3);
  const approval = JSON.parse(world.env.REVIEW_JSON);
  const pair = restorePair({
    release,
    qualification,
    manifestSha256,
    controller,
    acceptedAt: approval.acceptedAt,
    observedAt: new Date(Date.parse(approval.acceptedAt) - 5000).toISOString(),
    simulate(candidate, legacy, platform) {
      const location = join(world.root, "rehearse-" + platform);
      mkdirSync(location);
      return simulateAvailability(candidate, legacy, location);
    },
  });
  const review = {
    ...approval,
    restoreRehearsal: pair.review.restoreRehearsal,
    qualification,
    source: release.source.commit,
    manifestSha256,
  };
  const review_json = encode(review).toString("utf8");
  const reviewSha256 = hash(Buffer.from(review_json));
  const pending = captureStageInventory(
    "stage",
    manifestSha256,
    reviewSha256,
    ([key]) =>
      key === "--version"
        ? nodeSupport.producerNpm.version
        : key === "whoami"
          ? "maksymshostak"
          : "[]",
  );
  const request = prepareStageRequest({
    ref: "main",
    inputs: { review_json, stage_inventory_json: JSON.stringify(pending) },
  });
  const workflow = parse(
    readFileSync(".github/workflows/stage-release.yml", "utf8"),
  );
  const preflight = (value) =>
    preflightDispatch(workflow, value, {
      release,
      manifestSha256,
      controller,
      observe: () => ({
        observed,
        acquire: async (job, role) => {
          assert.equal(
            job,
            release.promotion ? "resolve" : "product / Reference producer",
          );
          assert.equal(role, "qualified-producer");
          return { directory };
        },
        recheck: async () => {},
      }),
      list: () => [],
      checkMain: (env) => assert.equal(env.GITHUB_SHA, controller),
    });
  const relabelled = structuredClone(request);
  relabelled.inputs.qualification_attempt = "1";
  await assert.rejects(() => preflight(relabelled), /qualification attempt/u);
  assert.equal(world.state().mutations.length, 0);
  assert.ok((await preflight(request)).valid);
  const originals = Object.fromEntries(
    Object.entries(pair.receipts).map(([platform, value]) => [
      platform,
      encodeRestore(value),
    ]),
  );
  const reopen = (receipts) =>
    reopenRestorePair({
      ...pair,
      review,
      read: (platform) => receipts[platform],
    });
  assert.throws(
    () => reopen({ ...originals, "linux-x64": originals["win32-x64"] }),
    /Reviewed restore receipt changed/u,
  );
  assert.equal(world.state().mutations.length, 0);
  reopen(originals);
  for (const [platform, bytes] of Object.entries(originals))
    writeFileSync(join(directory, "restore-" + platform + ".json"), bytes, {
      flag: "wx",
    });
  const context = {
    ...JSON.parse(readFileSync(join(world.directory, "context.json"))),
    qualification,
  };
  for (const [name, bytes] of [
    ["release-review.json", Buffer.from(request.inputs.review_json)],
    ["context.json", encode(context)],
    ["signed-tag.json", readFileSync(join(world.directory, "signed-tag.json"))],
    ["qualification-provider.json", encode(observed)],
  ])
    writeFileSync(join(directory, name), bytes, { flag: "wx" });
  const environment = {
    ...world.env,
    ...Object.fromEntries(
      Object.entries(request.inputs).map(([name, value]) => [
        name.toUpperCase(),
        value,
      ]),
    ),
  };
  const admission = prepareWriterAdmission(
    directory,
    "stage",
    { release, context },
    environment,
  );
  const artifact = world.retainNativeArtifact(
    50,
    "admitted-stage-1",
    directory,
  );
  const cold = join(world.root, "stage-input");
  const provider = world.state();
  await downloadEvidence({
    id: artifact.id,
    destination: cold,
    runId: 17,
    repositoryId: 11,
    headSha: controller,
    read: async (path) =>
      path.endsWith("/zip")
        ? Buffer.from(provider.binary[path.slice(1)], "base64")
        : provider.routes[path.slice(1)],
  });
  assert.equal(
    hash(readFileSync(join(cold, "writer-admission.json"))),
    admission.sha256,
  );
  // The existing fixture denies project dependencies and replaces every external writer process.
  const submitted = join(world.root, "received-by-provider.tgz");
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      new URL("./release-provider-fixture-hook.mjs", import.meta.url).href,
      "scripts/release-command.js",
      "stage",
      cold,
      world.scratch,
    ],
    {
      env: {
        ...environment,
        RELEASE_ADMITTED_DIRECTORY: cold,
        TEST_CAPTURE_STAGE_FILE: submitted,
        ADMISSION_ARTIFACT_DIGEST: artifact.digest,
        ADMISSION_RECEIPT_SHA: admission.sha256,
      },
      windowsHide: true,
      encoding: "utf8",
      timeout: 30000,
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    world.state().mutations.map((item) => item.service),
    ["stage"],
  );
  const read = (name) => readFileSync(join(cold, name));
  assert.ok(
    existsSync(submitted),
    "The stage provider did not receive any bytes",
  );
  assert.equal(hash(readFileSync(submitted)), release.archive.sha256);
  const stageId = JSON.parse(read("stage-outcome.json")).result.stageId;
  const input = {
    manifestSha256,
    reviewSha256,
    run: "17",
    attempt: "1",
    stageId,
    tag: "pilot",
    path: submitted,
  };
  const checks = {
    read,
    fetcher: async (url) => {
      assert.equal(url.origin, "https://registry.npmjs.org");
      return new Response(
        encode({
          name: release.package,
          "dist-tags": { latest: "1.0.2" },
          versions: { "1.0.2": { name: release.package, version: "1.0.2" } },
        }),
      );
    },
    latest: () => world.state().github.latest,
  };
  await assert.rejects(
    inspectStagedTarball({ ...input, stageId: "stale" }, checks),
    /Private stage selection changed/u,
  );
  if (otherInspection) {
    // Identical package bytes and a matching stage ID cannot transfer the other approval.
    assert.equal(otherInspection.stageId, input.stageId);
    assert.equal(otherInspection.observed.sha256, release.archive.sha256);
    await assert.rejects(
      inspectStagedTarball(
        { ...input, reviewSha256: otherInspection.reviewSha256 },
        checks,
      ),
    );
  }
  const inspection = await inspectStagedTarball(input, checks);
  assert.equal(inspection.observed.sha256, release.archive.sha256);
  assert.equal(inspection.journalSha256, hash(read("stage-17-1.jsonl")));
  assert.equal(inspection.reviewSha256, reviewSha256);
  assert.equal(world.state().mutations.length, 1);
  return inspection;
}
