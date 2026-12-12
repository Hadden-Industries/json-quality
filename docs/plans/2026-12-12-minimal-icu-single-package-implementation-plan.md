# Adopt minimal ICU and publish one JSON Quality npm package

**HISEW implementation plan · Draft with owner decisions · 12 December 2026**

## Release outcome

Publish `@hadden-industries/json-quality` as one ESM npm archive containing the Windows x64 and glibc Linux x64 builds of the existing C++20 checker.
One install supplies the Node SDK, ESLint entry point, both Node CLIs and a directly launchable standalone executable for each supported host.
Keep the pinned Unicode behaviour, large-input streaming, SQLite spill, guarded writes and non-Node clients.
Reduce installation size and first-use verification cost by linking ICU common code with ICU’s empty data library wherever conformance proves that sufficient.
The terminal install test is a fresh consumer using `--ignore-scripts --omit=optional`, executing real checks and replaying its lock offline.

Use the next available major version, provisionally `2.0.0`.
The public installation verification result and the old platform-package exports require an explicit migration.
The existing JavaScript dependencies continue to resolve through npm.
A single package here means one JSON Quality registry name, one tarball, one integrity value and one publication approval for a given release.
The archive contains two independently authenticated native component sets.
Keep every historical core and companion version available, including both `1.0.2` binaries needed by pinned consumers.
After a qualified stable transition and demonstrated restore, deprecate the old companion versions under a separate owner-approved operation.
Unpublishing any version is excluded from delivery and recovery.

