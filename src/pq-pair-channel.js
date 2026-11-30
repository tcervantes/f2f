import { base64, decode, digest, encode, encoded, groupProfileFor, postQuantumGroupProtocolVersion } from './group-wire.js';
import { createGroup, generateMember, joinGroup } from './mls-engine.js';

const domain = 'face-to-face-text/pair-mls/v1';
const { signingKeyBytes, referenceBytes, keyPackageChars } = groupProfileFor(postQuantumGroupProtocolVersion);
const maxRecord = 64 * 1024;
const chunkSize = 8 * 1024;
const maxQueued = 256 * 1024;
const wireOverhead = 8192;
const fragmentHeaderSize = 5;

function publicMember({ role, signingKey, keyPackage, keyPackageRef }) {
  return { role, signingKey, keyPackage, keyPackageRef };
}

function memberRecord({ role, signingKey, keyPackage, keyPackageRef }) {
  return [role, signingKey, keyPackage, keyPackageRef];
}

function invalid() {
  return new Error('Post-quantum peer authentication or framing failed.');
}

export class PostQuantumPairChannel {
  constructor({ pairing, seat, negotiation, challenge, remoteChallenge, now, send, fail, writable }) {
    if (seat !== 'host' && seat !== 'guest') throw invalid();
    this.role = Number(seat === 'guest');
    this.peerRole = 1 - this.role;
    const challenges = this.role === 0 ? [challenge, remoteChallenge] : [remoteChallenge, challenge];
    // Include both channel nonces and the authenticated signaling negotiation in the HMAC transcript.
    this.binding = [domain, negotiation, ...challenges];
    this.authenticate = context => pairing.authenticatePostQuantum(challenge, remoteChallenge, context);
    this.verify = (context, tag) => pairing.verifyPostQuantum(challenge, remoteChallenge, context, tag);
    this.mlsOptions = { now, postQuantum: true };
    this.send = send;
    this.fail = fail;
    this.writable = writable;
    this.sent = Promise.resolve();
    this.queuedBytes = 0;
    this.sentFragments = 0;
    this.receivedFragments = 0;
    this.fragments = [];
    this.receivedBytes = 0;
  }

  async start() {
    const binding = encode(this.binding);
    let hash;
    try {
      hash = await digest(binding);
      this.groupId = base64(hash.subarray(0, 16));
    } finally {
      binding.fill(0);
      hash?.fill(0);
    }
    this.checkOpen();
    const member = await generateMember(this.role, this.mlsOptions);
    if (this.closed) {
      member.destroy();
      throw invalid();
    }
    this.member = member;
    const hello = publicMember(member);
    const tag = await this.authenticate(this.helloContext(hello));
    this.checkOpen();
    await this.send({ type: 'pq-key-package', member: hello, tag });
  }

  helloContext(member) {
    return JSON.stringify([...this.binding, 'key-package', this.groupId, memberRecord(member)]);
  }

  welcomeContext(welcome) {
    return JSON.stringify([...this.binding, 'welcome', this.groupId, this.roster.map(memberRecord), welcome]);
  }

  async receiveHandshake(frame) {
    if (frame?.type === 'pq-key-package' && !this.roster) {
      const { member, tag } = frame;
      if (member?.role !== this.peerRole || !encoded(member.signingKey, signingKeyBytes)
        || typeof member.keyPackage !== 'string' || member.keyPackage.length > keyPackageChars || !encoded(member.keyPackage)
        || !encoded(member.keyPackageRef, referenceBytes) || !await this.verify(this.helloContext(member), tag)) throw invalid();
      this.checkOpen();
      this.roster = [];
      this.roster[this.role] = publicMember(this.member);
      this.roster[this.peerRole] = publicMember(member);
      if (this.role === 0) {
        const { group, welcome } = await createGroup(this.groupId, this.member, this.roster, this.mlsOptions);
        this.setGroup(group);
        const tag = await this.authenticate(this.welcomeContext(welcome));
        this.checkOpen();
        await this.send({ type: 'pq-welcome', welcome, tag });
        await this.sendReady();
      }
      return false;
    }
    if (frame?.type === 'pq-welcome' && this.role === 1 && this.roster && !this.group) {
      if (!encoded(frame.welcome) || !await this.verify(this.welcomeContext(frame.welcome), frame.tag)) throw invalid();
      this.checkOpen();
      this.setGroup(await joinGroup(this.groupId, this.member, this.roster, frame.welcome, this.mlsOptions));
      await this.sendReady();
      return false;
    }
    if (frame?.type !== 'pq-ready' || !this.group) throw invalid();
    const result = await this.group.decrypt(frame.wire, this.peerRole);
    try {
      this.checkOpen();
      if (!result || JSON.stringify(decode(result.plaintext)) !== JSON.stringify(this.ready(this.peerRole))) throw invalid();
      this.readyReceived = true;
      return true;
    } finally {
      result?.plaintext.fill(0);
    }
  }

  setGroup(group) {
    if (this.closed || group.postQuantum !== true || group.groupId !== this.groupId || group.epoch !== '1'
      || !encoded(group.epochConfirmation, 32) || group.signingKeys.length !== 2
      || !group.signingKeys.every((key, role) => key === this.roster[role].signingKey)) {
      group.destroy();
      throw invalid();
    }
    this.group = group;
    this.member.destroy();
    this.member = undefined;
  }

