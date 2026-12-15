// SPDX-License-Identifier: AGPL-3.0-only
/** Read-only accounting for surviving artifacts. Names classify cost, never eligibility. */
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRepositoryReader } from "./github-evidence.js";
import { repository } from "./release-identity.js";
import { budgets } from "./qualification-budgets.js";

/** A partial or shifting page set supplies neither a total nor pruning authority. */
export async function collectInventory(read, base, key) {
  const values = [],
    ids = new Set();
  let total;
  for (let page = 1; ; page++) {
    const response = await read(`${base}?per_page=100&page=${page}`);
    const count = response.total_count,
      entries = response[key];
    assert.ok(
      Number.isSafeInteger(count) && count >= 0 && Array.isArray(entries),
    );
    total ??= count;
    assert.equal(count, total, "Changing retention inventory");
    assert.equal(
      entries.length,
      Math.min(100, total - values.length),
      "Incomplete retention inventory",
    );
    for (const entry of entries) {
      assert.ok(Number.isSafeInteger(entry.id) && entry.id > 0);
      assert.ok(!ids.has(entry.id), "Duplicate retention inventory ID");
      ids.add(entry.id);
      values.push(entry);
    }
    if (values.length === total) return values;
  }
}

const roles = [
  [
    "native production or PR payload",
    /^native-(?:linux-x64|win32-x64)-/u,
    "Native maintainers",
    "Build originals and provenance",
  ],
  [
    "Linux symbols",
    /^symbols-linux-x64-/u,
    "Native maintainers",
    "Debugging originals",
  ],
  [
    "release or CI producer",
    /^qualified-producer(?:-|$)/u,
    "Qualification and staging",
    "Frozen package and evidence",
  ],
  [
    "qualification consumers",
    /^consumer-/u,
    "CI and release qualification",
    "Installed results for reuse or staging",
  ],
  [
    "CI lane or aggregate",
    /^(?:ci-proof|ci-lane|ci-host)-/u,
    "CI acceptance and main qualification",
    "Candidate proof and replay",
  ],
  [
    "diagnostic installation",
    /^installed-only-/u,
    "Installed qualification",
    "Same-run transfer",
  ],
  [
    "release qualification",
    /^release-security-/u,
    "Release admission",
    "Original release analysis and qualification",
  ],
  [
    "registry admission",
    /^admitted-registry-/u,
    "Registry qualification",
    "One-day read-only transfer",
  ],
  [
    "registry evidence",
    /^(?:public-registry|public-security|registry)-/u,
    "Registry qualification",
    "Independent installation evidence",
  ],
  [
    "writer admission",
    /^admitted-/u,
    "Release operations",
    "Original intent and authorization",
  ],
  [
    "writer effect",
    /^effect-/u,
    "Release operations",
    "Interrupted operation recovery",
  ],
  [
    "completion",
    /^(?:completion-|archive-completion-|archive-observation-)/u,
    "Release verification",
    "Outcome reconciliation",
  ],
  [
    "restore rehearsal",
    /^restore-(?:linux-x64|win32-x64)-/u,
    "Restore verification",
    "Recovery evidence",
  ],
  [
    "release history",
    /^prepared-release-history-/u,
    "Release history signer",
    "Pending signed history",
  ],
  ["unknown (retain)", /^/u, "Unknown", "Unverified ownership or use"],
];

function empty(fields = {}) {
  return {
    fields,
    count: 0,
    bytes: 0n,
    elapsed: 0n,
    future: 0n,
    first: Infinity,
    last: -Infinity,
  };
}

function bucket(groups, id, fields) {
  if (!groups.has(id)) groups.set(id, empty(fields));
  return groups.get(id);
}

function add(target, source) {
  target.count += source.count;
  target.bytes += source.bytes;
  target.elapsed += source.elapsed;
  target.future += source.future;
  target.first = Math.min(target.first, source.first);
  target.last = Math.max(target.last, source.last);
}

