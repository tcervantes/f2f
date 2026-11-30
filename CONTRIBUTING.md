# Contributing

Contributions should be focused, documented and covered by regression tests.
Use synthetic conversation text and generated test credentials. Do not include
real conversations, invitations, credentials or private participant information
in issues, tests or pull requests.

Everyone taking part in the project is expected to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Development

Run `npm ci` and `npm run check` from the repository root. Commit the generated
standalone client when source changes affect it. See the [README](README.md)
for browser tests and the [protocol specification](MLS-PROTOCOL.md) for the
security boundaries that changes must preserve.

Changes affecting pairing, cryptography, participant admission, recovery,
expiry or privacy require a focused security assessment and corresponding
regression coverage. Report suspected vulnerabilities privately as described
in [SECURITY.md](SECURITY.md).

## Licensing

The first-party source distribution uses the [Apache License, Version 2.0](LICENSE).
Contributors must have the right to submit their work under those terms.
Identify third-party material and retain its original copyright, license
and attribution notices. A contribution under Apache 2.0 does not by itself
transfer copyright ownership to Keynell LLC.