  ready(role) {
    return [domain, 'ready', this.groupId, this.group.epoch, this.group.epochConfirmation, role];
  }

  async sendReady() {
    // MLS signs each encrypted application record with the sender's approved leaf credential.
    await this.sendHandshakeRecord('pq-ready', this.ready(this.role));
  }

  async sendHandshakeRecord(type, frame) {
    this.checkOpen();
    const bytes = encode(frame);
    try {
      const wire = await this.group.encrypt(bytes);
      this.checkOpen();
      await this.send({ type, wire });
    } finally {
      bytes.fill(0);
    }
  }

  async readContinuity(frame) {
    if (frame?.type !== 'pq-continuity' || !this.readyReceived) throw invalid();
    const result = await this.group.decrypt(frame.wire, this.peerRole);
    if (!result) throw invalid();
    try {
      this.checkOpen();
      return decode(result.plaintext);
    } finally {
      result.plaintext.fill(0);
    }
  }

  write(frame, canSend) {
    this.checkOpen();
    if (!this.readyReceived || this.ending) throw invalid();
    const bytes = encode(frame);
    const reserved = Math.ceil(bytes.length * 4 / 3) + Math.ceil(bytes.length / chunkSize) * wireOverhead;
    if (bytes.length > maxRecord || reserved + this.queuedBytes > maxQueued) {
      bytes.fill(0);
      throw new Error('The protected peer connection is busy.');
    }
    // Reserve space synchronously to preserve WebRTC send and backpressure semantics.
    this.queuedBytes += reserved;
    const operation = this.sent.then(() => this.sendRecord(bytes, false, canSend));
    this.sent = operation.catch(() => {
      if (!this.closed) {
        this.destroy();
        this.fail();
      }
    }).finally(() => {
      bytes.fill(0);
      this.queuedBytes -= reserved;
      if (!this.closed && !this.ending) this.writable();
    });
    return operation;
  }

  end() {
    this.checkOpen();
    if (!this.readyReceived || this.ending) throw invalid();
    this.ending = true;
    return this.sent.then(async () => {
      // A terminal record cannot follow an incomplete record under the same framing.
      if (this.closed || this.partialRecordSent) return;
      const bytes = encode({ type: 'end' });
      try {
        await this.sendRecord(bytes, true);
      } finally {
        bytes.fill(0);
      }
    });
  }

  async sendRecord(bytes, terminal = false, canSend) {
    const allowed = () => !this.closed && (!this.ending || terminal) && (!canSend || canSend());
    const abandon = () => {
      if (this.partialRecordSent && !this.closed && !this.ending) {
        // The receiver must discard the partial application record before any other record is sent.
        throw new Error('The protected record was interrupted.');
      }
      return false;
    };
    for (let start = 0; start < bytes.length; start += chunkSize) {
      if (!allowed()) return abandon();
      const end = Math.min(bytes.length, start + chunkSize);
      if (this.sentFragments > 0xFFFFFFFF) throw invalid();
      const chunk = new Uint8Array(end - start + fragmentHeaderSize);
      chunk[0] = Number(end === bytes.length);
      new DataView(chunk.buffer).setUint32(1, this.sentFragments);
      chunk.set(bytes.subarray(start, end), fragmentHeaderSize);
      try {
        const wire = await this.group.encrypt(chunk);
        if (!allowed() || !await this.send({ type: 'pq-data', wire }, terminal, allowed)) return abandon();
        this.sentFragments++;
        this.partialRecordSent = end !== bytes.length;
      } finally {
        chunk.fill(0);
      }
    }
    return true;
  }

  async read(frame) {
    if (frame?.type !== 'pq-data' || !this.readyReceived) throw invalid();
    const result = await this.group.decrypt(frame.wire, this.peerRole);
    if (!result) throw invalid();
    const { plaintext } = result;
    const length = plaintext.length - fragmentHeaderSize;
    if (this.closed || length < 1 || length > chunkSize || plaintext[0] > 1
      || (plaintext[0] === 0 && length !== chunkSize) || this.receivedBytes + length > maxRecord
      || new DataView(plaintext.buffer, plaintext.byteOffset, plaintext.byteLength).getUint32(1) !== this.receivedFragments) {
      plaintext.fill(0);
      throw invalid();
    }
    this.receivedFragments++;
    this.fragments.push(plaintext);
    this.receivedBytes += length;
    if (plaintext[0] === 0) return;
    const bytes = new Uint8Array(this.receivedBytes);
    let offset = 0;
    for (const chunk of this.fragments) {
      bytes.set(chunk.subarray(fragmentHeaderSize), offset);
      offset += chunk.length - fragmentHeaderSize;
      chunk.fill(0);
    }
    this.fragments.length = 0;
    this.receivedBytes = 0;
    try {
      return decode(bytes);
    } finally {
      bytes.fill(0);
    }
  }

  checkOpen() {
    if (this.closed) throw invalid();
  }

  destroy() {
    this.closed = true;
    this.member?.destroy();
    this.group?.destroy();
    this.member = undefined;
    this.group = undefined;
    for (const fragment of this.fragments) fragment.fill(0);
    this.fragments.length = 0;
  }
}
