# Face-to-Face Text

Face-to-Face Text is a free browser-based alternative to a dedicated wired typing device for in-person conversations. It supports Deaf, hard-of-hearing, and nonspeaking people, and anyone who prefers or relies on typing for an in-person conversation.

Two people can type simultaneously on their own devices and see edits as they happen. The entire browser client is **public/index.html**. Its JavaScript, CSS, and QR encoder are embedded. The accompanying Worker provides same-origin pairing and temporary TURN credentials.

## Accessibility

People bring their own phones, tablets, or computers. The app shows each person’s draft while they type, supports text-only pairing using a short phrase or a full private code, and offers adjustable text size and layout. The conversation can be used with a keyboard. Screen-reader users can request the current incoming draft and receive announcements for finished messages.

Test pairing, conversation, and connection recovery using the devices and assistive technology people use in practice. If you’re using Keynell’s hosted app, send accessibility feedback to [support@keynell.com](mailto:support@keynell.com).

## Run locally

Use Node 22.15 or later with npm. From this directory:

```sh
npm ci
APP_ORIGIN=http://localhost:8787 npm run check
npx wrangler@4 dev --config service/wrangler.toml --port 8787
```

Open `http://localhost:8787` in two browser windows. The setup page explains how live typing and saved copies work. Operators can add their own policy links next to the create and join controls. Choose **Create invitation**. The browser checks which protection it can use and prefers post-quantum protection. On the second device, scan the QR, open the private invitation link, or enter the full 52-character code. If the code is impractical to share, open **Pairing options** and choose **Create short phrase**. That option uses classical protection with a four-digit room number and three words. On two personal devices, serve the HTML and API together at an HTTPS origin reachable from both. Each phone's localhost refers to that phone. Opening the downloaded HTML from disk displays hosting guidance.

For a known deployment origin, build with `APP_ORIGIN=https://your-host.example npm run build`. This adds the exact WSS origin to the page's content security policy for browsers with stricter same-origin WebSocket handling. With no build-time origin, the release permits same-origin connections. Provider secrets are configured separately as Worker secrets. See [service configuration](service/README.md) for local and hosted setup, free-plan limits, and provider settings.

## Conversation time and display settings

The guest has two minutes to join. The room initially expires 30 minutes after creation. When five minutes remain, the app warns both participants. Either participant can choose **Extend conversation** to add time with the same pairing. Each extension requires an explicit choice and can move the deadline up to 30 minutes from that choice. The room ends no later than four hours after it was created.

The app remembers your text size and your choice of Combined or Two panes in the current browser on this device. Conversation text, participant labels, invitation secrets and room access remain in page memory and are discarded when you reload or close the page.

## Network and trust boundaries

See [Architecture](ARCHITECTURE.md) for the system design and [protocol specification](MLS-PROTOCOL.md) for the cryptographic records and state transitions.

1. The host creates a private, two-seat room with a random invitation. The post-quantum mode uses a 256-bit secret that both people share privately, preferably by scanning the QR in person. The classical mode uses a 160-bit invitation. For short manual pairing, the guest enters a public four-digit lobby number and three randomly selected words. The browsers use OPAQUE to confirm a shared phrase across the broker, and the host encrypts the 160-bit invitation for the verified guest. The broker receives neither the words nor the registration record or plaintext invitation. The host browser and broker both cap the exchange at three attempts. Each QR and full code conveys the entire invitation secret. The QR and private link carry it in the URL fragment, which the app removes from the address bar. Share it only with the intended guest through a trusted channel.
2. Both clients use HTTPS and a same-origin secure WebSocket for **signaling**. The Worker forwards encrypted offers, answers and trickled ICE candidates. HKDF separates the room identifier, seat token, directional encryption keys and confirmation keys. Each endpoint confirms possession of its invitation key over the negotiated data channel. In post-quantum mode the invitation also authenticates the fresh MLS KeyPackages and Welcome. Both devices confirm the resulting MLS epoch. In both modes the first connection pins a shared continuity key in memory, and every replacement connection proves possession before releasing names, drafts, finished messages or group controls.
3. ICE selects a working direct or relayed path for the **same WebRTC data channel**. Leave policy at its default for normal use. Relay use requires a configured managed provider. Without one the release attempts direct host candidates. If TURN is temporarily unavailable, a direct connection may still succeed. Open **Connection details** to see the observed route when the browser exposes it. A successful website visit establishes neither WSS nor TURN reachability.
4. Live drafts can change at any time. Finished messages stay pending until the other client processes them and acknowledges them. On interruption the app retains pending text in memory, renegotiates a fresh peer connection when necessary and suppresses duplicate commits. Reloading discards local state. End discards application text still waiting in the local protected send queue. Frames already handed to the browser’s network transport may still reach the other device. An interrupted End may leave the other screen uncleared.
5. The relay and signaling service can see connection metadata. A networked endpoint, screen capture, browser extension or input method can still expose text. There are no accounts or server-side transcripts. An optional, self-declared name or role is shared with the other browser over the authenticated data channel. Before ending, either person can choose **Save** to download a local plain-text transcript (.txt) or **Copy all** to copy it to the clipboard. Both actions include the timestamped finished messages and current unfinished drafts available in that browser. Downloads and clipboard copies can persist after End. The service README describes exactly which room data it stores and when it expires.

