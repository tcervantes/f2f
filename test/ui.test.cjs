const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { groupProtocolVersion, postQuantumGroupProtocolVersion, utf8ByteLength } = require("../src/group-wire.js");

const sourceRoot = path.join(__dirname, "../src");
const html = fs.readFileSync(path.join(sourceRoot, "index.html"), "utf8");
const source = fs.readFileSync(path.join(sourceRoot, "ui.js"), "utf8")
  .replace(/^import [\s\S]*? from ".*?";\n/gm, "");

async function startUI({
  drawQR = async () => {},
  href = "https://test.example/",
  isSecureContext = true,
  start = true,
  wordProvider = (_code, { onReady }) => {
    onReady("7204 apple bowl zebra");
    return Promise.resolve();
  },
  parseWordCode = () => null,
  parsePairingCode,
  joinWordInvitation,
  joinDeadline,
  serverNow,
  wallClock = Date,
  copySucceeds = true,
  storage = new Map(),
  schedule = setTimeout,
  unschedule = clearTimeout,
  groupCapability = false,
  groupPqCapability = false,
  postQuantum = false,
  postQuantumAvailable = postQuantum,
  probePostQuantum = async () => postQuantumAvailable,
  useDefaultInvitation = postQuantumAvailable,
} = {}) {
  const invitation = { code: "synthetic", room: "room", guestToken: "guest", guestVerifier: "verifier", postQuantum };
  const elements = new Map();
  let focus;
  let peer;
  let cleanedURL;
  let group;
  let readFragment;
  let capabilityRequests = 0;
  let invitationOptions;
  let transcriptFormats = 0;
  const downloaded = [];
  const copied = [];
  const { normalizePeerName } = await import("../src/rtc.js");
  const { createTranscript } = await import("../src/transcript.js");
  const display = await import("../src/display.js");
  class WordPairingError extends Error {
    constructor(message, reason) {
      super(message);
      this.reason = reason;
    }
  }

  class Element {
    value = "";
    textContent = "";
    children = [];
    callbacks = {};
    style = new Map();
    attributes = new Map();
    scrollHeight = 100;
    clientHeight = 100;
    scrollTop = 0;

    addEventListener(name, callback) { this.callbacks[name] = callback; }
    dispatch(name, detail = {}) { this.callbacks[name]({ preventDefault() {}, ...detail }); }
    replaceChildren(...nodes) {
      for (const node of this.children) {
        if (node instanceof Element) node.parentElement = undefined;
      }
      this.children = [];
      this.append(...nodes);
    }
    append(...nodes) {
      for (const node of nodes) {
        if (node instanceof Element) {
          if (node.parentElement) node.remove();
          node.parentElement = this;
        }
        this.children.push(node);
      }
    }
    remove() {
      const children = this.parentElement.children;
      children.splice(children.indexOf(this), 1);
      this.parentElement = undefined;
    }
    showModal() { this.open = true; }
    close() { this.open = false; }
    setAttribute(name, value) { this.attributes.set(name, value); }
    hasAttribute(name) { return this.attributes.has(name); }
    removeAttribute(name) { this.attributes.delete(name); }
    getContext() { return { clearRect() {}, drawImage() {} }; }
    contains() { return false; }
    focus() { focus = this; }
  }

  class PeerSession {
    callbacks = {};
    drafts = [];
    commits = [];

    constructor(options) { peer = this; this.options = options; this.postQuantum = options.pairingSession.postQuantum; }
    addEventListener(name, callback) { this.callbacks[name] = callback; }
    emit(name, detail) { this.callbacks[name]({ detail }); }
    status(state) { this.emit("status", { state, message: state }); }
    start() { this.status("connecting"); }
    close() { this.status("closed"); }
    sendDraft(text) { this.drafts.push(text); }

    sendCommit(text) {
      if (this.rejectSend) throw new Error("Synthetic interruption");
      this.commits.push(text);
      this.afterCommit?.("synthetic-commit-id");
      return "synthetic-commit-id";
    }
  }

  class GroupController {
    callbacks = {};
    drafts = [];
    commits = [];
    seat = "a";

    constructor(options) {
      this.options = options;
      if (!options.pair) this.seat = "c";
      group = this;
    }

    addEventListener(name, callback) { this.callbacks[name] = callback; }
    emit(name, detail) { this.callbacks[name]?.({ detail }); }
    status(state, message = state) {
      this.canReturn = Boolean(this.options.pair) && ["left", "closed", "error"].includes(state);
      this.emit("status", { state, message });
    }
    invite() {
      this.postQuantum = this.options.pair?.postQuantum && this.options.groupPqEnabled;
      this.emit("invitation", {
        fragment: "#group=fixture", code: "secret", postQuantum: this.postQuantum,
        words: this.postQuantum ? undefined : "1234 apple bowl zebra",
      });
    }
    join(code) { this.code = code; }
    approve() { this.approved = true; }
    decline() { this.status(this.options.pair ? "pair" : "closed"); }
    close() { this.status("departing", "You left the group on this device. Waiting for confirmation."); }
    destroy() {}
    returnToPair() { this.status("pair"); }
    sendDraft(text) { this.drafts.push(text); }
    setDraftBlocked(blocked) { this.draftBlocked = blocked; }
    async sendCommit(text) { this.commits.push(text); return "group-message"; }
  }

  for (const [, id, remaining] of html.matchAll(/\bid="([^"]+)"([^>]*)>/g)) {
    elements.set(id, Object.assign(new Element(), { hidden: /\shidden(?:\s|$)/.test(remaining) }));
  }
  const element = (id) => elements.get(id);
  for (const id of ["message-history", "peer-message-history", "self-message-history", "group-history"]) {
    new Element().append(element(id));
  }
  for (const id of ["conversation", "group"]) {
    element(id).style.setProperty = (name, value) => element(id).style.set(name, value);
  }
  vm.runInNewContext(source, {
    document: { getElementById: element, createElement: () => new Element(), createTextNode: String },
    location: new URL(href),
    history: { replaceState(_state, _title, url) { cleanedURL = url; } },
    URL,
    Date: wallClock,
    TextEncoder,
    Error,
    performance,
    AbortController,
    setTimeout: (callback, delay) => delay === 3000 ? setTimeout(callback, delay) : schedule(callback, delay),
    fetch: async () => {
      capabilityRequests++;
      return { ok: true, json: async () => ({ groupMls: groupCapability, groupPq: groupPqCapability }) };
    },
    GroupController,
    groupProtocolVersion,
    utf8ByteLength,
    postQuantumGroupProtocolVersion,
    supportsPostQuantum: probePostQuantum,
    clearTimeout: (timer) => typeof timer === "object" ? clearTimeout(timer) : unschedule(timer),
    PeerSession,
    window: Object.assign(new Element(), {
      isSecureContext,
      localStorage: {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
      },
    }),
    ...display,
    createInvitation: async (purpose, options) => {
      invitationOptions = { purpose, postQuantum: options?.postQuantum };
      return { ...invitation, postQuantum: Boolean(options?.postQuantum) };
    },
    createPairingSession: async ({ postQuantum }) => ({ postQuantum }),
    createRoom: async () => ({ roomId: invitation.room, hostToken: "host", joinDeadline, serverNow }),
    invitationToFragment: () => "#invite=fixture",
    invitationFromFragment: async fragment => {
      readFragment = fragment;
      if (fragment !== "#invite=fixture") throw new Error("Invalid invitation");
      return invitation;
    },
    normalizePeerName,
    createTranscript() {
      const transcript = createTranscript();
      return {
        ...transcript,
        format(options) {
          transcriptFormats++;
          return transcript.format(options);
        },
      };
    },
    downloadTranscript: text => downloaded.push(text),
    copyText: async text => { copied.push(text); return copySucceeds; },
    drawQR,
    shareWordInvitation: wordProvider,
    parseWordCode,
    parsePairingCode: parsePairingCode ?? (async () => invitation),
    joinWordInvitation: joinWordInvitation ?? (async () => invitation),
    WordPairingError,
  });

  if (start) {
    element(useDefaultInvitation ? "start" : "start-phrase").dispatch("click");
    assert.equal(focus, element("pairing-heading"));
  }
  await new Promise(setImmediate);
  return {
    element, get group() { return group; }, get peer() { return peer; }, get readFragment() { return readFragment; },
    cleanedURL, downloaded, copied, WordPairingError, focusedElement: () => focus,
    get transcriptFormats() { return transcriptFormats; },
    get capabilityRequests() { return capabilityRequests; },
    get invitationOptions() { return invitationOptions; },
  };
}

