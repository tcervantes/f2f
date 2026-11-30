import { createInvitation, createPairingSession, parsePairingCode } from './pair.js';
import { parseWordCode, shareWordInvitation, joinWordInvitation } from './word-pair.js';
import { PeerSession, createRoom, normalizePeerName } from './rtc.js';
import { GroupClock } from './group-clock.js';
import { invitationLifetime } from './session-limits.js';
import { GroupTransport } from './group-transport.js';
import { admissionBytes, base64, decodeBase64, digest, digestBase64, encoded, groupLifetime, groupProfileFor, groupProtocolVersion, postQuantumGroupProtocolVersion, random, relayRegistrationBytes, seats } from './group-wire.js';

const invitationTime = invitationLifetime;
const clockTolerance = 5000;
const clockSampleTime = 8000;
const recoveryRetryTime = 1000;
const relayRegistrationAttempts = 3;
const relayRegistrationRetryTime = 250;
const purpose = 'group';

function validMember(member, role, version) {
  const profile = groupProfileFor(version);
  return member?.role === role && Object.keys(member).length === 5 && encoded(member.signingKey, profile.signingKeyBytes)
    && member.keyPackage?.length <= profile.keyPackageChars && encoded(member.keyPackage)
    && encoded(member.keyPackageRef, profile.referenceBytes) && encoded(member.relayVerifier, 32);
}

function publicMember({ role, signingKey, keyPackage, keyPackageRef }, relayVerifier) {
  return { role, signingKey, keyPackage, keyPackageRef, relayVerifier };
}

function matchesMember(left, right) {
  return left.role === right.role && left.signingKey === right.signingKey && left.keyPackage === right.keyPackage
    && left.keyPackageRef === right.keyPackageRef && left.relayVerifier === right.relayVerifier;
}

function validOffer({ version, id, nonce, expiresAt, groupExpiresAt, bootstrapRoomId, member }, expectedVersion, now, maximumExpiry = now + groupLifetime) {
  return version === expectedVersion && encoded(id, 16) && encoded(nonce, 16) && encoded(bootstrapRoomId, 16)
    && Number.isSafeInteger(expiresAt)
    && expiresAt > now && expiresAt <= now + invitationTime + 1000
    && Number.isSafeInteger(groupExpiresAt) && expiresAt <= groupExpiresAt && groupExpiresAt <= maximumExpiry
    && validMember(member, 0, version);
}

export class GroupController extends EventTarget {
  constructor({ pair, name, groupPqEnabled = false } = {}) {
    super();
    this.pair = pair;
    this.groupPqEnabled = groupPqEnabled;
    this.version = pair?.postQuantum ? postQuantumGroupProtocolVersion : groupProtocolVersion;
    this.name = normalizePeerName(name);
    this.queue = Promise.resolve();
    this.remoteCapable = false;
    this.localCapable = false;
    this.lifetime = new AbortController();
    if (!pair) return;
    const options = { signal: this.lifetime.signal };
    pair.addEventListener('group-control', ({ detail }) => this.run(() => this.fromPair(detail)), options);
    pair.addEventListener('group-control-writable', () => {
      this.advertise();
      this.replay(pair, this.attempt);
      this.run(() => this.replayPairRecovery());
      this.emit('availability', { available: this.available });
    }, options);
    pair.addEventListener('status', ({ detail: { state } }) => {
      if (state === 'connected') {
        this.advertise();
        this.replay(this.pair, this.attempt);
        this.run(() => this.replayPairRecovery());
      }
      this.emit('availability', { available: this.available });
      if (['closed', 'ended', 'expired', 'error'].includes(state)) {
        // A group can outlive its bootstrap pair following explicit group renewal.
        if (this.attempt && !this.attempt.transport?.opened) this.fail('The original private connection ended.');
        this.lifetime.abort();
        clearTimeout(this.recoveryRetry);
        if (this.state === 'recovering') this.status('closed', 'The original private connection ended.');
      }
    }, options);
    pair.addEventListener('delivery', () => this.run(() => this.tryFrozen()), options);
    this.engine().then(() => {
      this.localCapable = true;
      this.advertise();
      this.emit('availability', { available: this.available });
    }).catch(() => {});
  }

  engine() {
    return import('./mls-engine.js');
  }

  get postQuantum() {
    return this.version === postQuantumGroupProtocolVersion;
  }

