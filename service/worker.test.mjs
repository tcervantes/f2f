import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { createGroup as createMlsGroup, generateMember, joinGroup } from "../src/mls-engine.js";
import { groupProfileFor, groupProtocolFor, groupProtocolVersion, postQuantumGroupProtocolVersion, relayRegistrationBytes } from "../src/group-wire.js";
import { PROTOCOL, ROOM_EXTENSION_WINDOW_MS, ROOM_TTL_MS, base64url, tokenVerifier } from "./protocol.mjs";
import { maximumSessionLifetime, sessionExpiryLimit } from "../src/session-limits.js";
import { filterIceServers, turnProvider } from "./turn.mjs";

// The harness substitutes only Workers platform objects. It does not run a local edge runtime.
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "cloudflare:workers") return {
      url: "data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx=ctx; this.env=env; } }",
      shortCircuit: true,
    };
    return next(specifier, context);
  },
});
const { default: worker, GroupRoom, Room, TurnQuota, WordLobby } = await import("./worker.mjs");
hook.deregister();
Object.defineProperty(crypto.subtle, "timingSafeEqual", { value: timingSafeEqual, configurable: true });
after(() => { delete crypto.subtle.timingSafeEqual; });

class Storage {
  entries = new Map();
  tail = Promise.resolve();
  alarm = null;

  async get(key) { return this.entries.get(key); }
  async put(key, value) { this.entries.set(key, structuredClone(value)); }
  async setAlarm(value) { this.alarm = value; }
  async delete(keys) { keys.forEach(key => this.entries.delete(key)); }
  async deleteAll() { this.entries.clear(); this.alarm = null; }

  transaction(operation) {
    const result = this.tail.then(() => operation(this));
    this.tail = result.catch(() => {});
    return result;
  }
}

class Socket {
  readyState = 0;
  messages = [];

  accept() { this.readyState = WebSocket.OPEN; }

  close(code) {
    this.readyState = 3;
    this.peer.readyState = 3;
    this.peer.closeCode = code;
  }

  serializeAttachment(value) { this.attachment = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.attachment); }
  send(message) { this.peer.messages.push(JSON.parse(message)); }
}

globalThis.WebSocketPair = class {
  constructor() {
    const client = new Socket();
    const server = new Socket();
    client.peer = server;
    server.peer = client;
    return { 0: client, 1: server };
  }
};
after(() => { delete globalThis.WebSocketPair; });

const ORIGIN = "https://pair.test";
const token = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

test("credential verification wipes decoded tokens even when hashing rejects", async t => {
  const raw = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
  const encoded = base64url(raw);
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  const inputs = [];
  t.mock.method(crypto.subtle, "digest", async (algorithm, bytes) => {
    assert.deepEqual(bytes, raw);
    inputs.push(bytes);
    if (inputs.length === 2) throw new Error("digest failed");
    return digest(algorithm, bytes);
  });
  assert.deepEqual(await tokenVerifier(encoded), new Uint8Array(await digest("SHA-256", raw)));
  await assert.rejects(tokenVerifier(encoded), /digest failed/);
  assert.equal(inputs.length, 2);
  assert.ok(inputs.every(bytes => bytes.every(byte => byte === 0)));
});

function wordLobbyHarness(t, limits) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  let nextAlarm = null;
  const broker = new WordLobby({
    blockConcurrencyWhile: operation => operation(),
    storage: {
      sql: { exec(query, ...bindings) { return db.prepare(query).all(...bindings); } },
      getAlarm: async () => nextAlarm,
      setAlarm: async at => { nextAlarm = at; },
    },
  });
  const env = { WORD_LOBBY: { getByName: () => broker }, ...limits };
  function request(path, method = "GET", secret, body, etag, extraHeaders = {}) {
    const headers = { "CF-Connecting-IP": "192.0.2.42", ...extraHeaders };
    if (method !== "GET" && !headers.Origin) headers.Origin = ORIGIN;
    if (method === "GET" && !headers["Sec-Fetch-Site"]) headers["Sec-Fetch-Site"] = "same-origin";
    if (secret) headers.Authorization = "Bearer " + secret;
    if (etag) headers["If-None-Match"] = etag;
    return worker.fetch(new Request(ORIGIN + "/api/word-lobbies" + path, {
      headers, method, body: body === undefined ? undefined : JSON.stringify(body),
    }), env);
  }
  return { broker, request, getAlarm: () => nextAlarm };
}

test("word lobby admits three attempts, conditionally polls, and delivers only to a single winner", async t => {
  t.mock.method(Date, "now", () => 1_000_000);
  const buckets = [];
  const limiter = bucket => ({ limit: async ({ key }) => {
    buckets.push([bucket, key]);
    return { success: true };
  } });
  const { broker, request, getAlarm } = wordLobbyHarness(t, {
    WORD_STARTS: limiter("start"),
    WORD_EXCHANGES: limiter("exchange"),
    WORD_POLLS: limiter("poll"),
    WORD_POLLS_SCOPED: limiter("poll-scope"),
  });
  assert.equal((await request("", "POST", null, { words: "do not send" })).status, 400);
  const creation = await request("", "POST", null, {});
  assert.equal(creation.status, 201);
  const { roomNumber, context, hostToken, expiresAt } = await creation.json();
  assert.match(roomNumber, /^[1-9]\d{3}$/);
  assert.equal(context.length, 22);
  assert.equal(expiresAt, 1_120_000);
  assert.equal(getAlarm(), expiresAt);
  const lobbyPath = "/" + roomNumber;
  assert.equal((await request(lobbyPath)).status, 403);
  assert.equal((await request(lobbyPath, "GET", hostToken, undefined, undefined, {
    Origin: "https://other.test",
  })).status, 403);
  assert.equal((await request(lobbyPath, "GET", hostToken, undefined, undefined, {
    "Sec-Fetch-Site": "cross-site",
  })).status, 403);
  assert.equal((await request(lobbyPath, "GET", hostToken, undefined, undefined, {
    Upgrade: "websocket",
  })).status, 403);
  assert.equal((await request(lobbyPath, "GET", token())).status, 404);
  const starts = await Promise.all(Array.from({ length: 4 }, () =>
    request(lobbyPath + "/attempts", "POST", null, { message: "AA" })));
  assert.deepEqual(starts.map(result => result.status).sort(), [201, 201, 201, 429]);
  const [winner, rejected, other] = await Promise.all(
    starts.filter(result => result.ok).map(result => result.json()));
  assert.equal(winner.context, context);
  const hostPoll = await request(lobbyPath, "GET", hostToken);
  assert.equal((await hostPoll.json()).attempts.length, 3);
  const etag = hostPoll.headers.get("ETag");
  assert.equal((await request(lobbyPath, "GET", hostToken, undefined, etag)).status, 304);

  const path = attempt => lobbyPath + "/attempts/" + attempt.attemptId;
  const read = attempt => request(path(attempt), "GET", attempt.guestToken);
  assert.deepEqual(await (await read(winner)).json(), {});
  assert.equal((await request(path(winner), "GET", other.guestToken)).status, 404);
  assert.equal((await request(path(winner), "PUT", hostToken, { sealed: "AA" })).status, 409);
  assert.equal((await request(path(winner), "POST", hostToken, { message: "AQ" })).status, 204);
  assert.deepEqual(await (await read(winner)).json(), { message: "AQ" });
  assert.equal((await request(path(rejected), "PUT", hostToken, { rejected: true })).status, 204);
  assert.deepEqual(await (await read(rejected)).json(), { rejected: true });
  assert.equal((await request(lobbyPath + "/attempts", "POST", null, { message: "AA" })).status, 429);
  assert.equal((await request(path(winner), "PUT", winner.guestToken, { proof: "Ag" })).status, 204);
  assert.equal((await request(path(winner), "PUT", hostToken, { sealed: "Aw" })).status, 204);
  assert.deepEqual(await (await read(winner)).json(), { sealed: "Aw" });
  assert.equal((await read(other)).status, 404);
  assert.equal((await request(lobbyPath, "DELETE", winner.guestToken)).status, 404);
  assert.equal((await request(lobbyPath, "GET", hostToken)).status, 200);
  assert.ok(buckets.some(([bucket, address]) => bucket === "start" && address === "192.0.2.42"));
  assert.ok(buckets.some(([bucket, address]) => bucket === "exchange" && address === "192.0.2.42"));
  assert.ok(buckets.some(([bucket, address]) => bucket === "poll" && address === "192.0.2.42"));
  assert.ok(buckets.some(([bucket, key]) => bucket === "poll-scope" && key === `${roomNumber}:192.0.2.42`));

  const earlierLobby = await (await request("", "POST", null, { expiresAt: expiresAt - 1 })).json();
  assert.notEqual(earlierLobby.roomNumber, roomNumber);
  assert.equal(getAlarm(), expiresAt - 1);
  Date.now.mock.mockImplementation(() => expiresAt - 1);
  await broker.alarm();
  assert.equal(getAlarm(), expiresAt);
  assert.equal((await request("/" + earlierLobby.roomNumber, "GET", earlierLobby.hostToken)).status, 404);
  assert.equal((await request(lobbyPath, "DELETE", hostToken)).status, 204);
  assert.equal((await read(winner)).status, 404);
});