// Sum exact byte-milliseconds before rounding each displayed measure down.
function measure(g) {
  return {
    ...g.fields,
    count: g.count,
    bytes: String(g.bytes),
    elapsedByteHours: String(g.elapsed / 3600000n),
    remainingByteHours: String(g.future / 3600000n),
    projectedByteHours: String((g.elapsed + g.future) / 3600000n),
    earliestExpiry: g.count ? new Date(g.first).toISOString() : null,
    latestExpiry: g.count ? new Date(g.last).toISOString() : null,
  };
}

function largest(groups) {
  const values = Array.from(groups.values()).sort((a, b) =>
    Number(b.bytes - a.bytes),
  );
  const rows = values.slice(0, 12).map(measure);
  return { rows, omitted: values.length - rows.length };
}

const positive = (value) => Number.isSafeInteger(value) && value > 0;
const sha = (value) =>
  typeof value === "string" && /^[a-f0-9]{40}$/u.test(value);

function timestamp(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/u.test(value)
  )
    return NaN;
  const ms = Date.parse(value);
  return Number.isFinite(ms) &&
    new Date(ms).toISOString().slice(0, 19) === value.slice(0, 19)
    ? ms
    : NaN;
}

// Cache provider identities. Leave room for paging and retries under the
// shared 64-request reader limit. Never guess from a branch.
function attributionReader(read, repositoryId, at, inventoryPages) {
  const cache = new Map();
  const runs = new Map();
  const limit = Math.min(56, 64 - inventoryPages);
  const budget = "unknown (lookup budget)";
  let exhausted = false;
  async function lookup(path) {
    if (cache.has(path)) return cache.get(path);
    if (exhausted || cache.size >= limit) return { category: budget };
    let result;
    try {
      result = { value: await read(path) };
    } catch (error) {
      exhausted = error?.code === "LOOKUP_LIMIT_EXCEEDED";
      result = { category: exhausted ? budget : "unknown (lookup failed)" };
    }
    cache.set(path, result);
    return result;
  }

  const local = (repo) =>
    repo?.id === repositoryId && repo.full_name === repository;
  async function indexRuns(entries) {
    const wanted = new Set(
      entries
        .filter(
          (item) =>
            !item.expired &&
            item.workflow_run?.head_repository_id === repositoryId &&
            positive(item.workflow_run?.id),
        )
        .map((item) => item.workflow_run.id),
    );
    if (!positive(repositoryId) || wanted.size <= limit) return;
    // For large cohorts a small complete inventory leaves most of the
    // budget for PR lookups. Discard partial or changing pages as a unit.
    const page = async (path) => {
      const { value } = await lookup(path);
      assert.ok(value && value.total_count <= 400);
      return value;
    };
    try {
      const all = await collectInventory(
        page,
        "/actions/runs",
        "workflow_runs",
      );
      for (const run of all) if (wanted.has(run.id)) runs.set(run.id, run);
    } catch {
      // Use individual reads within the remaining budget.
    }
  }
  const incomplete = {
    category: "unknown (incomplete or conflicting identity)",
  };
  async function classify(ref) {
    if (
      !positive(repositoryId) ||
      !positive(ref?.id) ||
      ref.repository_id !== repositoryId ||
      !positive(ref.head_repository_id) ||
      !sha(ref.head_sha)
    )
      return incomplete;
    if (ref.head_repository_id !== repositoryId)
      return { category: "unknown (fork)" };
    const runRead = runs.has(ref.id)
      ? { value: runs.get(ref.id) }
      : await lookup("/actions/runs/" + ref.id);
    if (runRead.category) return runRead;
    const run = runRead.value;
    if (
      run?.id !== ref.id ||
      !local(run.repository) ||
      !local(run.head_repository) ||
      run.head_sha !== ref.head_sha ||
      typeof run.event !== "string" ||
      !run.event ||
      typeof run.path !== "string" ||
      !run.path
    )
      return incomplete;
    if (run.event !== "pull_request" || run.path !== ".github/workflows/ci.yml")
      return { category: "outside PR CI" };
    if (!Array.isArray(run.pull_requests) || run.pull_requests.length > 1)
      return { category: "unknown (missing or ambiguous PR link)" };
    // Closed PRs can lose their run links. The commit endpoint retains
    // associations for superseded updates, even if the PR head has moved.
    // This fallback informs cost reporting only, never reuse or cleanup.
    const associated = run.pull_requests.length === 0;
    let [link] = run.pull_requests;
    if (associated) {
      const links = await lookup(
        "/commits/" + run.head_sha + "/pulls?per_page=100",
      );
      if (links.category) return links;
      if (!Array.isArray(links.value) || links.value.length !== 1)
        return { category: "unknown (missing or ambiguous PR link)" };
      [link] = links.value;
    }
    if (
      !positive(link?.number) ||
      !positive(link.id) ||
      !sha(link.head?.sha) ||
      (!associated && link.head.sha !== run.head_sha) ||
      typeof run.head_branch !== "string" ||
      !run.head_branch ||
      run.head_branch !== link.head.ref ||
      link.base?.ref !== "main" ||
      !sha(link.base.sha) ||
      link.head.repo?.id !== repositoryId ||
      link.base.repo?.id !== repositoryId
    )
      return incomplete;

    const prRead = await lookup("/pulls/" + link.number);
    if (prRead.category) return prRead;
    const pr = prRead.value;
    // Verify the identity alongside current merge state. A reused branch
    // name alone cannot associate a run with a different pull request.
    if (
      pr?.id !== link.id ||
      pr.number !== link.number ||
      pr.base?.ref !== "main" ||
      !sha(pr.base.sha) ||
      !local(pr.base.repo) ||
      !local(pr.head?.repo) ||
      !sha(pr.head.sha) ||
      pr.head.ref !== run.head_branch
    )
      return incomplete;
    if (
      associated &&
      (!local(link.head.repo) ||
        !local(link.base.repo) ||
        link.head.sha !== pr.head.sha)
    )
      return incomplete;
    const started = timestamp(run.created_at);
    if (
      !(timestamp(pr.created_at) <= started && started <= at) ||
      (pr.state === "closed" &&
        !(
          started <= timestamp(pr.closed_at) && timestamp(pr.closed_at) <= at
        )) ||
      (pr.state === "open" && pr.closed_at !== null)
    )
      return incomplete;
    const merged =
      pr.merged === true &&
      pr.state === "closed" &&
      started <= timestamp(pr.merged_at) &&
      timestamp(pr.merged_at) <= at;
    if (
      !merged &&
      !(
        pr.merged === false &&
        pr.merged_at === null &&
        ["open", "closed"].includes(pr.state)
      )
    )
      return incomplete;
    return {
      category: merged ? "merged PR" : "unmerged PR",
      pr: link.number,
      merged,
    };
  }
  return { classify, indexRuns, requests: () => cache.size };
}

