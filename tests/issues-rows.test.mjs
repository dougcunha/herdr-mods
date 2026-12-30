import test from "node:test";
import assert from "node:assert/strict";
import { rows } from "../issues-app/mods/issues/rows.js";

const mk = (
  key,
  {
    priority = "High",
    status = "In Progress",
    cat = "indeterminate",
    rank = null,
    updated = "2026-01-01T00:00:00Z",
    parent = null,
    parentOnly = false,
  } = {},
) => ({
  key,
  rank,
  parentOnly,
  fields: {
    summary: key,
    priority: { name: priority },
    status: { name: status, statusCategory: { key: cat } },
    updated,
    parent: parent ? { key: parent } : null,
  },
});

const sample = [
  mk("WIN-100", { rank: "0|i00020:", parent: "WIN-10", updated: "2026-01-02T00:00:00Z" }),
  mk("WIN-9", { rank: "0|i00010:", parent: "WIN-10", updated: "2026-01-05T00:00:00Z" }),
  mk("WIN-10", { rank: "0|i00005:", status: "To Do", cat: "new", parentOnly: true, updated: "2026-01-01T00:00:00Z" }),
  mk("WIN-2", { rank: "0|i00030:", status: "To Do", cat: "new", updated: "2026-01-03T00:00:00Z" }),
  mk("#10", { priority: "Low", status: "Open", cat: "new", updated: "2026-01-04T00:00:00Z" }),
  mk("#2", { priority: "Low", status: "Open", cat: "new", updated: "2026-01-06T00:00:00Z" }),
];

test("epic grouping sorts roots and children naturally by key", () => {
  const groups = rows(sample, () => true, "priority", () => false, {
    groupBy: "epic",
    sortBy: "key",
    sortDir: "asc",
  });
  const highKeys = groups.find((g) => g.id === "high").rows.map((r) => r.issue.key);
  assert.deepEqual(highKeys, ["WIN-2", "WIN-10", "WIN-9", "WIN-100"]);
  const lowKeys = groups.find((g) => g.id === "low").rows.map((r) => r.issue.key);
  assert.deepEqual(lowKeys, ["#2", "#10"]);
});

test("epic grouping sorts roots and children by rank descending", () => {
  const groups = rows(sample, () => true, "priority", () => false, {
    groupBy: "epic",
    sortBy: "rank",
    sortDir: "desc",
  });
  const highKeys = groups.find((g) => g.id === "high").rows.map((r) => r.issue.key);
  assert.deepEqual(highKeys, ["WIN-2", "WIN-10", "WIN-100", "WIN-9"]);
});

test("status grouping orders by category, puts the issues under root nodes, excludes parentOnly, and sorts inside groups", () => {
  const groups = rows(sample, () => true, "priority", () => false, {
    groupBy: "status",
    sortBy: "key",
    sortDir: "asc",
  });
  assert.deepEqual(groups.map((g) => g.label), ["In Progress", "Open", "To Do"]);
  for (const g of groups) {
    for (const r of g.rows) {
      assert.equal(r.depth, 1);
      assert.equal(r.parent, g.node.key);
      assert.equal(r.hasKids, false);
      assert.equal(r.issue.parentOnly, false);
    }
  }
  assert.deepEqual(groups[0].rows.map((r) => r.issue.key), ["WIN-9", "WIN-100"]);
});

test("none grouping produces a flat list without header, excludes parentOnly, and sorts by rank and key", () => {
  const byRank = rows(sample, () => true, "priority", () => false, {
    groupBy: "none",
    sortBy: "rank",
    sortDir: "asc",
  });
  assert.equal(byRank.length, 1);
  assert.equal(byRank[0].hideHeader, true);
  const rankKeys = byRank[0].rows.map((r) => r.issue.key);
  assert.equal(rankKeys.includes("WIN-10"), false);
  assert.deepEqual(rankKeys.slice(0, 3), ["WIN-9", "WIN-100", "WIN-2"]);

  const byKey = rows(sample, () => true, "priority", () => false, {
    groupBy: "none",
    sortBy: "key",
    sortDir: "asc",
  });
  assert.deepEqual(byKey[0].rows.map((r) => r.issue.key), ["#2", "#10", "WIN-2", "WIN-9", "WIN-100"]);
});

const versioned = (key, versions, extra = {}) => ({ ...mk(key, extra), versions });
const v = (name, date = null, released = false) => ({ name, date, released });
const byVersion = (list, keep = () => true) => rows(list, keep, "priority", () => false, { groupBy: "version", sortBy: "key", sortDir: "asc" });
const shape = (groups) => groups.map((g) => [g.label, g.rows.map((r) => r.issue.key)]);

