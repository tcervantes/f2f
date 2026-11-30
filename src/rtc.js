import { GroupClock } from './group-clock.js';
import { normalizePeerName, random, utf8ByteLength } from './group-wire.js';
import { PostQuantumPairChannel } from './pq-pair-channel.js';
import { LocalSessionLifetime, maximumSessionLifetime, sessionExpiryLimit } from './session-limits.js';

export { NAME_LIMIT, normalizePeerName } from './group-wire.js';

const LIMIT = 10_000;
const QUEUE_LIMIT = 128;
const HIGH_WATER = 64 * 1024;
const RETRY_LIMIT = 8;
const RELAY_RENEWAL_ATTEMPTS = 4;
const SIGNAL_LIMIT = 64 * 1024;
const FRAME_LIMIT = LIMIT * 6 + 1024;
const DRAFT_LIMIT = 60_000;
const COMMIT_LIMIT = 4_096;
const INCOMING_FRAME_LIMIT = 150_000;
const SOCKET_PROTOCOL = 'face-to-face-text-v1';
const ROOM_WARNING_TIME = 5 * 60_000;
const EXPIRY_SYNC_TIME = 5_000;
const EXTEND_REQUEST_TIME = 8_000;
const ROOM_CLOCK_DRIFT_LIMIT = 2_000;
const ROOM_EXPIRED_MESSAGE = 'This room has expired. Start a new room.';
const RESUME_PEER_TIME = 4_000;
const RESUME_SIGNAL_TIME = 30_000;
const utf8 = new TextEncoder();

function clockReading() {
  return { wall: Date.now(), monotonic: performance.now() };
}

function clockSampleIsFresh(start, limit) {
  const elapsed = performance.now() - start.monotonic;
  return elapsed >= 0 && elapsed < limit
    && Math.abs(Date.now() - start.wall - elapsed) < ROOM_CLOCK_DRIFT_LIMIT;
}

function renewalTranscript(type, payload) {
  return ['relay renewal', type, payload.negotiation, payload.expiresAt, payload.attempt, payload.sdp ?? null];
}

function iceFragments(sdp) {
  return new Set(Array.from((sdp ?? '').matchAll(/^a=ice-ufrag:(\S+)/gm), match => match[1]));
}

function iceCandidateFragment({ usernameFragment, candidate }) {
  return usernameFragment ?? /(?:^| )ufrag (\S+)/u.exec(candidate)?.[1];
}

const messages = {
  connecting: 'Waiting for the other device.',
  connected: 'Connected privately.',
  reconnecting: 'Connection interrupted. Trying to reconnect.',
  disconnected: 'The other device is away. Waiting for it to reconnect.',
  closed: 'Session ended.',
  ended: 'The other device ended the session.',
};

export async function createRoom({ signal, roomId, guestVerifier }) {
  const response = await fetch('/api/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomId, guestVerifier }),
    signal,
  });
  if (!response.ok) throw new Error('Could not create a room. Try again.');
  const room = await response.json();
  if (room.roomId !== roomId || typeof room.hostToken !== 'string') {
    throw new Error('The room service returned an invalid response.');
  }
  return room;
}

export class PeerSession extends EventTarget {
  #continuity;
  #continuityOffer;

  constructor({ roomId, token, pairingSession, name, bootstrapOnly = false }) {
    super();
    this.roomId = roomId;
    this.bootstrapOnly = bootstrapOnly;
    this.endpoint = '/api/rooms/' + encodeURIComponent(roomId);
    this.token = token;
    this.instance = random(32);
    this.pairing = pairingSession;
    this.postQuantum = pairingSession?.postQuantum === true;
    this.expectedSeat = { offerer: 'host', answerer: 'guest' }[pairingSession?.role];
    this.name = normalizePeerName(name);
    this.remoteName = '';
    this.abort = new AbortController();
    this.localLifetime = new LocalSessionLifetime();
    this.pending = new Map();
    this.sendSequence = 0;
    this.receiveSequence = 0;
    this.draftCount = 0;
    this.incomingFrames = 0;
    this.incomingDrafts = 0;
    this.lastIncomingDraft = -1;
    this.draft = { type: 'draft', text: '', revision: 0 };
    this.remoteRevision = -1;
    this.remoteDraftText = '';
    this.incoming = Promise.resolve();
    this.outgoing = Promise.resolve();
    this.socketRetries = 0;
    this.socketAttempt = 0;
    this.peerRetries = 0;
  }

  start() {
    if (this.state) return;
    if (typeof RTCPeerConnection !== 'function' || typeof WebSocket !== 'function') {
      this.finish('error', 'This browser cannot open a private peer connection.');
      return;
    }
    this.status('connecting');
    globalThis.addEventListener?.('pagehide', () => this.close(), {
      signal: this.abort.signal,
    });
    globalThis.addEventListener?.('focus', () => this.resumeFromBackground(), {
      signal: this.abort.signal,
    });
    globalThis.document?.addEventListener('visibilitychange', () => {
      if (document.hidden) this.hiddenSince = Date.now();
      else this.resumeFromBackground();
    }, { signal: this.abort.signal });
    this.connectSocket();
  }

  get remainingRoomTime() {
    return Math.min(this.expiresAt - this.roomServerTime, this.localLifetime.remaining);
  }

  get roomServerTime() {
    return this.roomClock?.now ?? Date.now();
  }

  get authoritativeRoomTime() {
    if (Number.isSafeInteger(this.lastRoomClockSample)) return this.roomClock?.now;
  }

  get canExtendRoom() {
    const remaining = this.remainingRoomTime;
    return this.roomExtension === true && this.wasConnected === true
      && this.expiresAt < (this.roomExpiryLimit ?? Infinity)
      && remaining > 0 && remaining <= ROOM_WARNING_TIME && !this.expirySync && !this.abort.signal.aborted;
  }

