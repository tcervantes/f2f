import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { GroupController } from '../src/group.js';
import { GroupTransport } from '../src/group-transport.js';
import { admissionBytes, digest, groupProtocolVersion, postQuantumGroupProtocolVersion, random } from '../src/group-wire.js';
import { generateMember } from '../src/mls-engine.js';
import { createInvitation } from '../src/pair.js';

class PairControl extends EventTarget {
  pending = new Map();
  frames = [];
  groupControlReady = true;
  groupFrozen = false;
  channel = {};
  closeCount = 0;
  get groupControlChannel() { return this.groupControlReady ? this.channel : null; }
  sendGroupControl(frame) { this.frames.push(structuredClone(frame)); }
  freezeGroup() { this.groupFrozen = true; }
  resumePair() { this.groupFrozen = false; }
  close() { this.closeCount++; }
  finish() {}
}

class LinkedPairControl extends PairControl {
  sendGroupControl(frame) {
    if (!this.groupControlReady || this.blocked) throw new Error('The verified connection is unavailable.');
    super.sendGroupControl(frame);
    if (this.drop?.(frame)) return;
    this.remote.dispatchEvent(new CustomEvent('group-control', { detail: structuredClone(frame) }));
  }

  setConnected(connected) {
    if (connected && !this.groupControlReady) this.channel = {};
    this.groupControlReady = connected;
    this.dispatchEvent(new CustomEvent('status', { detail: { state: connected ? 'connected' : 'reconnecting' } }));
  }
}

async function settle(...controllers) {
  do {
    const queues = controllers.map(controller => controller.queue);
    await Promise.all(queues);
    if (controllers.every((controller, index) => controller.queue === queues[index])) return;
  } while (true);
}

test('relay credentials clear their decoded bytes after digest success and failure', async t => {
  const controller = new GroupController();
  t.after(() => controller.destroy());
  controller.engine = async () => ({ generateMember });
  const attempt = controller.startAttempt(0, { expiresAt: Date.now() + 5000 });
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  const inputs = [];
  const outputs = [];
  const digestMock = t.mock.method(crypto.subtle, 'digest', async (algorithm, bytes) => {
    if (bytes.length !== 32) return digest(algorithm, bytes);
    assert.ok(bytes.some(Boolean));
    inputs.push(bytes);
    if (inputs.length > 2) throw new Error('relay digest failed');
    const output = new Uint8Array(await digest(algorithm, bytes));
    outputs.push(output);
    return output.buffer;
  });

  await controller.makeLocal(attempt);
  assert.equal(inputs.length, 2);
  assert.equal(outputs.length, 2);
  assert.ok([...inputs, ...outputs].every(bytes => bytes.every(byte => byte === 0)));
  const credentials = attempt.relay;
  await assert.rejects(controller.makeLocal(attempt), /relay digest failed/);
  assert.equal(attempt.relay, credentials);
  assert.equal(inputs.length, 4);
  assert.ok(inputs.every(bytes => bytes.every(byte => byte === 0)));
  digestMock.mock.restore();
});

test('capabilities retry after verified controls become writable without repeating on the same channel', async t => {
  const host = new LinkedPairControl();
  const guest = new LinkedPairControl();
  host.remote = guest;
  guest.remote = host;
  host.blocked = guest.blocked = true;
  const controllers = [new GroupController({ pair: host }), new GroupController({ pair: guest })];
  t.after(() => controllers.forEach(controller => controller.destroy()));
  await Promise.all(controllers.map(controller => controller.engine()));
  assert.ok(controllers.every(controller => controller.localCapable && !controller.available));
  assert.equal(host.frames.length + guest.frames.length, 0);

  host.blocked = guest.blocked = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const pair of [host, guest]) pair.dispatchEvent(new Event('group-control-writable'));
    await settle(...controllers);
  }
  assert.ok(controllers.every(controller => controller.available));
  assert.equal(host.frames.filter(frame => frame.type === 'capability').length, 1);
  assert.equal(guest.frames.filter(frame => frame.type === 'capability').length, 1);
});

test('a browser without post-quantum support does not take a third seat from a protected invitation', async t => {
  const controller = new GroupController({ groupPqEnabled: true });
  t.after(() => controller.destroy());
  controller.engine = async () => ({ supportsPostQuantum: async () => false });
  controller.bootstrap = () => assert.fail('An unsupported browser must not claim a seat.');
  const invitation = await createInvitation('group', { postQuantum: true });
  const notices = [];
  controller.addEventListener('status', ({ detail }) => notices.push(detail.message));
  await controller.join(invitation.code);
  assert.equal(controller.attempt, null);
  assert.equal(controller.state, 'error');
  assert.match(notices.at(-1), /cannot open a post-quantum group invitation/);
});

