// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };
import { performanceSdkFixture } from "../scripts/performance-sdk.js";
import { commandEvidence } from "../src/command-result.js";
import { gitReadEnvironment } from "../src/repository-discovery.js";
import { policyInputsDigest } from "../src/policy-inputs.js";
import { physicalIdentity } from "../src/source-observation.js";
import { openJsonRepositorySession } from "../src/index.js";
import { temporaryRepository } from "./temporary-repository.js";

async function observe(
  t,
  workload,
  { files = 2, dirty = false, dirtyIndex = 0, omissions = false } = {},
) {
  const root = temporaryRepository(t, "benchmark-sdk-assessment-");
  const write = (path, body) => writeFileSync(join(root, path), body);
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], {
      windowsHide: true,
      env: gitReadEnvironment(),
    });
  git("config", "core.autocrlf", "false");
  // json-identity-contract: bytes; owner: Benchmark fixture; reason: Match the generated policy and include its bytes in the fixture commitment.
  const policy =
    JSON.stringify(
      {
        schemaVersion: 4,
        ...(omissions ? { exclude: ["excluded/*.json", "generated/**"] } : {}),
        defaults: {
          formatContract: "prettier-json",
          normalization: "NFC",
          allowSourceRewrites: true,
        },
        exceptions: [
          {
            paths: [".git/**"],
            excludeUntrackedSources: true,
            owner: "Git",
            reason: "Metadata",
          },
        ],
      },
      null,
      2,
    ) + "\n";
  write(".json-quality.json", policy);
  const fixture = createHash("sha256").update(policy);
  for (let index = 0; index < files; index++) {
    const path = String(index).padStart(6, "0") + ".json";
    const authored = '{\n  "value": ' + index + "\n}\n";
    write(
      path,
      dirty && index === dirtyIndex ? '{"value":' + index + "}" : authored,
    );
    fixture.update(path).update("\0").update(authored);
  }
  mkdirSync(join(root, "non-json"));
  write("non-json/0.txt", "synthetic\n");
  if (omissions) {
    mkdirSync(join(root, "excluded"));
    write("excluded/0.json", "{");
    fixture.update("excluded/0.json").update("\0{");
  }
  git("add", "--", ".");
  if (omissions) {
    mkdirSync(join(root, "generated"));
    write("generated/0.json", "{");
    fixture.update("generated/0.json").update("\0{");
  }
  const requestId = "benchmark-sdk";
  const session = await openJsonRepositorySession({ root, requestId });
  const operation = workload === "format-preview" ? "format" : workload;
  const identity = session.implementationIdentity;
  const recipe = {
    operation: workload,
    maximumDocuments: operation === "format" ? 4095 : 49999,
    warmups: 1,
    repetitions: 1,
    files,
    changed: Number(dirty),
    nonJsonRecords: 1,
    excludedFiles: Number(omissions),
    prunedFiles: Number(omissions),
    fixtureSha256: fixture.digest("hex"),
  };
  try {
    const census = await Array.fromAsync(session.check());
    const rewrite =
      operation === "check"
        ? []
        : await Array.fromAsync(
            session.rewrite(
              operation,
              operation === "normalize"
                ? { files: ["000000.json"] }
                : { all: true, dryRun: workload === "format-preview" },
            ),
          );
    return {
      census,
      rewrite,
      recipe,
      completeEvidence(originals = census, candidates = rewrite) {
        const reader = commandEvidence({
          operation,
          root,
          requestId,
          kind: "repository",
          policy: "repository",
          dryRun: workload === "format-preview",
          selectionBasis:
            operation === "normalize"
              ? "named"
              : operation === "format"
                ? "all"
                : undefined,
          files: operation === "normalize" ? ["000000.json"] : undefined,
        });
        for (const event of originals)
          reader.accept(
            event.type === "execution" || event.type === "execution-terminal"
              ? {
                  ...event,
                  root,
                  operation,
                  ...(operation === "check"
                    ? {}
                    : {
                        selectionBasis:
                          operation === "normalize" ? "named" : "all",
                        operationScope: {
                          ...event.operationScope,
                          completeRepositoryCheck: false,
                        },
                      }),
                }
              : event,
          );
        for (const event of candidates) reader.accept(event);
        reader.finish({ status: 0, complete: true });
      },
      verify(originals = census, candidates = rewrite, workload = recipe) {
        const validate = performanceSdkFixture(
          root,
          identity,
          operation,
          workload,
        );
        for (const event of originals) validate(event, "census");
        for (const event of candidates) validate(event, "rewrite");
      },
    };
  } finally {
    await session.close();
  }
}

test("SDK benchmark census must use the actual default policy and resolver controls", async (t) => {
  const measured = await observe(t, "check");
  measured.verify();
  for (const field of ["defaultPolicySha256", "policyResolverInputsSha256"]) {
    const events = structuredClone(measured.census);
    const opening = events.find((event) => event.type === "execution");
    opening[field] = "f".repeat(64);
    opening.policyInputsSha256 = policyInputsDigest(
      cohort.cohortVersion,
      opening,
    );
    // The full generic reader accepts the substituted fields because the
    // new commitment correctly describes them.
    measured.completeEvidence(events);
    assert.throws(() => measured.verify(events), new RegExp(field, "u"));
  }
});

