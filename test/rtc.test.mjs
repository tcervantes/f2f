import assert from 'node:assert/strict';
import test from 'node:test';
import { createInvitation, createPairingSession } from '../src/pair.js';
import { NAME_LIMIT, PeerSession } from '../src/rtc.js';
import { invitationLifetime, maximumSessionLifetime } from '../src/session-limits.js';
import { decodeBase64, random } from '../src/group-wire.js';
import { GroupController } from '../src/group.js';
import { decodeMlsMessage } from '../vendor/ts-mls-1.6.4.mjs';

test('relay provisioning failures leave direct candidates available and preserve seat headers', async t => {
  const session = new PeerSession({ roomId: 'example', token: 'seat', pairingSession: {} });
  const connection = { abort: new AbortController() };
  session.connection = connection;
  const responses = [
    new Response(null, { status: 429 }),
    new Response(null, { status: 503 }),
    Error('Offline'),
    Response.json({ iceServers: [{ urls: 'stun:stun.example.test:3478' }] }),
  ];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/rooms/example/turn');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'Bearer seat');
    assert.equal(init.headers['X-Room-Instance'], session.instance);
    assert.match(session.instance, /^[A-Za-z0-9_-]{43}$/u);
    assert.equal(init.signal, connection.abort.signal);
    const response = responses.shift();
    if (response instanceof Error) throw response;
    return response;
  });
  for (let i = 0; i < 3; i++) assert.deepEqual(await session.relayServers(connection), []);
  assert.deepEqual(await session.relayServers(connection), [{ urls: 'stun:stun.example.test:3478' }]);
});

test('a slow relay request falls back to direct candidates before starting the negotiation deadline', async t => {
  const session = new PeerSession({ roomId: 'example', token: 'seat', pairingSession: {} });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => {
    await new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  let iceServers;
  globalThis.RTCPeerConnection = class extends EventTarget {
    constructor(config) {
      super();
      iceServers = config.iceServers;
    }
    close() {}
  };
  t.after(() => { delete globalThis.RTCPeerConnection; });
  const pendingConnection = session.newConnection('negotiation');
  t.mock.timers.tick(7_999);
  assert.equal(session.connection.abort.signal.aborted, false);
  t.mock.timers.tick(1);
  const connection = await pendingConnection;
  assert.deepEqual(iceServers, []);
  t.mock.timers.tick(19_999);
  assert.equal(session.connection, connection);
  t.mock.timers.tick(1);
  assert.equal(session.connection, null);
});

test('explicit end requests server invalidation and reports buffered commits as undelivered', async t => {
  const session = new PeerSession({ roomId: 'example', token: 'seat', pairingSession: {} });
  const deliveries = [];
  session.addEventListener('delivery', event => deliveries.push(event.detail));
  const id = session.sendCommit('A queued message');
  let deletion;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    deletion = { url, ...init };
    return new Response(null, { status: 204 });
  });
  const instance = session.instance;
  session.close();
  assert.deepEqual(deletion, {
    url: '/api/rooms/example',
    method: 'DELETE',
    headers: { Authorization: 'Bearer seat', 'X-Room-Instance': instance },
    keepalive: true,
  });
  assert.deepEqual(deliveries, [{ id, state: 'pending' }, { id, state: 'undelivered' }]);
  assert.equal(session.state, 'closed');
  assert.throws(() => session.sendCommit('A later message'), /ended/u);
});

test('session limits count drafts separately from commits and preserve cumulative ACK behavior', async () => {
  const sender = new PeerSession({ roomId: 'example', token: 'seat', pairingSession: {} });
  for (let n = 0; n < 60_000; n++) sender.sendDraft(String(n));
  assert.throws(() => sender.sendDraft('One more'), /Live drafts reached/u);
  assert.equal(sender.draft.text, '59999');

  const receiver = new PeerSession({ roomId: 'example', token: 'peer', pairingSession: {} });
  const received = [];
  const connection = {
    verified: true,
    abort: new AbortController(),
    channel: {
      send: raw => {
        const ack = JSON.parse(raw);
        sender.pending.delete(ack.id);
      },
      close() {},
    },
  };
  receiver.connection = connection;
  receiver.addEventListener('commit', event => received.push(event.detail.text));
  let finalFrame;
  for (let sequence = 1; sequence <= 4096; sequence++) {
    const text = String(sequence);
    const id = sender.sendCommit(text);
    finalFrame = sender.pending.get(id);
    await receiver.onFrame(connection, JSON.stringify(finalFrame));
    assert.equal(sender.pending.size, 0);
  }
  await receiver.onFrame(connection, JSON.stringify(finalFrame));
  assert.equal(received.length, 4096);
  assert.deepEqual(received.slice(-2), ['4095', '4096']);
  assert.throws(() => sender.sendCommit('One more'), /Finished messages reached/u);
  await receiver.onFrame(connection, JSON.stringify({ ...finalFrame, sequence: 4097 }));
  assert.equal(receiver.state, 'error');
});

test('draft resync allows identical text and cannot resurrect a finalized revision', async () => {
  const session = new PeerSession({ roomId:'room', token:'seat', pairingSession:{} });
  const connection = { verified:true, channel:{ send() {} } };
  session.connection = connection;
  const drafts = [];
  session.addEventListener('draft', event => drafts.push(event.detail.text));
  const frame = (type, revision, text, extra={}) => session.onFrame(connection, JSON.stringify({type,revision,text,...extra}));
  await frame('draft', 1, 'hello');
  await frame('draft', 1, 'hello');
  await frame('draft', 1, 'changed');
  await frame('commit', 2, 'hello', {sequence:1, id:'first'});
  await frame('draft', 2, 'revived');
  await frame('draft', 3, 'next');
  assert.deepEqual(drafts, ['hello','hello','','next']);
});

test('peer names require authentication and remain fixed when the channel reconnects', async () => {
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: {} });
  session.connection = { verified: false, channel: { send() {} } };
  const names = [];
  session.addEventListener('name', ({ detail }) => names.push(detail.name));
  const frame = name => session.onFrame(session.connection, JSON.stringify({ type: 'name', name }));

  await assert.rejects(frame('Before verification'), /authentication/u);
  session.connection.verified = true;
  for (const invalid of [null, {}, ' ', 'A'.repeat(NAME_LIMIT + 1), 'Name\nSpoofed speaker', 'Name\u2028line']) {
    await frame(invalid);
  }
  assert.deepEqual(names, []);
  await frame('  יעל 👋  ');
  await frame('Another name');
  session.connection = { verified: true, channel: { send() {} } };
  await frame('Name on replacement channel');
  assert.deepEqual(names, ['יעל 👋']);
  assert.equal(session.remoteName, 'יעל 👋');
});

test('both seats can observe the authoritative expiry without resetting session data', async t => {
  const now = 1_900_000_000_000;
  const serverNow = now + 60_000;
  const expiresAt = serverNow + 360_000;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  t.mock.method(performance, 'now', () => Date.now() - now);
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: { role: 'answerer' } });
  const updates = [];
  session.addEventListener('room-expiry', ({ detail }) => updates.push(detail));
  session.wasConnected = true;
  const state = message => session.onSignal(JSON.stringify(message));
  await state({ type: 'ready', seat: 'guest', expiresAt, serverNow, roomExtension: false });
  assert.equal(session.remainingRoomTime, 360_000);
  assert.equal(session.canExtendRoom, false);

  t.mock.timers.tick(60_000);
  assert.deepEqual(updates.at(-1), { expiresAt, warning: true, canExtend: false, extended: false });
  await state({ type: 'peer-joined', roomExtension: true });
  assert.equal(session.canExtendRoom, true);

  const commit = session.sendCommit('Pending');
  session.sendDraft('Still composing');
  const nextExpiry = expiresAt + 1_500_000;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/rooms/room/extend');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'Bearer seat');
    assert.equal(init.headers['X-Room-Instance'], session.instance);
    assert.deepEqual(JSON.parse(init.body), { expiresAt });
    await state({ type: 'room-extended', expiresAt: nextExpiry, serverNow: serverNow + 60_000 });
    throw Error('Response interrupted');
  });
  assert.equal(await session.extendRoom(), nextExpiry);
  assert.deepEqual(updates.at(-1), { expiresAt: nextExpiry, warning: false, canExtend: false, extended: true });
  await state({ type: 'ready', seat: 'guest', expiresAt, serverNow, roomExtension: true });
  assert.equal(session.expiresAt, nextExpiry);
  assert.equal(session.pending.get(commit).text, 'Pending');
  assert.equal(session.draft.text, 'Still composing');
});

