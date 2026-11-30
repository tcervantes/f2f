import assert from "node:assert/strict";
import { test } from "node:test";
import { GroupTransport } from "../src/group-transport.js";
import { decode, decodeBase64, decodeText, encode, groupProtocolVersion, groupRenewalTime, postQuantumGroupProtocolVersion, random, utf8ByteLength } from "../src/group-wire.js";
import { invitationLifetime, maximumSessionLifetime } from "../src/session-limits.js";
import { createGroup, generateMember, joinGroup } from "../src/mls-engine.js";

test("local group departure is immediate and relay closure is reported only after acknowledgment", async t => {
  const requests = [];
  let respond;
  t.mock.method(globalThis, "fetch", (url, options) => {
    requests.push({ url, options });
    return new Promise(resolve => { respond = resolve; });
  });
  const events = [];
  const id = random(16);
  const token = random(32);
  const transport = new GroupTransport({
    id, seat: 1, token,
    group: { destroy() { events.push("destroyed"); } },
    status(state) { events.push(state); },
  });
  const instance = transport.instance;
  transport.activationVoted = true;
  const departure = transport.close();
  assert.deepEqual(events, ["destroyed", "departing"]);
  assert.equal(transport.closed, true);
  assert.equal(transport.token, null);
  assert.equal(requests[0].url, `/api/groups/${id}/close`);
  assert.equal(requests[0].options.method, "POST");
  assert.deepEqual(requests[0].options.headers, { Authorization: `Bearer ${token}`, "X-Room-Instance": instance });
  respond(Response.json({ closed: true }));
  await departure;
  assert.deepEqual(events, ["destroyed", "departing", "closed"]);
});

test("network failure leaves the group locally without claiming group-wide closure", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new TypeError("offline"); });
  const states = [];
  const transport = new GroupTransport({
    id: random(16), seat: 0, token: random(32),
    group: { destroy() {} },
    status(state, message) { states.push({ state, message }); },
  });
  await transport.close();
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(states.map(({ state }) => state), ["departing", "left"]);
  assert.match(states.at(-1).message, /could not be confirmed/);
});

test("a pre-open failure closes the relay only after an activation vote was sent", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", (url, { headers }) => {
    requests.push({ url, headers });
    return Promise.resolve(Response.json({ closed: true }));
  });
  for (const writable of [false, true]) {
    const id = random(16);
    const token = random(32);
    const states = [];
    const sent = [];
    const now = Date.now();
    const transport = new GroupTransport({
      id, token, seat: 0, expiresAt: now + 60_000, admissionExpiry: now + 30_000,
      group: { destroy() {} }, status: state => states.push(state),
    });
    const { instance } = transport;
    Object.assign(transport, {
      ready: new Set([0, 1, 2]), connected: true, present: true,
      activationBody: { type: "activate" },
      socket: { readyState: WebSocket.OPEN, bufferedAmount: writable ? 0 : Infinity, send: wire => sent.push(wire), close() {} },
    });
    transport.maybeOpen();
    assert.equal(sent.length, Number(writable));
    assert.equal(transport.activationVoted, writable);
    assert.equal(transport.opened, undefined);
    transport.stop("error", "Admission failed.");
    assert.deepEqual(states, ["error"]);
    assert.deepEqual(requests, writable ? [{
      url: `/api/groups/${id}/close`,
      headers: { Authorization: `Bearer ${token}`, "X-Room-Instance": instance },
    }] : []);
  }
});

test("a lost acknowledgment retries the same closure without restarting the local session", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, { method, headers }) => {
    requests.push({ url, method, headers });
    if (requests.length === 1) throw new TypeError("acknowledgment lost");
    return Response.json({ closed: true });
  });
  const events = [];
  const transport = new GroupTransport({
    id: random(16), seat: 0, token: random(32),
    group: { destroy() { events.push("destroyed"); } },
    status(state) { events.push(state); },
  });
  await transport.close();
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.deepEqual(events, ["destroyed", "departing", "closed"]);
});

test("departure does not retry a definitive denial or contact the relay while offline", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }));
  const states = [];
  function depart() {
    return new GroupTransport({
      id: random(16), seat: 0, token: random(32),
      group: { destroy() {} },
      status(state) { states.push(state); },
    }).close();
  }
  await depart();
  assert.equal(fetch.mock.callCount(), 1);
  t.mock.getter(globalThis, "navigator", () => ({ onLine: false }));
  await depart();
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(states, ["departing", "left", "departing", "left"]);
});

test("a relay expiry response ends departure with an expiry message", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 410 }));
  const events = [];
  const transport = new GroupTransport({
    id: random(16), seat: 0, token: random(32),
    group: { destroy() { events.push(["destroyed"]); } },
    status(state, message) { events.push([state, message]); },
  });
  await transport.close();
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(events.map(([state]) => state), ["destroyed", "departing", "closed"]);
  assert.match(events.at(-1)[1], /relay reports that the group expired/);
});

test("group transport preserves escaped text and ignores MLS replays after more than 64 messages", async t => {
  const id = random(16);
  const members = await Promise.all([0, 1, 2].map(generateMember));
  t.after(() => members.forEach(member => member.destroy()));
  const roster = members.map(({ role, signingKey, keyPackage, keyPackageRef }) =>
    ({ role, signingKey, keyPackage, keyPackageRef }));
  const { group: senderGroup, welcome } = await createGroup(id, members[0], roster);
  t.after(() => senderGroup.destroy());
  const receiverGroup = await joinGroup(id, members[1], roster, welcome);
  t.after(() => receiverGroup.destroy());

  const sent = [];
  const received = [];
  const encrypt = t.mock.fn(plaintext => senderGroup.encrypt(plaintext));
  const sender = new GroupTransport({ id, seat: 0, group: { encrypt }, token: random(32) });
  const receiver = new GroupTransport({
    id, seat: 1, group: receiverGroup, token: random(32),
    expiresAt: Date.now() + 60_000,
    emit: (type, detail) => received.push({ type, ...detail }),
  });
  Object.assign(sender, {
    connected: true, present: true, expiresAt: Date.now() + 60_000,
    socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: value => sent.push(JSON.parse(value)) },
  });

  const draft = { type: "draft", revision: 1, text: "\u0000".repeat(10_000) };
  assert.equal(sender.validText(draft.text), true);
  assert.equal(await sender.sendProtected(draft), false);
  assert.deepEqual(sent, []);

  sender.opened = true;
  receiver.opened = true;
  assert.equal(await sender.sendProtected(draft), true);
  const [ownedPlaintext] = encrypt.mock.calls[0].arguments;
  assert.ok(ownedPlaintext.length > 0 && ownedPlaintext.every(byte => byte === 0));
  const frame = { ...sent[0], from: 0 };
  await receiver.receive(frame);
  await receiver.receive(frame);
  assert.deepEqual(received, [{ type: "draft", seat: 0, text: draft.text }]);

  for (let revision = 2; revision <= 66; revision++) {
    assert.equal(await sender.sendProtected({ ...draft, revision, text: String(revision) }), true);
    await receiver.receive({ ...sent.at(-1), from: 0 });
  }
  await receiver.receive(frame);
  assert.equal(received.length, 66);
  await assert.rejects(receiver.receive({ ...frame, from: 2 }));

  assert.equal(await sender.sendProtected({ ...draft, revision: 67, text: "Still connected" }), true);
  await receiver.receive({ ...sent.at(-1), from: 0 });
  assert.deepEqual(received.at(-1), { type: "draft", seat: 0, text: "Still connected" });
});

test("a frame decrypted after the group deadline is wiped without delivery", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let elapsed = 0;
  t.mock.method(performance, "now", () => elapsed);
  const events = [];
  const plaintext = encode({ type: "draft", revision: 1, text: "YQ" });
  const expiresAt = now + 1_000;
  const transport = new GroupTransport({
    id: random(16), seat: 1, expiresAt,
    group: {
      async decrypt() {
        elapsed = expiresAt - now;
        return { role: 0, plaintext };
      },
      destroy() {},
    },
    emit(type) { events.push(type); },
    status(state) { events.push(state); },
  });
  transport.opened = true;
  await transport.receive({ from: 0, data: "YQ" });
  assert.deepEqual(events, ["closed"]);
  assert.ok(plaintext.every(byte => byte === 0));
});

test("group transport clears owned Ready and recovery encodings after encryption", async t => {
  const inputs = [];
  const messages = [];
  const frames = [];
  const transport = new GroupTransport({
    seat: 0, admissionExpiry: Date.now() + 30_000, expiresAt: Date.now() + 60_000, status() {},
    group: {
      async encrypt(plaintext) {
        inputs.push(plaintext);
        await Promise.resolve();
        const message = decode(plaintext);
        messages.push(message);
        if (message.type === "reconnect-response") throw new Error("encryption failed");
        return "YQ";
      },
      destroy() {},
    },
  });
  t.after(() => transport.destroy());
  const ready = { type: "ready", epochConfirmation: random(32) };
  const challenge = { type: "reconnect-challenge", nonce: random(32) };
  const response = { type: "reconnect-response", nonce: challenge.nonce, to: 1 };
  Object.assign(transport, {
    readyBody: ready, connected: true, present: true,
    socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: value => frames.push(JSON.parse(value)), close() {} },
  });
  transport.sendReady();
  await transport.outbound;
  assert.equal(transport.sentAdmissionReady, true);
  transport.opened = true;
  assert.equal(await transport.sendRecoveryControl(challenge), true);
  await assert.rejects(transport.sendRecoveryControl(response), /encryption failed/);
  assert.deepEqual(messages, [ready, challenge, response]);
  assert.deepEqual(frames, [{ type: "private", data: "YQ" }, { type: "private", data: "YQ" }]);
  assert.ok(inputs.every(bytes => bytes.length > 0 && bytes.every(byte => byte === 0)));
});

