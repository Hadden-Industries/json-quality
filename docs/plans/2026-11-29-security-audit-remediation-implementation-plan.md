# JSON Quality security audit follow-up implementation plan

**Implementation plan · drafted 29 November 2026, amended by the owner on 30 November 2026.**
Operators need to know who can access a file after JSON Quality rewrites it and which package guarantees have been independently verified.
**Owner decision, 30 November.** `format --write` and `normalize --write` must preserve and verify the supported ownership and access rules or refuse the replacement.
Protect staged contents from the first byte.
The owner accepts that some previously successful writes will refuse.
Test the installed candidate through the local repositories that use JSON Quality (SLICE-007).
Run benchmarks on **Windows only**.
Linux retains functional, ACL, native transport and applicable downstream compatibility checks.
These instructions supersede the draft’s mode-only alternative and its unspecified benchmark platform.

## Baseline and authority

- **JSON Quality** `34fdd4c19d5383783c116d732f70a995460d0f17`, tree `cc9b69491e00630ac5eee892db6db9b70251a340`, branch `one-oh-three`, package version `1.0.2`.
  The checkout was clean before this plan.
  The audit and plan inspection refer to the same source.
- **Private audit** `json-quality/run-1` under the auditor’s `~/security-audit-skill/` directory, using Cloudflare skill `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8`.
  Its status is **incomplete**.
  Both official validators stopped before parsing their inputs on Windows Node because the required file-opening protections were unavailable.
  All 143 units across 54 surface/boundary/lifecycle combinations were deferred.
  No candidate reached validation.
  Counts were 0 confirmed, 0 needs validation and 0 rejected.
  The first-party records are `REPORT.md`, `CONTROL-REVIEW.md`, `NEEDS-VALIDATION.md`, `REMEDIATION-DESIGN.md`, `REMEDIATION-TEST-PLAN.md` and `CHECKPOINT.md` in that run.
  [Pinned audit skill][cloudflare]
- **Planning method** HISEW source `0.1.0-dev.43` at `ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2`.
  The host-loaded launcher and retained Store binding were unavailable during planning.
  Live project applicability and execution ownership are unverified.
  The route remains proposed.
  The owner has settled the product and test decisions in this plan.
  Implementation and live HISEW execution have not started.
  [Planning skill][hisew-plan] · [Engineering principles][hisew-principles] · [Engine applicability][hisew-engine]

**Proposed R2 route** for the combined change.
The file writer commits persistent user data, access metadata can affect other principals, and a new refusal would change the public behavior of format and normalize.
The risk is hard to detect with content hashing alone.
At implementation entry, the lifecycle owner checks applicability, the exact accepted requirements and applicable `trust-boundary` scope, then records the trigger rationale and independent filesystem/security review in the existing route.
The runtime slice documents the existing input controls.
An actual change to their meaning would reopen the route.
An explicit high-assurance deployment obligation would require reassessing R3.
[Risk routes][hisew-risk] · [Execution evidence][hisew-evidence]

## Decision and scope

**DEC-001 · Accepted 30 November 2026 · Preserve supported ownership and access rules or refuse.**
The current writer stages with `before.mode & 0o777`, applies that mask again, rechecks the original, renames and verifies the destination bytes.
Its test compares those nine bits on an ordinary fixture.
The new observation includes the resulting mode.
Neither earlier accepted planning language about “permissions” nor this test settles owner, group, POSIX access ACLs or Windows discretionary ACLs (DACLs).
The audit observed no unauthorized access.
[Writer][writer] · [File observation][observation] · [Existing permission test][writer-test] · [Earlier accepted plan][prior-plan]

**Accepted product contract.**
For an eligible physical file, a writer may commit only after establishing that the supported discretionary access policy will be preserved on the actual filesystem.
A caller who cannot establish it receives a refusal.
Keep staged content protected from its first byte.
The comparison covers owner, group and the POSIX access ACL entries, qualifiers, permissions and mask on Linux, and owner, applicable group, DACL entries and access-relevant inheritance/protection state on Windows.
Preserve ordinary writes when these conditions hold.
Matching the low nine mode bits alone is insufficient authority to commit.
A post-commit verification failure yields an uncertain current path under the existing event contract.

| Decision                                | Planning direction                                                                                                                                                                                                                                                   |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DEC-002 · Quotas                        | Keep independently selectable admission and runtime controls. Correct the two summaries that describe the default runtime case without explaining the independent override.                                                                                          |
| DEC-003 · ESLint                        | Retain the supported Node installation with its platform companion on Windows x64 and Linux x64/glibc. Explain that loading the JavaScript lint rule takes a different path from opening a native checking session. The support matrix stays with its current owner. |
| DEC-004 · Evidence                      | Preserve the frozen private run, its hashes and its incomplete state. Use a qualifying local POSIX Node/filesystem for official validation. Reuse matching private receipts for binary or hosted claims and label every unavailable claim individually.              |
| DEC-005 · Owner test scope, 30 November | Exercise the packed candidate in every applicable local consumer at its real CLI, SDK, native or lint interface. Benchmark only on Windows. Linux checks assert functional outcomes and access metadata.                                                             |

