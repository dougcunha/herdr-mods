// The handoffs of this computer: <folder>/index.json and one folder for each document.
//   <folder>/<handoff id>/handoff.md
// Each document has its own folder, so an agent can get the permission to read that folder only.
//
// index.json = { version: 1, items: [{ id, file, agent, session, machine, title, cwd, mode, tokens,
//   createdAt, sourceUpdatedAt, saved }] }, the newest first. Session Hub reads this file too.
// A handoff that nobody saved goes 30 days after it was made.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

export const KEEP_MS = 30 * 86400000;
const SAFE_ID = /^\d{12}-[a-z]+-[0-9a-f]{6}$/;

export function newId(agent, now = Date.now()) {
  return `${new Date(now).toISOString().replace(/\D/g, "").slice(0, 12)}-${agent}-${randomBytes(3).toString("hex")}`;
}

export function load(dir) {
  const file = join(dir, "index.json");
  if (!existsSync(file)) return [];
  const items = JSON.parse(readFileSync(file, "utf8")).items;
  if (!Array.isArray(items)) throw new Error("The list of handoffs is damaged (index.json).");
  return items;
}

function save(dir, items) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "index.json");
  writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, items }, null, 1), "utf8");
  renameSync(`${file}.tmp`, file);
}

const removeDocument = (dir, id) => { if (SAFE_ID.test(id)) rmSync(join(dir, id), { recursive: true, force: true }); };

/** Writes a document and puts it into the index. Gives the new item. */
export function add(dir, text, facts, now = Date.now()) {
  const id = newId(facts.agent, now);
  const file = join(dir, id, "handoff.md");
  mkdirSync(join(dir, id), { recursive: true });
  writeFileSync(file, text, "utf8");
  const item = { id, file, saved: false, ...facts, createdAt: now };
  save(dir, [item, ...load(dir)]);
  return item;
}

/** The items after the old ones that nobody saved are gone. */
export function prune(dir, now = Date.now()) {
  const items = load(dir);
  const old = items.filter((i) => !i.saved && now - i.createdAt > KEEP_MS);
  if (!old.length) return items;
  for (const i of old) removeDocument(dir, i.id);
  const left = items.filter((i) => !old.includes(i));
  save(dir, left);
  return left;
}

/** Keeps a handoff (true), or lets it go after 30 days (false). */
export function setSaved(dir, id, saved) {
  const items = load(dir).map((i) => (i.id === id ? { ...i, saved: saved === true } : i));
  save(dir, items);
  return items;
}

/** Deletes a handoff and its document. */
export function drop(dir, id) {
  removeDocument(dir, id);
  const items = load(dir).filter((i) => i.id !== id);
  save(dir, items);
  return items;
}
