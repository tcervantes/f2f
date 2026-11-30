# OPAQUE WASM provenance

The vendored `opaque-1.1.0.mjs` matches `package/esm/index.js` in the
[`@serenity-kit/opaque@1.1.0` npm tarball](https://registry.npmjs.org/@serenity-kit/opaque/-/opaque-1.1.0.tgz)
byte for byte. This package is the Ristretto build. The upstream
[`bin/build.js`](https://github.com/serenity-kit/opaque/blob/ca1cb22f03b9e456159ce367e2975124f87f5ad8/bin/build.js)
uses Cargo's default features for that build and produces the separately
published P-256 build with `--features p256`.

| Artifact | Digest |
| --- | --- |
| npm tarball (SHA-512) | `63abfffa144c9f431d304939fbf02b334bcf22215f1446dd4d973ba00c7e716caf18e0c67b3010fec3235c156881fecdb12f73f4457455ee6969909550bb9e77` |
| Vendored ESM (SHA-256) | `1e8d56383a77948e453085b6d4f52dcb9645f8bfff32395738b63d3a2e2fcb52` |
| Embedded WASM, decoded (SHA-256) | `32255973125fe9ac1fdf54d7f152361b302299f4b6678a1cb1c9baa978f0d6db` |
| Reconstructed Cargo lock (SHA-256) | `0e6a3cd5bff0faf9f748e2b806e87646ab67dca760e89319e9bee61ed7696724` |

The npm-registry [SLSA provenance statement](https://registry.npmjs.org/-/npm/v1/attestations/@serenity-kit%2fopaque@1.1.0)
records the tarball digest, [upstream commit `ca1cb22f03b9e456159ce367e2975124f87f5ad8`](https://github.com/serenity-kit/opaque/tree/ca1cb22f03b9e456159ce367e2975124f87f5ad8)
and [release run 21564684589](https://github.com/serenity-kit/opaque/actions/runs/21564684589/attempts/1).
The same commit is the target of the release tag `@serenity-kit/opaque@1.1.0`.
The upstream repository ignores `Cargo.lock`, and the published npm tarball
and provenance statement do not contain the release's Cargo lock.

## Reconstructed inventory

We resolved the upstream Cargo manifest with Cargo 1.93.0 against a
crates.io index filtered by `pubtime` through 2026-02-01 14:38:09 UTC, the
start of the release job. The resulting resolution is in
[`opaque-wasm-reconstructed.Cargo.lock`](opaque-wasm-reconstructed.Cargo.lock).
This file is the reconstructed resolution and includes Cargo's entries for
development, optional features and other targets. The notice itself covers
the 67 crates in Cargo's default-feature normal and build dependency graph
for `wasm32-unknown-unknown`, including host-side procedural macros and their
dependencies. Including build tools and crates removed by the linker gives
broader coverage than a list of identifiable linked functions.

The shipped module contains versioned source paths for 19 registry crates.
Every path version matches the reconstruction. The module also contains
`dlmalloc 0.2.11` and `hashbrown 0.16.1` paths from the Rust standard library,
plus a `producers` section identifying rustc 1.93.0 (`254b59607`),
wasm-bindgen 0.2.108 and walrus 0.24.5. The notice includes the license and
copyright material from the Rust 1.93.0 distribution's
`share/doc/rust/COPYRIGHT-library.html` (SHA-256
`d93d65853736bde4e8649691233a98848ba709673873aeb39487bc1ca6ee292a`),
which covers standard library source and dependencies across targets.
It also includes the [compiler-builtins license and LLVM exception](https://github.com/rust-lang/rust/blob/254b59607d4417e9dffbc307138ae5c86280fe4c/library/compiler-builtins/LICENSE.txt)
from the exact Rust source commit.

A rebuild on macOS arm64 using the reconstructed lock and the reported
tool versions reproduced all 775 function names present in the distributed
WASM after normalizing Rust's compiler-generated symbol hashes. The rebuilt
module contained six additional `alloc` functions. The import and type
sections matched byte for byte. The whole module differed, so the build
supports the inventory without establishing binary reproducibility or the
exact release version of every crate.

## Checking the graph and notices

Use Rust 1.93.0 with `wasm32-unknown-unknown` installed. In a fresh checkout
of the upstream release commit, copy the reconstructed lock to `Cargo.lock`
and run:

```sh
cargo +1.93.0 tree --locked --target wasm32-unknown-unknown -e normal,build
cargo +1.93.0 build --locked --release --target wasm32-unknown-unknown
wasm-bindgen --out-dir rebuilt --target=web --omit-default-module-path \
  target/wasm32-unknown-unknown/release/opaque.wasm
```

Use wasm-bindgen 0.2.108 for the last command. To extract the shipped module
for comparison, run this from this repository's root:

```sh
python3 - <<'PY'
from base64 import b64decode
from pathlib import Path
import re

source = Path("vendor/opaque-1.1.0.mjs").read_bytes()
encoded = re.search(rb"_loadWasmModule\(0, null, '([^']+)'", source)[1]
Path("shipped-opaque.wasm").write_bytes(b64decode(encoded, validate=True))
PY
strings -a shipped-opaque.wasm | grep -E 'registry/src/|/rust/deps/'
```

[`NOTICE-opaque-wasm.txt`](NOTICE-opaque-wasm.txt) lists each crate archive
and the SHA-256 from the crates.io index. The archived licenses were read
after digest verification. The gloo-utils archive has no license files, so
the notice uses the license files in the
[upstream source commit recorded in the archive](https://github.com/rustwasm/gloo/tree/f3bb1d1a1c33dbcccaf26446aca7d0cea8e9d574).
The tsify-macros archive also has no license files. Its notice uses the
tsify release archive's license files from the same
[upstream commit](https://github.com/madonoharu/tsify/tree/ab399fe86761e94f99bdb57a0b18a78d54b08671).
