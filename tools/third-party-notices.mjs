import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const components = [
  ['esbuild 0.28.2 generated runtime helpers', 'https://github.com/evanw/esbuild', 'LICENSE-esbuild.txt'],
  ['qrcode-generator 1.4.4', 'https://www.npmjs.com/package/qrcode-generator/v/1.4.4', 'LICENSE-qrcode.txt'],
  ['@serenity-kit/opaque 1.1.0', 'https://www.npmjs.com/package/@serenity-kit/opaque/v/1.1.0', 'LICENSE-opaque.txt'],
  ['opaque-ke 4.0.1', 'https://docs.rs/crate/opaque-ke/4.0.1', 'opaque-ke-LICENSE-MIT.txt', 'opaque-ke-LICENSE-APACHE.txt'],
  ['@rollup/plugin-wasm 6.2.2 browser loader', 'https://github.com/rollup/plugins/tree/wasm-v6.2.2/packages/wasm', 'LICENSE-rollup-wasm.txt'],
  ['OPAQUE WebAssembly dependencies', 'https://github.com/serenity-kit/opaque', 'NOTICE-opaque-wasm.txt'],
  ['ts-mls 1.6.4 (modified)', 'https://github.com/LukaJCB/ts-mls/commit/ddff62aa15d3064fff5d77dda35b3cdf2970870d', 'LICENSE-ts-mls.txt'],
  ['HPKE core, common and ML-KEM', 'https://github.com/dajiaji/hpke-js/commit/a5720a2a0b7b2eee081cf14683262c2d4d8b949d', 'LICENSE-hpke-js.txt', 'LICENSE-hpke-ml-kem.txt'],
  ['mlkem 2.7.2', 'https://www.npmjs.com/package/mlkem/v/2.7.2', 'LICENSE-mlkem.txt'],
  ['noble-post-quantum 0.7.0', 'https://www.npmjs.com/package/@noble/post-quantum/v/0.7.0', 'LICENSE-noble-post-quantum.txt'],
  ['noble-curves 2.3.0', 'https://www.npmjs.com/package/@noble/curves/v/2.3.0', 'LICENSE-noble-curves.txt'],
  ['noble-hashes 2.3.0 and portions of mlkem', 'https://www.npmjs.com/package/@noble/hashes/v/2.3.0', 'LICENSE-noble-hashes.txt'],
  ['noble-curves portions of HPKE', 'https://github.com/paulmillr/noble-curves/tree/b9d49d2b41d550571a0c5be443ecb62109fa3373', 'LICENSE-hpke-noble-curves.txt'],
];

export const componentNames = components.map(([name]) => name);

// Package URLs for each shipped component, submitted to GitHub's dependency
// graph by tools/dependency-snapshot.mjs so vulnerability alerts cover the
// vendored client code. Update them together with the component names above.
// Empty lists mark generated or copied code that has no published package.
// The OPAQUE WebAssembly crates are read from vendor/NOTICE-opaque-wasm.txt.
export const packageUrls = {
  'esbuild 0.28.2 generated runtime helpers': [],
  'qrcode-generator 1.4.4': ['pkg:npm/qrcode-generator@1.4.4'],
  '@serenity-kit/opaque 1.1.0': ['pkg:npm/%40serenity-kit/opaque@1.1.0'],
  'opaque-ke 4.0.1': ['pkg:cargo/opaque-ke@4.0.1'],
  '@rollup/plugin-wasm 6.2.2 browser loader': ['pkg:npm/%40rollup/plugin-wasm@6.2.2'],
  'OPAQUE WebAssembly dependencies': [],
  'ts-mls 1.6.4 (modified)': ['pkg:npm/ts-mls@1.6.4'],
  'HPKE core, common and ML-KEM': ['pkg:npm/%40hpke/core@1.10.1', 'pkg:npm/%40hpke/common@1.13.0', 'pkg:npm/%40hpke/ml-kem@0.3.0'],
  'mlkem 2.7.2': ['pkg:npm/mlkem@2.7.2'],
  'noble-post-quantum 0.7.0': ['pkg:npm/%40noble/post-quantum@0.7.0'],
  'noble-curves 2.3.0': ['pkg:npm/%40noble/curves@2.3.0'],
  'noble-hashes 2.3.0 and portions of mlkem': ['pkg:npm/%40noble/hashes@2.3.0'],
  'noble-curves portions of HPKE': [],
};

function escapeText(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// Used inside the single-file client and by the operator's notices page.
export async function renderNotices() {
  const sections = [];
  for (const [name, url, ...files] of components) {
    const licenses = await Promise.all(files.map(file =>
      readFile(new URL('../vendor/' + file, import.meta.url), 'utf8')
    ));
    sections.push('<details><summary>' + escapeText(name) + '</summary>\n' +
      '<p><a href="' + url + '">Upstream project</a></p>\n' +
      '<pre style="white-space:pre-wrap;overflow-wrap:anywhere">' +
      escapeText(licenses.join('\n')) + '</pre></details>');
  }
  return sections.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(await renderNotices());
}