test('an older group capability leaves the original pair available', async t => {
  const pair = new PairControl();
  const controller = new GroupController({ pair });
  t.after(() => controller.destroy());
  await controller.engine();
  await controller.fromPair({ type: 'capability', version: 8 });
  assert.equal(controller.available, false);
  assert.equal(pair.groupFrozen, false);
  assert.equal(pair.closeCount, 0);
  assert.deepEqual(pair.frames, [{ type: 'capability', version: groupProtocolVersion }]);
});

test('the third device receives refresh guidance on an older authenticated offer', async t => {
  const candidate = new GroupController();
  const peer = new PairControl();
  const attempt = candidate.startAttempt(2, { expiresAt: Date.now() + 5000 });
  attempt.bootstrap = peer;
  t.after(() => candidate.destroy());
  const states = [];
  candidate.addEventListener('status', ({ detail }) => states.push(detail));
  await candidate.fromCandidate(attempt, { type: 'offer', version: 8, id: random(16) }, peer);
  assert.equal(candidate.attempt, null);
  assert.equal(peer.closeCount, 1);
  assert.equal(states.at(-1).state, 'error');
  assert.match(states.at(-1).message, /same app version/);
});

test('both originals resume after final authorization is lost and the invitation times out offline', async t => {
  const host = new LinkedPairControl();
  const guest = new LinkedPairControl();
  host.remote = guest;
  guest.remote = host;
  const coordinator = new GroupController({ pair: host, name: 'Coordinator' });
  coordinator.registerRelaySeat = async () => true;
  const original = new GroupController({ pair: guest, name: 'Original peer' });
  const candidate = await generateMember(2);
  const candidateLink = new PairControl();
  t.after(() => { coordinator.destroy(); original.destroy(); candidate.destroy(); });
  const context = { id: random(16), nonce: random(16), expiresAt: Date.now() + 20_000, groupExpiresAt: Date.now() + 60_000 };
  const attempt = coordinator.startAttempt(0, context);
  attempt.bootstrap = candidateLink;
  await coordinator.makeLocal(attempt);
  const otherAttempt = original.startAttempt(1, { ...context, member: attempt.members[0] });
  await original.makeLocal(otherAttempt);
  await coordinator.acceptMember(attempt, otherAttempt.members[1], 1);
  const { role, signingKey, keyPackage, keyPackageRef } = candidate;
  await coordinator.acceptMember(attempt, { role, signingKey, keyPackage, keyPackageRef, relayVerifier: random(32) }, 2);
  await settle(coordinator, original);
  await coordinator.approve();
  await original.approve();
  await settle(coordinator, original);

  host.drop = frame => {
    if (frame.type !== 'authorized') return false;
    host.setConnected(false);
    guest.setConnected(false);
    return true;
  };
  await coordinator.receiveApproval(attempt, await candidate.sign(attempt.record), 2);
  assert.equal(host.groupFrozen, true);
  assert.equal(guest.groupFrozen, false);
  assert.equal(original.returnRecord.id, attempt.id);
  for (const [controller, pending] of [[coordinator, attempt], [original, otherAttempt]]) {
    pending.expiresAt = controller.attemptTime(pending);
    controller.armAdmission(pending);
  }
  await delay(5);
  assert.equal(coordinator.state, 'recovering');
  assert.equal(original.state, 'recovering');
  assert.equal(host.groupFrozen, true);

  host.drop = null;
  host.setConnected(true);
  guest.setConnected(true);
  await settle(coordinator, original);
  assert.equal(coordinator.state, 'pair');
  assert.equal(original.state, 'pair');
  assert.equal(host.groupFrozen, false);
  assert.equal(guest.groupFrozen, false);
  assert.equal(coordinator.returnRecord, null);
  assert.equal(original.returnRecord, null);
  assert.equal(host.frames.filter(frame => frame.type === 'authorized').length, 1);
  assert.equal(host.frames.some(frame => frame.type === 'return'), false);
  assert.equal(guest.frames.some(frame => frame.type === 'return'), false);
});

