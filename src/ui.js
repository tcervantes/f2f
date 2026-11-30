import {
  createInvitation,
  createPairingSession,
  invitationFromFragment,
  invitationToFragment,
  parsePairingCode,
} from "./pair.js";
import { createRoom, normalizePeerName, PeerSession } from "./rtc.js";
import { copyText, createTranscript, downloadTranscript } from "./transcript.js";
import { GroupController } from "./group.js";
import { supportsPostQuantum } from "./mls-engine.js";
import { groupProtocolVersion, postQuantumGroupProtocolVersion, utf8ByteLength } from "./group-wire.js";
import { drawQR } from "./qr.js";
import { joinWordInvitation, parseWordCode, shareWordInvitation, WordPairingError } from "./word-pair.js";
import { maxTextSize, minTextSize, readDisplayPreferences, writeDisplayPreferences } from "./display.js";

const find = (id) => document.getElementById(id);
const setup = find("setup");
const pairing = find("pairing");
const conversation = find("conversation");
const groupPanel = find("group");
const groupComposer = find("group-compose");
const groupInviteButton = find("invite-group");
const groupJoinButton = find("join-group");
const groupExitDialog = find("group-exit-dialog");
const groupClearDialog = find("group-clear-dialog");
const pairArchive = find("group-pair-archive");
const connectionStatus = find("connection-status");
const timeStatus = find("room-time-status");
const extendRoomButton = find("extend-room");
const inviteBox = find("invitation");
const pairCode = find("pair-code");
const wordInvite = find("word-invitation");
const wordCode = find("word-code");
const wordStatus = find("word-status");
const wordReady = find("word-ready");
const legacyInvite = find("legacy-invitation");
const postQuantumHelp = find("pq-invitation-help");
const copyInvitationButton = find("copy-invitation");
const invitationCopyStatus = find("invitation-copy-status");
const pairProtection = find("pair-protection");
const qr = find("qr");
const qrInstruction = find("qr-instruction");
const joinCode = find("join-code");
const nameInput = find("participant-name");
const conversationHeading = find("conversation-heading");
const partnerDraftHeading = find("partner-draft-heading");
const endDialog = find("end-dialog");
const transcriptStatus = find("transcript-status");
const composer = find("compose");
const composeError = find("compose-error");
const routeDetails = find("route-details");
const routeStatus = find("route-status");
const finish = find("finish");
const remoteDraft = find("remote-draft");
const draftFreshness = find("draft-freshness");
const draftReadout = find("draft-readout");
const messageHistory = find("message-history");
const selfHistory = find("self-message-history");
const peerHistory = find("peer-message-history");
const historySections = [
  { section: find("combined-history"), history: messageHistory },
  { section: find("peer-history"), history: peerHistory },
  { section: find("self-history"), history: selfHistory },
];
const layoutSelect = find("conversation-layout");
const panes = find("conversation-panes");
const display = readDisplayPreferences(window);
const visibleMessages = [];
const historyPositions = new Map();
const transcript = createTranscript();
const defaultSelfName = "Me";
const defaultPeerName = "Other person";
const messageLimit = 10000;
const legacyInvitationLifetime = 120_000;
const visibleHistoryLimit = 256;
const pairingAvailable = window.isSecureContext && ["https:", "http:"].includes(location.protocol);
const deliveryLabels = {
  pending: "Pending delivery",
  delivered: "Received by the other device",
  undelivered: "Delivery unconfirmed",
};
const ownMessages = new Map();

let attempt;
let connectionState = "";
let remoteText = "";
let composing = false;
let selfName = defaultSelfName;
let peerName = defaultPeerName;
let qrInvitation;
let readingQR = false;
let layout = "combined";
let committing;
let groupEnabled = false;
let groupPqEnabled = false;
let groupQR;
let groupView;
let pendingInvitation;
const groupNodes = id => find(`group-${id}`);


function announce(text) {
  if (connectionStatus.textContent !== text) connectionStatus.textContent = text;
}

function show(view, heading, moveFocus = true) {
  for (const panel of [setup, pairing, conversation, groupPanel]) panel.hidden = panel !== view;
  if (moveFocus) heading.focus();
}

function setRemoteDraft(text) {
  draftFreshness.hidden = true;
  remoteText = text;
  remoteDraft.textContent = text || "No draft";
}

function clearInvitation() {
  inviteBox.hidden = true;
  qr.hidden = true;
  qr.getContext("2d")?.clearRect(0, 0, qr.width, qr.height);
  pairCode.textContent = "";
  find("invitation-protection").textContent = "";
  wordCode.textContent = "";
  wordStatus.textContent = "";
  wordReady.textContent = "";
  wordInvite.hidden = true;
  legacyInvite.open = false;
  qrInstruction.hidden = true;
  postQuantumHelp.hidden = true;
  copyInvitationButton.hidden = true;
  invitationCopyStatus.textContent = "";
}

function updateNames() {
  conversationHeading.textContent = `${selfName} and ${peerName}`;
  partnerDraftHeading.textContent = `${peerName} (typing live)`;
  find("peer-history-heading").textContent = `Finished messages from ${peerName}`;
  find("self-history-heading").textContent = selfName === defaultSelfName
    ? "Your finished messages"
    : `Finished messages from ${selfName}`;
  for (const { speaker, name } of visibleMessages) {
    if (speaker === "peer") name.textContent = `${peerName}: `;
  }
}

function setQRInvitation(invitation) {
  qrInvitation = invitation;
  find("host-card").hidden = Boolean(invitation);
  find("manual-join").hidden = Boolean(invitation);
  joinCode.disabled = Boolean(invitation);
  const qrJoin = find("qr-join");
  qrJoin.hidden = !invitation;
  qrJoin.textContent = invitation?.postQuantum
    ? "Post-quantum invitation ready. Enter your name or role if you want it shown in the conversation."
    : "Classical invitation ready. Enter your name or role if you want it shown in the conversation.";
  find("discard-qr").hidden = !invitation && !groupQR;
  groupJoinButton.hidden = !groupEnabled || Boolean(invitation);
}

function clearConversation() {
  timeStatus.textContent = "";
  extendRoomButton.hidden = true;
  extendRoomButton.disabled = false;
  if (endDialog.open) endDialog.close();
  setRemoteDraft("");
  draftReadout.replaceChildren();
  composer.value = "";
  composeError.textContent = "";
  transcriptStatus.textContent = "";
  for (const { history } of historySections) history.replaceChildren();
  visibleMessages.length = 0;
  historyPositions.clear();
  find("history-limit").hidden = true;
  transcript.clear();
  ownMessages.clear();
  selfName = defaultSelfName;
  peerName = defaultPeerName;
  updateNames();
  routeDetails.open = false;
  routeDetails.hidden = true;
  routeStatus.textContent = "";
  pairProtection.textContent = "";
  composing = false;
}

