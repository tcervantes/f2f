import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createGroup, generateMember, joinGroup, verifyMember } from "../src/mls-engine.js";
import { admissionBytes, postQuantumGroupProtocolVersion } from "../src/group-wire.js";
import { decodeMlsMessage, encodeMlsMessage } from "../vendor/ts-mls-1.6.4.mjs";

const newId = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
const encodeText = text => new TextEncoder().encode(text);
const newMembers = () => Promise.all([0, 1, 2].map(generateMember));
const publicRoster = members => members.map(({ role, keyPackage, keyPackageRef, signingKey }) =>
  ({ role, keyPackage, keyPackageRef, signingKey }));

function assertApplicationWire(message, groupId) {
  const bytes = Buffer.from(message, "base64url");
  const [packet, end] = decodeMlsMessage(bytes, 0);
  assert.equal(end, bytes.length);
  assert.equal(packet.version, "mls10");
  assert.equal(packet.wireformat, "mls_private_message");
  assert.equal(packet.privateMessage.contentType, "application");
  assert.equal(packet.privateMessage.epoch, 1n);
  assert.equal(Buffer.from(packet.privateMessage.groupId).toString("base64url"), groupId);
  assert.equal(packet.privateMessage.authenticatedData.length, 0);
}

test("a transient cryptographic capability check failure is surfaced and can be retried", async t => {
  const { supportsPostQuantum } = await import("../src/mls-engine.js?capability-retry");
  const original = crypto.subtle.digest.bind(crypto.subtle);
  const digest = t.mock.method(crypto.subtle, "digest", (alg, data) => {
    if (alg === "SHA-384") throw new Error("transient digest error");
    return original(alg, data);
  });
  await assert.rejects(supportsPostQuantum(), /transient digest error/);
  digest.mock.restore();
  assert.equal(await supportsPostQuantum(), true);
});

test("a failed KeyPackage reference clears the untransferred private package", async t => {
  const url = new URL("../src/mls-engine.js", import.meta.url);
  const source = readFileSync(url, "utf8");
  const point = "    const member = Object.freeze({";
  assert.equal(source.split(point).length, 2);
  const instrumented = `export const captures = [];\n` + source.replace(point,
    "    const keys = Object.values(privatePackage);\n" +
    "    captures.push({ keys, populated: keys.every(bytes => bytes.some(Boolean)) });\n" + point);
  const dependencies = ["../vendor/ts-mls-1.6.4.mjs", "./group-wire.js"];
  const resolved = dependencies.reduce((code, specifier) => code.replace(specifier, new URL(specifier, url).href), instrumented);
  const engine = await import("data:text/javascript;base64," + Buffer.from(resolved).toString("base64"));
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  const digestMock = t.mock.method(crypto.subtle, "digest", async (algorithm, bytes) => {
    if (Buffer.from(bytes).includes("MLS 1.0 KeyPackage Reference")) throw new Error("reference digest failed");
    return digest(algorithm, bytes);
  });

  for (const postQuantum of [false, true]) {
    await assert.rejects(engine.generateMember(0, { postQuantum }), /reference digest failed/);
  }
  assert.equal(engine.captures.length, 2);
  for (const { keys, populated } of engine.captures) {
    assert.equal(populated, true);
    assert.equal(keys.length, 3);
    assert.ok(keys.every(bytes => bytes.every(byte => byte === 0)));
  }

  digestMock.mock.restore();
  const member = await engine.generateMember(0);
  t.after(() => member.destroy());
  assert.ok(engine.captures[2].keys.every(bytes => bytes.some(Boolean)));
  member.destroy();
  assert.ok(engine.captures[2].keys.every(bytes => bytes.every(byte => byte === 0)));
});

