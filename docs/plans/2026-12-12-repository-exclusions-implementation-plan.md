# Exclude files and directories from JSON Quality repository checks

**HISEW implementation plan · Implementation baseline with owner decisions · 12 December 2026**

## Outcome and current direction

A maintainer can keep generated JSON, intentionally invalid fixtures and third-party data in Git without bringing them into ordinary JSON Quality checks or repairs.
Use the same root setting for tracked and untracked paths.
Preserve the ability to check an excluded file deliberately and the ability to prove exactly what a successful run covered.

The following is a **proposed** `.json-quality.json`.
The inspected package rejects this field today.

```json
{
  "exclude": [
    "vendor/**",
    "**/generated/**",
    "tests/fixtures/invalid/**",
    ".vscode/settings.json",
    "data/legacy-export.json"
  ]
}
```

With this policy, `npm exec -- json-quality check --root .` skips a committed malformed `tests/fixtures/invalid/bad.json`.
A malformed `src/settings.json` still fails.
`npm exec -- json-quality check-files --root . -- tests/fixtures/invalid/bad.json` checks the literal file and reports its errors.
`npm exec -- json-quality format --write --root . -- tests/fixtures/invalid/bad.json` refuses before writing.
No wrapper, extra ignore file, ownership annotation, dependency installation or CI-specific copy of the patterns is needed.

