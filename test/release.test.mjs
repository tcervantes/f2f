import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';
import { drawQR } from '../src/qr.js';

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

test('release contains a single inline program with a matching CSP digest', () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 1);
  const source = scripts[0][1];
  new Script(source);
  const digest = createHash('sha256').update(source).digest('base64');
  assert.ok(html.includes("script-src 'sha256-" + digest + "'"));
  assert.doesNotMatch(html, /<script[^>]+src\s*=|<link[^>]+rel=["']stylesheet/i);
  assert.doesNotMatch(source, /__APP_JS__/i);
  assert.ok(html.includes("'wasm-unsafe-eval'"));
  assert.ok(!html.includes("'unsafe-eval'"));
  assert.ok(html.includes('Copyright (c) 2023 Naisho GmbH'));
  assert.ok(html.includes('Copyright (c) 2009 Kazuhiko Arase'));
});

test('every literal UI lookup resolves to one HTML element', async () => {
  const ui = await readFile(new URL('../src/ui.js', import.meta.url), 'utf8');
  const ids = [...html.split('<script>')[0].matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const match of ui.matchAll(/\bfind\(["']([^"']+)["']\)/g)) assert.ok(ids.includes(match[1]), match[1]);
});

test('QR invitation draws without fetching an image or script', async () => {
  const rectangles = [];
  const canvas = { getContext: () => ({fillRect(...rect) { rectangles.push(rect); }}) };
  await drawQR(canvas, 'https://example.invalid/#invite=12345678');
  assert.equal(canvas.width, canvas.height);
  assert.deepEqual(rectangles.shift(), [0, 0, canvas.width, canvas.height]);
  assert.ok(rectangles.length > 100);
  assert.ok(rectangles.every(([x, y]) => x >= 32 && y >= 32));
});

test('standalone client ships the same runtime notices an operator can publish', async () => {
  const { renderNotices } = await import('../tools/third-party-notices.mjs');
  const notices = await renderNotices();
  assert.ok(html.includes(notices));
  assert.match(notices, /curve25519-dalek 4\.1\.3/);
  assert.match(notices, /RollupJS Plugin Contributors/);
  assert.match(notices, /Evan Wallace/);
  assert.match(notices, /mlkem 2\.7\.2/);
  assert.match(notices, /package\/mlkem\/v\/2\.7\.2/);
  assert.doesNotMatch(notices, /mlkem(?: |\/v\/)2\.7\.0/);
});