test("ML-KEM clears encapsulation randomness and HPKE shared secrets on success and failure", async () => {
  const url = new URL("../vendor/ts-mls-1.6.4.mjs", import.meta.url);
  let source = readFileSync(url, "utf8");
  const hooks = [
    ["const [ct, ss] = await this._prim.encap(pk, ekm);",
      'capture("ekm", ekm); if (fault === "encap") throw new Error("encap failure");'],
    ["return await this._keyScheduleS(mode, dh.sharedSecret, dh.enc, params);",
      'capture("sender", new Uint8Array(dh.sharedSecret));'],
    ["return await this._keyScheduleR(mode, sharedSecret, params);",
      'capture("recipient", new Uint8Array(sharedSecret));'],
    ["async _keySchedule(mode, sharedSecret, params) {", 'if (fault === "schedule") throw new Error("schedule failure");'],
  ];
  for (const [point, injection] of hooks) {
    assert.equal(source.split(point).length, 2);
    source = source.replace(point, point.startsWith("async ") ? point + injection : injection + point);
  }
  source = `export let fault;
    export function simulateFailure(value) { fault = value; }
    export const captured = [];
    function capture(stage, bytes) {
      captured.push({ stage, bytes, wasSet: bytes.some(value => value !== 0) });
    }
  ` + source;
  const vendor = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
  const suite = await vendor.getCiphersuiteImpl(
    vendor.getCiphersuiteFromName("MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65"));
  const keys = await suite.hpke.generateKeyPair();
  const plaintext = Uint8Array.of(1, 2, 3);
  const info = Uint8Array.of(4);
  const { enc, ct } = await suite.hpke.seal(keys.publicKey, plaintext, info);
  assert.deepEqual(await suite.hpke.open(keys.privateKey, enc, ct, info), plaintext);
  vendor.simulateFailure("encap");
  await assert.rejects(suite.hpke.seal(keys.publicKey, plaintext, info), /encap failure/);
  vendor.simulateFailure("schedule");
  await assert.rejects(suite.hpke.seal(keys.publicKey, plaintext, info), /schedule failure/);
  await assert.rejects(suite.hpke.open(keys.privateKey, enc, ct, info), /schedule failure/);
  assert.deepEqual(vendor.captured.map(({ stage }) => stage), [
    "ekm", "sender", "recipient", "ekm", "ekm", "sender", "recipient",
  ]);
  for (const { bytes, wasSet } of vendor.captured) {
    assert.equal(wasSet, true);
    assert.ok(bytes.length === 32 && bytes.every(value => value === 0));
  }
});

