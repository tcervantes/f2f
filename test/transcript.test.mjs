import assert from "node:assert/strict";
import test from "node:test";
import { copyText, createTranscript, downloadTranscript } from "../src/transcript.js";

const earlier = new Date("2026-11-27T08:31:00Z");
const later = new Date("2026-11-27T09:42:00Z");
const names = { selfName: "Patient", peerName: "Clinician" };
const time = (date) => date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

test("transcript uses the current names, local times, and display order", () => {
  const transcript = createTranscript();
  transcript.add("peer", "First line\nSecond line", later);
  transcript.add("self", "Reply", earlier);

  const output = transcript.format({
    ...names,
    savedAt: later,
    peerDraft: "  Peer draft  ",
    selfDraft: "\n Self draft \n",
  });

  assert.equal(output, [
    "Conversation: Patient and Clinician",
    `Saved ${later.toLocaleString()}`,
    "",
    `[${time(later)}] Clinician: First line`,
    "Second line",
    `[${time(earlier)}] Patient: Reply`,
    "[unfinished] Clinician: Peer draft",
    "[unfinished] Patient: Self draft",
    "",
  ].join("\n"));
});

test("transcript includes messages beyond the displayed history limit until cleared", () => {
  const transcript = createTranscript();
  for (let index = 0; index < 150; index++) {
    transcript.add("self", `Message ${index}`, earlier);
  }
  const output = transcript.format({ ...names, savedAt: later, selfDraft: "  " });
  assert.equal(output.match(/Patient: Message /g).length, 150);
  assert.ok(output.includes("Patient: Message 0\n"));
  assert.ok(output.endsWith("Patient: Message 149\n"));

  transcript.clear();
  assert.equal(
    transcript.format({ ...names, savedAt: later }),
    `Conversation: Patient and Clinician\nSaved ${later.toLocaleString()}\n\n\n`,
  );
});

function mockGlobal(t, name, value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  });
}

for (const clickFails of [false, true]) {
  test(`download cleans up when the link click ${clickFails ? "throws" : "succeeds"}`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const createUrl = t.mock.method(URL, "createObjectURL", () => "blob:transcript");
    const revokeUrl = t.mock.method(URL, "revokeObjectURL", () => {});
    const failure = new Error("Click failed");
    let attached = false;
    const link = {
      click() {
        assert.ok(attached);
        assert.equal(this.href, "blob:transcript");
        assert.equal(this.download, "conversation-2026-11-27-09-42.txt");
        if (clickFails) throw failure;
      },
      remove() { attached = false; },
    };
    mockGlobal(t, "document", {
      createElement(tag) {
        assert.equal(tag, "a");
        return link;
      },
      body: {
        appendChild(element) {
          assert.equal(element, link);
          attached = true;
        },
      },
    });

    const text = "Patient: Héllo\n";
    if (clickFails) assert.throws(() => downloadTranscript(text, later), failure);
    else downloadTranscript(text, later);
    assert.equal(attached, false);
    assert.equal(createUrl.mock.callCount(), 1);
    const [blob] = createUrl.mock.calls[0].arguments;
    assert.ok(blob instanceof Blob);
    assert.equal(blob.type, "text/plain");
    assert.equal(await blob.text(), text);
    assert.equal(revokeUrl.mock.callCount(), 0);
    t.mock.timers.tick(1_000);
    assert.deepEqual(revokeUrl.mock.calls.map(({ arguments: args }) => args), [["blob:transcript"]]);
  });
}

test("copy writes plain text to the clipboard when it is available", async (t) => {
  const writeText = t.mock.fn(async () => {});
  const createElement = t.mock.fn();
  mockGlobal(t, "navigator", { clipboard: { writeText } });
  mockGlobal(t, "document", { createElement });

  assert.equal(await copyText("One\nTwo"), true);
  assert.deepEqual(writeText.mock.calls[0].arguments, ["One\nTwo"]);
  assert.equal(createElement.mock.callCount(), 0);
});

for (const outcome of ["success", "declined", "unavailable"]) {
  test(`copy fallback removes its selection field and restores focus on ${outcome}`, async (t) => {
    const text = "One\nTwo";
    const focus = t.mock.fn();
    const select = t.mock.fn();
    const setSelectionRange = t.mock.fn();
    const remove = t.mock.fn();
    const field = { style: {}, select, setSelectionRange, remove };
    const appendChild = t.mock.fn();
    const execCommand = t.mock.fn((command) => {
      assert.equal(command, "copy");
      assert.equal(field.value, text);
      assert.equal(select.mock.callCount(), 1);
      assert.deepEqual(setSelectionRange.mock.calls[0].arguments, [0, text.length]);
      if (outcome === "unavailable") throw new Error("Copy unavailable");
      return outcome === "success";
    });
    mockGlobal(t, "navigator", { clipboard: { async writeText() { throw new Error("Copy blocked"); } } });
    mockGlobal(t, "document", {
      activeElement: { focus },
      createElement(tag) {
        assert.equal(tag, "textarea");
        return field;
      },
      body: { appendChild },
      execCommand,
    });

    assert.equal(await copyText(text), outcome === "success");
    assert.deepEqual(appendChild.mock.calls[0].arguments, [field]);
    assert.equal(execCommand.mock.callCount(), 1);
    assert.equal(remove.mock.callCount(), 1);
    assert.deepEqual(focus.mock.calls[0].arguments, [{ preventScroll: true }]);
  });
}
