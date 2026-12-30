// The index of the sessions of all machines (index.db, SQLite) and the marks of the person (marks.json).
// The index can be made again at any time. The marks cannot, so they are in a file of their own.
//
// marks.json = { version: 1, marks: { "<machine>|<agent>|<id>": { favorite?, name?, tags?, folder? } } }
// folder: where the person moved the session, because its own folder is gone.
// The machine is "" for this computer.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";

const VERSION = 2; // a new number makes the index again
const SCHEMA = `
  create table sessions (
    key text primary key, machine text not null, agent text not null, id text not null, account text, title text, first text,
    cwd text, branch text, model text, context integer, created integer, updated integer, headless integer not null,
    messages integer not null, deleted integer not null default 0, stamp text not null, texts text not null);
  create index by_date on sessions (updated desc);
  create virtual table words using fts5 (key unindexed, body, tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3');
  create table machines (name text primary key, read_at integer);
`;

export const keyOf = (machine, agent, id) => `${machine ?? ""}|${agent}|${id}`;

export function open(dir) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "index.db"));
  db.exec("pragma busy_timeout = 5000; pragma journal_mode = wal;");
  if (db.prepare("pragma user_version").get().user_version !== VERSION) {
    db.exec("begin immediate; drop table if exists sessions; drop table if exists words; drop table if exists machines;");
    db.exec(`${SCHEMA} pragma user_version = ${VERSION}; commit;`);
  }
  return db;
}

// ---- marks

export function loadMarks(dir) {
  const file = join(dir, "marks.json");
  if (!existsSync(file)) return {};
  const marks = JSON.parse(readFileSync(file, "utf8")).marks;
  if (!marks || typeof marks !== "object") throw new Error("The file of the favorites and tags is damaged (marks.json).");
  return marks;
}

const cleanTags = (tags) => [...new Set((tags ?? []).map((t) => String(t).replace(/\s+/g, " ").trim().slice(0, 40)).filter(Boolean))];

/** Changes the marks of 1 session. An empty mark leaves the file. */
export function setMark(dir, key, patch) {
  const marks = loadMarks(dir);
  const now = { ...marks[key], ...patch };
  const next = {};
  if (now.favorite === true) next.favorite = true;
  if (String(now.name ?? "").trim()) next.name = String(now.name).trim().slice(0, 120);
  const tags = cleanTags(now.tags);
  if (tags.length) next.tags = tags;
  if (String(now.folder ?? "").trim()) next.folder = String(now.folder).trim();
  if (Object.keys(next).length) marks[key] = next; else delete marks[key];
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "marks.json");
  writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, marks }, null, 1), "utf8");
  renameSync(`${file}.tmp`, file);
  return next;
}

/** The keys of the sessions that stay after the agent deleted them. A moved folder alone keeps nothing. */
export const keptKeys = (marks) => Object.keys(marks).filter((k) => marks[k].favorite || marks[k].name || marks[k].tags?.length);

// ---- index

/** What the index knows of a machine, for scan(): { "<agent>|<id>": stamp }. */
export function knownOf(db, machine) {
  const out = {};
  for (const r of db.prepare("select agent, id, stamp from sessions where machine = ? and deleted = 0").all(machine ?? "")) out[`${r.agent}|${r.id}`] = r.stamp;
  return out;
}

/**
 * Puts the answer of scan() for a machine into the index.
 * keep: the keys that stay when the agent deleted the session (marks and saved handoffs).
 */
export function store(db, machine, { sessions, keys, errors }, keep, now = Date.now()) {
  const m = machine ?? "";
  const insert = db.prepare(`insert or replace into sessions
    (key, machine, agent, id, account, title, first, cwd, branch, model, context, created, updated, headless, messages, deleted, stamp, texts)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`);
  const forget = db.prepare("delete from words where key = ?"), learn = db.prepare("insert into words (key, body) values (?, ?)");
  const text = (v) => (v == null || v === "" ? null : String(v)), number = (v) => (Number.isFinite(v) ? Math.round(v) : null);
  let removed = 0, deleted = 0;
  db.exec("begin immediate");
  try {
    for (const s of sessions) {
      const key = keyOf(m, s.agent, s.id);
      // A session without a message stays as a row, so it is not read again. The list leaves it out.
      const messages = s.texts.length || (s.headless && s.first ? 1 : 0);
      insert.run(key, m, s.agent, s.id, text(s.account), text(s.title), text(s.first), text(s.cwd), s.branch === "HEAD" ? null : text(s.branch), text(s.model),
        number(s.contextTokens), number(s.createdAt), number(s.updatedAt), s.headless ? 1 : 0, messages, s.stamp, JSON.stringify(s.texts));
      forget.run(key);
      if (s.texts.length) learn.run(key, s.texts.map((t) => t.text).join("\n"));
    }
    const there = new Set(keys);
    for (const r of db.prepare("select key, agent, id from sessions where machine = ? and deleted = 0").all(m)) {
      // An agent that could not be read did not delete its sessions.
      if (errors?.[r.agent] || there.has(`${r.agent}|${r.id}`)) continue;
      if (keep.has(r.key)) { db.prepare("update sessions set deleted = 1 where key = ?").run(r.key); deleted++; }
      else { db.prepare("delete from sessions where key = ?").run(r.key); forget.run(r.key); removed++; }
    }
    db.prepare("insert or replace into machines values (?, ?)").run(m, now);
    db.exec("commit");
  } catch (e) { db.exec("rollback"); throw e; }
  return { read: sessions.length, removed, deleted };
}

