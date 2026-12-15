# Architecture

One C++20 core checks strict JSON and JSONL for both the Node.js API and the standalone executable.
Node callers send bytes through Node-API.
Other hosts use binary frames.
Both paths reach the same grammar and Unicode checks, and the same store retains values in memory or spills them to disk.
Installed resolution verifies the platform's addon, executable and engine for every source size.
The two clients load one private checker library per platform from their own directory.
The addon retains its engine for the Node environment and each live binding.
The executable works without Node.
Separate processes keep their own sessions, quotas and scratch files.

[![Node-API and the framed executable converge on one native checking core and managed value store.](diagrams/checking-paths.svg)](diagrams/checking-paths.svg)

The managed store starts in memory and can transition once to owned disk.
Boost, ICU and SQLite details follow below.
Open the diagram for a full-size view.

## Ownership and lifecycle

`src/sessions.js` acquires the packaged component.
`session-surface.js` exposes scoped capabilities and backpressured events, and `value-session.js` binds references to their owning session.
`native-session.js` supplies serialized bounded exchanges.
Raw native IDs, backend selection and event projection are not public capability-minting interfaces.

The private interface in `native/core/engine_api.hpp` transfers opaque sessions and bounded bytes.
The library owns its allocations and contains C++ exceptions.
`native/core/session.hpp` owns configure, immutable capture, parser/rule progress, value access, census and cleanup.
Boost 1.92 is the strict syntax authority.
ICU 79.1/Unicode 18 owns Unicode operations.
Decimal admission retains raw lexemes and uses exact reasoning before any declared conversion.
Presentation consumes the same parser callbacks and pinned serializer primitives; no scalable path constructs a JavaScript document DOM.

### Memory and scratch ownership

Payload segments, SQLite metadata, decoded/NFC values, pointers, findings, identities, census rows, retained controls and materialization reservations have explicit owners in the managed ledger.
The store starts in memory and can transition once to owned disk.
SQLite backup moves metadata into ordinary pages; payload/range identities remain stable.

A bounded immutable schema template is a separate module-level reserve with private per-session connections.
There is no input-result cache or shared mutable execution database.

Removing admission ceilings preserves the selected runtime controls.
Callers can independently disable runtime controls or remove individual ceilings with `null`.
The 32 MiB working target can still trigger spill.
The 64 KiB frame-body limit and per-session serialization remain in effect.
See [resource limits](resource-limits.md) and the [native protocol](native-protocol.md).
Storage exhaustion, nesting/time limits, cancellation, invalid handles and incomplete source or diagnostic delivery refuse completion.
Independent sessions do not share a checking lane or budget.
The managed target excludes separately owned runtime/loader/OS and consumer allocations; whole-process RSS requires separate measurement.

## Repository composition

`policy-bootstrap.js` checks policy through the same core, reserves object conversion, uses generated validators for local closed schemas and transfers its frozen object charge into the main execution.
Bootstrap and main core lifetimes do not overlap.
Configuration never selects executable provider code or retrieves schemas.

`repository-discovery.js` reconciles streamed Git records and bounded owned-directory walks into the native census.
`repository-source.js` captures and rechecks regular source observations and exact bytes.
The frozen root `exclude` list selects both tracked and untracked paths before body capture.
`repository-selection.js` owns the path and ancestor decision for directory traversal, tracked files, Git objects and repair.
A matched directory is pruned.
Git metadata still accounts for individual tracked omissions.
The legacy untracked-only rule continues to rescue tracked files when the root list does not exclude them.
The core counts checked sources.
The operation separately counts known omissions and directory prunes, then checks for policy-only completion after providers close.

### Reconcile provider sources

`native-provider.js` verifies actual physical authority captures, independent inventory and streamed members.
`logical-provider.js` selects actual frozen container values and transfers their UTF-8 or canonical Base64 bytes through the same core.
`source_census.hpp` independently reconciles membership, identities, provenance, provider minima and completed diagnostic streams.
Required logical pins reselect the actual source pointer/record and compare retained linkage.

