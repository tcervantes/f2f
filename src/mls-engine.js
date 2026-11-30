import {
  createApplicationMessage, createCommit, createGroup as createMlsGroup, decodeMlsMessage,
  defaultClientConfig, emptyPskIndex, encodeMlsMessage, generateKeyPackage, getCiphersuiteFromName,
  getCiphersuiteImpl, joinGroupWithExtensions, makeKeyPackageRef, unprotectPrivateMessage,
  UnavailableGenerationError, verifyKeyPackage, verifyLeafNodeSignatureKeyPackage,
} from "../vendor/ts-mls-1.6.4.mjs";
import {
  approvalSigningBytes, encode as encodeRecord, encoded, groupProtocolVersion, postQuantumGroupProtocolVersion, renewalBytes,
} from "./group-wire.js";

const classical = Object.freeze({
  suite: "MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519",
  hashSize: 32, kemPublicSize: 32, kemPrivateSize: 32, kemOutputSize: 32, signingKeySize: 32, signatureSize: 64,
  maxKeyPackage: 2048, maxWelcome: 8192, maxAdmission: 32 * 1024, groupProtocol: groupProtocolVersion,
});
const postQuantumProfile = Object.freeze({
  suite: "MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65",
  hashSize: 48, kemPublicSize: 1184, kemPrivateSize: 64, kemOutputSize: 1088, signingKeySize: 1952, signatureSize: 3309,
  maxKeyPackage: 12 * 1024, maxWelcome: 32 * 1024, maxAdmission: 64 * 1024, groupProtocol: postQuantumGroupProtocolVersion,
});
const roles = [0, 1, 2];
const textEncoder = new TextEncoder();
const identities = roles.map(role => encode(textEncoder.encode(`face-to-face-text/group/v1 seat ${role}`)));
const members = new WeakMap();
const maxApplication = 24 * 1024;
const maxWire = 32 * 1024;
const activeEpoch = 1n;
const skippedKeyLifetime = 30_000;
const implementations = new Map();
let postQuantumSupport;

function profileFor(postQuantum) {
  return postQuantum ? postQuantumProfile : classical;
}

function implementation(profile) {
  if (!implementations.has(profile)) {
    implementations.set(profile, getCiphersuiteImpl(getCiphersuiteFromName(profile.suite)).catch(error => {
      implementations.delete(profile);
      throw error;
    }));
  }
  return implementations.get(profile);
}

function capabilitiesFor(profile) {
  return { versions: ["mls10"], ciphersuites: [profile.suite], extensions: [], proposals: [], credentials: ["basic"] };
}

function matchesCapabilities(capabilities, profile) {
  return Object.entries(capabilitiesFor(profile)).every(([name, expected]) => {
    const actual = capabilities[name];
    return actual.length === expected.length && expected.every((item, index) => actual[index] === item);
  });
}

function encode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function keyPackageReference(keyPackage, hash) {
  const reference = await makeKeyPackageRef(keyPackage, hash);
  try {
    return encode(reference);
  } finally {
    wipe(reference);
  }
}

function decode(value, maximum, exact = false) {
  if (typeof value !== "string" || value.length > Math.ceil(maximum * 4 / 3) || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("Invalid MLS byte string");
  }
  const bytes = Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0));
  if (bytes.length > maximum || (exact && bytes.length !== maximum) || encode(bytes) !== value) {
    throw new Error("Invalid MLS byte string");
  }
  return bytes;
}

function readMessage(value, format, maximum) {
  const bytes = decode(value, maximum);
  const result = decodeMlsMessage(bytes, 0);
  if (!result || result[1] !== bytes.length || result[0].version !== "mls10" || result[0].wireformat !== format) {
    throw new Error("Invalid MLS message");
  }
  return result[0];
}

function writeMessage(format, field, message) {
  return encode(encodeMlsMessage({ version: "mls10", wireformat: format, [field]: message }));
}

function credentialRole(credential) {
  if (credential.credentialType !== "basic" || credential.identity.length > 64) return -1;
  return identities.indexOf(encode(credential.identity));
}

function signContent(bytes, profile) {
  if (!(bytes instanceof Uint8Array) || bytes.length > profile.maxAdmission) throw new Error("Invalid admission record");
  return approvalSigningBytes(bytes);
}