Ordinary checks, stdin/stdout transforms, previews and the ESLint rule require no new filesystem privilege. Preserve eligibility checks for protected, ignored, native, logical and JSONL sources, exact candidate bytes, policy-last ordering, the per-file commit boundary, and confirmed-write/uncertain-path reporting.
The existing contract excludes hostile concurrent path substitution between observations.
The plan adds no public ACL format, config flag, provider, elevated installation, telemetry, registry mutation or release procedure.
[Public rewrite contract][api] · [Security policy][security] · [Repository writer][batch]

### Performance and compatibility of DEC-001

The accepted contract adds filesystem security-metadata work when a format or normalization **would replace a file**.
Ordinary checks, stdout transforms, previews and a write with zero changed files should incur zero extra per-file ACL inspections.
A preview still validates the candidate and its peers.
The actual write may later refuse if the access policy cannot be preserved.
[CLI preview and failure semantics][cli-rewrite]

For a successful write of `W` changed files, the current implementation already rechecks all physical sources three times outside the replacement loop and once before each replacement.
For example, with 500 physical members and 10 replacements, those 13 passes already visit 6,500 members.
Inspecting ACLs in that shared loop would repeat expensive work.
Keep the new checks on the 10 changed destinations.
Each needs a small sequence of metadata operations to inspect the original, establish a restricted stage, apply and verify the supported policy, recheck the original before commit and verify the final file.
Some operations can share file handles.
Comparing larger ACLs costs more.
The feature requires no extra pass over JSON contents.
The exact count of OS calls depends on the selected native operation.
[Batch orchestration][batch] · [Source rehash][source-rehash] · [Indexed physical observations][rewrite-index]

For a few large files on local storage, the existing parsing, hashing, writing and sync may account for most elapsed time.
For many tiny changed files, complex ACLs or a filesystem with high metadata latency, repeated security operations could be noticeable.
Both are predictions.
There is no measured slowdown or refusal rate for the proposed implementation.
If the shared native binaries grow or acquire a dependency, first use by a checking session could also cost more because the loader verifies both binaries.
If applicable, measure first-use cost separately from per-file work on Windows.
Linux performance is outside the evidence requested for this change.
[Component verification][component]

For an ordinary checkout owned by the caller, a compatible implementation should still produce the same JSON and preserve access.
In a shared checkout, a CI account may be able to replace a file yet lack authority to assign the original owner or reproduce its access rules on the new sibling.
The write would then refuse even for valid JSON.
The design calls for no privilege elevation.
A native change also needs builds and package qualification for both current platforms, plus ongoing filesystem-specific tests.
Known incompatibilities fail during write preflight.
A later failure continues to report earlier confirmed writes and any uncertain current path.
The benefit is protection against both accidentally granting access and removing access from an intended collaborator, including while staged bytes exist.
[Linux ownership rules][linux-owner] · [Microsoft file access rights][win-security] · [Batch contract][api]

## Requirements and acceptance

| Requirement                                           | Observable acceptance                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-001 · Access metadata                             | **AC-001** A real format and a real explicit NFC normalize on each qualified filesystem have independent before/stage/after observations for the selected metadata. The published wording names what the evidence establishes. A file whose required ownership or access metadata cannot be established receives a truthful refusal before replacement. |
| REQ-002 · Write integrity and recovery                | **AC-002** Bad candidates or stale preimages cannot acquire a rename. A preflight refusal leaves originals intact. A late failure retains earlier confirmations, reports the current path when uncertain, and cleans only the writer’s stage. Existing byte, meaning, mode and eligibility protections continue to hold.                                |
| REQ-003 · Resource controls                           | **AC-003** The two summary documents agree with the schema, JS resolver and native parser for defaults, disabled admission alone, both groups disabled and a single finite override. A finite cap still binds and small legitimate input still completes.                                                                                               |
| REQ-004 · Support and dependency wording              | **AC-004** The current README is generated from its template. A supported installed recipient runs the lint rule through `./eslint` and opens a checking session through the SDK. Documentation describes both paths and the existing installation policy.                                                                                              |
| REQ-005 · Formal audit evidence                       | **AC-005** The frozen ledger and findings are admitted by both unmodified pinned validators on a qualifying local filesystem, or the exact failure stays open. A later run accounts for each deferred ID using current source and actual independent evidence before making a coverage claim.                                                           |
| REQ-006 · Runtime and hosted evidence                 | **AC-006** Separate records identify demonstrated and missing Windows/Linux addon and standalone behavior, binary build provenance, and hosted release controls/effects. Each accepted observation identifies the relevant subject, source or package digest, environment, and original run/attempt where applicable.                                   |
| REQ-007 · Downstream compatibility and platform scope | **AC-007** Every discovered local consumer has a paired result against its locked baseline and the identified packed candidate through its maintained entry points. Record the actual package/native bytes loaded, expected access-policy refusals and outstanding regressions. Performance evidence comes exclusively from Windows.                    |

