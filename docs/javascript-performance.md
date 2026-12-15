# JavaScript orchestration performance

Use the checking and formatting benchmarks to measure Git child processes, execution time and memory on a named corpus.
Use the platform’s own measurement method when comparing results.

## Windows CLI comparison

This comparison uses the [1.0.2 release](https://github.com/Hadden-Industries/json-quality/releases/tag/v1.0.2) and a locally packed [2.0.0 build at `6a3b9df3`](https://github.com/Hadden-Industries/json-quality/commit/6a3b9df3ace75398f221cdf22c291a506dd3fe45).
In the larger repository, a formatting preview across **all files** took 3.47 s in 2.0.0 and 7.84 s in 1.0.2.
For **one file**, the result depends on whether you need the rest of the repository checked before writing.

Each time is the **median of five runs** in milliseconds, with the minimum and maximum in parentheses.
The percentage is the change in median elapsed time from 1.0.2, calculated before rounding.
Negative values mean less time.
The ranges overlap for some operations, so small differences such as the 5% change in repository checking may be noise.

### With 10 MiB of other JSON

The repository contained a target with a 150 KiB string payload, a policy file and 64 other JSON files.
Checks and whole-repository previews covered the same files in both versions.
For named formatting and normalization, 1.0.2 ran repository preflight and 2.0.0 checked just the selection under the applicable policy.

| Operation                    |          1.0.2 (ms) |          2.0.0 (ms) | Change |
| ---------------------------- | ------------------: | ------------------: | -----: |
| Check one file               |       339 (327–476) |       199 (179–315) |   −41% |
| Preview formatting one file  | 2,449 (1,803–3,034) |     831 (682–1,352) |   −66% |
| Format and write one file    | 2,334 (2,138–4,238) |   1,111 (982–1,519) |   −52% |
| Normalize and write one file | 2,887 (1,953–3,041) | 1,296 (1,070–1,463) |   −55% |
| Check the repository         | 1,116 (1,031–1,146) |   1,060 (966–1,129) |    −5% |
| Preview formatting all files | 7,836 (6,115–9,856) | 3,468 (2,676–4,859) |   −56% |

### With only the target and policy

Removing the 64 other files reversed the result for named writes.
Formatting took 17% longer and NFC normalization took 33% longer with the new defaults.
Formatting stdin returned identical output in 60% less time.

| Operation                    |        1.0.2 (ms) |          2.0.0 (ms) | Change |
| ---------------------------- | ----------------: | ------------------: | -----: |
| Check one file               |     316 (302–332) |       192 (184–205) |   −39% |
| Preview formatting one file  |   869 (849–1,316) |     714 (710–1,193) |   −18% |
| Format and write one file    |     878 (861–909) | 1,027 (1,005–1,538) |   +17% |
| Normalize and write one file |   774 (734–1,243) |   1,032 (969–1,289) |   +33% |
| Check the repository         |     420 (408–439) |       382 (378–412) |    −9% |
| Preview formatting all files | 1,017 (834–1,091) |       808 (732–947) |   −21% |
| Format stdin                 |     452 (447–677) |       180 (168–186) |   −60% |
| Print the version            |       75 (71–105) |         72 (66–166) |    −3% |

### Keeping repository preflight

Use `--preflight=repository` in 2.0.0 to keep the 1.0.2 checks while limiting the repair to the named file.
With 10 MiB of other JSON, formatting and writing one file took 3.02 s with repository preflight, compared with 1.11 s for the 2.0.0 default and 2.33 s for 1.0.2.
See the [migration guide](migration-guide.md#update-command-arguments-and-repair-selections) for the corresponding commands.

| Other JSON | Operation                    |          1.0.2 (ms) | 2.0.0 with repository preflight (ms) | Change |
| ---------- | ---------------------------- | ------------------: | -----------------------------------: | -----: |
| 10 MiB     | Preview formatting one file  | 2,449 (1,803–3,034) |                  2,000 (1,709–3,304) |   −18% |
| 10 MiB     | Format and write one file    | 2,334 (2,138–4,238) |                  3,021 (2,472–3,755) |   +29% |
| 10 MiB     | Normalize and write one file | 2,887 (1,953–3,041) |                  2,980 (2,573–3,723) |    +3% |
| None       | Preview formatting one file  |     869 (849–1,316) |                      765 (736–1,138) |   −12% |
| None       | Format and write one file    |       878 (861–909) |                  1,191 (1,106–1,378) |   +36% |
| None       | Normalize and write one file |     774 (734–1,243) |                  1,221 (1,048–1,955) |   +58% |

### Installed size

The Windows installation went from **83.3 MiB in 789 files** to **9.0 MiB in 221 files**, an 89% reduction in bytes.
The 1.0.2 total includes the Windows native companion and runtime dependencies.
The 2.0.0 package contains both native platforms and has no required npm dependencies.
These totals sum regular file lengths under each installation's `node_modules`, excluding npm's hidden lockfile and command shims.
Download size and filesystem allocation can differ.

### Reproduce the CLI comparison

The measurements came from one Intel Core i5-10600K machine running Windows x64 (build 26300), Node.js 26.15.0 and npm 12.2.3.
They describe synthetic inputs on this host.
Linux timings may differ.

1. Install the two versions in separate directories outside the test repositories, with lifecycle scripts and binary links disabled.
   Include the matching Windows companion for 1.0.2.
   For the measured 2.0.0 revision, stage the package with `stageCore` from `scripts/package-stage.js`, pack that directory and install the tarball.
   Verify the installed files against their archives.
2. Create two empty Git repositories with a tracked `a.json` and `.json-quality.json`.
   Use schema 4 with defaults `formatContract: "prettier-json"`, `allowSourceRewrites: true` and `normalization: "NFC"`.
   In one repository also track 64 formatted files named `peer-0.json` through `peer-63.json`.
   Each contains its numeric `id` and a string `payload` padded with `x` to make the file exactly 160 KiB including the final LF.
3. Use [the measured fixture generator](https://github.com/Hadden-Industries/json-quality/blob/6a3b9df3ace75398f221cdf22c291a506dd3fe45/scripts/selection-workload.mjs) in the source checkout.
   Call `targetFixture(153600, true)` for a 150 KiB string payload and the number `1.00`.
   Use its formatted `candidate` for checks and its compact `original` for formatting.
   For NFC writes use the decomposed `original` from `targetFixture(153600, true, 0, "normalize")`.
   Reset the input before each invocation.
4. From the fixture root, start a fresh Node process with the installed package's `src/cli.js`.
   For file commands include `--ndjson --root .` before any `-- a.json` operand.
   Compare `check-files` in 1.0.2 with `check` in 2.0.0 for the named check, and run `check` without operands for the repository.
   Use `format --dry-run`, `format --write` and `normalize --write` for named repairs, repeating each with `--preflight=repository` on 2.0.0.
   For the full preview use `format --dry-run` in 1.0.2 and add `--all` in 2.0.0.
   In the smaller fixture also run `--version` and pipe the compact input to `format --stdin`.
5. After pilot runs, rotate the order of the versions and preflight options across five rounds.
   Time process launch through exit and output collection, excluding installation, fixture setup, npm launcher overhead and result verification.
   Filesystem caches may be warm.
   Verify the exit status, reported scope and counts, output bytes and actual file contents before comparing medians.

All 170 measured invocations succeeded.
All 60 writes matched the expected target bytes, and the other files stayed unchanged.
The source benchmarks below use their own timing boundaries and inputs.

## Reproduce a measurement

Run these from the repository's installed development environment:

```sh
npm run benchmark:json-checking
npm run benchmark:json-formatting
npm run benchmark:orchestration
node scripts/bench-orchestration.js --workload format --files 500 --repetitions 20 --assert-batching --output /absolute/path/format.json
node scripts/bench-orchestration.js --workload format-preview --files 50 --changed 10 --repetitions 5 --assert-batching --output /absolute/path/preview.json
node scripts/bench-orchestration.js --workload format --files 100 --changed 100 --repetitions 5 --output /absolute/path/changed.json
node scripts/bench-orchestration.js --workload check --files 30 --records 50000 --repetitions 5 --output /absolute/path/census.json
```

Compare formatting, streaming, policy resolution, the identity rule and fresh CLI processes with a second source tree.
For a baseline extracted from a Git archive, run `node scripts/restore-native.js` in the complete extracted source tree before measuring a revision that stores its components outside Git.
Include `src`, `schemas`, `assets`, `native/prebuilt`, `package.json` and `package-lock.json`.
Run the driver from the candidate's development environment.

```sh
node scripts/bench-hotpaths.js --baseline /absolute/path/to/baseline --output /absolute/path/hotpaths.json --repetitions 9
```

The runner alternates variant order after one warmup per cohort and asserts matching diagnostics or verdicts.
Formatting times cover the public writer on the same 300 records with and without whitespace changes, plus a long string missing its final LF.
The value cases pass the same records and long string as JavaScript data.
The normalization cases compare 512 short strings that need NFC repair with their already normalized equivalents.
Each sample must produce the exact expected text.
Streaming uses the same 256 KiB string body with 8-byte, 1 KiB and 64 KiB chunks.
Compare source and diagnostic hashes, native memory peaks and duration across those sizes.
The pin cases measure source contract admission, policy resolution and source checking separately.
The exception cases load policies with 128 and 1,024 distinct literal paths.
The path case resolves 2,048 names against an already loaded policy and checks the matched owners in order, including overlapping rules.
Identity timings report ESLint rule time, parsing and total elapsed time separately.
Two fixtures read a serialized value 1,000 times through chains of eight and 40 aliases.
Both must report the original serializer exactly once.
A branching fixture must also report analysis exhaustion under the default limits.
Source timings include checking and closure in a fresh session, with installed component acquisition warmed separately.
CLI timings include fresh-process startup, component verification and output delivery.
Use the same locked dependencies and native compiler configuration in both checkouts.
The output retains measured source and native artifact identities and refuses source drift.
Run one benchmark process at a time; timing remains diagnostic.

Use `--baseline /absolute/path/to/plain-baseline-clone` for alternating paired baseline/candidate orchestration runs.
Use a baseline with its matching verified native components.
The harness never resets or rewrites either source checkout.
It writes an owned synthetic temporary repository, then removes it after success or failure.
An explicit `--output` also writes the selected report file, including failed attempts.

The source identity is checked before and after sampling; changing measured inputs invalidates the comparison.
Git commands use the product's sanitized environment.
The benchmark stages its tracked fixture in the index without creating a commit.
The identity includes the lockfile and measurement scripts; each orchestration sample records the loaded native identity, which must remain stable per variant.
Use one benchmark process at a time and preserve the complete JSON output, including failed attempts.

## Measure named file selection

Start with the tiny controls.
Use an existing, empty scratch directory outside Git and a new path for each report.
The optional baseline is the extracted pre-change source tree with its own embedded components.
The controller runs that version’s original named preflight and compares it with explicit repository preflight.
It uses the original selected check command on the baseline only.
Each trial checks the runtime, native component and measurement files against the recorded digests before and after the command group.
After the supervisor confirms that all children have stopped, the controller verifies the membership, lengths and digests of the unrelated files.
The report records this independent readback under `corpusVerification`, outside the timed interval and the product’s access counters.
The worker uses a private home for Git configuration so an operator’s global ignore rules cannot change the measured selection.

```sh
node scripts/bench-selection.mjs --candidate . --baseline /path/to/old --scratch /path/to/scratch --output /path/to/control.json
node scripts/bench-selection.mjs --candidate . --baseline /path/to/old --scratch /path/to/scratch --mode matched --payload-bytes 153600 --repetitions 3 --output /path/to/noise.json
```

Set `--python` to the process observer’s interpreter if it differs from `PYTHON` or `python`.
Check that the malformed neighbour fails full preflight and that only the requested files are read by the selected transform, apart from policy inputs.
Run `--mode writes` separately to verify actual destination bytes, native acknowledgements and no-op counts in fresh roots.
Stop if a control fails.
Keep the report and its progress file.
If the supervisor cannot confirm cleanup and quiescence, inspect `retainedScratch` and the process domain before removing anything.

Freeze the host, source and component identities, repetitions, order, noise estimate and tolerance before expanding.
Record the last two values with `--noise-ms` and `--tolerance-ms`.
They describe the comparison and do not change resource limits.
Use the candidate alone with `--selected-only` and either `--mode matched` or `--mode writes`.
Keep the payload at 153600 bytes and set `--scratch-reserve-bytes` for the volume.
Run the following combinations sequentially.

| Unrelated data               | `--unrelated-bytes` | `--unrelated-files` |
| ---------------------------- | ------------------: | ------------------: |
| Sentinel only                |                   0 |                   0 |
| 100 MiB                      |           104857600 |                  64 |
| Same bytes across more files |           104857600 |                 512 |
| 1 GiB                        |          1073741824 |                 512 |

Compare the same operation and process state across rows.
The selected route and full preflight provide different guarantees.
Read the range and median alongside open counts, Git output bytes, retained native bytes, replacements and digests.
The report keeps every observation and counts accepted samples separately.
Only accepted samples contribute to the range and median.
If none pass, all three timing statistics are `null`.
Command timing includes instrumentation and excludes fixture setup and process launch.
Warm calls reuse imports and filesystem caches are uncontrolled.
Scratch sampling gives a lower bound.
The probe observes Node file access and native registrations.
It cannot count arbitrary operating system calls or external provider execution.
Use the separate installed provider fixture for provider behaviour.

## Bounded work in the Node runtime

Source capture copies each borrowed view before requesting the next fragment.
It combines up to 32 nonempty fragments into one body of at most 64 KiB, then waits for the native exchange before reusing the buffer.
The native store indexes each body once, so small producer chunks require fewer index inserts and lookups.
For a complete writer-owned buffer, the Node binding can send the request, body and EOF in one exchange when all three frames fit.
The worker still applies the frame limits in order, and the host correlates both the admission and capture replies.
Larger buffers and control requests keep the fragmented transport.
Lazy producers still wait for admission before supplying the first byte.
Repository and selected-file checks reuse one 64 KiB read buffer across serial physical reads in each execution.
Each pass still opens the file and verifies its observations and bytes independently.

Policy snapshots and native requests share the same count of escaped JSON string bytes.
They charge blocks of 4096 UTF-16 code units, finishing a surrogate pair at a block boundary.
This keeps deadline and quota checks bounded without repeating BigInt accounting for every character.
The policy snapshot still rejects malformed UTF-16.

For an unchanged document the writer checks whitespace positions against the fixed layout, then requires native presentation and formatting eligibility on the original capture.
It reserves workspace using the indexed value count and returns the original text.
This saves the second capture and comparison, so aggregate quotas count fewer captured bytes and transformed sources.
Repository preflight still checks the full selected policy on the candidate and rechecks filesystem freshness.

For changed text the writer measures output size, reserves space, renders and independently checks the resulting layout, ordered values and exact number lexemes.
Long strings use bounded byte searches and copies, with escape handling across scheduling boundaries.
The writer yields on input and output progress, including indentation expansion.
Formatting launches no child process.
Prettier remains a development reference for comparing the bytes.

For `formatJsonValue`, producer admission counts compact UTF-8 bytes and the extra whitespace separately.
If the formatted text including the final LF fits in 64 KiB and both transform byte limits, the platform serializer emits the fixed indentation directly.
The writer checks that text against the expected byte length, layout and native rules before returning it.
This path needs one capture and keeps the compact byte count for workspace accounting.
Larger values and tighter source limits use compact serialization followed by the ordinary text writer.

For NFC repair, a normalized value of at most 64 KiB fits in one native range.
The writer checks the offset and length, encodes the replacement and consumes the range before the next read.
Larger values retain the separate materialization reservation and release.
The decoder preserves a leading U+FEFF inside string values.
Whole-file BOM admission, key rules, collision checks and the native check of the complete repaired document still apply.

## Generated admission and indexed selectors

Ajv generates standalone validators from the exported schemas during development.
The generator embeds code point counting and structural equality for JSON data.
It refuses new runtime imports.
The generated files participate in the policy fingerprint wherever the resolver uses them.
Run `npm run build:validators` after changing a schema or the producer compiler; `npm run check:validators` checks exact output drift.
The compiler owns files in `src/generated`; they are not hand-formatted.
Syntax, the identity rule, schema parity tests and the generation check still apply to them.
Event validation dispatches on its required, unique type tag; Ajv verifies that the schema branches are disjoint during generation.
The exported JSON Schema remains unchanged and independent differential tests use its ordinary `oneOf` meaning.

For exceptions and source presentation rules, the generated validator groups entries by their first path.
For linked documents it uses the document path.
It stores a previous index per item and a map of the latest index per group for the duration of the check.
Distinct paths need no pairwise comparisons.
Within each group it still compares complete JSON values in the same reverse order as Ajv, preserving duplicate positions and diagnostics.
Rules sharing the same first path can still require quadratic work.

During contract resolution, simple literal paths and the fixed directory before a wildcard can rule out a match early.
Every remaining candidate goes through Node's POSIX glob matcher, including extended patterns and paths with dot segments or repeated separators.
The filter keeps rule order, overlap diagnostics and the separate root exclusion grammar intact.

NFC pin uniqueness uses the closed pin fields with length-delimited keys, preserving object-key-order independence and duplicate positions.
Native document-pin lookup compiles decoded pointers into a SQLite trie under the existing allocation and spill ledger.
The parser follows matching prefixes once; digest buckets always retain exact decoded-byte comparison.
Root pins, array indices, escaped segments, duplicate keys and missing or changed pins keep their existing meaning.
JSONL record-selector resolution remains separate from document-prefix matching.
Closed source and policy schemas admit pin shapes once; a separate semantic owner enforces preservation restrictions after that admission.
The raw source CLI loads neither repository execution nor transform owners.

The identity rule indexes contract attachment lines, destructuring paths and static object properties once per file.
Each walk keeps a set of active ancestors and removes a node when its visit ends.
This avoids copying all ancestors at every step and allows sibling paths to revisit a shared binding.
The rule reports each serializer as it finds it, preserving traversal order without building intermediate lists of origins.
Only direct syntax and binding facts are cached.
Simple declarations incur the same first-visit charge as a one-node destructuring pattern.
An exhausted step budget stops further sink inspection, while the frame limit applies to the current path.
Exhaustion and unused contracts still produce diagnostics.

## Rewrite freshness work

Every changed-file replacement still requires a fresh full repository check of captured peer bytes, policy, authorities and membership.
The writer reads current physical observations through one native indexed cursor, including acknowledged replacements, and reuses one 64 KiB read buffer after each source settles.
It retains no repository-wide JavaScript inventory and does not reuse an earlier hash as a current filesystem observation.

The private writer operation acknowledges intermediate mutations without computing discarded repository totals.
Explicit admission and final status still calculate the complete totals, and the legacy native request mode retains its replies.
Path-bearing mutation envelopes do not gain extra fields.
Changed candidates are visited once, with only the fixed policy candidate held until last; a zero-change count bypasses that effect traversal but still performs final freshness checks.

Post-write directory membership uses count- and byte-bounded batches of at most 16 paths and 256 estimated encoded bytes within the existing control-fragment workspace.
Each entry retains its ordered filesystem and cancellation checks; batches settle before the directory's final observation.
Small request quotas and oversized names retain the original singleton query.
Replies return a missing ordinal rather than echoing paths or provenance.

These changes reduce metadata round trips and allocation without removing the repeated full-byte reads.
With many changed files, that required I/O still grows with the changed-file count times repository size.
A future snapshot or transaction design would need independent race and recovery evidence before replacing that guarantee.

## What ignore batching changes

Repository formatting and explicit normalization query Git ignore rules in bounded batches before selecting physical write candidates.
Each batch holds at most 256 paths and at most 64 KiB of encoded input, further reduced to one quarter of a lower configured output allowance.
Captured output is bounded to the smaller of the Git admission ceiling and 256 KiB.

If repeated rule metadata fills a capture, the settled query is retried in smaller batches before selection; a failing singleton remains incomplete.
The native census retains the checked inventory.
During discovery, JavaScript temporarily reserves the exact tracked file exclusions that can also appear in the directory walk.
The batch's input, captured output, decoded records and metadata receive a managed control-state reservation before allocation.

Git remains the ignore-rule authority, including nested rules, negation, forced tracked files and local excludes.
The query uses the [Git ignore protocol](https://git-scm.com/docs/git-check-ignore) with `--stdin -z --no-index --verbose --non-matching` and receives a complete record for every path.
Incomplete, duplicate, unexpected, malformed UTF-8 or inconsistent results fail preflight.
The existing sanitized Git environment also governs ignore queries.

After the last provisional format preview, the writer rechecks repository freshness and reads the selected candidates again from the native index.
It checks each candidate's current policy and repeats the bounded Git queries before reporting success.
This second pass catches changes made while a consumer paused on a preview record.
An actual replacement still has its own fresh permission query immediately before the write.

Source containment checks at open and EOF and CLI schema validation remain enabled.
A frozen object is not a schema credential, and a matching root pathname is not a stable filesystem identity.

## Git inventory and linkage

Discovery hashes the raw NUL-delimited index stream in chunks.
Each Git process owns a strict streaming UTF-8 decoder so even a split code point remains part of its original record.
The reader checks every record's framing and stage separator before handing JSON paths to the asynchronous census.
Freshness checks stream and hash the full index again, including non-JSON entries, and reject any digest change.
All passes retain the Git byte limits, deadline, cancellation and process cleanup.

When the admitted policy contains no linked document expectations, the final pass can skip resolving each source contract again for linkage.
Physical source rechecks, provider verification and logical inventory closure still run.
Directory traversal keeps its current buffer size and explicit handle lifecycle.

## Read a benchmark report

The workload recipe specifies JSON count, changed-file count and additional tracked non-JSON records.
Use `--excluded-files N` to add invalid tracked JSON matched by a file pattern and `--pruned-files N` to add invalid untracked descendants under one excluded directory.
Keep at least one included document for these comparisons.
The harness checks emitted decisions and terminal counts against the synthetic inventory.
For example, run `node scripts/bench-orchestration.js --workload check --files 30 --excluded-files 100 --pruned-files 1000`.
One policy JSON file is additional to `--files` and counts toward the relevant limits.
`check` and `normalize` accept up to 49,999 documents plus the policy under the default 50,000-source admission limit.
`format` and `format-preview` select all eligible fixture files and accept up to 4,095 documents plus the policy under the default 4,096-path transform limit.
The report records the runner's `--files` ceiling as `workload.maximumDocuments`.

Each variant gets one warmup, followed by all retained repetitions, with alternating order.
Reports distinguish process wall time, session duration, event-phase observations, real child counts, sampled parent RSS/V8 memory and native managed/scratch peaks.
Census and rewrite events have separate phase buckets; failed reports retain the available recipe, environment, identities and raw samples.
Node's native diagnostics channel observes actual children; imported ESM process functions are not replaced.

### Process-tree memory by platform

Schema-2 reports add a fresh process observer for every warmup and retained sample, with raw `observations` and each retained sample's matching `tree` record.
The outer controller gates a fresh Python worker until its process domain is established; only then can that worker start the Node probe and product children.

- **Windows** reports peak committed bytes for the worker and descendants in a Job Object with breakaway disabled and kill-on-close protection.
- **Linux** samples the sum of resident pages in a dedicated session/process group every 10 ms, including the worker.
  Sampling can miss short peaks or processes and count shared pages more than once.

The outer observer controller is excluded on both platforms.
The current probe and product child topology does not create detached Linux sessions/groups; such a topology change requires requalifying observation coverage.
Windows committed bytes and Linux sampled RSS have different meanings and must not be compared as the same metric or added to parent/native memory values.

Reports include method, units, process-count meaning, sample count/cadence, elapsed time, exit, timeout/cancellation, quiescence and cleanup outcomes.
Observation errors, surviving descendants, malformed workload output or changed identities fail qualification and retain available observations; there is no parent-only fallback.
Only the fresh owned domain is terminated on failure, and the observer removes its private scratch after cleanup.

Python must be available (`PYTHON` can name its explicit executable).
Exact syscall counts, energy state and background-load isolation are not measured.
The probe exercises installed repository sessions; CLI serialization is covered separately by functional qualification.

### Interpret timings and the batching assertion

Timing is diagnostic until platform/runtime cohorts have accepted budgets.
Median, sampled p95 and range are descriptive; a five-sample p95 does not establish a service objective.

For the short paths in the fixture, `--assert-batching` expects one Git ignore process per batch of up to 256 eligible files, including the policy.
Both a no-op write and a format preview have two passes because permissions may change after preflight.
Each revision runs its own recorded SDK probe so a paired comparison preserves the original selection syntax.
The preview workload also checks selected and changed counts, candidate delivery and the absence of writes.

CI retains separate Windows/Linux runtime-lane reports using the existing runtime matrix and dispatch semantics.
Performance reports use separate artifacts so archive and release-evidence layouts keep their existing roots.

The [implementation plan](https://github.com/Hadden-Industries/json-quality/blob/main/docs/plans/2026-10-26-javascript-performance-implementation-plan.md) preserves the original audits and the safety conditions for omitted or optional experiments.
