import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInvitation, createPairingSession, invitationFromFragment, invitationToFragment, parsePairingCode,
} from '../src/pair.js';

test('manual and QR invitations recover the same room and guest verifier', async () => {
  const invitation = await createInvitation();
  assert.equal(invitation.postQuantum, false);
  assert.match(invitation.code, /^(?:[0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/u);
  assert.match(invitation.room, /^[A-Za-z0-9_-]{22}$/u);
  assert.match(invitation.guestToken, /^[A-Za-z0-9_-]{43}$/u);
  assert.equal(
    Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(invitation.guestToken, 'base64url'))).toString('base64url'),
    invitation.guestVerifier,
  );
  const fragment = invitationToFragment(invitation);
  assert.deepEqual(await invitationFromFragment(fragment), invitation);
  assert.deepEqual(await parsePairingCode(invitation.code.replaceAll('-', ' ').toLowerCase()), invitation);
  assert.notEqual((await createInvitation()).room, invitation.room);
  await assert.rejects(parsePairingCode('INVALID'), /32-character/u);
  await assert.rejects(invitationFromFragment(fragment + '&invite=duplicate'), /Invalid pairing invitation/u);
});

test('derived invitation buffers are wiped even if the guest verifier cannot be computed', async t => {
  const deriveBits = crypto.subtle.deriveBits.bind(crypto.subtle);
  const outputs = [];
  const derivations = [];
  t.mock.method(crypto.subtle, 'deriveBits', (...args) => {
    const operation = deriveBits(...args).then(result => {
      outputs.push(new Uint8Array(result));
      return result;
    });
    derivations.push(operation);
    return operation;
  });
  t.mock.method(crypto.subtle, 'digest', async () => {
    await Promise.all(derivations);
    throw new Error('Digest failed');
  });
  await assert.rejects(createInvitation(), /Digest failed/u);
  assert.equal(outputs.length, 3);
  assert.ok(outputs.every(bytes => bytes.every(byte => byte === 0)));
});

test('post-quantum invitation codes round-trip with canonical padding and distinct purpose domains', async () => {
  const invitation = await createInvitation(undefined, { postQuantum: true });
  assert.equal(invitation.postQuantum, true);
  assert.match(invitation.code, /^(?:[0-9A-HJKMNP-TV-Z]{4}-){12}[0-9A-HJKMNP-TV-Z]{3}[0G]$/u);
  const fragment = invitationToFragment(invitation);
  assert.deepEqual(await invitationFromFragment(fragment), invitation);
  assert.deepEqual(await parsePairingCode(invitation.code.toLowerCase()), invitation);
  await assert.rejects(parsePairingCode(invitation.code.slice(0, -1) + 'H'), /52-character/u);
  const group = await parsePairingCode(invitation.code, 'group');
  assert.equal(group.postQuantum, true);
  assert.notEqual(group.room, invitation.room);
  assert.notEqual(group.guestVerifier, invitation.guestVerifier);
  assert.throws(() => invitationToFragment(group), /Invalid pairing invitation/u);
});

test('invalid invitation padding clears the decoded seed', async t => {
  const fill = Uint8Array.prototype.fill;
  const seeds = [];
  t.mock.method(Uint8Array.prototype, 'fill', function (value, ...args) {
    if (this.length === 32 && this.every(byte => byte === 255)) seeds.push(this);
    return fill.call(this, value, ...args);
  });
  await assert.rejects(parsePairingCode('Z'.repeat(51) + 'H'), /52-character/u);
  assert.equal(seeds.length, 1);
  assert.ok(seeds[0].every(byte => byte === 0));
});

async function endpoints() {
  const invitation = await createInvitation();
  return Promise.all([
    createPairingSession(invitation, 'offerer'),
    createPairingSession(await invitationFromFragment(invitationToFragment(invitation)), 'answerer'),
    createPairingSession(await createInvitation(), 'answerer'),
  ]);
}