`repository-check.js` rechecks source, policy, native authority, Git and directory observations before the sole final repository verdict.
Source terminals alone establish no complete repository claim.
Domain schemas and archive/RDF meaning remain with trusted consumer validators/adapters.

### Select a CLI scope

The CLI admits the command, selector and reporting mode before opening an operational owner.
The repository session owns complete checks and explicit repository preflight.
Named checks and default named repairs use a closed physical selection and its applicable policy.
The selected route establishes membership and freshness for the requested inputs, including policy presence or absence.
It cannot certify unrelated inventory or provider obligations.
A virtual stdin filename selects policy and framing without making the path a physical input or output.

The final command result carries its own scope and request identity.
Repository preflight within a transform is subordinate to the transform outcome.
Candidate checks, replacement status, output delivery and cleanup all contribute to that outcome.

### Qualify immutable Git bytes

`qualification.js` composes a narrower immutable Git source owner: commit/type admission, trusted policy, streamed object-hash verification, native census and events.
It does not create a copied checkout or execute candidate tools, hooks or filters.
Its declared `immutable-git-json` scope does not qualify mutable working bytes.

## Explicit effects

`writers.js` admits finite producer/source transformations before acquisition or body copies.
When `json-layout.js` finds the required whitespace, the native checker verifies presentation and eligibility on the original bytes before the writer returns them.
For changes, the writer measures the UTF-8 layout on admitted input and reserves space for the expansion before allocation.
The native presentation observer and source comparison verify the new layout, member order, values and number spellings.
NFC repair uses native string/key facts and collision preflight.
Producer-owned materialized values have their own declared serialization capability.

`source_rewrites.hpp` indexes selections and actual candidate captures within the same store.
The writer checks every member of the requested batch and every actual candidate before effects.
Repository preflight also checks complete peer contracts and logical dependents, then rechecks discovery and permissions around each rename.
On Windows it additionally resolves actual filesystem spelling so a Git casing alias cannot escape an excluded ancestor.
Native authority protection remains independently enforced in the core.

### Commit a file replacement

`guarded-replacement.js` owns one private sibling stage, partial-write completion, fsync/close, staged-byte identity, original preimage recheck, rename and committed-path verification.
The verified Node addon observes and applies filesystem access metadata for the shared writer.
The writer verifies metadata before and after rename.
Batch admission checks only changed physical destinations.
Source checks and previews need no access-metadata calls.
The policy is replaced last.
Batches are not atomic; failures report confirmed writes and any uncertain path.
Concurrent hostile mutation beyond the declared observation model is outside the replacement guarantee.

## Packaging and verification

`installed-component.js` resolves only the fixed `win32-x64` or `linux-x64` package location.
Missing or mismatched payloads fail; runtime compilation/download and environment-selected binaries are absent.
The component/build manifests bind dependency versions, source/control identities, toolchain and artifact hashes.
`native/build.py` admits pinned producer inputs; `native/stage.py` verifies the exact closed payload before explicit staging.
Git retains the source and `native/production-origins.json`, which pins both production uploads and every component file.
For development, `scripts/restore-native.js` restores the ignored trees from the immutable GitHub Release package or the original prerelease Actions uploads.
The packer verifies the copied trees against those pins before npm creates the self-contained archive.
Consumers need neither a compiler nor global ICU.

`installation.js` and `package-payload.js` retain exact selector, lock, npm-cache/SRI and installed-member verification.
Package binaries have independent finite capabilities; the JSON source-byte admission is not a binary-size ceiling.
Archive members and installed files are hashed incrementally without extraction.
Installer/SDK memory ownership is separate from checker memory accounting.

