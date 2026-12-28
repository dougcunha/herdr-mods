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

test("status grouping orders by category, flattens rows, excludes parentOnly, and sorts inside groups", () => {
  const groups = rows(sample, () => true, "priority", () => false, {
    groupBy: "status",
    sortBy: "key",
    sortDir: "asc",
  });
  assert.deepEqual(groups.map((g) => g.label), ["In Progress", "Open", "To Do"]);
  for (const g of groups) {
    for (const r of g.rows) {
      assert.equal(r.depth, 0);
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

test("issues without a rank stay last when descending", () => {
  const list = [mk("A-1"), mk("A-2", { rank: "0|1:" }), mk("A-3", { rank: "0|2:" })];
  const [group] = rows(list, () => true, "priority", () => false, { groupBy: "none", sortBy: "rank", sortDir: "desc" });
  assert.deepEqual(group.rows.map((r) => r.issue.key), ["A-3", "A-2", "A-1"]);
});
