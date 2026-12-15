// SPDX-License-Identifier: AGPL-3.0-only
// Package-owned knowledge about non-import inputs; not a consumer configuration API.
export const fullFiles = new Set([
  "src/installation.js", // Reads the installed source/lock/metadata graph as data.
  "src/installed-component.js", // Fixed installed native assets are non-import inputs.
  "src/native-packages.js", // The host selects an embedded platform directory at runtime.
  "src/native-component.js", // Admission binds binary and generated-control bytes.
]);
export const relations = [
  ...["cli-stdin", "edited-policy", "cli-failure-resources"].map((name) => ({
    dependency: "src/cli.js",
    consumer: "tests/" + name + ".test.js",
    kind: "node-process",
  })),
  {
    dependency: "src/qualification-cli.js",
    consumer: "tests/cli-failure-resources.test.js",
    kind: "node-process",
  },
  {
    dependency: "src/cli.js",
    consumer: "tests/selection-workload.test.js",
    kind: "node-process",
  },
  ...[
    "bench-selection.mjs",
    "selection-performance-probe.mjs",
    "selection-native-observer.mjs",
  ].map((file) => ({
    dependency: "scripts/" + file,
    consumer: "tests/selection-workload.test.js",
    kind: "node-process",
  })),
  {
    dependency: "scripts/observe-process-tree.py",
    consumer: "tests/selection-workload.test.js",
    kind: "python-process",
  },
  {
    dependency: "scripts/standalone-cli-observer.js",
    consumer: "tests/consumer-standalone-proof.test.js",
    kind: "node-process",
  },
  {
    dependency: "src/cli.js",
    consumer: "tests/npm-selection.test.js",
    kind: "node-process",
  },
  {
    dependency: "tests/cli-effect-probe.mjs",
    consumer: "tests/cli-delivery.test.js",
    kind: "node-process",
  },
  {
    dependency: "src/cli.js",
    consumer: "tests/cli-delivery.test.js",
    kind: "node-process",
  },
  {
    dependency: "tests/native/process-observer-cleanup.py",
    consumer: "tests/native/process-observer.test.mjs",
    kind: "python-process",
  },
  {
    dependency: "schemas/",
    consumer: "tests/validators.test.js",
    kind: "generated-validator-schema",
  },
  {
    dependency: "tests/native/process-observer-workload.mjs",
    consumer: "tests/native/process-observer.test.mjs",
    kind: "node-process",
  },
  {
    dependency: "tests/native/process-observer-failure.py",
    consumer: "tests/native/process-observer.test.mjs",
    kind: "python-process",
  },
  {
    dependency: "scripts/observe-process-tree.py",
    consumer: "tests/native/process-observer.test.mjs",
    kind: "python-process",
  },
  {
    dependency: "scripts/observe-process-tree.py",
    consumer: "tests/native/orchestration-benchmark.test.mjs",
    kind: "python-process",
  },
  {
    dependency: "scripts/performance-probe.js",
    consumer: "tests/native/orchestration-benchmark.test.mjs",
    kind: "node-process",
  },
  {
    dependency: "scripts/bench-orchestration.js",
    consumer: "tests/native/orchestration-benchmark.test.mjs",
    kind: "node-process",
  },
  {
    dependency: "tests/native/stdio_probe.py",
    consumer: "tests/native/stdio.test.mjs",
    kind: "python-process",
  },
  {
    dependency: "native/",
    consumer: "tests/native/stdio.test.mjs",
    kind: "packaged-native-process",
  },
  {
    dependency: "schemas/release-manifest.schema.json",
    consumer: "tests/release-contract.test.js",
    kind: "release-schema",
  },
  {
    dependency: ".github/",
    consumer: "tests/release-contract.test.js",
    kind: "release-workflow-input",
  },
  {
    dependency: "assets/release-tools.json",
    consumer: "tests/release-contract.test.js",
    kind: "native-tool-identity",
  },
  {
    dependency: "tests/cli-context-probe.mjs",
    consumer: "tests/cli-flexibility.test.js",
    kind: "node-process",
  },
  {
    dependency: "src/",
    consumer: "tests/installation.test.js",
    kind: "installed-source-census",
  },
  {
    dependency: "src/",
    consumer: "tests/pack.test.js",
    kind: "package-payload",
  },
  {
    dependency: "src/cli.js",
    consumer: "tests/cli-flexibility.test.js",
    kind: "node-process",
  },
  {
    dependency: "src/cli.js",
    consumer: "tests/native-documents.test.js",
    kind: "node-process",
  },
  {
    dependency: "src/eslint/index.js",
    consumer: "tests/retained-identity.test.js",
    kind: "eslint-process",
  },
  {
    dependency: "src/qualification-cli.js",
    consumer: "tests/native/git-qualification.test.mjs",
    kind: "node-process",
  },
  {
    dependency: "native/",
    consumer: "tests/native/public-api.test.mjs",
    kind: "shared-native-artifacts",
  },
  {
    dependency: "tests/schema-isolation-probe.mjs",
    consumer: "tests/schema-isolation.test.js",
    kind: "node-process",
  },
];
