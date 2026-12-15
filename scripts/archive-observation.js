// SPDX-License-Identifier: AGPL-3.0-only
/** Read back a published archive without any provider mutation capability. */
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { verifyStableAssets } from "./release-asset-identity.js";
import { retryableCompletionRead } from "./promotion-family.js";
import { retryDelay } from "./github-evidence.js";

function marker(value) {
  if (value === null) return null;
  assert.equal(value.immutable, true);
  assert.equal(value.draft, false);
  assert.equal(typeof value.prerelease, "boolean");
  return {
    id: value.id,
    tag_name: value.tag_name,
    prerelease: value.prerelease,
  };
}

/** Run native verification once, then observe each complete snapshot within
 * the same five minutes. Only an authorized prior label permits propagation. */
export function observeArchiveCompletion(subject, operations) {
  const {
    now = () => performance.now(),
    wallNow = Date.now,
    random = Math.random,
    sleep = (ms) =>
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
  } = operations;
  const end = now() + 300000;
  let observations = 0,
    latest = null,
    release = null,
    packages = [],
    retryAt = null;
  const pending = () => ({
    state: "completion-unconfirmed",
    observations,
    latest,
    release,
    packages,
    earliestUsefulRetryAt: retryAt ?? new Date(wallNow()).toISOString(),
  });
  try {
    operations.verifyNative(end);
  } catch (error) {
    if (!retryableCompletionRead(error)) throw error;
    retryAt = error.retryAt ?? null;
    return pending();
  }
  while (now() < end) {
    observations++;
    let delay = 0;
    try {
      assert.equal(
        operations.readTag(end),
        subject.tagSha,
        "Archive tag changed",
      );
      const live = operations.readRelease(end);
      assert.equal(
        live.id,
        subject.releaseId,
        "Archive release identity changed",
      );
      assert.equal(live.tag_name, "v" + subject.version);
      verifyStableAssets(subject.assets, live.assets);
      release = marker(live);
      const target = { ...release, prerelease: !subject.stableDefault };
      if (!subject.stableDefault)
        assert.equal(
          live.prerelease,
          true,
          "Pilot or RC classification changed",
        );
      latest = marker(operations.readLatest(end));
      const prior = isDeepStrictEqual(latest, subject.priorGithubLatest);
      const selected =
        subject.stableDefault && isDeepStrictEqual(latest, target);
      assert.ok(prior || selected, "Unexpected GitHub latest identity");
      let ready = !subject.stableDefault || (selected && !live.prerelease);
      const snapshot = [];
      for (const entry of subject.packages) {
        const tags = operations.readPackageTags(entry.package, end);
        const value = tags[subject.npmTag] ?? null;
        const observed = tags.latest ?? null;
        if (subject.npmTag !== "latest") {
          assert.equal(
            observed,
            entry.priorLatest,
            "Protected npm latest changed",
          );
          assert.equal(value, subject.version, "Selected npm channel changed");
        } else {
          assert.ok(
            value === subject.version || value === entry.priorLatest,
            "Unexpected npm latest identity",
          );
          ready &&= value === subject.version;
        }
        snapshot.push({
          package: entry.package,
          selected: value,
          latest: observed,
        });
      }
      packages = snapshot;
      if (ready && now() < end)
        return { state: "completed", observations, latest, release, packages };
    } catch (error) {
      if (!retryableCompletionRead(error)) throw error;
      delay = Math.max(
        error.retryAfterMs ?? 0,
        error.retryAt ? Date.parse(error.retryAt) - wallNow() : 0,
      );
    }
    const wait = Math.max(
      delay,
      Math.min(
        16000,
        retryDelay(undefined, Math.min(observations - 1, 4), wallNow(), random),
      ),
    );
    retryAt = new Date(wallNow() + wait).toISOString();
    if (wait >= end - now()) return pending();
    sleep(wait);
  }
  return pending();
}
