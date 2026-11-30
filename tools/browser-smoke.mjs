// Run against your own running WebDriver and app. Uses synthetic text only.
import assert from 'node:assert/strict';
const [app, mode = 'direct'] = process.argv.slice(2);
if (!app || !['direct', 'relay', 'udp', 'tls443', 'auto'].includes(mode)) {
  throw new Error('Usage: node tools/browser-smoke.mjs APP_URL [direct|relay|udp|tls443|auto]');
}
const driver = (process.env.WEBDRIVER_URL || 'http://127.0.0.1:9515').replace(/\/$/, '');
let session;
async function call(method, route, body) {
  const response = await fetch(driver + route, {
    method, headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  });
  const { value } = await response.json();
  if (!response.ok || value?.error) throw new Error(value?.message || 'WebDriver request failed');
  return value;
}
const cmd = (method, route, body) => call(method, '/session/' + session + route, body);
const js = (script, ...args) => cmd('POST', '/execute/sync', {script, args});
const click = id => js('document.getElementById(arguments[0]).click()', id);
const read = id => js('return document.getElementById(arguments[0]).textContent', id);
const use = handle => cmd('POST', '/window', {handle});
async function waitFor(check, stage) {
  const end = Date.now() + 45_000;
  do {
    const result = await check();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 150));
  } while (Date.now() < end);
  throw new Error('Timed out waiting for ' + stage);
}
async function open() {
  await cmd('POST', '/url', {url: app});
  await waitFor(() => js("return !document.getElementById('setup').hidden"), 'pairing setup');
  await js(`
    const mode = arguments[0];
    const NativeRTC = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends NativeRTC {
      constructor(config = {}) {
        const iceServers = [];
        for (const server of config.iceServers || []) {
          const urls = [server.urls].flat().filter(url =>
            mode === 'direct' ? /^stun:/.test(url) :
            mode === 'udp' ? /^turn:[^?]+(?:[?]transport=udp)?$/.test(url) :
            mode === 'tls443' ? /^turns:.*:443(?:[?]transport=tcp)?$/.test(url) : true);
          if (urls.length) iceServers.push({...server, urls});
        }
        super({...config, iceServers, iceTransportPolicy: ['udp','tls443','relay'].includes(mode) ? 'relay' : 'all'});
        window.smokePeer = this;
      }
    };`, mode);
}
async function verifyPath() {
  const result = await cmd('POST', '/execute/async', {args:[],script:`
    const done = arguments[arguments.length - 1];
    window.smokePeer.getStats().then(stats => {
      const all = [...stats.values()];
      const transport = all.find(s=>s.type === 'transport' && s.selectedCandidatePairId);
      const pair = stats.get(transport?.selectedCandidatePairId) ||
        all.find(s=>s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded');
      const local = stats.get(pair?.localCandidateId);
      const remote = stats.get(pair?.remoteCandidateId);
      done({local:local?.candidateType,remote:remote?.candidateType,relayProtocol:local?.relayProtocol});
    },()=>done({}));`});
  assert.ok(result.local && result.remote, 'Browser did not report a selected pair');
  if (mode === 'direct') assert.ok(![result.local,result.remote].includes('relay'));
  if (['udp','tls443','relay'].includes(mode)) {
    assert.equal(result.local, 'relay');
    assert.equal(result.remote, 'relay');
  }
  if (mode === 'udp' || mode === 'tls443') {
    assert.equal(result.relayProtocol, mode === 'udp' ? 'udp' : 'tls', 'Unexpected client-to-TURN transport');
  }
  return result;
}
try {
  const created = await call('POST','/session',{capabilities:{alwaysMatch:{browserName:process.env.BROWSER_NAME || 'chrome'}}});
  session = created.sessionId;
  const host = await cmd('GET','/window');
  await open();
  await js("document.getElementById('participant-name').value = 'Host tester'");
  await click(process.env.F2F_POST_QUANTUM === '1' ? 'start' : 'start-phrase');
  const code = await waitFor(()=>read('pair-code'),'invitation');
  const {handle:guest} = await cmd('POST','/window/new',{type:'tab'});
  await use(guest);
  await open();
  await js("document.getElementById('participant-name').value = 'Guest tester'");
  await js("document.getElementById('join-code').value=arguments[0]",code);
  await click('join');
  await waitFor(()=>js("return !document.getElementById('conversation').hidden"),'guest conversation');
  for (const [sender,recipient,message] of [[host,guest,'Synthetic host message'],[guest,host,'Synthetic guest message']]) {
    await use(sender);
    await js("const c=document.getElementById('compose'); c.value=arguments[0]; c.dispatchEvent(new Event('input',{bubbles:true}))",message);
    await use(recipient);
    await waitFor(async()=>(await read('remote-draft')) === message,'live draft');
    await use(sender);
    await click('finish');
    await use(recipient);
    const name = sender === host ? 'Host tester' : 'Guest tester';
    await waitFor(async()=>(await read('message-history')).includes(name + ': ' + message),'attributed remote commit');
    await use(sender);
    await waitFor(async()=>(await read('message-history')).includes(message + 'Received by the other device'),'peer acknowledgment');
    console.log('Verified application exchange over', await verifyPath());
  }
  await click('end');
  await click('confirm-end');
  await use(host);
  await waitFor(()=>js("return !document.getElementById('setup').hidden"),'peer end');
  console.log('Passed',mode);
} finally {
  if (session) await cmd('DELETE','');
}