function stopInvitation(active) {
  clearTimeout(active?.invitationTimer);
  if (active) {
    active.invitationTimer = undefined;
    active.invitationDeadline = undefined;
    active.inviteURL = undefined;
  }
  active?.wordController?.abort();
  clearInvitation();
}

function invitationExpired(active) {
  return active.invitationDeadline !== undefined && performance.now() >= active.invitationDeadline;
}

function expireInvitation(active) {
  if (attempt === active) endSession("This invitation expired. Create a new invitation to try again.");
}

function endSession(message, moveFocus = true) {
  clearGroup();
  const active = attempt;
  attempt = undefined;
  connectionState = "";
  updateGroupAvailability();
  active?.controller.abort();
  active?.peer?.close();
  clearConversation();
  stopInvitation(active);
  joinCode.value = "";
  nameInput.value = "";
  readingQR = false;
  setGroupQR();
  setQRInvitation();
  show(setup, find("setup-heading"), moveFocus);
  announce(message);
}

function atHistoryEnd(wrap) {
  return wrap.scrollHeight - wrap.clientHeight - wrap.scrollTop < 24;
}

function messageList(speaker) {
  if (layout === "combined") return messageHistory;
  return speaker === "self" ? selfHistory : peerHistory;
}

function setLayout(next) {
  if (layout === next) return;
  for (const { section, history } of historySections) {
    if (!section.hidden) {
      const wrap = history.parentElement;
      historyPositions.set(history, atHistoryEnd(wrap) ? null : wrap.scrollTop);
    }
    section.hidden = true;
    history.setAttribute("aria-live", "off");
  }
  layout = next;
  const combined = layout === "combined";
  for (const { speaker, item } of visibleMessages) messageList(speaker).append(item);
  panes.setAttribute("data-layout", layout);
  for (const { section, history } of historySections) {
    if ((history === messageHistory) !== combined) continue;
    section.hidden = false;
    if (!conversation.hidden) {
      const wrap = history.parentElement;
      wrap.scrollTop = historyPositions.get(history) ?? wrap.scrollHeight;
    }
    history.setAttribute("aria-live", "polite");
  }
}

function renderMessage(speaker, text, state) {
  const list = messageList(speaker);
  const wrap = list.parentElement;
  const nearEnd = atHistoryEnd(wrap);
  const item = document.createElement("li");
  const name = document.createElement("b");
  item.className = "message text";
  name.className = speaker === "self" ? "speaker" : "speaker peer-speaker";
  name.textContent = `${speaker === "self" ? selfName : peerName}: `;
  item.append(name, document.createTextNode(text));
  let receipt;
  if (state) {
    receipt = document.createElement("span");
    receipt.className = "receipt";
    receipt.setAttribute("role", "status");
    receipt.textContent = deliveryLabels[state];
    item.append(receipt);
    if (state === "pending") item.setAttribute("data-pending", "");
  }
  const entry = transcript.add(speaker, text, undefined, state);
  visibleMessages.push({ speaker, item, name });
  list.append(item);
  pruneHistory();
  if (nearEnd && !wrap.contains(document.activeElement)) wrap.scrollTop = wrap.scrollHeight;
  return { item, receipt, entry };
}

function pruneHistory() {
  if (visibleMessages.length <= visibleHistoryLimit) return;
  const index = visibleMessages.findIndex(({ item }) => !item.hasAttribute("data-pending"));
  if (index >= 0) {
    const [message] = visibleMessages.splice(index, 1);
    message.item.remove();
    find("history-limit").hidden = false;
  }
}

function updateComposer() {
  const writable = !["error", "expired", "closed", "ended"].includes(connectionState);
  finish.disabled = !writable;
  composer.readOnly = !writable;
}

function bindPeer(active, peer) {
  active.peer = peer;
  if (groupEnabled) bindGroup(active);
  peer.addEventListener("room-expiry", ({ detail }) => {
    if (attempt !== active || ["ended", "closed", "expired", "error"].includes(connectionState)) return;
    const hadFocus = document.activeElement === extendRoomButton;
    extendRoomButton.hidden = !(detail.warning && detail.canExtend);
    extendRoomButton.disabled = Boolean(active.extending);
    const localEnd = new Date(Date.now() + peer.remainingRoomTime);
    const time = localEnd.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (detail.extended) {
      timeStatus.textContent = `Conversation extended until ${time}.`;
    } else if (detail.warning && !active.extending) {
      timeStatus.textContent = detail.canExtend
        ? `This conversation ends at ${time}. Either person can extend it.`
        : `This conversation ends at ${time}. Extension is unavailable. You can save a copy before it ends.`;
    }
    if (hadFocus && extendRoomButton.hidden && !conversation.hidden) composer.focus();
  });
  peer.addEventListener("status", ({ detail: { state, message } }) => {
    if (attempt !== active) return;
    connectionState = state;
    if (state === "ended") {
      if (!groupPanel.hidden && groupView) {
        updateGroupReturn(groupView);
        return;
      }
      endSession("The other person ended the conversation.");
      return;
    }
    if (state === "connected") {
      if (active.host && !active.connected) {
        message += " Check that the other person is the one you invited before typing.";
      }
      active.connected = true;
      stopInvitation(active);
      pairProtection.textContent = protectionText(peer.postQuantum);
      if (conversation.hidden && groupPanel.hidden) show(conversation, conversationHeading);
      if (composer.value && !composing) publishDraft();
    } else {
      if (state === "error" || state === "expired") {
        timeStatus.textContent = "";
        extendRoomButton.hidden = true;
        if (invitationExpired(active)) {
          expireInvitation(active);
          return;
        }
        stopInvitation(active);
      }
      draftFreshness.hidden = false;
      draftReadout.replaceChildren();
      routeDetails.hidden = true;
    }
    if (groupPanel.hidden) announce(message);
    else if (groupView) updateGroupReturn(groupView);
    updateGroupAvailability();
    updateComposer();
  });
  peer.addEventListener("route", ({ detail: { type } }) => {
    if (attempt !== active || connectionState !== "connected") return;
    const routes = {
      direct: "Direct WebRTC connection.",
      relay: "WebRTC connection through a TURN relay.",
      unknown: "The browser did not report the connection route.",
    };
    routeStatus.textContent = routes[type] || routes.unknown;
    routeDetails.hidden = false;
  });
  peer.addEventListener("draft", ({ detail: { text } }) => {
    if (attempt === active) {
      setRemoteDraft(text);
      updatePairArchive();
    }
  });
  peer.addEventListener("name", ({ detail: { name } }) => {
    if (attempt !== active) return;
    peerName = name || defaultPeerName;
    updateNames();
    updatePairArchive();
  });
  peer.addEventListener("commit", ({ detail: { text } }) => {
    if (attempt === active) {
      renderMessage("peer", text);
      updatePairArchive();
    }
  });
  peer.addEventListener("delivery", ({ detail: { id, state } }) => {
    if (attempt !== active || state === "pending" || !deliveryLabels[state]) return;
    const message = ownMessages.get(id);
    if (message) {
      message.entry.delivery = state;
      message.receipt.textContent = deliveryLabels[state];
      message.item.removeAttribute("data-pending");
      ownMessages.delete(id);
      updatePairArchive();
    } else {
      committing?.set(id, state);
    }
  });
  peer.start();
}