test('pair reconnect and expiry sync cannot move the original session ceiling', async t => {
  const started = 1_900_000_000_000;
  let wall = started;
  let elapsed = 0;
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => elapsed);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: { role: 'answerer' } });
  const signal = frame => session.onSignal(JSON.stringify(frame));
  const ready = { type: 'ready', seat: 'guest', roomExtension: true, joinDeadline: started + invitationLifetime,
    serverNow: started, expiresAt: started + 30 * 60_000 };
  const ceiling = started + maximumSessionLifetime;
  await signal(ready);
  assert.equal(session.roomExpiryLimit, ceiling);
  await signal({ ...ready, joinDeadline: ceiling + invitationLifetime, expiresAt: ceiling + 1 });
  session.updateRoomExpiry(ceiling + 1, started, true);
  await signal({ type: 'room-extended', expiresAt: ceiling + 1, serverNow: started });
  assert.equal(session.expiresAt, ready.expiresAt);
  await signal({ type: 'room-extended', expiresAt: ceiling, serverNow: started });
  assert.equal(session.expiresAt, ceiling);
  session.wasConnected = true;
  wall = ceiling - 1;
  elapsed = maximumSessionLifetime - 1;
  assert.equal(session.canExtendRoom, false);
  const sync = t.mock.method(globalThis, 'fetch', async () => Response.json({ expiresAt: ceiling + 60_000, serverNow: ceiling }));
  // A sleep/wake gap can advance wall time without advancing the monotonic clock.
  wall = ceiling;
  assert.equal(session.checkExpiry(), true);
  assert.equal(session.state, 'expired');
  assert.equal(sync.mock.callCount(), 0);
});

test('a session waking past its former deadline checks the bound room before expiring', async t => {
  const now = 1_900_000_000_000;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: {} });
  const expiresAt = now + 1_000;
  const nextExpiry = now + 1_800_000;
  session.roomExtension = true;
  session.updateRoomExpiry(expiresAt, now);
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, '/api/rooms/room/status');
    assert.equal(init.headers['X-Room-Instance'], session.instance);
    return Response.json({ expiresAt: nextExpiry, serverNow: Date.now() });
  });
  t.mock.timers.setTime(now + 10_000);
  session.scheduleRoomExpiry();
  assert.equal(session.abort.signal.aborted, false);
  await new Promise(resolve => session.addEventListener('room-expiry', resolve, { once: true }));
  assert.equal(session.expiresAt, nextExpiry);

  globalThis.fetch.mock.mockImplementation(async () => new Response(null, { status: 404 }));
  t.mock.timers.setTime(nextExpiry);
  const ended = new Promise(resolve => session.addEventListener('status', resolve, { once: true }));
  session.scheduleRoomExpiry();
  assert.equal((await ended).detail.state, 'expired');
});

test('an extension interrupted by clock changes reconciles fresh room status', async t => {
  const now = 1_900_000_000_000;
  const previous = now + 60_000;
  const extended = previous + 1_500_000;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  t.mock.method(performance, 'now', () => 0);
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: {} });
  session.roomExtension = true;
  session.wasConnected = true;
  session.updateRoomExpiry(previous, now);
  let statuses = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/extend')) {
      t.mock.timers.setTime(now + 15_000);
      return Response.json({ expiresAt: extended, serverNow: now + 100 });
    }
    assert.equal(url, '/api/rooms/room/status');
    assert.equal(session.expiresAt, previous);
    if (++statuses === 1) {
      t.mock.timers.setTime(now + 25_000);
      return new Response(null, { status: 404 });
    }
    return Response.json({ expiresAt: extended, serverNow: Date.now() });
  });
  assert.equal(await session.extendRoom(), extended);
  assert.equal(statuses, 2);
  assert.equal(session.roomServerTime, now + 25_000);
});

test('a lost extension response reconciles without a signaling notification', async t => {
  const now = 1_900_000_000_000;
  const previous = now + 60_000;
  const extended = previous + 1_500_000;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  t.mock.method(performance, 'now', () => 0);
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: {} });
  session.roomExtension = true;
  session.wasConnected = true;
  session.updateRoomExpiry(previous, now);
  let expiresAt = previous;
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    if (url.endsWith('/extend')) {
      expiresAt = extended;
      throw new Error('Lost the response');
    }
    return Response.json({ expiresAt, serverNow: now });
  });
  assert.equal(await session.extendRoom(), extended);
  assert.deepEqual(requests, ['/api/rooms/room/extend', '/api/rooms/room/status']);
});

test('application data waits for authoritative confirmation at the cached deadline', async t => {
  const now = 1_900_000_000_000;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  t.mock.method(performance, 'now', () => Date.now() - now);
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: {} });
  const written = [];
  const received = [];
  session.roomExtension = true;
  session.updateRoomExpiry(now + 1_000, now);
  session.connection = {
    verified: true,
    sent: new Set(),
    channel: { readyState: 'open', bufferedAmount: 0, send: raw => written.push(JSON.parse(raw)) },
  };
  session.addEventListener('commit', ({ detail }) => received.push(detail.text));
  let respond;
  t.mock.method(globalThis, 'fetch', () => new Promise(resolve => { respond = resolve; }));
  t.mock.timers.tick(1_000);
  const id = session.sendCommit('Local message');
  session.sendDraft('Local draft');
  const receiving = session.onFrame(session.connection, JSON.stringify({
    type: 'commit', sequence: 1, revision: 1, id: 'remote', text: 'Remote message',
  }));
  await Promise.resolve();
  assert.deepEqual(written, []);
  assert.deepEqual(received, []);
  assert.equal(session.pending.has(id), true);

  respond(Response.json({ expiresAt: now + 1_800_000, serverNow: Date.now() }));
  await receiving;
  assert.deepEqual(received, ['Remote message']);
  assert.deepEqual(written.map(({ type }) => type), ['commit', 'draft', 'ack']);
});

test('an inbound frame waits through a second clock revalidation', async t => {
  const now = 1_900_000_000_000;
  const expiresAt = now + 120_000;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  t.mock.method(performance, 'now', () => 0);
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: {} });
  session.updateRoomExpiry(expiresAt, now);
  const connection = {
    verified: true, sent: new Set(),
    channel: { readyState: 'open', bufferedAmount: 0, send() {} },
  };
  session.connection = connection;
  const received = [];
  const requests = [];
  session.addEventListener('draft', ({ detail }) => received.push(detail.text));
  t.mock.method(globalThis, 'fetch', () => new Promise(resolve => requests.push(resolve)));
  t.mock.timers.setTime(now + 10_000);
  const incoming = session.onFrame(connection, JSON.stringify({ type: 'draft', revision: 1, text: 'remote' }));
  session.addEventListener('room-expiry', () => t.mock.timers.setTime(now + 20_000), { once: true });
  requests[0](Response.json({ expiresAt, serverNow: Date.now() }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.length, 2);
  assert.deepEqual(received, []);
  requests[1](Response.json({ expiresAt, serverNow: Date.now() }));
  await incoming;
  assert.deepEqual(received, ['remote']);
});

for (const type of ['challenge', 'proof']) {
  test(`peer ${type} waits for a fresh deadline after asynchronous authentication`, async t => {
    const now = 1_900_000_000_000;
    const expiresAt = now + 120_000;
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
    t.mock.method(performance, 'now', () => 0);
    const sent = [];
    let authenticate;
    const complete = () => new Promise(resolve => { authenticate = resolve; });
    const session = new PeerSession({
      roomId: 'room', token: 'seat',
      pairingSession: { confirm: complete, verifyConfirmation: complete },
    });
    const connection = {
      challenge: 'local', remoteChallenge: type === 'proof' ? 'remote' : undefined,
      verified: false, sent: new Set(), abort: new AbortController(),
      channel: {
        readyState: 'open', bufferedAmount: 0, send: frame => sent.push(JSON.parse(frame)), close() {},
      },
    };
    session.connection = connection;
    session.updateRoomExpiry(expiresAt, now);
    let respond;
    t.mock.method(globalThis, 'fetch', () => new Promise(resolve => { respond = resolve; }));
    const authenticating = session.onFrame(connection, JSON.stringify({ type, challenge: 'remote', tag: 'proof' }));
    t.mock.timers.setTime(now + 10_000);
    authenticate(type === 'proof' ? true : 'proof');
    await Promise.resolve();
    assert.equal(connection.verified, false);
    assert.notEqual(session.state, 'connected');
    assert.deepEqual(sent, []);
    respond(type === 'challenge'
      ? Response.json({ expiresAt, serverNow: Date.now() })
      : new Response(null, { status: 404 }));
    await authenticating;
    assert.equal(connection.verified, false);
    if (type === 'challenge') assert.deepEqual(sent, [{ type: 'proof', tag: 'proof' }]);
    else {
      assert.deepEqual(sent, []);
      assert.equal(session.state, 'expired');
    }
  });
}

