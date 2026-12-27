// Run with node --test agent-wall-app/tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { dockItems, findPanel, pinnedIds, readEntries } from "../mods/agent-wall/dock.js";

const mods = new Set(["files-md", "git-client", "ci-dash", "git-dash", "prs", "insights", "quick-actions"]);
const file = JSON.stringify({ panels: [
  { id: "ci", label: "CI", icon: "ci.svg", mod: "ci-dash" },
  { id: "repos", label: "Cleanup", icon: "r.svg", mod: "git-dash", props: { root: "D:/x" }, group: "git" },
  { id: "prs", label: "Pull requests", icon: "p.svg", mod: "prs", group: "git" },
  { id: "insights", label: "Insights", icon: "i.svg", mod: "insights", opens: "tab" },
  { id: "kanban", label: "Kanban", icon: "k.svg", opens: "command", run: "layout.switch", args: { name: "kanban" } },
  { id: "qa-1", label: "Sync", icon: "z.svg", opens: "command", run: "quick-actions.run-1", group: "quick-actions", section: "pinned" },
  { id: "quick-actions", label: "Actions", icon: "a.svg", opens: "command", run: "mod.open", args: { name: "quick-actions" }, group: "quick-actions" },
  { id: "gone", label: "Gone", icon: "g.svg", mod: "not-installed" },
  { id: "ci", label: "Twice", icon: "ci.svg", mod: "ci-dash" },
] });
const entries = readEntries(file, mods);
const ids = (list) => list.map((x) => x.id);

test("dock: skips broken, repeated and not installed entries", () => {
  assert.deepEqual(ids(entries), ["ci", "repos", "prs", "insights", "kanban", "qa-1", "quick-actions"]);
  assert.deepEqual(readEntries(null, mods), []);
  assert.throws(() => readEntries("{}", mods));
});

test("dock: the Git panels are tabs of one button, and the pinned actions go under Quick Actions", () => {
  const d = dockItems({ entries, mods });
  assert.deepEqual(ids(d.panels), ["files", "group-git", "ci"]);
  assert.deepEqual(ids(d.panels[1].tabs), ["changes", "repos", "prs"]);
  assert.deepEqual(d.panels[1].tabs[1].content, { mod: "git-dash", props: { root: "D:/x" } });
  assert.deepEqual(ids(d.views), ["insights"]);
  assert.deepEqual(d.commands.map((c) => [c.id, c.nested]), [["quick-actions", false], ["qa-1", true]]);
});

test("dock: a mod that is off has no button, and Herdr's own panel takes the place of files-md", () => {
  const d = dockItems({ entries, mods, off: new Set(["ci-dash", "files-md", "prs", "quick-actions"]) });
  assert.deepEqual(ids(d.panels), ["files", "group-git"]);
  assert.equal(d.panels[0].tabs[0].content.mod, "files");
  assert.deepEqual(ids(d.panels[1].tabs), ["changes", "repos"]);
  assert.deepEqual(d.commands, []);
  assert.deepEqual(ids(dockItems({ entries, mods, hidden: new Set(["qa-1"]) }).commands), ["quick-actions"]);
});

test("dock: finds a panel by its button or by its own id", () => {
  const { panels } = dockItems({ entries, mods });
  assert.equal(findPanel(panels, "group-git").tab.id, "changes");
  assert.equal(findPanel(panels, "prs").panel.id, "group-git");
  assert.equal(findPanel(panels, "nothing"), null);
});

test("dock: the pinned buttons, with Files and Git when nothing is saved", () => {
  assert.deepEqual(pinnedIds(null), ["files", "group-git"]);
  assert.deepEqual(pinnedIds({ pinned: ["ci", "ci", 3] }), ["ci"]);
  assert.deepEqual(pinnedIds({ pinned: [] }), []);
});
