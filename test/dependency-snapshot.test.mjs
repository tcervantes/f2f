import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { componentNames, packageUrls } from '../tools/third-party-notices.mjs';
import { buildSnapshot, opaqueWasmCrates } from '../tools/dependency-snapshot.mjs';

const provenance = await readFile(new URL('../vendor/MLS.md', import.meta.url), 'utf8');
const lockfile = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
const provenanceRows = provenance.split('\n').filter(line => line.startsWith('| ')).map(line => line.toLowerCase());

test('every shipped component has a recorded package URL decision', () => {
  assert.deepEqual(Object.keys(packageUrls).sort(), [...componentNames].sort());
});

// A package installed by package-lock.json must carry the locked version. Other
// packages must name "<package> <version>" in the component name or in the
// vendor/MLS.md table row for that package, not anywhere in the file.
test('package URL versions match the lockfile, the notices or the MLS provenance row', () => {
  for (const [name, urls] of Object.entries(packageUrls)) {
    for (const url of urls) {
      // Package names in npm and cargo purls are lowercase; versions are exact.
      const match = /^pkg:(npm|cargo)\/(?:%40([a-z0-9._-]+)\/)?([a-z0-9._-]+)@(\d+\.\d+\.\d+)$/.exec(url);
      assert.ok(match, 'malformed package URL ' + url);
      const [, type, scope, pkg, version] = match;
      const locked = type === 'npm' && lockfile.packages['node_modules/' + (scope ? '@' + scope + '/' : '') + pkg];
      if (locked) {
        assert.equal(version, locked.version, url + ' does not match package-lock.json');
        continue;
      }
      const label = (pkg + ' ' + version).toLowerCase();
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // The version must end where the label ends, so 1.10 cannot stand for 1.10.1.
      const exact = new RegExp('(^|[^\\w@.-])' + escaped + '(?![\\w.+-])');
      const inRow = provenanceRows.some(row => exact.test(row) && (!scope || row.includes(scope)));
      assert.ok(exact.test(name.toLowerCase()) || inRow,
        url + ' needs "' + label + '" in "' + name + '" or in its vendor/MLS.md table row');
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
