// The buttons of the other mods in the bar: which ones there are, from dock/panels.json and the shared settings of
// the Dock and Kanban bars. No Herdr imports, so the tests can load it. The drawing is in ./dock-ui.js.

export const DEFAULT_PINNED = ["files", "group-git"]; // the same as in tabs-dock and kanban
const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** The mod of an entry: its `mod`, or the mod of its command. */
export const entryMod = (e) => e.mod ?? (e.run === "mod.open" ? e.args?.name : String(e.run ?? "").includes(".") ? String(e.run).split(".")[0] : null);

/** The valid entries of the text of dock/panels.json. `mods`: a Set of the installed mods. Throws when the text is broken. */
export function readEntries(text, mods) {
  if (text == null) return [];
  const list = JSON.parse(text)?.panels, seen = new Set();
  if (!Array.isArray(list)) throw new Error('expected {"panels": [...]}');
  return list.filter((e) => {
    if (!e || !ID.test(String(e.id)) || seen.has(e.id) || typeof e.label !== "string" || !e.label || typeof e.icon !== "string" || !e.icon) return false;
    if (e.opens === "command" ? typeof e.run !== "string" || !e.run : !mods.has(e.mod)) return false;
    seen.add(e.id);
    return true;
  });
}

/** The ids of the pinned buttons, from the shared key kanban.barButtons. */
export const pinnedIds = (value) => (Array.isArray(value?.pinned) ? [...new Set(value.pinned.filter((s) => typeof s === "string"))] : [...DEFAULT_PINNED]);

/** What the bar and its Apps menu show.
 *  panels: [{ id, label, icon, tabs: [{ id, title, content }] }], one tab for each panel of a group
 *  views: the entries that open in a tab in the other layouts; commands: the tools, a pinned action under its group */
export function dockItems({ entries, mods, off = new Set(), hidden = new Set(), icons = {} }) {
  const live = entries.filter((e) => !off.has(entryMod(e)));
  // files-md and git-client take the place of Herdr's own panels while they are installed and on.
  const pick = (mod, original) => (mods.has(mod) && !off.has(mod) ? mod : original);
  const panels = [
    { id: "files", label: "Files", icon: icons.files, tabs: [{ id: "files", title: "Files", content: { mod: pick("files-md", "files") } }] },
    { id: "group-git", label: "Git", icon: icons.git, tabs: [{ id: "changes", title: "Repository", content: { mod: pick("git-client", "changes") } }] },
  ];
  const isPanel = (e) => e.opens !== "command" && e.opens !== "tab";
  for (const e of live.filter((e) => isPanel(e) && e.id !== "files" && e.id !== "changes")) {
    const tab = { id: e.id, title: e.label, content: { mod: e.mod, ...(e.props ? { props: e.props } : {}) } };
    const id = e.group ? `group-${e.group}` : e.id, known = e.group && panels.find((p) => p.id === id);
    if (known) known.tabs.push(tab);
    else panels.push({ id, label: e.group ? e.group[0].toUpperCase() + e.group.slice(1) : e.label, icon: e.icon, tabs: [tab] });
  }
  const tools = live.filter((e) => e.opens === "command" && e.run !== "layout.switch" && !hidden.has(e.id));
  const isSub = (e) => Boolean(e.group && e.section === "pinned");
  const heads = tools.filter((e) => !isSub(e));
  const under = new Set(), commands = [];
  for (const e of heads) {
    commands.push({ ...e, nested: false });
    if (!e.group || under.has(e.group)) continue;
    under.add(e.group);
    commands.push(...tools.filter((s) => isSub(s) && s.group === e.group).map((s) => ({ ...s, nested: true })));
  }
  commands.push(...tools.filter((s) => isSub(s) && !under.has(s.group)).map((s) => ({ ...s, nested: false })));
  return { panels, views: live.filter((e) => e.opens === "tab"), commands };
}

/** The panel and the tab that a button id or a panel id of dock/panels.json means, or null. */
export function findPanel(panels, id) {
  for (const panel of panels) {
    const tab = panel.id === id ? panel.tabs[0] : panel.tabs.find((x) => x.id === id);
    if (tab) return { panel, tab };
  }
  return null;
}
