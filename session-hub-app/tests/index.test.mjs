import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { scan } from "../mods/session-hub/engine/scan.mjs";
import { ftsQuery, keptKeys, keyOf, knownOf, loadMarks, open, search, setMark, store } from "../mods/session-hub/engine/index.mjs";
import { run } from "../mods/session-hub/engine/hub.mjs";

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), "hub-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function put(path, text) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); }
const claudeFile = (home, id, account = ".claude") => join(home, account, "projects", "D--repo", `${id}.jsonl`);
const claude = (prompt, reply = "ok", entrypoint = "cli") => [
  { type: "user", entrypoint, timestamp: "2026-12-01T10:00:00Z", cwd: "D:\\repo", message: { content: prompt } },
  { type: "assistant", message: { id: "m", content: [{ type: "text", text: reply }, { type: "tool_use", id: "x", name: "Read", input: {} }], usage: { input_tokens: 9 } } },
  { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "x", content: "secretoutput" }] } },
].map((r) => JSON.stringify(r)).join("\n");

/** 1 session as scan() gives it. */
const row = (id, more = {}) => ({ agent: "claude", id, stamp: "1", account: "default", title: `T ${id}`, first: "f", cwd: "D:/repo", branch: "main", model: "m", contextTokens: 5, createdAt: 1, updatedAt: 100, headless: false, texts: [{ role: "user", text: "hello" }], ...more });
const answer = (sessions, more = {}) => ({ sessions, keys: sessions.map((s) => `${s.agent}|${s.id}`), errors: {}, ...more });
/** An open index. Windows does not delete an open database: the close comes before the cleanup of folder(). */
function index(t) {
  let db = null;
  t.after(() => db?.close());
  const dir = folder(t);
  db = open(dir);
  return { dir, db };
}
const NONE = new Set(), ids = (r) => r.rows.map((x) => x.id);

// ---- scan

test("scan reads only what changed and still names every session", async (t) => {
  const home = folder(t);
  put(claudeFile(home, "aaaaaaaa"), claude("first"));
  put(claudeFile(home, "bbbbbbbb", ".claude-work"), claude("second", "ok", "sdk-cli"));
  const one = await scan({ home });
  assert.deepEqual(one.sessions.map((s) => [s.id, s.account, s.headless, s.first, s.contextTokens]), [["aaaaaaaa", "default", false, "first", 9], ["bbbbbbbb", "work", true, "second", 9]]);
  assert.equal(one.sessions[0].createdAt, Date.parse("2026-12-01T10:00:00Z"));
  assert.ok(!JSON.stringify(one.sessions).includes("secretoutput"), "a tool result never enters the index");
  assert.ok(!("configDir" in one.sessions[0]));
  const known = Object.fromEntries(one.sessions.map((s) => [`claude|${s.id}`, s.stamp]));
  put(claudeFile(home, "aaaaaaaa"), claude("first, longer"));
  const two = await scan({ home, known });
  assert.deepEqual(two.sessions.map((s) => s.first), ["first, longer"]);
  assert.deepEqual(two.keys, ["claude|aaaaaaaa", "claude|bbbbbbbb"]);
});

test("scan: an agy session without a typed prompt is headless and is not read", async (t) => {
  const home = folder(t), dir = join(home, ".gemini", "antigravity-cli");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "conversation_summaries.db"));
  db.exec("create table conversation_summaries (conversation_id text, title text, preview text, step_count integer, last_modified_time text, workspace_uris text)");
  db.prepare("insert into conversation_summaries values ('robot-12345', '', 'do x', 3, '2026-12-01T00:00:00Z', '[\"file:///D:/repo\"]'), ('empty-12345', '', '', 0, '2026-12-01T00:00:00Z', '[]')").run();
  db.close();
  const r = await scan({ home });
  assert.deepEqual(r.sessions.map((s) => [s.id, s.headless, s.first, s.cwd, s.texts.length]), [["robot-12345", true, "do x", "D:/repo", 0]]);
});

test("scan: a store that cannot be read is an error of that agent only", async (t) => {
  const home = folder(t);
  put(claudeFile(home, "aaaaaaaa"), claude("x"));
  put(join(home, ".codex", "state_5.sqlite"), "this is not a database");
  const r = await scan({ home });
  assert.deepEqual(Object.keys(r.errors), ["codex"]);
  assert.equal(r.sessions.length, 1);
});

// ---- index

test("a deleted session goes, one with a mark stays as deleted, and it comes back when the agent has it again", (t) => {
  const { db } = index(t);
  store(db, null, answer([row("one"), row("two")]), NONE);
  const keep = new Set([keyOf(null, "claude", "two")]);
  assert.deepEqual(store(db, null, answer([]), keep), { read: 0, removed: 1, deleted: 1 });
  assert.deepEqual(search(db, {}, new Map()).rows.map((r) => [r.id, r.deleted]), [["two", true]]);
  assert.deepEqual(knownOf(db, null), {});
  store(db, null, answer([row("two")]), keep);
  assert.equal(search(db, {}, new Map()).rows[0].deleted, false);
});

test("an agent with an error does not lose its sessions, and a machine never touches another one", (t) => {
  const { db } = index(t);
  store(db, null, answer([row("here")]), NONE);
  store(db, "ubuntu", answer([row("there")]), NONE);
  store(db, "ubuntu", answer([], { errors: { claude: "locked" } }), NONE);
  assert.deepEqual(ids(search(db, {}, new Map())).sort(), ["here", "there"]);
  store(db, "ubuntu", answer([]), NONE);
  assert.deepEqual(ids(search(db, {}, new Map())), ["here"]);
});