  get available() {
    return (!this.postQuantum || this.groupPqEnabled) && !this.lifetime.signal.aborted && this.localCapable && this.remoteCapable && Boolean(this.pair?.groupControlReady)
      && !this.attempt && !this.pairFailure && !this.returnRecord && !this.candidateCancellation && !this.pair.groupFrozen;
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  status(state, message) {
    this.state = state;
    this.emit('status', { state, message });
    this.emit('availability', { available: this.available });
  }

  run(action) {
    const result = this.queue.then(action);
    this.queue = result.catch(() => this.fail('The three-person conversation could not be verified or connected.'));
    return result;
  }

  advertise() {
    if (this.lifetime.signal.aborted || !this.localCapable || (this.postQuantum && !this.groupPqEnabled)) return;
    const channel = this.pair?.groupControlChannel;
    if (!channel || channel === this.capabilityChannel) return;
    try {
      this.pair.sendGroupControl({ type: 'capability', version: this.version });
      this.capabilityChannel = channel;
    } catch { /* Retry when verified controls are writable. */ }
  }

  invite() {
    if (!this.available) return Promise.reject(new Error('The verified pair cannot invite a third person right now.'));
    return this.run(async () => {
      if (!this.available) return;
      const serverTime = this.pairTime;
      const provisionalExpiry = Math.min(this.pair.expiresAt, Math.floor(serverTime) + invitationTime);
      const attempt = this.startAttempt(0, { id: random(16), nonce: random(16), expiresAt: provisionalExpiry, serverTime });
      await this.makeLocal(attempt);
      if (!this.current(attempt)) return;
      const invitation = await createInvitation(purpose, { postQuantum: this.postQuantum });
      const bootstrapRoom = await createRoom({
        signal: attempt.abort.signal, roomId: invitation.room, guestVerifier: invitation.guestVerifier,
      });
      if (!this.current(attempt)) return;
      attempt.bootstrapRoomId = invitation.room;
      const requestedAt = performance.now();
      const response = await fetch('/api/groups', {
        method: 'POST',
        headers: { ...this.pair.roomHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: attempt.version, pairRoomId: this.pair.roomId, groupId: attempt.id, bootstrapRoomId: attempt.bootstrapRoomId }),
        signal: attempt.abort.signal,
      });
      if (!response.ok) throw new Error('Could not open group transport.');
      const room = await response.json();
      const now = this.attemptTime(attempt);
      const roundTrip = performance.now() - requestedAt;
      if (![room.serverNow, room.expiresAt, room.admissionDeadline].every(Number.isSafeInteger)
          || roundTrip < 0 || roundTrip >= clockSampleTime
          || room.serverNow < now - roundTrip - clockTolerance || room.serverNow > now + clockTolerance
          || room.admissionDeadline > room.expiresAt || room.expiresAt > this.pair.expiresAt
          || room.expiresAt > room.serverNow + groupLifetime || room.admissionDeadline <= Math.max(now, room.serverNow)
          || room.admissionDeadline > room.serverNow + invitationTime) throw new Error('Invalid room lifetime.');
      if (!this.current(attempt)) return;
      attempt.clock.advance(room.serverNow);
      if (!this.current(attempt)) return;
      const expiresAt = Math.min(room.expiresAt, room.admissionDeadline);
      attempt.expiresAt = expiresAt;
      attempt.groupExpiresAt = room.expiresAt;
      this.armAdmission(attempt);
      this.send(this.pair, attempt, 'offer', this.offer(attempt));
      await this.bootstrap(attempt, invitation, bootstrapRoom.hostToken, 'offerer');
      if (!this.current(attempt)) return;
      const clockOffset = Math.floor(this.attemptTime(attempt)) - Date.now();
      const localExpiry = expiresAt - clockOffset;
      const details = { code: invitation.code, fragment: '#group=' + invitation.code.replaceAll('-', ''), expiresAt: localExpiry, postQuantum: this.postQuantum };
      this.emit('invitation', details);
      if (this.postQuantum) return;
      attempt.wordAbort = new AbortController();
      void shareWordInvitation(invitation.code, {
        signal: attempt.wordAbort.signal, expiresAt: localExpiry, purpose, clockOffset,
        onReady: words => {
          if (this.current(attempt) && !attempt.members[2]) this.emit('invitation', { ...details, words });
        },
      }).catch(() => {
        if (this.current(attempt) && !attempt.wordAbort.signal.aborted && !attempt.members[2]) {
          this.emit('invitation', { ...details, wordsUnavailable: true });
        }
      });
    });
  }

  join(input) {
    return this.run(async () => {
      if (this.pair || this.attempt) throw new Error('A group invitation is already in progress.');
      const attempt = this.startAttempt(2, { expiresAt: Date.now() + invitationTime });
      let invitation;
      const words = typeof input === 'string' ? parseWordCode(input) : input;
      if (words?.roomNumber) {
        invitation = await joinWordInvitation(words, { signal: attempt.abort.signal, purpose });
        if (invitation.postQuantum) throw new Error('Protected invitations require the private code or QR.');
      } else {
        const code = typeof input === 'string' && input.startsWith('#group=') ? input.slice(7) : input;
        invitation = await parsePairingCode(code, purpose);
      }
      if (invitation.postQuantum) {
        if (!this.groupPqEnabled) {
          this.fail('This service does not support post-quantum groups.');
          return;
        }
        let supported;
        try {
          const engine = await this.engine();
          supported = await engine.supportsPostQuantum();
        } catch {
          if (this.current(attempt)) this.fail('The post-quantum protection check failed. Try again or use another browser.');
          return;
        }
        if (!supported) {
          if (this.current(attempt)) this.fail('This browser cannot open a post-quantum group invitation. If possible, use another browser or device.');
          return;
        }
        if (!this.current(attempt)) return;
        this.version = attempt.version = postQuantumGroupProtocolVersion;
      }
      if (this.current(attempt)) await this.bootstrap(attempt, invitation, invitation.guestToken, 'answerer');
    });
  }

