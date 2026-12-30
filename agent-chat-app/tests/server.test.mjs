import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

test("helper authenticates, rejects stale messages and recovers chats after a crash", { timeout: 15000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "herdr-chat-test-"));
  const script = fileURLToPath(new URL("../mods/agent-chat/helper/server.mjs", import.meta.url));
  let child, info;
  async function stop() {
    if (child?.exitCode == null && !child?.signalCode) {
      const ended = once(child, "exit");
      child.kill("SIGKILL");
      await ended;
    }
  }
  t.after(async () => { await stop(); rmSync(dir, { recursive: true, force: true }); });
  async function start() {
    // Empty PATH prevents the integration test from ever sending real prompts.
    child = spawn(process.execPath, [script, dir], { env: { PATH: "", SystemRoot: process.env.SystemRoot }, cwd: dir, stdio: "inherit", windowsHide: true });
    for (let n = 0; n < 100; ++n) {
      await delay(40);
      try {
        const next = JSON.parse(readFileSync(join(dir, "helper.json")));
        if (next.instance !== info?.instance) { info = next; return; }
      } catch {}
    }
    assert.fail("Helper did not publish its port");
  }
  const post = (method, params, extra = {}) => fetch("http://127.0.0.1:" + info.port + "/rpc", {
    method: "POST", headers: { "x-chat-token": info.token, ...extra }, body: JSON.stringify({ method, params })
  });
  const rpc = async (method, params) => (await post(method, params)).json();
  await start();
  assert.equal((await post("sync", {}, { "x-chat-token": "bad" })).status, 403);
  assert.equal((await post("sync", {}, { origin: "https://example.com" })).status, 403);
  assert.equal((await rpc("send", { cwd: dir, machine: "missing", agent: "claude", text: "remote" })).ok, false);
  assert.equal((await rpc("sync", {})).result.rows.length, 0);
  const { result: id } = await rpc("send", { cwd: dir, text: "test", agent: "codex" });
  assert.ok(id);
  await delay(250);
  assert.equal((await rpc("send", { id, text: "dup", rev: -1 })).ok, false);
  const { result: { chat } } = await rpc("sync", { id });
  assert.equal(chat.state, "Ready");
  assert.equal(chat.items.at(-1).kind, "notice");
  assert.equal((await rpc("sync", { id, rev: chat.rev })).result.chat, null);
  await stop();
  await start();
  assert.deepEqual((await rpc("sync", { id })).result.chat, chat);
  assert.ok((await rpc("delete", { id, rev: chat.rev })).ok);
  assert.equal((await rpc("sync", {})).result.rows.length, 0);

  // attach deduplicates by (agent, remote, machine) and release returns handoff metadata
  const attached = await rpc("attach", { agent: "claude", remote: "sess_123456", cwd: dir, title: "CLI session" });
  assert.equal(attached.ok, true);
  const dup = await rpc("attach", { agent: "claude", remote: "sess_123456", cwd: dir, title: "Duplicate" });
  assert.equal(dup.result, attached.result);
  const attachedChat = (await rpc("sync", { id: attached.result })).result.chat;
  assert.equal(attachedChat.state, "Ready");
  const released = await rpc("release", { id: attached.result, rev: attachedChat.rev });
  assert.equal(released.ok, true);
  assert.equal(released.result.remote, "sess_123456");
  assert.equal(released.result.agent, "claude");
  const afterRelease = (await rpc("sync", { id: attached.result })).result.chat;
  assert.equal(afterRelease.items.at(-1).text, "Handed off to Terminal.");
});
