// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import cohort from "../schemas/contract-cohort.json" with { type: "json" };
import { performanceSdkFixture } from "../scripts/performance-sdk.js";
import { commandEvidence } from "../src/command-result.js";
import { gitReadEnvironment } from "../src/repository-discovery.js";
import { policyInputsDigest } from "../src/policy-inputs.js";
import { openJsonRepositorySession } from "../src/index.js";
import { temporaryRepository } from "./temporary-repository.js";

async function observe(t, workload, { dirty = false, omissions = false } = {}) {
  const root = temporaryRepository(t, "benchmark-sdk-assessment-");
  const write = (path, body) => writeFileSync(join(root, path), body);
  const git = (...args) =>
    execFileSync("git", ["-C", root, ...args], {
      windowsHide: true,
      env: gitReadEnvironment(),
    });
  git("config", "core.autocrlf", "false");
  write(
    ".json-quality.json",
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
    ) + "\n",
  );
  write("000000.json", dirty ? '{"value":0}' : '{\n  "value": 0\n}\n');
  write("000001.json", '{\n  "value": 1\n}\n');
  mkdirSync(join(root, "non-json"));
  write("non-json/0.txt", "synthetic\n");
  if (omissions) {
    mkdirSync(join(root, "excluded"));
    write("excluded/0.json", "{");
  }
  git("add", "--", ".");
  if (omissions) {
    mkdirSync(join(root, "generated"));
    write("generated/0.json", "{");
  }
  const requestId = "benchmark-sdk";
  const session = await openJsonRepositorySession({ root, requestId });
  const operation = workload === "format-preview" ? "format" : workload;
  const identity = session.implementationIdentity;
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
      checkEvidence(records) {
        const reader = commandEvidence({
          operation: "check",
          root,
          requestId,
          kind: "repository",
          policy: "repository",
        });
        for (const event of records)
          reader.accept(
            event.type === "execution" || event.type === "execution-terminal"
              ? { ...event, root }
              : event,
          );
        reader.finish({ status: 0, complete: true });
      },
      verify(originals = census, candidates = rewrite) {
        const validate = performanceSdkFixture(root, identity, operation);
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
    measured.checkEvidence(events);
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
  measured.checkEvidence(events);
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
