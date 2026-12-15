# CLI reference

[Install JSON Quality](../README.md#install-and-first-check), then choose what to check.

- [Check files or a repository](#check-a-repository-selected-files-or-stdin)
- [Read from a pipe or editor](#stdin-and-conflicts)
- [Preview or write a repair](#preview-or-write-files)
- [Read machine output](#controls-and-streams) and [interpret exit codes](#exit-status)

## Get help

Run the installed CLI with `npm exec -- json-quality`.
Use command-specific help to see the available flags.

```sh
npm exec -- json-quality --version
npm exec -- json-quality --help
npm exec -- json-quality check --help
npm exec -- json-quality format --help
npm exec -- json-quality normalize --help
npm exec -- json-quality-qualify-git --version
```

Both binaries accept `--version` or `-v` and `--help` or `-h`.
Use help or version on its own, or put help after a main command.
Discovery runs outside Git without loading policy, stdin, the native payload or a trusted context factory.
Running `json-quality` without arguments shows help.
For [Git qualification](#qualify-immutable-git-inputs), supply both roots and both commit IDs.
The command fails if any of the four values is missing.

## Commands and scope

### Check a repository, selected files or stdin

| Invocation                                    | Coverage                                                                                  | Final event          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------- |
| `check` or `check --all`                      | Complete Git repository, including configured inventories, providers and required outputs | `execution-terminal` |
| `check -- A.json B.json`                      | The named physical files and their applicable policy                                      | `selection-terminal` |
| `check --stdin --stdin-filepath A.json`       | One virtual input under root policy                                                       | `selection-terminal` |
| `check --stdin`                               | Raw UTF-8 input under the default source contract                                         | `terminal`           |
| `check --stdin --raw --stdin-filepath A.json` | Raw UTF-8 input with an explicit virtual identity and framing                             | `terminal`           |

```sh
npm exec -- json-quality check --all --root .
npm exec -- json-quality check --root . -- "data/my file.json" --help.json
```

In PowerShell, pass arguments individually and capture the process status immediately.

```powershell
$jsonQualityArgs = @('check', '--root', '.', '--', '.\data\my file.json', '--help.json')
& .\node_modules\.bin\json-quality.cmd @jsonQualityArgs
$jsonQualityExit = $LASTEXITCODE
```

### Preview or write files

Choose both a mode (`--dry-run` or `--write`) and a selection (nonempty literal files or `--all`) for either operation.
A preview computes the actual replacement candidate without modifying source files.

| Invocation                                          | Preflight                                                                   | Possible write targets in write mode |
| --------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------ |
| `format --dry-run -- A.json`                        | Selected files and applicable policy                                        | None                                 |
| `normalize --write -- A.json B.json`                | Selected files and applicable policy                                        | Changed eligible named files         |
| `format --write --preflight=repository -- A.json`   | Complete repository and the actual candidate                                | `A.json`                             |
| `normalize --dry-run --all`                         | Complete repository and all eligible normalization candidates               | None                                 |
| `format --write --all` or `normalize --write --all` | Complete repository and all eligible candidates for the requested operation | Changed eligible files               |

Use `--preflight=repository` when obligations such as providers, linked documents or required outputs must be assessed across the entire repository.
It retains the named files as the only possible write targets.
If the policy declares native providers or protects logical documents with `preserveSourcePresentation`, a named repair cannot establish which containers are independent.
Use repository preflight through the owning provider adapter.
The separate-value spelling `--preflight repository` also works.
`--all` requires a Git repository.

```sh
npm exec -- json-quality format --dry-run --root . -- authored.json
npm exec -- json-quality normalize --write --root . -- authored.json
npm exec -- json-quality format --dry-run --preflight=repository --root . -- authored.json
npm exec -- json-quality normalize --dry-run --all
```

A missing selection, an empty list after `--` or a combination of selectors exits 2 before operational work.
Repository-wide repair always requires `--all`.

For this package's scripts, npm consumes the first `--`.
The second one reaches JSON Quality when used.

```sh
npm run check:json -- --all
npm run format:json -- -- "data/my file.json"
npm run format:json -- --all
npm run normalize:json -- --all
```

These format and normalize scripts apply writes.
For a preview, use the direct command with `--dry-run`.
Wrappers that accept a potentially empty filename list must keep the selector delimiter or stop before invoking JSON Quality.
Pass subprocess arguments as an array when invoking from code.

### Root and path selection

The root defaults to the current directory.
Use `--root R` to choose another root; physical paths are relative to that root.
Package defaults apply when the root policy is absent.
Malformed or inaccessible policy refuses the operation.

Named checks and standalone named repairs use the chosen directory's policy or its observed absence.
Standalone named repairs also work without Git.
For a filesystem repair inside a Git worktree, use that worktree's actual root and supply root-relative paths.
A failed Git inspection alone cannot establish standalone write authority.

Pass literal filenames with or without `--`.
Quote spaces and glob characters, and use `--` for names beginning with a hyphen.
The CLI accepts ordinary leading `./`, and accepts Windows relative separators on Windows.
All words after the first real `--` are operands.
Refusals include absolute or escaping paths, missing or duplicate files, unsupported suffixes, ambiguous aliases and ineligible filesystem objects.
A directory is never a recursive request.

Repository discovery applies the [root exclusion list](configuration.md#exclude-files-and-directories) before opening candidate bytes.
A selected check can still read an explicitly named exclusion.
Excluded, protected or otherwise ineligible named repair targets refuse the batch before writes.
An all-files repair reports ineligible skips separately from discovery exclusions and pruned directories.

Trusted adapters retain a fixed root and their declared provider or required-output obligations.
Use a complete check or a transform with repository preflight for those obligations.
Selected work reports its own observations and leaves unrelated inventory and repository acceptance unassessed.

## Stdin and conflicts

Pass `--stdin` to read raw UTF-8 bytes from a pipe or redirected stream.
Giving `--stdin-filepath` normally selects root policy and supplies virtual identity and framing.
An unnamed stream uses the default raw source contract.
Use `--raw` for a named stream that needs an explicit raw contract or raw framing.
`--contract JSON` requires `--raw`; the contract path and framing must agree with the virtual filename when both are supplied.

Use `--root` on stdin only with a virtual filename and without `--raw`.
A virtual filename never opens or changes that physical file.
Its containment, protection, ownership and expectations still apply to policy-aware use.
An editor repair also refuses a virtual path pinned as a linked document by another source.
When the policy declares native providers or protects logical document presentation, use the owning adapter for repair.
The editor route cannot certify that changing the virtual file would leave those obligations intact.
For a policy-aware edit of `.json-quality.json`, the CLI also checks the proposed bytes as a configuration, including the effective policy after applying defaults.
It verifies that a new session can adopt the candidate with the same invocation overrides and request ID.
If the next policy load would exceed the caller’s limits, no editor bytes are returned.
Normalization cannot change the active policy’s string identities.
Where a Windows filename aliases the policy, both the literal name and the canonical policy name must permit the repair.

Checks accept strict JSON and supported JSONL/NDJSON framing.
Transforms accept one strict JSON document.
Stdin transforms reject filesystem modes and selectors, file operands and NDJSON output.
Checks reject write and preview modes and `--preflight`.
Stdin requests reject an operand terminator.
Discovery flags reject operational arguments.
Unknown or repeated singleton flags, unsupported negations and mixed modes refuse before operational work.

These examples use POSIX shell redirection.
Keep output separate from input.

```sh
npm exec -- json-quality check --stdin --ndjson < input.json
npm exec -- json-quality check --stdin --raw --stdin-filepath input.json --ndjson < input.json
npm exec -- json-quality format --stdin --stdin-filepath authored.json < input.json > formatted.json
npm exec -- json-quality normalize --stdin --raw < input.json > normalized.json
```

### Return transformed bytes on stdout

For an editor, send the original input bytes to `format --stdin --stdin-filepath A.json` or to the corresponding `normalize` command.
Capture both streams and the exit status.
Replace an editor buffer only after the transformed stream completes successfully.
A failed sink may have received a prefix.

## Controls and streams

`--quiet` suppresses routine progress and successes.
Actionable errors and partial-write warnings remain visible.
`--diagnostic-display-level info|warning|error` filters human diagnostics (default `info`).
These are human display controls and conflict with `--ndjson`.

`--request-id ID` supplies bounded correlation.
The capacity and runtime groups accept the documented positive and negative forms.
See [resource controls](resource-limits.md) and contextual help for scalar options, precedence and defaults.

| Mode             | Stdout                    | Stderr                                  |
| ---------------- | ------------------------- | --------------------------------------- |
| Discovery        | Requested help or version | Reporting or argument errors            |
| Human operations | Empty                     | Findings, scope, progress and summary   |
| `--ndjson`       | Closed schema 7 events    | Last-resort diagnostics when applicable |
| Stdin transform  | Transformed UTF-8 bytes   | Human diagnostics                       |

Validate the event schema, matching request ID and requested operation and scope, and check the applicable terminal and process exit before accepting a result.
Wait for delivery and cleanup to complete.
Opening and decisive records carry `operationScope`; its `kind` is `selected-files`, `repository`, `stdin` or `immutable-git-json`.
Policy origin describes the rules applied, separately from the input extent.
Only a complete repository check claims `completeRepositoryCheck`; repository preflight inside a transform is subordinate to the transform's final outcome.

Format and normalization previews end in `format-preview-terminal` and `normalization-preview-terminal` respectively when the operation reaches a completed result.
Writes end in `write-terminal` or `write-failure` when the writer delivers its outcome.
Filesystem transform results identify the operation and report `selectionBasis` as `named` or `all`.
Known counts are decimal strings, including zero.
A candidate `source` identifies its `candidateKind` as `physical` or `logical`.
Physical candidates include the original `sourceSha256`, `sourceByteLength` and a `changed` flag alongside the candidate reference.
Compare hashes and lengths against the preview or the acknowledged destination before accepting an effect.
A completed write reports matching written and changed counts, bounded by the selected count.
A source terminal or successful preflight cannot establish final success.
Reject inconsistent counts, wrong subjects, duplicate or missing finals, trailing events and incomplete delivery.

`source-excluded` identifies an observed file with `path`, `pattern`, `matchedPath` and `tracked`.
`directory-excluded` describes a pruned directory without a tracking claim.
These records carry no source handle or quality verdict.
A repository terminal reports `excludedSourceCount` and `prunedDirectoryCount` separately.
Known tracked files beneath a prune count once; unseen descendants have no count.
`inventoryMemberCount` counts checked sources.
For `--all`, `skippedPathCounts` reports protected, preserved, nonphysical, stream and ignored targets separately.
Add these counts to `selectedPathCount` to account for every checked inventory member.
The bulk `write-preflight` carries `checkedPhysicalSha256` for all physical inputs and `selectedPhysicalSha256` for the eligible originals.
Each digest covers paths in UTF-8 byte order.
For each path, hash the root-relative name, lowercase SHA-256 and decimal byte length in sequence, with a NUL after each field.
Use original source records marked `inputKind: "physical"` for the first digest and the original identities on physical candidate records for the second.
Match those candidate originals to the checked physical records in order.
The digests alone do not prove that every candidate was checked.

An NFC preview’s physical candidate carries `normalizationChangesSha256`.
It commits to every subsequent change for the same path in delivery order.
For each change, hash `sourceByteOffset`, `rawByteLength`, `valueKind`, `pointer`, `decodedByteLength`, `decodedSha256`, `normalizedByteLength` and `normalizedSha256` in that order.
Prefix each UTF-8 field with its decimal byte length and an ASCII colon.
An unchanged candidate uses the SHA-256 of the empty sequence.
When checking the final quality and finding counts, replace each original assessment with its candidate assessment and retain the other originals.
An operational failure identifies the known `stage` and a typed `code`.
Use the confirmed `writtenPathCount` and inspect any `uncertainPath` before deciding whether another operation is safe.

### Exit status

| Exit | Meaning                                                                                                                                                                                                         |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Discovery delivered, the requested check satisfied its contract, a preview was accepted, or a transform completed and its result was delivered                                                                  |
| `1`  | Complete quality or candidate refusal, such as malformed JSON at EOF, an unsafe candidate or a normalization collision                                                                                          |
| `2`  | Invalid grammar or selection, protection, missing inputs, failed authority or policy observation, resource limits, cancellation, stale inputs, incomplete output or cleanup, or operational replacement failure |

A preview can propose changes and still exit 0.
A successful transform can leave findings in another dimension.
A declared expected-negative check can satisfy its contract despite failing intrinsic quality.
Read the terminal's quality and effect fields separately.

A quality refusal before writing reports zero confirmed writes.
A typed write-failure `code` identifies the rule independently of the human `message`.
After a partial failure or lost acknowledgement, inspect confirmed writes, any uncertain path and the actual destination before retrying.
Batches do not automatically roll back.

Capture the producer's status immediately using `$LASTEXITCODE` in PowerShell, or before filtering in Bash.
A downstream command's status cannot certify JSON Quality's result.
Treat an absent terminal after a kill as incomplete.

## Format and NFC

Format preserves decoded strings, exact numeric lexemes and member order.
Normalize repairs eligible NFC string and key spans and preserves other token and presentation bytes.
Resolve NFC collisions explicitly and regenerate producer-owned bytes using their own tools.

A filesystem preview reports the original and proposed file sizes and hashes along with any remaining findings.
A later write rechecks its inputs and authority.
Run a complete `check` when you need repository acceptance after repair.

## Qualify immutable Git inputs

The separate `json-quality-qualify-git` executable checks immutable Git inputs under trusted policy.
Supply the trusted and candidate roots and commit IDs through its help-documented flags or `JSON_QUALITY_TRUSTED_ROOT`, `JSON_QUALITY_CANDIDATE_ROOT`, `JSON_QUALITY_TRUSTED_COMMIT_ID` and `JSON_QUALITY_CANDIDATE_COMMIT_ID`.
Flags take precedence over their corresponding variables.
Verify its final `execution-terminal` and `immutable-git-json` scope.
See [trusted CI](ci-trust.md).