test("three MLS seats share a transcript and authenticate every sender", async () => {
  const members = await newMembers();
  const roster = publicRoster(members);
  const groupId = newId();
  const { group, welcome } = await createGroup(groupId, members[0], roster);
  const groups = [group, ...await Promise.all([1, 2].map(seat => joinGroup(groupId, members[seat], roster, welcome)))];
  members.forEach(member => member.destroy());

  try {
    assert.deepEqual(groups.map(g => g.epoch), ["1", "1", "1"]);
    assert.deepEqual(groups.map(g => g.groupId), [groupId, groupId, groupId]);
    assert.equal(new Set(groups.map(g => g.confirmedTranscriptHash)).size, 1);
    const confirmations = groups.map(g => g.epochConfirmation);
    assert.equal(new Set(confirmations).size, 1);
    assert.equal(Buffer.from(confirmations[0], "base64url").length, 32);

    // Check profile rejection without generating protected content.
    await assert.rejects(groups[1].decrypt(welcome, 0), /Invalid MLS message/);
    const applicationEnvelope = {
      groupId: Buffer.from(groupId, "base64url"), epoch: 1n, contentType: "application",
      authenticatedData: new Uint8Array(), encryptedSenderData: new Uint8Array(), ciphertext: new Uint8Array(),
    };
    for (const context of [
      { contentType: "proposal" }, { contentType: "commit" }, { epoch: 0n }, { epoch: 2n },
      { authenticatedData: Uint8Array.of(1) }, { groupId: Buffer.from(newId(), "base64url") },
    ]) {
      const packet = encodeMlsMessage({
        version: "mls10", wireformat: "mls_private_message", privateMessage: { ...applicationEnvelope, ...context },
      });
      await assert.rejects(groups[1].decrypt(Buffer.from(packet).toString("base64url"), 0), /Invalid MLS application context/);
    }

    const messages = await Promise.all(groups.map((g, seat) => g.encrypt(encodeText(`Sender ${seat}`))));
    for (const [seat, message] of messages.entries()) {
      assertApplicationWire(message, groupId);
      for (const [recipient, g] of groups.entries()) {
        if (recipient === seat) {
          await assert.rejects(g.decrypt(message));
          continue;
        }
        const opened = await g.decrypt(message);
        assert.equal(opened.role, seat);
        assert.deepEqual(opened.plaintext, encodeText(`Sender ${seat}`));
        await assert.rejects(g.decrypt(message));
      }
    }

    const [first, second] = await Promise.all([group.encrypt(encodeText("first")), group.encrypt(encodeText("second"))]);
    await assert.rejects(groups[1].decrypt(second, 2), /did not match the verified member/);
    assert.deepEqual((await groups[1].decrypt(second, 0)).plaintext, encodeText("second"));
    await assert.rejects(groups[1].decrypt(first, 2), /did not match the verified member/);
    assert.deepEqual((await groups[1].decrypt(first, 0)).plaintext, encodeText("first"));
    const damaged = Buffer.from(second, "base64url");
    damaged[damaged.length - 1] ^= 1;
    await assert.rejects(groups[2].decrypt(damaged.toString("base64url")));
    assert.deepEqual((await groups[2].decrypt(second)).plaintext, encodeText("second"));

    const skipped = [];
    // A relay window boundary can leave two full per-peer windows in an obsolete socket backlog.
    for (let generation = 0; generation <= 994; generation++) {
      skipped.push(await group.encrypt(encodeText(String(generation))));
    }
    assert.deepEqual((await groups[1].decrypt(skipped[480], 0)).plaintext, encodeText("480"));
    assert.equal(await groups[1].decrypt(skipped[0], 0), null);
    assert.deepEqual((await groups[1].decrypt(skipped[479], 0)).plaintext, encodeText("479"));
    await assert.rejects(groups[1].decrypt(skipped[994], 0), /generation too far/);
    assert.deepEqual((await groups[1].decrypt(skipped[481], 0)).plaintext, encodeText("481"));
  } finally {
    groups.forEach(g => g.destroy());
  }

  assert.equal(group.epochConfirmation, undefined);
  await assert.rejects(group.encrypt(encodeText("closed")), /closed/);
});

