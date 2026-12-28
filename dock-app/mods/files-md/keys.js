// The keys of the Files panel, close to the yazi file manager. No imports: the tests load this file in Node.
//   ↑ ↓ or k j         move 1 row          Ctrl+u Ctrl+d, PageUp PageDown   move 10 rows
//   → or l or Enter    forward: enter      ← or h or Backspace              back: 1 folder up, also above the root
//   g g, Home          the first row       G, End                           the last row
//   K J                scroll the preview  / or f                           the filter
//   m                  the menu of the row q                                close the dialog

const FAR = 1e6;
const PLAIN = {
  down: ["step", 1], j: ["step", 1], up: ["step", -1], k: ["step", -1],
  pagedown: ["step", 10], pageup: ["step", -10], home: ["step", -FAR], end: ["step", FAR],
  right: ["enter"], l: ["enter"], enter: ["enter"], left: ["leave"], h: ["leave"], backspace: ["leave"],
  "/": ["filter"], f: ["filter"], m: ["menu"], q: ["close"],
};
const SHIFT = { g: ["step", FAR], j: ["scroll", 5], k: ["scroll", -5], down: ["scroll", 5], up: ["scroll", -5] };
const CONTROL = { d: ["step", 10], u: ["step", -10] };

// The action of a key event: [name, number], or null. `last`: { key, at } of the key before it, for "g g".
export function actionOf(e, last, now = Date.now()) {
  const m = e.modifiers ?? {}, key = e.key;
  // On some keyboards "/" needs Shift or AltGr (Ctrl + Alt): the typed character decides.
  if (e.key_char === "/") return PLAIN["/"];
  if (m.alt || m.platform) return null;
  if (m.control) return CONTROL[key] ?? null;
  if (m.shift) return SHIFT[key] ?? null;
  if (key === "g") return last?.key === "g" && now - last.at < 800 ? ["step", -FAR] : null;
  return PLAIN[key] ?? null;
}
