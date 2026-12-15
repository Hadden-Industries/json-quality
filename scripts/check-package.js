// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { publint } from "publint";
import { assertComponentManifest } from "../src/native-component.js";
import {
  distribution,
  nativeArtifactNames,
  nativePlatforms,
  validateNativePlatforms,
} from "../src/native-packages.js";
import { stageCore } from "./package-stage.js";
import { projectPolicyInputs } from "./project-policy-inputs.js";
import nodeSupport from "../assets/node-support.json" with { type: "json" };
import { packageName, repositoryUrl } from "./release-identity.js";

export async function checkPackage(
  directory,
  {
    files = readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => ({
        path: join(entry.parentPath, entry.name)
          .slice(directory.length + 1)
          .replaceAll("\\", "/"),
      })),
  } = {},
) {
  const metadata = JSON.parse(readFileSync(join(directory, "package.json")));
  assert.equal(metadata.name, packageName);
  assert.match(metadata.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u);
  assert.equal(metadata.license, "AGPL-3.0-only");
  assert.equal(metadata.type, "module");
  assert.equal(metadata.engines.node, `>=${nodeSupport.minimum}`);
  assert.deepEqual(metadata.bin, {
    "json-quality": "src/cli.js",
    "json-quality-qualify-git": "src/qualification-cli.js",
  });
  assert.equal(metadata.types, "./types/index.d.ts");
  assert.deepEqual(
    Object.keys(metadata.exports).sort(),
    [
      ".",
      "./eslint",
      "./configuration-schema",
      "./native-platforms",
      "./effective-policy-schema",
      "./source-contract-schema",
      "./event-schema",
      "./contract-cohort",
    ].sort(),
  );
  for (const key of [".", "./eslint"]) {
    const entry = metadata.exports[key];
    assert.deepEqual(Object.keys(entry), ["browser", "node", "default"]);
    assert.equal(entry.browser, null);
    assert.equal(entry.default, null);
    assert.deepEqual(Object.keys(entry.node), ["types", "import"]);
    assert.ok(readFileSync(join(directory, entry.node.types)).length);
    assert.ok(readFileSync(join(directory, entry.node.import)).length);
  }
  assert.equal(metadata.repository.url, `${repositoryUrl}.git`);
  assert.equal(metadata.optionalDependencies, undefined);
  assert.deepEqual(metadata.jsonQuality, distribution);
  assert.equal(
    metadata.exports["./native-platforms"],
    "./" + distribution.platforms,
  );
  validateNativePlatforms(
    JSON.parse(readFileSync(join(directory, distribution.platforms))),
  );
  assert.deepEqual(
    metadata.dependencies ?? {},
    {},
    "Unexpected runtime dependency",
  );
  assert.equal(metadata.bundledDependencies, undefined);
  assert.equal(metadata.bundleDependencies, undefined);
  for (const specifier of Object.values(metadata.devDependencies))
    assert.match(specifier, /^>=/u);
  assert.deepEqual(metadata.peerDependencies, { eslint: ">=9" });
  assert.deepEqual(metadata.peerDependenciesMeta, {
    eslint: { optional: true },
  });
  assert.ok(
    !metadata.scripts || Object.keys(metadata.scripts).length === 0,
    "Published package must have no lifecycle/tooling scripts",
  );
  const nativeMembers = new Set();
  for (const [platform, spec] of Object.entries(nativePlatforms)) {
    const prefix = spec.directory;
    const manifest = JSON.parse(
      readFileSync(join(directory, prefix, "component.json")),
    );
    assertComponentManifest(manifest, platform);
    const evidence = JSON.parse(
      readFileSync(join(directory, prefix, "build-evidence.json")),
    );
    const notices = JSON.parse(
      readFileSync(join(directory, prefix, "notice-inventory.json")),
    );
    const expected = [
      "component.json",
      "notice-inventory.json",
      "THIRD-PARTY-NOTICES.txt",
      ...nativeArtifactNames(spec),
      ...notices.originalFiles.map(({ path }) => "notices/" + path),
    ];
    assert.deepEqual(
      Object.keys(evidence.artifactFiles).sort(),
      expected.sort(),
    );
    for (const name of ["build-evidence.json", ...expected])
      nativeMembers.add(prefix + "/" + name);
  }
  for (const { path } of files) {
    if (nativeMembers.delete(path)) continue;
    assert.ok(
      !/^(?:tests|scripts|tooling|\.git|node_modules|docs\/plans|native)(?:\/|$)|(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|[^/]*\.log)$/u.test(
        path,
      ),
      `Forbidden package member: ${path}`,
    );
  }
  assert.equal(nativeMembers.size, 0, "Missing embedded native file");
  for (const required of [
    "package.json",
    "LICENSE",
    "README.md",
    "types/index.d.ts",
    "types/eslint/index.d.ts",
    "assets/default-json-quality-policy.json",
    "assets/json-quality-policy-inputs.json",
  ])
    assert.ok(
      files.some((file) => file.path === required),
      `Required package member missing: ${required}`,
    );
  projectPolicyInputs(directory);
  const { messages } = await publint({
    pkgDir: directory,
    strict: true,
    pack: false,
  });
  assert.deepEqual(
    messages.filter((message) => message.type === "error"),
    [],
    "Strict publint rejected the shipped package",
  );
  return { metadata: "passed", publint: "passed" };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2])
    console.log(JSON.stringify(await checkPackage(process.argv[2])));
  else {
    const scratch = mkdtempSync(
      join(tmpdir(), "json-quality-package-contract-"),
    );
    try {
      const staged = join(scratch, "package");
      stageCore(fileURLToPath(new URL("../", import.meta.url)), staged);
      console.log(JSON.stringify(await checkPackage(staged)));
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
}
