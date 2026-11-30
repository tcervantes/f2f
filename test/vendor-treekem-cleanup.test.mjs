import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

let source = readFileSync(new URL("../vendor/ts-mls-1.6.4.mjs", import.meta.url), "utf8");
const framedEncoding = /^  const encoded = encode\(framedContentTBSEncoder\)\([^\n]+;$/gm;
assert.equal([...source.matchAll(framedEncoding)].length, 2);
source = source.replace(framedEncoding, "$&\n  framedEncodings.push(encoded);");
source += `
  export const framedEncodings = [];
  export { signFramedContentTBS, verifyFramedContentSignature, toPrivateKeyPath };
`;
const vendor = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const {
  createApplicationMessage, createCommit, createGroup, generateKeyPackage, getCiphersuiteFromName,
  getCiphersuiteImpl, unprotectPrivateMessage, signFramedContentTBS, verifyFramedContentSignature,
  toPrivateKeyPath, framedEncodings,
} = vendor;

const classical = "MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519";
const postQuantum = "MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65";
const isCleared = bytes => bytes.length > 0 && bytes.every(value => value === 0);

function makePackage(role, cs) {
  const capabilities = {
    versions: ["mls10"], ciphersuites: [cs.name], extensions: [], proposals: [], credentials: ["basic"],
  };
  const now = BigInt(Math.floor(Date.now() / 1000));
  return generateKeyPackage({ credentialType: "basic", identity: Uint8Array.of(role) }, capabilities,
    { notBefore: now - 60n, notAfter: now + 60n }, [], cs);
}

async function setup(suite) {
  const cs = await getCiphersuiteImpl(getCiphersuiteFromName(suite));
  const [creator, peer] = await Promise.all([0, 1].map(role => makePackage(role, cs)));
  const state = await createGroup(new Uint8Array(16), creator.publicPackage, creator.privatePackage, [], cs);
  const options = {
    forceUpdatePath: true,
    extraProposals: [{ proposalType: "add", add: { keyPackage: peer.publicPackage } }],
  };
  return { cs, state, options };
}

test("a failed KeyPackage erases both generated seeds and their untransferred exports", async () => {
  const cs = await getCiphersuiteImpl(getCiphersuiteFromName(postQuantum));
  const failure = new Error("Synthetic KeyPackage signing failure");
  const seeds = [];
  const exported = [];
  const signingKeys = [];
  await assert.rejects(makePackage(0, {
    ...cs,
    hpke: {
      ...cs.hpke,
      async generateKeyPair() {
        const pair = await cs.hpke.generateKeyPair();
        seeds.push(pair.privateKey.key);
        return pair;
      },
      async exportPrivateKey(key) {
        const bytes = await cs.hpke.exportPrivateKey(key);
        assert.ok(!isCleared(bytes));
        exported.push(bytes);
        return bytes;
      },
    },
    signature: {
      ...cs.signature,
      async sign(key) {
        signingKeys.push(key);
        throw failure;
      },
    },
  }), error => error === failure);
  assert.equal(seeds.length, 2);
  assert.equal(exported.length, 2);
  assert.equal(signingKeys.length, 1);
  assert.ok([...seeds, ...exported, ...signingKeys].every(isCleared));
});

test("TreeKEM erases derived ML-KEM private seeds and keeps the installed keys usable", async () => {
  const { cs, state, options } = await setup(postQuantum);
  const failure = new Error("Synthetic public key export failure");
  const ownedSeeds = [];
  let failForPublicKey;
  let fail = true;
  const cipherSuite = {
    ...cs,
    hpke: {
      ...cs.hpke,
      async deriveKeyPair(secret) {
        const pair = await cs.hpke.deriveKeyPair(secret);
        assert.equal(pair.privateKey.key.length, 64);
        assert.ok(!isCleared(pair.privateKey.key));
        ownedSeeds.push(pair.privateKey.key);
        if (ownedSeeds.length === 2) failForPublicKey = pair.publicKey;
        return pair;
      },
      async exportPublicKey(key) {
        if (fail && key === failForPublicKey) throw failure;
        return cs.hpke.exportPublicKey(key);
      },
    },
  };

  const activeLeaf = state.privatePath.privateKeys[0].slice();
  await assert.rejects(createCommit({ state, cipherSuite }, options), error => error === failure);
  assert.equal(ownedSeeds.length, 2, "derived the leaf and public-only parent keys before the failure");
  assert.ok(ownedSeeds.every(isCleared));
  assert.deepEqual(state.privatePath.privateKeys[0], activeLeaf);

  ownedSeeds.length = 0;
  fail = false;
  const result = await createCommit({ state, cipherSuite }, options);
  assert.equal(ownedSeeds.length, 3, "the parent is first derived for its public key and again for installation");
  assert.ok(ownedSeeds.every(isCleared));
  const installed = result.newState.privatePath.privateKeys;
  for (const index of [0, 1]) {
    assert.equal(installed[index].length, 64);
    assert.ok(!isCleared(installed[index]));
    assert.ok(ownedSeeds.every(seed => seed.buffer !== installed[index].buffer));
    const node = result.newState.ratchetTree[index];
    const publicKey = await cs.hpke.importPublicKey((node.leaf ?? node.parent).hpkePublicKey);
    const payload = Uint8Array.of(index);
    const info = new Uint8Array();
    const { enc, ct } = await cs.hpke.seal(publicKey, payload, info);
    assert.deepEqual(await cs.hpke.open(await cs.hpke.importPrivateKey(installed[index]), enc, ct, info), payload);
  }

  ownedSeeds.length = 0;
  await assert.rejects(toPrivateKeyPath({ 1: new Uint8Array(cs.kdf.size) }, 1, cipherSuite, []),
    /Welcome path key does not match/);
  assert.equal(ownedSeeds.length, 1);
  assert.ok(ownedSeeds.every(isCleared));
});

test("framed signing and verification erase both owned encodings after the provider settles", async () => {
  const { state } = await setup(classical);
  const context = state.groupContext;
  const applicationData = new Uint8Array(70_000).fill(42);
  const content = {
    contentType: "application",
    applicationData,
    groupId: context.groupId,
    epoch: context.epoch,
    sender: { senderType: "member", leafIndex: 0 },
    authenticatedData: Uint8Array.of(8),
  };
  const wireformat = "mls_private_message";
  const tbs = { protocolVersion: "mls10", wireformat, content, senderType: "member", context };
  const signature = Uint8Array.of(9);
  const key = Uint8Array.of(7);
  const failure = new Error("Synthetic signature provider failure");
  const firstEncoding = framedEncodings.length;
  const labeledEncodings = [];
  let fail = false;
  async function observe(message, output) {
    labeledEncodings.push(message);
    await Promise.resolve();
    assert.ok(!isCleared(framedEncodings.at(-1)));
    assert.ok(!isCleared(message));
    if (fail) throw failure;
    return output;
  }
  const provider = {
    sign: (_key, message) => observe(message, signature),
    verify: (_key, message) => observe(message, false),
  };
  const sign = () => signFramedContentTBS(key, tbs, provider);
  const verify = () => verifyFramedContentSignature(key, wireformat, content, { signature }, context, provider);

  assert.equal(await sign(), signature);
  assert.equal(await verify(), false);
  fail = true;
  await assert.rejects(sign(), error => error === failure);
  await assert.rejects(verify(), error => error === failure);

  for (const encodings of [framedEncodings.slice(firstEncoding), labeledEncodings]) {
    assert.equal(encodings.length, 4);
    assert.ok(encodings.every(isCleared));
  }
  assert.ok(applicationData.every(value => value === 42));
  assert.deepEqual(key, Uint8Array.of(7));
  assert.deepEqual(signature, Uint8Array.of(9));
});

test("a mismatched expected seat is rejected before the application ratchet is read", async () => {
  const { cs, state, options } = await setup(classical);
  const { newState } = await createCommit({ state, cipherSuite: cs }, options);
  const payload = Uint8Array.of(1, 2, 3);
  const { privateMessage } = await createApplicationMessage(newState, payload, cs);
  let accesses = 0;
  const observedTree = new Proxy(newState.secretTree, {
    get(tree, property, receiver) {
      accesses++;
      return Reflect.get(tree, property, receiver);
    },
  });
  const open = expectedLeaf => unprotectPrivateMessage(
    newState.keySchedule.senderDataSecret, privateMessage, observedTree, newState.ratchetTree,
    newState.groupContext, newState.clientConfig.keyRetentionConfig, cs, undefined, expectedLeaf,
  );

  await assert.rejects(open(1), /did not match the verified member/);
  assert.equal(accesses, 0);
  const received = await open(0);
  assert.ok(accesses > 0);
  assert.deepEqual(received.content.content.applicationData, payload);
  received.discard();
});