The requested direction includes the top-level list, directory pruning, explicit reads, protected writes, visible omissions and trusted CI policy.
The [owner confirmed both scope decisions](#owner-decisions) on 12 December 2026.
Wildcards require an explicit leading dot to match a hidden name.
A complete check must fail if known file exclusions leave only the root policy to check.
Use the current decisions below ahead of earlier plans or examples.
This document authorizes no implementation, baseline, commit, consumer migration or publication.

### Baseline and accountability

- Implementation starts from `25a09c141b7aaf62d704c3ea38018b973b7e8bae` on `one-oh-three`.
  The shared engine took cohort 8 and component schema 5 after planning.
  DEC-007 therefore uses cohort 9 and events 6, preserving component schema 5, `embedded-v2`, configuration 4 and protocol 5.
  On 12 December the registry still reported `1.0.2` as latest and no `2.0.0` publication.

- Inspected JSON Quality `95273c7ae2f6a671f70cb4e4403e19470acc13d6` on `one-oh-three`.
  It declares the unreleased `2.0.0`, one npm package with no required runtime npm dependencies, two embedded platform components, cohort 7, configuration and source-contract schemas 4, events 5, native protocol 5, component schema 4 and Node-API 9.
  The npm registry reported `1.0.2` as latest.
  Local tag `v1.0.2` peels to `e1a4a4671e6db94ce64bf76c249a1a2851b2e5e7` with cohort 6.
  Check the release coordinate again before implementation.
- The checkout also carries independent Markdown Quality 4.0.1 edits in `package.json`, `package-lock.json` and `docs/markdown-quality.md`.
  Preserve them.
  The sibling Markdown Quality checkout at `5e86c2197af2846e3f2f4375e85f055e3c9eebb9` and installed 4.0.1 are reference consumers.
- Method source is the sibling `software-engineering-workflow` checkout at `2439b4c828a289fe8ca8681534c1e09df28fff21`.
  Apply `skills/hadden-industries-plan-software-change/SKILL.md`, the routing, quality-scenario, traceability and implementation skills and `method/{engineering-principles,software-selection,architecture-and-performance,resource-governance,risk-routes,workflow-progression,verification-obligations}.md`.
  This is methodology-only planning.
  Use the actual installed workflow and current project authority for later engine operations.
- Proposed **R2** for a public configuration and event contract, changes to trusted qualification and pre-write decisions, and potentially large discovery workloads.
  A broad pattern can conceal a required source across many consumers.
  A false green result is hard to detect.
  An unintended write may be irreversible.
  Incorrect matches are plausible on nested paths and Windows aliases.
  Removing the setting quickly restores ordinary selection, but cannot repair a previous verdict or overwritten bytes.
  No new authentication authority or high-assurance use is established.
  Reassess R3 if controlled assurance or critical downstream reliance emerges.
- The product owner accepts scope and exceptions.
  The package maintainer integrates all slices and coordinates the consumer trial.
  Require independent review of the trusted policy, path and write boundaries, plus independent Windows and Ubuntu verification of actual packed consumers.
  Record triggers and dispositions in the route record, including sensitive scopes `trust-boundary`, `input-limits` and `availability` where applicable.
  The project owner determines whether a separate native security assessment is due.
  On Codex the designated provider is Codex Security.
  Record actual scope, coverage, limitations and disposition on the frozen target through the established procedure.
  This plan grants no scan authority.

### Why change the current rule?

**MOT-001.**
A repository owner reports that ordinary folder exclusions are awkward.
The current [configuration contract](../configuration.md#protect-producer-owned-files-or-exact-values) and `resolveJsonSourceContract` in `src/configuration.js` explicitly restore tracked matches and prohibit generic writes.
A read-only check on this revision reproduced that result for both `generated/**` and `fixtures/bad.json`.
The untracked contract had `excludeUntrackedSources: true`, the tracked contract had `false` and disabled rewrites, and a top-level `exclude` failed schema admission.
This is intentional behavior with high confidence.
How often it blocks adoption is unknown.

**MOT-002.**
CI maintainers and consumers depend on honest coverage.
The Git index and filesystem walk are independent inputs.
Changing only the walk leaves tracked files in the native census.
Skipping a finding after parsing still reads the file, consumes resources and can fail before selection.
Keeping the status quo pushes users toward enumerating paths with `check-files`, which cannot prove complete repository, provider or generated-output coverage.
A second ignore file would require its own trust, freshness and provenance lifecycle.

**OUT-001.**
At the first packed consumer trial, the maintainer must be able to add one list and run the existing repository command on the same mixed fixture locally and in trusted CI.
The fixture manifest and file-open observations must show all intended regular candidates checked, zero excluded content reads, zero excluded writes and the same tracked decisions under identical policy.
The product owner compares the first real adoption against the prior candidate and reviews the next changed-policy CI run.
Track omitted identities and remaining findings separately.
Fewer errors alone can mean lost coverage.
Differences in untracked files, policy origin and required adapters must be explained.

## Scope and acceptance contract

| Requirement                     | Observable acceptance criterion                                                                                                                                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| REQ-001 · Predictable policy    | AC-001 · Omission and `[]` preserve selection. One valid list works through the file, resolver, CLI and repository SDK. Invalid configuration stops before repository effects.                                                                                     |
| REQ-002 · Physical selection    | AC-002 · One literal file, a root directory and a directory at any depth omit matching tracked and untracked JSON-family candidates before dialect, content and source-size checks. Eligible siblings and hidden names stay in scope unless matched under DEC-001. |
| REQ-003 · Explicit intent       | AC-003 · Explicit read-only checks still check the named bytes. A mixed write or preview containing an excluded target fails before the first replacement. Raw operations retain their independent scope.                                                          |
| REQ-004 · Complete evidence     | AC-004 · A streamed decision explains each actually observed omission once. Counts reconcile with independent fixtures, distinguish pruned directories and never add omitted paths to checked membership.                                                          |
| REQ-005 · Trust and obligations | AC-005 · Only the trusted policy governs immutable qualification. No omission satisfies a required output, provider, protected expectation or linkage. Missing obligations and known exclusions leaving only the root policy prevent successful completion.        |
| REQ-006 · Bounded operation     | AC-006 · Discovery, reconciliation, reporting, cancellation, freshness and writes respect the existing resource policy and complete or fail truthfully.                                                                                                            |
| REQ-007 · Coherent delivery     | AC-007 · One package, matching schemas, generated declarations, both native trees and both CLI entry points work in real clean and offline installs. No required runtime npm dependency or compatibility shim is added.                                            |

### DEC-001 · Keep selection separate from source rules

Add one optional root `exclude` array of unique, nonempty strings to sparse and effective policy admission.
Resolve absence to an immutable empty list.
Preserve the difference between absent policy, `{}` and explicit values in byte provenance.
Present the list to typed callers through the existing configuration and resolved policy types.
Retain existing control snapshot, configuration byte, schema, deadline and ownership checks.

- Patterns are root-relative, slash-separated and case-sensitive on both platforms.
  Accept literal paths and directory names, a whole-segment `*` or `**`, and one `*` between optional literal parts of the final name, such as `*.json` or `trace-*.jsonl`.
  Document `vendor` and `vendor/**` for the root subtree, `**/vendor/**` at any depth and `*.json` for matching names at the root.
  The same name rule applies to files and directories.
  For example, `*.json` also prunes a root directory named `data.json`, including `data.json/child.json`.
  A single star stays within a segment.
  A whole-segment globstar spans zero or more segments, including zero at the root in `**/vendor/**`.
  Match each directory as a canonical path and as a directory subject ending in `/` where the matcher needs it.
  `vendor/**` must prune the directory even if it is empty.
  A user pattern with a trailing slash is invalid, with guidance to use `vendor/**`.
- Reject absolute, drive-qualified, UNC, backslash, colon, NUL/control, ill-formed Unicode, blank, empty-segment and `.` or `..` segment patterns.
  Reject leading negation, `?`, extglobs, braces, character classes, multiple stars within a literal name and globstars embedded in names in this initial profile.
  Give the failing field and index.
  Never trim a valid filename, normalize its Unicode, reinterpret a pattern as a filesystem path or silently widen it.
  Enforce the profile only for the new field.
  Preserve existing exception and provider glob behavior.
- Match the exact path and all directory ancestors.
  Use the earliest matching pattern in declaration order for attribution.
  For that pattern use the direct subject first and then the nearest matching ancestor.
  A matched ancestor is reported in directory form with a trailing slash.
  This differs from the outermost-first ancestor order in the sibling.
  A match excludes the path from automatic selection subject to the policy and obligation rules below.
  Reordering two overlapping patterns can change the explanation only.
  No negation, re-inclusion or last-wins override.
- **Hidden names (Q1).**
  A path segment beginning with `.` can match only a pattern segment beginning with a literal `.`.
  Neither `*` nor `**` may consume a leading dot implicitly.
  Apply this rule to every segment, including the final filename.
  `**/generated/**` leaves `.tools/generated/a.json` in scope.
  Use `.tools/generated/**` to omit that subtree.
  Once a directory matches, the exclusion covers every descendant, including hidden entries.
  Apply the ancestor rule to Git records too, so pruning `vendor/` and matching the tracked path `vendor/.hidden/a.json` agree.
- The root `.json-quality.json` always undergoes policy admission when present and stays an ordinary checked candidate where the existing inventory includes it.
  Reject an exact attempt to exclude the root policy.
  A broad glob cannot conceal it.
  Candidate policy in immutable qualification remains checked data, never the trusted configuration.
  No new automatic exclusions for names such as `generated`, `dist` or `vendor`.
- Keep `exceptions[].excludeUntrackedSources` with its existing ownership, conflict and tracked rescue semantics.
  The retired nested `exceptions[].exclude` remains invalid.
  Never translate old rules into broader exclusions.
  `allowSourceRewrites: false`, `preserveSourcePresentation`, normalization controls and producer contracts keep their current meanings.
  Do not import Git ignore rules into checking, add a CLI-only filter, add inline comments or introduce a second policy file.
  Existing Git ignore protection for writes still applies independently.
- Root and nested `package-lock.json` and `npm-shrinkwrap.json` stay selected by default.
  A matching new exclusion can omit them from ordinary checks just like other physical files.
  Preserve the producer presentation, `/packages/` empty-key handling and generic write prohibition for included or explicitly checked locks.
  Change the unconditional coverage wording in the configuration guide.
  Repository exclusions cannot disable independent installation verification in `src/installation.js` or discharge a trusted required-output declaration.

### DEC-002 · Operation matrix

| Entry point                                                            | Decision for an otherwise valid path matching the new list                                                                                                                                                    |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check`, SDK repository check and physical discovery for repairs       | Omit from the checked set and report the decision. Include the same rule in the later discovery checks.                                                                                                       |
| `check-files -- A.json` and `checkJsonFiles`                           | Read all explicitly selected files under their literal contracts. Do not silently drop one member of a batch. Preserve selected-only completion, path validation, protection and unsupported-dialect refusal. |
| `check-files --stdin --stdin-filepath A.json`                          | Check the supplied bytes with repository policy. Never open the virtual filename.                                                                                                                             |
| `check-source`, raw stdin transforms, raw SDK readers and text writers | No repository selection. A filename by itself grants no policy authority.                                                                                                                                     |
| Automatic `format --dry-run` and `format --write`                      | Select only included, eligible physical files. Never create an excluded temporary replacement or report an excluded file as unchanged.                                                                        |
| Explicit format or normalize, preview or write, including SDK rewrite  | Refuse the whole selection before effects, identify the path and pattern and preserve all originals. Normalization still requires an explicit selection.                                                      |
| Policy-aware format or normalize on stdin                              | Refuse the excluded virtual target, with no transformed stdout. Preserve the normal raw behavior without a policy root.                                                                                       |
| `json-quality-qualify-git` and `qualifyGitJsonSources`                 | Evaluate candidate Git paths against the trusted commit's policy only. Preserve immutable Git scope and independent trusted-root verification.                                                                |

Check explicit write intent against the frozen policy before looking up an omitted path in the census.
Apply the same protection to actual filesystem spelling and ancestors during Windows write admission.
A requested excluded write is an operational refusal, exit 2, with a specific explanation.
An included quality violation retains exit 1.
Success requires exit 0 and the applicable final terminal.
Keep existing restrictions for linked, nonregular, Git-ignored, npm-owned, native, logical and JSON Lines targets.
No override switch is in scope.

## Design and reuse decisions

### DEC-003 · Adapt the Markdown Quality selector at the point of discovery

The owner explicitly permits liberal reuse and adaptation of first-party Markdown Quality code without attribution.
Use that permission for the selection logic, test data and validation patterns.
Keep the two packages independently deployable.
The file references below identify engineering decisions to inspect.
No additional first-party credit notice is requested.
Preserve existing repository headers and third-party notices.
The permission does not cover third-party implementation code.

| Inspected Markdown Quality owner at the revision above                                                                       | Reuse in JSON Quality                                                                                                                   | Change required                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/configuration.js`, `src/documents.js` · `canonicalRelativePath` and `createPathDecision`                                | Adapt the frozen configuration, one decision function, ancestor matching and pattern attribution.                                       | Keep JSON's stricter path admission in `src/paths.js`. Replace the matcher dependency and enforce explicit dots instead of inheriting `dot: true`. Ordinary exclusions yield to explicit reads, never to writes. |
| `src/documents.js` · `selectDocuments`, `src/qualification-runner.js`                                                        | Adapt tracked inventory reconciliation and the use of trusted configuration to decide candidate scope.                                  | The Markdown walker enters excluded directories for name accounting. Prune them here and stream Git metadata independently. Avoid copying complete path arrays or checkout staging into this tool.               |
| `src/result-validation.js`, `src/cli-output.js`                                                                              | Adapt the disjoint selected and omitted invariant, reason, matched ancestor and operator summary.                                       | Use the closed event stream and bounded native census. Do not retain every decision for a final sort.                                                                                                            |
| `test/central-selection.test.js`, `test/zero-config.test.js`, `test/result-validation.test.js`, `test/qualification.test.js` | Port relevant cases for nested exclusions, duplicate decisions, dot directories, ignore-file independence and candidate policy changes. | Write independent JSON expectations first. Reverse the explicit-read assumption and assert no descendant enumeration after pruning.                                                                              |

The JSON Quality policy module owns the new decision, with a possible private `src/repository-selection.js` imported by the configuration owner.
Make one matcher per immutable effective policy and operation.
Use stable canonical identities and return an immutable decision with a reason, winning pattern index and matched path when applicable.
Reuse that decision for both discovery passes, guarded access, logical dependency checks, immutable qualification and explaining a refusal.
Keep path selection distinct from the per-source validation contract.
Never send new repository fields through the native source-contract encoder.
There is no public need for another resolver, separate npm module, cross-checkout import or new package export.
Keep equality of accepted results across callers as the drift check.
Matchers, scope identifiers and retained references expire with the policy and operation.

### DEC-004 · Matcher selection and limits of reuse

Research refreshed 12 December 2026 for root-relative file and ancestor membership, portable case handling, explicit-file precedence, ignored tree traversal and distribution cost.

- [Prettier](https://prettier.io/docs/ignore) and [ESLint](https://eslint.org/docs/latest/use/configure/ignore) both support whole-tree omissions.
  ESLint explains explicitly requested omissions.
  [Ruff](https://docs.astral.sh/ruff/configuration/#python-file-discovery) normally checks explicitly named paths.
  That matches JSON Quality's existing selected-file promise.
  [Biome](https://biomejs.dev/reference/configuration/#filesincludes) distinguishes processing scope from dependency indexing.
  [Git](https://git-scm.com/docs/gitignore) leaves tracked paths unaffected.
  Its local ignore sources cannot supply the requested repository policy.
- Existing JSON exception, required-output, logical-container and presentation selectors call `path.posix.matchesGlob`.
  [Node documents the public API](https://nodejs.org/api/path.html#pathmatchesglobpath-pattern) as available at the [22.13.0 floor](https://nodejs.org/download/release/v22.13.0/docs/api/path.html) and stable from 22.20.0 and 24.8.0.
  It accepts two strings.
  It offers no public options for case or dot matching.
- The [Node release index](https://nodejs.org/dist/index.json) showed 22.24.0, 24.24.0 and [26.15.0 LTS](https://nodejs.org/en/blog/release/v26.15.0) as current on the supported lines.
  Use 26.15.0 as the current LTS comparison in addition to the repository pins.
  The [26.15.0 checksums](https://nodejs.org/dist/v26.15.0/SHASUMS256.txt) identify the Windows x64 zip by SHA-256 `879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53` and Linux x64 tar.xz by `8cca2e7a67e8e7d21ba7929638b18c5ad1c77a3229c1105b687dd1522b7c3fc6`.
  Refresh release and support status at implementation.
  Do not silently change the pinned producer.
- **Observed counterexample.**
  On Windows with Node 26.15.0, `posix.matchesGlob("a.JSON", "*.json")` returned true and `posix.matchesGlob("ABC.json", "abc.json")` returned false.
  `dist/**` matched `dist/` but missed `dist/.a.json` as a direct path.
  [Node's public POSIX wrapper](https://github.com/nodejs/node/blob/v26.15.0/lib/path.js) selects path syntax.
  [Its matcher defaults](https://github.com/nodejs/node/blob/v26.15.0/lib/internal/fs/glob.js) still depend on the host for case handling.
  `src/json-paths.js` discovers suffixes case-insensitively and admits supported spellings separately.
  The new `*.json` must leave `a.JSON` visible to dialect refusal.
  Test an exact `a.JSON` exclusion separately.
  The Windows result is a probe of the existing API.
  Linux and the proposed selector still need verification.
- Prefer the public Node matcher for structural patterns verified to have the intended semantics.
  Apply exact string equality to literals.
  For the one mixed final segment, compare its literal prefix and suffix with case-sensitive string operations, requiring sufficient length so they cannot overlap.
  Match its directory portion independently.
  Handle zero directory segments and enforce the explicit-dot rule before testing the final name.
  In particular, `*.json` cannot match `.settings.json` even though the suffix matches.
  For example, the name in `ab*bc` must contain at least four characters, so `abc` cannot match.
  A match on `**/file.json` must include `file.json` at the root.
  Keep original identities for reporting and file operations.
  Never lowercase inputs, access Node internals or implement arbitrary regular expression translation.
  If a supported runtime disagrees, select a single deterministic segment matcher for this grammar on every supported runtime, with bounded work and no recursive backtracking.
  Prove the selected implementation against the same vectors before enabling it.
  A need for a broader dialect reopens this decision.
- Markdown Quality's lock resolves `picomatch` to [@ryotsu/picomatch 4.0.7](https://registry.npmjs.org/@ryotsu%2Fpicomatch/4.0.7), using `dot: true`.
  The registry's `latest` label resolved to a prerelease, `4.0.7-a`.
  The maintained [Picomatch API](https://github.com/micromatch/picomatch#options) offers configurable matching and a broader language.
  Adding the fork or upstream 4.0.7 would reintroduce a required npm dependency.
  A transitive development install cannot be assumed in an offline minimal consumer.
  Avoid vendoring either implementation.
  The sibling's installed MIT licence requires preserving its copyright and permission notice in redistributed copies.
- Rights and status under REU-01, VER-01 and LIC-01.
  The existing [Node licence](https://github.com/nodejs/node/blob/v26.15.0/LICENSE) and supported runtime remain in place.
  The package uses the host API and ships no new Node or matcher code from third parties.
  Retain existing native distribution obligations.
  First-party adaptation is owner-authorized.
  The package maintainer verifies the actual diff and notices before accepting reuse.
  Selection research supports this composition.
  The two product decisions are settled.
  Formal acceptance of the implementation baseline and cross-platform integration remain pending.
  A new external dependency or copied third-party source needs its own selection and rights review before adoption.

### DEC-005 · Preserve evidence while pruning the tree

1. Admit policy through `src/policy-bootstrap.js` and `src/configuration.js` before using it.
   Apply validation to the owned snapshot.
   Include all decision code and generated validator inputs in the resolver fingerprint.
   Keep the policy identity and operation scope in `src/policy-provenance.js`.
   Refresh invalidates any cached decision including an absence observation.
2. In `src/repository-discovery.js`, keep the full index observation from `git ls-files --stage -z`, including excluded records.
   Decode records and validate canonical paths, stage and permitted Git modes before crediting an omission.
   Separate path safety from the current combined dialect check.
   Decide selection for JSON-family candidates before dialect admission, source quotas, opening bytes or inserting checked membership.
   The existing family is `.json`, `.jsonld`, `.sarif`, `.jsonl`, `.ndjson` and the recognized but unsupported `.jsonc` and `.json5` dialects.
   This change does not add dialects or expand the suffix inventory.
   A regular excluded `bad.jsonc` is omitted.
   Its included twin still fails as unsupported.
   An unmerged entry or tracked symlink is never treated as an ordinary omitted file.
3. In the owned tree walk, preserve existing external and operational boundaries and path checks.
   For a real excluded directory record the prune at its parent and never open the subtree.
   Git metadata may still identify individual tracked descendants.
   Their omission requires no filesystem body access.
   Check immediate entry kinds without following links.
   Preserve existing nonregular refusals at observed boundaries.
   Do not report unobserved, missing or hidden descendants as individually inspected.
4. In `src/qualification.js`, use the same path decision after `assertGitJsonBlob` and before `jsonSourceFormat`, size admission, `census-add` and `gitBlob`.
   Keep the trusted policy, candidate commit, tree authority and object identity checks in `src/git-objects.js`.
   Reading Git records or blob size metadata is allowed.
   No content stream for an omitted blob is opened by the checker.
   Preserve the refusal of trusted policies requiring unavailable native or logical adapters.
5. Apply identical membership rules during repository freshness checks and `recheckRepositoryWriteDiscovery`.
   An excluded file staying excluded cannot count as a newly included peer.
   Never hide a newly included file, a changed index, changed policy, lost containment or changed included bytes.
   Conservative directory-observation failures can require retry.
   Do not promise immunity to concurrent filesystem changes.
   Reject ambiguous Windows index and physical aliases before reading or writing when they imply contradictory decisions.
   Preserve the collision checks in `native/core/source_census.hpp` for selected members.
   Check both spellings before capture when a tracked alias could bypass a pruned physical ancestor.
   Do not equate distinct Linux names by lowercasing them.

**Obligation precedence.**
Admission and required evidence outrank convenience.
`requiredOutputs` still demands an included physical witness for each pattern.
An excluded match contributes none.
One other included match can satisfy the existing existential rule.
Never let exclusions remove a declared native or logical document, its required authority file, a required container, a linked pin or an explicit protected byte/diagnostic expectation.
Report the conflicting identity and selector and refuse completion.
Keep `preserveSourcePresentation` coverage and provider minima intact.
A broad `containerPaths` selector defines eligible access.
Detect actual dependencies through declarations, required captures and provider requests.
Never infer that every potential wildcard match is required.
Reject an excluded dependency before opening it through the package.
External provider callbacks retain their trusted code and I/O responsibilities.
No promise extends to arbitrary reads by separately supplied code.

Trace this through `src/repository-execution.js`, `src/repository-check.js`, `src/native-provider.js`, `src/logical-inventory.js`, `src/logical-provider.js` and `src/source-presentation.js`.
Check native authority paths before `observeRepositorySource` or `captureRepositorySource`, and inventory entries before `census-add`.
At the logical boundary enforce the same rule on requests for `capturedSource`, even when no container was retained.
Report an actionable conflict using the required identity and matching pattern.
A generic empty provider response cannot replace positive evidence.
An excluded directory must not erase a known obligation just because its children were never discovered.
Validate concrete required paths against policy independently of discovery.
For matches under opaque subtrees, require affirmative evidence from the existing owner or refuse unresolved obligations.
Never walk the excluded tree just to prove absence.

**Policy-only completion (Q2).**
Apply one shared completion check in `src/repository-check.js` and `src/qualification.js`.
After all applicable providers have delivered and the existing census and freshness checks pass, but before yielding `execution-terminal` or allowing a rewrite, refuse completion when both conditions hold.

1. At least one known JSON-family file was omitted by the new `exclude` list.
2. The sole checked member is the physical root `.json-quality.json`.

Identify that member by kind and canonical path.
A count of one alone cannot distinguish the policy from an ordinary file or a required provider document.
Use the existing operational failure channel, CLI exit 2 and a message such as “Exclusions left only .json-quality.json to check. Narrow the exclude patterns.”
Do not emit a successful terminal or begin any replacement.
Keep the refusal visible under `--quiet` and validate its NDJSON form.
An excluded directory alone contributes no known files.
Never descend into it to decide this condition.
Preserve existing behavior when no files were omitted.
The native census still refuses zero total members independently.
A verified non-policy member, including a provider document, prevents this particular refusal.
All other quality and completeness checks still apply.
This rule is confined to complete operations.
Explicit checks and raw inputs retain their own terminal contracts.

### DEC-006 · Account for scope in events and actual work

Proposed public events for a repository containing one excluded tracked fixture and a pruned directory, showing only decision fields for brevity.

```json
{"type":"source-excluded","path":"tests/fixtures/invalid/bad.json","pattern":"tests/fixtures/invalid/**","matchedPath":"tests/fixtures/invalid/bad.json","tracked":true}
{"type":"directory-excluded","path":"tests/fixtures/invalid","pattern":"tests/fixtures/invalid/**","matchedPath":"tests/fixtures/invalid/"}
```

Use the ordinary request ID, schema version and scope conventions.
A tracked record and a prune are different observations.
Emit one source decision per known excluded physical JSON-family identity and one prune per skipped directory actually encountered.
An untracked file matched directly in a visited directory gets `tracked: false`.
For a tracked omission, the path names an index or Git tree entry.
It makes no claim that a file exists on disk.
Use decisions only from the initial discovery pass.
Freshness and write rechecks must not emit a second decision.
Do not enumerate untracked children of pruned directories or speculate about their number.
Immutable Git reports only known tracked files and no filesystem prunes.
Operational boundaries and existing untracked-only skips do not inflate the new policy's totals.
Excluded decisions carry no source handle, preview, digest, contents or quality verdict.

Add decimal-string `excludedSourceCount` and `prunedDirectoryCount` to the closed repository and immutable execution terminal.
Keep `inventoryMemberCount` equal to actual checked census members, including applicable providers.
A human report could say “142 sources checked, 38 known files excluded, 3 directories pruned.”
Explain the configured scope, preserve the existing quiet and failure behavior, escape untrusted names, apply existing display limits and keep machine identities exact.
Do not make normal users read an event per path in human mode.
Never log excluded contents or absolute host paths in omission details.

- Stream decisions through `src/repository-check.js` and `src/qualification.js` with backpressure.
  Preserve `src/value-session.js` correlation and `src/session-surface.js` validation.
  No fake source event, extra handle or second terminal.
  Maintain bounded delivery in `src/cli.js`, `src/cli-messages.js`, `src/qualification-cli.js` and `src/cli-failure.js`.
  In a repair the execution terminal still precedes the final preview or write result.
  Never infer a successful write from the check terminal alone.
- Git and tree may both observe one path.
  Emit the Git record once.
  Skip its duplicate during tree processing.
  A directory match that guarantees pruning needs no descendant set.
  For tracked file-only matches that could be seen again, retain exact canonical keys only for the lifetime of discovery.
  Use the existing `resize-control-state` reservation owner, including the policy charge, before growing this state.
  Account conservatively for keys, containers and transient copies, release on all exits, and never rely on an unchecked hash collision.
  No uncharged repository-sized JavaScript set, second Git process per file, accumulated event array or fake checked census row.
  If the representative workload cannot fit with this approach, investigate a separate indexed omission relation in the existing adaptive store before proceeding.
  Reassess protocol, store quotas and both bindings if new native commands are required.
  No independent database or silent weakening of accounting.
- Preserve `maxPolicyBytes`, Git record and time accounting, `maxManagedMemoryBytes`, spill budgets, path controls, cancellation, `maxCheckTimeMs`, `maxToolOutputBytes` and explicit null selections.
  Excluded file bytes and sources consume no checked-source quota.
  Listing, matching, metadata, observations and emitted bytes remain work.
  With G Git records, T visited entries, P patterns, depth D and K reported decisions, naive ancestor matching invokes the matcher up to (G + T) × P × (D + 1) times before repeated write checks.
  Include path lengths, matcher setup, prefix copies, repeated queries and emitted byte lengths when assessing cost.
  Reuse immutable policy preparation, avoid rebuilding ancestor strings per rule, and bypass new work for an empty list.
  Measure setup, visits, matches, opens, child count, peak state, spill, bytes and cancellation separately.
  Enforce existing deadlines during long loops.
  Fail visibly on exhausted capacity or output interruption, with no manufactured completion.

### DEC-007 · Deliver a coherent public contract

Target the current unpublished 2.0.0 line.
If already published or frozen, re-evaluate the release vehicle under the project's version policy before changing contracts.
Preserve existing unmarked and explicitly versioned v4 policies and the v4 raw source contract.
The proposed optional array is an additive input extension.
Older strict readers reject it.
Keep `exclude` optional in serialized policy, project the effective default consistently and test schema identity and frozen defaults under both absence and explicit `[]`.
Register the exact exported schemas from one package per validator.
Do not mix same-ID resources from independent releases in one registry.
If the release owner requires immutable input schema IDs, settle version and marker migration before editing that schema.

The closed v5 event reader cannot consume new discriminants or terminal fields.
Advance to **event schema 6 and contract cohort 9**.
Change the event identifier, branches, field types, generated validation, TypeScript discriminated union, runtime invariants, probes, failure paths and current documentation together.
Require the new counts on the execution terminal, including zero on the default route.
Reject missing counts, negatives, wrong scope and invented source references.
Keep standalone source and selected terminals distinct.
Preserve the existing meaning of `completeRepositoryCheck` as completion of the configured repository operation.
Show that scope and omissions explicitly.
A reader that needs all tracked files must be able to require zero tracked omissions.
Individual schema validation cannot establish stream completeness.
Have the final emitter and independent consumer reconcile the unique source and directory records with the corresponding terminal counters.
On cancellation, a broken output pipe, an event over budget or consumer abandonment, release the native session and any providers and do not claim a successful final result.

Keep protocol 5, component schema 5 and Node-API 9 if the public commands and wire shapes stay unchanged.
The native code projects control data from schemas.
Changing `schemas/configuration.schema.json` or `schemas/contract-cohort.json` changes the producer input digest.
Rebuild both platform components even without a C++ algorithm change.
Verify all control schemas, manifests, build evidence, notices, Linux executable mode and symbol file identities against the exact staged bytes.
Never transplant hashes onto old binaries or change historical release fixtures to make a stale reader appear compatible.

The policy inventory generator follows the resolver's import graph.
Check `src/policy-inputs.js` entry points and resources, `src/policy-provenance.js` preimage and `assets/json-quality-policy-inputs.json`.
A change to selection semantics, a pattern, policy bytes, default resource or cohort must invalidate the affected evidence.
Ensure the decision owner is reachable from `src/configuration.js` or explicitly listed in the inventoried entry points.
Prove a one-file change in that owner changes `policyResolverInputsSha256`.
Unrelated development metadata must stay irrelevant.
The native core still owns source parsing, quality, capture, census completion and rewrite binding.
JS selection owns what enters membership.
No second parser, package split, shim or HISEW consumer rewrite is authorized.

## Quality scenarios and independent oracles

All rows are hard acceptance conditions unless marked optimization.
The package maintainer accepts implementation evidence, the product owner accepts changed coverage, and the trusted CI and release owners accept their respective deployed results.
Use a small, manually enumerated repository as the oracle.
Include a tracked good file, tracked invalid file, untracked invalid peer, unsupported dialect, a dot path, a nested directory, an adjacent prefix, policy, npm lock and a required provider input.
Record expected identities, contents, decisions, counts, exit status and original bytes before running either implementation.
Compare ordered events only where ordering is part of the contract.
Compare independently enumerated sets elsewhere.

**Small reconciliation fixture.**
Track a valid root policy with `exclude: ["vendor/**", "out.json", "scratch.json"]`, a valid `src/good.json`, malformed `vendor/bad.json` and malformed `out.json`.
Leave malformed `scratch.json` and `vendor/local.json` untracked.
Use no other sources or providers.
The working-tree check must finish with two checked members including policy, three known file omissions and one prune.
The two tracked omissions each appear exactly once.
`scratch.json` is the only untracked file omission.
No event names `vendor/local.json`.
Immutable qualification with the same trusted policy and tracked inputs must report two checked members, two known omissions and zero directory prunes.
Move the tracked fixture to `vendor-old/bad.json` and the malformed content must now fail.
An explicit check of `vendor/bad.json` in the original fixture must also fail.
This example exercises both file-only deduplication and a tracked descendant preserved by Git metadata.

**Paired checks for the owner decisions.**

- QA-001 · With a valid included sibling, `**/generated/**` and a malformed tracked `.tools/generated/a.json`, expect the ordinary invalid-input result.
  Replace the pattern with `.tools/generated/**` and expect one known exclusion and no body read for that file in either inventory.
  Repeat with a hidden descendant of a matched directory and with `*.json` versus `.*.json` for `.settings.json`.
- QA-002 · Remove `src/good.json` from the original reconciliation fixture, leaving the policy as the sole checked member.
  Both local and immutable checks must refuse with exit 2.
  A repository repair must leave every byte untouched.
  Restore the good file and require the original success and counts.
  Separately prove that an unused pattern, an empty pruned directory or only unseen untracked descendants cannot trigger that refusal.
  Exercise a local provider alongside the omitted files and verify that a delivered provider document counts as a non-policy member.
  Also cover a genuinely empty inventory and an inventory containing only a valid native document.

| Scenario, priority and risk         | Source, stimulus and environment                                                                                      | Required response and evidence                                                                                                                                                                                                      | Owner and deployed signal                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| QA-001 · P0 · false green           | Maintainer excludes `dist/**`, `fixtures/bad.json` and `**/generated/**` in a mixed Git working tree                  | Invalid files inside produce zero findings or body opens. Invalid `dist-old/a.json` still fails. Removing each pattern restores its original failure. Compare the hand inventory, open observations and counts.                     | Product owner reviews scope summaries on first adoption.                     |
| QA-002 · P0 · hidden trusted input  | Candidate edits its own policy to hide `src/bad.json` beside an included `src/good.json` in a trusted check           | Candidate fails. Moving that rule into the trusted commit changes only intended membership. Malformed trusted policy and missing required sources never produce success. Check origin, commit IDs, terminal and exit.               | CI owner reviews trusted policy identity and tracked omissions.              |
| QA-003 · P0 · unauthorized mutation | Editor explicitly requests an excluded file with an included sibling, or changes policy during preflight              | Zero replacements on exclusion or preflight failure. Later interruption reports confirmed writes and any uncertain path. Compare actual file hashes, permissions and events on both operating systems.                              | Package maintainer investigates every unexpected write or incomplete report. |
| QA-004 · P0 · incomplete providers  | Adapter requires an excluded output, authority, linked record or container                                            | No false completion, no satisfying pin from an omission, clear conflict at the owning boundary and supplier cleanup. Include a passing unrelated omission and a second eligible required-output witness.                            | Adapter owner reviews unresolved dependency reports.                         |
| QA-005 · P0 · resource exhaustion   | A large ignored subtree, many tracked omissions, tiny output budget, cancellation or failed receiver                  | Zero descendant enumeration after prune, zero excluded source allocations, no per-file child launches and no success after truncated delivery. Verify producer counters, scratch cleanup and terminal uniqueness with slow readers. | Maintainer monitors quotas, scope counts and cancellation outcomes.          |
| QA-006 · P0 · incompatible consumer | A fresh or offline consumer receives mismatched schemas, stale components, unknown event fields or malformed patterns | Reject inconsistent inputs before effects. The coherent package passes the same expected decisions through SDK, human CLI and NDJSON. Explicit selected reads remain independently checkable.                                       | Release owner verifies archive and consumer identity.                        |
| QA-007 · P1 · optimization          | Integrator compares cold and warm runs with no exclusions and with growing excluded inputs                            | No additional discovery subprocess for an empty list. Increasing only unseen untracked descendants adds zero opens or visits. Compare time and memory separately from correctness and retain the distribution of measurements.      | Maintainer checks paired results before rollout.                             |

Use real Git records, directory entries, native bindings, exported schemas, actual npm installs and a separate literal expectation table.
Adapt Markdown Quality tests as stimuli.
Neither the new selector, an old output snapshot nor another call to the same glob engine supplies the acceptance oracle.
Observe reads and traversal through existing owner seams or external filesystem instrumentation.
Inject failures at actual external boundaries such as a trusted provider, Git process, filesystem, output sink or cancellation signal.
Never mock the membership decision or the terminal that proves it.
For high-risk tests, demonstrate sensitivity by replaying the old defect or a controlled test variant that drops the Git filter, accepts candidate policy or skips the write check.
Dispose of the variant without changing baseline evidence.

## Implementation sequence

Each slice ends in an observable result and its own focused proof.
Paths below are inspected owners or predicted edits.
A file labelled **proposed** does not yet exist.
The named test paths are current candidate check identities.
Confirm the engine's exact selection and include generated outputs in the accepted paths before editing.
Do not enable a partial exclusion implementation in a published package.

### SLICE-001 · Prove the selector against real candidate identities

**Trace** — REQ-001, REQ-002, REQ-006 → AC-001, AC-002, AC-006 → QA-001, QA-005, QA-007 → DEC-001, DEC-003, DEC-004.

- No prerequisites beyond the accepted decision subset and scope.
  Start with a small discovery comparison, independent of packaging.
  Run the same table over actual Git and tree identities on Windows and Ubuntu, with the minimum Node, both compatibility pins, reference and current LTS.
  Include `dir`, `dir/**`, `**/dir/**`, `*.json`, `a*.json`, `a.JSON`, `generated-old`, embedded spaces, Unicode, dot directories, separator errors, duplicate patterns, overlapping patterns, a matching ancestor and a filename literally containing glob punctuation.
- Reuse the Markdown path decision and fixture shapes in DEC-003.
  Exercise the proposed private selector through a discovery fixture without installing new dependencies.
  For a matched tracked regular `broken.jsonc`, prove that no content callback runs.
  Removing the pattern must reach the original unsupported-dialect refusal.
  Keep explicit selections literal even when their names contain wildcard characters.
- Predicted owners are `src/paths.js`, `src/configuration.js`, the proposed `src/repository-selection.js` and `tests/native/repository-discovery.test.mjs`.
  Focus `tests/execution.test.js`, `tests/policy-resolution.test.js`, `tests/native/repository-discovery.test.mjs` and `tests/native/source-containment.test.mjs`.
- Exit with an agreed decision table and verified matcher choice.
  If the public matcher varies, apply DEC-004 and repeat.
  If the remaining language cannot be made portable and bounded, pause exposure and reselect the matcher.
  Keep this increment private.
  Discard experimental comparisons after retaining the table and discrepant cases.

### SLICE-002 · Show one exclusion in a real local check

**After SLICE-001. Trace** — REQ-001, REQ-002, REQ-004, REQ-005, REQ-007 → AC-001, AC-002, AC-004, AC-005, AC-007 → QA-001, QA-002, QA-006 → DEC-001, DEC-005, DEC-006, DEC-007.

- Prove a failing local check becomes a scoped success when the only bad physical file matches the new policy and one other non-policy source is valid.
  Show the same result through the configuration resolver, repository session, CLI and validated NDJSON.
  Move the bad file outside the pattern and make the result fail again.
  Run both local decision pairs from QA-001 and QA-002, including refusal before any write when only the policy remains.
  Keep unimplemented dependent operations unavailable to the candidate until they enforce the same policy.
- Forecast `schemas/configuration.schema.json`, `schemas/effective-policy.schema.json`, `schemas/event.schema.json`, `schemas/contract-cohort.json`, `assets/default-json-quality-policy.json`, `src/configuration.js`, `src/repository-discovery.js`, `src/repository-execution.js`, `src/repository-check.js`, `src/session-surface.js`, `src/value-session.js`, `src/events.js`, `src/cli.js`, `src/cli-messages.js` and `src/api-types.js`.
  Project validators, policy inputs, types, package cohort, both matching component trees and documentation together as described below.
- Focus `tests/validators.test.js`, `tests/policy-provenance.test.js`, `tests/schema-isolation.test.js`, `tests/native/repository-discovery.test.mjs`, `tests/native/repository-check.test.mjs`, `tests/native/repository-execution.test.mjs`, `tests/native/cli-events.test.mjs` and `tests/cli-messages.test.js`.
  Prove the correct count for a tracked path also visible on disk, an excluded directory containing tracked and untracked files, and a file with two matching rules.
  Refuse malformed policy, unknown fields, missing terminal and fabricated membership.
- Recover by restoring the entire consistent pre-change schema, implementation and component set.
  No hand-edited generated output.

### SLICE-003 · Protect explicit reads and repairs

**After SLICE-002. Trace** — REQ-002, REQ-003, REQ-006 → AC-002, AC-003, AC-006 → QA-001, QA-003, QA-005 → DEC-001, DEC-002, DEC-005.

- Run selected reads against excluded invalid bytes without Git and verify the actual failure, including virtual stdin.
  Check the same raw text without loading repository policy.
  Rehearse a bulk format beside an excluded invalid file and verify only an eligible included file changes.
  Refuse mixed explicit writes and previews, including normalize, policy-aware stdin and SDK calls, with no changed bytes or successful terminal.
- Trace `src/selected-check.js`, `src/stdin-operation.js`, `src/repository-rewrite.js`, `src/repository-discovery.js`, `src/guarded-replacement.js`, `src/git-ignore.js`, `src/cli-failure.js` and `src/commands.js`.
  Recheck decisions during full discovery, fresh preflight and the last access check before each replacement.
  Keep policy-last ordering, the unchanged Git ignore protection and native write acknowledgement.
- Focus `tests/selected-check.test.js`, `tests/cli-stdin.test.js`, `tests/cli-flexibility.test.js`, `tests/native/repository-rewrite.test.mjs`, `tests/native/guarded-replacement.test.mjs`, `tests/native/git-ignore.test.mjs` and `tests/native/policy-absence-races.test.mjs`.
  Test included and excluded npm locks at both root and nested paths, excluded ancestor aliases, linked paths, an included file arriving mid-run, policy replacement, cancellation and a failed second rename.
  Check the failed batch's actual preimages and written count.
- Stop the write path if any case can write an excluded file.
  Reconcile already completed writes from their preimages and receipts before retrying.

### SLICE-004 · Preserve trusted CI and provider obligations

**After SLICE-002. Trace** — REQ-002, REQ-004, REQ-005 → AC-002, AC-004, AC-005 → QA-002, QA-004, QA-006 → DEC-002, DEC-005, DEC-006.

- Deliver the trusted versus candidate example from QA-002 through the installed qualification binary and SDK.
  A candidate-only `exclude` never takes effect.
  A malformed candidate policy is still checked as candidate JSON, without treating its settings as instructions.
  Verify behavior when trusted policy is absent, invalid or requires another adapter.
  Repeat the hidden-path and policy-only cases using immutable Git inputs.
  Inspect both the SDK stream and the qualification CLI exit status.
- Reconcile native authority files before reads by the package, provider inventory and deliveries, minimum counts, source-presentation pins, logical pointer and record identity, and `requiredOutputs`.
  Demonstrate one excluded optional file alongside an intact provider, then fail each genuinely required case in isolation.
- Predicted owners are `src/qualification.js`, `src/qualification-cli.js`, `src/git-objects.js` and the provider and reconciliation owners in DEC-005.
  Focus `tests/native/git-qualification.test.mjs`, `tests/git-authority.test.js`, `tests/native/native-provider.test.mjs`, `tests/native/logical-provider.test.mjs`, `tests/native/linked-sources.test.mjs`, `tests/native-documents.test.js`, `tests/expectations.test.js` and `tests/source-presentation.test.js`.
- Any false success stops the affected route.
  Restore trusted policy and the preceding consumer together and rerun affected commits under a known good checker.
  Keep prior results as historical evidence.

### SLICE-005 · Qualify the distributed package

**After SLICE-003 and SLICE-004. Trace** — REQ-001 to REQ-007 → AC-001 to AC-007 → QA-001 to QA-007 → DEC-001 to DEC-007.

- From one eligible complete source revision, exercise the same expected membership and refusal table in root and isolated consumers.
  Verify both native transports and the actual published entry points, grammar, error exits, schemas, declaration consumers, ESLint entry, package selection and cleanup.
  Include the two owner decision pairs in packed CLI and SDK checks on both platforms.
  A checked-in fixture generated by the current producer cannot be the sole consumer oracle.
- Forecast `scripts/consumer-probe.mjs`, `scripts/consumer-cli-probe.js`, `scripts/consumer-types.mts`, `scripts/consumer-layouts.js`, `scripts/check-schemas.js`, `scripts/qualify-package.js`, `scripts/qualify-runtime.js`, `scripts/bench-orchestration.js` and `scripts/performance-probe.js`.
  Update live version assertions, terminal readers and validators.
  Preserve unrelated release-manifest versions, archived evidence and historical reader semantics.
- Focus `tests/embedded-components.test.js`, `tests/package-exports.test.js`, `tests/package-probe.test.js`, `tests/consumer-minimal.test.js`, `tests/native/stdio.test.mjs`, `tests/native/public-api.test.mjs`, `tests/native/resource-policy.test.mjs`, `tests/cli-failure-resources.test.js` and `tests/native/orchestration-benchmark.test.mjs`.
  Carry the callable consumer matrix and production checks below through handoff.
  Keep the candidate private until release acceptance.

SLICE-003 and SLICE-004 can develop independent fixtures once the policy, omissions and event contracts are settled.
The maintainer owns shared changes to discovery, events, generated files and native identities.
Serialize edits to those interfaces.
No extra agent, checkout or branch is required to follow this order.

## Verification, delivery and recovery

### HISEW handoff

Before an implementation edit, verify the recorded decisions against the actual base, current changes, selected project authority and exact requirement snapshot.
The accepted revision, digest and R2 assurance belong to the implementation task.
Follow the sibling `method/workflow-progression.md` plan and slice procedure and `skills/hadden-industries-implement-software-change/SKILL.md`.
A later request to implement an accepted uncommitted plan normally calls for a plan-only checkpoint first.
Use the authorized installed committing-to-git `commit create` workflow and verify signatures.
Never create an unapproved branch or worktree.
Use the actual base after the plan checkpoint.
Do not adopt another execution or infer authority from a previous packaging run.

If the implementation is engine-managed, resolve the current owner and binding using `method/engine-invocation.md`.
Provide the accepted plan reference and digest, `--plan-checkpoint-commit` when applicable and the actual arrangement via `--implementation-arrangement`.
Expand the predicted owners and regenerated files into literal repository-relative paths and confirm native check IDs from the current selection.
Use each slice's `id`, `paths`, `checks` and `after`.
The order is 001 → 002 → {003, 004} → 005.
An integrated signed checkpoint for coupled contract changes may use an accepted grouped or final schedule.
Record focused verification and authorized commit receipts using `record-implementation-checkpoint` at the current checkpoint generation.
Honor the selected review timing and reconcile changed path sets through the arrangement owner.

- Inspect `verify-change-execution --selection affected --list-only` for current bindings, missing consumers, matrix and fallback.
  Use `--run-check` or `--run-job` with actual bound identifiers for focused runs.
  Carry the remaining cumulative obligations through the accepted final verification route.
  A qualification that claims the complete matrix uses `--selection all` with its independently binding checks and platforms.
  A previous local listing for the separate packaging work on this branch rejected the selectors for `npm:test` and `npm:test:native`.
  Re-evaluate that fact.
  If it persists, use supported individual bindings and record the uncovered jobs for the workflow owner.
  Direct runs remain separately labelled.
- Establish a meaningful failing case before each changed behavior, implement the smallest complete path, rerun it, then refactor while green.
  For unchanged protections use characterization plus a negative control.
  Verify observable behavior through the final consumer.
  Do not infer completion from an internal match result or a list of tests.
- Preserve the local Git creation rule for fixture code as well as work commits.
  Some existing Git qualification and benchmark fixtures invoke direct commits.
  Inspect transitive runners before launch.
  Use already provisioned immutable fixture histories or an authorized compliant fixture route.
  Record any outstanding proof explicitly.
  Keep process settings local.
  No persistent user or machine environment change is required.

### Current command owners and proof

These commands were inspected for planning.
They have not established the proposed behavior.
Use the maintained Node and npm pairing.
Confirm runner prerequisites at the actual base.

| Operation                             | Maintained route and evidence                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Focused diagnosis                     | For example, `node --test --test-concurrency=1 tests/policy-resolution.test.js tests/native/repository-discovery.test.mjs` with the selected toolchain and verified component. Supply npm context where a test consumes it.                                                                                                                                                                      |
| Schema and generated products         | Use `npm run sync:event-resources` when projections change, `npm run build:validators`, `npm run sync:policy-inputs`, `npm run build:types` and `npm run sync:version`. Inspect generated diffs, schema identities and default policy. Run corresponding drift and strict type checks.                                                                                                           |
| Native builds                         | `npm run build:native -- --workspace ABSOLUTE_EXTERNAL_DIRECTORY --jobs 2` on each supported host. Verify one exact input digest, control and binary identities, notices, protocol and separate Linux symbols. Stage verified outputs with `npm run stage:native -- --artifacts ABSOLUTE_ARTIFACT_DIRECTORY --replace`. Use the existing authorized producer and custody procedures for release. |
| Affected and complete source evidence | `npm run test:affected -- --base FULL_IMPLEMENTATION_BASE_SHA`, `npm run check:source`, `npm test` and applicable native and workflow checks. Review the selected files before execution. Distinguish any prior Markdown formatting or workflow-selector failures from new regressions.                                                                                                          |
| Scale and interruptions               | Extend the existing orchestration fixtures to vary tracked omissions, untracked descendants, pattern count, depth and requested operations. `npm run benchmark:orchestration` currently covers check and format. Keep fresh startup and rewrite batching evidence separate.                                                                                                                      |
| Package acceptance                    | Use `npm run check:shipment`, `npm run check:package-contracts`, the maintained `npm run qualify:package` and consumer matrix on one clean committed candidate. Follow the [release runbook](../release-operations.md) for all separately binding checks.                                                                                                                                        |

Regenerate `src/generated/configuration.cjs`, `src/generated/events.cjs`, `src/generated/source-contract.cjs`, `types/schemas/configuration.d.ts`, `types/schemas/effective-policy.d.ts`, `types/schemas/event.d.ts` and other declarations through their owners.
Commit only actual changes.
Verify `scripts/project-policy-inputs.js`, `scripts/build-validators.js`, `scripts/build-types.js`, `scripts/project-resource-limits.js`, `scripts/project-package-version.js` and `scripts/release-documentation.js` retain their single-source projections.
Reconcile `package.json`, `package-lock.json`, `src/native-packages.js`, `native/build.py`, `native/stage.py`, `native/prebuilt/win32-x64/`, `native/prebuilt/linux-x64/` and authenticated production origins.
Check `.github/workflows/native-producer.yml` and consumers of generated artifacts.
No old hosted identifier may attest different binaries.

Update the maintained sources in `docs/release-templates/` for the README, consumer guide, migration guide and release summary.
Keep `docs/configuration.md`, `docs/cli.md`, `docs/api.md`, `docs/ci-trust.md`, `docs/architecture.md`, `docs/centralized-contracts.md`, `docs/resource-limits.md`, `CHANGELOG.md` and `examples/policy.json` consistent.
Document the pattern profile, dot and directory semantics, lockfiles, explicit commands, omissions and failure remedies.
Test the published examples.
Do not rewrite historical plans or add broad exclusions to the package's own policy to make checks pass.

### Platforms, observation and cleanup

- Use Windows x64 and Ubuntu 26.04 x64 with glibc.
  Prefer the existing GitHub Codespaces configuration in `.devcontainer/linux-qualification/` for all feasible Linux development tests and performance comparisons.
  Reuse one eligible two-core Codespace with 10-minute idle timeout and 24-hour retention.
  Check identity, current owner, toolchain, free bytes and inodes before staging.
  Use task-scoped temporary inputs, minimize duplicated build trees and caches, export and verify results, release disposable material, stop the machine and confirm `Shutdown`.
  Never enable Hyper-V.
  Preserve unrelated work and use the owning cleanup mechanism.
- Exercise Node 22.13.0, 22.23.5, 24.22.3 and 26.13.1 on both platforms according to `assets/node-support.json`.
  Use producer npm 12.2.2, consumer npm 11.21.2 and the current LTS matcher comparison in DEC-004.
  Reconfirm pins and applicability.
  Produce the real tarball on Ubuntu to preserve executable mode.
  Verify a fresh normal install and an `--ignore-scripts --omit=optional` install with offline lock replay, zero additional required npm packages, root and isolated layouts, both CLI names, SDK and declaration consumers.
  Codespaces diagnostics remain separate from authenticated hosted qualification.
- Compare the unchanged baseline and candidate under the same runtime and workload, alternating order after warm-up.
  First hold the included set fixed while growing a pruned tree.
  Then grow tracked exclusions independently, including file-only overlap and deep paths.
  Record operations and identifiers, host, samples, medians, tails, peak memory, spill and cleanup.
  A new per-file process, repeated descendant read, unbounded retention, incorrect count, lost cancellation or default-workload failure blocks rollout.
  Investigate reproducible slowdowns before accepting a new trade-off.
  Wall time alone cannot establish pruning.
- Keep a compact table per run with exact source and policy identities, package digest, fixture manifest, native and consumer versions, observed membership, omissions, events, write hashes, status and any exclusions from verification.
  Only use synthetic non-sensitive paths in shared evidence.
  Preserve necessary originals through HISEW resource ownership where applicable.
  Observe child exit and close sessions before releasing work.
  Verify cleanup independently of functional success.

### Rollout, abort and restore

1. The maintainer presents the signed implementation and change-specific proof to independent review.
   A separate release owner admits the exact archive under existing approval and provenance requirements.
   Keep the existing default behavior when the setting is absent.
   No automatic policy rewrite, stored-data backfill or new global opt-out.
2. Before adoption update consumers of closed events and the trusted checker.
   Run the unchanged policy first.
   Compare prior and candidate checked identities and findings.
   Then introduce one small exclusion in a representative consumer through its normal reviewed policy change.
   Review the exact omitted paths, prunes, remaining violations and a deliberate explicit check before expanding the list.
   Trusted CI continues to use its prior policy until the approved policy revision becomes the trusted input.
3. Stop adoption on unexpected omissions, lost obligations, unresolved case differences, inaccurate summaries, unauthorized writes, quota or cancellation regressions, stale schemas, mismatched native origins or incompatible readers.
   A failed independent check requires diagnosis against its oracle.
   A changed product promise requires an owner decision.
4. For a wrong pattern, remove or narrow it in the controlling policy and rerun the affected repository and trusted candidate checks.
   For a package regression, first remove unsupported policy fields and coordinate restoration of the previous reader, matching package, native components and frozen consumer lock.
   If a published predecessor has a different installation layout, follow its own installation procedure.
   Never combine binaries across cohorts or overwrite a published version.
   When rollback is unavailable, hold the new selection and prepare a reviewed forward fix.
   Invalidate affected completion evidence and recheck prior candidates before granting them credit.
5. On interruption, preserve original inputs, policy and observed effects.
   Recheck actual bytes and permissions for any uncertain path.
   Restore only from independently verified preimages with the owner's authority.
   Resume with fresh discovery, never an old candidate list.
   Record the actual disposition separately for implementation, package qualification, publication and downstream adoption.

## Owner decisions

The owner accepted both recommendations on 12 December 2026.

1. **Q1 · Explicit dots for hidden names.**
   Require the leading dot in each hidden segment.
   Once a directory matches, exclude its entire subtree.
   DEC-001 and QA-001 govern this behavior.
2. **Q2 · Refuse policy-only success.**
   When known file exclusions leave only the root policy after provider delivery, fail the complete operation with exit 2.
   Directory pruning alone is insufficient.
   DEC-005 and QA-002 govern this behavior.

Both branches are settled.
First-party Markdown Quality reuse remains authorized under DEC-003.
No further product decision is open.
Implementation and release retain their separate authorization and evidence requirements.
