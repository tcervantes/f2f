import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("../vendor/ts-mls-1.6.4.mjs", import.meta.url), "utf8");
const instrumented = source + `
export { Aes256Gcm, CipherSuiteNative, HkdfSha256Native,
  MlKem768 as MlKemPrimitive, MlKem7682 as MlKemHpkeBase, MlKem7683 as MlKemHpke,
  X_CURVE_X25519, XCurveNativeDhkemPrimitives };
//# sourceURL=test-vendor-hpke-cleanup.mjs
`;
const vendor = await import("data:text/javascript;base64," + Buffer.from(instrumented).toString("base64"));

function bytes(input) {
  return ArrayBuffer.isView(input)
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : new Uint8Array(input);
}

function record(buffers, input) {
  const view = bytes(input);
  assert.ok(view.some(value => value !== 0));
  buffers.push(view);
}

function assertCleared(buffers, count) {
  assert.equal(buffers.length, count);
  for (const buffer of buffers) assert.ok(buffer.every(value => value === 0));
  buffers.length = 0;
}

test("HPKE HKDF clears HMAC framing and blocks across a multi-block expansion", async () => {
  const kdf = new vendor.HkdfSha256Native();
  const prk = Buffer.from("ff077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5", "hex");
  const info = Buffer.from("fff0f1f2f3f4f5f6f7f8f9ff", "hex");
  const prkView = prk.subarray(1);
  const infoView = info.subarray(1, -1);
  const inputs = [];
  const blocks = [];
  let fail = false;
  kdf._api = {
    importKey(...args) {
      record(inputs, args[1]);
      return crypto.subtle.importKey(...args);
    },
    async sign(...args) {
      record(inputs, args[2]);
      if (fail && blocks.length === 1) throw new Error("HMAC failure");
      const block = await crypto.subtle.sign(...args);
      record(blocks, block);
      return block;
    },
  };

  const result = await kdf.expand(prkView, infoView, 42);
  assert.equal(Buffer.from(result).toString("hex"),
    "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865");
  assertCleared(inputs, 3);
  assertCleared(blocks, 2);
  fail = true;
  await assert.rejects(kdf.expand(prkView, infoView, 42), /HMAC failure/);
  assertCleared(inputs, 3);
  assertCleared(blocks, 1);
  assert.equal(prk.toString("hex"), "ff077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5");
  assert.equal(info.toString("hex"), "fff0f1f2f3f4f5f6f7f8f9ff");
});

test("one-shot HPKE releases derived state and framing after success and failure", async t => {
  const kdf = new vendor.HkdfSha256Native();
  const aead = new vendor.Aes256Gcm();
  const suite = new vendor.CipherSuiteNative({ kem: new vendor.MlKemHpke(), kdf, aead });
  const keys = await suite.kem.generateKeyPair();
  const payload = Buffer.from([81, 1, 2, 3, 82]);
  const aad = Buffer.from([83, 4, 5, 84]);
  const dataView = payload.subarray(1, -1);
  const aadView = new DataView(aad.buffer, aad.byteOffset + 1, 2);
  const derived = [];
  const frames = [];
  const aeadInputs = [];
  let failure;

  const extractAndExpand = kdf.extractAndExpand.bind(kdf);
  t.mock.method(kdf, "extractAndExpand", async (...args) => {
    record(frames, args[1]);
    record(frames, args[2]);
    if (failure === "schedule" && derived.length === 2) throw new Error("schedule failure");
    const output = await extractAndExpand(...args);
    record(derived, output);
    return output;
  });
  const createContext = aead.createEncryptionContext.bind(aead);
  t.mock.method(aead, "createEncryptionContext", key => {
    if (failure === "create") throw new Error("context failure");
    const ctx = createContext(key);
    for (const action of ["seal", "open"]) {
      const operation = ctx[action].bind(ctx);
      t.mock.method(ctx, action, (...inputs) => {
        for (const input of inputs) record(aeadInputs, input);
        if (failure === action) throw new Error("AEAD failure");
        return operation(...inputs);
      });
    }
    return ctx;
  });

  const sender = { recipientPublicKey: keys.publicKey, info: aadView };
  const { enc, ct } = await suite.seal(sender, dataView, aadView);
  assertCleared(derived, 3);
  assertCleared(frames, 6);
  assertCleared(aeadInputs, 3);
  const recipient = { recipientKey: keys.privateKey, info: aadView, enc };
  assert.deepEqual(new Uint8Array(await suite.open(recipient, new Uint8Array(ct), aadView)), Uint8Array.of(1, 2, 3));
  assertCleared(derived, 3);
  assertCleared(frames, 6);
  assertCleared(aeadInputs, 3);

  failure = "schedule";
  await assert.rejects(suite.seal(sender, dataView, aadView), /schedule failure/);
  assertCleared(derived, 2);
  assertCleared(frames, 6);
  failure = "create";
  await assert.rejects(suite.open(recipient, ct, aadView), /context failure/);
  assertCleared(derived, 3);
  assertCleared(frames, 6);
  failure = "seal";
  await assert.rejects(suite.seal(sender, dataView, aadView), /AEAD failure/);
  assertCleared(derived, 3);
  assertCleared(frames, 6);
  assertCleared(aeadInputs, 3);
  failure = "open";
  await assert.rejects(suite.open(recipient, new Uint8Array(ct), aadView), /AEAD failure/);
  assertCleared(derived, 3);
  assertCleared(frames, 6);
  assertCleared(aeadInputs, 3);
  assert.deepEqual(payload, Buffer.from([81, 1, 2, 3, 82]));
  assert.deepEqual(aad, Buffer.from([83, 4, 5, 84]));

  failure = undefined;
  const senderContext = await suite.createSenderContext(sender);
  const recipientContext = await suite.createRecipientContext({ ...recipient, enc: senderContext.enc });
  for (const input of [Uint8Array.of(1), Uint8Array.of(2)]) {
    const sealed = await senderContext.seal(input, aadView);
    const original = sealed.slice(0);
    assert.deepEqual(new Uint8Array(await recipientContext.open(sealed, aadView)), input);
    assert.deepEqual(sealed, original);
  }
  const exporterInfo = Uint8Array.of(11);
  assert.deepEqual(await senderContext.export(exporterInfo, 32), await recipientContext.export(exporterInfo, 32));
});