test("24 shared-address word lobbies can poll for a minute and complete their exchanges", async t => {
  t.mock.method(Date, "now", () => 1_000_000);
  const { request } = wordLobbyHarness(t, {
    WORD_STARTS: countingLimiter(120),
    WORD_EXCHANGES: countingLimiter(1200),
    WORD_POLLS: countingLimiter(7200),
    WORD_POLLS_SCOPED: countingLimiter(300),
  });
  const lobbies = await Promise.all(Array.from({ length: 24 }, async () => {
    const creation = await request("", "POST", null, {});
    assert.equal(creation.status, 201);
    const { roomNumber, hostToken } = await creation.json();
    const path = "/" + roomNumber;
    const guests = await Promise.all(Array.from({ length: 3 }, async () => {
      const start = await request(path + "/attempts", "POST", null, { message: "AA" });
      assert.equal(start.status, 201);
      const { attemptId, guestToken } = await start.json();
      return { path: path + "/attempts/" + attemptId, token: guestToken };
    }));
    return [{ path, token: hostToken }, ...guests];
  }));
  const clients = lobbies.flat();
  for (let second = 0; second < 60; second++) {
    Date.now.mock.mockImplementation(() => 1_000_000 + second * 1000);
    await Promise.all(clients.map(async client => {
      const response = await request(client.path, "GET", client.token, undefined, client.etag);
      assert.equal(response.status, second === 0 ? 200 : 304);
      client.etag = response.headers.get("ETag");
    }));
  }
  await Promise.all(lobbies.map(async ([host, guest]) => {
    assert.equal((await request(guest.path, "POST", host.token, { message: "AQ" })).status, 204);
    assert.equal((await request(guest.path, "PUT", guest.token, { proof: "Ag" })).status, 204);
    assert.equal((await request(guest.path, "PUT", host.token, { sealed: "Aw" })).status, 204);
    assert.deepEqual(await (await request(guest.path, "GET", guest.token)).json(), { sealed: "Aw" });
  }));
  const [firstHost] = lobbies[0];
  const firstEtag = (await request(firstHost.path, "GET", firstHost.token)).headers.get("ETag");
  for (let poll = 0; poll < 58; poll++) {
    assert.equal((await request(firstHost.path, "GET", firstHost.token, undefined, firstEtag)).status, 304);
  }
  assert.equal((await request(firstHost.path, "GET", firstHost.token)).status, 429);
  assert.equal((await request(lobbies[1][0].path, "GET", lobbies[1][0].token)).status, 200);
  await Promise.all(lobbies.map(async ([host]) => {
    assert.equal((await request(host.path, "DELETE", host.token)).status, 204);
  }));
});
const request = (path, init) => new Request(ORIGIN + path, {
  ...init,
  headers: { Origin: ORIGIN, ...init?.headers },
});

function namespace(ObjectClass, getEnv) {
  const objects = new Map();
  function getByName(id) {
    if (!objects.has(id)) {
      const sockets = new Map();
      let gate = Promise.resolve();
      const ctx = {
        storage: new Storage(),
        blockConcurrencyWhile(operation) {
          const result = gate.then(operation);
          gate = result.catch(() => {});
          return result;
        },
        acceptWebSocket(socket, tags) {
          socket.accept();
          sockets.set(socket, tags);
        },
        getWebSockets(tag) {
          return Array.from(sockets).filter(([, tags]) => !tag || tags.includes(tag)).map(([socket]) => socket);
        },
        getTags(socket) { return sockets.get(socket); },
      };
      const object = new ObjectClass(ctx, getEnv());
      object.socketResponse = (socket, protocol) => ({
        status: 101, socket, headers: new Headers(protocol && { "Sec-WebSocket-Protocol": protocol }),
      });
      objects.set(id, object);
    }
    return objects.get(id);
  }
  return { objects, getByName };
}

function setup(config = {}) {
  const rooms = namespace(Room, () => env);
  const groups = namespace(GroupRoom, () => env);
  const quotas = namespace(TurnQuota, () => env);
  const env = {
    ...config,
    ROOMS: rooms,
    GROUPS: groups,
    TURN_QUOTA: quotas,
    ROOM_CREATES: { limit: async () => ({ success: true }) },
    ROOM_REQUESTS: { limit: async () => ({ success: true }) },
    ROOM_CREATES_SCOPED: { limit: async () => ({ success: true }) },
    ROOM_REQUESTS_SCOPED: { limit: async () => ({ success: true }) },
  };
  return { env, rooms: rooms.objects, groups: groups.objects, handle: request => worker.fetch(request, env) };
}

