import assert from 'node:assert/strict';
import { timingSafeEqual } from 'node:crypto';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { ROOM_EXTENSION_WINDOW_MS, ROOM_TTL_MS, base64url, tokenVerifier } from '../service/protocol.mjs';
import { createInvitation, createPairingSession, parsePairingCode } from '../src/pair.js';
import { createRoom, PeerSession } from '../src/rtc.js';
import { createTranscript } from '../src/transcript.js';

const origin = 'https://integration.test';
async function loadWorker() {
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'cloudflare:workers') {
        return {
          url: 'data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx=ctx; this.env=env; } }',
          shortCircuit: true,
        };
      }
      return next(specifier, context);
    },
  });
  try {
    return await import('../service/worker.mjs');
  } finally {
    hook.deregister();
  }
}

function replaceForTest(context, obj, name, value) {
  const descriptor = Object.getOwnPropertyDescriptor(obj, name);
  Object.defineProperty(obj, name, { value, configurable: true, writable: true });
  context.after(() => {
    if (descriptor) Object.defineProperty(obj, name, descriptor);
    else delete obj[name];
  });
}

function event(name, fields = {}) {
  return Object.assign(new Event(name), fields);
}

async function installWorkerRuntime(testContext, { relay = false, groups = false, groupRegistrationFaults = [] } = {}) {
  const { default: worker, Room, GroupRoom } = await loadWorker();
  const NativeResponse = globalThis.Response;
  const relayed = [];
  const requests = [];
  const extensions = [];
  const issued = [];
  const socketEvents = new EventTarget();
  const sockets = new Set();
  const groupWire = [];
  const groupRegistrations = [];
  const heldGroupSeats = new Map();
  const droppedGroupFrames = new Map();
  let primary;

  class Endpoint extends EventTarget {
    readyState = 1;
    accept() {}
    serializeAttachment(value) { this.attachment = structuredClone(value); }
    deserializeAttachment() { return structuredClone(this.attachment); }

    send(data) {
      assert.equal(this.readyState, 1);
      if (this.parked || this.peer.parked) return;
      if (droppedGroupFrames.has(this.groupSeat)
          && JSON.parse(data).type === droppedGroupFrames.get(this.groupSeat)) {
        droppedGroupFrames.delete(this.groupSeat);
        return;
      }
      const peer = this.peer;
      const deliver = () => queueMicrotask(() => peer.dispatchEvent(event('message', { data })));
      const held = heldGroupSeats.get(peer.groupSeat);
      if (held) held.push(deliver);
      else deliver();
    }

    close(code = 1000, reason = '') {
      if (this.readyState !== 1) return;
      this.readyState = this.peer.readyState = 3;
      for (const endpoint of [this, this.peer]) {
        queueMicrotask(() => endpoint.dispatchEvent(event('close', { code, reason })));
      }
    }
  }

  const allow = { limit: async () => ({ success: true }) };
  const env = {
    ROOM_CREATES: allow, ROOM_REQUESTS: allow,
    ROOM_CREATES_SCOPED: allow, ROOM_REQUESTS_SCOPED: allow,
    ROOMS: namespace(Room),
  };
  if (groups) Object.assign(env, { GROUPS: namespace(GroupRoom), GROUP_MLS_ENABLED: 'true' });
  if (relay) Object.assign(env, {
    TURN_PROVIDER: 'cloudflare',
    TURN_KEY_ID: 'synthetic-key',
    TURN_API_TOKEN: 'synthetic-token',
    CLOUDFLARE_HARD_CAP_CONFIRMED: 'true',
    TURN_QUOTA: { getByName: () => ({ reserve: async () => true }) },
  });
  function namespace(Class) {
    const objects = new Map();
    return { getByName(name) {
      if (!objects.has(name)) objects.set(name, makeObject(Class));
      return objects.get(name);
    } };
  }

  function makeObject(Class) {
    const localSockets = new Set();
    const state = new Map();
    let nextAlarm = null;
    let transactionTail = Promise.resolve();
    let roomTail = Promise.resolve();
    const storage = {
      transaction(callback) {
        const response = transactionTail.then(() => callback(storage));
        transactionTail = response.catch(() => {});
        return response;
      },
      async get(key) { return structuredClone(state.get(key)); },
      async put(key, value) { state.set(key, structuredClone(value)); },
      async setAlarm(at) { nextAlarm = at; },
      async getAlarm() { return nextAlarm; },
      async deleteAlarm() { nextAlarm = null; },
      async deleteAll() { state.clear(); },
      async delete(key) {
        if (Array.isArray(key)) return key.reduce((count, entry) => count + Number(state.delete(entry)), 0);
        return state.delete(key);
      },
    };
    const room = new Class({
      storage,
      blockConcurrencyWhile(callback) {
        const response = roomTail.then(callback);
        roomTail = response.catch(() => {});
        return response;
      },
      acceptWebSocket(socket, [seat]) {
        socket.seat = seat;
        if (Class === GroupRoom) socket.groupSeat = Number(seat);
        sockets.add(socket);
        localSockets.add(socket);
        socket.addEventListener('message', ({ data }) => {
          if (Class === Room) relayed.push(JSON.parse(data));
          else groupWire.push(data);
          room.webSocketMessage(socket, data);
        });
        socket.addEventListener('close', () => room.webSocketClose(socket));
      },
      getWebSockets: seat => [...localSockets].filter(socket => !seat || socket.seat === seat),
    }, env);
    if (!primary && Class === Room) primary = { room, get nextAlarm() { return nextAlarm; } };
    return room;
  }

  async function request(input, init = {}) {
    const url = new URL(input, origin);
    if (url.hostname === 'rtc.live.cloudflare.com' && relay) {
      const username = 'synthetic-seat-' + (issued.length + 1);
      const { ttl } = JSON.parse(init.body);
      issued.push({ ttl, username, expiresAt: Date.now() + ttl * 1000 });
      return NativeResponse.json({
        iceServers: [{
          urls: ['turn:turn.cloudflare.com:3478?transport=udp'],
          username,
          credential: 'synthetic-secret',
        }],
      });
    }
    assert.equal(url.origin, origin);
    const headers = new Headers(init.headers);
    headers.set('Origin', origin);
    requests.push((init.method ?? 'GET') + ' ' + url.pathname);
    const registration = /^\/api\/groups\/[^/]+\/register$/.test(url.pathname) ? JSON.parse(init.body) : null;
    const fault = registration && groupRegistrationFaults.shift();
    if (fault === 'temporary') {
      groupRegistrations.push({ body: registration, status: 503 });
      return NativeResponse.json({}, { status: 503 });
    }
    const response = await worker.fetch(new Request(url, { ...init, headers }), env);
    if (registration) {
      groupRegistrations.push({ body: registration, status: response.status });
      if (fault === 'lost') throw new Error('The registration response was lost after storage.');
    }
    if (url.pathname.endsWith('/extend')) extensions.push(response.status);
    return response;
  }

  class RuntimeResponse extends NativeResponse {
    constructor(body, options) {
      if (options?.status === 101) return options;
      super(body, options);
    }
  }

  class BrowserSocket extends EventTarget {
    static OPEN = 1;
    readyState = 0;

    constructor(url, protocols) {
      super();
      const endpoint = new URL(url);
      endpoint.protocol = 'https:';
      const headers = { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': protocols.join(', ') };
      void request(endpoint, { headers }).then(response => {
        if (response.status !== 101) return this.close(1006);
        this.endpoint = response.webSocket;
        if (this.readyState === 3) return this.endpoint.close();
        this.readyState = 1;
        for (const type of ['message', 'close']) {
          this.endpoint.addEventListener(type, ({ code, data }) => {
            if (type === 'close') this.readyState = 3;
            this.dispatchEvent(event(type, { code, data }));
          });
        }
        this.dispatchEvent(event('open'));
        const earlyEvents = this.endpoint.earlyEvents;
        this.endpoint.earlyEvents = null;
        for (const queued of earlyEvents) {
          this.endpoint.dispatchEvent(queued);
        }
        socketEvents.dispatchEvent(new CustomEvent('upgrade', { detail: {
          seat: this.endpoint.peer.seat,
          attempt: Number(endpoint.searchParams.get('connectionAttempt')),
        } }));
      });
    }

    send(data) { this.endpoint.send(data); }

    close(code = 1000) {
      if (this.readyState === 3) return;
      if (this.endpoint?.peer.parked) {
        this.readyState = 2;
        return;
      }
      this.readyState = 3;
      if (this.endpoint) this.endpoint.close(code);
      else queueMicrotask(() => this.dispatchEvent(event('close', { code })));
    }
  }

  replaceForTest(testContext, globalThis, 'Response', RuntimeResponse);
  replaceForTest(testContext, globalThis, 'WebSocket', BrowserSocket);
  replaceForTest(testContext, globalThis, 'WebSocketPair', class {
    constructor() {
      const client = new Endpoint();
      const server = new Endpoint();
      client.peer = server;
      server.peer = client;
      // The Worker can send its initial frame before the upgrade reaches the client.
      client.earlyEvents = [];
      const dispatch = client.dispatchEvent.bind(client);
      client.dispatchEvent = frame => {
        if (client.earlyEvents) {
          client.earlyEvents.push(frame);
          return true;
        }
        return dispatch(frame);
      };
      this[0] = client;
      this[1] = server;
    }
  });
  replaceForTest(testContext, crypto.subtle, 'timingSafeEqual', timingSafeEqual);
  replaceForTest(testContext, globalThis, 'location', new URL(origin));
  replaceForTest(testContext, globalThis, 'fetch', request);
  const page = new EventTarget();
  page.hidden = false;
  replaceForTest(testContext, globalThis, 'addEventListener', page.addEventListener.bind(page));
  replaceForTest(testContext, globalThis, 'document', page);
  return {
    relayed, requests, extensions, issued, request, socketEvents, groupWire, groupRegistrations,
    dropNextGroupFrame(seat, type) {
      droppedGroupFrames.set(seat, type);
    },
    interruptGroupSeat(seat) {
      const socket = [...sockets].find(s => s.groupSeat === seat && s.readyState === 1);
      assert.ok(socket);
      socket.close(1006);
    },
    holdGroupWrites(seat) {
      const held = [];
      heldGroupSeats.set(seat, held);
      return () => {
        heldGroupSeats.delete(seat);
        for (const deliver of held) deliver();
      };
    },
    alarm: () => primary.room.alarm(),
    focus: () => page.dispatchEvent(new Event('focus')),
    setHidden(hidden) {
      page.hidden = hidden;
      page.dispatchEvent(new Event('visibilitychange'));
    },
    parkSocket(seat) {
      const socket = [...sockets].find(socket => socket.seat === seat && socket.readyState === 1);
      assert.ok(socket);
      socket.parked = true;
      return socket;
    },
    get nextAlarm() { return primary.nextAlarm; },
  };
}

function installRtcRuntime(testContext, { relay = false } = {}) {
  const descriptions = new Map();
  const frames = [];
  const refreshes = [];
  const events = new EventTarget();
  let channelCount = 0;
  let activeChannel;
  let droppedAck = false;
  let suppressNextAck = false;

  class Channel extends EventTarget {
    ordered = true;
    readyState = 'connecting';
    bufferedAmount = 0;
    label = 'text';
    send(data) {
      assert.equal(this.readyState, 'open');
      const frame = JSON.parse(data);
      frames.push(frame);
      if (frame.type === 'ack' && suppressNextAck) {
        suppressNextAck = false;
        droppedAck = true;
        setImmediate(() => this.close());
        return;
      }
      const peer = this.peer;
      setImmediate(() => peer.dispatchEvent(event('message', { data })));
    }

    close() {
      if (this.readyState === 'closed') return;
      for (const endpoint of [this, this.peer].filter(Boolean)) {
        endpoint.readyState = 'closed';
        setImmediate(() => endpoint.dispatchEvent(event('close')));
      }
    }
  }

  class SyntheticPeerConnection extends EventTarget {
    connectionState = 'new';

    constructor({ iceServers }) {
      super();
      if (relay) assert.match(iceServers[0]?.username, /^synthetic-seat-/u);
      else assert.deepEqual(iceServers, []);
      this.configuration = { iceServers };
    }

    getConfiguration() { return this.configuration; }
    setConfiguration(configuration) { this.configuration = configuration; }

    createDataChannel(label, options) {
      assert.equal(label, 'text');
      assert.deepEqual(options, { ordered: true });
      return this.channel = new Channel();
    }

    offerOrAnswer(type, restart) {
      const sdp = 'synthetic-sdp-' + crypto.randomUUID();
      descriptions.set(sdp, { pc: this, restart });
      return { type, sdp };
    }

    restartIce() { this.restartRequested = true; }
    async createOffer(options) {
      const restart = this.restartRequested || options?.iceRestart;
      this.restartRequested = false;
      return this.offerOrAnswer('offer', restart);
    }
    async createAnswer() {
      return this.offerOrAnswer('answer', descriptions.get(this.remoteDescription.sdp).restart);
    }

    async setLocalDescription(description) {
      this.localDescription = description;
      const candidate = { toJSON: () => ({ candidate: 'synthetic-ice' }) };
      queueMicrotask(() => this.dispatchEvent(event('icecandidate', { candidate })));
    }

    async setRemoteDescription(description) {
      this.remoteDescription = description;
      const { pc: partner, restart } = descriptions.get(description.sdp);
      if (description.type !== 'answer') return;
      if (restart) {
        assert.equal(this.channel.peer, partner.channel);
        refreshes.push([
          this.configuration.iceServers[0]?.username,
          partner.configuration.iceServers[0]?.username,
        ]);
        events.dispatchEvent(new CustomEvent('refresh', { detail: refreshes.at(-1) }));
        return;
      }
      const receiver = new Channel();
      this.channel.peer = receiver;
      receiver.peer = this.channel;
      partner.channel = receiver;
      activeChannel = receiver;
      ++channelCount;
      partner.dispatchEvent(event('datachannel', { channel: receiver }));
      for (const pc of [this, partner]) {
        pc.connectionState = 'connected';
        pc.channel.readyState = 'open';
      }
      for (const pc of [this, partner]) {
        pc.dispatchEvent(event('connectionstatechange'));
        pc.channel.dispatchEvent(event('open'));
      }
    }

    async addIceCandidate(candidate) { assert.equal(candidate.candidate, 'synthetic-ice'); }
    async getStats() {
      if (!relay) return new Map();
      return new Map([
        ['transport', { type: 'transport', selectedCandidatePairId: 'pair' }],
        ['pair', { localCandidateId: 'local', remoteCandidateId: 'remote' }],
        ['local', { candidateType: 'relay' }],
        ['remote', { candidateType: 'relay' }],
      ]);
    }

    close() {
      this.channel?.close();
      this.connectionState = 'closed';
      this.dispatchEvent(event('connectionstatechange'));
    }
  }

  replaceForTest(testContext, globalThis, 'RTCPeerConnection', SyntheticPeerConnection);
  return {
    frames, refreshes, events,
    interruptChannel() { activeChannel.close(); },
    replaceLostAck() { suppressNextAck = true; },
    get droppedAck() { return droppedAck; },
    get channelCount() { return channelCount; },
  };
}

function nextEvent(target, name, matches = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      target.removeEventListener(name, listener);
      reject(new Error('Timed out waiting for ' + name));
    }, 3500);
    const listener = ({ detail }) => {
      if (!matches(detail)) return;
      clearTimeout(timer);
      target.removeEventListener(name, listener);
      resolve(detail);
    };
    target.addEventListener(name, listener);
  });
}

