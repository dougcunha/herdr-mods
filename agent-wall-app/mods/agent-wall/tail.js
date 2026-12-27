// The Tail of an agent: the last lines of its screen as plain text, without the empty lines at the end and
// without the input box of the agent. No imports, so a plain Node script can test it.

/** A line that is only a horizontal rule (it can hold a short title: "──── name ──"). */
const RULE = /^\s*[─━╌┄═]{10}/;
/** The input box and the footer under it are never taller than this. A box that looks taller is not a box. */
const MAX_BOX = 24;

/** 1 cell of an image (the Kitty graphics protocol): a placeholder and the marks that give its row and column. */
const IMAGE = "\u{10EEEE}";
const IMAGE_RUN = /(?:\u{10EEEE}\p{M}*)+/gu;
const FRAME = /^[\s╭╮╰╯┌┐└┘─━│]*[─━][\s╭╮╰╯┌┐└┘─━│]*$/;

/** Puts 1 short line in place of each block of image cells and its frame: as text, the cells are only odd characters. */
export function withoutImages(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes(IMAGE)) { out.push(lines[i]); continue; }
    let count = 0;
    const indent = /^\s*/.exec(lines[i])[0];
    for (; i < lines.length && lines[i].includes(IMAGE); i++) count = Math.max(count, lines[i].match(IMAGE_RUN)?.length ?? 1);
    if (out.length && FRAME.test(out[out.length - 1])) out.pop();
    if (!FRAME.test(lines[i] ?? "")) i--; // else the loop skips the lower edge of the frame
    out.push(`${indent}▣ ${count > 1 ? `${count} images` : "Image"}`);
  }
  return out;
}

/** The index where the input box of Claude Code starts: 2 rules with a "❯" line right under the first. */
function claudeBox(lines) {
  let bottom = -1;
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - MAX_BOX); i--) {
    if (!RULE.test(lines[i])) continue;
    if (bottom < 0) { bottom = i; continue; }
    return /^\s*[❯>](\s|$)/.test(lines[i + 1] ?? "") ? i : -1;
  }
  return -1;
}

/** The index where the input line of Codex starts: the last "›" line, with only its draft and the footer below. */
function codexBox(lines) {
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - MAX_BOX); i--) {
    if (!/^\s*›(\s|$)/.test(lines[i])) continue;
    // Below a message that was sent there is a reply ("•") or a step ("▸", "■"): then this is not the input line.
    return lines.slice(i + 1).some((l) => /^\s*[•▸■✔✗]/.test(l)) ? -1 : i;
  }
  return -1;
}

/** A side pane is at least this many rows tall, and never this near to the left edge. */
const MIN_PANE_ROWS = 8, MIN_PANE_COL = 20;
const WIDE = /\p{Emoji_Presentation}|[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u;
const NO_WIDTH = /[\p{M}\u200d]/u;

/** The columns of 1 character. The regular expressions are slow in Herdr, so the common characters do not use them. */
function widthOf(ch) {
  const code = ch.codePointAt(0);
  if (code < 0x300 || (code >= 0x2500 && code < 0x25a0)) return 1; // Latin text, lines and blocks
  return NO_WIDTH.test(ch) ? 0 : WIDE.test(ch) ? 2 : 1;
}

/** The "│" characters of a line: the index in the text and the column on the screen. */
function barsOf(line) {
  const bars = [];
  if (!line.includes("│")) return bars;
  let at = 0, col = 0;
  for (const ch of line) {
    if (ch === "│" && col >= MIN_PANE_COL) bars.push({ at, col });
    at += ch.length;
    col += widthOf(ch);
  }
  return bars;
}

/** The bar at column `col`. Terminals do not agree on the width of some emoji, so 2 columns to a side also count. */
const barAt = (bars, col, exact) => bars.find((b) => b.col === col) ?? (exact ? undefined : bars.find((b) => Math.abs(b.col - col) <= 2));

/**
 * Cuts the side pane of Claude Code. Its left edge is a "│" in the same column of each row, down to the input box,
 * or down to the last row of a menu. `lines` end there. A table does not match: its last row is an edge without "│".
 * `exact`: cuts a row only at exactly that column, so no text of a menu can go away with the pane.
 */
export function withoutSidePane(lines, exact = false) {
  if (!barsOf(lines.at(-1) ?? "").length) return lines;
  const bars = lines.map(barsOf);
  let col = -1, best = MIN_PANE_ROWS - 1;
  for (const b of bars.at(-1) ?? []) {
    let rows = 0;
    while (rows < bars.length && barAt(bars[bars.length - 1 - rows], b.col, exact)) rows++;
    if (rows > best) { best = rows; col = b.col; }
  }
  if (col < 0) return lines;
  return lines.map((l, i) => { const b = barAt(bars[i], col, exact); return b ? l.slice(0, b.at).trimEnd() : l; });
}

const BOXES = { "claude-code": claudeBox, codex: codexBox };

/**
 * The last `count` lines of `screen`. `app`: what the agent reports as its name. `status`: a blocked agent shows
 * its menu in place of the input box, so nothing is cut. 2 or more empty lines in a row become 1, a long rule
 * becomes a short one, and the indent that all lines share goes away.
 */
export function tailOf(screen, { app = null, status = null, count = 12 } = {}) {
  let lines = String(screen ?? "").replace(/\r/g, "").split("\n").map((l) => l.trimEnd());
  const drop = () => { while (lines.length && !lines[lines.length - 1]) lines.pop(); };
  drop();
  const find = status === "blocked" ? null : BOXES[app];
  const at = find ? find(lines) : -1;
  if (at >= 0) { lines = lines.slice(0, at); drop(); }
  if (app === "claude-code") lines = withoutSidePane(lines);
  lines = withoutImages(lines);
  drop();
  lines = lines.filter((l, i) => l || (i > 0 && lines[i - 1])).slice(-count);
  while (lines.length && !lines[0]) lines.shift();
  lines = lines.map((l) => l.replace(/([─━╌┄═])\1{23,}/g, (m) => m.slice(0, 24)));
  const indent = Math.min(...lines.filter(Boolean).map((l) => l.length - l.trimStart().length));
  return Number.isFinite(indent) && indent > 0 ? lines.map((l) => l.slice(indent)) : lines;
}