test("ML-KEM writes the CPA key into the returned key and clears abandoned private buffers", async t => {
  const kem = new vendor.MlKemPrimitive();
  const seed = new Uint8Array(64).fill(3);
  const encapsulationSeed = new Uint8Array(32).fill(7);
  const cpaOutputs = [];
  const messages = [];
  const randomSeeds = [];
  let failKey = false;
  let failDecap = false;
  const deriveCpa = kem._deriveCpaKeyPair.bind(kem);
  t.mock.method(kem, "_deriveCpaKeyPair", (input, destination) => {
    const output = deriveCpa(input, destination);
    record(cpaOutputs, destination);
    if (failKey) throw new Error("CPA key failure");
    return output;
  });
  const decap = kem._decap.bind(kem);
  t.mock.method(kem, "_decap", (...args) => {
    const message = decap(...args);
    record(messages, message);
    return message;
  });
  const encap = kem._encap.bind(kem);
  t.mock.method(kem, "_encap", (...args) => {
    if (failDecap) throw new Error("CPA encap failure");
    return encap(...args);
  });

  const [publicKey, privateKey] = await kem.deriveKeyPair(seed);
  assert.equal(cpaOutputs.shift().buffer, privateKey.buffer);
  const [ciphertext, shared] = await kem.encap(publicKey, encapsulationSeed);
  assert.deepEqual(await kem.decap(ciphertext, privateKey), shared);
  assertCleared(messages, 1);
  failDecap = true;
  await assert.rejects(kem.decap(ciphertext, privateKey), /CPA encap failure/);
  assertCleared(messages, 1);
  failKey = true;
  await assert.rejects(kem.deriveKeyPair(seed), /CPA key failure/);
  assertCleared(cpaOutputs, 1);
  kem._api = {
    getRandomValues(input) {
      input.fill(11);
      record(randomSeeds, input);
      throw new Error("randomness failure");
    },
  };
  await assert.rejects(kem.encap(publicKey), /randomness failure/);
  assertCleared(randomSeeds, 1);
  assert.ok(privateKey.some(value => value !== 0));
  assert.ok(seed.every(value => value === 3));
  assert.ok(encapsulationSeed.every(value => value === 7));
});


