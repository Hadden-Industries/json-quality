# JSON Quality 2.0.0 · Predictable CLI scope and selected file repairs

**HISEW implementation plan · 14 December 2026 · Proposed R2 · Discovery ready**

## Outcome and authority

A developer names one document and sees the result for that document, even in a repository with gigabytes of unrelated data.
A maintainer can still demand a complete repository preflight and restrict the write to one file.
A CI consumer can tell exactly which guarantee it received.
No request silently becomes a broader operation or a weaker assurance claim.

### Where to start

**First task after authorization.**
Prove that one eligible file can pass through the native writer while an unrelated file remains unread.
The missing fact is whether a closed selection can support all required identity, eligibility and recovery checks without claiming full repository coverage.
Use the [worked example](#worked-example) and [SLICE-001](#slice-001--demonstrate-the-selected-boundary-before-changing-the-cli).
Do not begin with a new command parser or a change to native admission.

| Determination       | Current position                                                                                                              | What changes it                                                                                                                |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Technical readiness | SLICE-001 is ready for discovery. The read-only grammar in SLICE-002 is specified. The writer and release depend on evidence. | See [slice entry conditions](#slice-entry-conditions) for each dependency and permitted parallel work.                         |
| Document quality    | Check this exact file under the repository policy after each material change.                                                 | The latest separate check, selected path and file digest belong in the handoff. A prior check expires when the bytes change.   |
| Authority           | D1–D3 are settled. No further owner question is open. The exact R2 baseline and execution authority remain separate.          | Record the accepted requirements, digest, source, arrangement and permitted effects before starting the relevant work.         |
| Delivery evidence   | Source inspection and earlier observations only. No proposed behaviour has been qualified.                                    | Record actual scope, command, package and result through the [verification map](#verification-map). Keep publication separate. |

For a product decision, start with the [command contract](#proposed-user-contract).
For a failed or interrupted edit, use the [replacement and recovery table](#replacement-and-recovery).
For a proposed release, check the [package release boundary](#package-release-boundary) and the [handoff assessment](#handoff-assessment).

- **Owner direction.**
  Target 2.0.0.
  Consolidate `check-files` into `check`, make named format and normalization operations proportional to their selection, and correct other surprising CLI behaviour within JSON Quality.
  No shims, deprecated aliases, dual parsers, old event projections or silent fallbacks.
- **Design recommendation.**
  One verb per operation.
  Paths select physical inputs.
  An explicit stdin mode selects a stream.
  Bare `check` checks the repository.
  Filesystem `format` and `normalize` require named files or an explicit `--all`.
  Separate the extent of validation from permission to write.
- **Scope confirmed.**
  The [owner decisions](#owner-decisions) cover standalone repairs, package responsibility and explicit repository-wide transformations.
  Freeze the accepted requirements and digest before implementation.
- **Authority.**
  This draft authorizes no implementation, tests against real projects, commits, dependency changes, installation, migration, publication or cleanup.
  Preserve the active checkout and any new work.
  Follow current project and host controls before later effects.

### Owner decisions

1. **D1 · Standalone filesystem repair approved.**
   JSON Quality 2.0.0 must preview and apply named formatting and normalization outside Git, including when Git is not installed.
   Apply the selected root’s policy or its observed absence, regular-file identity checks, whole-batch preflight and guarded replacement.
   Make no claim about tracking, ignores or repository-wide acceptance.
   An unavailable Git command or failed repository inspection alone never establishes standalone status.
2. **D2 · Package scope confirmed.**
   Each consuming project owns its own migration.
   JSON Quality owns the behaviour of its published CLI and SDK, versioned events, release notes, generic upgrade guidance and tests of the packed artifact.
   Downstream code changes, version pins, coordination, adoption and project-specific adapter qualification are outside this plan and are not release gates.
   This boundary supersedes the earlier adapter adoption proposal.
3. **D3 · Explicit repository-wide transformations approved.**
   Offer both formatting and NFC normalization across all eligible writable repository files.
   For either `--dry-run` or `--write`, require exactly one selection, a nonempty list of literal files or `--all`.
   A missing list never authorizes a broad transform.
   This replaces the previous implicit whole-repository formatter and the named-only normalization rule.
   Bare `check` remains repository-wide.
   Accept `check --all` as an explicit request for the same check, with identical coverage, obligations and exit semantics.

These answers settle product behaviour.
The planner owns routine engineering choices and the implementer may vary private organization where the same observable checks pass.
Resolve missing facts by inspection or a bounded experiment.
If new evidence forces a different product outcome, pause only the affected path.
Present independent material choices together with their consequences and recommendations, then await the actual answers.
Reuse earlier decisions that still apply.

### Starting evidence

- Local `one-oh-three` and the observed hosted branch matched `4e15ccf23b1ed1c2616659113bccfdf6d22b1133`.
  Hosted `main` was `78e901148f829cd1dd44953de22791fea6aa7f2d`.
  The branch declares 2.0.0.
  The public [npm package record](https://registry.npmjs.org/@hadden-industries%2fjson-quality) listed latest 1.0.2 and no 2.0.0 on 14 December.
  Recheck refs, tags, candidate, pending publication and registry before implementation and again before release.
  If 2.0.0 has become immutable, preserve it and escalate version selection.
- The [contract vector](../../schemas/contract-cohort.json) is cohort 9, events 6, configuration and source contract 4, native protocol and component schema 5, Node-API 9.
  Use the existing single-package `embedded-v2` delivery and zero required runtime npm dependencies.
  Preserve the [single-package design](2026-12-12-minimal-icu-single-package-implementation-plan.md) and [repository exclusion decisions](2026-12-12-repository-exclusions-implementation-plan.md), including hidden-file rules, explicit reads, protected writes and omission counts.
- This proposed grammar supersedes the [November CLI plan](2026-11-05-cli-community-alignment-implementation-plan.md) where it prescribes separate check verbs, full preflight for every named repair or implicit raw interpretation of a virtual filename.
  D3 also supersedes earlier instructions to omit paths to format everything or require individual filenames for every normalization.
  Preserve its historical decisions and evidence.
  Supersede its examples in maintained instructions and release templates when implementing.
- Methodology-only planning used HISEW dev.52 and the [planning method](https://github.com/Hadden-Industries/software-engineering-workflow/blob/8fee4fdbafba416bcabd420f29e25ebd140a6cfa/skills/hadden-industries-plan-software-change/SKILL.md) with the sibling checkout at `8fee4fdbafba416bcabd420f29e25ebd140a6cfa`.
  Apply its [engineering principles](https://github.com/Hadden-Industries/software-engineering-workflow/blob/8fee4fdbafba416bcabd420f29e25ebd140a6cfa/method/engineering-principles.md), [workflow progression](https://github.com/Hadden-Industries/software-engineering-workflow/blob/8fee4fdbafba416bcabd420f29e25ebd140a6cfa/method/workflow-progression.md), resource governance and current controls.
  No execution or review credit is claimed.
- The revision applies the planning and handoff criteria in `software-engineering-workflow` commit `6e15fbcb842d297ce55ebee6504336f8673be440`, `docs/plans/2026-12-14-hisew-implementation-plan-quality-and-owner-decisions.md`.
  It uses the proposed criteria for this document without assuming any change to the installed workflow.

### The incident and the causal mechanism

Two OwlAPI attempts on 13–14 December targeted the same 155,374-byte generated benchmark document using installed 1.0.2.
The first invoked the repository formatter and was explicitly stopped.
The second invoked a repository preview under a 120-second timeout.
The remaining execution directories held approximately 1.46 and 2.48 GiB of logical scratch.
The second association is strong circumstantial evidence from time and contents.
A successful trailing pipe command cannot prove formatter completion.
A later selected check of the policy and dataset completed successfully in about two seconds.
That was a different operation and policy state, not a speedup measurement.

At OwlAPI `3245353c` the exact file is protected by a `preserved-bytes` exception and `allowSourceRewrites: false`.
Reproduce the protection rule on a synthetic, package-owned **refusal** fixture and keep a separate writable positive control.
The incident motivates these cases.
No outside checkout, private observation or old Temp directory is required.

1. [CLI dispatch](../../src/cli.js) opens a repository session for either filesystem transform, requests retained values and consumes the complete check before giving names to `rewrite`.
2. [Repository checking](../../src/repository-check.js) discovers the Git and working tree inputs and runs declared inventories.
   Retention for transforms broadens the retained set beyond logical containers and linked expectations.
   OwlAPI injects native evidence providers, a policy approval and a JSON-LD inventory with at least 961 logical documents.
3. [Session composition](../../src/session-surface.js) requires the repository terminal before rewrite.
   [SourceRewrites](../../native/core/source_rewrites.hpp) needs a closed census and positive retained sources.
   [Freshness](../../src/repository-rewrite.js) can recheck the full inventory repeatedly, including before individual replacements.
   Moving an output filter earlier in the CLI cannot remove these obligations.
4. [Adaptive storage](../../native/core/adaptive_store.hpp) can spill metadata and payloads to disk.
   A forcibly terminated process may never close the session.
   Shrinking selected work addresses needless creation.
   Recovery of orphaned executions after an external hard kill is a separate lifecycle change.
   No automatic scavenger or cleanup of existing Temp directories belongs here.

### Worked example

A user requests `json-quality format --dry-run -- a.json` in a disposable standalone directory.
Create a synthetic UTF-8 `a.json` containing exactly `{"n":1.00}` without a final newline, a separate malformed `b.json` containing only `{`, no policy and no Git metadata in the directory or its ancestors.
Run from the target root using the installed entry point with Git unavailable.
An independent observer records original and expected bytes, opened data files, child launches, output, exit and destination identities.
In the table, A and B denote the two files in order.
Collect command records with `--ndjson` and verify normal human output in a separate invocation.
Use the following UTF-8 candidate with LF line endings and exactly one final LF.

```json
{
  "n": 1.00
}
```

| Action on a fresh fixture unless stated                     | Expected result through the public entry                                                                                                          | What a shallow test could miss                                                                                |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Preview only `a.json`                                       | Exit 0, one proposed change, exact expected candidate digest in NDJSON, both files unchanged, zero Git starts and zero reads of B.                | A formatter that converts 1.00 to 1 passes a parsed-number comparison. Filtering a full report still reads B. |
| Write only `a.json`, then repeat in the same root           | First call replaces A once. Second call reports zero changes and performs no replacement. B remains byte-identical.                               | A second identical write passes a content-only check. Count the replacement operation independently.          |
| Write A and B together                                      | Exit 1 for invalid JSON at EOF. Neither path is replaced.                                                                                         | A loop over successful one-file writes can commit A before discovering B.                                     |
| Replace B with a protected but valid document and name both | Exit 2 and zero replacements, even with A listed first.                                                                                           | A silently skipped explicit peer can produce a false success.                                                 |
| Supply no paths and no `--all` to a filesystem transform    | Exit 2 without discovery. Repeat with an empty list after `--`.                                                                                   | A wrapper can lose an empty list and accidentally authorize broad work.                                       |
| Use an otherwise matching real Git fixture with malformed B | Selected A remains independent. Bare `check` and `check --all` must observe B. Explicit repository preflight for A cannot ignore the failed peer. | Avoiding all repository checks would also pass the selected case.                                             |

Derive the expected bytes from the published layout and token guarantees.
Keep the fixture out of the shipped package.
This example teaches the boundary.
The independent verifier varies the filenames, numeric spelling, bad peer position and initial state without exposing the scored cases or deriving the expected results from the candidate.

## Proposed user contract

All syntax in this section describes the target release.
Use `json-quality` from the locally installed package.
The package still exposes two binaries.
The separate `json-quality-qualify-git` retains immutable Git qualification with its own authority and machine output.

### DEC-001 · Scope follows the operands

| Invocation after `json-quality`                                  | Inputs and guarantee                                                                                               | Possible source effects                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| `check` or `check --all`                                         | Complete repository under root policy, including configured inventories, providers, required outputs and freshness | None                                                   |
| `check -- A.json B.json`                                         | Those physical files under applicable policy, including deliberately named discovery exclusions                    | None                                                   |
| `format --dry-run -- A.json`                                     | Selected preview of the actual candidate, original and candidate identities, remaining findings                    | None                                                   |
| `format --write -- A.json B.json`                                | Same selected candidate checks across the entire batch plus actual destination checks                              | Only the changed eligible names, after batch preflight |
| `format --dry-run --all` or `format --write --all`               | Complete repository preflight and all eligible formatting targets                                                  | Only the write form may replace files                  |
| `normalize --dry-run -- A.json` or `normalize --write -- A.json` | Selected NFC operation                                                                                             | Only the write form may replace files                  |
| `normalize --dry-run --all` or `normalize --write --all`         | Complete repository preflight and all eligible NFC targets                                                         | Only the write form may replace files                  |
| `format --preflight=repository --write -- A.json`                | Complete repository preflight with output limited to the named file                                                | A only                                                 |
| `normalize --preflight=repository --dry-run -- A.json`           | Complete repository preflight and selected normalization preview                                                   | None                                                   |

- Names work with or without the option terminator.
  All words following the first real `--` are literal operands.
  Preserve a leading hyphen, spaces, non-ASCII names and literal glob characters.
  Do not reinterpret a directory or missing literal as a glob, a recursive request or an all-files operation.
  The shell may already have expanded an unquoted pattern.
- `--preflight=repository` is the proposed explicit modifier for named filesystem transforms only.
  Allow its ordinary separate-value spelling.
  Reject other values and combinations.
  Do not revive the previously retired `--scope` flag.
  No redundant selected mode or `format-files` verb.
  `check` never takes a preflight modifier.
- Across all three verbs, `--all` selects the repository.
  Reject it with filenames, stdin, an empty terminator, conflicting modifiers or a repeated selector.
  Bare `check` and `check --all` resolve to one repository operation before dispatch.
  The explicit form uses the same policy, providers, required outputs, omission reporting, exit mapping and evidence, without adding a compatibility path.
  Preserve normal exclusions and read-only coverage.
  A file protected against rewriting can still require validation.
  A valid explicit check never grants rewrite permission.
- A present terminator with no names fails with exit 2, including `check --`.
  Reject an empty name and a terminator on a stdin request.
  A wrapper with a possibly empty list must preserve the terminator or stop before invoking the CLI.
  The program cannot identify a list that vanished before argv arrived.
  Show the effective operation and target extent before work in ordinary human output.
  Never make a pathless check or formatter a fallback from a refused selection.
- Filesystem `format` and `normalize` require exactly one mode (`--dry-run` or `--write`) and exactly one selection (literal files or `--all`).
  Reject missing or mixed selections, `--all --`, duplicate `--all`, `--no-all` and `--all` with stdin, Git qualification or `--preflight=repository`.
  Fail with exit 2 before loading the context, opening files or starting provider work.
  Never interpret a word after `--` as a switch.
  For example, `-- --all.json` selects one literal filename.
  `--all` requires a repository.
  It requests full preflight and selects eligible files.
  In contrast, `--preflight=repository` keeps the supplied filenames as the only possible write targets.
  Without Git, standalone named-file operations remain available under D1.
  Formatting preserves decoded strings, key order and exact numeric tokens.
  NFC repair is a different operation and may change decoded strings.
  Neither quietly performs the other.
- Accept strict JSON documents under the existing supported extensions.
  Keep JSONL and NDJSON checking, including record identity.
  Refuse document transforms on those streams, unsupported dialects and malformed path encodings.
  Preserve case and suffix rules from [JSON paths](../../src/json-paths.js).

### DEC-002 · One check verb and one stdin convention

| Former intent                                 | Canonical 2.0.0 invocation                                                              | Policy and output                                                                              |
| --------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `check-files -- A.json`                       | `check -- A.json`                                                                       | Root policy, physical selection, `selection-terminal`                                          |
| `check-files --stdin --stdin-filepath A.json` | `check --stdin --stdin-filepath A.json`                                                 | Root policy, virtual input, `selection-terminal`                                               |
| `check-source`                                | `check --stdin`                                                                         | Unnamed raw UTF-8, default contract, `terminal`                                                |
| `check-source --stdin-filepath A.json`        | `check --stdin --raw --stdin-filepath A.json`                                           | Raw input with virtual identity and framing only                                               |
| Raw transform with no identity                | `format --stdin` or `normalize --stdin`                                                 | Raw bytes in, transformed bytes on stdout                                                      |
| Transform an editor buffer                    | `format --stdin --stdin-filepath A.json`                                                | Root policy by default, including exclusions and write protection. Same for normalization      |
| Raw named transform or custom contract        | `format --stdin --raw --stdin-filepath A.json` or `check --stdin --raw --contract '{}'` | Explicit raw selection. The example uses POSIX quoting. Apply the same rule to all three verbs |

A virtual filename selects the policy-aware route unless `--raw` is explicit.
The filename never selects a physical source for input or replacement.
The unnamed mode has no implied filename.
`--root` on stdin requires a virtual filename and excludes `--raw`.
Require `--raw` for `--contract`, even when empty.
Keep the existing contract/path agreement, framing rules, bounds and raw source validation.
Reject mixed file and stream modes, stdin transforms with filesystem flags or NDJSON output, and interactive stdin without a pipe or redirection.
Never infer stdin merely because a process has a redirected descriptor.
Keep the established `--stdin` selector rather than introducing a second spelling for the same operation.

Remove `check-files` and `check-source` from the command set, help, dispatcher and package-owned executable examples and callers in the same cutover.
A rejected retired name may carry a migration example, but must never execute.
Keep semantically distinct SDK operations such as `checkJsonFiles` and `openJsonSourceSession`.
They already express different input and lifetime contracts.
Do not break them for CLI symmetry.

**Migration examples for package scripts.**
A leading separator belongs to npm.
A second one belongs to the tool when forwarded.
These examples assume a locally installed package and the proposed 2.0.0 grammar.
The full-preflight example assumes a Git repository with no custom provider requirements.

```sh
npm exec -- json-quality check --all --root .
npm exec -- json-quality check --root . -- "docs/example.json"
npm exec -- json-quality format --dry-run --root . -- "docs/example.json"
npm exec -- json-quality format --write --root . -- "docs/example.json"
npm exec -- json-quality format --dry-run --preflight=repository --root . -- "docs/example.json"
npm exec -- json-quality format --dry-run --all
npm exec -- json-quality format --write --all
npm exec -- json-quality normalize --dry-run --all
npm exec -- json-quality normalize --write --all
```

For an editor, send raw UTF-8 bytes over a pipe to `json-quality format --stdin --stdin-filepath docs/example.json`.
Read the complete output and status before replacing the editor buffer.
Never redirect stdout over the input.
In PowerShell, invoke the native command with separate arguments and inspect `$LASTEXITCODE` immediately.
In Bash, capture the producer status before using a filter.
See [pipeline status](https://www.gnu.org/software/bash/manual/html_node/Pipelines.html) and [PowerShell native redirection](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_redirection).

### DEC-003 · Root, paths and trust

1. Preserve the explicit root or cwd rule, no implicit upward configuration search.
   An explicitly empty root is invalid.
   Resolve physical operands relative to the selected root, including when a package script starts from a subdirectory.
   Show that root and the policy origin.
   For filesystem transforms, classify the selected root and its physical targets, independent of the launcher’s working directory.
   When the target lies in a Git worktree require its actual worktree root so an accidental nested invocation cannot silently select packaged defaults.
   Instruct the caller to supply the root and root-relative name.
   Named checks and repairs work in standalone directories under D1.
   Whole-repository operations still require a repository and must explain that distinction on refusal.
2. At the CLI boundary accept ordinary leading `./` and Windows relative separators on Windows, then pass canonical slash-separated identities to existing owners.
   Preserve names on POSIX.
   Refuse absolute, drive-qualified, escaping, empty or ambiguous segments and unsupported names before effects.
   Do not collapse parent traversals, guess spelling, or rewrite identities inside the SDK, Git, contracts or events.
   Reject duplicate names after conversion, physical aliases, ambiguous case or index spelling, unsupported links, nonregular targets and stale paths.
   Preserve existing ACL and hard-link restrictions.
3. Apply the December exclusion contract.
   Explicit checks may read a discovery-excluded file.
   Named transforms and policy-aware stdin transforms must refuse an excluded path before writing or emitting transformed bytes.
   Retain the protected lockfile, generated source, expected hash, NFC, linked-document and producer rules.
   An explicitly named protected selection fails as a batch, even when the file would be unchanged.
   Never recommend raw mode to evade a policy refusal.
4. A trusted context is binding.
   A call that supplies repository obligations may take the complete route, including a named transform with explicit repository preflight.
   It may never silently downgrade to a selected or raw operation.
   Refuse an incompatible call before enumerating providers.
   Preserve discovery without invoking the context factory.
   Do not append a broader mode behind the user's back.
   Exercise this guarantee through the public package API with generic provider fixtures.
5. For selected transforms, first apply cheap decisive refusals such as a protected byte pin.
   Then require positive evidence of local write eligibility.
   An ordinary physical target with no applicable cross-document dependency must remain local.
   A known protected path is a refusal even under full preflight.
   If a declared dependency needs the repository reader, refuse the selected operation with exit 2 and identify the complete route where one exists.
   A local check can report only its own scope.
   It cannot certify the supplied provider, application policy or candidate release.
   Never launch an expensive operation implicitly or suggest a command that silently drops a required provider.

### DEC-004 · Other CLI surprises and dispositions

The audit compared both shipped entry points, their help and output, trusted wrappers, tests and documented recipes.
Parser observations below came from calling `discoverCli` without executing a formatter, using Node 26.15.0 with filesystem reads restricted to this checkout.
Other observations come from source and contract inspection.
Reproduce behaviour at the installed boundary in the relevant slice.

| Current behaviour or risk                                                                                                                                                           | 2.0.0 decision and acceptance example                                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check -- a.json` fails while `format --write a.json` can start a repository scan.                                                                                                  | Use DEC-001 for all three verbs. The first status names the actual preflight and selection.                                                                                                                                                                                                                       |
| A filename on stdin changes policy differently for checking and formatting.                                                                                                         | Apply DEC-002 uniformly. The same producer-owned virtual name refuses either transform, with zero source bytes on stdout.                                                                                                                                                                                         |
| A trailing empty selection is distinguished for filesystem format only. An empty option value such as `--root=` passes discovery.                                                   | Validate option values and a real terminator before resolving roots or providers. Reject blank roots, missing paths, empty command names, repeated singleton options, duplicate paths and stray terminators. A flag-looking name after `--` is a filename.                                                        |
| Global `allowNegative` allows `format --write --no-stdin`, `--no-help` and `--no-ndjson` through discovery. False values and absence are handled differently by different branches. | Whitelist only documented negative resource switches. Reject all other negative forms before work. Parse switches and delimiter once. Ensure `--ndjson` used as an operand or value never changes error transport.                                                                                                |
| A typo in `--max-check-time-ms` can survive discovery until after the trusted context factory. Ambient transform controls are parsed even on checks.                                | Validate admitted scalar syntax, conflicting groups, stream flags and command-relevant controls before invoking the context factory. Ignore transform-only environment input for checks. Reject unsupported explicit flags. Retain the published capacity/runtime override precedence and finite boundary checks. |
| Common shell spelling `./a.json` reaches the strict repository identity validator. The virtual path and output path may be confused.                                                | Apply DEC-003 at ingress only. Explain path base, literal inputs, supported framing, virtual identity and the safe fix in help and errors. Include Windows and POSIX examples.                                                                                                                                    |
| Human output can repeat a raw-source success for every member of an enclosing check. A repository terminal can precede a later write failure.                                       | Suppress routine per-source successes in human compound runs, keep actionable source failures with locations and show one accurate command outcome. Never suppress a partial-write warning, an operational error or the reason for a nonzero result.                                                              |
| A successful preview may propose changes. A successful write can leave independent findings. A quiet run can hide the distinction.                                                  | Keep the current distinction between successful requested action and quality verdict. Always expose scope and counts in structured output. Explain in help that a preview is a proposal, `check` is the gate and a write needs fresh checks.                                                                      |
| A write refusal is classified by the contents of its message. Failure advice uses text matching.                                                                                    | Project stable reason codes from the existing typed failure and refusal owners. Localized text, a filename containing “quota” or an edited message must never change status, severity or remedy. Retain a generic bounded operational reason when the cause is unknown.                                           |
| Discovery and operational modes can mix. A no-argument qualification call can run from environment values while a bare main call shows help.                                        | Preserve no-argument main help and the established noninteractive qualification environment contract. Document the exception on both help pages. Accept discovery-only forms `--help`, `-h`, `COMMAND --help`, `COMMAND -h`, `--version`, `-v`. Reject mixed discovery and operational arguments without work.    |
| A pipeline can report success after an upstream timeout.                                                                                                                            | Document direct exit capture and final-event checks. Tests must detect killed or truncated producers even when the last pipeline command exits zero.                                                                                                                                                              |

Treat the existing help-with-ignored-root assertion in `tests/cli-entry.test.js` as a deliberate contract change.
Replace it with pure help success and mixed-form refusal, both with zero operational work.
Keep accepted positive or negative quota switches, validate scalar values against their actual owner and test unknown, negated and conflicting flags in the qualification binary as well.

Keep working conventions that solve a real problem.
Human diagnostics, progress and summaries stay on stderr.
Help, versions, NDJSON and transformed stdin bytes each own stdout exclusively in their respective modes.
Preserve `--quiet` and diagnostic level as human presentation controls.
Do not mix them with NDJSON or accept NDJSON on stdin transforms.
Do not invent a `--json` aggregate, silently skip unknown extensions or wrap the product in another CLI.

### DEC-005 · Truthful results and compatibility

- Exit 0 means successful delivery of the requested discovery, satisfied check in the reported scope, admissible preview or completed transform.
  A successful preview can have nonzero changed count.
  A successful transform can leave findings in another dimension.
  A matching expected-negative contract can be satisfied even when quality is false.
  Report these distinctions.
- Exit 1 means complete quality or candidate refusal, including malformed selected JSON at EOF, unsafe candidate and a normalization collision.
  A write refused at preflight reports zero confirmed writes.
  Exit 2 covers syntax, protection, missing inputs, unsupported dependencies, missing authority, quota, cancellation, stale observations, incomplete delivery or cleanup and operational replacement failures.
  Preserve confirmed and uncertain effects even when a later failure wins.
  A killed process may deliver no terminal or conventional exit.
- Preserve the existing terminal families.
  Physical and virtual selected checks end in `selection-terminal`.
  Raw checks end in `terminal`.
  Full checks and immutable qualification use `execution-terminal` with distinct scopes.
  The two preview terminals, `write-terminal` and `write-failure` must identify the actual preflight and operation.
  Stdin transforms return only a complete successful candidate stream, or refuse before output where possible.
  A broken sink can still receive a prefix.
  A consumer must check status and completeness before using any output.
- Propose **cohort 10 and event schema 7** together.
  Use `operationScope.kind` to distinguish `selected-files`, `repository`, `stdin` and `immutable-git-json`.
  Keep policy origin separate from physical extent.
  Report requested operation, selection basis (named or all eligible for filesystem transforms), selected and changed counts where known and final completeness.
  For `--all`, distinguish discovered but ineligible files from eligible unchanged or changed targets.
  Provide bounded skip reasons and counts in human and structured output, respecting human display controls.
  Keep discovery exclusions and pruned directories separate from rewrite skips.
  Never count unobserved descendants as checked or skipped.
  Make the coded write refusal distinct from its human message.
  Keep the existing string representation for large counters.
  Label a repository preflight inside a transform as subordinate.
  Only the complete repository check may claim repository scope completion.
  A consumer requires the requested operation, matching ID and scope, valid sequence and final terminal, successful cleanup, complete delivery and appropriate exit.
  Never use an interior source event, an early execution result, an exit alone or the last line of a pipe as proof.
- Preserve Git qualification's independent trusted/candidate objects, no execution of candidate code, closed source-only scope and required terminal.
  Flag values take precedence over corresponding environment defaults.
  A partial effective quartet fails.
  Obsolete SHA variable names continue to refuse operation.
  Help/version make no observations of Git, policy, stdin, package payloads or credential values beyond discovery metadata.
  Validate failure transport as well as success.
- Keep configuration/source contract 4, component schema 5, native protocol 5, Node-API 9 and the two binary names if the existing physical inventory passes the experiment below.
  Rebuild and requalify the embedded components for the changed cohort.
  Never relabel an old binary.
  If a protocol or configuration change is indispensable, stop the dependent slice, determine the smallest version change, update all writers and readers together, and repeat admission and package proofs.
  The proposed numbers assume no intervening allocations.

#### Event and version boundary

The proposed event changes below refine DEC-005.
Names with a new meaning must appear in the closed schema, generated types, help, validator and package probes together.
Use `operationScope` on opening and decisive records, with a matching request identifier throughout the stream.
For transform results use a required `selectionBasis` of `named` or `all` for filesystem targets.
The operation scope describes the checks performed, while the selection basis describes the permitted targets.
Neither field implies success.

| Caller input                              | Reader must observe                                                                                                                                                 | Reject as proof                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Selected physical check                   | `selected-files`, repository policy, matching selected and completed counts and `selection-terminal`.                                                               | Zero or missing members, stale policy, a source terminal alone or any claim of repository completion.                |
| Raw or policy-aware stdin                 | `stdin` and the actual policy source for event-producing checks. Raw and virtual checks have different final events. Stdin transforms use their byte-only contract. | Using a virtual path to imply a physical write or treating stdout bytes from a failed process as an accepted result. |
| Selected repair of A                      | `selected-files`, `named`, exact operation and applicable preview or write outcome.                                                                                 | A repository completion claim or credit for a peer that was never read.                                              |
| Full preflight for A versus `--all`       | Both use `repository`, with `named` versus `all` respectively. The enclosing transform must settle after preflight.                                                 | Treating a successful preflight as a completed write, or allowing the full check to widen A to all files.            |
| Full check versus immutable qualification | Only the full check may assert `completeRepositoryCheck`. Qualification supplies its own trusted policy and immutable subject.                                      | A correct result for the wrong subject, an omitted terminal or changed request identity.                             |

For a successful filesystem write require written = changed ≤ selected.
For previews require changed ≤ selected and no file effects.
Use decimal-string counts, including explicit zero.
Where no count is established on failure, leave it unknown rather than inventing zero.
For an early syntax failure do not fabricate a scope or completed selection.
For a late failure retain the available confirmed count and uncertain path.
Reject unknown enum values, contradictory fields, duplicate final events and trailing evidence after finality.
Test single-event validation separately from end-to-end ordering and process status.

**Transition.**
The installed 1.0.2 reference, the unreleased cohort 9 tree and a cohort 10 candidate are three different subjects.
Capture authentic earlier outputs using their original package identities in isolated fixtures or use an already verified original.
Exercise the old request and its replacement separately.
Retired verbs must refuse on 2.0.0 before effects.
A predecessor report may be inspected under its original contract.
Never translate it into current evidence or modify archival bytes to make a current reader pass.
No backfill, compatibility dispatcher or second runtime parser is planned.
Rehearse restoring the earlier package with its matching reader in a separate disposable environment.

## Architecture and implementation boundaries

### DEC-006 · Keep one owner for each decision

| Area and starting files                                                                                                                                                                                         | Reuse and change                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Argument discovery](../../src/cli-discovery.js), [commands](../../src/commands.js), [main](../../src/cli.js)                                                                                                   | One declaration for allowed operations, mode, selection, policy source, output and preflight. Derive help, examples and admitted dispatch from it. Keep the original delimiter and option tokens until validation. Share the discovery and resource rules with [qualification](../../src/qualification-cli.js), retaining the distinct qualification input contract. |
| [Selected check](../../src/selected-check.js), [policy bootstrap](../../src/policy-bootstrap.js), [configuration](../../src/configuration.js)                                                                   | Factor the existing selected execution lifetime, input observation, policy resolution, alias checks, reservations and rechecks. Preserve the streaming public check, diagnostic identities and non-retaining path. A check result alone grants no permission to replace a file.                                                                                      |
| [Stdin operation](../../src/stdin-operation.js), [contract](../../src/stdin-contract.js), [writers](../../src/writers.js)                                                                                       | Reuse validation and candidate rules. Do not redirect transformed stdout over a file, materialize a whole batch in JS, or loop through independently committed single-file calls. Preserve source/parent identity, lossless comparison and NFC collision checks.                                                                                                     |
| [Repository session](../../src/session-surface.js), [execution](../../src/repository-execution.js), [check](../../src/repository-check.js), [discovery](../../src/repository-discovery.js)                      | Keep the public repository session strict. Its rewrite still requires a completed retained repository census. Keep providers, linked pointer and encoding reconciliation, trusted overrides, required outputs and discovery freshness here. Never filter a completed full report to simulate selection.                                                              |
| [Selection](../../src/repository-selection.js), [source observation](../../src/repository-source.js), [paths](../../src/paths.js), [Git ignores](../../src/git-ignore.js)                                       | Share the real exclusion matcher, tracked/untracked rules, regular-file and descriptor checks. Keep exact Git and filesystem spelling checks, bounded literal metadata queries and the existing ignore semantics, including negation and tracked paths. Confirm selection after resolving aliases.                                                                   |
| [Rewrite](../../src/repository-rewrite.js), [native census](../../native/core/source_census.hpp), [candidate admission](../../native/core/source_rewrites.hpp), [replacement](../../src/guarded-replacement.js) | Reuse native selection, retained capture, transformation, independent candidate binding, admission, write acknowledgement and status. Separate selected and repository observation lifetimes. Share the effect owner and preserve staging, access metadata, identity, quota and uncertain-path handling.                                                             |
| [Events](../../src/events.js), [schema](../../schemas/event.schema.json), [messages](../../src/cli-messages.js), [failure delivery](../../src/cli-failure.js)                                                   | Define a single outcome-to-status decision for the main CLI and share equivalent rules with qualification. Keep typed validation independent of terminal rendering. Preserve bounded delivery, request correlation, no duplicate terminal and caller backpressure.                                                                                                   |

Names describe effects.
Prefer internal terms such as selected physical files, repository preflight, raw stream and policy-aware virtual input.
Keep public SDK operations with distinct guarantees.
For the repository SDK, make the same selection explicit in `RepositoryRewriteOptions` and its runtime validator.
Require either nonempty `files` or `all: true`, never both or neither, for both verbs.
For example, `session.rewrite("normalize", { all: true, dryRun: true })` previews eligible NFC changes after the required retained check.
The session remains repository-scoped even with named targets.
Reject omitted options, empty arrays and false or ambiguous selection before effects.
Update the public declaration, implementation and package-owned callers together.
No implicit-all SDK fallback.
Preserve `runJsonQualityCli` as the supported entry point with the new grammar.
Expose no second public write API unless an actual caller proves the need.
Avoid old-name forwarding, compatibility readers, duplicate path matchers and example-only copies of operational rules.
Keep the independent test oracle separate from production selection.

### DEC-007 · Prove selected write eligibility

**SLICE-001 feasibility experiment before committing to a native extension.**
The current native rewrite constructor requires a complete census.
The census counts delivered members of declared providers.
Experiment with a real, closed inventory of only the admitted physical batch under the existing commands, using an internally distinct selection context.
No fake Git membership, provider counts, repository completion or omission evidence.
Use the bounded SLICE-001 experiment to decide feasibility.
The first public CLI proof of selected preview is due in SLICE-003 and the physical write proof in SLICE-004.
The experiment itself cannot supply either verdict.
If this cannot express independent ownership and freshness, stop and replan the native seam.
Never relax the existing completeness assertion.

1. Parse once.
   Resolve explicit input and resource limits, then load one immutable policy observation and the existing verified component.
   Refuse mixed or invalid scope before repository work.
   Reuse the existing absolute temporary-directory checks, cancellation, control reservations and aggregate deadline.
   Keep the selected body unopened where exclusion, protection or missing permission can be established from metadata alone.
2. Determine all named paths, effective contract, ancestor rules and required ownership evidence.
   Admit each physical file exactly once.
   Preserve file spelling, trackedness, descriptor identity, casing, containment and collision checks.
   Enforce the batch's path and byte budgets up front.
   Do not give the selected writer the existing check-only assumption of untracked status.
   In a worktree, use bounded exact Git metadata requests, literal pathspecs and NUL-safe output.
   Verify the root and actual index modes, casing and uniqueness.
   Retain current `check-ignore --no-index` semantics and its result correlation.
   In a worktree, missing Git, ambiguous roots or unmerged, incomplete or stale results cannot grant permission.
   Git may read shared index metadata.
   Require no application-wide JSON discovery or body processing.
   For standalone named repairs, inspect root and ancestor metadata for repository boundaries, including Git directory and file markers, without searching for parent configuration or enumerating unrelated files.
   Inspect selected descendants for intervening worktree boundaries.
   Refuse ambiguous, inaccessible or inconsistent repository markers and conflicting Git context before effects.
   A positively standalone request must run without launching Git.
   Recheck that classification before replacement.
   If it changes, stop and reconcile any earlier effects.
3. Prove that ordinary physical rules suffice for each input.
   A lockfile, generated source, excluded target, authority-owned member or preserved byte contract cannot be promoted by selection.
   An expected linked document, a possible container with dependent logical outputs or an unresolved native authority needs its owning procedure.
   When the contract cannot be established from bounded data, refuse before effects and explain the full route.
   For provider-backed policies without trustworthy ownership boundaries, require repository preflight for otherwise unresolved writes.
   Do not scan unrelated providers to make an ordinary selected request appear successful.
   Carry the exact disposition in the scope record.
   Distinguish an independent input, a known prohibition and an obligation that only repository preflight can assess.
   Do not equate any provider declaration with positive permission.
   Full adapters keep their own restrictions even if only a root was passed.
4. Bind the real observed source digest, length, identity and contract to the closed selection.
   Retain values only for needed transform members.
   For each candidate, use the existing format or normalization owner, original source reference, full candidate validation, independent semantic comparison and rewrite eligibility.
   Preserve exact lexemes and NFC exemptions.
   Reject normalized-key collisions and unauthorized semantic drift.
   Check all candidates and required write access before the first replacement.
   Preserve the current distinction between candidate checks in both modes and actual destination access or staging needed only for a write.
   Preview grants no later write authority.
5. Freeze the policy for the whole run.
   Treat `.json-quality.json` as both input policy and possible target.
   Before a selected repair, prove independently that the candidate preserves effective policy and every protected obligation.
   If that requires repository evidence, refuse with exit 2 and identify the applicable full route.
   If no such route exists, explain the unsupported operation.
   Accept a presentation-only repair under the original policy where that proof succeeds.
   A change to effective policy needs a deliberate policy edit and a fresh check.
   Do not let a candidate policy authorize its own write.
   Preserve policy-last ordering in the full writer.
   Before effects, after a suspended preview and at completion, recheck the selected sources, policy, relevant dependencies and permissions with the existing owners.
   Just before replacing each changed file, verify its current source and write authority.
   Track already-written identities separately.
   Never manufacture a repository observation from a selection.
6. Reuse guarded per-file staging, byte readback, access preservation, replacement and acknowledgement.
   Stop on the first failure.
   Report confirmed writes and any uncertain path separately.
   Reconcile live bytes before retrying.
   No implicit batch rollback or cross-file atomicity promise.
   Release owned resources in success, refusal, interruption and sink-failure paths.
   Emit successful command completion only after all such steps settle.
   Do not retry a failed sink or leave a stale pass when cleanup fails.

#### Replacement and recovery

The [guarded replacement owner](../../src/guarded-replacement.js) stages and verifies bytes, renames, then verifies the destination.
The [rewrite owner](../../src/repository-rewrite.js) subsequently sends `rewrite-written` to the native session and records the confirmed count.
The CLI still has to close the operation and deliver the result.
These are different boundaries.
Record the original input and candidate identities, confirmed paths, current uncertain path if known and whether delivery completed.

| Initial state and competing event                                                                 | Winner and observable outcome                                                                                                         | Recovery and independent check                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input, policy, repository classification or access changes after preview and before a later write | The live observation governs the new call. A preview is never a reservation.                                                          | Recompute from the current input. No write based on a cached preview. Pair with the same unchanged input.                                                                             |
| A peer changes during preflight, or cancellation is observed before the first effect              | A detected stale observation or cancellation stops the batch. Zero source replacements.                                               | Inspect every input and any owned stage. Preserve the external edit. Start a fresh request only once the previous effect is settled.                                                  |
| A verified stage exists, but an observed failure precedes rename                                  | The destination stays unchanged by this writer. If reporting cannot prove that boundary, keep the current path uncertain.             | Remove only the proven owned stage through its existing owner. Verify destination identity and retain any failed cleanup outcome.                                                     |
| Rename succeeds, then cancellation, readback failure or loss of the native acknowledgement occurs | New bytes may be visible. No confirmed count for that path without verification and acknowledgement. Earlier confirmed effects stand. | Reopen the destination and compare observation, access and digest with original and candidate. Record what exists. A digest match alone cannot attribute a write or grant completion. |
| A newer external edit is observed after replacement, or a later file changes before its turn      | Preserve the newer edit. Stop subsequent effects on the detected conflict and retain the confirmed prefix.                            | Never restore the batch blindly. Reconcile all affected paths and plan only the remaining eligible work against fresh identities.                                                     |
| All files were acknowledged but cleanup, final freshness or delivery fails                        | Confirmed replacements remain on disk. Overall success is unavailable, including for a lost reply.                                    | Verify actual files and retained output before any retry. A fresh no-op can establish present state only. It cannot turn the prior attempt into a pass.                               |

Use controlled barriers immediately before and after the rename and between readback, native acknowledgement and terminal delivery.
Run both orderings for each relevant pair.
Observe actual replacement counts and file bytes independently of return values.
The existing writer cannot promise atomic comparison against an arbitrary substitution between its final observation and rename.
Do not claim batch atomicity, crash durability or cross-process serialization.
If that unsupported guarantee becomes necessary, stop the affected design and return the changed requirement to its owner.

#### Whole-repository eligibility for both transforms

Use the existing complete retained repository execution once.
Avoid a CLI loop that starts a full check for each file.
Separate inventory membership from operation-specific rewrite eligibility in [repository rewrite selection](../../src/repository-rewrite.js).

1. Apply ordinary discovery, exclusions, provider and required-output rules.
   Preserve all binding repository checks.
   An incomplete inventory or unknown permission is an error, never a skip.
2. Select eligible physical JSON documents under the existing policy, Git, ownership and replacement controls.
   Report known ineligible members by reason.
   Keep locks, producer-owned and protected inputs, framing-owned streams and nonphysical sources untouched.
3. For NFC, filter out `normalization: "preserve"` and documents with protected NFC exemptions before passing candidates to [native normalization](../../src/native-normalization.js).
   A preserved document can still qualify for presentation-only formatting.
   Replace the current unconditional normalization refusal during enumeration with the explicit-versus-discovered decision.
   An explicitly named ineligible peer still refuses the batch.
4. Calculate and validate every eligible candidate before any replacement.
   Do not silently drop malformed eligible sources, key collisions, quota failures or stale observations.
   A collision in the last eligible document blocks all writes.
   An otherwise complete operation with zero eligible targets reports an explicit no-op, with skip counts.
   This never overrides an empty-inventory or policy refusal.
5. In preview, identify the affected paths and key or value changes without exposing full data.
   Explain that NFC can alter exact string identity and external references.
   Recheck before writing.
   Retain the same partial-write recovery and policy-last rules.
   Repeat both operations separately on their own result to demonstrate idempotence.

### DEC-008 · Resource and diagnostic limits

Let B be the selected input bytes, C candidate bytes, K selected members, P applicable policy and ownership data, G Git metadata work and U unrelated source bytes.
Measure the cold bootstrap, repeated rechecks, provider calls, native captures, temporary payload and metadata high-water marks, and output separately.
Selected processing must not enumerate or parse U. Metadata and policy cost need not be constant.
An existing fresh check over every member before each replacement could cost up to K passes over B. Keep required checks, measure the growth and optimize only where independent proof permits it.
Whole-repository preflight retains its full cost when requested.

Preserve resource control aggregation over the entire invocation.
Splitting a request cannot reset quotas, deadline, cancellation, diagnostics or final responsibility.
No new universal storage cap or size-based exemption.
Show which stage and limit refused the operation, how many files were confirmed written and where to retry.
Use process-local controls in trials.
A selected input may itself spill.
No evidence of success follows from disk space returning after a run.

#### Cold and repeated operation

[The component loader](../../src/installed-component.js) memoizes a promise in the current process.
The CLI starts a new process per invocation.
A repeated SDK call can reuse the loaded component.
Neither case justifies reusing policy, input observations or a previous scope decision.
Run each cold scenario from an untouched fixture.
Then, in one long-lived process, close the first session, create or change the policy, replace an input and open a fresh session with the same root.
Vary one fact per trial.
A newly protected file must refuse.
An untouched eligible peer must still work.
Repeat in the reverse policy order.
Start a new process for a different package or native binary.
Record which installed files the reader actually loaded.
Use a failing first load as a separate case.
Do not promise that retrying a memoized rejection reloads the package.

## Evidence for the design

Research and source inspection on 14 December 2026 covered file operands and policy context, explicit effects, machine streams and command status, exclusions and path ownership, dependency selection and breaking changes.
These are engineering choices for this tool.
Other tools do not define its guarantees.

| Question and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Decision for JSON Quality                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Prettier file patterns](https://prettier.io/docs/cli#file-patterns), [configuration](https://prettier.io/docs/configuration), [Biome format](https://biomejs.dev/reference/cli/#biome-format) and [Ruff format](https://docs.astral.sh/ruff/formatter/) distinguish paths from broad requests. [dotnet format](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-format) illustrates a project-first tool with a separate inclusion filter.                          | Make the ordinary file case local. Preserve the project-first capability explicitly. Keep literal matching, the established root rule and no implicit glob expansion.                                                                                                           |
| [Ruff exclusions](https://docs.astral.sh/ruff/settings/#force-exclude) make explicit requests a deliberate choice. [ESLint preview](https://eslint.org/docs/latest/use/command-line-interface#--fix-dry-run) applies fix logic without saving. [CLI Guidelines](https://clig.dev/) cover help, stdin, clear errors and predictable output.                                                                                                                                     | Use the same candidate decision for preview and write. Keep the product’s deliberate read versus write asymmetry. Explicitly name the protected source and explain how to verify it. Preserve an explicit stdin flag and byte-clean stdout.                                     |
| [Node argument tokens](https://nodejs.org/api/util.html#utilparseargsconfig), [npm exec](https://docs.npmjs.com/cli/v11/commands/npm-exec/) and [npm run](https://docs.npmjs.com/cli/v11/commands/npm-run/) distinguish token boundaries and package-root execution.                                                                                                                                                                                                           | Keep `node:util`. Admit negative options selectively. Test direct binary, package script and adapter forwarding. Document the two different separators in `npm run check:json -- -- A.json` for a script that permits selection.                                                |
| [Git literal pathspecs](https://git-scm.com/docs/git), [index membership](https://git-scm.com/docs/git-ls-files), [root discovery](https://git-scm.com/docs/git-rev-parse) and [ignore semantics](https://git-scm.com/docs/git-check-ignore) have distinct purposes.                                                                                                                                                                                                           | Use exact names and existing bounded process helpers. A tracked file can still be refused by the writer’s ignore policy. Test negation, nested paths and an index spelling different from the filesystem. Avoid a new full-tree Git inventory.                                  |
| [File system operations](https://nodejs.org/api/fs.html), [Node exit handling](https://nodejs.org/api/process.html#processexitcode), [Bash pipelines](https://www.gnu.org/software/bash/manual/html_node/Pipelines.html) and [NDJSON](https://github.com/ndjson/ndjson-spec) explain timing, completion and framing.                                                                                                                                                           | A permission check alone cannot promise replacement. Verify identity at effect time. Preserve backpressure and use awaited output with process exit status. Capture the producer result directly in automation. An interrupted or truncated stream cannot establish completion. |
| [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259.html), [Unicode normalization](https://www.unicode.org/reports/tr15/) and the existing [configuration](../configuration.md) govern different properties. [SemVer](https://semver.org/) calls for a major change for incompatible public APIs.                                                                                                                                                                                | Preserve stricter product fidelity rules and separate normalization. Withdraw obsolete spellings in 2.0.0. Update readers before enabling new writers. Never reinterpret old evidence as a pass under the new contract.                                                         |
| [W3C string matching guidance](https://www.w3.org/TR/charmod-norm/), [JSON Pointer §4](https://www.rfc-editor.org/rfc/rfc6901.html#section-4) and [JSON Canonicalization Scheme §3.1](https://www.rfc-editor.org/rfc/rfc8785.html#section-3.1) distinguish intentional normalization from exact string preservation. [Ruff](https://docs.astral.sh/ruff/linter/#fix-safety) and [Biome](https://biomejs.dev/guides/linter/#unsafe-fixes) distinguish behaviour-changing fixes. | Offer explicit bulk NFC repair. Never normalize as a formatting side effect. A collision-free rename can still break a pointer retained elsewhere. The exact CLI syntax is a product choice.                                                                                    |

### Supply and rights decision

Reuse the installed language and project facilities under their existing distribution terms.
The source declares AGPL-3.0-only.
Preserve SPDX notices and the existing [third-party record](../../THIRD-PARTY-NOTICES.md).
The [runtime matrix](../node-runtime-compatibility.md) sets Node ≥22.13.0 with qualified families 22, 24 and 26 on Windows x64 and Linux x64 glibc.
Producer pins at inspection were Node 26.13.1 and npm 12.2.2.
[Node releases](https://nodejs.org/en/about/previous-releases) listed 26.15.0 as latest LTS at research time.
Do not silently change the matrix to the local tool version.

- Language and package selection used public npm latest metadata, maintainer documentation and the local lock.
  [Commander](https://github.com/tj/commander.js) 15.1.0 and [yargs](https://yargs.js.org/) 18.2.1 were MIT alternatives.
  Both introduce runtime packaging work.
  Neither owns JSON Quality’s typed quotas, input identity, rewrite authority or completion.
  Core parsing already supplies the tokens required.
  No argument library is proposed.
- [Prettier](https://prettier.io/docs/api) 3.10.3, MIT, [jsonc-parser](https://github.com/microsoft/node-jsonc-parser) 3.3.1, MIT, and [Biome](https://biomejs.dev/reference/cli/) 2.6.11, MIT or Apache-2.0, offer useful formatting or edit models.
  None supplies the product’s combined lossless candidate checks, provider policy and guarded physical replacement.
  Keep the in-process writer.
  Use the existing locked Prettier 3.10.1 only where already appropriate as a comparison tool.
  Neither Prettier nor a parse/stringify round trip is an oracle for exact numeric tokens.
- The sibling Markdown Quality command convention already separates named files and full selection.
  Use its examples to test discoverability.
  Its parser and formatter cannot make JSON-specific ownership or NFC decisions.
  Do not copy its code or import another dependency.
  No new third-party materials, service, network calls, telemetry, runtime dependencies or grant of rights are needed.
  Recheck supported versions and rights before any changed supply choice.

## Requirements, assurance and verification

### Route and non-goals

Propose **R2** for a breaking public CLI and event contract, possible source replacement, significant resource use and concurrent changes during preflight.
One incorrect route can falsely certify partial coverage or replace protected content.
Explicitly assess trust boundaries, input limits, availability, private diagnostics, user permissions, interruption, recoverability and the consequences of misreporting package validation scope.
The planned work adds no authentication, external telemetry, paid services or new regulated control.
Reassess the route before adding a new authority or if a downstream controlled assurance decision makes R3 applicable.

The package maintainer owns integration.
The product owner accepts boundaries and the version.
The package maintainer verifies the public provider contract with package-owned fixtures.
The native maintainer owns the census and replacement proof.
Independent reviewers assess selection, input handling, native access and evidence admission through the approved procedures.
Keep required specialist assessments separate.
Freeze the accepted baseline, risk decision, proof obligations, delivery arrangement and digest before implementation.
This plan defines no waiver and does not change the required review provider or timing.

### Handoff assessment

A fresh implementer should be able to reject each superficially plausible result below using this file, the frozen requirements and the matching checkout.
The examples specify behaviour.
Module layout, equivalent batching strategies and internal data structures remain implementation choices.

| A shallow pass could conceal                                           | Independent observation that distinguishes it                                                                                                       | Valid neighbour to retain                                                |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| The CLI filters results after parsing the entire tree.                 | Count unrelated file opens, provider starts and native captures. Fail even if the selected result is correct.                                       | Explicit repository preflight still sees a malformed peer.               |
| A standalone test actually runs in a newly initialized Git repository. | Inspect the target ancestry, root seen by the child and process log. Exercise a genuine no-Git root.                                                | A damaged worktree cannot select the standalone route.                   |
| A preview emits an early change event before a later collision.        | Interrupt or refuse the last peer. Check provisional events, exit, final record and original bytes together.                                        | A collision-free changed preview exits successfully with no replacement. |
| A writer reports zero effect because acknowledgement never arrived.    | Stop after rename. Read the actual destination independently and reconcile the uncertain effect.                                                    | Cancellation observed before rename preserves the original.              |
| The test and reader both import an incomplete expected command list.   | Withhold one required case from both lists in a disposable control. Compare against the independent acceptance cases and actual installed commands. | A legitimate layout-specific lock digest may differ.                     |
| A later run inherits a permissive policy or an earlier release result. | Replace only the policy or candidate archive. Observe the actual writer or evidence reader refuse the stale observation.                            | A new run with matching inputs can complete without an extra approval.   |

When the nominal and deliberately wrong implementations both pass, fix the observation before expanding the suite.
Recheck changed decisions against their current callers at each handoff.
A correct rule with a failed implementation needs repair.
Reopen an owner choice only when the required outcome itself changes.

Keep independent check semantics, Git qualification, public source APIs, JSON dialect support, resource quota meanings and release signing intact.
No new recursive directory CLI syntax, generic formatter backend, replacement of the SDK, automatic provider discovery, global environment changes, or permission to write formerly protected data.
The adjacent releases’ previously accepted exclusion and single-package controls remain binding.

Treat the plan’s examples as a proposed contract.
Before committing a slice, recheck the accepted plan identity, parent, effective policy, public API and test selection.
Record any changed premise beside the affected proof.
No added planning approval is required for an equivalent private implementation.

### Requirements and independent acceptance

| Requirement and owner                                      | Acceptance criterion                                                                                                                                                                                                                                                                                                  | Decision and first proof        |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| REQ-001 · CLI maintainer · one coherent grammar            | AC-001. Every supported call resolves to one mode, including editor and raw input. Retired verbs and incompatible options fail before effects.                                                                                                                                                                        | DEC-001/002/004 · SLICE-002     |
| REQ-002 · API maintainer · preserve complete checks        | AC-002. A selected result cannot satisfy a repository or immutable Git check. Package fixtures prove that supplied obligations are enforced.                                                                                                                                                                          | DEC-003/005 · SLICE-001/002     |
| REQ-003 · Native maintainer · bound selected work          | AC-003. The same eligible selection yields the same candidate and verdict when unrelated documents grow. No unrelated JSON body reads, full traversal or unrelated provider starts.                                                                                                                                   | DEC-006/007/008 · SLICE-001/003 |
| REQ-004 · Writer maintainer · correct replacement          | AC-004. Both transforms support named preview and write in standalone and Git-backed roots and explicit repository-wide preview and write under D3. Preserve their distinct contracts. One refused peer prevents every preflight write. A subsequent interruption preserves confirmed and uncertain effect reporting. | DEC-003/007 · SLICE-003/004     |
| REQ-005 · CLI and event owners · unambiguous results       | AC-005. Help, outcome, terminal scope and exit agree. No accepted stale, incomplete, uncorrelated or falsely upgraded observation.                                                                                                                                                                                    | DEC-004/005 · SLICE-002/003/005 |
| REQ-006 · Package maintainer · consistent public interface | AC-006. No retired CLI invocation survives on a live package path. The installed binaries, types, schema, examples and upgrade guide agree.                                                                                                                                                                           | DEC-001–006 · SLICE-006         |
| REQ-007 · Release custodian · deployable package           | AC-007. The exact candidate passes supported installed and source checks, including negative controls and rollback rehearsal. No unapproved public effect.                                                                                                                                                            | DEC-005/008 · SLICE-006/007     |

### Quality scenarios

P0 denotes a required safety, correctness or compatibility condition.
P1 denotes required measurements or usability evidence.
No historical timing is an SLA.
Use existing test reports, the actual command event stream, process observations and release records as signals.
No new routine logging of document contents.

| ID, priority and owner            | Actor, stimulus and environment                                                                                                                                                                      | Measurable response, proof and failure risk                                                                                                                                                                                                                                                               |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QA-001 · P0 · CLI                 | A developer supplies names, empty argv lists, `--`, `--root=`, duplicate flags, literal brackets, spaces, non-ASCII and leading hyphens on both systems.                                             | Exactly one expected mode or exit 2. Zero widened executions. Context spy observes no work on rejected syntax. Verify both help output and the real CLI against a hand-authored matrix.                                                                                                                   |
| QA-002 · P0 · Policy              | An editor sends a virtual document with and without a root, a raw contract, excluded and protected names, invalid UTF-8, BOM, extra input, JSONL or TTY.                                             | Exact framing and applicable policy. Zero physical target reads for virtual contents, zero replacements, no accidental raw fallback. Test virtual presence and absence separately and capture stdout bytes.                                                                                               |
| QA-003 · P0 · Native              | A caller targets a small file next to unrelated malformed and very large sources. The same policy has a separate linked or dynamic obligation.                                                       | Selected ordinary cases satisfy AC-003. An actual unresolved dependency refuses explicitly. Full mode still detects the broken repository fixture. Fail if passing requires filtering a full result.                                                                                                      |
| QA-004 · P0 · Writer              | Git and filesystem disagree on case, membership, ignores or aliases. A path is excluded, untracked under a protected ancestor, hard-linked, a lockfile or a provider input.                          | No unauthorized replacements. Assert the exact disposition under both modes. Keep a working ordinary tracked and an eligible untracked case. Repeat both named repairs outside Git with Git unavailable. Verify matching previews, protected refusals and zero Git starts. A broken worktree must refuse. |
| QA-005 · P0 · Writer              | A batch has one editable file and one malformed, duplicate-key, protected, semantically changed or NFC-colliding peer. Repeat with the bad peer last.                                                | Zero confirmed writes on preflight refusal. Correct exit 1 versus 2. Paired valid batch changes only intended members, preserves exact supported numbers and strings for format, and is stable on the second application.                                                                                 |
| QA-006 · P0 · Runtime             | An independent actor changes selected bytes, directory entry, permissions, Git state, policy or the absence of a policy during processing. Pause a preview between events.                           | Detect changed material before credit or further dependent effects. Exercise a stale preview followed by a fresh write. Verify unchanged allowed cases and report a late partial replacement honestly.                                                                                                    |
| QA-007 · P0 · Runtime             | Cancel discovery, native capture, staged replacement and terminal delivery. Break a pipe, withhold EOF or refuse cleanup in a disposable fixture.                                                    | Zero false success, no duplicate effect, bounded stop and an attributable outcome. Compare file hashes, stage inventory, signal, terminal and exit. Unknown hard-kill effects stay unknown until inspected.                                                                                               |
| QA-008 · P0 · API maintainer      | Inject a counted provider, missing required output or deliberately changed linked member. Try signed Git qualification, trusted wrapper, direct selection and raw requests.                          | Only a legitimate route produces its specific verdict. No context downgrade or implicit repository scan. Preserve exclusions, original provider and linkage failures, and explicit frozen-source checks.                                                                                                  |
| QA-009 · P0 · Evidence            | Feed a consumer matching and mismatched versions, wrong request IDs, truncated output, early terminals, count inconsistencies and a successful transformed stream piped to a failing sink.           | Reject all invalid combinations. Accept the control. Human filters never change exit or machine evidence. An earlier successful source cannot settle the batch.                                                                                                                                           |
| QA-010 · P1 · Performance         | Repeat identical selected check, preview and write in the controlled size experiment below.                                                                                                          | Attribute cold/warm costs separately. Establish no U-dependent content work. Record unexpected scaling and stop the performance claim if the measurements are inconclusive.                                                                                                                               |
| QA-011 · P0 · Release             | An isolated package test installs each supported packed layout with scripts disabled and no developer dependencies. Run current commands and a rejected retired verb.                                | One package, correct cohort, zero aliases and a usable migration error. Demonstrate the ordinary success, selected refusal, full failure and qualification control on each supported platform.                                                                                                            |
| QA-012 · P1 · Documentation       | A fresh operator follows only root help, command help and the migration guide with a changed-file list, a protected source and an editor pipe.                                                       | Each example has an independently predicted scope, exit and output channel. No unintended writes or hidden widening. Any misclassification blocks documentation acceptance.                                                                                                                               |
| QA-013 · P0 · CLI                 | Run all three verbs with explicit `--all`, omitted selection, shell-expanded empty lists, mixed operands and stdin. Compare bare and explicit repository checks on passing and failing repositories. | Identical effective check coverage and outcomes apart from per-run metadata. Zero unintended writes. Missing transform selection and mixed selectors fail before work. Verify direct, npm and packed CLI calls.                                                                                           |
| QA-014 · P0 · Writer              | In a mixed repository include writable NFC drift, a preserved document, a generated file, a protected lock and a final pair of keys equivalent under NFC.                                            | Count skips and refuse the collision with zero writes. Remove the collision and verify preview matches actual changes, protected bytes remain identical and the next run proposes no further changes. Test equivalent SDK calls and a second run with no eligible files.                                  |
| QA-015 · P0 · Package maintainer  | Reopen the same root under a changed policy in the same process, then repeat through a fresh install and offline reinstall.                                                                          | Observe policy and target identity on each call. Refuse newly protected writes, preserve eligible peers and reject stale installed identities. Record warm and cold results separately.                                                                                                                   |
| QA-016 · P0 · Evidence maintainer | Remove one required command or substitute a different layout, archive or earlier report in an otherwise passing receipt.                                                                             | Independently recompute the expected coverage and observe the actual admission decision. Current credit must fail. Authentic prior evidence keeps only its supported historical use.                                                                                                                      |

### Performance experiment

Use an existing suitable synthetic generator if present.
Otherwise add a small deterministic generator to the package test fixtures and retain its seed, size manifest and generation digest.
Use the [worked example](#worked-example) first.
Do not begin with a large corpus.
Create a roughly 150 KiB writable strict document, an immutable counterpart with a policy pin, an eligible peer, an unrelated invalid document and controlled inventories with approximately 0, 100 MiB and 1 GiB of unrelated JSON.
Vary unrelated file count separately from bytes.
Keep policy, target identity within each fixture, semantics and selected inputs comparable.
Generate locally only for an authorized bounded trial.
Stream setup, run sequentially, check free space through cleanup and discard each spent fixture promptly.
If the large arm cannot run on the available volume, put it on an authorized isolated runner or report it unobserved.

Use a tiny sentinel and a counted input/provider first.
Record target reads and bytes, Git output, traversals, candidate hashes, native retained members, spill high-water and closure, process peak memory, elapsed time, exit, diagnostics and actual writes.
Confirm with an independent file observation or fixture-level input counter and a positive full-route control.
An unrelated fault must be detectable by the control, even if a large full run legitimately reaches its configured limit.
Never relax limits to manufacture a pass.

Compare equivalent scopes, effects and quality expectations.
Capture the old branch’s physical named preflight separately as the original cost.
The old formatter does more work and the old check spelling differs.
A comparison that changes the guarantee can demonstrate a scope change but cannot establish a faster implementation of the same guarantee.
Measure the unchanged full route against its like-for-like predecessor.
Measure the selected route against itself as unrelated data grows.
Use matched fresh roots for writes, separate no-op and changed cases, vary batch size and record environment, repetitions, order and noise.
Use per-command elapsed time, captured bytes per selected input byte, peak temporary bytes per invocation, total body opens, Git metadata bytes, candidate count and actual replacements.
Report setup separately, count failed attempts and include the observed range and median for repeated trials.
For a first bounded check, run the tiny positive and adverse pair once per route, then a repeated same-process call.
Expand to larger arms only after the observer distinguishes them and the scratch budget covers the next arm.
Preserve resource refusals in the denominator.
The hard requirement is zero unrelated captures, provider calls or ordinary application-wide discovery.
Do not demand identical milliseconds or zero scratch.
Freeze the host, native and policy identities, comparison order, repetitions, noise estimate and timing tolerance from the control before testing the candidate.
Any unrelated body read, missed negative control, unexpected effect, missing counter or exhausted resource budget stops the affected comparison.
Preserve the observed reason.
Never report an unavailable measurement as zero.
A repeatable slope with U needs explanation and a scope decision.
Report Git metadata work separately.

## Delivery sequence

The maintainer integrates in dependency order.
Begin each slice with an independently justified failing example, preserve a nearby positive control, implement the smallest complete path and verify it through the actual public package entry point.
Keep shared dispatcher, policy, event and projection edits under one writer.
Independent fixture design, package caller inventory and read-only research may proceed together when authorized.
Paths below predict owners.
Select actual literal paths, native check identities and approved checkpoints against the implementation base.

### Slice entry conditions

Use this table to decide what may proceed once separately authorized.
Record results in the existing task with the final candidate identities.
A proposed check ID in this plan is a label, never a native grant.

| Slice and accountable owner         | Entry and current technical state                                                                                             | First decisive result and consequence                                                                                                                                   |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 001 · Native maintainer             | **Discovery ready.** Freeze the checkout, old behaviour, compiled component identity and disposable fixture limits.           | A bounded selection permits the valid replacement and refuses incomplete membership. A failure holds the dependent writer and identifies the missing native capability. |
| 002 · CLI maintainer                | **Implementation ready for the check grammar** after acceptance. The shared version change waits for 001’s protocol decision. | Installed check distinguishes selected, full, raw and virtual scopes. A retired verb or a narrow result accepted as full blocks integration.                            |
| 003 · Writer maintainer             | **Waiting for 001 and 002.** Require the closed selection experiment and agreed event reader.                                 | Preview A matches independent bytes with zero reads of B. A provider-dependent refusal never widens the request.                                                        |
| 004 · Writer and native maintainers | **Waiting for 003.** Freeze preview results and the expected first effect.                                                    | Writes match the candidate. A lost acknowledgement and a collision exercise opposite sides of the replacement boundary. Stop on misattribution.                         |
| 005 · CLI and event maintainers     | **Waiting for 002** for check and error cases. Transform completion waits for 003 and 004.                                    | Broken sinks and stale or partial terminals cannot yield success. A valid quiet command remains useful.                                                                 |
| 006 · Package maintainer            | **Waiting for 002–005.** Use a frozen candidate archive and the independently expected command cases.                         | Actual installed commands and both layout reports reach their readers. A missing case or false standalone test holds the package.                                       |
| 007 · Release custodian             | **Waiting for 001–006.** Require the full applicable platform results, recovery evidence and independent assurance.           | Check the exact release subject at the final reader. Record any missing lane. Qualification and authorization to publish remain separate.                               |

### SLICE-001 · Demonstrate the selected boundary before changing the CLI

**Trace** — REQ-002/003 → AC-002/003 → QA-003/004/008/010 → DEC-003/006/007/008.

- Use a disposable, package-owned fixture outside the source checkout.
  Record native component manifest, source identity, lane, selected root, effective policy and operation budget before the run.
  Use an independent observer for actual file access, process starts and final state.
  First show the observer can detect a deliberate read of B.
  Run the current named command on a small Git fixture to document the broad path.
  Separately exercise the existing selected check and prove the ordinary eligible file remains readable.
  Start from `tests/cli-context-probe.mjs`, `tests/selected-check.test.js`, `tests/native/repository-rewrite.test.mjs` and the existing orchestration benchmark controls.
  Include an invalid neighbour, an authority claim and a protected dataset.
  Keep the approved native component and unmodified refusal behaviour.
  The harness must be able to observe real content reads and replacements independently of CLI logging.
  Observe what was touched before and after the transform request.
- In an isolated test harness only, use the actual native component, the [source census](../../native/core/source_census.hpp) and the [guarded writer](../../src/guarded-replacement.js).
  Register one physical selection, declare its members, close the inventory, capture and bind retained sources, close delivery, select and bind the actual candidates and request admission.
  Withhold one required binding in a separate trial.
  If the public wrapper prevents this test, retain its refusal and exercise the lowest supported native test seam without weakening production admission.
  Compare the independently frozen requested set with actual delivered membership.
  For a separate trial request two valid files and omit B before registration.
  A complete census for A alone cannot prove A and B were both received.
  The selection owner must reject the mismatch before any write.
  Verify one actual disposable replacement with a positive control.
  A clean native status alone proves neither CLI selection nor publication.
  Compare the same ordinary candidate through full preflight.
  Include a selected fixture where a provider is necessary.
  A zero-byte validator or a mock success cannot establish this path.
- Test whether the root classification and writer can support D1 in the authorized environments.
  Record unavailable lanes explicitly.
  Final standalone CLI and repository SDK claims belong to the relevant delivery slices.
  Include both a local policy and packaged defaults.
  Compare a valid worktree, a submodule, a linked checkout, a nested working directory, an unreadable marker and a Git-backed root with a missing executable.
  On ambiguous classification refuse the physical effect and keep independent read-only work available.
  Use a package-owned context fixture to show that a request incompatible with full-only obligations refuses before provider work.
  Verify the supported Git invocation and hidden metadata costs on Windows and Linux.
  If a necessary authority cannot be identified, keep that path refused and document the full route.
  If even the plain eligible file needs a full inventory, stop the selected writer design for review.
  Keep grammar and read-only work independent.

**Discovery exit.**
Record each claim as observed, refused or unobserved, with the original inputs, actual result, residual gap, owner and next permitted action.
A missing build or platform is distinct from a native incompatibility.
No simulated pass unlocks a dependent claim.
Preserve the smallest reproducer and reconcile disposable destinations, stages and scratch before releasing them.

### SLICE-002 · Deliver a coherent check command and stream contract

**After the accepted grammar. Trace** — REQ-001/002/005 → AC-001/002/005 → QA-001/002/008/009/012/013 → DEC-001–006.

- Change the declaration, discovery, failure parsing, input admission, dispatch, stdin path and main help together.
  Route the three check scopes through existing read-only owners.
  Rename internal check-specific dispatch where its meaning changes.
  Eliminate the legacy verbs, including the string selector in the stdin implementation.
  A refusal message is guidance only.
- Introduce the event/cohort update as one coordinated change to [contract vector](../../schemas/contract-cohort.json), [event schema](../../schemas/event.schema.json), validator generation, SDK types, readers, native cohort identity, packaged proof and working documentation.
  Leave unready write routes unavailable in the internal trial.
  A partial cutover cannot interpret the missing file list as all files.
  If the event shape depends on unresolved native capability, keep the grammar change isolated until the discovery is resolved.
  Update actual executable examples as soon as semantics change.
  Preserve raw-source and public SDK contracts where unaffected.
  No partial candidate may be released.
- Test `tests/cli-entry.test.js`, `tests/cli-flexibility.test.js`, `tests/cli-stdin.test.js`, `tests/cli-contracts.test.js`, `tests/selected-check.test.js`, `tests/repository-exclusions.test.js` and `tests/native/git-qualification.test.mjs`.
  Verify no scope upgrade, exact selector counts, no invalid context invocation and rejection of obsolete names in a real subprocess.
  Prove `check -- --help.json` handles a literal path and `check --` never runs discovery.

### SLICE-003 · Preview a selected format without visiting unrelated bodies

**After SLICE-001/002. Trace** — REQ-003/004/005 → AC-003/004/005 → QA-003–006/008/009/010 → DEC-003/005–008.

- Factor shared candidate preparation and verification from the repository writer.
  Route named format previews through the closed selection.
  Keep full and explicit repository preflight under the current session owner.
  Retain the same exclusion and protection dispositions at both boundaries.
  Reject any ineligible named peer before effects.
  Once selection is public, never route an unimplemented sibling write silently to the old full path.
  Keep this slice internal to the unreleased candidate until SLICE-004.
- Compare exact original and candidate digests, byte lengths and changes with the full route on independently eligible inputs.
  Test 1.00, exponent spelling, escaped keys, duplicate names, protected pins and mixed NFC conditions.
  Validate that preview creates no source staging file and remains provisional until rechecks and cleanup.
  Run the first performance controls.
- Use `tests/native/census.test.mjs`, `tests/native/rewrite-census.test.mjs`, `tests/native/repository-discovery.test.mjs`, `tests/native/formatting.test.mjs` and a proposed `tests/selected-rewrite.test.js`.
  Keep the old implementation only as an external pinned baseline for comparison.

### SLICE-004 · Apply selected repairs and normalize with the same guarantees

**After SLICE-003. Trace** — REQ-003/004 → AC-003/004 → QA-002–008/010/014/015 → DEC-001–003/006–008.

- Deliver the selected format writer and both NFC modes using the same eligibility, transform, candidate and replacement owners.
  Keep changed-candidate access checks on the actual write route.
  Exercise the two named transforms without Git, with Git, and across a change of root classification.
  Exercise a fresh SDK session against the same root after a policy change in the same process, then verify an eligible operation after restoration.
  Cover named transforms with full preflight and both repository-wide transforms under D3.
  Verify selection before access and enforce write-path quotas on the actual eligible set, including when names were not supplied individually.
  Test a decomposed key and its precomposed counterpart together, then separately with an external JSON Pointer containing the original spelling.
  Show why a collision-free edit can still change lookup behaviour.
  Preserve trusted-reader and linked-container replay in the full route.
- Exercise `tests/native/guarded-replacement.test.mjs`, `tests/native/repository-rewrite.test.mjs`, `tests/native/policy-absence-races.test.mjs`, `tests/native/repository-check.test.mjs` and the selected rewrite cases.
  Test real destination access preservation, mixed eligible and refused batches, an injected interruption after one success and an uncertain acknowledgement.
  Test both normalization orders and prove exact membership and effect counts.
- Reconcile candidate bodies, actual files and retained evidence through the public SDK and direct CLI.
  Require no unrelated body capture across all selected operations.
  If a protected path becomes writable or evidence scope expands, stop dependent delivery and preserve the counterexample.

### SLICE-005 · Make errors, progress and terminal delivery reliable

**After SLICE-002 and integrated with SLICE-003/004. Trace** — REQ-001/005 → AC-001/005 → QA-001/002/007/009/012 → DEC-002/004/005/008.

- Finish the human renderer and help projection, semantic validator and both error transports.
  Derive machine mode from the same parsed option tokens used for admission, with a bounded error path for malformed syntax.
  Preserve an unambiguous pre-terminator machine request on rejection.
  Absent or ambiguous delivery cannot be credited.
  On failure, identify the requested scope, stage, responsible rule and safe next action without dumping input bodies.
- Compare normalized stdout, stderr, exit, request IDs, file effects and cleanup in `tests/cli-messages.test.js`, `tests/cli-failure-resources.test.js`, `tests/native/cli-events.test.mjs` and `tests/validators.test.js`.
  Exercise human, quiet, filtered, NDJSON and byte-output routes.
  Include cancellation after provisional records, a short sink and a mocked final cleanup refusal.
  Never retry a failed effect to improve reporting.
- Inspect the selected preview and write under a low applicable resource limit.
  Human and machine failures must remain bounded.
  Include a successful full check and successful immutable qualification so refusal of every route cannot satisfy the trial.

### SLICE-006 · Align package callers, public documentation and installed examples

**After SLICE-002–005. Trace** — REQ-001/002/005/006/007 → AC-001/002/005/006/007 → QA-001/002/008/009/011–016 → DEC-001–008.

- Update JSON Quality’s own live call sites and [public contract examples](#package-release-boundary).
  Include internal scripts, examples, help, installed-consumer probes, TypeScript fixtures and CI assertions.
  Verify `scripts/bench-hotpaths.js`, `scripts/performance-probe.js`, `scripts/consumer-cli-probe.js`, `scripts/consumer-probe.mjs`, `scripts/consumer-types.mts`, `scripts/check-package.js` and related package expectations.
  Audit independently supplied argv lists as well as literal shell commands.
- Use [release-documentation.js](../../scripts/release-documentation.js) and its six templates in `docs/release-templates/`.
  Regenerate the current README, documentation index, consumer, migration, support and release guides through the version owner.
  Remove statements implying unchanged command semantics.
  Keep the two binary names and precise major migration examples.
  Update `CHANGELOG.md`, `docs/cli.md`, `docs/api.md`, `docs/configuration.md`, `docs/resource-limits.md`, `docs/native-protocol.md`, architecture, diagrams, package examples and release checks where affected.
  Regenerate projections through their owners.
  Leave historical plans, original release assets and proof intact.
- Keep `format:json` and `normalize:json` as explicit-mode scripts that forward the selector.
  Never inject `--all` into a script that accepts a filename list.
  Document `npm run format:json -- --all`, `npm run normalize:json -- --all` and `npm run check:json -- --all`.
  Only the check script keeps a repository-wide default with no operands.
  Update package tests and examples that formerly called `session.rewrite("format")` without a selection, including `tests/execution.test.js` and `tests/native/repository-rewrite.test.mjs`.
  Demonstrate a submitted path list, explicit empty list, leading hyphen, virtual editor path and explicit full commands through real npm forwarding.
  A wrapper prepending `--write` must not turn a requested preview into an apply.
  Provide separate preview usage or forward the explicit mode.
  In shell-independent automation pass arrays, capture exit and both streams, and consume the correct final event.
  Never print raw input into CI logs.
- Run the packed candidate against generic package-owned fixtures for a native provider, a linked logical input, a required output and an ordinary standalone document.
  Record candidate identity, command or API call, observed scope, result and omitted obligations.
  These tests must run from the JSON Quality package and its fixtures alone.
  Use the [installed evidence path](#installed-evidence-path) for the actual observation.

**Version and traceability checkpoint.**
Reconcile `schemas/contract-cohort.json`, `schemas/event.schema.json`, `src/generated/events.cjs`, `src/api-types.js`, generated declarations under `types/`, native manifest and component expectations, public schema exports and installed validator probes.
Keep the existing execution and selection scope guards in `src/events.js`.
Extend them to reject a selected writer masquerading as a complete check, counts inconsistent with writes, missing request identity and mixed old and new reason contracts.
Update the independent reader before using the producer’s new event as proof.
Any intermediate candidate must be visibly ineligible for promotion until both sides agree.

### SLICE-007 · Qualify and cut over 2.0.0

**After all earlier slices. Trace** — REQ-001–007 → AC-001–007 → QA-001–016 → DEC-001–008.

- Verify generated schemas, types, packaged version, public examples, support matrices, native identities and release compatibility as one frozen unit.
  Run the approved full checks, native and installed-package suites, matched resource experiment and independently assessed CLI and SDK contract tests on the supported platforms.
  Reject a mixed component set or stale event reader.
- Read [the release runbook](../release-operations.md) against the current candidate.
  Preserve exact tested archives, source provenance and applicable reuse decisions.
  Never silently rerun a missing qualification matrix or transfer coverage between different bytes.
  Require separate authority for live staging, promotion, pushes, or external publication.
- Stop on a changed source, invalid proof, unexplained write, unbounded selected workload, missing required package evidence or release-state ambiguity.
  Keep the last accepted package available.
  Narrow or reverse the unreleased change through normal review.
  If a released command misbehaves, document affected versions, symptoms and safe recovery under the package release procedure.
  Restore already changed source separately from verified originals.
  Never rewrite a published version or use a runtime shim.
  A released incompatible defect requires a new version and migration decision.

## Package release boundary

JSON Quality must be testable and releasable from its own source, supported toolchain, fixtures and packed archive.
No other project needs to be available, upgraded or qualified.

| Package-owned surface    | Evidence required for 2.0.0                                                                                                                                                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Published commands       | Run both installed binaries in a clean fixture. Test named files outside Git, bare and explicit repository checks, both explicit repository-wide transforms, explicit preflight, raw and policy-aware stdin, failure exits and exact output channels. |
| Public provider contract | Use synthetic inputs through the supported SDK. Omit a required output, change a linked document and request a prohibited scope downgrade. Verify each rejection and the corresponding valid case.                                                    |
| Breaking changes         | Document removed verbs, changed named-file behaviour, scope reporting and schema versions. Verify replacement examples directly and keep retired names only in migration guidance, negative cases and historical material.                            |
| Distribution             | Check declarations, schema exports, generated validators, embedded component identities, documentation and tests against the same candidate. Verify supported platforms and package layouts independently.                                            |

### Installed evidence path

**Two roots matter.**
The installed package directory determines the code and embedded component that run.
The data root determines the input policy and Git boundary.
[Minimal installation](../../scripts/consumer-minimal.js) initializes a Git repository.
The labels `root` and `isolated` in [runtime qualification](../../scripts/qualify-runtime.js) describe installation layouts.
Neither establishes standalone data handling.

```text
frozen archive + component identity + default policy digest
    └─ installed root and isolated layouts on each platform
         ├─ existing managed Git fixture → npm forwarding and full verdict
         └─ independent standalone data root → named repair with Git unavailable
                ↓ actual argv, loaded identity, observed result and file effects
         per-layout report → CI admission and release admission
```

1. **Reach the installed child.**
   Preserve the Git fixture.
   In each layout run the resolved installed entry against a separate standalone directory outside every checkout, with a known eligible source and an unrelated malformed document.
   Observe the effective root, program and component identities, exit and target bytes from outside the writer.
   Test Git absent from the child search path and separately count attempted Git starts.
   Do not mask a dependency by creating a repository for this case.
   Exercise direct installed invocation and npm forwarding separately.
   Run the direct Node entry from the standalone working directory with Git unavailable.
   Verify both implicit cwd and explicit data root.
   Run the npm case in the installation fixture and pass the separate data root explicitly.
   Bind the executable and effective target actually reached by each route.
2. **Verify the installed result.** [The package qualifier](../../scripts/qualify-package.js) runs the public export probe, checks archive integrity, runs the minimal CLI and probes again after offline installation.
   Preserve both layout results for the same archive, source, OS, toolchain and default policy.
   Compare the loaded native manifest with its matching archive member.
   The [CLI probe](../../scripts/consumer-cli-probe.js) currently records an npm command list and checks expected cases.
   Keep direct standalone observations separately identifiable.
   Never record a direct child as an npm invocation.
3. **Observe both readers.** [CI collection](../../scripts/ci-command.js) compacts the layout results.
   [Layout validation](../../scripts/consumer-layouts.js) checks matching package identities and distinguishes layout-specific data.
   [CI proof](../../scripts/ci-proof.js) checks the lane.
   [Release qualification](../../scripts/release-qualification-contract.js) verifies the released subject and each layout.
   Make the new proof survive compaction and reach each applicable reader.
   Test each through its actual input boundary, including the preceding legitimate report.
   Missing standalone proof, a substituted archive or platform, or a stale command list must fail current qualification even if the submitting process reported success.
   If a receiving format cannot represent the proof, hold that claim and resolve its version and reader transition before changing the producer.
4. **Preserve authentic history.**
   The layout reader compares reported cases and commands with the maintained CLI probe constants.
   Changing both sides can hide omissions or invalidate a prior report.
   Check the current contract independently of these arrays.
   Use the existing [historical release fixture](../../tests/fixtures/release/qualified-1.0.0.json) only for the historical shape it represents.
   Obtain a genuine 1.0.2 report with its original command list for the predecessor case.
   If unavailable, record that test as unobserved.
   Never fabricate the prior shape from the current producer.
   Keep the historical procedure isolated from current admission.
   A historical reader may report original facts without accepting old command names in the new CLI.

Use the [supported lane policy](../../assets/node-support.json) for actual endpoints and npm versions.
Include the Windows and Ubuntu lanes and both layouts per claimed lane.
A pass in one layout or on the reference Node version cannot certify the others.
No downstream migration, outside project or live publication is required to exercise the package-owned fixture.

## Handoff, proof and recovery

### Verification map

These labels organize evidence in the task.
Reconcile the named tests with the actual base, runner and installed component before launch.
The test names are not claims of successful execution.

| Check and slices               | First existing entry points                                                                                                                         | Independent success and refusal                                                                                                                                                        |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CHECK-SELECT · 001, 003, 004   | `tests/selected-check.test.js`, `tests/native/census.test.mjs`, `tests/native/rewrite-census.test.mjs` and the proposed selected rewrite suite      | Exact requested set reaches the actual writer. Omit a peer before registration and again before binding. Both must fail, while one eligible input without unrelated body reads passes. |
| CHECK-CLI · 002, 005, 006      | `tests/cli-entry.test.js`, `tests/cli-flexibility.test.js`, `tests/cli-stdin.test.js` and `tests/cli-context-probe.mjs`                             | Compare independently specified argv, root, factory calls, input reads and scope. Check unknown, retired, empty and conflicting selectors against an ordinary success.                 |
| CHECK-EFFECT · 003–005         | `tests/native/guarded-replacement.test.mjs`, `tests/native/repository-rewrite.test.mjs`, `tests/native/policy-absence-races.test.mjs`               | Count actual destination changes on both sides of rename. Confirm the recoverable prefix and stale-policy refusal. Repeat the valid write and observe zero further replacements.       |
| CHECK-RESULT · 002–005         | `tests/cli-contracts.test.js`, `tests/native/cli-events.test.mjs`, `tests/native/git-qualification.test.mjs`, `tests/cli-failure-resources.test.js` | Read the entire stream and process status. Change only the scope, finality, sink result or ID. A valid source observation alone cannot pass.                                           |
| CHECK-COST · 001, 003–005, 007 | `scripts/bench-orchestration.js`, `tests/native/orchestration-benchmark.test.mjs` and the proposed workload                                         | Use the [performance experiment](#performance-experiment) with a positive counted full read and the same eligible selected result.                                                     |
| CHECK-PACK · 006, 007          | `tests/consumer-minimal.test.js`, `tests/consumer-ci.test.js`, `tests/ci-proof.test.js` and the two installed layout reports                        | Carry a real package result through both readers. Remove a required case or replace its identity. A successful producer must still be rejected.                                        |

For a focused source check once prerequisites are available, the existing test files can be selected explicitly.

```sh
node --test --test-concurrency=1 tests/cli-entry.test.js tests/cli-contracts.test.js tests/cli-stdin.test.js
node --test --test-concurrency=1 tests/native/census.test.mjs tests/native/rewrite-census.test.mjs tests/native/repository-rewrite.test.mjs
node --test --test-concurrency=1 tests/consumer-minimal.test.js tests/consumer-ci.test.js tests/ci-proof.test.js
```

These three selections do not exercise every row.
Select the affected siblings above and preserve any broader due checks.
If the affected selector omits an actual reader, repair the dependency relation and show the corrected selection.
A selection preview cannot stand in for observed execution.

### Maintained entry points

These are proposed verification routes, inspected in [package scripts](../../package.json).
They have not been run as product proof for the proposed change.

- Use the existing affected-test selection and focused `node --test` invocations for the named cases after checking prerequisites, native payloads and side effects.
  Include `npm run test:contracts-and-identity`, the affected native modules and existing positive and negative consumer controls.
  The new cases above extend those suites.
  Compare path admission through the real caller before relying on a unit result.
- Use the maintained projections for validator generation, types, resource schema, version and diagrams.
  Check the actual dependency order in `scripts/build-validators.js`, `scripts/build-types.js`, `scripts/project-resource-limits.js`, `scripts/project-package-version.js` and `scripts/documentation-diagrams.js`.
  Never hand-edit generated output as the source of truth.
  Run `npm run check:source` on synchronized inputs.
  Recheck the package’s own use of `check --root .`.
- Use `npm run benchmark:orchestration` for existing batching controls and add a distinct selection workload.
  Preserve original comparison inputs and the actual timed region.
  The previous performance rounds are useful controls, not evidence for the new route.
- At the appropriate authorized milestone use `npm test`, `npm run test:native` and `npm run qualify:package` as applicable.
  Account for overlap with `check:product` and `check:repository` before scheduling.
  Inspect installation, native build, network and environment effects first.
  Use the supported locked producer, current qualified Node endpoints, both platforms and the actual npm install layouts.
  Include scripts-disabled and optional-dependency-omitted installs without development tooling.
- Keep package verification, independent review, hosted release qualification and authorization to publish separate.
  Record a precise blocker when any required surface cannot run.
  A local success cannot stand in for an unobserved hosted outcome.

### Checkpoints and replan rules

Review the complete accepted change including the first slice commit.
Pin its parent when that is the approved baseline.
Preserve any broader required execution range.
Use all changes since the last comparable review to focus follow-up.
Include introduced regressions, affected consumers and unresolved original obligations.
Do not substitute the final commit for the required range, repeat identical reviews for a better verdict or transfer credit merely because two runs report the same count.

Reassess at the first return of the same failed mechanism.
Compare a working ordinary example and a failing neighbour against the acceptance decision.
If the proposed repair requires a new writer, provider authority, syntax branch, platform promise or assurance claim, establish the need at the public package boundary and revisit only that decision.
Preserve adverse results and the next discriminating observation across handoffs.
Continue independent work.
Do not waive a real defect or turn speculative compatibility into a release gate.

**Repair example.**
Suppose a new selection guard stops the malformed peer from being read, but now rejects an ordinary untracked file.
Reproduce both behaviours before editing.
Check which owner resolved tracking and ignore status.
Preserve the unrelated-file isolation, restore the eligible case and recheck both through the executable.
If the same decision breaks under another spelling or after session reuse, revisit the shared decision rather than adding one exception per fixture.
If a later candidate changes only presentation, retain independent evidence whose actual inputs still match.
Recheck the interface that changed.

Use bounded owned temporary groups for generated fixtures, package copies, runtime trials and trace files.
Retain only the accepted contracts, generator and seed, decisive failures, digests, scoped measurements, replay instructions and required originals in approved custody.
Verify disposal after the last consumer.
Keep customer data, raw payloads and restricted machine paths outside published material.
Never create dependency or runtime directories on a synced drive.

### Release and handoff record

Before source changes, recheck the selected branch, exact base, policy, fixture identities and deployed tools.
Record the approved requirements separately from permission for any irreversible effect.
For each slice retain the first failing observation, positive neighbour, candidate identity, actual receiver outcome, any open obligation and the next permissible action.
Keep command output and user data under the applicable evidence policy.
Link independent results rather than copying full logs into the plan.

If a packed result fails, stop promotion for that subject.
Reconcile what was installed and what the reader accepted before retrying.
Rehearse a return to the last verified package and matching reader using disposable inputs.
Confirm the previous command still works there and that reports cannot cross versions as current credit.
If restoring the earlier environment cannot be demonstrated, record the affected recovery gap and prepare a forward correction.
Package rollback cannot restore user files.

After implementation, provide the base and candidate identities, accepted decision record, scope and exit matrix, candidate-to-file digest comparisons, residual failures, resource measurements, coverage limitations, installed package results, independent assessments and omitted or blocked checks.
Recovery after a lost writer response starts with inspection of the original request and actual destination.
No blind retry or retrospective claim of completion.
