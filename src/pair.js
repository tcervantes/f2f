import { getCiphersuiteFromName, getCiphersuiteImpl } from '../vendor/ts-mls-1.6.4.mjs';

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PROTOCOL = 'face-to-face-text/pair/v1';
const GROUP_PROTOCOL = 'face-to-face-text/group-invitation/v1';
const POST_QUANTUM_PROTOCOL = 'face-to-face-text/pair/post-quantum/v1';
const POST_QUANTUM_GROUP_PROTOCOL = 'face-to-face-text/group-invitation/post-quantum/v1';
const STANDARD_SEED_BYTES = 20;
const POST_QUANTUM_SEED_BYTES = 32;
const MAX_SIGNALS = 4096;
// Keep the base64url ciphertext and envelope together below the relay's 64 KiB frame cap.
const MAX_CIPHERTEXT_BYTES = 48 * 1024 - 64;
const MAX_POST_QUANTUM_CONTEXT_BYTES = 128 * 1024;
const GCM_TAG_BYTES = 16;
const CONTINUITY = 'peer continuity v1';
const CONTINUITY_BYTES = 32;
const continuitySuites = new Map();
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const invitations = new WeakMap();

function randomBytes(size) {
  return crypto.getRandomValues(new Uint8Array(size));
}

function toBase64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function encodeAndWipe(bytes) {
  try {
    return toBase64url(bytes);
  } finally {
    bytes.fill(0);
  }
}

function fromBase64url(value, maxBytes, exactBytes) {
  if (typeof value !== 'string' || value.length > Math.ceil(maxBytes * 4 / 3)
      || !/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw new Error('Invalid pairing encoding.');
  }
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
  if (toBase64url(bytes) !== value || (exactBytes !== undefined && bytes.length !== exactBytes)) {
    bytes.fill(0);
    throw new Error('Invalid pairing encoding.');
  }
  return bytes;
}

function seedToCode(seed) {
  let symbols = '';
  let pending = 0;
  let bits = 0;
  for (const byte of seed) {
    pending = (pending << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      symbols += CODE_ALPHABET[(pending >> bits) & 31];
    }
  }
  if (bits > 0) symbols += CODE_ALPHABET[(pending << (5 - bits)) & 31];
  return symbols.match(/.{4}/gu).join('-');
}

function codeToSeed(code) {
  const invalidCode = 'Enter a 32-character or 52-character pairing code.';
  if (typeof code !== 'string' || code.length > 128) {
    throw new Error(invalidCode);
  }
  const ungrouped = code.replace(/[\s-]/gu, '');
  if (!/^[A-Za-z0-9]+$/u.test(ungrouped)) throw new Error(invalidCode);
  const symbols = ungrouped.toUpperCase().replace(/[IL]/gu, '1').replace(/O/gu, '0');
  if ((symbols.length !== 32 && symbols.length !== 52)
      || ![...symbols].every(symbol => CODE_ALPHABET.includes(symbol))) {
    throw new Error(invalidCode);
  }
  const seed = new Uint8Array(symbols.length === 32 ? STANDARD_SEED_BYTES : POST_QUANTUM_SEED_BYTES);
  let pending = 0;
  let bits = 0;
  let offset = 0;
  for (const symbol of symbols) {
    pending = (pending << 5) | CODE_ALPHABET.indexOf(symbol);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      seed[offset++] = (pending >> bits) & 255;
    }
  }
  if ((pending & ((1 << bits) - 1)) !== 0) {
    seed.fill(0);
    throw new Error(invalidCode);
  }
  return seed;
}

function derivation(label, protocol) {
  return {
    name: 'HKDF',
    hash: 'SHA-256',
    salt: encoder.encode(protocol),
    info: encoder.encode(label),
  };
}

async function deriveBytes(rootKey, label, length, protocol) {
  return new Uint8Array(await crypto.subtle.deriveBits(derivation(label, protocol), rootKey, length * 8));
}

