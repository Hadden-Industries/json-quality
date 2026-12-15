// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from OwlAPI's bounded reader and retry-after handling (source register).
import { repository as releaseRepository } from "./release-identity.js";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { budgets } from "./qualification-budgets.js";
import nodeSupport from "../assets/node-support.json" with { type: "json" };
import { artifactLimits } from "./artifact-policy.js";

const transientCodes = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
]);
export const transientReadError = (error) =>
  error?.name === "TimeoutError" ||
  transientCodes.has(error?.code) ||
  transientCodes.has(error?.cause?.code);
const rateLimited = (response) =>
  response?.status === 429 ||
  (response?.status === 403 &&
    (response.headers.has("retry-after") ||
      response.headers.get("x-ratelimit-remaining") === "0"));
export function retryDelay(response, attempt, now, random = Math.random) {
  const hint = response?.headers?.get("retry-after");
  const seconds = hint?.trim() ? Number(hint) : NaN;
  const retry = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(hint) - now;
  const reset =
    Number(response?.headers?.get("x-ratelimit-reset")) * 1000 - now;
  const exhausted = response?.headers?.get("x-ratelimit-remaining") === "0";
  return Math.max(
    1000 * 2 ** attempt * (1 + random() * 0.25),
    Number.isFinite(retry) ? retry : 0,
    exhausted && Number.isFinite(reset) ? reset : 0,
    rateLimited(response) &&
      !Number.isFinite(retry) &&
      !(exhausted && Number.isFinite(reset))
      ? 60000
      : 0,
  );
}

/** Scope larger rosters to qualification readers. The maximum policy envelope
 * also covers collections where the downloaded manifest supplies the matrix.
 * Count lane/producer checks, one cached aggregate check, host checks, attempt
 * rosters and suites, redirects, metadata rechecks and transient retry margin.
 * Individual requests still have the shared deadline and collection byte caps. */
export function createQualificationReader(token, options = {}) {
  const platforms = nodeSupport.platforms.length;
  const lanes = platforms * artifactLimits.matrixRuntimes;
  const checks = lanes + 1 + 1 + platforms;
  const requests =
    checks * (1 + artifactLimits.acknowledgementPages) +
    4 * artifactLimits.attempts + // PR and observer runs, job rosters and suites
    6 * (lanes + 1) + // lookup, two metadata reads, redirect, payload and final barrier
    3 * (platforms + 2) + // host and aggregate metadata, redirect and body
    32; // registration polling, PR association, git, run and ref barriers
  return repositoryReader({
    ...options,
    repository: releaseRepository,
    token,
    budgetMs: budgets.collection,
    maximumRequests: requests + Math.ceil(requests / 4),
  });
}

/** Ordinary reads remain limited independently of release collection capacity. */
export function createRepositoryReader(options = {}) {
  assert.ok((options.maximumRequests ?? 64) <= 128);
  return repositoryReader(options);
}

