import assert from "node:assert/strict";
import * as openssl from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { verifyMlDsa65 } from "../vendor/ml-dsa65.mjs";
import { getCiphersuiteFromName, getCiphersuiteImpl } from "../vendor/ts-mls-1.6.4.mjs";

const suiteName = "MLS_192_MLKEM768_AES256GCM_SHA384_MLDSA65";
const suite = () => getCiphersuiteImpl(getCiphersuiteFromName(suiteName));
const fixture = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const bytes = hex => Uint8Array.from(Buffer.from(hex, "hex"));
const kemVector = fixture("hpke-pq-05-ml-kem-768");
const signatureVector = fixture("openssl-ml-dsa-65");

test("MLS suite ML-KEM-768 DeriveKeyPair matches draft-ietf-hpke-pq-05 Appendix A.2", async () => {
  const { hpke } = await suite();
  const { privateKey, publicKey } = await hpke.deriveKeyPair(bytes(kemVector.ikm));
  try {
    assert.deepEqual(await hpke.exportPublicKey(publicKey), bytes(kemVector.publicKey));
    assert.deepEqual(await hpke.exportPrivateKey(privateKey), bytes(kemVector.privateSeed));
  } finally {
    hpke.destroyPrivateKey(privateKey);
  }
});

test("ML-KEM-768 checks encapsulation-key coefficient encoding before use", async () => {
  const { hpke } = await suite();
  const valid = bytes(kemVector.publicKey);
  const malformed = bytes(kemVector.publicKey);
  // FIPS 203 §7.2 requires the decoded 12-bit coefficients to be below q = 3329.
  malformed[0] = 0xff;
  malformed[1] |= 0x0f;
  const message = new TextEncoder().encode("synthetic input validation check");
  const info = new Uint8Array();
  await assert.doesNotReject(async () => hpke.seal(await hpke.importPublicKey(valid), message, info));
  await assert.rejects(async () => hpke.seal(await hpke.importPublicKey(malformed), message, info), /invalid|modulus/i);
});

test("MLS and Worker accept an OpenSSL pure ML-DSA-65 signature with empty context", async () => {
  const { signature } = await suite();
  const publicKey = bytes(signatureVector.publicKey);
  const message = bytes(signatureVector.message);
  for (const verify of [signature.verify, verifyMlDsa65]) {
    assert.equal(await verify(publicKey, message, bytes(signatureVector.signature)), true);
    assert.equal(await verify(publicKey, message, bytes(signatureVector.signatureWithContext)), false);
  }
});

// RFC 9180 Sections 4 and 5.1, with the suite 0x0021 HPKE identifiers.
// The requested lengths are below HKDF-SHA384's single-block limit.
function referenceBaseContext(sharedSecret, info) {
  const prefix = Buffer.concat([Buffer.from("HPKE-v1HPKE"), Buffer.of(0, 0x41, 0, 2, 0, 2)]);
  const empty = Buffer.alloc(0);
  const extract = (salt, label, input) => openssl.createHmac("sha384", salt)
    .update(prefix).update(label).update(input).digest();
  const context = Buffer.concat([
    Buffer.of(0), extract(empty, "psk_id_hash", empty), extract(empty, "info_hash", info),
  ]);
  const secret = extract(sharedSecret, "secret", empty);
  const expand = (label, length) => openssl.createHmac("sha384", secret)
    .update(Buffer.of(0, length)).update(prefix).update(label).update(context).update(Buffer.of(1))
    .digest().subarray(0, length);
  return { key: expand("key", 32), nonce: expand("base_nonce", 12) };
}

test("MLS suite HPKE and OpenSSL exchange base-mode ciphertexts with AAD", {
  skip: typeof openssl.encapsulate !== "function" && "OpenSSL ML-KEM requires Node.js 24.7.0 or newer",
}, async () => {
  const { hpke } = await suite();
  const info = Buffer.from("synthetic MLS HPKE info");
  const aad = Buffer.from("synthetic MLS HPKE AAD");
  const plaintext = new TextEncoder().encode("synthetic MLS HPKE plaintext");

  // RFC 9935 seed-only PKCS#8 for the pinned test key. DER also works on Node 24.
  const seedDerPrefix = Buffer.from("3054020100300b060960864801650304040204428040", "hex");
  const nativePrivateKey = openssl.createPrivateKey({
    key: Buffer.concat([seedDerPrefix, bytes(kemVector.privateSeed)]),
    type: "pkcs8", format: "der",
  });
  const nativePublicKey = openssl.createPublicKey(nativePrivateKey);
  const publicKey = await hpke.importPublicKey(bytes(kemVector.publicKey));
  const privateKey = await hpke.importPrivateKey(bytes(kemVector.privateSeed));
  try {
    const draftEncapsulation = bytes(kemVector.encapsulation);
    assert.deepEqual(openssl.decapsulate(nativePrivateKey, draftEncapsulation), Buffer.from(kemVector.sharedSecret, "hex"));

    const fromVendor = await hpke.seal(publicKey, plaintext, info, aad);
    const vendorContext = referenceBaseContext(openssl.decapsulate(nativePrivateKey, fromVendor.enc), info);
    const decipher = openssl.createDecipheriv("aes-256-gcm", vendorContext.key, vendorContext.nonce);
    decipher.setAAD(aad);
    decipher.setAuthTag(fromVendor.ct.subarray(-16));
    assert.deepEqual(Buffer.concat([decipher.update(fromVendor.ct.subarray(0, -16)), decipher.final()]), Buffer.from(plaintext));

    const fromNative = openssl.encapsulate(nativePublicKey);
    const nativeContext = referenceBaseContext(fromNative.sharedKey, info);
    const cipher = openssl.createCipheriv("aes-256-gcm", nativeContext.key, nativeContext.nonce);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
    assert.deepEqual(await hpke.open(privateKey, fromNative.ciphertext, ciphertext, info, aad), plaintext);
  } finally {
    hpke.destroyPrivateKey(privateKey);
  }
});
