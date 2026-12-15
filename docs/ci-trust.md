# Trusted consumer CI

Use `json-quality-qualify-git` to check JSON at one Git commit under the policy from a separately selected trusted commit.
For the project’s own PR and main workflows, see [deliberate repository acceptance](#deliberate-repository-acceptance).

## Check immutable Git inputs

Pin the [reusable qualification workflow](https://github.com/Hadden-Industries/json-quality/blob/main/.github/workflows/json-quality.yml) to the reviewed full producer commit of a published release.
The workflow restores the verified native components from the public GitHub Release before checking out the trusted and candidate repositories.
That step uses the producer's pinned Python runtime and requires no caller credentials.
With the binary available locally, supply absolute repository paths and the two full commit IDs.
This example uses POSIX shell continuation.

```sh
npm exec -- json-quality-qualify-git --trusted-root /trusted --candidate-root /candidate \
  --trusted-commit-id TRUSTED_COMMIT --candidate-commit-id CANDIDATE_COMMIT
```

Both identities must be full 40-character commit object IDs.
The scope is explicitly `immutable-git-json`: checkout/HEAD cleanliness is not a qualification claim.
The command reads the selected objects, leaving dirty or transformed working bytes untouched.
A missing/non-commit identity or nonregular/unreadable trusted policy refuses completion; proven policy absence at the exact trusted commit selects package defaults.

### Policy and source boundaries

[![Trusted producer and policy govern checking; candidate Git blobs enter as data and cannot select policy.](diagrams/trusted-ci.svg)](diagrams/trusted-ci.svg)

The trusted producer and local schemas admit policy from the selected trusted commit, or defaults after verified absence.
Candidate blobs cross the boundary as data only; candidate policy cannot govern checking and candidate code is not executed.
Read the final `execution-terminal` for the complete `immutable-git-json` verdict, which makes no application-domain claim.
Open the diagram for a full-size view.

The producer's installed component and local schemas own admission.
A bounded native reader with generated schema validation reads a present trusted `.json-quality.json` from its Git blob, verifies exact bytes and transfers the resolved frozen policy charge into the main core.
Verified absence has its own immutable Git origin and still owns the resolved-policy reservation.

Candidate policy is ordinary checked candidate data; it never selects the governing policy or loads code.

Raw native Git metadata and blob streams supply the candidate census.
Blob length and Git's framed object SHA-1 are independently verified before the source terminator.
JSON parsing and byte/rule checking occur in the shared native core.
No complete document array, copied scratch checkout or second JavaScript JSON checker is used.
Only the trusted policy's root `exclude` list selects regular Git blobs.
The candidate policy remains checked data.
It cannot grant an exclusion.
Unmerged or nonregular JSON identities cannot use the list to obtain admission.
Recognized unsupported dialects outside the exclusions still fail.
No excluded blob is streamed for checking.
Each omitted path gets one tracked `source-excluded` record.
Immutable Git does no filesystem pruning.
A known omission that leaves only the root policy refuses completion.

Git is selected as an external native tool outside both source roots.
Its identity is observed and rechecked.
Inherited Git directory/config injection, replacement objects and lazy fetching are disabled.
The path uses `ls-tree`/raw `cat-file`; it does not invoke candidate npm scripts, imports, dependency graphs, Git status/fsmonitor, checkout filters or hooks.
The trusted policy cannot fetch schemas or executable providers from data.

Source-only qualification refuses policy requirements for native sources, original native/logical presentation or expected logical linkage.
Use the complete trusted repository adapter to discharge those obligations.
It also makes no application-domain, archive-meaning or installation-integrity claim.

### Read the final verdict

Output uses event schema 7 NDJSON, with correlated `execution`, source/finding/terminal events and final `execution-terminal`.
Execution metadata names trusted/candidate commits, configuration origin and policy-input digests, core source identity and `immutable-git-json` scope.
`trustedPolicyBlobId` is present only for `git-blob` and equals its origin blob ID; `git-absence` omits it.

Only the final terminal closes inventory, diagnostic and source-observation obligations.
Require the expected request ID, immutable subject and scope, and check the producer's exit status.
`domainComplete` stays false.
The terminal is delivered after owned native storage and Git subprocesses settle.

Exit 0 means the selected source contracts were satisfied and delivery completed.
Shared contract failure returns 1.
Acquisition, resource, identity, cancellation, cleanup or output failure returns 2 and provides no successful final verdict.
Exact expected negatives can satisfy their pinned contracts while intrinsic `qualityPassed` is false; findings remain visible.

The API takes `{ trustedRoot, candidateRoot, trustedCommitId, candidateCommitId, capacityLimits, runtimeControls, temporaryDirectory, signal, requestId }`.
Consume the iterator to completion or cancel/return it.
CLI resource/runtime flags share the ordinary vocabulary and environment contracts in the [resource guide](resource-limits.md).

### Workflow permissions

The reusable workflow retains read-only repository permissions and no publication/OIDC authority.
The workflow checker enforces the immutable producer checkout and identity check before producer setup, then permits only the producer's fixed qualification command over the trusted and candidate Git inputs.
It also requires disabled checkout credentials and package-manager caching, and clears credential and Node module-injection variables at that command boundary.

Its admission setting, finite runtime controls, 15-minute check step and enclosing job deadline govern separate boundaries.
The event stream remains in native job logs; it is not copied into an Actions diagnostic artifact.
Hosted checkout/acquisition and native platform availability need their own workflow evidence; a local source-only pass does not establish a clean transported package, consumer adoption or release approval.

## Update GitHub Action pins

In a source checkout, `docs/release/action-versions.json` declares each external action's release tag and full commit SHA.
After changing a catalog entry, run `node scripts/project-action-versions.mjs --write` to update the literal references and tag comments in workflows and composite actions.
The source checks run the same drift validation as `node scripts/project-action-versions.mjs --check`.

## Deliberate repository acceptance

PRs targeting `main` run full qualification on `opened`, `reopened`, `synchronize` and `ready_for_review` when ready.
A draft stops at the required acceptance job with a message explaining how to qualify.
The expensive jobs stay idle until the PR is ready.
Superseded CI runs for the same PR are cancelled.
Before saving the aggregate proof, acceptance rechecks the live PR state, both integration parents and the newest matching run and attempt.
An explicit main dispatch has its own concurrency group.
The source/base head must match the checked-out integration and frozen matrix.
Required `CI / acceptance` admits product/native/dependency/CodeQL results and every packed-consumer receipt; skipped, incomplete, foreign or failed mandatory jobs remain blocking.

Jobs that run source checks, source tests or packaging restore the native components into their own checkout using the committed origin records.
Before publication, those jobs use a step-scoped read-only token to retrieve the designated producer artifacts.
The native build jobs compile directly from the pinned sources.
The reference producer runs producer-only tests once.
Each runtime lane runs the runtime-sensitive tests and checks both root and isolated installations from the same two-platform archive.
Unclassified additions to either test directory run in the runtime matrix.
Reference-runtime API/type/tooling checks run in both layouts; minimum-runtime lanes retain native engine checks without producer-only tooling.
Each standalone probe runs the installed CLI with Git absent from its search path and observes the actual input root, loaded component and file effects.
CI compares the entry, component manifest and native source identity with the committed source and origin digests.
Both layout reports must also match the expected policy fingerprint for a data root without a local configuration.
CI derives that fingerprint from committed resolver inputs and the release reader derives it from frozen archive members.
Each current layout report carries the exact policy inventory and cohort descriptor bytes.
The reader checks their hashes against the archived member list before parsing them, so a later controller can replay the report without substituting its own descriptors.

Producer work retains Node and npm as one absolute executable pair when a lane switches to its consumer runtime.
Fixture packing and release evidence commands use that pair; consumer installation and checks keep their independently selected npm.
Partial producer identities refuse execution rather than combining producer npm with consumer Node.

`JSON_QUALITY_LAYOUT_OUTPUT` names the directory containing exclusively created `root-result.json` and `isolated-result.json`.
`JSON_QUALITY_RELEASE_EVIDENCE` separately enables release audits, inventories and SBOMs; ordinary qualification leaves it unset.

Lane and aggregate proof schemas 4 and 5 require both keyed layouts, the same source, controller, Node/npm versions, archive digest and selected embedded component identity.
Schema 5 also binds the release manifest.
Older release records retain their historical proof contracts and cannot qualify a new package.
Old single-layout proof produces `FULL_REQUIRED`; it is never padded with an inferred isolated success.
Schema-2 performance reports also require complete per-sample process observation and cleanup, including the warmup.

The aggregate keeps the original lane JSON when it fits the 2 MiB proof limit.
If it would exceed the limit, each lane's `performance` field carries a `zlib-json-v1:` string followed by standard Base64.
The zlib stream contains the complete compact UTF-8 JSON for both operations, including the final newline.
Readers retain the original aggregate bytes for digest checks and restore the measurements before replaying each lane against its upload.
Each restored lane and the transmitted aggregate must still fit the proof limit.
Individual lane uploads keep their original representation.

The owner reviews changes to workflow code, tests and trust policy, then deliberately chooses whether to merge.
CODEOWNERS routes that review without requiring an additional maintainer or reporting App.
The native Actions App restriction authenticates the check source; it does not prove that candidate-edited workflow code reports honestly.

Approved fork PRs execute the same mandatory qualification and complete inventory admission.
Their head repository is authenticated separately from the base repository; they do not upload an unused main-reuse proof, and the main observer still requires a same-repository merge.
For unlinked runs sharing a head commit, a different head repository ID rules out that fork.
An unknown identity still blocks use of an older success.

A failed `FULL_REQUIRED` push remains visible in Actions.
For retention, a later successful explicit full qualification on the same main commit can resolve that miss.
The retention job checks the original attempt jobs and qualification steps again before cleanup.
An installed-only result, an unrelated failure or an incomplete history cannot resolve the miss.

`.github/governance.json` records the reviewed cutover settings, including the active strict main ruleset with no bypass, the expected Actions App, read-only tokens and external-contributor approval.
`node scripts/github-governance.js` inspects the live settings without changing them; `--check` fails on drift.

After the source has been published and the native PR acceptance check has existed, a separately authorized operator can use `--apply` on clean signed published `main`.

Bootstrap authenticates the exact Actions job/check, its App and the reviewed CI workflow bytes at the check's integration commit.
The initial check may have failed while advanced CodeQL conflicts with default setup; selecting it as required still blocks merging until it succeeds after cutover.

The operator route reads back each change, never automatically retries a settings mutation and preserves unrelated rulesets.
It disables CodeQL default setup before using the explicit advanced workflow; the two modes cannot run concurrently.
The local implementation does not activate these settings or establish the draft-PR process proof.

### Operator cutover

After publishing the reviewed source, explicitly dispatch **Main qualification** on `main` with `gh workflow run main-qualification.yml --ref main`.
Prepare a draft runbook PR from the same source and deliberately mark it ready for review to establish the native `CI / acceptance` context.
The bootstrap prerequisite establishes that the check is selectable; a failed or incomplete check is never evidence that the candidate passed.

Return to clean signed published `main`, run `node scripts/github-governance.js --apply`, then use `--check` to verify the complete settings readback.
After the default-setup cutover, use `gh run rerun RUN_ID --failed` to rerun infrastructure-failed CodeQL jobs for the same candidate while retaining successful lanes.
A source repair on a review-ready PR starts a new qualification automatically.
Never replay publication effects to recover missing qualification.

### Interpret the main observer result

After an ordinary merge, `main-qualification.yml` performs lightweight image/input/provenance admission.
The proof must bind the same tree, parents, workflow, dependency selectors/locks, generated declarations, JSON policy/schema/tool/native inputs, resolved runtimes and supported platform contracts.
Each original job retains its actual runner image and `ImageVersion` as provenance; image build numbers do not have to match other lanes or a later main observer.

The platform contract requires Ubuntu 26.04 or Windows Server 2025 on x64, with the selected Node/npm matrix and pinned transport Python.
Windows 2025 tool-image variants belong to the same consumer platform; an unsupported OS/image family, changed architecture/runtime or missing image provenance remains ineligible.
The same platform validator admits PR consumer receipts and main probes, so two matching but unsupported image families cannot establish acceptance.

Native results still belong to their authenticated original producer, exact tested tree and transported artifact identities.
An unused compiler on the later observer is not a native rebuild input; fresh native production and commit-bound release qualification retain their own toolchain and verification requirements.
This follows [GitHub's guidance to select tool versions explicitly across rolling runner updates](https://docs.github.com/en/actions/concepts/runners/github-hosted-runners#runner-images).

Equal-input JSON is eligible for `REUSED` with the rest of the complete qualification.
Missing, expired, conflicting or changed proof yields `FULL_REQUIRED` and fails the main qualification gate.
The observation remains visible and no full suite starts automatically.

The owner explicitly dispatches **Main qualification** on `main` for fresh `FULL` assurance.
That dispatch cannot create PR acceptance or a reusable PR proof.
Release qualification defaults to promoting the original PR archives after validating the complete tree, ordered parents and ordinary merged PR association.
The schema-8 promoted manifest separates build, landed release and controller identities and retains the original manifest, proof and producer lock bytes.
Missing or incompatible evidence stops; only an explicit `force-fresh: true` request launches full release qualification.
Read-only admission never executes downloaded candidate code or gains publication credentials.

### Retain the latest release candidate

Release-capable producer, recipient and aggregate proof artifacts request up to 90 days of native Actions retention.
The effective reuse deadline is the earliest expiry of any indispensable artifact or original run/check record, subject to repository and organization limits.
A successful push qualification on the current main commit can trigger the trusted `candidate-retention.yml` workflow.
It verifies the successor, associated PR and original uploads before removing only superseded, unused CI artifacts.
Manual dispatch defaults to the read-only `report` operation.
Select `apply` only for authorized cleanup.
The report groups physical IDs by family and estimates elapsed and remaining byte-hours of the surviving uploads using actual provider times.
One PR update means one CI run, including any artifacts from its retries.
The merged PR view combines linked updates, including superseded ones.
These views overlap.
Do not add them together.
Each view shows up to 12 of the largest surviving entries and counts the rows omitted.
At most 56 distinct metadata lookups share the reader budget with inventory pages and retries.
For larger groups the report can reuse a complete inventory of up to four pages of runs.
If GitHub omits a run's PR links, the report checks the original commit's association and confirms the repository, branch and run time against one matching PR.
This association is for reporting only.
Missing, ambiguous, fork and over-budget items remain in the physical totals with unknown attribution.
The projected lifetime assumes survival until provider expiry.
No report grants deletion authority.
It cannot reconstruct older deletions or predict charges.
Unknown ownership prevents cleanup.
After waiting for a writer, recheck all protected consumers and successor identities before removing each eligible artifact.
Cleanup lists all repository artifacts once.
For each removal it refreshes the successor run's artifacts, current runs, open PRs, exact target and main commit.
When GitHub supplies an ETag, a [conditional request](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests-if-appropriate) can confirm an unchanged inventory page without transferring it again.
If the successor expires during those reads, cleanup stops before deletion.
Cleanup shares the release mutation concurrency group and rechecks consumer state before each one-shot deletion.
Running, failed or otherwise unresolved release consumers stop cleanup conservatively; native production origins, writer evidence and published assets are outside its deletion scope.
Temporary PR consumers and active releases can require overlap; no candidate is re-uploaded periodically to reset expiry.
An unavailable or oversized provider inventory leaves custody intact and reports that cleanup is incomplete.
The shared release mutation group retains pending work with `queue: max` and keeps the running operation active.
The provider queue has a limit, and arrival order cannot establish authority.
A pending stage run or an observation older than an hour can invalidate a previously approved dispatch.
Check the recorded outcome before requesting any new attempt.

The workflow dependency lock trial verified the pilot graph and SHA rollback independently.
See `docs/release/action-lock-trial.md` in the source checkout.
Current external action references retain reviewed full SHA pins pending hosted eligibility and enforcement.

### Rehearse the next release runs locally

The maintained workflow contracts inspect nested reusable-workflow permission ceilings, required source/tooling setup and the actual terminal gate programs.
They also resolve local composite-action references, reject dependency cycles and validate literal reusable-workflow input types.
An explicit YAML `if: false` cannot stand in for an omitted condition on a required admission step.
Recovery uploads remain eligible only when their original producing interval and digest agree; conflicting copies stop admission.
Fresh advisory collection uses disposable input storage and retains only the compact audit observations, not downloaded recipient ZIPs or duplicate graphs.

| Request or event                                 | Expected execution                                                                                                                                                |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ready PR                                         | Full CI produces the single archive family, complete runtime/layout proof and original scanner identities.                                                        |
| Ordinary merge to main                           | The observer verifies equal-input PR proof; candidate retention independently protects active consumers before removing unused predecessors.                      |
| Default release qualification                    | Resolve admits original bytes; fresh product and scanner jobs are skipped; current assurance and the substantive final gate must succeed.                         |
| Explicit `force-fresh`                           | Source admission, complete product qualification, scanner jobs and current assurance must all succeed.                                                            |
| Missing, expired or contradictory reuse evidence | Stop without automatically launching a matrix or spending a writer attempt.                                                                                       |
| Staging, public qualification and promotion      | Original producing attempts and owner decisions remain bound; public recipients run after approval, and read-only completion cannot repeat a publication request. |

`tests/release-reuse.test.js`, `tests/release-assurance.test.js`, `tests/candidate-retention.test.js`, `tests/release-dispatch.test.js` and `tests/release-startup.test.js` exercise these boundaries with external provider/process fixtures.
They cover retained partial reruns, recovery names, changed final producer identity, interrupted input collection, active consumers, concurrent main movement and cold promoted writers.
`tests/release-workflow-contracts.test.js` executes the actual availability result gate for successful, failed and skipped writers and mutates the maintained YAML to test bootstrap ordering, disabled steps and lost evidence.
`tests/release-history-preparation.test.js` runs the checkpoint CLI with collected provider fixtures and checks that failed or skipped completion retains the original outcomes without reporting completed publication.
`tests/release-journey.test.js` takes the simulated 2.0.0 cutover through both qualification routes and a cold staging writer.
It checks the original transfer IDs, both installed layouts, current audit requests, both restore receipts and the private stage comparison.
The installed reports, unpublished tag, analyses and provider responses in this test are fixtures.
Use `tests/staged-inspection.test.js`, `tests/archive-observation.test.js` and `tests/release-promotion-transfer.test.js` to exercise the subsequent public evidence, immutable readback and recovery decisions.

For the release handoff, record the exact revision, workflow identities, test selection and unresolved hosted checks.
Include the read-only storage report and the matched ZIP measurements printed by the recovery and promotion tests.
Keep projected retention separate from the byte-hours already observed.
Report the extra 60 days for the designated native pair separately from any saving on repeated transfers.
Count the cost of the entire merged PR, including earlier updates and reruns.

The donor's [cancelled fallback run](https://github.com/Hadden-Industries/markdown-quality/actions/runs/43900658316), [successful reused qualification](https://github.com/Hadden-Industries/markdown-quality/actions/runs/43917797156) and [completed archival graph](https://github.com/Hadden-Industries/markdown-quality/actions/runs/43980861855) provide operational reference points.
Local rehearsal verifies the controller contracts; it does not establish hosted scheduling, OIDC permissions, registry propagation or owner 2FA.

### Rerun a failed job

Partial reruns authenticate each retained job's original producing attempt by name, run, head SHA, runner and start/completion times.
Mutable job/check IDs and copied attempt labels are not producer identity.
The latest complete required inventory and the original execution must agree.
An ambiguous lineage remains unavailable.

After all native workflow predecessors report success, acceptance allows three observations for their job inventory to finish registering, with pauses derived from the shared two-minute lookup budget.
Only missing expected entries or pending jobs with no conclusion can settle this way; failed, foreign, duplicated or malformed evidence refuses immediately.
Both the latest projection and the current attempt must become complete before original producing-attempt admission, and no product job is rerun by this wait.

## Recovery and retention

### Check CodeQL coverage

The shared scan inventory in `scripts/security-scans.js` requires five observations: Actions, JavaScript/TypeScript, Python, C/C++ on Ubuntu 26.04, and C/C++ on Windows 2025.
The native categories are `/language:c-cpp/platform:linux` and `/language:c-cpp/platform:windows`; the other categories remain `/language:LANGUAGE`.

Each native scan initializes CodeQL before a clean `native/build.py` build of both executable and Node-API bindings, including generated headers and verified dependencies.
Scan outputs stay in their separate external workspace and never replace production components or sanitizer qualification.

Workflow validation checks the complete matrix against that inventory; CI job admission, schema-2 release security and promotion refresh require the same meanings.
Exact-source admission selects the newest analysis ID for each required category and checks workflow, language/platform, query/tool identity, findings, warnings and errors.
Historical two-language proof cannot admit a current release continuation.

After separately authorized source publication, deliberately run the frozen matrix and inspect each native CodeQL database's extraction diagnostics, first-party translation units and generated/header coverage on its actual platform.
Confirm the provider's matrix environment (`key`, `language`, `os`) and category identities against the checked inventory.

Record layout phase cost, scan-build cost, critical-path elapsed time and artifact size independently.
Until these hosted observations pass, local source checks establish neither extraction completeness nor activated hosted qualification.

`npm run check:workflow-contracts` checks the complete local workflow/action graph before the candidate policy job starts expensive fan-out.
The same owner, `scripts/check-workflows.js`, follows [OwlAPI's workflow governance](https://github.com/Hadden-Industries/owlapi/blob/36e28374447d94d9734960aaed6d3ab4be52ca17/scripts/workflow-governance.mjs): it validates YAML, native action entries, required/declared inputs, immutable external action references and transfer deadlines against the shared budget module.
It also rejects checkout revisions derived from step or job outputs, including inside composite actions.

JSON Quality's native producer builds this repository's checked-out source and has no upstream revision output to replace.
If a future native builder needs a finite set of external source revisions, expose literal checkout pins projected from their canonical build configurations and check them for drift.

The reusable JSON qualifier retains its existing validated full-commit producer, trusted-source and candidate-source interfaces.
Mutation tests cover broken callers and metadata across dormant release paths as well as normal CI; native Node action entry points participate in JavaScript lint and native architecture/syntax admission.

### Retrieve evidence from the producing attempt

Artifact uploads use the native Node action handler, following OwlAPI's maintained transport boundary, so the SDK receives runner credentials without shell exports.
Proof selection, byte transfer and receipt admission remain separate operations, as in [WebVOWL's verified-reuse driver](https://github.com/Hadden-Industries/webvowl/blob/7a298176a9cb7fff31c89069a63d6746bf9bf23a/util/ciEvidenceCommand.mjs).

Downloaded bytes must satisfy the admitted provider identity, exact size and digest before bounded extraction or receipt parsing; only allowlisted signed-storage redirects are followed, without forwarding the GitHub credential.

Native job logs include the qualification mode and its explanation; diagnostic log copies are not uploaded.
`scripts/artifact-policy.js` separates compact proof, payload/envelope, cumulative download and metadata byte budgets.

Failed transfer bytes retain their cumulative charge; a large admitted payload does not consume the subsequent metadata-read allowance.
Provider identity, digest and expiry are rechecked before materialization, keeping the network lookup separate from the bounded extraction phase.

GET recovery allows at most three attempts within a shared two-minute lookup budget, with finite requests and bytes.
Only classified transport errors, transient HTTP statuses and confirmed rate limits recover; malformed JSON, schema, digest or provenance failures do not.
Server retry hints are minimum waits, and an over-budget wait stops admission.

Uploads use a four-minute upload/reconciliation budget inside a five-minute step.
A lost acknowledgement is reconciled by exact bytes/digest/size; only confirmed absence permits a fresh name, while unknown or conflicting lookup stops recovery.
Publication writes are one-shot and retain their separate release journal/reconciliation rules.

### Retention by artifact

| Retained material                                           | Named consumer                                           | Normal retention                                                                      |
| ----------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Qualified producer archive, including measurement data      | Frozen runtime consumers; deliberate release preparation | 1 day for same-run transfer; up to 90 days for release-capable CI input               |
| Compact lane proof with all performance samples             | Acceptance collector                                     | 1 day                                                                                 |
| Compact `FULL` PR proof                                     | Main equal-input observer and release admission          | Up to 90 days; superseded unused candidate artifacts may be removed sooner            |
| Lightweight host record                                     | Main observer in the same run                            | 1 day                                                                                 |
| Native component payload and original rights/build identity | Explicit component staging/package assembly              | Up to 90 days for designated production, 30 days for PR builds and separate symbols   |
| Release consumer/security evidence                          | Deliberate release admission                             | Up to 90 days                                                                         |
| Restoration rehearsal receipts                              | Owner review and stage admission                         | 30 days                                                                               |
| Stage, registry and archive admission bundles               | Next release job                                         | 1 day                                                                                 |
| Promotion admission and archive observations                | Independent completion and recovery                      | 90 days                                                                               |
| Effect journals and recovery records                        | One-shot release reconciliation                          | 90 days operationally; required release proof is preserved with the immutable release |

Compiler, sanitizer and other diagnostics stay in native stdout/stderr and summaries under repository run retention.
They are not copied into `.log`/diagnostic artifacts.
Preserved release proof must retain independent provider/run/job identities and checkpoints for the lifetime of the immutable release; expired operational metadata is not independent proof.
