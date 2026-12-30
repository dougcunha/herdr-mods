// The selected agent and space: the ones with the focus of Herdr. The buttons of the other mods (Git, CI, Specs) work
// there. No Herdr imports, so the tests can load it.

/** What the bar shows: { space, branch, machine, terminal }, or null without a space. `focused`, `panes`, `spaces`: the
 *  values of the Herdr functions. A terminal dialog has the focus as a terminal without a pane. */
export function targetOf({ focused, panes, spaces }) {
  const space = spaces.find((s) => s.id === focused?.space) ?? spaces.find((s) => s.active);
  if (!space) return null;
  const pane = panes.find((p) => (focused?.pane ? p.pane === focused.pane : Boolean(focused?.terminal) && p.terminal === focused.terminal));
  return { space: space.name, branch: pane?.branch ?? null, machine: space.machine ?? null, terminal: pane?.terminal ?? focused?.terminal ?? null };
}

/** The command that selects the agent `a`: { name, args }, or null when it is not in this window. A sub-agent without a
 *  pane selects the pane of `parent`, else its space. An unknown id would show an error toast. */
export function selectCommand(a, parent, { panes, spaces }) {
  const pane = panes.find((p) => p.terminal && p.terminal === a.address) ?? panes.find((p) => p.terminal && p.terminal === parent?.address);
  if (pane) return { name: "pane.focus", args: { pane: pane.pane } };
  const space = spaces.find((s) => s.id === (a.space ?? parent?.space));
  return space ? { name: "space.select", args: { id: space.id } } : null;
}

export function dialogView(a, labels, enabled, requested) {
  const provider = labels?.["resume.agent"];
  const apps = { claude: "claude-code", codex: "codex", agy: "antigravity", opencode: "opencode" };
  const linked = enabled && Object.hasOwn(apps, provider) && apps[provider] === a.app &&
    /^[a-zA-Z0-9_-]{6,80}$/.test(labels?.["resume.session"] || "");
  return { linked, chat: linked && (requested ? requested === "chat" : a.status !== "blocked") };
}
