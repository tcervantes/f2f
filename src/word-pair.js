import { parsePairingCode } from './pair.js';
import { pairingWords } from './word-list.js';
import {
  prepareWordHost,
  startWordGuest,
  replyWordHost,
  finishWordGuest,
  verifyWordHost,
  openWordInvitation,
} from './word-crypto.js';

const endpoint = '/api/word-lobbies';
const attemptLimit = 3;
const pollInterval = 1000;
const startTimeout = 10_000;
const lobbyLifetime = 120_000;
const roomNumberPattern = /^[1-9]\d{3}$/u;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/u;
const dictionary = new Set(pairingWords);

export function generatePairingWords() {
  const indices = crypto.getRandomValues(new Uint8Array(3));
  try {
    return Array.from(indices, index => pairingWords[index]).join(' ');
  } finally {
    indices.fill(0);
  }
}

export function parseWordCode(input) {
  if (typeof input !== 'string' || input.length > 160) return null;
  const [roomNumber, ...words] = input.trim().toLowerCase().split(/[\s-]+/u);
  if (!roomNumberPattern.test(roomNumber) || words.length !== 3 || !words.every(word => dictionary.has(word))) return null;
  return { roomNumber, words: words.join(' ') };
}

export class WordPairingError extends Error {
  constructor(message, reason) {
    super(message);
    this.reason = reason;
  }
}

const useOriginal = () => new WordPairingError('Pairing with words is unavailable. Scan the QR code or enter the original pairing code.');
const changedPhrase = () => new WordPairingError('The pairing phrase did not match. Check it on the other device and try again.');

async function request(path, { method = 'GET', token, data, signal, etag, keepalive } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (etag) headers['If-None-Match'] = etag;
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(endpoint + path, {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data),
    // CORS mode keeps the page origin on writes when Referrer-Policy is no-referrer.
    signal, keepalive, cache: 'no-store', mode: 'cors', credentials: 'omit', redirect: 'error',
  });
}

function waitForPoll(signal, expiresAt) {
  const delay = Math.min(pollInterval, expiresAt - performance.now());
  if (signal.aborted || delay <= 0) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(finish, delay);
    signal.addEventListener('abort', finish, { once: true });
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
  });
}

async function poll(path, token, expiresAt, signal, onChange) {
  let etag;
  while (!signal.aborted && performance.now() < expiresAt) {
    let response;
    let snapshot;
    try {
      response = await request(path, { token, signal, etag });
      if (response.ok) snapshot = await response.json();
    } catch (error) {
      if (signal.aborted || !(error instanceof TypeError)) throw error;
      await waitForPoll(signal, expiresAt);
      continue;
    }
    if (response.status === 404) return;
    if (response.ok) {
      etag = response.headers.get('ETag');
      const result = await onChange(snapshot);
      if (result !== undefined) return result;
    } else if (response.status !== 304 && response.status !== 429 && response.status < 500) {
      throw new Error('The pairing service returned an unexpected status.');
    }
    await waitForPoll(signal, expiresAt);
  }
}

function attemptPath(roomPath, attemptId) {
  if (typeof attemptId !== 'string' || !/^[A-Za-z0-9_-]{22}$/u.test(attemptId)) {
    throw new Error('Invalid word pairing attempt.');
  }
  return roomPath + '/attempts/' + attemptId;
}

function lobbyDeadline({ expiresAt, serverNow }, fallbackDeadline) {
  if (!Number.isSafeInteger(expiresAt)) throw new Error('Invalid pairing lobby deadline.');
  const now = performance.now();
  const deadline = Number.isSafeInteger(serverNow) ? now + (expiresAt - serverNow) : fallbackDeadline;
  return Math.min(deadline, now + lobbyLifetime);
}

async function withDeadline(signal, expiresAt, run) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, Math.ceil(expiresAt - performance.now()));
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

