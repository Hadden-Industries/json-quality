# Security policy

## Reporting a vulnerability

[Report a vulnerability privately on GitHub](https://github.com/Hadden-Industries/json-quality/security/advisories/new).
If that channel is unavailable or unsuitable, email [security@haddenindustries.com](mailto:security@haddenindustries.com).
Keep vulnerability details out of public issues and pull requests.
For a conduct incident, use the [private conduct reporting process](CODE_OF_CONDUCT.md#reporting-an-issue).

### What to include

- **Affected installation.**
  Give the exact version or source commit, OS, architecture, and Node and npm versions.
- **Reproduction.**
  Include the invocation, relevant configuration and a minimal non-sensitive input.
- **Impact.**
  Describe what you expected, what happened and any known mitigation.

Remove credentials, personal data and unrelated document content.
Arrange any sensitive evidence through the private channel.

### After reporting

Maksym Shostak / Hadden Industries handles reports manually.
Response and resolution times are not guaranteed.
Coordinate disclosure privately while a fix or effective mitigation is investigated and qualified.

## Supported versions

See the [current release and platform requirements](docs/support-and-release.md).
Include the exact installed version or source commit in your report.
Older versions remain available for reference.
Backports require a separate decision from the project owner.

Use current security patches within a [supported Node.js family](docs/node-runtime-compatibility.md).
The minimum compatible version can lack later security fixes.

## Security-relevant behavior

The [consumer contract](docs/consumer-guide.md) describes the package's input, discovery, resource and write guarantees.
Suspected path escape, unintended writes, protected-input modification, source-triggered execution, corruption of JSON meaning or numeric lexemes, and bypass of a caller-selected finite resource limit are useful private reports when reachable.
Also report compromised package acquisition or evidence admission with the exact selector and observed identity.

Repository configuration and native document providers are selected by the trusted operator; JSON content does not grant executable configuration or shell authority.
Checking and inventory must not install tools or rewrite input documents.

Explicit normalization has different semantics from formatting and must retain collision checks.
Replacement is guarded per file; later failures must report completed and unprocessed paths truthfully.
Concurrent hostile filesystem mutation is outside the documented supported guarantee.
These expectations guide reports and do not assert that documentation or passing tests prove security.
