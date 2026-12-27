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

/** True when the screen of a Codex agent shows a picker. Codex can open one between turns and still report done or idle. */
export const pickerOpen = (screen) => /^\s*enter select\s+·\s+esc back$/i.test(String(screen ?? "").trimEnd().split(/\r?\n/).at(-1));

/** Sends a saved command to the agent `a`. It reads the screen of a Codex agent first: a command must not answer a picker. */
export async function sendCommand(exec, a, text) {
  if (a.app === "codex" && (a.status === "idle" || a.status === "done")) {
    let r;
    try { r = await exec("hc", ["read", a.address, "--lines", "0"]); } catch {}
    if (r?.code !== 0) return "Cannot read this terminal.";
    if (pickerOpen(r.stdout)) return "The agent asks something now. Answer that first.";
  }
  return sendReply(exec, a.address, text);
}

/** Sends `text` to the terminal `address`. Resolves with null, or with the reason why it was not sent. */
export async function sendReply(exec, address, text) {
  const body = String(text ?? "").trim();
  if (!body) return "Write something first."; // an empty text would still press Enter
  let r;
  try { r = await exec("hc", ["send", address, "--", body], { timeout: SEND_TIMEOUT_MS }); }
  catch { return "No answer from Herdr. Look in the terminal before you send it again."; }
  if (r?.code === 0) return null;
  if (r?.code === 9) return "The agent asks something now. Answer that first.";
  let message = "";
  for (const out of [r?.stderr, r?.stdout]) {
    try { message ||= JSON.parse(out).error?.message ?? ""; } catch {}
  }
  return message ? `Not sent: ${message}` : "Not sent. Open the terminal.";
}