test("active MLS groups erase admission keys and keep the keys for traffic and renewals", async t => {
  const engineUrl = new URL("../src/mls-engine.js", import.meta.url);
  const source = readFileSync(engineUrl, "utf8");
  const makeGroup = "async function makeGroup(state, cs, ownRole, profile, seatCount) {";
  const encrypt = "const result = await createApplicationMessage(state, copy, cs);";
  assert.equal(source.split(makeGroup).length, 2);
  assert.equal(source.split(encrypt).length, 2);
  const instrumented = `export const admitted = [];
    export const applicationStates = [];
    function capture({ keySchedule, privatePath, signaturePrivateKey }) {
      const { senderDataSecret, ...unused } = keySchedule;
      const retired = [...Object.values(unused), ...Object.values(privatePath.privateKeys)];
      const active = [senderDataSecret, signaturePrivateKey];
      admitted.push({ retired, active, wereSet: [...retired, ...active].every(bytes => bytes.some(Boolean)) });
    }
  ` + source.replace(makeGroup, makeGroup + "\n capture(state);").replace(encrypt, "applicationStates.push(state);\n" + encrypt);
  const imports = ["../vendor/ts-mls-1.6.4.mjs", "./group-wire.js"];
  const resolved = imports.reduce((code, specifier) => code.replace(specifier, new URL(specifier, engineUrl).href), instrumented);
  const engine = await import("data:text/javascript;base64," + Buffer.from(resolved).toString("base64"));
  const members = await Promise.all([0, 1, 2].map(engine.generateMember));
  t.after(() => members.forEach(member => member.destroy()));
  const groupId = newId();
  const roster = publicRoster(members);
  const { group: sender, welcome } = await engine.createGroup(groupId, members[0], roster);
  t.after(() => sender.destroy());
  const receiver = await engine.joinGroup(groupId, members[1], roster, welcome);
  t.after(() => receiver.destroy());
  members[0].destroy();
  members[1].destroy();

  assert.equal(engine.admitted.length, 2);
  for (const { retired, active, wereSet } of engine.admitted) {
    assert.equal(wereSet, true);
    assert.equal(retired.length, 10);
    assert.ok(retired.every(bytes => bytes.every(byte => byte === 0)));
    assert.ok(active.every(bytes => bytes.some(Boolean)));
  }
  const plaintext = Buffer.from("Application traffic");
  const message = await sender.encrypt(plaintext);
  assert.equal(plaintext.toString(), "Application traffic");
  assert.deepEqual(await receiver.decrypt(message, 0), { role: 0, plaintext: new Uint8Array(plaintext) });
  await sender.decrypt(await receiver.encrypt(plaintext), 1);
  assert.equal(engine.applicationStates.length, 2);
  for (const [role, state] of engine.applicationStates.entries()) {
    assert.deepEqual(state.privatePath, { leafIndex: role });
    assert.deepEqual(Object.keys(state.keySchedule), ["senderDataSecret"]);
    assert.equal(state.keySchedule.senderDataSecret, engine.admitted[role].active[0]);
  }
  assert.equal(sender.epochConfirmation, receiver.epochConfirmation);
  const binding = Buffer.alloc(32, 5).toString("base64url");
  const signature = await receiver.signRenewal(binding, 10, 20);
  assert.equal(await sender.verifyRenewal(1, binding, 10, 20, signature), true);

  const sign = crypto.subtle.sign.bind(crypto.subtle);
  t.mock.method(crypto.subtle, "sign", (algorithm, key, data) => {
    if (algorithm === "HMAC" && Buffer.from(data).includes("face-to-face-text/mls-ready-confirmation/v1")) {
      throw new Error("epoch confirmation failed");
    }
    return sign(algorithm, key, data);
  });
  await assert.rejects(engine.joinGroup(groupId, members[2], roster, welcome), /epoch confirmation failed/);
  assert.equal(engine.admitted.length, 3);
  const failed = engine.admitted[2];
  assert.equal(failed.wereSet, true);
  assert.ok([...failed.retired, ...failed.active].every(bytes => bytes.every(byte => byte === 0)));

  sender.destroy();
  receiver.destroy();
  await Promise.resolve();
  assert.ok(engine.admitted.every(({ active }) => active.every(bytes => bytes.every(byte => byte === 0))));
});

test("signed admission and Welcome reject package substitutions, extra seats, wrong rooms and reuse", async () => {
  const members = await newMembers();
  const replacement = await generateMember(2);
  const roster = publicRoster(members);
  const bytes = encodeText("canonical admission");
  const signature = await members[2].sign(bytes);
  assert.equal(await verifyMember(roster[2], bytes, signature), true);
  assert.equal(await verifyMember(roster[1], bytes, signature), false);
  assert.equal(await verifyMember(roster[2], encodeText("different admission"), signature), false);

  const groupId = newId();
  const substitutes = [...roster.slice(0, 2), { ...roster[2], keyPackage: replacement.keyPackage }];
  const [packageWithDuplicateKey] = decodeMlsMessage(Buffer.from(roster[2].keyPackage, "base64url"), 0);
  packageWithDuplicateKey.keyPackage.initKey = packageWithDuplicateKey.keyPackage.leafNode.hpkePublicKey;
  const duplicate = { ...roster[2], keyPackage: Buffer.from(encodeMlsMessage(packageWithDuplicateKey)).toString("base64url") };
  await assert.rejects(createGroup(groupId, members[0], [...roster.slice(0, 2), duplicate]), /KeyPackage encryption keys/);
  const changesReference = [...roster.slice(0, 2), { ...roster[2], keyPackageRef: replacement.keyPackageRef }];
  await assert.rejects(createGroup(groupId, members[0], substitutes), /KeyPackage/);
  await assert.rejects(createGroup(groupId, members[0], changesReference), /KeyPackage/);
  await assert.rejects(createGroup(groupId, members[0], [...roster, replacement]), /roster/);

  const { group, welcome } = await createGroup(groupId, members[0], roster);
  await assert.rejects(createGroup(groupId, members[0], roster), /used local MLS KeyPackage/);
  await assert.rejects(joinGroup(groupId, replacement, roster, welcome), /local MLS KeyPackage/);
  await assert.rejects(joinGroup(groupId, replacement, [...roster.slice(0, 2), replacement], welcome), /approved recipients/);
  await assert.rejects(joinGroup(newId(), members[1], roster, welcome), /group context/);
  await assert.rejects(joinGroup(groupId, members[1], roster, welcome), /used local MLS KeyPackage/);
  const withTrailing = Buffer.concat([Buffer.from(welcome, "base64url"), Buffer.from([0])]).toString("base64url");
  await assert.rejects(joinGroup(groupId, members[2], roster, withTrailing), /Invalid MLS message/);
  await assert.rejects(joinGroup(groupId, members[2], roster, welcome), /used local MLS KeyPackage/);

  group.destroy();
  members.forEach(member => member.destroy());
  replacement.destroy();
});