## Vertical delivery slices

### SLICE-001 · Establish and document what a file rewrite preserves

**REQ-001/002 → AC-001/002 → QA-001/002 → DEC-001.**
Begin with characterization of the current writer.
Use inert synthetic JSON, disposable directories, the same unprivileged operating identity throughout each case, and an independent filesystem reader.
Compare the original, the stage before content becomes visible where observable, and the final destination through the ordinary SDK or CLI write path.
Use a controlled observation point for the stage if necessary.
A skipped stage observation leaves that property open.

- **QA-001 · Access policy.**
  On a POSIX-ACL-capable Linux filesystem exercise ordinary nondefault mode bits and a named ACL entry/mask with a differing parent default. On NTFS exercise an explicit protected DACL and an inherited case. Include differing owner/group only on a pre-provisioned fixture where the ordinary principal has the relevant rights.
  Preserve Windows ACE order where semantically significant.
  Record the filesystem, normalized access metadata, source/stage/destination identities and byte digests privately.
  Equal bytes or nine equal mode bits cannot answer the ACL question.
  A host without the required filesystem capability yields an unavailable case.
- **QA-002 · Interruption and legitimate effects.**
  Verify simple formatting and an explicit normalization preserving the intended JSON numeric lexemes.
  An unchanged or protected input stays untouched.
  Exercise stale input before rename, interrupted staging, and a two-file batch that fails after its first confirmed write.
  Check bytes, remaining stages, event order, confirmed count, uncertain path and CLI outcome.
  Existing tests cover staged-byte refusal and a later peer mutation.
  Their `.gitignore` write-permission case exercises repository policy.
  [Focused writer tests][writer-test] · [Batch tests][batch-test]

Update the implementation comment, permission-test description, maintained consumer-guide template and architecture wording to describe current evidence.
Regenerate the consumer guide with its release-document owner.
Publish only guarantees demonstrated for the relevant version.
Retain any metadata difference with its platform and fixture, and use it to drive SLICE-004.
Route an observed broader-access outcome privately.
Matching characterization cases still require adverse refusal and staged-content coverage for the new guarantee.
[Consumer guide template][consumer-template] · [Current architecture][arch] · [Projection][projection]

### SLICE-002 · Make runtime-control examples agree across the two readers

**REQ-003 → AC-003 → QA-003 → DEC-002.**
Edit `native/README.md` and `docs/architecture.md` to explain that removing source admission leaves the *selected* runtime profile in effect.
Selecting `runtimeControls: false` or a per-field null explicitly removes the corresponding aggregate ceilings.
The 32 MiB working target can still trigger spill, a frame body remains bounded at 64 KiB, and one session serializes operations.
Managed allocation is distinct from total process RSS.
The schema owns defaults, JS resolves the policy and invocation, and the C++ core consumes projected values.
Link the two summaries to the existing resource and native protocol guides.
[Runtime defaults and overrides][limits] · [Native protocol][protocol] · [Resolver][resolver] · [Native control parser][native-policy]

**QA-003.**
Through the Node session and a small standalone framed fixture compare (a) defaults, (b) admission disabled with runtime defaults, (c) both groups disabled and (d) one explicit finite runtime cap.
Observe the reported configuration and normal completion below the cap.
A bounded fixture exceeding the selected cap must receive its documented outcome.
Existing cancellation and spill fixtures cover separate behaviors.
Use small cases first, avoid stress testing, and keep broad qualification with its existing owner.
A disagreement between implementations is evidence for a separate behavioral repair.
[Node override cases][overrides] · [Standalone cases][stdio-tests]

### SLICE-003 · Publish accurate ESLint prerequisites

**REQ-004 → AC-004 → QA-004 → DEC-003.**
Change `docs/release-templates/README.md.in` and project `README.md`.
Keep the current supported installation policy.
The `./eslint` entry loads the rule and package metadata.
The SDK acquires the native companion when it opens a checking session.
The data-only schema exports keep their own contract.
[Template][readme-template] · [Support policy][support] · [Plugin entry][plugin] · [SDK sessions][sessions]

**QA-004.**
In a prepared supported installation run one accepted and one reported use of the lint rule through the exported plugin.
In the same package family open and close a native checking session.
Reuse RuleTester for rule semantics and the installed consumer probe for actual package export resolution.
As a discriminating check, use a separate child with Node’s `--no-addons` on that same supported installation.
Linting should succeed, and opening a native checking session should report component unavailability.
With addons enabled, the session should succeed.
Attribute any refusal to the component involved.
This is a test control on an installed family.
[Node addon option][node-addons] Verify generated text against the template and ensure the companion recommendation survives the next version projection.
Extending platform or companion-free support would be a separate release decision.
[Rule tests][rule-tests] · [Installed consumer probe][consumer-probe] · [Projection tests][version-tests]

