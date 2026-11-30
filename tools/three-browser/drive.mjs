import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = process.argv[2];
assert.match(app, /^http:\/\/127\.0\.0\.1:\d+$/);
const chrome = process.env.CHROME_BIN;
const postQuantum = process.env.F2F_POST_QUANTUM === '1';
const nativeRtc = process.env.F2F_NATIVE_RTC === '1';
const browsers = [];
let serial = 0;

async function closeBrowsers() {
  await Promise.all(browsers.map(async ({ socket, browser, profile }) => {
    socket?.close();
    if (browser.pid && browser.exitCode === null && !browser.signalCode) {
      const exited = new Promise(resolve => browser.once('exit', resolve));
      browser.kill();
      await exited;
    }
    await rm(profile, { recursive: true, force: true });
  }));
}

for (const [signal, exitCode] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.once(signal, async () => {
    await closeBrowsers();
    process.exit(exitCode);
  });
}

async function until(check, stage, timeout = 45000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 150));
  } while (Date.now() < deadline);
  throw new Error('Timed out: ' + stage);
}

function command(peer, method, params = {}, sessionId) {
  const { socket, pending } = peer;
  return new Promise((resolve, reject) => {
    const id = ++serial;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Browser command timed out: ' + method));
    }, 10000);
    pending.set(id, result => {
      clearTimeout(timeout);
      if (result.error) reject(new Error('Browser command failed: ' + method));
      else resolve(result.result);
    });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
}

async function evaluate(peer, fn, ...args) {
  const result = await command(peer, 'Runtime.evaluate', {
    expression: '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')',
    awaitPromise: true, returnByValue: true,
  }, peer.sessionId);
  if (result.exceptionDetails) throw new Error('Page script failed');
  return result.result.value;
}

const get = (peer, id) => evaluate(peer, id => document.getElementById(id)?.textContent, id);
const phrase = async (peer, id) => {
  const value = await get(peer, id);
  return /^[1-9]\d{3}(?: [a-z]+){3}$/.test(value?.trim() ?? '') ? value.trim() : null;
};
async function protectedCode(peer, id) {
  const value = (await get(peer, id))?.trim();
  if (value && /^[0-9A-HJKMNP-TV-Z-]+$/.test(value) && value.replaceAll('-', '').length === 52) return value;
}
const click = (peer, id) => evaluate(peer, id => document.getElementById(id).click(), id);
const shown = (peer, id) => evaluate(peer, id => document.getElementById(id)?.hidden === false, id);

