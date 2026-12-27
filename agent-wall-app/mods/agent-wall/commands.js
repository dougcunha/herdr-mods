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

// Both the card header and its context menu use these actions in this order.
export function cardActions(a, { hidden, expanded, rename, duplicate }) {
  if (hidden) return [{ id: "restore", icon: "eye", label: "Show this agent again", active: true }];
  const actions = [];
  if (!a.demo) {
    if (a.status === "idle" && canReply(a)) actions.push({ id: "reply", icon: "reply", label: "Reply" });
    if (a.wait) actions.push({ id: "notwait", icon: "check", label: "Not waiting" });
    if (a.tab && rename) actions.push({ id: "rename", icon: "pencil", label: "Rename the tab" });
    if (a.pane && duplicate) actions.push({ id: "clone", icon: "copy", label: "Duplicate this agent" });
    if (!a.sub) actions.push({ id: "pin", icon: "pin", label: a.pinned ? "Unpin" : "Pin to the top of its status", active: a.pinned });
    actions.push({ id: "hide", icon: "eye-off", label: "Hide this agent" });
  }
  if (a.status === "idle" && !a.asks) actions.push({
    id: "expand", icon: expanded ? "chevron-up" : "chevron-down", label: expanded ? "Show less" : "Show the last lines",
  });
  return actions;
}
