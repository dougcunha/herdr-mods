// The saved commands of the card menu. agent-wall, kanban and agent-cards hold the same copy of this file.
import { canReply } from "./reply.js";

// Keep plain strings literal, including commands saved before names were supported.
function lines(text) {
  const rows = new Set(text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  return [...rows].map((line) => {
    const match = /^\[([^\]]+)\]\s+(.+)$/.exec(line);
    return match?.[1].trim() ? { name: match[1].trim(), command: match[2] } : line;
  });
}

const editable = (item) => typeof item === "string" ? item : `[${item.name}] ${item.command}`;

export function provider(a) {
  const id = (a.app || a.program?.key || a.program?.name)?.trim().toLowerCase();
  return id === "claude" || id === "claude code" ? "claude-code" : id;
}

export function commands(config, id) {
  const global = config?.global ?? ["/exit"];
  const local = id && Object.hasOwn(config?.providers ?? {}, id) ? config.providers[id] : [];
  const labels = new Map();
  for (const item of [...global, ...local]) {
    const command = typeof item === "string" ? item : item.command;
    // A provider can rename a global command without adding a second row.
    if (!labels.has(command) || item.name) labels.set(command, item.name || command);
  }
  return { global: global.map(editable), local: local.map(editable), menu: [...labels.keys()], labels };
}

export function updateCommands(config, id, global, local) {
  const providers = { ...config?.providers };
  if (id) providers[id] = lines(local);
  return { global: lines(global), providers };
}

// The menu can outlive the agent or a change to its prompt.
export function canSend(target, agents, pickers) {
  const a = agents.find((item) => item.address === target.address);
  return Boolean(a && provider(a) === target.id && canReply(a) && !pickers.includes(a.address));
}
