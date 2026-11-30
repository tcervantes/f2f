import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

if (!process.env.CHROME_BIN) {
  throw new Error('Set CHROME_BIN to a Chromium executable or launcher.');
}
const source = resolve(process.argv[2] ?? fileURLToPath(new URL('../../', import.meta.url)));
const staging = await mkdtemp(join(tmpdir(), 'f2f-three-browser-'));
const spawnScript = (name, args, stdio) =>
  spawn(process.execPath, [fileURLToPath(new URL(name, import.meta.url)), ...args], { stdio });
const server = spawnScript('local-relay.mjs', [source, staging], ['ignore', 'pipe', 'inherit']);
const serverExit = once(server, 'exit');
const lines = createInterface({ input: server.stdout });
let driver;
let interrupted;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    interrupted = signal === 'SIGINT' ? 130 : 143;
    if (driver) driver.kill(signal);
    else server.kill(signal);
  });
}

try {
  const url = await new Promise((resolveUrl, reject) => {
    lines.on('line', line => {
      if (/^http:\/\/127\.0\.0\.1:\d+$/.test(line)) resolveUrl(line);
      else console.log(line);
    });
    server.once('exit', code => reject(new Error('Test relay exited before startup: ' + code)));
    server.once('error', reject);
  });
  driver = spawnScript('drive.mjs', [url], 'inherit');
  const [code] = await once(driver, 'exit');
  process.exitCode = interrupted ?? code ?? 1;
} finally {
  server.kill();
  await serverExit;
  lines.close();
  await rm(staging, { recursive: true, force: true });
}
