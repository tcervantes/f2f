import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  createApplicationMessage, createCommit, createGroup, decodeMlsMessage, defaultClientConfig, emptyPskIndex, encodeMlsMessage,
  generateKeyPackage,
  getCiphersuiteFromName, getCiphersuiteImpl, joinGroupWithExtensions, unprotectPrivateMessage, verifyKeyPackage,
  verifyLeafNodeSignatureKeyPackage,
} from "../vendor/ts-mls-1.6.4.mjs";

// First suite 0x0001 case, with a ratchet tree carried in GroupInfo.
// https://github.com/openmls/openmls/blob/b792393d8a710632c42cce2a6462d99cac48363c/openmls/test_vectors/passive-client-welcome.json
// Upstream MIT notice is included as fixtures/LICENSE-openmls.txt.
const vector = JSON.parse(readFileSync(new URL("./fixtures/openmls-passive-client-welcome.json", import.meta.url)));
const bytes = hex => Uint8Array.from(Buffer.from(hex, "hex"));
const withExtraOctet = value => Uint8Array.of(...value, 0);

async function loadBundleInternals() {
  // Exercise validators without adding them to the library's public exports.
  const source = readFileSync(new URL("../vendor/ts-mls-1.6.4.mjs", import.meta.url), "utf8");
  const instrumented = source + "\nexport { decodeGroupSecrets, decodeOptional, decodeVarLenData, initializeKeySchedule, parentHashResolutionMatches, ratchetTreeFromExtension, validateUnmergedLeaf, validateUnmergedLeaves, verifyParentHashes };";
  return import("data:text/javascript;base64," + Buffer.from(instrumented).toString("base64"));
}

function readMessage(hex, wireformat) {
  const encoded = bytes(hex);
  const [message, finalOffset] = decodeMlsMessage(encoded, 0);
  assert.equal(finalOffset, encoded.length);
  assert.equal(message.version, "mls10");
  assert.equal(message.wireformat, wireformat);
  assert.deepEqual(encodeMlsMessage(message), encoded);
  return message;
}

