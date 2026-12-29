// Foreground colors from the initial redraw of hc attach --observe. Keep palette
// indices until render so changing the Herdr theme also changes the card.
function rgb(values) {
  if (values.length !== 3 || values.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) return null;
  return "#" + values.map((v) => v.toString(16).padStart(2, "0")).join("");
}

function palette(n) {
  if (!Number.isInteger(n) || n < 0 || n > 255) return null;
  if (n < 16) return n;
  if (n >= 232) return rgb(Array(3).fill(8 + 10 * (n - 232)));
  return rgb([36, 6, 1].map((step) => {
    const v = Math.floor((n - 16) / step) % 6;
    return v ? 55 + 40 * v : 0;
  }));
}

function foreground(color, codes) {
  for (let i = 0; i < codes.length; i++) {
    const n = codes[i];
    if (n === 0 || n === 39) color = null;
    else if (n >= 30 && n <= 37) color = n - 30;
    else if (n >= 90 && n <= 97) color = n - 82;
    else if (n === 38 || n === 48 || n === 58) {
      const mode = codes[++i], size = mode === 2 ? 3 : mode === 5 ? 1 : 0;
      if (n === 38) color = size === 3 ? rgb(codes.slice(i + 1, i + 4)) : palette(codes[i + 1]);
      i += size;
    }
  }
  return color;
}

export function coloredRows(frame) {
  let color = null;
  const rows = [];
  for (const line of frame.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").split(/\r?\n/)) {
    const runs = [];
    for (const m of line.matchAll(/\x1b\[([0-9;]*)m|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[()][A-Z0-9]|\x1b.|[^\x00-\x1f]+/g)) {
      if (m[1] !== undefined) color = foreground(color, m[1].split(";").map(Number));
      else if (!m[0].startsWith("\x1b")) {
        const last = runs.at(-1);
        if (last && last[1] === color) last[0] += m[0];
        else runs.push([m[0], color]);
      }
    }
    while (runs.length && !runs.at(-1)[0].trim()) runs.pop();
    if (runs.length) runs.at(-1)[0] = runs.at(-1)[0].trimEnd();
    if (runs.length && runs.length <= 128 && runs.some(([, c]) => c != null)) rows.push(runs);
  }
  return rows;
}

// The line is the text of the row, or that text without the side pane at its right.
function sameText(text, line) {
  return text.startsWith(line) && /^(\s*$|\s*│)/.test(text.slice(line.length));
}

// Only reuse colors when the actual text agrees, allowing for tailOf's dedent.
export function lineColors(lines, rows) {
  const result = [];
  const texts = rows?.map((row) => row.map(([part]) => part).join("")) ?? [];
  let end = texts.length;
  for (let i = lines.length - 1; i >= 0 && end; i--) {
    if (!lines[i]) continue;
    for (let j = end - 1; j >= 0; j--) {
      const text = texts[j];
      const line = lines[i].trimStart();
      let skip = text.length - text.trimStart().length - (lines[i].length - line.length);
      if (skip < 0 || !sameText(text.trimStart(), line)) continue;
      let left = lines[i].length;
      result[i] = rows[j].map(([part, c]) => {
        const visible = part.slice(skip, skip + left);
        skip = Math.max(0, skip - part.length);
        left -= visible.length;
        return [visible, c];
      }).filter(([part]) => part);
      end = j;
      break;
    }
  }
  return result;
}

// A row is a flex row of colored blocks. A block for each word wraps like plain text; a block for each color does not.
export const wordsOf = (runs) => runs.flatMap(([part, c]) => (part.match(/\s+|\S+\s*/g) ?? []).map((word) => [word, c]));

// Keep the screen used for prompts live. Only the card preview waits for color.
export function requestColors(entry) {
  if (!entry?.text || entry.failed || entry.busy || entry.requested === entry.revision) return null;
  entry.requested = entry.revision;
  return { entry, text: entry.text, sig: entry.sig, revision: entry.revision };
}

export function finishColors({ entry, text, sig, revision }, rows) {
  if (entry.revision !== revision) return;
  // The observer can be ahead of hc read. Fill gaps only from identical lines.
  const lines = text.trimEnd().split("\n").slice(-80).map((s) => s.trimEnd());
  const fresh = lineColors(lines, rows);
  const previous = lineColors(lines, entry.preview?.colors);
  const colors = lines.map((_, i) => fresh[i] ?? previous[i]).filter(Boolean);
  entry.preview = { text, sig, revision, colors };
}

/** Keeps the last result of `make(...args)` on `owner[slot]`, until one of `args` changes. Herdr stops a render after about
 *  50 ms, and the wall renders again for each change of one card, so a card must not read its whole screen each time. */
export function remember(owner, args, make, slot = "shown") {
  const last = owner?.[slot];
  if (last && last.args.length === args.length && args.every((x, i) => x === last.args[i])) return last.value;
  const value = make(...args);
  if (owner) owner[slot] = { args, value };
  return value;
}

export function previewOf(entry, status) {
  const last = entry?.preview;
  if (!last) return entry;
  // Never hold back a prompt, a new turn or a stream that outruns the observer.
  if (status === "working" && last.sig === entry.sig && last.colors.length &&
      entry.revision === last.revision + 1 && entry.text && !entry.failed) return last;
  return { text: entry.text, colors: last.colors };
}