function protectionText(postQuantum) {
  return postQuantum ? "Post-quantum protection" : "Classical protection";
}

async function showInvitation(active, invitation) {
  pairCode.textContent = invitation.code;
  find("invitation-protection").textContent = active.classicalFallback
    ? "Classical protection. This browser does not support post-quantum pairing."
    : protectionText(invitation.postQuantum);
  inviteBox.hidden = false;
  postQuantumHelp.hidden = !invitation.postQuantum;
  copyInvitationButton.hidden = !invitation.postQuantum;
  find("pair-code-label").textContent = invitation.postQuantum
    ? "Show 52-character pairing code"
    : "Show original pairing code";
  const inviteURL = new URL(location.href);
  inviteURL.search = "";
  inviteURL.hash = invitationToFragment(invitation);
  if (invitation.postQuantum) active.inviteURL = inviteURL.href;
  try {
    await drawQR(qr, inviteURL.href);
    if (!invitationVisible(active)) return;
    qr.hidden = false;
    qrInstruction.hidden = false;
  } catch {
    if (invitationVisible(active)) legacyInvite.open = true;
  }
}

function invitationVisible(active) {
  if (attempt !== active || inviteBox.hidden) return false;
  if (!invitationExpired(active)) return true;
  expireInvitation(active);
  return false;
}

function showWordInvitation(active, invitation, expiresAt, clockOffset) {
  const controller = new AbortController();
  active.wordController = controller;
  wordStatus.textContent = "Creating a pairing phrase…";
  void shareWordInvitation(invitation.code, {
    expiresAt,
    clockOffset,
    signal: controller.signal,
    onReady(code) {
      if (controller.signal.aborted || !invitationVisible(active)) return;
      wordCode.textContent = code;
      wordInvite.hidden = false;
      wordStatus.textContent = "";
      wordReady.textContent = "Pairing phrase ready.";
    },
  }).catch(error => {
    if (controller.signal.aborted || !invitationVisible(active)) return;
    controller.abort();
    wordCode.textContent = "";
    wordReady.textContent = "";
    wordInvite.hidden = true;
    const reason = error instanceof WordPairingError ? error.reason : undefined;
    const fallback = qr.hidden ? "Use the original pairing code." : "Scan the QR code or use the original pairing code.";
    const retry = "For a new phrase, select Cancel pairing, then Create invitation with a short phrase.";
    if (reason === "setup") {
      wordStatus.textContent = "This browser could not start secure word pairing. " + fallback;
    } else if (reason === "expired") {
      wordStatus.textContent = "The pairing phrase expired. " + fallback + " " + retry;
    } else {
      const problem = reason === "busy"
        ? "The word pairing service is busy."
        : "Could not reach the word pairing service.";
      wordStatus.textContent = `${problem} ${fallback} ${retry}`;
    }
    legacyInvite.open = true;
  });
}

class PostQuantumPairingError extends Error {}

async function checkPostQuantumPairing() {
  try {
    return await supportsPostQuantum();
  } catch {
    throw new PostQuantumPairingError("The post-quantum protection check failed. Try again or use another browser.");
  }
}

async function startPairing(role, readInvitation, submittedCode) {
  if (!pairingAvailable || attempt || groupView?.candidate || groupQR) return;
  const active = { controller: new AbortController(), host: role === "offerer" };
  attempt = active;
  const name = normalizePeerName(nameInput.value);
  active.name = name;
  selfName = name || defaultSelfName;
  updateNames();
  clearInvitation();
  show(pairing, find("pairing-heading"));
  announce(role === "offerer" ? "Creating invitation…" : "Joining conversation…");
  try {
    const invitation = readInvitation
      ? await readInvitation(active.controller.signal)
      : await createInvitation(undefined, { postQuantum: await checkPostQuantumPairing() });
    active.classicalFallback = !readInvitation && !invitation.postQuantum;
    if (attempt !== active) return;
    if (role === "answerer" && invitation.postQuantum && !await checkPostQuantumPairing()) {
      throw new PostQuantumPairingError("This browser cannot open a post-quantum invitation. If possible, use another browser or device.");
    }
    if (attempt !== active) return;
    const pairingSession = await createPairingSession(invitation, role);
    if (attempt !== active) return;
    let token = invitation.guestToken;
    let room;
    if (role === "offerer") {
      room = await createRoom({
        signal: active.controller.signal,
        roomId: invitation.room,
        guestVerifier: invitation.guestVerifier,
      });
      token = room.hostToken;
    }
    if (attempt !== active) return;
    joinCode.value = "";
    if (role === "offerer") {
      const { joinDeadline, serverNow } = room;
      let wordDeadline;
      let clockOffset;
      if (Number.isSafeInteger(joinDeadline)) {
        // Older servers used a fixed two-minute lifetime without returning their clock.
        const remaining = Number.isSafeInteger(serverNow) ? joinDeadline - serverNow : legacyInvitationLifetime;
        if (remaining <= 0) {
          expireInvitation(active);
          return;
        }
        active.invitationDeadline = performance.now() + remaining;
        active.invitationTimer = setTimeout(() => {
          if (active.invitationDeadline !== undefined) expireInvitation(active);
        }, remaining);
        wordDeadline = Date.now() + remaining;
        clockOffset = joinDeadline - wordDeadline;
      }
      void showInvitation(active, invitation);
      if (!invitation.postQuantum) showWordInvitation(active, invitation, wordDeadline, clockOffset);
    }
    bindPeer(active, new PeerSession({
      roomId: invitation.room,
      token,
      pairingSession,
      name,
    }));
  } catch (error) {
    if (attempt !== active) return;
    const choice = role === "offerer" ? " To use a classical invitation, choose Create short phrase under Pairing options." : "";
    if (error instanceof PostQuantumPairingError) endSession(error.message + choice);
    else if (error instanceof WordPairingError) endSession(error.message);
    else endSession(role === "offerer"
      ? "Could not create an invitation. Check your connection and try again."
      : "Could not join. Check the invitation or ask for a new code, then try again.");
    nameInput.value = name;
    if (submittedCode !== undefined) {
      joinCode.value = submittedCode;
      joinCode.focus();
    }
  }
}

function publishDraft() {
  if (!attempt?.peer || composing || conversation.hidden || composer.readOnly) return;
  const bytes = utf8ByteLength(composer.value);
  if (bytes > messageLimit) {
    composeError.textContent = "This draft is too long. Shorten it or finish it in smaller parts.";
    return;
  }
  composeError.textContent = "";
  try {
    attempt.peer.sendDraft(composer.value);
  } catch (error) {
    composeError.textContent = error instanceof Error ? error.message : "The latest draft could not be shared.";
  }
}

