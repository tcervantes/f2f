import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { timingSafeEqual } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createInvitation } from '../src/pair.js';
import { pairingWords } from '../src/word-list.js';
import { finishWordGuest, startWordGuest } from '../src/word-crypto.js';
import { generatePairingWords, joinWordInvitation, parseWordCode, shareWordInvitation } from '../src/word-pair.js';

test('three words are independent uniform byte indexes with a distinct 256-word dictionary', t => {
  assert.equal(pairingWords.length, 256);
  assert.equal(new Set(pairingWords).size, 256);
  assert.ok(pairingWords.every(word => /^[a-z]+$/.test(word)));
  t.mock.method(crypto, 'getRandomValues', bytes => {
    assert.equal(bytes.length, 3);
    return new Uint8Array([0, 0, 255]);
  });
  assert.equal(generatePairingWords(), [pairingWords[0], pairingWords[0], pairingWords[255]].join(' '));
});

test('parses mixed case, whitespace and hyphens and rejects values outside the word format', () => {
  assert.deepEqual(parseWordCode(' 7204-APPLE  Bowl\t-ZeBra\n '), { roomNumber: '7204', words: 'apple bowl zebra' });
  assert.deepEqual(parseWordCode('7204 apple apple apple'), { roomNumber: '7204', words: 'apple apple apple' });
  for (const invalid of ['7204 apple bowl', '7204 apple bowl zebra last', '7204 apple bowl unknown',
    '0204 apple bowl zebra', '7204apple bowl zebra', '72045 apple bowl zebra', 'A9TG-1234-K0M8-1234-1234-1234-1234-1234']) {
    assert.equal(parseWordCode(invalid), null);
  }
});

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') {
      return {
        url: 'data:text/javascript,export class DurableObject { constructor(ctx) { this.ctx=ctx; } }',
        shortCircuit: true,
      };
    }
    return next(specifier, context);
  },
});
const { WordLobby } = await import('../service/word-lobby.mjs');
hook.deregister();

test('real PAKE exchanges through the lobby; wrong phrases fail and never reveal the invitation', async t => {
  const db = new DatabaseSync(':memory:');
  const controller = new AbortController();
  Object.defineProperty(crypto.subtle, 'timingSafeEqual', { value: timingSafeEqual, configurable: true });
  t.after(() => {
    controller.abort();
    delete crypto.subtle.timingSafeEqual;
    db.close();
  });
  let alarm = null;
  const broker = new WordLobby({
    blockConcurrencyWhile: operation => operation(),
    storage: {
      sql: { exec: (query, ...bindings) => db.prepare(query).all(...bindings) },
      getAlarm: async () => alarm,
      setAlarm: async at => { alarm = at; },
    },
  });
  const requests = [];
  const responses = [];
  let failedPolls = 0;
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    const request = new Request('https://pair.test' + path, options);
    assert.equal(request.mode, 'cors');
    assert.equal(request.credentials, 'omit');
    assert.equal(request.redirect, 'error');
    requests.push({ path, method: request.method, body: options.body });
    if (request.method === 'GET' && /^\/api\/word-lobbies\/\d{4}$/u.test(path)) {
      if (failedPolls === 0) {
        failedPolls++;
        throw new TypeError('Connection interrupted');
      }
      if (failedPolls === 1) {
        failedPolls++;
        return new Response(null, { status: 429 });
      }
    }
    const response = await broker.fetch(request);
    if (request.method === 'GET' && response.ok) responses.push(await response.clone().text());
    return response;
  });

  const invitation = await createInvitation();
  let onReady;
  const ready = new Promise(resolve => { onReady = resolve; });
  const share = shareWordInvitation(invitation.code, {
    expiresAt: Date.now() + 30_000, signal: controller.signal, onReady,
  });
  const phrase = parseWordCode(await Promise.race([ready, share]));
  const otherWords = phrase.words === 'apple bowl zebra' ? 'cabin cloud walnut' : 'apple bowl zebra';
  await assert.rejects(joinWordInvitation({ ...phrase, words: otherWords }, { signal: controller.signal }), /phrase did not match/);
  const joined = await joinWordInvitation(phrase, { signal: controller.signal });
  await share;
  assert.equal(joined.code, invitation.code);
  assert.equal(joined.room, invitation.room);
  assert.equal(joined.guestToken, invitation.guestToken);
  assert.equal(failedPolls, 2);
  assert.equal(requests.filter(({ path }) => path === '/api/word-lobbies').length, 1);
  assert.equal(requests.filter(({ method, body }) => method === 'PUT' && body.includes('"sealed"')).length, 1);
  const brokerTraffic = JSON.stringify({ requests, responses });
  for (const privateValue of [phrase.words, invitation.room, invitation.code, invitation.guestToken, invitation.guestVerifier, invitation.epoch]) {
    assert.ok(!brokerTraffic.includes(privateValue));
  }
  controller.abort();
  assert.equal(requests.at(-1).method, 'DELETE');
});