test("KeyPackage admission uses the relay time across devices with skewed wall clocks", async t => {
  const relayTime = Date.now();
  const offsets = [5 * 60_000, -3 * 60_000, 7 * 60_000];
  let seat = 0;
  t.mock.method(Date, "now", () => relayTime + offsets[seat]);
  const clock = { now: () => relayTime };
  const members = [];
  const groups = [];
  t.after(() => {
    members.forEach(member => member.destroy());
    groups.forEach(group => group.destroy());
  });
  for (seat = 0; seat < offsets.length; seat++) {
    members.push(await generateMember(seat, clock));
  }
  const roster = publicRoster(members);
  const groupId = newId();
  const expired = { now: () => relayTime + 301_000 };
  seat = 0;
  await assert.rejects(createGroup(groupId, members[0], roster, expired), /KeyPackage/);
  const { group, welcome } = await createGroup(groupId, members[0], roster, clock);
  groups.push(group);
  seat = 1;
  await assert.rejects(joinGroup(groupId, members[1], roster, welcome, expired), /KeyPackage/);
  groups.push(await joinGroup(groupId, members[1], roster, welcome, clock));
  seat = 2;
  groups.push(await joinGroup(groupId, members[2], roster, welcome, clock));
  assert.equal(new Set(groups.map(group => group.confirmedTranscriptHash)).size, 1);
});

test("group admission rejects a join result without the expected private path", async t => {
  const engineUrl = new URL("../src/mls-engine.js", import.meta.url);
  const vendor = new URL("../vendor/ts-mls-1.6.4.mjs", engineUrl).href;
  const source = readFileSync(engineUrl, "utf8");
  const moduleUrl = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
  // Model an incomplete but otherwise authenticated join result at the app boundary.
  const substitute = moduleUrl(`
    export * from ${JSON.stringify(vendor)};
    import { joinGroupWithExtensions as join } from ${JSON.stringify(vendor)};
    export async function joinGroupWithExtensions(...args) {
      const result = await join(...args);
      result[0].privatePath.privateKeys[3].fill(0);
      delete result[0].privatePath.privateKeys[3];
      return result;
    }
  `);
  const engine = await import(moduleUrl(source
    .replace("../vendor/ts-mls-1.6.4.mjs", substitute)
    .replace("./group-wire.js", new URL("./group-wire.js", engineUrl).href)));
  const members = await Promise.all([0, 1, 2].map(engine.generateMember));
  t.after(() => members.forEach(member => member.destroy()));

  const groupId = newId();
  const roster = publicRoster(members);
  const { group, welcome } = await engine.createGroup(groupId, members[0], roster);
  t.after(() => group.destroy());
  for (const role of [1, 2]) {
    await assert.rejects(engine.joinGroup(groupId, members[role], roster, welcome), /Incomplete MLS private path/);
  }
});