Both browsers need access to the signaling WebSocket, even when WebRTC connects directly. Network administrators determine whether signaling and ICE traffic can reach the service. The client requires no runtime CDN.

## Post-quantum protection

Post-quantum protection starts after both devices have loaded an authentic copy of the app and shared the invitation through a trusted handoff. Devices authenticate using the invitation and encrypt conversation data over direct WebRTC and TURN. After pairing, both browsers use an in-memory continuity key to authenticate replacement channels. The app relies on the website and browser to deliver authentic HTML and JavaScript. A network attacker who can replace the app during delivery can bypass its conversation protection. Post-quantum HTTPS key agreement, when available, protects the TLS session keys. Authenticating the website also depends on the certificate and signature scheme the browser accepts.

The browser selects protection when creating an invitation and displays the selected mode. A browser that reports missing post-quantum support automatically creates a classical invitation and labels it as classical. An unexpected cryptographic self-test failure stops invitation creation and offers a retry or the explicit short-phrase option. The invitation sets the mode on every device that joins and keeps it through reconnect and group admission. QR recipients see the mode before joining. Classical invitations provide classical encryption and authentication.

The application uses MLS suite `0x0021` from the IETF's draft-08, combining ML-KEM-768, ML-DSA-65, AES-256-GCM and SHA-384. ML-KEM and ML-DSA are NIST standards. The draft suite identifier can change, and other MLS implementations may require an explicit identifier match. See [validation and limitations](VALIDATION.md) for the tested scope. Anyone who gets the invitation can join before the intended guest. Verify the other person before typing, and share the invitation only in person or through a trusted private channel. If either browser is reloaded, create a new invitation to pair again. Clipboard history and sync may retain a copied invitation link. Each participating device can read and retain the conversation it receives. The network can still see routing, timing and sizes.

## Optional three-person conversations

Every conversation starts with a private pair. Set `GROUP_MLS_ENABLED` to the string `true` to enable three-person conversations. The example Wrangler configuration includes the `GROUPS` Durable Object binding and migration. The client checks `/api/capabilities`. An existing two-person conversation uses the same direct WebRTC or TURN path when the group service is unavailable.

In an enabled deployment, pair first, then choose the third-person invitation. Give the new invitation to the intended person. Check who is using each numbered device and compare every block of the verification code on all three screens before approving. The protected mode has 12 blocks and the classical mode has four. Each device must approve and verify the group before sharing its name or role through MLS. The group opens with a fresh composer and its own transcript. The original two retain their private history and drafts locally. Each group export contains the group text available on that device. Delivery and message order can differ across devices. Pair and group exports identify outgoing finished messages whose delivery is unconfirmed. Each participant can finish up to 512 KiB of UTF-8 text per group, subject to the message-count limit. A message that exceeds the remaining allowance stays in the composer. The device keeps previously accepted messages available for export.

Group mode uses RFC 9420 MLS over a same-origin WebSocket on each device. Each browser encrypts its live text and finished messages. The group Worker forwards encrypted messages and manages seat registration, presence and room deadlines. Each device registers a separate, locally generated relay credential. The relay checks renewals against the public key registered for the socket’s seat. Each browser independently checks renewals against the corresponding approved MLS leaf key. It retains the latest signed renewal and its deadline metadata for reconnecting participants until the group closes or expires. The service operator can observe IP addresses, connection timing, message sizes and routing. The server-side group implementation does not create a transcript. Names are self-declared. Physical invitation handoff, endpoint security and the integrity of the delivered client remain trust assumptions.

After an observed disconnect, socket replacement, or device wake, the app pauses outgoing group text. You can edit or erase your own draft while sharing is paused. Only the latest completed input is eligible to be shared after recovery. Each recovering browser requests a fresh encrypted response from both other seats before resending drafts or pending messages. The roster identifies the intended recipients. “Received” means that recipient’s client acknowledged a finished message. A device can disconnect immediately after either check.

All three devices sign the initial group deadline as part of admission. During the last five minutes, any participant can explicitly extend the group by 25 minutes when a full extension fits within four hours of group creation. Extensions keep the same three seats and epoch. To recover after a suspected device compromise, secure that device and form a fresh group with new keys.

