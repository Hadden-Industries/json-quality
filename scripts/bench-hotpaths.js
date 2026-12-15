// SPDX-License-Identifier: AGPL-3.0-only
// Alternating local cohorts. Diagnostics/verdicts are asserted; times are data,
// never a wall-clock test gate. One runner owns each measurement at a time.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, release } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Linter } from "eslint";

const project = dirname(dirname(fileURLToPath(import.meta.url)));
const { values } = parseArgs({
  options: {
    baseline: { type: "string" },
    output: { type: "string" },
    repetitions: { type: "string", default: "5" },
  },
});
const repetitions = Number(values.repetitions);
if (
  !values.baseline ||
  !values.output ||
  !Number.isSafeInteger(repetitions) ||
  repetitions < 1 ||
  repetitions > 20
)
  throw new Error(
    "Supply --baseline DIRECTORY --output FILE and 1..20 repetitions.",
  );
const variants = [
  { name: "baseline", root: resolve(values.baseline) },
  { name: "candidate", root: project },
];
// A dependency-free runtime snapshot can also be an unpacked git archive.
function sourcePaths(root) {
  const paths = ["package.json", "package-lock.json"];
  function visit(directory) {
    for (const entry of readdirSync(join(root, directory), {
      withFileTypes: true,
    })) {
      const path = directory + "/" + entry.name;
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile()) paths.push(path);
      else throw new Error("Nonregular benchmark input: " + path);
    }
  }
  for (const directory of ["src", "schemas", "assets"]) visit(directory);
  return paths.sort();
}
const identity = (root) => {
  const hash = createHash("sha256");
  for (const path of sourcePaths(root)) {
    const bytes = readFileSync(join(root, path));
    hash
      .update(path)
      .update("\0")
      .update(String(bytes.length))
      .update("\0")
      .update(bytes);
  }
  const manifest = JSON.parse(
    readFileSync(
      join(
        root,
        "native/prebuilt",
        process.platform + "-" + process.arch,
        "component.json",
      ),
      "utf8",
    ),
  );
  return {
    sourceSha256: hash.digest("hex"),
    eventSchemaVersion: manifest.cohort.eventSchemaVersion,
    nativeSourceInputsSha256: manifest.sourceInputsSha256,
    artifacts: manifest.artifacts,
  };
};
const identities = new Map(
  variants.map((variant) => [variant.name, identity(variant.root)]),
);
const report = {
  schemaVersion: 1,
  environment: {
    node: process.version,
    v8: process.versions.v8,
    platform: process.platform,
    os: release(),
    cpu: cpus()[0]?.model,
    conditions:
      "sequential alternating cohorts, one warmup each; uncontrolled background load and warm filesystem caches; diagnostic medians only",
  },
  repetitions,
  driverSha256: createHash("sha256")
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .digest("hex"),
  variants: variants.map((v) => ({ name: v.name, ...identities.get(v.name) })),
  samples: [],
};
const save = () =>
  writeFileSync(resolve(values.output), JSON.stringify(report, null, 2) + "\n");