test('a clock discontinuity gates pair and group frames and fails closed without confirmation', async t => {
  const now = 1_900_000_000_000;
  let monotonic = 0;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  t.mock.method(performance, 'now', () => monotonic);
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: {} });
  const sent = [];
  const received = [];
  const connection = {
    verified: true,
    abort: new AbortController(),
    sent: new Set(),
    channel: { readyState: 'open', bufferedAmount: 0, send: raw => sent.push(raw), close() {} },
  };
  session.connection = connection;
  session.addEventListener('draft', ({ detail }) => received.push(detail.text));
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  session.updateRoomExpiry(now + 120_000, now);
  monotonic = 1_000;
  t.mock.timers.setTime(now - 60_000);
  assert.equal(session.roomServerTime, now + 1_000);
  assert.equal(session.remainingRoomTime, 119_000);
  session.sendDraft('held locally');
  const incoming = session.onFrame(connection, JSON.stringify({ type: 'draft', revision: 1, text: 'held remotely' }));
  assert.equal(session.groupControlReady, false);
  assert.throws(() => session.sendGroupControl({}), /unavailable/u);
  assert.equal(request.mock.callCount(), 1);
  assert.deepEqual(sent, []);
  assert.deepEqual(received, []);

  monotonic += 5_000;
  t.mock.timers.tick(5_000);
  await incoming;
  assert.equal(session.state, 'expired');
  assert.deepEqual(received, []);
});

test('relay renewal retries temporary issuance failure and skips a verified direct route', async t => {
  const now = 1_900_000_000_000;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  const priorExpiry = now + 60_000;
  const newExpiry = now + 1_800_000;
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: {} });
  t.mock.method(globalThis, 'fetch', async () => ++requests === 1
    ? new Response(null, { status: 429 })
    : Response.json({ iceServers: [{ urls: 'turn:relay.example.test', username: 'fresh' }] }));
  let requests = 0;
  const sent = [];
  const configs = [];
  const connection = {
    id: 'existing',
    verified: true,
    route: 'direct',
    relayExpiresAt: priorExpiry,
    abort: new AbortController(),
    pc: {
      getConfiguration: () => ({}),
      setConfiguration: config => configs.push(config),
      createOffer: async ({ iceRestart }) => {
        assert.equal(iceRestart, true);
        return { type: 'offer', sdp: 'renewal' };
      },
      setLocalDescription: async () => {},
    },
  };
  session.connection = connection;
  session.socket = { readyState: WebSocket.OPEN };
  t.mock.method(session, 'sendSignal', async (type, payload) => {
    sent.push({ type, payload });
    return true;
  });
  session.roomExtension = true;
  session.peerPresent = true;
  session.seat = 'host';
  session.updateRoomExpiry(priorExpiry, now);
  session.updateRoomExpiry(newExpiry, now);
  assert.equal(requests, 0);

  connection.route = 'relay';
  session.restartRelay();
  await new Promise(setImmediate);
  assert.equal(requests, 1);
  assert.deepEqual(sent, []);
  assert.equal(connection.relayExpiresAt, priorExpiry);
  t.mock.timers.tick(500);
  await new Promise(setImmediate);
  assert.equal(requests, 2);
  assert.equal(configs[0].iceServers[0].username, 'fresh');
  assert.deepEqual(sent, [{
    type: 'renew-offer', payload: { negotiation: 'existing', sdp: 'renewal', expiresAt: newExpiry, attempt: 2 },
  }]);
});

test('relay renewal accepts increasing attempts independently for each deadline', async t => {
  const socket = { readyState: WebSocket.OPEN };
  const negotiation = 'existing';
  let received;
  const pairingSession = {
    open: async () => ({ type: 'renew-offer', payload: received }),
    verifyContinuity: async () => true,
  };
  const guest = new PeerSession({ roomId: 'room', token: 'seat', pairingSession });
  const offers = [];
  guest.socket = socket;
  guest.roomExtension = true;
  guest.seat = 'guest';
  guest.connection = {
    id: negotiation,
    verified: true,
    pc: {
      setRemoteDescription: async ({ sdp }) => { offers.push(sdp); },
      createAnswer: async () => ({ type: 'answer', sdp: 'answer' }),
    },
  };
  t.mock.method(guest, 'refreshRelayConfiguration', async () => true);
  t.mock.method(guest, 'publishDescription', async () => true);
  const signal = async (attempt, sdp) => {
    received = { negotiation, attempt, sdp, expiresAt: guest.expiresAt };
    await guest.onSignal('{"type":"signal"}', socket);
  };

  guest.expiresAt = Date.now() + 60_000;
  await signal(2, 'first accepted offer');
  await signal(2, 'repeat');
  await signal(1, 'older attempt');
  await signal(5, 'outside retry limit');
  await signal(3, 'next accepted offer');
  guest.expiresAt += 1_500_000;
  await signal(1, 'new deadline');
  assert.deepEqual(offers, ['first accepted offer', 'next accepted offer', 'new deadline']);
});

function renewalFixture(t, seat) {
  const now = 1_900_000_000_000;
  const previous = now + 1_000;
  const expiresAt = now + 120_000;
  const nextExpiry = now + 240_000;
  const negotiation = 'verified-negotiation';
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  t.mock.method(performance, 'now', () => Date.now() - now);
  const sent = [];
  const verified = [];
  const actions = [];
  const paused = new Map();
  const original = { iceServers: [{ urls: 'turn:relay.example.test', username: 'original' }] };
  const fresh = { iceServers: [{ urls: 'turn:relay.example.test', username: 'renewed' }] };
  const pause = stage => {
    const { promise, resolve } = Promise.withResolvers();
    const started = Promise.withResolvers();
    paused.set(stage, { promise, start: started.resolve });
    return { started: started.promise, release: resolve };
  };
  const step = async stage => {
    actions.push(stage);
    const gate = paused.get(stage);
    if (!gate) return;
    paused.delete(stage);
    gate.start();
    await gate.promise;
  };
  const pairingSession = {
    async open(envelope) {
      await step('open signal');
      return envelope.opened;
    },
    async verifyContinuity(_key, tuple, tag) {
      verified.push(tuple);
      await step('verify proof');
      return tag === JSON.stringify(tuple);
    },
    async authenticateContinuity(_key, tuple) {
      await step('sign ' + tuple[1]);
      return JSON.stringify(tuple);
    },
    async seal(type, payload) {
      await step('seal ' + type);
      return { type, payload };
    },
  };
  const session = new PeerSession({ roomId: 'room', token: 'seat', pairingSession });
  let configuration = original;
  const pc = {
    signalingState: 'stable',
    getConfiguration: () => configuration,
    setConfiguration(value) {
      actions.push('configure ' + value.iceServers[0].username);
      configuration = value;
    },
    async createOffer({ iceRestart }) {
      assert.equal(iceRestart, true);
      await step('create offer');
      return { type: 'offer', sdp: 'local offer' };
    },
    async createAnswer() {
      await step('create answer');
      return { type: 'answer', sdp: 'local answer' };
    },
    async setLocalDescription({ type }) {
      await step('local ' + type);
      this.signalingState = type === 'offer' ? 'have-local-offer' : 'stable';
    },
    async setRemoteDescription({ type }) {
      await step('remote ' + type);
      this.signalingState = type === 'offer' ? 'have-remote-offer' : 'stable';
    },
    close() { actions.push('close'); },
  };
  const connection = {
    id: negotiation, pc, verified: true, route: 'relay', relayExpiresAt: previous,
    abort: new AbortController(), sent: new Set(),
    channel: { readyState: 'open', bufferedAmount: 0, send() {}, close() {} },
  };
  const socket = { readyState: WebSocket.OPEN, send: raw => sent.push(JSON.parse(raw)), close() {} };
  session.connection = connection;
  session.socket = socket;
  session.roomExtension = true;
  session.peerPresent = true;
  session.seat = seat;
  session.updateRoomExpiry(expiresAt, now);
  let statusResponse;
  const statusStarted = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/status')) {
      statusResponse = Promise.withResolvers();
      statusStarted.resolve();
      return statusResponse.promise;
    }
    assert.match(url, /\/turn$/u);
    await step('TURN response');
    return { ok: true, async json() { await step('TURN body'); return fresh; } };
  });
  const signal = (type, deadline = expiresAt, attempt = 1, proofAttempt = attempt) => {
    const sdp = type === 'renew-retry' ? undefined : 'peer ' + type.slice(6);
    const continuityTag = JSON.stringify(['relay renewal', type, negotiation, deadline, proofAttempt, sdp ?? null]);
    return session.onSignal(JSON.stringify({
      type: 'signal', opened: { type, payload: { negotiation, expiresAt: deadline, attempt, sdp, continuityTag } },
    }), session.socket);
  };
  return {
    actions, connection, expiresAt, negotiation, nextExpiry, now, pause, sent, session, signal, socket, verified,
    statusStarted: statusStarted.promise, respond: response => statusResponse.resolve(response),
  };
}