async function materializeInvitation(seed, purpose) {
  const postQuantum = seed.length === POST_QUANTUM_SEED_BYTES;
  let protocol = postQuantum ? POST_QUANTUM_PROTOCOL : PROTOCOL;
  if (purpose === 'group') protocol = postQuantum ? POST_QUANTUM_GROUP_PROTOCOL : GROUP_PROTOCOL;
  try {
    const rootKey = await crypto.subtle.importKey('raw', seed, 'HKDF', false, ['deriveBits', 'deriveKey']);
    const [room, guest, epoch] = await Promise.all([
      deriveBytes(rootKey, 'room locator', 16, protocol).then(encodeAndWipe),
      deriveBytes(rootKey, 'guest seat token', 32, protocol).then(async bytes => {
        try {
          const guestVerifier = encodeAndWipe(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
          return { guestToken: toBase64url(bytes), guestVerifier };
        } finally {
          bytes.fill(0);
        }
      }),
      deriveBytes(rootKey, 'invitation epoch', 16, protocol).then(encodeAndWipe),
    ]);
    const invitation = Object.freeze({
      room,
      ...guest,
      epoch,
      code: seedToCode(seed),
      postQuantum,
    });
    invitations.set(invitation, { rootKey, protocol });
    return invitation;
  } finally {
    seed.fill(0);
  }
}

export function createInvitation(purpose, { postQuantum = false } = {}) {
  return materializeInvitation(randomBytes(postQuantum ? POST_QUANTUM_SEED_BYTES : STANDARD_SEED_BYTES), purpose);
}

export async function parsePairingCode(code, purpose) {
  return materializeInvitation(codeToSeed(code), purpose);
}

export function invitationToFragment(invitation) {
  const protocol = invitations.get(invitation)?.protocol;
  if (protocol !== PROTOCOL && protocol !== POST_QUANTUM_PROTOCOL) throw new Error('Invalid pairing invitation.');
  return `#invite=${invitation.code.replaceAll('-', '')}`;
}

export async function invitationFromFragment(fragment) {
  const fields = new URLSearchParams(fragment.replace(/^#/u, ''));
  const codes = fields.getAll('invite');
  if (codes.length !== 1 || fields.size !== 1) throw new Error('Invalid pairing invitation.');
  return parsePairingCode(codes[0]);
}

async function continuityHpke(postQuantum) {
  const suite = postQuantum ? 'MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65' : 'MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519';
  if (!continuitySuites.has(suite)) {
    continuitySuites.set(suite, getCiphersuiteImpl(getCiphersuiteFromName(suite)).catch(error => {
      continuitySuites.delete(suite);
      throw error;
    }));
  }
  return (await continuitySuites.get(suite)).hpke;
}

export async function createPairingSession(invitation, role) {
  const { rootKey, protocol } = invitations.get(invitation) ?? {};
  if (!rootKey || (role !== 'offerer' && role !== 'answerer')) {
    throw new Error('Invalid pairing session.');
  }
  const peer = role === 'offerer' ? 'answerer' : 'offerer';
  const context = [protocol, invitation.room, invitation.epoch];
  const encoded = (...parts) => encoder.encode(JSON.stringify([...context, ...parts]));
  const gcm = { name: 'AES-GCM', length: 256 };
  const hmac = { name: 'HMAC', hash: 'SHA-256', length: 256 };
  const { postQuantum } = invitation;
  const [sendKey, receiveKey, confirmKey, verifyKey, authenticatePostQuantumKey, verifyPostQuantumKey] = await Promise.all([
    crypto.subtle.deriveKey(derivation(`signal ${role}`, protocol), rootKey, gcm, false, ['encrypt']),
    crypto.subtle.deriveKey(derivation(`signal ${peer}`, protocol), rootKey, gcm, false, ['decrypt']),
    crypto.subtle.deriveKey(derivation(`confirm ${role}`, protocol), rootKey, hmac, false, ['sign']),
    crypto.subtle.deriveKey(derivation(`confirm ${peer}`, protocol), rootKey, hmac, false, ['verify']),
    postQuantum && crypto.subtle.deriveKey(derivation(`post-quantum bootstrap v1 ${role}`, protocol), rootKey, hmac, false, ['sign']),
    postQuantum && crypto.subtle.deriveKey(derivation(`post-quantum bootstrap v1 ${peer}`, protocol), rootKey, hmac, false, ['verify']),
  ]);
  const outgoingContext = encoded('signal', role, peer);
  const incomingContext = encoded('signal', peer, role);
  const continuityContext = encoded(CONTINUITY);
  const received = new Set();
  let sendSequence = 0;

  function challengeTranscript(label, sender, recipient, first, second, ...details) {
    fromBase64url(first, 16, 16).fill(0);
    fromBase64url(second, 16, 16).fill(0);
    if (first === second) throw new Error('Invalid pairing challenge.');
    return encoded(label, sender, recipient, first, second, ...details);
  }

  function postQuantumTranscript(sender, recipient, first, second, bootstrapContext) {
    if (!postQuantum || typeof bootstrapContext !== 'string' || bootstrapContext.length === 0
        || bootstrapContext.length > MAX_POST_QUANTUM_CONTEXT_BYTES) {
      throw new Error('Invalid post-quantum pairing context.');
    }
    const contextBytes = encoder.encode(bootstrapContext);
    const size = contextBytes.length;
    contextBytes.fill(0);
    if (size > MAX_POST_QUANTUM_CONTEXT_BYTES) throw new Error('Invalid post-quantum pairing context.');
    return challengeTranscript('post-quantum bootstrap v1', sender, recipient, first, second, bootstrapContext);
  }

  async function signTranscript(key, transcript) {
    try {
      return encodeAndWipe(new Uint8Array(await crypto.subtle.sign('HMAC', key, transcript)));
    } finally {
      transcript.fill(0);
    }
  }

  async function verifyTranscript(key, tag, transcript) {
    let proof;
    try {
      proof = fromBase64url(tag, 32, 32);
      return await crypto.subtle.verify('HMAC', key, proof, transcript);
    } finally {
      proof?.fill(0);
      transcript.fill(0);
    }
  }

  function importContinuityKey(bytes) {
    return crypto.subtle.importKey('raw', bytes, hmac, false, ['sign', 'verify']);
  }

  return Object.freeze({
    postQuantum,
    role,

    async seal(type, payload) {
      if (typeof type !== 'string' || !/^[a-z][a-z-]{0,31}$/u.test(type) || payload === undefined) {
        throw new Error('Invalid signaling message.');
      }
      if (sendSequence >= MAX_SIGNALS) throw new Error('Pairing signaling limit reached.');
      const seq = sendSequence + 1;
      const message = encoder.encode(JSON.stringify({ seq, type, payload }));
      try {
        if (message.length + GCM_TAG_BYTES > MAX_CIPHERTEXT_BYTES) {
          throw new Error('Signaling message is too large.');
        }
        sendSequence = seq;
        const iv = randomBytes(12);
        const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: outgoingContext }, sendKey, message);
        return { type: 'signal', nonce: toBase64url(iv), ciphertext: toBase64url(new Uint8Array(sealed)) };
      } finally {
        message.fill(0);
      }
    },

    async open(envelope) {
      if (!envelope || envelope.type !== 'signal') throw new Error('Invalid signaling envelope.');
      const iv = fromBase64url(envelope.nonce, 12, 12);
      const ciphertext = fromBase64url(envelope.ciphertext, MAX_CIPHERTEXT_BYTES);
      const clear = new Uint8Array(await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: incomingContext }, receiveKey, ciphertext,
      ));
      let message;
      try {
        message = JSON.parse(decoder.decode(clear));
      } finally {
        clear.fill(0);
      }
      const { seq, type, payload } = message;
      if (!Number.isInteger(seq) || seq < 1 || seq > MAX_SIGNALS || received.has(seq)
          || typeof type !== 'string' || !/^[a-z][a-z-]{0,31}$/u.test(type) || payload === undefined) {
        throw new Error('Invalid or replayed signaling message.');
      }
      received.add(seq);
      return { type, payload, seq };
    },

    newChallenge() {
      return encodeAndWipe(randomBytes(16));
    },

    async confirm(localChallenge, remoteChallenge) {
      const transcript = challengeTranscript(CONTINUITY, role, peer, localChallenge, remoteChallenge);
      return signTranscript(confirmKey, transcript);
    },

    async verifyConfirmation(localChallenge, remoteChallenge, tag) {
      try {
        const transcript = challengeTranscript(CONTINUITY, peer, role, remoteChallenge, localChallenge);
        return await verifyTranscript(verifyKey, tag, transcript);
      } catch {
        return false;
      }
    },

    async authenticatePostQuantum(localChallenge, remoteChallenge, bootstrapContext) {
      const transcript = postQuantumTranscript(role, peer, localChallenge, remoteChallenge, bootstrapContext);
      return signTranscript(authenticatePostQuantumKey, transcript);
    },

    async verifyPostQuantum(localChallenge, remoteChallenge, bootstrapContext, tag) {
      try {
        const transcript = postQuantumTranscript(peer, role, remoteChallenge, localChallenge, bootstrapContext);
        return await verifyTranscript(verifyPostQuantumKey, tag, transcript);
      } catch {
        return false;
      }
    },

    async createContinuityOffer() {
      if (role !== 'offerer') throw new Error('Invalid peer continuity role.');
      const hpke = await continuityHpke(postQuantum);
      const { publicKey, privateKey } = await hpke.generateKeyPair();
      try {
        return {
          publicKey: toBase64url(await hpke.exportPublicKey(publicKey)),
          async open(encapsulation, ciphertext) {
            const encapsulationBytes = postQuantum ? 1088 : 32;
            const ciphertextBytes = CONTINUITY_BYTES + GCM_TAG_BYTES;
            const secret = await hpke.open(privateKey,
              fromBase64url(encapsulation, encapsulationBytes, encapsulationBytes),
              fromBase64url(ciphertext, ciphertextBytes, ciphertextBytes), continuityContext);
            try {
              return await importContinuityKey(secret);
            } finally {
              secret.fill(0);
            }
          },
          destroy() { hpke.destroyPrivateKey(privateKey); },
        };
      } catch (error) {
        hpke.destroyPrivateKey(privateKey);
        throw error;
      }
    },

    async createContinuityAnswer(publicKey) {
      if (role !== 'answerer') throw new Error('Invalid peer continuity role.');
      const publicKeyBytes = postQuantum ? 1184 : 32;
      const hpke = await continuityHpke(postQuantum);
      const recipient = await hpke.importPublicKey(fromBase64url(publicKey, publicKeyBytes, publicKeyBytes));
      const secret = randomBytes(CONTINUITY_BYTES);
      try {
        const { enc, ct } = await hpke.seal(recipient, secret, continuityContext);
        return {
          publicKey, encapsulation: toBase64url(enc), ciphertext: toBase64url(ct), key: await importContinuityKey(secret),
        };
      } finally {
        secret.fill(0);
      }
    },

    async authenticateContinuity(key, transcript) {
      return signTranscript(key, encoded(CONTINUITY, role, peer, transcript));
    },

    async verifyContinuity(key, transcript, tag) {
      try {
        return await verifyTranscript(key, tag, encoded(CONTINUITY, peer, role, transcript));
      } catch {
        return false;
      }
    },
  });
}
