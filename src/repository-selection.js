// SPDX-License-Identifier: AGPL-3.0-only
// One repository policy selects whole physical paths. Explicit reads and raw
// source contracts never consult this decision to decide whether to read.
import { assertRepositoryPath } from "./paths.js";

const policyFile = ".json-quality.json";

/** Discovery and the CLI can hold distinct reservations across an omission
 * event. Preserve any other owner's live charge on both growth and release. */
export async function adjustDiscoveryReservation(
  /** @type {*} */ session,
  /** @type {bigint} */ delta,
) {
  const { controlStateReservationBytes } = (await session.command("metrics"))
    .result;
  await session.command("resize-control-state", {
    byteLength: String(BigInt(controlStateReservationBytes) + delta),
  });
}

/** Validate only the new profile. Legacy exception selectors keep their own
 * grammar. Reserve the compiled segments before building an operation's index.
 * @param {readonly string[]} patterns
 */
export function exclusionReservation(patterns) {
  let bytes = 0n;
  for (const [index, pattern] of patterns.entries()) {
    const fail = (/** @type {string} */ reason) => {
      throw new TypeError(`Invalid exclude[${index}]: ${reason}`);
    };
    if (!pattern.isWellFormed() || !pattern.trim())
      fail("expected a nonblank Unicode pattern");
    if (pattern.endsWith("/"))
      fail("use a directory name or a pattern ending in /**");
    try {
      assertRepositoryPath(pattern);
    } catch {
      fail("expected a canonical root-relative pattern");
    }
    if (pattern === policyFile) fail("the root policy must be checked");
    if (pattern.startsWith("!") || /[?{}[\]]|[+@!*]\(/u.test(pattern))
      fail("unsupported glob operator");
    const parts = pattern.split("/");
    for (const [i, segment] of parts.entries()) {
      if (segment === "*" || segment === "**" || !segment.includes("*"))
        continue;
      if (
        i !== parts.length - 1 ||
        segment.indexOf("*") !== segment.lastIndexOf("*")
      )
        fail("use one star in the final name or whole * and ** segments");
    }
    // Cover the resolver's index plus the command reader's distinct emitted
    // patterns and their matcher. Neither retains one row per omitted file.
    bytes += 576n + 128n * BigInt(parts.length) + 4n * BigInt(pattern.length);
  }
  return bytes;
}

function matchesName(
  /** @type {string} */ name,
  /** @type {string} */ segment,
) {
  if (name.startsWith(".") && !segment.startsWith(".")) return false;
  const star = segment.indexOf("*");
  // Node's native glob matcher folds case in wildcard segments on Windows.
  // Literal prefix and suffix comparisons keep Git and both hosts identical.
  if (star < 0) return name === segment;
  return (
    name.length >= segment.length - 1 &&
    name.startsWith(segment.slice(0, star)) &&
    name.endsWith(segment.slice(star + 1))
  );
}

/** Return the deepest matching prefix. A globstar first consumes zero
 * components, then advances one visible component per retry. No recursion
 * or directory-sized collection of prefixes is needed.
 * @param {string[]} parts
 * @param {string[]} segments
 * @param {boolean} directory
 * @param {()=>void} checkpoint
 */
function matchDepth(parts, segments, directory, checkpoint) {
  let path = 0,
    rule = 0,
    star = -1,
    retry = 0,
    start = 0,
    best = 0,
    work = 0;
  while (true) {
    if (++work % 1024 === 0) checkpoint();
    if (rule === segments.length) {
      // A trailing slash and globstar may denote the directory itself, but
      // must not turn a file with the same basename into that directory.
      if (path === parts.length) {
        if (
          directory ||
          rule - 1 !== star ||
          start !== path ||
          segments.length === 1
        )
          return path;
      } else best = path;
    } else if (segments[rule] === "**") {
      star = rule++;
      start = retry = path;
      continue;
    } else if (
      path < parts.length &&
      matchesName(parts[path], segments[rule])
    ) {
      path++;
      rule++;
      continue;
    }
    if (star < 0 || retry === parts.length || parts[retry].startsWith("."))
      return best;
    path = ++retry;
    rule = star + 1;
  }
}

/** Adapt Markdown Quality's ordered path and ancestor decision to the JSON
 * grammar. A winning pattern explains one omission, even on overlap.
 * @param {readonly string[]} patterns
 * @param {()=>void} [checkpoint]
 */
export function createPathDecision(patterns, checkpoint = () => {}) {
  const rules = patterns.map((pattern) => ({
    pattern,
    segments: pattern.split("/"),
  }));
  return (/** @type {string} */ path, directory = false) => {
    if (!rules.length || path === policyFile) return null;
    if (!path.isWellFormed())
      throw new TypeError("Invalid Unicode repository path.");
    assertRepositoryPath(path);
    const parts = path.split("/");
    for (let i = 0; i < rules.length; i++) {
      if (i % 128 === 0) checkpoint();
      const { pattern, segments } = rules[i];
      const depth = matchDepth(parts, segments, directory, checkpoint);
      if (depth)
        return Object.freeze({
          pattern,
          matchedPath:
            depth === parts.length && !directory
              ? path
              : parts.slice(0, depth).join("/") + "/",
        });
    }
    return null;
  };
}

/** @typedef {ReturnType<typeof createPathDecision>} PathDecision */

/** @param {PathDecision | undefined} decide
 * @param {string} path
 * @param {string} role
 * @param {"rewrite-protected"} [code]
 */
export function requireIncluded(decide, path, role, code) {
  const match = decide?.(path);
  if (match) {
    const error = new Error(
      `${role} is excluded: ${path} (pattern ${match.pattern})`,
    );
    throw code ? Object.assign(error, { code }) : error;
  }
}

/** An exact policy obligation cannot disappear under a pruned directory.
 * @param {import("./api-types.js").ReadonlyJsonQualityPolicy} policy
 * @param {()=>void} checkpoint
 */
export function repositorySelection(policy, checkpoint) {
  if (!policy.exclude?.length) return undefined;
  const decide = createPathDecision(policy.exclude, checkpoint);
  for (const rule of policy.exceptions) {
    if (rule.expected || rule.nfcExemptStringValues)
      requireIncluded(decide, rule.paths[0], "Protected source");
    for (const pin of rule.expected?.linkedDocuments ?? [])
      requireIncluded(decide, pin.path, "Linked document");
  }
  return decide;
}

/** Keep counts for the initial discovery only. A prune says nothing about
 * unobserved descendants. The core owns membership and provider closure.
 */
export class ExclusionReport {
  #sources = 0n;
  #pruned = 0n;

  /** @param {string} path @param {NonNullable<ReturnType<PathDecision>>} match @param {boolean} tracked */
  source(path, match, tracked) {
    this.#sources++;
    return { type: "source-excluded", path, ...match, tracked };
  }
  /** @param {string} path @param {NonNullable<ReturnType<PathDecision>>} match */
  directory(path, match) {
    this.#pruned++;
    return { type: "directory-excluded", path, ...match };
  }

  /** @param {*} session @param {string} memberCount */
  async complete(session, memberCount) {
    if (this.#sources > 0n && memberCount === "1") {
      const { member } = (
        await session.command("census-get", { path: policyFile })
      ).result;
      if (member?.kind === "physical" && member.path === policyFile)
        throw new Error(
          "Exclusions left only .json-quality.json to check. Narrow the exclude patterns.",
        );
    }
    return {
      excludedSourceCount: String(this.#sources),
      prunedDirectoryCount: String(this.#pruned),
    };
  }
}