async function create(handle) {
  const roomId = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const guestToken = token();
  const guestVerifier = base64url(await tokenVerifier(guestToken));
  const creation = () => request("/api/rooms", { method: "POST", body: JSON.stringify({ roomId, guestVerifier }) });
  const response = await handle(creation());
  assert.equal(response.status, 201);
  const { hostToken, joinDeadline, expiresAt, serverNow } = await response.json();
  assert.ok(Number.isSafeInteger(serverNow));
  assert.ok(joinDeadline - serverNow <= 120_000);
  const path = `/api/rooms/${roomId}`;
  const instances = new Map();
  const ws = async (seat, instance, roomExtension = false, connectionAttempt) => {
    const params = new URLSearchParams();
    if (roomExtension) params.set("roomExtension", "1");
    if (connectionAttempt !== undefined) params.set("connectionAttempt", connectionAttempt);
    const socket = (await handle(request(path + "/ws?" + params, {
      headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": [PROTOCOL, seat, instance].join(", ") },
    }))).socket;
    if (socket && !socket.closeCode) instances.set(seat, instance);
    return socket;
  };
  const action = (route, method, seat, instance, body, headers = {}) => handle(request(path + route, {
    method,
    headers: { Authorization: `Bearer ${seat}`, "X-Room-Instance": instance, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
  return { creation, roomId, hostToken, guestToken, joinDeadline, expiresAt, ws, action, instances };
}

function countingLimiter(maximum) {
  const counts = new Map();
  return { limit: async ({ key }) => {
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return { success: count <= maximum };
  } };
}

test("a shared address can open distinct rooms while both room rate limits remain bounded", async () => {
  const { env, handle, rooms } = setup();
  env.ROOM_CREATES = countingLimiter(30);
  env.ROOM_REQUESTS = countingLimiter(120);
  env.ROOM_CREATES_SCOPED = countingLimiter(6);
  env.ROOM_REQUESTS_SCOPED = countingLimiter(3);
  const address = "192.0.2.42";
  const campus = incoming => {
    incoming.headers.set("CF-Connecting-IP", address);
    return handle(incoming);
  };
  const pairs = await Promise.all(Array.from({ length: 24 }, () => create(campus)));
  await Promise.all(pairs.map(async pair => {
    assert.equal((await pair.ws(pair.hostToken, token())).messages[0].seat, "host");
    assert.equal((await pair.ws(pair.guestToken, token())).messages[0].seat, "guest");
  }));

  const [first, second] = pairs;
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await campus(first.creation())).status, 409);
  }
  assert.equal((await campus(first.creation())).status, 429);
  const blockedId = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const blockedBody = JSON.stringify({ roomId: blockedId, guestVerifier: token() });
  const blocked = () => request("/api/rooms", { method: "POST", body: blockedBody });
  assert.equal((await campus(blocked())).status, 429);
  assert.equal(rooms.has(blockedId), false);
  assert.equal((await handle(blocked())).status, 201);
  const status = pair => pair.action("/status", "POST", pair.hostToken, token());
  assert.equal((await status(first)).status, 403);
  assert.equal((await status(first)).status, 429);
  assert.equal((await status(second)).status, 403);
});

test("room uses a hibernatable socket per claimed seat and only forwards opaque signals", async () => {
  const { handle, rooms } = setup();
  const room = await create(handle);
  const hostInstance = token();
  const guestInstance = token();
  assert.equal((await room.action("/turn", "POST", room.hostToken, hostInstance)).status, 403);
  const host = await room.ws(room.hostToken, hostInstance);
  assert.deepEqual(host.messages.map(message => message.type), ["ready"]);
  const guest = await room.ws(room.guestToken, guestInstance);
  assert.deepEqual(guest.messages[0], {
    type: "ready", seat: "guest", peerPresent: true, joinDeadline: room.joinDeadline, expiresAt: room.expiresAt,
  });
  assert.equal(host.messages[1].type, "peer-joined");
  assert.equal((await room.ws(room.guestToken, token())).closeCode, 4411);
  assert.equal((await room.ws(room.guestToken, guestInstance)).closeCode, 4409);
  assert.deepEqual(await (await room.action("/turn", "POST", room.guestToken, guestInstance)).json(), { iceServers: [] });

  const object = rooms.get(room.roomId);
  const signal = { type: "signal", nonce: base64url(new Uint8Array(12)), ciphertext: base64url(new Uint8Array(20)) };
  object.webSocketMessage(host.peer, JSON.stringify(signal));
  assert.deepEqual(guest.messages.at(-1), signal);
  object.webSocketMessage(host.peer, JSON.stringify({ type: "offer", sdp: "plaintext" }));
  assert.equal(host.closeCode, 4400);
  assert.equal(guest.messages.at(-1).type, "peer-left");

  assert.equal((await room.ws(room.hostToken, token())).closeCode, 4411);
  const resumed = await room.ws(room.hostToken, hostInstance);
  assert.equal(resumed.messages[0].type, "ready");
  assert.equal((await room.action("", "DELETE", room.guestToken, token())).status, 403);
  assert.equal((await room.action("", "DELETE", room.guestToken, guestInstance)).status, 200);
  assert.equal(resumed.closeCode, 4404);
  assert.equal(guest.closeCode, 4404);
  assert.equal((await room.ws(room.guestToken, guestInstance)).closeCode, 4404);
  assert.equal((await room.action("/turn", "POST", room.hostToken, hostInstance)).status, 404);
  assert.equal((await handle(room.creation())).status, 409);
  assert.deepEqual(await object.ctx.storage.get("room"), { ended: true, expiresAt: room.expiresAt });
});

test("a room rejects an expired invitation and a second simultaneous guest claim", async t => {
  t.mock.method(Date, "now", () => 50_000_000);
  const { handle, rooms } = setup();
  const room = await create(handle);
  const claims = await Promise.all([room.ws(room.guestToken, token()), room.ws(room.guestToken, token())]);
  assert.equal(claims.filter(socket => socket.messages[0]?.type === "ready").length, 1);
  assert.equal(claims.filter(socket => socket.closeCode === 4411).length, 1);
  const unclaimed = await create(handle);
  Date.now.mock.mockImplementation(() => unclaimed.joinDeadline);
  assert.equal((await unclaimed.ws(unclaimed.guestToken, token())).closeCode, 4404);
  const object = rooms.get(unclaimed.roomId);
  await object.alarm();
  assert.deepEqual(await object.ctx.storage.get("room"), { ended: true, expiresAt: unclaimed.expiresAt });
  Date.now.mock.mockImplementation(() => unclaimed.expiresAt);
  await object.alarm();
  assert.equal(await object.ctx.storage.get("room"), undefined);
});

test("a newer attempt can replace a stale open socket only for its bound modern instance", async () => {
  const { handle, rooms } = setup();
  const room = await create(handle);
  const hostInstance = token();
  const guestInstance = token();
  const host = await room.ws(room.hostToken, hostInstance, true, 1);
  const guest = await room.ws(room.guestToken, guestInstance, true);
  assert.equal((await room.ws(room.hostToken, token(), true, 2)).closeCode, 4411);
  assert.equal((await room.ws(room.hostToken, hostInstance, true, "1e1")).closeCode, 4400);
  assert.equal((await room.ws(room.hostToken, hostInstance, true)).closeCode, 4409);
  assert.equal((await room.ws(room.guestToken, guestInstance, true, 2)).closeCode, 4409);
  assert.equal(host.closeCode, undefined);
  const object = rooms.get(room.roomId);
  const signal = { type: "signal", nonce: base64url(new Uint8Array(12)), ciphertext: base64url(new Uint8Array(20)) };
  await object.webSocketMessage(host.peer, JSON.stringify(signal));
  const guestMessageCount = guest.messages.length;

  const duplicates = await Promise.all([
    room.ws(room.hostToken, hostInstance, true, 2),
    room.ws(room.hostToken, hostInstance, true, 2),
  ]);
  const replacement = duplicates.find(socket => socket.messages[0]?.type === "ready");
  assert.equal(duplicates.filter(socket => socket.closeCode === 4409).length, 1);
  assert.equal(host.closeCode, 4407);
  assert.equal(replacement.messages[0].peerPresent, true);
  assert.equal(replacement.messages[0].roomExtension, true);
  assert.equal(replacement.peer.deserializeAttachment().total, 1);
  object.webSocketClose(host.peer);
  await object.webSocketMessage(host.peer, JSON.stringify(signal));
  assert.equal(guest.messages.length, guestMessageCount);
  await object.webSocketMessage(guest.peer, JSON.stringify(signal));
  assert.deepEqual(replacement.messages.at(-1), signal);

  replacement.peer.close(1000);
  object.webSocketClose(replacement.peer);
  assert.equal(guest.messages.at(-1).type, "peer-left");
  assert.equal((await room.ws(room.hostToken, hostInstance, true, 1)).closeCode, 4409);
  assert.equal((await room.ws(room.hostToken, hostInstance, true, 2)).closeCode, 4409);
  const resumed = await room.ws(room.hostToken, hostInstance, true, 3);
  assert.equal(resumed.messages[0].peerPresent, true);
  assert.equal(guest.messages.at(-1).type, "peer-joined");
});

test("both opted-in seats share one authoritative extension and can resume past the old deadline", async t => {
  let now = 50_000_000;
  t.mock.method(Date, "now", () => now);
  const { handle, rooms } = setup();
  const room = await create(handle);
  const hostInstance = token();
  const guestInstance = token();
  const extend = (seat, instance, expiresAt = room.expiresAt, headers) =>
    room.action("/extend", "POST", seat, instance, { expiresAt }, headers);
  const status = (seat, instance) => room.action("/status", "POST", seat, instance);
  const object = rooms.get(room.roomId);
  const host = await room.ws(room.hostToken, hostInstance, true);
  assert.equal(host.messages[0].roomExtension, false);
  assert.equal(host.messages[0].serverNow, now);
  assert.equal((await extend(room.hostToken, hostInstance)).status, 409);
  assert.equal(object.ctx.storage.alarm, room.joinDeadline);
  const guest = await room.ws(room.guestToken, guestInstance, true);
  assert.equal(guest.messages[0].roomExtension, true);
  assert.deepEqual(host.messages.at(-1), { type: "peer-joined", roomExtension: true });
  assert.equal((await status(room.guestToken, token())).status, 403);
  assert.equal((await extend(room.hostToken, hostInstance, 0)).status, 400);
  assert.equal((await extend(room.hostToken, hostInstance, room.expiresAt, { Origin: "https://other.test" })).status, 403);
  now = room.expiresAt - ROOM_EXTENSION_WINDOW_MS - 1;
  assert.deepEqual(await (await extend(room.guestToken, guestInstance)).json(), { expiresAt: room.expiresAt, serverNow: now });
  assert.equal(host.messages.at(-1).type, "peer-joined");
  now++;
  assert.equal((await extend(room.guestToken, token())).status, 403);
  const expected = { expiresAt: now + ROOM_TTL_MS, serverNow: now };
  const results = await Promise.all([extend(room.hostToken, hostInstance), extend(room.guestToken, guestInstance)]);
  for (const result of results) {
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), expected);
  }
  for (const socket of [host, guest]) {
    assert.deepEqual(socket.messages.filter(message => message.type === "room-extended"), [{ type: "room-extended", ...expected }]);
    assert.equal(socket.peer.deserializeAttachment().expiresAt, expected.expiresAt);
  }
  assert.equal(object.ctx.storage.alarm, expected.expiresAt);

  now = room.expiresAt;
  await object.alarm();
  assert.equal(object.ctx.storage.alarm, expected.expiresAt);
  assert.equal(host.closeCode, undefined);
  assert.deepEqual(await (await status(room.hostToken, hostInstance)).json(), { expiresAt: expected.expiresAt, serverNow: now });
  guest.peer.close(1000);
  const reconnected = await room.ws(room.guestToken, guestInstance, true);
  assert.equal(reconnected.messages[0].expiresAt, expected.expiresAt);
  assert.equal(reconnected.messages[0].joinDeadline, room.joinDeadline);
  const signal = { type: "signal", nonce: base64url(new Uint8Array(12)), ciphertext: base64url(new Uint8Array(20)) };
  await object.webSocketMessage(host.peer, JSON.stringify(signal));
  assert.deepEqual(reconnected.messages.at(-1), signal);

  now = expected.expiresAt - ROOM_EXTENSION_WINDOW_MS;
  assert.deepEqual(await (await extend(room.guestToken, guestInstance)).json(),
    { expiresAt: expected.expiresAt, serverNow: now });
  const second = { expiresAt: now + ROOM_TTL_MS, serverNow: now };
  assert.deepEqual(await (await extend(room.guestToken, guestInstance, expected.expiresAt)).json(), second);
  assert.deepEqual(host.messages.at(-1), { type: "room-extended", ...second });
  assert.equal(object.ctx.storage.alarm, second.expiresAt);

  now = second.expiresAt;
  assert.equal((await extend(room.hostToken, hostInstance, second.expiresAt)).status, 404);
  assert.equal((await status(room.hostToken, hostInstance)).status, 404);
  await object.alarm();
  assert.equal(host.closeCode, 4408);
  assert.equal(reconnected.closeCode, 4408);
  assert.equal(await object.ctx.storage.get("room"), undefined);
});

