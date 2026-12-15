// SPDX-License-Identifier: AGPL-3.0-only
/** Exercise Git's text patch spelling on both consumer operating systems. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  controllerDelta,
  verifyController,
} from "../scripts/release-controller.js";
import { gitReadEnvironment } from "../src/repository-discovery.js";
import { temporaryDirectory } from "./temporary-directory.js";

test("the reviewed control delta keeps blank context prefixes across local Git configurations", (t) => {
  const cwd = temporaryDirectory(t, "controller-context-");
  const env = {
    ...gitReadEnvironment(),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ATTR_NOSYSTEM: "1",
  };
  const git = (args, input) =>
    execFileSync("git", args, {
      cwd,
      env,
      input,
      windowsHide: true,
      encoding: "utf8",
      timeout: 10000,
    });
  git(["init", "--bare", "--quiet", "--template=", "--object-format=sha1"]);
  const revision = (value) => {
    const blob = git(
      ["hash-object", "-w", "--stdin"],
      "before\n\n" + value + "\n\nafter\n",
    ).trim();
    const tree = git(
      ["mktree"],
      "100644 blob " + blob + "\tchange.txt\n",
    ).trim();
    return { tree, blob };
  };
  const from = revision("old"),
    to = revision("new");
  // An empty context line in a normal unified patch is one space and LF.
  const patch = [
    "diff --git a/change.txt b/change.txt",
    `index ${from.blob}..${to.blob} 100644`,
    "--- a/change.txt",
    "+++ b/change.txt",
    "@@ -1,5 +1,5 @@",
    " before",
    " ",
    "-old",
    "+new",
    " ",
    " after",
    "",
  ].join("\n");
  const raw = () =>
    git(["diff", "--binary", "--full-index", from.tree, to.tree, "--"]);
  assert.equal(raw(), patch);
  const expected = createHash("sha256").update(patch).digest("hex");
  const previous = process.cwd();
  try {
    process.chdir(cwd);
    const review = controllerDelta(from.tree, to.tree);
    assert.equal(review.controlDeltaSha256, expected);
    git(["config", "--local", "diff.suppressBlankEmpty", "true"]);
    assert.equal(raw(), patch.replaceAll("\n \n", "\n\n"));
    const verify = () =>
      verifyController(
        { schemaVersion: 7, source: { commit: from.tree } },
        review,
        { GITHUB_SHA: to.tree },
      );
    verify();
    for (const [key, value] of [
      ["diff.context", "0"],
      ["diff.srcPrefix", "old/"],
      ["diff.dstPrefix", "new/"],
      ["diff.algorithm", "histogram"],
      ["core.abbrev", "8"],
      ["color.diff", "always"],
    ])
      git(["config", "--local", key, value]);
    verify();
    assert.deepEqual(controllerDelta(from.tree, to.tree), review);
  } finally {
    process.chdir(previous);
  }
});
