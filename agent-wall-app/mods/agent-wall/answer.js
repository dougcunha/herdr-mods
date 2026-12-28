// Sends a Quick Answer: looks at the terminal again, and presses the key only when the same Prompt is still there.
// `hc` comes from the caller, so a plain Node script can test it.
import { betweenTurns, readPrompt } from "./prompts.js";

const CHANGED = "The question changed. Read it again.";

/** Presses `key` for `prompt` in the terminal `address`. Resolves with null, or with the reason why it did not. */
export async function sendAnswer(hc, { address, app, prompt, key }) {
  let status;
  try {
    const r = await hc(["get", address, "--json"]);
    if (r?.code !== 0) throw new Error(r?.stderr);
    status = JSON.parse(r.stdout).status;
  } catch { return "Cannot reach this terminal."; }
  const picker = status?.app === app && betweenTurns(app, status.state) && prompt.kind === "question";
  if (!picker && status?.state !== "blocked") return "The agent does not wait for an answer now.";
  if (status.app && status.app !== app) return CHANGED;
  if (status.kind && status.kind !== prompt.kind) return CHANGED;
  // The read is the last step before the key press, so the time between them is as short as possible.
  try {
    const r = await hc(["read", address, "--lines", "0"]);
    if (r?.code !== 0) return "Cannot reach this terminal.";
    const now = readPrompt(app, r.stdout);
    if (now?.sig !== prompt.sig || now.long || !now.options.some((o) => o.key === key)) return CHANGED;
    // Antigravity selects with Enter. The cursor may have moved since the card was drawn.
    let keys = [key];
    if (now.cursor) {
      const delta = Number(key) - Number(now.cursor);
      keys = [...Array(Math.abs(delta)).fill(delta < 0 ? "up" : "down"), "enter"];
    }
    const sent = await hc(["keys", address, ...keys]);
    return sent?.code === 0 ? null : "The key was not sent. Open the terminal.";
  } catch { return "Cannot reach this terminal."; }
}
