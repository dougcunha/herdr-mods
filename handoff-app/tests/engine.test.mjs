import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { claudeUserText, readSession, uriFolder } from "../mods/handoff/engine/readers.mjs";
import { cutResult, fitWithoutScores, jevAsker, pruneWithJev } from "../mods/handoff/engine/jev.mjs";
import { parseReply, renderConversation, writerPrompt } from "../mods/handoff/engine/document.mjs";
import { run, writerArgs } from "../mods/handoff/engine/run.mjs";
import { add, drop, prune, setSaved } from "../mods/handoff/engine/store.mjs";

const ID = "11111111-2222-3333-4444-555555555555";

function home(t) {
  const dir = mkdtempSync(join(tmpdir(), "handoff-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function put(path, text) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); }
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join("\n");
function db(path, sql) { mkdirSync(dirname(path), { recursive: true }); const d = new DatabaseSync(path); d.exec(sql); return d; }

// ---- readers

test("Claude Code: joins one reply, leaves out injected text, starts after the last compaction", async (t) => {
  const h = home(t);
  const user = (content, more = {}) => ({ type: "user", message: { content }, cwd: "D:\\repo", gitBranch: "main", ...more });
  put(join(h, ".claude-work", "projects", "D--repo", `${ID}.jsonl`), jsonl([
    user("before the compaction"),
    { type: "system", subtype: "compact_boundary" },
    user("fix it <system-reminder>secret rule</system-reminder>"),
    user("skill body", { isMeta: true }),
    { type: "assistant", message: { id: "m1", content: [{ type: "text", text: "I look." }], usage: { input_tokens: 5, output_tokens: 1 } } },
    { type: "assistant", message: { id: "m1", model: "claude-x", content: [{ type: "tool_use", id: "c1", name: "Read", input: { p: "a" } }], usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 7 } } },
    user([{ type: "tool_result", tool_use_id: "c1", content: [{ type: "text", text: "file" }] }]),
    { type: "assistant", isSidechain: true, message: { id: "s", content: [{ type: "text", text: "sub-agent" }] } },
    { type: "assistant", message: { id: "m2", content: [{ type: "tool_use", id: "c2", name: "Bash", input: {} }] } },
    { type: "ai-title", aiTitle: "Fix the file" },
  ]) + "\n{\"type\":\"user\",\"mess");
  const s = await readSession({ agent: "claude", id: ID, home: h });
  assert.equal(s.meta.title, "Fix the file");
  assert.equal(s.meta.contextTokens, 107);
  assert.equal(s.meta.configDir, join(h, ".claude-work"));
  assert.deepEqual(s.messages, [
    { role: "user", text: "fix it", toolUses: [] },
    { role: "assistant", text: "I look.", toolUses: [{ tool_use_id: "c1", tool: "Read", input: { p: "a" } }] },
    { role: "user", text: "", toolUses: [], toolResults: [{ tool_use_id: "c1", text: "file", isError: false }] },
  ]);
});

test("Claude Code: a command keeps its words, a command without words goes", () => {
  assert.equal(claudeUserText("<command-name>/review</command-name><command-args>the login</command-args>"), "/review the login");
  assert.equal(claudeUserText("<command-name>/clear</command-name><command-args></command-args>"), "");
  assert.equal(claudeUserText("<task-notification>x</task-notification>"), "");
});

test("Codex: reads the thread, keeps only typed text, pairs calls", async (t) => {
  const h = home(t);
  const file = join(h, "rollout.jsonl");
  const item = (payload) => ({ type: "response_item", payload });
  put(file, jsonl([
    item({ type: "message", role: "user", content: [{ type: "input_text", text: "# AGENTS.md" }, { type: "input_text", text: "do it" }], internal_chat_message_metadata_passthrough: { content_item_kinds: ["agents_md.instructions", "user.text"] } }),
    item({ type: "message", role: "user", content: [{ type: "input_text", text: "<environment_context> x" }] }),
    item({ type: "message", role: "assistant", content: [{ type: "output_text", text: "Yes." }] }),
    item({ type: "custom_tool_call", call_id: "a", name: "exec", input: "ls" }),
    item({ type: "function_call", call_id: "b", name: "plan", arguments: "{\"n\":1}" }),
    item({ type: "custom_tool_call_output", call_id: "a", output: [{ type: "input_text", text: "one" }] }),
    item({ type: "function_call_output", call_id: "b", output: "two" }),
    { type: "event_msg", payload: { type: "token_count", info: { last_token_usage: { total_tokens: 42 } } } },
  ]));
  db(join(h, ".codex", "state_4.sqlite"), "create table threads (id text)").close();
  const d = db(join(h, ".codex", "state_5.sqlite"), "create table threads (id text, rollout_path text, name text, title text, cwd text, git_branch text, model text, updated_at integer)");
  d.prepare("insert into threads values (?, ?, null, 'T', 'D:\\repo', 'dev', 'gpt', 10)").run(ID, file);
  d.close();
  const s = await readSession({ agent: "codex", id: ID, home: h });
  assert.deepEqual([s.meta.title, s.meta.branch, s.meta.contextTokens, s.meta.updatedAt], ["T", "dev", 42, 10000]);
  assert.deepEqual(s.messages.map((m) => m.text), ["do it", "Yes.", "", ""]);
  assert.deepEqual(s.messages[1].toolUses.map((u) => u.input), [{ input: "ls" }, { n: 1 }]);
  assert.equal(s.messages[3].toolResults[0].text, "two");
});

test("Antigravity: takes the request of the person and gives the results to the calls in order", async (t) => {
  const h = home(t);
  const dir = join(h, ".gemini", "antigravity-cli");
  put(join(dir, "brain", ID, ".system_generated", "logs", "transcript_full.jsonl"), jsonl([
    { step_index: 0, type: "USER_INPUT", source: "USER_EXPLICIT", content: "<USER_REQUEST>\ngo\n</USER_REQUEST><META>x</META>" },
    { step_index: 1, type: "PLANNER_RESPONSE", source: "MODEL", input_tokens: 10, cache_read_tokens: 5, output_tokens: 1, tool_calls: [{ name: "a", args: {} }, { name: "b", args: {} }] },
    { step_index: 2, type: "GENERIC", source: "MODEL", status: "DONE", content: "ra" },
    { step_index: 3, type: "SYSTEM_MESSAGE", source: "SYSTEM", content: "noise" },
    { step_index: 4, type: "GENERIC", source: "MODEL", status: "ERROR", content: "rb" },
    { step_index: 5, type: "PLANNER_RESPONSE", source: "MODEL", content: "done" },
  ]));
  const d = db(join(dir, "conversation_summaries.db"), "create table conversation_summaries (conversation_id text, title text, workspace_uris text)");
  d.prepare("insert into conversation_summaries values (?, 'T', ?)").run(ID, '["file:///D:/my%20repo"]');
  d.close();
  const s = await readSession({ agent: "agy", id: ID, home: h });
  assert.equal(s.meta.cwd, "D:/my repo");
  assert.equal(s.meta.contextTokens, 16);
  assert.equal(s.messages[0].text, "go");
  assert.deepEqual(s.messages.flatMap((m) => m.toolResults ?? []).map((r) => [r.tool_use_id, r.text, r.isError]), [["s1_0", "ra", false], ["s1_1", "rb", true]]);
  assert.equal(s.messages.at(-1).text, "done");
  assert.equal(uriFolder("file:///home/me/repo"), "/home/me/repo");
});

test("OpenCode: reads both places of the content and starts at the kept message", async (t) => {
  const h = home(t);
  const id = "ses_abcdef12";
  const d = db(join(h, ".local", "share", "opencode", "opencode.db"), `
    create table session_v2 (id text, title text, directory text, model text, time_updated integer);
    create table session_message (id text, session_id text, type text, seq integer, data text);
    create table session_part (message_id text, session_id text, ordinal integer, data text);`);
  d.prepare("insert into session_v2 values (?, 'T', 'D:/repo', '{\"id\":\"m\"}', 9)").run(id);
  const add = (mid, type, seq, data) => d.prepare("insert into session_message values (?, ?, ?, ?, ?)").run(mid, id, type, seq, JSON.stringify(data));
  add("m1", "user", 1, { text: "old" });
  add("m2", "user", 2, { text: "<bot-developer-instructions>\nYou are…\n</bot-developer-instructions>\nkept" });
  add("m3", "compaction", 3, { status: "completed", summary: "S", metadata: { keepID: "m2" } });
  add("m4", "assistant", 4, { content: [{ type: "tool", id: "c", name: "x", state: { status: "error", input: {}, error: { message: "bad" } } }], tokens: { input: 1, output: 2, cache: { read: 3 } } });
  add("m5", "assistant", 5, { content: [] });
  d.prepare("insert into session_part values ('m5', ?, 0, ?)").run(id, JSON.stringify({ type: "text", text: "from a part" }));
  d.close();
  const s = await readSession({ agent: "opencode", id, home: h });
  assert.deepEqual(s.messages.map((m) => m.text), ["Summary of the older messages:\nS", "kept", "", "", "from a part"]);
  assert.deepEqual(s.messages[3].toolResults, [{ tool_use_id: "c", text: "bad", isError: true }]);
  assert.equal(s.meta.contextTokens, 6);
});

test("an id that could be a path is refused, and a missing session has a clear message", async (t) => {
  await assert.rejects(readSession({ agent: "claude", id: "../../secret", home: home(t) }), /not valid/);
  await assert.rejects(readSession({ agent: "opencode", id: ID, home: home(t) }), /has no session/);
});

// ---- Jev

/** A conversation with n calls; every result has `size` characters. */
function talk(n, size) {
  const messages = [{ role: "user", text: "start", toolUses: [] }];
  for (let i = 1; i <= n; i++) {
    messages.push({ role: "assistant", text: `step ${i}`, toolUses: [{ tool_use_id: `u${i}`, tool: "Read", input: { i } }] });
    messages.push({ role: "user", text: "", toolUses: [], toolResults: [{ tool_use_id: `u${i}`, text: `${i} `.repeat(size / 2), isError: false }] });
  }
  messages.push({ role: "assistant", text: "end", toolUses: [] });
  return messages;
}
/** A fake Jev: scoreOf(kind, number of the call). */
const fake = (scoreOf) => async (_state, questions) => Object.fromEntries(Object.keys(questions).map((k) => { const [, kind, n] = k.match(/^(call|result)_t(\d+)$/); return [k, { noul: scoreOf(kind, Number(n)) }]; }));
const resultOf = (messages, id) => messages.flatMap((m) => m.toolResults ?? []).find((r) => r.tool_use_id === id)?.text;

test("Jev: a low score leaves 1 line of the call, a call score keeps a cut result, a result score keeps all", async () => {
  const messages = talk(5, 2000);
  const r = await pruneWithJev(messages, fake((kind, n) => (n === 1 ? 0 : n === 2 ? (kind === "call" ? 0.9 : 0.1) : 0.9)), { preserveRecent: 1 });
  assert.equal(resultOf(r.messages, "u1"), undefined);
  assert.match(resultOf(r.messages, "u2"), /characters cut/);
  assert.equal(resultOf(r.messages, "u3").length, resultOf(messages, "u3").length);
  assert.deepEqual([r.stats.lines, r.stats.keptCut, r.stats.keptFull, r.stats.dropped], [1, 1, 3, 0]);
  assert.equal(r.messages.filter((m) => m.role === "assistant" && m.text).length, 6, "every text stays");
});

test("Jev: the size limit keeps the best scores", async () => {
  const r = await pruneWithJev(talk(20, 4000), fake((_k, n) => (n === 4 ? 0.99 : 0.6)), { preserveRecent: 1, maxTokens: 6000 });
  assert.ok(r.stats.tokens <= 6000, String(r.stats.tokens));
  assert.doesNotMatch(resultOf(r.messages, "u4"), /characters cut/);
  assert.equal(r.stats.overLimit, false);
});

test("Jev: when the text alone is over the limit, all the text stays and the stats say so", async () => {
  const r = await pruneWithJev(talk(5, 2000), fake(() => 1), { maxTokens: 10 });
  assert.equal(r.stats.overLimit, true);
  assert.equal(r.stats.dropped, 5);
  assert.equal(r.messages.filter((m) => m.text).length, 7);
});

test("Jev: when all the scores are low, the document still says which files changed", async () => {
  const messages = talk(3, 2000);
  messages[1].toolUses[0] = { tool_use_id: "u1", tool: "Edit", input: { new_string: "x".repeat(5000), file_path: "D:/repo/a.js" } };
  messages[2].toolResults[0].isError = true;
  const r = await pruneWithJev(messages, fake(() => 0.02), { preserveRecent: 1 });
  const text = renderConversation(r.messages);
  assert.match(text, /- Edit \(error\): `file_path=D:\/repo\/a\.js new_string=x+…`/);
  assert.ok(text.length < 1000, "no result and no long input");
});

test("Jev: no call to judge means no request", async () => {
  const r = await pruneWithJev([{ role: "user", text: "hi", toolUses: [] }], () => assert.fail("asked"));
  assert.equal(r.stats.requests, 0);
});

test("Jev: a missing score is an error, not a guess", async () => {
  await assert.rejects(pruneWithJev(talk(5, 100), async () => ({}), { preserveRecent: 1 }), /no score/);
});

test("the Jev client tries again once when Jev is busy, and never shows the key", async () => {
  const answers = [{ status: 429, body: "busy" }, { status: 200, body: '{"answers":{"a":{"noul":1}}}' }];
  let n = 0;
  const fetcher = async () => { const a = answers[n++]; return { ok: a.status === 200, status: a.status, text: async () => a.body }; };
  assert.deepEqual(await jevAsker({ url: "u", key: "k", fetcher, waitMs: 1 })("s", {}), { a: { noul: 1 } });
  const refused = jevAsker({ url: "u", key: "SECRET", fetcher: async () => ({ ok: false, status: 401, text: async () => "no" }) });
  await assert.rejects(refused("s", {}), (e) => /401/.test(e.message) && !e.message.includes("SECRET"));
  assert.throws(() => jevAsker({ url: "u", key: "" }), /empty/);
});

test("the test of the settings sends 1 small request and names what is missing", async (t) => {
  await assert.rejects(run("test", {}), /Choose a Jev provider/);
  await assert.rejects(run("test", { "handoff.jev": "custom" }), /address/);
  const values = { "handoff.jev": "custom", "handoff.jevUrl": "", "handoff.jevKeyEnv": "HANDOFF_TEST_KEY", "handoff.jevModel": "m" };
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    requests.push({ key: req.headers.authorization, ...JSON.parse(body) });
    res.statusCode = req.headers.authorization === "Bearer good" ? 200 : 401;
    res.end(JSON.stringify({ answers: Object.fromEntries(Object.keys(requests.at(-1).questions).map((q) => [q, { noul: 0.5 }])) }));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.close(); delete process.env.HANDOFF_TEST_KEY; });
  values["handoff.jevUrl"] = `http://127.0.0.1:${server.address().port}/`;
  await assert.rejects(run("test", values), /HANDOFF_TEST_KEY is empty/);
  process.env.HANDOFF_TEST_KEY = "good";
  assert.match((await run("test", values)).text, /Custom answered in [\d.]+ s with m and HANDOFF_TEST_KEY/);
  assert.equal(requests.length, 1);
  assert.equal(Object.keys(requests[0].questions).length, 2);
  process.env.HANDOFF_TEST_KEY = "bad";
  await assert.rejects(run("test", values), /401/);
});