function submitCommit() {
  const text = composer.value;
  if (!attempt?.peer || conversation.hidden || composer.readOnly || composing || !text.trim()) return;
  if (utf8ByteLength(text) > messageLimit) {
    composeError.textContent = "This message is too long. Finish it in smaller parts.";
    return;
  }
  const active = attempt;
  committing = new Map();
  try {
    const id = active.peer.sendCommit(text);
    if (attempt !== active) return;
    const state = committing.get(id) || "pending";
    const message = renderMessage("self", text, state);
    if (state === "pending") ownMessages.set(id, message);
    composer.value = "";
    composeError.textContent = "";
  } catch (error) {
    if (attempt === active) {
      composeError.textContent = error instanceof Error
        ? `${error.message} Your draft is still here.`
        : "Could not finish this message. Your draft is still here.";
    }
  } finally {
    committing = undefined;
  }
}

find("start").addEventListener("click", () => {
  void startPairing("offerer");
});
find("start-phrase").addEventListener("click", () => void startPairing("offerer", () => createInvitation()));
copyInvitationButton.addEventListener("click", async () => {
  const active = attempt;
  if (!active?.inviteURL || copyInvitationButton.hidden || !invitationVisible(active)) return;
  const copied = await copyText(active.inviteURL);
  if (!invitationVisible(active)) return;
  if (copied) {
    invitationCopyStatus.textContent = "Invitation link copied. Your device may keep it in clipboard history or sync it to other devices.";
  } else {
    invitationCopyStatus.textContent = qr.hidden
      ? "Could not copy the link. Use the pairing code."
      : "Could not copy the link. Use the QR code or pairing code.";
    legacyInvite.open = true;
  }
});
find("join-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (qrInvitation) {
    const invitation = qrInvitation;
    setQRInvitation();
    void startPairing("answerer", () => invitation);
    return;
  }
  const code = joinCode.value;
  void startPairing("answerer", async signal => {
    const wordCode = parseWordCode(code);
    if (wordCode) {
      const invitation = await joinWordInvitation(wordCode, { signal });
      if (invitation.postQuantum) {
        throw new WordPairingError("For a post-quantum invitation, scan the QR code or ask for the full pairing code.");
      }
      return invitation;
    }
    try {
      return await parsePairingCode(code);
    } catch (error) {
      const [number, ...words] = code.trim().split(/[\s-]+/u);
      if (/^\d{4}$/u.test(number) && words.length <= 4) {
        throw new WordPairingError("Enter the room number and all three words as shown on the other device. Check the spelling of each word.");
      }
      throw error;
    }
  }, code);
});
find("cancel").addEventListener("click", () => endSession("Pairing canceled."));
extendRoomButton.addEventListener("click", async () => {
  const active = attempt;
  if (!active?.peer?.canExtendRoom || active.extending || extendRoomButton.hidden) return;
  const previousExpiry = active.peer.expiresAt;
  active.extending = true;
  extendRoomButton.disabled = true;
  timeStatus.textContent = "Requesting more time…";
  try {
    await active.peer.extendRoom();
    if (attempt === active && !extendRoomButton.hidden && active.peer.expiresAt === previousExpiry) {
      timeStatus.textContent = "The room deadline has not changed. Try again before the conversation ends.";
    }
  } catch {
    if (attempt === active && !extendRoomButton.hidden && active.peer.expiresAt === previousExpiry) {
      timeStatus.textContent = "Could not confirm more time. Check your connection and try again before the conversation ends.";
    }
  } finally {
    if (attempt === active) {
      active.extending = false;
      extendRoomButton.disabled = false;
    }
  }
});
find("discard-qr").addEventListener("click", () => endSession("QR invitation canceled."));
find("end").addEventListener("click", () => {
  if (!conversation.hidden && !endDialog.open) endDialog.showModal();
});
find("keep-conversation").addEventListener("click", () => endDialog.close());
find("confirm-end").addEventListener("click", () => {
  if (endDialog.open && !conversation.hidden) endSession("Conversation ended on this device.");
});
find("compose-form").addEventListener("submit", (event) => {
  event.preventDefault();
  submitCommit();
});
composer.addEventListener("compositionstart", () => { composing = true; });
composer.addEventListener("compositionend", () => {
  composing = false;
  publishDraft();
});
composer.addEventListener("input", (event) => {
  if (!event.isComposing) publishDraft();
});
composer.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || composing || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) submitCommit();
});
const smallerText = find("smaller-text");
const largerText = find("larger-text");
function renderTextSize() {
  const { textSize } = display;
  conversation.style.setProperty("--conversation-text-size", `${textSize}px`);
  groupPanel.style.setProperty("--conversation-text-size", `${textSize}px`);
  find("text-size-value").textContent = `${textSize} px`;
  groupNodes("text-size").textContent = `${textSize} px`;
  groupNodes("smaller").setAttribute("aria-disabled", String(textSize === minTextSize));
  groupNodes("larger").setAttribute("aria-disabled", String(textSize === maxTextSize));
  smallerText.setAttribute("aria-disabled", String(textSize === minTextSize));
  largerText.setAttribute("aria-disabled", String(textSize === maxTextSize));
}
function changeTextSize(step) {
  const size = Math.max(minTextSize, Math.min(maxTextSize, display.textSize + step));
  if (size === display.textSize) return;
  display.textSize = size;
  renderTextSize();
  writeDisplayPreferences(window, display);
}
smallerText.addEventListener("click", () => changeTextSize(-4));
largerText.addEventListener("click", () => changeTextSize(4));
layoutSelect.addEventListener("change", () => {
  display.layout = layoutSelect.value === "two-panes" ? "two-panes" : "combined";
  layoutSelect.value = display.layout;
  setLayout(display.layout);
  writeDisplayPreferences(window, display);
});
layoutSelect.value = display.layout;
setLayout(display.layout);
renderTextSize();

function formatTranscript() {
  return transcript.format({ selfName, peerName, selfDraft: composer.value, peerDraft: remoteText });
}
find("save").addEventListener("click", () => {
  try {
    downloadTranscript(formatTranscript());
    transcriptStatus.textContent = "Transcript download started.";
  } catch {
    transcriptStatus.textContent = "Could not save the transcript. Try Copy all.";
  }
});
find("copy-all").addEventListener("click", async () => {
  const active = attempt;
  const copied = await copyText(formatTranscript());
  if (attempt === active) {
    transcriptStatus.textContent = copied ? "Transcript copied." : "Could not copy the transcript. Try Save.";
  }
});
find("read-draft").addEventListener("click", () => {
  const label = draftFreshness.hidden ? "Current draft from" : "Last received draft from";
  draftReadout.replaceChildren(document.createTextNode(`${label} ${peerName}: ${remoteText || "No draft"}`));
});
window.addEventListener("pagehide", () => {
  if (attempt || qrInvitation || groupView || groupQR) endSession("The previous session has ended. Create an invitation to pair again.", false);
  readingQR = false;
  pendingInvitation = undefined;
  nameInput.value = "";
});