test("skipped MLS keys expire independently during idle time, before another frame arrives", async t => {
  const engineUrl = new URL("../src/mls-engine.js", import.meta.url);
  const source = readFileSync(engineUrl, "utf8");
  const afterReceive = "state = { ...state, secretTree: result.tree };";
  assert.equal(source.split(afterReceive).length, 2);
  const instrumented = "export let skippedKeys;\n" + source.replace(afterReceive,
    afterReceive + "\n skippedKeys = state.secretTree[0].application.unusedGenerations;");
  const imports = ["../vendor/ts-mls-1.6.4.mjs", "./group-wire.js"];
  const resolved = imports.reduce((code, specifier) => code.replace(specifier, new URL(specifier, engineUrl).href), instrumented);
  const engine = await import("data:text/javascript;base64," + Buffer.from(resolved).toString("base64"));

  let monotonic = 0;
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.now() });
  t.mock.method(performance, "now", () => monotonic);
  const advance = async milliseconds => {
    monotonic += milliseconds;
    t.mock.timers.tick(milliseconds);
    await Promise.resolve();
  };
  const members = await Promise.all([0, 1, 2].map(engine.generateMember));
  t.after(() => members.forEach(member => member.destroy()));
  const roster = publicRoster(members);
  const groupId = newId();
  const { group: sender, welcome } = await engine.createGroup(groupId, members[0], roster);
  t.after(() => sender.destroy());
  const recipient = await engine.joinGroup(groupId, members[1], roster, welcome);
  t.after(() => recipient.destroy());
  const messages = [];
  for (const text of ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"]) {
    messages.push(await sender.encrypt(encodeText(text)));
  }

  assert.deepEqual((await recipient.decrypt(messages[1], 0)).plaintext, encodeText("second"));
  const older = engine.skippedKeys[0];
  assert.ok(older.key.some(byte => byte !== 0));
  await advance(20_000);
  assert.deepEqual((await recipient.decrypt(messages[3], 0)).plaintext, encodeText("fourth"));
  const newer = engine.skippedKeys[2];
  assert.ok(newer.key.some(byte => byte !== 0));

  await advance(10_000);
  assert.equal(engine.skippedKeys[0], undefined);
  assert.ok(older.key.every(byte => byte === 0));
  assert.ok(older.baseNonce.every(byte => byte === 0));
  assert.equal(engine.skippedKeys[2], newer);
  assert.equal(await recipient.decrypt(messages[0], 0), null);
  assert.deepEqual((await recipient.decrypt(messages[2], 0)).plaintext, encodeText("third"));
  assert.deepEqual((await recipient.decrypt(messages[4], 0)).plaintext, encodeText("fifth"));

  // A suspended timer and monotonic clock must not let an expired key be used after wake.
  assert.deepEqual((await recipient.decrypt(messages[6], 0)).plaintext, encodeText("seventh"));
  const beforeSleep = engine.skippedKeys[5];
  t.mock.timers.setTime(Date.now() + 30_000);
  assert.equal(await recipient.decrypt(messages[5], 0), null);
  assert.ok(beforeSleep.key.every(byte => byte === 0));

  // Moving the wall clock back must not extend a key's monotonic lifetime.
  assert.deepEqual((await recipient.decrypt(messages[8], 0)).plaintext, encodeText("ninth"));
  const beforeRollback = engine.skippedKeys[7];
  monotonic += 30_000;
  t.mock.timers.setTime(Date.now() - 60_000);
  assert.equal(await recipient.decrypt(messages[7], 0), null);
  assert.ok(beforeRollback.key.every(byte => byte === 0));
});

