import test from "node:test";
import assert from "node:assert/strict";
import { canSend, cardActions, commands, provider, updateCommands } from "../mods/agent-wall/commands.js";
import { sendReply } from "../mods/agent-wall/reply.js";

test("exit is the editable default for every provider", () => {
  for (const id of ["codex", "claude-code", undefined]) {
    assert.deepEqual(commands(null, id).menu, ["/exit"]);
    assert.deepEqual(commands(updateCommands(null, id, "", ""), id).menu, []);
  }
});

test("editing Codex keeps Claude commands separate and merges duplicates in order", () => {
  const claude = provider({ program: { key: "claude" } });
  assert.equal(claude, provider({ app: "claude-code" }));
  const first = updateCommands(null, claude, "/exit", "/jev-handoff");
  const config = updateCommands(first, "codex", " /exit\r\n\n/help\n/help", "/help\n$sdd-orquestrar-fluxo");
  assert.deepEqual(commands(config, claude).menu, ["/exit", "/help", "/jev-handoff"]);
  assert.deepEqual(commands(config, "codex").menu, ["/exit", "/help", "$sdd-orquestrar-fluxo"]);
  assert.deepEqual(commands(config, "pi").menu, ["/exit", "/help"]);
});

test("only the original available agent can receive a command", () => {
  const target = { address: "remote/t5", id: "codex" };
  const agent = { address: target.address, app: "codex", status: "idle" };
  assert.ok(canSend(target, [agent], []));
  assert.ok(!canSend(target, [], []));
  assert.ok(!canSend(target, [agent], [target.address]));
  for (const change of [{ address: "t5" }, { app: "claude-code" }, { status: "blocked" }, { offline: true }]) {
    assert.ok(!canSend(target, [{ ...agent, ...change }], []));
  }
});

test("a provider can override a global name and keep both entries editable", () => {
  const config = updateCommands(null, "codex", "[Exit agent] /exit\n/help", "[Close Codex] /exit");
  const current = commands(config, "codex");
  assert.deepEqual(current.menu, ["/exit", "/help"]);
  assert.equal(current.labels.get("/exit"), "Close Codex");
  assert.equal(current.labels.get("/help"), "/help");
  assert.equal(commands(config, "claude-code").labels.get("/exit"), "Exit agent");
  assert.deepEqual(current.global, ["[Exit agent] /exit", "/help"]);
  assert.deepEqual(current.local, ["[Close Codex] /exit"]);
  assert.deepEqual(updateCommands(config, "codex", current.global.join("\n"), current.local.join("\n")), config);
});

test("only the command reaches hc as one literal argument", async () => {
  const config = updateCommands(null, "codex", "", "[Start flow] $sdd-orquestrar-fluxo my project");
  const { menu, labels } = commands(config, "codex");
  assert.equal(labels.get(menu[0]), "Start flow");
  const exec = async (name, args) => {
    assert.equal(name, "hc");
    assert.deepEqual(args, ["send", "remote/t5", "--", "$sdd-orquestrar-fluxo my project"]);
    return { code: 0 };
  };
  assert.equal(await sendReply(exec, "remote/t5", menu[0]), null);
});

test("header and menu share the action order, including idle and hidden cards", () => {
  const a = { status: "idle", tab: "tab", pane: "pane" };
  const options = { rename: true, duplicate: true };
  const actions = cardActions(a, options);
  assert.deepEqual(actions.map((item) => item.id), ["reply", "rename", "clone", "pin", "hide", "expand"]);
  assert.equal(actions.at(-1).label, "Show the last lines");
  assert.equal(cardActions(a, { expanded: true }).at(-1).label, "Show less");
  assert.deepEqual(cardActions(a, { ...options, hidden: true }).map((item) => item.id), ["restore"]);
  assert.deepEqual(cardActions({ ...a, asks: true }, {}).map((item) => item.id), ["reply", "pin", "hide"]);
});

test("actions follow the agent state and available integrations", () => {
  const a = { status: "waiting", wait: { turn: 5 }, tab: "tab", pane: "pane", pinned: true };
  assert.deepEqual(cardActions(a, {}).map((item) => item.label), ["Not waiting", "Unpin", "Hide this agent"]);
  assert.deepEqual(cardActions({ status: "blocked", sub: true }, {}).map((item) => item.id), ["hide"]);
  assert.deepEqual(cardActions({ status: "idle", offline: true }, {}).map((item) => item.id), ["pin", "hide", "expand"]);
});
