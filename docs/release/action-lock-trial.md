# Workflow lock trial and rollback

## Current decision

Keep every production workflow and local composite action pinned to the full commits in the [Action catalogue](action-versions.json).
No workflow is enrolled.
The organization used Team at the 2026-12-15 observation, and the repository required full SHA pins.
[GitHub’s workflow dependency lockfile documentation](https://docs.github.com/en/actions/concepts/security/workflow-dependency-lockfiles) identifies Enterprise Cloud as the hosting prerequisite.
Recheck eligibility, repository policy and actual hosted enforcement before changing the source of authority.
Passing a local command supplies no hosted execution evidence.

The isolated pilot used portable GitHub CLI 2.107.0 and [gh-actions-lock v0.5.1](https://github.com/github/gh-actions-lock/blob/v0.5.1/README.md).
The nonpublishing [JSON qualification workflow](../../.github/workflows/json-quality.yml) has two direct action repositories and no workspace action dependencies.
The generator changed just the four external references.
It preserved the separate producer, trusted source and candidate checkouts.
The [generated workflow](../../tests/fixtures/action-lock/.github/workflows/json-quality.yml) and [generated lock](../../tests/fixtures/action-lock/.github/workflows/actions.lock) are test inputs outside the active workflow directory.

| Pilot dependency          | Owner ID | Repository ID | Reviewed commit                            |
| ------------------------- | -------- | ------------- | ------------------------------------------ |
| actions/checkout@v7.0.1   | 44036562 | 197814629     | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| actions/setup-node@v7.1.0 | 44036562 | 189476904     | `949feb2413d6458794dcd2491c4babbbce0c15c1` |

Both native verification modes reported `valid: true`, extension `v0.5.1` and lock format `v0.0.3`.
The generated lock SHA-256 was `a00c936c978ded91993b24c70e031345d8aa08f7f7815cb66e3ddf9f4503226e`.
The workflow SHA-256 was `5ad7259975e123186984092094a453e299c98fe65852dc951066cade5776fdcc`.
The original pinned workflow SHA-256 was `653b2bd4b3b268ab9fdfc0fd05e5c2fb9a490d0b71e9c9e5f8194cec189ae4e0`.

## Repeat the checks

1. From the original trial revision (`ba9bae1`), run `node scripts/verify-action-lock.mjs --compare` with the developer dependencies available.
   This compares the exact fixture and dependency identities to the catalogue used in the trial, then reconstructs the original workflow in memory.
   In the current checkout, run `node scripts/project-action-versions.mjs --check` and `npm run check:workflow-contracts` to verify the active pins.
2. Use a separate, authorized trial directory containing the reviewed workflow under its original relative path.
   For a new trial, run `gh actions-lock .github/workflows/json-quality.yml` there with the approved tool and service access.
   This generator can write files and contact GitHub.
   Review the entire generated graph, owner and repository IDs, all commits and workflow changes.
   Never hand-edit the generated lock or combine an upgrade with migration.
3. For an exact repeat with the approved extension available, run `node scripts/verify-action-lock.mjs --verify-local <trial-directory>` to check offline coverage.
   Separately run `node scripts/verify-action-lock.mjs --verify <trial-directory>` with authorized service access for connected provenance.
   Both modes select just the pilot workflow and fail on warnings.
   The connected extension records a local run log.
   Neither command installs tooling or grants enrollment.
   The adapter requires the recorded input bytes.
   A new approved trial needs new evidence.
4. Keep workspace actions at `./`.
   They follow the checkout used by the job, including the native producer’s explicit workflow checkout.
   A `$/` reference instead selects the action from the defining workflow commit.
   The [extension limitations](https://github.com/github/gh-actions-lock/blob/v0.5.1/README.md#limitations) exclude traversal of workspace actions and external reusable workflow calls.
   Check each caller and defining workflow independently.
   Keep every affected workflow pinned while its nested dependencies or checkout identity remain unproved.
   Protected writers receive no extension installation or new project dependency.

## Update or roll back

Dependabot’s existing GitHub Actions group continues to propose changes to active SHA references.
Review the upstream release and immutable commit before changing the catalogue.
Project approved updates with `node scripts/project-action-versions.mjs --write`, then repeat both active checks.
The projector refuses writes while an unadmitted lock occupies the active provider path.
Keep the historical fixture outside routine update projections.

A future enrollment change must first establish hosted eligibility, compatible pin policy, verified generation and a successful hosted nonpublishing run.
That change must transfer only enrolled references to the generated lock and update the checker, projection scope and Dependabot handling together.
Leave every other reference under catalogue control.
For rollback, restore the reviewed workflow, matching catalogue, checker and update policy together.
Revert the pilot lock only if it has no other enrolled consumers.
Use the maintained generator for any remaining enrolled graph.
Recheck the full retained SHA inventory and the workflow contracts before use.
The current rehearsal in [the pilot tests](../../tests/action-lock.test.js) performs the reverse projection only on a disposable copy.
