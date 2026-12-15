# Contributing

JSON Quality provides strict JSON checking, complete owned-file discovery and guarded source repair.
Use [public issues](https://github.com/Hadden-Industries/json-quality/issues) for reproducible defects, questions and feature proposals.
Report suspected vulnerabilities privately through [SECURITY.md](SECURITY.md); community interactions follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development setup

Use the exact producer Node and npm selections in [the runtime policy](docs/node-runtime-compatibility.md) to reproduce CI and release checks.
Local development may use another stable Node/npm pair supported by the locked tools; the repository does not enforce a separate local npm floor.
Edit version selections only in `assets/node-support.json`, then run `npm run sync:node-support` and `npm run check:node-support`.
Consumer compatibility minima and producer tooling requirements are separate contracts.
The policy's compatibility floor, maintained LTS families and explicit advance lanes are qualified independently of the reference producer.

```sh
npm ci --ignore-scripts
npm run restore:native
npm run test:contracts-and-identity
```

Source checkouts need Python and both native components for tests and packaging.
For an unpublished version, supply a process-scoped `GH_TOKEN` with read access to the repository's Actions artifacts.
The [native setup guide](native/README.md#restore-a-source-checkout) covers public releases, offline reuse and stale files.
The published npm package already includes both components.

Markdown tooling is the root `@hadden-industries/markdown-quality` development dependency, installed by the same `npm ci --ignore-scripts` command.
Follow the [Markdown tooling guide](docs/markdown-quality.md); do not add it to the product's runtime dependencies.
Retain native npm lockfiles and inspect dependency changes before accepting them.
The root overrides select `fast-uri` 4.2.3 for Ajv and share the current Prettier with Markdown tooling.
Recheck schema compilation and generated validators when updating the URI resolver.
These overrides govern this checkout; npm consumers resolve Ajv's declared dependency range using their own root manifest and lockfile.

## Changes and verification

Describe the problem, intended behavior and compatibility implications before a substantive change.
Keep unrelated changes separate and use the shared native core, JavaScript session/CLI, configuration and event-contract boundaries.

Preserve independent test expectations for JSON meaning, numeric lexemes, Unicode, complete discovery, protected inputs and guarded writes.
Checking must not write source files; owned spill scratch is a separate effect.
Formatting must not silently normalize data or rewrite producer-owned evidence.

```sh
npm run format:code-and-markdown
npm run check:markdown
npm run check:json
npm run lint:javascript
npm run check:types
npm run check:types:generated
npm run check:public-schemas
npm run check:package-contracts
npm run test:affected -- --base FULL_COMMIT_SHA
```

Use an actual full baseline commit for affected checks; without one, `test:affected` runs the complete JavaScript suite.
Run `npm test` for the complete test inventory.
Use `npm run check:repository` for consolidated assurance on clean committed source; its transported-package checks bind an actual source commit.

Where package contents or public contracts change, include real installed CLI, library, ESLint plugin and schema qualification.
Record commands, results and remaining gaps in the issue, PR or task.
Local tests, hosted platform qualification and downstream acceptance are separate evidence.

For current release references, edit the maintained files in `docs/release-templates/` and run `npm run sync:version`.
`package.json.version` owns the current package and documentation version; historical changelog entries, plans and the contract cohort remain literal.
`docs/release-versions.json.previousVersion` owns the comparison baseline for current release and migration guides.
When preparing a release, update that baseline once, write its dated changes in `CHANGELOG.md`, then synchronize the current guides.
Packing and `check:version` reject stale generated documents.
Release-capable PR CI retains original artifacts and complete recipient evidence so an ordinary merged candidate can be promoted without repeating its qualification.
The release resolver requires reuse by default; fresh qualification needs an explicit `force-fresh` request.

### Choose the formatter for the file type

| File type                                       | Read-only check                 | Write changes                  |
| ----------------------------------------------- | ------------------------------- | ------------------------------ |
| Markdown                                        | `npm run check:markdown`        | `npm run format:markdown`      |
| JavaScript, workflows and other Prettier inputs | `npm run check:code-formatting` | `npm run format:code`          |
| JSON                                            | `npm run check:json`            | `npm run format:json -- --all` |

For Markdown, use semantic sentence lines, preserve literal examples and check physical local links.
The [Markdown tooling guide](docs/markdown-quality.md) shows how to preview a single file.

`run:prettier` defines the generic scope through `.gitignore` and `.prettierignore`.
New workflows under `.github` enter the formatting checks automatically.
`format:code-and-markdown` combines the two formatters.
`check:code-formatting-and-markdown` checks both and runs as part of `check:repository`.

For machine-readable JSON findings, run `npm run check:json:ndjson`.
For a named repair, run `npm run format:json -- -- authored.json` or `npm run normalize:json -- -- authored.json`.
Use `npm run normalize:json -- --all` for repository-wide NFC repair and `npm run check:json -- --all` for an explicit complete check.
The format and normalize scripts apply changes.
To preview, run `npm exec -- json-quality format --dry-run -- authored.json` or the corresponding `normalize` command.
Generic formatting preserves decoded strings.
See [CLI commands and scope](docs/cli.md#commands-and-scope) and the [consumer contract](docs/consumer-guide.md) for current syntax.

### Synchronize generated metadata

Select the candidate in `package.json.version` and run `npm run sync:version`.
Run `npm run check:version` to check the generated lockfile metadata and guides without writing.

Policy input paths and dependency names have their own dependency-cruiser projection: run `sync:policy-inputs` after changing that graph and `check:policy-inputs` to detect drift.
The inventory contains no checksums; runtime fingerprints use actual input bytes and selected runtime dependency declarations, so unrelated package metadata changes require no inventory update.

Historical plans, evidence, published versions and release approvals are independent records and are not version projections.
Review formatting diffs and rerun checks for convergence.

## Submit and qualify a pull request

Develop on a feature branch and open a draft PR into `main`.
Commit/push freely and run useful focused checks while changes accumulate.
Consolidate and format/lint the candidate before requesting broad review; repair reviews should address the changed questions.

Mark the PR **Ready for review** to qualify that exact candidate.
Opening or reopening a ready PR and pushing changes to it also start full checks.
A newer integration cancels superseded checks for the same PR.
While the PR is a draft, acceptance is withheld and the expensive jobs stay idle.

The owner reviews sensitive workflow/test/trust-policy changes and deliberately merges only after `CI / acceptance` succeeds.
CODEOWNERS routes that review without requiring a second maintainer or unattended merge automation.

### After merge or a failed run

The lightweight post-merge observer admits equal-input proof, including JSON, as `REUSED`.
If the observer reports `FULL_REQUIRED`, the main qualification gate fails.
Dispatch **Main qualification** with the full profile on that exact `main` commit.
It will not launch full tests automatically; that dispatch is separate from PR acceptance and fresh source-bound release qualification.

For a classified infrastructure failure, explicitly rerun only affected failed jobs of the same candidate; retained jobs must preserve their authenticated original producing attempts.
Source, policy, dependency or matrix changes require a new qualification of the updated integration.
See [CI trust and recovery](docs/ci-trust.md).

Dependabot proposes root npm and GitHub Actions updates for review, including Markdown tooling dependency updates.
A ready bot PR follows the same trigger policy and provider approval rules as other ready PRs.
Do not retry failed assertions or increase product resource contracts to make CI pass.

## Reports and proposals

For a defect, provide the exact package version or source commit, OS, architecture, Node/npm versions, command, configuration and smallest non-sensitive reproduction.
Include the expected and actual result, exit code and diagnostics, and identify whether checking, inventory, formatting or normalization was used.

For a proposal, explain the use case, alternatives and effects on compatibility, preservation or performance.
Keep credentials, personal data and private JSON out of public reports.

## Command names and effects

Package scripts use `verb:subject[:qualifier]`; npm's standard `test` lifecycle name is the deliberate exception.
Name the actual operation and its scope, and avoid compatibility aliases or claims of broader assurance.
`test:contracts-and-identity` runs the two named test files; `test:affected` selects and runs tests, with read-only planning available through `--list`.
`check:repository` composes the contributor checks and package qualification; hosted platform and release acceptance remain separate.

`benchmark:json-checking` and `benchmark:json-formatting` measure their respective workloads; `benchmark:orchestration` runs both.
The formatting workload also asserts ignore-query batching; timing remains diagnostic without a calibrated performance gate.

`resolve:node-matrix` prints the resolved matrix, and `emit:node-matrix` writes GitHub workflow outputs.
`export:producer-node-and-npm-paths` records the original Node and npm executable paths in the workflow environment before compatibility tests switch Node versions.
These producer tools remain available to package test fixtures while the selected consumer runtime exercises them.

`install:producer-npm` installs npm globally; `install:consumer-npm` installs it under the explicit destination, and `install:producer-dependencies` performs the locked contributor install.

### Release scripts

Release preparation has two distinct entrypoints: `emit:release-matrix` writes the release workflow's matrix output, while `freeze:release-manifest -- DIRECTORY` freezes the already packed family.
`generate:source-dependency-evidence` creates a disposable production install from the source manifest and lock, then produces its dependency, audit and SBOM evidence.
`verify:release-codeql` verifies existing exact-source CodeQL results; it does not launch scans.

`execute:release-action` requires an explicit admitted action and can stage npm publication, archive a GitHub release or promote a release; it has no default action.
These names confer no installation, release or publication authority.

## Licensing and releases

The code is AGPL-3.0-only.
Preserve `LICENSE`, third-party attribution and corresponding source/build materials; do not add an "or later" grant.
The adapted Code of Conduct has separate CC BY-SA 4.0 terms, recorded in [third-party notices](THIRD-PARTY-NOTICES.md).

For the current package and supported platforms, see [support and release](docs/support-and-release.md).
Follow [release operations](docs/release-operations.md) for exact-source qualification, owner decisions, staging, archival and recovery.
A source change or metadata update does not publish a package, promote a release or update consumers.
