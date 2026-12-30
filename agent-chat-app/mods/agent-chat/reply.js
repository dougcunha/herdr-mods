// Sends a Reply: free text to an agent that is not blocked. `exec` comes from the caller, so a plain Node script can test it.

/** `hc send` waits up to 60 s while the terminal holds text that the person did not send yet. */
export const SEND_TIMEOUT_MS = 90000;

/** True for an agent that can get a Reply. A blocked agent shows a menu: text would answer it. */
export const canReply = (a) => ["done", "idle", "working", "waiting"].includes(a.status) && !a.offline && !a.sub;

/**
 * The text of the field without the new line that the Enter key wrote. A text area writes it before it reports the key.
 * `text` and `cursor`: the field now. `last` and `before`: the last 2 values that the field reported.
 */
export function withoutEnter(text, cursor, last, before) {
  if (text[cursor - 1] !== "\n") return text;
  const old = text.slice(0, cursor - 1) + text.slice(cursor);
  return old === (text === last ? before : last) ? old : text;
}

// Route plain Enter before Textarea inserts a line break. Shift+Enter keeps
// the native multiline action. Retain submit handling for native input events.
let bound = false;
export function bindComposer(cx) {
  if (!bound) {
    cx.bind_keys([
      { keystroke: "enter", action: "agent_chat_submit", context: "AgentChatComposer > Input" },
      { keystroke: "enter", action: "agent_chat_complete", context: "AgentChatAutocomplete > Input" },
      { keystroke: "tab", action: "agent_chat_complete", context: "AgentChatAutocomplete > Input" },
      { keystroke: "up", action: "agent_chat_complete_prev", context: "AgentChatAutocomplete > Input" },
      { keystroke: "down", action: "agent_chat_complete_next", context: "AgentChatAutocomplete > Input" },
      { keystroke: "escape", action: "agent_chat_complete_close", context: "AgentChatAutocomplete > Input" },
    ]);
    bound = true;
  }
}

export function composerKeys(element, submit, ac) {
  const ctx = ac?.open ? "AgentChatAutocomplete" : "AgentChatComposer";
  let el = element.key_context(ctx).on_action("agent_chat_submit", (_, cx) => {
    cx.stop_propagation();
    submit(cx);
  });
  if (ac) {
    el = el
      .on_action("agent_chat_complete", (_, cx) => { cx.stop_propagation(); ac.complete(cx); })
      .on_action("agent_chat_complete_prev", (_, cx) => { cx.stop_propagation(); ac.prev(cx); })
      .on_action("agent_chat_complete_next", (_, cx) => { cx.stop_propagation(); ac.next(cx); })
      .on_action("agent_chat_complete_close", (_, cx) => { cx.stop_propagation(); ac.close(cx); });
  }
  return el;
}

// Undo only the newline inserted by this Enter, including while a send is
// pending. Keep the original draft and cursor available on failure.
export function bindSubmit(input, submit, onChange) {
  let last = input.value(), before = "";
  input.on("change", (event, cx) => {
    before = last;
    last = input.value();
    onChange?.(event, cx);
  });
  input.on("submit", (event, cx) => {
    if (event.shift) return;
    const current = input.value(), cursor = input.selected_range().end;
    const text = withoutEnter(current, cursor, last, before);
    if (text !== current) {
      input.set_value(text);
      input.set_selected_range({ start: cursor - 1, end: cursor - 1 });
      last = text;
      cx.notify();
    }
    submit(cx, text);
  });
}

/** True when the screen of a Codex agent shows a picker. Codex can open one between turns and still report done or idle. */
export const pickerOpen = (screen) => /^\s*enter select\s+·\s+esc back$/i.test(String(screen ?? "").trimEnd().split(/\r?\n/).at(-1));

const uncertain = "Delivery unconfirmed. Check the terminal before sending again.";
const normalize = s => s.replace(/\r\n?/g, "\n").trim();
const resting = state => state === "idle" || state === "done";