test("setup shows the notice on shared devices without starting a conversation", async () => {
  for (const storage of [new Map(), new Map([["face-to-face-text:accepted-terms", "2026-11-27"]])]) {
    const previous = [...storage];
    const ui = await startUI({ start: false, storage });
    assert.equal(ui.element("setup").hidden, false);
    assert.equal(ui.peer, undefined);
    assert.equal(ui.group, undefined);
    assert.deepEqual([...storage], previous);
    assert.match(html, /id="live-notice"/);
    assert.match(html, /role="status" aria-atomic="true">\s+<p id="invitation-protection"/);
    assert.match(html, /id="group-approval-heading"[^>]*aria-describedby="group-protection"/);
    for (const [id, description] of [
      ["start", "start-notice"], ["start-phrase", "start-notice start-phrase-help"],
      ["join", "join-notice"], ["join-group", "join-notice"],
    ]) {
      assert.ok(html.includes('aria-describedby="' + description + '" id="' + id + '"'));
    }
  }
});

test("the default invitation automatically uses post-quantum protection and skips the word broker, copy the private fragment link, and retain the label through TURN", async () => {
  let wordRequests = 0;
  const { element, peer, invitationOptions, copied } = await startUI({
    postQuantum: true,
    href: "https://test.example/?query=discard",
    wordProvider() { wordRequests++; return Promise.resolve(); },
  });
  assert.deepEqual(invitationOptions, { purpose: undefined, postQuantum: true });
  assert.equal(wordRequests, 0);
  assert.equal(element("word-invitation").hidden, true);
  assert.equal(element("pq-invitation-help").hidden, false);
  assert.equal(element("qr").hidden, false);
  assert.match(element("pair-code-label").textContent, /52-character/);
  element("copy-invitation").dispatch("click");
  await new Promise(setImmediate);
  assert.deepEqual(copied, ["https://test.example/#invite=fixture"]);
  assert.match(element("invitation-copy-status").textContent, /copied.*clipboard history/i);
  peer.status("connected");
  assert.match(element("connection-status").textContent, /the one you invited before typing/);
  peer.emit("route", { type: "relay" });
  assert.equal(element("pair-protection").textContent, "Post-quantum protection");
  assert.match(element("route-status").textContent, /TURN relay/);
  assert.equal(element("copy-invitation").hidden, true);
  assert.equal(element("invitation-copy-status").textContent, "");
  assert.equal(element("pair-code").textContent, "");
});

test("an unsupported browser automatically uses classical protection for a new invitation", async () => {
  const { element, invitationOptions } = await startUI({
    postQuantumAvailable: false, useDefaultInvitation: true,
  });
  assert.equal(invitationOptions.postQuantum, false);
  assert.equal(element("invitation-protection").textContent, "Classical protection. This browser does not support post-quantum pairing.");
  assert.equal(element("word-invitation").hidden, false);
});

test("a failed post-quantum check creates no invitation and allows an explicit classical choice", async () => {
  const ui = await startUI({
    start: false,
    async probePostQuantum() { throw new Error("unexpected cryptographic failure"); },
  });
  ui.element("start").dispatch("click");
  await new Promise(setImmediate);
  assert.equal(ui.peer, undefined);
  assert.equal(ui.invitationOptions, undefined);
  assert.equal(ui.element("setup").hidden, false);
  assert.match(ui.element("connection-status").textContent, /post-quantum protection check failed/);
  assert.match(ui.element("connection-status").textContent, /Create short phrase/);

  ui.element("start-phrase").dispatch("click");
  await new Promise(setImmediate);
  assert.equal(ui.peer.postQuantum, false);
  assert.equal(ui.element("word-invitation").hidden, false);
});

test("an unsupported browser never downgrades a received post-quantum invitation", async () => {
  const ui = await startUI({
    start: false, postQuantumAvailable: false,
    parsePairingCode: async () => ({ postQuantum: true }),
  });
  ui.element("join-code").value = "protected";
  ui.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.equal(ui.peer, undefined);
  assert.match(ui.element("connection-status").textContent, /cannot open a post-quantum invitation/);
});

test("the post-quantum code remains accessible when QR drawing and copying fail", async () => {
  const { element } = await startUI({
    postQuantum: true, copySucceeds: false,
    async drawQR() { throw new Error("No canvas"); },
  });
  assert.equal(element("qr").hidden, true);
  assert.equal(element("legacy-invitation").open, true);
  element("copy-invitation").dispatch("click");
  await new Promise(setImmediate);
  assert.match(element("invitation-copy-status").textContent, /Use the pairing code/);
});

test("a guest sees the claimed-invitation notice without opening the conversation", async () => {
  const ui = await startUI({ start: false, href: "https://test.example/#invite=fixture" });
  assert.match(ui.element("qr-join").textContent, /Classical invitation ready/);
  ui.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  ui.peer.emit("status", { state: "error", message: "Another device already claimed this invitation." });
  assert.match(ui.element("connection-status").textContent, /already claimed this invitation/);
  assert.equal(ui.element("conversation").hidden, true);
});

test("a post-quantum fragment or typed code selects post-quantum pairing on the joining device", async () => {
  const fragmentUI = await startUI({ postQuantum: true, start: false, href: "https://test.example/#invite=fixture" });
  assert.match(fragmentUI.element("qr-join").textContent, /Post-quantum invitation ready/);
  fragmentUI.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.equal(fragmentUI.peer.postQuantum, true);

  const groupedCode = "0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ-0123-4567-89AB-CDEF-GHJG";
  const typedUI = await startUI({
    postQuantum: true, start: false,
    async parsePairingCode(code) {
      assert.equal(code, groupedCode);
      return { room: "room", guestToken: "guest", postQuantum: true };
    },
  });
  typedUI.element("join-code").value = groupedCode;
  typedUI.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.equal(typedUI.peer.postQuantum, true);
});

test("an invitation received through the word broker cannot select post-quantum pairing", async () => {
  const ui = await startUI({ postQuantum: true, start: false, parseWordCode: code => code });
  ui.element("join-code").value = "7204 apple bowl zebra";
  ui.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.equal(ui.peer, undefined);
  assert.match(ui.element("connection-status").textContent, /full pairing code/);
});