test('sending Ready on both originals requires both explicit returns after failure', async t => {
  const host = new LinkedPairControl();
  const guest = new LinkedPairControl();
  host.remote = guest;
  guest.remote = host;
  const controllers = [new GroupController({ pair: host }), new GroupController({ pair: guest })];
  t.after(() => controllers.forEach(controller => controller.destroy()));
  const context = { id: random(16), expiresAt: Date.now() + 20_000 };
  for (const [seat, controller] of controllers.entries()) {
    const attempt = controller.startAttempt(seat, context);
    controller.freeze(attempt);
    attempt.transport = { sentAdmissionReady: true, destroy() {} };
  }
  const [coordinator, original] = controllers;
  coordinator.decline();
  await settle(...controllers);
  assert.ok(controllers.every(controller => controller.canReturn));
  coordinator.returnToPair();
  await settle(...controllers);
  assert.equal(host.groupFrozen, true);
  assert.equal(guest.groupFrozen, true);
  original.returnToPair();
  await settle(...controllers);
  assert.equal(host.groupFrozen, false);
  assert.equal(guest.groupFrozen, false);
});

test('one original sending Ready rules out automatic return on either device', async t => {
  const host = new LinkedPairControl();
  const guest = new LinkedPairControl();
  host.remote = guest;
  guest.remote = host;
  const controllers = [new GroupController({ pair: host }), new GroupController({ pair: guest })];
  t.after(() => controllers.forEach(controller => controller.destroy()));
  const [coordinator, original] = controllers;
  const context = { id: random(16), expiresAt: Date.now() + 20_000 };
  const attempt = coordinator.startAttempt(0, context);
  coordinator.freeze(attempt);
  attempt.transport = { sentAdmissionReady: true, destroy() {} };
  original.freeze(original.startAttempt(1, context));
  coordinator.decline();
  await settle(...controllers);

  await original.fromPair({ type: 'cancel', id: context.id, safe: true });
  assert.ok(controllers.every(controller => controller.canReturn));
  original.returnToPair();
  await settle(...controllers);
  assert.equal(host.groupFrozen, true);
  assert.equal(guest.groupFrozen, true);
  coordinator.returnToPair();
  await settle(...controllers);
  assert.equal(host.groupFrozen, false);
  assert.equal(guest.groupFrozen, false);
});

test('observing authenticated peer Ready defeats a safe cancellation claim', async t => {
  const pair = new PairControl();
  const controller = new GroupController({ pair });
  t.after(() => controller.destroy());
  const context = { id: random(16), expiresAt: Date.now() + 20_000 };
  const attempt = controller.startAttempt(0, context);
  controller.freeze(attempt);
  attempt.transport = { authenticatedPeerReady: true, destroy() {} };

  await controller.fromPair({ type: 'cancel', id: context.id, safe: true });
  assert.ok(controller.canReturn);
  assert.equal(pair.groupFrozen, true);
  assert.ok(pair.frames.some(frame => frame.type === 'cancel' && frame.safe === false));
});

test('cancellation after an activation vote closes the relay before completing local departure', async t => {
  const pair = new PairControl();
  const controller = new GroupController({ pair, name: 'Local role during cancellation' });
  t.after(() => controller.destroy());
  const labels = [];
  controller.addEventListener('label', ({ detail }) => labels.push(detail));
  const context = { id: random(16), expiresAt: Date.now() + 20_000 };
  const attempt = controller.startAttempt(0, context);
  controller.freeze(attempt);
  t.mock.method(GroupTransport.prototype, 'start', function () { this.activationVoted = true; });
  const closure = Promise.withResolvers();
  const fetch = t.mock.method(globalThis, 'fetch', () => closure.promise);
  const token = random(32);
  controller.startTransport(attempt, { destroy() {} }, { token, instance: random(32) });

  const cancel = { type: 'cancel', id: context.id, safe: true };
  await controller.fromPair(cancel);
  await attempt.transport.onFrame({ type: 'active' });
  await attempt.transport.outbound;
  await controller.fromPair(cancel);
  await controller.close();
  assert.equal(controller.state, 'departing');
  assert.equal(controller.attempt, attempt);
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(labels, []);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, `/api/groups/${context.id}/close`);
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.Authorization, `Bearer ${token}`);

  const ended = new Promise(resolve => controller.addEventListener('status', ({ detail }) => {
    if (detail.state === 'closed') resolve();
  }));
  closure.resolve(Response.json({ closed: true }));
  await ended;
  assert.equal(controller.attempt, null);
  assert.equal(controller.canReturn, true);
  assert.equal(pair.groupFrozen, true);
});

