# Architecture

Face-to-Face Text 1.0 provides real-time typed conversations between two or three devices. The browser retains conversation text and cryptographic state in memory. The service supplies rendezvous, signaling, bounded room authorization, and optional TURN credentials. It does not store a transcript. The source is a reference implementation of the mechanisms described below; see [the protocol specification](MLS-PROTOCOL.md) for exact records, domain separation, deadlines and validation rules.

## Components and trust boundaries

| Component | Responsibility |
| --- | --- |
| Browser UI and session controller (`src/ui.js`, `src/rtc.js`) | Pairing, live drafts, finished text, delivery receipts, private and group state, accessibility and recovery |
| Invitation and continuity (`src/pair.js`, `src/word-crypto.js`, `src/word-pair.js`) | Random invitation, directional authenticated signaling, OPAQUE word rendezvous, initial key establishment and replacement proofs |
| Cryptographic engine (`src/pq-pair-channel.js`, `src/mls-engine.js`) | Fixed-roster MLS establishment, confirmed epoch, protected records and bounded key retention |
| Group controller (`src/group.js`, `src/group-wire.js`, `src/group-transport.js`) | Separate candidate bootstrap, unanimous approval, independent seat registration, verified group state, label privacy and return |
| Worker and Durable Objects (`service/`) | Same-origin room API, signaling and opaque group relay, credential authorization, expiry, quotas and rate limits |
| Managed TURN provider (optional) | Network relay for native WebRTC, without access to conversation plaintext through the relay protocol |

```text
Device A <======== authenticated WebRTC data channel ========> Device B
    |                       direct or TURN                         |
    +------ encrypted signaling ---- same-origin Worker -----------+
```

A trusted invitation handoff and authentic delivered client are prerequisites. The invite holder may win first admission. Peers can retain or disclose received text; routing, timing and size metadata are visible. HTTPS authenticates code delivery according to the browser's trust store, and malicious delivered code can defeat application protections.

## Pair authentication and continuity

Three different key roles are kept separate: invitation-derived authentication and signaling keys; ordinary traffic keys (DTLS for classical pairs, additional MLS protection for post-quantum pairs); and a randomly generated, memory-only continuity secret. The invitation and continuity secret do not become MLS traffic keys or native DTLS traffic keys.

A connected PQ pair establishes fresh two-member MLS state. Direction-specific invitation HMACs bind the exact ordered KeyPackages and Welcome to the current negotiation. Both peers validate the approved membership and encrypted epoch confirmation before proceeding to continuity proof. The application uses standard MLS Welcome processing and its own authenticated application controls. Classical pairs authenticate the native data channel with the invitation. In both modes, the answerer seals a fresh 256-bit continuity key to the offerer's ephemeral public key with HPKE, and each verifies possession over direction, room, negotiation, fresh ordered challenges and exact exchanged SDP. The PQ proof additionally binds the fresh inner epoch.

If initial proof delivery is asymmetric, the pinned establishment key and sealed envelope are retained until confirmation can complete on a fresh transcript. A later invitation bearer cannot substitute a new continuity key after pinning. A replacement connection creates fresh inner MLS state where applicable, then independently proves the retained key before allowing names, group controls or application text. Draft and pending delivery state belongs to the logical session, not the transport. Reload or End discards the local ability to reconnect.

## Reversible multiparty admission

The two original endpoints retain the private context and its transcript. The coordinator establishes a separate, control-only authenticated bootstrap with the prospective third participant. The three endpoints compare the same numbered credential roster and sign a canonical attempt record. The record binds the version, ordered leaf credentials and verifiers, group and bootstrap identifiers, nonce and deadlines. The relay requires independently authorized registrations. The second original must register the matching roster before the third seat can register.

```text
A <========== private authenticated pair ==========> B
|                         (retained)                |
+--- control-only bootstrap ---> C                 |
                | unanimous signed approval        |
                v                                  |
     A + B + C: independent MLS group, new transcript
                |
                +---- authenticated return ----> retained A/B pair
```

Freeze new private application interaction before transition; previously committed private records may still receive acknowledgments or retransmit on the private path. The coordinator creates an independent MLS group with exact roster and epoch. Each endpoint checks its Welcome or locally created state, both peers' encrypted Ready records, and relay activation before opening its group composer. Self-declared display labels are not in the signed admission or registration record and are sent only as separately protected group application records after local verification. The receiver gates label display on its own verified state. Original history never transfers to the group.

### Failure-sensitive return

An endpoint cannot infer that no other endpoint opened merely because its own activation response was lost. Each original records possible activation when it sends Ready, verifies peer Ready, votes to activate or observes activation. Cancellation and return records are attempt-scoped, authenticated, acknowledged and replayed over the retained pair, including after verified transport replacement. An unresolved attempt prevents a new admission. Contrary evidence is sticky; a later safe report cannot reverse it.

| Local and peer evidence | Allowed action |
| --- | --- |
| Both originals affirm safe cancellation with no possible-activation evidence | Restore the still-authorized private context automatically. |
| Either original sent/verified Ready, voted, observed activation or reported unsafe cancellation | Require explicit authenticated Return from both originals. |
| Peer status or acknowledgment is missing | Keep the private composer gated; retry controls until reconciled or expiry. |
| Original pair expired, ended or reloaded | Do not restore it. Form a fresh pair and obtain new approvals. |

A withdrawal retires queued admission data; if protected record framing is partially handed off, the transport is retired where necessary. Local group departure stops local sharing but does not erase others' copies. This protocol does not claim atomic multi-endpoint activation or guaranteed progress during a partition.

## Connection renewal and recovery

The service binds credential issuance and extensions to live authorized room seats. On relevant relayed paths the browser may restart ICE while keeping an existing authenticated channel. The continuity secret authenticates restart offers, answers and retries including exact exchanged SDP, negotiation, deadline and attempt. The client checks current socket, generation, expiry and pending operation across asynchronous steps. If stale work leaves pending SDP, roll back and exclude candidates from the abandoned generation; if the applied state cannot safely roll back, establish a replacement and prove continuity. Explicit ICE username fragments are checked against the relevant descriptions; candidates with no fragment can reach native ICE checks. Direct paths need not rotate relay credentials.

On observed group interruption, sharing pauses. Each recovering endpoint sends a fresh encrypted challenge and requires both other approved seats to respond within one challenge round. A replacement nonce invalidates a partial response set. Only then may the sender replay pending logical commits and the latest eligible draft. Per-author sequence, stable identifiers and content-bound acknowledgments bound recovery and detect conflicting local retransmissions. A relay can delay or omit delivery; authenticated dishonest participants can equivocate. Receipts are local evidence, not a global delivery guarantee.

## Operating and validation boundaries

See [service configuration](service/README.md), [validation and limitations](VALIDATION.md) and [security reporting](SECURITY.md). The shipped MLS profile fixes group membership and epoch after admission; no later MLS commit processing, arbitrary-size group, or persistent crash recovery is supported. Time and memory bounds reduce retention without promising browser-memory erasure. Physical network and assistive-technology compatibility require testing in the intended environment.