### SLICE-004 · Enforce the access policy selected in DEC-001

**REQ-001/002 → AC-001/002 → QA-001/002/005.**
DEC-001 is settled.
Use the observations from SLICE-001 to implement and verify it.
The integration owner is the shared physical-file replacement operation used by format and normalize.
Keep policy and whole-batch admission in the repository writer.
A formatter, normalizer or CLI-specific implementation would leave sibling callers with different access semantics.

1. **Establish deployment fit before choosing a mechanism.**
   The current Node `open`/`chmod`/`rename` path supplies byte staging and commit mechanics.
   On Windows the Node mode interface exposes a limited permission model.
   Compare handle-based Win32 security descriptor operations and the documented `ReplaceFileW` behavior, including partial failures, inheritance and which metadata each operation actually preserves.
   On Linux compare descriptor-based owner/group and ACL operations in the verified distribution with native filesystem inheritance and ACL-mask rules.
   A glibc platform declaration alone establishes no filesystem ACL capability.
   Existing Windows native targets already link `Advapi32`; the addon’s current interface exposes session operations.
   The standalone parser has no role in authorizing a repository write.
   [Node file modes][node-modes] · [Microsoft file security][win-security] · [Microsoft replacement behavior][win-replace] · [Linux ACL contract][linux-acl] · [Native targets][cmake]
2. **Bind authority to the file effect.**
   Detect known unsupported cases during existing batch preflight before the first rename.
   At the individual effect, bind the original file’s identity to its access metadata, create a stage with restrictive access before writing any content, and verify the approved metadata on the exact stage before commit.
   Recheck source identity and supported metadata before rename.
   Keep post-commit byte verification and check the resulting access policy before confirming the write.
   A changed observation after an earlier commit yields truthful partial or uncertain completion.
   Never manufacture a rollback or emit a success terminal on a failed comparison.
3. **QA-005 · Fail predictably at real platform boundaries.**
   Ordinary files and supported custom ACLs must format/normalize with the intended content and supported access policy.
   Unsupported or unreadable access metadata, inability to apply it, and pre-rename identity changes must retain the original for that file.
   Prevent broader access to staged content even when preparation fails.
   If the platform reports a failure with ambiguous file state after an effect, retain the uncertain path for reconciliation.
   Test that refusal on a later file preserves earlier confirmations.
   Use the OS descriptor or ACL reader as the oracle, independent of the implementation under test.
   Use fault injection only for otherwise unobservable boundary failures and keep a real filesystem case alongside it.

Limit the guarantee to qualifying filesystems and the expressly selected access metadata.
Privilege-bearing special bits, capabilities, labels or other unsupported protections require an explicit safe disposition before an effect.
Blindly restoring every extended attribute can itself grant authority.
Keep one writer and use the caller’s ordinary privileges.
No compatibility shim or prior no-shim override is proposed.
Reuse a supported native operation if it meets the complete lifecycle.
Before selecting a new library, qualify its current supported version, delivery on both target platforms, license/redistribution and installed recipient behavior.
Requalify the existing native packages if their implementation changes.
Reopen a design decision if the mechanism demands a new privilege, an incompatible protocol, expanded platform support or a weaker access guarantee.
[Software selection][hisew-selection]

**Performance proof for QA-005 · Windows only (DEC-005).**
Run the existing paired orchestration benchmark on a qualified Windows x64/NTFS host.
Hold the filesystem, Node version, file corpus and policy constant between baseline and candidate.
Hold total file count fixed and vary actual replacements from zero to one to a representative batch.
For format, the runner already supports `--baseline`, `--files` and `--changed`.
Its existing CI format sample changes zero documents.
For normalization, the probe selects one file and its current dirty fixture changes only ASCII whitespace.
Supply a decomposed Unicode value and assert a real NFC write before using that result.
Exercise small and large files, simple and custom ACLs, and ordinary and restricted accounts using isolated fixtures.
Restore and verify identical bytes and access metadata between variants, outside the timed interval.
[Benchmark recipe][perf-guide] · [Paired runner][paired-bench] · [Repository session probe][bench-probe] · [Current CI workload][qual-ci]

On Windows, record whole-operation wall time and variability separately for cold acquisition and repeated use.
Count changed files, metadata operations and refusals by reason in the test harness.
Compare timings only for equivalent completed work, and verify content, metadata and write counts independently.
A refused or skipped write cannot count as a speedup.
Check that zero actual changes yield zero new ACL operations and that increasing unchanged peer count at fixed `W` adds no ACL reads.
Reuse existing candidate traversal where possible.
The current native cursor enumerates selected candidates, so an extra full traversal to find changes also needs justification.
Keep live metadata bounded to the current effect or a compact identity where preflight needs later revalidation.
Reopen rollout if routine owner-controlled checkouts refuse or representative timings expose a material regression.
[Architecture and performance][hisew-performance] · [Resource governance][hisew-resources]