test("SDK benchmark clean sources cannot claim pinned presentation instead of a layout check", async (t) => {
  const measured = await observe(t, "check");
  measured.verify();
  const events = structuredClone(measured.census);
  const terminal = events.find(
    (event) => event.type === "terminal" && event.path === "000000.json",
  );
  Object.assign(terminal, {
    expectedMatched: true,
    presentationChecked: false,
  });
  measured.completeEvidence(events);
  assert.throws(
    () => measured.verify(events),
    /Performance fixture assessment presentationChecked/u,
  );
});

test("SDK fixture assessments remain valid through format, preview, omissions and normalization", async (t) => {
  for (const [workload, controls] of [
    ["format", {}],
    ["format", { dirty: true }],
    ["format-preview", { dirty: true, omissions: true }],
    ["normalize", {}],
    ["normalize", { dirty: true }],
  ]) {
    const measured = await observe(t, workload, controls);
    measured.verify();
    const terminal = measured.rewrite.find(
      (event) => event.type === "terminal" && event.path === "000000.json",
    );
    assert.equal(terminal.presentationChecked, true);
    assert.equal(
      terminal.findingCount,
      workload === "normalize" && controls.dirty ? "1" : "0",
    );

    const candidate = structuredClone(measured.rewrite);
    const assessment = candidate.find(
      (event) => event.type === "terminal" && event.path === "000000.json",
    );
    assessment.diagnosticSha256 = "f".repeat(64);
    assert.throws(
      () => measured.verify(measured.census, candidate),
      /Performance fixture assessment diagnosticSha256/u,
    );
  }
});

test("SDK fixture coverage includes policy-only workloads and all expected omissions", async (t) => {
  const policyOnly = await observe(t, "format-preview", { files: 0 });
  policyOnly.completeEvidence();
  policyOnly.verify();
  const measured = await observe(t, "format-preview", {
    files: 1,
    omissions: true,
  });
  measured.completeEvidence();
  measured.verify();
  assert.throws(
    () =>
      measured.verify(
        measured.census.filter((event) => event.type !== "source-excluded"),
      ),
    /Incomplete benchmark fixture file exclusions/u,
  );
  assert.throws(
    () =>
      measured.verify(
        measured.census,
        measured.rewrite.filter(
          (event) => event.type !== "source" && event.type !== "terminal",
        ),
      ),
    /Incomplete benchmark fixture candidates/u,
  );
  assert.throws(
    () =>
      measured.verify(
        measured.census,
        measured.rewrite.filter(
          (event) => event.type !== "format-preview-change",
        ),
      ),
    /Incomplete benchmark fixture preview/u,
  );
  assert.throws(
    () =>
      measured.verify(measured.census, measured.rewrite, {
        ...measured.recipe,
        fixtureSha256: "f".repeat(64),
      }),
    /Performance fixture recipe digest/u,
  );
});

test("SDK format preview evidence cannot replace an authored path with a different six-digit member", async (t) => {
  const measured = await observe(t, "format-preview");
  measured.verify();
  measured.completeEvidence();
  const originals = structuredClone(measured.census);
  const candidates = structuredClone(measured.rewrite);
  const path = "999999.json";
  const bytes = '{\n  "value": 999999\n}\n';
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const byteLength = String(bytes.length);
  for (const event of [...originals, ...candidates]) {
    if (event.path !== "000001.json") continue;
    event.path = path;
    if (event.source) Object.assign(event.source, { sha256, byteLength });
    for (const [field, value] of Object.entries({
      sha256,
      sourceSha256: sha256,
      candidateSha256: sha256,
      byteLength,
      sourceByteLength: byteLength,
      candidateByteLength: byteLength,
    })) {
      if (Object.hasOwn(event, field)) event[field] = value;
    }
  }
  const physical = createHash("sha256");
  for (const event of originals)
    if (event.type === "source")
      physical.update(
        physicalIdentity(event.path, event.sha256, event.byteLength),
      );
  const digest = physical.digest("hex");
  Object.assign(
    candidates.find((event) => event.type === "write-preflight"),
    {
      checkedPhysicalSha256: digest,
      selectedPhysicalSha256: digest,
    },
  );
  measured.completeEvidence(originals, candidates);
  assert.throws(
    () => measured.verify(originals, candidates),
    /Performance fixture source path/u,
  );
});

test("SDK fixture evidence cannot move compact spelling to a different authored member", async (t) => {
  const measured = await observe(t, "format-preview", {
    dirty: true,
    dirtyIndex: 1,
  });
  measured.completeEvidence();
  assert.throws(
    () => measured.verify(),
    /Performance fixture source byteLength/u,
  );
});

test("SDK preview change and terminal component claims match the loaded component", async (t) => {
  const measured = await observe(t, "format-preview", { dirty: true });
  measured.completeEvidence();
  measured.verify();
  for (const [field, value] of [
    ["icuVersion", "51.1"],
    ["unicodeVersion", "6.3"],
  ]) {
    const events = structuredClone(measured.rewrite);
    for (const event of events)
      if (Object.hasOwn(event, field)) event[field] = value;
    measured.completeEvidence(measured.census, events);
    assert.throws(
      () => measured.verify(measured.census, events),
      new RegExp("Performance SDK component " + field, "u"),
    );
  }
});
