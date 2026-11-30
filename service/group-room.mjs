import { DurableObject } from "cloudflare:workers";
import {
  approvalSigningBytes, groupProfileFor, groupProtocolFor, groupProtocolVersion,
  postQuantumGroupProtocolVersion, relayRegistrationBytes, renewalBytes,
} from "../src/group-wire.js";
import { sessionExpiryLimit } from "../src/session-limits.js";
import { verifyMlDsa65 } from "../vendor/ml-dsa65.mjs";
import {
  JOIN_TTL_MS, ROOM_EXTENSION_WINDOW_MS, ROOM_TTL_MS,
  base64url, decode, json, limitedJson, requestCredentials, sameVerifier, verifyCredentials,
} from "./protocol.mjs";

const MAX_FRAME = 64 * 1024;
const FRAME_WINDOW_MS = 10_000;
const MAX_WINDOW_BYTES = 512 * 1024;
const MAX_WINDOW_FRAMES = 240;
const FRAME_RESERVATION = 8;
const BYTE_RESERVATION = 32 * 1024;
const MAX_ATTEMPT = 24;
const SEATS = [0, 1, 2];
const MAX_REGISTRATION = 16 * 1024;
const GROUP_SOCKET_PROTOCOLS = new Set([groupProtocolVersion, postQuantumGroupProtocolVersion].map(groupProtocolFor));

const absent = () => json({ error: "Group is unavailable." }, 404);
const missing = { status: 404, body: { error: "Group is unavailable." } };
const denied = { status: 403, body: { error: "Invalid seat." } };
const registrationConflict = { status: 409, body: { error: "Seat registration is unavailable." } };
const registered = { status: 200, body: { registered: true } };
const groupExpiry = group => Math.min(group.expiresAt, sessionExpiryLimit(group.admissionDeadline));

export async function groupRequest(request, env, address) {
  const path = new URL(request.url).pathname;
  if (!env.GROUPS) return absent();
  if (path === "/api/groups" && request.method === "POST") {
    if (!(await env.ROOM_CREATES.limit({ key: address })).success) {
      return json({ error: "Try again shortly." }, 429);
    }
    const body = await limitedJson(request, 1024);
    if (!body || Object.keys(body).length !== 4 || !groupProfileFor(body.version) || !decode(body.groupId, 16)
        || !decode(body.pairRoomId, 16) || !decode(body.bootstrapRoomId, 16) || body.pairRoomId === body.bootstrapRoomId) {
      return json({ error: "Invalid group details." }, 400);
    }
    if (!(await env.ROOM_CREATES_SCOPED.limit({ key: `group:${body.pairRoomId}:${address}` })).success) {
      return json({ error: "Try again shortly." }, 429);
    }
    const result = await env.ROOMS.getByName(body.pairRoomId).groupDeadline(requestCredentials(request));
    if (result.status !== 200) return json(result.body, result.status);
    const { groupId, version, pairRoomId, bootstrapRoomId } = body;
    const authority = { pairRoomId, bootstrapRoomId, coordinatorSeat: result.body.seat };
    const created = await env.GROUPS.getByName(groupId).create(groupId, result.body.expiresAt, version, authority);
    return created ? json(created, 201) : json({ error: "Group is unavailable." }, 409);
  }

  const match = /^\/api\/groups\/([\w-]+)\/(ws|close|register)$/.exec(path);
  if (!match || !decode(match[1], 16)) return absent();
  const closing = match[2] === "close" && request.method === "POST";
  const registering = match[2] === "register" && request.method === "POST";
  const upgrading = match[2] === "ws" && request.method === "GET"
    && request.headers.get("Upgrade")?.toLowerCase() === "websocket";
  if (!closing && !registering && !upgrading) return absent();
  if (!(await env.ROOM_REQUESTS.limit({ key: address })).success
      || !(await env.ROOM_REQUESTS_SCOPED.limit({ key: `group:${match[1]}:${address}` })).success) {
    return json({ error: "Try again shortly." }, 429);
  }
  const room = env.GROUPS.getByName(match[1]);
  if (upgrading) return room.fetch(request);
  const credentials = requestCredentials(request);
  const result = registering ? await room.register(credentials, await limitedJson(request, MAX_REGISTRATION)) : await room.close(credentials);
  return json(result.body, result.status);
}