test("vendored suite 0x0001 verifies an independent RFC 9420 Welcome", async t => {
  const suiteName = "MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519";
  const cs = await getCiphersuiteImpl(getCiphersuiteFromName(suiteName));
  const { keyPackage } = readMessage(vector.key_package, "mls_key_package");
  const { welcome } = readMessage(vector.welcome, "mls_welcome");
  assert.equal(vector.cipher_suite, 1);
  assert.equal(keyPackage.cipherSuite, suiteName);
  assert.equal(welcome.cipherSuite, suiteName);
  assert.equal(vector.ratchet_tree, null);
  assert.deepEqual(vector.external_psks, []);

  // Reproduce the fixture's historical validation time without disabling lifetime checks.
  const { notBefore, notAfter } = keyPackage.leafNode.lifetime;
  t.mock.method(Date, "now", () => Number((notBefore + notAfter) / 2n) * 1000);
  assert.ok(await verifyKeyPackage(keyPackage, cs.signature));
  assert.ok(await verifyLeafNodeSignatureKeyPackage(keyPackage.leafNode, cs.signature));

  const privateKeys = {
    signaturePrivateKey: bytes(vector.signature_priv),
    hpkePrivateKey: bytes(vector.encryption_priv),
    initPrivateKey: bytes(vector.init_priv),
  };
  const config = {
    ...defaultClientConfig,
    lifetimeConfig: { ...defaultClientConfig.lifetimeConfig, validateLifetimeOnReceive: true },
  };
  const { decodeGroupSecrets, ratchetTreeFromExtension, verifyParentHashes } = await loadBundleInternals();
  let openedGroupSecrets;
  const observedSuite = {
    ...cs,
    hpke: {
      ...cs.hpke,
      async open(...args) {
        const plaintext = await cs.hpke.open(...args);
        openedGroupSecrets = decodeGroupSecrets(plaintext, 0)[0];
        return plaintext;
      },
    },
  };
  const [state, extensions] = await joinGroupWithExtensions(
    welcome, keyPackage, privateKeys, emptyPskIndex, observedSuite, undefined, undefined, config,
  );
  assert.deepEqual(extensions.map(extension => extension.extensionType), ["ratchet_tree"]);
  assert.deepEqual(state.keySchedule.epochAuthenticator, bytes(vector.initial_epoch_authenticator));
  assert.ok(openedGroupSecrets.joinerSecret.every(byte => byte === 0));
  assert.ok(openedGroupSecrets.pathSecret.every(byte => byte === 0));

  const modifiedTree = state.ratchetTree.slice();
  const root = Math.floor(modifiedTree.length / 2);
  const rootNode = modifiedTree[root];
  assert.equal(rootNode.nodeType, "parent");
  assert.equal(await verifyParentHashes(modifiedTree, cs.hash), true);
  modifiedTree[root] = { ...rootNode, parent: { ...rootNode.parent, parentHash: Uint8Array.of(1) } };
  const unusedHash = { digest: () => assert.fail("a nonempty root parent hash must fail before traversal") };
  assert.equal(await verifyParentHashes(modifiedTree, unusedHash), false);

  for (const [method, error] of [["open", /decode group secrets/], ["decryptAead", /decode group info/]]) {
    let malformed;
    const hpke = {
      ...cs.hpke,
      async [method](...args) {
        malformed = withExtraOctet(await cs.hpke[method](...args));
        return malformed;
      },
    };
    await assert.rejects(
      joinGroupWithExtensions(welcome, keyPackage, privateKeys, emptyPskIndex, { ...cs, hpke }, undefined, undefined, config),
      error,
    );
    if (method === "open") assert.ok(malformed.every(byte => byte === 0));
  }
  assert.deepEqual(ratchetTreeFromExtension({ extensions }), state.ratchetTree);
  const extensionData = withExtraOctet(extensions[0].extensionData);
  assert.throws(() => ratchetTreeFromExtension({ extensions: [{ ...extensions[0], extensionData }] }), /decode RatchetTree/);

  // Simulate a derived key whose public half disagrees with the authenticated tree.
  const mismatchedSuite = { ...cs, hpke: { ...cs.hpke, exportPublicKey: async () => new Uint8Array(32) } };
  await assert.rejects(
    joinGroupWithExtensions(welcome, keyPackage, privateKeys, emptyPskIndex, mismatchedSuite, undefined, undefined, config),
    /Welcome path key does not match the ratchet tree/,
  );

  const applicationData = Uint8Array.of(42);
  const { privateMessage, newState } = await createApplicationMessage(state, applicationData, cs);
  const unprotect = (secretTree, ratchetTree) => unprotectPrivateMessage(
    state.keySchedule.senderDataSecret, privateMessage, secretTree, ratchetTree, state.groupContext,
    state.clientConfig.keyRetentionConfig, cs, keyPackage.leafNode.signaturePublicKey,
  );
  const result = await unprotect(state.secretTree, state.ratchetTree);
  assert.deepEqual(result.content.content.applicationData, applicationData);

  // A blank ratchet-tree leaf must fail validation even if the secret tree still has its ratchet.
  const blankSenderTree = state.ratchetTree.slice();
  blankSenderTree[2 * state.privatePath.leafIndex] = undefined;
  await assert.rejects(unprotect(state.secretTree, blankSenderTree), /non-blank leaf node/);
  await assert.rejects(unprotect(newState.secretTree, blankSenderTree), /non-blank leaf node/);
});

test("Welcome unmerged leaves must be ordered unique nonblank descendants", async () => {
  const { validateUnmergedLeaf, validateUnmergedLeaves } = await loadBundleInternals();
  const leaf = { nodeType: "leaf" };
  const parent = (...unmergedLeaves) => ({ nodeType: "parent", parent: { unmergedLeaves } });
  const tree = [leaf, parent(0), undefined, parent(0, 2), leaf, parent(2), leaf];

  assert.equal(validateUnmergedLeaf(tree, 1, 0), undefined);
  assert.match(validateUnmergedLeaf(tree, 1, 1)?.message, /non-blank descendant/);
  assert.match(validateUnmergedLeaf(tree, 1, 2)?.message, /non-blank descendant/);
  assert.match(validateUnmergedLeaf(tree, 3, 4)?.message, /non-blank descendant/);

  // Ancestors above the parent are irrelevant. Intermediates need only share this leaf.
  assert.equal(validateUnmergedLeaf(tree, 3, 0), undefined);
  assert.equal(validateUnmergedLeaves(tree, 3, [0, 2]), undefined);
  assert.match(validateUnmergedLeaves(tree, 3, [2, 0])?.message, /strictly increasing/);
  assert.match(validateUnmergedLeaves(tree, 3, [0, 0])?.message, /strictly increasing/);
  tree[1] = parent();
  assert.match(validateUnmergedLeaf(tree, 3, 0)?.message, /intermediate node must list/);
  tree[1] = undefined;
  assert.equal(validateUnmergedLeaf(tree, 3, 0), undefined);
});