The producer supports Windows x64 and Linux x64/glibc and stages both source-bound component trees through the same owner.
Hosted Linux production is separate from installed/runtime qualification; a staged binary alone does not establish Linux acceptance.
Node-API compatibility, clean package transport, rights, non-Node supervision and whole-process measurements must be reported for the actual candidate.

### Hosted native production

The [native workflow](https://github.com/Hadden-Industries/json-quality/blob/main/.github/workflows/native.yml) is both manually dispatchable and reusable through `workflow_call`.
It delegates to the existing [native producer](https://github.com/Hadden-Industries/json-quality/blob/main/.github/workflows/native-producer.yml), building Windows x64 on `windows-2025` and Linux x64/glibc on `ubuntu-26.04`.
No local compiler or container runtime is required to obtain those hosted payloads.
Source changes must first be committed and available on GitHub; preparing this route does not publish or dispatch them.

With `run_checks: true`, choose the tests for the evidence you need.

- `full` (default) runs the native suite and the separate sanitizer job.
- `cli-community` exercises the selected CLI behaviors on both platforms.
- `resource-controls` exercises quotas, native metadata transport and the affected regression cases on both platforms.

For build-only payloads, set `run_checks: false` and use `full`.
Unknown profiles and other build-only combinations fail admission.
Packed-consumer and release qualification run separately.

#### Caller and source identity

Calls are restricted to `Hadden-Industries/json-quality` at the same immutable caller/workflow source commit.
The producer explicitly checks out its workflow repository and SHA, verifies HEAD and package identity, then invokes local source-owned actions and the existing builder/staging owners.
Cross-repository callers and different source revisions are refused before checkout or dependency setup.

Use a job-level local `uses: ./.github/workflows/native.yml` with these inputs for same-commit reuse; no arbitrary source-ref or shell-command input is accepted.
GitHub's [job context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#job-context) identifies the reusable workflow's own repository and source revision separately from the caller.

#### Retrieve and stage the component

Each successful platform build retains its exact payload, `component.json`, `build-evidence.json`, rights and notices through the existing evidence uploader.
Artifact names include platform, source SHA, verification scope and attempt; each job summary records its immutable artifact ID, source SHA and source-input digest.

Download by the recorded artifact ID from that run, unpack the existing evidence bundle and supply its exact artifact directory to `native/stage.py --artifacts PATH --replace` only against matching source/control bytes.
The staging owner rechecks hashes and cohort; it refuses mismatches rather than adapting a stale binary.

Build manifests retain their pending qualification status, and a successful upload is transport evidence rather than a runtime verdict.
Hosted execution, artifact retrieval and any later qualification must be reported from the actual run; an unrun workflow supplies no such proof.

## Development controls

The JavaScript identity ESLint plugin is separate from JSON parsing.
ESLint and `@eslint/json` are development dependencies; the latter also supports the immutable finite-v1 test oracle.
The oracle is excluded from npm membership and never selected at runtime.

Dependency-cruiser enforces package declarations, private/runtime boundaries, cycles and foundation direction.
Native npm membership independently closes shipped imports and exports.
The affected selector recognizes `.test.js` and `.test.mjs`, snapshots graph text/resources without native binary bodies, and binds source identity through bounded file hashing.
Unknown or non-import scope selects the full suite.

Strict source JSDoc checking, committed declarations and offline 2020-12 schema projections add package contracts without introducing a second runtime implementation.
CI proof binds the tested merge tree, JSON, schemas, native and generated inputs, frozen runtimes and supported platform contracts.
Each job records its runner image for provenance.
[Main qualification](ci-trust.md#interpret-the-main-observer-result) permits different image builds within a supported platform and reports `FULL_REQUIRED` on uncertainty without automatically running tests.

See [shared authority ownership](centralized-contracts.md), [resource controls](resource-limits.md), [consumer contracts](consumer-guide.md) and [native protocol](native-protocol.md).
Source correctness, independent review, security, hosted/platform qualification, package publication and downstream adoption remain separate evidence classes.
