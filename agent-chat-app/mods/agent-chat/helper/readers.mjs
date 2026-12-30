// Adapted from Handoff. Keep pending calls in the live view and skip unchanged JSONL files.
// Reads one agent session from the store of its agent, on the machine where this file runs.
// Node 22.5+ built-ins only (node:sqlite). It never writes to a store.
//
// readSession({ agent, id, home?, all? }) returns { meta, messages }:
//   meta     = { agent, id, title, cwd, branch, model, configDir, contextTokens, createdAt, updatedAt, headless }
//   messages = [{ role: "user" | "assistant", text, toolUses: [{ tool_use_id, tool, input }],
//                toolResults?: [{ tool_use_id, text, isError }] }]
// Text that the agent program put into the conversation (instructions, reminders, notifications)
// is left out: only what the person typed and what the model wrote stays.
// all: also the messages from before a compaction (for a search).

import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const AGENTS = ["claude", "codex", "agy", "opencode"];

const SAFE_ID = /^[A-Za-z0-9_-]{6,80}$/;

let previous, stamp;
export async function readSession({ agent, id, home = homedir(), all = false, revision, attach }) {
  previous = revision;
  stamp = null;
  if (!SAFE_ID.test(String(id ?? ""))) throw new Error("The session id is not valid.");
  const read = { claude: readClaude, codex: readCodex, agy: readAgy, opencode: readOpencode }[agent];
  if (!read) throw new Error(`Unknown agent: ${agent}`);
  let session;
  try { session = await read(home, id, all, attach); }
  catch (e) { if (e === unchanged) return null; throw e; }
  session.stamp = stamp;
  session.messages = tidy(session.messages);
  return session;
}

// ---- shared helpers

const list = (dir) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const parse = (text, fallback = null) => { try { return JSON.parse(text); } catch { return fallback; } };

/** The records of a JSONL file. The last line of a live session can be half written: it is skipped. */
const unchanged = Symbol();
function records(file) {
  const info = statSync(file);
  stamp = info.size + "-" + info.mtimeMs;
  if (stamp === previous) throw unchanged;
  const out = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const row = line ? parse(line) : null;
    if (row) out.push(row);
  }
  return out;
}

async function openDb(file) {
  let sqlite;
  try { sqlite = await import("node:sqlite"); } catch { throw new Error("This machine needs Node 22.5 or newer to read this session."); }
  return new sqlite.DatabaseSync(file, { readOnly: true });
}

const missing = (agent, id) => new Error(`${agent} has no session ${id} on this machine.`);

/** The text of a content value: a string, or a list of blocks. An image becomes a short note. */
function contentText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((b) => (typeof b === "string" ? b : typeof b?.text === "string" ? b.text : b?.type ? `[${b.type}]` : "")).filter(Boolean).join("\n");
}

const newMessage = (role) => ({ role, text: "", toolUses: [] });
const addText = (message, text) => { if (text) message.text += (message.text ? "\n" : "") + text; };

/**
 * Drops orphan results and empty messages. A live tool can still be waiting for its result.
 */
export function tidy(messages) {
  const calls = new Set(messages.flatMap((m) => m.toolUses.map((t) => t.tool_use_id)));
  const out = [];
  for (const m of messages) {
    const toolUses = m.toolUses;
    const toolResults = (m.toolResults ?? []).filter((r) => calls.has(r.tool_use_id));
    const text = m.text.trim();
    if (!text && !toolUses.length && !toolResults.length) continue;
    out.push({ role: m.role, text, toolUses, ...(toolResults.length ? { toolResults } : {}) });
  }
  return out;
}

// ---- Claude Code: <config dir>/projects/<folder>/<id>.jsonl

/** The config folders of Claude Code: ~/.claude and one for each other account (~/.claude-<name>). */
export function claudeConfigDirs(home = homedir()) {
  return list(home).filter((d) => d.isDirectory() && /^\.claude(-.+)?$/.test(d.name)).map((d) => join(home, d.name)).filter((d) => existsSync(join(d, "projects")));
}