for (const stage of ['TURN response', 'TURN body', 'create offer', 'local offer', 'sign renew-offer', 'seal renew-offer']) {
  test(`a newer deadline supersedes a host renewal during ${stage}`, async t => {
    const { actions, connection, expiresAt, negotiation, nextExpiry, now, pause, sent, session, signal } = renewalFixture(t, 'host');
    const gate = pause(stage);
    session.restartRelay();
    await gate.started;
    session.updateRoomExpiry(nextExpiry, now);
    gate.release();
    await new Promise(setImmediate);

    assert.deepEqual(sent.map(({ type, payload }) => [type, payload.expiresAt, payload.attempt]), [
      ['renew-offer', nextExpiry, 1],
    ]);
    assert.deepEqual(JSON.parse(sent[0].payload.continuityTag), [
      'relay renewal', 'renew-offer', negotiation, nextExpiry, 1, 'local offer',
    ]);
    assert.equal(actions.filter(action => action === 'local rollback').length,
      ['local offer', 'sign renew-offer', 'seal renew-offer'].includes(stage) ? 1 : 0);
    assert.equal(actions.filter(action => action === 'configure original').length,
      ['TURN response', 'TURN body'].includes(stage) ? 0 : 1);
    await signal('renew-answer', expiresAt);
    assert.equal(actions.includes('remote answer'), false);
    await signal('renew-answer', nextExpiry);
    assert.equal(actions.includes('remote answer'), true);
    assert.equal(connection.relayExpiresAt, nextExpiry);
    assert.equal(session.connection, connection);
  });
}

for (const stage of ['open signal', 'verify proof', 'TURN response', 'TURN body', 'remote offer', 'create answer',
  'local answer', 'sign renew-answer', 'seal renew-answer']) {
  test(`a newer deadline supersedes a guest renewal during ${stage}`, async t => {
    const { actions, connection, expiresAt, negotiation, nextExpiry, now, pause, sent, session, signal, verified } = renewalFixture(t, 'guest');
    const gate = pause(stage);
    const incoming = signal('renew-offer');
    await gate.started;
    session.updateRoomExpiry(nextExpiry, now);
    gate.release();
    await incoming;

    assert.deepEqual(sent, []);
    assert.equal(actions.filter(action => action === 'remote rollback').length,
      ['remote offer', 'create answer'].includes(stage) ? 1 : 0);
    if (['local answer', 'sign renew-answer', 'seal renew-answer'].includes(stage)) {
      assert.equal(session.connection, null);
      assert.equal(session.state, 'reconnecting');
      assert.equal(actions.includes('close'), true);
    } else {
      assert.equal(session.connection, connection);
      await signal('renew-offer', nextExpiry);
      assert.deepEqual(sent.map(({ type, payload }) => [type, payload.expiresAt, payload.attempt]), [
        ['renew-answer', nextExpiry, 1],
      ]);
      assert.deepEqual(JSON.parse(sent[0].payload.continuityTag), [
        'relay renewal', 'renew-answer', negotiation, nextExpiry, 1, 'local answer',
      ]);
    }
    if (stage !== 'open signal') assert.deepEqual(verified[0], [
      'relay renewal', 'renew-offer', negotiation, expiresAt, 1, 'peer offer',
    ]);
  });
}

test('a stale socket cannot complete a host renewal and the same deadline advances the attempt', async t => {
  const { actions, connection, expiresAt, pause, sent, session, signal, socket } = renewalFixture(t, 'host');
  const gate = pause('seal renew-offer');
  session.restartRelay();
  await gate.started;
  session.socket = { ...socket };
  gate.release();
  await new Promise(setImmediate);
  assert.equal(actions.filter(action => action === 'local rollback').length, 1);
  assert.deepEqual(sent.map(({ payload }) => payload.attempt), [2]);
  await signal('renew-answer', expiresAt, 1);
  await signal('renew-answer', expiresAt, 2, 1);
  assert.equal(actions.includes('remote answer'), false);
  await signal('renew-answer', expiresAt, 2);
  assert.equal(actions.includes('remote answer'), true);
  assert.equal(connection.relayExpiresAt, expiresAt);
});

for (const type of ['renew-answer', 'renew-retry']) {
  test(`a host ignores ${type} whose proof completes after its renewal was superseded`, async t => {
    const { actions, connection, expiresAt, nextExpiry, now, pause, sent, session, signal } = renewalFixture(t, 'host');
    session.restartRelay();
    await new Promise(setImmediate);
    const gate = pause('verify proof');
    const incoming = signal(type);
    await gate.started;
    session.updateRoomExpiry(nextExpiry, now);
    await new Promise(setImmediate);
    gate.release();
    await incoming;
    assert.deepEqual(sent.map(({ payload }) => [payload.expiresAt, payload.attempt]), [[expiresAt, 1], [nextExpiry, 1]]);
    assert.equal(actions.includes('remote answer'), false);
    assert.equal(actions.filter(action => action === 'local rollback').length, 1);
    await signal('renew-answer', nextExpiry);
    assert.equal(connection.relayExpiresAt, nextExpiry);
  });
}

test('relay renewal pauses at the cached deadline and resumes from authoritative status', async t => {
  const { actions, connection, expiresAt, nextExpiry, pause, respond, sent, session, signal, statusStarted } = renewalFixture(t, 'host');
  const gate = pause('seal renew-offer');
  session.restartRelay();
  await gate.started;
  t.mock.timers.setTime(expiresAt);
  gate.release();
  await statusStarted;
  await new Promise(setImmediate);
  assert.equal(session.connection, connection);
  assert.equal(actions.includes('local rollback'), true);
  assert.deepEqual(sent, []);
  respond(Response.json({ expiresAt: nextExpiry, serverNow: Date.now() }));
  await new Promise(setImmediate);
  assert.deepEqual(sent.map(({ payload }) => [payload.expiresAt, payload.attempt]), [[nextExpiry, 1]]);
  await signal('renew-answer', nextExpiry);
  assert.equal(connection.relayExpiresAt, nextExpiry);
});

test('rolled back trickle ICE is withheld while valid committed candidates can use a fresh socket', async t => {
  const { connection, negotiation, nextExpiry, now, pause, sent, session, signal } = renewalFixture(t, 'host');
  const pc = Object.assign(new EventTarget(), connection.pc);
  let offerNumber = 0;
  pc.createOffer = async options => ({
    ...await connection.pc.createOffer(options), sdp: `a=ice-ufrag:generation-${++offerNumber}\r\n`,
  });
  const OriginalPeerConnection = globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection = class { constructor() { return pc; } };
  t.after(() => { globalThis.RTCPeerConnection = OriginalPeerConnection; });
  const current = await session.newConnection(negotiation);
  Object.assign(current, { ...connection, pc, candidates: null });
  const candidate = usernameFragment => pc.dispatchEvent(Object.assign(new Event('icecandidate'), {
    candidate: { toJSON: () => ({ usernameFragment }) },
  }));

  session.restartRelay();
  await new Promise(setImmediate);
  await signal('renew-answer');
  const replacement = [];
  session.socket = { ...session.socket, send: raw => replacement.push(JSON.parse(raw)) };
  candidate('generation-1');
  await session.outgoing;
  assert.deepEqual(replacement.map(({ payload }) => payload.candidate.usernameFragment), ['generation-1']);

  const gate = pause('seal renew-offer');
  session.updateRoomExpiry(nextExpiry, now);
  await gate.started;
  candidate('generation-2');
  session.socket = { ...session.socket };
  session.peerPresent = false;
  gate.release();
  await new Promise(setImmediate);
  candidate('generation-2');
  candidate('generation-1');
  await session.outgoing;
  assert.deepEqual(sent.map(({ type }) => type), ['renew-offer']);
  assert.deepEqual(replacement.map(({ payload }) => payload.candidate.usernameFragment), ['generation-1', 'generation-1']);
});

