import test from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { codexReceipt } from "../mods/agent-chat/helper/readers.mjs";
import { sendCommand } from "../mods/agent-chat/reply.js";

function record(text, role = "user") {
  return JSON.stringify({ type: "response_item", payload: { type: "message", role, content: [{ type: "input_text", text }] } });
}

test("incremental receipts ignore older and incomplete records, agent output and injected context", async t => {
  const home = mkdtempSync(join(tmpdir(), "chat-receipts-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, ".codex", "sessions");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "rollout-example.jsonl");
  writeFileSync(file, record("repeat") + "\n" + record("partial").slice(0, -2));
  const start = await codexReceipt("example", "", home);
  const read = () => codexReceipt("example", start.cursor, home);
  appendFileSync(file, "}}\n" + record("repeat", "assistant") + "\n" + record("<environment_context>") + "\n" + record("repeat").slice(0, -1));
  assert.deepEqual(await read(), start);
  appendFileSync(file, "}");
  assert.deepEqual(await read(), { ...start, count: 1, last: "repeat" });
  appendFileSync(file, "\n");
  assert.deepEqual(await read(), { ...start, count: 1, last: "repeat" });
  appendFileSync(file, record("ação 🎯") + "\n");
  assert.deepEqual(await read(), { ...start, count: 2, last: "ação 🎯" });
  writeFileSync(file, "");
  assert.equal(await read(), null);
});

test("incremental receipts ignore a complete older record without a trailing newline", async t => {
  const home = mkdtempSync(join(tmpdir(), "chat-receipts-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const dir = join(home, ".codex", "sessions");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "rollout-example2.jsonl");
  writeFileSync(file, record("older"));
  const start = await codexReceipt("example2", "", home);
  assert.ok(start.cursor.endsWith(":1"));
  assert.deepEqual(await codexReceipt("example2", start.cursor, home), start);
  appendFileSync(file, "\n" + record("fresh"));
  assert.deepEqual(await codexReceipt("example2", start.cursor, home), { ...start, count: 1, last: "fresh" });
});

test("an exact new user entry can confirm delivery while hc is still waiting", async () => {
  let sent = false, finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const exec = async (_, args) => {
    if (args[0] === "read") return { code: 0, stdout: "› Ask anything\n\n  ? for shortcuts" };
    assert.equal(args[0], "send");
    assert.equal(sent, false);
    sent = true;
    return pending;
  };
  const result = await sendCommand(exec, { address: "t1", app: "codex" }, "hello", {
    early: true, sleep: async () => {}, verify: async () => ({ turn: 1, status: { state: "done" } }),
    receipt: async () => ({ count: sent ? 1 : 0, last: sent ? "hello" : "" }),
  });
  assert.equal(result, null);
  finish({ code: 0, stdout: '{"started":true}' });
});

test("no fallback key can run while a paste is in flight", async () => {
  let sent = false, finish, probes = 0;
  const pending = new Promise(resolve => { finish = resolve; });
  const exec = async (_, args) => {
    if (args[0] === "read") return { code: 0, stdout: "› Ask anything\n\n  ? for shortcuts" };
    assert.equal(args[0], "send");
    sent = true;
    return pending;
  };
  const result = await sendCommand(exec, { address: "t1", app: "codex" }, "hello", {
    early: true, sleep: async () => {}, verify: async () => ({ turn: 1, status: { state: "done" } }),
    receipt: async () => {
      if (sent && ++probes === 2) finish({ code: 9 });
      return { count: 0, last: "" };
    },
  });
  assert.match(result, /asks/);
});
