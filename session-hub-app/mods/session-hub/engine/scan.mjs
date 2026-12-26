// Finds the agent sessions of the machine where this file runs. This file and readers.mjs are all that
// goes to another machine: node scan.mjs <file with the request>
//   request = { known: { "<agent>|<id>": stamp } }     what the index has already
// It prints { sessions, keys, errors } as JSON:
//   sessions = the new and the changed ones: { agent, id, stamp, account, title, first, cwd, branch, model,
//              contextTokens, createdAt, updatedAt, headless, texts: [{ role, text }] }
//   keys     = every session that the machine has, for each agent that could be read
//   errors   = { agent: message } for an agent whose store could not be read

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { agyDir, claudeConfigDirs, codexStateDb, opencodeDb, readSession, uriFolder } from "./readers.mjs";

/** The stored text of 1 message. A pasted log does not make the index large. */
const MAX_TEXT = 20000;

async function rows(file, sql) {
  let sqlite;
  try { sqlite = await import("node:sqlite"); } catch { throw new Error("needs Node 22.5 or newer"); }
  const db = new sqlite.DatabaseSync(file, { readOnly: true });
  try { return db.prepare(sql).all(); } finally { db.close(); }
}

const accountOf = (configDir) => basename(configDir).replace(/^\.claude-?/, "") || "default";

// Each lister gives [{ id, stamp, account?, only? }]. only: the facts of a session that is not read in full.
const LISTERS = {
  claude(home) {
    const out = [];
    for (const dir of claudeConfigDirs(home)) {
      for (const p of readdirSync(join(dir, "projects"), { withFileTypes: true })) {
        if (!p.isDirectory()) continue;
        for (const f of readdirSync(join(dir, "projects", p.name))) {
          if (!f.endsWith(".jsonl")) continue;
          const s = statSync(join(dir, "projects", p.name, f));
          out.push({ id: f.slice(0, -6), stamp: `${Math.round(s.mtimeMs)}-${s.size}`, account: accountOf(dir) });
        }
      }
    }
    return out;
  },
  async codex(home) {
    const db = codexStateDb(home);
    if (!db) return [];
    return (await rows(db, "select * from threads")).filter((t) => existsSync(t.rollout_path)).map((t) => {
      const s = statSync(t.rollout_path);
      return { id: t.id, stamp: `${Math.round(s.mtimeMs)}-${s.size}-${t.name ?? ""}` };
    });
  },
  async agy(home) {
    const db = join(agyDir(home), "conversation_summaries.db"), history = join(agyDir(home), "history.jsonl");
    if (!existsSync(db)) return [];
    // agy has no mark for a session without a person, but it writes each typed prompt to history.jsonl.
    const typed = new Set((existsSync(history) ? readFileSync(history, "utf8").split("\n") : []).map((l) => l.match(/"conversationId":"([^"]+)"/)?.[1]).filter(Boolean));
    return (await rows(db, "select conversation_id id, title, preview, step_count steps, last_modified_time at, workspace_uris uris from conversation_summaries where step_count > 0")).map((c) => {
      const headless = !typed.has(c.id);
      let folder = "";
      try { folder = uriFolder(JSON.parse(c.uris)[0]); } catch { /* no folder */ }
      return {
        id: c.id, stamp: `${c.at}-${c.steps}-${headless}`,
        // There can be thousands of these, and nobody searches their text.
        only: headless ? { title: c.title, first: c.preview, cwd: folder, updatedAt: Date.parse(c.at) || null, headless: true } : null,
      };
    });
  },
  async opencode(home) {
    const db = opencodeDb(home);
    if (!existsSync(db)) return [];
    return (await rows(db, "select id, time_updated at from session_v2")).map((s) => ({ id: s.id, stamp: String(s.at) }));
  },
};

const cut = (text, n) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

export async function scan({ known = {}, home = homedir() } = {}) {
  const sessions = [], keys = [], errors = {};
  for (const [agent, list] of Object.entries(LISTERS)) {
    let found;
    try { found = await list(home); } catch (e) { errors[agent] = String(e?.message ?? e); continue; }
    for (const s of found) {
      const key = `${agent}|${s.id}`;
      keys.push(key);
      if (known[key] === s.stamp) continue;
      const base = { agent, id: s.id, stamp: s.stamp, account: s.account ?? null };
      if (s.only) { sessions.push({ ...base, ...s.only, first: cut(s.only.first ?? "", 300), texts: [] }); continue; }
      try {
        const { meta, messages } = await readSession({ agent, id: s.id, home, all: true });
        const texts = messages.filter((m) => m.text).map((m) => ({ role: m.role, text: cut(m.text, MAX_TEXT) }));
        const { configDir, ...facts } = meta;
        sessions.push({ ...base, ...facts, first: cut(texts.find((m) => m.role === "user")?.text.replace(/\s+/g, " ") ?? "", 300), texts });
      } catch { /* a session that was deleted a moment ago, or a damaged file: the next read tries again */ }
    }
  }
  return { sessions, keys, errors };
}

if (/[\\/]scan\.mjs$/.test(process.argv[1] ?? "")) {
  process.stdout.write(JSON.stringify(await scan(JSON.parse(readFileSync(process.argv[2], "utf8")))));
}