test("group commit receipts clear their owned text, digest record and digest output", async t => {
  const commit = { id: crypto.randomUUID(), sequence: 1, revision: 1, text: "A finished 🌱 message" };
  let textData;
  let record;
  let hash;
  let fail = false;
  const encodeText = TextEncoder.prototype.encode;
  t.mock.method(TextEncoder.prototype, "encode", function (text) {
    const bytes = encodeText.call(this, text);
    if (text === commit.text) textData = bytes;
    return bytes;
  });
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  t.mock.method(crypto.subtle, "digest", async (algorithm, bytes) => {
    record = bytes;
    assert.equal(decode(record).at(-1), Buffer.from(commit.text).toString("base64url"));
    assert.ok(textData.every(byte => byte === 0));
    if (fail) throw new Error("commit digest failed");
    hash = new Uint8Array(await digest(algorithm, bytes));
    assert.ok(hash.some(Boolean));
    return hash.buffer;
  });
  const transport = new GroupTransport({ seat: 0, group: { destroy() {} }, status() {} });
  t.after(() => transport.destroy());
  const sent = t.mock.method(transport, "sendProtected", async () => true);
  transport.ackCommit(1, commit);
  await transport.outbound;
  assert.equal(sent.mock.callCount(), 1);
  assert.equal(sent.mock.calls[0].arguments[0].type, "ack");
  assert.ok(record.length > 0 && record.every(byte => byte === 0));
  assert.ok(hash.every(byte => byte === 0));

  fail = true;
  transport.ackCommit(1, { ...commit, id: crypto.randomUUID(), sequence: 2 });
  await transport.outbound;
  assert.equal(transport.closed, true);
  assert.equal(sent.mock.callCount(), 1);
  assert.ok(record.every(byte => byte === 0));
});

test("UTF-8 text measurement and decoding clear their temporary byte arrays", t => {
  const encodeText = TextEncoder.prototype.encode;
  const decodeBytes = TextDecoder.prototype.decode;
  let encoded;
  let decoded;
  t.mock.method(TextEncoder.prototype, "encode", function (text) {
    return encoded = encodeText.call(this, text);
  });
  t.mock.method(TextDecoder.prototype, "decode", function (bytes) {
    decoded = bytes;
    assert.ok(bytes.some(Boolean));
    return decodeBytes.call(this, bytes);
  });
  const text = "A draft 🌱";
  assert.equal(utf8ByteLength(text), Buffer.byteLength(text));
  assert.ok(encoded.length > 0 && encoded.every(byte => byte === 0));
  assert.equal(decodeText(Buffer.from(text).toString("base64url")), text);
  assert.ok(decoded.every(byte => byte === 0));
  assert.throws(() => decodeText("_w"), TypeError);
  assert.ok(decoded.every(byte => byte === 0));
});

test("large drafts leave room for commits and resume after the rolling relay budget clears", async t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const sent = [];
  const transport = new GroupTransport({
    id: random(16), seat: 0, token: random(32),
    group: {
      async encrypt() { return "A".repeat(18_000); },
    },
  });
  Object.assign(transport, {
    connected: true, opened: true, present: true, expiresAt: Date.now() + 60_000,
    socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: value => sent.push(value) },
  });

  for (let revision = 0; revision < 42; revision++) {
    now = revision * 240;
    await transport.sendProtected({ type: "draft", revision, text: "x".repeat(10_000) });
  }
  assert.equal(sent.length, 21);
  assert.equal(await transport.sendProtected({ type: "commit", text: "x".repeat(10_000) }), true);
  assert.equal(await transport.sendProtected({ type: "draft", revision: 42, text: "Latest" }), false);
  now = 10_240;
  assert.equal(await transport.sendProtected({ type: "draft", revision: 42, text: "Latest" }), true);
  assert.ok(sent.reduce((total, wire) => total + wire.length, 0) < 512 * 1024);
});

test("a backward clock preserves saturated relay budget for one full new window", t => {
  const transport = new GroupTransport({
    seat: 0, expiresAt: Date.now() + 60_000, group: { destroy() {} }, status() {},
  });
  t.after(() => transport.destroy());
  const bytes = 450 * 1024;
  transport.relayTraffic.push({ at: 120_000, bytes });
  transport.relayBytes = bytes;
  assert.equal(transport.canWritePrivate(1, false, 125_000), false);
  assert.equal(transport.canWritePrivate(1, false, 1000), false);
  assert.equal(transport.canWritePrivate(1, false, 10_999), false);
  assert.equal(transport.canWritePrivate(1, false, 11_000), true);
  assert.equal(transport.relayBytes, 0);
});

test("first commit sends remain ordered when only the shorter commit fits the remaining relay budget", async t => {
  let elapsed = 0;
  t.mock.method(performance, "now", () => elapsed);
  const encrypted = [];
  const sent = [];
  const transport = new GroupTransport({
    id: random(16), seat: 0, expiresAt: Date.now() + 60_000, emit() {},
    group: {
      async encrypt(plaintext) {
        const message = decode(plaintext);
        encrypted.push(message);
        return "A".repeat(message.text.length > 10_000 ? 18_000 : 400);
      },
    },
  });
  Object.assign(transport, {
    connected: true, opened: true, present: true,
    socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: wire => sent.push(wire) },
  });
  for (let index = 0; index < 25; index++) {
    assert.equal(transport.write({ type: "private", data: "A".repeat(18_000) }), true);
  }
  const first = transport.sendCommit("a".repeat(10_000));
  const second = transport.sendCommit("b");
  await transport.outbound;
  assert.deepEqual(encrypted, []);
  assert.equal(sent.length, 25);

  elapsed = 10_000;
  transport.tick();
  await transport.outbound;
  assert.deepEqual(encrypted.map(({ id, sequence }) => [id, sequence]), [[first, 1], [second, 2]]);
  assert.equal(sent.length, 27);
});

test("group transcript byte budgets include buffered messages, preserve drafts, and ignore retransmissions", () => {
  const committed = [];
  const delivered = [];
  const receipts = [];
  const sender = new GroupTransport({
    id: random(16), seat: 0, expiresAt: Date.now() + 60_000, emit: (...event) => committed.push(event),
  });
  const receiver = new GroupTransport({ id: random(16), seat: 1, emit: (type, event) => {
    if (type === "commit") delivered.push(event);
  } });
  sender.opened = true;
  sender.setDraftBlocked(true);
  Object.defineProperty(sender, "canSend", { value: true });
  sender.sendPending = () => {};
  receiver.ackCommit = (role, { sequence }) => receipts.push([role, sequence]);
  const commit = (text, sequence) => ({
    type: "commit", id: crypto.randomUUID(), sequence, revision: sequence, text,
  });
  const full = "🌱".repeat(2500);
  for (let sequence = 1; sequence <= 52; sequence++) {
    sender.sendCommit(full);
    sender.pending.clear();
    receiver.readApplication(0, commit(full, sequence));
  }
  const tail = "🌱".repeat(1072);
  sender.sendDraft("Unfinished text");
  const priorDraft = sender.draft;
  const initialEvents = committed.length;
  assert.throws(() => sender.sendCommit(tail + "x"), /group transcript limit/);
  assert.equal(sender.draft, priorDraft);
  assert.equal(sender.pending.size, 0);
  assert.equal(committed.length, initialEvents);
  sender.sendCommit(tail);
  assert.equal([...sender.pending.values()][0].frame.sequence, 53);
  assert.throws(() => sender.sendCommit("x"), /group transcript limit/);

  // The final allocation can be held out of order while a missing commit arrives.
  const last = commit("🌱".repeat(1071), 54);
  receiver.readApplication(0, last);
  receiver.readApplication(0, last);
  assert.equal(receipts.length, 52);
  assert.throws(() => receiver.readApplication(0, commit("12345", 53)), /group transcript limit/);
  assert.equal(receipts.length, 52);
  assert.equal(delivered.length, 52);
  receiver.readApplication(0, commit("🌱", 53));
  assert.equal(delivered.length, 54);
  receiver.readApplication(0, last);
  assert.deepEqual(receipts.slice(-3), [[0, 53], [0, 54], [0, 54]]);
  receiver.readApplication(2, commit(full, 1));
  assert.equal(delivered.at(-1).seat, 2);
});