function validRoster(values, bytes) {
  return Array.isArray(values) && values.length === SEATS.length
    && values.every(value => decode(value, bytes)) && new Set(values).size === SEATS.length;
}

function validRegistration(body, profile) {
  return body && Object.keys(body).length === 6 && SEATS.includes(body.seat)
    && decode(body.binding, profile.bindingBytes) && validRoster(body.signingKeys, profile.signingKeyBytes)
    && validRoster(body.seatVerifiers, 32) && decode(body.instanceVerifier, 32) && decode(body.signature, profile.signatureBytes);
}

async function validSignature(profile, encodedKey, record, encodedSignature) {
  try {
    const keyBytes = decode(encodedKey, profile.signingKeyBytes);
    const signature = decode(encodedSignature, profile.signatureBytes);
    if (!keyBytes || !signature) return false;
    if (profile.postQuantum) return verifyMlDsa65(keyBytes, record, signature);
    const key = await crypto.subtle.importKey("raw", keyBytes, "Ed25519", false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, signature, record);
  } catch {
    return false;
  }
}

function readFrame(value, profile) {
  let message;
  try { message = JSON.parse(value); } catch { return null; }
  if (!message || typeof message !== "object") return null;
  const fields = Object.keys(message).length;
  if (message.type === "activate" && fields === 4 && decode(message.binding, profile.bindingBytes)
      && typeof message.epoch === "string" && /^(0|[1-9]\d{0,19})$/.test(message.epoch)
      && validRoster(message.signingKeys, profile.signingKeyBytes)) {
    return message;
  }
  if (typeof message.data !== "string" || message.data.length < 2
      || message.data.length % 4 === 1 || !/^[\w-]+$/.test(message.data)) return null;
  if (message.type === "extend" && fields === 3 && decode(message.data, profile.signatureBytes)
      && Number.isSafeInteger(message.expiresAt)
      && message.expiresAt > 0) return message;
  if (message.type === "private" && fields === 2) return message;
  return null;
}

export class GroupRoom extends DurableObject {
  disconnected = new WeakSet();

  socketResponse(client, protocol) {
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": protocol } });
  }

  rejectSocket(protocol, code, reason) {
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    server.close(code, reason);
    return this.socketResponse(client, protocol);
  }

  async create(groupId, expiresAt, version, authority) {
    if (!groupProfileFor(version)) return null;
    return this.ctx.storage.transaction(async txn => {
      const serverNow = Date.now();
      if (await txn.get("group") || expiresAt <= serverNow) return null;
      const admissionDeadline = Math.min(expiresAt, serverNow + JOIN_TTL_MS);
      const seats = SEATS.map(() => ({}));
      await txn.put("group", { version, groupId, authority, seats, expiresAt, admissionDeadline, active: false });
      await txn.setAlarm(admissionDeadline);
      return { expiresAt, admissionDeadline, serverNow };
    });
  }

  async register(credentials, body) {
    const initial = await this.ctx.storage.get("group");
    if (!initial?.authority || initial.closed || Date.now() >= initial.admissionDeadline) return missing;
    const { groupId, version, admissionDeadline, authority } = initial;
    const profile = groupProfileFor(version);
    if (!profile) return missing;
    if (!validRegistration(body, profile)) return { status: 400, body: { error: "Invalid seat registration." } };
    const { seat, binding, signingKeys, seatVerifiers, instanceVerifier, signature } = body;
    const { pairRoomId, bootstrapRoomId, coordinatorSeat } = authority;
    const room = this.env.ROOMS.getByName(seat === 2 ? bootstrapRoomId : pairRoomId);
    const otherSeat = coordinatorSeat === "host" ? "guest" : "host";
    const expectedSeat = [coordinatorSeat, otherSeat, "guest"][seat];
    const result = await room.groupDeadline(credentials);
    if (result.status !== 200 || result.body.seat !== expectedSeat) return denied;

    const record = relayRegistrationBytes({ version, id: groupId, bootstrapRoomId, ...body });
    if (!await validSignature(profile, signingKeys[seat], approvalSigningBytes(record), signature)) return denied;
    const context = JSON.stringify({ binding, signingKeys, seatVerifiers });
    return this.ctx.blockConcurrencyWhile(async () => {
      const group = await this.ctx.storage.get("group");
      if (!group?.authority || group.closed || group.version !== version || group.admissionDeadline !== admissionDeadline
          || Date.now() >= admissionDeadline || group.authority.pairRoomId !== pairRoomId
          || group.authority.bootstrapRoomId !== bootstrapRoomId || group.authority.coordinatorSeat !== coordinatorSeat) return missing;
      // The coordinator knows the bootstrap invitation. Require the other original device
      // to authorize the candidate's exact signing key and verifier.
      if (seat === 2 && !group.seats[1].verifier) return registrationConflict;
      if (group.relayContext && group.relayContext !== context) return registrationConflict;
      const entry = group.seats[seat];
      if (entry.verifier) return entry.instance === instanceVerifier ? registered : registrationConflict;
      if (group.active) return registrationConflict;
      group.relayContext = context;
      entry.verifier = seatVerifiers[seat];
      entry.instance = instanceVerifier;
      await this.ctx.storage.put("group", group);
      return registered;
    });
  }

