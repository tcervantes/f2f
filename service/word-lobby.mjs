import { DurableObject } from "cloudflare:workers";
import { decode, json, limitedJson, requestCredentials, sameVerifier, tokenVerifier, tokenVerifierBase64, validToken } from "./protocol.mjs";
import { random } from "../src/group-wire.js";

const LIFETIME = 120_000;
const MAX_ATTEMPTS = 3;
const MAX_MESSAGE_BYTES = 2048;
const HEADERS = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const lobbyPath = /^\/api\/word-lobbies\/([1-9][0-9]{3})(?:\/(attempts)(?:\/([\w-]+))?)?$/;

const unavailable = () => json({ error: "Invitation or attempt unavailable." }, 404);
const conflict = () => json({ error: "This exchange has already advanced." }, 409);
const invalid = () => json({ error: "Invalid exchange request." }, 400);
const limited = () => json({ error: "Too many requests. Try again shortly." }, 429);
const done = () => new Response(null, { status: 204, headers: HEADERS });

function roomNumber() {
  const sample = new Uint16Array(1);
  do crypto.getRandomValues(sample);
  while (sample[0] >= 63_000);
  return String(1000 + sample[0] % 9000);
}

function opaque(value) {
  if (typeof value !== "string") return false;
  const size = Math.floor(value.length * 3 / 4);
  return size > 0 && size <= MAX_MESSAGE_BYTES && Boolean(decode(value, size));
}

function poll(request, context, revision, payload) {
  const etag = `"${context}.${revision}"`;
  const headers = { ...HEADERS, ETag: etag };
  if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
  return Response.json(payload, { headers });
}

export async function wordLobbyRequest(request, env, address) {
  if (!env.WORD_LOBBY) return unavailable();
  const path = new URL(request.url).pathname;
  if (request.method === "GET") {
    const match = lobbyPath.exec(path);
    if (!match || (match[2] && !decode(match[3], 16)) || !validToken(requestCredentials(request).token)) {
      return unavailable();
    }
    if (!env.WORD_POLLS || !env.WORD_POLLS_SCOPED || !(await env.WORD_POLLS.limit({ key: address })).success
      || !(await env.WORD_POLLS_SCOPED.limit({ key: `${match[1]}:${address}` })).success) return limited();
  } else {
    const binding = request.method === "PUT" || request.method === "DELETE" || /\/attempts\//.test(path)
      ? env.WORD_EXCHANGES : env.WORD_STARTS;
    if (!binding || !(await binding.limit({ key: address })).success) return limited();
  }
  return env.WORD_LOBBY.getByName("directory").fetch(request);
}

