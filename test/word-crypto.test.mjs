import assert from 'node:assert/strict';
import test from 'node:test';
import { createInvitation } from '../src/pair.js';
import {
  finishWordGuest,
  openWordInvitation,
  prepareWordHost,
  replyWordHost,
  startWordGuest,
  verifyWordHost,
} from '../src/word-crypto.js';

const roomNumber = '3408';
const words = 'otter brush tiger';
const context = 'AAECAwQFBgcICQoLDA0ODw';
const otherContext = 'EBESExQVFhcYGRobHB0eHw';
const attemptId = 'ICEiIyQlJicoKSorLC0uLw';
const otherAttempt = 'MDEyMzQ1Njc4OTo7PD0-Pw';
const invitation = await createInvitation();
const host = await prepareWordHost(words, roomNumber, context);

async function exchange(password = words, room = roomNumber) {
  const guest = await startWordGuest(password, room);
  const reply = await replyWordHost(host, attemptId, guest.request);
  return { guest, reply };
}

test('word pairing proves both roles before wrapping the random invitation', async () => {
  const { guest, reply } = await exchange();
  const finish = await finishWordGuest(guest.state, reply.response, context, attemptId);
  const sealed = await verifyWordHost(reply.state, finish.proof, invitation.code);
  for (const message of [guest.request, reply.response, finish.proof, sealed]) {
    assert.match(message, /^[A-Za-z0-9_-]+$/u);
    assert.ok(!message.includes(invitation.code));
    assert.ok(!message.includes(words));
  }
  assert.equal(await openWordInvitation(finish.state, sealed), invitation.code);
  await assert.rejects(verifyWordHost(reply.state, finish.proof, invitation.code));
  await assert.rejects(openWordInvitation(finish.state, sealed));
});

test('word pairing rejects wrong passwords, rooms and room instances', async () => {
  for (const [password, room, guestContext] of [
    ['otter brush wolf', roomNumber, context],
    [words, '3409', context],
    [words, roomNumber, otherContext],
  ]) {
    const { guest, reply } = await exchange(password, room);
    await assert.rejects(finishWordGuest(guest.state, reply.response, guestContext, attemptId));
  }
});

test('word pairing rejects proofs bound to a different attempt', async () => {
  const { guest, reply } = await exchange();
  const finish = await finishWordGuest(guest.state, reply.response, context, otherAttempt);
  await assert.rejects(verifyWordHost(reply.state, finish.proof, invitation.code));
});

test('word pairing rejects tampered invitation ciphertext', async () => {
  const { guest, reply } = await exchange();
  const finish = await finishWordGuest(guest.state, reply.response, context, attemptId);
  const sealed = await verifyWordHost(reply.state, finish.proof, invitation.code);
  const tampered = (sealed[0] === 'A' ? 'B' : 'A') + sealed.slice(1);
  await assert.rejects(openWordInvitation(finish.state, tampered));
});

test('word pairing rejects ciphertext from a distinct login', async () => {
  const first = await exchange();
  const second = await exchange();
  const finishFirst = await finishWordGuest(first.guest.state, first.reply.response, context, attemptId);
  const finishSecond = await finishWordGuest(second.guest.state, second.reply.response, context, attemptId);
  const sealed = await verifyWordHost(first.reply.state, finishFirst.proof, invitation.code);
  await assert.rejects(openWordInvitation(finishSecond.state, sealed));
});

test('group word exchange cannot be used as an ordinary pairing word exchange', async () => {
  const groupHost = await prepareWordHost(words, roomNumber, context, 'group');
  const ordinaryGuest = await startWordGuest(words, roomNumber);
  const wrongReply = await replyWordHost(groupHost, attemptId, ordinaryGuest.request);
  await assert.rejects(finishWordGuest(ordinaryGuest.state, wrongReply.response, context, attemptId));
  const groupGuest = await startWordGuest(words, roomNumber, 'group');
  const rightReply = await replyWordHost(groupHost, otherAttempt, groupGuest.request);
  const finish = await finishWordGuest(groupGuest.state, rightReply.response, context, otherAttempt);
  const sealed = await verifyWordHost(rightReply.state, finish.proof, invitation.code);
  assert.equal(await openWordInvitation(finish.state, sealed), invitation.code);
});

test('word pairing imports each session key once and wipes mutable key and invitation buffers', async t => {
  const { guest, reply } = await exchange();
  const imports = [];
  const cleartext = [];
  const subtle = crypto.subtle;
  const { importKey, encrypt, decrypt } = subtle;
  t.mock.method(subtle, 'importKey', function (...args) {
    if (args[2] === 'HKDF') imports.push(args[1]);
    return importKey.apply(this, args);
  });
  t.mock.method(subtle, 'encrypt', function (...args) {
    if (args[0].name === 'AES-GCM') cleartext.push(args[2]);
    return encrypt.apply(this, args);
  });
  t.mock.method(subtle, 'decrypt', async function (...args) {
    const result = await decrypt.apply(this, args);
    if (args[0].name === 'AES-GCM') cleartext.push(new Uint8Array(result));
    return result;
  });

  const finish = await finishWordGuest(guest.state, reply.response, context, attemptId);
  const sealed = await verifyWordHost(reply.state, finish.proof, invitation.code);
  assert.equal(await openWordInvitation(finish.state, sealed), invitation.code);
  assert.deepEqual(imports.map(bytes => bytes.length), [64, 64]);
  assert.deepEqual(cleartext.map(bytes => bytes.length), [39, 39]);
  for (const bytes of [...imports, ...cleartext]) assert.ok(bytes.every(byte => byte === 0));
});