test("ML-KEM snapshots keying inputs before asynchronous work", async t => {
  const kem = new vendor.MlKemHpkeBase();
  const backing = Buffer.alloc(66, 17);
  const seed = backing.subarray(1, -1);
  const expectedSeed = Uint8Array.from(seed);
  const expectedKeys = await kem.deriveKeyPair(expectedSeed.buffer);
  const seeds = [];
  const derive = kem._prim.deriveKeyPair.bind(kem._prim);
  let releaseDerive;
  const deriveGate = new Promise(resolve => { releaseDerive = resolve; });
  t.mock.method(kem._prim, "deriveKeyPair", async input => {
    record(seeds, input);
    await deriveGate;
    return derive(input);
  });

  const pendingKeys = kem.deriveKeyPair(seed);
  seed.fill(19);
  releaseDerive();
  const keys = await pendingKeys;
  assert.deepEqual(new Uint8Array(await kem.serializePrivateKey(keys.privateKey)), expectedSeed);
  assert.deepEqual(await kem.serializePublicKey(keys.publicKey), await kem.serializePublicKey(expectedKeys.publicKey));
  assertCleared(seeds, 1);
  assert.deepEqual(backing, Buffer.from([17, ...Array(64).fill(19), 17]));

  const ekm = new Uint8Array(32).fill(23);
  const recipientPublicKey = keys.publicKey;
  const expected = await kem.encap({ recipientPublicKey, ekm: ekm.buffer });
  const ekms = [];
  const serialize = kem.serializePublicKey.bind(kem);
  const encap = kem._prim.encap.bind(kem._prim);
  let releaseSerialize;
  const serializeGate = new Promise(resolve => { releaseSerialize = resolve; });
  t.mock.method(kem, "serializePublicKey", async key => {
    await serializeGate;
    return serialize(key);
  });
  t.mock.method(kem._prim, "encap", (pk, input) => {
    record(ekms, input);
    return encap(pk, input);
  });

  const pendingEncap = kem.encap({ recipientPublicKey, ekm: ekm.buffer });
  ekm.fill(31);
  releaseSerialize();
  assert.deepEqual(await pendingEncap, expected);
  assertCleared(ekms, 1);
  assert.ok(ekm.every(value => value === 31));

  kem._api = {
    getRandomValues(input) {
      input.fill(37);
      record(seeds, input);
      throw new Error("randomness failure");
    },
  };
  await assert.rejects(kem.generateKeyPair(), { name: "NotSupportedError", message: "randomness failure" });
  assertCleared(seeds, 1);
});

test("native X25519 clears derivation buffers on success and import failure", async t => {
  const kdf = new vendor.HkdfSha256Native();
  kdf.init(Uint8Array.of(1));
  const kem = new vendor.XCurveNativeDhkemPrimitives(vendor.X_CURVE_X25519, kdf);
  const seed = Buffer.alloc(34, 53);
  const buffers = [];
  let fail = false;
  const extract = kdf.labeledExtract.bind(kdf);
  t.mock.method(kdf, "labeledExtract", async (...args) => {
    record(buffers, args[2]);
    const output = await extract(...args);
    record(buffers, output);
    return output;
  });
  const expand = kdf.labeledExpand.bind(kdf);
  t.mock.method(kdf, "labeledExpand", async (...args) => {
    const output = await expand(...args);
    record(buffers, output);
    return output;
  });
  kem._api = {
    importKey(...args) {
      if (args[0] === "pkcs8") {
        record(buffers, args[1]);
        if (fail) throw new Error("private-key import failure");
      }
      return crypto.subtle.importKey(...args);
    },
    exportKey: crypto.subtle.exportKey.bind(crypto.subtle),
  };

  const { publicKey } = await kem.deriveKeyPair(seed.subarray(1, -1));
  assert.equal((await kem.serializePublicKey(publicKey)).byteLength, 32);
  assertCleared(buffers, 4);
  fail = true;
  await assert.rejects(kem.deriveKeyPair(seed.subarray(1, -1)), /private-key import failure/);
  assertCleared(buffers, 4);
  assert.ok(seed.every(value => value === 53));
});

test("native X25519 fallback preserves its serialized key and clears owned buffers", async t => {
  const kem = new vendor.XCurveNativeDhkemPrimitives(vendor.X_CURVE_X25519, new vendor.HkdfSha256Native());
  const seed = Uint8Array.from({ length: 32 }, (_, index) => index);
  const originalSeed = seed.slice();
  const expectedPrivateKey = await kem.deserializePrivateKey(seed);
  const expectedPublicKey = await kem.serializePublicKey(await kem.derivePublicKey(expectedPrivateKey));
  const buffers = [];
  let failImport = true;
  kem._api = {
    generateKey() {
      throw new Error("native key generation unavailable");
    },
    importKey(...args) {
      if (args[0] === "pkcs8") {
        record(buffers, args[1]);
        if (failImport) {
          failImport = false;
          throw new Error("native private key import unavailable");
        }
      }
      return crypto.subtle.importKey(...args);
    },
    exportKey: crypto.subtle.exportKey.bind(crypto.subtle),
  };

  const imported = await kem.deserializePrivateKey(seed);
  assert.deepEqual(await kem.serializePublicKey(await kem.derivePublicKey(imported)), expectedPublicKey);
  assert.deepEqual(new Uint8Array(await kem.serializePrivateKey(imported)), originalSeed);
  assert.deepEqual(seed, originalSeed);
  assertCleared(buffers, 2);

  t.mock.method(crypto, "getRandomValues", input => {
    input.set(seed);
    record(buffers, input);
    return input;
  });
  failImport = true;
  const { privateKey, publicKey } = await kem.generateKeyPair();
  assert.deepEqual(new Uint8Array(await kem.serializePrivateKey(privateKey)), originalSeed);
  assert.deepEqual(await kem.serializePublicKey(publicKey), expectedPublicKey);
  assertCleared(buffers, 3);
});
