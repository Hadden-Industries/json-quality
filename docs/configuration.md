# Configuration and schemas

Start with the built-in policy.
It checks two-space indentation and Unicode NFC without a configuration file.

To change a rule, add `.json-quality.json` at the root you pass to the CLI.
Specify only the settings you want to change.

- [Exclude files or directories](#exclude-files-and-directories) from repository checks.
- [Override a rule for a path](#sparse-overrides) to preserve exact Unicode sequences.
- [Register schemas with Ajv](#public-schema-registration) or [open an example policy](../examples/policy.json).

## Default policy

The package uses defaults when it verifies that the chosen root has no policy file.
A malformed, inaccessible, linked or changed policy file is an error.
Policy lookup stops at the chosen root.

Defaults select fixed two-space JSON presentation, NFC checking and ordinary physical rewrite eligibility.
The `prettier-json` identifier names this layout.
No external formatter runs.
Git metadata and installed dependencies have built-in boundaries.
By default, tracked JSON under those boundaries remains checked and protected from generic writes.

Root and nested npm lockfiles receive structural checks by default.
Their producers own all rewrites.
Their admitted empty `/packages/` key does not exempt other quality rules.
Names such as `vendor`, `dist`, `generated` and `coverage` alone do not establish external ownership.

## Exclude files and directories

Put `exclude` at the top level of `.json-quality.json`.
For example, to skip a root directory, every visible generated directory and a particular file, use this policy.

```json
{
  "exclude": ["vendor/**", "**/generated/**", "tests/broken.json"]
}
```

The same list applies to tracked and untracked paths, including npm locks, JSON Lines and recognized unsupported dialects such as JSONC and JSON5.
A regular excluded file is skipped before decoding, source-size admission or quality checks.
An absent list or `[]` leaves ordinary discovery unchanged.
Git ignore files continue to protect writes independently.
They do not determine check coverage.

| Pattern                 | Effect                                                                           |
| ----------------------- | -------------------------------------------------------------------------------- |
| `vendor` or `vendor/**` | Skip the root subtree, including hidden descendants.                             |
| `**/vendor/**`          | Skip a directory named `vendor` at any visible depth.                            |
| `.tools/vendor/**`      | Reach the hidden `.tools` directory explicitly.                                  |
| `*.json`                | Match root names ending in `.json`, including a directory with that ending.      |
| `tests/*/trace-*.jsonl` | Match one intervening directory and a filename with the given prefix and suffix. |

Patterns are case-sensitive and use forward slashes relative to the selected root.
A single `*` stays within one name.
A whole `**` segment spans zero or more visible segments.
A partial wildcard is allowed only once in the last name.
Each leading dot must appear explicitly in its pattern segment.
After a directory matches, its entire subtree is outside automatic selection.
The first matching pattern explains a decision.
A direct match takes priority over an ancestor within that pattern.
There is no negation or re-inclusion.

Use distinct nonblank strings.
Do not use absolute paths, backslashes, drive prefixes, trailing slashes, empty segments, `.`, `..`, question marks, braces, character classes or extended globs.
The root policy is always checked when present.
Naming it directly as an exclusion is invalid.
An exclusion cannot discharge a required output, provider input, protected expectation or logical linkage.
If a known omission leaves only the root policy after provider delivery, the complete check fails with exit 2.
Narrow the patterns to restore coverage.
Pruning alone gives no information about files inside a directory.

Use `check -- tests/broken.json` for a deliberate read.
Automatic formatting skips excluded paths.
A named repair, preview or policy-aware stdin transform refuses them.
See [CLI scope](cli.md#root-and-path-selection) and [trusted Git policy](ci-trust.md#policy-and-source-boundaries).

## Sparse overrides

Preserve decoded Unicode globally:

```json
{
  "defaults": { "normalization": "preserve" }
}
```

Or preserve only selected authored paths:

```json
{
  "schemaVersion": 4,
  "exceptions": [
    {
      "paths": ["protocol/**"],
      "normalization": "preserve",
      "owner": "Protocol owner",
      "reason": "Decoded sequences are part of the protocol."
    }
  ]
}
```

A preserve override keeps presentation checking and eligible formatting.
It never grants byte identity: use protected-byte or producer ownership contracts for signed/canonicalized data.
Normalize requires NFC eligibility and refuses a mixed selection containing any preserved source before writing.
Potential NFC-equivalent keys under preserve produce `nfc-key-collision-risk`, a separate non-blocking event.
Exact decoded duplicates, invalid Unicode, unsafe numbers and enforced NFC collisions remain errors.

### Protect producer-owned files or exact values

Use `allowSourceRewrites: false` for producer ownership.
Use `nfcExemptStringValues` only for exact decoded value identities with their existing owner, reason, pointer/record, SHA-256 and byte-length pins; keys cannot receive this exemption.
Use `exceptions[].excludeUntrackedSources` for an untracked-only boundary.
It retains tracked checks and write protection unless the new root list also excludes the path.
Conflicting explicit exceptions fail; list order never supplies last-wins precedence.
Built-in protected npm ownership cannot be overridden into generic write permission.

## Input and effective policy

`JsonQualityConfiguration` is the sparse input type.
`resolveJsonQualityPolicy(configuration?, {capacityLimits?, runtimeControls?}?)` returns an independent, deeply frozen `JsonQualityPolicy`.
`defaultJsonQualityPolicy` is a deeply frozen value, not a factory.
The resolver rejects executable getters/serializers, proxies, cycles, unsupported prototypes, holes and hidden/symbol properties without executing caller code.
Repeated acyclic values are snapshotted independently.
Caller mutation cannot change a resolved policy, another session or the package baseline.

Invocation controls govern bounded snapshot/bootstrap work before configuration controls can affect execution.
Source-byte, depth, workspace and elapsed-time limits remain distinct.
Policy resolution never gives configuration an undocumented producer-value ceiling.
Filesystem and immutable Git policy bytes still pass through the strict native reader before materialization and resolution.

A missing `schemaVersion` means the configuration contract shipped with the installed package.
Pin the package and lockfile for reproducibility; long-lived managed policies can explicitly specify `schemaVersion: 4`.
Old explicit schema markers and retired field names are rejected.
There is no interpolation, remote schema retrieval, executable configuration, `extends` or implicit migration.

## Public schema registration

All four public document schemas use JSON Schema 2020-12 and compile offline with strict Ajv 2020 validation.
Install Ajv in your own project to run the example below.
JSON Quality ships its own precompiled validators.

| Package export            | Logical identifier                                                             |
| ------------------------- | ------------------------------------------------------------------------------ |
| `configuration-schema`    | `https://github.com/Hadden-Industries/json-quality/schema/configuration/v4`    |
| `effective-policy-schema` | `https://github.com/Hadden-Industries/json-quality/schema/effective-policy/v4` |
| `source-contract-schema`  | `https://github.com/Hadden-Industries/json-quality/schema/source-contract/v4`  |
| `event-schema`            | `https://github.com/Hadden-Industries/json-quality/schema/event/v7`            |

These are logical identities, not HTTP download endpoints.
Retrieve the actual files through package exports and register them locally:

```js
import { Ajv2020 } from "ajv/dist/2020.js";
import configuration from "@hadden-industries/json-quality/configuration-schema" with { type: "json" };
import effectivePolicy from "@hadden-industries/json-quality/effective-policy-schema" with { type: "json" };

const ajv = new Ajv2020({ strict: true });
ajv.addSchema(configuration);
const validateEffectivePolicy = ajv.compile(effectivePolicy);
```

`contract-cohort` inventories the coupled configuration, source-contract, event and native-protocol versions.
Upgrade the single package and verify the component selected for this platform.
`npm run check:public-schemas` checks strict admission for the four exported schemas; `build:types` regenerates source/schema declarations.
Types do not replace runtime validation.

Producer, installation, acquisition and verification controls belong to their documented operations.
They cannot become source-admission overrides or repository-policy fields through an unknown property.
Repository `transformControls` governs finite rewrites; invocation fields override only named policy fields.
See [resource controls](resource-limits.md), [API](api.md) and [CLI](cli.md).

## Provenance and migration

Execution `configurationOrigin` is one of `repository-file`, `repository-absence`, `git-blob`, `git-absence`, always with the root-relative path `.json-quality.json`.
Git origins include exact `commitId`; only `git-blob` includes `blobId`.
Present file/blob origins require `configurationBytesSha256` and canonical decimal `configurationByteLength`; absence omits both, rather than hashing an invented empty file.

`defaultPolicySha256` hashes exact packaged `assets/default-json-quality-policy.json` bytes.
`assets/json-quality-policy-inputs.json` is a readable generated inventory: `schemaVersion: 1`, sorted unique local `files`, and sorted unique runtime package names in `dependencies`.
It stores paths and dependency names, with no cached checksums or whole-package metadata entry.

Producer tooling uses dependency-cruiser to discover transitive literal imports and adds explicitly declared non-module policy resources.
`npm run sync:policy-inputs` regenerates the inventory; `npm run check:policy-inputs` rejects drift, unresolved or computed imports and unsafe paths.
Dependency-cruiser remains a development dependency and is not loaded by the consumer runtime.

### Identify the resolver version by its inputs

At runtime, `policyResolverInputsSha256` hashes this compact UTF-8 JSON tuple without a trailing newline:

```text
["json-quality-policy-resolver-inputs-v2",
 [[relativeInputPath, sha256OfActualFileBytes], ...],
 [[runtimePackageName, declaredDependencySelector], ...]]
```

Both lists follow the inventory's sorted order.
File identities come from actual installed implementation, schema and default bytes, with regular-path and containment checks.
Dependency selectors come only from the selected entries in the installed root manifest's `dependencies`.

Changing package version, description, keywords or scripts does not change this policy fingerprint; changing a selected input's bytes or dependency selector does.
Package/archive identity and installed dependency integrity remain separately verified; this fingerprint is not an artifact signature or a complete dependency-tree inventory.
The versioned preimage distinguishes it from older manifests that stored checksums; historical event identities retain their original meaning.

### Identify a specific policy invocation

`policyInputsSha256` hashes the UTF-8 compact JSON array below, with no trailing newline, in this exact order:

```text
["json-quality-policy-inputs-v1", cohortVersionAsDecimalString,
 defaultPolicySha256, policyResolverInputsSha256, originKind,
 ".json-quality.json", trustedCommitIdOrNull, gitBlobIdOrNull,
 configurationByteLengthOrNull, configurationBytesSha256OrNull]
```

Every item is a string or null; the displayed line breaks are explanatory and are absent from the compact preimage.
This identifies policy inputs, not effective-policy serialization.
Absent configuration and explicit `{}`, or two whitespace spellings of equal configuration, retain different provenance.

Invocation resource overrides are excluded from this tuple and remain separately recorded with command/core/component identity and resolved resources.
Freshness still verifies actual filesystem observations or immutable Git authority.

### Migrate policy fields and diagnostics

Migrate earlier policy `allowFormatWrites` to `allowSourceRewrites`, `preserveNfcValues` to `nfcExemptStringValues`, and the old nested `exceptions[].exclude` to `excludeUntrackedSources`.
The top-level `exclude` list has a broader scope and is never inferred from an old exception.
Their restrictions, pin bytes and tracked-source protections remain.

Public policy admission is now `resolveJsonQualityPolicy`, selected path contracts use `resolveJsonSourceContract`, and input/effective schemas and types have distinct roles.
CLI machine output uses `--ndjson`.
Use `check --stdin` for unnamed raw input, or add `--raw` for a named stream that needs raw framing and contract selection.
Repository sessions use `check()`.
See [resource migration examples](resource-limits.md#migrating-earlier-controls) for quota renames and split overrides.

Diagnostic identities change without broadening their detection predicates:

| Earlier identity                                                               | Current identity                                            |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| `json/no-empty-keys` / `emptyKey`, or `json-quality/meaningful-keys` / `empty` | `json-quality/no-empty-keys` / `emptyKey`                   |
| `json-quality/meaningful-keys` / `whitespace`                                  | `json-quality/no-surrounding-key-whitespace` / `whitespace` |
| `json-quality/interoperability` / `noncharacter`                               | `json-quality/no-unicode-noncharacters` / `noncharacter`    |
| `json-quality/interoperability` / `integer`                                    | `json-quality/no-unsafe-integers` / `integer`               |
| `json-quality/normalized-strings`                                              | `json-quality/nfc-strings`, retaining message identities    |

Review exact expected-negative pins through these mappings; preserve source hashes, lengths, spans and scalar evidence.
Canonical diagnostic digests must follow the migrated identities through their existing digest owner.
Historical oracle bytes retain their original identities.