/** Read retries never encompass JSON/schema/provenance admission or writes. */
function repositoryReader({
  repository,
  token,
  fetchImpl = fetch,
  now = () => Math.floor(performance.timeOrigin + performance.now()),
  sleep = delay,
  random = Math.random,
  budgetMs = budgets.read,
  deadline = now() + budgetMs,
  accept = "application/vnd.github+json",
  maximumDownloadBytes = artifactLimits.collectionBytes,
  maximumRequests = 64,
  revalidateInventories = false,
  publicReleases = false,
} = {}) {
  assert.match(repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u);
  assert.ok(token || publicReleases, "Read-only GitHub token unavailable");
  assert.ok(Number.isSafeInteger(maximumRequests) && maximumRequests > 0);
  assert.ok([budgets.read, budgets.collection].includes(budgetMs));
  assert.ok(
    Number.isSafeInteger(maximumDownloadBytes) && maximumDownloadBytes > 0,
  );
  const downloadLimit = Math.min(
    maximumDownloadBytes,
    artifactLimits.collectionBytes,
  );
  const end = Math.min(deadline, now() + budgetMs);
  const pages = new Map();
  let requests = 0,
    bytesRead = 0,
    metadataBytesRead = 0,
    downloadBytesRead = 0;
  let retryAt = null;
  const limit = (retryable = false) =>
    Object.assign(new Error("GitHub evidence lookup budget exhausted"), {
      code: "LOOKUP_LIMIT_EXCEEDED",
      retryable,
      retryAt,
    });
  return async (
    path,
    { raw = false, maximumBytes = artifactLimits.proofBytes } = {},
  ) => {
    assert.ok(
      path === "" || /^\/[A-Za-z0-9_./?=&%-]+$/u.test(path),
      "Invalid repository evidence path",
    );
    assert.ok(!path.includes("..") && !path.includes("//"));
    const releaseAsset = raw && /^\/releases\/assets\/[1-9]\d*$/u.test(path);
    if (!token)
      assert.ok(
        releaseAsset || (!raw && path.startsWith("/releases/tags/")),
        "Reading unpublished native artifacts requires a GitHub token with Actions read access",
      );
    // A retention decision always makes a fresh request. Only an explicit
    // 304 permits re-parsing the original bytes for this exact list page.
    const inventory =
      revalidateInventories &&
      !raw &&
      /^\/(?:actions\/runs(?:\/\d+\/artifacts)?\?per_page=100|pulls\?state=open&per_page=100)&page=[1-9]\d*$/u.test(
        path,
      );
    const prior = inventory ? pages.get(path) : undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      const remaining = end - now();
      if (requests >= maximumRequests || remaining <= 0)
        throw limit(remaining <= 0);
      requests++;
      let response, bytes;
      try {
        response = await fetchImpl(
          `https://api.github.com/repos/${repository}${path}`,
          {
            redirect: "manual",
            cache: "no-store",
            signal: AbortSignal.timeout(remaining),
            headers: {
              Accept: releaseAsset ? "application/octet-stream" : accept,
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
              "X-GitHub-Api-Version": "2026-03-10",
              ...(prior ? { "If-None-Match": prior.etag } : {}),
            },
          },
        );
        if (response.status === 304) {
          const validator = response.headers.get("etag");
          assert.ok(
            prior && (validator === null || validator === prior.etag),
            "Missing or inconsistent inventory validator",
          );
          if (prior.bytes.length > maximumBytes || now() >= end) throw limit();
          return JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(prior.bytes),
          );
        }
        if (raw && response.status === 302) {
          const location = new URL(response.headers.get("location"));
          assert.ok(
            location.protocol === "https:" &&
              !location.username &&
              !location.password &&
              !location.hash &&
              (releaseAsset
                ? location.host === "release-assets.githubusercontent.com"
                : location.hostname.endsWith(".blob.core.windows.net") ||
                  location.hostname.endsWith(".actions.githubusercontent.com")),
            "Unexpected artifact storage origin",
          );
          await response.body?.cancel();
          if (++requests > maximumRequests || now() >= end)
            throw limit(now() >= end);
          // Never forward the GitHub credential to signed object-storage URLs.
          response = await fetchImpl(location, {
            redirect: "error",
            cache: "no-store",
            signal: AbortSignal.timeout(end - now()),
          });
        }
        if (!response.ok)
          throw Object.assign(
            new Error(`GitHub evidence HTTP ${response.status}`),
            {
              httpStatus: response.status,
              retryable:
                [408, 500, 502, 503, 504].includes(response.status) ||
                rateLimited(response),
              retryAt: new Date(
                now() + retryDelay(response, attempt, now(), random),
              ).toISOString(),
            },
          );
        assert.ok(response.body, "Missing GitHub evidence body");
        let size = 0;
        const chunks = [];
        for await (const chunk of response.body) {
          size += chunk.byteLength;
          bytesRead += chunk.byteLength;
          if (raw) downloadBytesRead += chunk.byteLength;
          else metadataBytesRead += chunk.byteLength;
          if (
            size > maximumBytes ||
            metadataBytesRead > artifactLimits.metadataBytes ||
            downloadBytesRead > downloadLimit ||
            now() >= end
          )
            throw limit(
              size <= maximumBytes &&
                metadataBytesRead <= artifactLimits.metadataBytes &&
                downloadBytesRead <= downloadLimit &&
                now() >= end,
            );
          chunks.push(chunk);
        }
        bytes = Buffer.concat(chunks);
      } catch (error) {
        if (attempt === 2 || !(error.retryable || transientReadError(error)))
          throw error;
      } finally {
        if (response?.body && !response.bodyUsed)
          await response.body.cancel().catch(() => {});
      }
      if (bytes !== undefined) {
        if (now() >= end) throw limit(true);
        if (raw) return bytes;
        const value = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(bytes),
        );
        if (inventory) {
          const etag = response.headers.get("etag");
          if (etag && /^(?:W\/)?"[^"\r\n]{1,256}"$/u.test(etag))
            pages.set(path, { etag, bytes });
          else pages.delete(path);
        }
        return value;
      }
      const wait = retryDelay(response, attempt, now(), random);
      retryAt = new Date(now() + wait).toISOString();
      console.error(
        JSON.stringify({
          phase: "github-evidence-read",
          state: "retry",
          attempt: attempt + 1,
          requests,
          bytesRead,
          metadataBytesRead,
          downloadBytesRead,
          delayMs: Math.ceil(wait),
          remainingMs: end - now(),
        }),
      );
      if (wait >= end - now()) throw limit(true);
      await sleep(wait);
    }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const budgetMs = process.argv.includes("--binary")
      ? budgets.collection
      : budgets.read;
    const read = createRepositoryReader({
      repository: process.env.GITHUB_REPOSITORY ?? releaseRepository,
      token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN,
      accept: process.argv.includes("--sarif")
        ? "application/sarif+json"
        : "application/vnd.github+json",
      budgetMs,
      deadline: Math.min(
        Number(process.env.JSON_QUALITY_READ_DEADLINE_MS ?? Infinity),
        Date.now() + budgetMs - 2000,
      ),
    });
    const path = process.argv[2];
    if (process.argv[3] === "--paginate") {
      const pages = [];
      for (let page = 1; page <= 100; page++) {
        const result = await read(
          `${path}${path.includes("?") ? "&" : "?"}page=${page}`,
        );
        pages.push(result);
        const items = Array.isArray(result)
          ? result
          : Object.values(result).find(Array.isArray);
        assert.ok(items, "Missing paginated collection");
        if (items.length < 100) {
          console.log(JSON.stringify(pages));
          break;
        }
        assert.ok(page < 100, "GitHub pagination bound exceeded");
      }
    } else if (process.argv.includes("--binary")) {
      const maximumBytes = Number(
        process.env.JSON_QUALITY_ARTIFACT_MAXIMUM_BYTES ??
          artifactLimits.proofBytes,
      );
      assert.ok(
        Number.isSafeInteger(maximumBytes) &&
          maximumBytes > 0 &&
          maximumBytes <= artifactLimits.collectionBytes,
      );
      process.stdout.write(await read(path, { raw: true, maximumBytes }));
    } else console.log(JSON.stringify(await read(path)));
  } catch (error) {
    console.error(
      JSON.stringify({
        githubEvidenceError: {
          message: error.message,
          code: error.code,
          httpStatus: error.httpStatus,
          retryable: error.retryable,
          retryAt: error.retryAt,
        },
      }),
    );
    process.exitCode = 1;
  }
}
