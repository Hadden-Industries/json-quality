# JSON Quality 2.0.0 · Release qualification and GitHub Actions

**HISEW implementation plan · 15 December 2026 · Draft · Proposed R2**

## Current direction

Ship the same npm archive that passed qualification, prove where both embedded native components came from and let a release owner verify the outcome after a runner stops.
A green check should tell a maintainer exactly what passed.
Keep routine work proportional to the evidence needed for that decision.

**Start with [SLICE-001](#slice-001--demonstrate-the-native-handoff) after authorization.**
The current source cannot authenticate either checked-in component against the named original uploads.
First demonstrate the refusal and the smallest successful route through the actual package freezer.
A broad CI rerun cannot recover missing native originals.

| Question                | Current disposition                                                                                                                                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What can start?         | Bounded discovery in SLICE-001. Test inventory analysis and the lockfile feasibility check can proceed independently. Delivery depends on the entry conditions below.                                                  |
| What has been accepted? | The owner requested this plan and expressly permits changing existing checks. Q1 and Q2 are confirmed and storage efficiency is required. Acceptance of the exact R2 baseline and execution authority remain separate. |
| What was verified?      | Source, history, published metadata and selected hosted records at the revisions below. Document quality and the final digest belong in the handoff. No new implementation or rehearsal has run.                       |
| What is authorized?     | Planning and checking this document only. No configuration edits, installation, new Git references, staging, commits, dispatch, deletion, signing, publication or change to a live channel.                            |
| Is the release ready?   | **NOT READY.** The release owner needs current native origins, a qualified archive, independent evidence and the applicable release decisions. See [production acceptance](#production-acceptance-and-recovery).       |

### Confirmed owner decisions

On 15 December 2026 the owner answered “Yes to both” to the first decision round and added the storage requirement below.
These directions supersede the earlier ready-transition-only rule and the blanket 30-day treatment of native payloads.
The previous observations remain valid for their original revisions.

- **Q1 · Confirmed · REQ-005.**
  Run full acceptance when a non-draft PR opens or reopens, when a draft becomes ready and on every update to a ready PR targeting main.
  Cancel superseded work for that PR and keep drafts inexpensive.
- **Q2 · Confirmed · REQ-003.**
  Request up to 90 days for the designated production pair from a deliberate native run.
  Keep ordinary PR native builds and separate Linux debugging symbols at 30 days.
  Require fresh production when a new freeze needs unavailable originals.
  Preserve authenticated evidence for published releases independently of those operational windows.
- **Storage · Owner direction · REQ-013.**
  Apply [entropy maximization](#maximize-useful-evidence-per-stored-byte) across all workflows.
  Use GitHub logs, summaries, outputs, artifacts and release assets according to the actual consumer.
  Minimize repeated storage without weakening evidence, authorization or recovery.

No design question remains open for this scope.
No scheduled re-upload, indefinite store, new paid service or live cleanup is authorized.
A new disclosure, guaranteed retention beyond the selected windows or a change to the ability to recover would reopen the affected decision.

### What changes and what stays

- Modernize the normal PR, main, release, staged inspection, registry, archive, recovery and restoration journeys.
  Change checkers, generators, tests, documentation and deployed consumers together when a rule changes.
  The current YAML and negative tests describe the starting point.
  The accepted outcome and independent oracle determine future correctness.
- Keep the npm package name, public API, CLI and product contracts, current platform and Node support policy, both installation layouts, current native production and rights checks, corresponding source and the 2.0.0 package limits.
  Preserve strict required acceptance, owner control of publication, separate environments, signed annotated tags and reservations, one-shot effects and manual npm approval.
- Retain the existing default of `pilot` with explicit digest-bound `latest` support.
  This plan selects neither channel for an actual release.
  No pilot retirement, companion deprecation, change of publisher identity, invented waiver, schema repair of historical bytes or new monitoring service.
- Keep the [November parity decisions](2026-11-17-markdown-quality-release-parity-implementation-plan.md) on reuse or stop, explicitly requested fresh qualification and candidate retention.
  Treat workflow locking as a separate migration within this programme.
  Replace historical assumptions of three newly produced npm archives with the [single-package design](2026-12-12-minimal-icu-single-package-implementation-plan.md).
  Keep the [current CLI and installed behaviour](2026-12-14-cli-scope-and-selected-transform-implementation-plan.md) as required product evidence.
  Earlier plans remain historical records.

## Evidence and risk baseline

The integration owner is the JSON Quality maintainer.
The release owner accepts channel, custody, recovery and publication outcomes.
An independent verifier checks the accepted requirements and actual evidence.
This uses the sibling checkout as methodology, without starting an engine execution.

| Source inspected on 15 December 2026                                                                                           | Evidence and limits                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JSON Quality `one-oh-three` at `67ae05d52bb8057a13f292217ecae05451a3d78f`                                                      | Clean before this draft. [Package](../../package.json) 2.0.0, embedded layout, cohort 10. Live `main` was `78e901148f829cd1dd44953de22791fea6aa7f2d`. The branch name does not select a version.                                                                                                                                                                                                                                                                                  |
| Markdown Quality [v4.0.1](https://github.com/Hadden-Industries/markdown-quality/tree/8ff57c1532b68b6b85d052691d384014a46fbcd0) | Released donor at `8ff57c1532b68b6b85d052691d384014a46fbcd0`. [Main](https://github.com/Hadden-Industries/markdown-quality/tree/bfea3a46511bbfcb15cde12fb0c01b1c48e611b0) added Ubuntu restore rehearsal at `bfea3a46511bbfcb15cde12fb0c01b1c48e611b0`. The local 5.0.0 development head moved from `3c7c871` to `034a3579` during planning. The pinned release and rehearsal revisions still govern this comparison.                                                             |
| HISEW `software-engineering-workflow` at `d59099ee73e9c92c60a6726b6b9837340d06dbf7`                                            | Use `skills/hadden-industries-plan-software-change/SKILL.md`, its delivery guidance, routing, quality scenarios, traceability and release readiness. Apply `method/engineering-principles.md`, risk routes, software selection, architecture and performance, resource governance and retention, verification obligations, security and host controls, and workflow progression at that revision.                                                                                 |
| Live rules and metadata                                                                                                        | Both repositories required the Actions App check `CI / acceptance` with strict branch currency and merge commits. No merge queue appeared in the inspected branch rules. Registry metadata selected [JSON 1.0.2](https://registry.npmjs.org/@hadden-industries%2Fjson-quality/latest) and [Markdown 4.0.1](https://registry.npmjs.org/@hadden-industries%2Fmarkdown-quality/latest) with provenance metadata. These moving endpoints do not establish cryptographic verification. |

**MOT-001 · Reliable delivery.**
Markdown's [original CI](https://github.com/Hadden-Industries/markdown-quality/actions/runs/48022924560) supplied unchanged archives to [qualification](https://github.com/Hadden-Industries/markdown-quality/actions/runs/48028991141).
The resolve log names original attempt 1 and build commit `bc1039fc`.
The [Ubuntu rehearsal](https://github.com/Hadden-Industries/markdown-quality/actions/runs/48042433588), [staging](https://github.com/Hadden-Industries/markdown-quality/actions/runs/48049077909), [eight registry lanes](https://github.com/Hadden-Industries/markdown-quality/actions/runs/48050731556) and [archive including read-only completion](https://github.com/Hadden-Industries/markdown-quality/actions/runs/48053681139) succeeded.
This establishes a successful reused, direct-latest journey on that release.
It does not prove fresh qualification, every recovery branch or JSON's embedded native distribution.

JSON [qualified](https://github.com/Hadden-Industries/json-quality/actions/runs/44081674400), [staged](https://github.com/Hadden-Industries/json-quality/actions/runs/44085186404) and [checked public recipients](https://github.com/Hadden-Industries/json-quality/actions/runs/44086406246) for 1.0.2.
The [archive writer](https://github.com/Hadden-Industries/json-quality/actions/runs/44088348567) published before its attestation subprocess confused the landed tag target with the PR build.
Commit `bbc0cdd` fixed identity transport.
[Later promotion](https://github.com/Hadden-Industries/json-quality/actions/runs/44105042092) succeeded.
Keep the incident as a regression with a failed original outcome and a separate verified recovery.

**MOT-002 · Proportionate CI.**
The producer selects 132 source test files and each runtime selects 114 of them again.
The dependency job and `check:product` both request the dependency audit.
The main observer can return `FULL_REQUIRED` with an exit status of zero.
These are high-confidence source observations.
The amount of wasted runtime and the marginal cost of the confirmed Q1 cadence are unmeasured.

| Outcome                       | Beneficiary, trade-off and hypothesis                                                                                                                                                                                                                                                    | Measure, window and owner                                                                                                                                                                                                                                                                              |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| OUT-001 · Prove delivery      | Consumers and release owners can trace one archive through two component origins, reviewed qualification, private bytes, public installations and immutable custody. Operators retain extra evidence. Missing originals and the prior post-write failure make inaction unsafe for 2.0.0. | Release owner compares identities, missing evidence, recovered outcomes and number of external writes during rehearsal, at each transition of the first release and again at the first retention boundary. Zero credit for unresolved results and zero replay of a possibly accepted mutation.         |
| OUT-002 · Make CI informative | Contributors get current checks and avoid duplicate work. More triggers can cost more runner time. Separating suites should reduce invocations without reducing platform coverage.                                                                                                       | Maintainer compares the unchanged inventory, executed files, queue time, cancellations, setup, transfers, retries, runner minutes and critical path on equivalent candidates before and after the change, then after the first ready PR update and first merge. Separate image and registry variation. |

**Route.**
Propose R2 for cross-service authorization, persistent evidence, external availability, concurrent writers and difficult reversal.
Record the actual sensitive scopes, risk rationale and independent specialist dispositions against the accepted baseline.
Reassess R3 if the governing service requires formal separation of duties or other high-assurance controls.
Freeze the exact accepted requirements, this plan's digest, inspected source and authorized effects before implementation.
Revalidate changed contracts at the actual starting commit, including differences from `main`.
An ordinary review, independent behavioural verification and the applicable independent release, native provenance and security evidence are distinct obligations.
No waiver or external review is implied.

## Design and software selection

### Ownership and identity

**DEC-001 · Preserve the subjects.**
The trusted controller authenticates provider data and treats downloaded evidence as data.
An upload notice supplies a pointer within a job.
It cannot grant release authority.
Check the workflow identity, original execution, reviewed code, signed records and actual bytes independently.
Keep these identities distinct throughout dispatch, child processes, ZIP creation, replay and release verification.

| Subject and authority        | Required handoff and final consumer                                                                                                                                                                                                                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Native inputs and production | `native/build.py` owns the input set and component names. `native/stage.py` validates the complete per-platform tree. The original job, verification scope, source inputs, immutable artifact and member digests must match [distribution verification](../../scripts/release-distribution.js) at freeze and archived replay.        |
| Tested package               | [CI snapshot](../../scripts/ci-command.js), producer provenance, one archive, its SHA-256, npm integrity, source, lock, matrix, policies and reports identify the tested bytes. Keep the synthetic PR integration commit distinct from the PR head in GitHub's run metadata.                                                         |
| Authorized release           | [Promotion evidence](../../scripts/release-promotion-evidence.js) binds the equal-tree ordinary merge, ordered parents, original proof, manifest and PR. The annotated tag targets the landed commit. The controller may differ only under the reviewed delta. Retain the package build identity through native attestation handoff. |
| Qualification and approval   | The completed qualification run and attempt belong to the review. Each job may have an earlier producing attempt. The original stage acknowledgement, inspection receipt, public run and acceptance belong to that same decision.                                                                                                    |
| Published effect             | The original reservation, admission receipt, writer journal and provider identifiers own each request. The independent observer records a new observation, never a new writer. The release ID, selected labels, guarded defaults and asset digests determine completion.                                                             |

**DEC-002 · One authority per rule.**
Use [workflow contracts](../../scripts/check-workflows.js) for project wiring, [run contracts](../../scripts/release-contract.js) for provider rosters, [job execution](../../scripts/github-job-execution.js) for partial reruns, [consumer layouts](../../scripts/consumer-layouts.js) for compact projections and [qualification contracts](../../scripts/release-qualification-contract.js) for full reports.
Use [the existing writer receipt](../../scripts/writer-artifact-receipt.js) for effects, including failed attempts.
A successful-producer selector cannot replace it.
Keep Node verification and the Python staging owner independent where their deployment environments differ.
Exercise the same accepted and refused fixtures across them.
Use one maintained definition for each shared rule and derive projections.
JSON owns local adaptations and their conformance fixtures.
Record donor revision and reassess on changed provider semantics or a relevant donor repair.
Avoid a runtime dependency on a sibling checkout, unpublished module or mutable branch.

**DEC-003 · Change readers before producing new claims.**
Keep historical manifest schemas 2–4 and the existing schema 5 fresh and 6 promoted meanings.
Retain the archive layout for unmodified records.
Version changed CI receipts, owner decisions and evidence inventories explicitly.
A new receipt need not change the npm package or public event schema.
When mandatory manifest fields or semantics change, allocate a new version and update the schema, producer, verifier, promotion mapping, shipment check and archived reader together.
Never reuse the manifest number as an implicit proof version.
Dispatch current records by explicit contract and authenticated producing workflow revision.
Only previously issued evidence uses the historical path.
Do not infer missing evidence, rewrite a signed tag, backfill an inspection, fabricate an old acknowledgement or introduce a compatibility shim.
New credit requires every current field.
Older immutable releases remain eligible for their original recovery operations.

### Reuse register

The planning investigation followed actual callers through the repository, sibling release code and tests, native Git and npm, the Actions APIs and maintained tool releases on 15 December 2026.
The research question was which component can establish each fact for the final consumer without expanding writer privileges.
Use these references for behaviour and source provenance.
Adapt the referenced donor functions from the pinned source.
They are private to the repository.

| Capability                         | Selected supply and scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Remaining JSON responsibility and failure of fit                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original upload and transfer       | [Upload binding](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/artifact-upload-binding.js), [job artifacts](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/release-job-artifacts.js), [matrix budgets](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/github-evidence.js), [GitHub job context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#job-context), [Checks](https://docs.github.com/en/rest/checks/runs) and [Artifacts](https://docs.github.com/en/rest/actions/artifacts). | Keep the local SDK uploader, exact-ID downloader and ZIP checks. Native upload metadata alone lacks JSON's role, originating execution, scope and release decision. A name or creation interval cannot establish all four. Confirm annotation availability and permission ceilings in a real retained-job rerun.                                                                                                                                                             |
| CI selection and evidence          | [Test partitions](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/verification-suites.js), [runner](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/verify.js), [consumer comparison](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/ci-consumer.js) and [evidence reuse](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/release-reuse-evidence.js).                                                                                                                                        | Use Node's test runner and both JSON test directories. An affected-test selector predicts development scope. It cannot certify every supported runtime. Compare the recorded projection and full-file digest for each layout. Do not copy WASM or donor corpus rules.                                                                                                                                                                                                        |
| Owner decisions and staging        | [Candidate check](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/release-acceptance.js), [controller delta](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/release-decision-transport.js), [private inspection](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/verify-staged-tarball.js), [npm staging](https://docs.npmjs.com/staged-publishing/) and [trusted publishing](https://docs.npmjs.com/trusted-publishers/).                                                                                             | Use npm's stage view and download followed by the owner's interactive approval. A registry install occurs too late to substantiate private inspection. Adapt the journal, review, membership and 10 MB limit. Keep the exact publisher workflow filenames and environments.                                                                                                                                                                                                  |
| Registry, archive and recovery     | [Default readback](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/wait-registry-integrity.js), [archive job](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/.github/workflows/github-release.yml), [completion](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/verify-archive-completion.js) and [readback](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/release-readback.js).                                                                                                                  | Keep native [immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases), [GitHub release verification](https://cli.github.com/manual/gh_release_verify), per-asset verification and JSON's [bounded observation](../../scripts/promotion-family.js). Adapt the archive operation and prior-state guards. The existing independent [promotion command](../../scripts/complete-promotion.js) accepts promotion runs only. |
| Prior-version rehearsal            | [Workflow](https://github.com/Hadden-Industries/markdown-quality/blob/bfea3a46511bbfcb15cde12fb0c01b1c48e611b0/.github/workflows/ubuntu-restore-rehearsal.yml) and [capture and verifier](https://github.com/Hadden-Industries/markdown-quality/blob/bfea3a46511bbfcb15cde12fb0c01b1c48e611b0/scripts/ubuntu-restore-rehearsal.js).                                                                                                                                                                                                                                                                   | Reuse the candidate binding and offline reopening pattern on both supported hosts. Use the actual JSON 1.0.2 archive and matching companions. Exclude donor waivers, version pins and project-specific consumer decisions.                                                                                                                                                                                                                                                   |
| Scheduling and dependency identity | Native [events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request), [required checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks), [concurrency](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) and [workflow locking](https://docs.github.com/en/actions/how-tos/secure-your-work/lock-workflow-dependencies).                                                                            | Use the provider's scheduler and verifier. A separate queue service or custom lock resolver adds an unnecessary availability dependency. Retain JSON-specific permissions, checkout identities, job dependencies and readiness semantics.                                                                                                                                                                                                                                    |

**Version and rights disposition.**
This dated selection record covers integration only.
Recheck latest supported stable releases, upstream identity, licence text, notices, transitive assets and permissions at adoption.
Keep the exact incumbent environment for reproducing the baseline.
Qualify a changed tool set on a separate comparison before attributing results to workflow changes.

- JSON and the v4.0.1 donor share the [AGPLv3 licence text](../../LICENSE), Git blob `0ad25db4bd1d86c452db3f9602ccdbe172438f52`.
  The selected scripts carry AGPL-3.0-only identifiers.
  Preserve origin, applicable upstream notices, change attribution, licence, corresponding source and any applicable network-use obligations.
  Inspect each copied file and its imports, including the OwlAPI-derived reader.
  The installed Markdown Quality 4.0.1 checks documents.
  Its npm package omits the release scripts.
- The [Node distribution index](https://nodejs.org/dist/index.json) identified 26.15.0 as current LTS and the [npm registry](https://registry.npmjs.org/npm/latest) identified 12.2.3.
  [JSON's policy](../../assets/node-support.json) selects reference Node 26.13.1, producer npm 12.2.2 and consumer npm 11.21.2.
  These established identities and the 22.13.0 consumer floor remain test subjects.
  Do not silently substitute the host's Node 26.15.0 or publisher tools for them.
- [GitHub CLI 2.107.0](https://github.com/cli/cli/releases/tag/v2.107.0) and [gh-actions-lock 0.5.1](https://github.com/github/gh-actions-lock/tree/v0.5.1) are the integration targets for the lock trial.
  Local CLI 2.106.1 listed no installed extension.
  The extension's [MIT text](https://github.com/github/gh-actions-lock/blob/v0.5.1/LICENSE) requires notice retention for distribution.
  Use it as external development tooling.
  No bundling, installation or execution was performed for this selection.
- Compare the [current pin catalogue](../release/action-versions.json) with upstream stable [checkout 7.0.1](https://github.com/actions/checkout/releases/tag/v7.0.1), [setup-node 7.2.0](https://github.com/actions/setup-node/releases/tag/v7.2.0), [setup-python 7.1.0](https://github.com/actions/setup-python/releases/tag/v7.1.0), [dependency review 5.0.1](https://github.com/actions/dependency-review-action/releases/tag/v5.0.1), [upload 7.0.2](https://github.com/actions/upload-artifact/releases/tag/v7.0.2), [attestation 4.2.2](https://github.com/actions/attest-build-provenance/releases/tag/v4.2.2) and [CodeQL Action 4.39.7](https://github.com/github/codeql-action/releases/tag/v4.39.7).
  Node setup and the CodeQL Action differ.
  Distinguish the Action from its CLI bundle.
  Resolve approved versions to full identities and verify all consumers before migration.
- Technical fit is proposed.
  The maintainer must establish actual adoption rights and approved service use for changed components, hosted storage, vendor terms, billing and disclosure before introduction.
  Verify applicable restrictions on native dependencies and evidence content.
  No new clearance, spending entitlement or integration pass is asserted.
  A conflict holds that adoption and calls for a supported alternative.

### Shared operating constraints

**DEC-004 · Bounded evidence collection.**
Let P be supported platforms, N the validated runtime count, L equal P times N, A distinct producing attempts, J distinct checks, H annotation pages, T transfers and K the required bytes.
Use [the runtime policy](../../scripts/node-matrix.js) and its validator, including the current ceiling of nine Node entries.
The common two-by-four example is a fixture.
Inventory and index completed executions once per original attempt and exact repository/run.
Share completed checks across roles and resolve by ID.
Target work proportional to the jobs read across A inventories plus J, H, L, T and K.
Avoid a whole-run artifact scan per lane or an attempt scan per file.
Measure setup, hashing, ZIP inflation, transfers, retries, concurrent scratch use and retained bytes separately.
Stream or bound contents and discard temporary extracts after their last consumer.
No sharing of mutable inventories, owner decisions, current refs or final availability reads across admissions.

The [reader](../../scripts/github-evidence.js) currently defaults to 64 requests with a ceiling of 128 and [release reuse](../../scripts/release-reuse.js) selects 96.
Derive a purpose-specific allowance from the validated roster, page limits, redirects, rechecks and bounded retry margin.
Exercise the maximum admitted matrix and partial attempts through the real reader before selecting a new bound.
Keep a single monotonic deadline including setup and all nested calls for each collection.
Preserve [byte bounds](../../scripts/artifact-policy.js) and [time budgets](../../scripts/qualification-budgets.js), including 15 minutes for collection, four minutes for upload within a five-minute step and 30 minutes per suite.
A changed ceiling needs measured demand, an identified capacity owner and bounded failure behaviour.
Only transient reads and identified rate limits may retry within budget.
Respect server waits.
Cancel and settle subprocesses on expiry.
An unfinished write remains unknown until reconciled.

**DEC-005 · Retention by consumer.**
Report actual earliest expiry of indispensable inputs, including provider records and any earlier attempts.
The [provider cap](https://docs.github.com/en/actions/tutorials/store-and-share-data) can shorten a requested period.
Use one-day lane receipts to create self-contained aggregate evidence while live.
The following durations describe the starting workflows.
Apply the confirmed Q2 policy and DEC-014 for the target state.
The current stage, registry and archive admission uploads request one day.
Promotion admission and writer journals request 90 days.
Individual registry and public security uploads request 30 days, and the final public bundle requests 90.
Reconcile the conflicting generalizations in [CI trust](../ci-trust.md) and the [release runbook template](../release-templates/release-operations.md.in).
Keep the short-lived transfers only where recovery can authenticate a durable equivalent without them.
If an admission original is indispensable later, retain the necessary receipt and exact input identity with the effect bundle before declaring recovery viable.
Never infer availability from a configured number.

### Maximize useful evidence per stored byte

**MOT-003 · OUT-003 · REQ-013 · DEC-014 · QA-013.**
The owner requested entropy maximization alongside automatic ready-PR checks and longer native custody.
This cross-cutting requirement applies to every new upload and every existing upload touched by this programme.
For the maintainer and release owner, maximize the independent facts that a consumer can verify per byte retained over time.
First preserve every required fact, byte identity, failure observation and recovery window.
Then remove unnecessary copies, select the least costly suitable medium, compress what remains and expire it after the last supported use.
Randomness, compression ratio or a small artifact count alone cannot show that the result is useful.

#### Measured starting point

The 15 December 2026 read-only [Actions inventory](https://docs.github.com/en/rest/actions/artifacts#list-artifacts-for-a-repository) returned 359 distinct, unexpired IDs from 66 runs.
The total count agreed before and after paging.
Grouping by artifact name gives the following priorities.
These historical 1.x records predate the unified archive.
Their sizes establish where to investigate.
They cannot predict the 2.0.0 savings.

| Retained family                                 | Objects |    Provider bytes |
| ----------------------------------------------- | ------: | ----------------: |
| Promotion admission, npm, GitHub and completion |      13 |     1,738,425,068 |
| Native Windows and Linux payloads               |      27 |     1,434,156,755 |
| Stage and archive effects                       |      16 |     1,353,392,189 |
| Qualified producers                             |      21 |       788,409,229 |
| Consumer lanes                                  |     209 |         9,430,890 |
| All other records                               |      73 |       694,498,832 |
| **Total**                                       | **359** | **6,018,312,963** |

Promotion and stage/archive effects together represent 51.4% of the bytes.
[Promotion run 44105042092](https://github.com/Hadden-Industries/json-quality/actions/runs/44105042092) retained four artifacts totaling 532,920,424 bytes.
All 359 transport digests were distinct.
Deduplicating only complete ZIPs would miss repeated members.
The inventory contained metadata only.
No payload was downloaded to estimate duplicate content, and these figures establish neither recoverable savings nor a bill.

Follow [JpgSpinner's short transfers](https://github.com/Hadden-Industries/jpg-spinner/commit/51ddbb33e9c80c6b52e2b6363a339aeb58345248), [HISEW's source-bound outputs](https://github.com/Hadden-Industries/software-engineering-workflow/blob/d59099ee73e9c92c60a6726b6b9837340d06dbf7/docs/release-procedure.md), [Markdown Quality's compact evidence](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/docs/plans/compact-qualification-evidence.md) and [OwlAPI's read-only retention report](https://github.com/Hadden-Industries/owlapi/blob/95854b9529d9a368aafacd827088fd715ac0b9e7/.github/workflows/maintenance.yml).
Use the [agent-skills diagnostics precedent](https://github.com/Hadden-Industries/agent-skills/commit/ac0bd7ca9158fd59e3d450dd8f76dba48e164d60) for bounded logs and [the Oxygen Not Included completion pattern](https://github.com/MaksymShostak/oxygen-not-included/commit/647efe6df35a9bfb5814f745d6a1de1e96aba530) for identity-only outputs.
Apply those rules to JSON's actual consumer lifetimes.
The [GitHub billing model](https://docs.github.com/en/billing/concepts/product-billing/github-actions) measures storage over time.
Moving duplicate payloads into a package registry or a cache would leave needless storage and another recovery dependency.

#### Choose the storage surface by consumer

| Information                                                                  | Destination and lifetime                                                                                                                                                                                                                                                                            | Acceptance boundary                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Test output, compiler and sanitizer details, timings, inventory explanations | Bounded, escaped [job logs](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs). A small [job summary](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#adding-a-job-summary) links the failing step, decision and next action. | Extend [native diagnostics](../../scripts/log-native-diagnostics.py). Preserve original failure status and mark truncation. No diagnostic ZIP, log mirror or binary transport through logs. Keep private data out.             |
| Current-run status, selected matrix, small IDs and digests                   | Typed [job outputs](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idoutputs) for direct dependants. Use provider checks and annotations for verifiable job identity.                                                                                   | Require distinct keys and a complete roster. Reject missing, redacted, over-limit, duplicate or wrong-attempt output. A shared last-finished matrix output cannot represent all lanes.                                         |
| Machine inputs that must cross jobs                                          | One allowlisted Actions transfer, one day where the consumer completes in that window. Use outputs first for small independent host observations. Keep one-day compact lane transfers where the actual matrix needs file transport.                                                                 | An interrupted rerun reopens the authenticated original or reports an expired prerequisite. Never base later release credit solely on an ephemeral output.                                                                     |
| Installed-only diagnostics                                                   | In [installed qualification](../../.github/workflows/installed-qualification.yml), replace the current 30-day transport with a one-day archive for same-run consumers. Send routine outcomes to logs and summaries.                                                                                 | Check for any existing downstream report reader first. Preserve an exact bounded result only for a named machine or diagnostic consumer. No release credit.                                                                    |
| Native production and symbols                                                | Apply Q2 to the designated Windows/Linux pair. Keep ordinary PR native payloads and symbols separate at 30 days.                                                                                                                                                                                    | Capture production evidence once. Do not copy native trees or debugging symbols into every consumer artifact.                                                                                                                  |
| Release-capable CI and qualification                                         | Preserve one frozen archive per required custody window, aggregate proof, authenticated lane evidence and the existing up-to-90-day candidate policy.                                                                                                                                               | Reuse exact original references only while accessible for the full dependent window. An independently restorable copy is justified when the original expires sooner. No automatic renewal.                                     |
| Public registry evidence                                                     | Keep the exact-version install and download in each mandated lane. Transfer the validated metadata, layout evidence, audit, SBOM, signatures and digests needed by collection.                                                                                                                      | Exclude the transient public tarball from each upload once the staged archive and all consuming paths have been independently matched. Preserve existing 30-day original and 90-day aggregate recovery windows where required. |
| Writer inputs, outcomes, recovery and signed history                         | Keep the necessary original admission, exact intent, acknowledgements, journals, decision bytes and compact observations. Preserve the 90-day promotion admission, writer, prepared-history and observation requirements.                                                                           | Reopen the operation without the original workspace. Do not shorten custody merely because the immediate next job completed. Signed history must remain verifiable independently after Actions expiry.                         |
| Public distribution and durable evidence                                     | Keep the published npm package, GitHub immutable release assets, corresponding source, notices and indexed release evidence under their existing owners. Preserve later observations in approved signed history.                                                                                    | No generic storage releases, new branch, Git dump, new package, cache or paid service for transient CI files. Keep private evidence within its cleared destination.                                                            |

Keep automatic dependency caching disabled on release paths.
Where approved elsewhere, caches contain only replaceable inputs.
A cold cache must yield the same proof.
Use GitHub's [artifact and cache distinction](https://docs.github.com/en/actions/concepts/workflows-and-actions/workflow-artifacts).
Keep native analysis results in their current provider and retain the compact identity and required independent evidence for each decision.

**Protect log-dependent recovery.**
[Writer receipts](../../scripts/release-provider.js), [historical stage acknowledgement](../../scripts/stage-predecessor.js) and [rejected pilot reconciliation](../../scripts/release-recovery.js) already consume original job logs.
Read the correct job from the original attempt.
A partially rerun log archive may omit retained jobs.
Keep the existing repository retention policy.
Before expiry, capture the required originals through supported signed history only when its schema, byte allowance and disclosure rules permit it.
A missing log may use only the authenticated alternative admitted for that precise operation.
If none exists, stop that recovery route.
A conflicting live log always blocks credit.
A summary or reprinted message cannot replace the original.
Preserve privacy and runner command handling when rendering untrusted text.

#### Eliminate the large copies first

1. **Promotion and replay.**
   Trace [archived acquisition](../../scripts/archived-release-evidence.js) through [asset extraction](../../scripts/release-assets.js).
   Verify the outer archive and complete inner index in owned scratch.
   Keep the outer ZIP and expanded verification tree out of newly sealed transport once independent recovery is proven.
   Carry only the required canonical members and their original identifiers.
   Never strip an original signed or previously indexed bundle in place.
2. **Effect handoffs.**
   Start with [promotion](../../.github/workflows/promote-release.yml) and [its independent observer](../../scripts/complete-promotion.js).
   Use the verified admission as the common input.
   Retain only the new service-specific evidence for each writer and a small observation receipt for completion.
   Bind each to the exact original admission ID, transport digest, receipt hash, controller, operation, run, attempt and preceding service result.
   Reconstruct and verify the full expected member inventory in empty private scratch before any dependent action.
   Resolve only the declared predecessors.
   Reject cycles, unknown paths, missing members, ambiguous overwrites and stale or contradictory sources.
   Retain a complete independently recoverable bundle if the referenced bytes cannot cover the required lifetime.
   Apply the same proof to staging, registry and archive handoffs individually.
3. **Registry and native inputs.** [Registry qualification](../../scripts/qualify-registry.js) writes the downloaded tarball under the uploaded directory, while [the collector](../../scripts/release-registry-evidence.js) selects reports and inventories.
   Separate verification scratch from the upload allowlist.
   Verify each layout against the untouched package before discarding scratch.
   Preserve both platforms' real native proof and avoid an extra copy of files already inside the qualified package.
4. **Transport compression.** [The current packer](../../scripts/pack-artifact.py) writes stored ZIP entries.
   The [SDK](../../scripts/upload-evidence.js) and [writer](../../scripts/writer-evidence.js) transport prebuilt bytes.
   Outer action compression alone cannot optimize their members.
   Compare stored and deterministic DEFLATE profiles through the existing [Python ZIP API](https://docs.python.org/3.15/library/zipfile.html), including level 9 on compressible text.
   Measure native binary, report, lockfile and precompressed archive classes separately.
   Preserve already compressed bytes when another pass adds negligible benefit.
   Keep the project's tested Python runtime for the comparison and verify equivalent extraction with historical archives.
   Pin tested compressor inputs and preserve deterministic order, timestamp, permissions, source checks and exact original transport digests.
   Validate [bounded extraction](../../scripts/extract-artifact.py) on both hosts.
   Isolate Actions transport changes from immutable release assets and signed history formats.
   Introduce no new compression service or dependency.

**AC-013 · Demonstrate storage efficiency through the final consumer.**
Run a read-only inventory first, with complete pagination, unique IDs, observed sizes and earliest expiry by role.
Use existing verified member inventories to measure unique content separately from actual stored bytes, including independent copies required by different custodians.
Count each physical upload, including retries, for its time alive.
Report observed byte-hours separately from projected byte-hours at requested retention.
For the approved production pair, report the incremental exposure of up to 60 additional days separately.
Compare equal retention and identical evidence obligations before crediting savings.
Also report the actual total under the new cadence and retention.
Measure transfer bytes, job time, API demand and peak scratch to detect cost shifting.

On a matched 2.0.0 fixture with repeated members, require strictly fewer uploaded bytes and byte-hours, zero routine diagnostic artifacts, zero redundant public tarballs in lane uploads and no change in evidence or decisions.
Exercise a superseded PR, failed writer, partial rerun, missing log, expired reference, storage refusal and interrupted promotion from a clean process.
Verify the same outcomes with both old full bundles and the proposed compact representation.
A required upload failure blocks credit and preserves any unknown effect.
If compact recovery fails, retain the last verified representation and identify the missing consumer before further reduction.
A reference must not force a historical replay to execute downloaded code or grant the observer write access.
The maintainer reviews the result on the first ready-PR update, first promotion rehearsal and actual expiry.
No new deletion permission follows from a high byte count.

## Delivery slices

Use the [focused verification map](#focused-checks-and-independent-oracles) alongside each slice.
REQ-013 is a cross-cutting obligation.
Its first owner is SLICE-002 for transport, followed by SLICE-003 for native custody, SLICE-004 and SLICE-005 for CI, SLICE-007 for registry lanes, SLICE-008 for effect bundles and SLICE-010 for cleanup.
SLICE-012 verifies the combined result against AC-013.
The normal sequence is discovery, upload identity, native custody, suite parity and PR acceptance, followed by review, inspection and archive verification.
Rehearse restoration in parallel once the candidate contract is settled.
Prove pending-run handling before enabling the combined workflow changes.
Keep workflow locking independently reversible.
[SLICE-012](#slice-012--demonstrate-the-complete-release-journey) combines the selected paths in a nonpublishing rehearsal.

Each slice below names its requirement, decision, testable acceptance and quality scenario.
REQ and AC statements describe proposed requirements.
Evidence must be obtained during delivery.
OUT-001 governs provenance, delivery and recovery.
OUT-002 governs test selection and feedback.
Both apply when the same receipt is used to avoid repeat work.
All file locations are predicted edit or investigation points.
A different internal decomposition is valid if the stated consumer outcomes hold.

### SLICE-001 · Demonstrate the native handoff

**REQ-001 · DEC-001, DEC-005 · QA-001 · Entry after baseline and discovery authority.**
Prove that a reviewed production artifact can reach the actual 2.0.0 package freezer on each platform.
The [recorded origins](../../native/production-origins.json) name [run 42313255657](https://github.com/Hadden-Industries/json-quality/actions/runs/42313255657), attempt 1, controller `2d7b1473`.
Both jobs succeeded in build-only mode.
The run returned zero artifacts on inspection.
The old builder produced two clients.
Today's [Linux](../../native/prebuilt/linux-x64/component.json) and [Windows](../../native/prebuilt/win32-x64/component.json) manifests also require private engines.
The local trees measured 4,055,147 and 3,504,709 bytes respectively.
The measurements describe uncompressed files.
Billable storage remains unmeasured.

1. Recheck the origin tuple and availability through [the provider](../../scripts/release-provider.js).
   Record the distinction between absent, expired, access denied, changed bytes and an incomplete listing.
   Without altering the working tree, demonstrate the old two-member input failing the current staging and freeze contracts.
2. Use a disposable fixture with independently fixed package, component and provider observations to reach `freezeRelease` in [release preparation](../../scripts/release-prepare.js).
   Vary an engine byte while keeping the claimed successful job, and vary the source inputs while keeping the files.
   Do not derive the expected original from the tree being tested.
3. When separately authorized, capture both current originals through [native production](../../.github/workflows/native.yml) on the reviewed source.
   Inspect actual upload names, sizes, job identities, provider visibility and rights inventory.
   Exercise the maintained staging path and package freeze in an isolated candidate preparation.
   A producer run alone cannot replace release qualification.

**AC-001.**
The verifier observes a precise refusal before expensive release fan-out for stale inputs and a complete one-package manifest for the matching pair.
The local result establishes fixture behaviour only.
A green producer, matching checked-in hashes or self-derived expected files in [recipient fixtures](../../tests/recipient-inventory.test.js) cannot prove hosted origin.
If both real inputs are retrievable and match, reuse them.
Otherwise require fresh production of the affected pair before claiming hosted success.
If the freezer cannot consume a valid pair, isolate the first failing owner before changing any gate.
Retain input hashes, scopes and findings, then retire only task scratch.
This discovery can finish with a demonstrated blocker.
It cannot grant release credit.

### SLICE-002 · Follow one upload through qualification and replay

**REQ-002 · DEC-001, DEC-002, DEC-004, DEC-014 · QA-002, QA-013 · After the discovery trace.**
Start with the reference producer and one installed lane through acceptance, main observation and [release reuse](../../scripts/release-reuse.js).
Extend to compact lane and aggregate proof, retained consumers, native payloads, fresh security, registry and public evidence.
Keep current [effect receipts](../../scripts/writer-artifact-receipt.js) and direct admission ID, digest and receipt checks.
Do not collapse failed writers into successful producers.

Adapt `uploadNotice`, `acknowledgedArtifactReader` and `producedArtifacts` to the final reconciled upload outputs.
Record repository and workflow identity, original run, attempt, successful job and check, role, artifact ID, digest and size in the verified binding.
The notice may carry a subset when the provider supplies the rest.
Resolve copied jobs with `sameJobExecution` and full attempt inventories.
Check Actions App, suite, head, job URL, complete annotation pages, unique roles, artifact ownership, expiry and the downloaded digest.
Grant `checks: read` only where needed, including reusable caller ceilings.
Test approved fork execution separately.
An unavailable required read is a visible hold.
Never expose writer privileges to PR code.

**AC-002.**
A partial rerun reopens the retained lane from its original successful check, even when GitHub changes the displayed job ID.
A later upload with the same name cannot replace it.
Missing or duplicate acknowledgement, changed digest, mixed source, incomplete page or budget exhaustion stops credit.
Accept one reconciled upload whose role and bytes agree.
Keep the final uncached ref and run checks.
Prove a complete matrix fits one derived budget, including retry and exhaustion cases.
Adapt [donor job artifact tests](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/test/release-job-artifacts.test.js) into the local transport, CI and reuse tests.
Retain old readers for historical inspection and authorized recovery only.
Record the exact original transport digest even when newer uploads use a different compression profile.
Show that unpacked bytes, names, modes and complete inventories agree, that interrupted uploads reconcile without a second logical effect and that corrupt or oversized expansions fail before use.

### SLICE-003 · Make a native build usable without hand-edited origins

**REQ-003 · DEC-001 to DEC-005, DEC-014 · QA-001, QA-003, QA-013 · After SLICE-002.**
Extend [native producer](../../.github/workflows/native-producer.yml), [native staging](../../native/stage.py), origin generation and `acquireNativeProduction`.
Produce a reviewable two-platform origin update from completed, authenticated uploads.
Let the manual native workflow designate production explicitly before upload, with ordinary calls defaulting to the shorter retention class.
Require an authorized same-repository manual run and `verification_profile: full` for the longer window.
Build-only scope remains explicit and cannot assert test success.
PR input, artifact names or a reusable caller alone cannot select production retention.
Enforce the selection in [the native workflow contract](../../scripts/native-workflow-contract.js).
Resolve job IDs and upload identities from the provider after completion.
Keep building separate from selecting and committing the exact two component trees.
Avoid granting a build job repository write access or making a commit that must contain its own SHA.

- Verify both input sets, dependency and notice inventories, build scope, engine and client bytes, Linux executable mode and symbol evidence before publishing an origin update.
  Use the existing staging owner with explicit replacement only when authorized.
  Preserve its rejection of links, unknown members, wrong cohort and changed files.
  Pass an unexpected file through the adapter to the real owner without prefiltering it.
- Prepare both trees before final adoption.
  On interruption, preserve unrecognized files, label incomplete state and repeat verification of the same inputs.
  Publish component manifests last and the origin pair only after both trees agree.
  Packing requires a clean committed candidate.
  A production-only run may establish provenance but never substitutes for full native tests and sanitizers.
- Introduce an early read-only check for the origin pair before PR release-proof fan-out and explicitly fresh release work.
  Keep full member comparison at freeze.
  Do not make the standalone native workflow depend on existing valid originals.
  When reusing an already qualified candidate, validate its preserved chain under the agreed contract rather than automatically rebuilding it.
- Preserve the original provider, check, scope, source, inventory and digest observations with the exact native bytes already inside the qualified archive.
  Verify that [asset bundling](../../scripts/release-assets.js), [archived evidence](../../scripts/archived-release-evidence.js) and [checkpoint verification](../../scripts/qualified-release-checkpoint.js) can reopen them.
  Retain any required original ZIP separately only if a real consumer needs byte-exact transport.
  A locally generated digest cannot replace missing independent authentication.

**AC-003.**
Run fresh production through frozen package, installed checks and an offline archive reopen with the operational uploads unavailable.
Recompute each shipped member against retained independently authenticated observations.
If an original cannot be authenticated beyond expiry, report that limit and hold the affected claim.
Assert a requested 90 days for each designated production payload and 30 for both ordinary PR native payloads and separate Linux symbols.
Exercise a provider cap below the requested value and a missing earlier attempt.
Report the actual limit, then require fresh production where the original is indispensable.
Private or oversized custody requires an explicit new disposition.
Keep Linux symbol files outside npm.
The archive must meet 10,000,000 compressed and 20,000,000 unpacked bytes.
The 25,000,000-byte installed target remains an optimization.
Use recipient inventory, embedded release, startup and archive tests.

### SLICE-004 · Run the right tests and preserve equivalent results

**REQ-004 · DEC-002 to DEC-004 · QA-004 · Inventory work independent, integration after SLICE-002.**
Establish one classification for `tests/*.test.js` and `tests/native/*.test.mjs`.
Use the donor partition algorithm and [inventory assertions](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/test/workflows.test.js).
Select demonstrably producer-only tests once.
Retain platform, native, filesystem and runtime-sensitive work in every applicable lane.
Run installed behaviour against the transported archive in root and isolated layouts.
New unclassified tests default to runtime coverage.
Keep local `npm test` comprehensive and existing serial admission within each suite.
Route ordinary diagnostics to bounded job logs and summaries.
Test the one-day installed-only transfer through both layouts and a partial rerun, including the honest expired-input outcome.

Change [the reusable qualification workflow](../../.github/workflows/qualification.yml), [runtime selection](../../scripts/qualify-runtime.js) and [package commands](../../package.json) together.
Assign the duplicate same-input producer audit to one mandatory predecessor on each path.
Retain PR dependency review, fresh audits of frozen producer and recipient locks, public signature checks and all required CodeQL and native coverage.
An audit of a different graph or at a different decision time serves a different purpose.

Compare the exact bytes of root and isolated reports with per-layout digests captured when CI creates its receipt, then compare the permitted [compact projection](../../scripts/consumer-layouts.js) to the original fields.
Preserve layout-specific differences.
Fresh lanes must retain both check and format measurements alongside the result bundle even with `emit-proof` false.
Use [the performance validator](../../scripts/performance-contract.js) for observations, identities, cleanup and batching.
Apply the same checks to CI reuse, [assembly](../../scripts/release-evidence.js) and archived admission.
A fresh path has its own authenticated receipts and never fabricates a PR.

**AC-004.**
The partition union equals the independently enumerated files with no unintended overlap or omissions.
A new file runs in runtime coverage.
An intentional cross-platform test still runs on both platforms.
Prove one shared audit per identical graph and stage using actual invocation counts.
A missing isolated report, changed complete report with unchanged compact fields, missing measurement or mismatched native identity blocks both routes.
Record work counts and matched timing separately.
No new performance threshold or skipped runtime follows from the static overlap.

### SLICE-005 · Make PR and main results truthful

**REQ-005 · DEC-006, DEC-014 · QA-005, QA-013 · After SLICE-004.**
Preserve the live required context `CI / acceptance`, its Actions App source and strict branch currency.
Change the [event list and admission predicate](../../.github/workflows/ci.yml) together, along with [governance tests](../../tests/governance.test.js), the run roster and [CI trust](../ci-trust.md).
Under Q1, use `opened`, `reopened`, `synchronize` and `ready_for_review` for PRs targeting main.
Run full qualification on every such non-draft candidate.
An update after review starts requires no manual draft toggle.
A draft must never produce a reusable full receipt.
Do not rely on a skipped required job to block merging.
Use one unconditional terminal check that fails closed when the ready candidate lacks any mandatory result.
Ensure ready transitions provide a fresh required result for the latest integration.
Use per-PR cancellation solely for superseded CI.
Verify the latest eligible run before retaining the aggregate proof.
A cancelled predecessor may retain necessary evidence, but must never become the selected successor.
Measure storage per update and per merged PR so greater frequency cannot hide behind smaller individual uploads.
Keep approved fork qualification separate from same-repository release reuse.
Add merge-group support only if a queue is actually adopted and its distinct proof is specified.

**DEC-006 · Separate observation from acceptance.**
[Main observation](../../.github/workflows/main-qualification.yml) may successfully report a missing proof.
Expose its mode to a distinct terminal acceptance decision.
`REUSED` requires the current equal tree, ordered parents, unique merged PR, newest successful matching execution, policy, host and evidence.
`FULL_REQUIRED` fails qualification with an actionable reason and the existing explicit full dispatch route.
Operational errors remain visible.
An explicit full main run can establish `FULL` for its exact commit.
It cannot produce reusable PR proof.
An installed-only diagnostic remains separately labelled and cannot satisfy either full decision.
Do not add an impossible post-merge check to pre-merge branch protection.

**AC-005.**
Exercise opening a draft, becoming ready, ready updates, direct non-draft open, reopening, cancellation, a changed base, a fork, a failed mandatory job and both main modes.
Check the conclusions displayed by GitHub as well as script output.
Test a newer failed run superseding an older green one.
Only a verified same-repository successor may enter [candidate retention](../../scripts/candidate-retention.js).
Filter automatic cleanup to eligible push observations and revalidate the candidate independently.
A diagnostic, missing proof or a superseded run cannot trigger deletion.
If the strict required context disappears, restore the previous event and checker pair before expanding use.

### SLICE-006 · Match the owner's review to the actual dispatch

**REQ-006 · DEC-007 · QA-006 · After SLICE-002, integrate with SLICE-003 and SLICE-004 before staging.**
Extend [dispatch preflight](../../scripts/release-dispatch-preflight.js), `verifyDecision`, `assembleQualification`, `verifyController`, [writer admission](../../scripts/release-writer-admission.js) and historical readers together.
The current dispatch supplies exact qualification coordinates separately from the review.
The current controller comparison filters paths.
Require a current review to bind the candidate run and attempt, manifest digest, build and landed identities, controller, approved channel, prior defaults and relevant decisions.
Check the actual complete provider graph and successful qualification before using the approval.
Do not substitute the CI producer attempt for the release qualification attempt.

**DEC-007 · One decision over exact bytes.**
Use the complete native Git binary diff from authorized landed commit to controller, with external diff and text conversion disabled.
Bind both commits and the digest of the actual bytes, including changes outside the previous path list.
Define consistent Git options and inputs for local review and hosted comparison.
Test the equal-commit empty diff explicitly.
Keep the separate signed reservation for each writer attempt, pending-stage observation, owner identity and time checks.
The owner should supply each fact once.
Derive transport fields from the accepted record and compare them at every boundary.
Reopen the original decision and controller for recovery, preserving a separately reviewed forward fix.

**AC-006.**
A correct review on the selected successful attempt survives preflight, admission, writer startup and archived replay.
Reject a different attempt with the same manifest, an unreviewed binary elsewhere, stale controller, altered encoded input, wrong channel or acceptance preceding its subject.
Test the complete escaped dispatch under the existing 65,535-byte policy.
An unrepresentable request stops locally before reservation.
No approval is inferred from a green run.
Exercise dispatch, release contract, writer history and dependency-free startup tests.

### SLICE-007 · Prove private inspection and public installation

**REQ-007 · DEC-008 · QA-007 · After SLICE-006.**
Adapt the donor's owner-side staged-tarball command and [receipt verification at archival](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/scripts/release-assets.js).
The existing owner already downloads and inspects the stage.
Produce the receipt during that step, with no second download, standing credential or new approval service.

**DEC-008 · Approval stays interactive.**
The owner checks the exact staged ID through npm and supplies the downloaded regular file.
Reopen the original stage journal, acknowledged ID, run, attempt, controller, review, manifest, package, version, tag, expected and observed size, SHA-256 and npm integrity.
Check current guarded defaults and the actual embedded membership.
Record inspection time after acknowledgement and before approval.
On mismatch stop and preserve the original observation.
The verifier never approves, polls for a person, rejects or restages.
Only the owner approves through npm with 2FA.
A receipt records what the owner checked.
Its timestamp alone cannot establish that the inspection occurred.

Bind the receipt to the existing acceptance decision and check it against original public-job start times and acceptance time.
Keep sensitive downloads and raw private responses out of logs and public assets.
Retain only the necessary reviewed identity, digests and evidence suitable for that destination.
For lost responses require independent reconciliation of the original request before admitting the receipt.

Extend [registry qualification](../../scripts/qualify-registry.js) and [collection](../../scripts/release-registry-evidence.js).
Keep anonymous exact-version metadata, archive bytes, signature, provenance, CLI, SDK and both installation layouts in the supported matrix.
On each reference Node platform, retain the observed selected npm tag, version, original stage binding, check and observation time.
For pilot, verify the prior default remains unchanged.
For direct latest, require the selected version on both platforms.
Do not infer GitHub stable status from npm labels.
Reopen the records in [qualified release verification](../../scripts/qualified-release-contract.js).
For AC-013, verify the registry collector and archived reader using the compact lane upload after discarding its transient tarball.
Missing mandatory reports still fail.

**AC-007.**
A genuine staged file passes and a one-byte difference, incorrect stage, late inspection, stale job, wrong label or missing platform blocks approval evidence or archival as applicable.
A failed public proof preserves the original state and never repeats staging.
Use [donor staged tests](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/test/staged-tarball.test.js), [payload assertions](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/test/release-payload.test.js) and JSON registry fixtures.
Use synthetic stages locally.
Real inspection and public approval require an actual authorized release.

### SLICE-008 · Verify immutable publication independently

**REQ-008 · DEC-009 · QA-008 · After SLICE-007.**
In [GitHub archival](../../.github/workflows/github-release.yml), preserve the early assertion that an admitted writer must succeed.
Replace the result-only contract with a mandatory separate read-only completion job.
Update the current one-step assertion in `scripts/check-workflows.js`, the provider and run inventories, release history readers and [workflow tests](../../tests/release-workflow-contracts.test.js).
Retain exact historical recognition for old two-job archives and result-only runs.
Never make the new job optional just because it is absent from an old record.

**DEC-009 · Separate a mutation from its observation.**
The protected writer retains publication, journaling, draft and uploaded-byte verification, attestations and authorized classification.
Expose the actual effect artifact ID and digest.
The observer has no environment, write scope, npm publishing identity or OIDC.
Grant only necessary repository, Actions, checks and attestation reads.
Authenticate the job, original admission, exact writer receipt, decision, release ID, signed tag, immutable assets, recorded verification and current selected and protected labels.
Use the maintained native verification tools.
Recheck identities and inventory without rebuilding, redownloading unchanged payloads unnecessarily or rerunning the release.
Store a compact receipt separately.
Apply DEC-014 to the admission, npm, GitHub and completion handoffs in the promotion workflow too.
Prove read-only reassembly through `acquireOriginalOperation` and signed history for npm-only and two-service cases, including a failed writer.
No pending recovery may depend on a deleted or shorter-lived base.
A result recorded after publication cannot be inserted into the already immutable archive.
Preserve its retrievable binding through the existing history and recovery process.

| Observed state                                                            | Required result and allowed next operation                                                                                                                                                                                                   |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Writer failed, skipped or cancelled                                       | Fail the required gate. Preserve the journal and attempt. A later successful observation records reconciliation while the original job remains failed.                                                                                       |
| Writer succeeded, views still show the approved prior state               | Bound read-only retries by one five-minute observation deadline. On exhaustion retain `completion-unconfirmed`, last observed identities and useful retry time.                                                                              |
| New unrelated value, changed tag, unexpected asset or conflicting receipt | Stop immediately with a contradiction. Escalate to release owner. No provider mutation.                                                                                                                                                      |
| All observations agree                                                    | Record the original writer, current observer, selected channel, protected defaults, release ID and status. Stable direct latest requires the same immutable GitHub release as latest. Pilot and RC preserve the prior stable GitHub default. |

Provide an explicit archive mode through [the observation workflow](../../.github/workflows/verify-release-completion.yml) or a separate read-only entry point with equivalent admission.
Reacquire the original attempt and receipt after an interruption.
Use the existing supported signed recovery route when originals are unavailable.
A failed writer with a possibly completed effect enters reconciliation only.
An observer cannot complete missing classification writes.

**AC-008.**
Rehearse the 1.0.2 identity incident, delayed visibility, an unrelated third state, cancelled upload, exhausted budget and independent observer rerun.
Check actual request counts and no observer writes.
Verify the premature-success, dropped-job and permission regressions through the YAML checker and executed gate programs.
Use [donor archive](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/test/github-release.test.js) and [readback](https://github.com/Hadden-Industries/markdown-quality/blob/v4.0.1/test/release-readback.test.js) cases with local attestation, resilience and history coverage.

### SLICE-009 · Rehearse the three-package restore before publication

**REQ-009 · DEC-010 · QA-009 · After SLICE-003, SLICE-004 and SLICE-006.**
Adapt the donor rehearsal into a read-only manually selected workflow for Windows x64 and Linux x64 glibc.
Use candidate run, attempt and manifest digest as inputs.
Bind the guarded current label observations and the previously qualified immutable 1.0.2 target to each receipt.
Verify its source, public integrity, core and both historical companions.
Use [historical behaviour](../../scripts/historical-cli-1-0-2.js) with the archived command set.
Never assert the current standalone probe ran against an older product.

**DEC-010 · Test availability without moving it.**
Install the candidate and the exact prior distribution in separate clean recipients.
Exercise platform selection, the historical optional dependency, published contract and observable package behaviour.
Reopen the retained evidence with the real restoration and promotion readers.
Simulate unified to legacy to unified transitions against provider fixtures, including an interrupted npm-only restore, GitHub classification remaining unchanged when required, and guarded re-promotion.
Do not alter live labels to establish rehearsal.
Keep both platform receipts available for owner review before staging.

**AC-009.**
Both supported hosts can consume the correct old member and current package.
The receipts reject another candidate, platform, companion digest, unknown prior label, missing immutable target or changed default.
A missing receipt holds pre-publication readiness.
Use [the recovery contract](../../scripts/release-availability-contract.js), [family admission](../../scripts/release-family-admission.js) and [promotion tests](../../tests/promotion-service.test.js).
Rehearsal never authorizes or proves an actual rollback.

### SLICE-010 · Preserve pending operations and reject stale work

**REQ-010 · DEC-011 · QA-010 · After the admission and observer contracts are settled.**
Apply `queue: max` consistently to the existing `json-quality-release-mutation` group in `release-qualification.yml`, `stage-release.yml`, `github-release.yml`, `promote-release.yml` and `candidate-retention.yml`.
Keep cancellation of running mutations disabled.
This changes pending replacement behaviour.
It does not create an order of authority.
GitHub documents up to 100 pending entries and ordering by when a run starts waiting.
A queue can overflow.
Do not treat queued or cancelled requests as successful or assume unlimited delivery.

**DEC-011 · Revalidate after waiting.**
At execution and immediately before each external write, check the exact main controller, original admission, decision and reservation, live inventory, pending stages, tag and provider-specific guards.
The [pending-stage inventory](../../scripts/release-stage-inventory.js) expires after one hour.
Another stage-capable run can invalidate it even inside that window.
Do not weaken this check to make a queue drain.
Separate read-only storage reporting from the existing authorized cleanup path.
Report ownership, protected reasons, unknown consumers, actual expiry and potential future byte-hours by family without deleting or uploading an inventory dump.
Require a complete, stable inventory before destructive selection.
An exhausted bound, partial page or concurrent change preserves all ambiguous candidates.
Recheck exact IDs and digests, open PRs, successor integrity and pending consumers immediately before each eligible cleanup action.
Never expand existing deletion authority to logs, native originals, effects, signed history or release assets.
Expire stale work visibly, reconcile reservations and require refreshed observation and appropriate new attempt authority.
No automatic replay.
Keep registry qualification and observation read-only, with their own source checks.
Avoid nested acquisition of the same group.

**AC-010.**
Model an active writer, waiting request and incoming cleanup.
Verify the valid pending request is not silently displaced, cleanup revalidates protected consumers, stale requests issue zero writes and interruptions retain their original identities.
Exercise the provider behaviour in an authorized harmless rehearsal using a distinct non-production concurrency group.
If unsupported or incompatible with writer inventory, keep the current serialization and explicit pending-run reconciliation until resolved.

### SLICE-011 · Migrate workflow dependencies without changing the source of trust

**REQ-011 · DEC-012 · QA-011 · Independent discovery, integrate after workflow changes.**
Use [GitHub's lockfile semantics](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles) and [the extension contract](https://github.com/github/gh-actions-lock/blob/v0.5.1/README.md).
Start with a nonpublishing workflow in a separately authorized isolated trial.
Test hosting eligibility, generated format, permissions, approved installation source, runtime availability and rollback before enrolling writers.
Run the supported generator for the selected workflow.
Compare its complete dependency graph and resolved commit identities to the current reviewed pins.
Keep dependency upgrades separately attributable.

**DEC-012 · The provider owns lock resolution.**
For enrolled workflows, the generated `.github/workflows/actions.lock` owns resolved action identities.
Never hand-edit it.
Use `gh actions-lock --verify-local` for offline coverage and `gh actions-lock --verify` for connected provenance verification after authorized setup.
The current [pin projector](../../scripts/project-action-versions.mjs) remains authoritative for unenrolled references only.
Revise the checker, action catalogue, Dependabot handling and update guide so an old projection cannot revert an enrolled dependency.
Keep coverage of reusable workflow calls and each defining workflow separately.

For every `./` local action identify the actual workspace checkout.
A `$/` action runs from the workflow commit.
Convert only where those sources are intended to coincide.
Prove the selected commit with deliberately different candidate and controller fixtures.
Preserve workspace-dependent references with complete explicit nested coverage where supported.
Otherwise leave that workflow SHA-pinned and record the precise hold.
Test generation and loading with zero project dependencies on protected writers.
Do not add an extension installation to a privileged writer.

**AC-011.**
A clean lock verifies, a missing transitive action or changed repository identity is refused, and PR, reused, fresh and writer paths select their intended source.
Rehearse a reviewed revert to the complete SHA catalogue and matching checker.
Keep this migration separately releasable under the November decision.
An unverified migration never replaces working pins.

### SLICE-012 · Demonstrate the complete release journey

**REQ-012 and REQ-013 · DEC-013, DEC-014 · QA-012, QA-013 · Integrates SLICE-001 through SLICE-010 and the actual dependency mode selected in SLICE-011.**
The maintainer owns integration and serializes changes to workflow schemas, `check-workflows.js`, job inventories, evidence selection and generated documentation.
After the common binding and schema decisions, suite classification, the staged inspection fixture, recovery rehearsal design and lock research can proceed independently.
Do not parallelize competing changes to a shared receipt or the same workflow.
Re-evaluate scope and proof when the integration base changes.

1. Exercise a clean original candidate through both installation layouts, the complete frozen matrix and release reuse.
   Require zero repeated package builds, source suites, native validation, runtime matrices and performance corpora on eligible reuse.
   Continue to run the required source admissions, current frozen-graph audits and original analysis compatibility checks.
2. With the same reviewed inputs, make evidence unavailable in a fixture.
   The normal path stops before fresh fan-out.
   Exercise a separate explicitly requested fresh qualification through the same acceptance consumers.
   Fresh builds may have different provenance and digests.
   Require identical evidence obligations and exact byte continuity within each journey.
   Main full, fresh release and native production are separate operations.
   Confirm the full native tests and sanitizer evidence for the selected inputs independently when the fresh release graph does not run them.
3. Rehearse stage, public registry, archive, completion, promotion, interruption, restore and re-promotion against controlled provider responses.
   Verify the cold CLI entry points without project dependencies on writer paths.
   Use actual immutable 1.0.2 records where safely readable.
   Synthetic current public responses must be labelled simulated.
4. Under separate authority, verify nonpublishing hosted jobs for the exact accepted revision, including a partial rerun, an actual fork-safe permission path when available and the independent archive observer against read-only evidence.
   The existing effect workflows are live writers.
   Never dispatch them as dry runs.
   Recheck the live ruleset and environment configuration before enabling a changed controller.

**AC-012.**
An independent verifier can start from the original evidence, recover the selected attempt and identify exactly one allowed next operation at each interruption.
The release owner receives a candidate-specific readiness decision with unmatched claims still open.
Attach the AC-013 comparison to that decision through the existing report.
Show actual evidence consumers, measured storage, projected retention, rejected omissions and recovery outcomes.
Local success cannot establish provider approval, live immutability or delivery.
Complete the runbook in [its template](../release-templates/release-operations.md.in), update CI trust, supported policy projections and relevant release diagrams, and verify generated text with the maintained projector.
Remove stale schema-4-only descriptions of new promotion and obsolete one-size retention statements.

## Verification and decision evidence

### Quality scenarios

The maintainer owns CI measures and capacity.
The release owner owns production, authorization, custody and recovery measures.
The independent verifier records the actual result and contrary evidence.
P0 denotes a release or trust constraint.
P1 denotes a required engineering outcome for the affected slice.
Runtime savings beyond the demonstrated work reduction remain an optimization.
The scenario number identifies its corresponding AC and verification row unless otherwise specified.
QA-013 follows the changed evidence through the contributing slices and the final handoff.

| Scenario    | Source, stimulus and affected boundary                                                     | Required response and production signal                                                                                                          | Verification and risk                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| QA-001 · P0 | A producer expires or a developer changes one client or engine before package freeze.      | Reject before expensive work. Identify platform, input digest and reason. A valid pair yields two records for one archive.                       | Compare an independent roster and the frozen tar. A stale build otherwise gains credit.                                        |
| QA-002 · P0 | GitHub reuses earlier jobs in a partial rerun with overlapping names.                      | Exactly one acknowledged artifact per role. Emit original attempt, check and ID, request totals and remaining budget.                            | Reorder inventories and inject conflicting or truncated observations. Misattribution would survive promotion.                  |
| QA-003 · P0 | An operator reopens evidence after transfer expiry.                                        | All required archive members and origins verify, or the exact unavailable claim stays blocked. Report earliest expiry and retention owner.       | Cold reopen with the operational source disabled. Avoid permanent dependence on temporary storage.                             |
| QA-004 · P1 | A contributor adds a test or a fresh lane misses a measurement.                            | No omitted test or layout. One classification per file and no duplicate identical audit. Summarize selected counts, timing and missing evidence. | Compare independent enumeration, command traces and altered receipts. Avoid a cheaper incomplete matrix.                       |
| QA-005 · P0 | GitHub updates a ready PR or main cannot reuse its evidence.                               | One truthful acceptance result for the current subject. Zero qualification credit for skipped, stale, diagnostic or unknown work.                | Inspect latest check suite, PR merge eligibility, main summaries and cleanup selection. Avoid misleading green.                |
| QA-006 · P0 | An owner reviews attempt one and a caller presents attempt two or another controller.      | Refuse before a protected effect. Show mismatched subject only.                                                                                  | Replay exact review bytes through preflight and writer intake. Avoid transferring authorization.                               |
| QA-007 · P0 | An owner observes different private bytes or a public reference host sees another default. | Reject the receipt or public acceptance and retain the original stage. Show platform, channel and mismatch.                                      | Use independent hashes, both host reports and original check intervals. Avoid approving different bytes.                       |
| QA-008 · P0 | A service accepts a write before the runner fails or a read lags.                          | No replay. Record confirmed, contradictory or unconfirmed within the observation budget and preserve failed status.                              | Count outbound effects and inspect independent receipt. Avoid double publication.                                              |
| QA-009 · P0 | A maintainer needs to restore 1.x after adoption of the unified package.                   | Both previous installations and the guarded simulated return pass with zero live writes. Record target digests and host results.                 | Verify historical package contents and independent receipt replay. Avoid a nominally available but unusable rollback.          |
| QA-010 · P0 | Concurrent cleanup and publication wait past an inventory deadline.                        | No stale write or deletion of protected bytes. Report queue delay, decision age and reservation outcome.                                         | Interleave controlled requests and check nonproduction queuing. Avoid lost or obsolete requests.                               |
| QA-011 · P1 | A changed nested action or checkout resolves to another source.                            | Reject enrolment or execution, preserve approved pins and report the differing identity.                                                         | Compare provider verification and actual loaded source. Avoid authority drift.                                                 |
| QA-012 · P0 | A release owner receives a mixed history after interruption.                               | Every claim resolves to the correct frozen subject or an explicit hold. Report exact open obligations and next safe action.                      | Independent reconstruction from the final handoff. Avoid conflating preparation, publication and completion.                   |
| QA-013 · P1 | Frequent PR updates and repeated release handoffs multiply retained bytes.                 | Less storage for equivalent proof, with unchanged recovery and no diagnostic archives. Report per-role byte-hours and expiry.                    | Compare the matched fixture, interrupted continuation and independent reconstruction in AC-013. Lost evidence is a P0 refusal. |

### Focused checks and independent oracles

Commands here are maintained entry points inspected in source.
Their results remain outstanding until delivery.
Run from the repository root with the approved toolchain.
For the test files below use `node --test --test-concurrency=1` followed by the named literal paths under `tests/`.
Extend the existing cases or add narrowly scoped tests where current fixtures cannot express the requirement.
The proposed cases do not exist merely because a file is named.

| Slice and claim                      | Existing test files or command                                                                                                                                                            | Independent expectation                                                                                                                                                                 |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 001 and 003 · Native custody         | `recipient-inventory.test.js`, `embedded-release.test.js`, `release-assets.test.js`, `npm run check:shipment`                                                                             | Native input inventory, independently hashed original files and actual tar headers. Dry-pack shipment checks alone cannot prove origin.                                                 |
| 002 · Upload ownership               | `artifact-transport.test.js`, `ci-proof.test.js`, `release-reuse.test.js`, `candidate-retention.test.js`                                                                                  | Original check, provider artifact metadata and independent ZIP digest, including late visibility and pagination.                                                                        |
| 004 · Coverage and parity            | `ci-hardening.test.js`, `consumer-standalone-proof.test.js`, `native/orchestration-benchmark.test.mjs`, `release-assurance.test.js`, `npm run benchmark:orchestration`                    | Tracked files, actual executed files and fresh versus reused report subjects. Use matched check and format workloads and retain samples.                                                |
| 005 · Event and verdict              | `governance.test.js`, `ci-proof.test.js`, `candidate-retention.test.js`, `npm run check:workflow-contracts`                                                                               | Actual required context and event payload, mandatory results and exact candidate. With live read authority use `node scripts/github-governance.js --check`.                             |
| 006 and 007 · Owner and registry     | `release-dispatch.test.js`, `release-contract.test.js`, `release-startup.test.js`, `release-workflow-evidence.test.js`, `recipient-inventory.test.js`                                     | Independently calculated Git delta, review bytes, stage response, raw npm tarball and selected tag.                                                                                     |
| 008 and 010 · Completion and queuing | `release-workflow-contracts.test.js`, `release-attestation-readiness.test.js`, `release-asset-verification.test.js`, `release-resilience.test.js`, `release-writer-history.test.js`       | Execute actual terminal steps. Apply an independent sequence of provider observations and inspect the outbound method and count.                                                        |
| 009 · Restore                        | `promotion-service.test.js`, `release-history-preparation.test.js`, `release-assets.test.js`, `release-workflow-evidence.test.js`                                                         | Prior immutable membership, public integrity, observed labels, two independent installed recipients and a fresh verifier process.                                                       |
| 011 · Dependencies                   | `governance.test.js`, `release-workflow-contracts.test.js`, `node scripts/project-action-versions.mjs --check`, native lock verification after setup                                      | Previously approved catalogue, resolved upstream commits, nested graph and executed workflow identities.                                                                                |
| 012 · Cumulative integration         | `npm run check:version`, `npm run check:source`, `npm run check:product`, `release-security.test.js`, `release-reuse.test.js` and the selected hosted paths                               | Compare scope from the starting revision to the final candidate. Credit unchanged matching results once. Cover independent installation, build, platform and release duties explicitly. |
| 013 · Storage across slices          | `artifact-transport.test.js`, `candidate-retention.test.js`, `release-assets.test.js`, `release-workflow-evidence.test.js`, `release-writer-history.test.js`, `promotion-service.test.js` | Compare independently enumerated files, actual ZIP sizes, provider metadata, signed originals and cold offline replay. Prove only authorized candidates can be removed.                 |

Keep validation, scheduling logic, child-process serialization, owner input parsing, archive extraction and receipt comparison real.
Mock only external GitHub and npm responses, time, process interruption and unavailable external services at their boundaries.
Use temporary Git objects, independent manifests and a real consumer invocation.
Do not serialize expected data using the very writer under test.
Run with fresh and reused state, deliberately interrupt after each external acknowledgement and repeat observation from a clean process.
Count retries separately from provider effects.
A structurally valid workflow still requires hosted evidence of its permissions, event behaviour and resulting jobs.

**DEC-013 · HISEW handoff.**
Before a managed execution, bind actual literal paths, dependencies and discovered focused check IDs for the accepted slices in its implementation arrangement.
Use the maintained implementation procedure.
Preview cumulative scope through `verify-change-execution --list-only` when engine-managed and use the owning verification runner for selected checks.
A focused result leaves wider obligations outstanding.
Use all-selection qualification for a full claim.
Record exact revision, workflow and dependency identities, test selection, omissions, runner and tool versions, result, artifact digest and storage reference for each applicable AC.
Reverify changed consumers after repairs.
Preserve unrelated work and staging.
Only separately authorized commits use the installed committing-to-git skill's `commit create` workflow with signature verification.
No branch or worktree creation is assumed.

## Production acceptance and recovery

### Rollout and observation

1. **Prepare.**
   Freeze the accepted baseline and compare it with the source to be integrated.
   Inventory old attempts, active reservations, expiry and evidence consumers.
   Introduce readers and fixtures before switching current writers.
   Retain only the version-specific readers required by actual historical operations.
2. **Prove.**
   Complete the smallest consumer check, then the cumulative matrix, read-only hosted rehearsal and independent assessment.
   The release owner confirms applicable controls, licences, installability, rights, archive limits, recovery evidence and exact supported host coverage.
   Existing native tests, CodeQL, frozen-lock audits and specialist security assurance are separate.
   On Codex the designated independent security provider is Codex Security under the applicable HISEW controls.
   Record the exact target, scope, coverage, dispositions and independent fix verification in restricted evidence.
   No scan is requested here.
   Unavailable required evidence leaves release readiness open pending an accountable alternative.
3. **Introduce.**
   Coordinate the first ready PR, ordinary merge and main decision.
   Recheck the exact Actions App, strict branch protection, selected actions, environments and publisher bindings.
   Preserve the old working pins until the separate locking trial passes.
   A failed admission stops the rollout before the next effect.
4. **Release only under separate authority.**
   Use the exact qualified package and owner decision.
   Confirm the two-host restore rehearsal, tag, staged inspection, manual npm approval, public recipients, immutable archive, read-only completion and any separately selected promotion.
   Retain a human-readable summary per transition with the subject, mode, evidence expiry, decision and next eligible action.
5. **Observe.**
   The maintainer reviews the first changed PR and merge, and the release owner reviews the first publication immediately after completion and at the first operational expiry.
   Reopen retained evidence then.
   Compare work counts, elapsed and runner time, retained byte-hours, missing receipts, unresolved effects and restore usability with OUT-001 through OUT-003.
   Reassess at the next release or sooner on any failure.

Use bounded structured summaries with run links, version, job role, selected attempt, digest, measured counts and reason codes.
Keep raw decisions, private package contents, personal paths, credentials, temporary download URLs and unredacted logs out of public summaries.
Check every member before public archival.
Preserve signed decisions only at their intended disclosure level.
No untrusted candidate code, extracted scripts or lifecycle hooks run in privileged admission or recovery.
Retain pinned tooling, disabled checkout credentials and narrow [writer setup](../../.github/actions/setup-writer/action.yml).
Keep the npm, GitHub archival and promotion environments distinct.

### Abort and recovery rules

| Boundary                                   | Stop condition                                                                            | Safe next action and owner                                                                                                                                                                                                                                                        |
| ------------------------------------------ | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before a write                             | Changed inputs, expired evidence, missing approval, wrong tool identity or invalid policy | Maintainer restores the last reviewed workflow and matching readers or fixes forward. Requalify the affected subject. Preserve the last verified candidate.                                                                                                                       |
| During staging                             | Lost response, incomplete upload, unexpected pending item or interrupted approval         | Release owner reconciles the original request, stage ID and public state using signed history and provider evidence. No automatic retry or rejection. Absence of evidence is not proof of no effect.                                                                              |
| Public package or immutable archive exists | Post-write verification fails, views disagree or an observer times out                    | Preserve the failure. Reobserve under read-only authority. An actual missing change needs a fresh scoped decision and reservation. Never replace published bytes, move tags or republish a version.                                                                               |
| Partial promotion or restoration           | npm and GitHub differ from the approved outcome                                           | Release owner compares recorded prior and target values for each service. Reconcile confirmed effects, stop on a third value and execute only a separately authorized remaining transition. Restoration cannot revoke prior downloads. Repair defective bytes with a new version. |
| Evidence cleanup                           | Ownership, completeness, replacement or a consumer is uncertain                           | Retain bytes. Revalidate successor and references immediately before any separately authorized cleanup. Preserve published assets, original journals, required checkpoints, unresolved attempts and active PRs.                                                                   |

Resume at the first unconfirmed boundary using the original identities.
No automatic fallback to fresh qualification or a weaker verifier.
Preserve recovery material through its last consumer.
Use the approved recoverable route for eligible local scratch after verification and record surviving material, custodian, reason and next reassessment.
Never place generated environments in a synced drive or change persistent host environment variables as a setup shortcut.

**Replanning triggers.**
Reopen only the affected decision if the actual provider cannot expose original checks, a valid matrix exceeds measured capacity, the retained evidence cannot be authenticated, a necessary consumer outlives its source, a production input must be disclosed to a new audience, required checks cannot express the selected PR cadence, or locking changes which source executes.
Record the failed observation, alternatives and independent work that remains valid.
A regression against a sound contract calls for repair and affected verification.
A change to accepted behaviour, cost, authority, custody or recovery needs an explicit decision before dependent work.
The maintainer records closure against the accepted baseline.
The release owner separately decides whether the evidence is sufficient to publish.