export async function generateMember(role, { now = Date.now, postQuantum = false } = {}) {
  if (!roles.includes(role)) throw new Error("Invalid MLS seat");
  const profile = profileFor(postQuantum);
  const cs = await implementation(profile);
  const timestamp = BigInt(Math.floor(now() / 1000));
  const credential = { credentialType: "basic", identity: decode(identities[role], 64) };
  const { publicPackage, privatePackage } = await generateKeyPackage(
    credential, capabilitiesFor(profile), { notBefore: timestamp - 120n, notAfter: timestamp + 300n }, [], cs,
  );
  try {
    const member = Object.freeze({
      role,
      signingKey: encode(publicPackage.leafNode.signaturePublicKey),
      keyPackage: writeMessage("mls_key_package", "keyPackage", publicPackage),
      keyPackageRef: await keyPackageReference(publicPackage, cs.hash),
      async sign(bytes) {
        if (!members.has(member)) throw new Error("MLS credential is closed");
        const content = signContent(bytes, profile);
        try {
          return encode(await cs.signature.sign(privatePackage.signaturePrivateKey, content));
        } finally {
          wipe(content);
        }
      },
      destroy() {
        members.delete(member);
        wipe(privatePackage);
      },
    });
    members.set(member, { publicPackage, privatePackage, consumed: false });
    return member;
  } catch (error) {
    wipe(privatePackage);
    throw error;
  }
}

export function supportsPostQuantum() {
  postQuantumSupport ??= (async () => {
    // Distinguish an unsupported cryptographic primitive from a failed self-test.
    const browserCrypto = globalThis.crypto;
    if (!browserCrypto?.subtle || typeof browserCrypto.getRandomValues !== "function") return false;
    const options = { postQuantum: true };
    const roster = [];
    let sender;
    let receiver;
    let opened;
    try {
      roster.push(await generateMember(0, options));
      roster.push(await generateMember(1, options));
      const id = encode(crypto.getRandomValues(new Uint8Array(16)));
      const created = await createGroup(id, roster[0], roster, options);
      sender = created.group;
      receiver = await joinGroup(id, roster[1], roster, created.welcome, options);
      opened = await receiver.decrypt(await sender.encrypt(Uint8Array.of(1)), 0);
      if (opened?.plaintext.length !== 1 || opened.plaintext[0] !== 1
        || sender.epochConfirmation !== receiver.epochConfirmation) {
        throw new Error("Post-quantum MLS self-test failed");
      }
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotSupportedError") return false;
      throw error;
    } finally {
      opened?.plaintext.fill(0);
      sender?.destroy();
      receiver?.destroy();
      for (const member of roster) member.destroy();
    }
  })().catch(error => {
    postQuantumSupport = undefined;
    throw error;
  });
  return postQuantumSupport;
}

export async function verifyMember(member, bytes, signature, { postQuantum = false } = {}) {
  let content;
  try {
    const profile = profileFor(postQuantum);
    const cs = await implementation(profile);
    const signingKey = decode(member.signingKey, profile.signingKeySize, true);
    const proof = decode(signature, profile.signatureSize, true);
    content = signContent(bytes, profile);
    return await cs.signature.verify(signingKey, content, proof);
  } catch {
    return false;
  } finally {
    wipe(content);
  }
}