  startAttempt(seat, offer) {
    const attempt = { version: this.version, id: offer.id, nonce: offer.nonce, expiresAt: offer.expiresAt, groupExpiresAt: offer.groupExpiresAt,
      bootstrapRoomId: offer.bootstrapRoomId,
      clock: new GroupClock(offer.serverTime ?? Date.now()), serverClock: Number.isFinite(offer.serverTime), approvals: new Map(),
      members: [], controls: new Map(), abort: new AbortController() };
    if (offer.member) attempt.members[0] = offer.member;
    this.seat = seat;
    this.attempt = attempt;
    this.armAdmission(attempt);
    this.status('inviting', 'Waiting for the devices to verify the invitation.');
    return attempt;
  }

  armAdmission(attempt) {
    clearTimeout(attempt.timer);
    attempt.timer = setTimeout(() => {
      if (this.attempt !== attempt) return;
      if (attempt.expiresAt > this.attemptTime(attempt)) this.armAdmission(attempt);
      else this.fail('The group invitation expired.');
    }, Math.max(0, attempt.expiresAt - this.attemptTime(attempt)));
  }

  current(attempt) {
    return this.attempt === attempt && !attempt.departing && !attempt.abort.signal.aborted
      && (attempt.transport?.opened || this.attemptTime(attempt) < attempt.expiresAt);
  }

  get pairTime() {
    return this.pair?.roomServerTime ?? Date.now();
  }

  attemptTime(attempt) {
    return this.admissionTime(attempt, attempt.bootstrap);
  }

  admissionTime({ clock, serverClock }, bootstrap) {
    const now = clock.now;
    // Before receiving the offer, the third device measures elapsed time locally.
    // Later service samples anchor the admission clock.
    if (!serverClock) return now;
    const serverNow = Math.max(this.pair?.authoritativeRoomTime ?? -Infinity, bootstrap?.authoritativeRoomTime ?? -Infinity);
    if (serverNow <= now) return now;
    clock.advance(serverNow);
    return clock.now;
  }

  async makeLocal(attempt) {
    attempt.engine = await this.engine();
    const token = random(32);
    const instance = random(32);
    const [verifier, instanceVerifier] = await Promise.all([token, instance].map(async value => {
      const bytes = decodeBase64(value);
      try {
        return await digestBase64(bytes);
      } finally {
        bytes.fill(0);
      }
    }));
    const local = await attempt.engine.generateMember(this.seat, { postQuantum: this.postQuantum, now: () => this.attemptTime(attempt) });
    if (!this.current(attempt)) return local.destroy();
    attempt.local = local;
    attempt.relay = { token, instance, instanceVerifier };
    attempt.members[this.seat] = publicMember(attempt.local, verifier);
  }

  offer(attempt) {
    const { id, nonce, expiresAt, groupExpiresAt, bootstrapRoomId, members: [member] } = attempt;
    return { type: 'offer', version: attempt.version, id, nonce, expiresAt, groupExpiresAt, bootstrapRoomId, member };
  }

  async bootstrap(attempt, invitation, token, role) {
    const pairingSession = await createPairingSession(invitation, role);
    if (!this.current(attempt)) return;
    const peer = new PeerSession({ roomId: invitation.room, token, pairingSession, bootstrapOnly: true });
    this.bindBootstrap(attempt, peer);
    peer.start();
  }

  bindBootstrap(attempt, peer) {
    attempt.bootstrap = peer;
    attempt.bootstrapEvents = new AbortController();
    const options = { signal: attempt.bootstrapEvents.signal };
    peer.addEventListener('status', ({ detail: { state, message } }) => this.run(() => {
      const cancellation = this.candidateCancellation;
      if (cancellation?.peer === peer) {
        if (state === 'connected') this.replayCandidateCancellation(cancellation);
        if (['closed', 'ended', 'expired', 'error'].includes(state)) this.finishCandidateCancellation(cancellation);
        return;
      }
      if (!this.current(attempt)) return;
      if (state === 'connected') {
        if (this.seat === 0 && !attempt.controls.has(peer)) this.send(peer, attempt, 'offer', this.offer(attempt));
        else this.replay(peer, attempt);
      }
      if (['closed', 'ended', 'expired', 'error'].includes(state) && !attempt.transport) {
        this.fail(this.seat === 2 && state === 'error' ? message : 'The third person’s invitation connection ended.');
      }
    }), options);
    peer.addEventListener('group-control', ({ detail }) => this.run(() => this.fromCandidate(attempt, detail, peer)), options);
    peer.addEventListener('group-control-writable', () => {
      this.replay(peer, attempt);
      const cancellation = this.candidateCancellation;
      if (cancellation?.peer === peer) this.replayCandidateCancellation(cancellation);
    }, options);
  }