test("a lost first MLS commit buffers later commits and defers acknowledgment until delivery", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let elapsed = 0;
  t.mock.method(performance, "now", () => elapsed);
  const id = random(16);
  const members = await Promise.all([0, 1, 2].map(generateMember));
  t.after(() => members.forEach(member => member.destroy()));
  const { group, welcome } = await createGroup(id, members[0], members);
  function attach(seat, localGroup) {
    const sent = [];
    const events = [];
    const transport = new GroupTransport({
      id, seat, group: localGroup, expiresAt: now + 60_000,
      emit: (type, detail) => events.push({ type, ...detail }), status() {},
    });
    Object.assign(transport, {
      connected: true, opened: true, present: true,
      socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: wire => sent.push(JSON.parse(wire)), close() {} },
    });
    t.after(() => transport.destroy());
    return { transport, sent, events };
  }
  const sender = attach(0, group);
  const receiver = attach(1, await joinGroup(id, members[1], members, welcome));
  const other = attach(2, await joinGroup(id, members[2], members, welcome));
  const first = sender.transport.sendCommit("First");
  const second = sender.transport.sendCommit("Second");
  await sender.transport.outbound;
  await receiver.transport.receive({ ...sender.sent[1], from: 0 });
  const independent = other.transport.sendCommit("Another author");
  await other.transport.outbound;
  await receiver.transport.receive({ ...other.sent[0], from: 2 });
  await receiver.transport.outbound;
  assert.deepEqual(receiver.events.map(({ id }) => id), [independent]);
  assert.equal(receiver.sent.length, 1);

  now += 3000;
  elapsed += 3000;
  sender.transport.tick();
  await sender.transport.outbound;
  await receiver.transport.receive({ ...sender.sent[2], from: 0 });
  await receiver.transport.receive({ ...sender.sent[3], from: 0 });
  await receiver.transport.outbound;
  assert.deepEqual(receiver.events.map(({ id }) => id), [independent, first, second]);
  for (const frame of receiver.sent) await sender.transport.receive({ ...frame, from: 1 });
  assert.deepEqual(sender.events.filter(({ state }) => state === "delivered").map(({ id }) => id), [first, second]);
});

test("out-of-order commits cannot grow the per-author delivery window", () => {
  const delivered = [];
  const transport = new GroupTransport({
    id: random(16), seat: 1,
    emit: (type, { id }) => { if (type === "commit") delivered.push(id); },
  });
  const frames = Array.from({ length: 33 }, (_, index) => ({
    type: "commit", id: crypto.randomUUID(), text: "", revision: index + 1, sequence: index + 1,
  }));
  for (const frame of frames.slice(1, 32).reverse()) transport.readApplication(0, frame);
  transport.readApplication(0, frames[1]);
  assert.equal(transport.received[0].waiting.size, 31);
  assert.throws(() => transport.readApplication(0, frames[32]), /delivery window/u);
  assert.deepEqual(delivered, []);

  transport.readApplication(0, frames[0]);
  transport.readApplication(0, frames[0]);
  assert.equal(transport.received[0].waiting.size, 0);
  assert.deepEqual(delivered, frames.slice(0, 32).map(({ id }) => id));
});

test("commit receipts bind revision and body and exact retries remain idempotent", async t => {
  const receiptFrames = [];
  const deliveries = [];
  const commits = [];
  const group = {
    async encrypt(plaintext) {
      return Buffer.from(plaintext).toString("base64url");
    },
    async decrypt(data, role) {
      return { role, plaintext: decodeBase64(data) };
    },
    destroy() {},
  };
  const createTransport = (seat, emit, send = () => {}) => {
    const transport = new GroupTransport({ seat, group, expiresAt: Date.now() + 60_000, emit, status() {} });
    Object.assign(transport, {
      opened: true, present: true, connected: true,
      socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send, close() {} },
    });
    t.after(() => transport.destroy());
    return transport;
  };
  const sender = createTransport(0, (type, event) => {
    if (type === "delivery" && event.state === "delivered") deliveries.push(event);
  });
  const receiver = createTransport(1, (type, event) => {
    if (type === "commit") commits.push(event);
  }, value => receiptFrames.push(decode(decodeBase64(JSON.parse(value).data))));
  const id = sender.sendCommit("Final text");
  const commit = sender.pending.get(id).frame;
  const later = { ...commit, sequence: 2, revision: commit.revision + 1, id: crypto.randomUUID() };
  receiver.readApplication(0, { ...later, extra: "x".repeat(20_000) });
  const { type: _type, ...stored } = later;
  assert.deepEqual(receiver.received[0].waiting.get(2), stored);
  assert.deepEqual(receiver.received[0].ids.get(later.id), stored);
  assert.throws(() => receiver.readApplication(0, { ...later, text: "Changed buffered text" }), /Conflicting group message/);
  assert.throws(() => receiver.readApplication(0, { ...later, revision: later.revision + 1 }), /Conflicting group message/);
  receiver.readApplication(0, commit);
  assert.throws(() => receiver.readApplication(0, { ...commit, text: "Changed delivered text" }), /Conflicting group message/);
  assert.throws(() => receiver.readApplication(0, { ...commit, revision: commit.revision + 1 }), /Conflicting group message/);
  receiver.readApplication(0, { ...commit });
  await receiver.outbound;
  assert.deepEqual(commits.map(event => event.id), [id, later.id]);
  assert.deepEqual(receiptFrames.map(frame => frame.id), [id, later.id]);
  receiver.readApplication(0, { ...commit });
  await receiver.outbound;
  assert.equal(receiptFrames.length, 3);
  assert.deepEqual(receiptFrames[0], receiptFrames[2]);
  const receipt = receiptFrames[0];
  await sender.readApplication(1, { ...receipt, hash: random(32) });
  await sender.readApplication(1, { ...receipt, revision: receipt.revision + 1 });
  assert.deepEqual(deliveries, []);

  const nativeDigest = crypto.subtle.digest.bind(crypto.subtle);
  let finishDigest;
  const blockedDigest = t.mock.method(crypto.subtle, "digest", (...arguments_) =>
    new Promise(resolve => { finishDigest = () => resolve(nativeDigest(...arguments_)); }));
  const fromRetiredGeneration = sender.readApplication(1, receipt);
  sender.interrupt();
  finishDigest();
  await fromRetiredGeneration;
  blockedDigest.mock.restore();
  assert.deepEqual(deliveries, []);

  await sender.readApplication(1, receipt);
  await sender.readApplication(1, receipt);
  assert.deepEqual(deliveries, [{ id, seat: 1, state: "delivered" }]);
  assert.deepEqual([...sender.pending.get(id).waiting], [2]);
});

test("stalled outbound work bounds receipt jobs and retains only the newest draft", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const frames = [];
  const transport = new GroupTransport({
    seat: 0, expiresAt: Date.now() + 60_000, group: { destroy() {} }, emit() {}, status() {},
  });
  Object.assign(transport, {
    opened: true, present: true, connected: true,
    socket: { readyState: WebSocket.OPEN, close() {} },
    async sendProtected(frame, current = () => true) {
      if (!current()) return false;
      frames.push(frame);
      return true;
    },
  });
  t.after(() => transport.destroy());
  let release;
  transport.enqueue(() => new Promise(resolve => { release = resolve; }));
  await Promise.resolve();
  transport.sendDraft("First draft");
  t.mock.timers.tick(240);
  const draftWork = transport.outbound;
  for (let i = 0; i < 100; i++) {
    transport.sendDraft(`Draft ${i}`);
    t.mock.timers.tick(240);
  }
  assert.equal(transport.outbound, draftWork);
  const commits = Array.from({ length: 40 }, (_, i) => ({
    type: "commit", id: crypto.randomUUID(), sequence: i + 1, revision: i + 1, text: "",
  }));
  for (const commit of commits) transport.readApplication(1, commit);
  assert.equal(transport.queuedReceipts[1].size, 32);
  const receiptWork = transport.outbound;
  for (const commit of commits) transport.readApplication(1, commit);
  assert.equal(transport.outbound, receiptWork);

  release();
  await transport.outbound;
  assert.deepEqual(frames.filter(frame => frame.type === "draft").map(frame => frame.text), ["Draft 99"]);
  assert.deepEqual(frames.filter(frame => frame.type === "ack").map(frame => frame.sequence),
    commits.slice(0, 32).map(frame => frame.sequence));
  assert.equal(transport.queuedReceipts[1].size, 0);
  transport.readApplication(1, commits[32]);
  await transport.outbound;
  assert.equal(frames.at(-1).sequence, 33);
});

test("stalled recovery work bounds both replacement challenges and responses", async t => {
  const sent = [];
  const transport = new GroupTransport({
    seat: 0, expiresAt: Date.now() + 60_000, group: { destroy() {} }, emit() {}, status() {},
  });
  Object.assign(transport, {
    opened: true, present: true, connected: true,
    socket: { readyState: WebSocket.OPEN, close() {} },
    async sendRecoveryControl(frame) { sent.push(frame); return true; },
  });
  t.after(() => transport.destroy());
  let release;
  transport.enqueue(() => new Promise(resolve => { release = resolve; }));
  await Promise.resolve();
  transport.beginRecovery();
  const challengeWork = transport.outbound;
  for (let i = 0; i < 50; i++) transport.beginRecovery();
  assert.equal(transport.outbound, challengeWork);
  const nonces = new Map();
  for (const role of [1, 2]) {
    transport.readRecoveryControl(role, { type: "reconnect-challenge", nonce: random(32) });
    const responseWork = transport.outbound;
    for (let i = 0; i < 20; i++) {
      const nonce = random(32);
      nonces.set(role, nonce);
      transport.readRecoveryControl(role, { type: "reconnect-challenge", nonce });
    }
    assert.equal(transport.outbound, responseWork);
  }
  assert.equal(transport.queuedRecoveryResponses.size, 2);
  release();
  await transport.outbound;
  await transport.outbound;
  assert.deepEqual(sent, [
    ...[...nonces].map(([to, nonce]) => ({ type: "reconnect-response", to, nonce })),
    { type: "reconnect-challenge", nonce: transport.recovery.nonce },
  ]);
});