async function validateRoster(roster, cs, profile, now) {
  if (!Array.isArray(roster) || ![2, 3].includes(roster.length) ||
    roles.slice(0, roster.length).some(role => roster[role]?.role !== role)) {
    throw new Error("Invalid MLS roster");
  }
  const signingKeys = new Set(roster.map(member => member.signingKey));
  if (signingKeys.size !== roster.length) {
    throw new Error("Invalid MLS roster");
  }
  const packages = [];
  const encryptionKeys = new Set();
  const timestamp = BigInt(Math.floor(now() / 1000));
  for (const member of roster) {
    const { keyPackage: kp } = readMessage(member.keyPackage, "mls_key_package", profile.maxKeyPackage);
    const leaf = kp.leafNode;
    const initKey = encode(kp.initKey);
    const leafKey = encode(leaf.hpkePublicKey);
    if (leaf.leafNodeSource !== "key_package" || kp.initKey.length !== profile.kemPublicSize ||
        leaf.hpkePublicKey.length !== profile.kemPublicSize || initKey === leafKey ||
        encryptionKeys.has(initKey) || encryptionKeys.has(leafKey) ||
        signingKeys.has(initKey) || signingKeys.has(leafKey)) {
      throw new Error("Invalid MLS KeyPackage encryption keys");
    }
    const { notBefore, notAfter } = leaf.lifetime;
    if (kp.version !== "mls10" || kp.cipherSuite !== profile.suite || kp.extensions.length || leaf.extensions.length ||
      !matchesCapabilities(leaf.capabilities, profile) || leaf.signaturePublicKey.length !== profile.signingKeySize ||
      leaf.signature.length !== profile.signatureSize || kp.signature.length !== profile.signatureSize ||
      credentialRole(leaf.credential) !== member.role || encode(leaf.signaturePublicKey) !== member.signingKey ||
      await keyPackageReference(kp, cs.hash) !== member.keyPackageRef || notBefore > timestamp || notAfter < timestamp ||
      notAfter - notBefore > 420n || !await verifyKeyPackage(kp, cs.signature) ||
      !await verifyLeafNodeSignatureKeyPackage(leaf, cs.signature)) {
      throw new Error("MLS KeyPackage does not match the authorized seat");
    }
    encryptionKeys.add(initKey);
    encryptionKeys.add(leafKey);
    packages.push(kp);
  }
  return packages;
}

function configFor(packages, now) {
  return {
    ...defaultClientConfig,
    // A receiver can discard up to two adjacent 240-frame relay windows from one peer on reconnect.
    keyRetentionConfig: { retainKeysForGenerations: 16, retainKeysForEpochs: 0, maximumForwardRatchetSteps: 512 },
    lifetimeConfig: { maximumTotalLifetime: 420n, validateLifetimeOnReceive: true, now },
    authService: {
      async validateCredential(credential, key) {
        const expected = packages[credentialRole(credential)]?.leafNode.signaturePublicKey;
        return expected !== undefined && encode(key) === encode(expected);
      },
    },
  };
}

function takePackage(local, roster, allowed) {
  const entry = members.get(local);
  const expected = roster[local?.role];
  if (!entry || entry.consumed || !allowed.includes(local.role) || !expected ||
    expected.signingKey !== local.signingKey || expected.keyPackageRef !== local.keyPackageRef ||
    expected.keyPackage !== local.keyPackage) {
    throw new Error("Invalid or used local MLS KeyPackage");
  }
  entry.consumed = true;
  const privatePackage = Object.fromEntries(Object.entries(entry.privatePackage).map(([key, value]) => [key, value.slice()]));
  entry.privatePackage.initPrivateKey.fill(0);
  entry.privatePackage.hpkePrivateKey.fill(0);
  return { publicPackage: entry.publicPackage, privatePackage };
}

function wipe(value, retained) {
  if (value instanceof Uint8Array) {
    if (!retained?.has(value)) value.fill(0);
  } else if (value instanceof Map) {
    for (const item of value.values()) wipe(item, retained);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) wipe(item, retained);
  }
}

function secrets(state) {
  return [state.signaturePrivateKey, state.keySchedule, state.secretTree, state.privatePath.privateKeys];
}

function collectBytes(value, result) {
  if (value instanceof Uint8Array) result.add(value);
  else if (value instanceof Map) {
    for (const item of value.values()) collectBytes(item, result);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectBytes(item, result);
  }
}