test("a collapsed status or version node keeps its total and hides only its own issues", () => {
  const list = [versioned("A-1", [v("1.0")]), versioned("A-2", [v("1.0")]), versioned("A-3", [], { status: "Done", cat: "done" })];
  for (const [groupBy, key] of [["status", "node-status-In Progress"], ["version", "node-version-1.0"]]) {
    const [first, second] = rows(list, () => true, "priority", (i) => i.key === key, { groupBy });
    assert.equal(first.collapsed, true);
    assert.equal(first.total, 2);
    assert.deepEqual(first.rows, []);
    assert.equal(second.collapsed, false);
    assert.deepEqual(second.rows.map((r) => r.issue.key), ["A-3"]);
  }
});

test("sprint grouping puts the open sprint first and issues without a sprint last", () => {
  const sp = (key, id, name, state, start = null) => ({ ...mk(key), sprint: id && { id, name, state, start } });
  const groups = rows([
    sp("A-1", null), sp("A-2", 1, "S1", "closed", "2026-01-01"), sp("A-3", 2, "S2", "closed", "2026-02-01"),
    sp("A-4", 5, "S5", "future"), sp("A-5", 4, "S4", "future", "2026-04-01"), sp("A-6", 3, "S3", "active"), sp("A-7", 9, "S3", "active"),
  ], () => true, "priority", () => false, { groupBy: "sprint" });
  assert.deepEqual(shape(groups), [
    ["S3", ["A-6"]], ["S3", ["A-7"]], ["S4", ["A-5"]], ["S5", ["A-4"]], ["S2", ["A-3"]], ["S1", ["A-2"]], ["No sprint", ["A-1"]],
  ]);
});

test("assignee grouping sorts by name with unassigned last, and folds by account", () => {
  const who = (key, accountId, displayName) => { const i = mk(key); i.fields.assignee = accountId && { accountId, displayName }; return i; };
  const groups = rows([who("A-1", null), who("A-2", "b", "Bia"), who("A-3", "a", "Ana"), who("A-4", "b", "Bia")],
    () => true, "priority", (i) => i.key === "node-assignee-a", { groupBy: "assignee", sortBy: "key" });
  assert.deepEqual(shape(groups), [["Ana", []], ["Bia", ["A-2", "A-4"]], ["Unassigned", ["A-1"]]]);
  assert.equal(groups[0].total, 1);
});

test("version grouping puts the next release first and issues without a version last", () => {
  const groups = byVersion([
    versioned("A-1", []),
    versioned("A-2", [v("1.0", "2026-01-01", true)]),
    versioned("A-3", [v("2.10")]),
    versioned("A-4", [v("2.9")]),
    versioned("A-5", [v("3.0", "2026-03-01")]),
    versioned("A-7", [v("2.0", "2026-02-01")]),
    versioned("A-6", [v("2.0", "2026-02-01")]),
    versioned("A-8", [v("2.0", "2026-02-01")], { parentOnly: true }),
  ]);
  assert.deepEqual(shape(groups), [
    ["2.0", ["A-6", "A-7"]], ["3.0", ["A-5"]], ["2.9", ["A-4"]], ["2.10", ["A-3"]], ["1.0", ["A-2"]], ["No fix version", ["A-1"]],
  ]);
  assert.equal(groups[0].total, 2);
  assert.equal(groups[0].date, "2026-02-01");
  assert.equal(groups[4].released, true);
});

test("version grouping shows an issue with several versions once, under the one that ships first", () => {
  const groups = byVersion([
    versioned("A-1", [v("1.0", "2026-01-01", true), v("3.0", "2026-03-01"), v("2.0", "2026-02-01")]),
    versioned("A-2", [v("3.0", "2026-03-01")]),
  ]);
  assert.deepEqual(shape(groups), [["2.0", ["A-1"]], ["3.0", ["A-2"]]]);
});

test("version grouping reads a stored list with only the names, honors the filter and accepts GitHub issues", () => {
  const old = mk("A-1");
  old.fields.fixVersions = ["2.0"];
  assert.deepEqual(shape(byVersion([old, mk("#2"), mk("A-3")], (i) => i.key !== "A-3")), [["2.0", ["A-1"]], ["No fix version", ["#2"]]]);
  assert.deepEqual(byVersion([]), []);
});

test("issues without a rank stay last when descending", () => {
  const list = [mk("A-1"), mk("A-2", { rank: "0|1:" }), mk("A-3", { rank: "0|2:" })];
  const [group] = rows(list, () => true, "priority", () => false, { groupBy: "none", sortBy: "rank", sortDir: "desc" });
  assert.deepEqual(group.rows.map((r) => r.issue.key), ["A-3", "A-2", "A-1"]);
});
