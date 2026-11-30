import { DurableObject } from "cloudflare:workers";
import {
  PROTOCOL, JOIN_TTL_MS, ROOM_TTL_MS, ROOM_EXTENSION_WINDOW_MS, MAX_SIGNAL_SIZE,
  SIGNALS_PER_WINDOW, SIGNAL_WINDOW_MS,
  base64url, decode, json, limitedJson, requestCredentials, roomExpiry, roomIsActive, sameVerifier, seatFor, signalMessage,
  socketCredentials, tokenVerifierBase64, validToken, verifyCredentials,
} from "./protocol.mjs";
import { turnProvider } from "./turn.mjs";
import { wordLobbyRequest } from "./word-lobby.mjs";

import { groupProtocolVersion, postQuantumGroupProtocolVersion, random } from "../src/group-wire.js";
import { sessionExpiryLimit } from "../src/session-limits.js";
import { groupRequest } from "./group-room.mjs";

export { GroupRoom } from "./group-room.mjs";
export { WordLobby } from "./word-lobby.mjs";

const absent = () => json({ error: "Room is unavailable." }, 404);
const denied = { status: 403, body: { error: "Invalid seat." } };
const missing = { status: 404, body: { error: "Room is unavailable." } };
const extensionUnavailable = { status: 409, body: { error: "Room extension is unavailable." } };
const busy = () => json({ error: "Try again shortly." }, 429);
const bytes = new TextEncoder();
const opposite = seat => seat === "host" ? "guest" : "host";
const turnKeys = ["turn:cloudflare:host", "turn:cloudflare:guest", "turn:metered:host", "turn:metered:guest"];
const canExtend = room => Boolean(room.hostRoomExtension && room.guestRoomExtension);
const canIssueTurn = (room, expiresAt) => roomIsActive(room) && roomExpiry(room) === expiresAt
  && room.hostInstance && room.guestInstance;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const wordLobby = url.pathname === "/api/word-lobbies" || url.pathname.startsWith("/api/word-lobbies/");
    const origin = request.headers.get("Origin");
    // Same-origin browser GET requests can omit Origin. Polls authenticate with an explicit bearer token.
    const fetchSite = request.headers.get("Sec-Fetch-Site");
    const capabilities = url.pathname === "/api/capabilities" && request.method === "GET";
    const capabilitiesGet = capabilities && origin === null && (fetchSite === null || fetchSite === "same-origin");
    const wordPoll = origin === null && wordLobby && request.method === "GET"
      && !request.headers.has("Upgrade") && (fetchSite === null || fetchSite === "same-origin")
      && validToken(requestCredentials(request).token);
    if (origin !== url.origin && !wordPoll && !capabilitiesGet) return json({ error: "Origin must match." }, 403);
    const groupMls = env.GROUP_MLS_ENABLED === "true" && Boolean(env.GROUPS);
    if (capabilities) return json(groupMls
      ? { groupMls: groupProtocolVersion, groupPq: postQuantumGroupProtocolVersion }
      : { groupMls: false });
    const address = request.headers.get("CF-Connecting-IP") ?? "local";

    if (wordLobby) {
      return wordLobbyRequest(request, env, address);
    }

    if (url.pathname === "/api/groups" || url.pathname.startsWith("/api/groups/")) {
      return groupMls ? groupRequest(request, env, address) : absent();
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      if (!(await env.ROOM_CREATES.limit({ key: address })).success) return busy();
      const body = await limitedJson(request, 1024);
      if (!decode(body?.roomId, 16) || !decode(body?.guestVerifier, 32)) {
        return json({ error: "Invalid room details." }, 400);
      }
      if (!(await env.ROOM_CREATES_SCOPED.limit({ key: `room:${body.roomId}:${address}` })).success) return busy();
      const room = env.ROOMS.getByName(body.roomId);
      const created = await room.create(body.guestVerifier);
      return created ? json({ roomId: body.roomId, ...created }, 201)
        : json({ error: "Room already exists." }, 409);
    }

    const match = /^\/api\/rooms\/([\w-]+)(?:\/(ws|turn|extend|status))?$/.exec(url.pathname);
    if (!match || !decode(match[1], 16)) return absent();
    if (!(await env.ROOM_REQUESTS.limit({ key: address })).success) return busy();
    if (!(await env.ROOM_REQUESTS_SCOPED.limit({ key: `room:${match[1]}:${address}` })).success) return busy();
    const room = env.ROOMS.getByName(match[1]);
    if (match[2] === "ws" && request.method === "GET"
        && request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      if (!socketCredentials(request)) return json({ error: "Invalid WebSocket protocols." }, 400);
      return room.fetch(request);
    }
    if (match[2] === "turn" && request.method === "POST") {
      const result = await room.turn(requestCredentials(request), address);
      return json(result.body, result.status);
    }
    if (match[2] === "status" && request.method === "POST") {
      const result = await room.status(requestCredentials(request));
      return json(result.body, result.status);
    }
    if (match[2] === "extend" && request.method === "POST") {
      const body = await limitedJson(request, 1024);
      if (!Number.isSafeInteger(body?.expiresAt) || body.expiresAt <= 0) {
        return json({ error: "Invalid room deadline." }, 400);
      }
      const result = await room.extend(requestCredentials(request), body.expiresAt);
      return json(result.body, result.status);
    }
    if (!match[2] && request.method === "DELETE") {
      const result = await room.end(requestCredentials(request));
      return json(result.body, result.status);
    }
    return absent();
  },
};