function validateState(state, groupId, packages, ownRole, profile) {
  const group = state.groupContext;
  if (group.version !== "mls10" || group.cipherSuite !== profile.suite || group.epoch !== activeEpoch ||
    encode(group.groupId) !== groupId || group.treeHash.length !== profile.hashSize ||
    group.confirmedTranscriptHash.length !== profile.hashSize ||
    group.extensions.length || state.groupActiveState.kind !== "active" ||
    state.privatePath.leafIndex !== ownRole) {
    throw new Error("Unexpected MLS group context");
  }
  // A forced UpdatePath from seat 0 fills the parents on its direct path.
  const tree = state.ratchetTree;
  const threeSeats = packages.length === 3;
  const parentNodes = threeSeats ? [1, 3] : [1];
  if (tree.length !== (threeSeats ? 7 : 3) || tree[5] !== undefined || tree[6] !== undefined || !parentNodes.every(index => {
    const node = tree[index];
    return node?.nodeType === "parent" && node.parent.unmergedLeaves.length === 0 &&
      node.parent.hpkePublicKey.length === profile.kemPublicSize;
  })) throw new Error("Unexpected MLS ratchet tree shape");
  const requiredKeys = ownRole === 2 ? [2 * ownRole, 3] : [2 * ownRole, ...parentNodes];
  // The vendor serializes an ML-KEM private key as the two 32-byte generation seeds.
  const privateKeys = state.privatePath.privateKeys;
  if (Object.keys(privateKeys).length !== requiredKeys.length ||
    !requiredKeys.every(index => Object.hasOwn(privateKeys, index) && privateKeys[index].length === profile.kemPrivateSize)) {
    throw new Error("Incomplete MLS private path for the approved seat");
  }
  if (!packages.every(({ leafNode: authorized }, role) => {
    const node = tree[2 * role];
    if (node?.nodeType !== "leaf") return false;
    const { leaf } = node;
    return credentialRole(leaf.credential) === role && leaf.extensions.length === 0 &&
      matchesCapabilities(leaf.capabilities, profile) && leaf.hpkePublicKey.length === profile.kemPublicSize &&
      leaf.signature.length === profile.signatureSize &&
      encode(leaf.signaturePublicKey) === encode(authorized.signaturePublicKey) &&
      (role === 0
        ? leaf.leafNodeSource === "commit" && encode(leaf.hpkePublicKey) !== encode(authorized.hpkePublicKey)
        : leaf.leafNodeSource === "key_package" && encode(leaf.hpkePublicKey) === encode(authorized.hpkePublicKey) &&
          encode(leaf.signature) === encode(authorized.signature));
  })) throw new Error("MLS group does not contain the approved roster");

  const packageKeys = new Set(packages.flatMap(kp => [
    encode(kp.initKey), encode(kp.leafNode.hpkePublicKey), encode(kp.leafNode.signaturePublicKey),
  ]));
  const freshKeys = [tree[0].leaf.hpkePublicKey, ...parentNodes.map(index => tree[index].parent.hpkePublicKey)].map(encode);
  if (new Set(freshKeys).size !== freshKeys.length || freshKeys.some(key => packageKeys.has(key))) {
    throw new Error("MLS UpdatePath reused a KeyPackage or tree encryption key");
  }
}

export async function createGroup(groupId, localMember, roster, { now = Date.now, postQuantum = false } = {}) {
  const groupBytes = decode(groupId, 16, true);
  const profile = profileFor(postQuantum);
  const cs = await implementation(profile);
  const packages = await validateRoster(roster, cs, profile, now);
  const { publicPackage, privatePackage } = takePackage(localMember, roster, [0]);
  let initial;
  let current;
  try {
    initial = await createMlsGroup(groupBytes, publicPackage, privatePackage, [], cs, configFor(packages, now));
    const { newState, welcome, consumed } = await createCommit({ state: initial, cipherSuite: cs }, {
      forceUpdatePath: true,
      ratchetTreeExtension: true,
      extraProposals: packages.slice(1).map(keyPackage => ({ proposalType: "add", add: { keyPackage } })),
    });
    // This fixed-roster profile rejects every message outside epoch 1.
    current = { ...newState, historicalReceiverData: new Map() };
    wipe(consumed);
    validateState(current, groupId, packages, 0, profile);
    return {
      group: await makeGroup(current, cs, 0, profile, packages.length),
      welcome: writeMessage("mls_welcome", "welcome", welcome),
    };
  } catch (error) {
    if (current) wipe(secrets(current));
    wipe(privatePackage);
    throw error;
  } finally {
    if (initial) {
      const retained = new Set();
      if (current) collectBytes(secrets(current), retained);
      wipe(secrets(initial), retained);
    }
    privatePackage.initPrivateKey.fill(0);
  }
}

