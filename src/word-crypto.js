const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
function protocolFor(purpose) {
  return purpose === 'group' ? 'face-to-face-text/group-word-invite/v1' : 'face-to-face-text/word-invite/v1';
}
const hostRegistrations = new WeakMap();
const guestLogins = new WeakMap();
const hostLogins = new WeakMap();
const guestResults = new WeakMap();
const macBytes = 32;
const loginProofBytes = 64;
const invitationCode = /^(?:[0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/u;
let opaqueModule;

function loadOpaque() {
  // Keep initialization failures isolated from QR and long-code pairing.
  opaqueModule ??= import('../vendor/opaque-1.1.0.mjs').then(async opaque => {
    await opaque.ready;
    return opaque;
  }).catch(() => {
    throw new Error('Word pairing is unavailable in this browser.');
  });
  return opaqueModule;
}

function encode(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function decode(value, size) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(value)
      || value.length !== Math.ceil(size * 4 / 3)) throw invalid();
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  if (bytes.length !== size || encode(bytes) !== value) {
    bytes.fill(0);
    throw invalid();
  }
  return bytes;
}

function invalid() {
  return new Error('Could not verify the word invitation.');
}

function stateFor(states, value) {
  const handle = Object.freeze({});
  states.set(handle, value);
  return handle;
}

function take(states, handle) {
  const value = states.get(handle);
  if (!value) throw invalid();
  states.delete(handle);
  return value;
}

function validatePassword(words, roomNumber) {
  if (typeof words !== 'string' || words.length > 128 || !/^[a-z]+(?: [a-z]+){2}$/u.test(words)
      || typeof roomNumber !== 'string' || !/^[1-9][0-9]{3}$/u.test(roomNumber)) throw invalid();
}

function identity(roomNumber, context, protocol) {
  decode(context, 16);
  return {
    client: JSON.stringify([protocol, 'guest', roomNumber, context]),
    server: JSON.stringify([protocol, 'host', roomNumber, context]),
  };
}

function transcript(roomNumber, context, attemptId, protocol) {
  decode(attemptId, 16);
  return encoder.encode(JSON.stringify([protocol, roomNumber, context, attemptId]));
}

async function importSessionKey(sessionKey) {
  const bytes = decode(sessionKey, 64);
  try {
    return await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
  } finally {
    bytes.fill(0);
  }
}

function deriveKey(rootKey, purpose, algorithm, usages, protocol) {
  return crypto.subtle.deriveKey({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: encoder.encode(protocol),
    info: encoder.encode(purpose),
  }, rootKey, algorithm, false, usages);
}

export async function prepareWordHost(words, roomNumber, context, purpose) {
  const protocol = protocolFor(purpose);
  validatePassword(words, roomNumber);
  const identifiers = identity(roomNumber, context, protocol);
  const opaque = await loadOpaque();
  // Both registration roles run in the browser. The broker receives no registration record,
  // OPRF secret, word password or private login state.
  const serverSetup = opaque.server.createSetup();
  const { clientRegistrationState, registrationRequest } = opaque.client.startRegistration({ password: words });
  const { registrationResponse } = opaque.server.createRegistrationResponse({
    serverSetup, userIdentifier: identifiers.client, registrationRequest,
  });
  const { registrationRecord } = opaque.client.finishRegistration({
    clientRegistrationState, registrationResponse, password: words, identifiers,
  });
  return stateFor(hostRegistrations, { roomNumber, context, serverSetup, registrationRecord, identifiers, protocol });
}

export async function startWordGuest(words, roomNumber, purpose) {
  const protocol = protocolFor(purpose);
  validatePassword(words, roomNumber);
  const opaque = await loadOpaque();
  const { clientLoginState, startLoginRequest: request } = opaque.client.startLogin({ password: words });
  return { state: stateFor(guestLogins, { clientLoginState, words, roomNumber, protocol }), request };
}

export async function replyWordHost(hostRegistration, attemptId, request) {
  const registration = hostRegistrations.get(hostRegistration);
  if (!registration) throw invalid();
  decode(request, 96);
  const { roomNumber, context, serverSetup, registrationRecord, identifiers, protocol } = registration;
  const binding = transcript(roomNumber, context, attemptId, protocol);
  const opaque = await loadOpaque();
  const { serverLoginState, loginResponse: response } = opaque.server.startLogin({
    serverSetup, registrationRecord, userIdentifier: identifiers.client, identifiers, startLoginRequest: request,
  });
  return { state: stateFor(hostLogins, { serverLoginState, binding, protocol }), response };
}

export async function finishWordGuest(state, response, context, attemptId) {
  const { clientLoginState, words, roomNumber, protocol } = take(guestLogins, state);
  const binding = transcript(roomNumber, context, attemptId, protocol);
  decode(response, 320);
  const opaque = await loadOpaque();
  const result = opaque.client.finishLogin({
    clientLoginState, loginResponse: response, password: words, identifiers: identity(roomNumber, context, protocol),
  });
  if (!result) throw invalid();
  const { finishLoginRequest, sessionKey } = result;
  const rootKey = await importSessionKey(sessionKey);
  const key = await deriveKey(rootKey, 'guest attempt proof', { name: 'HMAC', hash: 'SHA-256' }, ['sign'], protocol);
  const proof = new Uint8Array(loginProofBytes + macBytes);
  let loginProof;
  let mac;
  let encodedProof;
  try {
    mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, binding));
    loginProof = decode(finishLoginRequest, loginProofBytes);
    proof.set(loginProof);
    proof.set(mac, loginProofBytes);
    encodedProof = encode(proof);
  } finally {
    loginProof?.fill(0);
    mac?.fill(0);
    proof.fill(0);
  }
  const wrappingKey = await deriveKey(rootKey, 'host invitation wrap', { name: 'AES-GCM', length: 256 }, ['decrypt'], protocol);
  return { state: stateFor(guestResults, { wrappingKey, binding }), proof: encodedProof };
}

