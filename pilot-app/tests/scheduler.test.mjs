import test from "node:test";
import assert from "node:assert/strict";
import { createBatch, addTaskToBatch, addWaveToBatch } from "../mods/pilot/model.js";
import {
  parseMachineLimits, findShareCycles, resolveWorktreeKey, computeReadyTasks, isWaveComplete, isBatchComplete,
} from "../mods/pilot/scheduler.js";

test("concurrency cap queues excess ready tasks and honors machine overrides", () => {
  const b = createBatch({ title: "B1" });
  b.status = "running";
  for (let i = 1; i <= 5; i++) {
    addTaskToBatch(b, { source: "jira", key: `P-${i}`, site: "s", title: `Task ${i}`, machine: "local" });
  }
  const r = computeReadyTasks([b], { defaultCap: 4 });
  assert.equal(r.toLaunch.length, 4);
  assert.equal(r.toQueue.length, 1);
  assert.equal(r.toQueue[0].reason, "concurrency_cap");

  const limits = parseMachineLimits(4, '{"linux-dev":2}');
  assert.equal(limits.limitFor("local"), 4);
  assert.equal(limits.limitFor("linux-dev"), 2);
});

test("shared worktrees serialize and detect cycles; wave gate blocks next wave", () => {
  const b = createBatch({ title: "B2" });
  b.status = "running";
  b.waves[0].pauseAfter = true;

  const t1 = addTaskToBatch(b, { source: "jira", key: "W-1", site: "s", title: "Base" });
  const t2 = addTaskToBatch(b, { source: "jira", key: "W-2", site: "s", title: "Child", worktreeMode: "share", shareWithTaskId: t1.id });
  assert.equal(resolveWorktreeKey(t1, b), resolveWorktreeKey(t2, b));

  const first = computeReadyTasks([b], { defaultCap: 4 });
  assert.deepEqual(first.toLaunch.map((x) => x.task.id), [t1.id]);
  assert.equal(first.toQueue[0].reason, "waiting_shared_worktree");

  const w2 = addWaveToBatch(b);
  const t3 = addTaskToBatch(b, { source: "jira", key: "W-3", site: "s", title: "Later", waveId: w2.id });
  t1.status = "done";
  t1.runtime.worktreePath = "D:/wt/w1";
  t2.status = "done";
  assert.equal(isWaveComplete(b, b.waves[0].id), true);

  const gated = computeReadyTasks([b], { defaultCap: 4 });
  assert.equal(gated.toLaunch.length, 0);
  assert.equal(gated.pausedWaves.length, 1);

  b.waves[0].gateApproved = true;
  const ungated = computeReadyTasks([b], { defaultCap: 4 });
  assert.deepEqual(ungated.toLaunch.map((x) => x.task.id), [t3.id]);

  t3.status = "done";
  assert.equal(isBatchComplete(b), true);

  // Cycle check
  t1.worktree.mode = "share";
  t1.worktree.shareWithTaskId = t2.id;
  t2.worktree.mode = "share";
  t2.worktree.shareWithTaskId = t1.id;
  assert.equal(findShareCycles(b).length, 2);
});

test("share child fails instead of deadlocking when parent terminates without worktreePath", () => {
  const b = createBatch({ title: "FailShare" });
  b.status = "running";
  const parent = addTaskToBatch(b, { source: "jira", key: "P-1", site: "s", title: "Parent" });
  const child = addTaskToBatch(b, { source: "jira", key: "P-2", site: "s", title: "Child", worktreeMode: "share", shareWithTaskId: parent.id });
  parent.status = "failed";
  parent.runtime.worktreePath = "";

  const res = computeReadyTasks([b], { defaultCap: 4 });
  assert.equal(res.toLaunch.length, 0);
  assert.equal(res.toQueue.length, 0);
  assert.equal(res.toFail.length, 1);
  assert.equal(res.toFail[0].taskId, child.id);
  assert.match(res.toFail[0].error, /without creating a worktree/i);
});