test("out-of-order admission traffic keeps only valid commit and draft fields", async t => {
  const transport = new GroupTransport({
    seat: 0, expiresAt: Date.now() + 60_000, admissionExpiry: Date.now() + 30_000,
    group: {
      async decrypt(_data, role) { return { role, plaintext: encode(frame) }; },
      destroy() {},
    },
    status() {},
  });
  t.after(() => transport.destroy());
  let frame = { type: "commit", id: crypto.randomUUID(), sequence: 1, revision: 1, text: "YQ", extra: "x".repeat(20_000) };
  await transport.receive({ from: 1, data: "YQ" });
  assert.deepEqual(transport.early[0], {
    role: 1, message: { type: "commit", id: frame.id, sequence: 1, revision: 1, text: "a" },
  });
  frame = { ...frame, id: { extra: frame.extra } };
  await assert.rejects(transport.receive({ from: 1, data: "YQ" }), /Invalid finished group message/);
  frame = { ...frame, type: "draft" };
  await transport.receive({ from: 1, data: "YQ" });
  assert.deepEqual(transport.early[1], { role: 1, message: { type: "draft", revision: 1, text: "a" } });
});

test("a successful group reconnect resets backoff while retaining the monotonic socket attempt", async t => {
  const urls = [];
  const socket = new class extends EventTarget {
    close() {}
  }();
  t.mock.method(globalThis, "WebSocket", function (url) {
    urls.push(url);
    return socket;
  });
  Object.defineProperty(globalThis, "location", { configurable: true, value: new URL("https://chat.example/") });
  t.after(() => { delete globalThis.location; });

  const transport = new GroupTransport({
    id: random(16), seat: 0, token: random(32), group: { destroy() {} }, emit() {}, status() {},
    expiresAt: Date.now() + 60_000, admissionExpiry: Date.now() + 10_000,
  });
  t.after(() => transport.destroy());
  transport.attempt = 11;
  transport.consecutiveAttempts = 11;
  transport.connect();
  assert.match(urls[0], /\?attempt=12$/);
  const serverNow = Date.now();
  await transport.onFrame({
    type: "ready", seat: 0, present: [0], active: false, serverNow,
    expiresAt: transport.expiresAt, admissionDeadline: transport.admissionExpiry,
  });
  assert.equal(transport.consecutiveAttempts, 0);
  transport.connect();
  assert.match(urls[1], /\?attempt=13$/);
  assert.equal(transport.consecutiveAttempts, 1);
  transport.attempt = 24;
  transport.connect();
  assert.equal(transport.closed, true);
  assert.equal(urls.length, 2);
});

test("ready context is enforced even when no timing sample can advance the clock", async t => {
  const now = Date.now();
  const transport = new GroupTransport({
    id: random(16), seat: 0, expiresAt: now + 60_000, admissionExpiry: now + 30_000,
    group: { destroy() {} }, status() {},
  });
  t.after(() => transport.destroy());
  const valid = {
    type: "ready", seat: 0, present: [0], active: false, serverNow: now,
    admissionDeadline: transport.admissionExpiry, expiresAt: transport.expiresAt,
  };
  for (const change of [
    { seat: 1 }, { present: [1, 2] }, { present: [0, 1, 1] }, { present: [0, 3] },
    { active: undefined }, { active: true }, { admissionDeadline: now + 1 },
    { expiresAt: transport.expiresAt + groupRenewalTime }, { serverNow: valid.admissionDeadline },
  ]) {
    await assert.rejects(transport.onFrame({ ...valid, ...change }), /Invalid group ready context/);
    assert.equal(transport.connected, undefined);
  }
  await transport.onFrame(valid);
  assert.equal(transport.connected, true);
  await assert.rejects(transport.onFrame({ type: "active" }), /Unexpected group activation/);
  transport.activationVoted = true;
  await transport.onFrame({ type: "active" });
  transport.connected = false;
  await assert.rejects(transport.onFrame(valid), /Invalid group ready context/);
});

test("an expired invitation stops transport startup before scheduling maintenance", t => {
  const id = random(16);
  const states = [];
  const interval = t.mock.method(globalThis, "setInterval", () => 1);
  const now = Date.now();
  const transport = new GroupTransport({
    id, seat: 0, expiresAt: now + 60_000, admissionExpiry: now, clock: { now },
    group: { groupId: id, destroy() {} }, status: state => states.push(state),
  });
  transport.start();
  assert.equal(transport.closed, true);
  assert.deepEqual(states, ["error"]);
  assert.equal(interval.mock.callCount(), 0);
});

test("group labels require matching MLS Ready records and authenticated sharing in both suites", async t => {
  for (const postQuantum of [false, true]) {
    await t.test(postQuantum ? "post-quantum" : "classical", async t => {
      mockGroupSockets(t);
      const id = random(16);
      const options = { postQuantum };
      const members = await Promise.all([0, 1, 2].map(seat => generateMember(seat, options)));
      t.after(() => members.forEach(member => member.destroy()));
      const roster = members.map(({ role, signingKey, keyPackage, keyPackageRef }) =>
        ({ role, signingKey, keyPackage, keyPackageRef }));
      const { group: coordinator, welcome } = await createGroup(id, members[0], roster, options);
      const peers = await Promise.all([1, 2].map(seat => joinGroup(id, members[seat], roster, welcome, options)));
      t.after(() => [coordinator, ...peers].forEach(group => group.destroy()));

      const labels = [];
      const states = [];
      const name = "Local private display label";
      const transport = new GroupTransport({
        version: postQuantum ? postQuantumGroupProtocolVersion : groupProtocolVersion,
        id, seat: 0, group: coordinator, token: random(32), binding: random(postQuantum ? 48 : 32), name,
        admissionExpiry: Date.now() + 30_000, expiresAt: Date.now() + 60_000,
        status: state => states.push(state),
        emit(type, detail) {
          if (type === "label") labels.push({ ...detail, state: states.at(-1) });
        },
      });
      transport.start();
      t.after(() => transport.destroy());
      const frames = [];
      transport.socket.send = wire => frames.push(JSON.parse(wire));
      Object.assign(transport, { connected: true, present: true });

      const read = async ({ data }) => {
        const { plaintext } = await peers[0].decrypt(data, 0);
        try { return decode(plaintext); }
        finally { plaintext.fill(0); }
      };
      const receive = async (from, message) => {
        const data = await peers[from - 1].encrypt(encode(message));
        await transport.receive({ from, data });
      };

      transport.sendReady();
      await transport.outbound;
      assert.equal(transport.ready.size, 1);
      assert.deepEqual(Object.keys(frames[0]).sort(), ["data", "type"]);
      assert.equal(frames[0].type, "private");
      const ownReady = await read(frames[0]);
      assert.deepEqual(Object.keys(ownReady).sort(), ["binding", "confirmedTranscriptHash", "epoch", "epochConfirmation", "groupId", "type"]);
      assert.equal(ownReady.epochConfirmation, peers[0].epochConfirmation);

      await receive(1, { ...ownReady, epochConfirmation: peers[0].epochConfirmation });
      await receive(1, { type: "label", name: "First peer role" });
      for (const invalid of [undefined, "not-canonical", random(32)]) {
        await assert.rejects(receive(2, { ...ownReady, epochConfirmation: invalid }), /keys or state do not match/);
        assert.deepEqual([...transport.ready], [0, 1]);
        assert.equal(transport.activationVoted, false);
      }
      await assert.rejects(transport.onFrame({ type: "active" }), /Unexpected group activation/);
      assert.ok(!transport.canSend);
      assert.equal(frames.length, 1);
      assert.deepEqual(labels, []);
      await receive(2, { ...ownReady, epochConfirmation: peers[1].epochConfirmation });
      assert.equal(transport.activationVoted, true);
      assert.deepEqual(Object.keys(frames[1]).sort(), ["binding", "epoch", "signingKeys", "type"]);
      assert.equal(frames.length, 2);
      assert.deepEqual(labels, []);

      transport.socket.bufferedAmount = Infinity;
      await transport.onFrame({ type: "active" });
      await transport.outbound;
      assert.equal(transport.canSend, true);
      assert.equal(frames.length, 2);
      transport.socket.bufferedAmount = 0;
      transport.tick();
      await transport.outbound;
      assert.deepEqual(await read(frames[2]), { type: "label", name });
      assert.deepEqual(labels, [
        { seat: 0, name, state: "active" },
        { seat: 1, name: "First peer role", state: "active" },
      ]);

      const secondPeer = new GroupTransport({
        version: transport.version, id, seat: 2, group: peers[1], name: "Second peer role",
        expiresAt: transport.expiresAt, admissionExpiry: transport.admissionExpiry, emit() {}, status() {},
      });
      const secondPeerFrames = [];
      Object.assign(secondPeer, {
        connected: true, present: true, opened: true, ready: new Set([0, 1, 2]),
        socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: wire => secondPeerFrames.push(JSON.parse(wire)), close() {} },
      });
      t.after(() => secondPeer.destroy());
      secondPeer.sendLabel();
      await secondPeer.outbound;
      assert.equal(secondPeerFrames.length, 1);
      // Drop the initial label, then reconnect seat zero while seat two remains active.
      transport.beginRecovery();
      await transport.outbound;
      const challenge = await read(frames[3]);
      assert.equal(challenge.type, "reconnect-challenge");
      await assert.rejects(receive(2, { type: "label", seat: 1, name: "Second peer role" }), /Invalid group display label/);
      await secondPeer.receive({ ...frames[3], from: 0 });
      await secondPeer.outbound;
      assert.equal(secondPeer.canSend, true);
      assert.equal(secondPeer.sendGeneration, 0);
      assert.equal(secondPeerFrames.length, 2);
      await transport.receive({ ...secondPeerFrames[1], from: 2 });
      assert.equal(labels.length, 2);
      assert.equal(transport.canSend, false);
      await receive(1, { type: "reconnect-response", to: 0, nonce: challenge.nonce });
      await transport.outbound;
      assert.equal(frames.length, 5);
      assert.deepEqual(await read(frames[4]), { type: "label", name });
      await receive(1, { type: "label", name: "First peer role" });
      assert.deepEqual(labels.slice(2), [{ seat: 2, name: "Second peer role", state: "active" }]);
    });
  }
});