const scope =
  "Surviving artifacts only. Removed and expired uploads and updates without surviving uploads are absent. One CI pull request run represents one update, including its reruns. Merged PRs include observed superseded updates. Views overlap and must not be added. Consumer and protection labels are inferred from names and grant no deletion authority. Remaining and projected lifetime byte-hours assume provider expiry, rounded down separately. This snapshot cannot establish a bill or historical savings.";

/** Include each physical ID once per view, even when two transfers have the same digest. */
export async function storageReport(read, now = Date.now, repositoryId) {
  const entries = await collectInventory(
    read,
    "/actions/artifacts",
    "artifacts",
  );
  const at = now();
  const groups = new Map(),
    categories = new Map(),
    updates = new Map(),
    merged = new Map();
  const total = empty();
  const reader = attributionReader(
    read,
    repositoryId,
    at,
    Math.ceil(entries.length / 100),
  );
  await reader.indexRuns(entries);
  let expired = 0;
  for (const entry of entries) {
    assert.equal(typeof entry.expired, "boolean");
    if (entry.expired) {
      expired++;
      continue;
    }
    const size = entry.size_in_bytes,
      created = timestamp(entry.created_at),
      expires = timestamp(entry.expires_at);
    assert.ok(
      Number.isSafeInteger(size) && size >= 0 && created <= at && at < expires,
      "Invalid live artifact size or observation window",
    );
    assert.equal(typeof entry.name, "string");
    const [role, , consumer, protection] = roles.find(([, pattern]) =>
      pattern.test(entry.name),
    );
    const bytes = BigInt(size);
    const copy = {
      count: 1,
      bytes,
      elapsed: BigInt(at - created) * bytes,
      future: BigInt(expires - at) * bytes,
      first: expires,
      last: expires,
    };
    add(total, copy);
    add(bucket(groups, role, { role, consumer, protection }), copy);
    const {
      category,
      pr,
      merged: isMerged,
    } = await reader.classify(entry.workflow_run);
    add(bucket(categories, category, { category }), copy);
    if (pr) {
      const run = entry.workflow_run.id;
      const update = bucket(updates, run, { pr, run });
      if (isMerged) {
        const pull = bucket(merged, pr, { pr, updates: 0 });
        if (!update.count) pull.fields.updates++;
        add(pull, copy);
      }
      add(update, copy);
    }
  }
  return {
    scope,
    observedAt: new Date(at).toISOString(),
    listed: entries.length,
    expired,
    lookups: reader.requests(),
    total: measure(total),
    roles: Array.from(groups.values(), measure),
    attribution: Array.from(categories.values(), measure),
    updates: largest(updates),
    mergedPullRequests: largest(merged),
  };
}