  async fromPair(frame) {
    if (frame.type === 'capability') {
      const alreadyCapable = this.remoteCapable;
      this.remoteCapable = frame.version === this.version;
      if (!alreadyCapable && this.remoteCapable) this.advertise();
      this.emit('availability', { available: this.available });
      return;
    }
    const attempt = this.attempt;
    if (frame.type === 'return' && encoded(frame.id, 16)) {
      if (this.returnRecord?.id === frame.id) {
        this.returnRecord.remote = true;
        this.tryReturn();
      }
      return this.acknowledgePairRecovery('return-ack', frame.id);
    }
    if (frame.type === 'cancel' && encoded(frame.id, 16) && typeof frame.safe === 'boolean') {
      if (this.pairFailure?.id === frame.id) {
        this.pairFailure.remoteSafe = frame.safe && this.pairFailure.remoteSafe !== false;
        this.tryReturn();
      } else if (attempt?.id === frame.id) {
        attempt.remoteSafe = frame.safe && attempt.remoteSafe !== false;
        if (!attempt.transport?.opened) this.fail('The group invitation was cancelled.');
      }
      return this.acknowledgePairRecovery('cancel-ack', frame.id);
    }
    if (frame.type === 'cancel-ack' || frame.type === 'return-ack') {
      const record = this.pairFailure;
      if (record && record.id === frame.id) {
        if (frame.type === 'cancel-ack' && record.cancelSent) record.cancelAcknowledged = true;
        if (frame.type === 'return-ack' && record.sent) record.returnAcknowledged = true;
        this.prunePairFailure();
      }
      return;
    }
    if (frame.type === 'offer') {
      if (attempt?.id === frame.id || this.lastPairFailureId === frame.id) return;
      const serverTime = this.pairTime;
      if (!this.available || !validOffer(frame, this.version, serverTime, Math.min(this.pair.expiresAt, serverTime + groupLifetime))) {
        if (encoded(frame.id, 16)) {
          try { this.pair.sendGroupControl({ type: 'cancel', id: frame.id, safe: true }); }
          catch { /* A rejected offer cannot authorize either device. */ }
        }
        return;
      }
      const incoming = this.startAttempt(1, { ...frame, serverTime });
      await this.makeLocal(incoming);
      if (this.current(incoming)) this.send(this.pair, incoming, 'member', { version: incoming.version, member: incoming.members[1] });
      return;
    }
    if (!attempt || frame.id !== attempt.id) return;
    if (!this.current(attempt)) return;
    if (this.seat === 0) {
      if (frame.type === 'member') await this.acceptGroupMember(attempt, frame, 1);
      if (frame.type === 'approval') await this.receiveApproval(attempt, frame.signature, 1);
      if (frame.type === 'frozen' && attempt.authorized && frame.binding === attempt.binding) {
        attempt.otherFrozen = true;
        await this.tryCommit(attempt);
      }
    } else {
      await this.fromCoordinator(attempt, frame);
    }
  }

  async fromCandidate(attempt, frame, peer = attempt.bootstrap) {
    const cancellation = this.candidateCancellation;
    if (cancellation && cancellation.peer === peer && cancellation.id === frame.id) {
      if (!this.candidateCancellationCurrent(cancellation)) return this.finishCandidateCancellation(cancellation);
      if (frame.type === 'cancel-ack' && cancellation.sent) {
        cancellation.ackReceived = true;
        this.completeCandidateCancellation(cancellation);
      }
      if (frame.type === 'cancel') {
        cancellation.acknowledge = true;
        this.replayCandidateCancellation(cancellation);
      }
      return;
    }
    if (!this.current(attempt) || !peer || peer !== attempt.bootstrap) return;
    const serverNow = attempt.bootstrap.roomServerTime ?? Date.now();
    if (frame.type === 'offer' && this.seat === 2 && !attempt.id) {
      if (frame.version !== attempt.version) {
        this.fail('All three devices need the same app version. Refresh before trying again.');
        return;
      }
      if (!validOffer(frame, attempt.version, serverNow) || frame.bootstrapRoomId !== peer.roomId) return;
      const { id, nonce, expiresAt, groupExpiresAt, bootstrapRoomId, member } = frame;
      Object.assign(attempt, { id, nonce, expiresAt, groupExpiresAt, bootstrapRoomId, clock: new GroupClock(serverNow), serverClock: true });
      attempt.members[0] = member;
      this.armAdmission(attempt);
      await this.makeLocal(attempt);
      if (this.current(attempt)) this.send(attempt.bootstrap, attempt, 'member', { version: attempt.version, member: attempt.members[2] });
      return;
    }
    if (frame.type === 'cancel' && !attempt.transport?.opened && encoded(frame.id, 16)
        && (frame.id === attempt.id || this.seat === 2 && !attempt.id)) {
      if (attempt.id || attempt.version !== postQuantumGroupProtocolVersion) {
        this.rememberCandidateCancellation(attempt, frame.id, true);
      } else if (Number.isSafeInteger(frame.expiresAt) && frame.expiresAt <= serverNow + invitationTime + 1000) {
        // The third device can receive a cancellation before it learns the coordinator's deadline.
        const remaining = attempt.expiresAt - this.attemptTime(attempt);
        this.rememberCandidateCancellation(attempt, frame.id, true, {
          clock: new GroupClock(serverNow), serverClock: true,
          expiresAt: Math.min(frame.expiresAt, serverNow + remaining),
        });
      }
      this.fail('The group invitation was cancelled.', false);
      return;
    }
    if (frame.id !== attempt.id) return;
    if (this.seat === 0) {
      if (frame.type === 'member') await this.acceptGroupMember(attempt, frame, 2);
      if (frame.type === 'approval') await this.receiveApproval(attempt, frame.signature, 2);
    } else {
      await this.fromCoordinator(attempt, frame);
    }
  }

