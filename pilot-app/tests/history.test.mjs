import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createBatch, historySelection, isStagingDraft, sortBatchesForSidebar, toggleHistorySelection } from "../mods/pilot/model.js";

const done = id => ({ ...createBatch({ id }), status: "done", report: { id } });

test("selection toggles individual rows and all eligible history rows", () => {
  const a = done("a"), b = done("b");
  const rows = [a, b, { ...done("c"), archived: true }, createBatch(), { id: "r", status: "running" }];
  const eligible = historySelection(rows, new Set(rows.map(t => t.id)), false);
  assert.deepEqual(eligible, [a, b]);
  const one = toggleHistorySelection(new Set(), [a]);
  const all = toggleHistorySelection(one, eligible);
  assert.deepEqual([...all], ["a", "b"]);
  assert.equal(toggleHistorySelection(all, eligible).size, 0);
  assert.equal(historySelection(rows, all, true).length, 0);
});

test("a done batch that still has the staging flag is a normal history row", () => {
  const flagged = { ...done("old"), isStaging: true, updatedAt: "2026-12-29T00:00:00Z" };
  const recent = { ...done("new"), updatedAt: "2026-12-31T00:00:00Z" };
  const draft = createBatch({ id: "draft", isStaging: true });
  assert.deepEqual(historySelection([flagged, draft], new Set(["old", "draft"]), false), [flagged]);
  assert.equal(isStagingDraft(flagged), false);
  assert.equal(isStagingDraft(draft), true);
  assert.deepEqual(sortBatchesForSidebar([flagged, recent, draft]).map(b => b.id), ["draft", "new", "old"]);
});

test("history operations preserve reports, reject stale selections, and delete only confirmed IDs", async () => {
  // Isolate the Herdr imports and all file operations in memory.
  const model = new URL("../mods/pilot/model.js", import.meta.url);
  const source = (await readFile(new URL("./store.js", model), "utf8"))
    .replace(/import .* from "herdr";/, `
      const files = new Map();
      const appHome = () => "/test", shared = () => 0, setShared = () => {};
      const readTextFile = async path => files.get(path);
      const writeTextFile = async (path, data) => files.set(path, data);
    `)
    .replace('import * as fs from "fs/promises";', 'const fs = { mkdir: async () => {}, unlink: async path => files.delete(path) };')
    .replace('"./model.js"', JSON.stringify(model.href));
  const store = await import("data:text/javascript," + encodeURIComponent(source));
  for (const batch of [done("a"), done("b"), done("keep"), createBatch({ id: "draft" })]) {
    await store.saveBatch(batch);
  }
  const ids = new Set(["a", "b"]);
  await assert.rejects(store.updateHistory(new Set(["draft", "a"]), false, "delete"));
  await store.updateHistory(ids, false, "archive");
  await assert.rejects(store.updateHistory(ids, false, "delete"));
  assert.equal((await store.loadBatch("a")).archived, true);
  await store.updateHistory(ids, true, "restore");
  assert.deepEqual((await store.loadBatch("b")).report, { id: "b" });
  await store.updateHistory(ids, false, "delete");
  assert.equal(await store.loadBatch("a"), null);
  assert.equal(await store.loadBatch("b"), null);
  assert.deepEqual((await store.loadAllBatches()).map(b => b.id).sort(), ["draft", "keep"]);
});