test('peers pair through the Worker, recover a lost ACK and end the private session', { timeout: 8000 }, async context => {
  const worker = await installWorkerRuntime(context);
  const rtc = installRtcRuntime(context);

  const invitation = await createInvitation();
  const room = await createRoom({ roomId: invitation.room, guestVerifier: invitation.guestVerifier });
  const guestInvitation = await parsePairingCode(invitation.code);
  const host = new PeerSession({
    roomId: room.roomId,
    token: room.hostToken,
    pairingSession: await createPairingSession(invitation, 'offerer'),
    name: 'Counselor',
  });
  const guest = new PeerSession({
    roomId: guestInvitation.room,
    token: guestInvitation.guestToken,
    pairingSession: await createPairingSession(guestInvitation, 'answerer'),
    name: '訪問者',
  });

  const committed = [];
  const remoteDrafts = [];
  const hostNames = [];
  const guestNames = [];
  guest.addEventListener('commit', ({ detail }) => committed.push(detail));
  host.addEventListener('draft', ({ detail }) => remoteDrafts.push(detail.text));
  host.addEventListener('name', ({ detail }) => hostNames.push(detail.name));
  guest.addEventListener('name', ({ detail }) => guestNames.push(detail.name));
  const connected = ({ state }) => state === 'connected';
  const delivered = ({ state }) => state === 'delivered';
  const privateText = 'Can you review this?';
  const draftText = 'I’m checking the last line.';
  const retriedText = 'Let me know when you finish.';
  try {
    const handshakes = [nextEvent(host, 'status', connected), nextEvent(guest, 'status', connected)];
    const queuedDelivery = nextEvent(host, 'delivery', delivered);
    host.start();
    const id = host.sendCommit(privateText);
    assert.deepEqual(rtc.frames, []);
    guest.start();
    const [, , delivery] = await Promise.all([...handshakes, queuedDelivery]);
    assert.deepEqual(delivery, { id, state: 'delivered' });
    const draftSeen = nextEvent(host, 'draft', ({ text }) => text === draftText);
    guest.sendDraft(draftText);
    await draftSeen;
    assert.deepEqual(hostNames, ['訪問者']);
    assert.deepEqual(guestNames, ['Counselor']);

    const recovered = nextEvent(host, 'delivery', delivered);
    const interrupted = nextEvent(host, 'status', ({ state }) => state === 'reconnecting');
    rtc.replaceLostAck();
    const retriedId = host.sendCommit(retriedText);
    await interrupted;
    assert.equal(remoteDrafts.at(-1), draftText);
    assert.deepEqual(await recovered, { id: retriedId, state: 'delivered' });
    assert.deepEqual(committed, [{ id, text: privateText }, { id: retriedId, text: retriedText }]);
    assert.equal(rtc.droppedAck, true);
    assert.equal(rtc.channelCount, 2);
    assert.equal(rtc.frames.filter(frame => frame.type === 'commit' && frame.id === retriedId).length, 2);
    const resyncedDrafts = rtc.frames.filter(frame => frame.type === 'draft' && frame.text === draftText);
    assert.equal(resyncedDrafts.length, 2);
    assert.equal(resyncedDrafts[0].revision, resyncedDrafts[1].revision);
    assert.deepEqual(remoteDrafts.slice(remoteDrafts.indexOf(draftText)), [draftText, draftText]);
    assert.deepEqual(hostNames, ['訪問者']);
    assert.deepEqual(guestNames, ['Counselor']);
    assert.equal(rtc.frames.filter(frame => frame.type === 'name' && frame.name === '訪問者').length, 2);
    assert.equal(rtc.frames.filter(frame => frame.type === 'name' && frame.name === 'Counselor').length, 2);
    const hostNameFrame = rtc.frames.findIndex(frame => frame.type === 'name' && frame.name === 'Counselor');
    assert.ok(hostNameFrame > rtc.frames.findIndex(frame => frame.type === 'proof'));
    assert.ok(hostNameFrame < rtc.frames.findIndex(frame => frame.type === 'commit'));

    assert.ok(worker.requests.includes('POST /api/rooms'));
    assert.ok(worker.requests.includes('POST /api/rooms/' + room.roomId + '/turn'));
    assert.ok(worker.relayed.length >= 6);
    for (const frame of worker.relayed) assert.deepEqual(Object.keys(frame).sort(), ['ciphertext', 'nonce', 'type']);
    assert.doesNotMatch(JSON.stringify(worker.relayed), /synthetic-sdp|synthetic-ice|Can you review this|Counselor|訪問者/u);

    const end = nextEvent(guest, 'status', ({ state }) => state === 'ended');
    host.close();
    assert.equal((await end).state, 'ended');
    assert.equal(host.state, 'closed');
    assert.ok(worker.requests.includes('DELETE /api/rooms/' + room.roomId));
    assert.throws(() => guest.sendCommit('End verification'), /session has ended/u);
  } finally {
    host.close();
    guest.close();
  }
});

