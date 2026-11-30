export function createTranscript() {
  const messages = [];

  return {
    add(speaker, text, at = new Date(), delivery = "delivered") {
      const message = { speaker, text, at, delivery };
      messages.push(message);
      return message;
    },

    clear() {
      messages.length = 0;
    },

    format({ selfName, peerName, selfDraft = "", peerDraft = "", savedAt = new Date() }) {
      const heading = `Conversation: ${selfName} and ${peerName}\nSaved ${savedAt.toLocaleString()}\n\n`;
      const lines = messages.map(({ speaker, text, at, delivery }) => {
        const time = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
        const name = speaker === "self" ? selfName : peerName;
        const status = delivery === "delivered" ? "" : " [delivery unconfirmed]";
        return `[${time}]${status} ${name}: ${text}`;
      });
      let text = heading + lines.join("\n");
      const unfinishedPeer = peerDraft.trim();
      const unfinishedSelf = selfDraft.trim();
      if (unfinishedPeer) text += `\n[unfinished] ${peerName}: ${unfinishedPeer}`;
      if (unfinishedSelf) text += `\n[unfinished] ${selfName}: ${unfinishedSelf}`;
      return text + "\n";
    },
  };
}

export function downloadTranscript(text, savedAt = new Date(), filenamePrefix = "conversation") {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${filenamePrefix}-${savedAt.toISOString().slice(0, 16).replace(/[:T]/g, "-")}.txt`;
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const previousFocus = document.activeElement;
    const field = document.createElement("textarea");
    field.value = text;
    field.readOnly = true;
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    try {
      field.select();
      field.setSelectionRange(0, text.length);
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      field.remove();
      previousFocus?.focus({ preventScroll: true });
    }
  }
}