test('verified trickle ICE waits for the live deadline and current remote generation', async t => {
  const { connection, expiresAt, negotiation, nextExpiry, pause, respond, session, statusStarted } = renewalFixture(t, 'guest');
  const applied = [];
  connection.pc.remoteDescription = { sdp: 'a=ice-ufrag:current\r\n' };
  connection.pc.addIceCandidate = async ({ usernameFragment }) => { applied.push(usernameFragment); };
  const ice = usernameFragment => session.onSignal(JSON.stringify({
    type: 'signal', opened: { type: 'ice', payload: { negotiation, candidate: { usernameFragment } } },
  }), session.socket);
  const gate = pause('open signal');
  const incoming = ice('current');
  await gate.started;
  t.mock.timers.setTime(expiresAt);
  gate.release();
  await statusStarted;
  await incoming;
  assert.deepEqual(applied, []);
  respond(Response.json({ expiresAt: nextExpiry, serverNow: Date.now() }));
  await new Promise(setImmediate);
  await ice('retired');
  await ice('current');
  assert.deepEqual(applied, ['current']);
});

for (const seat of ['guest', 'host']) {
  test(`${seat} relay renewal cannot hand off or commit after authoritative expiry`, async t => {
    const { actions, connection, expiresAt, pause, respond, sent, session, signal, statusStarted } = renewalFixture(t, seat);
    const gate = pause(seat === 'guest' ? 'seal renew-answer' : 'remote answer');
    if (seat === 'host') {
      session.restartRelay();
      await new Promise(setImmediate);
      assert.deepEqual(sent.map(({ type }) => type), ['renew-offer']);
    }
    const incoming = signal(seat === 'guest' ? 'renew-offer' : 'renew-answer');
    await gate.started;
    t.mock.timers.setTime(expiresAt);
    gate.release();
    await statusStarted;
    assert.equal(session.connection, connection);
    respond(new Response(null, { status: 404 }));
    await incoming;
    assert.equal(session.state, 'expired');
    assert.equal(session.connection, null);
    assert.notEqual(connection.relayExpiresAt, expiresAt);
    assert.equal(actions.includes('close'), true);
    assert.deepEqual(sent.map(({ type }) => type), seat === 'guest' ? [] : ['renew-offer']);
  });
}

test('an established room refreshes stale signaling after negotiation exhaustion without discarding text', t => {
  const now = 1_900_000_000_000;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
  const session = new PeerSession({ roomId: 'room', token: 'token', pairingSession: {} });
  session.wasConnected = true;
  session.seat = 'guest';
  session.peerPresent = true;
  session.lastNegotiation = 'previous-offer';
  session.updateRoomExpiry(now + 1_800_000, now);
  const id = session.sendCommit('Awaiting acknowledgment');
  session.sendDraft('Holding this text');
  const refresh = t.mock.method(session, 'refreshSignaling', () => {});

  for (const elapsed of [500, 1_000, 1_500, 2_000, 2_500, 3_000, 3_500, 4_000]) {
    if (!session.peerTimer) session.recoverConnection();
    t.mock.timers.tick(elapsed);
  }
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(session.abort.signal.aborted, false);
  assert.equal(session.state, 'reconnecting');
  assert.equal(session.expiresAt, now + 1_800_000);
  assert.equal(session.pending.get(id).text, 'Awaiting acknowledgment');
  assert.equal(session.draft.text, 'Holding this text');

  session.hiddenSince = Date.now() - 10_000;
  session.resumeFromBackground();
  assert.equal(refresh.mock.callCount(), 2);
  assert.equal(session.peerRetries, 0);
});

test('a signaling close without a browser close event reconnects despite lingering seat conflicts', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const session = new PeerSession({ roomId: 'room', token: 'token', pairingSession: {} });
  session.wasConnected = true;
  session.seat = 'guest';
  const sockets = [];
  const globals = {
    location: { href: 'https://room.example.test/' },
    WebSocket: class extends EventTarget {
      constructor(url) {
        super();
        this.attempt = Number(url.searchParams.get('connectionAttempt'));
        sockets.push(this);
      }
      close() {}
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => saved ? Object.defineProperty(globalThis, key, saved) : delete globalThis[key]);
  }

  session.connectSocket();
  session.refreshSignaling();
  t.mock.timers.tick(1_500);
  assert.equal(session.socket, null);
  t.mock.timers.tick(500);
  assert.equal(sockets.length, 2);
  for (const elapsed of [1_000, 2_000, 4_000, 8_000, 8_000, 8_000, 8_000, 30_000]) {
    session.socket.dispatchEvent(Object.assign(new Event('close'), { code: 4409 }));
    t.mock.timers.tick(elapsed);
  }
  assert.equal(sockets.length, 10);
  assert.deepEqual(sockets.map(({ attempt }) => attempt), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(session.abort.signal.aborted, false);
  assert.equal(session.state, 'reconnecting');
});

test('a claimed invitation gives the guest a distinct message and stops reconnecting', t => {
  t.mock.method(globalThis, 'WebSocket', class extends EventTarget {
    close() {}
  });
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { value: { href: 'https://room.example.test/' }, configurable: true });
  t.after(() => previousLocation ? Object.defineProperty(globalThis, 'location', previousLocation) : delete globalThis.location);
  const session = new PeerSession({ roomId: 'room', token: 'token', pairingSession: { role: 'answerer' } });
  const statuses = [];
  session.addEventListener('status', ({ detail }) => statuses.push(detail));
  session.connectSocket();
  session.socket.dispatchEvent(Object.assign(new Event('close'), { code: 4411 }));
  assert.equal(session.abort.signal.aborted, true);
  assert.equal(statuses.at(-1).state, 'error');
  assert.match(statuses.at(-1).message, /already claimed this invitation/i);
});

test('a relay assignment must match the local role on the first connection and on reconnect', async () => {
  const invitation = await createInvitation();
  const now = Date.now();
  for (const [role, seat, otherSeat] of [['offerer', 'host', 'guest'], ['answerer', 'guest', 'host']]) {
    const pairingSession = await createPairingSession(invitation, role);
    for (const reconnect of [false, true]) {
      const peer = new PeerSession({ roomId: invitation.room, token: 'seat', pairingSession });
      const ready = assignedSeat => peer.onSignal(JSON.stringify({
        type: 'ready', seat: assignedSeat, expiresAt: now + 60_000, serverNow: now,
      }));
      if (reconnect) {
        await ready(seat);
        assert.equal(peer.seat, seat);
      }
      await ready(otherSeat);
      assert.equal(peer.abort.signal.aborted, true);
      assert.equal(peer.state, 'error');
      assert.equal(peer.seat, reconnect ? seat : undefined);
    }
  }
});

test('relay presence and unverified handshake delays do not retire a host invitation', async t => {
  const now = Date.now();
  const peer = new PeerSession({ roomId: 'room', token: 'seat', pairingSession: { role: 'offerer' } });
  t.after(() => peer.finish('error'));
  const admission = t.mock.fn();
  peer.addEventListener('peer-admitted', admission);
  t.mock.method(peer, 'initiateConnection', async () => {});
  const refresh = t.mock.method(peer, 'refreshSignaling', () => {});
  await peer.onSignal(JSON.stringify({
    type: 'ready', seat: 'host', expiresAt: now + 60_000, serverNow: now, peerPresent: true,
  }));
  await peer.onSignal(JSON.stringify({ type: 'peer-joined' }));
  assert.equal(admission.mock.callCount(), 0);
  assert.equal(peer.groupControlReady, false);
  peer.peerRetries = 8;
  peer.recoverConnection();
  assert.equal(refresh.mock.callCount(), 1);
  assert.equal(peer.abort.signal.aborted, false);
});