test("pair extensions stop at the original four-hour ceiling", async t => {
  const createdAt = 50_000_000;
  let now = createdAt;
  t.mock.method(Date, "now", () => now);
  const { handle, rooms } = setup();
  const room = await create(handle);
  const hostInstance = token();
  const host = await room.ws(room.hostToken, hostInstance, true);
  const guest = await room.ws(room.guestToken, token(), true);
  const storage = rooms.get(room.roomId).ctx.storage;
  const limit = createdAt + maximumSessionLifetime;
  const extend = previous => room.action("/extend", "POST", room.hostToken, hostInstance, { expiresAt: previous });
  let expiry = room.expiresAt;
  while (expiry < limit) {
    now = expiry - ROOM_EXTENSION_WINDOW_MS;
    const expected = Math.min(now + ROOM_TTL_MS, limit);
    assert.equal((await (await extend(expiry)).json()).expiresAt, expected);
    assert.equal(storage.alarm, expected);
    expiry = expected;
  }
  now = limit - 1;
  const messages = host.messages.length;
  assert.equal((await (await extend(limit)).json()).expiresAt, limit);
  assert.equal(host.messages.length, messages);
  now = limit;
  assert.equal((await extend(limit)).status, 404);
  await rooms.get(room.roomId).alarm();
  assert.equal(host.closeCode, 4408);
  assert.equal(guest.closeCode, 4408);
});

test("a legacy peer can join but cannot extend, including after a compatible peer downgrades", async t => {
  let now = 50_000_000;
  t.mock.method(Date, "now", () => now);
  const { handle } = setup();
  const room = await create(handle);
  const hostInstance = token();
  const guestInstance = token();
  const host = await room.ws(room.hostToken, hostInstance, true);
  const guest = await room.ws(room.guestToken, guestInstance, true);
  assert.equal(guest.messages[0].roomExtension, true);
  assert.equal((await room.ws(room.guestToken, guestInstance)).closeCode, 4409);
  assert.equal(host.messages.at(-1).roomExtension, true);
  guest.peer.close(1000);
  const legacy = await room.ws(room.guestToken, guestInstance);
  assert.equal(Object.hasOwn(legacy.messages[0], "roomExtension"), false);
  assert.deepEqual(host.messages.at(-1), { type: "peer-joined", roomExtension: false });
  now = room.expiresAt - 1;
  const result = await room.action("/extend", "POST", room.hostToken, hostInstance, { expiresAt: room.expiresAt });
  assert.equal(result.status, 409);
  assert.deepEqual(legacy.messages.map(({ type }) => type), ["ready"]);
});

test("extending invalidates cached TURN credentials and coalesces issuance per new deadline", async t => {
  let now = 50_000_000;
  t.mock.method(Date, "now", () => now);
  const { handle } = setup({
    TURN_PROVIDER: "cloudflare",
    TURN_KEY_ID: "id",
    TURN_API_TOKEN: "secret",
    CLOUDFLARE_OVERAGE_ACCEPTED: "true",
    TURN_DAILY_ISSUANCE_LIMIT: "2",
  });
  let issuance = 0;
  const provider = t.mock.method(globalThis, "fetch", async (_url, init) => {
    assert.equal(JSON.parse(init.body).ttl, ROOM_TTL_MS / 1000 - 15);
    return Response.json({ iceServers: [
      { urls: ["turns:turn.cloudflare.com:443?transport=tcp"], username: `relay-${++issuance}`, credential: "temporary" },
    ] });
  });
  const room = await create(handle);
  const hostInstance = token();
  const guestInstance = token();
  await room.ws(room.hostToken, hostInstance, true);
  await room.ws(room.guestToken, guestInstance, true);
  const turn = () => room.action("/turn", "POST", room.hostToken, hostInstance);
  assert.equal((await (await turn()).json()).iceServers[0].username, "relay-1");
  now = room.expiresAt - ROOM_EXTENSION_WINDOW_MS;
  assert.equal((await (await turn()).json()).iceServers[0].username, "relay-1");
  assert.equal((await room.action("/extend", "POST", room.hostToken, hostInstance, { expiresAt: room.expiresAt })).status, 200);
  const refreshed = await Promise.all([turn(), turn()]);
  for (const response of refreshed) assert.equal((await response.json()).iceServers[0].username, "relay-2");
  assert.equal(provider.mock.callCount(), 2);
  assert.equal((await room.action("/turn", "POST", room.guestToken, guestInstance)).status, 429);
});

test("TURN issuance reserves one bounded daily share per network, preserving the shared budget", async t => {
  const day = 86_400_000;
  let now = day + 1_000;
  t.mock.method(Date, "now", () => now);
  const { env } = setup({ TURN_DAILY_ISSUANCE_LIMIT: "1000" });
  const quota = env.TURN_QUOTA.getByName("daily");
  const { storage } = quota.ctx;
  // Preserve same-day reservations from before network accounting was installed.
  await storage.put("issueCount", { day: 1, count: 10 });
  const fromCampus = await Promise.all(Array.from({ length: 252 }, () => quota.reserve("192.0.2.1")));
  assert.equal(fromCampus.filter(Boolean).length, 250);
  const firstSalt = (await storage.get("issueCount")).salt;
  const differentNetwork = await quota.reserve("198.51.100.1");
  assert.equal(differentNetwork, true);
  const samePrefix = Array.from({ length: 252 }, (_, i) => quota.reserve("2001:db8:1:2::" + i.toString(16)));
  assert.equal((await Promise.all(samePrefix)).filter(Boolean).length, 250);
  assert.equal(await quota.reserve("2001:0db8:0001:0002:abcd::1"), false);
  assert.equal(await quota.reserve("2001:db8:1:3::1"), true);
  assert.equal(await quota.reserve("198.51.100.2"), true);
  assert.equal((await storage.get("issueCount")).count, 513);
  assert.ok([...storage.entries.keys()].every(key => key === "issueCount" || /^source:[\w-]{43}$/.test(key)));
  assert.equal(storage.alarm, 2 * day);

  now = 2 * day;
  await quota.alarm();
  assert.equal(storage.entries.size, 0);
  assert.equal(await quota.reserve("192.0.2.1"), true);
  assert.equal((await storage.get("issueCount")).count, 1);
  assert.notEqual((await storage.get("issueCount")).salt, firstSalt);

  // The first reservation also discards expired counters if a midnight alarm was delayed.
  now = 3 * day;
  assert.equal(await quota.reserve("192.0.2.1"), true);
  assert.equal(storage.entries.size, 2);
  await quota.alarm();
  assert.equal((await storage.get("issueCount")).count, 1);
  assert.equal(storage.alarm, 4 * day);
});

test("Cloudflare TURN requires credentials and explicit billing configuration", () => {
  const cloudflare = { TURN_PROVIDER: "cloudflare", TURN_KEY_ID: "id", TURN_API_TOKEN: "secret" };
  assert.equal(turnProvider(cloudflare), null);
  assert.equal(turnProvider({ ...cloudflare, CLOUDFLARE_OVERAGE_ACCEPTED: "false" }), null);
  assert.equal(turnProvider({ ...cloudflare, CLOUDFLARE_HARD_CAP_CONFIRMED: "true" })?.name, "cloudflare");
  const overage = { ...cloudflare, CLOUDFLARE_OVERAGE_ACCEPTED: "true" };
  assert.equal(turnProvider(overage)?.name, "cloudflare");
  assert.equal(turnProvider({ ...overage, TURN_PROVIDER: "none" }), null);
  assert.equal(turnProvider({ ...overage, TURN_KEY_ID: undefined }), null);
  assert.equal(turnProvider({ ...overage, TURN_API_TOKEN: undefined }), null);
  assert.equal(turnProvider({ TURN_PROVIDER: "metered", METERED_APP: "app", METERED_SECRET_KEY: "secret" }), null);
});

test("Cloudflare TURN rejects upstream redirects without following them", async t => {
  const provider = turnProvider({
    TURN_PROVIDER: "cloudflare",
    TURN_KEY_ID: "id",
    TURN_API_TOKEN: "secret",
    CLOUDFLARE_OVERAGE_ACCEPTED: "true",
  });
  const fetchMock = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(new URL(url).hostname, "rtc.live.cloudflare.com");
    assert.equal(init.redirect, "manual");
    return Response.redirect("https://other.example/turn", 302);
  });
  await assert.rejects(provider.issue(300), /TURN provider request failed/);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("Cloudflare overage mode strips untargeted servers and enforces its shared issuance limit", async t => {
  assert.deepEqual(filterIceServers([{ urls: "stun:untrusted.test:3478" }], /permitted/), []);
  const { handle } = setup({
    TURN_PROVIDER: "cloudflare",
    TURN_KEY_ID: "id",
    TURN_API_TOKEN: "secret",
    CLOUDFLARE_OVERAGE_ACCEPTED: "true",
    TURN_DAILY_ISSUANCE_LIMIT: "1",
  });
  const fetchMock = t.mock.method(globalThis, "fetch", async (_url, init) => {
    assert.equal(init.headers.Authorization, "Bearer secret");
    assert.ok(JSON.parse(init.body).ttl <= 1800);
    return Response.json({ iceServers: [
      { urls: ["stun:stun.cloudflare.com:3478"] },
      { urls: ["turns:turn.cloudflare.com:443?transport=tcp"], username: "relay-user", credential: "relay-secret" },
      { urls: ["turns:untrusted.test:443?transport=tcp"], username: "other", credential: "other" },
    ] });
  });
  const room = await create(handle);
  const hostInstance = token();
  const guestInstance = token();
  await room.ws(room.hostToken, hostInstance);
  await room.ws(room.guestToken, guestInstance);
  const issueHost = () => room.action("/turn", "POST", room.hostToken, hostInstance);
  const [one, two] = await Promise.all([issueHost(), issueHost()]);
  assert.equal(one.status, 200);
  assert.deepEqual(await one.json(), await two.json());
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal((await room.action("/turn", "POST", room.guestToken, guestInstance)).status, 429);
});