for (const seatCount of [2, 3]) {
  test(`post-quantum MLS authenticates the ${seatCount}-seat roster and encrypts at the application limit`, async t => {
    const options = { postQuantum: true };
    const roles = [0, 1, 2].slice(0, seatCount);
    const members = await Promise.all(roles.map(role => generateMember(role, options)));
    const groups = [];
    t.after(() => {
      members.forEach(member => member.destroy());
      groups.forEach(group => group.destroy());
    });
    const roster = publicRoster(members);
    const suite = "MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65";
    const allEncryptionKeys = [];
    for (const member of roster) {
      const wire = Buffer.from(member.keyPackage, "base64url");
      assert.equal(wire.readUInt16BE(6), 0x0021);
      const [{ keyPackage }] = decodeMlsMessage(wire, 0);
      assert.equal(keyPackage.cipherSuite, suite);
      assert.deepEqual(keyPackage.leafNode.capabilities.ciphersuites, [suite]);
      assert.equal(keyPackage.initKey.length, 1184);
      assert.equal(keyPackage.leafNode.hpkePublicKey.length, 1184);
      assert.equal(keyPackage.leafNode.signaturePublicKey.length, 1952);
      assert.equal(keyPackage.leafNode.signature.length, 3309);
      assert.equal(keyPackage.signature.length, 3309);
      assert.equal(Buffer.from(member.keyPackageRef, "base64url").length, 48);
      allEncryptionKeys.push(keyPackage.initKey, keyPackage.leafNode.hpkePublicKey);
    }
    assert.equal(new Set(allEncryptionKeys.map(key => Buffer.from(key).toString("base64url"))).size, seatCount * 2);

    const groupId = newId();
    const now = Date.now();
    const admission = admissionBytes({
      version: postQuantumGroupProtocolVersion, id: groupId, nonce: newId(),
      expiresAt: now + 120_000, groupExpiresAt: now + 1_800_000,
      members: roster.map(member => ({ ...member, name: "Participant " + member.role })),
    });
    if (seatCount === 3) assert.ok(admission.length > 32 * 1024);
    const signature = await members[1].sign(admission);
    assert.equal(Buffer.from(signature, "base64url").length, 3309);
    assert.equal(await verifyMember(roster[1], admission, signature, options), true);
    assert.equal(await verifyMember(roster[0], admission, signature, options), false);
    assert.equal(await verifyMember(roster[1], admission, signature), false);

    const legacyGuest = await generateMember(1);
    t.after(() => legacyGuest.destroy());
    const mixedRoster = publicRoster([members[0], legacyGuest, ...members.slice(2)]);
    await assert.rejects(createGroup(groupId, members[0], mixedRoster, options), /KeyPackage/);
    await assert.rejects(createGroup(groupId, members[0], roster), /MLS byte string/);
    const { group, welcome } = await createGroup(groupId, members[0], roster, options);
    groups.push(group);
    const [{ welcome: parsedWelcome }] = decodeMlsMessage(Buffer.from(welcome, "base64url"), 0);
    assert.equal(parsedWelcome.cipherSuite, suite);
    assert.equal(parsedWelcome.secrets.length, seatCount - 1);
    assert.ok(parsedWelcome.secrets.every(({ encryptedGroupSecrets }) =>
      encryptedGroupSecrets.kemOutput.length === 1088));
    for (const role of roles.slice(1)) {
      groups.push(await joinGroup(groupId, members[role], roster, welcome, options));
    }
    for (const peer of groups) {
      assert.equal(peer.postQuantum, true);
      assert.equal(peer.epoch, "1");
      assert.equal(peer.epochConfirmation, group.epochConfirmation);
      assert.equal(peer.confirmedTranscriptHash, group.confirmedTranscriptHash);
      assert.deepEqual(peer.signingKeys, roster.map(member => member.signingKey));
    }
    assert.equal(Buffer.from(group.epochConfirmation, "base64url").length, 32);
    assert.equal(Buffer.from(group.confirmedTranscriptHash, "base64url").length, 48);

    const binding = Buffer.alloc(48, 5).toString("base64url");
    const renewal = await groups[1].signRenewal(binding, 10, 20);
    assert.equal(Buffer.from(renewal, "base64url").length, 3309);
    assert.equal(await group.verifyRenewal(1, binding, 10, 20, renewal), true);
    assert.equal(await group.verifyRenewal(1, binding, 10, 21, renewal), false);
    assert.equal(await group.verifyRenewal(0, binding, 10, 20, renewal), false);

    for (const [role, sender] of groups.entries()) {
      const plaintext = new Uint8Array(24 * 1024).fill(role + 1);
      const wire = await sender.encrypt(plaintext);
      assertApplicationWire(wire, groupId);
      for (const [recipient, peer] of groups.entries()) {
        if (recipient === role) continue;
        assert.deepEqual(await peer.decrypt(wire, role), { role, plaintext });
        assert.equal(await peer.decrypt(wire, role), null);
      }
    }
  });
}