  send(peer, attempt, type, fields = {}) {
    if (!attempt.controls.has(peer)) attempt.controls.set(peer, new Map());
    const frame = { type, id: attempt.id, ...fields };
    attempt.controls.get(peer).set(type, { frame });
    this.replay(peer, attempt);
  }

  replay(peer, attempt) {
    const channel = peer.groupControlChannel;
    if (!attempt || !this.current(attempt) || !channel) return;
    const pending = attempt.controls.get(peer);
    if (!pending) return;
    for (const entry of pending.values()) {
      if (entry.channel === channel) continue;
      if (peer.groupControlChannel !== channel) return;
      try {
        const canSend = () => this.current(attempt) && !attempt.transport?.opened
          && attempt.controls.get(peer)?.get(entry.frame.type) === entry;
        peer.sendGroupControl(entry.frame, canSend);
        entry.channel = channel;
      } catch {
        return;
      }
    }
  }

  async acceptGroupMember(attempt, { version, member }, seat) {
    if (version !== attempt.version) {
      this.fail('All three devices need the same app version. Refresh before trying again.');
      return;
    }
    await this.acceptMember(attempt, member, seat);
  }

  async acceptMember(attempt, member, seat) {
    if (!validMember(member, seat, attempt.version)) throw new Error('Unexpected group credential.');
    if (attempt.members[seat]) {
      if (!matchesMember(attempt.members[seat], member)) throw new Error('A group credential changed.');
      return;
    }
    attempt.members[seat] = member;
    if (seat === 2) attempt.wordAbort?.abort();
    if (!seats.every(role => attempt.members[role])) return;
    await this.showApproval(attempt);
    if (!this.current(attempt)) return;
    for (const peer of [this.pair, attempt.bootstrap]) this.send(peer, attempt, 'roster', { members: attempt.members });
  }

  async showApproval(attempt) {
    if (new Set(attempt.members.map(member => member.signingKey)).size !== 3
        || new Set(attempt.members.map(member => member.keyPackageRef)).size !== 3
        || new Set(attempt.members.map(member => member.relayVerifier)).size !== 3) throw new Error('Duplicate group credential.');
    attempt.record = admissionBytes(attempt);
    const hash = await digest(attempt.record, this.postQuantum ? 'SHA-384' : 'SHA-256');
    let verification;
    try {
      if (!this.current(attempt)) return;
      attempt.binding = base64(hash);
      verification = [...(this.postQuantum ? hash : hash.subarray(0, 16))].map(byte => byte.toString(16).padStart(2, '0')).join('').match(/.{8}/g).join(' ');
    } finally {
      hash.fill(0);
    }
    this.roster = attempt.members.map(({ role }) => ({ seat: role }));
    this.status('approving', 'Verify the three numbered participants who will receive live text.');
    this.emit('approval', { roster: this.roster, verification, postQuantum: this.postQuantum, expiresAt: Date.now() + attempt.expiresAt - this.attemptTime(attempt) });
  }

  approve() {
    return this.run(async () => {
      const attempt = this.attempt;
      if (!attempt || !this.current(attempt) || !attempt.binding || attempt.approvals.has(this.seat)) return;
      const signature = await attempt.local.sign(attempt.record);
      if (!this.current(attempt)) return;
      attempt.approvals.set(this.seat, signature);
      if (this.seat === 0) await this.tryAuthorize(attempt);
      else {
        if (this.seat === 1) this.rememberReturn(attempt);
        this.send(this.pair ?? attempt.bootstrap, attempt, 'approval', { signature });
      }
    });
  }

  async receiveApproval(attempt, signature, seat) {
    if (!attempt.record || !encoded(signature, groupProfileFor(attempt.version).signatureBytes)
        || !await attempt.engine.verifyMember(attempt.members[seat], attempt.record, signature, { postQuantum: this.postQuantum })) {
      throw new Error('Invalid group approval.');
    }
    if (!this.current(attempt) || attempt.approvals.has(seat)) return;
    attempt.approvals.set(seat, signature);
    await this.tryAuthorize(attempt);
  }

  async tryAuthorize(attempt) {
    if (attempt.approvals.size !== 3 || attempt.authorized) return;
    if (!await this.registerRelaySeat(attempt, this.pair)) return;
    this.freeze(attempt);
    const approvals = seats.map(seat => attempt.approvals.get(seat));
    for (const peer of [this.pair, attempt.bootstrap]) this.send(peer, attempt, 'authorized', { approvals });
    await this.tryFrozen();
  }