async function initializePairing() {
  const fragment = pendingInvitation;
  pendingInvitation = undefined;
  show(setup, find("setup-heading"), false);
  const enableGroup = loadGroupCapability();
  if (!fragment) return;
  readingQR = true;
  const isGroup = fragment.startsWith("#group=");
  try {
    if (isGroup) {
      await enableGroup;
      if (!readingQR || attempt || groupView) return;
      if (!groupEnabled) {
        announce("Three-person invitations are unavailable on this page.");
        return;
      }
      const invitation = await parsePairingCode(fragment.slice("#group=".length), "group");
      if (readingQR && !attempt && !groupView) setGroupQR(fragment, invitation.postQuantum);
      return;
    }
    // The code parser allows 128 characters, each of which can be percent-encoded.
    if (fragment.length > "#invite=".length + 128 * 3) throw new Error("QR invitation is too long.");
    const invitation = await invitationFromFragment(fragment);
    if (readingQR && !attempt && !groupView) setQRInvitation(invitation);
  } catch {
    if (readingQR && !attempt && !groupView) {
      announce("This QR invitation is invalid. Scan a new invitation or enter a pairing phrase or code.");
    }
  } finally {
    readingQR = false;
  }
}

async function loadGroupCapability() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(new URL("/api/capabilities", location.href), {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) return;
    const capability = await response.json();
    groupPqEnabled = capability.groupPq === postQuantumGroupProtocolVersion;
    groupEnabled = capability.groupMls === groupProtocolVersion;
    if (groupEnabled) {
      groupJoinButton.hidden = Boolean(qrInvitation);
      if (attempt?.peer && !attempt.group) bindGroup(attempt);
    }
  } catch {
    // Pairing is available independently of the group service.
  } finally {
    clearTimeout(timer);
  }
}

function setGroupQR(fragment, postQuantum) {
  groupQR = fragment;
  const notice = find("group-qr-join");
  notice.hidden = !fragment;
  notice.textContent = fragment
    ? `${protectionText(postQuantum)} for this three-person invitation. Enter your name or role, then choose Join as the third person.`
    : "";
  find("join").hidden = Boolean(fragment);
  if (fragment) {
    find("host-card").hidden = true;
    find("manual-join").hidden = true;
    find("discard-qr").hidden = false;
    joinCode.disabled = true;
  }
}

function updateGroupAvailability() {
  groupInviteButton.hidden = !groupEnabled || connectionState !== "connected" || !attempt?.group?.available;
}

function clearGroupInvitation() {
  if (groupView) groupView.qrRender = undefined;
  const canvas = groupNodes("qr");
  groupNodes("invitation").hidden = true;
  groupNodes("code").textContent = "";
  groupNodes("words").textContent = "";
  groupNodes("words").hidden = false;
  groupNodes("pq-help").hidden = true;
  canvas.hidden = true;
  canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
}

function clearGroupView() {
  groupView = undefined;
  clearGroupInvitation();
  groupNodes("protection").textContent = "";
  for (const id of ["content", "approval", "approval-heading", "roster-panel", "pair-archive", "cancel", "leave", "return", "clear", "extend", "history-limit", "departure", "return-help"]) {
    groupNodes(id).hidden = true;
  }
  for (const id of ["history", "drafts", "roster"]) groupNodes(id).replaceChildren();
  for (const id of ["approve", "decline", "cancel", "extend"]) groupNodes(id).disabled = false;
  for (const id of ["pair-text", "pair-export-status", "export-status", "time", "compose-error", "draft-readout", "verification", "departure", "return-help"]) {
    groupNodes(id).textContent = "";
  }
  pairArchive.open = false;
  if (groupExitDialog.open) groupExitDialog.close();
  if (groupClearDialog.open) groupClearDialog.close();
  if (groupNodes("return-dialog").open) groupNodes("return-dialog").close();
  groupComposer.value = "";
  groupComposer.readOnly = true;
  groupNodes("finish").disabled = true;
}

function clearGroup() {
  const controller = groupView?.controller ?? attempt?.group;
  if (attempt) attempt.group = undefined;
  clearGroupView();
  if (!controller) return;
  try {
    controller.destroy();
  } catch {
    // The local view is already cleared.
  }
}

function makeGroupView(controller, candidate = false) {
  groupView = {
    controller, candidate, state: "inviting", roster: [], drafts: new Map(),
    messages: [], visibleMessages: [], receipts: new Map(), composing: false,
  };
  return groupView;
}

function bindGroup(active) {
  try {
    active.group = new GroupController({ pair: active.peer, name: active.name, groupPqEnabled });
    bindGroupEvents(active.group, false);
    updateGroupAvailability();
  } catch {
    active.group = undefined;
  }
}

function seatName(view, seat) {
  const index = view.roster.findIndex(person => person.seat === seat);
  return view.roster[index]?.label ?? "Participant";
}

function setGroupRoster(view, roster) {
  const list = groupNodes("roster");
  view.roster = roster.map(({ seat }, index) => {
    const number = index + 1;
    const label = groupSeatLabel(view, seat, number);
    const item = document.createElement("li");
    item.textContent = label;
    return { seat, number, label, item };
  });
  list.replaceChildren(...view.roster.map(person => person.item));
  groupNodes("roster-panel").hidden = !view.roster.length;
}

function groupSeatLabel(view, seat, number, name = "") {
  return `Participant ${number}${name ? ` · ${name}` : ""}${seat === view.controller.seat ? " (you)" : ""}`;
}

function updateGroupComposeLabel(view) {
  const recipients = view.roster.filter(person => person.seat !== view.controller.seat);
  groupNodes("compose-label").textContent = `Your live draft for ${recipients.map(person => person.label).join(" and ")}`;
}

function setGroupLabel(view, { seat, name }) {
  if (!view.opened || !["active", "interrupted"].includes(view.state)) return;
  const person = view.roster.find(member => member.seat === seat);
  if (!person) return;
  const label = groupSeatLabel(view, seat, person.number, normalizePeerName(name));
  if (label === person.label) return;
  person.label = person.item.textContent = label;
  const draft = view.drafts.get(seat);
  if (draft) {
    draft.heading.textContent = label;
    draft.read.setAttribute("aria-label", `Read draft from ${label}`);
  }
  for (const message of view.visibleMessages) {
    if (message.seat === seat) message.author.textContent = `${label}: `;
    for (const receipt of message.receipts) {
      if (receipt.seat === seat) receipt.element.textContent = `${label}: ${receipt.description}`;
    }
  }
  updateGroupComposeLabel(view);
}