test('an opened admission awaiting recovery survives its original invitation deadline', async t => {
  const pair = new PairControl();
  const bootstrap = new PairControl();
  const controller = new GroupController({ pair });
  t.after(() => controller.destroy());
  const context = { id: random(16), expiresAt: Date.now() + 20 };
  const attempt = controller.startAttempt(0, context);
  controller.freeze(attempt);
  attempt.bootstrap = bootstrap;
  t.mock.method(GroupTransport.prototype, 'start', function () {
    this.opened = true;
    this.status('interrupted', 'Waiting for both authenticated peers.');
  });
  controller.startTransport(attempt, { destroy() {} }, { token: random(32), instance: random(32) });
  await delay(25);
  assert.equal(controller.attempt, attempt);
  assert.equal(controller.state, 'interrupted');
  assert.equal(bootstrap.closeCount, 1);
  assert.equal(pair.groupFrozen, true);
  attempt.transport.status('active', 'Group typing is on.');
  assert.equal(controller.state, 'active');
  assert.equal(bootstrap.closeCount, 1);
});

test('a resumed original replays a lost cancellation for the still-frozen peer', async t => {
  const host = new LinkedPairControl();
  const guest = new LinkedPairControl();
  host.remote = guest;
  guest.remote = host;
  const controllers = [new GroupController({ pair: host }), new GroupController({ pair: guest })];
  t.after(() => controllers.forEach(controller => controller.destroy()));
  const [coordinator, original] = controllers;
  const context = { id: random(16), expiresAt: Date.now() + 20_000 };
  const attempt = coordinator.startAttempt(0, context);
  coordinator.freeze(attempt);
  original.freeze(original.startAttempt(1, context));
  guest.drop = frame => frame.type === 'cancel';
  coordinator.decline();
  await settle(...controllers);
  assert.equal(host.groupFrozen, true);
  assert.equal(guest.groupFrozen, false);
  assert.equal(original.state, 'pair');

  host.setConnected(false);
  guest.setConnected(false);
  guest.drop = null;
  host.setConnected(true);
  guest.setConnected(true);
  await settle(...controllers);
  assert.equal(host.groupFrozen, false);
  assert.equal(coordinator.state, 'pair');
  assert.equal(host.frames.some(frame => frame.type === 'return'), false);
  assert.equal(guest.frames.some(frame => frame.type === 'return'), false);
});

test('only the current failure is replayed until the peer acknowledges cancellation', async t => {
  const host = new LinkedPairControl();
  const guest = new LinkedPairControl();
  host.remote = guest;
  guest.remote = host;
  const controllers = [new GroupController({ pair: host }), new GroupController({ pair: guest })];
  t.after(() => controllers.forEach(controller => controller.destroy()));
  const [coordinator, original] = controllers;
  coordinator.localCapable = true;
  coordinator.remoteCapable = true;
  guest.drop = frame => frame.type === 'cancel-ack';

  function failInvitation() {
    const context = { id: random(16), expiresAt: Date.now() + 20_000 };
    coordinator.startAttempt(0, context);
    original.startAttempt(1, context);
    coordinator.decline();
    return context.id;
  }

  const pendingId = failInvitation();
  await settle(...controllers);
  assert.equal(coordinator.state, 'pair');
  assert.equal(coordinator.available, false);
  assert.equal(coordinator.pairFailure.id, pendingId);
  await assert.rejects(coordinator.invite(), /cannot invite/);

  guest.drop = null;
  host.setConnected(false);
  host.setConnected(true);
  await settle(...controllers);
  assert.equal(coordinator.available, true);
  assert.equal(coordinator.pairFailure, null);
  assert.equal(original.pairFailure, null);
  assert.deepEqual(host.frames.filter(frame => frame.type === 'cancel').map(frame => frame.id), [pendingId, pendingId]);

  for (let attempt = 0; attempt < 20; attempt++) {
    assert.equal(coordinator.available, true);
    failInvitation();
    await settle(...controllers);
    assert.equal(coordinator.pairFailure, null);
    assert.equal(original.pairFailure, null);
  }

  host.frames.length = 0;
  guest.frames.length = 0;
  host.setConnected(true);
  guest.setConnected(true);
  await settle(...controllers);
  assert.equal(host.frames.some(frame => frame.type === 'cancel'), false);
  assert.equal(guest.frames.some(frame => frame.type === 'cancel'), false);
});

