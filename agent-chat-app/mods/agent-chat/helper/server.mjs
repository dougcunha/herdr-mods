import { createServer } from "node:http";
import { mkdirSync, writeFileSync, renameSync, unlinkSync, statSync, lstatSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { resolveHost, absoluteRemote } from "./remote.mjs";
import { readSession } from "./readers.mjs";
import { Session } from "./session.mjs";
import { transcript } from "./transcript.mjs";

const [, , dir, owner] = process.argv;
mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = join(dir, "helper.json");
function alive(pid) {
  try { process.kill(Number(pid), 0); return true; } catch { return false; }
}
// The winning launcher publishes its port only after opening the session store.
const db = new DatabaseSync(join(dir, "chats.db"));
db.exec("PRAGMA busy_timeout=3000; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS owner(pid INTEGER)");
const prior = db.prepare("SELECT pid FROM owner").get();
if (prior && alive(prior.pid)) {
  db.exec("ROLLBACK");
  db.close();
  process.exit(0);
}
db.exec("DELETE FROM owner");
db.prepare("INSERT INTO owner VALUES (?)").run(process.pid);
db.exec("COMMIT");
db.exec("CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, updated INTEGER, summary TEXT, data TEXT)");
const save = db.prepare("INSERT OR REPLACE INTO chats VALUES (?,?,?,?)");
const lookup = db.prepare("SELECT data FROM chats WHERE id=?");
db.exec("CREATE TABLE IF NOT EXISTS messages(chat TEXT, position INTEGER, body TEXT, PRIMARY KEY(chat, position))");
const put = db.prepare("INSERT OR REPLACE INTO messages VALUES (?,?,?)");
const read = db.prepare("SELECT body FROM messages WHERE chat=? ORDER BY position");
const chats = new Map(), summaries = new Map(), dirty = new Map();
function flush() {
  if (!dirty.size) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const [id, updates] of dirty) {
      const { items, requests, ...d } = chats.get(id).data;
      save.run(id, d.updated, JSON.stringify(summaries.get(id)), JSON.stringify(d));
      for (const item of updates) put.run(id, item.index, JSON.stringify(item));
    }
    db.exec("COMMIT");
    dirty.clear();
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
const safeImageId = /^[a-f0-9-]{36}-[^/\\\x00-\x1f]+$/;
const SAFE_SESSION_ID = /^[A-Za-z0-9_-]{6,80}$/;
const snapshotDir = join(dir, "..", "..", "cache", "agent-chat-files");
function resolveImages(agent, images) {
  if (!Array.isArray(images) || !images.length) return [];
  const out = [];
  for (const img of images.slice(0, 8)) {
    if (!img || !safeImageId.test(String(img.id ?? ""))) throw new Error("Invalid image attachment.");
    const localPath = join(snapshotDir, img.id);
    const mimeType = String(img.mimeType || "image/png");
    if (agent === "codex") {
      out.push({ name: String(img.name || "image"), path: img.path || localPath, mimeType });
    } else {
      const st = lstatSync(localPath);
      if (!st.isFile() || st.size > 10 * 1024 * 1024) throw new Error("Image attachment too large or missing.");
      out.push({ name: String(img.name || "image"), mimeType, base64: readFileSync(localPath).toString("base64") });
    }
  }
  return out;
}
function changed(d, item) {
  const { id, title, agent, cwd, updated, rev, state, machine, space } = d;
  summaries.set(id, { id, title, agent, cwd, updated, rev, machine, space, state: d.requests.length ? (d.requests[0].kind === "question" ? "Question" : "Approval") : state });
  if (!dirty.has(id)) dirty.set(id, new Set());
  if (item) dirty.get(id).add(item);
  if (state === "Ready" || state === "Starting" || d.requests.length) flush();
}
for (const { summary } of db.prepare("SELECT summary FROM chats ORDER BY updated DESC").all()) {
  const row = JSON.parse(summary);
  summaries.set(row.id, row);
  if (row.state !== "Ready") {
    const s = load(row.id);
    s.data.requests = [];
    s.data.state = "Ready";
    s.add("notice", "Connection lost. Check any changes before continuing.");
  }
}
function load(id) {
  if (!summaries.has(id)) throw new Error("Chat not found.");
  if (!chats.has(id)) {
    const d = JSON.parse(lookup.get(id).data);
    d.requests = [];
    d.items = read.all(id).map(r => JSON.parse(r.body));
    chats.set(id, new Session(d, changed));
  }
  return chats.get(id);
}
async function seedHistory(agent, remote) {
  try {
    const session = await readSession({ agent, id: remote });
    if (!session) return { items: [], model: "", title: "" };
    const page = transcript(session, null, 36);
    const items = (page.items ?? []).map(i => ({
      kind: i.kind,
      text: i.text || "",
      ...(i.kind === "tool" ? { title: i.title || "Tool", input: i.input || "", status: i.status || "completed" } : {}),
    }));
    return { items, model: page.model || session.meta?.model || "", title: session.meta?.title || "" };
  } catch {
    return { items: [], model: "", title: "" };
  }
}

async function rpc(method, p) {
  if (method === "sync") {
    const rows = [...summaries.values()].sort((a, b) => b.updated - a.updated);
    const d = p.id && summaries.has(p.id) ? load(p.id).data : null;
    const end = Math.max(0, (d?.items.length || 0) - Math.max(0, Number(p.offset) || 0));
    const chat = d && d.rev !== p.rev ? { ...d, items: d.items.slice(Math.max(0, end - 40), end), total: d.items.length } : null;
    return { rows, chat };
  }
  if (method === "send") {
    const hasImages = Array.isArray(p.images) && p.images.length > 0;
    const text = typeof p.text === "string" ? p.text : "";
    if ((!text.trim() && !hasImages) || text.length > 100000) throw new Error("Enter a message of up to 100,000 characters.");
    let s;
    if (!p.id) {
      if (!["codex", "claude", "agy", "opencode"].includes(p.agent)) throw new Error("Unknown agent.");
      const machine = p.machine || null;
      if (machine && !absoluteRemote(p.cwd)) throw new Error("Enter an absolute path on " + machine + ".");
      if (!machine && (!isAbsolute(p.cwd) || !statSync(p.cwd).isDirectory())) throw new Error("Choose a local folder.");
      const host = machine ? await resolveHost(machine) : null;
      const id = randomUUID();
      const title = (text.trim().split("\n")[0] || (hasImages ? "Image attachment" : "")).slice(0, 90);
      s = new Session({ id, machine, host, space: p.space, agent: p.agent, cwd: p.cwd, title, items: [], requests: [], rev: 0 }, changed);
      chats.set(id, s);
    } else {
      s = load(p.id);
      if (s.data.machine) {
        if (!s.data.host) throw new Error("Missing remote identity. Start a new conversation.");
        await resolveHost(s.data.machine, s.data.host);
        if (chats.get(p.id) !== s) throw new Error("Reopen this chat before sending.");
      }
      if (s.active || p.rev !== s.data.rev) throw new Error("This conversation changed. Review the latest reply before sending.");
    }
    const images = resolveImages(s.data.agent, p.images);
    void s.send(text, images);
    return s.data.id;
  }
  if (method === "attach") {
    if (!["codex", "claude", "agy", "opencode"].includes(p.agent)) throw new Error("Unknown agent.");
    if (!SAFE_SESSION_ID.test(String(p.remote ?? ""))) throw new Error("Invalid provider session ID.");
    const machine = p.machine || null;
    if (machine && !absoluteRemote(p.cwd)) throw new Error("Enter an absolute path on " + machine + ".");
    if (!machine && (!isAbsolute(p.cwd) || !statSync(p.cwd).isDirectory())) throw new Error("Choose a local folder.");
    const host = machine ? await resolveHost(machine) : null;
    for (const existingId of summaries.keys()) {
      const existing = load(existingId);
      if (existing.data.agent === p.agent && existing.data.remote === p.remote && (existing.data.machine || null) === machine) {
        const hasHistory = existing.data.items.some(i => i.kind !== "notice");
        if (!hasHistory && !existing.active && !machine) {
          const seeded = await seedHistory(p.agent, p.remote);
          if (seeded.items.length) {
            if (!existing.data.model && seeded.model) existing.data.model = seeded.model;
            existing.data.items = [];
            for (const item of seeded.items) {
              const { kind, text, ...extra } = item;
              existing.add(kind, text, extra);
            }
            existing.add("notice", "Continued from Terminal. Send a message to resume in Structured mode.");
            flush();
          }
        }
        return existingId;
      }
    }
    const seeded = !machine ? await seedHistory(p.agent, p.remote) : { items: [], model: "", title: "" };
    const id = randomUUID();
    const s = new Session({
      id, machine, host, space: p.space, agent: p.agent, remote: p.remote,
      cwd: p.cwd, title: String(p.title || seeded.title || "Resumed session").slice(0, 90),
      model: seeded.model || undefined,
      state: "Ready", items: [], requests: [], rev: 0,
    }, changed);
    chats.set(id, s);
    for (const item of seeded.items) {
      const { kind, text, ...extra } = item;
      s.add(kind, text, extra);
    }
    s.add("notice", "Continued from Terminal. Send a message to resume in Structured mode.");
    flush();
    return id;
  }
  const s = load(p.id);
  if (method === "release") {
    if (s.active) throw new Error("Stop the agent before handing off to Terminal.");
    if (s.data.rev !== p.rev) throw new Error("Conversation changed. Review the latest reply before handing off.");
    if (!SAFE_SESSION_ID.test(String(s.data.remote ?? ""))) throw new Error("This session does not have a resumable provider ID yet.");
    s.disconnect();
    s.add("notice", "Handed off to Terminal.");
    flush();
    return { id: s.data.id, agent: s.data.agent, remote: s.data.remote, cwd: s.data.cwd, machine: s.data.machine ?? null, title: s.data.title };
  }
  if (method === "stop" && s.data.turn === p.turn) void s.stop();
  else if (method === "stop") throw new Error("The turn changed. Try Stop again.");
  else if (method === "answer") s.answer(p.request, p.answers !== undefined ? p.answers : p.allow);
  else if (method === "delete") {
    if (s.active) throw new Error("Stop the agent before removing this chat.");
    if (s.data.rev !== p.rev) throw new Error("Conversation changed. Review it before removing.");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("DELETE FROM chats WHERE id=?").run(p.id);
      db.prepare("DELETE FROM messages WHERE chat=?").run(p.id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    s.disconnect();
    dirty.delete(p.id);
    summaries.delete(p.id);
    chats.delete(p.id);
  } else throw new Error("Unknown action.");
  return true;
}
const token = randomUUID(), instance = randomUUID();
let last = Date.now();
const server = createServer(async (req, res) => {
  if (req.method !== "POST" || req.headers["x-chat-token"] !== token || req.headers.origin) {
    res.writeHead(403).end();
    return;
  }
  last = Date.now();
  res.setHeader("Content-Type", "application/json");
  try {
    if (req.url === "/health") return res.end(JSON.stringify({ ok: true, instance, protocol: 2 }));
    if (req.url !== "/rpc") throw new Error("Unknown route.");
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 600000) throw new Error("Request too large.");
    }
    const { method, params } = JSON.parse(body);
    res.end(JSON.stringify({ ok: true, result: await rpc(method, params) }));
  } catch (e) { res.end(JSON.stringify({ ok: false, error: { message: e.message } })); }
});
server.listen(0, "127.0.0.1", () => {
  writeFileSync(file + ".tmp", JSON.stringify({ port: server.address().port, token, instance, protocol: 2 }), { mode: 0o600 });
  renameSync(file + ".tmp", file);
});
function shutdown() {
  for (const s of chats.values()) s.disconnect("Helper stopped.");
  flush();
  unlinkSync(file);
  db.exec("DELETE FROM owner");
  db.close();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
setInterval(flush, 500);
setInterval(() => {
  let busy = false;
  for (const [id, s] of chats) {
    if (s.active) busy = true;
    else if (!dirty.has(id) && Date.now() - s.data.updated > 600000) {
      s.disconnect();
      chats.delete(id);
    }
  }
  if ((!busy && Date.now() - last > 600000) || (owner && !alive(owner))) shutdown();
}, 15000);
