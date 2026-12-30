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

import { rerunDraft, addWaveToBatch } from "../mods/pilot/model.js";
import { setupHandoff, observedStatus, canAutoClean } from "../mods/pilot/supervisor-model.js";

test("startup done and missing terminal cannot complete a launch", () => {
  const rt = { launchedAt: new Date(0).toISOString() };
  assert.equal(observedStatus(rt, "done", false, 12000), "");
  assert.equal(observedStatus(rt, "", true, 9000), "");
  assert.equal(observedStatus(rt, "done", false, 61000), "unverified");
  rt.workingLaunch = rt.launchedAt;
  assert.equal(observedStatus(rt, "done", false, 62000), "done");
  assert.equal(observedStatus(rt, "", true, 62000), "failed");
  rt.launchedAt = new Date(63000).toISOString();
  assert.equal(observedStatus(rt, "done", false, 64000), "");
});

test("automatic cleanup requires verified implementation and successful siblings", () => {
  const batch = createBatch();
  const task = addTaskToBatch(batch, { kind: "impl" });
  task.status = "done";
  assert.equal(canAutoClean(batch), false);
  task.runtime.deliveryVerified = true;
  assert.equal(canAutoClean(batch), true);
  addTaskToBatch(batch, { kind: "qa" }).status = "failed";
  assert.equal(canAutoClean(batch), false);
});

test("reruns preserve configuration and remap shared tasks without mutating history", () => {
  const b = createBatch({ code: "QNOW" });
  const a = addTaskToBatch(b, { branch: "agent/a", model: "example" });
  const w = addWaveToBatch(b);
  const child = addTaskToBatch(b, { waveId: w.id, worktreeMode: "share", shareWithTaskId: a.id });
  b.status = a.status = child.status = "done";
  b.report = { counts: {} };
  a.runtime.cleanup = { branchDeleted: true };
  const before = JSON.stringify(b);
  const copy = rerunDraft(b, "P2");
  assert.equal(copy.status, "draft");
  assert.equal(copy.report, null);
  assert.equal(copy.tasks[0].worktree.branch, "agent/a");
  assert.deepEqual(copy.tasks[0].agent, a.agent);
  assert.notEqual(copy.tasks[0].id, a.id);
  assert.equal(copy.tasks[1].worktree.shareWithTaskId, copy.tasks[0].id);
  assert.equal(copy.tasks[1].waveId, copy.waves[1].id);
  const retry = rerunDraft(b, "P3", child);
  assert.equal(retry.tasks.length, 1);
  assert.equal(retry.tasks[0].status, "pending");
  assert.equal(retry.tasks[0].worktree.mode, "new");
  assert.equal(JSON.stringify(b), before);
});

test("P1 waits for the agent tab even when setup takes longer than the launch grace period", () => {
  const rt = {
    spaceId: "pis", launchedAt: new Date(0).toISOString(),
    pendingSetup: { jobId: "j1", tabName: "[P1] WIN-3741" },
  };
  const setup = { id: "old", name: "setup" };
  const agent = { id: "new", name: rt.pendingSetup.tabName };
  const space = { id: "pis", tabs: [setup] };
  const job = { id: "j1", state: "setup", spaceId: "pis" };
  assert.equal(setupHandoff(rt, [job], [space], 90000), null);
  assert.equal(setupHandoff(rt, [], [space], 90000), null);
  space.tabs.push(agent);
  assert.deepEqual(setupHandoff(rt, [job], [space], 91000), { spaceId: "pis", tabId: "new" });
  job.state = "done";
  job.spaceId = "replacement";
  job.ended = 93000;
  assert.equal(setupHandoff(rt, [job], [space], 94000), null);
  assert.deepEqual(setupHandoff(rt, [job], [space, { id: "replacement", tabs: [agent] }], 95000),
    { spaceId: "replacement", tabId: "new" });
  assert.match(setupHandoff(rt, [job], [], 160000).error, /agent tab/);
  job.state = "failed";
  job.error = "Setup exited with code 1";
  assert.equal(setupHandoff(rt, [job], [space], 97000).error, job.error);
});
