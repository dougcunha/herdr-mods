import test from "node:test";
import assert from "node:assert/strict";
import { dialogView, selectCommand, targetOf } from "../mods/agent-wall/target.js";

const spaces = [{ id: "s1", name: "herdr-mods", machine: null, active: true }, { id: "s2", name: "dconnect", machine: null, active: false }];
const panes = [
  { pane: "p1", terminal: "t1", branch: "main" }, { pane: "p2", terminal: "t2", branch: "feat/x" }, { pane: "p3", terminal: null, mod: "db" },
];

test("the target is the focused pane and its space", () => {
  assert.deepEqual(targetOf({ focused: { space: "s2", pane: "p2", terminal: "t2" }, panes, spaces }), { space: "dconnect", branch: "feat/x", machine: null, terminal: "t2" });
});

test("a terminal dialog has the focus without a pane", () => {
  assert.equal(targetOf({ focused: { space: "s2", pane: null, terminal: "t2" }, panes, spaces }).branch, "feat/x");
});

test("a mod pane gives the space only, and no focus gives the active space", () => {
  assert.deepEqual(targetOf({ focused: { space: "s1", pane: "p3", terminal: null }, panes, spaces }), { space: "herdr-mods", branch: null, machine: null, terminal: null });
  assert.equal(targetOf({ focused: null, panes, spaces }).terminal, null);
  assert.equal(targetOf({ focused: null, panes: [], spaces: [] }), null);
});

test("an agent selects its pane, a sub-agent without a pane the one of its parent", () => {
  const live = { panes, spaces };
  assert.deepEqual(selectCommand({ address: "t2", space: "s2" }, null, live), { name: "pane.focus", args: { pane: "p2" } });
  assert.deepEqual(selectCommand({ address: "t9" }, { address: "t1", space: "s1" }, live), { name: "pane.focus", args: { pane: "p1" } });
  assert.deepEqual(selectCommand({ address: "t9", space: "s2" }, null, live), { name: "space.select", args: { id: "s2" } });
  assert.equal(selectCommand({ address: "t9", space: "gone" }, null, live), null);
});

test("linked agents open in chat unless blocked or explicitly opened as a terminal", () => {
  const a = { app: "codex", status: "working" };
  const labels = { "resume.agent": "codex", "resume.session": "abcdef" };
  assert.deepEqual(dialogView(a, labels, true), { linked: true, chat: true });
  assert.deepEqual(dialogView(a, labels, true, "terminal"), { linked: true, chat: false });
  assert.equal(dialogView({ ...a, status: "blocked" }, labels, true).chat, false);
  assert.equal(dialogView(a, labels, false).linked, false);
  assert.equal(dialogView(a, {}, true).linked, false);
  assert.equal(dialogView({ ...a, app: "opencode" }, labels, true).linked, false);
});