function openGroupContent(view) {
  const drafts = groupNodes("drafts");
  for (const { seat, label } of view.roster) {
    if (seat === view.controller.seat) continue;
    const section = document.createElement("section");
    const heading = document.createElement("h3");
    const field = document.createElement("p");
    const read = document.createElement("button");
    const headingId = `group-draft-heading-${view.drafts.size}`;
    section.setAttribute("aria-labelledby", headingId);
    heading.id = headingId;
    heading.textContent = label;
    field.className = "draft text";
    field.tabIndex = 0;
    field.textContent = "No draft";
    read.type = "button";
    read.className = "secondary";
    read.textContent = "Read draft";
    read.setAttribute("aria-label", `Read draft from ${label}`);
    read.addEventListener("click", () => {
      const prefix = view.state === "active" ? "Current draft" : "Last received draft";
      groupNodes("draft-readout").textContent = `${prefix} from ${seatName(view, seat)}: ${field.textContent}`;
    });
    section.append(heading, field, read);
    drafts.append(section);
    view.drafts.set(seat, { field, heading, read, text: "" });
  }
  view.opened = true;
  groupNodes("content").hidden = false;
  updateGroupComposeLabel(view);
  groupNodes("roster-heading").setAttribute("tabindex", "-1");
  groupNodes("roster-heading").focus();
}

function updateGroupComposer(view) {
  const writable = view.state === "active";
  const interrupted = view.state === "interrupted";
  groupComposer.readOnly = !writable && !interrupted;
  groupNodes("compose-help").textContent = interrupted
    ? "Draft edits stay on this device until both other devices respond. Shift+Enter starts a new line."
    : "Enter finishes a message. Shift+Enter starts a new line.";
  groupNodes("finish").disabled = !writable || Boolean(view.sending);
  groupNodes("freshness").hidden = writable;
}

function updatePairArchive() {
  if (!pairArchive.hidden && pairArchive.open) groupNodes("pair-text").textContent = formatTranscript();
}

pairArchive.addEventListener("toggle", () => {
  if (pairArchive.open) updatePairArchive();
  else groupNodes("pair-text").textContent = "";
});

function updateGroupReturn(view) {
  const button = groupNodes("return");
  const help = groupNodes("return-help");
  const terminal = ["closed", "left", "error"].includes(view.state);
  const pairEnded = ["ended", "closed", "expired", "error"].includes(connectionState);
  const available = !view.candidate && !pairEnded && view.controller.canReturn;
  button.hidden = !terminal || !available;
  button.disabled = Boolean(view.returnRequested);
  help.hidden = !terminal || view.candidate;
  let message = "Both original participants must choose Return to resume the two-person conversation.";
  if (pairEnded) message = "The original two-person connection has ended.";
  else if (!available) message = "Return to the original two-person conversation is unavailable.";
  else if (view.returnRequested && connectionState !== "connected") {
    message = "Your choice is saved on this device. Waiting for the original two-person connection to reconnect.";
  } else if (view.returnRequested) message = "Waiting for the other original participant to choose Return.";
  if (help.textContent !== message) help.textContent = message;
}

function showGroupStatus(view, state, message) {
  view.state = state;
  if (state === "pair") {
    clearGroupView();
    if (connectionState === "ended") endSession("The two-person conversation ended.");
    else {
      show(conversation, conversationHeading);
      publishDraft();
    }
    announce(message);
    updateGroupAvailability();
    return;
  }
  if (groupPanel.hidden) {
    if (endDialog.open) endDialog.close();
    show(groupPanel, groupNodes("heading"));
  }
  const terminal = ["closed", "left", "error"].includes(state);
  const departing = state === "departing";
  const recovering = state === "recovering";
  const canClear = terminal || departing || recovering;
  const departure = groupNodes("departure");
  departure.hidden = !canClear;
  departure.textContent = departure.hidden ? "" : message;
  announce(departure.hidden ? message : "");
  if (!["inviting", "approving"].includes(state)) clearGroupInvitation();
  if (state !== "approving") {
    groupNodes("approval-heading").hidden = true;
    groupNodes("approval").hidden = true;
  }
  if (["active", "interrupted"].includes(state) && !view.opened) {
    groupNodes("protection").textContent = protectionText(view.controller.postQuantum);
    if (!view.roster.length) setGroupRoster(view, view.controller.roster);
    openGroupContent(view);
  }
  if (state === "active" || terminal || departing) groupNodes("draft-readout").textContent = "";
  groupNodes("cancel").hidden = !["inviting", "approving", "activating"].includes(state);
  groupNodes("leave").hidden = !["active", "interrupted"].includes(state);
  updateGroupReturn(view);
  groupNodes("clear").hidden = !canClear;
  groupNodes("extend").hidden = state !== "active" || !view.expiryWarning;
  if ((terminal || departing) && groupExitDialog.open) groupExitDialog.close();
  if (!groupClearDialog.open) {
    if (terminal && !view.opened && !groupNodes("return").hidden) groupNodes("return").focus();
    else if (canClear && !view.opened) groupNodes("clear").focus();
    else if (canClear) groupNodes("heading").focus();
  }
  if (!view.candidate) pairArchive.hidden = false;
  updateGroupComposer(view);
}

function renderGroupMessage(view, seat, text, id) {
  const message = { seat, text, at: new Date(), unconfirmed: new Set() };
  view.messages.push(message);
  const list = groupNodes("history");
  const nearEnd = atHistoryEnd(list.parentElement);
  const item = document.createElement("li");
  const author = document.createElement("b");
  item.className = "message text";
  author.className = seat === view.controller.seat ? "speaker" : "speaker peer-speaker";
  author.textContent = `${seatName(view, seat)}: `;
  item.append(author, document.createTextNode(text));
  const visible = { seat, author, receipts: [] };
  view.visibleMessages.push(visible);
  if (id !== undefined) {
    const bySeat = new Map();
    for (const peer of view.roster) {
      if (peer.seat === seat) continue;
      const receipt = document.createElement("span");
      receipt.className = "receipt";
      receipt.setAttribute("role", "status");
      receipt.textContent = `${peer.label}: Pending delivery`;
      item.append(receipt);
      message.unconfirmed.add(peer.seat);
      const rendered = { seat: peer.seat, element: receipt, description: "Pending delivery" };
      visible.receipts.push(rendered);
      bySeat.set(peer.seat, rendered);
    }
    view.receipts.set(id, { bySeat, unconfirmed: message.unconfirmed });
  }
  list.append(item);
  if (list.children.length > visibleHistoryLimit) {
    list.children[0].remove();
    view.visibleMessages.shift();
    groupNodes("history-limit").hidden = false;
  }
  if (nearEnd && !list.parentElement.contains(document.activeElement)) {
    list.parentElement.scrollTop = list.parentElement.scrollHeight;
  }
}

