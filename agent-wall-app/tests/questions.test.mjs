// Run with node --test agent-wall-app/tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { QuestionTracker, answerText, sendAnswers, sessionOf, dismiss, visible } from "../mods/agent-wall/questions.js";
import { lastAnswer } from "../mods/agent-wall/engine/last.mjs";
import { findQuestions, readReply, askJev } from "../mods/agent-wall/engine/find.mjs";
import { sections, wallCards } from "../mods/agent-wall/wall.js";

const ID = "0b9f7a52-1111-4222-8333-444455556666";
const store = (path, rows) => {
  const home = mkdtempSync(join(tmpdir(), "wall-")), file = join(home, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return home;
};
const claude = (rows, chunk) => lastAnswer({ agent: "claude", id: ID, home: store(`.claude-work/projects/-x/${ID}.jsonl`, rows), chunk });
const codex = (rows) => lastAnswer({ agent: "codex", id: ID, home: store(`.codex/sessions/2026/12/26/rollout-1-${ID}.jsonl`, rows) });
const user = (content, more = {}) => ({ type: "user", message: { content }, ...more });
const says = (id, ...content) => ({ type: "assistant", message: { id, content } });
const text = (t) => ({ type: "text", text: t }), tool = { type: "tool_use", id: "x", name: "Bash", input: {} };

test("last answer of Claude Code: all the text blocks of the last message", () => {
  const rows = [user("hi"), says("m1", text("Looking."), tool), user([{ type: "tool_result", tool_use_id: "x", content: "ok" }]),
    says("m2", { type: "thinking", thinking: "" }), says("m2", text("Done é.")), says("m2", text("Commit it?")), { type: "system", subtype: "turn_duration" }];
  assert.deepEqual(claude(rows), { key: "m2", text: "Done é.\nCommit it?" });
  assert.deepEqual(claude(rows, 7), { key: "m2", text: "Done é.\nCommit it?" }); // lines and letters cut between 2 reads
  assert.equal(claude([...rows, user("<command-name>/cost</command-name>"), user("<local-command-stdout>1</local-command-stdout>")]).key, "m2");
  assert.equal(claude([...rows, { ...says("s1", text("sub")), isSidechain: true }]).key, "m2");
});

test("last answer of Claude Code: nothing while a turn runs or after an error", () => {
  assert.equal(claude([says("m1", text("Commit it?")), user("yes")]), null);
  assert.equal(claude([user("a"), says("m1", text("Now I run it.")), says("m1", tool)]), null);
  assert.equal(claude([user("a"), { ...says("e", text("API Error")), isApiErrorMessage: true }]), null);
  assert.equal(lastAnswer({ agent: "claude", id: ID, home: mkdtempSync(join(tmpdir(), "wall-")) }), null);
  assert.throws(() => lastAnswer({ agent: "claude", id: "../../x" }));
});

test("last answer of Codex: the message of the finished turn", () => {
  const event = (type, more = {}) => ({ type: "event_msg", payload: { type, ...more } });
  const rows = [event("task_started"), event("task_complete", { turn_id: "t1", last_agent_message: "Push it?" }), event("token_count")];
  assert.deepEqual(codex(rows), { key: "t1", text: "Push it?" });
  assert.equal(codex([...rows, event("task_started")]), null);
  assert.equal(codex([...rows, event("turn_aborted")]), null);
});

test("agy: read only the completed final response, including a confirmation before a list", () => {
  const labels = { "resume.agent": "agy", "resume.session": ID };
  assert.deepEqual(sessionOf("antigravity", { address: "t1", labels }), { agent: "agy", id: ID, machine: null });
  const content = "Does this design match what you want? If confirmed, I will write:\n- glossary.md\n- design.md";
  const row = { type: "PLANNER_RESPONSE", status: "DONE", response_id: "r1", step_index: 33, content, thinking: "Private" };
  const read = (rows, name = "transcript_full") => lastAnswer({ agent: "agy", id: ID, chunk: 42,
    home: store(`.gemini/antigravity-cli/brain/${ID}/.system_generated/logs/${name}.jsonl`, rows) });
  const expected = { key: `agy:${ID}:33:r1`, text: content };
  assert.deepEqual(read([row]), expected);
  assert.deepEqual(read([row], "transcript"), expected);
  for (const next of [{ type: "USER_INPUT" }, { type: "GENERIC" }, { ...row, status: "RUNNING" },
    { ...row, tool_calls: [{}] }, { ...row, content: "" }]) assert.equal(read([row, next]), null);
});

test("reply of the model: only questions that the answer holds, without half choices", () => {
  const answer = "All good. **Do you want me to push `main`?**";
  const reply = (q) => readReply(`Here:\n\`\`\`json\n${JSON.stringify({ questions: [q] })}\n\`\`\``, answer);
  const q = { quote: "Do you want me to push main?", question: "Push  main\nnow?", options: ["Yes", "No"] };
  assert.deepEqual(reply(q).questions, [{ question: "Push main now?", options: ["Yes", "No"] }]);
  assert.deepEqual(reply({ ...q, quote: "Delete the repository?" }).questions, []);
  assert.deepEqual(reply({ ...q, several: true }).questions[0].options, []);
  assert.deepEqual(reply({ ...q, options: ["Yes"] }).questions[0].options, []);
  assert.deepEqual(reply({ ...q, options: ["Yes", "x".repeat(300)] }).questions[0].options, []);
  assert.throws(() => readReply("Sorry, no.", answer));
});

test("Jev filters, and the model decides when Jev is not sure or fails", async () => {
  let runs = 0;
  const model = async () => { runs++; return '{"questions":[]}'; };
  await findQuestions("x", { jev: async () => 0.03, model });
  assert.equal(runs, 0);
  await findQuestions("x", { jev: async () => 0.3, model });
  await findQuestions("x", { jev: async () => { throw new Error("busy"); }, model });
  await findQuestions("x", { jev: null, model });
  assert.equal(runs, 3);
});

test("Jev checks both signals in one request and falls back when one is missing", async () => {
  const score = (answers) => askJev({}, "Please restart.", { fetcher: async (_, request) => {
    assert.deepEqual(Object.keys(JSON.parse(request.body).questions).sort(), ["actions", "asks"]);
    return { ok: true, text: async () => JSON.stringify({ answers }) };
  } });
  assert.equal(await score({ asks: { noul: 0 }, actions: { noul: 0.9 } }), 0.9);
  assert.equal(await score({ asks: { noul: 1 }, actions: { noul: 0 } }), 1);
  await assert.rejects(score({ asks: { noul: 0 } }));
});

test("a low score cannot suppress explicit requests, and only original actions survive", async () => {
  for (const action of ["Please restart the app.", "Falta validar o login.", "Check this?"]) {
    const model = async () => JSON.stringify({ questions: [], actions: [action, action, "Delete it.", null] });
    assert.deepEqual(await findQuestions(action, { jev: async () => 0, model }), { questions: [], actions: [action] });
  }
  assert.deepEqual(readReply('{"actions":["Run tool --force"]}', "Run tool force").actions, []);
});

test("OK hides actions for one turn without changing picks or sending them in a reply", async () => {
  const question = { question: "Push?", quote: "Push?", options: ["Yes", "No"] };
  const actions = ["Restart the app.", "Check the login."];
  const result = readReply(JSON.stringify({ questions: [question], actions }), "Push? " + actions.join(" "));
  const tracker = new QuestionTracker(async ({ id }) => ({ key: id, ...result, questions: id === "only" ? [] : result.questions }));
  const sync = (id) => tracker.sync([{ address: "t", id, agent: "codex", turn: 1 }], () => {});
  await sync("only");
  const only = tracker.get("t");
  assert.deepEqual(only.actions, actions);
  const closed = { t: dismiss(only, null, "actions") };
  assert.equal(tracker.get("t", closed), null);
  await sync("both");
  const entry = tracker.get("t", closed);
  entry.picks[0] = 1;
  closed.t = dismiss(entry, closed.t, "actions");
  assert.equal(visible(entry, closed.t, "actions"), false);
  assert.equal(visible(entry, closed.t, "questions"), true);
  assert.equal(tracker.get("t", closed).picks[0], 1);
  assert.equal(answerText(entry.questions, ["No"]), "Push?\n→ No");
  assert.equal(visible(entry, dismiss(entry, null, "questions"), "actions"), true);
  closed.t = dismiss(entry, closed.t, "questions");
  assert.equal(tracker.get("t", closed), null);
});

test("session: only a known agent with its own label, and its machine", () => {
  const labels = { "resume.agent": "claude", "resume.session": ID };
  assert.deepEqual(sessionOf("claude-code", { address: "t1", labels }), { agent: "claude", id: ID, machine: null });
  assert.equal(sessionOf("codex", { address: "t1", labels }), null); // the label of the agent before this one
  assert.deepEqual(sessionOf("claude-code", { address: "pc/t1", labels }), { agent: "claude", id: ID, machine: "pc" });
  assert.equal(sessionOf("claude-code", { address: "t1" }), null);
  assert.equal(sessionOf("claude-code", undefined), null);
});

test("tracker: 1 look for each turn, 2 at once, and a closed answer stays closed", async () => {
  let now = 0, running = 0, most = 0;
  const seen = [];
  const tracker = new QuestionTracker(async ({ id }) => {
    seen.push(id); most = Math.max(most, ++running);
    await new Promise((r) => setImmediate(r));
    running--;
    if (id === "bad") throw new Error("no model");
    return { key: `k-${id}`, questions: id === "none" ? [] : [{ question: "Q?", options: ["Yes", "No"] }] };
  }, () => now);
  const agent = (id, turn = 1) => ({ address: id, agent: "claude", id, turn });
  const list = [agent("a"), agent("none"), agent("bad"), agent("c")], log = console.log;
  console.log = () => {};
  await tracker.sync(list, () => {});
  assert.deepEqual([seen.join(" "), most], ["a none bad c", 2]);
  assert.ok(tracker.get("a"));
  assert.equal(tracker.get("a", { a: "k-a" }), null);
  assert.equal(tracker.get("none"), null);
  await tracker.sync(list, () => {});
  assert.equal(seen.length, 4);
  now = 61000; await tracker.sync(list, () => {}); // the failed one, once more
  now = 200000; await tracker.sync(list, () => {});
  assert.equal(seen.join(" "), "a none bad c bad");
  await tracker.sync([agent("a", 2)], () => {}); // a new turn; the others work again
  console.log = log;
  assert.equal(seen.length, 6);
  assert.equal(tracker.get("c"), null);
});

test("answer: the words of the card, and no command of the agent at the start", () => {
  const q = (question) => ({ question, options: ["Yes", "No"] });
  assert.equal(answerText([q("Push it?")], ["Yes"]), "Push it?\n→ Yes");
  assert.equal(answerText([q("/clear the list?")], ["No"]), "clear the list?\n→ No");
  assert.equal(answerText([q("A?"), q("B?")], ["Yes"]), "1. A?\n→ Yes\n\n2. B?\n→ ");
});

test("send: only when the session did not go on", async () => {
  const entry = { agent: "claude", id: ID, key: "m2" }, sent = [];
  const go = (state, id, key) => sendAnswers({
    hc: async () => ({ code: 0, stdout: JSON.stringify({ status: { state }, labels: { "resume.session": id } }) }),
    last: async () => key, send: async (...args) => { sent.push(args); return null; },
  }, { address: "t1", entry, text: "x" });
  assert.match(await go("working", ID, "m2"), /went on/);
  assert.match(await go("blocked", ID, "m2"), /went on/);
  assert.match(await go("done", "other", "m2"), /went on/);
  assert.match(await go("done", ID, "m3"), /went on/);
  assert.match(await go("done", ID, null), /went on/);
  assert.equal(sent.length, 0);
  assert.equal(await go("idle", ID, "m2"), null);
  assert.deepEqual(sent, [["t1", "x"]]);
});

test("wall: an agent that asked comes after the blocked ones, also when it is idle", () => {
  const a = (address, status, more = {}) => ({ address, status, title: address, space_name: "", tab_name: "", ...more });
  const s = sections(wallCards([a("i", "idle"), a("d", "done"), a("q", "idle", { asks: true }), a("b", "blocked")], []));
  assert.equal(s.main.map((c) => c.a.address).join(" "), "b q d");
  assert.deepEqual([s.idle.length, s.idleTotal, s.need, s.asked], [1, 1, 1, 1]);
});

test("the Jev providers are the ones of handoff", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.equal(read("../mods/agent-wall/engine/providers.js"), read("../../handoff-app/mods/handoff/engine/providers.js"));
});