test('admission waits for all explicit signatures and retries the exact authorization on an authenticated reconnect', async t => {
  const pair = new PairControl();
  const candidateLink = new PairControl();
  const coordinator = new GroupController({ pair, name: 'Coordinator' });
  coordinator.registerRelaySeat = async () => true;
  const context = { id: random(16), nonce: random(16), expiresAt: Date.now() + 20_000, groupExpiresAt: Date.now() + 60_000 };
  const attempt = coordinator.startAttempt(0, context);
  attempt.bootstrap = candidateLink;
  t.after(() => coordinator.destroy());
  await coordinator.makeLocal(attempt);
  const originals = await generateMember(1);
  const candidate = await generateMember(2);
  const member = ({ role, signingKey, keyPackage, keyPackageRef }) =>
    ({ role, signingKey, keyPackage, keyPackageRef, relayVerifier: random(32) });
  t.after(() => { originals.destroy(); candidate.destroy(); });
  const approval = new Promise(resolve => coordinator.addEventListener('approval', ({ detail }) => resolve(detail), { once: true }));
  await coordinator.acceptMember(attempt, member(originals), 1);
  await coordinator.acceptMember(attempt, member(candidate), 2);
  const { verification } = await approval;
  assert.match(verification, /^[a-f0-9]{8}(?: [a-f0-9]{8}){3}$/u);
  assert.equal(verification.replaceAll(' ', ''), Buffer.from(await digest(attempt.record)).subarray(0, 16).toString('hex'));
  assert.notDeepEqual(attempt.record, admissionBytes({ ...attempt, groupExpiresAt: attempt.groupExpiresAt + 1 }));
  await coordinator.approve();
  await coordinator.receiveApproval(attempt, await originals.sign(attempt.record), 1);
  assert.equal(pair.groupFrozen, false);
  assert.ok(!pair.frames.some(frame => frame.type === 'authorized'));

  pair.groupControlReady = false;
  await coordinator.receiveApproval(attempt, await candidate.sign(attempt.record), 2);
  assert.equal(pair.groupFrozen, true);
  assert.ok(!pair.frames.some(frame => frame.type === 'authorized'));
  pair.groupControlReady = true;
  coordinator.replay(pair, attempt);
  const replayed = pair.frames.find(frame => frame.type === 'authorized');
  assert.deepEqual(replayed, candidateLink.frames.find(frame => frame.type === 'authorized'));
  assert.deepEqual(replayed.approvals, [...attempt.approvals.values()]);
  await assert.rejects(coordinator.receiveApproval(attempt, replayed.approvals[1], 2), /Invalid group approval/);
});

test('both suites sign the same numbered roster before any group label can be shared', async t => {
  for (const postQuantum of [false, true]) {
    await t.test(postQuantum ? 'post-quantum' : 'classical', async t => {
      const pair = [new LinkedPairControl(), new LinkedPairControl()];
      const bootstrap = [new LinkedPairControl(), new LinkedPairControl()];
      const bootstrapRoomId = random(16);
      for (const [left, right] of [pair, bootstrap]) {
        left.remote = right;
        right.remote = left;
        left.postQuantum = right.postQuantum = postQuantum;
      }
      for (const connection of bootstrap) connection.roomId = bootstrapRoomId;
      for (const connection of pair) connection.expiresAt = Date.now() + 60_000;

      const names = ['First private display label', 'Second private role', 'Third private display label'];
      const controllers = names.map((name, seat) => new GroupController({
        pair: pair[seat], name, groupPqEnabled: true,
      }));
      const [coordinator, original, third] = controllers;
      third.version = coordinator.version;
      const views = [];
      const labels = [];
      const launched = t.mock.method(GroupTransport.prototype, 'start', function () {});
      for (const [seat, controller] of controllers.entries()) {
        t.after(() => controller.destroy());
        controller.registerRelaySeat = async () => true;
        controller.addEventListener('approval', ({ detail }) => { views[seat] = detail; });
        controller.addEventListener('label', ({ detail }) => labels.push(detail));
      }
      await Promise.all(controllers.map(controller => controller.engine()));
      await settle(...controllers);
      assert.ok(coordinator.available && original.available);

      const context = { id: random(16), nonce: random(16), expiresAt: Date.now() + 15_000,
        groupExpiresAt: Date.now() + 45_000, bootstrapRoomId };
      const coordinatorAttempt = coordinator.startAttempt(0, context);
      const thirdAttempt = third.startAttempt(2, { expiresAt: context.expiresAt });
      coordinator.bindBootstrap(coordinatorAttempt, bootstrap[0]);
      third.bindBootstrap(thirdAttempt, bootstrap[1]);
      await coordinator.makeLocal(coordinatorAttempt);
      const offer = coordinator.offer(coordinatorAttempt);
      coordinator.send(pair[0], coordinatorAttempt, 'offer', offer);
      coordinator.send(bootstrap[0], coordinatorAttempt, 'offer', offer);
      await settle(...controllers);
      assert.equal(views.length, 3);
      assert.ok(views.every(view => view.verification === views[0].verification));
      for (const { roster } of views) assert.deepEqual(roster, [{ seat: 0 }, { seat: 1 }, { seat: 2 }]);
      const record = coordinatorAttempt.record;
      assert.ok(controllers.every(controller => Buffer.from(controller.attempt.record).equals(record)));
      const namedMembers = coordinatorAttempt.members.map((member, seat) => ({ ...member, name: names[seat] }));
      assert.deepEqual(admissionBytes({ ...coordinatorAttempt, members: namedMembers }), record);
      assert.notDeepEqual(admissionBytes({ ...coordinatorAttempt, members: [...coordinatorAttempt.members].reverse() }), record);
      await assert.rejects(coordinator.acceptMember(coordinatorAttempt, namedMembers[1], 1), /Unexpected group credential/);

      await coordinator.approve();
      await original.approve();
      await settle(...controllers);
      assert.equal(launched.mock.callCount(), 0);
      await third.approve();
      await settle(...controllers);
      assert.equal(launched.mock.callCount(), 3);
      assert.ok(controllers.every((controller, seat) => controller.attempt.transport.name === names[seat]));
      const traffic = JSON.stringify([...pair, ...bootstrap].flatMap(connection => connection.frames));
      for (const name of names) {
        assert.ok(!traffic.includes(name));
        assert.ok(!Buffer.from(record).includes(name));
      }
      assert.deepEqual(labels, []);
    });
  }
});

