import { renderNotices } from './third-party-notices.mjs';
import { configureApp, escapeHtml, webSocketOrigin } from './app-config.mjs';
import { build } from 'esbuild';
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const result = await build({
  absWorkingDir: root, entryPoints: ['src/ui.js'], write: false,
  bundle: true, format: 'iife', target: ['es2020'], minify: false, legalComments: 'inline'
});
const source = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const template = await readFile(path.join(root, 'src/index.html'), 'utf8');
const digest = createHash('sha256').update(source).digest('base64');
const wsOrigin = webSocketOrigin(process.env.APP_ORIGIN);
const policy = "default-src 'none'; script-src 'sha256-" + digest + "' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'" + (wsOrigin ? ' ' + wsOrigin : '') + "; base-uri 'none'; form-action 'none'; object-src 'none'";
const notices = '<details id="third-party-notices"><summary>Bundled software licenses</summary>\n' +
  await renderNotices() + '\n</details>';
const html = configureApp(template, source)
  .replace(/<head>/i, () => '<head>\n<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(policy) + '">')
  .replace('</footer>', () => notices + '</footer>');
await mkdir(path.join(root,'public'), {recursive:true});
await writeFile(path.join(root,'public/index.html'),html);

// Static Assets consumes this deployment metadata; browsers receive one HTML document.
await copyFile(path.join(root,'service/asset-headers'), path.join(root,'public/_headers'));