export class Room extends DurableObject {
  pendingTurn = new Map();
  disconnected = new WeakSet();
  ended = false;

  async create(guestVerifier) {
    const storage = this.ctx.storage;
    const hostToken = random(32);
    const hostVerifier = await tokenVerifierBase64(hostToken);
    const now = Date.now();
    const joinDeadline = now + JOIN_TTL_MS;
    const expiresAt = now + ROOM_TTL_MS;
    const created = await storage.transaction(async txn => {
      if (await txn.get("room")) return null;
      await txn.setAlarm(joinDeadline);
      await txn.put("room", { hostVerifier, guestVerifier, joinDeadline, expiresAt });
      return { hostToken, joinDeadline, expiresAt };
    });
    if (!created) return null;
    this.ended = false;
    return { ...created, serverNow: Date.now() };
  }

  async fetch(request) {
    const credentials = socketCredentials(request);
    if (!credentials) return this.rejectSocket(4403, "Invalid seat");
    const params = new URL(request.url).searchParams;
    const supportsExtension = params.get("roomExtension") === "1";
    const rawAttempt = params.get("connectionAttempt");
    const attempt = rawAttempt === null ? null : Number(rawAttempt);
    if (attempt !== null && (!/^[1-9]\d*$/.test(rawAttempt) || !Number.isSafeInteger(attempt))) {
      return this.rejectSocket(4400, "Invalid connection attempt");
    }
    const { seatVerifier, instanceVerifier } = await verifyCredentials(credentials);
    return this.ctx.blockConcurrencyWhile(() => this.admitSocket(seatVerifier, instanceVerifier, supportsExtension, attempt));
  }

