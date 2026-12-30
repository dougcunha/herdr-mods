import test from "node:test";
import assert from "node:assert/strict";
import { Session } from "../mods/agent-chat/helper/session.mjs";
import { provider } from "../mods/agent-chat/helper/providers.mjs";

function harness(agent) {
  const calls = [], sent = [], data = { agent, cwd: process.cwd(), items: [], requests: [], rev: 0 };
  let emit, finish;
  const connect = (program, args, cwd, receive, exit) => {
    assert.equal(program, agent);
    emit = receive;
    return {
      async call(method, params) {
        calls.push({ method, params });
        if (method === "session/prompt") return new Promise(resolve => { finish = resolve; });
        return { thread: { id: "codex-id" }, sessionId: "agy-id", agentCapabilities: { loadSession: true } };
      },
      send(msg) { sent.push(msg); },
      close() { exit(new Error("Disconnected")); }
    };
  };
  const s = new Session(data, () => {}, ctx => provider(ctx, connect));
  return { data, s, calls, sent, emit: msg => emit(msg), finish: reason => finish({ stopReason: reason }) };
}

test("Codex streams a single message, reconciles the final item and resumes after disconnect", async () => {
  const { s, data, calls, emit } = harness("codex");
  await s.send("Hello");
  await assert.rejects(s.send("duplicate"), /busy/);
  for (const delta of ["Hi", "!"]) emit({ method: "item/agentMessage/delta", params: { itemId: "a", delta } });
  assert.equal(data.items[1].text, "Hi!");
  emit({ method: "item/completed", params: { item: { type: "agentMessage", id: "a", text: "Hi there!" } } });
  emit({ method: "turn/completed", params: { turn: {} } });
  assert.deepEqual(data.items.map(i => i.text), ["Hello", "Hi there!"]);
  s.disconnect();
  await s.send("Next");
  assert.equal(calls.find(c => c.method === "thread/resume").params.threadId, "codex-id");
});

test("Codex approval responses bind to one request and expire on stop", async () => {
  const { s, data, sent, emit } = harness("codex");
  await s.send("Hello");
  const request = { method: "item/commandExecution/requestApproval", params: { command: "echo OK" } };
  emit({ ...request, id: 0 });
  emit({ ...request, id: 1 });
  const [a, b] = data.requests;
  s.answer(b.id, true);
  assert.equal(sent.at(-1).id, 1);
  assert.equal(sent.at(-1).result.decision, "accept");
  assert.throws(() => s.answer(b.id, true), /expired/);
  await s.stop();
  assert.throws(() => s.answer(a.id, true), /expired/);
  assert.equal(data.state, "Ready");
});

test("Claude control requests default to deny and final text does not repeat streamed text", async () => {
  const { s, data, sent, emit } = harness("claude");
  await s.send("Write");
  emit({ type: "control_request", request_id: "r", request: { subtype: "can_use_tool", tool_name: "Write", input: { file_path: "a" } } });
  s.answer(data.requests[0].id, "true");
  assert.equal(sent.at(-1).response.response.behavior, "deny");
  emit({ type: "stream_event", event: { type: "message_start", message: { id: "m" } } });
  emit({ type: "stream_event", event: { index: 0, delta: { type: "text_delta", text: "OK" } } });
  emit({ type: "assistant", message: { id: "m", content: [{ type: "text", text: "OK" }] } });
  emit({ type: "result", result: "OK" });
  assert.deepEqual(data.items.map(i => i.text), ["Write", "OK"]);
});

test("ACP never grants permanent access and coalesces tool updates", async () => {
  const { s, data, sent, emit, finish } = harness("agy");
  const work = s.send("Edit");
  await new Promise(resolve => setImmediate(resolve));
  emit({ id: 3, method: "session/request_permission", params: { options: [{ kind: "allow_always" }] } });
  assert.equal(sent.at(-1).result.outcome.outcome, "cancelled");
  for (const sessionUpdate of ["tool_call", "tool_call_update"]) {
    emit({ method: "session/update", params: { update: { sessionUpdate, toolCallId: "tool", title: "Read", status: "completed" } } });
  }
  assert.equal(data.items.filter(i => i.kind === "tool").length, 1);
  await s.stop();
  assert.equal(sent.at(-1).method, "session/cancel");
  finish("cancelled");
  await work;
  assert.equal(data.state, "Ready");
});

test("late startup failures cannot stop a newer turn", async () => {
  let reject, attempt = 0;
  const s = new Session({ rev: 0, items: [], requests: [] }, () => {}, () => ({
    init: () => ++attempt === 1 ? new Promise((_, fail) => { reject = fail; }) : Promise.resolve(),
    close() {}, prompt() {}
  }));
  const first = s.send("one");
  await s.stop();
  await s.send("two");
  reject(new Error("late error"));
  await first;
  assert.equal(s.data.state, "Working");
});