  async extendRoom() {
    if (this.checkExpiry() || !this.canExtendRoom) throw new Error('This room cannot be extended right now.');
    const previousExpiry = this.expiresAt;
    const request = new AbortController();
    const cancel = () => request.abort();
    this.abort.signal.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(cancel, EXTEND_REQUEST_TIME);
    const started = clockReading();
    let revalidate = false;
    let responseLost = false;
    try {
      const response = await fetch(this.endpoint + '/extend', {
        method: 'POST',
        headers: { ...this.roomHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresAt: previousExpiry }),
        signal: request.signal,
      });
      if (!response.ok) throw new Error();
      const { expiresAt, serverNow } = await response.json();
      if (!this.abort.signal.aborted) {
        revalidate = request.signal.aborted || !clockSampleIsFresh(started, EXTEND_REQUEST_TIME);
        if (!revalidate) this.updateRoomExpiry(expiresAt, serverNow);
      }
    } catch {
      // The extension may have reached the service despite an interrupted response.
      responseLost = true;
    } finally {
      clearTimeout(timeout);
      this.abort.signal.removeEventListener('abort', cancel);
    }
    this.checkExpiry(revalidate && this.expiresAt === previousExpiry);
    if (responseLost && this.expiresAt === previousExpiry && !this.expirySync && !this.abort.signal.aborted) {
      await this.syncRoomExpiry(previousExpiry, AbortSignal.timeout(EXPIRY_SYNC_TIME), false);
      this.checkExpiry();
    }
    while (!this.abort.signal.aborted && this.expirySync) {
      await this.expirySync;
      this.checkExpiry();
    }
    if (this.abort.signal.aborted || this.expiresAt <= previousExpiry) {
      throw new Error('Could not extend the room. Try again while the room is open.');
    }
    return this.expiresAt;
  }

  sendDraft(text) {
    this.checkText(text);
    if (this.draft.text === text) return;
    if (this.draftCount >= DRAFT_LIMIT) {
      throw new Error('Live drafts reached the conversation limit. You can still finish messages.');
    }
    this.draftCount++;
    this.draft = { type: 'draft', text, revision: this.draft.revision + 1 };
    this.flush();
  }

  sendCommit(text) {
    this.checkText(text);
    if (this.sendSequence >= COMMIT_LIMIT) {
      throw new Error('Finished messages reached the conversation limit. Start a new room.');
    }
    if (this.pending.size >= QUEUE_LIMIT) throw new Error('Waiting for earlier messages to be delivered.');
    const id = crypto.randomUUID();
    const revision = this.draft.revision + 1;
    this.draft = { type: 'draft', text: '', revision };
    this.pending.set(id, { type: 'commit', text, id, revision, sequence: ++this.sendSequence });
    this.emit('delivery', { id, state: 'pending' });
    this.flush();
    return id;
  }

  checkText(text) {
    this.checkExpiry();
    if (this.bootstrapOnly || this.groupFrozen) throw new Error('Pair conversation is paused.');
    if (this.abort.signal.aborted) throw new Error('This session has ended.');
    if (typeof text !== 'string' || utf8ByteLength(text) > LIMIT) {
      throw new Error('This text exceeds the session message limit.');
    }
  }

  close() {
    if (this.abort.signal.aborted) return;
    void fetch(this.endpoint, {
      method: 'DELETE',
      headers: this.roomHeaders(),
      keepalive: true,
    }).catch(() => {});
    this.finish('closed');
  }

  roomHeaders() {
    return { Authorization: 'Bearer ' + this.token, 'X-Room-Instance': this.instance };
  }

  get roomClockDiscontinuous() {
    return this.roomClock && (this.roomClock.regressed || Math.abs(
      (Date.now() - this.roomClockWallSample) - (performance.now() - this.roomClockMonotonicSample),
    ) >= ROOM_CLOCK_DRIFT_LIMIT);
  }

  checkExpiry(revalidate = false) {
    if (this.abort.signal.aborted) return true;
    if (this.localLifetime.remaining <= 0 || this.roomServerTime >= this.roomExpiryLimit) {
      this.finish('expired', ROOM_EXPIRED_MESSAGE);
      return true;
    }
    const expired = this.remainingRoomTime <= 0;
    const clockDiscontinuous = this.roomClockDiscontinuous;
    if (!expired && !clockDiscontinuous && !this.expirySync && !revalidate) return false;
    if (this.roomExtension || clockDiscontinuous || this.expirySync || revalidate) {
      // A sleeping browser may pause its monotonic clock or miss an extension.
      if (this.expirySyncDeadline === undefined) {
        this.expirySyncDeadline = performance.now() + EXPIRY_SYNC_TIME;
        this.expirySync = new Promise(resolve => { this.resumeAfterExpirySync = resolve; });
        if (this.connection?.deliveryTimeout) {
          clearTimeout(this.connection.deliveryTimeout);
          this.connection.deliveryTimeout = null;
        }
        clearTimeout(this.expiryTimer);
        this.expiryTimer = setTimeout(() => this.scheduleRoomExpiry(), EXPIRY_SYNC_TIME);
        void this.syncRoomExpiry(this.expiresAt);
      }
      if (performance.now() < this.expirySyncDeadline) return false;
    }
    this.finish('expired', ROOM_EXPIRED_MESSAGE);
    return true;
  }

  async syncRoomExpiry(previousExpiry, signal = this.abort.signal, expired = true) {
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const started = clockReading();
        const response = await fetch(this.endpoint + '/status', {
          method: 'POST',
          headers: this.roomHeaders(),
          signal,
        });
        const status = response.ok ? await response.json() : undefined;
        if (this.abort.signal.aborted || signal.aborted) return;
        if (!clockSampleIsFresh(started, EXPIRY_SYNC_TIME)) {
          if (this.expirySyncDeadline !== undefined && performance.now() >= this.expirySyncDeadline) return;
          continue;
        }
        if (status) this.updateRoomExpiry(status.expiresAt, status.serverNow, true);
        else if (response.status === 404 && expired && this.expiresAt === previousExpiry) {
          this.finish('expired', ROOM_EXPIRED_MESSAGE);
        }
        return;
      }
    } catch {
      // A queued extension event can still update the deadline before the sync timer ends.
    }
  }

  updateRoomExpiry(expiresAt, serverNow, confirmed = false) {
    if (!Number.isSafeInteger(expiresAt) || (this.expiresAt !== undefined && expiresAt < this.expiresAt)) return;
    this.roomExpiryLimit ??= (Number.isSafeInteger(serverNow) ? serverNow : Date.now()) + maximumSessionLifetime;
    if (expiresAt > this.roomExpiryLimit) return;
    // Signaling queued before a clock discontinuity may carry an old time sample.
    if (!confirmed && this.roomClockDiscontinuous) {
      this.checkExpiry();
      return;
    }
    const extended = this.expiresAt !== undefined && expiresAt > this.expiresAt;
    const freshSample = Number.isSafeInteger(serverNow) && !(serverNow < this.lastRoomClockSample);
    if (freshSample || !this.roomClock) {
      this.lastRoomClockSample = serverNow;
      this.roomClockWallSample = Date.now();
      this.roomClockMonotonicSample = performance.now();
      if (this.roomClock) this.roomClock.advance(serverNow);
      else this.roomClock = new GroupClock(freshSample ? serverNow : this.roomClockWallSample);
    }
    this.expiresAt = expiresAt;
    const synchronized = freshSample && this.remainingRoomTime > 0 && this.expirySyncDeadline !== undefined;
    if (synchronized) {
      this.expirySyncDeadline = undefined;
      this.resumeAfterExpirySync();
      this.expirySync = undefined;
      this.resumeAfterExpirySync = undefined;
      if (this.connection?.verified) this.armDeliveryTimeout(this.connection);
      this.flush();
      if (this.groupControlReady) this.emit('group-control-writable');
    }
    this.scheduleRoomExpiry(extended);
    if (extended || synchronized) this.restartRelay();
  }

  scheduleRoomExpiry(extended = false) {
    clearTimeout(this.expiryTimer);
    if (this.abort.signal.aborted || this.checkExpiry() || this.expiresAt === undefined) return;
    const remaining = this.remainingRoomTime;
    const warning = remaining <= ROOM_WARNING_TIME;
    this.emit('room-expiry', { expiresAt: this.expiresAt, canExtend: this.canExtendRoom, warning, extended });
    if (this.abort.signal.aborted) return;
    const delay = this.expirySync ? this.expirySyncDeadline - performance.now()
      : warning ? remaining : remaining - ROOM_WARNING_TIME;
    this.expiryTimer = setTimeout(() => this.scheduleRoomExpiry(), Math.min(delay, 2_147_483_647));
  }

  finish(state, message) {
    if (this.abort.signal.aborted) return;
    let draining;
    if (state === 'closed' && this.connection?.verified) {
      try {
        const connection = this.connection;
        if (connection.protected) {
          connection.endSent = connection.protected.end();
          connection.draining = true;
        } else {
          this.write(connection, { type: 'end' });
        }
        draining = connection;
      } catch {
        // The peer will detect the disconnect if the channel already closed.
      }
    }
    this.abort.abort();
    this.resumeAfterExpirySync?.();
    clearTimeout(this.socketTimer);
    clearTimeout(this.socketDeadline);
    clearTimeout(this.socketCloseTimer);
    clearTimeout(this.peerTimer);
    clearTimeout(this.expiryTimer);
    this.dropConnection(draining);
    this.socket?.close();
    this.socket = null;
    for (const id of this.pending.keys()) this.emit('delivery', { id, state: 'undelivered' });
    this.pending.clear();
    this.draft.text = '';
    this.remoteDraftText = '';
    this.name = '';
    this.remoteName = '';
    this.token = null;
    this.instance = null;
    this.pairing = null;
    this.#continuity = undefined;
    this.clearContinuityOffer();
    this.status(state, message);
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  status(state, message = messages[state]) {
    if (this.state === state) return;
    this.state = state;
    this.emit('status', { state, message });
  }

  connectSocket() {
    if (this.abort.signal.aborted || this.socket) return;
    clearTimeout(this.socketTimer);
    const url = new URL(this.endpoint + '/ws', location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('roomExtension', '1');
    url.searchParams.set('connectionAttempt', String(++this.socketAttempt));
    let socket;
    try {
      socket = new WebSocket(url, [SOCKET_PROTOCOL, this.token, this.instance]);
    } catch {
      this.finish('error', 'Could not open the room signaling connection.');
      return;
    }
    this.socket = socket;
    this.incoming = Promise.resolve();
    this.outgoing = Promise.resolve();
    this.peerPresent = false;
    this.socketDeadline = setTimeout(() => this.refreshSignaling(), 10_000);
    let queued = 0;
    socket.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string' || data.length > SIGNAL_LIMIT || ++queued > QUEUE_LIMIT) {
        socket.close(4000, 'Invalid signaling traffic');
        return;
      }
      this.incoming = this.incoming.then(async () => {
        if (this.socket !== socket || this.abort.signal.aborted) return;
        await this.onSignal(data, socket);
      }).catch(() => {
        if (this.socket === socket) this.recoverConnection(this.connection);
      }).finally(() => {
        queued--;
      });
    });
    const onClose = ({ code }) => {
      if (this.socket !== socket || this.abort.signal.aborted) return;
      clearTimeout(this.socketDeadline);
      clearTimeout(this.socketCloseTimer);
      this.socketCloseTimer = null;
      this.retireSocket = null;
      this.socket = null;
      this.peerPresent = false;
      clearTimeout(this.peerTimer);
      this.peerTimer = null;
      if (code === 4408) {
        this.finish('expired', ROOM_EXPIRED_MESSAGE);
        return;
      }
      if (code === 4403 || code === 4404 || code === 4407 || (code === 4409 && !this.seat)
        || code === 4400 || code === 4411 || code === 1009 || code === 4429) {
        const message = ({
          4409: 'This room seat is already open on another device.',
          4407: 'This room seat was reconnected elsewhere.',
          4400: 'The room service rejected the connection settings.',
          4411: 'Another device already claimed this invitation. Ask the person who shared it for a new one.',
          1009: 'The room service rejected the connection settings.',
          4429: 'This room reached its connection limit. Start a new room.',
        })[code] ?? 'This room is invalid or has expired. Start a new room.';
        if (code === 4404 && this.wasConnected && this.remainingRoomTime > 0) this.finish('ended');
        else if (code === 4404 && this.remainingRoomTime <= 0) this.finish('expired', message);
        else this.finish('error', message);
        return;
      }
      if (!this.connection?.verified) {
        this.dropConnection();
        this.status('reconnecting');
      }
      this.socketRetries = Math.min(this.socketRetries + 1, RETRY_LIMIT + 1);
      if (this.socketRetries > RETRY_LIMIT && !this.wasConnected) {
        this.finish('error', 'The room service could not be reached.');
        return;
      }
      const delay = this.socketRetries > RETRY_LIMIT ? 30_000
        : Math.min(500 * 2 ** (this.socketRetries - 1), 8_000);
      this.socketTimer = setTimeout(() => this.connectSocket(), delay);
    };
    this.retireSocket = () => onClose({ code: 1006 });
    socket.addEventListener('close', onClose);
  }

  refreshSignaling() {
    if (this.abort.signal.aborted || this.socketCloseTimer) return;
    if (!this.socket) {
      clearTimeout(this.socketTimer);
      this.connectSocket();
      return;
    }
    this.socketCloseTimer = setTimeout(this.retireSocket, 1_500);
    this.socket.close();
  }

  resumeFromBackground() {
    this.scheduleRoomExpiry();
    if (this.abort.signal.aborted || !this.wasConnected || globalThis.document?.hidden) return;
    const hiddenFor = this.hiddenSince === undefined ? 0 : Date.now() - this.hiddenSince;
    this.hiddenSince = undefined;
    const connection = this.connection;
    const state = connection?.pc?.connectionState;
    if (connection?.verified && connection.channel.readyState === 'open'
      && state !== 'failed' && state !== 'disconnected' && state !== 'closed') {
      if (!this.socket || hiddenFor >= RESUME_SIGNAL_TIME) this.refreshSignaling();
      return;
    }
    if (hiddenFor >= RESUME_PEER_TIME || !this.socket) {
      this.peerRetries = 0;
      if (connection) this.recoverConnection(connection);
      this.refreshSignaling();
    }
  }

  async onSignal(raw, socket) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object') return;
    if (message.type === 'ready') {
      if (!this.expectedSeat || message.seat !== this.expectedSeat) {
        this.finish('error', 'The room service assigned the wrong seat. Start a new room.');
        return;
      }
      clearTimeout(this.socketDeadline);
      this.roomExtension = message.roomExtension === true;
      this.socketRetries = 0;
      this.seat = message.seat;
      this.peerPresent = message.peerPresent === true;
      if (this.roomExpiryLimit === undefined && Number.isSafeInteger(message.joinDeadline)) {
        const sampled = Number.isSafeInteger(message.serverNow) ? message.serverNow : Date.now();
        this.roomExpiryLimit = Math.min(sessionExpiryLimit(message.joinDeadline), sampled + maximumSessionLifetime);
      }
      this.updateRoomExpiry(message.expiresAt, message.serverNow);
      if (this.abort.signal.aborted) return;
      if (this.expiresAt === undefined) {
        this.finish('error', 'The room service sent an invalid room deadline. Start a new room.');
        return;
      }
      this.restartRelay();
      if (this.peerPresent && !this.connection) {
        if (this.seat === 'guest' && this.lastNegotiation) this.recoverConnection();
        else await this.initiateConnection();
      }
      return;
    }
    if (message.type === 'room-extended' && this.roomExtension) {
      this.updateRoomExpiry(message.expiresAt, message.serverNow);
      return;
    }
    if (this.checkExpiry()) return;
    if (message.type === 'peer-joined') {
      this.peerPresent = true;
      if (typeof message.roomExtension === 'boolean') {
        this.roomExtension = message.roomExtension;
        this.scheduleRoomExpiry();
      }
      this.restartRelay();
      if (!this.connection) {
        if (this.seat === 'guest' && this.lastNegotiation) this.recoverConnection();
        else await this.initiateConnection();
      }
      return;
    }
    if (message.type === 'peer-left') {
      this.peerPresent = false;
      if (!this.connection?.verified) {
        this.dropConnection();
        this.status('disconnected');
      }
      return;
    }
    if (message.type !== 'signal') return;
    let opened;
    try {
      opened = await this.pairing.open(message);
    } catch {
      return;
    }
    if (this.abort.signal.aborted || this.socket !== socket) return;
    const { type, payload, seq } = opened;
    if (!payload || typeof payload !== 'object') return;
    const { negotiation } = payload;
    if (type === 'restart' && this.seat === 'host') {
      const connection = this.connection;
      if (!connection || connection.id === negotiation) {
        this.recoverConnection(connection);
      } else if (connection.verified && typeof negotiation === 'string') {
        // An authenticated peer may have missed a previous offer while its socket was suspended.
        // A second request for the same older negotiation distinguishes a retry from delayed traffic.
        if (connection.requestedRestart === negotiation) this.recoverConnection(connection);
        else connection.requestedRestart = negotiation;
      }
      return;
    }
    if (typeof negotiation !== 'string') return;
    if (type === 'offer' && this.seat === 'guest' && typeof payload.sdp === 'string') {
      if (!Number.isSafeInteger(seq) || seq <= (this.latestOfferSequence ?? 0)) return;
      this.latestOfferSequence = seq;
      if (this.connection?.id === negotiation) return;
      this.dropConnection();
      if (this.wasConnected) this.status('reconnecting');
      if (this.abort.signal.aborted || this.socket !== socket) return;
      const connection = await this.newConnection(negotiation);
      if (!connection || !this.isCurrent(connection)) return;
      try {
        connection.offer = payload.sdp;
        await connection.pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp });
        if (!this.isCurrent(connection)) return;
        const answer = await connection.pc.createAnswer();
        if (!this.isCurrent(connection)) return;
        await this.publishDescription(connection, answer);
      } catch {
        this.recoverConnection(connection);
      }
      return;
    }
    const connection = this.connection;
    if (!connection || connection.id !== negotiation || !connection.pc) return;
    if (type.startsWith('renew-')) {
      await this.onRelayRenewal(type, payload, connection, socket);
      return;
    }
    if (type === 'answer' && this.seat === 'host' && typeof payload.sdp === 'string' && connection.answer === undefined) {
      connection.answer = payload.sdp;
      await connection.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp });
    }
    if (type === 'ice' && payload.candidate && connection.pc.remoteDescription) {
      try {
        if (connection.verified) {
          if (!this.relaySignalingCurrent(connection, socket, negotiation)) return;
          const renewal = connection.relayRenewal;
          if (renewal && (renewal.cancelled || !this.relayRenewalCurrent(connection, renewal))) return;
          const fragments = iceFragments(connection.pc.remoteDescription.sdp);
          const fragment = iceCandidateFragment(payload.candidate);
          if (fragment && fragments.size && !fragments.has(fragment)) return;
        }
        await connection.pc.addIceCandidate(payload.candidate);
      } catch (error) {
        if (!connection.verified) throw error;
        // Reject ICE candidates from a rolled-back offer.
      }
    }
  }

  sendSignal(type, payload, connection, renewal) {
    const authenticatedRenewal = type.startsWith('renew-');
    const ice = type === 'ice';
    const socket = ice && renewal?.committed ? this.socket : renewal?.socket ?? this.socket;
    const canSend = () => {
      if (this.abort.signal.aborted || this.socket !== socket || socket?.readyState !== WebSocket.OPEN
        || connection && !this.isCurrent(connection)) return false;
      if (!renewal) return !authenticatedRenewal;
      if (ice && renewal.committed ? !this.relaySignalingCurrent(connection, socket, renewal.negotiation)
        : !this.relayRenewalCurrent(connection, renewal)) return false;
      if (ice) return connection.renewalCandidates === renewal && renewal.sent && !renewal.cancelled;
      return connection.relayRenewal === renewal && (type === 'renew-retry' || !renewal.cancelled);
    };
    const operation = this.outgoing.then(async () => {
      if (!canSend()) return false;
      let authenticated = payload;
      if (authenticatedRenewal) {
        const continuityTag = await this.pairing.authenticateContinuity(this.#continuity?.key, renewalTranscript(type, payload));
        if (!canSend()) return false;
        authenticated = { ...payload, continuityTag };
      }
      const envelope = await this.pairing.seal(type, authenticated);
      if (!canSend()) return false;
      socket.send(JSON.stringify(envelope));
      if (type === 'renew-offer' || type === 'renew-answer') renewal.sent = true;
      if (type === 'renew-answer') renewal.committed = true;
      return true;
    });
    this.outgoing = operation.catch(() => {
      if (!renewal && this.socket === socket
        && (!connection || this.isCurrent(connection))) this.recoverConnection(connection);
      return false;
    });
    return this.outgoing;
  }

  async initiateConnection() {
    if (!this.peerPresent || this.connection || this.abort.signal.aborted) return;
    if (this.seat !== 'host') return;
    const negotiation = crypto.randomUUID();
    const connection = await this.newConnection(negotiation);
    if (!connection || !this.isCurrent(connection)) return;
    this.attachChannel(connection, connection.pc.createDataChannel('text', { ordered: true }));
    const offer = await connection.pc.createOffer();
    if (!this.isCurrent(connection)) return;
    await this.publishDescription(connection, offer);
  }

  async publishDescription(connection, description, type = description.type, renewal) {
    // Preserve the exact exchanged SDP before browsers append ICE candidates.
    const sdp = description.sdp;
    let payload = { negotiation: connection.id, sdp };
    if (renewal) {
      if (!this.relayRenewalCurrent(connection, renewal)) return false;
      const { negotiation, expiresAt, attempt } = renewal;
      payload = { negotiation, expiresAt, attempt, sdp };
      renewal.previousCandidates = {
        renewal: connection.renewalCandidates, fragments: connection.iceFragments, buffered: connection.candidates,
      };
      connection.renewalCandidates = renewal;
      connection.candidates = [];
      if (type === 'renew-answer') renewal.settingAnswer = true;
    } else if (type === 'offer' || type === 'answer') {
      connection[type] = sdp;
    }
    connection.iceFragments = iceFragments(sdp);
    await connection.pc.setLocalDescription(description);
    if (!this.isCurrent(connection) || renewal && !this.relayRenewalCurrent(connection, renewal)) return false;
    const { id: negotiation, candidates } = connection;
    const published = this.sendSignal(type, payload, connection, renewal);
    connection.candidates = null;
    for (const candidate of candidates) void this.sendSignal('ice', { negotiation, candidate }, connection, renewal);
    return published;
  }

  async newConnection(id) {
    clearTimeout(this.peerTimer);
    this.peerTimer = null;
    this.lastNegotiation = id;
    const connection = {
      id,
      sent: new Set(),
      verified: false,
      frames: Promise.resolve(),
      candidates: [],
      abort: new AbortController(),
      relayExpiresAt: this.expiresAt,
    };
    this.connection = connection;
    const iceServers = await this.relayServers(connection);
    if (!this.isCurrent(connection)) return null;
    connection.deadline = setTimeout(() => this.recoverConnection(connection), 20_000);
    const pc = new RTCPeerConnection({ iceServers });
    connection.pc = pc;
    pc.addEventListener('icecandidate', ({ candidate }) => {
      if (candidate && this.isCurrent(connection)) {
        const renewal = connection.renewalCandidates;
        const data = candidate.toJSON();
        const fragment = iceCandidateFragment(data);
        const fragments = connection.iceFragments;
        if (fragment && fragments?.size && !fragments.has(fragment)) return;
        if (connection.rolledBackIceFragments?.size && !fragments?.has(fragment)
          && (!fragment || connection.rolledBackIceFragments.has(fragment))) return;
        if (connection.candidates) connection.candidates.push(data);
        else void this.sendSignal('ice', { negotiation: id, candidate: data }, connection, renewal);
      }
    });
    pc.addEventListener('connectionstatechange', () => {
      if (!this.isCurrent(connection)) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.recoverConnection(connection);
      } else if (pc.connectionState === 'disconnected') {
        this.status('reconnecting');
        clearTimeout(connection.disconnection);
        connection.disconnection = setTimeout(() => this.recoverConnection(connection), 4_000);
      } else if (pc.connectionState === 'connected') {
        clearTimeout(connection.disconnection);
        if (connection.verified) {
          this.status('connected');
          void this.reportRoute(connection);
          connection.draftRevision = null;
          this.flush();
        }
      }
    });
    pc.addEventListener('datachannel', ({ channel }) => {
      if (this.seat === 'guest' && channel.label === 'text' && this.isCurrent(connection) && !connection.channel) {
        this.attachChannel(connection, channel);
      } else {
        channel.close();
      }
    });
    return connection;
  }

  restartRelay() {
    const connection = this.connection;
    const expiresAt = this.expiresAt;
    const socket = this.socket;
    if (this.seat !== 'host' || !connection?.verified) return;
    const active = connection.relayRenewal;
    if (active) {
      if (connection.renewalTimeout && !this.relayRenewalCurrent(connection, active)) {
        void this.retryRelayRenewal(connection, active);
      }
      return;
    }
    if (connection.renewalRetry && connection.renewalTarget !== expiresAt) {
      clearTimeout(connection.renewalRetry);
      connection.renewalRetry = undefined;
    }
    if (!this.peerPresent || !Number.isSafeInteger(expiresAt) || connection.relayExpiresAt >= expiresAt
      || connection.route === 'direct' || connection.renewalRetry) return;
    const renewal = { socket, expiresAt, negotiation: connection.id };
    if (!this.relayRenewalCurrent(connection, renewal)) return;
    if (connection.renewalTarget !== expiresAt) {
      connection.renewalTarget = expiresAt;
      connection.renewalAttempts = 0;
    }
    if (connection.renewalAttempts >= RELAY_RENEWAL_ATTEMPTS) return;
    renewal.attempt = ++connection.renewalAttempts;
    connection.relayRenewal = renewal;
    void this.renewHostRelay(connection, renewal);
  }

  relaySignalingCurrent(connection, socket, negotiation) {
    return this.isCurrent(connection) && !this.checkExpiry() && !this.expirySync && this.remainingRoomTime > 0
      && connection.verified && connection.id === negotiation
      && this.socket === socket && socket?.readyState === WebSocket.OPEN;
  }

  relayRenewalCurrent(connection, { socket, expiresAt, negotiation }) {
    return this.roomExtension && this.relaySignalingCurrent(connection, socket, negotiation) && this.expiresAt === expiresAt;
  }

  async onRelayRenewal(type, payload, connection, socket) {
    const { negotiation, expiresAt, attempt, sdp, continuityTag } = payload;
    const offer = type === 'renew-offer';
    if (!Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(attempt)
      || attempt < 1 || attempt > RELAY_RENEWAL_ATTEMPTS) return;
    if (offer ? this.seat !== 'guest' || typeof sdp !== 'string'
      : this.seat !== 'host' || !(type === 'renew-answer' && typeof sdp === 'string'
        || type === 'renew-retry' && sdp === undefined)) return;
    const renewal = offer ? { negotiation, expiresAt, attempt, socket } : connection.relayRenewal;
    const canReceive = () => {
      if (!renewal || !this.relayRenewalCurrent(connection, renewal)) return false;
      if (!offer) return connection.relayRenewal === renewal && !renewal.cancelled && !renewal.settingAnswer
        && renewal.sent && renewal.socket === socket && renewal.expiresAt === expiresAt && renewal.attempt === attempt;
      const previous = connection.receivedRenewal;
      return !connection.relayRenewal && (!previous || expiresAt > previous.expiresAt
        || expiresAt === previous.expiresAt && attempt > previous.attempt);
    };
    if (!canReceive() || !await this.pairing.verifyContinuity(
      this.#continuity?.key, renewalTranscript(type, { negotiation, expiresAt, attempt, sdp }), continuityTag,
    ) || !canReceive()) return;

    if (offer) {
      connection.receivedRenewal = { expiresAt, attempt };
      connection.relayRenewal = renewal;
      await this.renewGuestRelay(connection, renewal, sdp);
    } else if (type === 'renew-retry') {
      await this.retryRelayRenewal(connection, renewal);
    } else {
      clearTimeout(connection.renewalTimeout);
      connection.renewalTimeout = undefined;
      renewal.settingAnswer = true;
      try {
        await connection.pc.setRemoteDescription({ type: 'answer', sdp });
        if (this.relayRenewalCurrent(connection, renewal)) {
          connection.relayExpiresAt = expiresAt;
          renewal.committed = true;
          renewal.previousConfiguration = undefined;
          renewal.previousCandidates = undefined;
          connection.relayRenewal = undefined;
          this.restartRelay();
          return;
        }
      } catch {
        // A rejected answer can leave the local offer pending.
      }
      await this.retryRelayRenewal(connection, renewal);
    }
  }

  async renewGuestRelay(connection, renewal, sdp) {
    try {
      if (!await this.refreshRelayConfiguration(connection, renewal) || !this.relayRenewalCurrent(connection, renewal)) return;
      await connection.pc.setRemoteDescription({ type: 'offer', sdp });
      if (!this.relayRenewalCurrent(connection, renewal)) return;
      const answer = await connection.pc.createAnswer();
      if (await this.publishDescription(connection, answer, 'renew-answer', renewal)
        && this.isCurrent(connection) && connection.relayRenewal === renewal) {
        renewal.previousConfiguration = undefined;
        renewal.previousCandidates = undefined;
        connection.relayRenewal = undefined;
      }
    } catch {
      // Keep the verified data channel when the remote offer can be rolled back.
    } finally {
      await this.retryRelayRenewal(connection, renewal);
    }
  }

  async renewHostRelay(connection, renewal) {
    try {
      if (!await this.refreshRelayConfiguration(connection, renewal) || !this.relayRenewalCurrent(connection, renewal)) return;
      const offer = await connection.pc.createOffer({ iceRestart: true });
      if (!await this.publishDescription(connection, offer, 'renew-offer', renewal)
        || !this.relayRenewalCurrent(connection, renewal)) return;
      if (connection.relayRenewal === renewal && !renewal.cancelled && !renewal.settingAnswer) {
        connection.renewalTimeout = setTimeout(() => {
          void this.retryRelayRenewal(connection, renewal);
        }, 9_000);
      }
    } catch {
      // The previous ICE route can keep carrying data while the host retries.
    } finally {
      if (!connection.renewalTimeout && !renewal.settingAnswer) await this.retryRelayRenewal(connection, renewal);
    }
  }

  async retryRelayRenewal(connection, renewal) {
    if (!this.isCurrent(connection) || connection.relayRenewal !== renewal || renewal.cancelled) return;
    renewal.cancelled = true;
    clearTimeout(connection.renewalTimeout);
    connection.renewalTimeout = undefined;
    let recover = false;
    try {
      if (connection.pc.signalingState === 'have-local-offer') {
        await connection.pc.setLocalDescription({ type: 'rollback' });
      } else if (connection.pc.signalingState === 'have-remote-offer') {
        await connection.pc.setRemoteDescription({ type: 'rollback' });
      } else if (renewal.settingAnswer) {
        // An applied answer cannot be rolled back. Start a new negotiation if commit fails.
        recover = true;
      }
      if (!recover && this.isCurrent(connection) && renewal.previousConfiguration) {
        connection.pc.setConfiguration(renewal.previousConfiguration);
      }
    } catch {
      recover = true;
    } finally {
      renewal.previousConfiguration = undefined;
    }
    if (recover) {
      while (this.isCurrent(connection) && !this.checkExpiry()) {
        if (!this.expirySync) {
          this.recoverConnection(connection);
          break;
        }
        await this.expirySync;
      }
      return;
    }
    if (!this.isCurrent(connection)) return;
    if (connection.renewalCandidates === renewal) {
      connection.rolledBackIceFragments ??= new Set();
      for (const fragment of connection.iceFragments) connection.rolledBackIceFragments.add(fragment);
      const { renewal: previousRenewal, fragments, buffered } = renewal.previousCandidates;
      connection.renewalCandidates = previousRenewal;
      connection.iceFragments = fragments;
      connection.candidates = buffered;
      renewal.previousCandidates = undefined;
    }
    const { negotiation, expiresAt, attempt, socket } = renewal;
    if (this.seat === 'guest') {
      await this.sendSignal('renew-retry', { negotiation, expiresAt, attempt }, connection, renewal);
      if (this.isCurrent(connection) && connection.relayRenewal === renewal) connection.relayRenewal = undefined;
    } else {
      connection.relayRenewal = undefined;
      if (this.expiresAt !== expiresAt || this.socket !== socket) this.restartRelay();
      else if (attempt < RELAY_RENEWAL_ATTEMPTS) {
        connection.renewalRetry = setTimeout(() => {
          connection.renewalRetry = undefined;
          this.restartRelay();
        }, 500 * 2 ** (attempt - 1));
      }
    }
  }

  async refreshRelayConfiguration(connection, renewal) {
    if (!this.relayRenewalCurrent(connection, renewal)) return false;
    const iceServers = await this.relayServers(connection, renewal);
    if (!iceServers?.some(server => server?.username) || !this.relayRenewalCurrent(connection, renewal)) return false;
    try {
      const previous = connection.pc.getConfiguration();
      connection.pc.setConfiguration({ ...previous, iceServers });
      renewal.previousConfiguration = previous;
      return true;
    } catch {
      // Preserve the working ICE configuration when the browser rejects the update.
      return false;
    }
  }

  async relayServers(connection, renewal, retried = false) {
    const previousExpiry = this.expiresAt;
    const renewing = renewal !== undefined;
    const request = renewing ? new AbortController() : connection.abort;
    const cancel = () => request.abort();
    if (renewing) connection.abort.signal.addEventListener('abort', cancel, { once: true });
    const timeout = setTimeout(cancel, 8_000);
    try {
      const response = await fetch(this.endpoint + '/turn', {
        method: 'POST',
        headers: this.roomHeaders(),
        signal: request.signal,
      });
      if (!this.isCurrent(connection)) return renewing ? null : [];
      if (renewing && (request.signal.aborted || !this.relayRenewalCurrent(connection, renewal))) return null;
      if ([401, 403, 404].includes(response.status)) {
        if (renewing) return null;
        if (response.status === 404 && this.roomExtension && !retried) {
          // A relay request can span an extension that invalidates the former credentials.
          if (this.expiresAt === previousExpiry) await this.syncRoomExpiry(previousExpiry, request.signal, false);
          if (!this.isCurrent(connection)) return [];
          if (this.expiresAt > previousExpiry && !request.signal.aborted) {
            connection.relayExpiresAt = this.expiresAt;
            clearTimeout(timeout);
            return this.relayServers(connection, undefined, true);
          }
        }
        this.finish('error', 'This room is invalid or has expired. Start a new room.');
        return [];
      }
      if (response.ok) {
        const { iceServers } = await response.json();
        if (renewing && (request.signal.aborted || !this.relayRenewalCurrent(connection, renewal))) return null;
        if (Array.isArray(iceServers)) return iceServers;
      }
    } catch {
      // Direct candidates remain available when the relay service cannot respond.
    } finally {
      clearTimeout(timeout);
      if (renewing) connection.abort.signal.removeEventListener('abort', cancel);
    }
    return renewing ? null : [];
  }

  attachChannel(connection, channel) {
    connection.channel = channel;
    if (!channel.ordered || channel.maxPacketLifeTime != null || channel.maxRetransmits != null) {
      this.recoverConnection(connection);
      return;
    }
    const open = () => {
      if (!this.isCurrent(connection) || connection.challenge) return;
      try {
        connection.challenge = this.pairing.newChallenge();
        this.writeUnprotected(connection, { type: 'challenge', challenge: connection.challenge });
      } catch {
        this.recoverConnection(connection);
      }
    };
    channel.bufferedAmountLowThreshold = HIGH_WATER / 2;
    channel.addEventListener('open', open);
    channel.addEventListener('bufferedamountlow', () => {
      if (!this.isCurrent(connection)) return;
      if (connection.verified && this.bufferedAmount(connection) < HIGH_WATER) this.emit('group-control-writable');
      this.flush();
    });
    for (const type of ['close', 'error']) {
      channel.addEventListener(type, () => this.recoverConnection(connection));
    }
    let queued = 0;
    channel.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string' || data.length > FRAME_LIMIT || ++queued > QUEUE_LIMIT) {
        this.recoverConnection(connection);
        return;
      }
      connection.frames = connection.frames.then(async () => {
        if (this.isCurrent(connection)) await this.onFrame(connection, data);
      }).catch(() => this.recoverConnection(connection)).finally(() => { queued--; });
    });
    if (channel.readyState === 'open') open();
  }

  async onFrame(connection, raw) {
    if (this.checkExpiry()) return;
    while (this.expirySync) {
      await this.expirySync;
      if (!this.isCurrent(connection) || this.checkExpiry()) return;
    }
    let frame = JSON.parse(raw);
    if (this.postQuantum && (frame?.type === 'pq-wire-fragment' || connection.wireFragments)) {
      frame = this.readProtectedWire(connection, frame);
      if (!frame) return;
    }
    if (connection.protected) {
      if (!connection.protected.readyReceived) {
        const ready = await connection.protected.receiveHandshake(frame);
        if (ready) await this.beginContinuity(connection);
        return;
      }
      frame = await (connection.verified ? connection.protected.read(frame) : connection.protected.readContinuity(frame));
      if (!frame || !this.isCurrent(connection) || this.checkExpiry()) return;
      while (this.expirySync) {
        await this.expirySync;
        if (!this.isCurrent(connection) || this.checkExpiry()) return;
      }
    }
    if (!connection.verified) {
      if (connection.continuityBinding) {
        await this.receiveContinuity(connection, frame);
        return;
      }
      let proof;
      if (frame.type === 'challenge' && !connection.remoteChallenge) {
        connection.remoteChallenge = frame.challenge;
        const tag = await this.pairing.confirm(connection.challenge, frame.challenge);
        proof = { type: 'proof', tag };
      } else if (frame.type !== 'proof' || !connection.remoteChallenge
        || !await this.pairing.verifyConfirmation(connection.challenge, connection.remoteChallenge, frame.tag)) {
        throw new Error('Peer authentication failed.');
      }
      if (!this.isCurrent(connection) || this.checkExpiry()) return;
      while (this.expirySync) {
        await this.expirySync;
        if (!this.isCurrent(connection) || this.checkExpiry()) return;
      }
      if (proof) {
        this.writeUnprotected(connection, proof);
        return;
      }
      if (this.postQuantum) {
        connection.protected = new PostQuantumPairChannel({
          pairing: this.pairing,
          seat: this.seat,
          negotiation: connection.id,
          challenge: connection.challenge,
          remoteChallenge: connection.remoteChallenge,
          now: () => this.roomServerTime,
          send: (frame, terminal, canSend) => this.writeProtectedWire(connection, frame, terminal, canSend),
          fail: () => this.recoverConnection(connection),
          writable: () => {
            if (this.isCurrent(connection) && connection.verified
              && this.bufferedAmount(connection) < HIGH_WATER) {
              this.emit('group-control-writable');
              this.flush();
            }
          },
        });
        await connection.protected.start();
      } else {
        await this.beginContinuity(connection);
      }
      return;
    }
    if (this.postQuantum && !connection.protected) throw new Error('Post-quantum peer protection is unavailable.');
    if (frame.type === 'end') {
      this.finish('ended');
      return;
    }
    if (++this.incomingFrames > INCOMING_FRAME_LIMIT) {
      this.finish('error', 'Incoming traffic reached the conversation limit. Start a new room.');
      return;
    }
    if (frame.type === 'ack' && this.pending.delete(frame.id)) {
      connection.sent.delete(frame.id);
      this.armDeliveryTimeout(connection);
      this.emit('delivery', { id: frame.id, state: 'delivered' });
      return;
    }
    if (!this.bootstrapOnly && frame.type === 'name') {
      if (this.remoteName) return;
      const name = normalizePeerName(frame.name);
      if (!name) return;
      this.remoteName = name;
      this.emit('name', { name });
      return;
    }
    if (frame.type === 'group-control') {
      if (frame.control && typeof frame.control === 'object') this.emit('group-control', frame.control);
      return;
    }
    if (this.bootstrapOnly || (frame.type !== 'draft' && frame.type !== 'commit')) return;
    if (typeof frame.text !== 'string' || utf8ByteLength(frame.text) > LIMIT) {
      throw new Error('This text exceeds the session message limit.');
    }
    if (!Number.isSafeInteger(frame.revision) || frame.revision < 0) return;
    if (frame.type === 'draft') {
      if (frame.revision < this.remoteRevision) return;
      if (frame.revision === this.remoteRevision && frame.text !== this.remoteDraftText) return;
      if (frame.revision > this.lastIncomingDraft) {
        // Commits also create empty draft revisions, so reserve room for each of them.
        if (++this.incomingDrafts > DRAFT_LIMIT + COMMIT_LIMIT + 1) {
          this.finish('error', 'Incoming drafts reached the conversation limit. Start a new room.');
          return;
        }
        this.lastIncomingDraft = frame.revision;
      }
      this.remoteRevision = frame.revision;
      this.remoteDraftText = frame.text;
      this.emit('draft', { text: frame.text });
      return;
    }
    if (typeof frame.id !== 'string' || frame.id.length > 64 || !Number.isSafeInteger(frame.sequence)
      || frame.sequence < 1) return;
    if (frame.sequence > COMMIT_LIMIT) {
      this.finish('error', 'Incoming messages reached the conversation limit. Start a new room.');
      return;
    }
    if (frame.sequence > this.receiveSequence + 1) return;
    if (frame.sequence === this.receiveSequence + 1) {
      this.receiveSequence = frame.sequence;
      if (frame.revision >= this.remoteRevision) {
        this.remoteRevision = frame.revision;
        this.remoteDraftText = '';
        this.emit('draft', { text: '' });
      }
      this.emit('commit', { id: frame.id, text: frame.text });
    }
    if (this.isCurrent(connection)) this.write(connection, { type: 'ack', id: frame.id });
  }

  async continuityCurrent(connection) {
    while (this.isCurrent(connection) && !this.checkExpiry()) {
      if (!this.expirySync) return true;
      await this.expirySync;
    }
    return false;
  }

  async beginContinuity(connection) {
    const { id, offer, answer, challenge, remoteChallenge } = connection;
    if (typeof offer !== 'string' || typeof answer !== 'string') throw new Error('Peer negotiation is incomplete.');
    const descriptionBytes = utf8.encode(JSON.stringify([offer, answer]));
    let hash;
    let descriptions;
    try {
      hash = new Uint8Array(await crypto.subtle.digest('SHA-256', descriptionBytes));
      descriptions = [...hash];
    } finally {
      descriptionBytes.fill(0);
      hash?.fill(0);
    }
    const challenges = this.seat === 'host' ? [challenge, remoteChallenge] : [remoteChallenge, challenge];
    const mls = connection.protected?.group;
    if (!await this.continuityCurrent(connection)) return;
    connection.continuityBinding = [id, ...challenges, descriptions,
      mls ? [mls.groupId, mls.epoch, mls.epochConfirmation] : null];
    if (this.seat === 'guest') {
      connection.expectedContinuityFrame = 'continuity-offer';
      return;
    }
    if (!this.#continuity) {
      // Retries before the first successful proof use the same recipient key.
      this.#continuityOffer ??= this.pairing.createContinuityOffer().catch(error => {
        this.#continuityOffer = undefined;
        throw error;
      });
    }
    const { publicKey } = this.#continuity ?? await this.#continuityOffer;
    if (!await this.continuityCurrent(connection)) return;
    connection.expectedContinuityFrame = 'continuity-answer';
    await this.writeContinuity(connection, { type: 'continuity-offer', publicKey });
  }

  async receiveContinuity(connection, frame) {
    if (frame?.type !== connection.expectedContinuityFrame) throw new Error('Peer continuity authentication failed.');
    let continuity = this.#continuity;
    if (frame.type === 'continuity-offer') {
      if (continuity && continuity.publicKey !== frame.publicKey) throw new Error('Peer continuity authentication failed.');
      continuity ??= await this.pairing.createContinuityAnswer(frame.publicKey);
      if (!await this.continuityCurrent(connection)) return;
      // Retain the shared key and encrypted envelope even if the first confirmation is lost.
      this.#continuity = continuity;
      connection.expectedContinuityFrame = 'continuity-proof';
      const { encapsulation, ciphertext, key } = continuity;
      const tag = await this.pairing.authenticateContinuity(key, this.continuityTranscript(connection, continuity));
      if (!await this.continuityCurrent(connection)) return;
      await this.writeContinuity(connection, { type: 'continuity-answer', encapsulation, ciphertext, tag });
      return;
    }
    if (frame.type === 'continuity-answer') {
      const { encapsulation, ciphertext } = frame;
      if (continuity) {
        if (continuity.encapsulation !== encapsulation || continuity.ciphertext !== ciphertext) {
          throw new Error('Peer continuity authentication failed.');
        }
      } else {
        const offer = await this.#continuityOffer;
        const key = await offer.open(encapsulation, ciphertext);
        continuity = { publicKey: offer.publicKey, encapsulation, ciphertext, key };
      }
    }
    const transcript = this.continuityTranscript(connection, continuity);
    if (!await this.pairing.verifyContinuity(continuity.key, transcript, frame.tag)) {
      throw new Error('Peer continuity authentication failed.');
    }
    if (!await this.continuityCurrent(connection)) return;
    if (frame.type === 'continuity-answer') {
      this.#continuity = continuity;
      this.clearContinuityOffer();
      const tag = await this.pairing.authenticateContinuity(continuity.key, transcript);
      if (!await this.continuityCurrent(connection)) return;
      await this.writeContinuity(connection, { type: 'continuity-proof', tag });
    }
    if (await this.continuityCurrent(connection)) this.verifyConnection(connection);
  }

  continuityTranscript(connection, { publicKey, encapsulation, ciphertext }) {
    return ['data channel', connection.continuityBinding, publicKey, encapsulation, ciphertext];
  }

  writeContinuity(connection, frame) {
    if (connection.protected) return connection.protected.sendHandshakeRecord('pq-continuity', frame);
    this.writeUnprotected(connection, frame);
  }

  clearContinuityOffer() {
    void this.#continuityOffer?.then(offer => offer.destroy(), () => {});
    this.#continuityOffer = undefined;
  }

  verifyConnection(connection) {
    connection.verified = true;
    this.wasConnected = true;
    clearTimeout(connection.deadline);
    this.peerRetries = 0;
    this.status('connected');
    this.scheduleRoomExpiry();
    this.restartRelay();
    void this.reportRoute(connection);
    this.flush();
  }

  get groupControlReady() {
    return !this.checkExpiry() && !this.expirySync
      && this.connection?.verified === true && this.connection.channel.readyState === 'open'
      && this.remainingRoomTime > 0 && !this.abort.signal.aborted;
  }

  get groupControlChannel() {
    return this.groupControlReady ? this.connection.channel : null;
  }

  sendGroupControl(control, canSend) {
    if (!this.groupControlReady || this.bufferedAmount(this.connection) >= HIGH_WATER) {
      throw new Error('The verified connection is unavailable.');
    }
    return this.write(this.connection, { type: 'group-control', control }, canSend);
  }

  freezeGroup() {
    this.groupFrozen = true;
  }

  resumePair() {
    this.groupFrozen = false;
    if (this.connection) this.connection.draftRevision = null;
    this.flush();
  }

  bufferedAmount(connection) {
    return connection.channel.bufferedAmount + (connection.protected?.queuedBytes ?? 0);
  }

  write(connection, frame, canSend) {
    if (connection.protected) return connection.protected.write(frame, canSend);
    if (this.postQuantum) throw new Error('Post-quantum peer protection is unavailable.');
    if (canSend && !canSend()) return false;
    this.writeUnprotected(connection, frame);
    return true;
  }

  writeUnprotected(connection, frame) {
    connection.channel.send(JSON.stringify(frame));
  }

  async writeProtectedWire(connection, frame, terminal = false, canSend) {
    const allowed = () => (!connection.draining || terminal) && (!canSend || canSend());
    while (allowed() && this.isCurrent(connection) && !this.checkExpiry() && this.expirySync) {
      await this.expirySync;
    }
    if (!allowed()) return false;
    if ((!this.isCurrent(connection) && !connection.draining) || connection.channel.readyState !== 'open') {
      throw new Error('The protected peer connection closed.');
    }
    const wire = JSON.stringify(frame);
    const maxMessageSize = connection.pc.sctp?.maxMessageSize || FRAME_LIMIT;
    if (wire.length <= maxMessageSize) {
      if (!allowed()) return false;
      connection.channel.send(wire);
      return true;
    }
    // Reserve space for base64url framing, escaping and fragment headers.
    const limit = Math.floor(maxMessageSize) - 256;
    if (limit < 768 || wire.length > FRAME_LIMIT) throw new Error('The protected peer frame is too large.');
    for (let offset = 0; offset < wire.length; offset += limit) {
      if (!allowed()) {
        if (offset === 0) return false;
        throw new Error('The protected peer frame was interrupted.');
      }
      const end = offset + limit;
      this.writeUnprotected(connection, {
        type: 'pq-wire-fragment', offset, final: end >= wire.length, text: wire.slice(offset, end),
      });
    }
    return true;
  }

  readProtectedWire(connection, frame) {
    const fragments = connection.wireFragments ?? { length: 0, parts: [] };
    if (!connection.protected || frame?.type !== 'pq-wire-fragment' || typeof frame.text !== 'string'
      || typeof frame.final !== 'boolean' || frame.text.length < (frame.final ? 1 : 768)
      || frame.offset !== fragments.length || fragments.length + frame.text.length > FRAME_LIMIT) {
      throw new Error('Invalid protected peer fragment.');
    }
    fragments.parts.push(frame.text);
    fragments.length += frame.text.length;
    if (!frame.final) {
      connection.wireFragments = fragments;
      return;
    }
    connection.wireFragments = undefined;
    return JSON.parse(fragments.parts.join(''));
  }

  async reportRoute(connection) {
    let type = 'unknown';
    try {
      const stats = await connection.pc.getStats();
      const transport = [...stats.values()].find(stat => stat.type === 'transport' && stat.selectedCandidatePairId);
      const pair = transport && stats.get(transport.selectedCandidatePairId);
      const local = stats.get(pair?.localCandidateId)?.candidateType;
      const remote = stats.get(pair?.remoteCandidateId)?.candidateType;
      if (local === 'relay' || remote === 'relay') type = 'relay';
      else if (local && remote) type = 'direct';
    } catch {
      // Some browsers do not expose the selected pair.
    }
    if (this.isCurrent(connection)) {
      connection.route = type;
      this.emit('route', { type });
      this.restartRelay();
    }
  }

  armDeliveryTimeout(connection) {
    clearTimeout(connection.deliveryTimeout);
    connection.deliveryTimeout = null;
    if (connection.sent.size) {
      connection.deliveryTimeout = setTimeout(() => this.recoverConnection(connection), 15_000);
    }
  }

  flush() {
    if (this.checkExpiry() || this.expirySync) return;
    const connection = this.connection;
    const channel = connection?.channel;
    if (this.bootstrapOnly || !connection?.verified || channel.readyState !== 'open') return;
    try {
      // Send the optional name after verification and before conversation frames.
      if (this.name && !connection.sentName) {
        if (this.bufferedAmount(connection) >= HIGH_WATER) return;
        this.write(connection, { type: 'name', name: this.name });
        connection.sentName = true;
      }
      for (const [id, frame] of this.pending) {
        if (connection.sent.has(id)) continue;
        if (this.bufferedAmount(connection) >= HIGH_WATER) return;
        this.write(connection, frame);
        connection.sent.add(id);
        if (!connection.deliveryTimeout) this.armDeliveryTimeout(connection);
      }
      if (!this.groupFrozen && this.bufferedAmount(connection) < HIGH_WATER && connection.draftRevision !== this.draft.revision) {
        this.write(connection, this.draft);
        connection.draftRevision = this.draft.revision;
      }
    } catch {
      this.recoverConnection(connection);
    }
  }

  recoverConnection(connection) {
    if (this.abort.signal.aborted || connection && !this.isCurrent(connection)) return;
    const id = connection?.id ?? this.lastNegotiation;
    this.dropConnection();
    if (!this.peerPresent) {
      if (this.socketRetries > RETRY_LIMIT && !this.wasConnected) {
        this.finish('error', 'The room service could not be reached.');
        return;
      }
      this.status('disconnected');
      return;
    }
    this.status('reconnecting');
    if (this.peerTimer) return;
    if (++this.peerRetries > RETRY_LIMIT) {
      if (this.wasConnected || this.seat === 'host') {
        this.peerRetries = 0;
        this.refreshSignaling();
        return;
      }
      this.finish('error', 'A private connection could not be established. Start a new room.');
      return;
    }
    const delay = Math.min(500 * this.peerRetries, 4_000);
    this.peerTimer = setTimeout(() => {
      this.peerTimer = null;
      if (this.seat === 'guest') {
        if (!this.connection) {
          void this.sendSignal('restart', { negotiation: id });
          this.recoverConnection();
        }
      } else {
        void this.initiateConnection().catch(() => this.recoverConnection(this.connection));
      }
    }, delay);
  }

  isCurrent(connection) {
    return !this.abort.signal.aborted && this.connection === connection;
  }

  dropConnection(draining) {
    const connection = this.connection;
    if (!connection) return;
    this.connection = null;
    clearTimeout(connection.deadline);
    clearTimeout(connection.disconnection);
    clearTimeout(connection.deliveryTimeout);
    clearTimeout(connection.renewalTimeout);
    clearTimeout(connection.renewalRetry);
    connection.abort.abort();
    if (connection === draining) {
      const closeAfterEnd = () => {
        connection.draining = false;
        connection.protected?.destroy();
        // Give SCTP a bounded opportunity to transmit the queued end frame.
        connection.channel.addEventListener('close', () => connection.pc.close(), { once: true });
        setTimeout(() => connection.pc.close(), 250);
        connection.channel.close();
      };
      if (connection.endSent) {
        const timeout = setTimeout(closeAfterEnd, 1_000);
        const end = () => {
          if (!connection.draining) return;
          clearTimeout(timeout);
          closeAfterEnd();
        };
        void connection.endSent.then(end, end);
      } else {
        closeAfterEnd();
      }
    } else {
      connection.protected?.destroy();
      connection.channel?.close();
      connection.pc?.close();
    }
    if (connection.verified) this.emit('route', { type: 'unknown' });
  }
}
