// SPDX-License-Identifier: AGPL-3.0-only
// Original 1.0.2 command evidence from the GitHub-attested release ZIP.
// candidate-windows-2025-26.13.1/root-result.json, source c869611ccf8decccba8d63c84b48b6ecfc7fd985
export const historical102Cases = [
  "version-and-contextual-help",
  "explicit-write-mode-required",
  "format-preview-zero-writes",
  "selected-check-beside-invalid-peer",
  "raw-stdin-transforms-and-check",
  "policy-aware-virtual-input",
  "satisfied-with-generated-lock",
  "presentation-only-format",
  "nfc-only-normalize",
  "zero-write-preview",
  "mixed-format-then-normalize",
  "mixed-normalize-then-format",
  "canonical-key-collision-refusal",
  "invalid-source-zero-writes",
  "generated-lock-write-protected",
  "sparse-global-preserve",
  "ndjson-current-cohort",
  "retired-cli-name-refusal",
];
export const historical102Commands = [
  {
    argv: ["npm", "exec", "--", "json-quality", "--version"],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality-qualify-git", "--version"],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "--help"],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "format", "--help"],
    exitCode: 0,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "format",
      "--root",
      ".",
      "--",
      "authored.json",
    ],
    exitCode: 2,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "normalize",
      "--root",
      ".",
      "--",
      "authored.json",
    ],
    exitCode: 2,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "format",
      "--root",
      ".",
      "--dry-run",
      "--ndjson",
      "--",
      "authored.json",
    ],
    exitCode: 0,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "check-files",
      "--ndjson",
      "--",
      "authored.json",
    ],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 1,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "format",
      "--stdin",
      "--stdin-filepath",
      "virtual.json",
    ],
    exitCode: 0,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "normalize",
      "--stdin",
      "--stdin-filepath",
      "virtual.json",
    ],
    exitCode: 0,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "check-source",
      "--stdin-filepath",
      "virtual.json",
      "--ndjson",
    ],
    exitCode: 0,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "check-files",
      "--stdin",
      "--stdin-filepath",
      "authored.json",
      "--ndjson",
    ],
    exitCode: 0,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "format",
      "--stdin",
      "--root",
      ".",
      "--stdin-filepath",
      "authored.json",
    ],
    exitCode: 0,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "format",
      "--stdin",
      "--root",
      ".",
      "--stdin-filepath",
      "package-lock.json",
    ],
    exitCode: 2,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 1,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "format",
      "--root",
      ".",
      "--write",
      "--",
      "authored.json",
    ],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 1,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "normalize",
      "--root",
      ".",
      "--dry-run",
      "--",
      "authored.json",
    ],
    exitCode: 0,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "normalize",
      "--root",
      ".",
      "--write",
      "--",
      "authored.json",
    ],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 1,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "format",
      "--root",
      ".",
      "--write",
      "--",
      "authored.json",
    ],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 1,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "normalize",
      "--root",
      ".",
      "--write",
      "--",
      "authored.json",
    ],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check"],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 1,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "normalize",
      "--root",
      ".",
      "--write",
      "--",
      "authored.json",
    ],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 1,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "format",
      "--root",
      ".",
      "--write",
      "--",
      "authored.json",
    ],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check"],
    exitCode: 0,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "normalize",
      "--root",
      ".",
      "--write",
      "--",
      "authored.json",
    ],
    exitCode: 1,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 1,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "format",
      "--root",
      ".",
      "--write",
      "--",
      "authored.json",
    ],
    exitCode: 1,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "format",
      "--write",
      "--root",
      ".",
      "--",
      "package-lock.json",
    ],
    exitCode: 2,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--root", "."],
    exitCode: 0,
  },
  {
    argv: [
      "npm",
      "exec",
      "--",
      "json-quality",
      "normalize",
      "--root",
      ".",
      "--write",
      "--",
      "authored.json",
    ],
    exitCode: 2,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check"],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--ndjson"],
    exitCode: 0,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "check", "--json"],
    exitCode: 2,
  },
  {
    argv: ["npm", "exec", "--", "json-quality", "source"],
    exitCode: 2,
  },
];
for (const command of historical102Commands) {
  Object.freeze(command.argv);
  Object.freeze(command);
}
Object.freeze(historical102Commands);
Object.freeze(historical102Cases);

/** Only the exact predecessor may use its archived report as 1.0.2 evidence. */
export function isHistorical102(release) {
  return (
    release.schemaVersion === 4 &&
    release.version === "1.0.2" &&
    release.source.commit === "c869611ccf8decccba8d63c84b48b6ecfc7fd985" &&
    release.archive.sha256 ===
      "2b8b2f4d6260e1273fac54e7d6058401b06c0e7cfb89a327b2a4e46ab941a3b6"
  );
}