test("Metered provisions expiring credentials only after admission and keeps provider secrets private", async t => {
  const { handle } = setup({
    TURN_PROVIDER: "metered",
    METERED_APP: "room-relay",
    METERED_SECRET_KEY: "provider-secret",
    METERED_HARD_CAP_CONFIRMED: "true",
  });
  const fetchMock = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.hostname, "room-relay.metered.live");
    if (url.pathname.endsWith("/credential")) {
      assert.equal(url.searchParams.get("secretKey"), "provider-secret");
      assert.ok(JSON.parse(init.body).expiryInSeconds <= 1800);
      return Response.json({ apiKey: "seat-secret" });
    }
    assert.equal(url.searchParams.get("apiKey"), "seat-secret");
    return Response.json([
      { urls: "stun:stun.relay.metered.ca:80" },
      { urls: "turns:global.relay.metered.ca:443?transport=tcp", username: "user", credential: "password" },
    ]);
  });
  const room = await create(handle);
  const instance = token();
  const hostInstance = token();
  assert.equal((await room.action("/turn", "POST", room.guestToken, instance)).status, 403);
  await room.ws(room.guestToken, instance);
  assert.equal((await room.action("/turn", "POST", room.guestToken, instance)).status, 403);
  assert.equal(fetchMock.mock.callCount(), 0);
  await room.ws(room.hostToken, hostInstance);
  const response = await room.action("/turn", "POST", room.guestToken, instance);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { iceServers: [
    { urls: ["stun:stun.relay.metered.ca:80"] },
    { urls: ["turns:global.relay.metered.ca:443?transport=tcp"], username: "user", credential: "password" },
  ] });
  assert.equal(fetchMock.mock.callCount(), 2);
});

test("TURN quota and provider issuance require a live two-seat room", async t => {
  const { handle, env } = setup({
    TURN_PROVIDER: "cloudflare",
    TURN_KEY_ID: "id",
    TURN_API_TOKEN: "secret",
    CLOUDFLARE_OVERAGE_ACCEPTED: "true",
  });
  const reserved = Promise.withResolvers();
  const quotaResponse = Promise.withResolvers();
  const reserve = t.mock.fn(() => {
    reserved.resolve();
    return quotaResponse.promise;
  });
  env.TURN_QUOTA = { getByName: () => ({ reserve }) };
  const provider = t.mock.method(globalThis, "fetch", () => {
    throw new Error("Unexpected TURN provider call");
  });

  const room = await create(handle);
  const host = token();
  const guest = token();
  await room.ws(room.hostToken, host);
  const turn = () => room.action("/turn", "POST", room.hostToken, host, undefined, {
    "CF-Connecting-IP": "192.0.2.10", "X-Forwarded-For": "198.51.100.10",
  });
  assert.equal((await turn()).status, 403);
  assert.equal(reserve.mock.callCount(), 0);
  assert.equal(provider.mock.callCount(), 0);

  await room.ws(room.guestToken, guest);
  const pending = turn();
  await reserved.promise;
  assert.equal((await room.action("", "DELETE", room.guestToken, guest)).status, 200);
  quotaResponse.resolve(true);
  assert.equal((await pending).status, 404);
  assert.equal(reserve.mock.callCount(), 1);
  assert.deepEqual(reserve.mock.calls[0].arguments, ["192.0.2.10"]);
  assert.equal(provider.mock.callCount(), 0);
});

test("the creator can cancel before admitting a seat", async () => {
  const { handle } = setup();
  const room = await create(handle);
  assert.equal((await room.action("", "DELETE", room.guestToken, token())).status, 403);
  assert.equal((await room.action("", "DELETE", room.hostToken, token())).status, 200);
  assert.equal((await room.ws(room.guestToken, token())).closeCode, 4404);
});

async function createGroup(handle, room, pairSeat, pairInstance, protocolVersion = groupProtocolVersion) {
  const groupId = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const bootstrap = await create(handle);
  const tokens = Array.from({ length: 3 }, token);
  const instances = Array.from({ length: 3 }, token);
  const seatVerifiers = await Promise.all(tokens.map(async token => base64url(await tokenVerifier(token))));
  const instanceVerifiers = await Promise.all(instances.map(async instance => base64url(await tokenVerifier(instance))));
  const { postQuantum, bindingBytes } = groupProfileFor(protocolVersion);
  const binding = base64url(crypto.getRandomValues(new Uint8Array(bindingBytes)));
  const members = await Promise.all([0, 1, 2].map(role => generateMember(role, { postQuantum })));
  const signingKeys = members.map(member => member.signingKey);
  const otherSeat = pairSeat === room.hostToken ? room.guestToken : room.hostToken;
  const authority = {
    get 0() { return [pairSeat, pairInstance]; },
    get 1() { return [otherSeat, room.instances.get(otherSeat)]; },
    get 2() { return [bootstrap.guestToken, bootstrap.instances.get(bootstrap.guestToken)]; },
  };
  const start = (seat = pairSeat, instance = pairInstance, version = protocolVersion) => handle(request("/api/groups", {
    method: "POST",
    headers: { Authorization: `Bearer ${seat}`, "X-Room-Instance": instance },
    body: JSON.stringify({ groupId, pairRoomId: room.roomId, bootstrapRoomId: bootstrap.roomId, version }),
  }));
  const joinBootstrap = async () => {
    await bootstrap.ws(bootstrap.hostToken, token());
    await bootstrap.ws(bootstrap.guestToken, token());
  };
  const registration = async (seat, signer = members[seat], changes = {}) => {
    const body = { seat, binding, signingKeys, seatVerifiers, instanceVerifier: instanceVerifiers[seat], ...changes };
    const { signature, ...record } = body;
    return { ...record, signature: signature ?? await signer.sign(relayRegistrationBytes({
      version: protocolVersion, id: groupId, bootstrapRoomId: bootstrap.roomId, ...record,
    })) };
  };
  const register = async (seat, body, [authorityToken, authorityInstance] = authority[seat]) => {
    return handle(request(`/api/groups/${groupId}/register`, {
      method: "POST", headers: { Authorization: `Bearer ${authorityToken}`, "X-Room-Instance": authorityInstance },
      body: JSON.stringify(body ?? await registration(seat)),
    }));
  };
  const registerSeats = async () => {
    await joinBootstrap();
    for (const seat of [0, 1, 2]) assert.equal((await register(seat)).status, 200);
  };
  const upgrade = (seat, attempt = 1, instance = instances[seat], seatToken = tokens[seat],
    protocol = `f2f-group-v${protocolVersion}`) =>
    handle(request(`/api/groups/${groupId}/ws?attempt=${attempt}`, {
      headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": [protocol, seatToken, instance].join(", ") },
    }));
  const ws = async (...args) => (await upgrade(...args)).socket;
  const close = (seat, instance = instances[seat], seatToken = tokens[seat]) =>
    handle(request(`/api/groups/${groupId}/close`, {
      method: "POST", headers: { Authorization: `Bearer ${seatToken}`, "X-Room-Instance": instance },
    }));
  return { groupId, start, registerSeats, joinBootstrap, register, registration, authority, bootstrap, upgrade, ws, close, instances, tokens,
    members, binding };
}

test("group creation scopes retries to the originating pair and requests to the group", async () => {
  const { handle, env, groups } = setup({ GROUP_MLS_ENABLED: "true" });
  env.ROOM_CREATES_SCOPED = countingLimiter(2);
  async function joinedPair() {
    const pair = await create(handle);
    const hostInstance = token();
    await pair.ws(pair.hostToken, hostInstance);
    await pair.ws(pair.guestToken, token());
    return () => createGroup(handle, pair, pair.hostToken, hostInstance);
  }

  const startFromFirstPair = await joinedPair();
  const startFromSecondPair = await joinedPair();
  const [first, second, third] = await Promise.all(Array.from({ length: 3 }, startFromFirstPair));
  assert.equal((await first.start()).status, 201);
  assert.equal((await second.start()).status, 201);
  assert.equal((await third.start()).status, 429);
  assert.equal(groups.has(third.groupId), false);
  assert.equal((await (await startFromSecondPair()).start()).status, 201);

  await first.registerSeats();
  env.ROOM_REQUESTS_SCOPED = countingLimiter(2);
  await first.ws(0);
  assert.equal((await first.close(0)).status, 200);
  assert.equal((await first.close(0)).status, 429);
  assert.equal((await second.close(0)).status, 404);
});