**Linux execution boundary.**
Use named correctness tests and bounded fixtures.
Do not launch a benchmark, timing comparison, scaling sweep or performance probe on Linux, directly or through a test, npm script, downstream wrapper or workflow.
The current Ubuntu qualification producer and Linux matrix lanes invoke the benchmark explicitly.
JSON Quality’s `npm test`, `test:native`, `check:product`, `check:repository` and full runtime qualification also select `tests/native/orchestration-benchmark.test.mjs`.
The unfiltered standalone stdio suite includes a measured size sweep.
On Linux select the two `^direct Python` functional cases and the separately named ACL/ownership, refusal, cancellation and cleanup cases.
Inspect affected-test selections for full-suite fallback before any Linux dispatch.
Normal functional timeouts continue to protect the test process.
[Qualification workflow][qual-ci] · [Runtime test discovery][runtime-discovery] · [Benchmark test][bench-test] · [Standalone cases][stdio-tests]

Existing full CI evidence validates check and format performance reports against each lane’s own platform, Node and source.
Use qualified functional-only commands for this change.
A missing current full-release receipt stays outstanding.
Suppressing uploads, relabeling a Windows report as Linux, or substituting a historical run would misstate the evidence.
A future change to the repository-wide release evidence contract has separate scope.
[Lane verifier][ci-lanes] · [Performance report contract][perf-contract]

### SLICE-005 · Restore private audit validation and coverage accounting

**REQ-005 → AC-005 → QA-006 → DEC-004.**
The audit evidence owner keeps `run-1` frozen.
Use a private copy of the run and the same pinned skill on a trusted local POSIX filesystem with a Node runtime exposing usable `O_NOFOLLOW` and `O_NONBLOCK`.
The SHA-256 of `coverage-ledger.json` is `fbafec8403c502b7fda09130aa2ab76ca96e9553659f6b41c36440873365bd9c`.
The SHA-256 of `findings.json` is `37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570`.
Recheck the source, skill blobs and both inputs before invoking the original CLIs.

```sh
node "$skill_dir/validate-coverage-ledger.cjs" "$run_dir/coverage-ledger.json"
node "$skill_dir/validate-findings.cjs" "$run_dir/findings.json"
```

**QA-006.**
Retain both original exit statuses and outputs against those bytes.
Two passes establish structural admission of a ledger that still lists 143 deferred units.
Continue private defensive review from the checkpoint in a new run or authorized continuation.
Reconcile each ID and any reopened or new work with source-bound evidence.
Require independent coverage review and the pinned skill’s final review of retained confirmed and needs-validation records.
Keep rejected claims, outstanding blockers and new dispositions traceable.
A changed source receives its own identity and coverage comparison.
Keep specific blockers when the required capability or evidence is unavailable.
The separate target-execution sandbox must meet the original audit’s OS isolation and resource requirements.
A passing validator or an installed POSIX Node alone cannot establish runtime or security coverage.
This work has no JSON Quality package deliverable.

### SLICE-006 · Resolve binary and hosted evidence at the original identities

**REQ-006 → AC-006 → QA-007/008 → DEC-004.**
The qualification owner first looks for existing private receipts for the exact audited revision.
The audit verified four committed binary SHA-256 values against their manifests, matched 38 producer inputs on both platforms, matched 53 external action references to the catalog and counted 455 registry SRI declarations.
Those observations have distinct limits.

- **QA-007 · Binary behavior and origin.**
  Bind the Windows x64 and glibc Linux x64 addon and standalone executable to the four manifest digests, the contract cohort, receipt, original producer run/attempt and installed package layout. Obtain or separately run bounded successful, finite-refusal and interrupted-operation cases through each native transport under its own lifecycle contract. Check normal helper completion and cleanup under host supervision. Record any missing platform/transport cell individually.
  Historical origin requires authenticated producer evidence bound to those artifact digests and the original run/attempt.
  An independently witnessed rebuild can separately establish source-to-binary reproducibility.
  Record these as distinct claims and leave an unavailable one open.
  A changed native component needs new distribution and installed-recipient evidence.
  [Native producer][native-producer] · [Installed qualification][installed-qualification] · [Component verifier][component]
- **QA-008 · Hosted authority and release effects.**
  The release owner correlates existing read-only provider receipts for the intended repository/commit, protected main and tag rules, required-check application, fork approvals, the four writer environments, npm trusted-publisher/approval configuration and immutable-release settings.
  For a claimed historical effect, bind the original run/attempt, artifact digest, signed reservation and provider readback.
  Distinguish an observation made today from evidence covering the historical run.
  Record each mismatch or unavailable receipt privately.
  Escalate a demonstrated discrepancy to its control owner.
  Staging, approval, promotion and publication are outside this plan’s actions.
  [CI trust contract][ci-trust] · [Release operations][release]

### SLICE-007 · Test the installed candidate in the local consumer repositories