test('an explicit extension preserves the conversation and refreshes relay access past the original expiry', { timeout: 8000 }, async context => {
  let now = Date.now();
  const initial = now;
  context.mock.method(Date, 'now', () => now);
  context.mock.method(performance, 'now', () => now - initial);
  const worker = await installWorkerRuntime(context, { relay: true });
  const rtc = installRtcRuntime(context, { relay: true });
  const invitation = await createInvitation();
  const room = await createRoom({ roomId: invitation.room, guestVerifier: invitation.guestVerifier });
  const guestInvitation = await parsePairingCode(invitation.code);
  const host = new PeerSession({
    roomId: room.roomId,
    token: room.hostToken,
    pairingSession: await createPairingSession(invitation, 'offerer'),
    name: 'Host',
  });
  const guest = new PeerSession({
    roomId: room.roomId,
    token: guestInvitation.guestToken,
    pairingSession: await createPairingSession(guestInvitation, 'answerer'),
    name: 'Guest',
  });
  const expiry = room.expiresAt;
  const transcript = createTranscript();
  let peerDraft = '';
  host.addEventListener('commit', ({ detail }) => transcript.add('peer', detail.text));
  host.addEventListener('draft', ({ detail }) => { peerDraft = detail.text; });

  async function commit(sender, text) {
    const delivered = nextEvent(sender, 'delivery', ({ state }) => state === 'delivered');
    const id = sender.sendCommit(text);
    assert.deepEqual(await delivered, { id, state: 'delivered' });
  }

  function confirmBoth(deadline) {
    return Promise.all([host, guest].map(peer => nextEvent(peer, 'room-expiry', detail =>
      detail.extended && detail.expiresAt === deadline)));
  }

  try {
    const connected = Promise.all([host, guest].map(peer => nextEvent(peer, 'route', ({ type }) => type === 'relay')));
    host.start();
    guest.start();
    await connected;
    assert.equal(worker.nextAlarm, expiry);
    assert.equal(worker.issued.length, 2);
    assert.equal(host.canExtendRoom, false);
    await assert.rejects(host.extendRoom(), /cannot be extended/u);

    await commit(guest, 'Before the original deadline');
    const draftSeen = nextEvent(host, 'draft', ({ text }) => text === 'Still editing');
    guest.sendDraft('Still editing');
    await draftSeen;

    now = expiry - ROOM_EXTENSION_WINDOW_MS + 1_000;
    const warnings = Promise.all([host, guest].map(peer => nextEvent(peer, 'room-expiry', detail =>
      detail.warning && detail.canExtend && detail.expiresAt === expiry)));
    worker.focus();
    await warnings;
    assert.deepEqual(worker.extensions, []);
    assert.equal(worker.nextAlarm, expiry);

    const firstExpiry = now + ROOM_TTL_MS;
    const firstNotice = confirmBoth(firstExpiry);
    const firstRefresh = nextEvent(rtc.events, 'refresh');
    const firstRequests = [host.extendRoom(), guest.extendRoom()];
    assert.deepEqual(await Promise.all(firstRequests), [firstExpiry, firstExpiry]);
    await firstNotice;
    const firstCredentials = await firstRefresh;
    assert.equal(worker.nextAlarm, firstExpiry);
    assert.equal(worker.issued.length, 4);
    assert.deepEqual([...firstCredentials].sort(), worker.issued.slice(2).map(({ username }) => username).sort());
    assert.ok(worker.issued.slice(2).every(({ expiresAt }) => expiry < expiresAt && expiresAt <= firstExpiry));
    assert.equal(rtc.channelCount, 1);

    now = expiry + 1;
    assert.ok(worker.issued.slice(0, 2).every(({ expiresAt }) => expiresAt < now));
    await worker.alarm();
    assert.equal(host.state, 'connected');
    assert.equal(guest.state, 'connected');
    assert.equal(peerDraft, 'Still editing');
    await commit(host, 'Acknowledged after the original deadline');
    transcript.add('self', 'Acknowledged after the original deadline');
    const saved = transcript.format({ selfName: 'Host', peerName: 'Guest', peerDraft });
    assert.match(saved, /Guest: Before the original deadline/u);
    assert.match(saved, /Host: Acknowledged after the original deadline/u);
    assert.match(saved, /\[unfinished\] Guest: Still editing/u);

    now = firstExpiry - 1_000;
    const secondExpiry = now + ROOM_TTL_MS;
    const secondNotice = confirmBoth(secondExpiry);
    const secondRefresh = nextEvent(rtc.events, 'refresh');
    assert.equal(await guest.extendRoom(), secondExpiry);
    await secondNotice;
    await secondRefresh;
    assert.equal(worker.nextAlarm, secondExpiry);
    assert.equal(rtc.channelCount, 1);
    assert.equal(worker.issued.length, 6);

    // The browser loses a signaling transport while hidden, and its close event never arrives.
    // The Worker must replace that half-open seat without extending the room or dropping RTC.
    const halfOpen = worker.parkSocket('host');
    worker.setHidden(true);
    now += 31_000;
    const signaledAgain = Promise.all(['host', 'guest'].map(seat => nextEvent(
      worker.socketEvents, 'upgrade', update => update.seat === seat && update.attempt === 2,
    )));
    worker.setHidden(false);
    assert.equal(halfOpen.readyState, 1);
    await signaledAgain;
    assert.equal(halfOpen.readyState, 3);
    assert.equal(rtc.channelCount, 1);

    // A later RTC interruption still recovers via signaling and resynchronizes the draft.
    const recovered = Promise.all([host, guest].map(peer => nextEvent(peer, 'status', ({ state }) =>
      state === 'connected')));
    const draftResynced = nextEvent(host, 'draft', ({ text }) => text === 'Still editing');
    rtc.interruptChannel();
    await recovered;
    await draftResynced;
    assert.equal(rtc.channelCount, 2);
    assert.equal(worker.issued.length, 6);
    assert.equal(worker.nextAlarm, secondExpiry);
    assert.equal(host.expiresAt, secondExpiry);
    assert.equal(guest.expiresAt, secondExpiry);
    await commit(host, 'Acknowledged after reconnecting');

    now = secondExpiry - 1;
    const finalWarning = nextEvent(host, 'room-expiry', detail => detail.warning && detail.canExtend);
    worker.focus();
    await finalWarning;
    assert.deepEqual(worker.extensions, [200, 200, 200]);
    assert.equal(worker.nextAlarm, secondExpiry);
    const expired = Promise.all([host, guest].map(peer => nextEvent(peer, 'status', ({ state }) => state === 'expired')));
    now = secondExpiry;
    await worker.alarm();
    await expired;
    assert.deepEqual(worker.extensions, [200, 200, 200]);
    assert.throws(() => host.sendCommit('After expiry'), /session has ended/u);
    assert.throws(() => guest.sendDraft('After expiry'), /session has ended/u);
    const lateExtension = await worker.request('/api/rooms/' + room.roomId + '/extend', {
      method: 'POST',
      headers: { ...guest.roomHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresAt: secondExpiry }),
    });
    assert.equal(lateExtension.status, 404);
  } finally {
    host.close();
    guest.close();
  }
});

