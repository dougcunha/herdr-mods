// Provider-neutral session manager unifying Terminal-backed and Structured modes.
// Pure JS (no gpui-kit or herdr imports) so Node tests can exercise it directly.

import { groupTools } from "./binding.js";

export function mergeCatalog(diskItems = [], protocolItems = []) {
  const map = new Map();
  for (const item of diskItems ?? []) {
    if (!item?.name || !item?.trigger) continue;
    map.set(item.trigger + "\0" + item.name, item);
  }
  for (const item of protocolItems ?? []) {
    if (!item?.name || !item?.trigger) continue;
    map.set(item.trigger + "\0" + item.name, item);
  }
  return [...map.values()];
}

export function sessionCapabilities(desc) {
  if (desc?.mode === "structured") {
    return {
      mode: "structured",
      streaming: true,
      approvals: true,
      questions: ["codex", "claude"].includes(desc.agent),
      canStop: true,
      hasTerminal: Boolean(desc.terminal),
      canHandoffToTerminal: Boolean(desc.remote && desc.state === "Ready"),
    };
  }
  return {
    mode: "terminal",
    streaming: false,
    approvals: false,
    questions: false,
    canStop: false,
    hasTerminal: true,
    canHandoffToTerminal: false,
    canPromoteToStructured: Boolean(desc?.id && desc?.agent && !desc?.offline),
  };
}

export class SessionManager {
  constructor({ readTerminal, sendTerminal, rpc, prepareStructured } = {}) {
    this.readTerminal = readTerminal;
    this.sendTerminal = sendTerminal;
    this.rpc = rpc;
    this.prepareStructured = prepareStructured;
  }

  async load(ctx) {
    if (ctx.mode === "structured") {
      if (!this.rpc) throw new Error("Structured helper is not available.");
      const { rows = [], chat } = await this.rpc("sync", { id: ctx.id, rev: ctx.rev, offset: ctx.offset || 0 });
      if (!chat) return { rows, session: null };
      return {
        rows,
        session: {
          ...chat,
          mode: "structured",
          items: groupTools(chat.items ?? []),
          capabilities: sessionCapabilities({
            mode: "structured",
            agent: chat.agent,
            remote: chat.remote,
            state: chat.state,
            terminal: ctx.terminal,
          }),
        },
      };
    }
    if (!this.readTerminal) throw new Error("Terminal reader is not available.");
    const data = await this.readTerminal(ctx);
    if (!data?.items) return { session: null, rev: data?.rev };
    return {
      session: {
        ...data,
        mode: "terminal",
        agent: ctx.agent,
        state: ctx.status || "idle",
        requests: [],
        commands: [],
        items: groupTools(data.items),
        capabilities: sessionCapabilities({
          mode: "terminal",
          id: ctx.id,
          agent: ctx.agent,
          offline: ctx.offline,
        }),
      },
    };
  }

  async send(ctx, payload) {
    if (ctx.mode === "structured") {
      if (!this.rpc) throw new Error("Structured helper is not available.");
      let text = payload.text ?? "";
      let images = payload.images ?? [];
      if (payload.files?.length && this.prepareStructured) {
        const prepared = await this.prepareStructured(text, payload.files, ctx);
        text = prepared.text;
        images = prepared.images ?? [];
      }
      const params = {
        id: ctx.id,
        text,
        cwd: ctx.cwd,
        space: ctx.space,
        machine: ctx.machine,
        agent: ctx.agent,
        rev: ctx.rev,
      };
      if (images.length) params.images = images;
      const id = await this.rpc("send", params);
      return { id, queued: false, error: null };
    }
    if (!this.sendTerminal) throw new Error("Terminal sender is not available.");
    const result = await this.sendTerminal(ctx, payload);
    return { id: ctx.id, queued: Boolean(result?.queued), error: result?.error ?? null };
  }

  async stop(ctx) {
    if (ctx.mode !== "structured") throw new Error("Stop is only available for structured sessions.");
    if (!this.rpc) throw new Error("Structured helper is not available.");
    return this.rpc("stop", { id: ctx.id, turn: ctx.turn });
  }

  async answer(ctx, { request, allow, answers }) {
    if (ctx.mode !== "structured") throw new Error("Answers are only available for structured sessions.");
    if (!this.rpc) throw new Error("Structured helper is not available.");
    return this.rpc("answer", answers !== undefined ? { id: ctx.id, request, answers } : { id: ctx.id, request, allow });
  }

  async remove(ctx) {
    if (ctx.mode !== "structured") throw new Error("Remove is only available for structured sessions.");
    if (!this.rpc) throw new Error("Structured helper is not available.");
    return this.rpc("delete", { id: ctx.id, rev: ctx.rev });
  }

  async releaseToTerminal(ctx) {
    if (ctx.mode !== "structured") throw new Error("Handoff to Terminal is only available for structured sessions.");
    if (!this.rpc) throw new Error("Structured helper is not available.");
    return this.rpc("release", { id: ctx.id, rev: ctx.rev });
  }

  async attachFromTerminal(ctx) {
    if (!this.rpc) throw new Error("Structured helper is not available.");
    return this.rpc("attach", {
      agent: ctx.agent,
      remote: ctx.remote,
      cwd: ctx.cwd,
      machine: ctx.machine ?? null,
      space: ctx.space,
      title: ctx.title,
    });
  }
}
