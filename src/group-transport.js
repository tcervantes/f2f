import { GroupClock } from './group-clock.js';
import { LocalSessionLifetime, sessionExpiryLimit } from './session-limits.js';
import { base64, decode, decodeText, digestBase64, encode, encoded, fullPresence, groupProfileFor, groupProtocolFor, groupProtocolVersion, groupRenewalTime, groupRenewalWindow, normalizePeerName, random, seats, utf8ByteLength } from './group-wire.js';

const messageLimit = 10_000;
const highWater = 64 * 1024;
// Two peers can each send a full relay window on either side of a rate-window boundary.
const inboundFrameLimit = 4 * 240 + 64;
const inboundByteLimit = 4 * 512 * 1024 + highWater;
const queueLimit = 32;
const commitLimit = 4096;
const authorTranscriptByteLimit = 512 * 1024;
const draftLimit = 60_000;
const maxAttempts = 24; // The group relay caps the numbered connection attempts.
const maxConsecutiveAttempts = 12;
const retryTime = 3000;
const clockTolerance = 5000;
const socketTimeout = 8000;
const socketCloseTimeout = 1500;
const wakeGap = 4 * retryTime;
const recoveryWindow = 4 * retryTime;
const relayWindow = 10_000;
const privateByteBudget = 450 * 1024;
const draftByteBudget = 384 * 1024;
const privateFrameBudget = 200;
const draftFrameBudget = 160;
// Upper bound for MLS headers, signature, AEAD tags, and padding to the 256-byte floor.
const classicFrameOverhead = 512;
const postQuantumFrameOverhead = 5_200;
const textBytes = new TextEncoder();
const messageId = /^[a-f0-9-]{36}$/u;

async function commitDigest({ id, sequence, revision, text }, version) {
  const textData = textBytes.encode(text);
  let record;
  try {
    record = encode(['face-to-face-text/group-commit/v' + version, id, sequence, revision, base64(textData)]);
  } finally {
    textData.fill(0);
  }
  try {
    return await digestBase64(record);
  } finally {
    record.fill(0);
  }
}

async function encryptControl(group, message) {
  const plaintext = encode(message);
  try {
    return await group.encrypt(plaintext);
  } finally {
    plaintext.fill(0);
  }
}

export class GroupTransport {
  constructor({ version = groupProtocolVersion, id, seat, group, token, instance = random(32), binding, name, admissionExpiry, expiresAt, clockOffset = 0, clock, emit, status }) {
    this.version = version;
    this.profile = groupProfileFor(version);
    if (!this.profile) throw new Error('Unknown group protocol.');
    Object.assign(this, { id, seat, group, token, instance, binding, admissionExpiry, expiresAt, emit, status });
    this.clock = clock ?? new GroupClock(Date.now() + clockOffset);
    this.localLifetime = new LocalSessionLifetime();
    this.expiryLimit = Number.isSafeInteger(admissionExpiry) ? sessionExpiryLimit(admissionExpiry) : Infinity;
    this.ready = new Set();
    this.activationVoted = false;
    this.authenticatedPeerReady = false;
    this.name = normalizePeerName(name);
    this.labels = new Map();
    if (this.name) this.labels.set(seat, { name: this.name });
    this.pending = new Map();
    this.received = seats.map(() => ({ next: 1, ids: new Map(), waiting: new Map(), bytes: 0 }));
    this.queuedReceipts = seats.map(() => new Set());
    this.recoveryResponses = new Map();
    this.queuedRecoveryResponses = new Set();
    this.revisions = seats.map(() => -1);
    this.receivedDrafts = seats.map(() => '');
    this.outbound = Promise.resolve();
    this.inbound = Promise.resolve();
    this.draft = { type: 'draft', revision: 0, text: '' };
    this.nextDraft = null;
    this.early = [];
    this.attempt = 0;
    this.consecutiveAttempts = 0;
    this.recovery = null;
    this.sendGeneration = 0;
    this.lastMaintenance = Date.now();
    this.lastMonotonic = performance.now();
    this.sentCommits = 0;
    this.sentCommitBytes = 0;
    this.relayTraffic = [];
    this.relayBytes = 0;
    this.recipients = seats.filter(role => role !== seat);
  }

  start() {
    const { groupId, epoch, confirmedTranscriptHash, epochConfirmation, signingKeys } = this.group;
    if (groupId !== this.id || Boolean(this.group.postQuantum) !== this.profile.postQuantum) {
      throw new Error('Unexpected MLS group.');
    }
    if (this.checkDeadline()) return;
    if (!encoded(epochConfirmation, 32)
        || (this.profile.postQuantum && (!encoded(this.binding, this.profile.bindingBytes)
          || !encoded(confirmedTranscriptHash, this.profile.transcriptBytes)))) {
      throw new Error('Invalid MLS epoch confirmation.');
    }
    this.readyBody = { type: 'ready', binding: this.binding, groupId, epoch, confirmedTranscriptHash, epochConfirmation };
    this.activationBody = { type: 'activate', binding: this.binding, epoch, signingKeys };
    this.pagehide = () => this.destroy();
    this.focus = () => this.checkWake();
    this.visibility = () => {
      if (!globalThis.document.hidden) this.checkWake(true);
    };
    globalThis.addEventListener?.('pagehide', this.pagehide, { once: true });
    globalThis.addEventListener?.('focus', this.focus);
    globalThis.document?.addEventListener('visibilitychange', this.visibility);
    this.checkWake();
    if (this.closed) return;
    this.maintenance = setInterval(() => this.tick(), retryTime);
    this.activity();
    this.connect();
  }