test("an invitation that expires before activation never shares its label", async t => {
  mockGroupSockets(t);
  t.mock.method(globalThis, "fetch", async () => Response.json({ closed: true }));
  let now = Date.now();
  const outgoing = [];
  const labels = [];
  const states = [];
  const transport = new GroupTransport({
    id: random(16), seat: 0, token: random(32), expiresAt: now + 60_000, admissionExpiry: now + 30_000,
    name: "Unshared role", clock: { get now() { return now; } },
    group: {
      async encrypt(plaintext) {
        outgoing.push(decode(plaintext));
        return "YQ";
      },
      destroy() {},
    },
    status(state, message) { states.push({ state, message }); },
    emit(type, detail) { if (type === "label") labels.push(detail); },
  });
  t.after(() => transport.destroy());
  transport.connect();
  Object.assign(transport, { connected: true, present: true, ready: new Set([0, 1, 2]),
    activationBody: { type: "activate" } });
  transport.socket.send = () => {};
  transport.maybeOpen();
  assert.equal(transport.activationVoted, true);
  now = transport.admissionExpiry;
  await transport.onFrame({ type: "active" });
  await transport.outbound;
  assert.equal(transport.closed, true);
  assert.deepEqual(states.map(({ state }) => state), ["error"]);
  assert.match(states.at(-1).message, /invitation expired/);
  assert.deepEqual(outgoing, []);
  assert.deepEqual(labels, []);
});

test("a wake or socket replacement after Ready requires both fresh peers before typing", async t => {
  for (const disruption of ["wake", "replacement"]) {
    await t.test(disruption, async t => {
      const sockets = mockGroupSockets(t);
      const states = [];
      const sent = [];
      const labels = [];
      const now = Date.now();
      const fakeGroup = {
        async encrypt(plaintext) { return Buffer.from(plaintext).toString("base64url"); },
        async decrypt(data, role) { return { role, plaintext: decodeBase64(data) }; },
        destroy() {},
      };
      const transport = new GroupTransport({
        id: random(16), seat: 0, token: random(32), expiresAt: now + 60_000, admissionExpiry: now + 30_000,
        group: fakeGroup, name: "Local role", status: state => states.push(state),
        emit(type, detail) { if (type === "label") labels.push(detail); },
      });
      t.after(() => transport.destroy());
      transport.connect();
      let socket = sockets[0];
      socket.message({ ...activeReady(transport, [0, 1, 2]), active: false });
      await transport.inbound;
      assert.equal(transport.admissionDisrupted, undefined);
      transport.ready = new Set([0, 1, 2]);
      transport.activationVoted = true;

      if (disruption === "wake") {
        transport.checkWake(true);
        socket.send = wire => sent.push(JSON.parse(wire));
        socket.message({ type: "active" });
      } else {
        socket.close();
        transport.connect();
        socket = sockets[1];
        socket.send = wire => sent.push(JSON.parse(wire));
        socket.message(activeReady(transport, [0, 1, 2]));
      }
      await transport.inbound;
      await transport.outbound;
      assert.equal(transport.opened, true);
      assert.deepEqual(states, ["interrupted"]);
      assert.equal(transport.canSend, false);
      assert.throws(() => transport.sendCommit("Still paused"), /paused/);
      assert.equal(sent.length, 1);
      assert.deepEqual(labels, []);
      assert.equal(decode(decodeBase64(sent[0].data)).type, "reconnect-challenge");

      for (const seat of [1, 2]) {
        const peer = new GroupTransport({
          id: transport.id, seat, expiresAt: transport.expiresAt, admissionExpiry: transport.admissionExpiry,
          group: fakeGroup, name: `Unshared seat ${seat}`, emit() {}, status() {},
        });
        t.after(() => peer.destroy());
        const responses = [];
        Object.assign(peer, {
          connected: true, present: true, ready: new Set([seat]),
          socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: wire => responses.push(JSON.parse(wire)), close() {} },
        });
        await peer.receive({ ...sent[0], from: 0 });
        await peer.outbound;
        assert.equal(peer.opened, undefined);
        assert.equal(responses.length, 1);
        assert.equal(decode(decodeBase64(responses[0].data)).name, undefined);
        socket.message({ ...responses[0], from: seat });
        await transport.inbound;
        assert.equal(transport.canSend, seat === 2);
      }
      assert.deepEqual(states, ["interrupted", "active"]);
      await transport.outbound;
      assert.deepEqual(labels, [{ seat: 0, name: "Local role" }]);
      assert.equal(sent.length, 2);
      assert.deepEqual(decode(decodeBase64(sent[1].data)), { type: "label", name: "Local role" });
    });
  }
});

test("a cached signed renewal during pending admission is applied only after opening", async t => {
  const now = Date.now();
  const expiresAt = now + 60_000;
  const next = expiresAt + groupRenewalTime;
  const data = random(64);
  const transport = new GroupTransport({
    id: random(16), seat: 0, expiresAt, admissionExpiry: now + 30_000,
    group: { verifyRenewal: async (_from, _binding, _previous, _next, signature) => signature === data, destroy() {} },
    status() {}, emit() {},
  });
  t.after(() => transport.destroy());
  transport.activationVoted = true;
  await transport.onFrame({ ...activeReady(transport), expiresAt: next });
  await transport.onFrame({ type: "renewal", from: 1, previous: expiresAt, next, data: random(64) });
  assert.equal(transport.earlyRenewal, undefined);
  await transport.onFrame({ type: "renewal", from: 1, previous: expiresAt, next, data });
  assert.equal(transport.expiresAt, expiresAt);
  assert.deepEqual(transport.earlyRenewal, { previous: expiresAt, next });
  transport.ready = new Set([0, 1, 2]);
  await transport.onFrame({ type: "presence", present: [0, 1, 2] });
  assert.equal(transport.opened, true);
  assert.equal(transport.expiresAt, next);
  assert.equal(transport.earlyRenewal, null);
});

test("group extensions must fit the admission ceiling and sleeping does not extend the browser lifetime", async t => {
  const started = Date.now();
  let wall = started;
  let elapsed = 0;
  t.mock.method(Date, "now", () => wall);
  t.mock.method(performance, "now", () => elapsed);
  const states = [];
  const ceiling = started + maximumSessionLifetime;
  const transport = new GroupTransport({
    seat: 0, group: { destroy() {} }, admissionExpiry: started + invitationLifetime,
    expiresAt: started + 30 * 60_000, emit() {}, status: state => states.push(state),
  });
  t.after(() => transport.destroy());
  assert.equal(transport.expiryLimit, ceiling);
  transport.opened = true;
  transport.expiresAt = ceiling - groupRenewalTime + 1;
  assert.equal(transport.validRenewal(transport.expiresAt, ceiling + 1), false);
  await assert.rejects(transport.extendRoom(), /cannot be extended/);
  assert.throws(() => transport.checkReadyContext({
    seat: 0, present: [0], active: true, serverNow: started,
    expiresAt: ceiling + 1, admissionDeadline: transport.admissionExpiry,
  }), /Invalid group ready context/);
  transport.expiresAt = ceiling;
  wall = ceiling;
  elapsed = maximumSessionLifetime - 1;
  assert.equal(transport.checkDeadline(), true);
  assert.deepEqual(states, ["closed"]);
});