for (const variant of variants) {
  const load = (path) => import(pathToFileURL(join(variant.root, path)));
  variant.rule = (await load("src/eslint/noJsonStringifyIdentity.js")).default;
  variant.sourceContract = (
    await load("src/source-contract.js")
  ).sourceContract;
  variant.open = (await load("src/sessions.js")).openJsonSourceSession;
  const writers = await load("src/writers.js");
  variant.format = writers.formatJsonSource;
  variant.formatValue = writers.formatJsonValue;
  variant.normalize = writers.normalizeJsonSource;
  const configuration = await load("src/configuration.js");
  variant.resolvePolicy = configuration.resolveJsonQualityPolicy;
  variant.resolveContract = configuration.resolveJsonSourceContract;
}
async function cohort(name, measure) {
  let expected;
  for (let repetition = -1; repetition < repetitions; repetition++) {
    for (const variant of repetition % 2 ? [...variants].reverse() : variants) {
      const result = await measure(variant);
      expected ??= result.verdict;
      assert.deepEqual(
        result.verdict,
        expected,
        name + " changed meaning between variants",
      );
      if (repetition >= 0)
        report.samples.push({
          name,
          variant: variant.name,
          repetition,
          ...result,
        });
    }
  }
  save();
  const median = (rows) =>
    rows.sort((a, b) => a - b)[Math.floor(rows.length / 2)];
  console.log(
    JSON.stringify({
      name,
      ...Object.fromEntries(
        variants.map((v) => [
          v.name,
          median(
            report.samples
              .filter((s) => s.name === name && s.variant === v.name)
              .map((s) => s.durationMs),
          ),
        ]),
      ),
    }),
  );
}
async function identityCase(name, code, expectedIds) {
  await cohort("identity-" + name, (variant) => {
    const linter = new Linter();
    const began = performance.now();
    const { messages } = linter.verifyAndFix(
      code,
      [
        {
          plugins: { jq: { rules: { identity: variant.rule } } },
          rules: { "jq/identity": "error" },
        },
      ],
      { filename: "fixture.js", fix: false, stats: true },
    );
    const wallMs = performance.now() - began;
    assert.ok(!messages.some((m) => m.fatal));
    assert.deepEqual(
      messages.map((m) => m.messageId),
      expectedIds,
      name,
    );
    const times = linter.getTimes().passes[0];
    return {
      durationMs: times.rules["jq/identity"].total,
      wallMs,
      parseMs: times.parse.total,
      verdict: messages.map((m) => ({
        messageId: m.messageId,
        line: m.line,
        column: m.column,
      })),
    };
  });
}