// Only inspect the final Codex composer. A previous message in the scrollback,
// a picker or a collapsed paste is insufficient evidence for another Enter.
export function codexDraft(screen) {
  const lines = screen.trimEnd().split(/\r?\n/).slice(-60);
  let start = lines.length - 1;
  while (start >= 0 && !/^›(?: |$)/.test(lines[start])) start--;
  if (start < 0 || pickerOpen(screen)) return null;
  const rest = lines.slice(start + 1);
  if (rest.some(line => /^\s*[•▸■✔✗]/.test(line))) return null;
  const footer = rest.findIndex(line => /(?:\? for shortcuts|context (?:\d+% )?(?:left|remaining|used)|ctrl\+|gpt-\d|\btab to queue\b|for agents)/i.test(line) && /^  /.test(line));
  if (footer < 1 || rest[footer - 1].trim()) return null;
  const body = rest.slice(0, footer - 1);
  if (body.some(line => line.trim() && !line.startsWith("  "))) return null;
  return normalize([lines[start].slice(2), ...body.map(line => line.slice(2))].join("\n"));
}

export function sameDraft(draft, body) {
  if (draft === null) return false;
  if (draft === body) return true;
  const dLines = draft.split("\n"), bLines = body.split("\n");
  let i = 0;
  for (const b of bLines) {
    if (i >= dLines.length) return false;
    let cur = dLines[i++];
    while (cur.length < b.length && i < dLines.length) {
      if (b.startsWith(cur + " " + dLines[i])) cur += " " + dLines[i++];
      else if (b.startsWith(cur + dLines[i])) cur += dLines[i++];
      else return false;
    }
    if (cur !== b) return false;
  }
  return i === dLines.length;
}

const QUEUE_HEADING = /^\s*(?:queued messages?|queued follow-up inputs?|messages to be submitted (?:at end of turn|after next tool call))\b/i;
const QUEUE_HINT = /(?:\bedit last queued message\b|\b(?:alt|ctrl)\s*\+\s*↑\s*edit\b|↑\s*edit\b)/i;

function queueEntries(screen) {
  const end = screen.lastIndexOf("\n›");
  if (end < 0) return [];
  const rows = screen.slice(0, end).split(/\r?\n/).slice(-30);
  while (rows.length && !rows.at(-1).trim()) rows.pop();
  const heading = rows.findLastIndex(line => QUEUE_HEADING.test(line));
  if (heading >= 0) {
    const block = rows.slice(heading + 1);
    while (block.length && (!block.at(-1).trim() || QUEUE_HINT.test(block.at(-1)) || /\bto interrupt and send immediately\b/i.test(block.at(-1)))) {
      block.pop();
    }
    const joined = block.join("\n");
    if (!/^\s*(?:↳|[•\-›▪])\s+/m.test(joined)) return [];
    return joined.split(/^\s*(?:↳|[•\-›▪])\s+/m).slice(1);
  }
  if (rows.length && QUEUE_HINT.test(rows.at(-1))) {
    const block = [];
    for (let i = rows.length - 2; i >= 0; i--) {
      const line = rows[i];
      if (!line.trim()) { block.push(line); continue; }
      if (!/^  /.test(line) || /^\s*[•▸■✔✗]/.test(line) || /^›/.test(line)) break;
      block.push(line);
    }
    block.reverse();
    const first = block.findIndex(line => /^\s*↳\s+/.test(line));
    if (first < 0) return [];
    return block.slice(first).join("\n").split(/^\s*↳\s+/m).slice(1);
  }
  return [];
}

function matchesQueuedEntry(entry, body) {
  const compact = text => text.replace(/\s+/g, " ").trim();
  const cEntry = compact(entry), cBody = compact(body);
  if (!cEntry) return false;
  if (cEntry === cBody) return true;
  const truncated = /(?:…|\.{3})$/.test(cEntry);
  const raw = truncated ? entry.trimEnd().replace(/(?:…|\.{3})$/, "") : entry;
  const parts = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!parts.length) return false;
  let pos = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = compact(parts[i]);
    if (i > 0 && cBody[pos] === " ") pos++;
    if (!cBody.startsWith(p, pos)) return false;
    pos += p.length;
  }
  return truncated ? pos >= Math.min(cBody.length, 24) : pos === cBody.length;
}

// A cleared composer alone is not a receipt. Require a new entry under the
// queue heading or edit hint with the complete (or Codex-truncated) text.
export function newlyQueued(original, current, body) {
  const draft = codexDraft(current);
  if (draft === null || sameDraft(draft, body)) return false;
  const count = s => queueEntries(s).filter(e => matchesQueuedEntry(e, body)).length;
  return count(current) > count(original);
}