export async function shareWordInvitation(code, { expiresAt, signal, onReady, purpose, clockOffset = 0 }) {
  const words = generatePairingWords();
  const wallNow = Date.now();
  const now = performance.now();
  const localDeadline = expiresAt === undefined ? Infinity : now + (expiresAt - wallNow);
  const startBy = Math.min(localDeadline, now + startTimeout);
  const lobby = await withDeadline(signal, startBy, async startSignal => {
    const response = await request('', { method: 'POST', data: { expiresAt: expiresAt === undefined ? undefined : expiresAt + clockOffset }, signal: startSignal });
    if (response.status === 429 || response.status === 503) {
      throw new WordPairingError('The word pairing service is busy.', 'busy');
    }
    if (!response.ok) throw new Error('Could not create a word pairing lobby.');
    return response.json();
  });
  if (typeof lobby?.roomNumber !== 'string' || !roomNumberPattern.test(lobby.roomNumber)
      || typeof lobby.hostToken !== 'string' || !tokenPattern.test(lobby.hostToken)) {
    throw new Error('Invalid word pairing lobby.');
  }
  const roomPath = '/' + lobby.roomNumber;
  const lobbyExpiry = lobbyDeadline(lobby, now + (lobby.expiresAt - wallNow - clockOffset));
  let ended = false;
  const endLobby = () => {
    if (ended || performance.now() >= lobbyExpiry) return;
    ended = true;
    void request(roomPath, { method: 'DELETE', token: lobby.hostToken, keepalive: true }).catch(() => {});
  };
  let delivered = false;
  signal.addEventListener('abort', endLobby, { once: true });
  try {
    if (signal.aborted) return;
    const deadline = Math.min(localDeadline, lobbyExpiry);
    if (performance.now() >= deadline) {
      throw new WordPairingError('The pairing phrase expired.', 'expired');
    }
    const registrationBy = Math.min(deadline, performance.now() + startTimeout);
    const registration = await withDeadline(signal, registrationBy, registrationSignal => {
      return Promise.race([
        prepareWordHost(words, lobby.roomNumber, lobby.context, purpose),
        new Promise((_, reject) => {
          const rejectSetup = () => reject(new Error('Word pairing setup timed out.'));
          if (registrationSignal.aborted) rejectSetup();
          else registrationSignal.addEventListener('abort', rejectSetup, { once: true });
        }),
      ]);
    }).catch(() => {
      if (performance.now() >= deadline) throw new WordPairingError('The pairing phrase expired.', 'expired');
      throw new WordPairingError('This browser could not start secure word pairing.', 'setup');
    });
    if (signal.aborted) return;
    if (performance.now() >= deadline) throw new WordPairingError('The pairing phrase expired.', 'expired');
    onReady(lobby.roomNumber + ' ' + words);
    const attempts = new Map();
    delivered = await withDeadline(signal, deadline, pollSignal => poll(
      roomPath, lobby.hostToken, deadline, pollSignal, async ({ attempts: snapshot }) => {
        for (const incoming of snapshot.slice(0, attemptLimit)) {
          if (pollSignal.aborted) return;
          let path;
          try { path = attemptPath(roomPath, incoming.attemptId); } catch { continue; }
          if (!attempts.has(path)) {
            if (attempts.size >= attemptLimit) continue;
            attempts.set(path, null);
            let reply;
            try {
              reply = await replyWordHost(registration, incoming.attemptId, incoming.message);
            } catch {
              const response = await request(path, { method: 'PUT', token: lobby.hostToken, data: { rejected: true }, signal: pollSignal });
              if (!response.ok) throw new Error('Could not reject the word pairing attempt.');
              continue;
            }
            if (pollSignal.aborted) return;
            const response = await request(path, {
              method: 'POST', token: lobby.hostToken, data: { message: reply.response }, signal: pollSignal,
            });
            if (!response.ok) throw new Error('Could not send the word pairing reply.');
            attempts.set(path, reply.state);
            continue;
          }
          const state = attempts.get(path);
          if (!state || !incoming.proof) continue;
          attempts.set(path, null);
          let sealed;
          try {
            sealed = await verifyWordHost(state, incoming.proof, code);
          } catch {
            const response = await request(path, { method: 'PUT', token: lobby.hostToken, data: { rejected: true }, signal: pollSignal });
            if (!response.ok) throw new Error('Could not reject the word pairing attempt.');
            continue;
          }
          if (pollSignal.aborted) return;
          const response = await request(path, {
            method: 'PUT', token: lobby.hostToken, data: { sealed }, signal: pollSignal,
          });
          if (!response.ok) throw new Error('Could not deliver the word invitation.');
          return true;
        }
      },
    ));
    if (!delivered && !signal.aborted) throw new Error('Word pairing lobby closed.');
  } catch (error) {
    if (!signal.aborted && performance.now() >= lobbyExpiry) {
      throw new WordPairingError('The pairing phrase expired.', 'expired');
    }
    throw error;
  } finally {
    // After delivery, keep the ciphertext available until the guest connects or the lobby expires.
    if (!delivered) {
      signal.removeEventListener('abort', endLobby);
      endLobby();
    }
  }
}

export async function joinWordInvitation({ roomNumber, words }, { signal, purpose }) {
  const roomPath = '/' + roomNumber;
  let initial;
  let attempt;
  try {
    initial = await startWordGuest(words, roomNumber, purpose);
    attempt = await withDeadline(signal, performance.now() + startTimeout, async startSignal => {
      const response = await request(roomPath + '/attempts', {
        method: 'POST', data: { message: initial.request }, signal: startSignal,
      });
      if (response.status === 429) {
        throw new WordPairingError('The invitation has reached its attempt limit. Ask for a new invitation or scan its QR code.');
      }
      if (response.status === 404) throw new WordPairingError('This invitation has expired or closed. Ask for a new invitation.');
      if (!response.ok) throw useOriginal();
      return response.json();
    });
  } catch (error) {
    throw error instanceof WordPairingError ? error : useOriginal();
  }
  if (typeof attempt?.guestToken !== 'string' || !tokenPattern.test(attempt.guestToken)) {
    throw new Error('Invalid word pairing attempt.');
  }
  const path = attemptPath(roomPath, attempt.attemptId);
  // Legacy services admit only live attempts and return 404 on expiry during polling.
  const deadline = lobbyDeadline(attempt, performance.now() + lobbyLifetime);
  let proofState;
  const code = await withDeadline(signal, deadline, pollSignal => poll(
    path, attempt.guestToken, deadline, pollSignal, async ({ message, sealed, rejected }) => {
      if (rejected === true) throw changedPhrase();
      if (!proofState && message) {
        let proof;
        try {
          proof = await finishWordGuest(initial.state, message, attempt.context, attempt.attemptId);
        } catch {
          throw changedPhrase();
        }
        const response = await request(path, {
          method: 'PUT', token: attempt.guestToken, data: { proof: proof.proof }, signal: pollSignal,
        });
        if (!response.ok) throw new Error('Could not confirm word pairing.');
        proofState = proof.state;
      }
      if (proofState && sealed) return openWordInvitation(proofState, sealed);
    },
  )).catch(error => {
    if (error.name === 'AbortError' && !signal.aborted) return;
    throw error;
  });
  if (!code) throw new WordPairingError('This invitation has expired or closed. Ask for a new invitation.');
  return parsePairingCode(code, purpose);
}