try {
  for (const size of [128, 1024]) {
    const exceptions = Array.from({ length: size }, (_, i) => ({
      paths: [`data/owned/${i}.json`],
      owner: "Producer",
      reason: "Generated file",
      allowSourceRewrites: false,
    }));
    await cohort(`policy-exceptions-${size}`, (variant) => {
      const began = performance.now();
      const policy = variant.resolvePolicy({ exceptions });
      const durationMs = performance.now() - began;
      assert.deepEqual(policy.exceptions, exceptions);
      return { durationMs, verdict: { rules: policy.exceptions.length } };
    });
  }
  // Measure matching separately from loading. Use literal hits, overlapping
  // globs and unrelated files, with no dependence on local consumer content.
  const rules = Array.from({ length: 128 }, (_, i) => ({
    paths: [i < 96 ? `data/owned/${i}.json` : `vendor/${i}/**`],
    owner: String(i),
    reason: "Producer",
    allowSourceRewrites: false,
  }));
  rules.push({ ...rules[0], paths: ["data/**/*.json"], owner: "data" });
  const paths = Array.from({ length: 2048 }, (_, i) =>
    i < 96
      ? `data/owned/${i}.json`
      : i < 128
        ? `vendor/${i}/nested/output.json`
        : `src/module-${i}.js`,
  );
  const policies = new Map(
    variants.map((variant) => [
      variant,
      variant.resolvePolicy({ exceptions: rules }),
    ]),
  );
  await cohort("resolve-paths-2048", (variant) => {
    const policy = policies.get(variant);
    const began = performance.now();
    const contracts = paths.map((path) =>
      variant.resolveContract(path, policy),
    );
    const durationMs = performance.now() - began;
    for (const [i, contract] of contracts.entries()) {
      assert.equal(contract.allowSourceRewrites, i >= 128);
      assert.deepEqual(
        contract.exceptions.map(({ owner }) => owner),
        i < 96 ? [String(i), "data"] : i < 128 ? [String(i)] : [],
      );
    }
    return {
      durationMs,
      verdict: { paths: contracts.length, protectedPaths: 128 },
    };
  });
  const records = Array.from({ length: 300 }, (_, id) => ({
    id,
    name: "item-" + id,
    nested: [true, false, null],
  }));
  const canonical = JSON.stringify(records, null, 2) + "\n";
  const longString = '"' + "word".repeat(65536) + '"';
  const repairs = JSON.stringify(
    Array.from({ length: 512 }, (_, i) => "cafe\u0301-" + i),
  );
  const composed = repairs.normalize("NFC");
  for (const [kind, method, input, expected] of [
    ["format-unchanged", "format", canonical, canonical],
    ["format-changed", "format", JSON.stringify(records), canonical],
    ["format-long-string", "format", longString, longString + "\n"],
    ["format-value", "formatValue", records, canonical],
    [
      "format-value-long-string",
      "formatValue",
      longString.slice(1, -1),
      longString + "\n",
    ],
    ["normalize-unchanged", "normalize", composed, composed],
    ["normalize-512", "normalize", repairs, composed],
  ]) {
    await cohort(kind, async (variant) => {
      const began = performance.now();
      const output = await variant[method](input);
      const durationMs = performance.now() - began;
      assert.equal(output, expected);
      return {
        durationMs,
        verdict: {
          outputSha256: createHash("sha256").update(output).digest("hex"),
        },
      };
    });
  }
  const payload = Buffer.from(longString + "\n");
  const payloadSha256 = createHash("sha256").update(payload).digest("hex");
  for (const chunkSize of [65536, 1024, 8]) {
    const source = {
      async *open() {
        for (let offset = 0; offset < payload.length; offset += chunkSize)
          yield payload.subarray(offset, offset + chunkSize);
      },
    };
    await cohort("check-chunks-" + chunkSize, async (variant) => {
      const session = await variant.open();
      const began = performance.now();
      let terminal;
      try {
        for await (const event of session.check(
          source,
          {},
          { retainValues: false },
        ))
          if (event.type === "terminal") terminal = event;
      } finally {
        await session.close();
      }
      const durationMs = performance.now() - began;
      assert.equal(terminal?.contractSatisfied, true);
      assert.equal(terminal.sourceSha256, payloadSha256);
      return {
        durationMs,
        managedPeakBytes: terminal.managedPeakBytes,
        scratchPeakBytes: terminal.scratchPeakBytes,
        verdict: {
          sourceSha256: terminal.sourceSha256,
          diagnosticSha256: terminal.diagnosticSha256,
          findings: terminal.findingCount,
        },
      };
    });
  }
  for (const size of [1000, 4000])
    for (const kind of ["no-serializer", "contracts", "destructuring"]) {
      const code =
        kind === "no-serializer"
          ? Array.from(
              { length: size },
              (_, i) => `function f${i}(x){return x.a===x.b;}`,
            ).join("\n")
          : kind === "contracts"
            ? Array.from(
                { length: size },
                (_, i) =>
                  `// json-identity-contract: bytes; owner: benchmark; reason: Exact emitted bytes.\nconst wire${i}=JSON.stringify({value:${i}}); wire${i}==='literal';`,
              ).join("\n")
            : `const bag={${Array.from({ length: size }, (_, i) => `p${i}:${i === size - 1 ? "JSON.stringify({})" : "0"}`).join(",")}};const {${Array.from({ length: size }, (_, i) => `p${i}:a${i}`).join(",")}}=bag;` +
              Array.from({ length: size }, (_, i) => `a${i}==='literal';`).join(
                "\n",
              );
      await identityCase(
        `${kind}-${size}`,
        code,
        kind === "destructuring" ? ["identity"] : [],
      );
    }
  // Hold the read count constant to separate alias depth from file size.
  for (const depth of [8, 40]) {
    const code = [
      "const v0 = JSON.stringify(input);",
      ...Array.from({ length: depth }, (_, i) => `const v${i + 1} = v${i};`),
      `v${depth} === expected;\n`.repeat(1000),
    ].join("\n");
    await identityCase(`aliases-${depth}`, code, ["identity"]);
  }
  const branching = [
    "const v0 = JSON.stringify(input);",
    ...Array.from({ length: 19 }, (_, i) => `const v${i + 1} = v${i} + v${i};`),
    "v19 === expected;",
  ].join("\n");
  await identityCase("branching-limit", branching, [
    "analysisLimit",
    "identity",
  ]);
  for (const size of [128, 512]) {
    const text = "e\u0301";
    const contract = {
      formatContract: "producer-json-compact-body",
      allowSourceRewrites: false,
      owner: "Benchmark",
      reason: "Exact NFC preservation",
      nfcExemptStringValues: Array.from({ length: size }, (_, i) => ({
        pointer: `/${i}`,
        sha256: createHash("sha256").update(text).digest("hex"),
        byteLength: "3",
      })),
    };
    await cohort(`admission-pins-${size}`, (variant) => {
      const began = performance.now();
      const admitted = variant.sourceContract(contract);
      const durationMs = performance.now() - began;
      assert.deepEqual(admitted, contract);
      return { durationMs, verdict: { pinCount: size } };
    });
    const configuration = {
      exceptions: [{ paths: ["pins.json"], ...contract }],
    };
    await cohort(`policy-pins-${size}`, (variant) => {
      const began = performance.now();
      const policy = variant.resolvePolicy(configuration);
      const durationMs = performance.now() - began;
      assert.deepEqual(policy.exceptions, configuration.exceptions);
      return { durationMs, verdict: { pinCount: size } };
    });
    const bytes = Buffer.from(
      JSON.stringify(Array.from({ length: size }, () => text)),
    );
    await cohort(`source-pins-${size}`, async (variant) => {
      const session = await variant.open();
      const began = performance.now();
      let terminal;
      let findings = 0;
      try {
        for await (const event of session.check(
          {
            async *open() {
              yield bytes;
            },
          },
          contract,
          { retainValues: false, includeValueEvents: false },
        )) {
          if (event.type === "terminal") terminal = event;
          if (event.type === "finding") findings++;
        }
        assert.equal(terminal?.contractSatisfied, true);
      } finally {
        await session.close();
      }
      return {
        durationMs: performance.now() - began,
        verdict: {
          contractSatisfied: terminal.contractSatisfied,
          qualityPassed: terminal.qualityPassed,
          findings,
        },
      };
    });
  }
  for (const args of [
    ["--version"],
    ["check", "--stdin"],
    ["check", "--stdin", "--ndjson"],
  ]) {
    await cohort("cli-" + args.join("-"), (variant) => {
      // Earlier benchmark subjects predate the unified check grammar.
      // Choose from the pinned contract before timing, never retry a refusal.
      const argv =
        args[0] === "check" &&
        identities.get(variant.name).eventSchemaVersion < 7
          ? ["check-source", ...args.slice(2)]
          : args;
      const began = performance.now();
      const child = spawnSync(
        process.execPath,
        [join(variant.root, "src/cli.js"), ...argv],
        {
          encoding: "utf8",
          input: '{\n  "value": 1\n}\n',
          cwd: variant.root,
          windowsHide: true,
          timeout: 30000,
        },
      );
      assert.equal(child.status, 0, child.stderr || child.error?.message);
      if (args.includes("--ndjson")) {
        const terminal = JSON.parse(child.stdout.trim().split("\n").at(-1));
        assert.equal(terminal.type, "terminal");
        assert.equal(terminal.contractSatisfied, true);
      }
      return {
        durationMs: performance.now() - began,
        verdict: { exit: child.status },
      };
    });
  }
  for (const variant of variants)
    assert.deepEqual(
      identity(variant.root),
      identities.get(variant.name),
      "Measured inputs changed",
    );
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  report.error = String(error.stack ?? error);
  throw error;
} finally {
  save();
}
