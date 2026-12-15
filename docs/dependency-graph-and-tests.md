# Dependency graphs and affected tests

Generate a graph to see which modules a change can reach.
Use the affected-test selector when you need an executable test list for a particular baseline.
Both use the reference producer’s locked dependency-cruiser installation and architecture policy.

## Generate a graph

Choose a new directory outside the checkout.
The second command limits the focused view to a specific module.

```sh
npm run generate:dependency-graphs -- --output /absolute/external/new-graph
npm run generate:dependency-graphs -- --output /absolute/external/new-focused-graph --focus src/native-formatting.js
```

The bundle retains the complete native JSON import graph, native Mermaid overview/runtime/test views, optional focus/dependent views, declared process relations and source/lock provenance.
Architecture enforcement and reporting share one graph implementation.
The reports do not execute tests, establish test coverage or prove that unreachable modules are removable.

Existing output directories are refused.
The invoking maintainer owns the bundle and reassesses exploratory copies after their consumers finish.

## Select tests against a baseline

Replace `FULL_COMMIT_SHA` with the full baseline commit ID.
List the proposed tests first.
Use `--shadow` when you also want to run the full inventory and compare outcomes.

```sh
npm run test:affected -- --base FULL_COMMIT_SHA --list
npm run test:affected -- --base FULL_COMMIT_SHA --shadow
```

`--list` and the existing `--dry-run` run no tests.
The ordinary invocation executes complete selected test files, with the full suite as the fallback for uncertainty.

`--shadow` additionally discovers the full test inventory independently and compares stable pass/fail/skip/todo outcomes for the selected tests.
It retains both native outputs and failures; a passing full run cannot erase a failed subset.
Missing outcomes, source drift, runner errors or inconsistent common outcomes fail the operation.
No shadow or other test mode was executed during the 2026-10-18 alignment, by explicit owner instruction.

## Early qualification checks

`check:repository` uses fail-fast ordering: code formatting and Markdown checks run first, followed by JavaScript lint and the remaining source, contract, type and package checks.
Complete JSON source checking also precedes the dependency audit, test suite and installed-package qualification, so JSON formatting findings cannot arrive only after those expensive stages.

The deliberate CI and release workflows run formatting, Markdown and JavaScript lint in their existing admission jobs before expensive jobs fan out.

`check:repository` composes `check:source` and `check:product` for complete local assurance.
CI and release admission run `check:source` before product qualification.
For a fresh build, the hosted producer audits dependencies, runs `test:producer` and freezes the package for runtime consumers.
[Release reuse](ci-trust.md#interpret-the-main-observer-result) checks the original evidence and current audits without repeating the producer or runtime matrix.
Missing evidence stops reuse.
Only an explicit fresh release request starts a new matrix for that release.

Every maintained caller must retain that source gate, and the workflow validator checks the dependency.
Independent expensive jobs remain parallel after admission.
This order reduces wasted work without changing check coverage or acceptance requirements.

After a repair, reuse earlier results only when their relevant source, dependencies, environment and fixture inputs remain unchanged; exact-commit and source-byte evidence still needs its original bindings.

The workflow contract check and installed qualifier also preflight the maintained main-binary CLI commands through the actual argument parser before native work or consumer installation.
The installed CLI runner checks each constructed invocation again before launching npm, so a stale caller cannot evade the inventory preflight.

Successful and quality-failing commands must pass admission; intentional exit-2 cases retain their argument or operational refusal semantics.
This preflight checks command compatibility only; the installed corpus still proves execution, byte preservation, convergence and failure behavior on each selected runtime and platform.

Version synchronization compares parsed JSON structurally, so member order and whitespace alone neither fail its check nor cause rewrites.
It validates the complete projection batch before writing; malformed later inputs cannot permit partial updates.

## Tooling dependency overrides

The [root manifest](https://github.com/Hadden-Industries/json-quality/blob/main/package.json) owns the selected patched `minimatch` overrides for ESLint and `@eslint/config-array`, addressing [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).
The root also owns the override for `readdir-glob`'s matcher and selects a patched `glob` beneath `archiver-utils` for [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4).

These overrides apply to development tooling.
JSON Quality has no required npm runtime dependencies.
Markdown Quality is a root development dependency; the root lockfile freezes its published package and platform dependencies.

Remove each override when its parent dependency admits a patched version and the regenerated complete graph passes `npm run audit:dependencies`.

The major-version replacements retain the caller APIs in use: `Minimatch` construction and matching, and `glob.sync`.
`tests/tooling-globs.test.js` exercises the actual transitive callers, selection/exclusion behavior and local Artifact SDK ZIP construction with exact entry names and bytes.

Run ESLint and the Markdown commands in the [tooling guide](markdown-quality.md) to check their respective repository inputs.
Glob's Windows expansion paths use native separators; ZIP entries must retain portable forward-slash names.