**REQ-001/002/004/007 → AC-001/002/004/007 → QA-009 → DEC-001/003/005.**
The integration owner runs each downstream repository’s maintained entry points against the released dependency and the packed candidate.
JSON Quality’s own `check:json` and `check:json:ndjson` are additional producer checks.
The downstream runs exercise real policies, adapters, protected files, generated outputs and CLI/SDK expectations that a synthetic installation alone cannot establish.

**Inventory checked on 30 November 2026.**
Of 13 primary Git checkouts in the local `GitHub` directory, eight external repositories have active consumers.
All eight primary npm owners declare `@hadden-industries/json-quality >=1.0.2` and lock the core and both platform companions to `1.0.2`.
In the table, run named npm scripts from the indicated package root.
The short commit identifies the planning observation.
At execution, record the full ref, source tree, dirty inputs, lock digest and resolved family for each checkout.

| Local consumer and inspected commit                    | Functional acceptance through its actual interface                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `agent-skills` · `c80a7bf7de7c`                        | Run `check:json` and `node --test tests/scripts/json-tooling.test.mjs tests/scripts/plugin-json-quality.test.mjs`. Run `format:json` on a writable replica. Verify source-session checking, formatting, untouched originals and an unsafe batch refusal. This consumer calls its own `replaceReleaseFile` after JSON Quality returns bytes. Attribute physical replacement to that writer.                                                                                                                                                                               |
| `amazon-aws/validated-ontology-cache` · `68c8ca967ffa` | Use the nested npm owner. Run `check:json`, `check:contract-manifest`, `lint:javascript` and `node --test test/contract-authoring.test.mjs`. Exercise the package’s `format:json` on its replica. Verify the manifest’s independently declared input hashes and its source/value SDK path.                                                                                                                                                                                                                                                                               |
| `markdown-quality` · `b7927e84c813`                    | Run `check:json`, `test:json` and `lint:json:identity`. Exercise the repository adapter’s format/normalize routes and `qualify:json:packages` with a disposable local package set. Verify native-provider archive members, protected originals and the required release manifest/SBOM.                                                                                                                                                                                                                                                                                   |
| `owlapi` · `b14cc6dcabe1`                              | Run `check:json`, `test:json` and `lint:json-identity`. Use the repository’s format/normalize adapter. Verify the JSON-LD provider, required outputs, policy exceptions, preserved Unicode and protected source bytes.                                                                                                                                                                                                                                                                                                                                                   |
| `Personal` · `a71f6c502b48`                            | Run `check:json`, `inspect:json` and `lint:json:identity`. Exercise its `format:json` and `normalize:json` via a named eligible scratch member and check exact bytes and terminal events. Keep document content and paths identifying private projects in local evidence.                                                                                                                                                                                                                                                                                                |
| `software-engineering-workflow` · `ae24571dd0bd`       | Run `check:json`, `test:json`, its ESLint JSON-identity surface and a controlled `format:json` write. Exercise the installed standalone executable in the private test Store using bounded success/refusal cases from `python/tests/native_processes/test_json_quality_session.py`. `prepare:test-json-quality` authenticates registry archive bytes against the root lock. Keep that check intact. Use the fixture’s offline `HISEW_JSON_QUALITY_TEST_PACKAGES` input in the child process and verify the candidate family, cohort and executable digest independently. |
| `universal-ontology` · `5cbded4c7c76`                  | Run `check:json` and the focused Jest sites with `npm test -- --runInBand --runTestsByPath tests/json-quality.test.js tests/lint/no-json-stringify-identity.test.js`. Exercise its format/normalize adapter. Run `build:verify` in scratch followed by `check:json:generated`. Require the declared generated members and the consumer’s terminal verdict.                                                                                                                                                                                                               |
| `webvowl` · `6b639c21bd3d`                             | Run `check:json`, `test:json` and `lint:js`. Exercise its format/normalize adapter. Build the disposable bundle with `build:bundle` and run `node util/verifyGeneratedRepositoryJson.mjs` to verify corpus and generated membership.                                                                                                                                                                                                                                                                                                                                     |

Refresh the inventory across local checkouts, nested npm owners and registered worktrees before running the comparisons.
Look for active CLI, SDK, ESLint, native, workflow and transitive use.
The primary checkouts of `aidlc-workflows`, `google`, `oxygen-not-included` and `steam-community-bbcode` had no active JSON Quality consumption at inspection.
A Markdown Quality dependency or a historical mention alone did not establish one.
An existing additional HISEW worktree at `3fa8075c933f0bf3d47460a9bab55f9ca295334c` locks `1.0.0-rc.2` and binds its packaged executable to release inputs.
Include that source as a separate compatibility case for HISEW, preserve its original admission checks and report precisely which candidate operations its pinned interface admits.
A successful baseline or an expected pin rejection alone establishes no candidate runtime coverage.

**QA-009 · Baseline and candidate.**
Run the matrix on Windows and the applicable Linux functional paths.
Use paired, isolated replicas of each real local repository with the same source, policy, fixture bytes and required Git inventory.
Use private filesystem snapshots or the consumer’s existing fixture facilities without creating Git branches or linked worktrees.
Keep the owner’s actual checkout, index, lockfile, dependency installation and worktree state untouched.
A repository with local changes needs a repeatable private snapshot of the relevant inputs and an explicit account of what was exercised.
A replica used for metadata tests must have independently verified starting ownership and ACLs.
An ordinary file copy can change them.