test('directional signaling rejects wrong rooms, reflection, tampering and concurrent replays', async () => {
  const [offerer, answerer, outsider] = await endpoints();
  const payload = { type: 'offer', sdp: 'synthetic fingerprint' };
  const envelope = await offerer.seal('offer', payload);
  assert.deepEqual(Object.keys(envelope), ['type', 'nonce', 'ciphertext']);
  assert.equal(JSON.stringify(envelope).includes(payload.sdp), false);
  await assert.rejects(offerer.open(envelope));
  await assert.rejects(outsider.open(envelope));
  const modified = envelope.ciphertext[0] === 'A' ? 'B' : 'A';
  await assert.rejects(answerer.open({ ...envelope, ciphertext: modified + envelope.ciphertext.slice(1) }));
  const replays = await Promise.allSettled([answerer.open(envelope), answerer.open(envelope)]);
  assert.equal(replays.filter(result => result.status === 'rejected').length, 1);
  assert.deepEqual(replays.find(result => result.status === 'fulfilled').value, { type: 'offer', payload, seq: 1 });
  await assert.rejects(answerer.open(envelope), /replayed/u);
  assert.deepEqual(await offerer.open(await answerer.seal('answer', 'answer SDP')), { type: 'answer', payload: 'answer SDP', seq: 1 });
  await assert.rejects(offerer.seal('offer', 'x'.repeat(48 * 1024)), /too large/u);
});

test('signaling clears its plaintext encodings on success and rejection', async t => {
  const [offerer, answerer] = await endpoints();
  const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
  const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
  const encodeText = TextEncoder.prototype.encode;
  const outgoing = [];
  const incoming = [];
  t.mock.method(TextEncoder.prototype, 'encode', function (value) {
    const bytes = encodeText.call(this, value);
    if (value?.startsWith('{"seq":')) outgoing.push(bytes);
    return bytes;
  });
  t.mock.method(crypto.subtle, 'encrypt', async (algorithm, key, bytes) => {
    assert.ok(bytes.some(Boolean));
    if (outgoing.length === 3) throw new Error('encryption failed');
    return encrypt(algorithm, key, bytes);
  });
  t.mock.method(crypto.subtle, 'decrypt', async (...args) => {
    const buffer = incoming.length === 0 ? await decrypt(...args) : Uint8Array.of(0xff).buffer;
    incoming.push(new Uint8Array(buffer));
    return buffer;
  });
  const signal = await offerer.seal('offer', 'synthetic offer');
  assert.equal((await answerer.open(signal)).payload, 'synthetic offer');
  await assert.rejects(answerer.open(signal), TypeError);
  await assert.rejects(offerer.seal('offer', 'x'.repeat(48 * 1024)), /too large/u);
  await assert.rejects(offerer.seal('offer', 'synthetic failure'), /encryption failed/u);
  assert.equal(outgoing.length, 3);
  assert.equal(incoming.length, 2);
  assert.ok([...outgoing, ...incoming].every(bytes => bytes.every(byte => byte === 0)));
});

test('mutual confirmation binds both fresh challenges, role and room', async () => {
  const [offerer, answerer, outsider] = await endpoints();
  const offerChallenge = offerer.newChallenge();
  const answerChallenge = answerer.newChallenge();
  const offerTag = await offerer.confirm(offerChallenge, answerChallenge);
  const answerTag = await answerer.confirm(answerChallenge, offerChallenge);
  assert.equal(await answerer.verifyConfirmation(answerChallenge, offerChallenge, offerTag), true);
  assert.equal(await offerer.verifyConfirmation(offerChallenge, answerChallenge, answerTag), true);
  assert.equal(await offerer.verifyConfirmation(offerChallenge, answerChallenge, offerTag), false);
  assert.equal(await outsider.verifyConfirmation(answerChallenge, offerChallenge, offerTag), false);
  assert.equal(await answerer.verifyConfirmation(answerer.newChallenge(), offerChallenge, offerTag), false);
  assert.equal(await answerer.verifyConfirmation(answerChallenge, answerChallenge, offerTag), false);
});

