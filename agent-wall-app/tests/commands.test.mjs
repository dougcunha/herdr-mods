import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardActions } from "../mods/agent-wall/actions.js";
import { canSend, commands, provider, updateCommands } from "../mods/agent-wall/commands.js";
import { sendCommand, sendReply } from "../mods/agent-wall/reply.js";

test("kanban and agent-cards hold the same menu files", () => {
  const source = (mod, file) => readFileSync(new URL(`../../${mod}-app/mods/${mod}/${file}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  for (const file of ["commands.js", "command-ui.js", "reply.js"]) {
    for (const mod of ["kanban", "agent-cards"]) assert.equal(source(mod, file), source("agent-wall", file), `${mod}/${file}`);
  }
});

test("a command never answers a Codex picker that is open between turns", async () => {
  const calls = [];
  const exec = (screen, code = 0) => async (_name, args) => { calls.push(args[0]); return { code, stdout: screen }; };
  const codex = { address: "t5", app: "codex", status: "idle" };
  assert.match(await sendCommand(exec("  Which one?\n› 1. A\n  2. B\n\n  enter select · esc back\n\n"), codex, "/exit"), /asks something/);
  assert.match(await sendCommand(exec("", 1), codex, "/exit"), /Cannot read/);
  assert.deepEqual(calls.splice(0), ["read", "read"]);
  assert.equal(await sendCommand(exec("› Ask Codex"), codex, "/exit"), null);
  assert.deepEqual(calls.splice(0), ["read", "send"]);
  assert.equal(await sendCommand(exec(""), { ...codex, app: "claude-code" }, "/exit"), null);
  assert.deepEqual(calls, ["send"]);
});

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
  assert.deepEqual(actions.map((item) => item.id), ["select", "reply", "rename", "clone", "pin", "hide", "expand"]);
  assert.equal(actions.at(-1).label, "Show the last lines");
  assert.equal(cardActions(a, { expanded: true }).at(-1).label, "Show less");
  assert.deepEqual(cardActions(a, { ...options, hidden: true }).map((item) => item.id), ["restore"]);
  assert.deepEqual(cardActions({ ...a, asks: true }, {}).map((item) => item.id), ["select", "reply", "pin", "hide"]);
});

test("actions follow the agent state and available integrations", () => {
  const a = { status: "waiting", wait: { turn: 5 }, tab: "tab", pane: "pane", pinned: true };
  assert.deepEqual(cardActions(a, {}).map((item) => item.label), ["Select for the bar buttons", "Not waiting", "Unpin", "Hide this agent"]);
  assert.deepEqual(cardActions({ status: "blocked", sub: true }, {}).map((item) => item.id), ["select", "hide"]);
  assert.deepEqual(cardActions({ status: "idle", offline: true }, {}).map((item) => item.id), ["pin", "hide", "expand"]);
});