test('return to the original pair waits for both originals, including across a reconnect', async t => {
  const pair = new PairControl();
  const peer = new GroupController({ pair });
  const id = random(16);
  t.after(() => peer.destroy());
  pair.groupFrozen = true;
  peer.returnRecord = { id, remote: false, local: false };
  await peer.fromPair({ type: 'return', id: random(16) });
  assert.equal(pair.groupFrozen, true);
  peer.returnToPair();
  assert.equal(pair.groupFrozen, true);
  assert.deepEqual(pair.frames.at(-1), { type: 'return', id });
  pair.groupControlReady = false;
  await peer.fromPair({ type: 'return', id });
  assert.equal(pair.groupFrozen, true);
  pair.groupControlReady = true;
  pair.dispatchEvent(new CustomEvent('status', { detail: { state: 'connected' } }));
  await peer.queue;
  assert.equal(pair.groupFrozen, false);
});

test('return consent is recorded offline and retried when private control is writable', async t => {
  const pair = new PairControl();
  const peer = new GroupController({ pair });
  const id = random(16);
  t.after(() => peer.destroy());
  pair.groupFrozen = true;
  pair.groupControlReady = false;
  peer.returnRecord = { id, remote: false, local: false };
  peer.returnToPair();
  assert.equal(pair.groupFrozen, true);
  assert.ok(!pair.frames.some(frame => frame.type === 'return'));
  await peer.fromPair({ type: 'return', id });
  assert.equal(pair.groupFrozen, true);
  pair.groupControlReady = true;
  pair.dispatchEvent(new Event('group-control-writable'));
  await peer.queue;
  assert.equal(pair.groupFrozen, false);
  assert.deepEqual(pair.frames.find(frame => frame.type === 'return'), { type: 'return', id });
});

test('admission replays controls once on each verified channel and resumes after backpressure', async t => {
  const pair = new LinkedPairControl();
  pair.remote = new PairControl();
  const coordinator = new GroupController({ pair });
  t.after(() => coordinator.destroy());
  const attempt = coordinator.startAttempt(0, { id: random(16), expiresAt: Date.now() + 20_000 });
  coordinator.send(pair, attempt, 'offer');
  pair.blocked = true;
  coordinator.send(pair, attempt, 'roster');
  pair.setConnected(true);
  assert.deepEqual(pair.frames.map(frame => frame.type), ['offer']);
  pair.blocked = false;
  pair.dispatchEvent(new Event('group-control-writable'));
  pair.setConnected(true);
  assert.deepEqual(pair.frames.map(frame => frame.type), ['offer', 'roster']);

  pair.setConnected(false);
  pair.setConnected(true);
  pair.setConnected(true);
  assert.deepEqual(pair.frames.map(frame => frame.type), ['offer', 'roster', 'offer', 'roster']);
});