/** The typed text of a Claude Code user entry, or "" when the program wrote it. */
export function claudeUserText(text) {
  const t = String(text ?? "").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").trim();
  if (/^<(local-command-|bash-stdout|bash-stderr|task-notification)/.test(t)) return "";
  const command = t.match(/<command-name>\s*([^<]*?)\s*<\/command-name>/)?.[1];
  if (command !== undefined || /^<command-message>/.test(t)) {
    const args = t.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1]?.trim() ?? "";
    // A command with no words of the person (/clear, /model) says nothing about the work.
    return args ? `${command ?? ""} ${args}`.trim() : "";
  }
  return t;
}

function readClaude(home, id, all, attach) {
  let file = null, configDir = null;
  for (const dir of claudeConfigDirs(home)) {
    for (const project of list(join(dir, "projects"))) {
      const path = join(dir, "projects", project.name, `${id}.jsonl`);
      if (project.isDirectory() && existsSync(path)) { file = path; configDir = dir; }
    }
  }
  if (!file) throw missing("Claude Code", id);
  const rows = records(file);
  const meta = { agent: "claude", id, title: "", cwd: "", branch: "", model: "", configDir, contextTokens: null, createdAt: null, updatedAt: statSync(file).mtimeMs, headless: false };
  for (const r of rows) {
    if (r.timestamp && !meta.createdAt) meta.createdAt = Date.parse(r.timestamp) || null;
    if (String(r.entrypoint ?? "").startsWith("sdk")) meta.headless = true; // claude -p, or a program
    if (r.cwd && !meta.cwd) meta.cwd = r.cwd; // the first folder: Claude Code finds the session by it
    if (r.gitBranch) meta.branch = r.gitBranch;
    if (r.type === "ai-title" || r.type === "custom-title") meta.title = r.customTitle ?? r.aiTitle ?? r.title ?? meta.title;
    const usage = r.type === "assistant" && !r.isSidechain ? r.message?.usage : null;
    if (usage) {
      const used = (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.output_tokens ?? 0);
      if (used) { meta.contextTokens = used; meta.model = r.message.model ?? meta.model; }
    }
  }
  // After a compaction the agent itself sees only the summary and the newer messages.
  const boundary = all ? -1 : rows.findLastIndex((r) => r.type === "system" && r.subtype === "compact_boundary");
  const messages = [];
  const byId = new Map(); // one reply is written as several entries with the same message id
  for (const r of rows.slice(boundary + 1)) {
    if ((r.type !== "user" && r.type !== "assistant") || r.isSidechain || r.isMeta) continue;
    const content = r.message?.content;
    if (r.type === "assistant") {
      const key = r.message?.id ?? r.uuid;
      let m = byId.get(key);
      if (!m) { m = newMessage("assistant"); byId.set(key, m); messages.push(m); }
      for (const b of Array.isArray(content) ? content : []) {
        if (b.type === "text") addText(m, b.text);
        else if (b.type === "tool_use") m.toolUses.push({ tool_use_id: b.id, tool: b.name, input: b.input ?? {} });
      }
      continue;
    }
    const m = newMessage("user");
    for (const b of typeof content === "string" ? [{ type: "text", text: content }] : content ?? []) {
      if (b.type === "text") addText(m, claudeUserText(b.text));
      else if (b.type === "image") addText(m, attach && b.source?.type === "base64" ? attach("data:" + b.source.media_type + ";base64," + b.source.data) : "[image]");
      else if (b.type === "tool_result") (m.toolResults ??= []).push({ tool_use_id: b.tool_use_id, text: contentText(b.content), isError: b.is_error === true });
    }
    messages.push(m);
  }
  return { meta, messages };
}

// ---- Codex: ~/.codex/state_<n>.sqlite (threads) and the rollout file

/** The newest state database of Codex (the number goes up with its schema), or null. */
export function codexStateDb(home = homedir()) {
  const names = list(join(home, ".codex")).map((d) => d.name).filter((n) => /^state_\d+\.sqlite$/.test(n));
  names.sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0]));
  return names.length ? join(home, ".codex", names[0]) : null;
}