1. **Prove what ran.**
   Build the baseline installation from the consumer’s actual lock and prepared archives in an isolated dependency tree.
   Only OwlAPI and WebVOWL had matching `1.0.2` Windows installations during planning.
   Markdown Quality showed `1.0.1`, Personal/HISEW/Universal Ontology showed `1.0.0`, and the Agent Skills and AWS package roots had no local core/Windows pair. Pack the candidate core and companions once from the selected source. Prepare its isolated installation from the exact local archives, keeping all other dependencies and the consumer-visible tracked manifest/lock bytes identical between runs.
   Use the real consumer CLI/ESM/native resolution.
   Record the resolved core and platform component, archive/member digests and, for native sessions, the actual component identity.
   Apply environment overrides only to the child process.
   The version string alone cannot distinguish candidate bytes from a cached release.
   [Candidate family preparation][candidate-pack] · [Transported package selection][candidate-recipient]
2. **Exercise legitimate and refused paths.**
   Evaluate the consumer’s ordinary read/check before and after the change.
   Where its interface owns JSON Quality filesystem writes, exercise preview, a real format, explicit NFC normalization where supported, a zero-change repeat, and a protected or unpreservable file.
   Use the wrapper’s actual argument grammar.
   Keep all writes and generated prerequisites in scratch.
   Compare independently expected file membership, byte or JSON semantics, protected originals, metadata, exit status, terminal events, confirmed write count and any uncertain path.
   SDK-only, lint-only or consumer-owned writer paths use their own documented outcomes.
   The intended new difference is a truthful preservation refusal under DEC-001.
3. **Account for every consumer.**
   Retain one row per repository/package root, checkout variant and applicable platform, with command, input/loaded identities, baseline and candidate outcome, and any intentional difference.
   An unexplained candidate-only refusal, unintended write, changed protected content or unresolved candidate identity blocks compatibility sign-off.
   A pre-existing failure or missing prerequisite stays open with the affected claim.
   Functional runs over local repositories are separate from the Windows benchmark.
   No Linux benchmark runs as part of a downstream command.

## Ordering, proof and handoff

The repository maintainer integrates the product work.
After planning acceptance, SLICE-001, SLICE-002 and SLICE-003 have independent behavior owners.
Coordinate their documentation projection in one integration pass because the same version projector reads and writes the release-document set.
SLICE-005 and SLICE-006 can progress independently with the audit and release evidence owners.
SLICE-004 depends on the platform characterization.
Prepare downstream baselines in parallel and run SLICE-007 on the packaged SLICE-004 candidate before declaring implementation compatibility.
Missing hosted records leave their assurance claims open while independent work proceeds.