test("pair and group QR links wait for an explicit join even with storage blocked", async () => {
  const blocked = {
    get() { throw new Error("Storage is blocked"); },
    set() { throw new Error("Storage is blocked"); },
  };
  const pairUI = await startUI({
    href: "https://test.example/#invite=fixture", start: false, storage: blocked,
  });
  assert.equal(pairUI.cleanedURL, "https://test.example/");
  assert.equal(pairUI.peer, undefined);
  await new Promise(setImmediate);
  assert.equal(pairUI.element("qr-join").hidden, false);
  pairUI.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.ok(pairUI.peer);

  const groupUI = await startUI({
    href: "https://test.example/#group=fixture", start: false, groupCapability: groupProtocolVersion,
  });
  assert.equal(groupUI.cleanedURL, "https://test.example/");
  assert.equal(groupUI.group, undefined);
  await new Promise(setImmediate);
  assert.equal(groupUI.element("group-qr-join").hidden, false);
  groupUI.element("join-group").dispatch("click");
  assert.equal(groupUI.group.code, "#group=fixture");
});

test("IME Enter preserves unfinished text and only shares completed composition", async () => {
  const { element, peer } = await startUI();
  peer.status("connected");
  const composer = element("compose");
  composer.value = "かな";
  composer.dispatch("compositionstart");
  composer.dispatch("input", { isComposing: true });
  composer.dispatch("keydown", { key: "Enter" });

  assert.deepEqual(peer.commits, []);
  assert.deepEqual(peer.drafts, []);
  assert.equal(composer.value, "かな");

  composer.dispatch("compositionend");
  assert.deepEqual(peer.drafts, ["かな"]);
  composer.dispatch("keydown", { key: "Enter", shiftKey: true });
  assert.deepEqual(peer.commits, []);
  composer.dispatch("keydown", { key: "Enter" });
  assert.deepEqual(peer.commits, ["かな"]);
  assert.equal(composer.value, "");
});

test("failed commits retain text, reconnect preserves stale drafts, and ACK updates receipts", async () => {
  const { element, peer, focusedElement } = await startUI();
  peer.status("connected");
  assert.equal(focusedElement(), element("conversation-heading"));
  peer.emit("route", { type: "relay" });
  assert.equal(element("route-details").hidden, false);
  assert.match(element("route-status").textContent, /TURN relay/);
  peer.emit("draft", { text: "Current draft" });
  peer.status("reconnecting");
  assert.equal(element("remote-draft").textContent, "Current draft");
  assert.equal(element("draft-freshness").hidden, false);
  const composer = element("compose");
  composer.value = "Please review this";
  peer.rejectSend = true;
  element("compose-form").dispatch("submit");
  assert.equal(composer.value, "Please review this");
  assert.equal(element("message-history").children.length, 0);
  peer.rejectSend = false;
  element("compose-form").dispatch("submit");
  assert.equal(composer.value, "");
  const receipt = element("message-history").children[0].children[2];
  assert.equal(receipt.textContent, "Pending delivery");
  peer.status("connected");
  assert.equal(element("draft-freshness").hidden, false);
  peer.emit("draft", { text: "" });
  assert.equal(element("draft-freshness").hidden, true);
  assert.equal(element("remote-draft").textContent, "No draft");
  peer.emit("delivery", { id: "synthetic-commit-id", state: "delivered" });
  assert.equal(receipt.textContent, "Received by the other device");
  peer.status("ended");
  assert.equal(element("message-history").children.length, 0);
  assert.equal(element("setup").hidden, false);
});

test("QR failure leaves the typed invitation available and text size stays adjustable", async () => {
  const { element, peer } = await startUI({ drawQR: async () => { throw new Error("Synthetic QR failure"); } });
  assert.equal(element("qr").hidden, true);
  assert.equal(element("pair-code").textContent, "synthetic");
  peer.status("connected");
  assert.equal(element("pair-code").textContent, "");
  const size = element("text-size-value");
  const cssSize = () => element("conversation").style.get("--conversation-text-size");
  element("larger-text").dispatch("click");
  assert.equal(cssSize(), "30px");
  assert.equal(size.textContent, "30 px");
  for (let i = 0; i < 20; i++) element("larger-text").dispatch("click");
  assert.equal(cssSize(), "72px");
  assert.equal(element("larger-text").attributes.get("aria-disabled"), "true");
  for (let i = 0; i < 20; i++) element("smaller-text").dispatch("click");
  assert.equal(cssSize(), "16px");
  assert.equal(element("smaller-text").attributes.get("aria-disabled"), "true");
});

test("local files and insecure pages display hosting guidance and hide pairing", async () => {
  const localFile = await startUI({ href: "file:///index.html#invite=fixture", start: false });
  assert.equal(localFile.cleanedURL, "file:///index.html");
  assert.equal(localFile.element("setup").hidden, true);
  assert.equal(localFile.peer, undefined);
  assert.match(localFile.element("connection-status").textContent, /HTTPS/);

  const insecurePage = await startUI({ href: "http://test.example/", isSecureContext: false, start: false });
  assert.equal(insecurePage.element("setup").hidden, true);
  assert.equal(insecurePage.peer, undefined);
});

test("the pairing phrase is primary, keeps the QR and original code available, and stops after peer authentication", async () => {
  let signal;
  const { element, peer } = await startUI({
    wordProvider: async (_code, options) => {
      signal = options.signal;
      options.onReady("7204 apple bowl zebra");
    },
  });
  assert.equal(element("word-invitation").hidden, false);
  assert.equal(element("word-code").textContent, "7204 apple bowl zebra");
  assert.equal(element("word-ready").textContent, "Pairing phrase ready.");
  assert.equal(element("legacy-invitation").open, false);
  assert.equal(element("pair-code").textContent, "synthetic");
  assert.equal(element("qr").hidden, false);
  assert.equal(peer.callbacks["peer-admitted"], undefined);
  assert.equal(signal.aborted, false);
  assert.equal(element("qr").hidden, false);
  peer.status("connected");
  assert.ok(signal.aborted);
  assert.equal(element("word-ready").textContent, "");
  assert.equal(element("word-code").textContent, "");
});

test("an unavailable word broker leaves QR and original code available", async () => {
  const { element } = await startUI({
    wordProvider: async () => { throw new Error("Broker offline"); },
  });
  assert.equal(element("word-invitation").hidden, true);
  assert.equal(element("legacy-invitation").open, true);
  assert.equal(element("qr").hidden, false);
  assert.equal(element("pair-code").textContent, "synthetic");
  assert.match(element("word-status").textContent, /Cancel pairing, then Create invitation/);
});

test("browser setup failures point to the original code if QR drawing also fails", async () => {
  let fail;
  const { element, WordPairingError } = await startUI({
    drawQR: async () => { throw new Error("QR unavailable"); },
    wordProvider: () => new Promise((_, reject) => { fail = reject; }),
  });
  fail(new WordPairingError("WASM unavailable", "setup"));
  await new Promise(setImmediate);
  assert.equal(element("word-status").textContent,
    "This browser could not start secure word pairing. Use the original pairing code.");
  assert.equal(element("legacy-invitation").open, true);
});

