const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const userTextDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const approvalDomain = encoder.encode('face-to-face-text/group/v1 admission\0');

export const encode = value => encoder.encode(JSON.stringify(value));
export const decode = bytes => JSON.parse(decoder.decode(bytes));
export function base64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

export function decodeBase64(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
}

export function decodeText(text) {
  const bytes = decodeBase64(text);
  try {
    return userTextDecoder.decode(bytes);
  } finally {
    bytes.fill(0);
  }
}

export function utf8ByteLength(text) {
  const bytes = encoder.encode(text);
  const length = bytes.length;
  bytes.fill(0);
  return length;
}

export function random(size) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  try {
    return base64(bytes);
  } finally {
    bytes.fill(0);
  }
}

export const digest = async (bytes, hash = 'SHA-256') => new Uint8Array(await crypto.subtle.digest(hash, bytes));

export async function digestBase64(bytes) {
  const hash = await digest(bytes);
  try {
    return base64(hash);
  } finally {
    hash.fill(0);
  }
}

export function encoded(value, size) {
  if (typeof value !== 'string' || value.length > 45_000 || !/^[A-Za-z0-9_-]+$/u.test(value)) return false;
  if (size !== undefined && value.length !== Math.ceil(size * 4 / 3)) return false;
  let bytes;
  try {
    bytes = decodeBase64(value);
    return base64(bytes) === value;
  } catch {
    return false;
  } finally {
    bytes?.fill(0);
  }
}

export const groupProtocolVersion = 10;
export const postQuantumGroupProtocolVersion = 11;
export const groupSocketProtocol = 'f2f-group-v' + groupProtocolVersion;
const classic = Object.freeze({ postQuantum: false, signingKeyBytes: 32, signatureBytes: 64,
  referenceBytes: 32, bindingBytes: 32, transcriptBytes: 32, keyPackageChars: 2731 });
const postQuantum = Object.freeze({ postQuantum: true, signingKeyBytes: 1952, signatureBytes: 3309,
  referenceBytes: 48, bindingBytes: 48, transcriptBytes: 48, keyPackageChars: 16_384 });

export function groupProfileFor(version) {
  if (version === groupProtocolVersion) return classic;
  if (version === postQuantumGroupProtocolVersion) return postQuantum;
}

export function groupProtocolFor(version) {
  if (groupProfileFor(version)) return 'f2f-group-v' + version;
}
export const seats = [0, 1, 2];
export const groupLifetime = 30 * 60_000;
export const groupRenewalWindow = 5 * 60_000;
export const groupRenewalTime = groupLifetime - groupRenewalWindow;
export const fullPresence = present => Array.isArray(present)
  && present.length === 3 && seats.every(seat => present.includes(seat));

export const NAME_LIMIT = 80;

export function normalizePeerName(value) {
  if (typeof value !== 'string' || value.length > NAME_LIMIT
    || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]/u.test(value)) return '';
  return value.trim();
}

export function admissionBytes({ version = groupProtocolVersion, id, nonce, expiresAt, groupExpiresAt, bootstrapRoomId, members }) {
  if (!groupProfileFor(version)) throw new Error('Unknown group protocol.');
  return encode(['face-to-face-text/mls-admission/v' + version, id, nonce, expiresAt, groupExpiresAt, bootstrapRoomId,
    members.map(({ role, signingKey, keyPackage, keyPackageRef, relayVerifier }) =>
      [role, signingKey, keyPackage, keyPackageRef, relayVerifier])]);
}

export function approvalSigningBytes(record) {
  const bytes = new Uint8Array(approvalDomain.length + record.length);
  bytes.set(approvalDomain);
  bytes.set(record, approvalDomain.length);
  return bytes;
}

export function relayRegistrationBytes({ version, id, bootstrapRoomId, seat, binding, signingKeys, seatVerifiers, instanceVerifier }) {
  if (!groupProfileFor(version)) throw new Error('Unknown group protocol.');
  return encode(['face-to-face-text/group-relay-registration/v' + version,
    id, bootstrapRoomId, seat, binding, signingKeys, seatVerifiers, instanceVerifier]);
}

export function renewalBytes(groupId, binding, epoch, seat, previous, next, version = groupProtocolVersion) {
  const profile = groupProfileFor(version);
  if (!profile) throw new Error('Unknown group protocol.');
  return encode(['face-to-face-text/mls-renewal/v' + (profile.postQuantum ? 2 : 1), groupId, binding, epoch, seat, previous, next]);
}
