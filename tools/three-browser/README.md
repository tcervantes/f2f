# Three-browser regression

From the project root, install the build dependencies and the separate browser harness dependency, then run the harness with a local Chromium executable or launcher.

```sh
npm ci
npm install --prefix tools/three-browser
export CHROME_BIN=/absolute/path/to/chromium
node tools/three-browser/run.mjs
F2F_POST_QUANTUM=1 node tools/three-browser/run.mjs
F2F_POST_QUANTUM=1 F2F_NATIVE_RTC=1 node tools/three-browser/run.mjs
```

Use Node.js 24.8 or later for SQLite and synchronous module hooks. The runner starts three headless Chromium processes with separate temporary profiles. It builds the application in a temporary directory, starts the test relay on an ephemeral `127.0.0.1` port, and removes the staging directory and browser profiles on exit. It uses generated invitation credentials and synthetic message text. The optional argument to `run.mjs` is the path to a project checkout to verify.

The relay runs the project's Worker and Durable Object classes against in-memory storage, with SQLite backing the word lobby. For a fast renewal check, the harness sets only the original private room's initial expiration to roughly four minutes from creation. The browser runs the real UI, word-admission cryptography and MLS code. A test-only `RTCPeerConnection` adapter carries pair data-channel frames over loopback WebSockets and allows the driver to interrupt specific channels. Group relay WebSockets use the usual application endpoint. This setup covers browser behavior, admission replay, recovery, and renewal. Set `F2F_POST_QUANTUM=1` to exercise the full private-code flow for v11 and verify all 12 roster blocks. Set `F2F_NATIVE_RTC=1` to exercise native direct WebRTC and check the selected host ICE candidates. Native mode skips the adapter-specific interception of a pending group approval. STUN/TURN routing and Cloudflare’s production runtime need separate checks.

The test covers pair and group invitation entry with browser clocks several minutes away from the relay clock, drafts and receipts, pair-channel replacement, replay of an approval dropped during replacement, native modal dismissal, roster reading order, verification, numbered seats during admission, authenticated labels after unanimous approval, private history isolation and fresh private draft delivery after mutual return, group renewal, live wall-clock jumps, authenticated relay recovery, confirmed group exit, pair return, and both outcomes of the Clear confirmation.