test("an approved seat's timely renewal survives skipped MLS generations and cannot revive an expired browser", async t => {
  let now = Date.now();
  let elapsed = 0;
  t.mock.method(Date, "now", () => now);
  t.mock.method(performance, "now", () => elapsed);
  const initial = now + 6 * 60_000;
  const id = random(16);
  const binding = random(32);
  const members = await Promise.all([0, 1, 2].map(generateMember));
  t.after(() => members.forEach(member => member.destroy()));
  const { group, welcome } = await createGroup(id, members[0], members);
  t.after(() => group.destroy());
  const statuses = [];
  const receiver = new GroupTransport({
    id, binding, seat: 1, group: await joinGroup(id, members[1], members, welcome), token: random(32),
    admissionExpiry: now + 30_000, expiresAt: initial, emit() {}, status: state => statuses.push(state),
  });
  t.after(() => receiver.destroy());
  receiver.opened = true;
  const next = initial + groupRenewalTime;
  await receiver.onFrame({ type: "ready", seat: 1, present: [1], active: true, expiresAt: next, serverNow: now - 60_000, admissionDeadline: receiver.admissionExpiry });
  await receiver.onFrame({ type: "room-extended", expiresAt: next });
  assert.equal(receiver.expiresAt, initial);
  assert.equal(receiver.serverTime, now);

  const send = async (previous, target, data, from = 0) => receiver.onFrame({
    type: "renewal", from, previous, next: target, data: data ?? await group.signRenewal(binding, previous, target),
  });
  await send(initial, next + 1);
  assert.equal(receiver.expiresAt, initial);
  assert.equal(receiver.earlyRenewal, undefined);
  elapsed = 15_000;
  const evidence = await group.signRenewal(binding, initial, next);
  await send(initial, next, evidence, 2);
  await send(initial, next, random(64));
  await send(initial, next, await group.signRenewal(random(32), initial, next));
  const outside = await Promise.all([0, 1, 2].map(generateMember));
  t.after(() => outside.forEach(member => member.destroy()));
  const { group: otherGroup } = await createGroup(random(16), outside[0], outside);
  t.after(() => otherGroup.destroy());
  await send(initial, next, await otherGroup.signRenewal(binding, initial, next));
  assert.equal(receiver.earlyRenewal, undefined);

  // Reconnect skips past the generation that an older MLS-encrypted proof would need.
  const oldCiphertext = await group.encrypt(encode({ type: "draft", revision: 0, text: "" }));
  let newestCiphertext;
  for (let index = 0; index < 24; index++) {
    newestCiphertext = await group.encrypt(encode({ index }));
  }
  (await receiver.group.decrypt(newestCiphertext, 0)).plaintext.fill(0);
  assert.equal(await receiver.group.decrypt(oldCiphertext, 0), null);
  await send(initial, next, evidence);
  assert.equal(receiver.expiresAt, initial);
  assert.equal(receiver.earlyRenewal.next, next);
  elapsed = 60_001;
  receiver.activity();
  assert.equal(receiver.expiresAt, next);
  await send(initial, next);
  assert.equal(receiver.expiresAt, next);

  // An expired tab stays closed even if its wall clock moves backwards.
  elapsed = next - now;
  now -= 60_000;
  await send(next, next + groupRenewalTime);
  assert.equal(receiver.closed, true);
  assert.equal(statuses.at(-1), "closed");
  await receiver.onFrame({ type: "ready", seat: 1, present: [0, 1, 2], expiresAt: next + groupRenewalTime });
  assert.equal(receiver.expiresAt, next);
});

test("wall and monotonic corrections cannot move a group deadline or permit stale clock samples", async t => {
  const started = Date.now();
  let wall = started;
  let monotonic = 0;
  t.mock.method(Date, "now", () => wall);
  t.mock.method(performance, "now", () => monotonic);
  const statuses = [];
  const closes = [];
  const expiresAt = started + 60_000;
  const admissionExpiry = started + 20_000;
  const next = expiresAt + groupRenewalTime;
  const transport = new GroupTransport({
    id: random(16), seat: 0, expiresAt, admissionExpiry,
    group: { destroy() {} }, emit() {}, status: state => statuses.push(state),
  });
  t.after(() => transport.destroy());
  Object.assign(transport, {
    connected: true, opened: true, present: true,
    socket: { readyState: WebSocket.OPEN, close() {} },
    inboundConnection: { discard() {}, retire() { closes.push(true); } },
  });
  assert.equal(transport.canSend, true);

  wall += 120_000;
  assert.equal(transport.canSend, false);
  transport.checkWake();
  assert.equal(transport.closed, undefined);
  assert.equal(transport.serverTime, started);
  assert.deepEqual(statuses, ["interrupted"]);
  const ready = { type: "ready", seat: 0, active: true, present: [0], expiresAt: next, admissionDeadline: admissionExpiry };
  const timing = { requestedAt: monotonic, receivedAt: monotonic, requestedWall: wall, receivedWall: wall };
  await transport.onFrame({ ...ready, serverNow: started - 60_000 }, undefined, timing);
  assert.equal(transport.connected, false);
  await transport.onFrame({ ...ready, serverNow: started }, undefined, { ...timing, receivedAt: monotonic - 8000 });
  assert.equal(transport.connected, false);
  assert.equal(closes.length, 3);
  await transport.onFrame({ ...ready, serverNow: started }, undefined, timing);
  assert.equal(transport.connected, true);
  assert.equal(transport.expiresAt, expiresAt);

  monotonic = 30_000;
  assert.equal(transport.serverTime, started + 30_000);
  wall -= 120_000;
  assert.equal(transport.missedMaintenance, true);
  transport.checkWake();
  monotonic = 20_000;
  assert.equal(transport.missedMaintenance, true);
  transport.checkWake();
  assert.equal(transport.connected, false);
  assert.equal(transport.serverTime, started + 30_000);
  monotonic = 30_000;
  assert.equal(transport.serverTime, started + 30_000);
  await transport.onFrame({ ...ready, serverNow: started + 29_000 }, undefined, {
    requestedAt: monotonic, receivedAt: monotonic, requestedWall: wall, receivedWall: wall,
  });
  assert.equal(transport.connected, true);
  monotonic += 30_000;
  assert.equal(transport.checkDeadline(), true);
  assert.equal(statuses.at(-1), "closed");
  transport.acceptRenewal({ previous: expiresAt, next });
  assert.equal(transport.expiresAt, expiresAt);
});

test("a fresh group sample after a stalled monotonic clock cannot revive expired signed state", async t => {
  const started = Date.now();
  let wall = started;
  t.mock.method(Date, "now", () => wall);
  t.mock.method(performance, "now", () => 0);
  const expiresAt = started + 60_000;
  const admissionExpiry = started + 20_000;
  const next = expiresAt + groupRenewalTime;
  const transport = new GroupTransport({
    id: random(16), seat: 0, expiresAt, admissionExpiry,
    group: { destroy() {} }, emit() {}, status() {},
  });
  t.after(() => transport.destroy());
  transport.opened = true;
  transport.earlyRenewal = { previous: expiresAt, next };
  wall = expiresAt + 1000;
  transport.checkWake();
  assert.equal(transport.closed, undefined);
  await transport.onFrame({
    type: "ready", seat: 0, active: true, present: [0], expiresAt: next, admissionDeadline: admissionExpiry, serverNow: wall,
  }, undefined, { requestedAt: 0, receivedAt: 0, requestedWall: wall, receivedWall: wall });
  assert.equal(transport.closed, true);
  assert.equal(transport.expiresAt, expiresAt);
});

test("the initiating browser recognizes its exact renewal acknowledgment after reconnecting", async t => {
  const sent = [];
  const expiresAt = Date.now() + 60_000;
  const next = expiresAt + groupRenewalTime;
  const data = random(64);
  const transport = new GroupTransport({
    id: random(16), seat: 0, token: random(32), expiresAt, admissionExpiry: expiresAt - 30_000,
    group: { async signRenewal() { return data; }, destroy() {} }, emit() {}, status() {},
  });
  t.after(() => transport.destroy());
  Object.assign(transport, {
    connected: true, opened: true, present: true,
    socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: wire => sent.push(JSON.parse(wire)), close() {} },
  });
  const renewal = transport.extendRoom();
  await transport.outbound;
  assert.deepEqual(sent, [{ type: "extend", expiresAt, data }]);
  await transport.onFrame({ type: "room-extended", expiresAt: next, data: random(64) });
  assert.equal(transport.expiresAt, expiresAt);

  // Model a dropped acknowledgment whose request times out before reconnect.
  transport.extension.reject(new Error("Request timed out"));
  await assert.rejects(renewal, /timed out/u);
  transport.connected = false;
  await transport.onFrame({ type: "ready", seat: 0, present: [0, 1], active: true, expiresAt: next, serverNow: Date.now(), admissionDeadline: transport.admissionExpiry });
  assert.equal(transport.expiresAt, expiresAt);
  await transport.onFrame({ type: "room-extended", expiresAt: next, data });
  assert.equal(transport.expiresAt, next);
});