export function storageSummary(report) {
  const table = (labels, rows) => [
    "| " +
      [
        ...labels,
        "Count",
        "Bytes",
        "Elapsed byte-hours",
        "Remaining byte-hours",
        "Projected lifetime byte-hours",
        "First expiry",
        "Last expiry",
      ].join(" | ") +
      " |",
    "|" + " --- |".repeat(labels.length + 7),
    ...rows.map((row) => "| " + Object.values(row).join(" | ") + " |"),
    "",
  ];
  const detail = (title, labels, view) => [
    "#### " + title + " by surviving bytes (" + view.omitted + " rows omitted)",
    "",
    ...table(labels, view.rows),
  ];
  return [
    "### Surviving Actions artifacts",
    "",
    report.scope,
    "",
    "Observed " +
      report.observedAt +
      ". Listed " +
      report.listed +
      " artifacts, including " +
      report.expired +
      " expired. Used " +
      report.lookups +
      " distinct metadata lookups.",
    "",
    ...table(
      ["Role", "Consumer", "Protection"],
      [
        ...report.roles,
        {
          role: "All surviving",
          consumer: "",
          protection: "",
          ...report.total,
        },
      ],
    ),
    ...table(["Attribution"], report.attribution),
    ...detail("CI updates", ["PR", "Run"], report.updates),
    ...detail("Merged PRs", ["PR", "Updates"], report.mergedPullRequests),
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    assert.equal(process.env.GITHUB_REPOSITORY, repository);
    const report = await storageReport(
      createRepositoryReader({
        repository,
        token: process.env.GH_TOKEN,
        budgetMs: budgets.collection,
      }),
      Date.now,
      Number(process.env.GITHUB_REPOSITORY_ID),
    );
    const log = JSON.stringify(report),
      summary = storageSummary(report);
    assert.ok(
      Buffer.byteLength(log) <= 32768 && Buffer.byteLength(summary) <= 16384,
    );
    console.log(log);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  } catch {
    // Provider data and exception strings are not safe job output.
    console.error(
      "Storage report unavailable. Check inventory consistency, read access and reporting limits.",
    );
    process.exitCode = 1;
  }
}