export async function sendCommand(exec, a, text, check) {
  const codex = a.app === "codex";
  const screen = async () => {
    const r = await exec("hc", ["read", a.address, "--lines", "0"], { timeout: 6000 });
    if (r.code !== 0) throw Error("Cannot read this terminal.");
    return r.stdout;
  };
  const body = normalize(text);
  const [before, visible] = await Promise.all([
    check && check.receipt().catch(() => null), codex && screen(),
  ]);
  let initial, original;
  if (codex) {
    if (pickerOpen(visible)) return "The agent asks something now. Answer that first.";
    original = visible;
    initial = codexDraft(visible);
    if (sameDraft(initial, body)) return "This message is already in the terminal. Review it there before pressing Enter.";
  }
  const baseline = check && await check.verify();
  const received = data => !!before && data?.count > before.count && normalize(data.last) === body;
  const sending = sendReply(exec, a.address, body);
  // hc can still be watching for a status change after Codex has recorded
  // the message. Only a positive receipt can finish early, never a keypress.
  if (codex && before && check.early) {
    const done = sending.then(() => true);
    for (const delay of [350, 250, 450, 800]) {
      if (await Promise.race([done, check.sleep(delay).then(() => false)])) break;
      const probe = await check.receipt().catch(() => null);
      if (received(probe)) return null;
      if (!probe || probe.count > before.count) break;
    }
  }
  const problem = await sending;
  if (!check || (problem && problem !== uncertain)) return problem;
  if (check.cliCommand) {
    if (!codex) return null;
    try {
      await check.sleep(150);
      const visible = await screen();
      return sameDraft(codexDraft(visible), body) ? uncertain : null;
    } catch { return uncertain; }
  }
  // A working Codex can report started=true for the *previous* message.
  if (!codex && !problem) return null;
  if (!before) return uncertain;

  check.confirming?.();
  // SendResult.started only reports a short observation of the working state.
  // Confirm against a new user entry even when that transition was missed.
  const working = baseline.status?.state === "working";
  const keyForDraft = async () => {
    const [live, visible] = await Promise.all([check.verify(), screen()]);
    if (!Number.isInteger(baseline.turn) || live.turn !== baseline.turn) return null;
    if (!sameDraft(codexDraft(visible), body)) return null;
    const queue = /\btab to queue(?:\s+message)?\b/i.test(visible.trimEnd().split(/\r?\n/).slice(-4).join("\n"));
    if (working && live.status?.state === "working" && queue) return "tab";
    if (!queue && resting(baseline.status?.state) && resting(live.status?.state)) return "enter";
    return null;
  };
  try {
    const after = await check.receipt();
    if (received(after)) return null;
    const action = codex && initial !== null && after?.count === before.count && !body.startsWith("/")
      ? await keyForDraft() : null;
    if (action) {
      await check.sleep(130);
      const stable = await check.receipt();
      if (received(stable)) return null;
      if (stable?.count !== before.count || await keyForDraft() !== action) return uncertain;
      // Never paste twice. Only queue a draft when Codex explicitly offers Tab.
      const key = await exec("hc", ["keys", a.address, action], { timeout: 10000 });
      if (key.code !== 0) return uncertain;
    }
    for (const delay of [100, 350, 1100]) {
      await check.sleep(delay);
      const data = await check.receipt();
      if (received(data)) return null;
      if (data?.count > before.count) break;
      if (codex && working && data?.count === before.count && newlyQueued(original, await screen(), body)) {
        check.queued?.();
        return null;
      }
    }
  } catch { return uncertain; }
  return uncertain;
}

/** Sends `text` to the terminal `address`. Resolves with null, or with the reason why it was not sent. */
export async function sendReply(exec, address, text) {
  const body = String(text ?? "").trim();
  if (!body) return "Write something first."; // an empty text would still press Enter
  let r;
  try { r = await exec("hc", ["send", "--json", address, "--", body], { timeout: SEND_TIMEOUT_MS }); }
  catch { return "No answer from Herdr. Look in the terminal before you send it again."; }
  if (r?.code === 0) {
    try { if (JSON.parse(r.stdout).started === true) return null; } catch {}
    return uncertain;
  }
  if (r?.code === 9) return "The agent asks something now. Answer that first.";
  let message = "";
  for (const out of [r?.stderr, r?.stdout]) {
    try { message ||= JSON.parse(out).error?.message ?? ""; } catch {}
  }
  return message ? `Not sent: ${message}` : "Not sent. Open the terminal.";
}
