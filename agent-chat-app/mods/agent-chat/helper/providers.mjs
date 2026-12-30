import { randomUUID } from "node:crypto";
import timers from "node:timers/promises";
import { connect } from "./wire.mjs";

const format = x => typeof x === "string" ? x : JSON.stringify(x ?? "", null, 2);
const identity = { name: "herdr_agent_chat", version: "1.0.0" };

function codex(s, open) {
  const resume = new AbortController();
  let turn;
  const refreshSkills = async () => {
    try {
      const res = await wire.call("skills/list", { cwds: [s.cwd] }, 8000);
      const seen = new Set();
      const skills = [];
      for (const bucket of res?.data ?? []) {
        for (const sk of bucket?.skills ?? []) {
          if (sk?.enabled === false || !sk?.name || seen.has(sk.name)) continue;
          seen.add(sk.name);
          skills.push({
            trigger: "$",
            name: String(sk.name),
            description: String(sk.description || ""),
            hint: "",
            kind: "skill",
            interactive: false,
            source: "protocol",
          });
        }
      }
      if (skills.length) s.commands?.(skills);
    } catch {}
  };
  const wire = open("codex", ["app-server", "--enable", "default_mode_request_user_input", "--disable", "defer_async_user_messaging"], s.cwd, ({ method, params: p = {}, id }) => {
    if (id != null) {
      const reply = result => wire.send({ jsonrpc: "2.0", id, result });
      if (["item/commandExecution/requestApproval", "item/fileChange/requestApproval"].includes(method)) {
        s.ask(p.command || p.reason || "Apply file changes", format(p), yes => reply({ decision: yes ? "accept" : "decline" }));
      } else if (method === "item/permissions/requestApproval") {
        s.ask("Additional permissions", format(p), yes => reply({ permissions: yes ? p.permissions : {}, scope: "turn" }));
      } else if (method === "item/tool/requestUserInput" && Array.isArray(p.questions)) {
        const questions = p.questions.map((q, idx) => ({
          id: String(q.id ?? idx),
          header: String(q.header || ""),
          question: String(q.question || ""),
          multiSelect: Boolean(q.multiSelect),
          allowOther: q.isOther !== false,
          secret: Boolean(q.isSecret),
          options: (Array.isArray(q.options) ? q.options : []).map(o => ({
            label: String(o.label ?? ""),
            description: String(o.description ?? ""),
          })),
        }));
        s.askQuestion(questions, answers => {
          if (!answers) return reply({ answers: {} });
          const out = {};
          for (const q of questions) {
            const val = answers[q.id];
            out[q.id] = { answers: Array.isArray(val) ? val.map(String) : val ? [String(val)] : [] };
          }
          reply({ answers: out });
        });
      } else {
        wire.send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unsupported request: " + method } });
        s.note("Unsupported request: " + method);
      }
      return;
    }
    if (p.threadId && s.remote && p.threadId !== s.remote) return;
    if (method === "skills/changed") { void refreshSkills(); return; }
    if (method === "turn/started") turn = p.turn.id;
    if (method === "thread/tokenUsage/updated") s.info({ tokens: p.tokenUsage?.last?.totalTokens, capacity: p.tokenUsage?.modelContextWindow });
    if (method === "item/agentMessage/delta") s.text(p.itemId, p.delta);
    if (method === "turn/diff/updated") s.tool("diff", "Changes", p.diff, "completed");
    if (method === "item/started" || method === "item/completed") {
      const i = p.item;
      if (i.type === "agentMessage") {
        if (i.text) s.text(i.id, i.text, true);
      } else if (!["userMessage", "reasoning"].includes(i.type)) {
        s.tool(i.id, i.command || i.tool || i.type, format(i.aggregatedOutput ?? i.changes ?? i), i.status || (method.endsWith("started") ? "running" : "completed"));
      }
    }
    if (method === "turn/completed") {
      turn = null;
      s.done(p.turn.error?.message || (p.turn.status === "interrupted" ? "Interrupted" : ""));
    }
  }, s.fail);
  return {
    close() { resume.abort(); wire.close(); },
    async init() {
      await wire.call("initialize", { clientInfo: identity, capabilities: { experimentalApi: true } });
      wire.send({ jsonrpc: "2.0", method: "initialized" });
      const options = { cwd: s.cwd, approvalPolicy: "on-request", sandbox: "workspace-write" };
      let r;
      if (s.remote) {
        // The local daemon can keep the writer for a minute after the TUI exits.
        const deadline = Date.now() + 90000;
        for (let attempt = 0; ; attempt++) {
          try {
            r = await wire.call("thread/resume", { ...options, threadId: s.remote });
            break;
          } catch (err) {
            if (!/already has an active writer/i.test(String(err?.message || err))) throw err;
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw Error("Codex still has this session open. Close any other writer and resend your message.");
            if (attempt === 1) s.note("Waiting for Codex to release this session. Stop cancels the pending message.");
            await timers.setTimeout(Math.min(remaining, 750 * (attempt + 1), 3000), undefined, { signal: resume.signal });
          }
        }
      } else {
        r = await wire.call("thread/start", options);
      }
      s.identify(r.thread.id);
      s.info({ model: r.model });
      void refreshSkills();
    },
    async prompt(text, images = []) {
      const input = [];
      for (const img of images) {
        if (img?.path) input.push({ type: "localImage", path: img.path });
        else if (img?.base64 && img?.mimeType) input.push({ type: "image", url: "data:" + img.mimeType + ";base64," + img.base64 });
      }
      if (text || !input.length) input.push({ type: "text", text });
      await wire.call("turn/start", { threadId: s.remote, input });
    },
    async stop() {
      if (turn) await wire.call("turn/interrupt", { threadId: s.remote, turnId: turn }, 5000);
      else wire.close();
    }
  };
}