export async function joinGroup(groupId, localMember, roster, encodedWelcome, { now = Date.now, postQuantum = false } = {}) {
  decode(groupId, 16, true);
  const profile = profileFor(postQuantum);
  const cs = await implementation(profile);
  const packages = await validateRoster(roster, cs, profile, now);
  const recipients = roles.slice(1, packages.length);
  const { publicPackage, privatePackage } = takePackage(localMember, roster, recipients);
  let state;
  try {
    const { welcome } = readMessage(encodedWelcome, "mls_welcome", profile.maxWelcome);
    if (welcome.cipherSuite !== profile.suite || welcome.secrets.length !== recipients.length ||
      welcome.secrets.some(item => item.encryptedGroupSecrets.kemOutput.length !== profile.kemOutputSize) ||
      !recipients.every(role => welcome.secrets.some(item => encode(item.newMember) === roster[role].keyPackageRef))) {
      throw new Error("MLS Welcome does not match the approved recipients");
    }
    const [joined, extensions, signer] = await joinGroupWithExtensions(
      welcome, publicPackage, privatePackage, emptyPskIndex, cs, undefined, undefined, configFor(packages, now),
    );
    state = joined;
    if (signer !== 0 || extensions.length !== 1 || extensions[0].extensionType !== "ratchet_tree") {
      throw new Error("Unexpected MLS Welcome signer or extensions");
    }
    validateState(state, groupId, packages, localMember.role, profile);
    return await makeGroup(state, cs, localMember.role, profile, packages.length);
  } catch (error) {
    if (state) wipe(secrets(state));
    wipe(privatePackage);
    throw error;
  } finally {
    privatePackage.initPrivateKey.fill(0);
  }
}

