// SPDX-License-Identifier: AGPL-3.0-only
/** Validate a whole dispatch locally; this command cannot reserve or dispatch a run. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { parseDocument } from "yaml";
import { verifyRestoreSelection } from "./restore-contract.js";
import { verifyController } from "./release-controller.js";
import { gitReadEnvironment } from "../src/repository-discovery.js";
import { native } from "./qualification-process.js";
import { currentMain } from "./release-provider.js";
import { createQualificationReader } from "./github-evidence.js";
import {
  acquireQualificationProducer,
  producedArtifacts,
} from "./release-job-artifacts.js";
import { repository, requiresCutoverRehearsal } from "./release-identity.js";
import { verifyStageInventory } from "./release-stage-inventory.js";
import {
  sha256,
  verifyDecision,
  verifyManifest,
  verifyDispatchSize,
  save,
} from "./release-contract.js";

/** Fill only missing transport fields. A caller-supplied mismatch is an error. */
export function prepareStageRequest(request) {
  const inputs = { ...request.inputs };
  const review = JSON.parse(inputs.review_json);
  for (const [key, value] of Object.entries({
    qualification_run: review.qualification.run,
    qualification_attempt: review.qualification.attempt,
    manifest_sha: review.manifestSha256,
    review_sha: sha256(Buffer.from(inputs.review_json)),
    stage_inventory_sha: sha256(Buffer.from(inputs.stage_inventory_json)),
  })) {
    if (Object.hasOwn(inputs, key))
      assert.equal(inputs[key], value, "Inconsistent dispatch field " + key);
    inputs[key] = value;
  }
  return { ...request, inputs };
}

/** A local preflight has no Actions-provided repository ID. Read the named
 * repository with the same bounded reader that will authenticate the upload. */
async function observeQualification(run, attempt) {
  const read = createQualificationReader(
    process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
  );
  const subject = await read("");
  assert.equal(subject.full_name, repository);
  assert.ok(Number.isSafeInteger(subject.id) && subject.id > 0);
  return producedArtifacts(run, attempt, "release-qualification.yml", {
    environment: { GITHUB_REPOSITORY_ID: String(subject.id) },
    read,
  });
}

export async function preflightDispatch(
  workflow,
  request,
  {
    release,
    manifestSha256,
    controller,
    observe = observeQualification,
    list,
    checkMain = currentMain,
  } = {},
) {
  assert.ok(
    Object.hasOwn(workflow.on ?? {}, "workflow_dispatch"),
    "Selected workflow is not manually dispatchable",
  );
  assert.deepEqual(Object.keys(request).sort(), ["inputs", "ref"]);
  assert.ok(
    ["main", "refs/heads/main"].includes(request.ref),
    "Release dispatch must select main",
  );
  const declared = workflow.on?.workflow_dispatch?.inputs ?? {};
  const inputs = request.inputs;
  assert.ok(inputs && typeof inputs === "object" && !Array.isArray(inputs));
  assert.ok(Object.keys(inputs).length <= 25);
  const inputBytes = verifyDispatchSize(inputs);
  if (declared.review_json)
    assert.ok(
      release?.schemaVersion >= 7 && manifestSha256,
      "Staging requires the exact embedded release manifest",
    );
  if (release) {
    verifyManifest(release);
    if (inputs.version !== undefined)
      assert.equal(inputs.version, release.version);
    if (inputs.manifest_sha !== undefined && manifestSha256 !== undefined)
      assert.equal(
        inputs.manifest_sha,
        manifestSha256,
        "Selected manifest bytes differ",
      );
  }
  for (const key of Object.keys(inputs))
    assert.ok(Object.hasOwn(declared, key), `Undeclared input: ${key}`);
  for (const [key, spec] of Object.entries(declared)) {
    if (!Object.hasOwn(inputs, key)) {
      assert.ok(
        !spec.required || Object.hasOwn(spec, "default"),
        `Missing required input: ${key}`,
      );
      continue;
    }
    const value = inputs[key];
    if (spec.type === "boolean") assert.equal(typeof value, "boolean", key);
    else if (spec.type === "number")
      assert.ok(typeof value === "number" && Number.isFinite(value), key);
    else assert.equal(typeof value, "string", key);
    if (spec.required)
      assert.notEqual(value, "", `Empty required input: ${key}`);
    if (spec.type === "choice") assert.ok(spec.options.includes(value), key);
    if (key.endsWith("_json") && value) {
      JSON.parse(value);
      const digest = key.slice(0, -5) + "_sha";
      if (Object.hasOwn(declared, digest))
        assert.equal(
          inputs[digest],
          sha256(Buffer.from(value)),
          `Digest binding: ${key}`,
        );
    }
    if (key.endsWith("_sha") && value)
      assert.match(value, /^[a-f0-9]{64}$/u, key);
  }
  if (declared.review_json) {
    const qualification = {
      run: inputs.qualification_run,
      attempt: inputs.qualification_attempt,
    };
    const actual =
      controller ??
      native("git", ["rev-parse", "--verify", "HEAD"], {
        env: gitReadEnvironment(),
      }).trim();
    const collection = await observe(qualification.run, qualification.attempt);
    const decision = verifyDecision(
      Buffer.from(inputs.review_json),
      inputs.review_sha,
      release,
      manifestSha256,
      "review",
      {
        qualification,
        controller: actual,
        observed: collection.observed,
      },
    );
    if (requiresCutoverRehearsal(release))
      verifyRestoreSelection(decision.restoreRehearsal);
    verifyController(release, decision, { GITHUB_SHA: actual });
    const scratch = mkdtempSync(join(tmpdir(), "json-quality-preflight-"));
    try {
      const producer = await acquireQualificationProducer(
        collection,
        scratch,
        manifestSha256,
      );
      assert.deepEqual(
        producer.release,
        release,
        "Selected release differs from original producer",
      );
      await collection.recheck();
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    checkMain({ GITHUB_SHA: actual });
    verifyStageInventory(
      "stage",
      {
        STAGE_INVENTORY_JSON: inputs.stage_inventory_json,
        STAGE_INVENTORY_SHA: inputs.stage_inventory_sha,
        MANIFEST_SHA: manifestSha256,
        REVIEW_SHA: inputs.review_sha,
      },
      { list },
    );
  }
  return { valid: true, inputCount: Object.keys(inputs).length, inputBytes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.ok(
    [4, 5, 6].includes(process.argv.length),
    "Use WORKFLOW.yml REQUEST.json [MANIFEST.json [PREPARED_STAGE_REQUEST.json]]",
  );
  const [name, path, manifest, output] = process.argv.slice(2);
  if (output) assert.equal(name, "stage-release.yml");
  const supplied = JSON.parse(readFileSync(path));
  const request = output ? prepareStageRequest(supplied) : supplied;
  assert.match(name, /^[a-z][a-z0-9-]+\.yml$/u);
  const document = parseDocument(
    readFileSync(
      new URL(`../.github/workflows/${name}`, import.meta.url),
      "utf8",
    ),
    { uniqueKeys: true },
  );
  assert.equal(document.errors.length, 0);
  const manifestBytes = manifest ? readFileSync(manifest) : undefined;
  const result = await preflightDispatch(document.toJS(), request, {
    release: manifestBytes ? JSON.parse(manifestBytes) : undefined,
    manifestSha256: manifestBytes ? sha256(manifestBytes) : undefined,
  });
  if (output) save(output, request);
  console.log(JSON.stringify(result));
}