function claudeCommands(slash, skills) {
  const map = new Map();
  const add = (entry, kind) => {
    const raw = typeof entry === "string" ? entry : entry?.name;
    const name = String(raw ?? "").replace(/^\//, "").trim();
    if (!name) return;
    map.set(name, {
      trigger: "/",
      name,
      description: typeof entry === "object" && entry?.description ? String(entry.description) : "",
      hint: "",
      kind,
      interactive: false,
      source: "protocol",
    });
  };
  for (const c of Array.isArray(slash) ? slash : []) add(c, "command");
  for (const sk of Array.isArray(skills) ? skills : []) add(sk, "skill");
  return [...map.values()];
}

function claude(s, open) {
  const args = ["-p", "--verbose", "--input-format", "stream-json", "--output-format", "stream-json",
    "--include-partial-messages", "--permission-prompt-tool", "stdio", "--permission-mode", "default"];
  if (s.remote) args.push("--resume", s.remote);
  let message, hasText, streamed;
  const tools = new Map(), approvals = new Map();
  const wire = open("claude", args, s.cwd, m => {
    if (m.session_id && !m.parent_tool_use_id) s.identify(m.session_id);
    if (m.type === "system" && m.subtype === "init") {
      s.info({ model: m.model });
      const list = claudeCommands(m.slash_commands, m.skills);
      if (list.length) s.commands?.(list);
    }
    if (m.type === "control_cancel_request") {
      s.revoke(approvals.get(m.request_id));
      approvals.delete(m.request_id);
    }
    if (m.type === "control_request") {
      const r = m.request;
      const answer = response => wire.send({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
      if (r.subtype !== "can_use_tool") return wire.send({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error: "Unsupported request" } });
      if (r.tool_name === "AskUserQuestion" && Array.isArray(r.input?.questions)) {
        const questions = r.input.questions.map((q, idx) => ({
          id: String(q.id ?? q.question ?? idx),
          key: String(q.question ?? q.id ?? idx),
          header: String(q.header || ""),
          question: String(q.question || ""),
          multiSelect: Boolean(q.multiSelect),
          allowOther: true,
          secret: false,
          options: (Array.isArray(q.options) ? q.options : []).map(o => ({
            label: String(o.label ?? ""),
            description: String(o.description ?? ""),
          })),
        }));
        const id = s.askQuestion(questions, answers => {
          approvals.delete(m.request_id);
          if (!answers) return answer({ behavior: "deny", message: "Declined by user" });
          const mapped = {};
          for (const q of questions) {
            const vals = answers[q.id];
            mapped[q.key] = Array.isArray(vals) ? vals.join(", ") : String(vals ?? "");
          }
          answer({ behavior: "allow", updatedInput: { ...r.input, answers: mapped } });
        });
        if (id) approvals.set(m.request_id, id);
        return;
      }
      const id = s.ask(r.tool_name, format(r.input), yes => {
        approvals.delete(m.request_id);
        answer(yes ? { behavior: "allow", updatedInput: r.input } : { behavior: "deny", message: "Declined by user" });
      });
      if (id) approvals.set(m.request_id, id);
    }
    if (m.parent_tool_use_id) return;
    if (m.type === "stream_event") {
      const e = m.event;
      if (e.type === "message_start") { message = e.message.id; streamed = false; }
      if (e.delta?.type === "text_delta") {
        hasText = streamed = true;
        s.text(message + ":" + e.index, e.delta.text);
      }
    }
    if (m.type === "assistant" || m.type === "user") {
      for (const [index, block] of (Array.isArray(m.message.content) ? m.message.content : []).entries()) {
        if (block.type === "text" && m.type === "assistant") {
          if (!streamed) s.text((m.message.id || randomUUID()) + ":" + index, block.text, true);
          hasText = true;
        }
        if (block.type === "tool_use") {
          tools.set(block.id, block.name);
          s.tool(block.id, block.name, format(block.input), "running");
        }
        if (block.type === "tool_result") {
          s.tool(block.tool_use_id, tools.get(block.tool_use_id) || "Tool", format(block.content), block.is_error ? "failed" : "completed");
          tools.delete(block.tool_use_id);
        }
      }
    }
    if (m.type === "result") {
      approvals.clear();
      tools.clear();
      if (!hasText && m.result && !m.is_error) s.text("answer", m.result, true);
      s.done(m.is_error ? m.result || m.errors?.join("\n") || m.subtype : "");
    }
  }, s.fail);
  return {
    close: wire.close, async init() {},
    async prompt(text, images = []) {
      hasText = streamed = false;
      const content = images.length
        ? [
          ...images.filter(i => i?.base64 && i?.mimeType).map(i => ({ type: "image", source: { type: "base64", media_type: i.mimeType, data: i.base64 } })),
          ...(text ? [{ type: "text", text }] : []),
        ]
        : text;
      wire.send({ type: "user", message: { role: "user", content }, parent_tool_use_id: null, session_id: s.remote || "" });
    },
    async stop() { wire.send({ type: "control_request", request_id: randomUUID(), request: { subtype: "interrupt" } }); }
  };
}

function acp(program, s, open) {
  let part = 0, supportsImage = false;
  const label = program === "opencode" ? "OpenCode" : "Antigravity";
  const wire = open(program, ["acp"], s.cwd, ({ method, params: p, id }) => {
    if (method === "session/request_permission") {
      const allow = p.options.find(o => o.kind === "allow_once");
      const deny = p.options.find(o => o.kind === "reject_once");
      const answer = option => wire.send({ jsonrpc: "2.0", id, result: { outcome: option ? { outcome: "selected", optionId: option.optionId } : { outcome: "cancelled" } } });
      if (!allow) { s.note("No one-time approval available. Request declined."); return answer(deny); }
      return s.ask(p.toolCall.title, format(p.toolCall), yes => answer(yes ? allow : deny));
    }
    if (id != null) return wire.send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unsupported method" } });
    if (method !== "session/update") return;
    const u = p.update ?? {};
    if (u.sessionUpdate === "available_commands_update") {
      const list = (u.availableCommands ?? u.available_commands ?? [])
        .map(c => ({
          trigger: "/",
          name: String(c?.name ?? "").replace(/^\//, "").trim(),
          description: String(c?.description ?? ""),
          hint: String(c?.input?.hint ?? ""),
          kind: "command",
          interactive: false,
          source: "protocol",
        }))
        .filter(c => c.name);
      if (list.length) s.commands?.(list);
      return;
    }
    if (u.sessionUpdate === "usage_update") {
      if (u.used != null || u.tokens != null || u.size != null || u.capacity != null) {
        s.info({ tokens: u.used ?? u.tokens, capacity: u.size ?? u.capacity });
      }
      return;
    }
    if (!s.streaming()) return;
    if (u.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") s.text(part, u.content.text);
    if (["tool_call", "tool_call_update"].includes(u.sessionUpdate)) {
      part++;
      s.tool(u.toolCallId, u.title, format(u.content ?? u.rawOutput ?? u.rawInput), u.status || "running");
    }
  }, s.fail);
  return {
    close: wire.close,
    async init() {
      const caps = await wire.call("initialize", { protocolVersion: 1, clientCapabilities: {}, clientInfo: identity });
      supportsImage = Boolean(caps?.agentCapabilities?.promptCapabilities?.image);
      const params = { cwd: s.cwd, mcpServers: [] };
      if (s.remote) {
        if (!caps.agentCapabilities?.loadSession) throw new Error("This " + label + " version cannot load saved sessions.");
        await wire.call("session/load", { ...params, sessionId: s.remote });
      } else {
        const r = await wire.call("session/new", params);
        s.identify(r.sessionId);
        s.info({ model: r.models?.currentModelId });
      }
    },
    async prompt(text, images = []) {
      const blocks = [];
      if (supportsImage) {
        for (const img of images) {
          if (img?.base64 && img?.mimeType) blocks.push({ type: "image", data: img.base64, mimeType: img.mimeType });
        }
      }
      if (text || !blocks.length) blocks.push({ type: "text", text });
      const r = await wire.call("session/prompt", { sessionId: s.remote, prompt: blocks }, 0);
      s.done(r.stopReason === "end_turn" ? "" : r.stopReason);
    },
    async stop() { wire.send({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId: s.remote } }); }
  };
}

export function provider(session, open = connect) {
  const launch = (...args) => open(...args, session.host);
  return ({ codex, claude, agy: (s, o) => acp("agy", s, o), opencode: (s, o) => acp("opencode", s, o) })[session.agent](session, launch);
}