  async admitSocket(seatVerifier, instanceVerifier, supportsExtension, attempt) {
    const admission = await this.ctx.storage.transaction(async txn => {
      const room = await txn.get("room");
      if (!roomIsActive(room)) return { error: 4404, reason: "Room unavailable" };
      const seat = seatFor(seatVerifier, room);
      if (!seat || !instanceVerifier) return { error: 4403, reason: "Invalid seat" };
      const instanceKey = `${seat}Instance`;
      const extensionKey = `${seat}RoomExtension`;
      const attemptKey = `${seat}ConnectionAttempt`;
      if (room[instanceKey] && !sameVerifier(instanceVerifier, room[instanceKey])) {
        return { error: 4411, reason: "Seat already claimed" };
      }
      const previous = this.connected(seat);
      const previousState = previous?.deserializeAttachment();
      if ((attempt !== null && attempt <= (room[attemptKey] ?? 0))
        || (previous && (attempt === null || !previousState?.connectionAttempt))) {
        return { error: 4409, reason: "Seat already connected" };
      }
      const expiresAt = roomExpiry(room);
      if (seat === "guest" && (!room[instanceKey] || expiresAt !== room.expiresAt)) await txn.setAlarm(expiresAt);
      room[instanceKey] = base64url(instanceVerifier);
      room[extensionKey] = supportsExtension;
      if (attempt !== null) room[attemptKey] = attempt;
      await txn.put("room", room);
      return { seat, expiresAt, joinDeadline: room.joinDeadline,
        roomExtension: canExtend(room), previous, previousState };
    });
    if (admission.error) return this.rejectSocket(admission.error, admission.reason);
    if (this.ended) return this.rejectSocket(4404, "Room unavailable");
    const { seat, expiresAt, joinDeadline, roomExtension, previous, previousState } = admission;
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [seat]);
    const { windowStart = 0, count = 0, total = 0 } = previousState ?? {};
    server.serializeAttachment({ seat, expiresAt, joinDeadline, roomExtension: supportsExtension,
      connectionAttempt: attempt, windowStart, count, total });
    if (previous) this.closeSeat(previous, 4407, "Signaling connection replaced");
    const peer = this.connected(opposite(seat));
    const ready = { type: "ready", seat, peerPresent: Boolean(peer), expiresAt, joinDeadline };
    if (supportsExtension) Object.assign(ready, { roomExtension, serverNow: Date.now() });
    server.send(JSON.stringify(ready));
    if (peer && (!previous || previousState.roomExtension !== supportsExtension)) {
      this.notify(peer, JSON.stringify(peer.deserializeAttachment()?.roomExtension
        ? { type: "peer-joined", roomExtension } : { type: "peer-joined" }));
    }
    return this.socketResponse(client);
  }

  connected(seat) {
    return this.ctx.getWebSockets(seat).find(socket => socket.readyState === WebSocket.OPEN && !this.disconnected.has(socket));
  }

  socketResponse(client) {
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": PROTOCOL } });
  }

  rejectSocket(code, reason) {
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    server.close(code, reason);
    return this.socketResponse(client);
  }

  notify(socket, message) {
    try {
      socket.send(message);
    } catch {
      this.closeSeat(socket, 1011, "Could not send");
    }
  }

  async webSocketMessage(socket, value) {
    let state = socket.deserializeAttachment();
    const now = Date.now();
    if (!state || state.left || this.ended || this.disconnected.has(socket) || socket.readyState !== WebSocket.OPEN) return;
    if (!Number.isSafeInteger(state.joinDeadline) || now >= roomExpiry(state)) {
      const room = await this.ctx.storage.get("room");
      state = socket.deserializeAttachment();
      if (!state || state.left || this.ended || this.disconnected.has(socket) || socket.readyState !== WebSocket.OPEN) return;
      if (!roomIsActive(room)) return this.closeSeat(socket, state.roomExtension ? 4408 : 4404, "Room expired");
      state.expiresAt = roomExpiry(room);
      state.joinDeadline = room.joinDeadline;
    }
    if (typeof value !== "string" || value.length > MAX_SIGNAL_SIZE || bytes.encode(value).byteLength > MAX_SIGNAL_SIZE) {
      return this.closeSeat(socket, 1009, "Signal too large");
    }
    if (now - state.windowStart >= SIGNAL_WINDOW_MS) {
      state.windowStart = now;
      state.count = 0;
    }
    if (++state.count > SIGNALS_PER_WINDOW || ++state.total > 600) {
      return this.closeSeat(socket, 4429, "Signal limit exceeded");
    }
    socket.serializeAttachment(state);
    const signal = signalMessage(value);
    if (!signal) return this.closeSeat(socket, 4400, "Invalid signal");
    const peer = this.connected(opposite(state.seat));
    if (peer) this.notify(peer, signal);
  }

  leave(socket) {
    if (this.disconnected.has(socket)) return;
    this.disconnected.add(socket);
    const state = socket.deserializeAttachment();
    if (state?.left) return;
    const seat = state?.seat ?? this.ctx.getTags(socket)[0];
    if (!seat) return;
    if (state && socket.readyState === WebSocket.OPEN) socket.serializeAttachment({ ...state, left: true });
    if (this.ended || this.connected(seat)) return;
    const peer = this.connected(opposite(seat));
    if (peer) this.notify(peer, '{"type":"peer-left"}');
  }

  closeSeat(socket, code, reason) {
    this.leave(socket);
    if (socket.readyState === WebSocket.OPEN) socket.close(code, reason);
  }

  webSocketClose(socket) {
    this.leave(socket);
  }

  webSocketError(socket) {
    this.closeSeat(socket, 1011, "Socket error");
  }

  closeRoom(expired = false) {
    this.ended = true;
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState === WebSocket.OPEN) {
        const expiry = expired && socket.deserializeAttachment()?.roomExtension;
        socket.close(expiry ? 4408 : 4404, expiry ? "Room expired" : "Room unavailable");
      }
    }
  }

  async alarm() {
    const room = await this.ctx.storage.get("room");
    if (room && Date.now() >= roomExpiry(room)) {
      this.closeRoom(!room.ended);
      await this.ctx.storage.deleteAll();
      return;
    }
    if (room && !room.ended && !room.guestInstance && Date.now() >= room.joinDeadline) {
      await this.invalidate();
    }
  }

  async invalidate(credentials) {
    const result = await this.ctx.storage.transaction(async txn => {
      const room = await txn.get("room");
      if (!room || room.ended || roomExpiry(room) <= Date.now()) return missing;
      if (credentials) {
        if (!roomIsActive(room)) return missing;
        const seat = seatFor(credentials.seatVerifier, room);
        const instance = room[`${seat}Instance`];
        const unclaimedHost = seat === "host" && !instance && credentials.instanceVerifier;
        if (!unclaimedHost && (!seat || !sameVerifier(credentials.instanceVerifier, instance))) return denied;
      } else if (room.guestInstance || Date.now() < room.joinDeadline) {
        return missing;
      }
      const expiresAt = roomExpiry(room);
      await txn.put("room", { ended: true, expiresAt });
      await txn.delete(turnKeys);
      await txn.setAlarm(expiresAt);
      return { status: 200, body: { ended: true } };
    });
    if (result.status === 200) this.closeRoom();
    return result;
  }

  async end(credentials) {
    return this.invalidate(await verifyCredentials(credentials));
  }

  async status(credentials) {
    const { seatVerifier, instanceVerifier } = await verifyCredentials(credentials);
    const room = await this.ctx.storage.get("room");
    const now = Date.now();
    if (!roomIsActive(room, now)) return missing;
    const seat = seatFor(seatVerifier, room);
    if (!seat || !sameVerifier(instanceVerifier, room[`${seat}Instance`])) return denied;
    return { status: 200, body: { expiresAt: roomExpiry(room), serverNow: now } };
  }

  async groupDeadline(credentials) {
    const { seatVerifier, instanceVerifier } = await verifyCredentials(credentials);
    const room = await this.ctx.storage.get("room");
    if (!roomIsActive(room) || !room.hostInstance || !room.guestInstance) return missing;
    const seat = seatFor(seatVerifier, room);
    if (!seat || !sameVerifier(instanceVerifier, room[`${seat}Instance`])) return denied;
    return { status: 200, body: { expiresAt: roomExpiry(room), seat } };
  }

  async extend(credentials, previousExpiry) {
    const { seatVerifier, instanceVerifier } = await verifyCredentials(credentials);
    const result = await this.ctx.storage.transaction(async txn => {
      const room = await txn.get("room");
      const now = Date.now();
      if (!roomIsActive(room, now)) return missing;
      const seat = seatFor(seatVerifier, room);
      if (!seat || !sameVerifier(instanceVerifier, room[`${seat}Instance`])) return denied;
      if (!canExtend(room)) return extensionUnavailable;
      let expiresAt = roomExpiry(room);
      const next = Math.min(now + ROOM_TTL_MS, sessionExpiryLimit(room.joinDeadline));
      const extended = previousExpiry === expiresAt && expiresAt - now <= ROOM_EXTENSION_WINDOW_MS && next > expiresAt;
      if (extended) {
        expiresAt = next;
        await txn.put("room", { ...room, expiresAt });
        await txn.delete(turnKeys);
        await txn.setAlarm(expiresAt);
      }
      return { status: 200, body: { expiresAt, serverNow: now }, extended };
    });
    if (result.extended && !this.ended) {
      const message = JSON.stringify({ type: "room-extended", ...result.body });
      for (const socket of this.ctx.getWebSockets()) {
        if (socket.readyState !== WebSocket.OPEN || this.disconnected.has(socket)) continue;
        const state = socket.deserializeAttachment();
        if (!state || state.left) continue;
        if (state.expiresAt < result.body.expiresAt) {
          socket.serializeAttachment({ ...state, expiresAt: result.body.expiresAt });
        }
        if (state.roomExtension) this.notify(socket, message);
      }
    }
    return result;
  }

  async turn(credentials, address) {
    const { seatVerifier, instanceVerifier } = await verifyCredentials(credentials);
    const room = await this.ctx.storage.get("room");
    if (!roomIsActive(room)) return missing;
    const seat = seatFor(seatVerifier, room);
    if (!seat || !sameVerifier(instanceVerifier, room[`${seat}Instance`])
      || !room.hostInstance || !room.guestInstance) return denied;

    const provider = turnProvider(this.env);
    if (!provider) return { status: 200, body: { iceServers: [] } };
    return this.turnForSeat(seat, roomExpiry(room), provider, address);
  }

  async turnForSeat(seat, expiresAt, provider, address) {
    const pendingKey = `${provider.name}:${seat}:${expiresAt}`;
    let pending = this.pendingTurn.get(pendingKey);
    if (!pending) {
      pending = this.issueTurn(expiresAt, provider, `turn:${provider.name}:${seat}`, address);
      this.pendingTurn.set(pendingKey, pending);
    }
    try {
      return await pending;
    } finally {
      if (this.pendingTurn.get(pendingKey) === pending) this.pendingTurn.delete(pendingKey);
    }
  }

  async issueTurn(expiresAt, provider, cacheKey, address) {
    const cached = await this.ctx.storage.transaction(async txn => {
      const room = await txn.get("room");
      if (!canIssueTurn(room, expiresAt)) return missing;
      return txn.get(cacheKey);
    });
    if (cached === missing) return missing;
    if (cached) return { status: 200, body: cached };
    if (expiresAt - Date.now() < 75_000) return { status: 200, body: { iceServers: [] } };
    const quota = this.env.TURN_QUOTA.getByName("daily");
    if (!(await quota.reserve(address))) return { status: 429, body: { error: "TURN issuance limit reached." } };
    if (!canIssueTurn(await this.ctx.storage.get("room"), expiresAt)) return missing;
    const ttl = Math.floor((expiresAt - Date.now()) / 1000) - 15;
    if (ttl < 60) return { status: 200, body: { iceServers: [] } };
    try {
      const iceServers = await provider.issue(ttl);
      if (!iceServers.some(server => server.username)) throw new Error("Missing TURN servers");
      const body = { iceServers };
      return await this.ctx.storage.transaction(async txn => {
        const room = await txn.get("room");
        if (!canIssueTurn(room, expiresAt)) return missing;
        await txn.put(cacheKey, body);
        return { status: 200, body };
      });
    } catch {
      return { status: 503, body: { error: "TURN is unavailable." } };
    }
  }
}