test('host generates at most three PAKE replies even if the broker exposes more attempts', async t => {
  const controller = new AbortController();
  const initial = await startWordGuest('apple bowl zebra', '7204');
  const pending = Array.from({ length: 4 }, (_, index) => ({
    attemptId: Buffer.alloc(16, index).toString('base64url'), message: initial.request,
  }));
  let polls = 0;
  let replies = 0;
  t.mock.method(globalThis, 'fetch', async (path, { method }) => {
    if (path === '/api/word-lobbies') return Response.json({
      roomNumber: '7204',
      context: Buffer.alloc(16).toString('base64url'),
      hostToken: Buffer.alloc(32).toString('base64url'),
      expiresAt: Date.now() + 10000,
    }, { status: 201 });
    if (method === 'GET') {
      polls++;
      if (polls === 3) controller.abort();
      return Response.json({ attempts: polls === 1 ? pending.slice(0, 3) : pending.slice(3) });
    }
    if (method === 'POST') replies++;
    return new Response(null, { status: 204 });
  });
  await shareWordInvitation((await createInvitation()).code, {
    signal: controller.signal, onReady() {},
  });
  assert.equal(replies, 3);
});

test('typed-word guests with fast clocks poll live attempts on current and older services', async t => {
  const serverTime = Date.now();
  t.mock.method(Date, 'now', () => serverTime + 5 * 60_000);
  let serverNow;
  let polls = 0;
  t.mock.method(globalThis, 'fetch', async (_path, { method }) => {
    if (method === 'POST') return Response.json({
      context: Buffer.alloc(16).toString('base64url'),
      attemptId: Buffer.alloc(16, 1).toString('base64url'),
      guestToken: Buffer.alloc(32).toString('base64url'),
      expiresAt: serverTime + 20_000,
      serverNow,
    }, { status: 201 });
    assert.equal(method, 'GET');
    polls++;
    return new Response(null, { status: 404 });
  });
  const phrase = parseWordCode('7204 apple bowl zebra');
  const options = { signal: new AbortController().signal };
  for (const sample of [serverTime, undefined]) {
    serverNow = sample;
    await assert.rejects(joinWordInvitation(phrase, options), /invitation has expired or closed/);
  }
  assert.equal(polls, 2);
});

test('host never seals a second invite even when delivery to the first verified guest fails', async t => {
  const controller = new AbortController();
  const context = Buffer.alloc(16).toString('base64url');
  const roomNumber = '7204';
  let attempts;
  let seals = 0;
  t.mock.method(globalThis, 'fetch', async (path, { method, body }) => {
    if (path === '/api/word-lobbies') return Response.json({
      roomNumber, context, hostToken: Buffer.alloc(32).toString('base64url'), expiresAt: Date.now() + 10000,
    }, { status: 201 });
    const incoming = await attempts;
    if (method === 'GET') return Response.json({ attempts: incoming.map(
      ({ attemptId, message, proof }) => ({ attemptId, message, proof }),
    ) });
    if (method === 'POST') {
      const attempt = incoming.find(({ attemptId }) => path.endsWith('/' + attemptId));
      const result = await finishWordGuest(attempt.state, JSON.parse(body).message, context, attempt.attemptId);
      attempt.proof = result.proof;
      return new Response(null, { status: 204 });
    }
    if (method === 'PUT' && JSON.parse(body).sealed) {
      seals++;
      return new Response(null, { status: 500 });
    }
    return new Response(null, { status: 204 });
  });
  await assert.rejects(shareWordInvitation((await createInvitation()).code, {
    signal: controller.signal,
    onReady(phrase) {
      const { words } = parseWordCode(phrase);
      attempts = Promise.all([0, 1].map(async index => {
        const { state, request: message } = await startWordGuest(words, roomNumber);
        return { attemptId: Buffer.alloc(16, index).toString('base64url'), state, message };
      }));
    },
  }), /Could not deliver the word invitation/);
  assert.equal(seals, 1);
});