test("another machine: Node there reads the answer, and only its key comes to the mod", { skip: process.platform === "win32" }, () => {
  const home = store(`.claude/projects/-x/${ID}.jsonl`, [user("hi"), says("m9", text("Ção. Push it?"))]);
  // A stand-in for `hc exec -i --on pc --timeout 20 <program>`: it runs the program here, with another home.
  const bin = mkdtempSync(join(tmpdir(), "wall-bin-"));
  writeFileSync(join(bin, "hc"), `#!/bin/sh\n[ "$1 $2 $3 $4 $5" = "exec -i --on pc --timeout" ] || { echo "no machine $4" >&2; exit 1; }\nshift 6\nHOME='${home}' exec "$@"\n`, { mode: 0o755 });
  const run = (action, request) => JSON.parse(spawnSync(process.execPath, [fileURLToPath(new URL("../mods/agent-wall/engine/run.mjs", import.meta.url)), action, JSON.stringify(request)],
    { encoding: "utf8", env: { ...process.env, PATH: `${bin}${delimiter}${dirname(process.execPath)}${delimiter}${process.env.PATH}` } }).stdout);
  assert.deepEqual(run("last", { agent: "claude", id: ID, machine: "pc" }), { key: "m9" });
  assert.deepEqual(run("last", { agent: "claude", id: "not-there", machine: "pc" }), { key: null });
  assert.match(run("last", { agent: "claude", id: ID, machine: "vps" }).error, /vps gave no answer.*no machine vps/);
  assert.match(run("last", { agent: "claude", id: ID, machine: "--json" }).error, /not valid/);
});