test("parent hash chains match the child resolution", async () => {
  const { parentHashResolutionMatches: matches } = await loadBundleInternals();
  const leaf = { nodeType: "leaf" };
  const parent = (...unmergedLeaves) => ({ nodeType: "parent", parent: { unmergedLeaves } });
  const tree = [leaf, parent(1), leaf, parent(1, 2), leaf, undefined, undefined];

  assert.equal(matches(tree, 1, 3), true);
  assert.equal(matches(tree, 0, 3), false);
  assert.equal(matches(tree, 2, 3), false);
  tree[1] = parent();
  assert.equal(matches(tree, 1, 3), false);
  tree[1] = undefined;
  assert.equal(matches(tree, 0, 3), true);
});

test("MLS fields require canonical length and presence encodings", async () => {
  const { decodeOptional, decodeVarLenData } = await loadBundleInternals();
  const optionalData = decodeOptional(decodeVarLenData);
  assert.deepEqual(optionalData(Uint8Array.of(0), 0), [undefined, 1]);
  assert.deepEqual(optionalData(Uint8Array.of(1, 0), 0), [new Uint8Array(), 2]);
  assert.equal(optionalData(Uint8Array.of(2, 0), 0), undefined);
  assert.throws(() => decodeVarLenData(Uint8Array.of(0x40, 0), 0), /non-minimal length encoding/);
  assert.throws(() => decodeVarLenData(Uint8Array.of(0x80, 0, 0, 0), 0), /non-minimal length encoding/);
});

test("partial MLS key schedules erase all completed outputs when derivation fails", async () => {
  const { initializeKeySchedule } = await loadBundleInternals();
  const returned = [];
  const providerError = new Error("Synthetic derivation failure");
  const kdf = {
    size: 32,
    async expand() {
      if (returned.length === 3) throw providerError;
      const secret = new Uint8Array(32).fill(42);
      returned.push(secret);
      return secret;
    },
  };
  await assert.rejects(initializeKeySchedule(new Uint8Array(32), kdf), error => error === providerError);
  assert.equal(returned.length, 3);
  assert.ok(returned.every(bytes => bytes.every(byte => byte === 0)));
});

test("MLS coordinator erases temporary secrets after Welcome creation and provider failure", async t => {
  const suiteName = "MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519";
  const cs = await getCiphersuiteImpl(getCiphersuiteFromName(suiteName));
  const capabilities = { versions: ["mls10"], ciphersuites: [suiteName], extensions: [], proposals: [], credentials: ["basic"] };
  const now = BigInt(Math.floor(Date.now() / 1000));
  const keyPackages = await Promise.all([0, 1, 2].map(role => generateKeyPackage(
    { credentialType: "basic", identity: Uint8Array.of(role) }, capabilities,
    { notBefore: now - 60n, notAfter: now + 60n }, [], cs,
  )));
  const [coordinator, ...recipients] = keyPackages;
  const state = await createGroup(new Uint8Array(16), coordinator.publicPackage, coordinator.privatePackage, [], cs);
  const options = {
    forceUpdatePath: true,
    ratchetTreeExtension: true,
    extraProposals: recipients.map(({ publicPackage }) => ({ proposalType: "add", add: { keyPackage: publicPackage } })),
  };
  const labels = ["path", "node", "joiner", "welcome", "epoch", "encryption"];
  const recorded = new Map();
  const failure = new Error("Synthetic Welcome provider failure");
  const compile = async fail => {
    recorded.clear();
    let seals = 0;
    const cipherSuite = {
      ...cs,
      kdf: {
        ...cs.kdf,
        async expand(...args) {
          const output = await cs.kdf.expand(...args);
          const description = Buffer.from(args[1]);
          for (const label of labels) {
            if (description.includes("MLS 1.0 " + label)) {
              if (!recorded.has(label)) recorded.set(label, []);
              recorded.get(label).push(output);
            }
          }
          return output;
        },
      },
      hpke: {
        ...cs.hpke,
        async seal(...args) {
          if (++seals === 2 && fail) throw failure;
          return cs.hpke.seal(...args);
        },
      },
    };
    return createCommit({ state, cipherSuite }, options);
  };
  const assertCleared = () => {
    for (const label of labels) {
      assert.ok(recorded.has(label), "observed " + label);
      assert.ok(recorded.get(label).every(buffer => buffer.every(value => value === 0)), "cleared " + label);
    }
  };

  const callerSecrets = [state.signaturePrivateKey, state.keySchedule.initSecret, state.secretTree[0].handshake.secret];
  const before = callerSecrets.map(secret => secret.slice());
  await t.test("failure preserves the active caller-owned state", async () => {
    await assert.rejects(compile(true), error => error === failure);
    assertCleared();
    assert.deepEqual(callerSecrets, before);
  });
  await t.test("success preserves the next epoch keys and recipient interoperability", async () => {
    const { welcome, newState } = await compile(false);
    assertCleared();
    for (const { publicPackage, privatePackage } of recipients) {
      const [joined] = await joinGroupWithExtensions(welcome, publicPackage, privatePackage, emptyPskIndex, cs);
      assert.deepEqual(joined.keySchedule.epochAuthenticator, newState.keySchedule.epochAuthenticator);
    }
  });
});

