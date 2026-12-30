const apps = { claude: "claude-code", codex: "codex", agy: "antigravity", opencode: "opencode" };

export function binding(source, focus, agents, terminals) {
  const address = source === "agent" ? focus?.agent : focus?.shown || focus?.terminal;
  const a = agents.find(a => a.address === address);
  if (!a) return null;
  const labels = terminals.find(t => t.address === address)?.labels ?? {};
  const agent = labels["resume.agent"], id = labels["resume.session"];
  const valid = Object.hasOwn(apps, agent) && apps[agent] === a.app && /^[a-zA-Z0-9_-]{6,80}$/.test(id || "");
  const machine = address.includes("/") ? address.split("/")[0] : null;
  return { a, address, agent, machine, id: valid ? id : null, key: JSON.stringify([address, a.app, valid ? id : null]) };
}

export function groupTools(items) {
  const groups = [];
  for (const item of items) {
    if (item.kind !== "tool") { groups.push(item); continue; }
    let last = groups.at(-1);
    if (last?.kind !== "group") {
      last = { kind: "group", id: "batch-" + item.id, tools: [] };
      groups.push(last);
    }
    last.tools.push(item);
  }
  return groups.map(g => g.tools?.length === 1 ? g.tools[0] : g);
}

export function matchesTerminal(target, current) {
  return current.state === "live" && current.address === target.address &&
    current.status?.app === target.a.app && current.status.state !== "blocked" &&
    current.labels?.["resume.agent"] === target.agent && current.labels?.["resume.session"] === target.id;
}

export function visible(tree, id) {
  if (!tree || tree.hidden) return false;
  if (tree.id === id) return true;
  return (tree.children || []).some(child =>
    (tree.type !== "stack" || !tree.active || tree.active === child.id) && visible(child, id));
}

export function find(tree, id) {
  if (!tree || tree.id === id) return tree;
  for (const child of tree.children ?? []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
}

export function canSubmit(target, current) {
  return !!target?.id && current?.key === target.key && !current.a.offline &&
    ["idle", "done", "working", "waiting"].includes(current.a.status);
}