test("Codex handles requestUserInput, skills/list, skills/changed and localImage inputs", async () => {
  const calls = [], sent = [], data = { agent: "codex", cwd: process.cwd(), items: [], requests: [], rev: 0 };
  let emit;
  const connect = (program, args, cwd, receive, exit) => {
    assert.equal(program, "codex");
    assert.deepEqual(args, ["app-server", "--enable", "default_mode_request_user_input", "--disable", "defer_async_user_messaging"]);
    emit = receive;
    return {
      async call(method, params) {
        calls.push({ method, params });
        if (method === "skills/list") {
          return {
            data: [{
              cwd,
              skills: [
                { name: "ponytail", description: "Lazy mode", enabled: true },
                { name: "disabled-one", description: "Off", enabled: false },
              ],
            }],
          };
        }
        return { thread: { id: "codex-q" }, model: "gpt-6" };
      },
      send(msg) { sent.push(msg); },
      close() { exit(new Error("Disconnected")); },
    };
  };
  const s = new Session(data, () => {}, ctx => provider(ctx, connect));
  await s.send("Look", [{ name: "shot.png", path: "C:/tmp/shot.png", mimeType: "image/png" }]);
  await new Promise(resolve => setImmediate(resolve));

  const init = calls.find(c => c.method === "initialize");
  assert.equal(init.params.capabilities.experimentalApi, true);
  const start = calls.find(c => c.method === "turn/start");
  assert.deepEqual(start.params.input, [
    { type: "localImage", path: "C:/tmp/shot.png" },
    { type: "text", text: "Look" },
  ]);
  assert.deepEqual(data.commands.map(c => c.trigger + c.name), ["$ponytail"]);

  emit({
    id: 7,
    method: "item/tool/requestUserInput",
    params: {
      questions: [{
        id: "q1",
        header: "Mode",
        question: "Pick one",
        isOther: true,
        options: [{ label: "Option A", description: "Fast" }],
      }],
    },
  });
  assert.equal(data.requests[0].kind, "question");
  s.answer(data.requests[0].id, { q1: ["Option A"] });
  assert.deepEqual(sent.at(-1).result, { answers: { q1: { answers: ["Option A"] } } });
  assert.equal(data.items.at(-1).kind, "notice");
  assert.equal(data.items.at(-1).text, "Answered · Mode: Option A");

  emit({ id: 8, method: "item/tool/requestUserInput", params: { questions: [{ id: "q2", question: "Skip?" }] } });
  s.answer(data.requests[0].id, null);
  assert.deepEqual(sent.at(-1).result, { answers: {} });
  assert.equal(data.items.at(-1).text, "Question declined.");
});

test("Claude handles AskUserQuestion, init commands and base64 image blocks", async () => {
  const { s, data, sent, emit } = harness("claude");
  await s.send("Inspect", [{ name: "a.png", mimeType: "image/png", base64: "AAAA" }]);
  assert.deepEqual(sent.at(-1).message.content, [
    { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } },
    { type: "text", text: "Inspect" },
  ]);
  emit({ type: "system", subtype: "init", model: "claude-4", slash_commands: ["/plan", "compact"], skills: [{ name: "grilling", description: "Grill" }] });
  assert.deepEqual(data.commands.map(c => c.trigger + c.name), ["/plan", "/compact", "/grilling"]);

  emit({
    type: "control_request",
    request_id: "ask-1",
    request: {
      subtype: "can_use_tool",
      tool_name: "AskUserQuestion",
      input: {
        questions: [{
          question: "Which flags?",
          header: "Flags",
          multiSelect: true,
          options: [{ label: "A", description: "Alpha" }, { label: "B", description: "Beta" }],
        }],
      },
    },
  });
  assert.equal(data.requests[0].kind, "question");
  s.answer(data.requests[0].id, { "Which flags?": ["A", "B"] });
  assert.deepEqual(sent.at(-1).response.response, {
    behavior: "allow",
    updatedInput: {
      questions: [{
        question: "Which flags?",
        header: "Flags",
        multiSelect: true,
        options: [{ label: "A", description: "Alpha" }, { label: "B", description: "Beta" }],
      }],
      answers: { "Which flags?": "A, B" },
    },
  });

  emit({
    type: "control_request",
    request_id: "ask-2",
    request: {
      subtype: "can_use_tool",
      tool_name: "AskUserQuestion",
      input: { questions: [{ question: "Continue?" }] },
    },
  });
  s.answer(data.requests[0].id, null);
  assert.equal(sent.at(-1).response.response.behavior, "deny");
  assert.equal(data.items.at(-1).text, "Question declined.");
});