  connect() {
    if (this.closed || this.checkDeadline()) return;
    if (++this.attempt > maxAttempts || ++this.consecutiveAttempts > maxConsecutiveAttempts) {
      this.stop('error', 'The group reached its reconnection limit.');
      return;
    }
    const url = new URL('/api/groups/' + this.id + '/ws', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const requestedAt = performance.now();
    const requestedWall = Date.now();
    const socket = new WebSocket(url.href + '?attempt=' + this.attempt, [groupProtocolFor(this.version), this.token, this.instance]);
    clearTimeout(this.retry);
    clearTimeout(this.socketTimer);
    clearTimeout(this.socketCloseTimer);
    this.inboundConnection?.discard();
    const replacing = this.connected;
    this.connected = false;
    this.present = false;
    this.socket = socket;
    const frames = [];
    let bytes = 0;
    let accepting = true;
    let draining = false;
    const ownsSocket = () => !this.closed && this.socket === socket;
    const current = () => accepting && ownsSocket() && socket.readyState !== WebSocket.CLOSED;
    const discard = () => {
      accepting = false;
      frames.length = 0;
      bytes = 0;
      this.early.length = 0;
    };
    const retire = () => {
      if (!ownsSocket() || this.socketCloseTimer) return;
      discard();
      clearTimeout(this.socketTimer);
      this.socketCloseTimer = setTimeout(() => onClose({ code: 1006 }), socketCloseTimeout);
      socket.close();
    };
    this.inboundConnection = { discard, retire };
    this.socketTimer = setTimeout(retire, socketTimeout);
    socket.addEventListener('message', ({ data }) => {
      if (!current()) return;
      if (typeof data !== 'string' || data.length > highWater) {
        this.stop('error', 'A group message could not be verified.');
        return;
      }
      if (frames.length >= inboundFrameLimit || bytes + data.length > inboundByteLimit) {
        this.connected = false;
        this.present = false;
        this.interrupt();
        retire();
        return;
      }
      frames.push({ data, receivedAt: performance.now(), receivedWall: Date.now() });
      bytes += data.length;
      if (draining) return;
      draining = true;
      this.inbound = this.inbound.then(async () => {
        try {
          while (current() && frames.length) {
            const { data, receivedAt, receivedWall } = frames.shift();
            bytes -= data.length;
            await this.onFrame(JSON.parse(data), current, { requestedAt, receivedAt, requestedWall, receivedWall });
          }
        } catch {
          if (current()) this.stop('error', 'A group message could not be verified.');
        } finally {
          draining = false;
        }
      });
    });
    const onClose = ({ code }) => {
      if (!ownsSocket()) return;
      discard();
      clearTimeout(this.socketTimer);
      clearTimeout(this.socketCloseTimer);
      this.socketCloseTimer = null;
      this.inboundConnection = null;
      this.socket = null;
      this.connected = false;
      this.present = false;
      if (code === 4410 || code === 4408) {
        this.stop('closed', code === 4408 ? 'The group expired.' : 'The relay reports that the group closed for everyone.');
      } else if (code === 4404) {
        this.stop('error', 'The group is unavailable.');
      } else if (code === 4411) {
        this.stop('error', 'Another device already claimed this group seat. Ask the person who invited you to start a new group.');
      } else if (code >= 4400 && code < 4500 && code !== 4429) {
        this.stop('error', 'The group connection was refused.');
      } else {
        this.interrupt();
        // Reconnecting does not reset the seat's relay rate limit.
        const delay = code === 4429 ? relayWindow
          : Math.min(250 * 2 ** Math.max(0, this.consecutiveAttempts - 1), retryTime);
        this.retry = setTimeout(() => this.connect(), delay);
      }
    };
    socket.addEventListener('close', onClose);
    if (replacing) this.interrupt();
  }

  async onFrame(frame, current = () => !this.closed, timing) {
    if (!current() || this.checkDeadline()) return;
    if (this.missedMaintenance) this.checkWake();
    if (!current()) return;
    if (frame.type === 'ready') {
      this.checkReadyContext(frame);
      const sampled = this.sampleClock(frame, timing);
      if (this.checkDeadline()) return;
      if (this.clockUncertain !== undefined && !sampled) {
        this.inboundConnection?.retire();
        return;
      }
      this.clockUncertain = undefined;
      clearTimeout(this.socketTimer);
      this.connected = true;
      this.consecutiveAttempts = 0;
      this.serverActive = frame.active;
      this.presence(frame.present);
      this.activity();
    } else if (!this.connected) {
      throw new Error('Group transport is missing its seat.');
    } else if (frame.type === 'presence') {
      this.presence(frame.present);
    } else if (frame.type === 'active') {
      if (!this.activationVoted && !this.opened) throw new Error('Unexpected group activation.');
      this.serverActive = true;
      this.maybeOpen();
    } else if (frame.type === 'room-extended') {
      // Accept only the echo of this device's signed renewal request.
      const proof = this.renewalProof;
      if (proof && frame.expiresAt === proof.next && frame.data === proof.data) this.acceptRenewal(proof);
    } else if (frame.type === 'renewal') {
      const { from, previous, next, data } = frame;
      if (this.recipients.includes(from) && this.validRenewal(previous, next) && encoded(data, this.profile.signatureBytes)
          && await this.group.verifyRenewal(from, this.binding, previous, next, data) && current()) {
        this.acceptRenewal({ previous, next });
      }
    } else if (frame.type === 'private') {
      await this.receive(frame, current);
    }
  }

  presence(present) {
    const wasPresent = this.present;
    this.present = fullPresence(present);
    if (!this.present) {
      this.interrupt();
      return;
    }
    if (this.opened) {
      // A full presence update can also report a socket replacement with no gap.
      this.beginRecovery();
      // A peer that lost its socket during admission may still need our proof.
      if (this.serverTime < this.admissionExpiry) this.sendReady(true);
    } else {
      if (wasPresent) this.interrupt();
      this.sendReady();
    }
    this.maybeOpen();
  }

  get sentAdmissionReady() {
    return this.ready.has(this.seat);
  }

  sendReady(resend = false) {
    if (!this.readyBody || (this.opened && !resend) || this.sendingReady || !this.present) return;
    this.sendingReady = true;
    this.enqueue(async () => {
      try {
        if (!this.present || !this.connected || (this.opened && !resend)) return;
        const generation = this.sendGeneration;
        const data = await encryptControl(this.group, this.readyBody);
        if (this.sendGeneration === generation && this.write({ type: 'private', data })) {
          this.ready.add(this.seat);
          this.maybeOpen();
        }
      } finally {
        this.sendingReady = false;
      }
    });
  }

  maybeOpen() {
    if (!this.present || !this.connected || this.ready.size !== 3 || this.opened || this.closed) return;
    if (this.checkDeadline()) return;
    if (!this.serverActive) {
      if (this.write(this.activationBody)) this.activationVoted = true;
      return;
    }
    this.opened = true;
    if (this.admissionDisrupted) {
      this.admissionRecovery = true;
      this.beginRecovery();
      return;
    }
    this.activity();
    this.resumeApplication();
  }

  resumeApplication() {
    this.admissionRecovery = false;
    this.status('active', 'Group typing is on. Messages are addressed to all three participants.');
    this.showLabels();
    this.sendLabel();
    for (const { role, message } of this.early.splice(0)) this.readApplication(role, message);
  }

  showLabels() {
    if (!this.canSend) return;
    for (const [seat, label] of this.labels) {
      if (label.shown) continue;
      label.shown = true;
      this.emit('label', { seat, name: label.name });
    }
  }

  sendLabel() {
    if (!this.name || !this.canSend || this.sendingLabel || this.labelSent === this.sendGeneration) return;
    const generation = this.sendGeneration;
    this.sendingLabel = true;
    this.enqueue(async () => {
      try {
        if (await this.sendProtected({ type: 'label', name: this.name }, () => this.sendGeneration === generation)) {
          this.labelSent = generation;
        }
      } finally {
        this.sendingLabel = false;
        if (this.sendGeneration !== generation) this.sendLabel();
      }
    });
  }

  interrupt() {
    this.recovery = null;
    this.recoveryResponses.clear();
    this.sendGeneration++;
    clearTimeout(this.draftTimer);
    this.draftTimer = null;
    if (!this.opened) {
      if (this.ready.size) this.admissionDisrupted = true;
      return;
    }
    if (this.interrupted) return;
    this.interrupted = true;
    this.status('interrupted', 'Group sending is paused. Draft edits stay on this device until both other devices respond.');
    this.activity();
  }

  beginRecovery() {
    this.interrupt();
    if (!this.present || !this.connected || this.closed) return;
    this.recovery = {
      nonce: random(32), waiting: new Set(this.recipients), deadline: this.serverTime + recoveryWindow,
    };
    this.sendRecoveryChallenge();
  }

  get missedMaintenance() {
    const wallElapsed = Date.now() - this.lastMaintenance;
    const monotonicElapsed = performance.now() - this.lastMonotonic;
    return wallElapsed < 0 || wallElapsed >= wakeGap || monotonicElapsed < 0 || monotonicElapsed >= wakeGap
      || this.unexplainedElapsed > clockTolerance || this.clockRegressed;
  }

  get clockRegressed() {
    return this.clockUncertain === undefined && this.clock.regressed;
  }

  get unexplainedElapsed() {
    return Date.now() - this.lastMaintenance - Math.max(0, performance.now() - this.lastMonotonic);
  }

  checkWake(visibleAgain = false) {
    if (this.closed) return;
    const wall = Date.now();
    const monotonic = performance.now();
    const needsRecovery = visibleAgain || this.missedMaintenance;
    const unexplainedElapsed = this.unexplainedElapsed;
    this.lastMaintenance = wall;
    this.lastMonotonic = monotonic;
    if (this.checkDeadline()) return;
    // Resample service time after a stalled clock or wall-clock correction.
    if (unexplainedElapsed > clockTolerance || this.clockRegressed) {
      this.clockUncertain = (this.clockUncertain ?? 0) + Math.max(0, unexplainedElapsed);
      this.inboundConnection?.discard();
      this.connected = false;
      this.present = false;
      this.interrupt();
      this.inboundConnection?.retire();
      return;
    }
    if (needsRecovery) {
      if (this.opened) this.beginRecovery();
      else this.interrupt();
    }
  }

  sendRecoveryChallenge() {
    const recovery = this.recovery;
    if (!recovery) return;
    if (this.recoveryExpired(recovery)) {
      this.beginRecovery();
      return;
    }
    if (this.sendingRecoveryChallenge) return;
    this.sendingRecoveryChallenge = true;
    this.enqueue(async () => {
      try {
        if (this.recovery !== recovery || this.recoveryExpired(recovery)) return;
        if (await this.sendRecoveryControl({ type: 'reconnect-challenge', nonce: recovery.nonce })) {
          recovery.sent = true;
        }
      } finally {
        this.sendingRecoveryChallenge = false;
        if (this.recovery !== recovery) this.sendRecoveryChallenge();
      }
    });
  }

  recoveryExpired(recovery) {
    return this.serverTime >= recovery.deadline;
  }

  async sendRecoveryControl(message) {
    const generation = this.sendGeneration;
    const mayRespond = message.type === 'reconnect-response' && this.sentAdmissionReady;
    if ((!this.opened && !mayRespond) || !this.connected || !this.present || this.clockUncertain !== undefined || this.missedMaintenance
        || this.expiresAt <= this.serverTime) return;
    // A recovering peer may have missed this device's initial label.
    const name = mayRespond && this.canSend ? this.name : '';
    const data = await encryptControl(this.group, name ? { ...message, name } : message);
    return this.sendGeneration === generation && !this.missedMaintenance && (!name || this.canSend)
      && this.write({ type: 'private', data });
  }

  readRecoveryControl(role, message) {
    if (this.missedMaintenance) this.checkWake();
    if (!encoded(message.nonce, 32)) throw new Error('Invalid group reconnect nonce.');
    if (message.type === 'reconnect-challenge') {
      this.recoveryResponses.set(role, message.nonce);
      this.sendRecoveryResponse(role);
      return;
    }
    if (!seats.includes(message.to) || message.to === role) {
      throw new Error('Invalid group reconnect recipient.');
    }
    const recovery = this.recovery;
    if (!recovery) return;
    if (this.recoveryExpired(recovery)) {
      this.beginRecovery();
      return;
    }
    if (!recovery.sent || message.to !== this.seat || message.nonce !== recovery.nonce) return;
    if (message.name !== undefined) this.rememberLabel(role, message.name);
    recovery.waiting.delete(role);
    if (recovery.waiting.size === 0) this.recover();
  }

  sendRecoveryResponse(role) {
    if (this.closed || this.queuedRecoveryResponses.has(role) || !this.recoveryResponses.has(role)) return;
    this.queuedRecoveryResponses.add(role);
    this.enqueue(async () => {
      const nonce = this.recoveryResponses.get(role);
      this.recoveryResponses.delete(role);
      try {
        if (nonce !== undefined) await this.sendRecoveryControl({ type: 'reconnect-response', to: role, nonce });
      } finally {
        this.queuedRecoveryResponses.delete(role);
        this.sendRecoveryResponse(role);
      }
    });
  }

  recover() {
    this.recovery = null;
    if (!this.present || !this.connected || this.socket?.readyState !== WebSocket.OPEN || this.checkDeadline()) return;
    this.interrupted = false;
    this.resumeApplication();
    this.activity();
    this.nextDraft = this.draft;
    this.flushDraft();
    for (const entry of this.pending.values()) entry.sentAt = undefined;
    this.sendPending();
  }

  get serverTime() {
    return this.clock.now;
  }

  checkReadyContext({ seat, present, serverNow, expiresAt, admissionDeadline, active }) {
    if (seat !== this.seat || this.connected || typeof active !== 'boolean'
        || !Array.isArray(present) || !present.includes(seat)
        || !present.every(role => seats.includes(role)) || new Set(present).size !== present.length
        || (active ? !this.activationVoted && !this.opened : this.serverActive || this.opened)
        || ![serverNow, expiresAt, admissionDeadline].every(Number.isSafeInteger)
        || expiresAt > this.expiryLimit
        || admissionDeadline > expiresAt || admissionDeadline !== this.admissionExpiry
        || serverNow >= (active ? expiresAt : admissionDeadline)
        || (expiresAt !== this.expiresAt && (!active || expiresAt !== this.expiresAt + groupRenewalTime))) {
      throw new Error('Invalid group ready context.');
    }
  }

  sampleClock(frame, timing) {
    if (!timing) return false;
    const { requestedAt, receivedAt, requestedWall, receivedWall } = timing;
    const queued = performance.now() - receivedAt;
    const roundTrip = receivedAt - requestedAt;
    const { serverNow } = frame;
    const now = this.serverTime;
    if (queued < 0 || roundTrip < 0 || queued + roundTrip >= socketTimeout
        || Math.abs(receivedWall - requestedWall - roundTrip) > clockTolerance
        || Math.abs(Date.now() - receivedWall - queued) > clockTolerance
        || serverNow + queued < now - clockTolerance - roundTrip
        || serverNow + queued > now + clockTolerance + (this.clockUncertain ?? 0)) return false;
    // Only a verified renewal may advance the signed deadline.
    this.clock.advance(serverNow + queued);
    return true;
  }

  get canSend() {
    return this.opened && !this.admissionRecovery && this.present && this.connected && !this.interrupted && !this.closed
      && this.clockUncertain === undefined && !this.missedMaintenance && this.socket?.readyState === WebSocket.OPEN && this.remainingTime > 0;
  }

  get remainingTime() {
    const deadline = this.opened ? this.expiresAt : Math.min(this.admissionExpiry, this.expiresAt);
    return Math.min(deadline - this.serverTime, this.expiryLimit - this.serverTime, this.localLifetime.remaining);
  }

  get renewalFits() {
    return this.expiresAt + groupRenewalTime <= this.expiryLimit;
  }

  checkDeadline() {
    if (this.remainingTime > 0) return false;
    if (this.opened) this.stop('closed', 'The group expired.');
    else this.stop('error', 'The group invitation expired.');
    return true;
  }

  validRenewal(previous, next) {
    return (this.opened || this.activationVoted && this.serverActive)
      && !this.closed && !this.checkDeadline() && previous === this.expiresAt
      && this.renewalFits && Number.isSafeInteger(next) && next === previous + groupRenewalTime;
  }

  acceptRenewal({ previous, next }) {
    if (!this.validRenewal(previous, next)) return;
    const remaining = previous - this.serverTime;
    // Retain an authenticated renewal until the local renewal window opens.
    if (!this.opened || remaining > groupRenewalWindow || this.clockUncertain !== undefined || this.unexplainedElapsed > clockTolerance || this.clockRegressed) {
      this.earlyRenewal = { previous, next };
      return;
    }
    this.earlyRenewal = null;
    this.renewalProof = null;
    this.expiresAt = next;
    this.activity(true);
    if (this.extension?.next === next) this.extension.resolve(next);
  }

  activity(extended = false) {
    clearTimeout(this.clockTimer);
    if (this.closed || this.checkDeadline()) return;
    const remaining = this.remainingTime;
    const warning = this.opened && remaining <= groupRenewalWindow;
    if (warning && this.earlyRenewal && this.clockUncertain === undefined && this.unexplainedElapsed <= clockTolerance && !this.clockRegressed) {
      this.acceptRenewal(this.earlyRenewal);
      return;
    }
    if (this.opened) {
      this.emit('room-expiry', { expiresAt: Date.now() + Math.ceil(remaining), warning, canExtend: this.canSend && warning && this.renewalFits, extended });
    }
    this.clockTimer = setTimeout(() => this.activity(), this.opened && !warning ? remaining - groupRenewalWindow : remaining);
  }

  async extendRoom() {
    if (!this.canSend || !this.renewalFits || this.expiresAt - this.serverTime > groupRenewalWindow) {
      throw new Error('The group cannot be extended right now.');
    }
    if (this.extension) return this.extension.promise;
    const previous = this.expiresAt;
    const next = previous + groupRenewalTime;
    let resolve;
    let reject;
    const promise = new Promise((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
    const request = { promise, resolve, reject, previous, next };
    this.extension = request;
    const timer = setTimeout(() => {
      if (this.extension === request) this.extension = null;
      reject(new Error('The group could not be extended.'));
    }, 8000);
    this.sendRenewalRequest();
    try {
      return await promise;
    } finally {
      clearTimeout(timer);
      if (this.extension === request) this.extension = null;
    }
  }

  sendRenewalRequest() {
    if (this.closed || this.sendingRenewal || !this.extension) return;
    this.sendingRenewal = true;
    this.enqueue(async () => {
      const request = this.extension;
      try {
        if (!request || this.expiresAt !== request.previous) return;
        const { previous, next, reject } = request;
        const generation = this.sendGeneration;
        if (!this.canSend) {
          reject(new Error('The group connection is unavailable.'));
          return;
        }
        const data = this.renewalProof?.data ?? await this.group.signRenewal(this.binding, previous, next);
        if (this.extension !== request || this.expiresAt !== previous) return;
        if (this.canSend && this.sendGeneration === generation
            && this.write({ type: 'extend', expiresAt: previous, data })) this.renewalProof = { previous, next, data };
        else reject(new Error('The group connection is unavailable.'));
      } finally {
        this.sendingRenewal = false;
        if (this.extension !== request) this.sendRenewalRequest();
      }
    });
  }

  enqueue(action) {
    this.outbound = this.outbound.then(async () => {
      if (!this.closed) await action();
    }).catch(() => this.stop('error', 'The browser could not protect group messages.'));
  }

  write(frame, draft = false) {
    if (this.closed || this.checkDeadline() || this.clockUncertain !== undefined || this.missedMaintenance || !this.connected || this.socket?.readyState !== WebSocket.OPEN
        || this.socket.bufferedAmount >= highWater) return false;
    const wire = JSON.stringify(frame);
    if (frame.type === 'private' || frame.type === 'extend') {
      const now = performance.now();
      if (!this.canWritePrivate(wire.length, draft, now)) return false;
      this.socket.send(wire);
      this.relayTraffic.push({ at: now, bytes: wire.length });
      this.relayBytes += wire.length;
      return true;
    }
    this.socket.send(wire);
    return true;
  }

  canWritePrivate(bytes, draft, now = performance.now()) {
    if (now < this.relayTrafficTime) {
      // Carry recent writes through one full window on the replacement clock.
      for (const entry of this.relayTraffic) entry.at = now;
    }
    this.relayTrafficTime = now;
    while (this.relayTraffic.length && now - this.relayTraffic[0].at >= relayWindow) {
      this.relayBytes -= this.relayTraffic.shift().bytes;
    }
    // Reserve relay capacity for receipts and control frames.
    return this.relayTraffic.length < (draft ? draftFrameBudget : privateFrameBudget)
      && this.relayBytes + bytes <= (draft ? draftByteBudget : privateByteBudget);
  }

  async sendProtected(message, current = () => true) {
    if (!current() || !this.canSend || this.socket.bufferedAmount >= highWater) return false;
    const generation = this.sendGeneration;
    const text = typeof message.text === 'string' ? textBytes.encode(message.text) : undefined;
    let plaintext;
    try {
      plaintext = encode(text ? { ...message, text: base64(text) } : message);
    } finally {
      text?.fill(0);
    }
    const draft = message.type === 'draft';
    const estimatedBytes = Math.ceil((plaintext.length + (this.profile.postQuantum ? postQuantumFrameOverhead : classicFrameOverhead)) * 4 / 3)
      + '{"type":"private","data":""}'.length;
    let data;
    try {
      if (!this.canWritePrivate(estimatedBytes, draft)) return false;
      data = await this.group.encrypt(plaintext);
    } finally {
      plaintext.fill(0);
    }
    return current() && this.canSend && this.sendGeneration === generation
      && this.write({ type: 'private', data }, draft);
  }

  async receive({ from, data }, current = () => !this.closed) {
    if (!current() || this.checkDeadline()) return;
    if (!this.recipients.includes(from) || !encoded(data)) throw new Error('Invalid group ciphertext.');
    const opened = await this.group.decrypt(data, from);
    if (opened === null) return;
    const { role, plaintext } = opened;
    let message;
    try {
      if (this.missedMaintenance) this.checkWake();
      if (!current() || this.clockUncertain !== undefined || this.checkDeadline()) return;
      if (from !== role) throw new Error('The group sender did not match the verified member.');
      message = decode(plaintext);
    } finally {
      plaintext.fill(0);
    }
    if (message.type === 'draft' || message.type === 'commit') {
      if (message.text !== '' && (!encoded(message.text) || message.text.length > Math.ceil(messageLimit * 4 / 3))) {
        throw new Error('Invalid group text encoding.');
      }
      message.text = decodeText(message.text);
    }
    if (message.type === 'ready') {
      if (!this.readyBody || !encoded(message.epochConfirmation, 32)
          || !['binding', 'groupId', 'epoch', 'confirmedTranscriptHash', 'epochConfirmation']
            .every(key => message[key] === this.readyBody[key])) {
        throw new Error('The group keys or state do not match the approved group.');
      }
      this.ready.add(role);
      this.authenticatedPeerReady = true;
      this.maybeOpen();
    } else if (message.type === 'reconnect-challenge' || message.type === 'reconnect-response') {
      this.readRecoveryControl(role, message);
    } else if (message.type === 'label') {
      if (Object.keys(message).length !== 2) throw new Error('Invalid group display label.');
      // Another seat can finish opening or recovering before this one.
      this.rememberLabel(role, message.name);
      this.showLabels();
    } else if (this.opened && !this.admissionRecovery) {
      await this.readApplication(role, message, current);
    } else {
      if (!['draft', 'commit', 'ack'].includes(message.type)) throw new Error('Invalid group application message.');
      // Commits omitted here receive no receipt and remain eligible for retransmission.
      if (message.type !== 'ack' && this.early.length < 16) {
        this.applicationBytes(message);
        const { type, revision, text, id, sequence } = message;
        this.early.push({ role, message: type === 'commit' ? { type, revision, text, id, sequence } : { type, revision, text } });
      }
    }
  }

  rememberLabel(role, name) {
    if (!name || normalizePeerName(name) !== name) throw new Error('Invalid group display label.');
    if (this.ready.has(role) && !this.labels.has(role)) this.labels.set(role, { name });
  }

  applicationBytes(frame) {
    const bytes = typeof frame.text === 'string' ? utf8ByteLength(frame.text) : Infinity;
    if ((frame.type !== 'draft' && frame.type !== 'commit') || bytes > messageLimit
        || !Number.isSafeInteger(frame.revision) || frame.revision < 0 || frame.revision > draftLimit + commitLimit) {
      throw new Error('Invalid group application message.');
    }
    if (frame.type === 'commit' && (typeof frame.id !== 'string' || !messageId.test(frame.id) || !Number.isSafeInteger(frame.sequence)
        || frame.sequence < 1 || frame.sequence > commitLimit)) {
      throw new Error('Invalid finished group message.');
    }
    return bytes;
  }

  readApplication(role, frame, current) {
    if (frame.type === 'ack') return this.readReceipt(role, frame, current);
    const bytes = this.applicationBytes(frame);
    if (frame.type === 'draft') {
      if (frame.revision <= this.revisions[role]) return;
      this.updateDraft(role, frame.revision, frame.text);
      return;
    }
    const received = this.received[role];
    const prior = received.ids.get(frame.id);
    if (prior && (prior.sequence !== frame.sequence || prior.revision !== frame.revision || prior.text !== frame.text)) {
      throw new Error('Conflicting group message contents.');
    }
    if (frame.sequence < received.next) {
      if (!prior) throw new Error('Conflicting group message ID.');
      this.ackCommit(role, prior);
      return;
    }
    if (frame.sequence >= received.next + queueLimit) throw new Error('Group message gap exceeded the delivery window.');
    const buffered = received.waiting.get(frame.sequence);
    if (buffered && buffered.id !== frame.id) throw new Error('Conflicting group message ID.');
    if (buffered) return;
    if (received.bytes + bytes > authorTranscriptByteLimit) {
      throw new Error('A participant exceeded the group transcript limit. You can save or copy the transcript.');
    }
    const { id, sequence, revision, text } = frame;
    const accepted = { id, sequence, revision, text };
    received.bytes += bytes;
    received.ids.set(id, accepted);
    received.waiting.set(sequence, accepted);
    while (received.waiting.has(received.next)) {
      const commit = received.waiting.get(received.next);
      received.waiting.delete(received.next++);
      if (commit.revision >= this.revisions[role]) this.updateDraft(role, commit.revision, '');
      this.emit('commit', { seat: role, id: commit.id, text: commit.text });
      this.ackCommit(role, commit);
    }
  }

  async readReceipt(role, { to, id, sequence, revision, hash }, current = () => !this.closed) {
    const entry = this.pending.get(id);
    const generation = this.sendGeneration;
    if (to !== this.seat || !entry?.waiting.has(role) || sequence !== entry.frame.sequence
        || revision !== entry.frame.revision || !encoded(hash, 32) || hash !== await commitDigest(entry.frame, this.version)) return;
    if (this.missedMaintenance) this.checkWake();
    if (!current() || this.sendGeneration !== generation || this.clockUncertain !== undefined || this.checkDeadline()
        || !entry.waiting.delete(role)) return;
    if (!entry.waiting.size) this.pending.delete(id);
    this.emit('delivery', { id, seat: role, state: 'delivered' });
  }

  ackCommit(role, commit) {
    const { id, sequence, revision } = commit;
    const queued = this.queuedReceipts[role];
    if (this.closed || queued.has(id) || queued.size >= queueLimit) return;
    queued.add(id);
    this.enqueue(async () => {
      try {
        const hash = await commitDigest(commit, this.version);
        await this.sendProtected({ type: 'ack', id, sequence, revision, hash, to: role });
      } finally {
        queued.delete(id);
      }
    });
  }

  updateDraft(seat, revision, text) {
    this.revisions[seat] = revision;
    if (this.receivedDrafts[seat] !== text) {
      this.receivedDrafts[seat] = text;
      this.emit('draft', { seat, text });
    }
  }

  validText(text) {
    return typeof text === 'string' && utf8ByteLength(text) <= messageLimit;
  }

  checkSend(text) {
    if (this.missedMaintenance) this.checkWake();
    if (!this.canSend) throw new Error('Group sending is paused.');
    const bytes = typeof text === 'string' ? utf8ByteLength(text) : Infinity;
    if (bytes > messageLimit) throw new Error('This text exceeds the group message limit.');
    return bytes;
  }

  sendDraft(text) {
    if (!this.opened || this.closed || this.checkDeadline()) throw new Error('Group sending is paused.');
    if (!this.validText(text)) throw new Error('This text exceeds the group message limit.');
    if (this.missedMaintenance) this.checkWake();
    if (text === this.draft.text) return;
    if (this.draft.revision - this.sentCommits >= draftLimit) throw new Error('Live drafts reached the group limit.');
    this.draft = { type: 'draft', text, revision: this.draft.revision + 1 };
    this.nextDraft = this.draft;
    this.flushDraft();
  }

  setDraftBlocked(blocked) {
    this.draftBlocked = blocked;
    if (!blocked) this.flushDraft();
  }

  flushDraft() {
    if (this.draftTimer || this.sendingDraft || this.draftBlocked || !this.nextDraft || !this.canSend) return;
    this.draftTimer = setTimeout(() => {
      this.draftTimer = null;
      this.sendingDraft = true;
      this.enqueue(async () => {
        const frame = this.nextDraft;
        this.nextDraft = null;
        try {
          const current = () => this.draft === frame && !this.draftBlocked;
          if (frame && !await this.sendProtected(frame, current) && this.draft === frame) this.nextDraft = frame;
        } finally {
          this.sendingDraft = false;
          if (this.nextDraft && this.nextDraft !== frame) this.flushDraft();
        }
      });
    }, 240);
  }

  sendCommit(text) {
    const bytes = this.checkSend(text);
    if (this.pending.size >= queueLimit) throw new Error('Waiting for earlier group messages to arrive.');
    if (this.sentCommits >= commitLimit) throw new Error('Finished messages reached the group limit.');
    const remaining = authorTranscriptByteLimit - this.sentCommitBytes;
    if (bytes > remaining) {
      const action = remaining > 0
        ? 'Shorten your draft to fit. To start a fresh conversation, save or copy the transcript first.'
        : 'Save or copy the transcript before starting a fresh conversation.';
      throw new Error(`This message would exceed your group transcript limit. ${action}`);
    }
    const id = crypto.randomUUID();
    this.sentCommits++;
    this.sentCommitBytes += bytes;
    const revision = this.draft.revision + 1;
    this.draft = { type: 'draft', text: '', revision };
    this.nextDraft = null;
    const frame = { type: 'commit', id, text, revision, sequence: this.sentCommits };
    const entry = { frame, waiting: new Set(this.recipients), sends: 0 };
    this.pending.set(id, entry);
    for (const seat of this.recipients) this.emit('delivery', { id, seat, state: 'pending' });
    this.sendPending();
    return id;
  }

  sendPending() {
    if (this.sendingPending || !this.pending.size || !this.canSend) return;
    this.sendingPending = true;
    this.enqueue(async () => {
      try {
        for (const entry of this.pending.values()) {
          if (!this.canSend) return;
          if (entry.sentAt !== undefined && this.serverTime - entry.sentAt < retryTime) continue;
          if (entry.sends >= 8) return this.stop('error', 'Group delivery could not be confirmed. Start a fresh conversation.');
          if (!await this.sendProtected(entry.frame)) return;
          entry.sends++;
          entry.sentAt = this.serverTime;
        }
      } finally {
        this.sendingPending = false;
      }
    });
  }

  tick() {
    if (this.closed || this.checkDeadline()) return;
    this.checkWake();
    if (!this.opened) this.sendReady();
    else if (this.canSend) {
      this.showLabels();
      this.sendLabel();
      this.flushDraft();
      this.sendPending();
    } else this.sendRecoveryChallenge();
  }

  async close() {
    if (this.closed) return;
    const headers = { Authorization: `Bearer ${this.token}`, 'X-Room-Instance': this.instance };
    this.stop('departing', 'You left the group on this device. Waiting for the relay to confirm closure for everyone.');
    const result = await this.closeRelay(headers);
    if (result === 'expired') this.status('closed', 'You left the group on this device. The relay reports that the group expired.');
    else if (result === 'closed') this.status('closed', 'The relay confirmed that the group closed for everyone.');
    else this.status('left', 'You left the group on this device. Closure for everyone could not be confirmed.');
  }

  async closeRelay(headers) {
    for (let request = 0; request < 2; request++) {
      if (globalThis.navigator?.onLine === false) break;
      try {
        const response = await fetch(`/api/groups/${this.id}/close`, {
          method: 'POST', headers, signal: AbortSignal.timeout(2500),
        });
        if (response.ok) return (await response.json())?.closed === true ? 'closed' : undefined;
        if (response.status === 410) return 'expired';
        if (response.status < 500 && response.status !== 408) break;
      } catch { /* A request or its acknowledgment may have been lost. */ }
    }
  }

  destroy() {
    this.stop('closed', 'The local group session ended.');
  }

  stop(state, message) {
    if (this.closed) return;
    this.closed = true;
    if (state === 'error' && this.activationVoted && !this.opened) {
      void this.closeRelay({ Authorization: `Bearer ${this.token}`, 'X-Room-Instance': this.instance });
    }
    clearTimeout(this.retry);
    clearTimeout(this.socketTimer);
    clearTimeout(this.socketCloseTimer);
    clearTimeout(this.clockTimer);
    clearTimeout(this.draftTimer);
    clearInterval(this.maintenance);
    globalThis.removeEventListener?.('pagehide', this.pagehide);
    globalThis.removeEventListener?.('focus', this.focus);
    globalThis.document?.removeEventListener('visibilitychange', this.visibility);
    this.inboundConnection?.discard();
    this.socket?.close();
    this.group.destroy();
    this.readyBody = null;
    this.name = '';
    this.labels.clear();
    this.token = null;
    this.instance = null;
    this.extension?.reject(new Error(message));
    this.earlyRenewal = null;
    this.renewalProof = null;
    for (const [id, { waiting }] of this.pending) {
      for (const seat of waiting) this.emit('delivery', { id, seat, state: 'undelivered' });
    }
    this.pending.clear();
    this.recovery = null;
    this.recoveryResponses.clear();
    this.queuedRecoveryResponses.clear();
    for (const receipts of this.queuedReceipts) receipts.clear();
    this.draft.text = '';
    this.receivedDrafts.fill('');
    for (const { ids, waiting } of this.received) {
      ids.clear();
      waiting.clear();
    }
    this.nextDraft = null;
    this.early.length = 0;
    this.status(state, message);
  }
}