test("search finds text without accents, the start of a word, facts and marks", (t) => {
  const { db } = index(t);
  store(db, null, answer([
    row("one", { texts: [{ role: "assistant", text: "A sessão usa compactação" }] }),
    row("two", { cwd: "D:/MyProjects/herdr-mods", updatedAt: 200 }),
  ]), NONE);
  const marks = { [keyOf(null, "claude", "one")]: { name: "Épico", tags: ["billing"] } };
  const find = (text) => ids(search(db, marks, new Map(), { text }));
  assert.deepEqual(find("sessao compact"), ["one"]);
  assert.deepEqual(find("herdr-mods"), ["two"]);
  assert.deepEqual(find("epico"), ["one"]);
  assert.deepEqual(find("bill"), ["one"]);
  assert.deepEqual(find("sessao herdr"), []);
  assert.match(search(db, marks, new Map(), { text: "sessao" }).rows[0].hit, /\u0001sessão\u0002/);
  assert.deepEqual(find('" OR *'), [], "the signs of FTS5 do nothing");
  assert.equal(ftsQuery('a-b "c"'), '"a"* "b"* "c"*');
});

test("the filters: headless is hidden, the counts of the agents ignore the agent filter", (t) => {
  const { db } = index(t);
  store(db, null, answer([row("one"), row("bot", { headless: true }), row("cod", { agent: "codex" }), row("empty", { texts: [] })]), NONE);
  const key = keyOf(null, "claude", "one"), f = (filter, marks = {}, handoffs = new Map()) => search(db, marks, handoffs, filter);
  assert.deepEqual(ids(f({})).sort(), ["cod", "one"]);
  assert.deepEqual(ids(f({ headless: true })).sort(), ["bot", "cod", "one"]);
  assert.deepEqual([ids(f({ agent: "codex" })), f({ agent: "codex" }).agents], [["cod"], { claude: 1, codex: 1 }]);
  assert.deepEqual(ids(f({ favorite: true }, { [key]: { favorite: true } })), ["one"]);
  assert.deepEqual(ids(f({ tag: "x" }, { [key]: { tags: ["x"] } })), ["one"]);
  assert.deepEqual(ids(f({ handoff: true }, {}, new Map([[key, 1]]))), ["one"]);
  assert.deepEqual(ids(f({ machine: "ubuntu" })), []);
  assert.deepEqual([f({ limit: 1 }).rows.length, f({ limit: 1 }).total], [1, 2]);
});

// ---- marks

test("a moved session shows its new folder, and the move alone does not keep a deleted session", async (t) => {
  const { dir, db } = index(t);
  store(db, null, answer([row("one"), row("two", { cwd: "\\\\?\\D:\\repo" })]), NONE);
  const key = keyOf(null, "claude", "one");
  setMark(dir, key, { folder: "D:/other" });
  const rows = Object.fromEntries(search(db, loadMarks(dir), new Map()).rows.map((r) => [r.id, [r.cwd, r.moved]]));
  assert.deepEqual(rows, { one: ["D:/other", true], two: ["D:\\repo", false] });
  assert.deepEqual(keptKeys(loadMarks(dir)), []);
  setMark(dir, key, { favorite: true });
  assert.equal(loadMarks(dir)[key].folder, "D:/other", "another mark keeps the folder");
  assert.deepEqual(keptKeys(loadMarks(dir)), [key]);
});

test("folder: only a folder that is there exists", async (t) => {
  const dir = folder(t);
  put(join(dir, "file"), "x");
  const exists = async (path) => (await run("folder", { dir, path })).exists;
  assert.deepEqual([await exists(dir), await exists(join(dir, "gone")), await exists(join(dir, "file"))], [true, false, false]);
});

test("marks: clean tags, an empty mark goes, and a damaged file is not overwritten", (t) => {
  const dir = folder(t);
  assert.deepEqual(setMark(dir, "k", { tags: [" a  b ", "a b", ""], favorite: true, name: " N " }), { favorite: true, name: "N", tags: ["a b"] });
  assert.deepEqual(setMark(dir, "k", { favorite: false }), { name: "N", tags: ["a b"] });
  setMark(dir, "k", { name: "", tags: [] });
  assert.deepEqual(loadMarks(dir), {});
  writeFileSync(join(dir, "marks.json"), "{");
  assert.throws(() => setMark(dir, "k", { favorite: true }));
  assert.equal(readFileSync(join(dir, "marks.json"), "utf8"), "{");
});

// ---- hub

test("the whole way: refresh, mark, delete in the agent, export the text for a handoff", async (t) => {
  const root = folder(t), home = join(root, "home"), dir = join(root, "data", "session-hub"), key = "|claude|aaaaaaaa";
  put(claudeFile(home, "aaaaaaaa"), claude("plan the export", "done"));
  put(claudeFile(home, "bbbbbbbb"), claude("other"));
  assert.equal((await run("refresh", { dir, machine: null, home })).read, 2);
  put(join(root, "data", "handoff", "index.json"), JSON.stringify({ items: [{ saved: true, machine: null, agent: "claude", session: "bbbbbbbb" }] }));
  await run("mark", { dir, key, patch: { favorite: true } });
  unlinkSync(claudeFile(home, "aaaaaaaa"));
  unlinkSync(claudeFile(home, "bbbbbbbb"));
  assert.deepEqual(await run("refresh", { dir, machine: null, home }), { read: 0, removed: 0, deleted: 2, errors: {} });
  assert.deepEqual((await run("text", { dir, key })).texts.map((m) => m.text), ["plan the export", "done"]);
  const { file } = await run("export", { dir, key });
  const session = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual([session.meta.agent, session.messages[1]], ["claude", { role: "assistant", text: "done", toolUses: [] }]);
});