test('the host recovers when the authenticated guest repeatedly asks about a missed negotiation', async () => {
  const opened = { type: 'restart', payload: { negotiation: 'missed-offer' } };
  const session = new PeerSession({ roomId: 'room', token: 'token', pairingSession: { open: async () => opened } });
  session.seat = 'host';
  session.socket = {};
  const connection = { id: 'host-offer', verified: true };
  session.connection = connection;
  const seen = [];
  session.recoverConnection = current => seen.push(current);
  const raw = JSON.stringify({ type: 'signal' });
  await session.onSignal(raw, session.socket);
  assert.deepEqual(seen, []);
  await session.onSignal(raw, session.socket);
  assert.deepEqual(seen, [connection]);
});

test('a newer authenticated full offer puts the guest into reconnecting and supersedes delayed offers', async t => {
  const invitation = await createInvitation();
  const [host, guest] = await Promise.all([
    createPairingSession(invitation, 'offerer'),
    createPairingSession(invitation, 'answerer'),
  ]);
  const session = new PeerSession({ roomId: invitation.room, token: 'seat', pairingSession: guest });
  session.seat = 'guest';
  session.wasConnected = true;
  session.socket = { readyState: WebSocket.OPEN };
  session.expiresAt = Date.now() + 60_000;
  const states = [];
  session.addEventListener('status', ({ detail: { state } }) => {
    states.push(state);
    assert.equal(session.groupControlChannel, null);
  });
  const prior = { id: 'previous', verified: true, abort: new AbortController() };
  session.connection = prior;
  const negotiations = [];
  const incomingCandidates = [];
  t.mock.method(session, 'newConnection', async id => {
    negotiations.push(id);
    const pc = {
      async setRemoteDescription(description) { this.remoteDescription = description; },
      async createAnswer() { return { type: 'answer', sdp: 'guest answer' }; },
      async addIceCandidate(candidate) { incomingCandidates.push(candidate); },
    };
    return (session.connection = { id, pc, verified: false });
  });
  t.mock.method(session, 'publishDescription', async () => {});
  const oldOffer = await host.seal('offer', { negotiation: 'old', sdp: 'old offer' });
  const currentCandidate = await host.seal('ice', { negotiation: 'new', candidate: 'current ICE' });
  const newOffer = await host.seal('offer', { negotiation: 'new', sdp: 'new offer' });
  await session.onSignal(JSON.stringify(newOffer), session.socket);
  assert.deepEqual(states, ['reconnecting']);
  assert.equal(prior.abort.signal.aborted, true);
  const current = session.connection;
  current.verified = true;
  await session.onSignal(JSON.stringify(oldOffer), session.socket);
  await session.onSignal(JSON.stringify(currentCandidate), session.socket);
  assert.equal(session.connection, current);
  assert.deepEqual(negotiations, ['new']);
  assert.deepEqual(incomingCandidates, ['current ICE']);
});

test('group bootstrap sends only authenticated control and does not expose pair text', async () => {
  const peer = new PeerSession({ roomId: 'group-bootstrap', token: 'seat', pairingSession: {}, bootstrapOnly: true });
  const outgoing = [];
  const events = [];
  const channel = { readyState: 'open', bufferedAmount: 0, send: raw => outgoing.push(JSON.parse(raw)) };
  const connection = { verified: false, channel, sent: new Set() };
  peer.connection = connection;
  peer.expiresAt = Date.now() + 60_000;
  peer.addEventListener('draft', event => events.push(event.detail));
  peer.addEventListener('commit', event => events.push(event.detail));
  peer.addEventListener('name', event => events.push(event.detail));
  peer.addEventListener('group-control', event => events.push(event.detail));
  const control = { type: 'roster' };
  assert.equal(peer.groupControlChannel, null);
  assert.throws(() => peer.sendGroupControl(control), /verified/u);
  await assert.rejects(peer.onFrame(connection, JSON.stringify({ type: 'group-control', control })), /authentication/u);
  connection.verified = true;
  assert.equal(peer.groupControlChannel, channel);
  assert.throws(() => peer.sendDraft('local text'), /paused/u);
  assert.throws(() => peer.sendCommit('local text'), /paused/u);
  for (const type of ['name', 'draft', 'commit']) {
    await peer.onFrame(connection, JSON.stringify({ type, name: 'Name', text: 'secret', revision: 1, id: 'x', sequence: 1 }));
  }
  assert.deepEqual(outgoing, []);
  assert.deepEqual(events, []);
  peer.sendGroupControl(control);
  await peer.onFrame(connection, JSON.stringify(outgoing[0]));
  assert.deepEqual(events, [control]);
  const replacement = { ...channel };
  peer.connection = { ...connection, channel: replacement, verified: false };
  assert.equal(peer.groupControlChannel, null);
  peer.connection.verified = true;
  assert.equal(peer.groupControlChannel, replacement);
});

test('pair cutover freezes drafts and republishes the retained draft on return', async () => {
  const peer = new PeerSession({ roomId: 'pair', token: 'seat', pairingSession: {} });
  const frames = [];
  const connection = {
    verified: true,
    channel: { readyState: 'open', bufferedAmount: 0, send: raw => frames.push(JSON.parse(raw)) },
    sent: new Set(),
  };
  peer.connection = connection;
  peer.sendDraft('old private draft');
  frames.length = 0;
  peer.freezeGroup();
  assert.throws(() => peer.sendDraft('another draft'), /paused/u);
  assert.throws(() => peer.sendCommit('another message'), /paused/u);
  await peer.onFrame(connection, JSON.stringify({ type: 'commit', text: 'last private', revision: 1, id: 'x', sequence: 1 }));
  assert.deepEqual(frames, [{ type: 'ack', id: 'x' }]);
  peer.resumePair();
  assert.deepEqual(frames[1], { type: 'draft', text: 'old private draft', revision: 1 });
});

class MemoryDataChannel extends EventTarget {
  ordered = true;
  readyState = 'connecting';
  bufferedAmount = 0;
  wire = [];

  open() {
    this.readyState = 'open';
    this.dispatchEvent(new Event('open'));
  }

  send(raw) {
    if (raw.length > this.maxMessageSize) throw new Error('SCTP message exceeds the negotiated size');
    this.wire.push(raw);
    const data = this.transform ? this.transform(raw) : raw;
    if (data) this.peer.dispatchEvent(new MessageEvent('message', { data }));
  }

  close() {
    this.readyState = 'closed';
  }
}

const once = (target, type) => new Promise(resolve => {
  target.addEventListener(type, event => resolve(event.detail), { once: true });
});

async function protectedPeers(t, purpose, postQuantum = true) {
  const invitation = await createInvitation(purpose, { postQuantum });
  const peers = await Promise.all(['host', 'guest'].map(async (seat, i) => {
    const pairingSession = await createPairingSession(invitation, i ? 'answerer' : 'offerer');
    const session = new PeerSession({
      roomId: invitation.room,
      token: seat,
      pairingSession,
      name: i ? 'Guest name' : 'Host name',
      bootstrapOnly: purpose === 'group',
    });
    session.seat = seat;
    session.expiresAt = Date.now() + 30_000;
    t.after(() => session.finish('error'));
    return session;
  }));
  function connect(configure) {
    const channels = peers.map(() => new MemoryDataChannel());
    channels[0].peer = channels[1];
    channels[1].peer = channels[0];
    const id = crypto.randomUUID();
    const states = peers.map(peer => once(peer, 'status'));
    configure?.(channels);
    peers.forEach((peer, i) => {
      peer.connection = {
        id, sent: new Set(), verified: false, frames: Promise.resolve(), abort: new AbortController(),
        offer: `offer-${id}`, answer: `answer-${id}`,
        pc: { close() {}, sctp: { maxMessageSize: channels[i].maxMessageSize } },
      };
      peer.attachChannel(peer.connection, channels[i]);
      channels[i].readyState = 'open';
    });
    channels.forEach(channel => channel.open());
    return { channels, states };
  }
  return { peers, connect };
}

test('both pair modes resume when the first continuity confirmation is interrupted', { timeout: 10_000 }, async t => {
  for (const postQuantum of [false, true]) {
    const { peers: [host, guest], connect } = await protectedPeers(t, undefined, postQuantum);
    let hostContinuityRecords = 0;
    let interrupted = false;
    const first = connect(([outbound]) => {
      outbound.transform = raw => {
        const { type } = JSON.parse(raw);
        if (type === 'continuity-proof' || (type === 'pq-continuity' && ++hostContinuityRecords === 2)) interrupted = true;
        return interrupted ? null : raw;
      };
    });
    assert.equal((await first.states[0]).state, 'connected');
    assert.equal(interrupted, true);
    assert.equal(guest.groupControlReady, false);
    const guestFrames = first.channels[1].wire.length;
    const id = guest.sendCommit('Wait for peer continuity');
    guest.sendDraft('Draft while waiting');
    assert.equal(first.channels[1].wire.length, guestFrames);
    assert.throws(() => guest.sendGroupControl({ type: 'capable' }), /verified/u);

    host.recoverConnection(host.connection);
    guest.recoverConnection(guest.connection);
    const commit = once(host, 'commit');
    const next = connect();
    assert.deepEqual((await Promise.all(next.states)).map(status => status.state), ['connected', 'connected']);
    assert.deepEqual(await commit, { id, text: 'Wait for peer continuity' });
  }
});