test('peer continuity proofs require the retained key, context and sender role in both modes', async () => {
  for (const postQuantum of [false, true]) {
    const invite = await createInvitation(undefined, { postQuantum });
    const host = await createPairingSession(invite, 'offerer');
    const guest = await createPairingSession(await parsePairingCode(invite.code), 'answerer');
    const recipient = await host.createContinuityOffer();
    try {
      const answer = await guest.createContinuityAnswer(recipient.publicKey);
      const hostKey = await recipient.open(answer.encapsulation, answer.ciphertext);
      assert.equal(hostKey.extractable, false);
      assert.equal(answer.key.extractable, false);
      const context = ['data channel', ['first negotiation', 'host challenge', 'guest challenge', 'SDP hash', 'MLS context']];
      const tag = await host.authenticateContinuity(hostKey, context);
      assert.equal(await guest.verifyContinuity(answer.key, context, tag), true);
      assert.equal(await host.verifyContinuity(hostKey, context, tag), false);
      assert.equal(await guest.verifyContinuity(answer.key, ['relay renewal', 'first negotiation'], tag), false);
      assert.equal(await guest.verifyContinuity(answer.key, ['data channel', ['second negotiation', ...context[1].slice(1)]], tag), false);
      const fresh = await guest.createContinuityAnswer(recipient.publicKey);
      assert.equal(await guest.verifyContinuity(fresh.key, context, tag), false);
    } finally {
      recipient.destroy();
    }
  }
});

test('post-quantum bootstrap authentication binds the context, both challenges, the role and the purpose', async () => {
  const invitation = await createInvitation(undefined, { postQuantum: true });
  const offerer = await createPairingSession(invitation, 'offerer');
  const answerer = await createPairingSession(await parsePairingCode(invitation.code), 'answerer');
  const group = await createPairingSession(await parsePairingCode(invitation.code, 'group'), 'answerer');
  const legacy = await createPairingSession(await createInvitation(), 'answerer');
  const offerChallenge = offerer.newChallenge();
  const answerChallenge = answerer.newChallenge();
  const context = '["key package","welcome"]';
  assert.equal(offerer.postQuantum, true);
  assert.equal(legacy.postQuantum, false);
  const tag = await offerer.authenticatePostQuantum(offerChallenge, answerChallenge, context);
  assert.equal(await answerer.verifyPostQuantum(answerChallenge, offerChallenge, context, tag), true);
  assert.equal(await answerer.verifyPostQuantum(answerChallenge, offerChallenge, context + ' ', tag), false);
  assert.equal(await answerer.verifyPostQuantum(answerer.newChallenge(), offerChallenge, context, tag), false);
  assert.equal(await offerer.verifyPostQuantum(offerChallenge, answerChallenge, context, tag), false);
  assert.equal(await group.verifyPostQuantum(answerChallenge, offerChallenge, context, tag), false);
  assert.equal(await legacy.verifyPostQuantum(answerChallenge, offerChallenge, context, tag), false);
  assert.equal(await answerer.verifyConfirmation(answerChallenge, offerChallenge, tag), false);
  await assert.rejects(legacy.authenticatePostQuantum(answerChallenge, offerChallenge, context), /Invalid post-quantum pairing context/u);
  await assert.rejects(offerer.authenticatePostQuantum(offerChallenge, answerChallenge, 'é'.repeat(65537)), /Invalid post-quantum pairing context/u);
});

test('group invitation codes locate and authenticate only a group bootstrap room', async () => {
  const group = await createInvitation('group');
  assert.deepEqual(await parsePairingCode(group.code, 'group'), group);
  const ordinary = await parsePairingCode(group.code);
  assert.notEqual(group.room, ordinary.room);
  assert.notEqual(group.guestVerifier, ordinary.guestVerifier);
  const host = await createPairingSession(group, 'offerer');
  const wrongGuest = await createPairingSession(ordinary, 'answerer');
  const groupGuest = await createPairingSession(group, 'answerer');
  const hostChallenge = host.newChallenge();
  const guestChallenge = groupGuest.newChallenge();
  const proof = await host.confirm(hostChallenge, guestChallenge);
  assert.equal(await wrongGuest.verifyConfirmation(guestChallenge, hostChallenge, proof), false);
  assert.equal(await groupGuest.verifyConfirmation(guestChallenge, hostChallenge, proof), true);
});