test("group feature gate and authenticated creation inherit the pair deadline", async t => {
  t.mock.method(Date, "now", () => 1_000_000);
  const { handle, env } = setup();
  const capabilities = (headers = {}) => handle(new Request(ORIGIN + "/api/capabilities", { headers }));
  assert.deepEqual(await (await capabilities()).json(), { groupMls: false });
  assert.equal((await capabilities({ "Sec-Fetch-Site": "cross-site" })).status, 403);
  assert.equal((await capabilities({ Origin: "https://other.test" })).status, 403);
  const room = await create(handle);
  const guestInstance = token();
  const group = await createGroup(handle, room, room.guestToken, guestInstance);
  assert.equal((await group.start()).status, 404);
  env.GROUP_MLS_ENABLED = "true";
  assert.deepEqual(await (await capabilities()).json(), { groupMls: groupProtocolVersion, groupPq: postQuantumGroupProtocolVersion });
  await room.ws(room.guestToken, guestInstance);
  assert.equal((await group.start()).status, 404);
  await room.ws(room.hostToken, token());
  assert.equal((await group.start(room.guestToken, token())).status, 403);
  Date.now.mock.mockImplementation(() => room.expiresAt - 1000);
  const created = await group.start();
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), {
    expiresAt: room.expiresAt, admissionDeadline: room.expiresAt, serverNow: room.expiresAt - 1000,
  });
  assert.equal((await group.start()).status, 409);
});

test("group rollout rejects legacy creation and unversioned traffic", async () => {
  const { handle, groups } = setup({ GROUP_MLS_ENABLED: "true" });
  const room = await create(handle);
  const hostInstance = token();
  await room.ws(room.hostToken, hostInstance);
  await room.ws(room.guestToken, token());
  const group = await createGroup(handle, room, room.hostToken, hostInstance);
  for (const legacy of [null, 5, 6, 7, 8, 9]) {
    assert.equal((await group.start(room.hostToken, hostInstance, legacy)).status, 400);
  }
  assert.equal(groups.has(group.groupId), false);
  assert.equal((await group.start()).status, 201);
  const object = groups.get(group.groupId);
  for (const version of [5, 6, 7, 8, 9]) {
    assert.equal((await group.upgrade(0, 1, undefined, undefined, `f2f-group-v${version}`)).status, 400);
  }
  await group.registerSeats();

  // Model sockets and a legacy storage record surviving a Worker update.
  const sockets = await Promise.all([0, 1, 2].map(seat => group.ws(seat)));
  const record = await object.ctx.storage.get("group");
  delete record.version;
  await object.ctx.storage.put("group", record);
  const replacement = await group.ws(0, 2);
  assert.equal(replacement.closeCode, 4404);
  await object.webSocketMessage(sockets[0].peer, JSON.stringify({ type: "private", data: "AQ" }));
  assert.ok(sockets.every(socket => socket.closeCode === 4410));
  assert.ok(sockets.every(socket => socket.messages.every(message => message.type !== "private")));
});

test("unsupported persisted group versions cannot register, reconnect, or relay traffic", async t => {
  const { handle, groups } = setup({ GROUP_MLS_ENABLED: "true" });
  const room = await create(handle);
  const hostInstance = token();
  await room.ws(room.hostToken, hostInstance);
  await room.ws(room.guestToken, token());
  for (const version of [6, 7, 8, 9]) {
    const group = await createGroup(handle, room, room.hostToken, hostInstance);
    t.after(() => group.members.forEach(member => member.destroy()));
    assert.equal((await group.start()).status, 201);
    await group.registerSeats();
    const relay = groups.get(group.groupId);
    const sockets = await Promise.all([0, 1, 2].map(seat => group.ws(seat)));
    const record = await relay.ctx.storage.get("group");
    record.version = version;
    await relay.ctx.storage.put("group", record);
    assert.equal((await group.register(0)).status, 404);
    assert.equal((await group.upgrade(0, 2, undefined, undefined, `f2f-group-v${version}`)).status, 400);
    assert.equal((await group.ws(0, 2)).closeCode, 4404);
    assert.equal((await group.close(0)).status, 404);
    await relay.webSocketMessage(sockets[0].peer, JSON.stringify({ type: "private", data: "AQ" }));
    assert.ok(sockets.every(socket => socket.closeCode === 4410));
    assert.ok(sockets.every(socket => socket.messages.every(message => message.type !== "private")));
  }
});

test("each new group seat is independently authorized, signed, and pinned for either suite", async t => {
  for (const version of [groupProtocolVersion, postQuantumGroupProtocolVersion]) {
    await t.test(`v${version}`, async t => {
      const { handle, groups } = setup({ GROUP_MLS_ENABLED: "true" });
      const room = await create(handle);
      const guestInstance = token();
      await room.ws(room.hostToken, token());
      await room.ws(room.guestToken, guestInstance);
      const group = await createGroup(handle, room, room.guestToken, guestInstance, version);
      t.after(() => group.members.forEach(member => member.destroy()));
      assert.equal((await group.start()).status, 201);
      await group.joinBootstrap();
      const relay = groups.get(group.groupId);
      assert.equal((await group.ws(0)).closeCode, 4403);
      assert.equal((await group.register(0)).status, 200);
      assert.equal((await group.register(1, undefined, group.authority[0])).status, 403);
      assert.equal((await group.register(2, undefined, group.authority[0])).status, 403);
      assert.equal((await group.register(2)).status, 409);
      assert.equal((await group.ws(1)).closeCode, 4403);
      assert.equal((await relay.ctx.storage.get("group")).active, false);
      assert.equal((await group.register(1, await group.registration(1, group.members[0]))).status, 403);
      assert.equal((await group.register(1)).status, 200);

      const candidate = await group.registration(2);
      assert.equal((await group.register(2, candidate, [group.bootstrap.guestToken, token()])).status, 403);
      assert.equal((await group.register(2, candidate, [group.bootstrap.hostToken, group.bootstrap.instances.get(group.bootstrap.hostToken)])).status, 403);
      const differentRoster = [...candidate.seatVerifiers];
      differentRoster[2] = token();
      assert.equal((await group.register(2, await group.registration(2, group.members[2], { seatVerifiers: differentRoster }))).status, 409);
      assert.equal((await group.register(2, candidate)).status, 200);
      assert.equal((await group.register(2, candidate)).status, 200);
      assert.equal((await group.register(2, await group.registration(2, group.members[2], { instanceVerifier: token() }))).status, 409);
      assert.equal((await group.ws(2, 1, token())).closeCode, 4411);
      assert.equal((await group.ws(2)).messages[0].seat, 2);
    });
  }
});

