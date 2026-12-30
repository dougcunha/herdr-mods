import test from "node:test";
import assert from "node:assert/strict";
import { SessionManager, mergeCatalog, sessionCapabilities } from "../mods/agent-chat/session-manager.js";

test("sessionCapabilities reflects terminal and structured support across all four agents", () => {
  assert.deepEqual(sessionCapabilities({ mode: "structured", agent: "codex", remote: "t1", state: "Ready" }), {
    mode: "structured",
    streaming: true,
    approvals: true,
    questions: true,
    canStop: true,
    hasTerminal: false,
    canHandoffToTerminal: true,
  });
  assert.equal(sessionCapabilities({ mode: "structured", agent: "claude", remote: "c1", state: "Working" }).questions, true);
  assert.equal(sessionCapabilities({ mode: "structured", agent: "claude", remote: "c1", state: "Working" }).canHandoffToTerminal, false);
  assert.equal(sessionCapabilities({ mode: "structured", agent: "agy", remote: "a1", state: "Ready" }).questions, false);
  assert.equal(sessionCapabilities({ mode: "structured", agent: "opencode", remote: "o1", state: "Ready" }).questions, false);

  assert.deepEqual(sessionCapabilities({ mode: "terminal", id: "abc", agent: "codex", offline: false }), {
    mode: "terminal",
    streaming: false,
    approvals: false,
    questions: false,
    canStop: false,
    hasTerminal: true,
    canHandoffToTerminal: false,
    canPromoteToStructured: true,
  });
  assert.equal(sessionCapabilities({ mode: "terminal", id: "abc", agent: "codex", offline: true }).canPromoteToStructured, false);
});

test("mergeCatalog deduplicates by trigger and name with protocol overriding disk", () => {
  const merged = mergeCatalog(
    [
      { trigger: "/", name: "plan", description: "Disk plan", source: "builtin" },
      { trigger: "$", name: "ponytail", description: "Disk skill", source: "user" },
    ],
    [
      { trigger: "/", name: "plan", description: "Protocol plan", source: "protocol" },
      { trigger: "/", name: "usage", description: "Live usage", source: "protocol" },
    ],
  );
  assert.equal(merged.length, 3);
  assert.equal(merged.find(i => i.name === "plan")?.description, "Protocol plan");
  assert.equal(merged.find(i => i.name === "usage")?.source, "protocol");
  assert.equal(merged.find(i => i.name === "ponytail")?.trigger, "$");
});

test("SessionManager.load groups tools in both modes and preserves unchanged revisions", async () => {
  const rawTools = [
    { id: "u1", kind: "user", text: "hi" },
    { id: "t1", kind: "tool", title: "read", status: "completed" },
    { id: "t2", kind: "tool", title: "edit", status: "completed" },
  ];
  const manager = new SessionManager({
    readTerminal: async ctx => ctx.rev === "same" ? { rev: "same" } : { rev: "v2", items: rawTools },
    rpc: async (method, params) => {
      assert.equal(method, "sync");
      return {
        rows: [{ id: "s1" }],
        chat: params.rev === 5 ? null : { id: "s1", agent: "codex", state: "Ready", remote: "r1", items: rawTools },
      };
    },
  });

  const term = await manager.load({ mode: "terminal", id: "term1", agent: "claude", status: "idle" });
  assert.equal(term.session.items.length, 2);
  assert.equal(term.session.items[1].kind, "group");
  assert.equal(term.session.capabilities.mode, "terminal");
  assert.equal((await manager.load({ mode: "terminal", rev: "same" })).session, null);

  const str = await manager.load({ mode: "structured", id: "s1", rev: 1 });
  assert.equal(str.rows.length, 1);
  assert.equal(str.session.items.length, 2);
  assert.equal(str.session.items[1].kind, "group");
  assert.equal(str.session.capabilities.questions, true);
  assert.equal((await manager.load({ mode: "structured", id: "s1", rev: 5 })).session, null);
});

test("SessionManager routes send/stop/answer/remove cleanly and guards terminal mode", async () => {
  const calls = [];
  const manager = new SessionManager({
    readTerminal: async () => ({}),
    sendTerminal: async (ctx, payload) => { calls.push(["term-send", ctx.id, payload.text]); return { queued: true, error: null }; },
    prepareStructured: async (text, files) => ({ text: text + "!", images: files.map(f => ({ id: f.id })) }),
    rpc: async (method, params) => { calls.push([method, params]); return method === "send" ? "new-id" : true; },
  });

  const termRes = await manager.send({ mode: "terminal", id: "t1" }, { text: "hello" });
  assert.deepEqual(termRes, { id: "t1", queued: true, error: null });

  const strRes = await manager.send({ mode: "structured", id: null, agent: "claude", cwd: "/repo" }, { text: "hi", files: [{ id: "img-1" }] });
  assert.deepEqual(strRes, { id: "new-id", queued: false, error: null });
  assert.deepEqual(calls.at(-1), ["send", { id: null, text: "hi!", cwd: "/repo", space: undefined, machine: undefined, agent: "claude", rev: undefined, images: [{ id: "img-1" }] }]);

  await manager.stop({ mode: "structured", id: "s1", turn: "t1" });
  await manager.answer({ mode: "structured", id: "s1" }, { request: "r1", allow: true });
  await manager.answer({ mode: "structured", id: "s1" }, { request: "r2", answers: { q1: ["A"] } });
  await manager.remove({ mode: "structured", id: "s1", rev: 3 });

  await assert.rejects(() => manager.stop({ mode: "terminal", id: "t1" }), /structured/);
  await assert.rejects(() => manager.answer({ mode: "terminal", id: "t1" }, { request: "r1", allow: true }), /structured/);
  await assert.rejects(() => manager.remove({ mode: "terminal", id: "t1" }), /structured/);
});
