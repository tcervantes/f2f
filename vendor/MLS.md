# MLS bundle

The browser loads ts-mls 1.6.4 with MLS 1.0 ciphersuite 0x0001 (X25519, AES-128-GCM, SHA-256, Ed25519) and draft ciphersuite 0x0021 (ML-KEM-768, AES-256-GCM, SHA-384, ML-DSA-65). The latter follows [draft-ietf-mls-pq-ciphersuites-08](https://datatracker.ietf.org/doc/draft-ietf-mls-pq-ciphersuites/08/). The application uses the library's codec, TreeKEM, key schedule, secret tree and authenticated message protection. The bundle uses the browser's secure-context Web Crypto API. It contains no runtime imports or WebAssembly. Keynell’s hosted app enables the group feature. Security review examined the shipped profile and its reachable dependency paths. See [validation and limitations](../VALIDATION.md#security-review-and-regressions).

| Source | Exact revision |
| --- | --- |
| [ts-mls 1.6.4](https://github.com/LukaJCB/ts-mls/commit/ddff62aa15d3064fff5d77dda35b3cdf2970870d) | `ddff62aa15d3064fff5d77dda35b3cdf2970870d` |
| [HPKE core 1.10.1, common 1.13.0 and ML-KEM 0.3.0](https://github.com/dajiaji/hpke-js/commit/a5720a2a0b7b2eee081cf14683262c2d4d8b949d) | `a5720a2a0b7b2eee081cf14683262c2d4d8b949d` |
| [mlkem 2.7.2](https://www.npmjs.com/package/mlkem/v/2.7.2) | [`c96064ce260908505e819d97dd03b5a68694e934`](https://github.com/dajiaji/crystals-kyber-js/commit/c96064ce260908505e819d97dd03b5a68694e934) |
| [noble-post-quantum](https://www.npmjs.com/package/@noble/post-quantum/v/0.7.0) | `0.7.0` |
| [noble-curves](https://www.npmjs.com/package/@noble/curves/v/2.3.0) and [noble-hashes](https://www.npmjs.com/package/@noble/hashes/v/2.3.0) | `2.3.0` |
| [noble-curves-derived portions of HPKE common](https://github.com/paulmillr/noble-curves/tree/b9d49d2b41d550571a0c5be443ecb62109fa3373) | `b9d49d2b41d550571a0c5be443ecb62109fa3373` |

The bundle uses HPKE core, common and ML-KEM from the same upstream commit. The application restricts suite selection and rejects handshakes after admission. The bundler replaces unreachable optional packages and Node crypto fallbacks with throwing modules. The relay uses a separate bundle that exports only the raw ML-DSA-65 verifier.

The X25519 implementation used by suite 0x0001 includes the native Web Crypto key generation and import workarounds for Safari from [hpke-js #880](https://github.com/dajiaji/hpke-js/commit/9ef77282afaafce0a5b2fb20cc7f42a3974fd035). The backport preserves cleanup of the temporary private-key buffers.

The suite uses HPKE KEM `0x0041`, KDF `0x0002` (HKDF-SHA384) and AEAD `0x0002` (AES-256-GCM). HPKE public keys are 1,184 bytes, KEM outputs are 1,088 bytes and private keys serialize as 64-byte seeds. The ML-DSA-65 public key and signature are 1,952 and 3,309 bytes respectively, with an empty ML-DSA context as specified by the MLS draft.

The `ts-mls-post-quantum.patch` registers ciphersuite 0x0021 and adapts HPKE's deterministic ML-KEM key generation to accept MLS node secrets. It uses the SHAKE256 labeled derivation described in [draft-ietf-hpke-pq-05](https://datatracker.ietf.org/doc/draft-ietf-hpke-pq/05/) and [draft-ietf-hpke-hpke-06](https://datatracker.ietf.org/doc/draft-ietf-hpke-hpke/06/). The resulting recipient key matches the ML-KEM-768 vector in Appendix A.2 of draft-ietf-hpke-pq-05.

## Rebuild

Use the repository's pinned esbuild 0.28.2. Clone both upstream repositories with the commit objects available, then run:

```sh
npm ci
node tools/build-mls-vendor.mjs /path/to/ts-mls /path/to/hpke-js
node --test test/mls-engine.test.mjs
```

| Generated file | SHA-256 |
| --- | --- |
| `ts-mls-1.6.4.mjs` | `f37ce8c29ba5a6ea655ecc60841709eab3967df9b72a28c18d5b3ae2bd2551a4` |
| `ml-dsa65.mjs` | `f4252a78620d5c179ab5b552e4482993ad1fa138cc3b71be71ded1309f41151d` |

The recipe extracts the recorded commit objects into a temporary directory and applies the ts-mls profile, post-quantum and cleanup patches, the HPKE cleanup and Safari patches, and the pinned ML-KEM cleanup patch. The HPKE cleanup patch clears owned HKDF blocks and framing, one-shot key schedules and contexts, and ML-KEM adapter secrets. Caller inputs, returned outputs and reusable contexts retain their owners. The ML-KEM patch preserves the upstream decapsulation checks and selection logic. It writes the serialized CPA private key into the expanded private key's destination and clears owned temporary randomness and decapsulation data on success and failure. JavaScript and browser APIs can retain their own copies.

The `ts-mls-profile.patch` allows callers to request an MLS UpdatePath on an add-only Commit and exposes the authenticated Welcome GroupInfo signer so the fixed roster can require the coordinator. It leaves the existing UpdatePath generation and signature checks in the library. The three-party application tests exercise both profile requirements.

The patch also lets callers supply the current Unix time in milliseconds for KeyPackage lifetime verification. The application uses the same relay-anchored clock to issue and validate KeyPackages during admission. Callers that omit the clock use the system time. The lifetime bounds and signature checks still apply.

After the SenderData AEAD check, the library validates the leaf and compares it with the expected remote seat before looking up the content ratchet. The application still verifies the signed sender. Older generations without a retained key have a distinct error, and the application drops them only when the authenticated SenderData identifies the expected seat.

The Welcome validator verifies that each public key derived from a path secret matches its ratchet-tree node. It checks parent-hash chains and requires each unmerged-leaf list to be strictly increasing, with nonblank descendants listed by every nonblank intermediate parent. The decoders require canonical framing of Welcome internals. The application requires the exact three-seat tree and the expected private path keys for each seat. These checks follow RFC 9420 sections 2.1.2, 7 and 12.4.3.1.

The ratchet keeps a skipped generation's individual AEAD key and base nonce. It wipes chain secrets as soon as the receive state can safely advance and erases skipped material when used or when it falls outside the 16-generation window. The application separately expires retained entries after 30 seconds. Failed authentication or application context checks discard provisional keys while keeping the last authenticated state intact. The group protocol keeps MLS state in memory and exchanges standard MLS wire messages. This change addresses the skipped-key retention portion of [GHSA-27f2-8h9p-hrpr](https://github.com/LukaJCB/ts-mls/security/advisories/GHSA-27f2-8h9p-hrpr) under RFC 9420 section 9.2. The application enforces a 420-second maximum KeyPackage lifetime in place of the library’s `maximumTotalLifetime` parameter. The active group’s lifetime has a separate four-hour ceiling.

The dependency review assessed these unfixed upstream paths as unreachable under the fixed profile:

| Upstream advisory | Excluded path |
| --- | --- |
| [GHSA-386x-2xph-xr38](https://github.com/LukaJCB/ts-mls/security/advisories/GHSA-386x-2xph-xr38), [GHSA-36j9-xmwx-fgpm](https://github.com/LukaJCB/ts-mls/security/advisories/GHSA-36j9-xmwx-fgpm), [GHSA-w5j2-8wph-8rgw](https://github.com/LukaJCB/ts-mls/security/advisories/GHSA-w5j2-8wph-8rgw) | Processing later commits, retaining earlier epochs, or recreating commits |
| [GHSA-hr67-mhgp-5mwr](https://github.com/LukaJCB/ts-mls/security/advisories/GHSA-hr67-mhgp-5mwr) | Processing a received Commit with UpdatePath. The Welcome validation patch covers the Welcome path. |

After the initial Welcome, the app stays at epoch 1 and processes only application PrivateMessages with empty authenticated data. Review these advisories before enabling later commits, external joins, or epoch retention.

The coordinator clears temporary TreeKEM path and node seeds, privately owned key objects, the Welcome secret and epoch derivation inputs on success and failure. Serialized keys installed in group state remain usable. Welcome recipients copy the caller’s serialized ML-KEM init key for import and clear the imported key and the seed copy when Welcome decryption settles. Failed KeyPackage generation and Commit cleanup erase untransferred keys. The framed signing and verification paths clear their owned encoding buffers after the cryptographic operation. Native Web Crypto controls the lifetime of its opaque handles.