function findRollout(dir, id) {
  for (const d of list(dir)) {
    const path = join(dir, d.name);
    if (d.isDirectory()) { const hit = findRollout(path, id); if (hit) return hit; }
    else if (d.name.endsWith(`${id}.jsonl`)) return path;
  }
  return null;
}

/** True for a part that the person typed. Codex names the source of each part; old files do not. */
function codexTyped(part, kind) {
  if (kind && kind !== "unknown") return kind.startsWith("user.");
  return !/^\s*(<environment_context>|<user_instructions>|<skill>|<codex_internal_context|<turn_aborted>|# AGENTS\.md instructions)/.test(part.text ?? "");
}

async function codexFile(home, id, meta) {
  let file = null;
  const state = codexStateDb(home);
  if (state) {
    const db = await openDb(state);
    try {
      const t = db.prepare("select * from threads where id = ?").get(id);
      if (t) {
        file = t.rollout_path;
        if (meta) Object.assign(meta, { title: t.name || t.title || "", cwd: t.cwd ?? "", branch: t.git_branch ?? "", model: t.model ?? "", updatedAt: t.updated_at_ms ?? (t.updated_at ? t.updated_at * 1000 : null) });
      }
    } finally { db.close(); }
  }
  if (!file || !existsSync(file)) file = findRollout(join(home, ".codex", "sessions"), id);
  if (!file) throw missing("Codex", id);
  return file;
}

// A send only needs user records appended after its own starting offset.
// Keep the same offset across probes so a partially written line is retried.
export async function codexReceipt(id, cursor = "", home = homedir()) {
  if (!SAFE_ID.test(String(id ?? ""))) throw Error("Invalid session id.");
  const fd = openSync(await codexFile(home, id), "r");
  try {
    const { dev, ino, size } = fstatSync(fd);
    const identity = dev + ":" + ino + ":";
    if (!cursor) {
      const tail = Buffer.alloc(1);
      if (size) readSync(fd, tail, 0, 1, size - 1);
      return { cursor: identity + size + ":" + Number(size > 0 && tail[0] !== 10), count: 0, last: "" };
    }
    if (!cursor.startsWith(identity)) return null;
    const [start, partial] = cursor.slice(identity.length).split(":").map(Number);
    if (!Number.isSafeInteger(start) || (partial !== 0 && partial !== 1) || start < 0 || start > size || size - start > 16 * 1024 * 1024) return null;
    const bytes = Buffer.alloc(size - start);
    let n = 0;
    while (n < bytes.length) {
      const got = readSync(fd, bytes, n, bytes.length - n, start + n);
      if (!got) break;
      n += got;
    }
    const lines = bytes.toString("utf8", 0, n).split("\n");
    let count = 0, last = "";
    for (const line of lines.slice(partial)) {
      if (!line) continue;
      const record = parse(line), p = record?.payload;
      if (record?.type !== "response_item" || p?.type !== "message" || p.role !== "user") continue;
      const kinds = p.internal_chat_message_metadata_passthrough?.content_item_kinds;
      const text = (p.content ?? []).filter((c, i) => codexTyped(c, kinds?.[i]))
        .map(c => c.type === "input_image" ? "[image]" : c.text ?? "").join("\n").trim();
      if (text) { count++; last = text; }
    }
    return { cursor, count, last: last.slice(0, 48000) };
  } finally { closeSync(fd); }
}

async function readCodex(home, id, _all, attach) {
  const meta = { agent: "codex", id, title: "", cwd: "", branch: "", model: "", configDir: join(home, ".codex"), contextTokens: null, createdAt: null, updatedAt: null, headless: false };
  const file = await codexFile(home, id, meta);
  meta.updatedAt ??= statSync(file).mtimeMs;

  const messages = [];
  let turn = null; // the open assistant message: Codex writes its texts and calls as separate items
  const reply = () => { if (!turn) { turn = newMessage("assistant"); messages.push(turn); } return turn; };
  for (const r of records(file)) {
    const p = r.payload ?? {};
    if (r.type === "session_meta") {
      meta.cwd ||= p.cwd ?? "";
      meta.createdAt ??= Date.parse(p.timestamp ?? r.timestamp) || null;
      meta.headless = p.originator === "codex_exec" || p.source === "exec" || typeof p.source === "object";
    }
    if (r.type === "event_msg" && p.type === "token_count") meta.contextTokens = p.info?.last_token_usage?.total_tokens ?? meta.contextTokens;
    if (r.type !== "response_item") continue;
    if (p.type === "message" && p.role === "assistant") {
      if (turn?.toolUses.length) turn = null; // a text after calls is a new step
      addText(reply(), contentText(p.content));
    } else if (p.type === "message" && p.role === "user") {
      const kinds = p.internal_chat_message_metadata_passthrough?.content_item_kinds;
      const typed = (p.content ?? []).filter((c, i) => codexTyped(c, kinds?.[i]));
      if (!typed.length) continue;
      turn = null;
      messages.push({ ...newMessage("user"), text: typed.map((c) => (c.type === "input_image" ? (attach?.(c.image_url) ?? "[image]") : c.text ?? "")).join("\n") });
    } else if (p.type === "function_call" || p.type === "custom_tool_call" || p.type === "local_shell_call") {
      const raw = p.arguments ?? p.input ?? p.action ?? {};
      const input = typeof raw === "string" ? parse(raw, { input: raw }) : raw;
      reply().toolUses.push({ tool_use_id: p.call_id ?? p.id, tool: p.name ?? "shell", input: input && typeof input === "object" ? input : { input } });
    } else if (/_call_output$/.test(p.type ?? "")) {
      turn = null;
      messages.push({ ...newMessage("user"), toolResults: [{ tool_use_id: p.call_id, text: contentText(p.output?.content ?? p.output), isError: p.output?.success === false }] });
    }
  }
  return { meta, messages };
}

// ---- Antigravity: ~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl

export const agyDir = (home = homedir()) => join(home, ".gemini", "antigravity-cli");

/** The folder of a workspace URI of agy ("file:///D:/repo" or "file:///home/me/repo"). */
export function uriFolder(uri) {
  if (!/^file:\/\//.test(uri ?? "")) return "";
  let path;
  try { path = decodeURIComponent(uri.slice(7)); } catch { path = uri.slice(7); }
  return /^\/[A-Za-z]:/.test(path) ? path.slice(1) : path;
}

async function readAgy(home, id) {
  const dir = agyDir(home);
  const logs = join(dir, "brain", id, ".system_generated", "logs");
  const file = ["transcript_full.jsonl", "transcript.jsonl"].map((n) => join(logs, n)).find((p) => existsSync(p));
  if (!file) throw missing("Antigravity", id);
  const meta = { agent: "agy", id, title: "", cwd: "", branch: "", model: "", configDir: dir, contextTokens: null, createdAt: null, updatedAt: statSync(file).mtimeMs, headless: false };
  const summaries = join(dir, "conversation_summaries.db");
  if (existsSync(summaries)) {
    const db = await openDb(summaries);
    try {
      const s = db.prepare("select title, workspace_uris from conversation_summaries where conversation_id = ?").get(id);
      if (s) { meta.title = s.title; meta.cwd = uriFolder(parse(s.workspace_uris, [])?.[0]); }
    } finally { db.close(); }
  }
  const messages = [];
  const waiting = []; // agy gives no call id: the results come in the order of the calls
  for (const r of records(file)) {
    if (r.created_at) meta.createdAt ??= Date.parse(r.created_at) || null;
    if (r.type === "USER_INPUT") {
      const text = String(r.content ?? "");
      waiting.length = 0;
      messages.push({ ...newMessage("user"), text: text.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/)?.[1]?.trim() ?? text });
    } else if (r.type === "PLANNER_RESPONSE") {
      const m = newMessage("assistant");
      addText(m, r.content);
      waiting.length = 0;
      (r.tool_calls ?? []).forEach((c, i) => {
        const call = { tool_use_id: `s${r.step_index}_${i}`, tool: c.name, input: c.args ?? {} };
        m.toolUses.push(call);
        waiting.push(call.tool_use_id);
      });
      messages.push(m);
      if (r.input_tokens) { meta.contextTokens = r.input_tokens + (r.cache_read_tokens ?? 0) + (r.output_tokens ?? 0); meta.model = r.model ?? meta.model; }
    } else if (r.source === "MODEL" && waiting.length) {
      messages.push({ ...newMessage("user"), toolResults: [{ tool_use_id: waiting.shift(), text: String(r.content ?? r.error ?? ""), isError: r.status === "ERROR" }] });
    }
  }
  return { meta, messages };
}

// ---- OpenCode: ~/.local/share/opencode/opencode.db

export const opencodeDb = (home = homedir()) => join(home, ".local", "share", "opencode", "opencode.db");

/** The text without a block of instructions that the program of the session put before it (OpenBot does this). */
export const withoutInstructions = (text) => String(text ?? "").replace(/^\s*<([a-z-]*instructions)>[\s\S]*?<\/\1>\s*/, "");

async function readOpencode(home, id, all) {
  const file = opencodeDb(home);
  if (!existsSync(file)) throw missing("OpenCode", id);
  const db = await openDb(file);
  try {
    const s = db.prepare("select * from session_v2 where id = ?").get(id);
    if (!s) throw missing("OpenCode", id);
    const meta = { agent: "opencode", id, title: s.title ?? "", cwd: s.directory ?? "", branch: "", model: parse(s.model, {})?.id ?? "", configDir: null, contextTokens: null, createdAt: s.time_created ?? null, updatedAt: s.time_updated, headless: Boolean(s.parent_id) };
    const rows = db.prepare("select id, type, data from session_message where session_id = ? order by seq").all(id).map((r) => ({ id: r.id, type: r.type, data: parse(r.data, {}) }));
    // Newer versions keep the content of a message in session_part.
    const parts = new Map();
    if (db.prepare("select 1 from sqlite_master where name = 'session_part'").get()) {
      for (const p of db.prepare("select message_id, data from session_part where session_id = ? order by message_id, ordinal").all(id)) {
        if (!parts.has(p.message_id)) parts.set(p.message_id, []);
        parts.get(p.message_id).push(parse(p.data, {}));
      }
    }
    // After a compaction the agent sees its summary and the messages from keepID.
    const last = all ? -1 : rows.findLastIndex((r) => r.type === "compaction" && r.data.status === "completed" && r.data.summary);
    const messages = [];
    let from = 0;
    if (last >= 0) {
      messages.push({ ...newMessage("user"), text: `Summary of the older messages:\n${rows[last].data.summary}` });
      const keep = rows.findIndex((r) => r.id === rows[last].data.metadata?.keepID);
      from = keep >= 0 ? keep : last + 1;
    }
    for (const r of rows.slice(from)) {
      if (r.type === "user") {
        messages.push({ ...newMessage("user"), text: withoutInstructions(r.data.text || contentText(parts.get(r.id))) });
      } else if (r.type === "assistant") {
        const m = newMessage("assistant");
        const toolResults = [];
        for (const c of parts.get(r.id) ?? r.data.content ?? []) {
          if (c.type === "text") addText(m, c.text);
          else if (c.type === "tool" && ["completed", "error"].includes(c.state?.status)) {
            m.toolUses.push({ tool_use_id: c.id, tool: c.name, input: c.state.input ?? {} });
            const error = c.state.error;
            toolResults.push({ tool_use_id: c.id, text: contentText(c.state.content) || (typeof error === "string" ? error : error?.message ?? ""), isError: c.state.status === "error" });
          }
        }
        messages.push(m);
        if (toolResults.length) messages.push({ ...newMessage("user"), toolResults });
        const k = r.data.tokens;
        const used = k ? (k.input ?? 0) + (k.output ?? 0) + (k.reasoning ?? 0) + (k.cache?.read ?? 0) + (k.cache?.write ?? 0) : 0;
        if (used) meta.contextTokens = used;
      }
    }
    return { meta, messages };
  } finally { db.close(); }
}