test("an accepted peer renewal resolves a competing request before its signature is sent", async t => {
  const expiresAt = Date.now() + 60_000;
  const next = expiresAt + groupRenewalTime;
  const data = random(64);
  const sent = [];
  let finishSigning;
  const transport = new GroupTransport({
    id: random(16), binding: random(32), seat: 0, token: random(32), expiresAt,
    group: {
      signRenewal() { return new Promise(resolve => { finishSigning = resolve; }); },
      async verifyRenewal() { return true; },
      destroy() {},
    },
    emit() {}, status() {},
  });
  t.after(() => transport.destroy());
  Object.assign(transport, {
    connected: true, opened: true, present: true,
    socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: wire => sent.push(wire), close() {} },
  });
  const renewal = transport.extendRoom();
  await Promise.resolve();
  assert.equal(typeof finishSigning, "function");
  await transport.onFrame({ type: "renewal", from: 1, previous: expiresAt, next, data });
  assert.equal(await renewal, next);
  finishSigning(data);
  await transport.outbound;
  assert.deepEqual(sent, []);
});

test("extension timeouts do not queue additional sends behind stalled signing", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const expiresAt = Date.now() + 60_000;
  const next = expiresAt + groupRenewalTime;
  const data = random(64);
  const sent = [];
  let signed = 0;
  let release;
  const transport = new GroupTransport({
    seat: 0, expiresAt, emit() {}, status() {},
    group: {
      async signRenewal() {
        if (++signed === 1) return new Promise(resolve => { release = () => resolve(random(64)); });
        return data;
      },
      destroy() {},
    },
  });
  t.after(() => transport.destroy());
  Object.assign(transport, {
    opened: true, connected: true, present: true,
    socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: wire => sent.push(JSON.parse(wire)), close() {} },
  });
  const first = transport.extendRoom();
  await Promise.resolve();
  const work = transport.outbound;
  t.mock.timers.tick(8000);
  await assert.rejects(first, /could not be extended/);
  for (let i = 0; i < 4; i++) {
    const expired = transport.extendRoom();
    assert.equal(transport.outbound, work);
    t.mock.timers.tick(8000);
    await assert.rejects(expired, /could not be extended/);
  }
  const current = transport.extendRoom();
  assert.equal(transport.outbound, work);
  release();
  await transport.outbound;
  await transport.outbound;
  assert.equal(signed, 2);
  assert.deepEqual(sent, [{ type: "extend", expiresAt, data }]);
  await transport.onFrame({ type: "room-extended", expiresAt: next, data });
  assert.equal(await current, next);
});

test("reconnect releases a draft and pending commit only after fresh responses from both MLS members", async t => {
  const id = random(16);
  const members = await Promise.all([0, 1, 2].map(generateMember));
  t.after(() => members.forEach(member => member.destroy()));
  const roster = members.map(({ role, signingKey, keyPackage, keyPackageRef }) =>
    ({ role, signingKey, keyPackage, keyPackageRef }));
  const { group, welcome } = await createGroup(id, members[0], roster);
  const peers = await Promise.all([1, 2].map(role => joinGroup(id, members[role], roster, welcome)));
  t.after(() => peers.forEach(peer => peer.destroy()));
  const sent = [];
  const statuses = [];
  const transport = new GroupTransport({ id, seat: 0, group, token: random(32), emit() {},
    status: state => statuses.push(state) });
  t.after(() => transport.destroy());
  Object.assign(transport, {
    connected: true, opened: true, present: true, expiresAt: Date.now() + 60_000,
    socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: value => sent.push(JSON.parse(value)), close() {} },
  });
  const commitId = transport.sendCommit("Pending commit");
  await transport.outbound;
  assert.equal(transport.pending.get(commitId).sends, 1);
  transport.sendDraft("Draft to retransmit");
  transport.presence([0, 1]);
  transport.presence([0, 1, 2]);
  await transport.outbound;
  const firstChallenge = decode((await peers[0].decrypt(sent.at(-1).data)).plaintext);
  assert.equal(firstChallenge.type, "reconnect-challenge");

  transport.presence([0, 1, 2]);
  await transport.outbound;
  const challenge = decode((await peers[0].decrypt(sent.at(-1).data)).plaintext);
  assert.notEqual(challenge.nonce, firstChallenge.nonce);
  const respond = async (role, nonce, to = 0) => transport.receive({ from: role,
    data: await peers[role - 1].encrypt(encode({ type: "reconnect-response", to, nonce })) });
  const peerNonce = random(32);
  await transport.receive({ from: 1,
    data: await peers[0].encrypt(encode({ type: "reconnect-challenge", nonce: peerNonce })) });
  await transport.outbound;
  assert.deepEqual(decode((await peers[0].decrypt(sent.at(-1).data)).plaintext),
    { type: "reconnect-response", to: 1, nonce: peerNonce });
  await respond(1, firstChallenge.nonce);
  await respond(2, challenge.nonce, 1);
  await respond(1, challenge.nonce);
  await respond(1, challenge.nonce);
  assert.equal(transport.canSend, false);
  assert.throws(() => transport.sendCommit("New commit"), /paused/u);
  transport.sendDraft("");
  assert.equal(sent.length, 4);
  assert.equal(transport.pending.get(commitId).sends, 1);

  await respond(2, challenge.nonce);
  assert.equal(transport.canSend, true);
  await transport.outbound;
  assert.equal(transport.pending.get(commitId).sends, 2);
  assert.equal(decode((await peers[0].decrypt(sent[4].data)).plaintext).id, commitId);
  if (transport.draftTimer) {
    await new Promise(resolve => setTimeout(resolve, 260));
    await transport.outbound;
  }
  assert.deepEqual(decode((await peers[0].decrypt(sent.at(-1).data)).plaintext),
    { type: "draft", revision: 3, text: "" });
  assert.deepEqual(statuses, ["interrupted", "active"]);
});

test("recovery refreshes an expired nonce and never combines responses from separate rounds", async t => {
  let monotonic = 0;
  let wall = Date.now();
  t.mock.method(performance, "now", () => monotonic);
  t.mock.method(Date, "now", () => wall);
  const transport = new GroupTransport({
    id: random(16), seat: 0, group: { destroy() {} }, expiresAt: wall + 60_000, emit() {}, status() {},
  });
  t.after(() => transport.destroy());
  Object.assign(transport, {
    opened: true, connected: true, present: true,
    socket: { readyState: WebSocket.OPEN, close() {} },
  });
  t.mock.method(transport, "sendRecoveryControl", async () => true);
  transport.beginRecovery();
  await transport.outbound;
  const respond = (role, nonce) => transport.readRecoveryControl(role, { type: "reconnect-response", to: 0, nonce });
  const firstNonce = transport.recovery.nonce;
  respond(1, firstNonce);
  for (let i = 0; i < 4; i++) {
    monotonic += 3000;
    wall -= 100;
    transport.tick();
    await transport.outbound;
  }
  const secondNonce = transport.recovery.nonce;
  assert.notEqual(secondNonce, firstNonce);
  respond(2, firstNonce);
  respond(2, secondNonce);
  assert.equal(transport.canSend, false);
  respond(1, secondNonce);
  assert.equal(transport.canSend, true);
});

test("recovery holds the queued draft until composition finishes", async t => {
  const sent = [];
  const transport = new GroupTransport({
    id: random(16), seat: 0,
    group: { encrypt: async plaintext => decode(plaintext), destroy() {} },
    expiresAt: Date.now() + 60_000, emit() {}, status() {},
  });
  t.after(() => transport.destroy());
  Object.assign(transport, {
    opened: true, connected: true, present: true,
    socket: { readyState: WebSocket.OPEN, bufferedAmount: 0, send: value => sent.push(JSON.parse(value).data), close() {} },
  });
  transport.sendDraft("Old draft");
  transport.setDraftBlocked(true);
  transport.beginRecovery();
  await transport.outbound;
  const nonce = transport.recovery.nonce;
  for (const role of [1, 2]) {
    transport.readRecoveryControl(role, { type: "reconnect-response", to: 0, nonce });
  }
  assert.equal(transport.canSend, true);
  assert.equal(transport.draftTimer, null);
  transport.sendDraft("完成");
  transport.setDraftBlocked(false);
  await new Promise(resolve => setTimeout(resolve, 260));
  await transport.outbound;
  assert.deepEqual(sent.filter(frame => frame.type === "draft"),
    [{ type: "draft", revision: 2, text: "5a6M5oiQ" }]);
});

function activeReady(transport, present = [transport.seat]) {
  return {
    type: "ready", seat: transport.seat, present, active: true, serverNow: Date.now(),
    expiresAt: transport.expiresAt, admissionDeadline: transport.admissionExpiry,
  };
}

function mockGroupSockets(t) {
  const sockets = [];
  const closed = WebSocket.CLOSED;
  class Socket extends EventTarget {
    readyState = WebSocket.OPEN;
    bufferedAmount = 0;

    message(frame) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) }));
    }

    close(code = 1006) {
      if (this.readyState === closed) return;
      this.readyState = closed;
      const event = new Event("close");
      Object.defineProperty(event, "code", { value: code });
      this.dispatchEvent(event);
    }
  }
  t.mock.method(globalThis, "WebSocket", function () {
    const socket = new Socket();
    sockets.push(socket);
    return socket;
  });
  Object.defineProperty(globalThis, "location", { configurable: true, value: new URL("https://chat.example/") });
  t.after(() => { delete globalThis.location; });
  return sockets;
}