Leaving stops sharing on that device immediately. The app reports whether the relay confirmed closure, reported expiry, or could not be reached. Closing or clearing a page can leave the other devices waiting for the room to expire. After a group could have opened, both originals must confirm a return to their still-valid pair session. After a failed invitation, the pair can resume automatically when both originals confirm cancellation before observing any group Ready or voting to activate. On return, each private composer shares its retained draft with the other original. Clear and start over opens a confirmation explaining which transcripts will be erased and whether the original pair connection will end. You can cancel and export first. A replacement device needs a fresh invitation and new approvals.

Classical groups use protocol v10. Post-quantum groups start from a post-quantum pair and use v11. All three devices and the service must support the same group version. Reload the app on all participating devices before starting a new conversation after an update. See [protocol and trust boundaries](MLS-PROTOCOL.md) and [verification evidence](VALIDATION.md).

Keynell’s hosted app offers three-person conversations. See [validation and limitations](VALIDATION.md). Verify compatibility with the intended devices and networks before relying on the app.

## Validate

`npm run check` rebuilds the HTML and runs the Node test suite. This covers the delivered file and its CSP, pairing crypto, the client handlers, and simulated word-lobby and room lifecycles. Runtime shims in the integration suite replace Worker storage/sockets and the browser peer connection. Passing the suite does not establish real browser, assistive technology or network compatibility.

The [three-browser regression](tools/three-browser/README.md) exercises the group workflow with three isolated Chromium profiles, real group WebSockets and a local Worker fixture. It can use the native browser data channel or a transport adapter for controlled interruptions. Its dependencies are test-only.

The [OpenMLS interoperability harness](tools/openmls-interop/README.md) verifies two independent classical-suite joins and bidirectional application messages with a locked Rust build.

For a real browser smoke test, run a local WebDriver (ChromeDriver defaults to port 9515) and start the service. Each command opens its own browser session and uses synthetic text. Set BROWSER_NAME and WEBDRIVER_URL if needed. Run relay tests only with an authorized, configured TURN account.

```sh
F2F_POST_QUANTUM=1 node tools/browser-smoke.mjs http://localhost:8787 direct
node tools/browser-smoke.mjs https://your-host.example auto
node tools/browser-smoke.mjs https://your-host.example relay
F2F_POST_QUANTUM=1 node tools/browser-smoke.mjs https://your-host.example udp
node tools/browser-smoke.mjs https://your-host.example tls443
```

The runner verifies live text, remote commits, acknowledgments, selected candidate types and peer termination in two tabs. It restricts ICE configuration separately for each diagnostic run. Two tabs on one computer do not establish compatibility on the intended network. Before any confidential use, repeat the same tasks with real iOS Safari, Android Chrome, and the desktop browsers and assistive technology your users rely on. Cover simultaneous typing, font sizing, IME, no camera, sleep/resume and quota exhaustion. Record route and success or failure without recording text, IPs, SDP or invitations.

## Source layout

- `src/index.html` and `src/ui.js` implement pairing, keyboard and IME handling, accessible status, draft display and receipts.
- `src/display.js` loads and saves the browser-local text size and layout.
- `src/pair.js` implements invitations, key derivation, authenticated signaling and channel key confirmation.
- `src/word-pair.js` and `src/word-crypto.js` implement the short word exchange with the bundled OPAQUE implementation.
- `src/rtc.js` handles authenticated peer setup, network path selection, delivery and recovery. `src/pq-pair-channel.js` binds fresh MLS credentials to each protected data channel.
- `src/qr.js` draws a QR locally using the vendored qrcode-generator 1.4.4. The upstream license is in `vendor/LICENSE-qrcode.txt` and the release HTML.
- `service/` contains the Cloudflare Worker, Durable Objects, provider adapters and Wrangler configuration.
- `tools/build.mjs` builds the distributable with the locked esbuild dependency. Build dependencies do not ship to browsers.

## Project credits and licenses

See [Authors](AUTHORS.md) for project credits and the footer of the standalone client for bundled software licenses. Run `node tools/third-party-notices.mjs` to generate the same notices as an HTML fragment for a deployment's website. See [the embedded Worker build](tools/EMBEDDED-WORKER.md) to package the client and server together.

### License

Copyright © 2026 Keynell LLC.

The first-party source is licensed under the [Apache License, Version 2.0](LICENSE) (SPDX: `Apache-2.0`).

The license covers original application code, service code, project documentation, build tools, tests and configuration, except where material carries separate third-party terms. Vendored dependencies, upstream-derived material, patches to upstream code and third-party test fixtures retain their applicable licenses; see [NOTICE](NOTICE), [AUTHORS.md](AUTHORS.md), [MLS provenance](vendor/MLS.md) and [OPAQUE provenance](vendor/OPAQUE-WASM.md).

For source distributions, include `LICENSE`, `NOTICE` and applicable third-party notices. For a standalone HTML or embedded Worker distribution, supply the project license and notice alongside the artifact or within its documentation or license display, and retain the bundled software notices. The license does not grant rights to Keynell's trademarks or branding.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.
