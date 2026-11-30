# Validation and limitations

This document describes the verification scope of the Face-to-Face Text 1.0 implementation. It is not a certification or guarantee for every browser, device, network or deployment. The implementation was validated in November 2026; publication packaging corrects dependency attribution, documentation and license metadata without changing the application protocol or cryptographic bundles. Run the checks below against the source you intend to use.

## Reproduce the checks

Use Node.js 24 and Python 3 with the committed lockfile.

```sh
npm ci
npm run check
git diff --exit-code -- public/
python3 tools/build-embedded-worker.py /tmp/face-to-face-text-worker.mjs
```

The default client is reproducibly generated; the build checks inline-script CSP integrity, embedded notices, application source and integration tests. For deployed origins, build using the exact operator variables described in [service configuration](service/README.md). Compare served HTML and headers with that build, and verify capability advertisement and rejection of obsolete protocol versions. Never record real conversation text or credentials.

## Security review and regressions

A dependency review and subsequent remediation review examined the fixed MLS profiles, pairing and group bindings, renewal and replay handling, and ownership of temporary cryptographic buffers. The shipped application incorporates the following safeguards and corresponding regression coverage.

| Area | Verification |
| --- | --- |
| Pair continuity | Independent in-memory secret; authenticate replacement after incomplete initial proof and reject an invitation-only substitute before releasing application frames. |
| Key establishment | ML-KEM key derivation and input validation, bidirectional OpenSSL HPKE and ML-DSA checks, exact Welcome roster and epoch confirmation; reject incompatible protection modes. |
| Independent admission | Each seat registers its own verifier and signing credential against the approved roster and bound pair authority; activate only on matching reports within deadline. |
| Ready and privacy | Numbered seats during approval, no names in admission records, encrypted labels after local verification, recover labels only through authenticated group records. |
| Recovery | Attempt-scoped cancellation and acknowledgment across replacement, sticky possible activation, explicit mutual return where required, private transcript isolation. |
| Renewal | Authenticate restart offer, answer and retry; fence async credential and SDP operations with live deadline and attempt, roll back abandoned negotiation or replace and reauthenticate. |
| MLS limits | Fixed epoch and roster, only application PrivateMessages after admission; bounded skipped keys and generation work, failed verification discards provisional state. |
| Buffer ownership | Clear temporary mutable keys, plaintext, derivation buffers and partial state on success/failure; native provider objects and immutable strings have separate lifetimes. |
| Delivery and expiry | Per-sender ordering, content-bound receipts, rate reservations across reconnect, bounded lifetimes, clock resampling and expiry fail closed. |
| Browser support | Explicit fallback only for unsupported PQ primitives; unexpected self-test failures stop protected invitation creation. WebKit X25519 fallback tested. |

See [vendor provenance](vendor/MLS.md) for reachable-path restrictions and upstream advisories. The prior dependency review and remediation assessment were revision-specific; this document does not claim a new independent audit or FIPS 140/CAVP certification.

## Browser and interoperability coverage

| Scope | Evidence from the implementation's release validation |
| --- | --- |
| Automated Node checks | Full release suite passed; the licensing metadata test subsequently passed as well. Tests use synthetic data and Worker platform fixtures where noted. |
| Local three-browser lifecycle | Classical and post-quantum pair/group, native WebRTC and deterministic adapter; approval, recovery, renewal and return. |
| Hosted Chromium | Both pair modes over direct WebRTC, forced TURN UDP and TLS/443; both group modes with relayed bootstrap on UDP/TLS, numbered admission and labels, text and mutual return. |
| Hosted pair extension | Earlier implementation with the same continuity and renewal mechanisms waited through the actual extension window, both modes and both relay transports, and verified fresh credentials and acknowledged traffic on the verified channel after the original deadline. |
| Safari | Earlier revision tested native classical pairing and replacement, three-member MLS and X25519 key operations on macOS. |
| Independent MLS | Classical OpenMLS 0.9.2 and pinned post-quantum OpenMLS with provisional suite code point aligned; both recipients join, match epoch authenticator and exchange records. |
| Accessibility tree | Chromium exposed numbered roster, verification blocks and approval controls; not equivalent to actual assistive-technology testing. |

Run [three-browser regression](tools/three-browser/README.md), [OpenMLS interoperability](tools/openmls-interop/README.md), and the [browser smoke test](README.md#validate) to repeat the relevant portions.

## Remaining assurance limits

- Representative physical devices, managed ChromeOS, campus networks, iOS/Android and actual screen readers or other assistive technology need environment-specific validation, including physical sleep/wake, interruption, keyboard and IME use.
- Actual-window TURN renewal of the third-seat bootstrap was not separately validated in hosted tests. Initial bootstrap relay routing and protected pair renewal were validated separately.
- ICE candidates with explicit generation fragments are filtered against current SDP; fragment-free candidates can reach native ICE handling. Do not claim universal application-layer generation binding.
- Invite possession authorizes first admission, not real-world identity. A malicious delivered client, endpoint, or authorized participant can expose conversation data. Server-side transit metadata remains visible.
- Group liveness and delivery checks are local and time-bounded. They do not guarantee simultaneous activation, receipt or closure at every endpoint. No persistent session recovery after page reload is supported.
- MLS PQ draft suite 0x0021 is provisional. Interoperability requires matching identifiers and algorithms. The WASM dependency inventory reconstructs provenance without establishing a bit-identical upstream rebuild.

Use synthetic test data on the intended network and devices before relying on the application for confidential or accessibility-critical use.
