import test from "node:test";
import assert from "node:assert/strict";
import { resumeArgv, findLiveTerminalForSession, canHandoffToTerminal, canPromoteToStructured } from "../mods/agent-chat/handoff.js";
import { SessionManager } from "../mods/agent-chat/session-manager.js";

test("resumeArgv maps all four agents and rejects unsafe session IDs", () => {
  assert.deepEqual(resumeArgv("claude", "abc-123_XYZ"), ["claude", "--resume", "abc-123_XYZ"]);
  assert.deepEqual(resumeArgv("codex", "01a2bf55-ddaf-7a73-82f3-6807801b9c56"), ["codex", "resume", "01a2bf55-ddaf-7a73-82f3-6807801b9c56"]);
  assert.deepEqual(resumeArgv("agy", "conv_123456"), ["agy", "--conversation", "conv_123456"]);
  assert.deepEqual(resumeArgv("opencode", "ses_abcdef12"), ["opencode", "--session", "ses_abcdef12"]);
  assert.equal(resumeArgv("unknown", "abc-123"), null);
  for (const bad of ["", "short", "../etc", "id;rm", "a b c d", null]) {
    assert.equal(resumeArgv("claude", bad), null);
  }
});

test("findLiveTerminalForSession matches agent, session ID and machine", () => {
  const list = [
    { address: "t1", state: "live", status: { state: "idle" }, labels: { "resume.agent": "codex", "resume.session": "sess-111" } },
    { address: "pc/t2", state: "live", status: { state: "idle" }, labels: { "resume.agent": "codex", "resume.session": "sess-111" } },
    { address: "t3", state: "finished", status: null, labels: { "resume.agent": "claude", "resume.session": "sess-222" } },
  ];
  assert.equal(findLiveTerminalForSession(list, { agent: "codex", remote: "sess-111", machine: null })?.address, "t1");
  assert.equal(findLiveTerminalForSession(list, { agent: "codex", remote: "sess-111", machine: "pc" })?.address, "pc/t2");
  assert.equal(findLiveTerminalForSession(list, { agent: "codex", remote: "sess-111", machine: "other" }), null);
  assert.equal(findLiveTerminalForSession(list, { agent: "claude", remote: "sess-222", machine: null }), null);
});

test("handoff guards enforce idle state and valid session IDs", () => {
  assert.equal(canHandoffToTerminal({ agent: "codex", remote: "sess-123456", cwd: "/repo", state: "Ready", requests: [] }), true);
  assert.equal(canHandoffToTerminal({ agent: "codex", remote: "sess-123456", cwd: "/repo", state: "Working", requests: [] }), false);
  assert.equal(canHandoffToTerminal({ agent: "codex", remote: "sess-123456", cwd: "/repo", state: "Ready", requests: [{}] }), false);
  assert.equal(canHandoffToTerminal({ agent: "codex", remote: null, cwd: "/repo", state: "Ready", requests: [] }), false);

  assert.equal(canPromoteToStructured({ id: "sess-123456", agent: "claude", a: { status: "idle", offline: false } }), true);
  assert.equal(canPromoteToStructured({ id: "sess-123456", agent: "claude", a: { status: "done", offline: false } }), true);
  assert.equal(canPromoteToStructured({ id: "sess-123456", agent: "claude", a: { status: "working", offline: false } }), false);
  assert.equal(canPromoteToStructured({ id: "sess-123456", agent: "claude", a: { status: "blocked", offline: false } }), false);
  assert.equal(canPromoteToStructured({ id: "sess-123456", agent: "claude", a: { status: "idle", offline: true } }), false);
});

test("SessionManager routes releaseToTerminal and attachFromTerminal", async () => {
  const calls = [];
  const manager = new SessionManager({
    rpc: async (method, params) => { calls.push([method, params]); return method === "attach" ? "chat-1" : { remote: "sess-1" }; },
  });
  await assert.rejects(() => manager.releaseToTerminal({ mode: "terminal", id: "t1" }), /structured/);
  assert.deepEqual(await manager.releaseToTerminal({ mode: "structured", id: "s1", rev: 4 }), { remote: "sess-1" });
  assert.equal(await manager.attachFromTerminal({ agent: "opencode", remote: "ses_123456", cwd: "/repo", title: "Demo" }), "chat-1");
  assert.deepEqual(calls, [
    ["release", { id: "s1", rev: 4 }],
    ["attach", { agent: "opencode", remote: "ses_123456", cwd: "/repo", machine: null, space: undefined, title: "Demo" }],
  ]);
});