test("the invitation deadline clears every pairing method while a phrase is still loading", async () => {
  let expire;
  let options;
  const { element, focusedElement } = await startUI({
    joinDeadline: Date.now() + 120_000,
    schedule: callback => { expire = callback; return 1; },
    unschedule: () => {},
    wordProvider: (_code, supplied) => {
      options = supplied;
      return new Promise(() => {});
    },
  });
  assert.equal(element("word-status").textContent, "Creating a pairing phrase…");
  expire();
  assert.equal(options.signal.aborted, true);
  options.onReady("7204 apple bowl zebra");
  assert.equal(element("invitation").hidden, true);
  assert.equal(element("qr").hidden, true);
  assert.equal(element("pair-code").textContent, "");
  assert.equal(element("word-code").textContent, "");
  assert.equal(element("setup").hidden, false);
  assert.equal(focusedElement(), element("setup-heading"));
  assert.match(element("connection-status").textContent, /expired.*Create a new invitation/);
});

test("fast host wall clocks preserve QR and word invitations on current and older services", async () => {
  const serverTime = Date.now();
  const joinDeadline = serverTime + 120_000;
  class FastClock extends Date {
    static now() { return serverTime + 5 * 60_000; }
  }
  for (const [serverNow, expectedDelay] of [[serverTime + 500, 119_500], [undefined, 120_000]]) {
    let timer;
    let delay;
    let wordOptions;
    const { element, peer } = await startUI({
      joinDeadline,
      serverNow,
      wallClock: FastClock,
      schedule: (callback, milliseconds) => { timer = callback; delay = milliseconds; return 1; },
      unschedule: () => {},
      wordProvider: (_code, options) => {
        wordOptions = options;
        options.onReady("7204 apple bowl zebra");
        return Promise.resolve();
      },
    });
    assert.equal(delay, expectedDelay);
    assert.equal(wordOptions.expiresAt, FastClock.now() + expectedDelay);
    assert.equal(wordOptions.expiresAt + wordOptions.clockOffset, joinDeadline);
    assert.equal(element("qr").hidden, false);
    assert.equal(element("word-code").textContent, "7204 apple bowl zebra");
    peer.status("connected");
    timer();
    assert.equal(element("setup").hidden, true);
    assert.equal(element("invitation").hidden, true);
    assert.equal(wordOptions.signal.aborted, true);
  }
});

test("the join field routes recognized word codes to the broker and legacy codes to direct pairing", async () => {
  const calls = [];
  const fixture = { room: "room", guestToken: "guest" };
  const options = {
    start: false,
    parseWordCode: code => code.startsWith("7204") ? { roomNumber: "7204", words: "apple bowl zebra" } : null,
    joinWordInvitation: async (...args) => { calls.push(["word", ...args]); return fixture; },
    parsePairingCode: async (...args) => { calls.push(["old", ...args]); return fixture; },
  };
  const word = await startUI(options);
  word.element("join-code").value = "7204 apple bowl zebra";
  word.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.ok(word.peer);
  assert.equal(calls[0][0], "word");
  assert.equal(calls[0][1].words, "apple bowl zebra");
  assert.equal(calls[0][2].signal.aborted, false);

  const old = await startUI(options);
  old.element("join-code").value = "synthetic";
  old.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.ok(old.peer);
  assert.deepEqual(calls[1], ["old", "synthetic"]);
});

test("a word typo keeps the input editable without contacting the broker and a numeric legacy first group still joins", async () => {
  const original = "7204-ABCD-5678-GHJK-MNPQ-RSTV-WXYZ-9012";
  let brokerCalls = 0;
  const ui = await startUI({
    start: false,
    parsePairingCode: async value => {
      if (value === original) return { room: "room", guestToken: "guest" };
      throw new Error("Invalid original code");
    },
    joinWordInvitation: async () => { brokerCalls++; },
  });
  const input = ui.element("join-code");
  input.value = "7204 aplpe bowl zebra";
  ui.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.equal(input.value, "7204 aplpe bowl zebra");
  assert.equal(ui.focusedElement(), input);
  assert.match(ui.element("connection-status").textContent, /Check the spelling/);
  assert.equal(brokerCalls, 0);

  input.value = original;
  ui.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.ok(ui.peer);
  assert.equal(brokerCalls, 0);
});

test("a rejected manual broker attempt keeps the submitted phrase focused for correction", async () => {
  const phrase = "7204 apple bowl zebra";
  const ui = await startUI({
    start: false,
    parseWordCode: () => ({ roomNumber: "7204", words: "apple bowl zebra" }),
    joinWordInvitation: async () => { throw new Error("Rejected"); },
  });
  const input = ui.element("join-code");
  input.value = phrase;
  ui.element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.equal(input.value, phrase);
  assert.equal(ui.focusedElement(), input);
});

