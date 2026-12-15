// SPDX-License-Identifier: AGPL-3.0-only
// This module travels with each probe. Only built-ins are available before
// the independent probe imports the freshly installed public entry point.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Use fixed public categories for diagnostics only. A system error suffix
// can contain a localized message, file name or other private information.
const exact = new Map([
  [
    "Replacement stage did not receive its private access policy.",
    "stage-policy",
  ],
  ["Windows access metadata cannot be preserved.", "source-policy"],
  ["Rewriting with Windows access metadata requires NTFS.", "filesystem"],
  ["Cannot preserve access metadata for this Windows file.", "file-attributes"],
  ["Replacement access metadata differs.", "access-readback"],
  ["Source access metadata changed.", "access-changed"],
  ["Source file identity changed.", "source-identity"],
  ["Replacement stage identity changed.", "stage-identity"],
  ["Replacement stage has an unexpected link.", "stage-link"],
]);
const operations = new Map([
  ["Open file for access metadata", "open-access"],
  ["Read file identity", "read-identity"],
  ["Read Windows access metadata", "read-access"],
  ["Identify filesystem for access metadata", "volume-query"],
  ["Check replacement directory access", "directory-access"],
  ["Read staging identity", "staging-identity"],
  ["Build private staging access policy", "create-policy"],
  ["Create private replacement stage", "create-stage"],
  ["Apply replacement access metadata", "apply-access"],
  ["Remove unqualified empty replacement stage", "remove-stage"],
  ["Discard replacement with unverified access", "discard-stage"],
]);
const reasons = new Set([
  ...exact.values(),
  ...operations.values(),
  "cleanup",
  "other",
]);

/** Classify a terminal message locally. Never relay input text to the log. */
export function rewriteReason(message) {
  if (typeof message !== "string") return "other";
  if (exact.has(message)) return exact.get(message);
  if (message.startsWith("Replacement cleanup failed; inspect owned stage "))
    return "cleanup";
  for (const [prefix, label] of operations)
    if (message.startsWith(prefix + ": ")) return label;
  return "other";
}

export function isRewriteReason(value) {
  return reasons.has(value);
}

/** One independent SDK write, without ESLint, selection scenarios or CLI setup. */
async function reproduce(root) {
  const consumer = dirname(fileURLToPath(import.meta.url));
  assert.equal(basename(consumer), "consumer");
  assert.equal(dirname(root), dirname(consumer));
  assert.match(
    basename(dirname(root)),
    /^json-quality-rewrite-[a-zA-Z0-9]{6}$/u,
  );
  assert.equal(
    readFileSync(join(root, "source.json"), "utf8"),
    '{"x":1.00e+2,"label":"café"}',
  );
  const { openJsonRepositorySession, validateJsonQualityEvent } =
    await import("@hadden-industries/json-quality");
  const session = await openJsonRepositorySession({ root });
  try {
    for await (const event of session.check())
      assert.equal(validateJsonQualityEvent(event), true);
    let terminal;
    for await (const event of session.rewrite("format", { all: true })) {
      assert.equal(validateJsonQualityEvent(event), true);
      terminal = event;
    }
    if (terminal?.type === "write-failure") {
      assert.equal(terminal.writtenPathCount, "0");
      assert.equal(
        readFileSync(join(root, "source.json"), "utf8"),
        '{"x":1.00e+2,"label":"café"}',
      );
      return {
        outcome: "write-failure",
        stage: terminal.stage,
        code: terminal.code,
        reason: rewriteReason(terminal.message),
      };
    }
    assert.equal(terminal?.type, "write-terminal");
    assert.equal(terminal.writtenPathCount, "1");
    assert.equal(
      readFileSync(join(root, "source.json"), "utf8"),
      '{\n  "x": 1.00e+2,\n  "label": "café"\n}\n',
    );
    return { outcome: "formatted" };
  } finally {
    await session.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.stdout.write(JSON.stringify(await reproduce(process.argv[2])));