/** The words of a search as an FTS5 query: every word must be there, the last letters of a word can miss. */
export function ftsQuery(text) {
  return (String(text ?? "").match(/[\p{L}\p{N}_]+/gu) ?? []).map((w) => `"${w}"*`).join(" ");
}

/** Codex on Windows can write a folder as \\?\D:\repo. */
const plainFolder = (path) => path?.replace(/^\\\\\?\\(?=[A-Za-z]:)/, "") ?? null;

const plain = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * The sessions that fit, the newest first: { rows, total, agents, tags }.
 * filter = { text?, agent?, machine? (null: this computer, undefined: all), favorite?, tag?, headless?, handoff?, limit?, offset? }
 * marks: loadMarks(). handoffs: Map of "<machine>|<agent>|<id>" -> the number of saved handoffs.
 */
export function search(db, marks, handoffs, filter = {}) {
  const words = ftsQuery(filter.text);
  const hits = new Map();
  if (words) for (const r of db.prepare("select key, snippet(words, 1, char(1), char(2), '…', 14) hit from words where words match ?").all(words)) hits.set(r.key, r.hit);
  const wanted = plain(filter.text).split(/\s+/).filter(Boolean);
  const all = db.prepare("select key, machine, agent, id, account, title, first, cwd, branch, model, context, created, updated, headless, messages, deleted from sessions where messages > 0 order by updated desc").all();
  const out = [], agents = {}, tags = {};
  for (const r of all) {
    const mark = marks[r.key] ?? {};
    const row = {
      ...r, cwd: mark.folder ?? plainFolder(r.cwd), moved: Boolean(mark.folder), machine: r.machine || null, headless: Boolean(r.headless), deleted: Boolean(r.deleted),
      favorite: mark.favorite === true, name: mark.name ?? null, tags: mark.tags ?? [], handoffs: handoffs.get(r.key) ?? 0, hit: hits.get(r.key) ?? null,
    };
    if (row.headless && !filter.headless) continue;
    for (const tag of row.tags) tags[tag] = (tags[tag] ?? 0) + 1;
    if (filter.machine !== undefined && row.machine !== filter.machine) continue;
    if (filter.favorite && !row.favorite) continue;
    if (filter.handoff && !row.handoffs) continue;
    if (filter.tag && !row.tags.includes(filter.tag)) continue;
    if (wanted.length && !row.hit) {
      const facts = plain([row.name, row.title, row.first, row.cwd, row.branch, row.id, ...row.tags].join(" "));
      if (!wanted.every((w) => facts.includes(w))) continue;
    }
    agents[row.agent] = (agents[row.agent] ?? 0) + 1;
    if (filter.agent && row.agent !== filter.agent) continue;
    out.push(row);
  }
  const from = filter.offset ?? 0;
  return { rows: out.slice(from, from + (filter.limit ?? 60)), total: out.length, agents, tags };
}

/** The conversation of a session: [{ role, text }], or null. */
export function conversation(db, key) {
  const r = db.prepare("select texts from sessions where key = ?").get(key);
  return r ? JSON.parse(r.texts) : null;
}

/** The session in the shape that the handoff engine reads, from the texts of the index. */
export function exportSession(db, key) {
  const r = db.prepare("select * from sessions where key = ?").get(key);
  if (!r) throw new Error("This session is not in the index.");
  return {
    meta: { agent: r.agent, id: r.id, title: r.title ?? "", cwd: r.cwd ?? "", branch: r.branch ?? "", model: r.model ?? "", configDir: null, contextTokens: r.context, createdAt: r.created, updatedAt: r.updated, headless: Boolean(r.headless) },
    messages: JSON.parse(r.texts).map((t) => ({ role: t.role, text: t.text, toolUses: [] })),
  };
}