test('three real classically protected group controllers admit one candidate and keep prior pair content outside MLS',
  { timeout: 25000 }, context => exerciseGroupAdmission(context, false));
test('three real post-quantum group controllers admit one candidate and keep prior pair content outside MLS',
  { timeout: 25000 }, context => exerciseGroupAdmission(context, true));

async function exerciseGroupAdmission(context, postQuantum) {
  let now = Date.now();
  const started = now;
  const monotonic = performance.now.bind(performance);
  const monotonicStart = monotonic();
  context.mock.method(Date, 'now', () => now + Math.floor(monotonic() - monotonicStart));
  context.mock.method(performance, 'now', () => monotonic() + now - started);
  const wire = await installWorkerRuntime(context, { groups: true, groupRegistrationFaults: ['temporary', 'lost'] });
  installRtcRuntime(context);
  const { GroupController } = await import('../src/group.js');
  const original = await createInvitation('pair', { postQuantum });
  const room = await createRoom({ roomId: original.room, guestVerifier: original.guestVerifier });
  const pair = await Promise.all(['offerer', 'answerer'].map(async (role, i) => new PeerSession({
    roomId: room.roomId,
    token: i ? original.guestToken : room.hostToken,
    pairingSession: await createPairingSession(original, role),
    name: ['Student', 'Counselor'][i],
  })));
  const ready = state => ({ state: current }) => current === state;
  const groups = [];
  try {
    const connected = pair.map(peer => nextEvent(peer, 'status', ready('connected')));
    pair.forEach(peer => peer.start());
    await Promise.all(connected);
    const priorCommit = 'pair history before group';
    const priorDraft = 'unfinished for counselor only';
    const received = nextEvent(pair[0], 'delivery', ready('delivered'));
    pair[0].sendCommit(priorCommit);
    await received;
    const seen = nextEvent(pair[1], 'draft', ({ text }) => text === priorDraft);
    pair[0].sendDraft(priorDraft);
    await seen;
    now = room.expiresAt - 4 * 60_000;
    const names = ['Student', 'Counselor', 'Support person'];
    groups.push(...names.map((name, i) => new GroupController({ pair: pair[i], name, groupPqEnabled: postQuantum })));
    const candidateTimeline = [];
    for (const type of ['draft', 'commit']) {
      groups[2].addEventListener(type, ({ detail }) => candidateTimeline.push(detail.text));
    }
    const [a, b, c] = groups;
    const available = x => x.available === true;
    if (!a.available) await nextEvent(a, 'availability', available);
    const invitation = nextEvent(a, 'invitation', ({ code }) => Boolean(code));
    const approvals = groups.map(g => nextEvent(g, 'approval'));
    const labelEvents = [];
    for (const group of groups) group.addEventListener('label', ({ detail }) => labelEvents.push({ group, ...detail }));
    await a.invite();
    const { code } = await invitation;
    await c.join(code);
    const rosters = await Promise.all(approvals);
    for (const item of rosters) assert.deepEqual(item.roster, [{ seat: 0 }, { seat: 1 }, { seat: 2 }]);
    assert.ok(rosters.every(r => r.verification === rosters[0].verification));
    const active = groups.map(g => nextEvent(g, 'status', ready('active')));
    await Promise.all([a.approve(), b.approve()]);
    assert.ok(groups.every(group => group.state !== 'active'));
    assert.deepEqual(labelEvents, []);
    const labels = groups.flatMap(group => names.map((name, seat) =>
      nextEvent(group, 'label', detail => detail.seat === seat && detail.name === name)));
    await c.approve();
    await Promise.all([...active, ...labels]);
    assert.deepEqual(wire.groupRegistrations.map(({ status }) => status), [503, 200, 200, 200, 200]);
    const [temporary, lost, retried, originalRegistration, candidateRegistration] = wire.groupRegistrations.map(({ body }) => body);
    assert.deepEqual(temporary, lost);
    assert.deepEqual(lost, retried);
    const registrations = [lost, originalRegistration, candidateRegistration];
    const transports = groups.map(group => group.attempt.transport);
    const relayVerifiers = await Promise.all(transports.map(async ({ token }) => base64url(await tokenVerifier(token))));
    assert.deepEqual(registrations.map(({ seat }) => seat), [0, 1, 2]);
    assert.equal(new Set(relayVerifiers).size, 3);
    for (const [seat, { token, instance }] of transports.entries()) {
      assert.deepEqual(registrations[seat].seatVerifiers, relayVerifiers);
      assert.equal(registrations[seat].instanceVerifier, base64url(await tokenVerifier(instance)));
      for (const secret of [token, instance]) assert.ok(!JSON.stringify(registrations).includes(secret));
    }
    const { groupRenewalTime } = await import('../src/group-wire.js');
    wire.dropNextGroupFrame(2, 'renewal');
    const renewed = groups.map(group => nextEvent(group, 'room-expiry', ({ extended }) => extended));
    assert.equal(await b.extendRoom(), room.expiresAt + groupRenewalTime);
    assert.equal(c.attempt.transport.expiresAt, room.expiresAt);
    assert.deepEqual(candidateTimeline.filter(Boolean), []);
    // Pasted leading U+FEFF is part of the user's text in both forms.
    const sentence = '\uFEFFall three recipients can read this';
    const live = [a,b].map(g => nextEvent(g,'draft',({text}) => text === sentence));
    await c.sendDraft(sentence);
    await Promise.all(live);
    const messages = [a,b].map(g => nextEvent(g,'commit',({text}) => text === sentence));
    await c.sendCommit(sentence);
    await Promise.all(messages);
    // Local edits made while paused should replace the last published group draft.
    const beforeSleep = 'unfinished text that will be deleted during recovery';
    const beforeVisible = nextEvent(c, 'draft', detail => detail.seat === 0 && detail.text === beforeSleep);
    a.sendDraft(beforeSleep);
    await beforeVisible;
    const editsSeenByCandidate = [];
    c.addEventListener('draft', ({ detail }) => {
      if (detail.seat === 0) editsSeenByCandidate.push(detail.text);
    });
    // Restore the WebSocket while one real MLS endpoint is still silent.
    const release = wire.holdGroupWrites(2);
    const interrupted = groups.map(g => nextEvent(g, 'status', ready('interrupted')));
    const socketRestored = nextEvent(wire.socketEvents, 'upgrade', detail => detail.seat === '2');
    wire.interruptGroupSeat(2);
    await Promise.all(interrupted);
    await socketRestored;
    const displayedExpiries = await Promise.all(renewed);
    const canonicalExpiry = room.expiresAt + groupRenewalTime;
    assert.ok(groups.every(group => group.attempt.transport.expiresAt === canonicalExpiry));
    assert.ok(displayedExpiries.every(({ expiresAt }) => Math.abs(expiresAt - canonicalExpiry) < 1000));
    await new Promise(resolve => setTimeout(resolve, 30));
    for (const peer of [a, b]) {
      assert.equal(peer.state, 'interrupted');
      assert.throws(() => peer.sendCommit('must stay on device'));
    }
    a.sendDraft('corrected during recovery');
    a.sendDraft('');
    assert.deepEqual(editsSeenByCandidate, []);
    const clearedAfterRecovery = nextEvent(c, 'draft', detail => detail.seat === 0 && detail.text === '');
    const recovered = [a, b].map(g => nextEvent(g, 'status', ready('active')));
    release();
    await Promise.all(recovered);
    await clearedAfterRecovery;
    assert.deepEqual(editsSeenByCandidate, ['']);
    const resumedText = 'shared after all three responded';
    const arrived = [a, c].map(g => nextEvent(g, 'commit', detail => detail.text === resumedText));
    b.sendCommit(resumedText);
    await Promise.all(arrived);
    assert.ok(wire.groupWire.length > 2);
    for (const plaintext of [priorCommit, priorDraft, sentence]) assert.ok(!JSON.stringify(wire.groupWire).includes(plaintext));
    const closure = groups.map(g => nextEvent(g, 'status', ready('closed')));
    await c.close();
    await Promise.all(closure);
    const returned = [a, b].map(g => nextEvent(g, 'status', ready('pair')));
    a.returnToPair();
    assert.ok(pair.every(peer => peer.groupFrozen));
    b.returnToPair();
    await Promise.all(returned);
    const privateReply = 'only the original pair after return';
    const receivedReply = nextEvent(pair[0], 'commit', detail => detail.text === privateReply);
    pair[1].sendCommit(privateReply);
    await receivedReply;
    assert.ok(!candidateTimeline.includes(privateReply));
  } finally {
    for (const group of groups) group.destroy();
    for (const peer of pair) peer.close();
  }
}