test('PQ pairs encrypt names, drafts, ordered commits, acknowledgments and end across reconnects', { timeout: 10000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t);
  const name = once(guest, 'name');
  const { channels, states } = connect();
  assert.equal(host.groupControlReady, false);
  assert.deepEqual((await Promise.all(states)).map(status => status.state), ['connected', 'connected']);
  assert.equal((await name).name, 'Host name');
  const firstGroup = host.connection.protected.groupId;

  const drafts = [];
  const commits = [];
  const acknowledgments = [];
  guest.addEventListener('draft', ({ detail }) => drafts.push(detail.text));
  guest.addEventListener('commit', ({ detail }) => commits.push(detail.text));
  const delivered = new Promise(resolve => host.addEventListener('delivery', ({ detail }) => {
    if (detail.state === 'delivered' && acknowledgments.push(detail.id) === 2) resolve();
  }));
  host.sendDraft('Sensitive draft');
  const first = host.sendCommit('Sensitive first commit');
  const second = host.sendCommit('Sensitive second commit');
  await delivered;
  assert.deepEqual(acknowledgments, [first, second]);
  assert.ok(drafts.includes('Sensitive draft'));
  assert.deepEqual(commits, ['Sensitive first commit', 'Sensitive second commit']);
  for (const channel of channels) {
    const data = channel.wire.map(raw => JSON.parse(raw));
    assert.deepEqual(data.slice(0, 3).map(frame => frame.type), ['challenge', 'proof', 'pq-key-package']);
    assert.ok(data.slice(data.findIndex(frame => frame.type === 'pq-ready') + 1)
      .every(frame => frame.type === 'pq-continuity' || frame.type === 'pq-data'));
    assert.doesNotMatch(channel.wire.join(''), /Host name|Guest name|Sensitive/);
  }

  host.recoverConnection(host.connection);
  guest.recoverConnection(guest.connection);
  const next = connect();
  assert.deepEqual((await Promise.all(next.states)).map(status => status.state), ['connected', 'connected']);
  assert.notEqual(host.connection.protected.groupId, firstGroup);
  const ended = once(guest, 'status');
  host.finish('closed');
  assert.equal((await ended).state, 'ended');
  assert.equal(JSON.parse(next.channels[0].wire.at(-1)).type, 'pq-data');
});

test('PQ End drops locally queued drafts and commits before the terminal record', { timeout: 10000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t);
  const { channels, states } = connect();
  await Promise.all(states);
  const delivered = [];
  guest.addEventListener('draft', ({ detail }) => delivered.push(detail.text));
  guest.addEventListener('commit', ({ detail }) => delivered.push(detail.text));
  const ended = once(guest, 'status');

  host.sendDraft('unsent local draft');
  host.sendCommit('unsent local commit');
  assert.ok(host.connection.protected.queuedBytes > 0);
  host.finish('closed');

  assert.equal((await ended).state, 'ended');
  assert.deepEqual(delivered, []);
  assert.equal(JSON.parse(channels[0].wire.at(-1)).type, 'pq-data');
});

test('PQ End closes without sending the remainder of a partial record', { timeout: 10000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t, 'group');
  const { channels, states } = connect();
  await Promise.all(states);
  const [wire] = channels;
  const pending = host.connection;
  const received = [];
  guest.addEventListener('group-control', ({ detail }) => received.push(detail));
  wire.transform = raw => {
    assert.equal(JSON.parse(raw).type, 'pq-data');
    host.finish('closed');
    return raw;
  };

  host.sendGroupControl({ type: 'roster', members: 'x'.repeat(24 * 1024) });
  await pending.protected.sent;
  await pending.endSent;

  assert.equal(wire.readyState, 'closed');
  assert.equal(wire.wire.map(JSON.parse).filter(frame => frame.type === 'pq-data').length, 1);
  assert.deepEqual(received, []);
});

test('PQ bootstrap waits for the authenticated cancellation acknowledgment before closing', { timeout: 10_000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t, 'group');
  const { states } = connect();
  await Promise.all(states);
  const coordinator = new GroupController({ groupPqEnabled: true });
  const candidate = new GroupController({ groupPqEnabled: true });
  t.after(() => { coordinator.destroy(); candidate.destroy(); });
  const context = { id: random(16), expiresAt: Date.now() + 20_000 };
  coordinator.bindBootstrap(coordinator.startAttempt(0, context), host);
  candidate.bindBootstrap(candidate.startAttempt(2, context), guest);

  const protectedChannel = host.connection.protected;
  const send = protectedChannel.send;
  const entered = Promise.withResolvers();
  const writable = Promise.withResolvers();
  t.after(writable.resolve);
  protectedChannel.send = async (frame, terminal, canSend) => {
    if (!terminal) {
      entered.resolve();
      await writable.promise;
    }
    return send(frame, terminal, canSend);
  };

  const acknowledgment = once(guest, 'group-control');
  candidate.decline();
  await entered.promise;
  assert.ok(coordinator.candidateCancellation);
  assert.ok(candidate.candidateCancellation);
  assert.equal(host.abort.signal.aborted, false);
  writable.resolve();

  assert.deepEqual(await acknowledgment, { type: 'cancel-ack', id: context.id });
  await Promise.all([coordinator.queue, candidate.queue, protectedChannel.sent]);
  assert.equal(coordinator.candidateCancellation, null);
  assert.equal(candidate.candidateCancellation, null);
  assert.equal(host.abort.signal.aborted, true);
});

test('PQ withdrawal drops unsent admission records and sends cancellation', { timeout: 10_000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t, 'group');
  const { states } = connect();
  await Promise.all(states);
  const candidate = new GroupController({ groupPqEnabled: true });
  t.after(() => candidate.destroy());
  const context = { id: random(16), expiresAt: Date.now() + 20_000 };
  const attempt = candidate.startAttempt(2, context);
  candidate.bindBootstrap(attempt, guest);
  const received = once(host, 'group-control');
  candidate.send(guest, attempt, 'approval', { signature: 'queued synthetic approval' });
  assert.ok(guest.connection.protected.queuedBytes > 0);
  candidate.decline();
  assert.deepEqual(await received, { type: 'cancel', id: context.id });
});

test('PQ bootstrap withholds cancellation acknowledgment that becomes expired before handoff', { timeout: 10_000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t, 'group');
  const { states } = connect();
  await Promise.all(states);
  const coordinator = new GroupController({ groupPqEnabled: true });
  t.after(() => coordinator.destroy());
  let now = Date.now();
  const id = random(16);
  const attempt = coordinator.startAttempt(0, { id, expiresAt: now + 20_000 });
  attempt.clock = { get now() { return now; } };
  coordinator.bindBootstrap(attempt, host);

  const protectedChannel = host.connection.protected;
  const send = protectedChannel.send;
  const entered = Promise.withResolvers();
  const writable = Promise.withResolvers();
  t.after(writable.resolve);
  protectedChannel.send = async (frame, terminal, canSend) => {
    if (!terminal) {
      entered.resolve();
      await writable.promise;
    }
    return send(frame, terminal, canSend);
  };
  const controls = [];
  guest.addEventListener('group-control', ({ detail }) => controls.push(detail));
  const closed = once(guest, 'status');
  guest.sendGroupControl({ type: 'cancel', id });
  await entered.promise;
  now = attempt.expiresAt;
  assert.ok(coordinator.candidateCancellation, 'the cleanup timer has not run');
  writable.resolve();

  assert.equal((await closed).state, 'ended');
  assert.deepEqual(controls, []);
  assert.equal(coordinator.candidateCancellation, null);
});

