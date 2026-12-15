// SPDX-License-Identifier: AGPL-3.0-only
// Literal vectors include cases where the host glob implementation differs.
import test from "node:test";
import assert from "node:assert/strict";
import { createPathDecision } from "../src/repository-selection.js";

test("portable exclusion decisions use case, visible segments and the nearest matching ancestor", () => {
  const cases = [
    ["vendor", "vendor", true, "vendor/"],
    ["vendor/**", "vendor", true, "vendor/"],
    ["vendor/**", "vendor/file.json", false, "vendor/file.json"],
    ["vendor/**", "vendor/.dot/a.json", false, "vendor/"],
    ["vendor/**", "vendor-old/a.json", false, null],
    ["**/vendor/**", "a/vendor", true, "a/vendor/"],
    ["**/vendor/**", "x/y/vendor/.dot/a.json", false, "x/y/vendor/"],
    ["**/vendor/**", ".tools/vendor/a.json", false, null],
    ["**/.tools/**", "x/.tools/a.json", false, "x/.tools/a.json"],
    ["**/vendor", "vendor/x/vendor/file.json", false, "vendor/x/vendor/"],
    ["**/vendor/**", "a/VENDOR/data.json", false, null],
    ["*.json", "a.JSON", false, null],
    ["*.json", ".a.json", false, null],
    [".*.json", ".a.json", false, ".a.json"],
    ["*.json", "nested/file.json", false, null],
    ["*.json", "data.json/child.json", false, "data.json/"],
    ["**/a*.json", "a.json", false, "a.json"],
    ["**/a*.json", "x/a-test.json", false, "x/a-test.json"],
    ["**/a*.json", "x/A-test.json", false, null],
    ["ab*bc", "abc", false, null],
    ["ab*bc", "abbc", false, "abbc"],
    ["docs/*/test.json", "docs/a/b/test.json", false, null],
    ["docs/**/test.json", "docs/test.json", false, "docs/test.json"],
    ["docs/**/test.json", "docs/a/b/test.json", false, "docs/a/b/test.json"],
    ["**/a/**/b.json", "a/b.json", false, "a/b.json"],
    ["**/a/**/b.json", "a/.p/b.json", false, null],
    ["**", ".json-quality.json", false, null],
    [".*.json", ".json-quality.json", false, null],
    ["é x/😀.json", "é x/😀.json", false, "é x/😀.json"],
    ["é x/😀.json", "e\u0301 x/😀.json", false, null],
  ];
  for (const [pattern, path, directory, matchedPath] of cases) {
    const decision = createPathDecision([pattern])(path, directory);
    assert.deepEqual(
      decision,
      matchedPath === null ? null : { pattern, matchedPath },
      pattern + " " + path,
    );
  }
  const decide = createPathDecision(["a", "a/b.json", "**"]);
  const decision = decide("a/b.json");
  assert.deepEqual(decision, { pattern: "a", matchedPath: "a/" });
  assert.ok(Object.isFrozen(decision));
});
