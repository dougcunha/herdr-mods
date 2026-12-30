import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { binding, canSubmit, find, groupTools, matchesTerminal, visible } from "../mods/agent-chat/binding.js";
import { sendCommand, withoutEnter } from "../mods/agent-chat/reply.js";
import { transcript } from "../mods/agent-chat/helper/transcript.mjs";
import { integrate } from "../layouts.mjs";

const focus = { terminal: "t2", agent: "pc/t7" };
const agents = [{ address: "t2", app: "codex", status: "working" }, { address: "pc/t7", app: "claude-code", status: "idle" }];
const labels = (agent, id) => ({ "resume.agent": agent, "resume.session": id });
const terms = [{ address: "t2", labels: labels("codex", "first1") }, { address: "pc/t7", labels: labels("claude", "second2") }];
const target = binding("agent", focus, agents, terms);
test("the board and active tab follow different terminals, including remote ones", () => {
  assert.equal(target.address, "pc/t7");
  assert.equal(target.machine, "pc");
  assert.equal(target.id, "second2");
  assert.equal(binding("tab", focus, agents, terms).id, "first1");
  assert.equal(binding("tab", { ...focus, shown: "pc/t7" }, agents, terms).id, "second2");
  assert.equal(binding("tab", {}, agents, terms), null);
  assert.equal(binding("agent", focus, agents, []).id, null);
  assert.equal(binding("agent", focus, agents, [{ ...terms[1], labels: labels("codex", "second2") }]).id, null);
});

test("reject a stale, blocked, reused or disconnected terminal", () => {
  const live = { ...terms[1], state: "live", status: { app: "claude-code", state: "idle" } };
  assert.ok(matchesTerminal(target, live));
  for (const patch of [{ address: "t2" }, { labels: labels("claude", "another") }, { state: "finished" },
    { status: { ...live.status, state: "blocked" } }, { status: null }]) {
    assert.equal(matchesTerminal(target, { ...live, ...patch }), false);
  }
  assert.ok(canSubmit(target, target));
  assert.ok(!canSubmit(target, null));
  assert.ok(!canSubmit(target, binding("tab", focus, agents, terms)));
  assert.ok(!canSubmit(target, { ...target, a: { ...target.a, status: "blocked" } }));
});

test("a native reply is sent once to the original address, never to a picker", async () => {
  const calls = [];
  const mock = async (_, args) => { calls.push(args); return { code: 0, stdout: '{"started":true}' }; };
  assert.equal(await sendCommand(mock, target.a, "hi\nthere"), null);
  assert.deepEqual(calls, [["send", "--json", "pc/t7", "--", "hi\nthere"]]);
  assert.match(await sendCommand(async () => ({ code: 0, stdout: '{"started":false}' }), target.a, "x"), /unconfirmed/);
  assert.match(await sendCommand(async (_, args) => {
    assert.equal(args[0], "read");
    return { code: 0, stdout: "enter select · esc back" };
  }, { ...agents[0], status: "idle" }, "test"), /asks/);
  assert.equal(withoutEnter("hi\nthere", 3, "hithere", ""), "hithere");
});

test("the chat groups tools, keeps results and pages back to the first message", () => {
  const messages = [{ role: "user", text: "question", toolUses: [] }, { role: "assistant", text: "reply",
    toolUses: ["a", "b"].map(tool => ({ tool, tool_use_id: tool, input: {} })) },
    { role: "user", text: "", toolUses: [], toolResults: [{ tool_use_id: "a", text: "result" }] }];
  const session = { messages, meta: {} };
  const page = transcript(session, null, 3);
  const items = groupTools(page.items);
  assert.equal(items.length, 2);
  assert.equal(items[1].tools[0].text, "result");
  assert.equal(items[1].tools[1].status, "pending");
  assert.equal(transcript(session, page.first).items[0].text, "question");
});

for (const [name, panels] of [["agent-wall", ["wall-detail"]], ["main-dock", ["main"]], ["kanban", ["detail", "tabs-view"]]]) {
  test(name + " keeps terminal content and has one switch for each panel", () => {
    const dir = name === "main-dock" ? "dock" : name;
    const tree = JSON.parse(readFileSync(new URL("../../" + dir + "-app/layouts/" + name + ".json", import.meta.url)));
    assert.deepEqual(integrate(structuredClone(tree), name), tree);
    for (const id of panels) {
      const panel = find(tree, id), stack = find(panel, id + "-view-mode");
      panel.hidden = false;
      assert.equal(find(panel, id + "-switch").content.props.stack, stack.id);
      assert.ok(visible(panel, stack.id + "-terminal"));
      assert.ok(!visible(panel, stack.id + "-chat"));
      stack.active = stack.id + "-chat";
      assert.ok(visible(panel, stack.active));
      assert.ok(!visible(panel, stack.id + "-terminal"));
      assert.equal(stack.children[1].content.mod, "agent-chat");
      panel.hidden = true;
      assert.ok(!visible(panel, stack.active));
    }
  });
}

test("the Agent Wall dialog and live panel use the same view switch", () => {
  const source = path => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.equal(source("../mods/agent-chat/view-switch.js"), source("../../agent-wall-app/mods/agent-wall/view-switch.js"));
  for (const mode of ["terminal", "chat"]) assert.match(source("../mods/agent-chat/view-" + mode + ".svg"), /<svg/);
});