test('candidate cancellation during activation survives backpressure and a replaced bootstrap channel', async t => {
  const host = new LinkedPairControl();
  const guest = new LinkedPairControl();
  host.remote = guest;
  guest.remote = host;
  const coordinator = new GroupController({ pair: new PairControl() });
  const candidate = new GroupController();
  t.after(() => { coordinator.destroy(); candidate.destroy(); });
  const context = { id: random(16), expiresAt: Date.now() + 20_000 };
  const coordinatorAttempt = coordinator.startAttempt(0, context);
  const candidateAttempt = candidate.startAttempt(2, context);
  coordinator.bindBootstrap(coordinatorAttempt, host);
  candidate.bindBootstrap(candidateAttempt, guest);
  coordinator.freeze(coordinatorAttempt);
  let destroyed = 0;
  coordinatorAttempt.transport = { sentAdmissionReady: true, destroy() { destroyed++; } };
  candidateAttempt.transport = { sentAdmissionReady: true, destroy() { destroyed++; } };

  host.blocked = true;
  guest.blocked = true;
  candidate.decline();
  assert.equal(guest.closeCount, 0);
  assert.equal(destroyed, 1);
  guest.blocked = false;
  guest.dispatchEvent(new Event('group-control-writable'));
  await settle(coordinator, candidate);
  assert.equal(destroyed, 2);
  assert.equal(coordinator.attempt, null);
  assert.ok(coordinator.candidateCancellation);
  assert.equal(host.closeCount, 0);

  guest.setConnected(true);
  await settle(coordinator, candidate);
  assert.equal(guest.frames.length, 1);
  guest.setConnected(false);
  guest.setConnected(true);
  await settle(coordinator, candidate);
  assert.equal(guest.frames.length, 2);
  host.blocked = false;
  host.dispatchEvent(new Event('group-control-writable'));
  await settle(coordinator, candidate);
  assert.deepEqual(host.frames, [{ type: 'cancel-ack', id: context.id }]);
  for (const [controller, link, attempt] of [[coordinator, host, coordinatorAttempt], [candidate, guest, candidateAttempt]]) {
    assert.equal(controller.candidateCancellation, null);
    assert.equal(link.closeCount, 1);
    assert.equal(attempt.bootstrapEvents.signal.aborted, true);
  }
  guest.setConnected(false);
  guest.setConnected(true);
  await settle(coordinator, candidate);
  assert.equal(guest.frames.length, 2);
});

test('an acknowledgment abandoned on a replaced bootstrap never closes the replacement', async t => {
  const candidate = new GroupController();
  t.after(() => candidate.destroy());
  const link = new PairControl();
  const pending = [];
  link.sendGroupControl = frame => {
    link.frames.push(frame);
    const write = Promise.withResolvers();
    pending.push(write);
    return write.promise;
  };
  const attempt = candidate.startAttempt(2, { id: random(16), expiresAt: Date.now() + 10_000 });
  candidate.bindBootstrap(attempt, link);
  await candidate.fromCandidate(attempt, { type: 'cancel', id: attempt.id });
  assert.equal(link.closeCount, 0);
  assert.equal(pending.length, 1);

  link.channel = {};
  link.dispatchEvent(new CustomEvent('status', { detail: { state: 'connected' } }));
  await settle(candidate);
  assert.equal(pending.length, 2);
  pending[0].resolve(true);
  await Promise.resolve();
  assert.equal(link.closeCount, 0);

  pending[1].resolve(false);
  await Promise.resolve();
  assert.equal(link.closeCount, 0);
  link.dispatchEvent(new Event('group-control-writable'));
  assert.equal(pending.length, 3);
  pending[2].resolve(true);
  await Promise.resolve();
  assert.equal(link.closeCount, 1);
  assert.equal(candidate.candidateCancellation, null);
  assert.deepEqual(link.frames, Array(3).fill({ type: 'cancel-ack', id: attempt.id }));
});

