import { spawnSync } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { cp, readFile, symlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';

const [source, staging] = process.argv.slice(2).map(path => resolve(path));
const app = pathToFileURL(staging + '/');
for (const dir of ['src', 'service', 'vendor', 'tools']) {
  await cp(resolve(source, dir), new URL(dir, app), {
    recursive: true,
    filter: path => !['node_modules', 'target'].includes(path.split(/[\\/]/).at(-1)),
  });
}
await symlink(resolve(source, 'node_modules'), new URL('node_modules', app));

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== 'cloudflare:workers') return next(specifier, context);
    return { url: 'data:text/javascript,export class DurableObject { constructor(ctx,env){this.ctx=ctx;this.env=env;} }',
      shortCircuit: true };
  },
});
const { default: worker, Room, GroupRoom, WordLobby, TurnQuota } = await import(new URL('service/worker.mjs', app));
hook.deregister();
Object.defineProperty(crypto.subtle, 'timingSafeEqual', { value: timingSafeEqual });
class Storage {
  values = new Map();
  tail = Promise.resolve();
  alarm = null;
  async get(key) { return structuredClone(this.values.get(key)); }
  async put(key, value) {
    const stored = structuredClone(value);
    if (this.shortInitialRoom && key === 'room' && !this.values.has(key)) {
      stored.expiresAt = Date.now() + 4 * 60_000;
    }
    this.values.set(key, stored);
  }
  async getAlarm() { return this.alarm; }
  async setAlarm(at) { this.alarm = at; }
  async delete(keys) { for (const key of [keys].flat()) this.values.delete(key); }
  async deleteAll() { this.values.clear(); }
  transaction(operation) {
    const result = this.tail.then(() => operation(this));
    this.tail = result.catch(() => {});
    return result;
  }
}
class Socket {
  readyState = 0;
  outgoing = [];
  accept() { this.readyState = 1; }
  send(message) {
    if (this.wire) this.wire.send(message);
    else this.outgoing.push(message);
  }
  close(code, reason) {
    this.readyState = 3;
    if (this.wire) this.wire.close(code, reason);
    else this.closing = [code, reason];
  }
  serializeAttachment(value) { this.attachment = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.attachment); }
}
globalThis.WebSocketPair = class {
  constructor() {
    const server = new Socket();
    return { 0: { server }, 1: server };
  }
};
function namespace(Class) {
  const objects = new Map();
  return { getByName(id) {
    if (!objects.has(id)) {
      const storage = new Storage();
      // Put the original pair in the extension window without advancing Worker time.
      storage.shortInitialRoom = Class === Room && objects.size === 0;
      let tail = Promise.resolve();
      const sockets = new Map();
      if (Class === WordLobby) {
        const db = new DatabaseSync(':memory:');
        storage.sql = { exec(query, ...bindings) { return db.prepare(query).all(...bindings); } };
      }
      const object = new Class({
        storage,
        blockConcurrencyWhile(operation) {
          const result = tail.then(operation);
          tail = result.catch(() => {});
          return result;
        },
        acceptWebSocket(socket, tags) {
          socket.accept();
          socket.object = object;
          sockets.set(socket, tags);
        },
        getWebSockets(tag) { return [...sockets].filter(([socket,tags]) => socket.readyState === 1 && (!tag || tags.includes(tag))).map(([socket]) => socket); },
        getTags(socket) { return sockets.get(socket); },
      }, env);
      object.socketResponse = client => ({ status: 101, socket: client.server });
      objects.set(id, object);
    }
    return objects.get(id);
  } };
}
const limit = { limit: async () => ({success: true}) };
const env = { GROUP_MLS_ENABLED: 'true', ROOMS: namespace(Room), GROUPS: namespace(GroupRoom),
  WORD_LOBBY: namespace(WordLobby), TURN_QUOTA: namespace(TurnQuota),
  ROOM_CREATES: limit, ROOM_REQUESTS: limit, WORD_STARTS: limit, WORD_EXCHANGES: limit,
  ROOM_CREATES_SCOPED: limit, ROOM_REQUESTS_SCOPED: limit,
  WORD_POLLS: limit, WORD_POLLS_SCOPED: limit,
  ASSETS: { fetch: () => new Response(html, { headers: assetHeaders }) },
};
const server = createServer(async (req,res) => {
  try {
    if (req.headers.host !== new URL(origin).host) {
      res.writeHead(403);
      res.end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const result = await worker.fetch(new Request(origin + req.url, { method: req.method, headers: req.headers, body }),env);
    res.writeHead(result.status, Object.fromEntries(result.headers));
    res.end(Buffer.from(await result.arrayBuffer()));
  } catch (e) { console.error(e); res.writeHead(500); res.end(); }
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const build = spawnSync(process.execPath,['tools/build.mjs'], { cwd: app, env: {...process.env, APP_ORIGIN: origin}, stdio:'inherit' });
if (build.status !== 0) process.exit(build.status);
const html = await readFile(new URL('public/index.html', app));
const assetHeaders = {'Content-Type': 'text/html; charset=utf-8'};
for (const line of (await readFile(new URL('service/asset-headers',app), 'utf8')).split('\n')) {
  const match = /^  ([-\w]+): (.+)$/.exec(line);
  if (match) assetHeaders[match[1]] = match[2];
}

const wss = new WebSocketServer({ noServer: true });
const syntheticPairs = new Map();
function syntheticUpgrade(req, socket, head) {
  const match = /^\/synthetic-rtc\/([\da-f-]{36})\/(host|guest)$/.exec(req.url);
  if (!match) return false;
  const [, id, side] = match;
  const counterpart = side === 'host' ? 'guest' : 'host';
  const peers = syntheticPairs.get(id) ?? {};
  if (peers[side]) { socket.destroy(); return true; }
  syntheticPairs.set(id, peers);
  wss.handleUpgrade(req, socket, head, wire => {
    peers[side] = wire;
    wire.on('message', bytes => peers[counterpart]?.send(bytes.toString()));
    wire.on('close', () => {
      syntheticPairs.delete(id);
      peers[counterpart]?.close();
    });
    if (peers[counterpart]) for (const peer of Object.values(peers)) peer.send('connected');
  });
  return true;
}
server.on('upgrade', async (req, socket, head) => {
  if (req.headers.host !== new URL(origin).host || req.headers.origin !== origin) {
    socket.destroy();
    return;
  }
  if (syntheticUpgrade(req, socket, head)) return;
  socket.on('error', error => { if(error.code !== 'ECONNRESET') console.error(error); });
  try {
    const result = await worker.fetch(new Request(origin + req.url, {headers: req.headers}), env);
    if (result.status !== 101) {
      socket.end('HTTP/1.1 ' + result.status + ' Rejected\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, wire => {
      const edge = result.socket;
      edge.wire = wire;
      wire.on('message', data => {
        Promise.resolve(edge.object?.webSocketMessage(edge, data.toString())).catch(console.error);
      });
      wire.on('close', (code, reason) => {
        edge.readyState = 3;
        Promise.resolve(edge.object?.webSocketClose(edge, code, reason.toString(), true)).catch(console.error);
      });
      for (const message of edge.outgoing) wire.send(message);
      if (edge.closing) wire.close(...edge.closing);
    });
  } catch(e) { console.error(e); socket.destroy(); }
});
console.log(origin);
