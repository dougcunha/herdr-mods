// Finds the last answer of an agent in the store of its session. It reads only, and only the end of the file.
//
// lastAnswer({ agent, id, home? }) returns { key, text }, or null when the last entry is not a finished answer:
// a tool call, a new message of the person, an error. `key` names the answer: another answer has another key.
// run.mjs also sends this file to Node on another machine, so it imports only what Node has.

import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const SAFE_ID = /^[A-Za-z0-9_-]{6,80}$/;
const TAIL_BYTES = 1024 * 1024;

const list = (dir) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };

/** The records at the end of a JSONL file, the newest first. Reads more of the file only when the caller needs it. */
function* newestFirst(file, chunk) {
  const fd = openSync(file, "r");
  try {
    let end = fstatSync(fd).size, rest = Buffer.alloc(0);
    while (end > 0) {
      const start = Math.max(0, end - chunk), part = Buffer.alloc(end - start);
      readSync(fd, part, 0, part.length, start);
      const all = Buffer.concat([part, rest]);
      // The first line of a part can start before it: it waits for the next part.
      const cut = start === 0 ? -1 : all.indexOf(10);
      if (start > 0 && cut < 0) { rest = all; end = start; continue; }
      rest = all.subarray(0, cut + 1);
      end = start;
      for (const line of all.subarray(cut + 1).toString("utf8").split("\n").reverse()) {
        let row = null;
        try { row = line ? JSON.parse(line) : null; } catch { /* half written */ }
        if (row) yield row;
      }
    }
  } finally { closeSync(fd); }
}

function claudeFile(home, id) {
  for (const d of list(home)) {
    if (!/^\.claude(-.+)?$/.test(d.name)) continue; // ~/.claude, and ~/.claude-<name> for another account
    for (const project of list(join(home, d.name, "projects"))) {
      const path = join(home, d.name, "projects", project.name, `${id}.jsonl`);
      if (existsSync(path)) return path;
    }
  }
  return null;
}

function codexFile(dir, id) {
  for (const d of list(dir).sort((a, b) => b.name.localeCompare(a.name))) { // the folders are dates
    const path = join(dir, d.name);
    if (d.isDirectory()) { const hit = codexFile(path, id); if (hit) return hit; }
    else if (d.name.endsWith(`${id}.jsonl`)) return path;
  }
  return null;
}

/** True for a user entry that starts no turn: the output of a local command such as /cost. */
const isLocalCommand = (content) => {
  const text = typeof content === "string" ? content : Array.isArray(content) && content.every((b) => b.type === "text") ? content.map((b) => b.text).join("\n") : "";
  return /^\s*<(local-command-|command-name>|command-message>|bash-)/.test(text);
};

function lastOfClaude(rows) {
  let key = null;
  const texts = [];
  for (const r of rows) {
    if ((r.type !== "user" && r.type !== "assistant") || r.isSidechain || r.isMeta) continue;
    if (key) { // the other parts of the same answer: Claude Code writes 1 entry for each block
      if (r.type !== "assistant" || r.message?.id !== key) break;
    } else {
      if (r.type === "user") { if (isLocalCommand(r.message?.content)) continue; return null; }
      if (r.isApiErrorMessage || r.message?.model === "<synthetic>") return null;
      key = r.message?.id ?? r.uuid;
    }
    const blocks = Array.isArray(r.message?.content) ? r.message.content : [];
    if (blocks.some((b) => b.type === "tool_use")) { if (texts.length) break; return null; }
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    if (text) texts.unshift(text);
  }
  return key && texts.length ? { key, text: texts.join("\n") } : null;
}

function lastOfCodex(rows) {
  for (const r of rows) {
    const p = r.payload ?? {};
    if (r.type !== "event_msg") continue;
    if (p.type === "task_started" || p.type === "turn_aborted") return null;
    if (p.type === "task_complete") return p.last_agent_message ? { key: p.turn_id ?? r.timestamp, text: p.last_agent_message } : null;
  }
  return null;
}

// Agy also writes interim planner messages with tool calls. Never look past a newer step.
function lastOfAgy(home, id, chunk) {
  const logs = join(home, ".gemini", "antigravity-cli", "brain", id, ".system_generated", "logs");
  const file = ["transcript_full.jsonl", "transcript.jsonl"].map((name) => join(logs, name)).find(existsSync);
  if (!file) return null;
  const [row] = newestFirst(file, chunk);
  if (row?.type !== "PLANNER_RESPONSE" || row.status !== "DONE" || row.tool_calls?.length) return null;
  const text = typeof row.content === "string" ? row.content.trim() : "";
  const key = row.response_id || row.created_at;
  return key && text ? { key: `agy:${id}:${row.step_index}:${key}`, text } : null;
}

export function lastAnswer({ agent, id, home = homedir(), chunk = TAIL_BYTES }) {
  if (!SAFE_ID.test(String(id ?? ""))) throw new Error("The session id is not valid.");
  if (agent === "agy") return lastOfAgy(home, id, chunk);
  const file = agent === "claude" ? claudeFile(home, id) : agent === "codex" ? codexFile(join(home, ".codex", "sessions"), id) : null;
  if (!file) return null;
  return (agent === "claude" ? lastOfClaude : lastOfCodex)(newestFirst(file, chunk));
}

/** The last answer, with some patience: the status of an agent can change a moment before its session file. */
export async function settledAnswer(request, tries = 4) {
  for (let i = 1; ; i++) {
    const last = lastAnswer(request);
    if (last || i >= tries) return last;
    await new Promise((done) => setTimeout(done, 700));
  }
}