export class TurnQuota extends DurableObject {
  async reserve(address) {
    const limit = Number(this.env.TURN_DAILY_ISSUANCE_LIMIT ?? 100);
    if (!Number.isSafeInteger(limit) || limit < 1) return false;
    const sourceLimit = Math.max(2, Math.floor(limit / 4));
    const day = Math.floor(Date.now() / turnDay);
    const storage = this.ctx.storage;
    let usage = await storage.get("issueCount");
    if (usage?.day !== day || !usage.salt) usage = await this.startQuotaDay(day);
    if (!usage || usage.count >= limit) return false;
    const { salt } = usage;
    const key = await crypto.subtle.importKey("raw", decode(salt, 32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const digest = await crypto.subtle.sign("HMAC", key, bytes.encode(turnSource(address)));
    const source = "source:" + base64url(new Uint8Array(digest));
    return storage.transaction(async txn => {
      const current = await txn.get("issueCount");
      if (current?.day !== day || current.salt !== salt || current.count >= limit
          || Math.floor(Date.now() / turnDay) !== day) return false;
      const sourceCount = await txn.get(source) ?? 0;
      if (sourceCount >= sourceLimit) return false;
      await txn.put(source, sourceCount + 1);
      await txn.put("issueCount", { day, count: current.count + 1, salt });
      return true;
    });
  }

  async startQuotaDay(day) {
    const storage = this.ctx.storage;
    return this.ctx.blockConcurrencyWhile(async () => {
      if (Math.floor(Date.now() / turnDay) !== day) return null;
      let usage = await storage.get("issueCount");
      if (usage?.day > day) return null;
      if (usage?.day < day) {
        await storage.deleteAll();
        usage = undefined;
      }
      if (usage?.salt) return usage;
      const initial = { day, count: usage?.count ?? 0, salt: base64url(crypto.getRandomValues(new Uint8Array(32))) };
      await storage.transaction(async txn => {
        await txn.setAlarm((day + 1) * turnDay);
        await txn.put("issueCount", initial);
      });
      return initial;
    });
  }

  async alarm() {
    return this.ctx.blockConcurrencyWhile(async () => {
      const storage = this.ctx.storage;
      const usage = await storage.get("issueCount");
      if (!usage) return;
      if (Date.now() >= (usage.day + 1) * turnDay) await storage.deleteAll();
      else await storage.setAlarm((usage.day + 1) * turnDay);
    });
  }
}

const turnDay = 86_400_000;

function turnSource(address) {
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address)) return address;
  if (typeof address !== "string" || !address.includes(":")) return "unknown";
  try {
    const hostname = new URL(`http://[${address}]/`).hostname;
    const [left, right] = hostname.slice(1, -1).split("::");
    const prefix = left ? left.split(":") : [];
    const suffix = right ? right.split(":") : [];
    const zeroes = Array(8 - prefix.length - suffix.length).fill("0");
    return [...prefix, ...zeroes, ...suffix].slice(0, 4).join(":") + "::/64";
  } catch {
    return "unknown";
  }
}
