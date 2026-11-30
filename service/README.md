# Signaling service

The Worker connects people who are typing face to face on their own devices. Its word-pairing and relay paths help people join without a camera or a direct connection between devices. See the [app overview and accessibility features](../README.md#accessibility).

## Local development

Run these commands from the project root with Node.js 22.15 or later.

```sh
npm ci
APP_ORIGIN=http://localhost:8787 npm run build
npx wrangler@4 dev --config service/wrangler.toml --port 8787
```

Open `http://localhost:8787` in two browser windows. The Worker serves the HTML and API on the same origin. The checked-in Wrangler configuration starts in direct-only mode. Browsers use host ICE candidates and can fail on networks that require public STUN or relay candidates. Add `--var GROUP_MLS_ENABLED:true` to the Wrangler command to exercise three-person conversations locally.

## Hosted deployment

Copy `service/wrangler.toml` to `service/wrangler.deploy.toml`. In the copy, set your Worker name and configure a custom domain, or enable `workers_dev` for a Workers subdomain. Use your own Cloudflare account and configure rate-limit namespace IDs for your deployment. Leave `preview_urls` disabled if you want the configured hostname to be the only public entry point. Wrangler's custom domain and configuration guides cover account selection and routes. [Custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [Configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)

Set the public origin and any operator-facing links at build time. Deploy from the project root after building.

```sh
APP_ORIGIN=https://chat.example.com \
APP_OPERATOR_NAME="Your organization" \
APP_TERMS_URL=https://example.com/chat/terms \
APP_PRIVACY_URL=https://example.com/chat/privacy \
npm run build
npx wrangler@4 deploy --config service/wrangler.deploy.toml
```

| Build variable | Effect |
| --- | --- |
| `APP_ORIGIN` | Exact HTTPS origin for your deployment. HTTP loopback origins also work for development. Adds the corresponding WebSocket origin to the CSP. |
| `APP_OPERATOR_NAME` | Operator name in the setup transcript notice. Defaults to “This service.” |
| `APP_TERMS_URL` and `APP_PRIVACY_URL` | Absolute HTTPS links shown beside create and join actions and in the footer. Supply your own policies if you collect agreement. |
| `APP_ACCESSIBILITY_URL` | Optional absolute HTTPS support URL or a plain `mailto:` address. |
| `APP_NOTICES_URL` | Optional absolute HTTPS third-party notices URL. The default link points to the inline notices. |
| `APP_CREDIT` and `APP_CREDIT_URL` | Optional footer credit text and an absolute HTTPS link for the credit. A credit link requires credit text. |

These variables are public build inputs. Configure optional STUN/TURN separately through Wrangler variables and secrets. To serve the HTML directly from the Worker bundle, see [embedded Worker build](../tools/EMBEDDED-WORKER.md).

## Room protocol

| Request | Authentication and response |
| --- | --- |
| `POST /api/rooms` | JSON `{roomId, guestVerifier}` where both are canonical unpadded base64url, the room ID decodes to 16 bytes, and the guest verifier is SHA-256 over the 32 raw bytes of the guest token. Returns 201 and `{roomId, hostToken, joinDeadline, expiresAt, serverNow}`. Times are Unix milliseconds. The host uses the server timestamp to start the local invitation countdown. |
| `GET /api/rooms/<roomId>/ws` | Offer WebSocket subprotocols `["face-to-face-text-v1", seatToken, instance]`. Add `roomExtension=1` to the query to advertise extension support. Set `connectionAttempt` to a positive, increasing integer for each new connection attempt. The server selects the first subprotocol. The client generates a separate 32-byte random base64url instance nonce, retains it in memory, and reuses it for reconnects. |
| `POST /api/rooms/<roomId>/turn` | Authenticated admitted seat in a room where both seats have claimed their sockets. Use `Authorization: Bearer <seatToken>` and `X-Room-Instance: <instance>`. Returns `{iceServers}` with an empty list when no relay is configured. |
| `POST /api/rooms/<roomId>/extend` | Use the same headers as TURN and a same-origin request. Send JSON `{expiresAt}` with the last server deadline. Returns the current `{expiresAt, serverNow}`, including for stale or early requests. Returns 409 if the pair does not support extension. |
| `POST /api/rooms/<roomId>/status` | Use the same headers as TURN and a same-origin request. Returns the current `{expiresAt, serverNow}` without extending the room. The client checks this near expiry when resuming from the background. |
| `DELETE /api/rooms/<roomId>` | Use the same headers as TURN. Either admitted seat can invalidate the room and close both sockets. The creator can also cancel before opening a socket. |

The first successful socket for each seat binds that seat to its instance. A room has a two-minute first-guest deadline and initially expires 30 minutes after creation. A disconnected seat can reconnect using its in-memory instance. The ready event carries `seat`, `peerPresent`, `joinDeadline`, and `expiresAt`. The other seat gets `peer-joined` and `peer-left` on connection changes. For opt-in sockets, ready also includes `serverNow`, and ready and `peer-joined` include `roomExtension`, which indicates whether both seats support extension. Close code 4403 means the token or instance is invalid, 4404 means the room expired or ended, 4409 indicates a duplicate connection attempt, and 4411 indicates an invitation claimed by another instance. Expiration closes existing opt-in sockets with 4408.

A reconnect from the same instance with a higher `connectionAttempt` can replace an existing socket that also supplied an attempt number. The replaced socket closes with 4407. The new socket inherits the old socket's signaling counters and the room deadline. The service rejects invalid attempt numbers with 4400 and duplicate or older attempts with 4409.

Once both bound seats have advertised support, either can explicitly extend the room during the final five minutes before expiry. A successful request adds up to 30 minutes from the current server time, reschedules expiration, and broadcasts `{type:"room-extended", expiresAt, serverNow}` to the connected seats. The deadline cannot pass four hours after room creation, which both the client and Worker enforce. Repeated or concurrent requests for the same deadline can advance it once. Each new extension requires another explicit request within the new window.

The service only forwards `{type:"signal", nonce, ciphertext}`, capped at 64 KiB per frame, 120 frames per 10-second window and 600 total per socket. The client encrypts and authenticates the negotiation payload. It authenticates replacement data channels with a key established during the first private connection, independently of the relay’s socket seat assignment. The service forwards only to the connected peer and does not queue signals. It stores seat and instance verifiers and room deadlines, plus temporary credentials when relay is enabled. End removes verifiers and cached credentials and leaves a tombstone until expiry, when room storage is deleted. Credentials already issued can still be used until the provider expires them.

## Word pairing

Short manual pairing adds a separate SQLite-backed `WordLobby` Durable Object. Current lobby and guest-attempt creation responses include the service timestamp so both devices can compute the remaining time without comparing their wall clocks. The host reserves a public four-digit number and passes the private words to the guest in person. Each lobby has a random 128-bit context and expires at the earlier of its two-minute lifetime or the room’s join deadline. The browsers use OPAQUE to agree on the words and bind each exchange to its context and attempt ID. The broker receives bounded opaque messages and the encrypted long invitation. The words, OPAQUE registration record, and plaintext invitation stay in the browsers.

| Request | Purpose |
| --- | --- |
| `POST /api/word-lobbies` | Create a lobby and receive its number, context, private host token, `expiresAt`, and `serverNow`. An optional `expiresAt` Unix millisecond timestamp may shorten its life. |
| `POST /api/word-lobbies/<number>/attempts` | Start an attempt with the guest’s first message. Returns the context, attempt ID, private guest token, `expiresAt`, and `serverNow`. The two timestamps are Unix milliseconds. |
| `GET /api/word-lobbies/<number>` | Host bearer token. Poll attempts with `If-None-Match` and the last `ETag`. |
| `GET /api/word-lobbies/<number>/attempts/<id>` | Guest bearer token. Poll the response, rejection, or sealed invitation with `If-None-Match` and the last `ETag`. |
| `POST /api/word-lobbies/<number>/attempts/<id>` | Host bearer token. Send the host’s OPAQUE response as `message`. |
| `PUT /api/word-lobbies/<number>/attempts/<id>` | Guest bearer token for `proof`. Host bearer token for `sealed` or `rejected: true`. |
| `DELETE /api/word-lobbies/<number>` | Host bearer token. Remove the lobby and its exchange data. |

An invitation supports three guest starts even if an exchange fails. The host browser independently caps the number it will process. A fourth guest start receives 429. A successful exchange removes all other attempts and retains only the winning guest’s authorization and encrypted result in the lobby alongside the host authorization, expiry and routing metadata. The host can delete the lobby before expiry. The expiry alarm removes any remaining active lobby rows.

Clients poll once per second while the invitation is active. The Worker uses separate IP budgets per minute for lobby creation and guest starts (120 combined), exchange writes (1,200), and polls (7,200, with a second limit of 300 per IP and lobby number). A host and all three guest attempts can poll at once on the same shared public address in each of 24 lobbies, using 5,760 polls and at most 96 starts per minute. The Worker checks that a poll has a valid bearer-token format before applying these limits. The lobby verifies the token before returning any exchange data.

## Optional three-person transport

Enable the optional group transport with `GROUP_MLS_ENABLED="true"`. Omitting the flag or setting it to false disables the group API. `GET /api/capabilities` returns `{"groupMls":10,"groupPq":11}` when enabled and `{"groupMls":false}` otherwise for clients on the same origin.

| Request | Authentication and response |
| --- | --- |
| `POST /api/groups` | Use the pair seat’s bearer token and instance header after both pair seats have claimed their sockets. Send `{version, pairRoomId, groupId, bootstrapRoomId}`. Use version 10 for classical or version 11 for post-quantum groups and a fresh 16-byte random group ID. Returns 201 and `{expiresAt, admissionDeadline, serverNow}`. |
| `POST /api/groups/<groupId>/register` | Authenticate the coordinator and other original with their own credentials for the original pair. Authenticate the third seat with its own bound guest credentials for the bootstrap room. Send `{seat, binding, signingKeys, seatVerifiers, instanceVerifier, signature}`. The signature binds the approved admission context and the registering seat’s instance verifier to that seat’s signing key. Returns 200 and `{"registered":true}`. |
| `GET /api/groups/<groupId>/ws?attempt=1` | Offer `["f2f-group-v10", seatToken, instance]` or its `f2f-group-v11` equivalent for the room version. Each device generates its own random 32-byte token and a separate 32-byte instance, encoded in unpadded base64url. The relay verifies both against the registered values. Reuse them for reconnects and increase the attempt number on each connection, up to 24. |

A group seat can also issue `POST /api/groups/<groupId>/close` with its bearer token and bound `X-Room-Instance`. A successful response contains `{"closed":true}`. Closure is idempotent for the pinned device until record expiry. The browser stops local participation immediately, including when this request fails.

The group inherits the pair deadline at creation. Admission must finish within two minutes or by that deadline, whichever comes first. The server sends `{type:"ready", seat, present, active, expiresAt, admissionDeadline, serverNow}` after authenticating a socket. Seat numbers are 0–2. The remaining sockets receive presence updates on connection changes.

Each browser performs cryptographic admission checks over its authenticated channels. The three signed approvals bind the initial group deadline and admission deadline. WebSocket readiness and its clock fields cannot extend the locally enforced deadline. The group service routes `{type:"private",data}` while all three sockets are present, appending the sender's authenticated transport seat as `from` and forwarding to the other two. The client checks MLS authentication and membership. Frames are capped at 64 KiB, 240 frames per seat per 10-second window, and 512 KiB per seat per window. Small durable reservations keep these limits in effect across disconnection and hibernation. A disconnected socket can leave a small unused reservation charged for the rest of its window. The Worker sees routing metadata, size and timing. Private application frames, including chat, draft and post-approval group label records, are forwarded without queuing or persistence.

Each browser includes its own group token verifier in the signed roster. During admission the relay stores the pair room references, exact registration context and per-device verifiers. It accepts the third registration only after the other original participant has registered the same roster. This matters because the coordinator created the third-device invitation. When all three independently registered sockets report matching activation records from that roster at epoch 1, the relay enables room lifetime and renewal handling, drops the admission room references and retains the approved renewal keys. Clients establish consent and cryptographic agreement through the signed approvals, screen comparison and encrypted MLS Ready records. A recovering browser verifies fresh MLS replies from both peers before sending text.

During the final five minutes of an active group with all seats present, a seat can send `{type:"extend",expiresAt,data}` with the current deadline and a base64url signature. Classical rooms use 64-byte Ed25519 signatures. Post-quantum rooms use 3,309-byte ML-DSA-65 signatures. The Worker and browsers accept a 25-minute step only when it fits within the four-hour ceiling measured from the original two-minute admission window. The ceiling can be earlier if admission was shortened to fit the pair’s remaining time. The relay sends `{type:"renewal",from,previous,next,data}` to the other seats and returns `{type:"room-extended",expiresAt,data}` to the sender. The relay derives the seat from its authenticated socket and verifies the signature against the agreed key for that seat before updating storage or the alarm. It acknowledges an exact repeat of its latest successful renewal. Each receiving browser verifies the signature against the approved key for that seat and accepts only a single step from its current deadline. A browser can hold a verified renewal for its current deadline until its local renewal window opens. The relay retains the latest signature, its originating seat and the two deadlines for reconnecting clients until closure or expiry. A locally expired browser cannot resume from that cache.

The closure tombstone stores only room expiry, closure status and the seat/instance verifiers needed to authenticate retries. A confirmed close uses socket code 4410. An expired room uses 4408 when expiry is known. The relay pins the group wire protocol at room creation. A socket must offer the matching version to reconnect. Rooms use v10 or v11. Unsupported protocol versions cannot register, reconnect or exchange group messages. Future updates should preserve active sessions only when their security guarantees remain intact; otherwise require a fresh session. Verify protocol compatibility before deploying or rolling back. Pair rooms use the same signaling API for both protection modes.

## Optional TURN

Set the provider and its non-secret variables under `[vars]` in your deployment configuration. Set the provider secret with `npx wrangler@4 secret put <SECRET_NAME> --config service/wrangler.deploy.toml`. The room caches TURN credentials per admitted seat and room deadline. An extension lets the seat request fresh credentials for the new deadline. Existing credentials keep their provider expiration, even if the room is extended or ended. Clients with a copied relay username and password can use them until expiry, independent of the app. `TURN_DAILY_ISSUANCE_LIMIT` caps provider issuance attempts across the deployment each UTC day. Extensions and failed provider calls also consume this quota. The service defaults to 100 attempts per UTC day when the setting is omitted. Provider-side bandwidth accounting is separate.

The Worker reserves the global allowance and the source allowance together before calling the TURN provider. Each public IPv4 address or IPv6 /64 can use up to one quarter of the daily budget, rounded down, with a two-attempt minimum subject to the global cap. A 1,000-attempt budget gives one shared IPv4 address 250 attempts per day. At two credentials per initial pair, that is up to 125 pairs before counting renewals and provider failures. Cached credentials do not use another attempt. Missing source addresses share one bucket. The quota stores keyed hashes and counts in its Durable Object and removes them when the UTC day changes. Room records contain no raw IP addresses. With TURN unavailable, clients can still try a direct connection.

After an extension, the client leaves a confirmed direct route alone. On a relayed or unclassified route, the host requests fresh credentials and starts an in-place ICE restart on the existing WebRTC connection. The guest requests fresh credentials before answering. The host attempts renewal up to four times per deadline on that connection. If renewal keeps failing, the connection may continue on its current route, but a relay can fail once its prior credentials expire.

- **Metered.** Set `TURN_PROVIDER="metered"`, `METERED_APP` to the subdomain of the account’s `metered.live` API host and configure `METERED_SECRET_KEY`. Metered lists 500 MB/month of TURN ingress plus egress on its advertised no-card trial. Its pricing page does not specify a hard stop. Confirm with Metered that your actual account stops at its quota with billing disabled, then set `METERED_HARD_CAP_CONFIRMED="true"`. Metered says new credentials can take up to two minutes to propagate. If a relay-only connection fails immediately after issuance, retry while the same room and instance are still active. [Pricing](https://www.metered.ca/pricing) · [Credential API](https://www.metered.ca/docs/turn-rest-api/post-create-credential/)
- **Cloudflare Realtime TURN.** Set `TURN_PROVIDER="cloudflare"`, `TURN_KEY_ID` and the `TURN_API_TOKEN` secret from a Realtime TURN key. Realtime advertises 1,000 GB/month shared across TURN and SFU, with $0.05/GB egress overage. Set `CLOUDFLARE_OVERAGE_ACCEPTED="true"` only if you accept usage-based billing. For a deployment with a verified provider bandwidth cap, use `CLOUDFLARE_HARD_CAP_CONFIRMED="true"`. Workers Free and Realtime TURN have separate billing, and the app's credential issuance quota does not cap bandwidth charges. [Pricing](https://developers.cloudflare.com/realtime/sfu/platform/pricing/) · [Credential API](https://developers.cloudflare.com/realtime/turn/generate-credentials/)

## Service capacity

At each Cloudflare data center, the Worker allows approximately 120 pair and group creation attempts combined and 1,200 pair and group requests combined per minute from an IP address. This allows separate rooms to open and connect when many devices share one campus internet address. Each address also gets six creation attempts per room ID per minute and 60 requests per room ID per minute. Group creation uses the originating pair ID for its six-attempt bucket, so changing group IDs still uses that bucket. Exhausting either applicable bucket returns 429. These checks use edge rate-limit counters and do not add IP addresses to stored room records. Word lobbies have separate limits.

Workers Free allows 100,000 Worker invocations per day. SQLite-backed Durable Objects have separate allowances of 100,000 requests and 13,000 GB-seconds per day, alongside storage limits. Operations fail when a Free-plan limit is exhausted. [Worker limits](https://developers.cloudflare.com/workers/platform/limits/) · [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Rate-limit bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)

Run the service tests with `node --test service/worker.test.mjs` on Node.js 22.15 or later. These tests use in-process Workers API and TURN provider substitutes.
