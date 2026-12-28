// Reads the Prompt (a menu) that a blocked agent shows, from the text of its screen. See docs/adr/0008.
// Rule of this file: when anything is not exactly as expected, return null. The card then only offers
// "Open terminal". A wrong button is worse than no button. No Herdr imports, so a plain Node script can test it.
import { withoutSidePane } from "./tail.js";

/** The longest body (a command or a change) that a card shows whole. */
export const MAX_BODY_LINES = 16;
export const MAX_BODY_CHARS = 900;

const FREE_TEXT = /^Type something else\b/i;
/** Options that change what the agent may do later, not only now. */
const LASTING = /\b(always|don['’]t ask again|auto mode|accept edits|for this session|for these files)\b/i;
/** Signs that a part of the menu is not on the screen. */
const CUT = /^\s*[…↑↓]?\s*\+?\d+ (more )?lines?\b|…\s*$|\bctrl\+\w to (expand|show)/i;
/** Characters that can make a text look different from what it is: direction marks, zero width, control. */
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;
const BOX = /[│┌┐└┘├┤║╔╗╚╝]/;

const trimBlank = (lines) => {
  let a = 0, b = lines.length;
  while (a < b && !lines[a].trim()) a++;
  while (b > a && !lines[b - 1].trim()) b--;
  return lines.slice(a, b);
};

/** Takes away the indent that all lines share. */
function dedent(lines) {
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return Number.isFinite(indent) ? lines.map((l) => l.slice(indent)) : lines;
}

/**
 * The options at the end of `lines`: "❯ 1. Label" with more text on the lines below. Returns { at, options }, or null when
 * the numbers are not 1, 2, 3… or not exactly 1 option has the cursor.
 */
function readOptions(lines, cursor) {
  const start = new RegExp(`^(\\s*)(${cursor}\\s+)?(\\d)\\. (\\S.*)$`);
  const found = [];
  let next = null;
  // From the end: the last option gives the highest number, and each one above must have 1 less.
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = start.exec(lines[i]);
    if (!m) continue;
    const n = Number(m[3]);
    if (next !== null && n !== next) return null;
    found.unshift({ at: i, key: m[3], label: m[4].trim(), here: Boolean(m[2]) });
    next = n - 1;
    if (n === 1) break;
  }
  if (found.length < 2 || found[0].key !== "1" || found.filter((o) => o.here).length !== 1) return null;
  const options = found.map((o, i) => {
    const more = lines.slice(o.at + 1, found[i + 1]?.at ?? lines.length).map((l) => l.trim()).filter(Boolean).join(" ");
    return { key: o.key, label: o.label, more };
  });
  return { at: found[0].at, options, cursor: found.find((o) => o.here).key };
}

function finish({ kind, title, text, body, options }) {
  const all = [title, text, body, ...options.flatMap((o) => [o.label, o.more])].join("\n");
  if (!text || HIDDEN.test(all.replace(/\n/g, ""))) return null;
  if (options.some((o) => BOX.test(o.label + o.more) || /^\[.?\]/.test(o.label))) return null;
  const lines = body ? body.split("\n") : [];
  if (lines.some((l) => CUT.test(l)) || options.some((o) => CUT.test(o.label) || CUT.test(o.more))) return null;
  const shown = options.filter((o) => !FREE_TEXT.test(o.label));
  if (!shown.length) return null;
  return {
    kind, title, text, body, long: lines.length > MAX_BODY_LINES || body.length > MAX_BODY_CHARS,
    // In a permission menu, the text below a label is the rest of the label. In a question, it describes the option.
    options: shown.map((o) => ({
      key: o.key, label: kind === "permission" && o.more ? `${o.label} ${o.more}` : o.label, about: kind === "permission" ? "" : o.more,
      lasting: kind === "permission" && LASTING.test(`${o.label} ${o.more}`),
    })),
    sig: JSON.stringify([kind, title, text, body, options.map((o) => [o.key, o.label, o.more])]),
  };
}

/** Claude Code draws a rule from the first column, then the menu. All text of the menu has an indent. */
function claude(lines) {
  // Claude Code can draw 1 more rule below the footer, with the name of the session: "──── name ─".
  if (/^─{20,}(?: .* ─+)?$/.test(lines.at(-1)) && /\besc to cancel$/.test(lines.at(-2) ?? "")) lines = lines.slice(0, -1);
  if (!/\besc to cancel$/.test(lines[lines.length - 1])) return null;
  let top = -1;
  for (let i = lines.length - 1; i >= 0 && top < 0; i--) {
    if (/^▔/.test(lines[i])) return null; // the approval of a plan
    if (/^─{20,}$/.test(lines[i])) top = i;
  }
  if (top < 0) return null; // the menu is taller than the screen
  const menu = lines.slice(top + 1, -1);
  if (menu.some((l) => /^\s*[↑↓] \d+ more/.test(l))) return null;
  const frames = menu.flatMap((l, i) => (/^╌{20,}$/.test(l) ? [i] : []));

  if (/^\s+Ask\b/.test(menu[0] ?? "")) {
    if (frames.length || !/enter to select/.test(lines[lines.length - 1])) return null;
    const found = readOptions(menu, "❯");
    if (!found) return null;
    const head = trimBlank(menu.slice(1, found.at)).map((l) => l.trim());
    // A question of more than 1 line has a bar at the left of each line.
    const text = head.every((l) => l.startsWith("│")) ? head.map((l) => l.slice(1).trim()).join(" ") : head.join("\n");
    return finish({ kind: "question", title: "Question", text, body: "", options: found.options });
  }

  // A permission: title, then the command or the change between 2 dashed lines, then the question.
  if (frames.length !== 2 || frames[1] - frames[0] < 2) return null;
  const head = trimBlank(menu.slice(0, frames[0])).map((l) => l.trim()).filter(Boolean);
  let inner = trimBlank(menu.slice(frames[0] + 1, frames[1]));
  if (inner.every((l) => /^ │/.test(l))) inner = inner.map((l) => l.replace(/^ │ ?/, ""));
  const tail = menu.slice(frames[1] + 1), found = readOptions(tail, "❯");
  if (!found || !head.length || !inner.length) return null;
  const text = trimBlank(tail.slice(0, found.at)).map((l) => l.trim()).join(" ");
  if (!/^Do you want to .*\?$/.test(text)) return null;
  return finish({ kind: "permission", title: head.join(" · "), text, body: dedent(inner).join("\n"), options: found.options });
}

/** A single-choice picker has a question above the numbered rows and its own footer. */
function codexPicker(menu) {
  const found = readOptions(menu, "›");
  if (!found) return null;
  const head = trimBlank(menu.slice(0, found.at));
  let start = head.length - 1;
  while (start >= 0 && head[start].trim()) start--;
  const question = head.slice(start + 1);
  if (!question.length || !question.every((l) => /^  \S/.test(l) && !CUT.test(l)) || !question.at(-1).endsWith("?")) return null;
  const rows = menu.slice(found.at);
  if (rows.filter((l) => /^(?:› |  )\d\. /.test(l)).length !== found.options.length) return null;
  if (rows.some((l) => l && !/^(?:› |  )\d\. \S|^ {6,}\S/.test(l))) return null;
  for (const o of found.options) {
    const split = /^(.*?) {2,}(\S.*)$/.exec(o.label);
    if (split) {
      o.label = split[1];
      o.more = [split[2], o.more].filter(Boolean).join(" ");
    }
  }
  return finish({ kind: "question", title: "Question", text: question.map((l) => l.trim()).join(" "), body: "", options: found.options });
}

/** Codex has no frame around the menu. Only its command menu shows all that the person approves. */
function codex(lines) {
  if (/^  enter select\s+·\s+esc back$/i.test(lines.at(-1))) return codexPicker(lines.slice(0, -1));
  if (lines[lines.length - 1] !== "  Press enter to confirm or esc to cancel") return null;
  const TITLE = "  Would you like to run the following command?";
  const tops = lines.flatMap((l, i) => (l === TITLE ? [i] : []));
  if (tops.length !== 1) return null; // 2 of them: a command that holds the same words
  const menu = lines.slice(tops[0] + 1, -1), found = readOptions(menu, "›");
  if (!found) return null;
  const inner = trimBlank(menu.slice(0, found.at));
  if (inner.filter((l) => /^ {2}\$ \S/.test(l)).length < 1) return null;
  return finish({ kind: "permission", title: "Command", text: TITLE.trim(), body: dedent(inner).join("\n"), options: found.options });
}

/** Antigravity prints a summary in the transcript and a separate live question at the bottom. */
function antigravity(lines) {
  const end = /^\s*esc to cancel(?:\s+.*)?$/i.test(lines.at(-1)) ? -2 : -1;
  const footer = /^\s*↑\/↓ Navigate(?:\s+·\s+← (?:Back|Prev(?:ious)?))?(?:\s+·\s+→ Next)?\s+·\s+enter (Select|Submit All)\s+·\s+esc Skip$/i.exec(lines.at(end));
  if (!footer) return null;
  const top = lines.lastIndexOf("Question");
  if (top < 0 || !/^─{10,}$/.test(lines[top + 1])) return null;
  const menu = trimBlank(lines.slice(top + 2, end));
  const found = readOptions(menu, ">");
  if (!found || !found.at || menu[found.at - 1] !== "" || menu.some((l) => CUT.test(l))) return null;
  const head = trimBlank(menu.slice(0, found.at));
  if (head.some((l) => !l || /^(?:> |  )\d+\. /.test(l))) return null;
  const rows = menu.slice(found.at);
  const numbered = rows.filter((l) => /^\s*>?\s*\d+\./.test(l));
  if (rows.includes("") || numbered.length !== found.options.length ||
      numbered.some((l) => !/^(?:> |  )\d\. \S/.test(l))) return null;
  let text = head.map((l) => l.trim()).join(" "), title = "Question";
  const step = /^Question (\d+)\/(\d+):\s*/.exec(text);
  if (step) {
    if (+step[1] < 1 || +step[1] > +step[2]) return null;
    title += " " + step[1] + "/" + step[2];
    text = text.slice(step[0].length);
  }
  if (footer[1].toLowerCase() === "submit all") {
    if (step && step[1] !== step[2]) return null;
    title += " · Choosing an option submits all answers";
  }
  // Wrapped rows continue at column zero. Write-in opens an editor and needs the terminal.
  const options = found.options;
  if (/^Write-in\.{3}$/i.test(options.at(-1).label) && !options.at(-1).more) options.pop();
  for (const o of options) {
    if (o.more) o.label += " " + o.more;
    o.more = "";
    if (/^Write-in\b/i.test(o.label)) return null;
  }
  const prompt = finish({ kind: "question", title, text, body: "", options });
  return prompt && { ...prompt, cursor: found.cursor };
}

// Codex can open a picker between turns without changing its reported status.
export const betweenTurns = (app, state) => app === "codex" && (state === "idle" || state === "done");

const READERS = { "claude-code": claude, codex, antigravity, agy: antigravity };

/**
 * The Prompt on `screen` of the agent `app`, or null when the card must not offer buttons:
 * { kind: "question" | "permission", title, text, body, long, options: [{ key, label, about, lasting }], sig }.
 * `long`: the body does not fit on a card. `sig`: equal for the same Prompt only.
 */
export function readPrompt(app, screen) {
  const read = READERS[app];
  if (!read) return null;
  let lines = String(screen ?? "").replace(/\r/g, "").split("\n").map((l) => l.trimEnd());
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  if (app === "claude-code") lines = withoutSidePane(lines, true);
  return lines.length ? read(lines) : null;
}
