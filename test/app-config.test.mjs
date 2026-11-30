import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { configureApp, webSocketOrigin } from '../tools/app-config.mjs';

const template = await readFile(new URL('../src/index.html', import.meta.url), 'utf8');
const source = 'window.testScript = true;';

test('default build renders foreground guidance and links to the bundled notices', () => {
  const html = configureApp(template, source, {});
  assert.match(html, /id="live-notice">Others in the conversation can see what you type, even before you finish\./);
  assert.match(html, /This service does not store conversation transcripts\./);
  assert.match(html, /id="start-notice"[^>]*>Share your invitation privately/);
  assert.match(html, /id="join-notice"[^>]*>Join using an invitation/);
  assert.match(html, /href="#third-party-notices">Third-party notices<\/a>/);
  assert.doesNotMatch(html, /keynell|Terms of Use|APP_(TRANSCRIPT|START|JOIN|FOOTER)_/i);
});

test('operator policy links render beside both actions and escape all configured content', () => {
  const html = configureApp(template, source, {
    APP_OPERATOR_NAME: 'Example & Co.',
    APP_TERMS_URL: 'https://example.org/terms?a=1&b=2',
    APP_PRIVACY_URL: 'https://example.org/privacy',
    APP_NOTICES_URL: 'https://example.org/notices',
    APP_ACCESSIBILITY_URL: 'mailto:help+access@example.org',
    APP_CREDIT: '<Independent authors>',
    APP_CREDIT_URL: 'https://example.org/credits',
  });
  assert.match(html, /Example &amp; Co\. does not store conversation transcripts/);
  for (const [id, action] of [['start', 'By creating an invitation'], ['join', 'By joining this conversation']]) {
    const paragraph = new RegExp('id="' + id + '-notice"[^>]*>([^]*?)<\\/p>').exec(html)[1];
    assert.ok(paragraph.startsWith(action + ', you agree'));
    assert.match(paragraph, /href="https:\/\/example\.org\/terms\?a=1&amp;b=2"/);
    assert.match(paragraph, /href="https:\/\/example\.org\/privacy"/);
  }
  assert.match(html, /href="https:\/\/example\.org\/notices"/);
  assert.match(html, /href="mailto:help\+access@example\.org"/);
  assert.match(html, /href="https:\/\/example\.org\/credits"[^>]*>&lt;Independent authors&gt; \(new tab\)/);
});

test('operator configuration rejects unsafe or incomplete values', () => {
  for (const [key, value] of [
    ['APP_TERMS_URL', 'javascript:alert(1)'],
    ['APP_TERMS_URL', 'https://name:secret@example.org/'],
    ['APP_PRIVACY_URL', 'http://example.org/'],
    ['APP_NOTICES_URL', '//example.org/'],
    ['APP_CREDIT_URL', 'https://example.org/'],
    ['APP_ACCESSIBILITY_URL', 'mailto:help@example.org?bcc=third@example.org'],
    ['APP_OPERATOR_NAME', 'Unexpected\nnewline'],
  ]) {
    assert.throws(() => configureApp(template, source, { [key]: value }), new RegExp(key));
  }
});

test('operator text cannot take the place of the template script marker', () => {
  const html = configureApp(template, source, { APP_OPERATOR_NAME: 'Example /*__APP_JS__*/' });
  assert.match(html, /Example \/\*__APP_JS__\*\/ does not store conversation transcripts/);
  // Locate the single inline script by its exact delimiters; this reads generated HTML, it does not filter input.
  const open = '<script>', close = '</script>';
  const start = html.indexOf(open);
  assert.ok(start >= 0 && html.indexOf(open, start + 1) === -1, 'expected exactly one inline script');
  assert.equal(html.slice(start + open.length, html.indexOf(close, start)), source);
});

test('CSP origin accepts canonical DNS and IP hosts and rejects host delimiters', () => {
  assert.equal(webSocketOrigin(), '');
  assert.equal(webSocketOrigin('https://chat.example.org:8787'), 'wss://chat.example.org:8787');
  assert.equal(webSocketOrigin('https://[2001:db8::1]'), 'wss://[2001:db8::1]');
  assert.equal(webSocketOrigin('http://[::1]:8787'), 'ws://[::1]:8787');
  assert.equal(webSocketOrigin('http://127.0.0.1'), 'ws://127.0.0.1');
  for (const origin of [
    'https://evil;example.org', 'https://evil"example.org', "https://evil'example.org",
    'https://example.org/a', 'https://example.org:443', 'https://bad_name.example',
    'http://chat.example.org',
  ]) assert.throws(() => webSocketOrigin(origin), /APP_ORIGIN/);
});