The [owner decisions](#owner-decision-tree) retire the npm command `json-quality-native`, retain both standalone executables and set release limits of 10 MB packed and 20 MB unpacked.
The 25 MB production install including JavaScript dependencies is an optimization target.
The initial experiment covered Windows only.
For this migration, test functionality and performance on Windows x64 and Ubuntu 26.04 x64 with glibc.
Use GitHub Codespaces for all feasible Linux testing, including benchmarks.
Minimize stored files and keep each stopped task Codespace available for reuse for 24 hours.
[DEC-005](#dec-005--qualification-and-performance) separates these comparisons from the mandatory GitHub Actions release records.
No Linux result or unified-package measurement is claimed here.

### Baseline, scope and responsibility

- JSON Quality source `29571e49e727bc89a8ae5afe1a3753af567abdac` on `one-oh-three` still declares `1.0.2`.
  The published tag `v1.0.2` peels to `e1a4a4671e6db94ce64bf76c249a1a2851b2e5e7`.
  Treat the shipped package, the checked-in development binaries and same-compiler diagnostic rebuilds as distinct inputs.
  The planning checkout also had separate Markdown Quality dependency edits in `package.json`, `package-lock.json` and `docs/markdown-quality.md`.
  Reconcile the actual starting tree with its owner before changing those files.
- The design follows the installed HISEW Dev 48 planning method.
  Use the existing implementation checkpoint procedure, verification selection, ownership and recovery controls at implementation entry.
  Before editing production code, establish the accepted exact plan, actual base and applicable route.
  Recheck the affected callers on resume and use the accepted literal paths, check identifiers and dependencies for any engine-tracked arrangement.
  The paths in this plan identify inspected owners and predicted edit sites.
- Proposed R2 covers the binary build, package acquisition and breaking consumer change.
  Record the trust-boundary and availability implications of changing executable selection, verification and registry recovery.
  The release owner evaluates the need for R3 if the change alters who may authorize, attest or restore a release.
  Require independent correctness and platform verification plus specialist assessment of code loading, archive custody, access preservation, rights and release evidence.
  HISEW’s own strict reader and Store have an independent implementation and release owner.
- Treat the Windows experiment, signed source, hosted build, public package verification, consumer adoption and registry effects as separate evidence.
  Each live effect uses the authorization of its existing owner.
  Keep private consumer inputs in isolated, non-synced storage with process-local settings.
  Preserve unrelated work and use the installed commit workflow for authorized commits.
  This plan is a design handoff.

[HISEW engineering principles](https://github.com/Hadden-Industries/software-engineering-workflow/blob/00832fe3e07d2405e2e3a2b74a00a4ed710a71f7/method/engineering-principles.md) · [Cross-cutting contract trace](https://github.com/Hadden-Industries/software-engineering-workflow/blob/00832fe3e07d2405e2e3a2b74a00a4ed710a71f7/method/architecture-and-performance.md#trace-a-cross-cutting-contract) · [Project security and support](../../SECURITY.md) · [Earlier access and consumer decisions](2026-11-29-security-audit-remediation-implementation-plan.md)

## Reproducible starting evidence

The Windows prototype isolated the ICU change by retaining the existing core and Windows companion layout.
It used the same staged ESM core and production JS graph for all arms.
The only changed first-party producer input for the final candidate was `native/CMakeLists.txt`.
The checked-in binaries use MSVC 19.44.35230.0.
The full-data control and the minimal build used MSVC 19.52.37032.0, CMake 4.3.1-msvc1 and release settings.
The test machine ran Windows 11 x64 build 26300 on a Core i9-12900K with Node 26.13.1 and Python 3.15.2.
Diagnostic packing used npm 12.2.3.
The project’s release toolchain is frozen separately.

The 33,558,160-byte `icudt79l.dat` file appeared in full in each Windows baseline binary.
Its SHA-256 was `208a8392975e81a351fd9e3759f7a2c7a5659c97ef258c7a7435e2d9c31a61ce`.
The final prototype contains the ICU stub header in both binaries and zero complete copies of that archive.
It retains ICU common’s compiled Unicode tables and the existing `UDATA_NO_FILES` policy.
The source input SHA-256 was `e6d13c4ee86548fe21b4d6b4f8a31d4d59ed4fae584ad7aec833d9633ba5f6ce` for both full-data builds and `0f7506cd5b189993db214f099611ce6ad7b70c1009b5ceb1cdb9a4ddf9e409e5` for the experimental build.
The prototype’s addon SHA-256 was `1556f929f42e31ba0791f001c87dba965da6f6872fdf91bbe8af7d71c9a68509` and the executable’s was `333c221b649d031c96edfeddfd0f1f0204c6609dd28f1a52f77de171de895c5d`.
These identify the experiment only.
Rebuild both targets from the final source and retain their new origins.

### Size and speed

| Measured bytes              | Checked-in full ICU | Matched full rebuild | Minimal ICU |
| --------------------------- | ------------------: | -------------------: | ----------: |
| Node addon                  |          36,308,480 |           36,316,672 |   2,758,656 |
| Standalone executable       |          36,283,392 |           36,288,512 |   2,730,496 |
| Windows companion tarball   |          29,626,507 |           29,631,904 |   2,790,820 |
| Core plus Windows tarballs  |          29,926,105 |           29,931,502 |   3,090,418 |
| Core plus Windows unpacked  |          74,590,436 |           74,603,748 |   7,487,714 |
| Complete production install |          87,357,683 |           87,370,993 |  20,254,953 |

The core itself was 299,598 bytes compressed and 1,511,506 bytes unpacked.
The measured reduction against the checked-in pair was 89.67% compressed and 76.81% for regular files in the installed production tree, including dependencies, shims and npm metadata.
The final unified tarball will also include the second platform.
If its payload were the same size as the Windows payload, the observed installation would grow from 20.25 MB to about 26.23 MB.
Treat the 25 MB installed objective as an optimization target even if the second payload takes the install above it.
This illustration uses decimal MB.
Measure the real two-platform archive and each production installation before claiming a saving.

| Median elapsed milliseconds                     | Checked-in full ICU | Matched full rebuild | Minimal ICU |
| ----------------------------------------------- | ------------------: | -------------------: | ----------: |
| Fresh CLI, one UTF-8 source                     |              132.88 |               129.58 |       80.97 |
| Component verification, addon cached            |               59.79 |                61.54 |        5.70 |
| Warm SDK check of 32 physical files             |               72.63 |                74.32 |       73.55 |
| Warm multilingual check, 1,008,002 bytes        |               42.40 |                41.04 |       40.76 |
| Warm NFC repair, 49,502 bytes                   |                5.36 |                 5.46 |        5.55 |
| Warm 12 MiB scalar with verified spill          |              279.25 |               257.52 |      254.34 |
| Python process host, one document through close |                8.96 |                 9.26 |        9.37 |

One warm-up preceded 12 measurements per arm, or 24 for standalone launch, in rotating and reversing order.
The CLI launched a new Node process per sample with a warm filesystem.
The warmed tests reused a verified addon and opened fresh sessions.
The minimal CLI was faster in every pair against both controls.
Reading and hashing both local binaries at first use accounts for a plausible large share of that gain.
The matched-control warm medians changed between 1.24% faster and 1.69% slower.
On a 128 MiB scalar the standalone program’s observed peak working sets were 14,020,608, 14,041,088 and 14,004,224 bytes respectively.
Distinguish package footprint from process memory and steady-state throughput.

### Correctness and known limits

Each build passed the same 257 applicable tests in 50 native test files with one POSIX-specific skip on Windows user-profile temporary storage.
The pinned 1,089,359-byte Unicode 18 normalization fixture, SHA-256 `e529ad96f386caf80aad8f67b7d246ce3b583866ebd8b719a095bcf0e573a0d0`, supplied 20,171 rows and 100,855 NFC equations across 40 sessions.
The Python host checked retained bytes at both ends of a 128 MiB scalar after real spill.
The installed SDK matched the full event sequences of 16 fixtures after canonically mapping per-session reference IDs.
Cases included unsafe integers, duplicate and colliding keys, Unicode whitespace, invalid UTF-8 and BOM, combining marks across a 64 KiB boundary, astral and Hangul text, malformed JSON, JSONL and blank records.
Four path collisions exercised Greek final sigma, dotted I, Kelvin sign and supplementary Deseret.
The writer preserved `1.00` and the normalization API refused a key collision.
A fresh, offline, scripts-disabled install of the diagnostic pair passed the public ESM smoke probe.
[Unicode oracle](../../tests/fixtures/unicode/README.md) · [Conformance tests](../../tests/native/unicode-conformance.test.mjs) · [Python transport probe](../../tests/native/stdio_probe.py)

On a second Windows NTFS volume all three arms had the same 11 write-related failures in the CLI, guarded replacement and repository rewrite suites.
The primary access check reported `Replacement access metadata differs.`
The baseline ran all 50 files there and the two final rebuilds repeated the three affected files.
The underlying access-control difference remains unresolved.
Capture each starting and resulting discretionary ACL, owner, group, protection and inheritance with an independent Windows reader.
Classify each refusal against the existing preserve-or-refuse rule, verify staged privacy and final bytes, and investigate a newly refused legitimate write or an incorrect success at the writer owner.
A refused write cannot count as a faster successful rewrite.
The experiment omitted `git-qualification.test.mjs` and `orchestration-benchmark.test.mjs` because they create fixture commits.
Exercise their claims under the applicable repository controls before claiming full qualification.
The registry installation verifier, hosted provenance and unified package were outside this experiment.

### Replay without private scratch

The [Windows evidence appendix](2026-12-12-minimal-icu-windows-evidence.zip) has SHA-256 `4eff0532fefec2ea452d86ed747bcca52ff289f1604092eeefd4079afff1ff63`.
It contains the exact Windows CMake patch, build and component records, pack inventories, consumer manifests and locks, differential fixtures, timing drivers, raw samples and path-redacted TAP reports.
It also records the original kit and member digests.
It contains source and evidence only.
The old local tarball selectors describe diagnostic inputs to rebuild, with immutable observed integrities.
Keep candidate identities separate whenever compiler output differs.

1. Export the recorded source into three ordinary directories named `baseline`, `control` and `stub`.
   Retain the checked-in component for baseline.
   Use the same Windows compiler for both rebuilds.
   Apply the appendix’s `windows-icu-stubdata.patch` to the stub copy.
   The patch’s SHA-256 is `ff9ddf99387b50b299b537bf32350c91787f4baba80a2b14ef6c7b90c9088cef`.
2. Run `node scripts/build-native.js --workspace ABSOLUTE_EXTERNAL_DIRECTORY --jobs 4` in each rebuild copy, passing a distinct existing external directory and the committed dependency digests.
   Stage the returned component in its matching disposable copy using `python native/stage.py --artifacts ABSOLUTE_ARTIFACT_DIRECTORY --replace`.
   The historical build kept the Windows tools archive in the input and notice inventory even though the stub target bypassed data-object generation.
3. Reproduce the common core with `stageCore` in `scripts/package-stage.js` and the prepared development dependencies.
   Pack it once and pack each Windows payload from its own `native/prebuilt/win32-x64` using `npm pack --ignore-scripts --json`.
   Use the appendix’s `REPLAY.md` for the directory layout, graph checks and raw comparisons.
   Recreate the historical 50-file selection with the two exclusions above for baseline comparison only.
4. For the new distribution, adapt the driver to the installed unified layout.
   Compare identical input bytes and full event fields, bind the expected package, component and policy digests separately, and make any unapproved difference or missing measurement fail the comparison.
   Never substitute the prototype binaries into a release.

## Architecture and contract decisions

### DEC-001 · Keep one checker and shrink its data dependency

Keep the existing C++20 checker, the in-process Node-API addon and the framed executable.
Both bindings reach the same bounded session, parser, value store and rule implementation.
The addon additionally implements the filesystem access operations used by guarded writes.
The Python host uses the standalone binary without requiring Node.
The packaging change leaves protocol 5, its 64 KiB frames, correlated requests, pull-based replies, terminal and close acknowledgements, streaming, session ownership, cancellation and backpressure intact.
Keep configuration and source-contract schemas at 4, events at 5, component metadata at 4 and Node-API at 9 wherever the existing shapes still apply.
The independent distribution identity is addressed in DEC-002.
[Current architecture](../architecture.md) · [Native protocol](../native-protocol.md) · [Shared session](../../native/core/session.hpp) · [Node binding](../../native/bindings/node_api.cpp) · [Direct process binding](../../native/bindings/framed_stdio.cpp)

Retain Boost.JSON 1.92.0 for strict grammar, ICU4C 79.1 with Unicode 18.0, SQLite 3.54.1 for indexed retention and spill, and double-conversion 3.4.0 for numeric presentation.
Retain JavaScript runtime dependencies Ajv 8.20.0 and Prettier 3.10.1 and the optional ESLint peer for this comparison.
The generated Ajv validators depend on runtime helpers and the formatter uses both the Prettier API and a bounded CLI `--debug-check` subprocess when output changes.
A standalone-formatter bundle would require its own equivalence evidence.
Keep that work outside the ICU change.
The native engine already avoids a checker process per Node call.
A WASM port or a Python-specific rewrite would introduce separate constraints around SQLite disk spill, large offset handling and operating-system access metadata.
[Dependencies](../../native/dependencies.json) · [Formatter](../../src/native-formatting.js) · [Generated validators](../../scripts/build-validators.js) · [Guarded writes](../../native/bindings/rewrite_access.cpp)

ICU 79.1 was the latest official release observed during planning.
Its common library contains the default NFC data as well as character property and case tables.
The maintained stub supplies the empty data-library symbol.
JSON Quality needs decomposition, combining classes, composition, character categories, root-locale UTF-8 lowercasing and version identity.
Reuse those operations with the existing no-files initialization.
Build the pinned `source/stubdata/stubdata.cpp` once per toolchain as a static target with the same linkage and common headers, and link both bindings against the same common and stub libraries.
On Windows retire the `genccode` data-object path.
On the POSIX producer preserve the verified source archive, PIC, hidden symbols, link isolation, threading and required common-library prerequisites while removing the full data library from both final links.
Prove the final link inputs by inspecting the producer outputs, import tables, actual full-data signature and runtime behaviour with external ICU data unavailable.
The alternative, if an actual required operation fails with the stub, is an independently qualified minimal ICU data package from the official data build tool.
Record the missing operation and exact data dependency before taking that branch.
An unsupported reduced build blocks consolidation on the affected target.
[ICU 79.1 release](https://github.com/unicode-org/icu/releases/tag/release-79.1) · [NFC configuration](https://github.com/unicode-org/icu/blob/release-79.1/icu4c/source/common/normalizer2impl.h#L37) · [ICU data linkage](https://unicode-org.github.io/icu/userguide/icu_data/) · [Data filtering](https://unicode-org.github.io/icu/userguide/icu_data/buildtool.html) · [NFC implementation](../../native/core/unicode_normalization.hpp) · [Path folding](../../native/core/source_census.hpp)

Retire unused Windows producer tooling, archive inputs and generated notice entries together once their last active use is removed.
Keep any notices still due for shipped code.
Check the actual licensed component and toolchain inputs, advisories and rights against the pinned source before adoption.
Keep AGPL-3.0-only, original Unicode and ICU notices, Boost, SQLite dedication, double-conversion and applicable Node notices, corresponding source and build instructions.
Verify full and reduced inventories independently.
The prototype’s original rights/build records identify its inputs and do not clear a production release.
[Third-party notices](../../THIRD-PARTY-NOTICES.md) · [Native producer](../../native/build.py) · [Staging](../../native/stage.py) · [Distribution reconciliation](../../scripts/release-distribution.js)

### DEC-002 · Separate distribution identity from the native protocol

Keep `native/prebuilt/win32-x64/` and `native/prebuilt/linux-x64/` as the proposed fixed, package-relative roots in both development and deployment.
Use one maintained platform table projected from `assets/native-packages.json`.
Each entry names its OS, x64 CPU, Linux glibc condition where applicable, fixed relative directory and executable basename.
Each directory supplies `json-quality.node`, `json-quality-native.exe` or `json-quality-native`, `component.json`, `build-evidence.json`, `notice-inventory.json`, `THIRD-PARTY-NOTICES.txt` and its closed `notices/` inventory.
A root licence covers the project.
Account for each retained upstream licence at its actual path.
Omit the two nested npm manifests and their projections.
Keep the producer scripts, compilers, tests, development graph, logs and plans outside the packed allowlist.

The current cohort is 6.
Use a new cohort, provisionally 7, to distinguish the incompatible installation family for independently deployed readers that use cohort and platform to replace installed copies.
Keep the wire version at 5.
Declare the one-archive layout explicitly in trusted package metadata and bind it to the admitted cohort and a fixed platform map.
Confirm the public registry’s full metadata preserves the declaration before relying on it for proposal discovery.
Regenerate the two production components with the same new control bytes.
Recompute the policy provenance that includes the cohort number and verify every intended identity delta.
Preserve existing configuration, event and wire semantics.
Exercise the old declaration with the old reader, the new declaration with the new reader, and refusal of a mismatched declaration, protocol, schema digest or executable.
[Contract vector](../../schemas/contract-cohort.json) · [Policy identity](../../src/policy-provenance.js) · [Native map](../../assets/native-packages.json) · [Native producer guide](../../native/README.md)

Keep the existing Node CLI names `json-quality` and `json-quality-qualify-git`, public SDK, `./eslint`, TypeScript support and schema exports.
Define a stable public, language-neutral map for non-Node hosts and document both package-relative executable and component paths.
Make that map accessible through an explicit JSON subpath export for Node callers and a fixed file for other hosts.
Update package checks and the exact installed export-count proofs together.
Retire the companion-provided `json-quality-native` npm command in the new major.
Omit its `bin` entry and any replacement shim, PATH search or postinstall hook.
Keep both executable basenames unchanged and migrate direct callers to the verified map.
Preserve existing commands in installs pinned to the old family.
Expose no unvalidated filesystem or environment-selected executable.
A direct host supplies the absolute fresh owned scratch directory, verifies the selected executable and its hello, and supervises the process through close and exit.
[Package projection at the planning baseline](https://github.com/Hadden-Industries/json-quality/blob/29571e49e727bc89a8ae5afe1a3753af567abdac/scripts/project-native-packages.js) · [Package contract checks](../../scripts/check-package.js) · [Host protocol](../native-protocol.md#verify-the-executable-and-cohort)

### DEC-003 · Verify one archive and load only the matching component

Today `src/native-packages.js` resolves an optional package through npm, confines it to the current installation or its exact development link, and compares package versions.
Replace this path for the new layout with a fixed mapping beneath the verified core root.
Reject unsupported platform/CPU/libc combinations, links, junctions, traversal, missing files, duplicate or folded path collisions and substitutions.
Trust the closed mapping in the admitted distribution.
Keep unsupported-host failure explicit.
Preserve the distinct ESLint import path and qualify the host support actually promised.
Use the same relative structure in the source checkout and the package.
Remove the optional dependencies, lockfile links, platform npm projection, companion overrides and old consumer seed workaround in the new path.

Separate the costs of full installation verification from ordinary session startup.

- `verifyJsonQualityInstallation` should verify one exact registry selector or currently admitted exact alias, the root declaration, lockfile v3, the official registry URL and SHA-512 SRI, and every shipped byte against the independently cached package payload.
  Verify both native trees, including the inactive platform, as part of this full proof.
  Preserve no-network, no-extraction verification, bounded streaming, cancellation, private path checks and strict member coverage.
  Count each member and byte once.
  Current defaults include 128 MiB compressed and per member, 512 MiB expanded, 8,192 archive members, 50,000 family files and 256 MiB family bytes.
  Retain the independent controls, deadline and explicit overrides.
  Route a range, an untrusted alias, a local tarball selector, the wrong root, a tampered inactive file and an unlisted nested binary through the real verifier.
  Each must refuse a verified registry result.
- The old `InstallationVerification.native` type reports a package name, version, registry SRI and count for a second archive.
  Replace it with one core coordinate, SRI and total file count and an explicit component inventory keyed by platform, including selected platform, relative prefix, component manifest digest, source input digest and both artifact digests and sizes.
  Treat platform counts as subsets of the total.
  Update the JSDoc type owner, generated declarations, strict readers and examples in the same change.
  Never assign the core SRI to a fictitious companion.
- Ordinary checking resolves only the selected directory.
  Reuse `loadNativeComponent` to verify the component metadata, three control schemas, addon and executable under its current regular-file, identity, size and digest checks before loading.
  Compare the native hello against the expected cohort, source, ICU, Unicode and SQLite contract.
  Preserve shared first acquisition and its failure/retry policy, and private per-session state and budgets.
  Verify each host’s active component once at acquisition within the existing module lifetime.
  Measure first load and warm reuse independently.
  A raw SDK call has a narrower assurance scope than a complete lock-to-installation verification.
- Stage one allowlisted package through `stageCore` and the real packer.
  Update the blanket `native/` exclusion to admit only those two closed payload directories.
  Validate all member names and types before removing the component prefix for reconciliation.
  Enumerate the tar once and independently compare the two prefix-scoped inventories with the native producer originals.
  Reject unexpected roots, mixed generations, unsafe modes, case collisions, missing notices and swapped platform records.
  Remove duplicate root licence copies only after their current code and rights consumers are resolved.
  The runtime dependency list should contain Ajv and Prettier, with ESLint as the existing optional peer.
  Keep both normal and scripts-disabled installs free of compilation and runtime asset downloads.

[Installed owner](../../src/installed-component.js) · [Platform selection](../../src/native-packages.js) · [Component checks](../../src/native-component.js) · [Installation proof](../../src/installation.js) · [Streaming archive reader](../../src/package-payload.js) · [Public types](../../src/api-types.js) · [Limits](../resource-limits.md) · [Core staging](../../scripts/package-stage.js)

**Executable mode is a delivery property.**
Git records the POSIX executable as `100755`.
Today its companion’s `bin` entry causes npm to apply execute bits during packing.
The new archive ships both OS variants, so one unconditional `bin` pointing at a platform binary would select the wrong file on the other host.
Rehearse POSIX packaging in the Ubuntu 26.04 Codespace.
The protected Ubuntu 26.04 Actions producer creates the authoritative release tarball, which every consumer checks by digest.
Require an executable regular input and explicitly preserve its mode through staging.
Inspect both the npm report and the actual tar entry at the new nested path.
Verify mode and a real process handshake from a fresh scripts-disabled install and offline replay on the supported host.
Windows qualification consumes that same frozen archive.
A local pack that loses the mode remains a diagnostic build.
Keep the installed executable usable without a postinstall permission repair.
[Existing mode assertion](../../scripts/release-contract.js) · [Current Windows packing fixture](../../tests/pack.test.js) · [Producer npm’s bin handling](https://github.com/npm/cli/blob/v12.2.2/node_modules/pacote/lib/util/tar-create-options.js)

### DEC-004 · Migrate HISEW and downstream callers before stable exposure

The HISEW source inspected was `81b830868b713149dc3d12789d6582ec317b4e3e`.
Its Python installer fetches the core to inspect the contract, requires both exact optional edges before testing the cohort, and sizes the selected companion before the owner confirms the proposal.
Its offline path also expects a pair.
A package embedding the native bytes changes what that early download contains.
A cohort bump alone cannot make the existing proposal reader understand the new layout.
The existing Store identifies replacement candidates by cohort and platform.
A same-cohort replacement risks displacing an installation still required by another strict reader.
[Installer contract](https://github.com/Hadden-Industries/software-engineering-workflow/blob/81b830868b713149dc3d12789d6582ec317b4e3e/docs/engine-commands.md#json-quality-installation) · [Package selection](https://github.com/Hadden-Industries/software-engineering-workflow/blob/81b830868b713149dc3d12789d6582ec317b4e3e/python/src/hadden_industries_software_engineering_workflow/json_quality_packages.py) · [Installation owner](https://github.com/Hadden-Industries/software-engineering-workflow/blob/81b830868b713149dc3d12789d6582ec317b4e3e/python/src/hadden_industries_software_engineering_workflow/json_quality_installation.py)

Prepare a separately owned HISEW change with the following acceptance path.

1. Make host selection, online proposal, offline proposal, apply, verification, reopen, replacement, recovery and removal understand the two exact layouts.
   Keep the historical pair’s admission rules and original Store records intact.
   A new proposal binds the exact registry name/version, trusted URL, byte length, SRI, layout, cohort, platform, destination and replacement effects.
   Resolve the new layout from checked version metadata without fetching the archive before consent.
   Treat compatibility metadata as provisional until the exact confirmed bytes verify.
   A missing or malformed declaration stops selection of the new layout.
   If a registry representation drops the declaration, use a separately authenticated compatibility mapping or hold that path.
   Never fall through to a legacy core download for an unrecognized new major.
2. On confirmed apply, enforce transfer, aggregate extraction and member limits.
   Verify the exact original tarball, both complete trees, selected manifest and runtime identifiers.
   Publish only a fully verified installation with versioned descriptor, active path, original archive and member identities bound to the Store.
   The standalone host can read the executable directly under the authenticated core tree.
   Reopen the selection through the existing file observation, executable custody, process containment, request correlation, bounded reply and cleanup code.
   Preserve protocol 5, including hostile or truncated replies and explicit cancellation, with no npm or Node prerequisite for Python.
3. Prove a cohort-6 installation remains usable alongside the new generation.
   Exercise strict-mode availability, shared-reader guards, removal eligibility, interrupted apply, damaged originals, restart and rollback under a disposable Store.
   Verify the old client can still use its pre-existing copy and request a known compatible exact version while supported.
   Preserve user settings during the transition.
   Update `json-quality-interface.json`, `json_quality_tool.py`, `json_quality_component.py`, `json_quality_reader.py`, the SQLite consumers and the `prepare:test-json-quality` input collector where their contracts change.
   Prove the final installed command actually ran the admitted executable.
   The offline fixture should exercise one new lock-bound tarball and a retained historical pair.
4. Prove this route with a candidate before publishing a stable SemVer coordinate and deliver the compatible HISEW reader first.
   During transition, record the old-installation path and upgrade instructions for independently deployed older HISEW clients.
   Separate repository preparation and release decisions belong to those maintainers.
   If a public candidate is necessary to qualify the integration, use an explicitly reviewed prerelease under an evaluation tag, then independently qualify the final-version bytes.

[Component reader](https://github.com/Hadden-Industries/software-engineering-workflow/blob/81b830868b713149dc3d12789d6582ec317b4e3e/python/src/hadden_industries_software_engineering_workflow/json_quality_component.py) · [Descriptor owner](https://github.com/Hadden-Industries/software-engineering-workflow/blob/81b830868b713149dc3d12789d6582ec317b4e3e/python/src/hadden_industries_software_engineering_workflow/json_quality_tool.py) · [Fixture acquisition](https://github.com/Hadden-Industries/software-engineering-workflow/blob/81b830868b713149dc3d12789d6582ec317b4e3e/scripts/prepare-json-quality-test-inputs.js)

**Downstream acceptance.**
Ten observed development package roots declare `>=1.0.2` and lock the core and both companion entries to `1.0.2`.
A fresh semver resolution can reach a stable version published under another tag.
Preserve a matching registry lock for the baseline, pin the exact candidate for the rehearsal, and coordinate explicit major ranges or pins for consumers that need to stay on 1.x.
Inspect the actual lock, installed graph, resolved tool/version, package digest, platform, host and configuration at execution.
Use isolated replicas with independently matched input bytes, Git state where relevant, starting permissions and protected sentinels.
Never use a clean old lock as evidence of new runtime coverage.
Keep private repository content and actual local paths out of public evidence.
Use only approved consumer inputs in a remote environment.
Record any missing real consumer coverage separately from synthetic cases.
Reuse the [prior consumer procedure](2026-11-29-security-audit-remediation-implementation-plan.md#slice-007--test-the-installed-candidate-in-the-local-consumer-repositories) with the testing scope in DEC-005 for this migration.

| Consumer                                                  | Real checks to select after refreshing the inventory                                                                                                                                                                                                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| HISEW                                                     | `check:json`, `test:json`, a controlled writer and the independent installed and offline Python flows above. Check the exact strict installation, protocol, cleanup and old-reader coexistence.                                                                                                  |
| Markdown Quality                                          | `check:json`, `test:json`, `lint:json:identity` and `qualify:json:packages`. Cover protected archive members, mandatory generated release manifest/SBOM, format/normalize and generated JSON tooling guidance.                                                                                   |
| OwlAPI                                                    | `check:json`, `test:json`, `lint:json-identity`, JSON-LD provider and protected input tests. Reconcile the lock’s native and package evidence through `acquire:npm-evidence` and `verify:npm-evidence` where adoption is authorized. Keep historical evidence attached to the original versions. |
| WebVOWL and Universal Ontology                            | Exercise the JSON check and repair adapters and ESLint integration. Include WebVOWL’s `test:json` and generated bundle verification, and Universal Ontology’s JSON Quality and identity-rule Jest cases and generated JSON checks.                                                               |
| Agent Skills and the AWS validated-ontology-cache package | Exercise the first project’s `check:json`, source-session and plugin JSON probes and its own file writer. In the nested AWS package use `check:json`, `check:contract-manifest`, contract-authoring tests and a controlled format.                                                               |
| Kaskal Kiĝa, ontology-findings and Personal               | Run each root’s real `check:json` against its selected inventory. Exercise Personal’s inspection, formatting, normalization and identity lint in private scratch.                                                                                                                                |

Refresh other active consumers, worktrees and transitive wrappers before the switch.
Preserve clear attribution between writers owned by JSON Quality and wrappers that replace files themselves.
A consumer on a deliberate old pin remains a legacy compatibility case.
Test rewrites in disposable fixtures only.

### DEC-005 · Qualification and performance

Use the repository’s actual [Node policy](../../assets/node-support.json) and [matrix resolver](../../scripts/node-matrix.js).
The planning matrix has Node `22.13.0`, `22.23.5`, `24.22.3` and `26.13.1` on `windows-2025` and `ubuntu-26.04`, giving eight OS/runtime pairs.
The reference runtime is `26.13.1`, producer npm is `12.2.2` and consumer npm is `11.21.2`.
Freeze the current applicable versions, runner identities, toolchain and exact source tree at qualification.
Exercise root and isolated layouts for every lane against the same physical tarball, including full public export, CLI, ESLint, TypeScript, policy, verification and minimal CLI probes.
Record both the candidate-archive and the subsequent anonymous public registry results.
Use a clean npm cache and script-disabled installation, then offline lock replay.
Include `--omit=optional` success on both supported platforms.
Keep the install-only consumer check, signed source and full release proof separate.

#### Linux testing and release authority

The owner selected **GitHub Codespaces for all feasible Linux tests, including performance**.
The [earlier Windows benchmark restriction](2026-11-29-security-audit-remediation-implementation-plan.md) concerned a different change.
The prototype results in this plan remain Windows-only.
For this migration use real Ubuntu 26.04 x64 with glibc throughout.

- In Codespaces, run the affected Linux build and sanitizer checks, Unicode and path handling, access ACL preservation, cancellation, spill, direct Python transport, process cleanup and comparative benchmarks.
  Include packaging rehearsals, executable mode, fresh installs, SDK and CLI workloads, root and isolated consumers, offline replay, eligible HISEW and downstream checks, and public readback as their inputs become available.
  Use the maintained entry points at the tested revision.
  Inspect transitive selection including `npm test`, `test:native`, `check:product`, `check:repository`, wrappers and affected-test fallback.
  Preserve the two direct Python cases and the 0/8/32/128 MiB [stdio sweep](../../tests/native/stdio.test.mjs).
  Batch only the checks due at the current stage.
- Keep the existing protected Actions jobs that produce or authenticate release inputs, including their required tests.
  The [qualification workflow](../../.github/workflows/qualification.yml) packs on Ubuntu and requires performance reports from the reference producer and each selected runtime lane.
  [Runtime discovery](../../scripts/qualify-runtime.js), the [lane verifier](../../scripts/ci-proof.js) and the [performance contract](../../scripts/performance-contract.js) bind jobs, sources, installed layouts and platform-specific samples to the [CI trust rules](../ci-trust.md).
  Keep these obligations when versioning the package evidence.
  A Codespaces run cannot issue the required Actions job ID, attempt and artifact provenance.
  Keep its results separately attributed and check current HISEW evidence admission before claiming a completed-run witness.
- Reuse applicable evidence for the same claim and inputs.
  Avoid duplicating an entire protected matrix in the Codespace just to reproduce provider records.
  If Codespaces cannot supply a required capability, record the exact limitation and retain the outstanding check.
  Use independently valid existing Ubuntu 26.04 evidence where it covers that check.
  If a check still lacks coverage and cannot run in Codespaces, use a separately authorized Ubuntu 26.04 x64 environment such as a prepared [HISEW VirtualBox guest](https://github.com/Hadden-Industries/software-engineering-workflow/blob/81b830868b713149dc3d12789d6582ec317b4e3e/method/verification-procedures.md#linux-testing-with-virtualbox).
  Record why, qualify the substitute and repeat the entire affected comparison there.
  This plan authorizes no additional paid capacity, remote uploads or changes to host virtualization.
  Never infer a Linux pass from Windows, omit a measurement, or weaken the hosted gate to accommodate a missing environment.

#### Operating one small Codespace

Adapt the [HISEW Codespaces procedure](https://github.com/Hadden-Industries/software-engineering-workflow/blob/81b830868b713149dc3d12789d6582ec317b4e3e/docs/qualification/linux-uninstall-codespaces.md#create-or-resume-the-environment) for this repository.
Earlier Linux workers reused an identified machine, removed spent test copies, exported results and verified shutdown.
In one [capacity incident](https://github.com/Hadden-Industries/software-engineering-workflow/blob/81b830868b713149dc3d12789d6582ec317b4e3e/docs/qualification/linux-uninstall-codespaces.md#L422), about 118 MiB remained for a fixture needing roughly 450 MiB.
Those values describe that machine only.
Budget local disk and account storage independently.
[GitHub measures storage over time](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces), including files, prebuilds and custom base images.
A [stopped Codespace still uses storage](https://docs.github.com/en/codespaces/developing-in-a-codespace/stopping-and-starting-a-codespace).

1. **Prepare on Windows.**
   Freeze the revision, approved inputs, checks, expected outputs and export destination first.
   Check the paying account’s [remaining allowance and spending controls](https://docs.github.com/en/codespaces/troubleshooting/troubleshooting-included-usage) and estimate peak live bytes and time retained, including the base image where charged.
   Budget for the retained files over the full 24-hour reuse window after shutdown.
   Convert estimated GB-hours across all phases to GB-months before comparing with the remaining allowance.
   Reclaiming files reduces future usage and leaves accrued charges unchanged.
   Stay within the existing authorization for compute, storage and remote source access.
   Inspect `gh codespace list --repo Hadden-Industries/json-quality --json name,owner,repository,state,machineName,gitStatus,lastUsedAt` before connecting.
   Within the 24-hour window, reuse the eligible, unoccupied task machine by its exact provider name.
   Repeat the environment, source and capacity checks on every resume.
   Leave other machines, profiles and pending evidence alone.
2. **Select the smallest suitable environment.**
   Prefer the default image only if its actual environment meets the Ubuntu requirement.
   Otherwise supply a lean, digest-pinned Ubuntu 26.04 x64 [dev container](https://docs.github.com/en/codespaces/setting-up-your-project-for-codespaces/adding-a-dev-container-configuration/introduction-to-dev-containers) with the required native tools, Python, Node and npm.
   Add a repository-specific opt-in recipe if needed, provision tools once and keep tests manual.
   Avoid prebuilds, nested images and extra toolchains.
   For a new machine use [`gh codespace create`](https://cli.github.com/manual/gh_codespace_create) with `--repo Hadden-Industries/json-quality`, the approved existing branch, the selected `--devcontainer-path` when needed and the chosen `--machine`.
   Set `--idle-timeout 10m --retention-period 24h` for that machine.
   Verify the effective retention and record any shorter provider limit.
   Keep the setup in the repository so workers can recreate the environment after expiry.
   Use `gh codespace ssh --codespace NAME` only when ready because it can resume compute.
3. **Prove suitability before building.**
   Verify `/etc/os-release`, `uname -m`, glibc, kernel, available CPU and memory limits, tools, working filesystem and process observation inside the test environment.
   Check `git rev-parse HEAD`, tree, clean status, lock and input hashes against the intended source.
   Use the existing checkout and the smallest verified delta or artifact permitted for transport.
   Never transfer workstation credentials, private profiles or unrelated repositories.
   Launch a known component, perform an NFC repair, verify real ACL preservation, exercise the standalone handshake and capture a complete process-group observation before scaling up.
   A missing capability leaves the corresponding claim open.
4. **Control peak disk use.**
   Check free bytes and inodes with `df -B1` and `df -i` on the checkout, build, temporary and install volumes.
   Measure owned directories with `du` before and after each large phase and sample free space during expansion and spill, outside measured benchmark intervals.
   Include simultaneous downloads, extraction, object files, binaries, clean npm caches, offline replay, test fixtures, scratch, logs and export headroom in the estimate.
   Require space for the next phase and safe recovery before starting it.
   Build control, minimal and sanitizer variants serially using the [native producer](../../native/README.md) with `--jobs 2` initially and digest-checked `--archive` or `--reuse-source` inputs where useful.
   Once required evidence is safe, release each spent build tree before building the next variant.
   Keep only the verified payloads needed simultaneously for comparison.
   Finish each consumer’s clean install and offline replay before reclaiming its tree.
   Share no writable cache between independent clean-install proofs.
   On pressure, stop expansion, export evidence and reclaim only disposable run-owned files under the applicable cleanup rules.
   Same-volume Trash still occupies disk.
   Recheck capacity and leave the check open if it still cannot fit.
5. **Export and stop.**
   After each batch, copy the compact reports, raw samples, failures, input and artifact digests, environment, disk observations and any unique required originals to the designated external evidence location.
   Use `gh codespace cp --codespace NAME remote:PATH DESTINATION` or the existing approved transfer and verify the inventory and hashes at the destination before disposal.
   Remove spent task files after export and retain only the setup needed for reuse and any unresolved evidence.
   On success, cancellation or error, explicitly run `gh codespace stop --codespace NAME` for the task machine and confirm `Shutdown` with a fresh listing.
   Record the machine name, stop time, reuse deadline, retained storage and owner for the next worker.
   Allow [automatic deletion](https://docs.github.com/en/codespaces/setting-your-user-preferences/configuring-automatic-deletion-of-your-codespaces) after 24 hours of inactivity following shutdown.
   Resume only for actual testing.
   If export fails, protect the outstanding data off-machine before expiry and record any missing evidence.
   Never delete a shared or pre-existing Codespace as part of this procedure.

#### Paired release comparison on each operating system

Measure an installed current native baseline, a same-source full-data control where necessary to isolate compiler changes, the minimal build and the exact unified archive.
Use the production entry points and identical dependency and policy inputs.
Compare one fresh CLI, the actual repeated component verifier, 32 selected physical files, a 1,008,002-byte multilingual source, 49,502-byte NFC repair, a 12 MiB spill under a 16 MiB managed limit and the standalone process through close.
Run one warm-up, rotate and reverse order across at least the 12 exploratory samples per arm and 24 standalone samples, capture failures and report the full distribution, paired effects and uncertainty.
Repeat only an inconclusive comparison under an explicit bounded design.

Keep all arms of a comparison on the same uninterrupted machine, runtime, filesystem and workload.
On Ubuntu record the Codespace machine type, image identity, effective CPU quota, memory limit, throttling and relevant competing work.
Time inside the environment.
Exclude provisioning, SSH, evidence transfers and compilation from execution timings.
Include the complete product operation, required close and cleanup in its normal scope.
Invalidate and repeat the affected paired block after a resume, resource change, lost observation or competing build.
Keep Windows, Codespaces and Actions results separate.
A single-candidate hosted performance receipt cannot establish a speedup over the baseline.

For paired source orchestration use the existing `--baseline` mode with a plain baseline clone and the same fixture hash.
Limit that extra checkout to this phase and keep its two-variant report separate from the single-candidate release receipt and installed-package comparison.
Run the existing 30-file check and 50-file format workloads with five repetitions each and `--assert-batching` on format, preserving the required producer and runtime reports.
Retain wall time, work counts, native identity and quiescence through cleanup for every sample including warm-up.
Windows reports peak Job Object commit and Linux samples process-group RSS every 10 ms.
Compare each metric within its own platform.
Require identical successful work and distinguish an invalid run from a real product refusal.
Require smaller downloads and installations and a reproducible fresh-start benefit on each supported platform.
A repeatable material regression in representative warm operations, memory exhaustion, changed outputs or missing verification holds promotion.
Keep exploratory timing conclusions distinct from the existing structural CI assertions.
[Orchestration benchmarks](../javascript-performance.md) · [Process and batching harness](../../scripts/bench-orchestration.js)

#### Size acceptance

| Measure                          | Acceptance                       | Evidence                                                                                                                                                                         |
| -------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compressed archive               | At most 10,000,000 bytes         | Actual length of the final `.tgz`, bound to the reviewed SHA-512 SRI and SHA-256.                                                                                                |
| Unpacked archive                 | At most 20,000,000 bytes         | Sum of all regular member lengths including both payload trees, reconciled with the npm inventory and independent unpacked file census.                                          |
| Complete production installation | Aim for 25,000,000 bytes or less | Sum of regular file lengths in each clean production install, including transitive dependencies, npm metadata and shims, without following links or counting the external cache. |

Enforce the first two limits on the single two-platform archive before staging and verify the same bytes at public readback.
Accept equality and reject one byte over either ceiling independently.
An installation above the target calls for a recorded breakdown and optimization review and can still ship.
Report both binary pairs separately and compare like-for-like setups with any transitive differences listed.
Keep independent defensive extraction limits intact.
The ordinary session verifies only the selected pair, while the full verifier streams the entire inventory with bounded memory.

### DEC-006 · Version the release pipeline from producer through restoration

Today the source has two `file:` optional dependencies.
Packing projects exact registry dependencies into the core and writes a three-archive provenance record.
Release verification joins one registry package per native platform to the original build evidence.
The installation, audit, CI, signed journal and historical consumers assume that membership independently.
Give each record a trusted schema discriminator and one authoritative list of expected npm subjects.
The platform table owns the two component identities.
Treat the two counts independently throughout production and verification.

| Boundary                           | Required change                                                                                                                                                                                                                                                                                                    | Refused input to carry through the final consumer                                                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source and stage                   | Retire the platform npm projection, replace its checked-in manifest assumptions in the stage and version sync, and freeze one clean source, lock, tarball, SRI, SHA-256, modes and complete file census. Capture both component origins and their prefixes.                                                        | A source development link or two legacy archives substituted for the unified archive.                                                                                                    |
| Manifest and reuse                 | Retain readers for schema 2 and the current fresh 3 and promoted 4. Propose 5 for the new fresh contract and 6 for its equal-tree promotion, with a new distribution record. Check availability of those numbers when implementing. The release type dictates exact record shapes.                                 | An old record with a missing companion, mixed old/new receipt fields, an extra release package, or a promoted manifest whose reconstructed original differs.                             |
| Build proof and inventory          | Key the two native records by exact platform and prefix under the one package digest. Record producer run, attempt, controller, job, artifact ID, digest, source inventory, compiler, linked inputs, output filenames, notices and hashes for each.                                                                | Swapped component directories, same-source but different artifact, missing notice, wrong source cohort, duplicate prefix, foreign compiler output or concealed execute-bit loss.         |
| Consumer evidence                  | Version the root, isolated, minimal CLI, registry and aggregate receipts together. Show matching core identity, observed selected component, both payload inventories, and actual environment. Bind public signature/provenance to one npm subject. Reconcile native material separately in the distribution SBOM. | A valid signature for an unrelated old companion, an unverified second payload, duplicate package count, or approval of a consumer missing a required platform job.                      |
| Staging, recovery and availability | Use one stage intent, one stage result, one original npm package and one reviewed approval for the new layout. Bind the protected source and exact original request through publication, archive, tag transitions and completion.                                                                                  | A single current request classified as an incomplete family, a legacy core continuation presented as a fresh single-package request, or an unknown effect replayed on an ambiguous read. |
| Legacy restoration                 | Retain historical readers for the original signed family, prior labels, archived material, approvals and completed checkpoints. Allow a fresh scoped rollback to the verified pre-cutover core and its exact original companion bytes.                                                                             | Reinterpreting an old approval as authority over new bytes or changing unrelated companion tags to repair the core.                                                                      |

**Build and release authority.**
The existing native source inventory includes build controls, all selected C++ sources, the configuration and source-contract schemas and the cohort bytes.
Keep the Python and JavaScript inventories independently checked against each other.
A change to the shared input digest requires both builds.
The current `native/production-origins.json` describes run `42313255657`, attempt 1, for controller `2d7b147347efe1b0f0db7b8ce1213799465f4009`.
The checked-in Linux build evidence also identifies a local continuation.
Verify each candidate against its own authenticated hosted member originals, including build evidence.
A recorded origin alone cannot establish equivalence.
The hosted native producer verifies both source-bound component sets and the staging step verifies the copied files, publishing each component manifest last.
A build or staging interruption must leave the previous complete candidate usable or the affected source ineligible for packing.
Assemble only after all inputs and schemas have their final identities.
Retain the original qualification and controller distinction on a permitted equal-tree merge, including ordered parents, original provider job evidence and the frozen producer archive.
A stale or contradictory reuse attempt stops before the next effect.
Use the maintained fresh-qualification route when deliberately selected.
[Producer origins](../../native/production-origins.json) · [Manifest contract](../../schemas/release-manifest.schema.json) · [Release preparation](../../scripts/release-prepare.js) · [Reuse](../../scripts/release-reuse.js) · [Promotion proof](../../scripts/release-promotion-evidence.js)

**Provider ordering.**
Retain existing review of SemVer, security, rights and retention.
Verify the exact source tag, protected main controller, approved review digest, pending-stage observation, writer reservation and previous effect records before the first write.
Keep the stage-only npm trust boundary and separate approval by the owner with 2FA after private staged-tarball SHA-256 and SHA-512 comparison.
The new stage replaces the current `natives` then `core` dispatch pair with one attempt for the core.
Move the NFC and numeric-lexeme check now performed by `qualify-native-stage.js` into real public registry qualification, alongside a verified standalone exchange and the full supported host matrix.
Preserve separate public verification, acceptance, immutable GitHub archival, label promotion and independent read-only completion.
The current JSON Quality channel default is `pilot`.
An explicit `latest` operation still requires its reviewed channel and established prerequisites.
Keep a public prerelease distinct from a stable coordinate under an evaluation tag.
Never relabel a prerelease tarball as a different version.
[Operator workflow](../release-operations.md) · [Staging](../../.github/workflows/stage-release.yml) · [Public qualification](../../.github/workflows/release-registry.yml) · [Release asset construction](../../scripts/release-assets.js)

**Interruption and history.**
Reconcile any outstanding three-member writer, pending approval or ambiguous original against its original contract before activating the new writer.
Persist intent before submission and record the authenticated run/attempt, origin, reviewed channel, request status, stage ID and artifact digest.
The current recovery path recognizes a one-item core attempt only when accompanied by a prior native-stage outcome.
Replace that heuristic for the new layout with its explicit contract.
A lost reply, failed evidence upload or delayed public visibility keeps the original outcome and its scope.
Recover using exact provider readback, preserving unconfirmed and failed attempts.
Bound observation retries by the existing policy and require new approval for a genuinely distinct effect.
Reject historical mutation replay against the active release.
Keep signed original readers available for audit, evidence recovery and a fresh authorized rollback.
The immutable asset set drops from ten to eight if the only removals are the two companion archives.
Verify names, contents, count and every indexed member under the relevant version, including corresponding source and notices.
[Writer recovery](../../scripts/release-recovery.js) · [Historical acceptance](../../scripts/qualified-release-contract.js) · [Promotion](../../.github/workflows/promote-release.yml) · [Completion](../../.github/workflows/verify-release-completion.yml)

### DEC-007 · Retire publication and retain legacy availability

Anonymous registry observations on 12 December 2026 showed `latest=1.0.2` on the core, `@hadden-industries/json-quality-win32-x64` and `@hadden-industries/json-quality-linux-x64`.
Each name had six versions and no deprecation.
`0.0.0-stage` is a bootstrap placeholder.
Each functional core, `1.0.0-rc.1`, `1.0.0-rc.2`, `1.0.0`, `1.0.1` and `1.0.2`, pins both companions at its own exact version.
Freeze the live inventory, tags, warning text, tarball URLs, SHA-512 SRI and recorded recovery references again before any authorized effect.
Separate the bootstrap records from the ten functional companion versions.
Cloud storage, version history and immutable sources remain available under their existing retention obligations.
[Core metadata](https://registry.npmjs.org/@hadden-industries%2Fjson-quality) · [Windows metadata](https://registry.npmjs.org/@hadden-industries%2Fjson-quality-win32-x64) · [Linux metadata](https://registry.npmjs.org/@hadden-industries%2Fjson-quality-linux-x64) · [npm staging](https://docs.npmjs.com/staged-publishing/)

1. Stop creating new platform packages as soon as the new release contract takes effect.
   Deny companion staging, publication, alias alignment and unpublish through the new writer.
   Preserve tag observations as guards where the historical target requires them.
   Reconcile all in-flight operations before retiring old writer permissions.
2. Before companion deprecation, demonstrate a clean stable installation, public verification, immutable archive readback and a restoration rehearsal for the actual pre-cutover family.
   Verify the exact old SRI, signatures and source identities, including both optional payloads.
   Validate a fresh-cache pinned install and an offline replay through real check, normalize and direct-protocol callers.
3. In a separate dry-run inventory, enumerate the two companion names and their six exact versions each, including prereleases and the placeholders.
   The owner reviews the exact targets and text.
   Explain that current installations should use the unified core and old pins must retain their matching package.
   Identify placeholders accurately.
   Use authorized npm deprecation only, preserve old core version metadata and exclude unrelated packages.
   Re-read each warning, SRI and tag.
   Reconcile a partial response from its measured per-version state before considering further action.
   A separate authorized reversal can restore earlier warning text.
4. For rollback, verify the previous immutable core and both companion archives while the old companion labels remain guards.
   Restore the scoped core label and the reviewed GitHub classification in the existing split-writer order.
   Recover a partial transition only from its attributable changed prefix.
   An exact consumer rollback restores the original manifest, lock, compatible HISEW copy and any migration-owned preimages.
   Verify actual tool selection and document bytes afterward.
   A fresh version is required to correct a published package.
   Downloadability of a legacy version carries no new backport obligation.

[Release history and restoration](../release-operations.md#restore-an-earlier-version) · [Retention by artifact](../ci-trust.md#retention-by-artifact) · [npm deprecation](https://docs.npmjs.com/cli/v12/commands/npm-deprecate/) · [npm unpublish policy](https://docs.npmjs.com/policies/unpublish/)

## Delivery slices and acceptance

The following slices identify the first owner of each changed rule, its actual consumer and its proof.
Use the named checks selectively for development and retain the independent final obligations applicable to the accepted candidate.
Command references describe existing entry points.
The new behaviours and failure fixtures are proposed changes.

### SLICE-001 · A verified Windows component without the full data archive

**REQ-001 → DEC-001, DEC-005.**
The native maintainer produces a matched control and a minimal component from the same frozen revision.
Start with `native/CMakeLists.txt`, `native/dependencies.json`, `native/build.py`, `native/stage.py` and the native test owners.
Keep the old generator available in the separate control snapshot.
Verify source input hashes and review any difference from the Windows patch, including build-tools cleanup.

**AC-001.**
The installed addon and an independent Python process pass the Unicode fixture, the exported CLI/SDK and the protocol cases with matching source and tool versions.
Check the full-data signature is absent, external data access is disabled and the binary sizes and initial verification cost fall.
Run the NFC equations, path cases and 64 KiB fragmentation checks using `tests/native/unicode-conformance.test.mjs`, `tests/native/census.test.mjs` and `tests/native/stdio.test.mjs`.
Confirm the numeric lexeme `1.00` is read back exactly, `e` plus combining acute is repaired to `é` and colliding keys are refused.

**QA-001.**
Supply an unrelated external ICU path, corrupt a manifest and independently alter the addon and executable.
Prove missing data or failed identity yields a controlled failure without fallback, partial success or an unauthorized write.
Compare actual spill, late invalid UTF-8, numeric safety, interruption and cleanup against the full control.
A missing ICU operation takes the filtered-data branch and repeats both conformance and size proof.
The Windows discovery result is independently reviewable before changing the distribution.

### SLICE-002 · Both production payloads have traceable minimal builds

**REQ-002 → DEC-001, DEC-002, DEC-005.**
The native producer and rights owners settle the final cohort and build inputs together.
Use `.github/workflows/native.yml`, `.github/workflows/native-producer.yml`, `scripts/native-workflow-contract.js`, `scripts/release-distribution.js` and `native/production-origins.json`.
Start with the DEC-005 Codespaces preflight and a small real component check before allocating a full build tree.
Verify the Linux ICU change and record the space required to build and dispose of each variant.
Use the protected native workflow for authoritative origins and stage both exact component sets through the maintained reader.
For the selected input generation, prove successful Windows and Ubuntu 26.04 x64 functional behaviour, guard/ACL preservation, Unicode conformance, transport, spill and cleanup.
Retain the applicable sanitizer evidence separately from the shippable artifacts.

**AC-002.**
One clean source/control inventory admits both component manifests, both binaries per target, exact dependency and notice inventories, and the original run/attempt/job and artifact IDs.
The independent JavaScript source inventory agrees with Python on all included paths and digests.
**QA-002.**
Change one cohort byte or substitute the opposite target’s executable, a same-version build from another attempt or a missing original notice.
The staging or distribution verifier must refuse the candidate and identify the affected record.
Exercise a wrong Ubuntu release, insufficient scratch capacity and an interrupted evidence transfer.
Skip the affected run until the environment qualifies, preserve outstanding evidence and prove the worker stops its machine.
A missing platform blocks the release while Windows development and static contract tests can proceed.

### SLICE-003 · One archive works through the ordinary consumer

**REQ-003 → DEC-002, DEC-003, DEC-005.**
The packaging and runtime owners replace the old optional-package discovery and lock projection together.
Predicted edit sites include `package.json`, `package-lock.json`, `assets/native-packages.json`, `src/native-packages.js`, `src/installed-component.js`, `scripts/package-stage.js`, `scripts/pack.js`, `scripts/project-package-version.js`, `scripts/project-native-packages.js`, `scripts/release-check.js` and `scripts/check-package.js`.
Keep the existing `npm run pack:package-family -- EXTERNAL_DIRECTORY` entry through the transition or update its actual callers in the same change.
Use the real pinned packer on clean, committed inputs for release evidence.
A Windows-only package assembled to exercise the loader remains an experiment.

**AC-003.**
Produce one archive and one lock identity with both exact native trees, no companion dependency or nested npm package and only the two Node bins.
Verify it from isolated and root installs with normal flags, disabled scripts, omitted optionals and offline replay.
Inspect the manifest and generated shims for absence of `json-quality-native`, then launch the verified mapped executable without Node or a PATH lookup, using one absolute scratch argument and a correlated close.
Reconcile the actual packed and unpacked byte counts against both hard limits and report the full production install against the optimization target.
Run `npm run check:version`, `check:shipment`, `check:package-contracts` and the applicable `tests/pack.test.js`, `tests/package-version.test.js`, `tests/package-exports.test.js` and `tests/recipient-inventory.test.js` cases.
**QA-003.**
Reject a wrong host, missing glibc runtime where required, absent or extra payload, redirected or ancestor component, renamed member, lost executable mode, invalid private-cache path or old optional dependency that would silently pull another package.
Exercise both hard limits at equality and one byte over, a false declared size and a valid over-target installation.

### SLICE-004 · Verify one installation through real SDK and HISEW consumers

**REQ-004 → DEC-002, DEC-003, DEC-004, DEC-005.**
Implement the one-archive result in `src/installation.js` and `src/api-types.js`, retaining the existing `src/package-payload.js` and `src/installation-controls.js` limits and stream validation.
Regenerate the public declarations.
Update `scripts/qualify-package.js`, `scripts/qualify-registry.js`, `scripts/consumer-minimal.js` and `scripts/consumer-layouts.js`.
In the companion HISEW project, qualify the dual-layout reader and the installed strict-checking flow on disposable Stores.
Apply DEC-005 to Linux consumer tests and use the smallest approved fixtures that exercise the real installer and readers.

**AC-004.**
A verified exact registry install checks all files against one independently cached SRI and reports the loaded component.
The private candidate route must still test the real packed files without presenting a local selector as a public registry receipt.
Exercise the actual npm path through `tests/installation.test.js` and the minimal and layout consumers through `tests/consumer-minimal.test.js` and `tests/consumer-ci.test.js`.
Use `npm run build:types` followed by `npm run check:types` and `npm run check:types:generated` when the types change.
Demonstrate old and new offline and online HISEW proposals, consent, activation, real reads, oldest supported retained installation, strict refusal, restart recovery and rollback.
**QA-004.**
A fake package SRI, wrong cohort, changed proposal payload, altered inactive subtree, over-limit member, truncated reply or interrupted replacement preserves the previous admitted installation and yields a truthful error.
Demonstrate zero native payload downloads before confirmation for the new proposal path.
A roll-forward that leaves an older active reader unable to load its required installation blocks adoption.

### SLICE-005 · The release verifier accepts one immutable npm subject

**REQ-005 → DEC-003, DEC-005, DEC-006.**
The release integration owner updates `schemas/release-manifest.schema.json`, `scripts/release-identity.js`, `scripts/release-contract.js`, `scripts/release-prepare.js`, `scripts/release-distribution.js`, `scripts/release-inventory.js`, `scripts/release-reuse.js`, `scripts/release-promotion-evidence.js`, `scripts/ci-proof.js` and the corresponding authenticators and qualified-release readers.
Adapt CI lane and aggregate schemas with the workflow and verifier together.
Currently the recipient signature check expects two installed package subjects.
Require exactly one verified JSON Quality subject and both independently reconciled component sets in its distribution inventory.
Retain audits of normal JS dependencies, source and distribution SBOMs, licences, origin membership, exact-source CodeQL assurance and the protected CI gate.

**AC-005.**
The same tarball, both complete prefixes and exact producer/controller chain survive fresh qualification, equal-tree reuse, private candidate installation, public-mode fixture admission, archive creation and offline reopening.
Keep historical read coverage through `tests/fixtures/release/qualified-1.0.0.json` and the last qualified family.
Run the applicable `tests/ci-proof.test.js`, `tests/release-contract.test.js`, `tests/release-reuse.test.js`, `tests/release-assets.test.js` and `tests/release-workflow-evidence.test.js`.
**QA-005.**
Reject a missing lane, false zero-benchmark receipt, stale second component, mixed manifest generation, two native records for one prefix, expired original, missed notice, or plausible signature for a different source.
Prove a Codespaces report with matching source and platform still cannot stand in for the required Actions job and artifact.
Preserve old proof for its original purposes only.

### SLICE-006 · Qualify the final archive and coordinate the release

**REQ-006 → DEC-004, DEC-005, DEC-006.**
Run the exact final archive in the accepted matrix, the paired Windows and Ubuntu 26.04 comparisons and the downstream rehearsals.
Update the staged writer, trusted job names, per-member origins, approval and recovery logic in `.github/workflows/stage-release.yml`, `.github/workflows/release-registry.yml`, `.github/workflows/github-release.yml`, `scripts/release-stage-inventory.js`, `scripts/release-effects.js`, `scripts/release-recovery.js`, `scripts/release-assets.js` and their workflow checkers.
Preserve the existing privilege split, terminal-check enforcement and explicit source, version and channel decisions.

**AC-006.**
Demonstrate the single-stage journey through a final receipt, approval, full registry qualification and immutable readback in controlled provider fixtures first.
Then use the authorized real platform consumers and exact published bytes for public acceptance.
Record both archive size gates and installation measurements, hashes, component identities, separate host comparisons and per-consumer outcomes.
Retain the Codespace identity, peak storage observation, evidence transfer verification, shutdown state and reuse deadline alongside the Linux test results.
Reconcile every required Actions receipt independently.
Run `npm run check:workflow-contracts` and the affected `tests/release-workflow-contracts.test.js`, `tests/release-resilience.test.js`, `tests/release-writer-history.test.js` and `tests/release-history-preparation.test.js`.
**QA-006.**
Reconcile a lost stage reply, upload failure after provider acceptance, default tag drift and a partial GitHub transition without duplicate staging.
Fail closed on an incorrect member count, replayed approval or substituted original.
A lost remote result, a comparison spanning a machine restart or an unverified performance sample leaves that comparison incomplete.
When only a rehearsal is authorized, report public qualification and release effects as outstanding.

### SLICE-007 · Restore a legacy client and retire the companion releases

**REQ-007 → DEC-006, DEC-007.**
The release owner rehearses unified → legacy → unified availability, using the actual prior versions and immutable records.
Review `scripts/promotion-family.js`, `scripts/release-availability-contract.js`, `scripts/qualified-release-contract.js`, `scripts/archived-release-evidence.js` and the promotion/completion workflows under both shapes.
Confirm rollback through a pinned old npm client and the old strict HISEW path.
After stable acceptance, perform only the exact separately authorized companion warnings.

**AC-007.**
Read back the live historical inventory and SRI including both placeholders, successful functional old pins and the sole current core.
A subsequent one-package release needs no new companion version or companion label write.
**QA-007.**
Simulate a changed historical tarball, a surprise version, an unknown alias request, partial deprecation, interrupted restore and a proposed unpublish.
Verify refusal or attributable reconciliation, zero unpublish attempts and preservation of unaffected versions, caller data and the recorded failure history.

## Implementation order and release control

SLICE-001 establishes the Windows conformance proof.
Prepare the Ubuntu specification, tool versions, fixture sizes, storage estimate and test selection alongside this work.
Start the Codespace only when the inputs for the next Linux batch are ready.
Freeze the layout, runtime cohort and version projections before producing the accepted components in SLICE-002.
The HISEW owner can start proposal and reader fixtures alongside the producer.
The packaging owner can exercise the two prefixes, executable modes and hostile-member cases on bounded fixtures while awaiting real artifacts.
SLICE-003 consumes both production builds for a releasable candidate.
SLICE-004 and SLICE-005 share the versioned identity and can progress independently once that contract is frozen.
The JSON Quality maintainer integrates the producer and consumers, with a separate HISEW owner responsible for distributing a compatible installer.
SLICE-006 requires the actual package, consumer proof, compatible reader and release evidence.
SLICE-007 depends on the qualified transition and a proven restore.
Make these dependencies explicit in any tracked slice arrangement and resolve overlapping edits in a single owner’s checkpoint.

Update the authored `docs/release-templates/*.in` and `docs/release-versions.json`, then use `npm run sync:version` and `npm run check:version` to publish coherent projections.
Update the native guide, protocol, API, architecture, acquisition, security, migration and contributor instructions, actual example paths, notices and release diagrams.
Check the generated documentation, policy input inventory, dependency graph, workflow fixtures and package allowlist.
Introduce a worked migration for direct-process hosts and for the new verification return type, including failure and downgrade.
Keep previous tags, dependency histories, published release manifests and archived evidence under their original versions.
[Projection owner](../../scripts/release-documentation.js) · [Workflow contracts](../../scripts/check-workflows.js) · [Installed package acceptance](../../scripts/qualify-package.js)

Before any governed dispatch, finish the relevant formatters and generated projections, inspect the final diff and select the affected checks from the actual revision.
Use the maintained `npm run check:source`, `npm run check:product` and `npm run qualify:package` composition where its transitive effects are admitted.
Review `npm run test:affected` for fallback before dispatch.
Retain passing evidence for unchanged applicable inputs, avoid duplicate full runs and keep failed, skipped and incomplete obligations visible.
Recheck external software selection, advisory status, evidence age, native rights and release permissions at the corresponding gate.
A proof or production issue belongs to its owning contract.
Repair at that boundary, repeat the affected cases and reopen the decision only if it changes accepted behaviour or recovery.

Stop rollout on missing platform or comparison evidence, either archive limit exceeded, a new unauthorized file effect, unverified binaries, unexpected Unicode or numeric outcomes, wrong source/lock or platform identity, incompatible strict readers, unresolved original writer state or failed restore.
Keep the last qualified release available while resolving the issue.
Record the failed phase, candidate, host, component hashes, measured size, verification time and scope of affected consumers.
A release owner can withdraw further promotion, restore only attributable availability changes and prepare a new fixed version.
Any future package, deployment or CI trust change outside the accepted plan remains a separate decision.

## Owner decision tree

The owner selected one npm package with a minimal ICU build and the existing shared native checker.
The design keeps direct non-Node execution, offline installation, historical installability, Unicode correctness and verified guarded writes.

- **Q1 · Standalone discovery · Accepted.**
  Retire the npm-installed `json-quality-native` command in the new major.
  Keep both executables under the verified platform map and retain `json-quality` and `json-quality-qualify-git`.
  DEC-002 and SLICE-003 cover the migration and its installed proof.
- **Q2 · Linux testing · Accepted.**
  Use GitHub Codespaces on Ubuntu 26.04 x64 for all feasible Linux testing, including performance.
  Limit the remote footprint and retention, keep Windows comparisons and preserve provider-authenticated release jobs.
  DEC-005 and SLICE-002 through SLICE-006 apply this choice.
- **Q3 · Package size · Accepted.**
  Enforce 10 MB packed and 20 MB unpacked for the single archive.
  Optimize toward a 25 MB complete production install including JavaScript dependencies.
  DEC-005 defines the measurements and SLICE-003 and SLICE-006 enforce them.
- **Q4 · Codespace reuse · Accepted.**
  Stop the task Codespace after each batch and allow reuse for 24 hours after shutdown.
  Export and verify evidence before shutdown, reclaim spent files and let unused machines expire automatically.
  Apply the retention setting only to new task Codespaces.
  Leave account defaults and existing or shared machines unchanged.