async function makeGroup(state, cs, ownRole, profile, seatCount) {
  const groupRoles = roles.slice(0, seatCount);
  const { groupId: groupBytes, epoch, confirmedTranscriptHash } = state.groupContext;
  const groupId = encode(groupBytes);
  const { senderDataSecret, epochAuthenticator } = state.keySchedule;
  // Admission validates the private path; this fixed epoch accepts only application messages.
  wipe(state.keySchedule, new Set([senderDataSecret, epochAuthenticator]));
  wipe(state.privatePath.privateKeys);
  state = {
    ...state,
    keySchedule: { senderDataSecret },
    privatePath: { leafIndex: state.privatePath.leafIndex },
  };
  let epochConfirmation;
  let confirmation;
  try {
    confirmation = await cs.hash.mac(epochAuthenticator, encodeRecord([
      "face-to-face-text/mls-ready-confirmation/v1", groupId, String(epoch), encode(confirmedTranscriptHash),
    ]));
    epochConfirmation = encode(confirmation.subarray(0, 32));
  } finally {
    wipe(confirmation);
    wipe(epochAuthenticator);
  }
  const signingKeys = Object.freeze(groupRoles.map(role => encode(state.ratchetTree[2 * role].leaf.signaturePublicKey)));
  let closed = false;
  let queued = Promise.resolve();
  let skippedKeyTimer;
  // Deadlines are receiver-local and never refreshed by traffic or a room renewal.
  // The MLS engine carries the same key objects forward until they are used or evicted.
  const skippedKeyDeadlines = new WeakMap();
  const readClocks = () => ({ wall: Date.now(), monotonic: performance.now() });

  function expireSkippedKeys() {
    clearTimeout(skippedKeyTimer);
    skippedKeyTimer = undefined;

    const now = readClocks();
    let next = Infinity;
    for (const node of state.secretTree) {
      const skipped = node.application.unusedGenerations;
      for (const [generation, material] of Object.entries(skipped)) {
        let deadline = skippedKeyDeadlines.get(material);
        if (!deadline) {
          deadline = { wall: now.wall + skippedKeyLifetime, monotonic: now.monotonic + skippedKeyLifetime };
          skippedKeyDeadlines.set(material, deadline);
        }
        // The wall clock accounts for sleep on platforms with a paused monotonic clock.
        const remaining = Math.min(deadline.wall - now.wall, deadline.monotonic - now.monotonic);
        if (remaining <= 0) {
          wipe(material);
          delete skipped[generation];
        } else {
          next = Math.min(next, remaining);
        }
      }
    }
    if (next < Infinity) {
      skippedKeyTimer = setTimeout(() => {
        // A receive operation may be borrowing a cached key for Web Crypto.
        // Retire it via the same queue so it cannot be wiped mid-operation.
        void serial(expireSkippedKeys).catch(() => {});
      }, Math.ceil(next));
    }
  }

  function renewalRecord(role, binding, previous, next) {
    if (!groupRoles.includes(role) || !encoded(binding, profile.hashSize) || !Number.isSafeInteger(previous) ||
      previous <= 0 || !Number.isSafeInteger(next) || next <= previous) {
      throw new Error("Invalid group renewal record");
    }
    return renewalBytes(groupId, binding, String(epoch), role, previous, next, profile.groupProtocol);
  }

  function serial(operation) {
    const next = queued.then(() => {
      if (closed) throw new Error("MLS group is closed");
      return operation();
    });
    queued = next.catch(() => {});
    return next;
  }

  return Object.freeze({
    groupId,
    postQuantum: profile === postQuantumProfile,
    epoch: String(epoch),
    signingKeys,
    confirmedTranscriptHash: encode(confirmedTranscriptHash),
    get epochConfirmation() { return epochConfirmation; },
    signRenewal(binding, previous, next) {
      return serial(async () => encode(await cs.signature.sign(
        state.signaturePrivateKey, renewalRecord(ownRole, binding, previous, next),
      )));
    },
    verifyRenewal(role, binding, previous, next, signature) {
      return serial(async () => {
        if (!groupRoles.includes(role) || !encoded(signature, profile.signatureSize)) return false;
        return cs.signature.verify(state.ratchetTree[2 * role].leaf.signaturePublicKey,
          renewalRecord(role, binding, previous, next), decode(signature, profile.signatureSize, true));
      });
    },
    async encrypt(plaintext) {
      if (!(plaintext instanceof Uint8Array) || plaintext.length > maxApplication) throw new Error("Invalid MLS application data");
      const copy = new Uint8Array(plaintext);
      return serial(async () => {
        const result = await createApplicationMessage(state, copy, cs);
        state = result.newState;
        wipe(result.consumed);
        if (closed) throw new Error("MLS group is closed");
        return writeMessage("mls_private_message", "privateMessage", result.privateMessage);
      }).finally(() => wipe(copy));
    },
    decrypt(wire, expectedRole) {
      return serial(async () => {
        if (expectedRole !== undefined && (!groupRoles.includes(expectedRole) || expectedRole === ownRole)) {
          throw new Error("Invalid MLS sender or application data");
        }
        const { privateMessage } = readMessage(wire, "mls_private_message", maxWire);
        if (privateMessage.contentType !== "application" || privateMessage.epoch !== activeEpoch ||
          encode(privateMessage.groupId) !== groupId || privateMessage.authenticatedData.length !== 0) {
          throw new Error("Invalid MLS application context");
        }
        expireSkippedKeys();
        let result;
        try {
          result = await unprotectPrivateMessage(
            state.keySchedule.senderDataSecret, privateMessage, state.secretTree, state.ratchetTree, state.groupContext,
            state.clientConfig.keyRetentionConfig, cs, undefined, expectedRole,
          );
        } catch (error) {
          // Sender data has passed AEAD and matched the expected seat. The content key is gone.
          if (error instanceof UnavailableGenerationError && expectedRole !== undefined &&
            error.leafIndex === expectedRole) return null;
          throw error;
        }
        const { sender, applicationData: plaintext } = result.content.content;
        if (sender.senderType !== "member" || !groupRoles.includes(sender.leafIndex) || sender.leafIndex === ownRole ||
          plaintext.length > maxApplication || closed) {
          result.discard();
          throw new Error("Invalid MLS sender or application data");
        }
        if (expectedRole !== undefined && sender.leafIndex !== expectedRole) {
          result.discard();
          throw new Error("The group sender did not match the verified member.");
        }
        state = { ...state, secretTree: result.tree };
        wipe(result.consumed);
        expireSkippedKeys();
        return { role: sender.leafIndex, plaintext };
      });
    },
    destroy() {
      closed = true;
      epochConfirmation = undefined;
      clearTimeout(skippedKeyTimer);
      queued.then(() => {
        if (state) wipe(secrets(state));
        state = undefined;
      });
    },
  });
}