export class WordLobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS word_lobbies (
      number TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, value TEXT NOT NULL
    )`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS word_lobby_expiry ON word_lobbies(expires_at)");
  }

  read(number, now = Date.now()) {
    const [row] = this.sql.exec("SELECT value FROM word_lobbies WHERE number = ? AND expires_at > ?", number, now);
    return row && JSON.parse(row.value);
  }

  write(number, lobby) {
    this.sql.exec(`INSERT INTO word_lobbies(number, expires_at, value) VALUES (?, ?, ?)
      ON CONFLICT(number) DO UPDATE SET expires_at = excluded.expires_at, value = excluded.value`,
    number, lobby.expiresAt, JSON.stringify(lobby));
  }

  async alarm() {
    this.sql.exec("DELETE FROM word_lobbies WHERE expires_at <= ?", Date.now());
    const [row] = this.sql.exec("SELECT MIN(expires_at) AS expiry FROM word_lobbies");
    if (row.expiry != null) await this.ctx.storage.setAlarm(row.expiry);
  }

  async create(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)
        || Object.keys(body).some(key => key !== "expiresAt")
        || (body.expiresAt !== undefined && !Number.isSafeInteger(body.expiresAt))) return invalid();
    const hostToken = random(32);
    const lobby = { context: random(16), hostVerifier: await tokenVerifierBase64(hostToken), attempts: [], revision: 0 };
    const now = Date.now();
    lobby.expiresAt = Math.min(now + LIFETIME, body.expiresAt ?? Infinity);
    if (lobby.expiresAt <= now) return unavailable();
    // Schedule cleanup before storing the row, including if the request is interrupted.
    await this.ctx.blockConcurrencyWhile(async () => {
      const previous = await this.ctx.storage.getAlarm();
      if (previous === null || previous > lobby.expiresAt) await this.ctx.storage.setAlarm(lobby.expiresAt);
    });
    for (let i = 0; i < 32; i++) {
      const number = roomNumber();
      if (this.read(number)) continue;
      const serverNow = Date.now();
      if (serverNow >= lobby.expiresAt) return unavailable();
      this.write(number, lobby);
      const { context, expiresAt } = lobby;
      return json({ roomNumber: number, context, hostToken, expiresAt, serverNow }, 201);
    }
    return json({ error: "No room number currently available." }, 503);
  }

  async start(number, body) {
    if (!body || Object.keys(body).length !== 1 || !opaque(body.message)) return invalid();
    const attemptId = random(16);
    const guestToken = random(32);
    const verifier = await tokenVerifierBase64(guestToken);
    const serverNow = Date.now();
    const lobby = this.read(number, serverNow);
    if (!lobby || lobby.winner) return unavailable();
    if (lobby.attempts.length >= MAX_ATTEMPTS) return limited();
    lobby.attempts.push({ attemptId, verifier, initial: body.message, revision: 0 });
    lobby.revision++;
    this.write(number, lobby);
    const { context, expiresAt } = lobby;
    return json({ context, attemptId, guestToken, expiresAt, serverNow }, 201);
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    const method = request.method;
    if (path === "/api/word-lobbies" && method === "POST") return this.create(await limitedJson(request, 256));
    const match = lobbyPath.exec(path);
    if (!match) return unavailable();
    const [, number, attemptsPath, attemptId] = match;
    if (attemptsPath && !attemptId && method === "POST") return this.start(number, await limitedJson(request, 3000));
    if (attemptsPath && !decode(attemptId, 16)) return unavailable();

    const verifier = await tokenVerifier(requestCredentials(request).token);
    if (!verifier) return unavailable();
    const body = method === "POST" || method === "PUT" ? await limitedJson(request, 3000) : null;
    const lobby = this.read(number);
    if (!lobby) return unavailable();
    const host = sameVerifier(verifier, lobby.hostVerifier);
    if (!attemptId) {
      if (!host) return unavailable();
      if (method === "DELETE") {
        this.sql.exec("DELETE FROM word_lobbies WHERE number = ?", number);
        return done();
      }
      if (method === "GET") {
        const attempts = lobby.winner ? [] : lobby.attempts.filter(item => !item.rejected).map(({ attemptId, initial, proof }) => ({
          attemptId, message: initial, proof,
        }));
        return poll(request, lobby.context, lobby.revision, { attempts });
      }
      return unavailable();
    }
    const attempt = lobby.attempts.find(item => item.attemptId === attemptId);
    if (!attempt) return unavailable();
    const guest = sameVerifier(verifier, attempt.verifier);
    if (method === "GET" && guest) {
      return poll(request, attemptId, attempt.revision, attempt.rejected
        ? { rejected: true } : { message: attempt.message, sealed: attempt.sealed });
    }
    const field = method === "POST" && host ? "message"
      : method === "PUT" && host ? (body?.rejected === true ? "rejected" : "sealed")
      : method === "PUT" && guest ? "proof" : null;
    if (!field) return unavailable();
    if (!body || Object.keys(body).length !== 1 || (field !== "rejected" && !opaque(body[field]))) return invalid();
    if (attempt[field] === body[field]) return done();
    if (lobby.winner || attempt.rejected || attempt[field] || (field === "proof" && !attempt.message)
        || (field === "sealed" && !attempt.proof)) return conflict();
    attempt[field] = body[field];
    attempt.revision++;
    if (field === "sealed") {
      lobby.winner = attemptId;
      lobby.attempts = [{ attemptId, verifier: attempt.verifier, revision: attempt.revision, sealed: attempt.sealed }];
    }
    lobby.revision++;
    this.write(number, lobby);
    return done();
  }
}