test('PQ admission cannot reach the wire after a newer room sample reaches the deadline', { timeout: 10_000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t, 'group');
  const { states } = connect();
  await Promise.all(states);
  const coordinator = new GroupController({ groupPqEnabled: true });
  t.after(() => coordinator.destroy());
  const serverTime = Date.now();
  host.updateRoomExpiry(host.expiresAt, serverTime);
  const attempt = coordinator.startAttempt(0, { id: random(16), serverTime, expiresAt: serverTime + 20_000 });
  coordinator.bindBootstrap(attempt, host);

  const protectedChannel = host.connection.protected;
  const send = protectedChannel.send;
  const entered = Promise.withResolvers();
  const writable = Promise.withResolvers();
  t.after(writable.resolve);
  protectedChannel.send = async (frame, terminal, canSend) => {
    if (!terminal) {
      entered.resolve();
      await writable.promise;
    }
    return send(frame, terminal, canSend);
  };
  const controls = [];
  guest.addEventListener('group-control', ({ detail }) => controls.push(detail));
  coordinator.send(host, attempt, 'approval', { signature: 'queued synthetic approval' });
  await entered.promise;
  assert.ok(attempt.clock.now < attempt.expiresAt);
  host.updateRoomExpiry(host.expiresAt, attempt.expiresAt);
  assert.ok(host.remainingRoomTime > 0);
  writable.resolve();

  await protectedChannel.sent;
  assert.deepEqual(controls, []);
  assert.equal(coordinator.current(attempt), false);
});

test('PQ bootstrap replaces a channel interrupted midway through a retired admission record', { timeout: 10_000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t, 'group');
  const first = connect();
  await Promise.all(first.states);
  const coordinator = new GroupController({ groupPqEnabled: true });
  t.after(() => coordinator.destroy());
  const id = random(16);
  const attempt = coordinator.startAttempt(0, { id, expiresAt: Date.now() + 20_000 });
  coordinator.bindBootstrap(attempt, host);
  const hostsWire = first.channels[0];
  const previous = host.connection;
  const controls = [];
  guest.addEventListener('group-control', ({ detail }) => controls.push(detail));
  hostsWire.transform = raw => {
    if (JSON.parse(raw).type === 'pq-data') coordinator.decline();
    return raw;
  };
  const interrupted = once(host, 'status');
  coordinator.send(host, attempt, 'roster', { members: 'x'.repeat(24 * 1024) });
  assert.equal((await interrupted).state, 'disconnected');
  assert.equal(previous.channel.readyState, 'closed');
  assert.equal(hostsWire.wire.map(JSON.parse).filter(frame => frame.type === 'pq-data').length, 1);
  assert.deepEqual(controls, []);

  guest.recoverConnection(guest.connection);
  const cancellation = once(guest, 'group-control');
  const replacement = connect();
  await Promise.all(replacement.states);
  assert.deepEqual(await cancellation, { type: 'cancel', id });
});

test('PQ bootstrap carries large group controls in authenticated ordered fragments', { timeout: 10000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t, 'group');
  const { channels, states } = connect();
  await Promise.all(states);
  const control = { type: 'roster', roster: '#'.repeat(54 * 1024) };
  const following = { type: 'confirm' };
  const received = [];
  guest.addEventListener('group-control', ({ detail }) => received.push(detail));
  const writable = once(host, 'group-control-writable');
  host.sendGroupControl(control);
  assert.throws(() => host.sendGroupControl(following), /verified connection is unavailable/u);
  assert.deepEqual(await once(guest, 'group-control'), control);
  await writable;
  host.sendGroupControl(following);
  assert.deepEqual(await once(guest, 'group-control'), following);
  assert.deepEqual(received, [control, following]);
  assert.equal(channels[0].wire.map(JSON.parse).filter(frame => frame.type === 'pq-data').length, 8);
  assert.doesNotMatch(channels[0].wire.join(''), /roster|confirm|#{5}/u);
});

test('PQ peers with valid challenge proofs reject substituted KeyPackages or plaintext before Ready', { timeout: 10000 }, async t => {
  for (const substitution of ['key-package', 'plaintext']) {
    const { peers: [host, guest], connect } = await protectedPeers(t);
    const { channels, states } = connect(([outbound]) => {
      outbound.transform = raw => {
        const frame = JSON.parse(raw);
        if (frame.type !== 'pq-key-package') return raw;
        if (substitution === 'plaintext') return JSON.stringify({ type: 'draft', text: 'Injected', revision: 1 });
        frame.member.keyPackage = (frame.member.keyPackage[0] === 'A' ? 'B' : 'A') + frame.member.keyPackage.slice(1);
        return JSON.stringify(frame);
      };
    });
    assert.equal((await states[1]).state, 'disconnected');
    assert.equal(guest.groupControlReady, false);
    assert.equal(host.groupControlReady, false);
    for (const channel of channels) {
      assert.ok(channel.wire.map(JSON.parse).every(frame => frame.type !== 'pq-data'));
    }
  }
});

test('PQ bootstrap rejects a skipped encrypted fragment before emitting group control', { timeout: 10000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t, 'group');
  let fragment = 0;
  const { states } = connect(([outbound]) => {
    outbound.transform = raw => JSON.parse(raw).type === 'pq-data' && ++fragment === 2 ? null : raw;
  });
  await Promise.all(states);
  const received = [];
  guest.addEventListener('group-control', ({ detail }) => received.push(detail));
  const disconnected = once(guest, 'status');
  host.sendGroupControl({ type: 'roster', roster: '#'.repeat(24 * 1024) });
  assert.equal((await disconnected).state, 'disconnected');
  assert.deepEqual(received, []);
});

test('PQ KeyPackages and Welcome fit small negotiated SCTP messages', { timeout: 10000 }, async t => {
  const { connect } = await protectedPeers(t);
  const { channels, states } = connect(channels => {
    for (const channel of channels) channel.maxMessageSize = 16 * 1024;
  });
  assert.deepEqual((await Promise.all(states)).map(status => status.state), ['connected', 'connected']);
  assert.ok(channels.every(channel => channel.wire.some(raw => JSON.parse(raw).type === 'pq-wire-fragment')));
  assert.ok(channels.every(channel => channel.wire.every(raw => raw.length <= channel.maxMessageSize)));
});

test('PQ reconnect rejects protected traffic from the previous channel', { timeout: 10000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t, 'group');
  const first = connect();
  await Promise.all(first.states);
  host.sendGroupControl({ type: 'old control' });
  await once(guest, 'group-control');
  const old = first.channels[0].wire.at(-1);
  host.recoverConnection(host.connection);
  guest.recoverConnection(guest.connection);
  const replacement = connect();
  await Promise.all(replacement.states);
  const received = [];
  guest.addEventListener('group-control', ({ detail }) => received.push(detail));
  const disconnected = once(guest, 'status');
  replacement.channels[1].dispatchEvent(new MessageEvent('message', { data: old }));
  assert.equal((await disconnected).state, 'disconnected');
  assert.deepEqual(received, []);
});

test('PQ pairing generates and validates MLS KeyPackages against room server time', { timeout: 10000 }, async t => {
  const { peers, connect } = await protectedPeers(t);
  const serverNow = Date.now() - 600_000;
  for (const peer of peers) {
    peer.updateRoomExpiry(peer.expiresAt, serverNow);
  }
  const { channels, states } = connect();
  assert.deepEqual((await Promise.all(states)).map(status => status.state), ['connected', 'connected']);
  for (const channel of channels) {
    const { member } = channel.wire.map(JSON.parse).find(frame => frame.type === 'pq-key-package');
    const [message] = decodeMlsMessage(decodeBase64(member.keyPackage), 0);
    const { notBefore, notAfter } = message.keyPackage.leafNode.lifetime;
    assert.ok(notBefore <= BigInt(Math.floor(serverNow / 1000)));
    assert.ok(notAfter < BigInt(Math.floor(Date.now() / 1000)));
  }
});

test('PQ reconnect retires accepted writes still queued on the old channel', { timeout: 10000 }, async t => {
  const { peers: [host, guest], connect } = await protectedPeers(t, 'group');
  const first = connect();
  await Promise.all(first.states);
  const oldChannel = host.connection.protected;
  host.sendGroupControl({ type: 'queued control' });
  assert.ok(oldChannel.queuedBytes > 0);
  host.recoverConnection(host.connection);
  guest.recoverConnection(guest.connection);
  await oldChannel.sent;
  assert.equal(oldChannel.queuedBytes, 0);
  assert.ok(first.channels[0].wire.every(raw => JSON.parse(raw).type !== 'pq-data'));
  const second = connect();
  await Promise.all(second.states);
  host.sendGroupControl({ type: 'new control' });
  assert.deepEqual(await once(guest, 'group-control'), { type: 'new control' });
});