  async fetch(request) {
    const protocols = request.headers.get("Sec-WebSocket-Protocol")?.split(",").map(value => value.trim());
    if (protocols?.length !== 3 || !GROUP_SOCKET_PROTOCOLS.has(protocols[0])) {
      return json({ error: "Invalid WebSocket protocols." }, 400);
    }
    const [protocol, token, instance] = protocols;
    const reject = (code, reason) => this.rejectSocket(protocol, code, reason);
    const rawAttempt = new URL(request.url).searchParams.get("attempt") ?? "";
    const attempt = Number(rawAttempt);
    if (!/^[1-9]\d*$/.test(rawAttempt) || attempt > MAX_ATTEMPT) {
      return reject(4409, "Invalid connection attempt");
    }
    const { seatVerifier, instanceVerifier } = await verifyCredentials({ token, instance });
    return this.ctx.blockConcurrencyWhile(async () => {
      const group = await this.ctx.storage.get("group");
      const serverNow = Date.now();
      if (!group) return reject(4404, "Group unavailable");
      const { version } = group;
      if (groupProtocolFor(version) !== protocol) return reject(4404, "Group unavailable");
      if (group.closed) {
        if (!this.authorizedSeat(group, seatVerifier, instanceVerifier)) return reject(4404, "Group unavailable");
        return group.expired ? reject(4408, "Group expired") : reject(4410, "Group closed");
      }
      if (serverNow >= this.deadline(group)) return reject(4408, "Group expired");
      const seat = group.seats.findIndex(entry => sameVerifier(seatVerifier, entry.verifier));
      if (seat === -1 || !instanceVerifier) return reject(4403, "Invalid seat");
      const entry = group.seats[seat];
      if (!sameVerifier(instanceVerifier, entry.instance)) {
        return reject(4411, "Seat already claimed");
      }
      if (attempt <= (entry.attempt ?? 0)) return reject(4409, "Stale connection attempt");
      const previous = this.connected(seat);
      const rate = previous?.deserializeAttachment()?.rate;
      entry.instance = base64url(instanceVerifier);
      entry.attempt = attempt;
      await this.ctx.storage.put("group", group);
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server, [String(seat)]);
      server.serializeAttachment({ seat, attempt, rate, version });
      if (previous) {
        this.disconnect(previous, 4407, "Connection replaced");
      }
      const { admissionDeadline, active } = group;
      const expiresAt = groupExpiry(group);
      if (active && expiresAt !== group.expiresAt) await this.ctx.storage.setAlarm(expiresAt);
      const present = this.present();
      this.send(server, { type: "ready", seat, present, active, expiresAt, admissionDeadline, serverNow });
      if (group.renewalContext && group.renewal?.next <= expiresAt) {
        const { from, previous, next, data } = group.renewal;
        this.send(server, seat === from
          ? { type: "room-extended", expiresAt, data }
          : { type: "renewal", from, previous, next, data });
      }
      this.broadcast({ type: "presence", present }, seat);
      return this.socketResponse(client, protocol);
    });
  }

  authorizedSeat(group, seatVerifier, instanceVerifier) {
    return Boolean(groupProfileFor(group.version)) && group.seats?.some(({ verifier, instance }) => instance
      && sameVerifier(seatVerifier, verifier) && sameVerifier(instanceVerifier, instance));
  }

  async close(credentials) {
    const { seatVerifier, instanceVerifier } = await verifyCredentials(credentials);
    return this.ctx.blockConcurrencyWhile(async () => {
      const group = await this.ctx.storage.get("group");
      if (!group || !this.authorizedSeat(group, seatVerifier, instanceVerifier)) {
        return { status: 404, body: { error: "Group is unavailable." } };
      }
      if (group.expired || (!group.closed && Date.now() >= this.deadline(group))) {
        return { status: 410, body: { error: "Group expired." } };
      }
      if (!group.closed) await this.closeGroup(group);
      return { status: 200, body: { closed: true } };
    });
  }

  deadline(group) {
    return group.active ? groupExpiry(group) : group.admissionDeadline;
  }

  connected(seat) {
    return this.ctx.getWebSockets(String(seat)).find(socket =>
      socket.readyState === WebSocket.OPEN && !this.disconnected.has(socket));
  }

  present() {
    return SEATS.filter(seat => this.connected(seat));
  }

  send(socket, message) {
    try { socket.send(JSON.stringify(message)); }
    catch { this.disconnect(socket, 1011, "Socket error"); }
  }

  broadcast(message, except) {
    for (const seat of SEATS) {
      if (seat === except) continue;
      const socket = this.connected(seat);
      if (socket) this.send(socket, message.type === "presence"
        ? { type: "presence", present: this.present() } : message);
    }
  }

  disconnect(socket, code, reason) {
    const state = socket.deserializeAttachment();
    if (!state || this.disconnected.has(socket)) return;
    this.disconnected.add(socket);
    if (code && socket.readyState === WebSocket.OPEN) socket.close(code, reason);
    if (!this.connected(state.seat)) this.broadcast({ type: "presence", present: this.present() });
  }

  webSocketClose(socket) {
    this.disconnect(socket);
  }

  webSocketError(socket) {
    this.disconnect(socket, 1011, "Socket error");
  }

  async consumeTraffic(group, state, bytes, now) {
    const entry = group.seats[state.seat];
    if (!entry.rate || now - entry.rate.start >= FRAME_WINDOW_MS) {
      entry.rate = { start: now, frames: 0, bytes: 0 };
    }
    const window = entry.rate;
    if (state.rate?.start !== window.start) state.rate = { start: window.start, frames: 0, bytes: 0 };
    const remaining = state.rate;
    const addedFrames = remaining.frames ? 0 : Math.min(FRAME_RESERVATION, MAX_WINDOW_FRAMES - window.frames);
    const missingBytes = Math.max(0, bytes - remaining.bytes);
    const addedBytes = missingBytes
      ? Math.min(Math.max(missingBytes, BYTE_RESERVATION), MAX_WINDOW_BYTES - window.bytes) : 0;
    if (remaining.frames + addedFrames < 1 || remaining.bytes + addedBytes < bytes) return false;

    if (addedFrames || addedBytes) {
      // Reserve traffic durably so disconnecting cannot restore spent capacity.
      window.frames += addedFrames;
      window.bytes += addedBytes;
      await this.ctx.storage.put("group", group);
    }
    remaining.frames += addedFrames - 1;
    remaining.bytes += addedBytes - bytes;
    return true;
  }

  async webSocketMessage(socket, value) {
    return this.ctx.blockConcurrencyWhile(async () => {
      const state = socket.deserializeAttachment();
      if (!state || this.disconnected.has(socket) || socket.readyState !== WebSocket.OPEN) return;
      const group = await this.ctx.storage.get("group");
      const now = Date.now();
      if (!group || group.closed || now >= this.deadline(group)) {
        return this.disconnect(socket, group && !group.closed ? 4408 : 4404, "Group unavailable");
      }
      const profile = groupProfileFor(group.version);
      if (!profile) return this.closeGroup(group);
      if (state.version !== group.version) {
        return this.disconnect(socket, 4404, "Group unavailable");
      }
      if (group.seats[state.seat].attempt !== state.attempt || this.disconnected.has(socket)
          || socket.readyState !== WebSocket.OPEN) return;
      if (typeof value !== "string" || value.length > MAX_FRAME || /[^\x20-\x7e]/.test(value)) {
        return this.disconnect(socket, 1009, "Invalid frame size");
      }
      if (!await this.consumeTraffic(group, state, value.length, now)) {
        return this.disconnect(socket, 4429, "Frame limit exceeded");
      }
      if (Date.now() >= this.deadline(group)) return this.disconnect(socket, 4408, "Group expired");
      socket.serializeAttachment(state);
      const message = readFrame(value, profile);
      if (!message) return this.disconnect(socket, 4400, "Invalid frame");
      const allPresent = this.present().length === SEATS.length;
      if (message.type === "private") {
        if (allPresent) this.broadcast({ type: "private", from: state.seat, data: message.data }, state.seat);
      } else if (message.type === "activate" && !group.active && allPresent && group.groupId) {
        await this.activate(group, state.seat, message);
      } else if (message.type === "extend" && group.active && group.renewalContext) {
        await this.extend(group, socket, state.seat, message, profile, allPresent, now);
      }
    });
  }

  async activate(group, seat, { binding, epoch, signingKeys }) {
    if (epoch !== "1" || !group.relayContext) return;
    const approved = JSON.parse(group.relayContext);
    if (binding !== approved.binding || !signingKeys.every((key, role) => key === approved.signingKeys[role])) return;
    // Browsers verify the MLS Ready records. The relay checks matching reports from occupied seats.
    const context = { binding, epoch, signingKeys };
    const vote = JSON.stringify(context);
    if (group.seats[seat].activation === vote) return;
    const seats = group.seats.map((entry, role) => role === seat ? { ...entry, activation: vote } : { ...entry });
    const active = seats.every(entry => entry.activation === vote);
    const next = { ...group, seats, active };
    if (active) {
      next.renewalContext = context;
      delete next.authority;
      delete next.relayContext;
      for (const entry of seats) delete entry.activation;
    }
    const committed = await this.ctx.storage.transaction(async txn => {
      if (Date.now() >= group.admissionDeadline || this.present().length !== SEATS.length) return false;
      await txn.put("group", next);
      if (active) await txn.setAlarm(groupExpiry(next));
      return true;
    });
    if (committed && active) this.broadcast({ type: "active" });
  }

  async extend(group, socket, seat, { expiresAt, data }, profile, allPresent, now) {
    const cached = group.renewal;
    const limit = sessionExpiryLimit(group.admissionDeadline);
    if (cached?.from === seat && cached.previous === expiresAt && cached.data === data && cached.next <= limit) {
      this.send(socket, { type: "room-extended", expiresAt: cached.next, data });
      return;
    }
    if (!allPresent || expiresAt !== group.expiresAt || expiresAt - now > ROOM_EXTENSION_WINDOW_MS) return;
    const next = expiresAt + ROOM_TTL_MS - ROOM_EXTENSION_WINDOW_MS;
    if (next > limit) return;
    const { binding, epoch, signingKeys } = group.renewalContext;
    const record = renewalBytes(group.groupId, binding, epoch, seat, expiresAt, next, group.version);
    const verified = await validSignature(profile, signingKeys[seat], record, data);
    if (!verified || Date.now() >= expiresAt || this.present().length !== SEATS.length) return;
    group.expiresAt = next;
    group.renewal = { from: seat, previous: expiresAt, next, data };
    await this.ctx.storage.transaction(async txn => {
      await txn.put("group", group);
      await txn.setAlarm(next);
    });
    this.broadcast({ type: "renewal", ...group.renewal }, seat);
    this.send(socket, { type: "room-extended", expiresAt: next, data });
  }

  async closeGroup(group, expired = false) {
    const seats = group.seats.filter(seat => seat.instance)
      .map(({ verifier, instance }) => ({ verifier, instance }));
    const expiresAt = groupExpiry(group);
    const tombstone = { version: group.version, closed: true, expired, expiresAt, seats };
    await this.ctx.storage.transaction(async txn => {
      await txn.put("group", tombstone);
      await txn.setAlarm(expiresAt);
    });
    for (const socket of this.ctx.getWebSockets()) {
      this.disconnected.add(socket);
      if (socket.readyState === WebSocket.OPEN) {
        try { socket.close(expired ? 4408 : 4410, expired ? "Group expired" : "Group closed"); }
        catch { /* The durable closure is already committed. */ }
      }
    }
  }

  async alarm() {
    return this.ctx.blockConcurrencyWhile(async () => {
      const group = await this.ctx.storage.get("group");
      if (!group) return;
      if (!group.closed && Date.now() >= this.deadline(group)) await this.closeGroup(group, true);
      if (Date.now() >= (group.closed ? group.expiresAt : groupExpiry(group))) await this.ctx.storage.deleteAll();
    });
  }
}
