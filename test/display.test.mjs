import assert from "node:assert/strict";
import test from "node:test";
import { defaultDisplay, readDisplayPreferences, writeDisplayPreferences } from "../src/display.js";

const storageKey = "face-to-face-text.display.v1";

test("display storage reads only the allowlisted fields and validates each field", () => {
  const read = value => readDisplayPreferences({ localStorage: {
    getItem(key) {
      assert.equal(key, storageKey);
      return value;
    },
  } });
  for (const malformed of [null, "null", "{", "[]", "false", "x".repeat(129)]) {
    assert.deepEqual(read(malformed), defaultDisplay);
  }
  assert.deepEqual(read('{"layout":"two-panes","textSize":73,"draft":"hello"}'),
    { layout: "two-panes", textSize: 26 });
  assert.deepEqual(read('{"layout":"split","textSize":16,"name":"Alice"}'),
    { layout: "combined", textSize: 16 });
  assert.deepEqual(read('{"layout":"combined","textSize":"42"}'), defaultDisplay);
});

test("display storage writes only the allowlisted fields and tolerates access and quota errors", () => {
  const browser = { localStorage: { setItem(key, value) {
    assert.equal(key, storageKey);
    assert.deepEqual(JSON.parse(value), { textSize: 72, layout: "two-panes" });
  } } };
  writeDisplayPreferences(browser, { textSize: 72, layout: "two-panes", draft: "Hello", name: "Alice" });

  const blocked = { get localStorage() { throw new Error("Blocked"); } };
  assert.deepEqual(readDisplayPreferences(blocked), defaultDisplay);
  assert.doesNotThrow(() => writeDisplayPreferences(blocked, defaultDisplay));
  const full = { localStorage: { setItem() { throw new Error("Quota exceeded"); } } };
  assert.doesNotThrow(() => writeDisplayPreferences(full, defaultDisplay));
});