async function open() {
  const profile = await mkdtemp(join(tmpdir(), 'f2f-browser-'));
  const browser = spawn(chrome, [
    '--headless=new', '--remote-debugging-port=0', '--disable-background-networking',
    '--disable-component-update', '--disable-default-apps', '--no-first-run', '--no-default-browser-check',
    ...(nativeRtc ? ['--allow-loopback-in-peer-connection'] : []),
    '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: 'ignore' });
  const peer = { profile, browser, pending: new Map() };
  browsers.push(peer);
  let startError;
  browser.once('error', error => { startError = error; });
  const port = await until(async () => {
    if (startError) throw startError;
    if (browser.exitCode !== null) throw new Error('Chromium startup exited: ' + browser.exitCode);
    const contents = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
    return contents && contents.trim().split('\n');
  }, 'Chromium debugging port', 10000);
  const socket = peer.socket = new WebSocket('ws://127.0.0.1:' + port[0] + port[1]);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  socket.addEventListener('message', ({ data }) => {
    const result = JSON.parse(data);
    // Only replies to commands this driver sent carry one of its integer ids.
    if (!Number.isSafeInteger(result.id)) return;
    const callback = peer.pending.get(result.id);
    if (typeof callback !== 'function') return;
    peer.pending.delete(result.id);
    callback(result);
  });
  const tab = await until(async () =>
    (await command(peer, 'Target.getTargets')).targetInfos.find(tab => tab.type === 'page'),
    'initial Chromium page');
  const { sessionId } = await command(peer, 'Target.attachToTarget', { targetId: tab.targetId, flatten: true });
  peer.sessionId = sessionId;
  await command(peer, 'Runtime.enable', {}, sessionId);
  const navigation = await command(peer, 'Page.navigate', { url: app }, sessionId);
  if (navigation.errorText) throw new Error('Local navigation failed: ' + navigation.errorText);
  await until(() => shown(peer, 'setup'), 'pairing setup');
  assert.ok(await shown(peer, 'live-notice'));
  await evaluate(peer, (postQuantum, useNativeRtc) => {
    window.groupTestWires = [];
    window.testPeerConnections = [];
    window.testRequests = [];
    window.testRenewalTimes = [];
    window.testInitialGroupDeadline = null;
    window.testBlockedApproval = 0;
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async (url, options) => {
      const response = await nativeFetch(url, options);
      const path = new URL(typeof url === 'string' ? url : url.url, location.href).pathname;
      window.testRequests.push({
        method: options?.method ?? 'GET',
        endpoint: path.split('/').slice(0, 3).join('/'),
        status: response.status,
      });
      return response;
    };
    const localTime = Date.now.bind(Date);
    window.testClockDrift = 0;
    window.testReceivedDrafts = [];
    Date.now = () => localTime() + window.testClockDrift;
    const NativeWebSocket = window.WebSocket;
    window.WebSocket = class extends NativeWebSocket {
      constructor(url, protocols) {
        super(url, protocols);
        if (/\/api\/groups\//.test(this.url)) {
          window.groupTestWires.push(this);
          this.addEventListener('message', ({ data }) => {
            const frame = JSON.parse(data);
            if (frame.type === 'ready' && window.testInitialGroupDeadline === null) {
              window.testInitialGroupDeadline = frame.expiresAt;
            }
            if (frame.type === 'renewal' || frame.type === 'room-extended') {
              window.testRenewalTimes.push(frame.next ?? frame.expiresAt);
            }
          });
        }
      }
    };
    if (useNativeRtc) {
      const NativeRTC = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends NativeRTC {
        constructor(config) {
          super(config);
          window.testPeerConnections.push(this);
          this.addEventListener('datachannel', event => { this.channel = event.channel; });
        }
        createDataChannel(...args) { return this.channel = super.createDataChannel(...args); }
      };
      return;
    }
    class TestChannel extends EventTarget {
      label = 'text';
      ordered = true;
      readyState = 'connecting';
      bufferedAmount = 0;
      send(data) {
        const frame = JSON.parse(data);
        if (window.testBreakOnApproval && (postQuantum ? frame.type === 'pq-data'
          : frame.type === 'group-control' && frame.control.type === 'approval')) {
          window.testBreakOnApproval = false;
          ++window.testBlockedApproval;
          this.wire.close(4002, 'Test approval channel interruption');
          return;
        }
        this.wire.send(data);
      }
      close() { this.wire?.close(); }
    }
    window.RTCPeerConnection = class extends EventTarget {
      connectionState = 'new';
      configuration = {};
      constructor() {
        super();
        window.testPeerConnections.push(this);
      }
      createDataChannel() { return this.channel = new TestChannel(); }
      async createOffer() { return { type: 'offer', sdp: crypto.randomUUID() }; }
      async createAnswer() { return { type: 'answer', sdp: this.remoteDescription.sdp }; }
      async setLocalDescription(description) {
        this.localDescription = description;
        if (description.type !== 'answer') return;
        this.channel = new TestChannel();
        const event = new Event('datachannel');
        event.channel = this.channel;
        this.dispatchEvent(event);
        this.connect(description.sdp, 'guest');
      }
      async setRemoteDescription(description) {
        this.remoteDescription = description;
        if (description.type === 'answer') this.connect(description.sdp, 'host');
      }
      connect(id, side) {
        const socket = this.channel.wire = new WebSocket('ws://' + location.host + '/synthetic-rtc/' + id + '/' + side);
        socket.addEventListener('message', ({data}) => {
          if (data !== 'connected') {
            const frame = JSON.parse(data);
            if (frame.type === 'draft') window.testReceivedDrafts.push(frame.text);
            this.channel.dispatchEvent(new MessageEvent('message', {data}));
            return;
          }
          this.connectionState = 'connected';
          this.channel.readyState = 'open';
          this.dispatchEvent(new Event('connectionstatechange'));
          this.channel.dispatchEvent(new Event('open'));
        });
        socket.addEventListener('close', () => {
          this.channel.readyState = 'closed';
          this.channel.dispatchEvent(new Event('close'));
        });
      }
      async getStats() { return new Map(); }
      close() {
        this.connectionState = 'closed';
        this.channel?.close();
      }
    };
  }, postQuantum, nativeRtc);
  return peer;
}

let host, guest, third;
try {
  [host, guest, third] = await Promise.all([open(), open(), open()]);
  const peers = [host, guest, third];
  const fill = (peer, id, value, input = false) => evaluate(peer, (id, value, input) => {
    const node = document.getElementById(id);
    node.value = value;
    if (input) node.dispatchEvent(new Event('input', { bubbles: true }));
  }, id, value, input);
  const allShown = async (members, id) => (await Promise.all(members.map(peer => shown(peer,id)))).every(Boolean);
  const contains = async (members, id, value) =>
    (await Promise.all(members.map(peer => get(peer,id)))).every(actual => actual?.includes(value));
  const pairMessage = async (sender, recipient, value) => {
    await fill(sender, 'compose', value, true);
    await until(async () => await get(recipient, 'remote-draft') === value, 'pair live draft');
    await click(sender, 'finish');
    await until(() => contains([recipient], 'message-history', value), 'pair finished message');
    await until(() => evaluate(sender, value => [...document.querySelectorAll('#message-history li')].some(
      entry => entry.textContent.includes(value) && entry.textContent.includes('Received by the other device'),
    ), value), 'receipt for this pair message');
  };
  await Promise.all(peers.map((peer, index) => evaluate(peer, index => {
    window.testClockDrift = [5 * 60_000, -3 * 60_000, 7 * 60_000][index];
  }, index)));
  await Promise.all(peers.map((peer, index) => fill(peer,'participant-name',['Synthetic Alice','Synthetic Bob','Synthetic Casey'][index])));
  await click(host, postQuantum ? 'start' : 'start-phrase');
  const code = await until(() => postQuantum ? protectedCode(host, 'pair-code') : phrase(host, 'word-code'),
    'two-person invitation');
  await fill(guest, 'join-code', code);
  await click(guest, 'join');
  await until(() => allShown([host, guest], 'conversation'), 'both conversations', 10000);
  await pairMessage(host, guest, 'Synthetic private two-person message');
  const mode = postQuantum ? 'Post-quantum' : 'Classical';
  assert.ok(await contains([host, guest], 'pair-protection', mode + ' protection'));
  if (nativeRtc) {
    for (const peer of [host, guest]) {
      const selected = await evaluate(peer, async () => {
        const stats = await window.testPeerConnections.at(-1).getStats();
        const transport = [...stats.values()].find(entry => entry.selectedCandidatePairId);
        const pair = stats.get(transport?.selectedCandidatePairId);
        return [stats.get(pair?.localCandidateId)?.candidateType, stats.get(pair?.remoteCandidateId)?.candidateType];
      });
      assert.ok(selected.every(type => type === 'host'), 'Expected native direct host ICE');
    }
  }
  console.log(mode + ' pair admission under clock skew, live draft, commit, and receipt passed.');
  const pairConnections = peer => evaluate(peer, () => window.testPeerConnections.length);
  const priorConnectionCounts = await Promise.all([host, guest].map(pairConnections));
  await evaluate(guest, () => {
    const channel = window.testPeerConnections.at(-1).channel;
    if (channel.wire) channel.wire.close(4002, 'Test data channel interruption');
    else channel.close();
  });
  await until(async () => (await Promise.all([host, guest].map(pairConnections))).every(
    (count, index) => count > priorConnectionCounts[index],
  ), 'replacement peer connections on both browsers');
  await until(() => contains([host, guest], 'connection-status', 'Connected privately.'), 'replacement authentication');
  await Promise.all([host, guest].map((peer, index) => evaluate(peer, index => {
    const oldPeer = window.testPeerConnections[index];
    oldPeer.channel.dispatchEvent(new Event('error'));
    oldPeer.channel.dispatchEvent(new MessageEvent('message', {data: 'not an active channel frame'}));
  }, priorConnectionCounts[index] - 1)));
  await pairMessage(guest, host, 'Message after replacing the interrupted pair data channel');
  console.log('Pair data channel replacement recovered on both browsers and ignored stale channel events.');
  await until(() => shown(host, 'invite-group'), 'invite affordance');
  const retainedDraft = 'Unfinished private draft retained across the group';
  await fill(host, 'compose', retainedDraft, true);
  await until(async () => await get(guest, 'remote-draft') === retainedDraft, 'private draft before invitation');
  await click(guest, 'end');
  assert.equal(await evaluate(guest, () => document.querySelector('#end-dialog').open), true);
  await click(host, 'invite-group');
  const groupCode = await until(() => postQuantum ? protectedCode(host, 'group-code') : phrase(host, 'group-words'),
    'group invitation');
  await until(() => shown(third, 'join-group'), 'third-person join affordance');
  await fill(third, 'join-code', groupCode);
  await click(third, 'join-group');
  await until(() => allShown(peers, 'group-approval'), 'all three group approval prompts');
  assert.equal(await evaluate(guest, () => document.querySelector('#end-dialog').open), false);
  for (const peer of peers) {
    assert.ok(await evaluate(peer, () => {
      const focus = document.activeElement;
      const roster = document.getElementById('group-roster');
      const approve = document.getElementById('group-approve');
      const follows = (first, second) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
      return focus.tagName.match(/^H[1-6]$/) && follows(focus, roster) && follows(roster, approve);
    }), 'Approval must focus a heading before the visible roster and the consent control');
  }
  const sas = await Promise.all(peers.map(peer => get(peer,'group-verification')));
  assert.equal(sas[0]?.match(/\b[0-9a-f]{8}\b/g)?.length, postQuantum ? 12 : 4);
  assert.ok(await contains(peers, 'group-protection', mode + ' protection'));
  assert.ok(sas.every(x => x === sas[0]), 'SAS values differ across participants');
  for (const peer of peers) {
    const roster = await get(peer, 'group-roster');
    for (const number of [1, 2, 3]) assert.match(roster, new RegExp('Participant ' + number));
    assert.doesNotMatch(roster, /Synthetic Alice|Synthetic Bob|Synthetic Casey/);
  }
  await click(host, 'group-approve');
  if (nativeRtc) await click(guest, 'group-approve');
  else {
    const guestBeforeApproval = await pairConnections(guest);
    await evaluate(guest, () => { window.testBreakOnApproval = true; });
    await click(guest, 'group-approve');
    await until(() => evaluate(guest, () => window.testBlockedApproval === 1), 'interrupted group approval');
    await until(async () => await pairConnections(guest) > guestBeforeApproval, 'fresh pair channel after interrupted approval');
  }
  assert.ok(!(await allShown(peers,'group-content')), 'Opened before third approval');
  await click(third, 'group-approve');
  await until(() => allShown(peers, 'group-content'), 'all three group conversations');
  for (const name of ['Synthetic Alice','Synthetic Bob','Synthetic Casey']) {
    await until(() => contains(peers, 'group-roster', name), 'authenticated group label');
  }
  for (const peer of [host, guest]) {
    assert.equal(await get(peer, 'group-pair-text'), '');
    await evaluate(peer, () => document.querySelector('#group-pair-archive > summary').click());
  }
  await until(() => contains([host,guest], 'group-pair-text', 'Synthetic private two-person message'), 'opening the private transcript archive');
  for (const peer of [host, guest]) {
    await evaluate(peer, () => document.querySelector('#group-pair-archive > summary').click());
  }
  await until(async () => (await Promise.all([host, guest].map(peer => get(peer, 'group-pair-text'))))
    .every(text => text === ''), 'releasing collapsed private transcript previews');
  assert.ok(!(await shown(third, 'group-pair-archive')));
  assert.ok(!(await get(third, 'group-pair-text')).includes('Synthetic private two-person message'));
  console.log(mode + ' group admission, verification code, unanimous approval, and private pair history passed.');
  for (let i=0; i<peers.length; i++) {
    const sender = peers[i];
    const recipients = peers.filter(peer => peer !== sender);
    const value = 'Synthetic MLS browser message ' + i;
    await fill(sender, 'group-compose', value, true);
    await until(() => contains(recipients, 'group-drafts', value), 'group live draft from ' + i);
    await click(sender, 'group-finish');
    await until(() => contains(peers, 'group-history', value), 'group finished message from ' + i);
  }
  console.log('Encrypted group typing and finished messages from every browser passed.');
  await until(() => allShown(peers, 'group-extend'), 'group extension available');
  await click(guest, 'group-extend');
  await until(() => contains(peers, 'group-time', 'Group conversation extended until'), 'group extension visible on every browser');
  const renewalTimes = await Promise.all(peers.map(peer => evaluate(peer, () => window.testRenewalTimes.at(-1))));
  const initialDeadlines = await Promise.all(peers.map(peer => evaluate(peer, () => window.testInitialGroupDeadline)));
  assert.ok(Number.isSafeInteger(initialDeadlines[0]));
  assert.ok(initialDeadlines.every(expiry => expiry === initialDeadlines[0]), 'Initial group deadlines differ');
  assert.deepEqual(renewalTimes, initialDeadlines.map(expiry => expiry + 25 * 60_000));
  console.log('A user-requested group renewal updated all browsers to the same deadline.');
  const groupWireCount = peer => evaluate(peer, () => window.groupTestWires.length);
  const beforeForwardJump = await groupWireCount(third);
  await evaluate(third, () => {
    window.testClockDrift += 2 * 60 * 60_000;
    window.dispatchEvent(new Event('focus'));
  });
  await until(async () => await groupWireCount(third) > beforeForwardJump,
    'new relay handshake after a two-hour wall clock jump');
  await until(() => evaluate(third, () => !document.getElementById('group-finish').disabled),
    'group sending after forward browser clock drift');
  await fill(third, 'group-compose', 'Synthetic group draft after the clock moved forward', true);
  await until(() => contains([host, guest], 'group-drafts', 'Synthetic group draft after the clock moved forward'),
    'fresh group draft delivered following forward clock drift');
  await click(third, 'group-finish');
  await until(() => contains(peers, 'group-history', 'Synthetic group draft after the clock moved forward'),
    'group message delivered following forward clock drift');
  await evaluate(third, () => {
    window.testClockDrift -= 2 * 60 * 60_000;
    window.dispatchEvent(new Event('focus'));
  });
  await until(() => evaluate(third, () => !document.getElementById('group-finish').disabled),
    'group sending after backward browser clock drift');
  await fill(third, 'group-compose', 'Synthetic group draft after the clock moved backward', true);
  await until(() => contains([host, guest], 'group-drafts', 'Synthetic group draft after the clock moved backward'),
    'fresh group draft delivered following clock drift');
  await click(third, 'group-finish');
  await until(() => contains(peers, 'group-history', 'Synthetic group draft after the clock moved backward'),
    'group message delivered following clock drift');
  console.log('Initial browser clock offsets and two-hour wall clock jumps in each direction preserved group delivery.');
  const beforeClose = await groupWireCount(third);
  await evaluate(third, () => window.groupTestWires.at(-1).close(4001, 'Synthetic connection interruption'));
  await until(() => evaluate(third, beforeClose =>
    window.groupTestWires.length > beforeClose && window.groupTestWires.at(-1).readyState === WebSocket.OPEN, beforeClose),
    'group relay reconnect');
  await until(() => evaluate(third, () => !document.getElementById('group-finish').disabled),
    'group sending restored after authenticated recovery');
  await fill(third, 'group-compose', 'Synthetic group draft after connection interruption', true);
  await until(() => contains([host, guest], 'group-drafts', 'Synthetic group draft after connection interruption'),
    'fresh group draft delivered after recovery');
  await click(third, 'group-finish');
  await until(() => contains(peers, 'group-history', 'Synthetic group draft after connection interruption'),
    'group message delivered after recovery');
  console.log('A closed group WebSocket reconnected and authenticated recovery restored group drafting and commit.');
  await click(third,'group-leave');
  await click(third,'group-confirm-exit');
  await until(() => allShown(peers,'group-clear'), 'closed groups');
  await until(() => allShown([host,guest],'group-return'), 'return affordance');
  assert.ok(!(await shown(third, 'group-return')));
  for (const peer of peers) assert.equal(await evaluate(peer, () => document.getElementById('group-compose').readOnly), true);
  await evaluate(host, () => document.querySelector('#group-pair-archive > summary').click());
  await until(() => contains([host], 'group-pair-text', 'Synthetic private two-person message'), 'reopening the closed group’s private transcript archive');
  const beforeCancel = await Promise.all(['group-history', 'group-pair-text'].map(id => get(host, id)));
  const clearOpen = peer => evaluate(peer, () => document.getElementById('group-clear-dialog')?.open);
  await click(host, 'group-clear');
  assert.equal(await clearOpen(host), true);
  assert.equal(await evaluate(host, () => document.activeElement.id), 'group-keep-transcripts');
  await click(host, 'group-keep-transcripts');
  assert.equal(await clearOpen(host), false);
  assert.deepEqual(await Promise.all(['group-history', 'group-pair-text'].map(id => get(host, id))), beforeCancel);
  console.log('Clear cancellation preserved the group and private pair transcripts.');
  await click(host, 'group-return');
  await click(host, 'group-stay');
  assert.ok(await shown(host, 'group-content'));
  await click(host, 'group-return');
  await click(host, 'group-confirm-return');
  const privateDraftCount = await evaluate(guest, text => window.testReceivedDrafts.filter(draft => draft === text).length, retainedDraft);
  await click(guest, 'group-return');
  await click(guest, 'group-confirm-return');
  await until(() => allShown([host,guest], 'conversation'), 'return to pair');
  await until(async () => await get(guest, 'remote-draft') === retainedDraft, 'retained private draft restored to the peer');
  if (!postQuantum && !nativeRtc) {
    await until(() => evaluate(guest, (text, previous) => window.testReceivedDrafts.filter(draft => draft === text).length > previous,
      retainedDraft, privateDraftCount), 'a fresh private draft frame after both returns');
  }
  assert.ok(!(await get(third, 'group-drafts')).includes(retainedDraft));
  await pairMessage(guest, host, 'Synthetic two-person message after group close');
  assert.ok(!(await get(third, 'group-history')).includes('Synthetic two-person message after group close'));
  console.log('Graceful close reached all browsers, pair returned by mutual action, and third excluded from subsequent pair traffic.');
  await click(third, 'group-clear');
  await click(third, 'group-confirm-clear');
  await until(() => shown(third, 'setup'), 'setup after confirming group clear');
  assert.equal(await get(third, 'group-history'), '');
  assert.ok(await contains([host,guest], 'message-history', 'Synthetic two-person message after group close'));
  console.log('Confirming clear removed the group history on that device only.');
} catch (error) {
  console.error(error.stack);
  const diagnostics = await Promise.all([host, guest, third].filter(Boolean).map(peer => evaluate(peer, () => ({
    requests: window.testRequests,
    rtc: window.testPeerConnections.map(pc => [pc.connectionState, pc.iceGatheringState, pc.iceConnectionState]),
    groupSocketCount: window.groupTestWires.length,
    state: Object.fromEntries([
      'setup', 'pairing', 'conversation', 'connection-status', 'word-status', 'route-status',
      'group', 'group-invitation', 'group-approval', 'group-content', 'group-roster',
      'group-return', 'group-clear', 'group-compose-error',
    ].map(id => {
      const node = document.getElementById(id);
      const capturesText = id.endsWith('status') || id === 'group-roster' || id === 'group-compose-error';
      return [id, node?.hidden ? 'hidden' : capturesText ? node?.textContent : 'visible'];
    })),
  }))));
  console.dir(diagnostics, { depth: null });
  process.exitCode = 1;
} finally {
  await closeBrowsers();
}