test("relay rate close cools down a full window and requires authenticated recovery", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const start = Date.now();
  let elapsed = 0;
  t.mock.method(Date, "now", () => start + elapsed);
  t.mock.method(performance, "now", () => elapsed);
  const sockets = mockGroupSockets(t);
  const states = [];
  const sent = [];
  const transport = new GroupTransport({
    id: random(16), seat: 0, token: random(32), expiresAt: start + 60_000, admissionExpiry: start + 30_000,
    group: {
      async encrypt(plaintext) { return Buffer.from(plaintext).toString("base64url"); },
      async decrypt(data, role) { return { role, plaintext: decodeBase64(data) }; },
      destroy() {},
    },
    emit() {}, status: state => states.push(state),
  });
  t.after(() => transport.destroy());
  transport.connect();
  Object.assign(transport, { opened: true, activationVoted: true, connected: true, present: true });
  sockets[0].close(4429);
  assert.deepEqual(states, ["interrupted"]);
  assert.equal(transport.canSend, false);

  elapsed = 9999;
  t.mock.timers.tick(9999);
  assert.equal(sockets.length, 1);
  elapsed = 10_000;
  t.mock.timers.tick(1);
  assert.equal(sockets.length, 2);
  assert.equal(transport.attempt, 2);
  sockets[1].send = value => sent.push(JSON.parse(value));
  sockets[1].message(activeReady(transport, [0, 1, 2]));
  await transport.inbound;
  await transport.outbound;
  assert.equal(transport.canSend, false);
  const challenge = decode(decodeBase64(sent[0].data));
  assert.equal(challenge.type, "reconnect-challenge");
  for (const from of [1, 2]) {
    const data = Buffer.from(encode({ type: "reconnect-response", to: 0, nonce: challenge.nonce })).toString("base64url");
    sockets[1].message({ type: "private", from, data });
    await transport.inbound;
    assert.equal(transport.canSend, from === 2);
  }
  assert.deepEqual(states, ["interrupted", "active"]);
});

test("group socket retirement reconnects when the browser never reports close", async t => {
  for (const admitted of [false, true]) {
    await t.test(admitted ? "after a clock gap" : "after a handshake timeout", async t => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      let wall = Date.now();
      t.mock.method(Date, "now", () => wall);
      t.mock.method(performance, "now", () => 0);
      const sockets = mockGroupSockets(t);
      const transport = new GroupTransport({
        id: random(16), seat: 0, token: random(32), group: { destroy() {} }, emit() {}, status() {},
        expiresAt: wall + 60_000, admissionExpiry: wall + 30_000,
      });
      t.after(() => transport.destroy());
      transport.connect();
      const oldSocket = sockets[0];
      oldSocket.close = () => { oldSocket.readyState = WebSocket.CLOSING; };
      const ready = {
        type: "ready", seat: 0, present: [0], active: admitted, serverNow: wall,
        expiresAt: transport.expiresAt, admissionDeadline: transport.admissionExpiry,
      };
      if (admitted) {
        transport.activationVoted = true;
        oldSocket.message(ready);
        await transport.inbound;
        assert.equal(transport.connected, true);
        transport.opened = true;
        wall += 15_000;
        transport.checkWake();
      } else {
        t.mock.timers.tick(8000);
      }
      assert.equal(oldSocket.readyState, WebSocket.CLOSING);
      t.mock.timers.tick(1500);
      assert.equal(transport.socket, null);
      t.mock.timers.tick(250);
      assert.equal(sockets.length, 2);
      sockets[1].message({ ...ready, serverNow: wall });
      await transport.inbound;
      assert.equal(transport.connected, true);
      assert.equal(transport.clockUncertain, undefined);
      oldSocket.dispatchEvent(Object.assign(new Event("close"), { code: 4409 }));
      assert.equal(transport.socket, sockets[1]);
      assert.equal(transport.closed, undefined);
      assert.equal(transport.attempt, 2);
    });
  }
});

test("a slow MLS receiver drains a conforming multi-peer burst in order", async t => {
  const sockets = mockGroupSockets(t);
  let revision = 0;
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const events = [];
  const transport = new GroupTransport({
    id: random(16), seat: 0, token: random(32),
    expiresAt: Date.now() + 60_000, admissionExpiry: Date.now() + 30_000,
    group: {
      async decrypt(_data, role) {
        if (revision === 0) await first;
        return { role, plaintext: encode({ type: "draft", revision: ++revision, text: (revision % 2) ? "YQ" : "Yg" }) };
      },
      destroy() {},
    },
    emit(type, detail) { if (type === "draft") events.push(detail); },
    status() {},
  });
  transport.opened = true;
  t.after(() => transport.destroy());
  transport.connect();
  sockets[0].message(activeReady(transport));
  await transport.inbound;

  for (let i = 0; i < 800; i++) sockets[0].message({ type: "private", from: 1 + i % 2, data: "YQ" });
  assert.equal(transport.closed, undefined);
  assert.equal(transport.connected, true);
  release();
  await transport.inbound;
  assert.equal(revision, 800);
  assert.deepEqual(transport.revisions, [-1, 799, 800]);
  assert.deepEqual(events, [{ seat: 1, text: "a" }, { seat: 2, text: "b" }]);
});

test("socket close discards queued frames and ignores late decrypt success or failure", async t => {
  for (const reject of [false, true]) {
    await t.test(reject ? "failed decrypt" : "successful decrypt", async t => {
      const sockets = mockGroupSockets(t);
      const states = [];
      const events = [];
      const plaintext = encode({
        type: "commit", id: crypto.randomUUID(), sequence: 1, revision: 1, text: "YQ",
      });
      let finishDecrypt;
      let startedDecrypt;
      const started = new Promise(resolve => { startedDecrypt = resolve; });
      let decrypts = 0;
      const transport = new GroupTransport({
        id: random(16), seat: 0, token: random(32),
        expiresAt: Date.now() + 60_000, admissionExpiry: Date.now() + 30_000,
        group: {
          decrypt() {
            decrypts++;
            startedDecrypt();
            return new Promise((resolve, fail) => {
              finishDecrypt = () => reject ? fail(new Error("Late failure")) : resolve({ role: 1, plaintext });
            });
          },
          destroy() {},
        },
        emit(type) { events.push(type); },
        status(state) { states.push(state); },
      });
      transport.opened = true;
      t.after(() => transport.destroy());
      transport.connect();
      const oldSocket = sockets[0];
      oldSocket.message(activeReady(transport));
      oldSocket.message({ type: "private", from: 1, data: "YQ" });
      await started;
      oldSocket.message({ type: "private", from: 1, data: "Yg" });
      oldSocket.message({ type: "ready", seat: 2, present: [2] });
      oldSocket.close();
      oldSocket.message({ type: "presence", present: [0, 1, 2] });
      clearTimeout(transport.retry);
      transport.connect();
      sockets[1].message(activeReady(transport));
      finishDecrypt();
      await transport.inbound;

      assert.equal(decrypts, 1);
      assert.equal(transport.connected, true);
      assert.equal(transport.closed, undefined);
      assert.equal(transport.received[1].next, 1);
      assert.ok(states.every(state => state === "interrupted"));
      assert.ok(events.every(type => type === "room-expiry"));
      if (!reject) assert.ok(plaintext.every(byte => byte === 0));
    });
  }
});

test("receiver overload interrupts and starts re-verification on a replacement socket", async t => {
  const sockets = mockGroupSockets(t);
  const states = [];
  let release;
  let decrypts = 0;
  const blocked = new Promise(resolve => { release = resolve; });
  const transport = new GroupTransport({
    id: random(16), seat: 0, token: random(32),
    expiresAt: Date.now() + 60_000, admissionExpiry: Date.now() + 30_000,
    group: {
      decrypt() { decrypts++; return blocked; },
      async encrypt() { return "YQ"; },
      destroy() {},
    },
    emit() {},
    status(state) { states.push(state); },
  });
  transport.opened = true;
  t.after(() => transport.destroy());
  transport.connect();
  const oldSocket = sockets[0];
  oldSocket.message(activeReady(transport));
  await transport.inbound;
  oldSocket.message({ type: "private", from: 1, data: "YQ" });
  await Promise.resolve();
  for (let i = 0; i < 1025; i++) oldSocket.message({ type: "private", from: 1, data: "YQ" });
  assert.equal(oldSocket.readyState, WebSocket.CLOSED);
  assert.deepEqual(states, ["interrupted"]);
  assert.equal(transport.canSend, false);
  assert.equal(transport.closed, undefined);

  clearTimeout(transport.retry);
  transport.connect();
  sockets[1].send = () => {};
  sockets[1].message(activeReady(transport, [0, 1, 2]));
  release(null);
  await transport.inbound;
  await transport.outbound;
  assert.equal(decrypts, 1);
  assert.equal(transport.connected, true);
  assert.equal(transport.canSend, false);
  assert.deepEqual(transport.recovery.waiting, new Set([1, 2]));
});