  async fromCoordinator(attempt, frame) {
    if (frame.type === 'roster') {
      if (!Array.isArray(frame.members) || frame.members.length !== 3
          || !seats.every(role => validMember(frame.members[role], role, attempt.version))
          || !matchesMember(attempt.members[0], frame.members[0])
          || !matchesMember(attempt.members[this.seat], frame.members[this.seat])) {
        throw new Error('The approved devices changed.');
      }
      if (attempt.record) {
        if (!seats.every(role => matchesMember(attempt.members[role], frame.members[role]))) {
          throw new Error('The approved roster changed.');
        }
        return;
      }
      attempt.members = frame.members;
      await this.showApproval(attempt);
    } else if (frame.type === 'authorized') {
      if (attempt.authorized && Array.isArray(frame.approvals)
          && seats.every(seat => frame.approvals[seat] === attempt.authorizedSignatures[seat])) return;
      if (!attempt.approvals.has(this.seat) || attempt.authorized || !Array.isArray(frame.approvals)
          || frame.approvals.length !== 3 || !await Promise.all(seats.map(async seat => encoded(frame.approvals[seat], groupProfileFor(attempt.version).signatureBytes)
            && await attempt.engine.verifyMember(attempt.members[seat], attempt.record, frame.approvals[seat], { postQuantum: this.postQuantum })))
            .then(results => results.every(Boolean))) throw new Error('Missing or invalid group approval.');
      if (!this.current(attempt)) return;
      if (this.seat === 1 && !await this.registerRelaySeat(attempt, this.pair)) return;
      attempt.authorizedSignatures = frame.approvals;
      this.freeze(attempt);
      await this.tryFrozen();
    } else if (frame.type === 'welcome') {
      if (!attempt.authorized || (this.seat === 1 && !attempt.localFrozen)
          || !encoded(frame.welcome) || frame.binding !== attempt.binding) throw new Error('Unexpected MLS Welcome.');
      if (attempt.transport) return;
      if (this.seat === 2 && !await this.registerRelaySeat(attempt, attempt.bootstrap)) return;
      const group = await attempt.engine.joinGroup(
        attempt.id, attempt.local, attempt.members, frame.welcome, { postQuantum: this.postQuantum, now: () => this.attemptTime(attempt) },
      );
      if (this.current(attempt)) this.startTransport(attempt, group);
      else group.destroy();
    }
  }

  async registerRelaySeat(attempt, authority) {
    const { id, version, binding, bootstrapRoomId } = attempt;
    const body = { seat: this.seat, binding, signingKeys: attempt.members.map(member => member.signingKey),
      seatVerifiers: attempt.members.map(member => member.relayVerifier), instanceVerifier: attempt.relay.instanceVerifier };
    const record = relayRegistrationBytes({ version, id, bootstrapRoomId, ...body });
    let signature;
    try {
      signature = await attempt.local.sign(record);
    } finally {
      record.fill(0);
    }
    const payload = JSON.stringify({ ...body, signature });
    for (let index = 0; index < relayRegistrationAttempts; index++) {
      if (index) await new Promise(resolve => setTimeout(resolve, relayRegistrationRetryTime));
      if (!this.current(attempt)) return false;
      const signal = AbortSignal.any([attempt.abort.signal, AbortSignal.timeout(clockSampleTime)]);
      const response = await fetch('/api/groups/' + id + '/register', {
        method: 'POST', headers: { ...authority.roomHeaders(), 'Content-Type': 'application/json' }, body: payload, signal,
      }).catch(() => null);
      if (!this.current(attempt)) return false;
      if (response?.ok) return true;
      if (response && response.status !== 429 && response.status < 500) break;
    }
    throw new Error('Could not register the approved group seat.');
  }

  freeze(attempt) {
    attempt.authorized = true;
    if (this.pair) {
      this.rememberReturn(attempt);
      this.pair.freezeGroup();
    }
    this.status('activating', 'Waiting for private deliveries and all three devices.');
  }

  rememberReturn(attempt) {
    // Approval confirms that both original devices recorded the attempt before freezing the pair.
    this.returnRecord ??= { id: attempt.id, local: false, remote: false };
  }

  async tryFrozen() {
    const attempt = this.attempt;
    if (!attempt?.authorized || !this.current(attempt) || !this.pair || this.pair.pending.size || attempt.localFrozen) return;
    attempt.localFrozen = true;
    if (this.seat === 1) this.send(this.pair, attempt, 'frozen', { binding: attempt.binding });
    else await this.tryCommit(attempt);
  }

  async tryCommit(attempt) {
    if (!attempt.localFrozen || !attempt.otherFrozen || attempt.transport) return;
    const { group, welcome } = await attempt.engine.createGroup(
      attempt.id, attempt.local, attempt.members, { postQuantum: this.postQuantum, now: () => this.attemptTime(attempt) },
    );
    if (!this.current(attempt)) return group.destroy();
    try {
      this.send(this.pair, attempt, 'welcome', { welcome, binding: attempt.binding });
      this.send(attempt.bootstrap, attempt, 'welcome', { welcome, binding: attempt.binding });
      this.startTransport(attempt, group);
    } catch (error) {
      group.destroy();
      throw error;
    }
  }