test("group uses three pinned seats, bounded opaque fan-out and explicit activation", async t => {
  t.mock.method(Date, "now", () => 1_000_000);
  const { handle, groups } = setup({ GROUP_MLS_ENABLED: "true" });
  const room = await create(handle);
  const hostInstance = token();
  await room.ws(room.hostToken, hostInstance);
  await room.ws(room.guestToken, token());
  const group = await createGroup(handle, room, room.hostToken, hostInstance);
  const { admissionDeadline } = await (await group.start()).json();
  await group.registerSeats();
  assert.equal(admissionDeadline, 1_120_000);
  const object = groups.get(group.groupId);
  const send = (socket, message) => object.webSocketMessage(socket.peer, JSON.stringify(message));
  const a = await group.ws(0);
  const b = await group.ws(1);
  assert.equal((await group.ws(2, 1, token(), token())).closeCode, 4403);
  const frame = { type: "private", data: "AQ" };
  await send(a, frame);
  assert.equal(b.messages.at(-1).type, "ready");
  const c = await group.ws(2);
  assert.deepEqual(c.messages[0], {
    type: "ready", seat: 2, present: [0, 1, 2], active: false,
    expiresAt: room.expiresAt, admissionDeadline, serverNow: 1_000_000,
  });
  assert.deepEqual(a.messages.at(-1), { type: "presence", present: [0, 1, 2] });
  await send(a, frame);
  assert.deepEqual(b.messages.at(-1), { ...frame, from: 0 });
  assert.deepEqual(c.messages.at(-1), { ...frame, from: 0 });
  assert.equal(a.messages.at(-1).type, "presence");
  assert.equal((await group.ws(2, 2, token())).closeCode, 4411);
  assert.equal((await group.ws(2)).closeCode, 4409);
  assert.equal((await group.ws(2, 25)).closeCode, 4409);
  const resumed = await group.ws(2, 2);
  assert.equal(c.closeCode, 4407);
  await send(c, frame);
  assert.equal(a.messages.at(-1).type, "presence");
  const { members, binding } = group;
  const roster = members.map(({ role, keyPackage, keyPackageRef, signingKey }) =>
    ({ role, keyPackage, keyPackageRef, signingKey }));
  const { group: mlsA, welcome } = await createMlsGroup(group.groupId, members[0], roster);
  const [mlsB, mlsC] = await Promise.all([1, 2].map(seat => joinGroup(group.groupId, members[seat], roster, welcome)));
  t.after(() => {
    members.forEach(member => member.destroy());
    for (const mls of [mlsA, mlsB, mlsC]) mls.destroy();
  });
  const activate = ({ epoch, signingKeys }) => ({ type: "activate", binding, epoch, signingKeys });
  await send(a, activate(mlsA));
  await send(b, activate(mlsB));
  assert.equal(resumed.messages.at(-1).type, "ready");
  const thirdVote = activate(mlsC);
  await send(resumed, { ...thirdVote, binding: token() });
  assert.equal((await object.ctx.storage.get("group")).active, false);
  await send(resumed, { ...thirdVote, signingKeys: [...thirdVote.signingKeys].reverse() });
  assert.equal((await object.ctx.storage.get("group")).active, false);
  await send(resumed, { ...thirdVote, epoch: "2" });
  assert.equal((await object.ctx.storage.get("group")).active, false);
  assert.equal(object.ctx.storage.alarm, admissionDeadline);
  await send(resumed, thirdVote);
  assert.deepEqual(a.messages.at(-1), { type: "active" });

  const extended = room.expiresAt + ROOM_TTL_MS - ROOM_EXTENSION_WINDOW_MS;
  const signature = await mlsA.signRenewal(binding, room.expiresAt, extended);
  const renewal = { type: "extend", expiresAt: room.expiresAt, data: signature };
  Date.now.mock.mockImplementation(() => room.expiresAt - ROOM_EXTENSION_WINDOW_MS - 1);
  await send(a, renewal);
  assert.equal(object.ctx.storage.alarm, room.expiresAt);
  Date.now.mock.mockImplementation(() => room.expiresAt - ROOM_EXTENSION_WINDOW_MS + 1);
  for (const invalid of [
    base64url(crypto.getRandomValues(new Uint8Array(64))),
    await mlsB.signRenewal(binding, room.expiresAt, extended),
    await mlsA.signRenewal(token(), room.expiresAt, extended),
    await mlsA.signRenewal(binding, room.expiresAt, extended + 1),
  ]) {
    await send(a, { ...renewal, data: invalid });
    const unchanged = await object.ctx.storage.get("group");
    assert.equal(unchanged.expiresAt, room.expiresAt);
    assert.equal(unchanged.renewal, undefined);
    assert.equal(object.ctx.storage.alarm, room.expiresAt);
    assert.equal(a.messages.at(-1).type, "active");
    assert.equal(b.messages.at(-1).type, "active");
  }
  await send(a, renewal);
  const cached = { type: "renewal", data: signature, from: 0, previous: room.expiresAt, next: extended };
  const acknowledgment = { type: "room-extended", expiresAt: extended, data: signature };
  assert.deepEqual(b.messages.at(-1), cached);
  assert.deepEqual(resumed.messages.at(-1), cached);
  assert.deepEqual(a.messages.at(-1), acknowledgment);
  assert.equal(object.ctx.storage.alarm, extended);
  const priorReceiverFrames = b.messages.length;
  await send(a, renewal);
  assert.equal(object.ctx.storage.alarm, extended);
  assert.deepEqual(a.messages.slice(-2), [acknowledgment, acknowledgment]);
  assert.equal(b.messages.length, priorReceiverFrames);
  const resumedSender = await group.ws(0, 2);
  assert.deepEqual(resumedSender.messages.map(message => message.type), ["ready", "room-extended"]);
  assert.deepEqual(resumedSender.messages[1], acknowledgment);
  const resumedReceiver = await group.ws(2, 3);
  assert.deepEqual(resumedReceiver.messages.map(message => message.type), ["ready", "renewal"]);
  assert.deepEqual(resumedReceiver.messages[1], cached);
  Date.now.mock.mockImplementation(() => extended - ROOM_EXTENSION_WINDOW_MS + 1);
  const later = extended + ROOM_TTL_MS - ROOM_EXTENSION_WINDOW_MS;
  const winner = await mlsB.signRenewal(binding, extended, later);
  const competitor = await mlsA.signRenewal(binding, extended, later);
  await Promise.all([
    send(b, { type: "extend", expiresAt: extended, data: winner }),
    send(resumedSender, { type: "extend", expiresAt: extended, data: competitor }),
  ]);
  const newest = { type: "renewal", data: winner, from: 1, previous: extended, next: later };
  assert.equal(object.ctx.storage.alarm, later);
  const latestReceiver = await group.ws(2, 4);
  assert.deepEqual(latestReceiver.messages.slice(1), [newest]);
  const ceiling = sessionExpiryLimit(admissionDeadline);
  let expiry = later;
  for (;;) {
    Date.now.mock.mockImplementation(() => expiry - ROOM_EXTENSION_WINDOW_MS);
    const next = expiry + ROOM_TTL_MS - ROOM_EXTENSION_WINDOW_MS;
    const data = await mlsA.signRenewal(binding, expiry, next);
    await send(resumedSender, { type: "extend", expiresAt: expiry, data });
    if (next > ceiling) {
      assert.equal(object.ctx.storage.alarm, expiry);
      break;
    }
    assert.equal(object.ctx.storage.alarm, next);
    expiry = next;
  }
  assert.deepEqual(await (await group.close(2)).json(), { closed: true });
  assert.equal(resumedSender.closeCode, 4410);
  assert.equal(b.closeCode, 4410);
  assert.equal(latestReceiver.closeCode, 4410);
  assert.equal((await group.ws(2, 5)).closeCode, 4410);
  Date.now.mock.mockImplementation(() => room.expiresAt - ROOM_EXTENSION_WINDOW_MS + 1);
  assert.equal((await group.start()).status, 409);
});

test("group activation finishes before the admission deadline even when relay storage work is delayed", async t => {
  for (const stage of ["rate accounting", "activation transaction"]) {
    await t.test(stage, async t => {
      let now = 1_000_000;
      t.mock.method(Date, "now", () => now);
      const { handle, groups } = setup({ GROUP_MLS_ENABLED: "true" });
      const room = await create(handle);
      const hostInstance = token();
      await room.ws(room.hostToken, hostInstance);
      await room.ws(room.guestToken, token());
      const group = await createGroup(handle, room, room.hostToken, hostInstance);
      t.after(() => group.members.forEach(member => member.destroy()));
      const { admissionDeadline } = await (await group.start()).json();
      await group.registerSeats();
      const relay = groups.get(group.groupId);
      const sockets = await Promise.all([0, 1, 2].map(seat => group.ws(seat)));
      const frame = JSON.stringify({ type: "activate", epoch: "1", binding: group.binding,
        signingKeys: group.members.map(member => member.signingKey) });
      for (const socket of sockets.slice(0, 2)) await relay.webSocketMessage(socket.peer, frame);

      if (stage === "rate accounting") {
        const consume = relay.consumeTraffic.bind(relay);
        t.mock.method(relay, "consumeTraffic", async (...args) => {
          const result = await consume(...args);
          now = admissionDeadline;
          return result;
        });
      } else {
        const storage = relay.ctx.storage;
        const transaction = storage.transaction.bind(storage);
        t.mock.method(storage, "transaction", operation => transaction(txn => {
          now = admissionDeadline;
          return operation(txn);
        }));
      }
      await relay.webSocketMessage(sockets[2].peer, frame);
      const stored = await relay.ctx.storage.get("group");
      assert.equal(stored.active, false);
      assert.equal(stored.renewalContext, undefined);
      assert.equal(relay.ctx.storage.alarm, admissionDeadline);
      assert.ok(sockets.every(socket => socket.messages.every(message => message.type !== "active")));
    });
  }
});

