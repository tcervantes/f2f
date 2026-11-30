const storageKey = "face-to-face-text.display.v1";
export const defaultDisplay = Object.freeze({ textSize: 26, layout: "combined" });
export const minTextSize = 16;
export const maxTextSize = 72;

function displayValues(value) {
  const { textSize, layout } = value ?? {};
  return {
    textSize: Number.isInteger(textSize) && textSize >= minTextSize && textSize <= maxTextSize
      ? textSize
      : defaultDisplay.textSize,
    layout: layout === "two-panes" ? layout : defaultDisplay.layout,
  };
}

export function readDisplayPreferences(browser) {
  try {
    const stored = browser.localStorage.getItem(storageKey);
    return stored?.length <= 128 ? displayValues(JSON.parse(stored)) : { ...defaultDisplay };
  } catch {
    return { ...defaultDisplay };
  }
}

export function writeDisplayPreferences(browser, display) {
  try {
    browser.localStorage.setItem(storageKey, JSON.stringify(displayValues(display)));
  } catch {
    // Display settings still apply for this page when local storage is unavailable.
  }
}
