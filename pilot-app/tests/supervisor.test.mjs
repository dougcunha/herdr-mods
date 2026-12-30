import test from "node:test";
import assert from "node:assert/strict";
import { createBatch, addTaskToBatch } from "../mods/pilot/model.js";
import { computeStatusSummary, drainInboxIntoBatch } from "../mods/pilot/supervisor-model.js";

test("computeStatusSummary prioritizes blocked > running > draft > idle", () => {
  const draft = createBatch({ title: "Staging", isStaging: true });
  addTaskToBatch(draft, { source: "jira", key: "W-1", site: "s", title: "A" });
  const sDraft = computeStatusSummary([draft]);
  assert.equal(sDraft.label, "Pilot · Draft (1)");
  assert.equal(sDraft.tone, "draft");
  assert.equal(sDraft.priorityBatchId, draft.id);

  const running = createBatch({ title: "Run" });
  running.status = "running";
  const tRun = addTaskToBatch(running, { source: "jira", key: "W-2", site: "s", title: "B" });
  tRun.status = "running";
  const sRun = computeStatusSummary([draft, running]);
  assert.equal(sRun.label, "Pilot · 1 running");
  assert.equal(sRun.priorityBatchId, running.id);

  tRun.status = "blocked";
  const sBlock = computeStatusSummary([draft, running]);
  assert.equal(sBlock.label, "Pilot · 1 blocked");
  assert.equal(sBlock.tone, "blocked");
  assert.equal(sBlock.priorityBatchId, running.id);
});

test("drainInboxIntoBatch skips keys already present in any active batch", () => {
  const staging = createBatch({ title: "Staging", isStaging: true });
  addTaskToBatch(staging, { source: "jira", key: "W-1", site: "s", title: "Existing", dedupeKey: "jira:s:W-1" });

  const res = drainInboxIntoBatch({
    stagingBatch: staging,
    allBatches: [staging],
    inbox: [
      { source: "jira", key: "W-1", site: "s", title: "Dup", dedupeKey: "jira:s:W-1" },
      { source: "jira", key: "W-2", site: "s", title: "New", dedupeKey: "jira:s:W-2" },
    ],
    defaults: { preset: "sdd", provider: "codex" },
  });
  assert.equal(res.addedCount, 1);
  assert.equal(res.skipped, 1);
  assert.equal(staging.tasks.length, 2);
  assert.equal(staging.tasks[1].agent.provider, "codex");
});

test("computeStatusSummary prefers non-archived batch over archived batch for priorityBatchId", () => {
  const archived = createBatch({ id: "b_arch", title: "Old Done" });
  archived.status = "done";
  archived.archived = true;
  const activeDone = createBatch({ id: "b_done", title: "Recent Done" });
  activeDone.status = "done";

  const summary = computeStatusSummary([archived, activeDone]);
  assert.equal(summary.priorityBatchId, "b_done");

  const onlyArchived = computeStatusSummary([archived]);
  assert.equal(onlyArchived.priorityBatchId, "b_arch");
});
