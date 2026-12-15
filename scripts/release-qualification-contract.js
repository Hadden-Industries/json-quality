// SPDX-License-Identifier: AGPL-3.0-only
/** Shared read-only qualification contracts for live and retained evidence. */
import assert from "node:assert/strict";
import { join } from "node:path";
import {
  readJson,
  regularBytes,
  sha256,
  isLegacyReleaseManifest,
} from "./release-contract.js";
import {
  validateMinimalCli,
  policyControlPaths,
  frozenDefaultPolicyDigest,
  readFrozenInstalledPolicy,
} from "./consumer-layouts.js";
import { readConsumerProof } from "./consumer-proof.js";
import { isHistorical102 } from "./historical-cli-1-0-2.js";
import { validateStandaloneCli } from "./standalone-cli-contract.js";
import { validateInstalledGit } from "./installed-git-contract.js";
import { verifyAudit } from "./release-inventory.js";
import { securityScans } from "./security-scans.js";
import { verifyCodeql } from "./release-security.js";
import { packageName } from "./release-identity.js";
export function verifyReport(
  report,
  release,
  lane,
  qualification,
  layout,
  { historical = false, observedGitObjects = new Set() } = {},
) {
  assert.equal(report.status, "passed");
  assert.equal(report.sourceCommit, release.source.commit);
  assert.equal(report.archiveSha256, release.archive.sha256);
  assert.equal(report.node, lane.node);
  assert.equal(
    report.platform,
    lane.os.startsWith("windows") ? "win32" : "linux",
  );
  assert.equal(report.architecture, "x64");
  assert.equal(report.npm, release.policy.consumerNpm);
  assert.equal(report.nativeToolchain.npm, release.policy.consumerNpm);
  assert.equal(report.qualification, qualification);
  assert.equal(report.layout, layout);
  const legacy = historical && isLegacyReleaseManifest(release);
  const embedded = release.schemaVersion >= 5;
  const historical102 = isHistorical102(release);
  if (historical102) {
    assert.equal(
      report.immutableGit,
      undefined,
      "Historical recipients did not attest immutable Git outcomes",
    );
    assert.ok(historical, "The original 1.0.2 report is historical evidence");
    assert.equal(
      report.standaloneCli,
      undefined,
      "Original 1.0.2 reports did not contain standalone proof",
    );
  }
  assert.equal(report.publicExports, embedded ? 8 : legacy ? 6 : 7);
  assert.equal(report.cliPhysicalFiles, 2);
  assert.equal(report.packageVersion, release.version);
  assert.equal(
    report.installSource,
    qualification === "public registry" ? "registry" : "producer-archive",
  );
  const platform = lane.os.startsWith("windows") ? "win32-x64" : "linux-x64";
  const expected = embedded
    ? {
        platform,
        directory: "native/prebuilt/" + platform,
        manifestSha256: release.archive.files.find(
          (member) =>
            member.path === "native/prebuilt/" + platform + "/component.json",
        ).sha256,
      }
    : release.platformArchives.find((entry) => entry.platform === platform);
  const identity = embedded
    ? expected
    : {
        name: expected.package,
        version: release.version,
        integrity: expected.archive.integrity,
      };
  const archived = embedded
    ? readFrozenInstalledPolicy(release.archive.files, report.policyControls)
    : undefined;
  if (embedded) {
    assert.equal(report.nativePackage, undefined);
    const entry = release.archive.files.find(
      ({ path }) => path === "src/cli.js",
    );
    assert.ok(entry, "Missing frozen CLI entry");
    const native = release.distribution.native.filter(
      (subject) => subject.platform === platform,
    );
    assert.equal(
      native.length,
      1,
      "A single matching native source is required",
    );
    assert.match(native[0].sourceInputsSha256, /^[a-f0-9]{64}$/u);
    validateStandaloneCli(
      report.standaloneCli,
      {
        ...report,
        layout,
        nativeComponent: identity,
        defaultPolicySha256: frozenDefaultPolicyDigest(release.archive.files),
        policyInputsSha256: report.minimalCli?.policyInputsSha256,
        frozenPolicyInputsSha256: archived.policyInputsSha256,
        entrySha256: entry.sha256,
        coreSourceInputsSha256: native[0].sourceInputsSha256,
        generatedLockSha256: report.minimalCli.generatedLockSha256,
      },
      archived,
    );
    const qualifier = release.archive.files.filter(
      ({ path }) => path === "src/qualification-cli.js",
    );
    assert.equal(
      qualifier.length,
      1,
      "Missing or duplicate frozen Git qualification entry",
    );
    validateInstalledGit(
      report.immutableGit,
      {
        ...report,
        layout,
        nativeComponent: identity,
        coreSourceInputsSha256: native[0].sourceInputsSha256,
        defaultPolicySha256: frozenDefaultPolicyDigest(release.archive.files),
        gitQualificationEntrySha256: qualifier[0].sha256,
      },
      archived,
      observedGitObjects,
    );
  }
  assert.deepEqual(
    embedded ? report.nativeComponent : report.nativePackage,
    identity,
  );
  if (legacy)
    assert.equal(
      report.minimalCli,
      undefined,
      "Original recipients did not attest current CLI probes",
    );
  else
    validateMinimalCli(
      report.minimalCli,
      release.version,
      report.installSource,
      frozenDefaultPolicyDigest(release.archive.files),
      {
        name: packageName,
        version: release.version,
        integrity: release.archive.integrity,
        sha256: release.archive.sha256,
      },
      identity,
      archived,
    );
}