  startTransport(attempt, group, { token, instance } = attempt.relay) {
    attempt.local?.destroy();
    attempt.local = null;
    attempt.relay = null;
    const transport = new GroupTransport({ version: attempt.version, id: attempt.id, seat: this.seat, group, token, instance, binding: attempt.binding, name: this.name,
      admissionExpiry: attempt.expiresAt, expiresAt: attempt.groupExpiresAt, clock: attempt.clock,
      emit: (type, detail) => this.emit(type, detail),
      status: (state, message) => {
        if (this.attempt !== attempt) return;
        if (state === 'active' || state === 'interrupted') {
          clearTimeout(attempt.timer);
          attempt.controls.clear();
          attempt.bootstrapEvents?.abort();
          attempt.bootstrap?.close();
          attempt.bootstrap = null;
        }
        if (['closed', 'left', 'error'].includes(state)) {
          attempt.departing = false;
          this.fail(message, true, state);
        }
        else this.status(state, message);
      },
    });
    attempt.transport = transport;
    transport.start();
  }

  decline() {
    this.fail('The group invitation was declined.');
  }

  fail(message, notify = true, terminal = 'error') {
    const attempt = this.attempt;
    if (!attempt || attempt.departing) return;
    const transport = attempt.transport;
    if ((transport?.activationVoted || transport?.opened) && !transport.closed) {
      // A vote can activate the relay before its confirmation reaches this device.
      clearTimeout(attempt.timer);
      attempt.departing = true;
      return transport.close();
    }
    this.attempt = null;
    if (this.pair && attempt.id) {
      const record = this.returnRecord?.id === attempt.id ? this.returnRecord : { id: attempt.id };
      const safe = !transport?.opened && !transport?.activationVoted && !transport?.sentAdmissionReady
        && !transport?.authenticatedPeerReady;
      Object.assign(record, { safe, remoteSafe: attempt.remoteSafe, message, terminal });
      this.pairFailure = record;
      this.lastPairFailureId = attempt.id;
    }
    if (notify && attempt.id && !attempt.transport?.opened) this.rememberCandidateCancellation(attempt, attempt.id);
    clearTimeout(attempt.timer);
    attempt.abort.abort();
    attempt.wordAbort?.abort();
    if (this.candidateCancellation?.peer !== attempt.bootstrap) {
      attempt.bootstrapEvents?.abort();
      attempt.bootstrap?.close();
    }
    attempt.transport?.destroy();
    attempt.local?.destroy();
    attempt.local = null;
    attempt.relay = null;
    attempt.controls.clear();
    if (this.returnRecord) {
      this.status(this.canReturn ? terminal : 'recovering', message);
    } else {
      this.status(this.pair ? 'pair' : terminal, message);
    }
    if (this.candidateCancellation) this.replayCandidateCancellation(this.candidateCancellation);
    this.replayPairRecovery();
  }

  rememberCandidateCancellation(attempt, id, acknowledge = false, window = attempt) {
    const peer = attempt.bootstrap;
    if (!peer) return;
    const { clock, serverClock, expiresAt } = window;
    const remaining = expiresAt - this.admissionTime(window, peer);
    if (remaining <= 0) return;
    const record = { peer, id, acknowledge, cancel: !acknowledge, events: attempt.bootstrapEvents,
      clock, serverClock, expiresAt, version: attempt.version };
    this.candidateCancellation = record;
    record.timer = setTimeout(() => this.finishCandidateCancellation(record), remaining);
  }

  candidateCancellationCurrent(record) {
    return this.candidateCancellation === record && this.admissionTime(record, record.peer) < record.expiresAt;
  }

  replayCandidateCancellation(record) {
    if (this.candidateCancellation !== record) return;
    if (!this.candidateCancellationCurrent(record)) return this.finishCandidateCancellation(record);
    const canSend = () => this.candidateCancellationCurrent(record);
    const channel = record.peer.groupControlChannel;
    if (!channel) return;
    if (record.acknowledge && record.ackChannel !== channel) {
      try {
        const send = record.peer.sendGroupControl({ type: 'cancel-ack', id: record.id }, canSend);
        record.ackChannel = channel;
        const complete = sent => {
          if (this.candidateCancellation !== record || record.ackChannel !== channel) return;
          record.ackChannel = undefined;
          if (!canSend()) return this.finishCandidateCancellation(record);
          if (sent === false) return;
          record.acknowledge = false;
          this.completeCandidateCancellation(record);
        };
        // A protected send is asynchronous. Keep the bootstrap alive until the acknowledgment reaches SCTP.
        // The existing admission deadline bounds this wait, and a replacement channel can retry.
        if (send?.then) void send.then(complete, () => complete(false));
        else complete(send);
      } catch { /* Retry the acknowledgment on a writable or replacement channel. */ }
    }
    if (!record.cancel || record.ackReceived || record.channel === channel) return;
    try {
      const frame = { type: 'cancel', id: record.id };
      if (record.version === postQuantumGroupProtocolVersion) frame.expiresAt = record.expiresAt;
      record.peer.sendGroupControl(frame, canSend);
      record.channel = channel;
      record.sent = true;
    } catch { /* Keep the cancellation until the channel is writable or verified again. */ }
  }