test("OpenCode and AGY share ACP v1 with commands, usage updates, images and safe permissions", async () => {
  for (const agent of ["opencode", "agy"]) {
    const calls = [], sent = [], data = { agent, cwd: process.cwd(), items: [], requests: [], rev: 0 };
    let emit, finish;
    const connect = (program, args, cwd, receive, exit) => {
      assert.equal(program, agent);
      assert.deepEqual(args, ["acp"]);
      emit = receive;
      return {
        async call(method, params) {
          calls.push({ method, params });
          if (method === "session/prompt") return new Promise(resolve => { finish = resolve; });
          if (method === "initialize") {
            return { agentCapabilities: { loadSession: true, promptCapabilities: { image: true } } };
          }
          return { sessionId: agent + "-sess" };
        },
        send(msg) { sent.push(msg); },
        close() { exit(new Error("Disconnected")); },
      };
    };
    const s = new Session(data, () => {}, ctx => provider(ctx, connect));
    const work = s.send("Check", [{ name: "pic.webp", mimeType: "image/webp", base64: "BBBB" }]);
    await new Promise(resolve => setImmediate(resolve));

    const prompt = calls.find(c => c.method === "session/prompt");
    assert.deepEqual(prompt.params.prompt, [
      { type: "image", data: "BBBB", mimeType: "image/webp" },
      { type: "text", text: "Check" },
    ]);

    emit({
      method: "session/update",
      params: {
        update: {
          sessionUpdate: "available_commands_update",
          availableCommands: [{ name: "/compact", description: "Compact", input: { hint: "[note]" } }],
        },
      },
    });
    emit({ method: "session/update", params: { update: { sessionUpdate: "usage_update", used: 1200, size: 10000 } } });
    assert.equal(data.commands[0].name, "compact");
    assert.equal(data.commands[0].hint, "[note]");
    assert.equal(data.tokens, 1200);
    assert.equal(data.capacity, 10000);

    emit({ id: 9, method: "session/request_permission", params: { options: [{ kind: "allow_always" }] } });
    assert.equal(sent.at(-1).result.outcome.outcome, "cancelled");

    emit({ method: "session/update", params: { update: { sessionUpdate: "tool_call", toolCallId: "t1", title: "Read", status: "running" } } });
    emit({ method: "session/update", params: { update: { sessionUpdate: "tool_call_update", toolCallId: "t1", title: "Read", status: "completed" } } });
    assert.equal(data.items.filter(i => i.kind === "tool").length, 1);

    finish({ stopReason: "end_turn" });
    await work;
    s.disconnect();
    const work2 = s.send("Resume");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.find(c => c.method === "session/load").params.sessionId, agent + "-sess");
  finish({ stopReason: "end_turn" });
  await work2;
  }
});

test("Codex retries thread/resume when the daemon still holds the writer lock briefly", async () => {
  let resumeCalls = 0;
  const data = { agent: "codex", remote: "01a2bd46-6289-7460-b7f3-dfc505c72240", cwd: process.cwd(), items: [], requests: [], rev: 0 };
  const connect = (program, args, cwd, receive, exit) => ({
    async call(method) {
      if (method === "thread/resume" && ++resumeCalls === 1) {
        throw new Error("thread 01a2bd46-6289-7460-b7f3-dfc505c72240 already has an active writer");
      }
      if (method === "skills/list") return { data: [] };
      return { thread: { id: data.remote }, model: "gpt-6" };
    },
    send() {},
    close() { exit(new Error("Disconnected")); },
  });
  const s = new Session(data, () => {}, ctx => provider(ctx, connect));
  await s.send("teste");
  assert.equal(resumeCalls, 2);
  assert.equal(data.state, "Working");
});

test("Codex waits through a long writer lock and starts the turn exactly once", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  let starts = 0;
  const data = { agent: "codex", remote: "codex-id", items: [], requests: [], rev: 0 };
  const session = new Session(data, () => {}, ctx => provider(ctx, () => ({
    async call(method) {
      if (method === "thread/resume" && Date.now() < 60000) throw Error("already has an active writer");
      if (method === "turn/start") starts++;
      return { thread: { id: data.remote } };
    },
    send() {},
    close() {},
  })));
  const pending = session.send("Continue");
  for (let i = 0; i < 24; i++) {
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(3000);
  }
  await pending;
  assert.equal(starts, 1);
  assert.equal(data.items.filter(i => i.kind === "notice").length, 1);
  assert.equal(data.state, "Working");
});

test("Stopping a locked Codex resume cancels retries before any prompt is sent", async () => {
  const calls = [];
  const data = { agent: "codex", remote: "codex-id", items: [], requests: [], rev: 0 };
  const session = new Session(data, () => {}, ctx => provider(ctx, () => ({
    async call(method) {
      calls.push(method);
      if (method === "thread/resume") throw Error("already has an active writer");
    },
    send() {},
    close() {},
  })));
  const pending = session.send("Continue");
  await new Promise(resolve => setImmediate(resolve));
  await session.stop();
  await pending;
  assert.deepEqual(calls, ["initialize", "thread/resume"]);
  assert.equal(data.state, "Ready");
  assert.equal(data.items.at(-1).text, "Interrupted");
});