/** Replay each complete transported result against its original CI or fresh-lane receipt. */
export function verifyCandidateReports(
  directory,
  release,
  lane,
  { bytes = regularBytes, ciReceipt, fresh, observedGitObjects = new Set() },
) {
  let expected;
  if (release.promotion) {
    const matches = ciReceipt.lanes.filter(
      (item) => item.lane.os === lane.os && item.lane.node === lane.node,
    );
    assert.equal(matches.length, 1, "Missing or duplicate original CI lane");
    expected = matches[0];
    assert.equal(
      expected.releaseEvidence?.manifestSha256,
      release.promotion.buildManifestSha256,
    );
  } else {
    expected = JSON.parse(bytes(join(directory, "fresh-lane.json")));
    assert.equal(expected.schemaVersion, 1);
    assert.deepEqual(expected.lane, lane);
    assert.equal(expected.source, release.source.commit);
    assert.match(fresh.manifestSha256, /^[a-f0-9]{64}$/u);
    assert.equal(expected.manifestSha256, fresh.manifestSha256);
    for (const key of ["run", "attempt"]) {
      assert.ok(Number.isSafeInteger(fresh[key]) && fresh[key] > 0);
      assert.equal(expected[key], fresh[key]);
    }
  }
  const files = release.archive.files;
  const { policyInputsSha256 } = readFrozenInstalledPolicy(
    files,
    expected.consumers.root.policyControls,
  );
  const platform = lane.os.startsWith("windows") ? "win32-x64" : "linux-x64";
  const native = release.distribution.native.find(
    (entry) => entry.platform === platform,
  );
  const { reports, performance } = readConsumerProof(
    directory,
    {
      ...lane,
      source: release.source.commit,
      npm: release.policy.consumerNpm,
      sourceInputsSha256: native.sourceInputsSha256,
      nativeRuntimeVersions:
        ciReceipt?.snapshot.nativeRuntimeVersions[platform],
      performanceSourceSha256: ciReceipt?.snapshot.performanceSourceSha256,
      originalBytesVerified: !release.promotion,
      gitQualificationEntrySha256: files.find(
        (file) => file.path === "src/qualification-cli.js",
      )?.sha256,
      defaultPolicySha256: frozenDefaultPolicyDigest(files),
      policyInputsSha256,
      policyControlsSha256: Object.fromEntries(
        policyControlPaths.map((name) => [
          name,
          files.find((file) => file.path === name).sha256,
        ]),
      ),
    },
    { bytes, expected },
  );
  if (release.promotion)
    assert.deepEqual(
      performance,
      expected.performance,
      "Measurement differs from original CI receipt",
    );
  for (const report of reports)
    verifyReport(report, release, lane, "transported archive", report.layout, {
      observedGitObjects,
    });
}

