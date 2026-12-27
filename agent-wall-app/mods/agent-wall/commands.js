import { canReply } from "./reply.js";

// One literal terminal submission per line. Preserve spaces inside arguments.
export function lines(text) {
  return [...new Set(text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))];
}

export function provider(a) {
  const id = (a.app || a.program?.key || a.program?.name)?.trim().toLowerCase();
  return id === "claude" || id === "claude code" ? "claude-code" : id;
}

export function commands(config, id) {
  const global = config?.global ?? ["/exit"];
  const local = id && Object.hasOwn(config?.providers ?? {}, id) ? config.providers[id] : [];
  return { global, local, menu: [...new Set([...global, ...local])] };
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