test("MLS Welcome clears its imported ML-KEM init key and preserves the caller's seed", async () => {
  const suiteName = "MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65";
  const cs = await getCiphersuiteImpl(getCiphersuiteFromName(suiteName));
  const capabilities = { versions: ["mls10"], ciphersuites: [suiteName], extensions: [], proposals: [], credentials: ["basic"] };
  const now = BigInt(Math.floor(Date.now() / 1000));
  const [coordinator, recipient] = await Promise.all([0, 1].map(role => generateKeyPackage(
    { credentialType: "basic", identity: Uint8Array.of(role) }, capabilities,
    { notBefore: now - 60n, notAfter: now + 60n }, [], cs,
  )));
  const state = await createGroup(new Uint8Array(16), coordinator.publicPackage, coordinator.privatePackage, [], cs);
  const { welcome, newState } = await createCommit({ state, cipherSuite: cs }, {
    forceUpdatePath: true,
    ratchetTreeExtension: true,
    extraProposals: [{ proposalType: "add", add: { keyPackage: recipient.publicPackage } }],
  });

  const { publicPackage, privatePackage } = recipient;
  const savedSeed = privatePackage.initPrivateKey.slice();
  const failure = new Error("Synthetic Welcome provider failure");
  for (const failAt of [undefined, "open", "import"]) {
    let seed;
    let key;
    let destroyed = false;
    const hpke = {
      ...cs.hpke,
      async importPrivateKey(bytes) {
        seed = bytes;
        assert.notEqual(seed.buffer, privatePackage.initPrivateKey.buffer);
        assert.deepEqual(seed, savedSeed);
        if (failAt === "import") throw failure;
        key = await cs.hpke.importPrivateKey(bytes);
        assert.deepEqual(key.key, savedSeed);
        return key;
      },
      async open(importedKey, ...args) {
        assert.equal(importedKey, key);
        assert.deepEqual(key.key, savedSeed);
        if (failAt === "open") throw failure;
        return cs.hpke.open(importedKey, ...args);
      },
      async decryptAead(...args) {
        assert.equal(destroyed, true);
        assert.ok(key.key.every(byte => byte === 0));
        return cs.hpke.decryptAead(...args);
      },
      destroyPrivateKey(privateKey) {
        if (privateKey === key) destroyed = true;
        cs.hpke.destroyPrivateKey(privateKey);
      },
    };
    const joining = joinGroupWithExtensions(welcome, publicPackage, privatePackage, emptyPskIndex, { ...cs, hpke });
    if (failAt === undefined) {
      const [joined] = await joining;
      assert.deepEqual(joined.keySchedule.epochAuthenticator, newState.keySchedule.epochAuthenticator);
    } else {
      await assert.rejects(joining, error => error === failure);
    }
    assert.deepEqual(privatePackage.initPrivateKey, savedSeed);
    assert.ok(seed.every(byte => byte === 0));
    assert.equal(destroyed, failAt !== "import");
    if (key) assert.ok(key.key.every(byte => byte === 0));
  }
});