export function verifyLane(
  directory,
  release,
  lane,
  qualification,
  {
    read = readJson,
    bytes = regularBytes,
    historical = false,
    ciReceipt,
    fresh,
    observedGitObjects = new Set(),
  } = {},
) {
  const candidate =
    qualification === "transported archive" && release.schemaVersion >= 7;
  if (candidate)
    verifyCandidateReports(directory, release, lane, {
      bytes,
      ciReceipt,
      fresh,
      observedGitObjects,
    });
  for (const layout of ["root", "isolated"]) {
    if (!candidate)
      verifyReport(
        read(join(directory, `${layout}-result.json`)),
        release,
        lane,
        qualification,
        layout,
        { historical, observedGitObjects },
      );
    verifyAudit(read(join(directory, `${layout}-audit.json`)));
    const inventory = read(join(directory, `${layout}-inventory.json`));
    assert.equal(inventory.layout, layout);
    assert.equal(inventory.node, lane.node);
    assert.equal(
      inventory.lockSha256,
      sha256(bytes(join(directory, `${layout}-lock.json`))),
    );
    assert.ok(read(join(directory, `${layout}-locations.json`)).length > 0);
    assert.equal(
      read(join(directory, `${layout}.cdx.json`)).bomFormat,
      "CycloneDX",
    );
    if (
      qualification === "public registry" &&
      lane.node === release.policy.reference
    ) {
      assert.equal(inventory.signatures, true);
      const signatures = read(join(directory, `${layout}-signatures.json`));
      assert.ok(
        !signatures.error &&
          (!signatures.invalid || signatures.invalid.length === 0),
      );
    }
  }
}
export function verifySecurity(
  record,
  release,
  manifestSha,
  run,
  attempt,
  { historical = false } = {},
) {
  assert.equal(record.source, release.source.commit);
  assert.equal(record.manifestSha256, manifestSha);
  assert.equal(record.run, String(run));
  assert.equal(record.attempt, String(attempt));
  const legacy =
    historical &&
    isLegacyReleaseManifest(release) &&
    record.schemaVersion === 1;
  assert.equal(
    record.schemaVersion,
    legacy ? 1 : 2,
    "Obsolete security contract",
  );
  const scans = legacy ? securityScans.slice(0, 2) : securityScans;
  assert.equal(record.scans.length, scans.length);
  assert.deepEqual(
    record.analyses.map((a) => a.category).sort(),
    scans.map(({ category }) => category).sort(),
  );
  if (legacy) {
    // Preserve the original two-language scope; fresh qualification still requires every scan.
    for (const analysis of record.analyses) {
      assert.equal(analysis.commit_sha, release.source.commit);
      assert.equal(analysis.ref, "refs/heads/main");
      assert.ok(
        [
          "dynamic/github-code-scanning/codeql:analyze",
          ".github/workflows/security.yml:codeql",
          ".github/workflows/release-qualification.yml:codeql",
          ".github/workflows/release-registry.yml:codeql",
        ].includes(analysis.analysis_key),
      );
      assert.equal(analysis.tool?.name, "CodeQL");
      assert.ok(Number.isSafeInteger(analysis.id) && analysis.id > 0);
      assert.equal(analysis.error, "");
      assert.equal(analysis.warning, "");
      assert.equal(analysis.results_count, 0);
      assert.ok(
        Number.isSafeInteger(analysis.rules_count) && analysis.rules_count > 0,
      );
      assert.equal(
        JSON.parse(analysis.environment).language,
        analysis.category.slice("/language:".length),
      );
    }
  } else
    assert.deepEqual(
      verifyCodeql(
        record.analyses,
        release.source.commit,
        release.policy,
        release.promotion ? record.original : null,
      ),
      record.analyses,
    );
  if (release.promotion)
    assert.equal(record.original?.proofSha256, release.promotion.proofSha256);
  assert.deepEqual(
    record.scans.map(({ analysis }) => analysis).sort((a, b) => a - b),
    record.analyses.map(({ id }) => id).sort((a, b) => a - b),
  );
  assert.ok(
    record.scans.every(
      (scan) =>
        scan.findings === 0 && scan.rules.length && scan.queryPacks.length,
    ),
  );
}
