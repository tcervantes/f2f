// Prints a GitHub dependency-graph snapshot for the code shipped in the
// standalone client. Vendored files have no package manifest, so GitHub
// cannot detect them on its own. Used by .github/workflows/dependency-submission.yml.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { componentNames, packageUrls } from './third-party-notices.mjs';

// Crates listed in the OPAQUE WebAssembly notice, as "name version — license".
export async function opaqueWasmCrates() {
  const notice = await readFile(new URL('../vendor/NOTICE-opaque-wasm.txt', import.meta.url), 'utf8');
  const crates = [];
  for (const match of notice.matchAll(/^([A-Za-z0-9_-]+) (\d[0-9A-Za-z.+-]*) — /gm)) {
    crates.push('pkg:cargo/' + match[1] + '@' + match[2]);
  }
  return crates;
}

export async function buildSnapshot({ sha, ref, jobId, detectorUrl, scanned }) {
  const missing = componentNames.filter(name => !(name in packageUrls));
  if (missing.length) throw new Error('No package URLs recorded for: ' + missing.join(', '));
  const resolved = {};
  for (const name of componentNames) {
    for (const url of packageUrls[name]) {
      resolved[url] = { package_url: url, relationship: 'direct', scope: 'runtime' };
    }
  }
  const crates = await opaqueWasmCrates();
  if (crates.length === 0) throw new Error('No crates found in vendor/NOTICE-opaque-wasm.txt');
  for (const url of crates) {
    resolved[url] ??= { package_url: url, relationship: 'indirect', scope: 'runtime' };
  }
  return {
    version: 0,
    sha,
    ref,
    job: { correlator: 'vendored-client', id: String(jobId) },
    detector: { name: 'Face-to-Face Text vendored inventory', version: '1.0.0', url: detectorUrl },
    scanned,
    manifests: {
      'public/index.html': {
        name: 'public/index.html',
        file: { source_location: 'public/index.html' },
        resolved,
      },
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  for (const key of ['GITHUB_SHA', 'GITHUB_REF', 'GITHUB_RUN_ID', 'GITHUB_SERVER_URL', 'GITHUB_REPOSITORY']) {
    if (!env[key]) throw new Error(key + ' is not set');
  }
  const snapshot = await buildSnapshot({
    sha: env.GITHUB_SHA,
    ref: env.GITHUB_REF,
    jobId: env.GITHUB_RUN_ID,
    detectorUrl: env.GITHUB_SERVER_URL + '/' + env.GITHUB_REPOSITORY,
    scanned: new Date().toISOString(),
  });
  process.stdout.write(JSON.stringify(snapshot, null, 2) + '\n');
}
