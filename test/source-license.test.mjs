import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('source distribution contains the canonical Apache license and attribution', async () => {
  const license = await read('LICENSE');
  const bytes = Buffer.from(license);
  const blob = createHash('sha1').update(Buffer.from('blob ' + bytes.length + '\0')).update(bytes).digest('hex');
  assert.equal(blob, 'd645695673349e3947e8e5ae42332d0ac3164cd7');
  const notice = await read('NOTICE');
  assert.match(notice, /Cielo Cervantes/);
  assert.match(notice, /Teo Cervantes/);
  assert.match(notice, /^Copyright 2026 Keynell LLC$/m);
  assert.match(await read('README.md'), /Copyright © 2026 Keynell LLC/);
  const pkg = JSON.parse(await read('package.json'));
  const lock = JSON.parse(await read('package-lock.json'));
  assert.equal(pkg.license, 'Apache-2.0');
  assert.equal(lock.packages[''].license, pkg.license);
  assert.equal(pkg.private, true);
  assert.match(await read('README.md'), /\[Apache License, Version 2\.0\]\(LICENSE\)/);
  await Promise.all([
    'vendor/LICENSE-ts-mls.txt',
    'vendor/LICENSE-opaque.txt',
    'vendor/NOTICE-opaque-wasm.txt',
    'test/fixtures/LICENSE-openmls.txt'
  ].map(read));
});