test('simultaneous candidate cancellation waits for the outgoing acknowledgment', async t => {
  const candidate = new GroupController();
  t.after(() => candidate.destroy());
  const link = new PairControl();
  const ack = Promise.withResolvers();
  link.sendGroupControl = frame => {
    link.frames.push(frame);
    return frame.type === 'cancel-ack' ? ack.promise : true;
  };
  const attempt = candidate.startAttempt(2, { id: random(16), expiresAt: Date.now() + 10_000 });
  candidate.bindBootstrap(attempt, link);
  candidate.decline();
  await candidate.fromCandidate(attempt, { type: 'cancel', id: attempt.id }, link);
  await candidate.fromCandidate(attempt, { type: 'cancel-ack', id: attempt.id }, link);

  assert.equal(link.closeCount, 0);
  ack.resolve(true);
  await Promise.resolve();
  assert.equal(link.closeCount, 1);
  assert.deepEqual(link.frames.map(({ type }) => type), ['cancel', 'cancel-ack']);
});

test('a protected cancellation before the offer uses the coordinator deadline', async t => {
  const candidate = new GroupController({ groupPqEnabled: true });
  t.after(() => candidate.destroy());
  const link = new PairControl();
  const send = Promise.withResolvers();
  let canSend;
  link.sendGroupControl = (frame, allowed) => {
    link.frames.push(frame);
    canSend = allowed;
    return send.promise;
  };
  link.roomServerTime = Date.now() - 10 * 60_000;
  candidate.version = postQuantumGroupProtocolVersion;
  const attempt = candidate.startAttempt(2, { expiresAt: Date.now() + 20_000 });
  candidate.bindBootstrap(attempt, link);
  const id = random(16);
  const expiresAt = link.roomServerTime + 10_000;
  await candidate.fromCandidate(attempt, { type: 'cancel', id, expiresAt });
  assert.deepEqual(link.frames, [{ type: 'cancel-ack', id }]);
  assert.equal(candidate.candidateCancellation.expiresAt, expiresAt);
  assert.equal(canSend(), true);
  link.authoritativeRoomTime = expiresAt;
  assert.equal(canSend(), false);
  send.resolve(false);
  await Promise.resolve();
  assert.equal(link.closeCount, 1);
});

test('an unsynchronized bootstrap wall clock cannot expire an anchored invitation', async t => {
  const coordinator = new GroupController();
  t.after(() => coordinator.destroy());
  const bootstrap = new PairControl();
  const serverTime = Date.now() - 10 * 60_000;
  const expiresAt = serverTime + 20_000;
  const attempt = coordinator.startAttempt(0, { id: random(16), serverTime, expiresAt });
  bootstrap.roomServerTime = Date.now();
  coordinator.bindBootstrap(attempt, bootstrap);
  assert.equal(coordinator.current(attempt), true);
  bootstrap.authoritativeRoomTime = expiresAt;
  assert.equal(coordinator.current(attempt), false);
});

test('the original pair can expire a retained bootstrap acknowledgment after teardown', async t => {
  const pair = new PairControl();
  const coordinator = new GroupController({ pair });
  t.after(() => coordinator.destroy());
  const bootstrap = new PairControl();
  const send = Promise.withResolvers();
  let canSend;
  bootstrap.sendGroupControl = (_frame, allowed) => {
    canSend = allowed;
    return send.promise;
  };
  const serverTime = Date.now();
  const expiresAt = serverTime + 20_000;
  const attempt = coordinator.startAttempt(0, { id: random(16), serverTime, expiresAt });
  coordinator.bindBootstrap(attempt, bootstrap);
  await coordinator.fromCandidate(attempt, { type: 'cancel', id: attempt.id });
  assert.equal(coordinator.attempt, null);
  assert.equal(canSend(), true);
  pair.authoritativeRoomTime = expiresAt;
  assert.equal(canSend(), false);
  send.resolve(false);
  await Promise.resolve();
  assert.equal(bootstrap.closeCount, 1);
});

test('retained candidate cancellation closes on bootstrap end, deadline or controller teardown', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  for (const reason of ['ended', 'deadline', 'destroy']) {
    const candidate = new GroupController();
    const link = new LinkedPairControl();
    link.blocked = true;
    const attempt = candidate.startAttempt(2, { id: random(16), expiresAt: Date.now() + 500 });
    candidate.bindBootstrap(attempt, link);
    candidate.decline();
    assert.ok(candidate.candidateCancellation);
    if (reason === 'ended') link.dispatchEvent(new CustomEvent('status', { detail: { state: 'ended' } }));
    if (reason === 'deadline') t.mock.timers.tick(500);
    if (reason === 'destroy') candidate.destroy();
    await settle(candidate);
    assert.equal(candidate.candidateCancellation, null, reason);
    assert.equal(attempt.bootstrapEvents.signal.aborted, true, reason);
    assert.equal(link.closeCount, 1, reason);
  }
});