export async function verifyWordHost(state, proof, code) {
  const { serverLoginState, binding, protocol } = take(hostLogins, state);
  const bytes = decode(proof, loginProofBytes + macBytes);
  let rootKey;
  try {
    if (typeof code !== 'string' || !invitationCode.test(code)) throw invalid();
    const opaque = await loadOpaque();
    const { sessionKey } = opaque.server.finishLogin({
      finishLoginRequest: encode(bytes.subarray(0, loginProofBytes)), serverLoginState,
    });
    rootKey = await importSessionKey(sessionKey);
    const key = await deriveKey(rootKey, 'guest attempt proof', { name: 'HMAC', hash: 'SHA-256' }, ['verify'], protocol);
    if (!(await crypto.subtle.verify('HMAC', key, bytes.subarray(loginProofBytes), binding))) throw invalid();
  } finally {
    bytes.fill(0);
  }

  const wrappingKey = await deriveKey(rootKey, 'host invitation wrap', { name: 'AES-GCM', length: 256 }, ['encrypt'], protocol);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(code);
  try {
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt({
      name: 'AES-GCM', iv, additionalData: binding,
    }, wrappingKey, plaintext));
    const sealed = new Uint8Array(iv.length + ciphertext.length);
    sealed.set(iv);
    sealed.set(ciphertext, iv.length);
    return encode(sealed);
  } finally {
    plaintext.fill(0);
  }
}

export async function openWordInvitation(state, sealed) {
  const { wrappingKey, binding } = take(guestResults, state);
  const bytes = decode(sealed, 12 + 39 + 16);
  const plaintext = new Uint8Array(await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: binding,
  }, wrappingKey, bytes.subarray(12)));
  try {
    const code = decoder.decode(plaintext);
    if (!invitationCode.test(code)) throw invalid();
    return code;
  } finally {
    plaintext.fill(0);
  }
}