  completeCandidateCancellation(record) {
    if (!record.acknowledge && (!record.cancel || record.ackReceived)) this.finishCandidateCancellation(record);
  }

  finishCandidateCancellation(record) {
    if (this.candidateCancellation !== record) return;
    this.candidateCancellation = null;
    clearTimeout(record.timer);
    record.events?.abort();
    record.peer.close();
    this.emit('availability', { available: this.available });
  }

  get canReturn() {
    const record = this.returnRecord;
    return Boolean(record && !this.attempt && !this.lifetime.signal.aborted
      && (record.safe !== true || record.remoteSafe === false));
  }

  returnToPair() {
    if (this.attempt) throw new Error('Leave the group before returning to the two-person conversation.');
    if (!this.canReturn) throw new Error('The original private connection is unavailable.');
    this.returnRecord.local = true;
    this.replayPairRecovery();
  }

  replayPairRecovery(reconnect = false) {
    const channel = this.pair?.groupControlChannel;
    if (!channel) return;
    const record = this.pairFailure;
    if (record && !this.recoveryRetry && (!record.cancelAcknowledged || record.local && !record.returnAcknowledged)) {
      this.recoveryRetry = setTimeout(() => {
        this.recoveryRetry = null;
        this.run(() => this.replayPairRecovery(true));
      }, recoveryRetryTime);
    }
    if (reconnect || channel !== this.recoveryChannel) {
      this.recoveryChannel = channel;
      if (record) {
        if (!record.cancelAcknowledged) record.cancelSent = false;
        if (!record.returnAcknowledged) record.sent = false;
      }
      if (this.returnRecord && this.returnRecord !== record) this.returnRecord.sent = false;
    }
    if (record) {
      if (!record.cancelSent) {
        try { this.pair.sendGroupControl({ type: 'cancel', id: record.id, safe: record.safe }); }
        catch { return; }
        record.cancelSent = true;
      }
      if (record.resumed && record.local && !record.sent) {
        try { this.pair.sendGroupControl({ type: 'return', id: record.id }); }
        catch { return; }
        record.sent = true;
      }
    }
    this.tryReturn();
  }

  acknowledgePairRecovery(type, id) {
    try { this.pair.sendGroupControl({ type, id }); }
    catch { /* The sender retains and replays unacknowledged recovery controls. */ }
  }

  prunePairFailure() {
    const record = this.pairFailure;
    if (!record?.cancelAcknowledged || this.returnRecord === record
        || record.local && !record.returnAcknowledged) return;
    this.pairFailure = null;
    clearTimeout(this.recoveryRetry);
    this.recoveryRetry = null;
    this.emit('availability', { available: this.available });
  }

  tryReturn() {
    const record = this.returnRecord;
    if (!record || this.attempt) return;
    if (this.state === 'recovering' && this.canReturn) this.status(record.terminal, record.message);
    if (!this.pair.groupControlReady) return;
    if (record.local && !record.sent) {
      try { this.pair.sendGroupControl({ type: 'return', id: record.id }); }
      catch { return; }
      record.sent = true;
    }
    const automatically = record.cancelSent && record.safe === true && record.remoteSafe === true;
    if (automatically || record.local && record.remote) {
      record.resumed = true;
      this.returnRecord = null;
      if (this.pair.groupFrozen) this.pair.resumePair();
      this.prunePairFailure();
      this.status('pair', automatically ? record.message : 'Both original participants returned to private conversation.');
    }
  }

  close() {
    return this.fail('You left the group invitation on this device.', true, 'left');
  }

  destroy() {
    this.lifetime.abort();
    const attempt = this.attempt;
    this.attempt = null;
    this.returnRecord = null;
    this.pairFailure = null;
    clearTimeout(this.recoveryRetry);
    if (this.candidateCancellation) this.finishCandidateCancellation(this.candidateCancellation);
    if (!attempt) return;
    clearTimeout(attempt.timer);
    attempt.abort.abort();
    attempt.wordAbort?.abort();
    attempt.bootstrapEvents?.abort();
    attempt.bootstrap?.finish('closed');
    attempt.transport?.destroy();
    attempt.local?.destroy();
    attempt.local = null;
    attempt.relay = null;
    attempt.controls.clear();
  }

  sendDraft(text) {
    if (!this.attempt?.transport) throw new Error('The group is not ready.');
    return this.attempt.transport.sendDraft(text);
  }

  setDraftBlocked(blocked) {
    this.attempt?.transport?.setDraftBlocked(blocked);
  }

  sendCommit(text) {
    if (!this.attempt?.transport) throw new Error('The group is not ready.');
    return this.attempt.transport.sendCommit(text);
  }

  extendRoom() {
    if (!this.attempt?.transport) throw new Error('The group is not ready.');
    return this.attempt.transport.extendRoom();
  }
}