function groupDelivery(view, { seat, id, state }) {
  const delivery = view.receipts.get(id);
  const receipt = delivery?.bySeat.get(seat);
  if (!receipt || state === "pending") return;
  if (state === "delivered") delivery.unconfirmed.delete(seat);
  receipt.description = state === "delivered" ? "Received" : "Delivery unconfirmed";
  receipt.element.textContent = `${seatName(view, seat)}: ${receipt.description}`;
  delivery.bySeat.delete(seat);
  if (!delivery.bySeat.size) view.receipts.delete(id);
}

function bindGroupEvents(controller, candidate) {
  function current() {
    if (groupView?.controller === controller) return groupView;
    if (!candidate && attempt?.group === controller && !groupView) return makeGroupView(controller);
  }
  function on(type, callback) {
    controller.addEventListener(type, ({ detail }) => {
      if (groupView?.controller === controller) callback(groupView, detail);
    });
  }
  controller.addEventListener("availability", updateGroupAvailability);
  controller.addEventListener("status", ({ detail: { state, message } }) => {
    if (state === "pair" && groupView?.controller !== controller) return;
    const view = current();
    if (view) showGroupStatus(view, state, message);
  });
  on("invitation", async (view, { code, fragment, words, wordsUnavailable, postQuantum }) => {
    if (view.state !== "inviting") return;
    groupNodes("invitation").hidden = false;
    groupNodes("code").textContent = code;
    groupNodes("pq-help").hidden = !postQuantum;
    groupNodes("words").hidden = Boolean(postQuantum);
    groupNodes("words").textContent = postQuantum ? "" : words || (wordsUnavailable
      ? "The pairing phrase is unavailable. Use the code below, scan the QR code, or cancel and create a new invitation."
      : "Preparing the pairing phrase…");
    if (!fragment || view.qrRender) return;
    const render = view.qrRender = {};
    const url = new URL(location.href);
    url.search = "";
    url.hash = fragment;
    const source = document.createElement("canvas");
    try {
      await drawQR(source, url.href);
      if (groupView !== view || view.qrRender !== render) return;
      const canvas = groupNodes("qr");
      const context = canvas.getContext("2d");
      if (!context) return;
      canvas.width = source.width;
      canvas.height = source.height;
      context.drawImage(source, 0, 0);
      canvas.hidden = false;
    } catch {
      // The typed invitation remains available.
    } finally {
      source.width = source.height = 0;
    }
  });
  on("approval", (view, { roster, verification }) => {
    clearGroupInvitation();
    setGroupRoster(view, roster);
    groupNodes("protection").textContent = protectionText(controller.postQuantum);
    const verificationHelp = controller.postQuantum
      ? "Compare every block shown on all three devices."
      : "Compare this code on all three devices.";
    groupNodes("verification").textContent = verification ? `Verification code: ${verification}. ${verificationHelp}` : "";
    groupNodes("approve").disabled = false;
    groupNodes("approve").textContent = view.candidate ? "Accept this group" : "Approve this group";
    groupNodes("approval").hidden = false;
    groupNodes("approval-heading").hidden = false;
    groupNodes("approval-heading").focus();
  });
  on("label", setGroupLabel);
  on("draft", (view, { seat, text }) => {
    const draft = view.drafts.get(seat);
    if (draft) {
      draft.text = text;
      draft.field.textContent = text || "No draft";
    }
  });
  on("commit", (view, { seat, text }) => {
    if (view.opened) renderGroupMessage(view, seat, text);
  });
  on("delivery", (view, detail) => {
    if (view.sending && !view.receipts.has(detail.id)) view.sending.receipts.push(detail);
    else groupDelivery(view, detail);
  });
  on("room-expiry", (view, { warning, canExtend, extended, expiresAt }) => {
    view.expiryWarning = warning;
    groupNodes("extend").hidden = !(view.state === "active" && warning && canExtend);
    const time = Number.isFinite(expiresAt) ? new Date(expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
    if (!time) {
      if (warning) groupNodes("time").textContent = "The group conversation ends soon.";
      else if (extended) groupNodes("time").textContent = "The group conversation was extended.";
      return;
    }
    if (warning) groupNodes("time").textContent = `The group conversation ends at ${time}.`;
    else if (extended) groupNodes("time").textContent = `Group conversation extended until ${time}.`;
  });
}

async function groupAction(view, action) {
  try {
    await action();
  } catch (error) {
    if (groupView === view) announce(error instanceof Error ? error.message : "The group action failed. Try again.");
  }
}

async function joinGroup() {
  if (!pairingAvailable || !groupEnabled || attempt || groupView || qrInvitation) return;
  const code = groupQR ?? joinCode.value.trim();
  if (!code) {
    joinCode.reportValidity();
    return;
  }
  let controller;
  try {
    controller = new GroupController({ name: normalizePeerName(nameInput.value), groupPqEnabled });
  } catch {
    announce("This browser could not start a secure group conversation.");
    return;
  }
  const view = makeGroupView(controller, true);
  bindGroupEvents(controller, true);
  setGroupQR();
  setQRInvitation();
  joinCode.value = "";
  showGroupStatus(view, "inviting", "Joining the three-person conversation…");
  try {
    await controller.join(code);
  } catch (error) {
    if (groupView === view && view.state === "inviting") {
      showGroupStatus(view, "error", "Could not join. Check your invitation or ask for a new one.");
    }
  }
}

function publishGroupDraft() {
  const view = groupView;
  if (!view?.opened || view.composing || groupComposer.readOnly) return;
  view.controller.setDraftBlocked(true);
  if (utf8ByteLength(groupComposer.value) > messageLimit) {
    groupNodes("compose-error").textContent = "This draft is too long. Shorten it or finish it in smaller parts.";
    return;
  }
  groupNodes("compose-error").textContent = "";
  void groupAction(view, () => {
    view.controller.sendDraft(groupComposer.value);
    view.controller.setDraftBlocked(false);
  });
}

async function submitGroupMessage() {
  const view = groupView;
  const text = groupComposer.value;
  if (!view || view.state !== "active" || view.composing || view.sending || !text.trim()) return;
  if (utf8ByteLength(text) > messageLimit) {
    groupNodes("compose-error").textContent = "This message is too long. Finish it in smaller parts.";
    return;
  }
  view.sending = { receipts: [] };
  updateGroupComposer(view);
  try {
    const id = await view.controller.sendCommit(text);
    if (view !== groupView) return;
    renderGroupMessage(view, view.controller.seat, text, id);
    for (const receipt of view.sending.receipts) groupDelivery(view, receipt);
    if (!view.composing && groupComposer.value === text) groupComposer.value = "";
    groupNodes("compose-error").textContent = "";
  } catch (error) {
    if (view === groupView) {
      const message = error instanceof Error ? error.message : "Could not finish this message.";
      groupNodes("compose-error").textContent = `${message} Your draft is still here.`;
    }
  } finally {
    view.sending = undefined;
    if (view === groupView) {
      updateGroupComposer(view);
      if (groupComposer.value !== text) publishGroupDraft();
    }
  }
}

function formatGroupTranscript(view) {
  const lines = [`Three-person conversation: ${view.roster.map(person => person.label).join("; ")}`,
    `Saved ${new Date().toLocaleString()}`, ""];
  for (const { seat, text, at, unconfirmed } of view.messages) {
    const recipients = [...unconfirmed].map(recipient => seatName(view, recipient));
    const status = recipients.length ? ` [delivery unconfirmed for ${recipients.join(", ")}]` : "";
    lines.push(`[${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}]${status} ${seatName(view, seat)}: ${text}`);
  }
  for (const [seat, { text }] of view.drafts) {
    if (text.trim()) lines.push(`[unfinished] ${seatName(view, seat)}: ${text.trim()}`);
  }
  if (groupComposer.value.trim()) {
    lines.push(`[unfinished] ${seatName(view, view.controller.seat)}: ${groupComposer.value.trim()}`);
  }
  return lines.join("\n") + "\n";
}

function bindGroupExport(prefix, format) {
  const status = groupNodes(`${prefix}export-status`);
  groupNodes(`${prefix}save`).addEventListener("click", () => {
    if (!groupView) return;
    try {
      downloadTranscript(format(groupView), new Date(), prefix ? "two-person-conversation" : "group-conversation");
      status.textContent = "Transcript download started.";
    } catch {
      status.textContent = "Could not save the transcript. Try copying it.";
    }
  });
  groupNodes(`${prefix}copy`).addEventListener("click", async () => {
    const view = groupView;
    if (!view) return;
    const copied = await copyText(format(view));
    if (groupView === view) status.textContent = copied ? "Transcript copied." : "Could not copy the transcript. Try saving it.";
  });
}

groupInviteButton.addEventListener("click", async () => {
  const controller = attempt?.group;
  if (!controller?.available || groupView || connectionState !== "connected") return;
  const view = makeGroupView(controller);
  showGroupStatus(view, "inviting", "Creating a group invitation…");
  try {
    await controller.invite();
  } catch (error) {
    if (groupView === view && view.state === "inviting") {
      showGroupStatus(view, "pair", error instanceof Error ? error.message : "Could not create a group invitation.");
    }
  }
});
groupJoinButton.addEventListener("click", () => void joinGroup());
for (const id of ["approve", "decline", "cancel", "extend"]) {
  const button = groupNodes(id);
  const method = { approve: "approve", decline: "decline", cancel: "decline", extend: "extendRoom" }[id];
  button.addEventListener("click", async () => {
    const view = groupView;
    if (!view || button.hidden || button.disabled) return;
    button.disabled = true;
    try {
      await view.controller[method]();
    } catch (error) {
      if (groupView !== view) return;
      announce(error instanceof Error ? error.message : "The group action failed. Try again.");
      button.disabled = false;
      return;
    }
    if (groupView !== view) return;
    if (id !== "approve") button.disabled = false;
    else if (!groupNodes("approval").hidden) {
      groupNodes("approval-heading").focus();
      announce("Your approval was recorded. Waiting for all three participants.");
    }
  });
}
async function requestPairReturn() {
  const view = groupView;
  if (!view || view.returnRequested || groupNodes("return").hidden) return;
  view.returnRequested = true;
  updateGroupReturn(view);
  try {
    await view.controller.returnToPair();
  } catch (error) {
    if (groupView !== view) return;
    view.returnRequested = false;
    updateGroupReturn(view);
    announce(error instanceof Error ? error.message : "Could not return to the private conversation.");
  }
}
groupNodes("return").addEventListener("click", () => {
  const view = groupView;
  if (!view || view.returnRequested || groupNodes("return").hidden) return;
  if (view.opened) groupNodes("return-dialog").showModal();
  else void requestPairReturn();
});
groupNodes("stay").addEventListener("click", () => groupNodes("return-dialog").close());
groupNodes("confirm-return").addEventListener("click", () => {
  groupNodes("return-dialog").close();
  void requestPairReturn();
});
groupNodes("leave").addEventListener("click", () => {
  groupExitDialog.showModal();
});
groupNodes("keep").addEventListener("click", () => groupExitDialog.close());
groupNodes("confirm-exit").addEventListener("click", () => {
  groupExitDialog.close();
  const view = groupView;
  if (view) void groupAction(view, () => view.controller.close());
});
groupNodes("clear").addEventListener("click", () => {
  const view = groupView;
  if (!view || groupNodes("clear").hidden || groupClearDialog.open) return;
  const description = groupNodes("clear-description");
  const exportHelp = groupNodes("clear-export-help");
  if (view.candidate) {
    description.textContent = view.opened
      ? "This clears the group transcript and unfinished drafts on this device."
      : "This clears the group invitation on this device.";
    exportHelp.textContent = view.opened ? "Choose Cancel to save or copy the group transcript first." : "";
  } else {
    description.textContent = view.opened
      ? "This clears both the group and the private two-person transcripts and unfinished drafts on this device. It also ends any remaining two-person connection."
      : "This clears the group invitation and the private two-person transcript and unfinished drafts on this device. It also ends any remaining two-person connection.";
    exportHelp.textContent = view.opened
      ? "Choose Cancel to save or copy either transcript first."
      : "Choose Cancel to save or copy the two-person transcript first.";
  }
  groupClearDialog.showModal();
});
groupNodes("keep-transcripts").addEventListener("click", () => groupClearDialog.close());
groupNodes("confirm-clear").addEventListener("click", () => {
  if (groupClearDialog.open) endSession("Conversation cleared on this device.");
});
groupNodes("compose-form").addEventListener("submit", event => {
  event.preventDefault();
  void submitGroupMessage();
});
groupComposer.addEventListener("compositionstart", () => {
  if (groupView) {
    groupView.composing = true;
    groupView.controller.setDraftBlocked(true);
  }
});
groupComposer.addEventListener("compositionend", () => {
  if (groupView) groupView.composing = false;
  publishGroupDraft();
});
groupComposer.addEventListener("input", event => {
  if (!event.isComposing) publishGroupDraft();
  else if (groupView && !groupView.composing) {
    groupView.composing = true;
    groupView.controller.setDraftBlocked(true);
  }
});
groupComposer.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing || groupView?.composing || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) void submitGroupMessage();
});
groupNodes("smaller").addEventListener("click", () => changeTextSize(-4));
groupNodes("larger").addEventListener("click", () => changeTextSize(4));
bindGroupExport("", formatGroupTranscript);
bindGroupExport("pair-", () => `Private two-person conversation\n${formatTranscript()}`);

if (location.hash.startsWith("#group=") || location.hash.startsWith("#invite=")) {
  pendingInvitation = location.hash;
  const page = new URL(location.href);
  page.hash = "";
  history.replaceState(null, "", page.href);
}
if (pairingAvailable) {
  void initializePairing();
} else {
  pendingInvitation = undefined;
  announce("Open the hosted Face-to-Face Text app over HTTPS to pair two devices.");
}