test("classical and post-quantum groups bind socket protocols and authenticate PQ renewal", async t => {
  t.mock.method(Date, "now", () => 1_000_000);
  const { handle, groups } = setup({ GROUP_MLS_ENABLED: "true" });
  const room = await create(handle);
  const hostInstance = token();
  await room.ws(room.hostToken, hostInstance);
  await room.ws(room.guestToken, token());
  const classical = await createGroup(handle, room, room.hostToken, hostInstance);
  const quantum = await createGroup(handle, room, room.hostToken, hostInstance, postQuantumGroupProtocolVersion);
  assert.equal((await classical.start()).status, 201);
  assert.equal((await quantum.start()).status, 201);
  assert.equal((await quantum.start(undefined, undefined, groupProtocolVersion)).status, 409);
  await classical.registerSeats();
  await quantum.registerSeats();
  const classicalRelay = groups.get(classical.groupId);
  const quantumRelay = groups.get(quantum.groupId);
  assert.equal((await classicalRelay.ctx.storage.get("group")).version, groupProtocolVersion);
  assert.equal((await quantumRelay.ctx.storage.get("group")).version, postQuantumGroupProtocolVersion);

  assert.equal((await classical.ws(0, 1, undefined, undefined, groupProtocolFor(postQuantumGroupProtocolVersion))).closeCode, 4404);
  assert.equal((await quantum.ws(0, 1, undefined, undefined, groupProtocolFor(groupProtocolVersion))).closeCode, 4404);
  const quantumUpgrade = await quantum.upgrade(0);
  assert.equal(quantumUpgrade.headers.get("Sec-WebSocket-Protocol"), groupProtocolFor(postQuantumGroupProtocolVersion));
  const a = quantumUpgrade.socket;
  const b = await quantum.ws(1);
  const c = await quantum.ws(2);
  const classicalSockets = await Promise.all([0, 1, 2].map(seat => classical.ws(seat)));
  assert.equal(classicalSockets[2].messages[0].type, "ready");

  const options = { postQuantum: true };
  const { members, binding } = quantum;
  t.after(() => members.forEach(member => member.destroy()));
  const roster = members.map(({ role, keyPackage, keyPackageRef, signingKey }) =>
    ({ role, keyPackage, keyPackageRef, signingKey }));
  const { group: mls } = await createMlsGroup(quantum.groupId, members[0], roster, options);
  t.after(() => mls.destroy());
  const vote = { type: "activate", binding, epoch: mls.epoch, signingKeys: mls.signingKeys };
  const send = (socket, message) => quantumRelay.webSocketMessage(socket.peer, JSON.stringify(message));

  await classicalRelay.webSocketMessage(classicalSockets[0].peer, JSON.stringify(vote));
  assert.equal(classicalSockets[0].closeCode, 4400);
  await send(c, { ...vote, signingKeys: Array.from({ length: 3 }, token) });
  assert.equal(c.closeCode, 4400);
  const resumed = await quantum.ws(2, 2);
  await send(a, vote);
  await send(b, vote);
  assert.equal((await quantumRelay.ctx.storage.get("group")).active, false);
  await send(resumed, vote);
  assert.deepEqual(a.messages.at(-1), { type: "active" });

  const expiresAt = room.expiresAt;
  const next = expiresAt + ROOM_TTL_MS - ROOM_EXTENSION_WINDOW_MS;
  const data = await mls.signRenewal(binding, expiresAt, next);
  const renewal = { type: "extend", expiresAt, data };
  Date.now.mock.mockImplementation(() => expiresAt - ROOM_EXTENSION_WINDOW_MS - 1);
  await send(a, renewal);
  assert.equal(quantumRelay.ctx.storage.alarm, expiresAt);
  Date.now.mock.mockImplementation(() => expiresAt - ROOM_EXTENSION_WINDOW_MS + 1);
  await send(b, renewal);
  await send(a, { ...renewal, data: await mls.signRenewal(binding, expiresAt, next + 1) });
  assert.equal(quantumRelay.ctx.storage.alarm, expiresAt);
  assert.equal((await quantumRelay.ctx.storage.get("group")).renewal, undefined);
  await send(resumed, { ...renewal, data: base64url(new Uint8Array(64)) });
  assert.equal(resumed.closeCode, 4400);
  await quantum.ws(2, 3);
  await send(a, renewal);
  const acknowledgment = { type: "room-extended", expiresAt: next, data };
  assert.deepEqual(a.messages.at(-1), acknowledgment);
  assert.deepEqual(b.messages.at(-1), { type: "renewal", from: 0, previous: expiresAt, next, data });
  assert.equal(quantumRelay.ctx.storage.alarm, next);
  assert.equal((await classicalRelay.ctx.storage.get("group")).expiresAt, expiresAt);
  assert.deepEqual((await quantum.ws(0, 2)).messages[1], acknowledgment);
  assert.equal((await quantum.close(1)).status, 200);
  assert.equal((await quantum.ws(1, 2)).closeCode, 4410);
  assert.equal((await quantum.ws(1, 2, undefined, undefined, groupProtocolFor(groupProtocolVersion))).closeCode, 4404);
});

test("group closure needs a pinned seat and retries after disconnection receive the same result", async () => {
  const { handle, groups } = setup({ GROUP_MLS_ENABLED: "true" });
  const room = await create(handle);
  const hostInstance = token();
  await room.ws(room.hostToken, hostInstance);
  await room.ws(room.guestToken, token());
  const group = await createGroup(handle, room, room.hostToken, hostInstance);
  assert.equal((await group.start()).status, 201);
  assert.equal((await group.close(0)).status, 404);
  await group.joinBootstrap();
  for (const seat of [0, 1]) assert.equal((await group.register(seat)).status, 200);
  const a = await group.ws(0);
  const b = await group.ws(1);
  assert.equal((await group.close(0, token())).status, 404);
  assert.equal((await group.close(0, group.instances[0], token())).status, 404);
  const object = groups.get(group.groupId);
  await object.webSocketMessage(a.peer, '{"type":"close"}');
  assert.equal(a.closeCode, 4400);
  assert.equal((await group.close(2)).status, 404);
  assert.equal((await group.close(0)).status, 200);
  assert.equal(b.closeCode, 4410);
  assert.deepEqual(await (await group.close(0)).json(), { closed: true });
  assert.equal((await group.close(1)).status, 200);
  assert.equal((await group.close(0, token())).status, 404);
  assert.equal((await group.ws(1, 2)).closeCode, 4410);
  assert.equal((await group.ws(2)).closeCode, 4404);
});

test("group rejects extra frame fields, caps traffic, and discards stalled admission", async t => {
  t.mock.method(Date, "now", () => 1_000_000);
  const { handle, groups } = setup({ GROUP_MLS_ENABLED: "true" });
  const room = await create(handle);
  const hostInstance = token();
  await room.ws(room.hostToken, hostInstance);
  await room.ws(room.guestToken, token());
  const group = await createGroup(handle, room, room.hostToken, hostInstance);
  const { admissionDeadline } = await (await group.start()).json();
  await group.registerSeats();
  const object = groups.get(group.groupId);
  const a = await group.ws(0);
  const b = await group.ws(1);
  const c = await group.ws(2);
  await object.webSocketMessage(a.peer, JSON.stringify({ type: "private", data: "AQ", from: 2 }));
  assert.equal(a.closeCode, 4400);
  assert.deepEqual(b.messages.at(-1), { type: "presence", present: [1, 2] });
  for (let index = 0; index < 241; index++) {
    await object.webSocketMessage(b.peer, '{"type":"private","data":"AQ"}');
  }
  assert.equal(b.closeCode, 4429);
  Date.now.mock.mockImplementation(() => admissionDeadline);
  assert.equal((await group.close(2)).status, 410);
  assert.equal((await group.close(2, token())).status, 404);
  await object.alarm();
  assert.equal(c.closeCode, 4408);
  assert.equal((await group.ws(2, 2)).closeCode, 4408);
  assert.equal((await group.close(2)).status, 410);
  assert.equal((await group.close(2, token())).status, 404);
  assert.equal((await object.ctx.storage.get("group")).expired, true);
  Date.now.mock.mockImplementation(() => room.expiresAt);
  await object.alarm();
  assert.equal(await object.ctx.storage.get("group"), undefined);
});

test("group seat frame and byte limits survive socket replacement, disconnect and relay hibernation", async t => {
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  const { handle, groups, env } = setup({ GROUP_MLS_ENABLED: "true" });
  const room = await create(handle);
  const hostInstance = token();
  await room.ws(room.hostToken, hostInstance);
  await room.ws(room.guestToken, token());
  const group = await createGroup(handle, room, room.hostToken, hostInstance);
  assert.equal((await group.start()).status, 201);
  await group.registerSeats();
  let relay = groups.get(group.groupId);
  const writes = t.mock.method(relay.ctx.storage, "put");
  const rehydrate = () => {
    const resumed = new GroupRoom(relay.ctx, env);
    resumed.socketResponse = relay.socketResponse;
    groups.set(group.groupId, resumed);
    relay = resumed;
  };
  const disconnect = socket => {
    socket.peer.close(1000);
    relay.webSocketClose(socket.peer);
  };
  const frame = '{"type":"private","data":"AQ"}';
  let sender = await group.ws(0);
  let byteSender = await group.ws(1);
  const receiver = await group.ws(2);
  const before = writes.mock.callCount();
  for (let index = 0; index < 231; index++) await relay.webSocketMessage(sender.peer, frame);
  assert.equal(writes.mock.callCount() - before, 29);

  rehydrate();
  const replaced = sender;
  sender = await group.ws(0, 2);
  assert.equal(replaced.closeCode, 4407);
  const afterReplace = writes.mock.callCount();
  await relay.webSocketMessage(sender.peer, frame);
  assert.equal(writes.mock.callCount(), afterReplace);
  disconnect(sender);
  rehydrate();
  sender = await group.ws(0, 3);
  for (let index = 0; index < 9; index++) await relay.webSocketMessage(sender.peer, frame);
  assert.equal(sender.closeCode, 4429);
  assert.equal(receiver.messages.filter(message => message.type === "private" && message.from === 0).length, 240);

  sender = await group.ws(0, 4);
  const large = frame.padEnd(64 * 1024, " ");
  for (let index = 0; index < 7; index++) await relay.webSocketMessage(byteSender.peer, large);
  disconnect(byteSender);
  rehydrate();
  byteSender = await group.ws(1, 2);
  await relay.webSocketMessage(byteSender.peer, large);
  await relay.webSocketMessage(byteSender.peer, frame);
  assert.equal(byteSender.closeCode, 4429);
  assert.equal(receiver.messages.filter(message => message.type === "private" && message.from === 1).length, 8);

  now += 10_000;
  byteSender = await group.ws(1, 3);
  await relay.webSocketMessage(sender.peer, frame);
  await relay.webSocketMessage(byteSender.peer, frame);
  assert.deepEqual(receiver.messages.slice(-2), [0, 1].map(from => ({ type: "private", from, data: "AQ" })));
});