| Verification through maintained entry points                                                                                                   | Claim                                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node --test tests/native/guarded-replacement.test.mjs tests/native/repository-rewrite.test.mjs`                                               | Existing per-file and batch outcomes. Extend the relevant fixtures for the chosen ACL contract. Run the public caller on both filesystems for the new property.                                                             |
| `node --test tests/native/ordinary-read-overrides.test.mjs` and `node --test --test-name-pattern="^direct Python" tests/native/stdio.test.mjs` | Named functional coverage of source and standalone finite/unlimited controls, framed reads and interruption. Select further bounded refusal/cleanup cases explicitly. The unfiltered stdio size sweep is excluded on Linux. |
| `node --test tests/identity.test.js tests/package-version.test.js`, then `npm run check:version`                                               | Rule semantics, current-document projection and template drift. Use `npm run sync:version` in the future implementation checkout for authored template edits and examine its exact diff.                                    |
| Installed root/isolated layouts and `scripts/consumer-probe.mjs`, plus the local consumers in SLICE-007                                        | Real exports, native resolution and downstream behavior. On Linux use functional-only entry points with prepared inputs. The unmodified full runtime/qualification wrapper includes benchmarks.                             |

The commands were checked against their owners during planning.
This document claims no test execution, provider observation or official validator pass.
For the R2 path, the maintainer freezes accepted requirement bytes before implementation, selects applicable named change-specific checks, and obtains independent evidence against the prepared candidate.
A filesystem/security reviewer should assess stage confidentiality, authorization metadata and failure accounting if the writer changes.
Use the HISEW-selected native security review against the frozen changed scope if due and authorized.
Retain the exact result or blocker.
Historical audit measurements, ordinary review and hosted test receipts have different evidentiary roles.
[Implementation procedure][hisew-implement] · [Verification obligations][hisew-verification] · [Security review ownership][hisew-security]

## Rollout, recovery and replanning

The maintenance documentation can ship in the existing release projection.
No data migration, backfill or version/cohort change follows from those corrections.
The accepted writer contract changes behavior.
Release notes must identify supported metadata and filesystems, the new operational refusal, and how to inspect a reported uncertain path.
Use existing events and CLI exit behavior.
Keep file contents, ACLs and account identifiers out of public diagnostics.
Delete disposable fixtures after their evidence is captured.
Retain only the private observations needed to explain the result.

Abort rollout if ordinary eligible files lose supported access semantics, a stage can expose content beyond the agreed policy, refusals report success, the prior confirmed-write count is lost, or the packed candidate introduces an unexplained local consumer regression.
Stop further effects and compare the reported destination with a trustworthy original under the owner’s normal access.
Reverting the software can stop further exposure or refusals.
It cannot reconstruct an original descriptor, undo disclosure or reverse earlier writes.
Recover individual files from authorized originals or forward-fix the writer with fresh evidence.
Preserve the private receipts and old run for comparison.

Refuse on a filesystem that cannot enforce the accepted policy.
Reassess only the affected design or proof if dependency selection changes, the runtimes disagree, a consumer reveals a contract regression, an authority changes, or a receipt applies to a different subject.
A new security finding enters its own accepted remediation scope.
Keep audit completion, package qualification and release authorization separately observable.

[writer]: ../../src/guarded-replacement.js
[observation]: ../../src/source-observation.js
[writer-test]: ../../tests/native/guarded-replacement.test.mjs
[prior-plan]: ./2026-11-01-zero-config-opinionated-policy-implementation-plan.md
[api]: ../api.md
[security]: ../../SECURITY.md
[batch]: ../../src/repository-rewrite.js
[batch-test]: ../../tests/native/repository-rewrite.test.mjs
[consumer-template]: ../release-templates/consumer-guide.md.in
[arch]: ../architecture.md
[projection]: ../../scripts/project-package-version.js
[limits]: ../resource-limits.md
[protocol]: ../native-protocol.md
[resolver]: ../../src/execution-resources.js
[native-policy]: ../../native/core/resource_policy.hpp
[overrides]: ../../tests/native/ordinary-read-overrides.test.mjs
[stdio-tests]: ../../tests/native/stdio.test.mjs
[readme-template]: ../release-templates/README.md.in
[support]: ../node-runtime-compatibility.md
[plugin]: ../../src/eslint/index.js
[sessions]: ../../src/sessions.js
[rule-tests]: ../../tests/identity.test.js
[consumer-probe]: ../../scripts/consumer-probe.mjs
[version-tests]: ../../tests/package-version.test.js
[cmake]: ../../native/CMakeLists.txt
[native-producer]: ../../.github/workflows/native-producer.yml
[installed-qualification]: ../../.github/workflows/installed-qualification.yml
[component]: ../../src/native-component.js
[ci-trust]: ../ci-trust.md
[release]: ../release-operations.md
[cloudflare]: https://github.com/cloudflare/security-audit-skill/tree/c1c8a8c1471069fb0e188eeaff69b8e8db6564a8/skills/security-audit
[hisew-plan]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/skills/hadden-industries-plan-software-change/SKILL.md
[hisew-principles]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/method/engineering-principles.md
[hisew-engine]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/method/engine-invocation.md
[hisew-risk]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/method/risk-routes.md
[hisew-evidence]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/method/execution-evidence.md
[hisew-selection]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/method/software-selection.md
[hisew-performance]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/method/architecture-and-performance.md
[hisew-resources]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/method/resource-governance.md
[hisew-implement]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/skills/hadden-industries-implement-software-change/SKILL.md
[hisew-verification]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/method/verification-obligations.md
[hisew-security]: https://github.com/Hadden-Industries/software-engineering-workflow/blob/ae24571dd0bd6bb2cdb80a52c804715ba7a2e0a2/method/security-and-host-controls.md
[node-modes]: https://nodejs.org/api/fs.html#file-modes
[node-addons]: https://nodejs.org/api/cli.html#--no-addons
[win-security]: https://learn.microsoft.com/en-us/windows/win32/fileio/file-security-and-access-rights
[win-replace]: https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-replacefilew
[linux-acl]: https://man7.org/linux/man-pages/man5/acl.5.html
[cli-rewrite]: ../cli.md
[source-rehash]: ../../src/repository-source.js
[rewrite-index]: ../../native/core/source_rewrites.hpp
[linux-owner]: https://man7.org/linux/man-pages/man2/chown.2.html
[perf-guide]: ../javascript-performance.md
[paired-bench]: ../../scripts/bench-orchestration.js
[bench-probe]: ../../scripts/performance-probe.js
[qual-ci]: ../../.github/workflows/qualification.yml
[runtime-discovery]: ../../scripts/qualify-runtime.js
[bench-test]: ../../tests/native/orchestration-benchmark.test.mjs
[ci-lanes]: ../../scripts/ci-proof.js
[perf-contract]: ../../scripts/performance-contract.js
[candidate-pack]: ../../scripts/pack.js
[candidate-recipient]: ../../scripts/qualify-package.js
