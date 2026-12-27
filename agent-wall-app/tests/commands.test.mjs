import test from "node:test";
import assert from "node:assert/strict";
import { canSend, commands, provider, updateCommands } from "../mods/agent-wall/commands.js";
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

test("the command reaches hc as one literal argument", async () => {
  const exec = async (name, args) => {
    assert.equal(name, "hc");
    assert.deepEqual(args, ["send", "remote/t5", "--", "$sdd-orquestrar-fluxo my project"]);
    return { code: 0 };
  };
  assert.equal(await sendReply(exec, "remote/t5", "$sdd-orquestrar-fluxo my project"), null);
});