test("the QR link keeps its invitation private and lets the joiner supply a role first", async () => {
  const ui = await startUI({ href: "https://test.example/#invite=fixture", start: false });
  const { element } = ui;
  assert.equal(ui.cleanedURL, "https://test.example/");
  assert.equal(ui.peer, undefined);
  assert.equal(element("join-code").disabled, true);
  assert.equal(element("qr-join").hidden, false);

  element("participant-name").value = "  Interpreter  ";
  element("join-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.equal(ui.readFragment, "#invite=fixture");
  assert.equal(ui.peer.options.name, "Interpreter");
  ui.peer.status("connected");
  assert.equal(element("conversation-heading").textContent, "Interpreter and Other person");
  ui.peer.status("ended");
  assert.equal(element("participant-name").value, "");
  assert.equal(element("join-code").disabled, false);
  assert.equal(element("qr-join").hidden, true);
});

test("the chat and transcript show both speakers in order, and transcript actions include their unfinished drafts", async () => {
  const ui = await startUI({ start: false });
  const { element } = ui;
  const name = element("participant-name");
  name.value = "Caseworker";
  element("start").dispatch("click");
  await new Promise(setImmediate);
  const { peer } = ui;
  assert.equal(peer.options.name, "Caseworker");
  peer.status("connected");

  peer.emit("commit", { text: "First reply" });
  const composer = element("compose");
  composer.value = "Second reply";
  element("compose-form").dispatch("submit");
  peer.emit("name", { name: "Visitor" });
  peer.emit("commit", { text: "Third reply" });
  peer.emit("draft", { text: "Still typing" });
  composer.value = "Also typing";
  const list = element("message-history");
  assert.equal(element("conversation-heading").textContent, "Caseworker and Visitor");
  assert.equal(element("partner-draft-heading").textContent, "Visitor (typing live)");
  assert.deepEqual(list.children.map(row => row.children[0].textContent), [
    "Visitor: ", "Caseworker: ", "Visitor: ",
  ]);
  assert.deepEqual(list.children.map(row => row.children[1]), ["First reply", "Second reply", "Third reply"]);

  element("save").dispatch("click");
  assert.match(ui.downloaded[0], /Conversation: Caseworker and Visitor/);
  assert.match(ui.downloaded[0],
    /Visitor: First reply\n.*\[delivery unconfirmed\] Caseworker: Second reply\n.*Visitor: Third reply\n\[unfinished\] Visitor: Still typing\n\[unfinished\] Caseworker: Also typing/);
  peer.emit("delivery", { id: "synthetic-commit-id", state: "delivered" });
  element("copy-all").dispatch("click");
  await new Promise(setImmediate);
  assert.match(ui.copied[0], /Visitor: Third reply/);
  assert.doesNotMatch(ui.copied[0], /delivery unconfirmed/);
  assert.equal(element("transcript-status").textContent, "Transcript copied.");

  element("end").dispatch("click");
  assert.equal(element("end-dialog").open, true);
  element("keep-conversation").dispatch("click");
  assert.equal(element("end-dialog").open, false);
  assert.equal(composer.value, "Also typing");
  element("end").dispatch("click");
  element("confirm-end").dispatch("click");
  assert.equal(element("end-dialog").open, false);
  assert.equal(name.value, "");
  assert.equal(composer.value, "");
  assert.equal(list.children.length, 0);
  assert.equal(element("remote-draft").textContent, "No draft");
  assert.equal(element("transcript-status").textContent, "");

  element("start").dispatch("click");
  await new Promise(setImmediate);
  ui.peer.status("connected");
  assert.equal(element("conversation-heading").textContent, "Me and Other person");
  element("save").dispatch("click");
  assert.match(ui.downloaded[1], /Conversation: Me and Other person/);
  assert.doesNotMatch(ui.downloaded[1], /Caseworker|Visitor|reply|typing/);
});

test("a clipboard rejection reports failure and leaves the chat available to save", async () => {
  const { element, peer } = await startUI({ copySucceeds: false });
  peer.status("connected");
  element("copy-all").dispatch("click");
  await new Promise(setImmediate);
  assert.equal(element("transcript-status").textContent, "Could not copy the transcript. Try Save.");
  assert.equal(element("conversation").hidden, false);
});

test("bounded chat history retains every finished message in the transcript", async () => {
  const { element, peer, downloaded } = await startUI();
  peer.status("connected");
  for (let index = 0; index < 258; index++) peer.emit("commit", { text: `Message ${index}` });
  const list = element("message-history");
  assert.equal(list.children.length, 256);
  assert.equal(list.children[0].children[1], "Message 2");
  const layout = element("conversation-layout");
  layout.value = "two-panes";
  layout.dispatch("change");
  peer.emit("commit", { text: "Message 258" });
  peer.emit("commit", { text: "Message 259" });
  const remote = element("peer-message-history");
  assert.equal(remote.children.length, 256);
  assert.equal(remote.children[0].children[1], "Message 4");
  assert.equal(element("history-limit").hidden, false);
  element("save").dispatch("click");
  assert.match(downloaded[0], /Other person: Message 0\b/);
  assert.match(downloaded[0], /Other person: Message 259\b/);
});

test("two panes keep independent histories, receipts and drafts across layout switches", async () => {
  const { element, peer, downloaded } = await startUI();
  peer.status("connected");
  const layout = element("conversation-layout");
  const combined = element("message-history");
  const self = element("self-message-history");
  const remote = element("peer-message-history");
  const composer = element("compose");
  peer.emit("commit", { text: "First" });
  composer.value = "Second";
  element("compose-form").dispatch("submit");
  composer.value = "My draft";
  composer.dispatch("input");
  peer.emit("draft", { text: "Their draft" });

  layout.value = "two-panes";
  layout.dispatch("change");
  assert.equal(element("combined-history").hidden, true);
  assert.equal(element("peer-history").hidden, false);
  assert.equal(element("self-history").hidden, false);
  assert.deepEqual(combined.children, []);
  assert.equal(remote.children[0].children[1], "First");
  assert.equal(self.children[0].children[1], "Second");
  assert.equal(composer.value, "My draft");
  assert.equal(element("remote-draft").textContent, "Their draft");
  assert.deepEqual(peer.commits, ["Second"]);

  Object.assign(remote.parentElement, { scrollHeight: 300, clientHeight: 100, scrollTop: 60 });
  Object.assign(self.parentElement, { scrollHeight: 300, clientHeight: 100, scrollTop: 200 });
  peer.emit("commit", { text: "Third" });
  assert.equal(remote.parentElement.scrollTop, 60);
  assert.equal(self.parentElement.scrollTop, 200);
  peer.emit("name", { name: "Visitor" });
  peer.emit("delivery", { id: "synthetic-commit-id", state: "delivered" });
  assert.equal(remote.children[0].children[0].textContent, "Visitor: ");
  assert.equal(self.children[0].children[2].textContent, "Received by the other device");

  layout.value = "combined";
  layout.dispatch("change");
  assert.equal(element("combined-history").hidden, false);
  assert.deepEqual(combined.children.map(row => row.children[1]), ["First", "Second", "Third"]);
  assert.equal(remote.children.length, 0);
  assert.equal(self.children.length, 0);
  element("save").dispatch("click");
  assert.match(downloaded[0], /Visitor: First\n.*Me: Second\n.*Visitor: Third\n\[unfinished\] Visitor: Their draft\n\[unfinished\] Me: My draft/);

  layout.value = "two-panes";
  layout.dispatch("change");
  assert.equal(remote.parentElement.scrollTop, 60);
  peer.status("ended");
  assert.equal(remote.children.length, 0);
  assert.equal(self.children.length, 0);
  assert.equal(composer.value, "");
});

test("display choices restore on reload without persisting names or conversation text", async () => {
  const storage = new Map();
  const { element, peer } = await startUI({ storage });
  assert.equal(storage.size, 0);
  assert.equal(element("conversation-layout").value, "combined");
  assert.equal(element("text-size-value").textContent, "26 px");
  peer.status("connected");
  peer.emit("name", { name: "Unpersisted visitor" });
  peer.emit("commit", { text: "Unpersisted message" });
  const layout = element("conversation-layout");
  layout.value = "two-panes";
  layout.dispatch("change");
  element("larger-text").dispatch("click");
  assert.deepEqual([...storage.values()].map(JSON.parse), [{ textSize: 30, layout: "two-panes" }]);

  const reloaded = await startUI({ storage });
  reloaded.peer.status("connected");
  assert.equal(reloaded.element("conversation-layout").value, "two-panes");
  assert.equal(reloaded.element("text-size-value").textContent, "30 px");
  assert.equal(reloaded.element("self-history").hidden, false);
  assert.equal(reloaded.element("peer-message-history").children.length, 0);
});

test("synchronous delivery failure shows a terminal receipt without resurrecting an ended conversation", async () => {
  const ui = await startUI();
  const { element, peer } = ui;
  peer.status("connected");
  const list = element("message-history");
  const composer = element("compose");

  peer.afterCommit = id => {
    peer.emit("delivery", { id, state: "undelivered" });
    peer.status("error");
  };
  composer.value = "First attempt";
  element("compose-form").dispatch("submit");
  assert.equal(list.children[0].children[2].textContent, "Delivery unconfirmed");
  assert.equal(list.children[0].hasAttribute("data-pending"), false);

  peer.status("connected");
  peer.afterCommit = () => peer.status("ended");
  composer.value = "End during send";
  element("compose-form").dispatch("submit");
  assert.equal(list.children.length, 0);
  assert.equal(composer.value, "");
  assert.equal(element("setup").hidden, false);
});

test("malformed and oversized QR invitations leave manual pairing available", async () => {
  const malformed = await startUI({ href: "https://test.example/#invite=bad", start: false });
  assert.equal(malformed.cleanedURL, "https://test.example/");
  assert.equal(malformed.readFragment, "#invite=bad");
  assert.equal(malformed.peer, undefined);
  assert.match(malformed.element("connection-status").textContent, /QR invitation is invalid/);

  const oversized = await startUI({ href: `https://test.example/#invite=${"a".repeat(512)}`, start: false });
  assert.equal(oversized.cleanedURL, "https://test.example/");
  assert.equal(oversized.readFragment, undefined);
  assert.equal(oversized.peer, undefined);
  assert.match(oversized.element("connection-status").textContent, /QR invitation is invalid/);
});

test("a room warning offers explicit extension and a confirmed change preserves the current draft", async () => {
  const { peer, element } = await startUI();
  peer.status("connected");
  const action = element("extend-room");
  const status = element("room-time-status");
  const composer = element("compose");
  composer.value = "An unfinished question";
  peer.expiresAt = Date.now() + 290_000;
  peer.remainingRoomTime = 290_000;
  peer.canExtendRoom = false;
  peer.emit("room-expiry", { warning: true, canExtend: false });
  assert.equal(action.hidden, true);
  assert.match(status.textContent, /save a copy/);

  peer.canExtendRoom = true;
  peer.emit("room-expiry", { warning: true, canExtend: true });
  let calls = 0;
  let complete;
  peer.extendRoom = async () => { calls++; await new Promise(resolve => { complete = resolve; }); };
  assert.equal(calls, 0);
  action.dispatch("click");
  action.dispatch("click");
  assert.equal(calls, 1);
  assert.equal(action.disabled, true);
  peer.emit("room-expiry", { warning: true, canExtend: false });
  assert.match(status.textContent, /Requesting more time/);
  peer.expiresAt += 1_510_000;
  peer.remainingRoomTime = 1_800_000;
  peer.emit("room-expiry", { warning: false, canExtend: false, extended: true });
  complete();
  await new Promise(setImmediate);
  assert.equal(action.hidden, true);
  assert.match(status.textContent, /extended until/);
  assert.equal(composer.value, "An unfinished question");
  peer.status("expired");
  assert.equal(status.textContent, "");
});

test("failed extension can be retried, and ending suppresses a late response", async () => {
  const { peer, element } = await startUI();
  peer.status("connected");
  peer.remainingRoomTime = 60_000;
  peer.expiresAt = Date.now() + peer.remainingRoomTime;
  peer.canExtendRoom = true;
  peer.emit("room-expiry", { warning: true, canExtend: true });
  peer.extendRoom = async () => { throw new Error("offline"); };
  element("extend-room").dispatch("click");
  await new Promise(setImmediate);
  assert.match(element("room-time-status").textContent, /try again/);
  assert.equal(element("extend-room").disabled, false);
  let fail;
  peer.extendRoom = () => new Promise((resolve, reject) => { fail = reject; });
  element("extend-room").dispatch("click");
  peer.status("ended");
  fail(new Error("offline"));
  await new Promise(setImmediate);
  assert.equal(element("extend-room").hidden, true);
  assert.equal(element("room-time-status").textContent, "");
});

const groupRoster = [
  { seat: "a", name: "Counselor" },
  { seat: "b", name: "Student" },
  { seat: "c", name: "Interpreter" },
];

test("a group invitation is gated by the service and mutual support", async () => {
  const disabled = await startUI();
  disabled.peer.status("connected");
  assert.equal(disabled.group, undefined);
  assert.equal(disabled.element("invite-group").hidden, true);
  assert.equal(disabled.element("join-group").hidden, true);

  for (const capability of [true, 2, 3, 4, 5]) {
    const legacy = await startUI({ groupCapability: capability });
    legacy.peer.status("connected");
    assert.equal(legacy.group, undefined);
    assert.equal(legacy.element("join-group").hidden, true);
  }

  const { element, peer, group } = await startUI({ groupCapability: groupProtocolVersion });
  peer.status("connected");
  assert.equal(group.options.name, "");
  assert.equal(element("invite-group").hidden, true);
  group.available = true;
  group.emit("availability", { available: true });
  assert.equal(element("invite-group").hidden, false);
  element("invite-group").dispatch("click");
  assert.equal(element("group").hidden, false);
  assert.equal(element("group-code").textContent, "secret");
  assert.equal(element("group-words").textContent, "1234 apple bowl zebra");
  group.emit("invitation", { code: "secret", fragment: "#group=fixture", wordsUnavailable: true });
  assert.match(element("group-words").textContent, /cancel and create a new invitation/);
  assert.equal(element("group-code").textContent, "secret");
  assert.equal(element("group-compose").readOnly, true);
  element("group-cancel").dispatch("click");
  assert.equal(element("conversation").hidden, false);
  assert.equal(element("group-code").textContent, "");
});

test("post-quantum groups show a full code, give verification instructions, and label the conversation", async () => {
  const { element, peer, group } = await startUI({
    postQuantum: true, groupCapability: groupProtocolVersion, groupPqCapability: postQuantumGroupProtocolVersion,
  });
  assert.equal(group.options.groupPqEnabled, true);
  peer.status("connected");
  group.available = true;
  element("invite-group").dispatch("click");
  assert.equal(element("group-pq-help").hidden, false);
  assert.equal(element("group-words").hidden, true);
  assert.equal(element("group-code").textContent, "secret");
  group.status("approving");
  group.emit("approval", { roster: groupRoster, verification: "11111111 22222222" });
  assert.match(element("group-verification").textContent, /Compare every block/);
  group.status("active");
  assert.equal(element("group-protection").textContent, "Post-quantum protection");
});

test("approval clears a third-seat invitation while its QR render is pending", async () => {
  let completeGroupQR;
  const { element, peer, group } = await startUI({
    postQuantum: true, groupCapability: groupProtocolVersion, groupPqCapability: postQuantumGroupProtocolVersion,
    async drawQR(canvas, url) {
      if (!url.includes("#group=")) return;
      await new Promise(resolve => { completeGroupQR = resolve; });
      canvas.width = canvas.height = 64;
    },
  });
  peer.status("connected");
  group.available = true;
  element("invite-group").dispatch("click");
  assert.equal(typeof completeGroupQR, "function");
  group.status("approving");
  group.emit("approval", { roster: groupRoster, verification: "11111111" });
  group.emit("invitation", { code: "late-invitation", fragment: "#group=late", postQuantum: true });
  completeGroupQR();
  await new Promise(setImmediate);
  assert.equal(element("group-invitation").hidden, true);
  assert.equal(element("group-qr").hidden, true);
  assert.equal(element("group-code").textContent, "");
});

test("group typing waits for roster approval and exports stay scoped to each audience", async () => {
  const ui = await startUI({ groupCapability: groupProtocolVersion });
  const { element, group, peer } = ui;
  peer.status("connected");
  peer.emit("name", { name: "Student" });
  peer.emit("commit", { text: "private old message" });
  peer.emit("draft", { text: "private incoming draft" });
  element("compose").value = "private outgoing draft";
  group.available = true;
  element("invite-group").dispatch("click");
  group.status("approving");
  group.emit("approval", { roster: groupRoster, verification: "451 689" });
  assert.match(element("group-verification").textContent, /451 689/);
  group.emit("label", { seat: "c", name: "Premature label" });
  assert.deepEqual(element("group-roster").children.map(item => item.textContent),
    ["Participant 1 (you)", "Participant 2", "Participant 3"]);
  assert.equal(ui.focusedElement(), element("group-approval-heading"));
  assert.equal(element("group-approval-heading").hidden, false);
  assert.ok(html.indexOf('id="group-approval-heading"') < html.indexOf('id="group-roster"'));
  assert.ok(html.indexOf('id="group-roster"') < html.indexOf('id="group-approve"'));
  assert.equal(element("group-code").textContent, "");
  assert.equal(element("group-compose").readOnly, true);
  assert.equal(element("group-content").hidden, true);

  element("group-approve").dispatch("click");
  assert.equal(group.approved, true);
  assert.equal(element("group-compose").readOnly, true);
  group.status("activating");
  group.status("active");
  assert.equal(ui.focusedElement(), element("group-roster-heading"));
  assert.equal(element("group-approval-heading").hidden, true);
  const composer = element("group-compose");
  assert.equal(composer.value, "");
  assert.equal(composer.readOnly, false);
  assert.deepEqual(group.drafts, []);
  assert.equal(element("group-drafts").children.length, 2);
  assert.match(element("group-compose-label").textContent, /Participant 2.*Participant 3/);
  group.emit("label", groupRoster[0]);
  group.emit("label", groupRoster[1]);
  group.emit("draft", { seat: "b", text: "Student group draft" });
  group.emit("draft", { seat: "c", text: "Interpreter group draft" });
  group.emit("commit", { seat: "c", text: "Public to group" });
  composer.value = "Group message";
  composer.dispatch("input");
  element("group-compose-form").dispatch("submit");
  await new Promise(setImmediate);
  assert.deepEqual(group.drafts.slice(0, 1), ["Group message"]);
  assert.deepEqual(group.commits, ["Group message"]);
  group.emit("delivery", { seat: "b", id: "group-message", state: "delivered" });
  const history = element("group-history").children;
  assert.equal(history[0].children[0].textContent, "Participant 3: ");
  group.emit("label", groupRoster[2]);
  assert.match(element("group-compose-label").textContent, /Student.*Interpreter/);
  assert.equal(history[0].children[0].textContent, "Participant 3 · Interpreter: ");
  const draftRead = element("group-drafts").children[1].children[2];
  assert.equal(draftRead.attributes.get("aria-label"), "Read draft from Participant 3 · Interpreter");
  draftRead.dispatch("click");
  assert.match(element("group-draft-readout").textContent, /Current draft from Participant 3 · Interpreter/);
  const receipts = history[1].children.slice(2);
  assert.match(receipts[0].textContent, /Student.*Received/);
  assert.match(receipts[1].textContent, /Interpreter.*Pending/);

  element("group-save").dispatch("click");
  element("group-pair-copy").dispatch("click");
  assert.match(ui.downloaded[0], /Three-person conversation.*Counselor.*Student.*Interpreter/);
  assert.match(ui.downloaded[0], /\[delivery unconfirmed for Participant 3 · Interpreter\] .*Group message/);
  assert.match(ui.downloaded[0], /Student group draft\n\[unfinished\].*Interpreter group draft/);
  assert.doesNotMatch(ui.downloaded[0], /private old message|private incoming draft|private outgoing draft/);
  assert.match(ui.copied[0], /private old message\n\[unfinished\].*private incoming draft\n\[unfinished\].*private outgoing draft/);
  assert.doesNotMatch(ui.copied[0], /Public to group|Group message|Interpreter/);

  group.emit("delivery", { seat: "c", id: "group-message", state: "delivered" });
  group.status("interrupted");
  assert.equal(composer.readOnly, false);
  assert.equal(element("group-finish").disabled, true);
  assert.equal(element("group-freshness").hidden, false);
  assert.equal(element("conversation").hidden, true);
  element("group-leave").dispatch("click");
  element("group-confirm-exit").dispatch("click");
  assert.equal(element("group-return").hidden, true);
  assert.match(element("group-departure").textContent, /Waiting for confirmation/);
  group.status("left", "You left the group on this device. Closure for everyone could not be confirmed.");
  assert.equal(element("group-return").hidden, false);
  assert.match(element("group-departure").textContent, /could not be confirmed/);
  assert.match(element("group-return-help").textContent, /Both original participants/);
  element("group-clear").dispatch("click");
  assert.equal(element("group-clear-dialog").open, true);
  assert.match(element("group-clear-description").textContent, /both the group and the private two-person transcripts/);
  assert.match(element("group-clear-description").textContent, /ends any remaining two-person connection/);
  assert.match(element("group-clear-export-help").textContent, /save or copy either transcript/);
  element("group-keep-transcripts").dispatch("click");
  assert.equal(element("group-clear-dialog").open, false);
  assert.equal(element("setup").hidden, true);
  element("group-save").dispatch("click");
  element("group-pair-copy").dispatch("click");
  assert.match(ui.downloaded[1], /Public to group/);
  assert.doesNotMatch(ui.downloaded[1], /delivery unconfirmed/);
  assert.match(ui.copied[1], /private old message/);
  element("group-return").dispatch("click");
  assert.equal(element("group-return-dialog").open, true);
  element("group-stay").dispatch("click");
  assert.equal(element("conversation").hidden, true);
  assert.ok(element("group-history").children.length);
  element("group-return").dispatch("click");
  element("group-confirm-return").dispatch("click");
  assert.equal(element("conversation").hidden, false);
  assert.equal(element("compose").value, "private outgoing draft");
  assert.equal(peer.drafts.at(-1), "private outgoing draft");
  assert.equal(element("group-history").children.length, 0);
});

test("group recovery buffers deletion and waits for composition to finish", async () => {
  const { element, group } = await startUI({ groupCapability: groupProtocolVersion });
  group.available = true;
  element("invite-group").dispatch("click");
  group.status("approving");
  group.emit("approval", { roster: groupRoster, verification: "451 689" });
  element("group-approve").dispatch("click");
  group.status("active");
  const composer = element("group-compose");
  composer.value = "Old draft";
  composer.dispatch("input");
  group.status("interrupted");
  assert.match(element("group-compose-help").textContent, /stay on this device until both other devices respond/);
  composer.value = "";
  composer.dispatch("input");
  composer.dispatch("compositionstart");
  composer.value = "par";
  composer.dispatch("input", { isComposing: true });
  group.status("active");
  element("group-compose-form").dispatch("submit");
  assert.deepEqual(group.commits, []);
  assert.equal(group.draftBlocked, true);
  assert.deepEqual(group.drafts, ["Old draft", ""]);
  composer.value = "完成";
  composer.dispatch("compositionend");
  assert.equal(group.draftBlocked, false);
  assert.deepEqual(group.drafts, ["Old draft", "", "完成"]);
});

test("private archive formats current text only while expanded or explicitly exported", async () => {
  const ui = await startUI({ groupCapability: groupProtocolVersion });
  const { element, group, peer } = ui;
  peer.status("connected");
  peer.emit("commit", { text: "Private pair message" });
  group.available = true;
  element("invite-group").dispatch("click");
  const archive = element("group-pair-archive");
  const preview = element("group-pair-text");
  group.status("approving");
  group.emit("approval", { roster: groupRoster });
  peer.emit("draft", { text: "Current pair draft" });
  group.status("activating");
  assert.equal(ui.transcriptFormats, 0);
  assert.equal(preview.textContent, "");

  archive.open = true;
  archive.dispatch("toggle");
  assert.equal(ui.transcriptFormats, 1);
  assert.match(preview.textContent, /Private pair message/);
  assert.match(preview.textContent, /Current pair draft/);
  peer.emit("draft", { text: "Updated pair draft" });
  assert.equal(ui.transcriptFormats, 2);
  assert.match(preview.textContent, /Updated pair draft/);
  group.status("active");
  assert.equal(ui.transcriptFormats, 2);

  archive.open = false;
  archive.dispatch("toggle");
  assert.equal(preview.textContent, "");
  peer.emit("draft", { text: "Latest pair draft" });
  assert.equal(ui.transcriptFormats, 2);
  element("group-pair-copy").dispatch("click");
  assert.match(ui.copied[0], /Latest pair draft/);
});

test("a group first opened during recovery shows a paused composer", async () => {
  const { element, group } = await startUI({ groupCapability: groupProtocolVersion });
  group.available = true;
  element("invite-group").dispatch("click");
  group.status("approving");
  group.emit("approval", { roster: groupRoster });
  group.status("activating");
  group.status("interrupted");
  assert.equal(element("group-content").hidden, false);
  assert.equal(element("group-drafts").children.length, 2);
  assert.equal(element("group-compose").readOnly, false);
  assert.equal(element("group-finish").disabled, true);
  group.status("active");
  assert.equal(element("group-drafts").children.length, 2);
  assert.equal(element("group-finish").disabled, false);
});

test("the transcript limit keeps the rejected group draft available for export", async () => {
  const ui = await startUI({ groupCapability: groupProtocolVersion });
  const { element, group, peer } = ui;
  peer.status("connected");
  group.available = true;
  element("invite-group").dispatch("click");
  group.status("approving");
  group.emit("approval", { roster: groupRoster });
  group.status("active");
  group.emit("commit", { seat: "b", text: "Earlier group message" });
  group.sendCommit = () => {
    throw new Error("This message would exceed your group transcript limit.");
  };
  const composer = element("group-compose");
  composer.value = "Keep this draft";
  element("group-compose-form").dispatch("submit");
  assert.equal(composer.value, "Keep this draft");
  assert.match(element("group-compose-error").textContent, /group transcript limit.*Your draft is still here/);
  assert.equal(element("group-history").children.length, 1);
  element("group-save").dispatch("click");
  assert.match(ui.downloaded[0], /Earlier group message/);
  assert.match(ui.downloaded[0], /\[unfinished\].*Keep this draft/);
});

test("an incoming group invitation dismisses the pair End confirmation", async () => {
  const { element, group, peer, focusedElement } = await startUI({ groupCapability: groupProtocolVersion });
  peer.status("connected");
  peer.emit("commit", { text: "Private pair history" });
  element("end").dispatch("click");
  assert.equal(element("end-dialog").open, true);
  group.status("inviting");
  assert.equal(element("end-dialog").open, false);
  assert.equal(focusedElement(), element("group-heading"));
  element("confirm-end").dispatch("click");
  assert.equal(element("group").hidden, false);
  assert.equal(element("message-history").children.length, 1);
});

test("a rejected group invite restores the pair without clearing it", async () => {
  const { element, group, peer, focusedElement } = await startUI({ groupCapability: groupProtocolVersion });
  peer.status("connected");
  peer.emit("commit", { text: "Private pair history" });
  group.available = true;
  group.invite = async () => { throw new Error("Invitation unavailable."); };
  element("invite-group").dispatch("click");
  await new Promise(setImmediate);
  assert.equal(element("conversation").hidden, false);
  assert.equal(element("group").hidden, true);
  assert.equal(focusedElement(), element("conversation-heading"));
  assert.equal(element("message-history").children.length, 1);
  assert.equal(element("connection-status").textContent, "Invitation unavailable.");
});

test("an original participant can confirm clearing both local transcripts during recovery", async () => {
  const ui = await startUI({ groupCapability: groupProtocolVersion });
  const { element, group, peer } = ui;
  peer.status("connected");
  peer.emit("commit", { text: "Private pair history" });
  element("compose").value = "Private pair draft";
  group.available = true;
  element("invite-group").dispatch("click");
  group.status("approving");
  group.emit("approval", { roster: groupRoster });
  group.status("active");
  group.emit("commit", { seat: "b", text: "Group history" });
  group.status("recovering");
  assert.equal(element("group-return").hidden, true);
  assert.equal(element("group-clear").hidden, false);
  element("group-clear").dispatch("click");
  element("group-confirm-clear").dispatch("click");
  assert.equal(element("group-clear-dialog").open, false);
  assert.equal(element("setup").hidden, false);
  assert.equal(element("message-history").children.length, 0);
  assert.equal(element("group-history").children.length, 0);
  assert.equal(element("compose").value, "");
  assert.equal(element("group-pair-text").textContent, "");
});

test("a group QR invitation shows its post-quantum mode before joining", async () => {
  const { element } = await startUI({
    start: false,
    href: "https://test.example/#group=fixture",
    groupCapability: groupProtocolVersion,
    parsePairingCode: async (code, purpose) => {
      assert.equal(code, "fixture");
      assert.equal(purpose, "group");
      return { postQuantum: true };
    },
  });
  assert.equal(element("group-qr-join").hidden, false);
  assert.match(element("group-qr-join").textContent, /Post-quantum protection/);
});

test("a third participant opens an invitation without a private pair archive", async () => {
  const ui = await startUI({ href: "https://test.example/#group=fixture", start: false, groupCapability: groupProtocolVersion });
  const { element } = ui;
  assert.equal(ui.cleanedURL, "https://test.example/");
  assert.equal(element("group-qr-join").hidden, false);
  assert.match(element("group-qr-join").textContent, /Classical protection/);
  element("participant-name").value = "Interpreter";
  element("join-group").dispatch("click");
  const { group } = ui;
  assert.equal(group.code, "#group=fixture");
  assert.equal(group.options.name, "Interpreter");
  group.status("approving");
  group.emit("approval", { roster: groupRoster.map(member => ({
    ...member, name: member.seat === "c" ? member.name : "",
  })), verification: "451 689" });
  assert.deepEqual(element("group-roster").children.map(item => item.textContent),
    ["Participant 1", "Participant 2", "Participant 3 (you)"]);
  assert.equal(element("group-approve").textContent, "Accept this group");
  element("group-approve").dispatch("click");
  group.status("active");
  assert.equal(element("group-pair-archive").hidden, true);
  assert.equal(element("group-leave").hidden, false);
  group.emit("commit", { seat: "a", text: "Text that can still be saved" });
  element("group-leave").dispatch("click");
  element("group-confirm-exit").dispatch("click");
  group.status("closed", "The relay confirmed that the group closed for everyone.");
  assert.equal(element("group-return").hidden, true);
  assert.match(element("group-departure").textContent, /relay confirmed/);
  assert.equal(element("group-save").disabled, undefined);
  element("group-clear").dispatch("click");
  assert.equal(element("group-clear-dialog").open, true);
  assert.match(element("group-clear-description").textContent, /group transcript and unfinished drafts on this device/);
  assert.doesNotMatch(element("group-clear-description").textContent, /two-person/);
  element("group-keep-transcripts").dispatch("click");
  assert.equal(element("setup").hidden, true);
  element("group-save").dispatch("click");
  assert.match(ui.downloaded[0], /Text that can still be saved/);
  element("group-clear").dispatch("click");
  element("group-confirm-clear").dispatch("click");
  assert.equal(element("setup").hidden, false);
  assert.equal(element("participant-name").value, "");
  assert.equal(element("group-history").children.length, 0);
});
