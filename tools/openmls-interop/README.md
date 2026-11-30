# MLS interoperability with OpenMLS

Run from the project root with Node.js and a stable Rust toolchain on your PATH. The initial Cargo build downloads the crates pinned by Cargo.lock. Use a temporary build directory to keep compiled artifacts out of the project.

```sh
CARGO_TARGET_DIR="${TMPDIR:-/tmp}/face-to-face-text-openmls-target" node tools/openmls-interop/run.mjs
```

Two OpenMLS 0.8.1 recipients generate fresh MLS 1.0 suite 0x0001 KeyPackages. The application's `createGroup` receives both public packages and emits a single Welcome. Each OpenMLS recipient independently processes the Welcome with the in-band ratchet tree, joins epoch 1, and decrypts a synthetic application message from the application sender. Each recipient sends an application message back, which the application decrypts and attributes to its correct seat. The runner compares the group ID, epoch and 32-byte epoch authenticator from both joins with those of the application sender. The application is imported with one test-only capture of the sender's epoch authenticator. Its on-disk source and public API remain unchanged. Keys and protocol messages are transient, and the test does not contact an application service.

This test exercises the fixed three-seat profile, one Welcome and three application records. The OpenMLS Welcome fixture is covered separately by `node --test test/mls-interop.test.mjs`.

## Post-quantum profile

Use Git, Node.js and Rust 1.94 or newer. This command downloads the pinned OpenMLS checkout and its locked Rust dependencies.

```sh
CARGO_TARGET_DIR="${TMPDIR:-/tmp}/face-to-face-text-openmls-pq-target" node tools/openmls-interop/run.mjs --pq
```

The post-quantum run pins OpenMLS to commit `b792393d8a710632c42cce2a6462d99cac48363c`. The runner changes the upstream ciphersuite encoder and decoder from their provisional `0x0051` to the `0x0021` code point of MLS PQ draft -08 in a temporary checkout. It exercises the ML-KEM-768, HKDF-SHA384, AES-256-GCM and ML-DSA-65 implementation in OpenMLS with that one wire code-point adjustment. The runner checks the two joins, 48-byte epoch authenticators and three application records in the same directions as the classical run. It uses only transient synthetic members and messages. [Pinned OpenMLS source](https://github.com/openmls/openmls/tree/b792393d8a710632c42cce2a6462d99cac48363c) · [MLS PQ draft -08](https://datatracker.ietf.org/doc/html/draft-ietf-mls-pq-ciphersuites-08#section-3.1)

Run the separate known-answer and OpenSSL HPKE checks with `node --test test/pq-known-answers.test.mjs`.
