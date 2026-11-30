import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { getCiphersuiteFromName, getCiphersuiteImpl } from "../vendor/ts-mls-1.6.4.mjs";

// Inspect the actual bundled state without adding a production export.
const source = readFileSync(new URL("../vendor/ts-mls-1.6.4.mjs", import.meta.url), "utf8");
const testSource = source + "\nexport { createSecretTree, ratchetToGeneration };";
const { createSecretTree, ratchetToGeneration } = await import(
  "data:text/javascript;base64," + Buffer.from(testSource).toString("base64")
);

const suite = () => getCiphersuiteImpl(getCiphersuiteFromName("MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519"));
const sender = generation => ({ leafIndex: 0, generation, reuseGuard: Uint8Array.of(1, 2, 3, 4) });
const config = { retainKeysForGenerations: 2, maximumForwardRatchetSteps: 5 };
const clear = result => result.consumed.forEach(bytes => bytes.fill(0));

test("skipped MLS generations retain independent keys and expire during in-order delivery", async () => {
  const cs = await suite();
  const root = crypto.getRandomValues(new Uint8Array(cs.kdf.size));
  const initial = await createSecretTree(1, root, cs.kdf);
  const open = (tree, generation) => ratchetToGeneration(tree, sender(generation), "application", config, cs);
  const originalSeed = initial[0].application.secret;
  const seedSnapshot = originalSeed.slice();
  const gap = await open(initial, 1);
  const delayed = gap.newTree[0].application.unusedGenerations[0];

  assert.deepEqual(Object.keys(delayed).sort(), ["baseNonce", "key"]);
  assert.equal(delayed.key.length, cs.hpke.keyLength);
  assert.equal(delayed.baseNonce.length, cs.hpke.nonceLength);
  assert.notDeepEqual(delayed.key, gap.key);
  assert.deepEqual(originalSeed, seedSnapshot, "old state is intact before committing");
  assert.ok(gap.consumed.includes(originalSeed));
  clear(gap);
  assert.ok(originalSeed.every(byte => byte === 0));
  assert.ok(gap.key.every(byte => byte === 0));

  const second = await open(gap.newTree, 2);
  clear(second);
  assert.deepEqual(Object.keys(second.newTree[0].application.unusedGenerations), ["0"]);
  const boundary = await open(second.newTree, 0);
  assert.equal(boundary.key, delayed.key);
  boundary.discard();
  const third = await open(second.newTree, 3);
  clear(third);
  assert.deepEqual(third.newTree[0].application.unusedGenerations, {});
  assert.ok(delayed.key.every(byte => byte === 0));
  assert.ok(delayed.baseNonce.every(byte => byte === 0));
  await assert.rejects(open(third.newTree, 0), { name: "UnavailableGenerationError" });
});

test("aborted MLS transitions preserve live skipped keys and wipe provisional state", async () => {
  const cs = await suite();
  const initial = await createSecretTree(1, crypto.getRandomValues(new Uint8Array(cs.kdf.size)), cs.kdf);
  const open = (tree, generation) => ratchetToGeneration(tree, sender(generation), "application", config, cs);
  const gap = await open(initial, 2);
  clear(gap);
  const live = gap.newTree[0].application;
  const cached = live.unusedGenerations[1];
  const baseNonce = cached.baseNonce.slice();
  const key = cached.key.slice();
  const provisional = await open(gap.newTree, 4);
  const newCache = provisional.newTree[0].application.unusedGenerations[3];
  provisional.discard();
  assert.ok(provisional.newTree[0].application.secret.every(byte => byte === 0));
  assert.ok(newCache.key.every(byte => byte === 0));
  assert.ok(newCache.baseNonce.every(byte => byte === 0));
  assert.deepEqual(cached.key, key, "a rejected transition cannot erase the old state");

  const late = await open(gap.newTree, 1);
  assert.deepEqual(cached.baseNonce, baseNonce, "the reuse guard is applied to a copy");
  assert.notDeepEqual(late.nonce, baseNonce);
  late.discard();
  assert.deepEqual(cached.key, key);
  assert.ok(late.nonce.every(byte => byte === 0));

  const retry = await open(gap.newTree, 1);
  clear(retry);
  assert.ok(cached.key.every(byte => byte === 0));
  assert.ok(cached.baseNonce.every(byte => byte === 0));
  assert.deepEqual(Object.keys(retry.newTree[0].application.unusedGenerations), ["0"]);
});

test("zero MLS retention still permits bounded forward progress", async () => {
  const cs = await suite();
  const initial = await createSecretTree(1, crypto.getRandomValues(new Uint8Array(cs.kdf.size)), cs.kdf);
  const open = (tree, generation) => ratchetToGeneration(
    tree, sender(generation), "application", { ...config, retainKeysForGenerations: 0 }, cs,
  );
  await assert.rejects(open(initial, 6), /generation too far/);
  const result = await open(initial, 5);
  assert.deepEqual(result.newTree[0].application.unusedGenerations, {});
  clear(result);
  await assert.rejects(open(result.newTree, 4), { name: "UnavailableGenerationError" });
});
