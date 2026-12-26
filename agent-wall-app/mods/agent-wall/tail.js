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

const BOXES = { "claude-code": claudeBox, codex: codexBox };

/**
 * The last `count` lines of `screen`. `app`: what the agent reports as its name. `status`: a blocked agent shows
 * its menu in place of the input box, so nothing is cut. 2 or more empty lines in a row become 1, a long rule
 * becomes a short one, and the indent that all lines share goes away.
 */
export function tailOf(screen, { app = null, status = null, count = 12 } = {}) {
  let lines = String(screen ?? "").replace(/\r/g, "").split("\n").map((l) => l.trimEnd());
  lines = withoutImages(lines);
  const drop = () => { while (lines.length && !lines[lines.length - 1]) lines.pop(); };
  drop();
  const find = status === "blocked" ? null : BOXES[app];
  const at = find ? find(lines) : -1;
  if (at >= 0) { lines = lines.slice(0, at); drop(); }
  lines = lines.filter((l, i) => l || (i > 0 && lines[i - 1])).slice(-count);
  while (lines.length && !lines[0]) lines.shift();
  lines = lines.map((l) => l.replace(/([─━╌┄═])\1{23,}/g, (m) => m.slice(0, 24)));
  const indent = Math.min(...lines.filter(Boolean).map((l) => l.length - l.trimStart().length));
  return Number.isFinite(indent) && indent > 0 ? lines.map((l) => l.slice(indent)) : lines;
}
