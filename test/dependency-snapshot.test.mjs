import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { componentNames, packageUrls } from '../tools/third-party-notices.mjs';
import { buildSnapshot, opaqueWasmCrates } from '../tools/dependency-snapshot.mjs';

const provenance = await readFile(new URL('../vendor/MLS.md', import.meta.url), 'utf8');

test('every shipped component has a recorded package URL decision', () => {
  assert.deepEqual(Object.keys(packageUrls).sort(), [...componentNames].sort());
});

test('package URL versions match the notices or the MLS provenance record', () => {
  for (const [name, urls] of Object.entries(packageUrls)) {
    for (const url of urls) {
      const match = /^pkg:(npm|cargo)\/(?:%40([^/]+)\/)?([^@/]+)@([^@/]+)$/.exec(url);
      assert.ok(match, 'malformed package URL ' + url);
      const version = match[4];
      assert.ok(name.includes(version) || provenance.includes(version),
        url + ' version is not in "' + name + '" or vendor/MLS.md');
    }
  }
});

test('the OPAQUE WebAssembly inventory is read from its notice', async () => {
  const crates = await opaqueWasmCrates();
  assert.equal(crates.length, 67);
  assert.ok(crates.includes('pkg:cargo/opaque-ke@4.0.1'));
  assert.ok(crates.every(url => /^pkg:cargo\/[A-Za-z0-9_-]+@\d/.test(url)));
});

test('the snapshot lists shipped packages as runtime dependencies', async () => {
  const snapshot = await buildSnapshot({
    sha: '0'.repeat(40), ref: 'refs/heads/main', jobId: 1,
    detectorUrl: 'https://example.org/repo', scanned: '2026-01-01T00:00:00.000Z',
  });
  const resolved = snapshot.manifests['public/index.html'].resolved;
  assert.equal(resolved['pkg:npm/ts-mls@1.6.4'].relationship, 'direct');
  assert.equal(resolved['pkg:cargo/opaque-ke@4.0.1'].relationship, 'direct');
  assert.ok(Object.values(resolved).every(entry => entry.scope === 'runtime'));
  assert.ok(Object.values(resolved).some(entry => entry.relationship === 'indirect'));
});