test("a short result is never cut", () => {
  assert.equal(cutResult("x".repeat(400), 300).length, 400);
  assert.match(cutResult("x".repeat(500), 300), /200 characters cut/);
});

// ---- document

test("the document puts a result under its call and its fence holds backticks", () => {
  const text = renderConversation([
    { role: "assistant", text: "", toolUses: [{ tool_use_id: "a", tool: "Read", input: {} }] },
    { role: "user", text: "", toolUses: [], toolResults: [{ tool_use_id: "a", text: "```js\n1\n```", isError: true }] },
  ]);
  assert.match(text, /## Agent\n\n\*\*Tool: Read\*\*\n\nResult \(error\):\n````\n```js/);
  assert.doesNotMatch(text, /## Person/);
});

test("the writer prompt holds the conversation, and only a marked reply is a handoff", () => {
  const p = writerPrompt({ agent: "codex", id: ID }, [{ role: "user", text: "hello", toolUses: [] }]);
  assert.match(p, /<conversation>[\s\S]*hello[\s\S]*<\/conversation>/);
  assert.equal(parseReply("Sure. <handoff>\n## Goal\n</handoff> bye"), "## Goal");
  assert.equal(parseReply("I cannot do that."), null);
});

test("the writer gets the newest results complete when not all fit", () => {
  const kept = fitWithoutScores(talk(20, 4000), 6000);
  assert.doesNotMatch(resultOf(kept, "u20"), /characters cut/);
  assert.match(resultOf(kept, "u1"), /characters cut/);
});

test("the headless writers cannot use tools or change files", () => {
  assert.ok(writerArgs({ agent: "codex" }).join(" ").includes("-s read-only"));
  const claude = writerArgs({ agent: "claude", model: "haiku" });
  assert.equal(claude[claude.indexOf("--tools") + 1], "");
  assert.deepEqual(claude.slice(-2), ["--model", "haiku"]);
});

test("make refuses an unknown mode and writes nothing", async (t) => {
  const h = home(t), sessionFile = join(h, "s.json"), dir = join(h, "data");
  put(sessionFile, JSON.stringify({ meta: { agent: "codex", id: ID }, messages: talk(1, 10) }));
  await assert.rejects(run("make", { mode: "other", sessionFile, dir }), /Unknown mode/);
  assert.throws(() => readFileSync(join(dir, "index.json")));
  assert.throws(() => readFileSync(sessionFile), "the temporary conversation is gone");
});

test("make with Jev writes the document and the index, without a key it writes nothing", async (t) => {
  const h = home(t), sessionFile = join(h, "s.json"), dir = join(h, "data");
  const session = JSON.stringify({ meta: { agent: "codex", id: ID, title: "T", cwd: "D:/repo", updatedAt: 5 }, messages: [{ role: "user", text: "hi", toolUses: [] }] });
  put(sessionFile, session);
  const request = { mode: "jev", sessionFile, dir, machine: "ubuntu", jev: { url: "http://127.0.0.1:9", keyEnv: "HANDOFF_TEST_KEY" } };
  await assert.rejects(run("make", request), /empty/);
  assert.deepEqual((await run("list", { dir })).items, []);
  process.env.HANDOFF_TEST_KEY = "x";
  t.after(() => { delete process.env.HANDOFF_TEST_KEY; });
  put(sessionFile, session);
  const { item } = await run("make", request); // no tool call: no request to the server
  assert.deepEqual([item.machine, item.mode, item.saved, item.sourceUpdatedAt], ["ubuntu", "jev", false, 5]);
  assert.match(readFileSync(item.file, "utf8"), /- Machine: ubuntu[\s\S]*## Person\n\nhi/);
});

test("a session from a file of Session Hub gives its facts, and the file stays", async (t) => {
  const h = home(t), sessionFile = join(h, "s.json");
  put(sessionFile, JSON.stringify({ meta: { agent: "codex", id: ID, title: "T" }, messages: [{ role: "user", text: "hi", toolUses: [] }] }));
  const info = await run("info", { sessionFile, keepFile: true });
  assert.deepEqual([info.meta.title, info.messages], ["T", 1]);
  assert.ok(readFileSync(sessionFile, "utf8"));
});

// ---- store

test("an old handoff goes, a saved one stays, and a damaged index is not overwritten", (t) => {
  const dir = home(t), day = 86400000;
  const facts = { agent: "claude", session: ID };
  const old = add(dir, "old", facts, 1000), kept = add(dir, "kept", facts, 2000);
  setSaved(dir, kept.id, true);
  const fresh = add(dir, "fresh", facts, 31 * day);
  assert.deepEqual(prune(dir, 31 * day + 3000).map((i) => i.id), [fresh.id, kept.id]);
  assert.throws(() => readFileSync(old.file));
  assert.equal(readFileSync(kept.file, "utf8"), "kept");
  drop(dir, kept.id);
  assert.throws(() => readFileSync(kept.file));
  put(join(dir, "index.json"), "{");
  assert.throws(() => add(dir, "x", facts));
  assert.equal(readFileSync(join(dir, "index.json"), "utf8"), "{");
});

test("drop never leaves the folder of the handoffs", (t) => {
  const h = home(t), dir = join(h, "data");
  put(join(h, "precious", "a.txt"), "a");
  add(dir, "x", { agent: "claude" });
  drop(dir, "../precious");
  assert.equal(readFileSync(join(h, "precious", "a.txt"), "utf8"), "a");
});
