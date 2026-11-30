import { invitationLifetime, sessionExpiryLimit } from "../src/session-limits.js";

export const PROTOCOL = "face-to-face-text-v1";
export const JOIN_TTL_MS = invitationLifetime;
export const ROOM_TTL_MS = 30 * 60_000;
export const ROOM_EXTENSION_WINDOW_MS = 5 * 60_000;
export const MAX_SIGNAL_SIZE = 64 * 1024;
export const SIGNALS_PER_WINDOW = 120;
export const SIGNAL_WINDOW_MS = 10_000;

export const json = (body, status = 200) => Response.json(body, {
  status,
  headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
});

export function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decode(value, byteLength) {
  if (typeof value !== "string" || value.length !== Math.ceil(byteLength * 4 / 3)
      || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const bytes = Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
  if (base64url(bytes) === value) return bytes;
  bytes.fill(0);
  return null;
}

export function validToken(token) {
  const bytes = decode(token, 32);
  bytes?.fill(0);
  return bytes !== null;
}

export async function tokenVerifier(token) {
  const bytes = decode(token, 32);
  if (!bytes) return null;
  try {
    return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  } finally {
    bytes.fill(0);
  }
}

export async function tokenVerifierBase64(token) {
  const verifier = await tokenVerifier(token);
  if (!verifier) return null;
  try {
    return base64url(verifier);
  } finally {
    verifier.fill(0);
  }
}

export function sameVerifier(verifier, stored) {
  if (!verifier || !stored) return false;
  const bytes = decode(stored, 32);
  try {
    return Boolean(crypto.subtle.timingSafeEqual(verifier, bytes));
  } finally {
    bytes?.fill(0);
  }
}

export function seatFor(verifier, room) {
  if (!verifier || !room) return null;
  const host = sameVerifier(verifier, room.hostVerifier);
  const guest = sameVerifier(verifier, room.guestVerifier);
  if (host) return "host";
  if (guest) return "guest";
  return null;
}

export function socketCredentials(request) {
  const protocols = request.headers.get("Sec-WebSocket-Protocol")?.split(",").map(protocol => protocol.trim());
  return protocols?.length === 3 && protocols[0] === PROTOCOL
    ? { token: protocols[1], instance: protocols[2] } : null;
}

export function requestCredentials(request) {
  return {
    token: /^Bearer ([\w-]+)$/.exec(request.headers.get("Authorization") ?? "")?.[1],
    instance: request.headers.get("X-Room-Instance"),
  };
}

export async function verifyCredentials({ token, instance }) {
  const [seatVerifier, instanceVerifier] = await Promise.all([tokenVerifier(token), tokenVerifier(instance)]);
  return { seatVerifier, instanceVerifier };
}

export function roomExpiry(room) {
  return Number.isSafeInteger(room.joinDeadline)
    ? Math.min(room.expiresAt, sessionExpiryLimit(room.joinDeadline))
    : room.expiresAt;
}

export function roomIsActive(room, now = Date.now()) {
  return Boolean(room && !room.ended && now < roomExpiry(room) && (room.guestInstance || now < room.joinDeadline));
}

export function signalMessage(value) {
  if (typeof value !== "string" || value.length > MAX_SIGNAL_SIZE) return null;
  let message;
  try {
    message = JSON.parse(value);
  } catch {
    return null;
  }
  if (!message || Object.keys(message).length !== 3 || message.type !== "signal"
      || !decode(message.nonce, 12) || typeof message.ciphertext !== "string"
      || message.ciphertext.length < 22 || message.ciphertext.length % 4 === 1
      || !/^[A-Za-z0-9_-]+$/.test(message.ciphertext)) return null;
  return JSON.stringify({ type: "signal", nonce: message.nonce, ciphertext: message.ciphertext });
}

export async function limitedJson(request, maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
      if (length + value.length > maxBytes) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, length);
      length += value.length;
    }
  } catch {
    return null;
  } finally {
    bytes.fill(0);
    reader.releaseLock();
  }
}
