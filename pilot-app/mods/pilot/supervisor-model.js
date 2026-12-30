// Pure supervisor status-summary & inbox-drain helpers.
// Zero herdr/gpui imports: tested directly with `node --test`.

import { batchCounts, addTaskToBatch, collectActiveDedupeKeys } from "./model.js";

/** Compute compact status-bar chip summary with priority: blocked > running > draft > idle. */
export function computeStatusSummary(batches = [], { now = Date.now(), strategyRunning = false } = {}) {
  let runningBatches = 0;
  let runningTasks = 0;
  let blockedTasks = 0;
  let queuedTasks = 0;
  let rateLimitedTasks = 0;
  let draftBatches = 0;
  let stagingTaskCount = 0;
  let blockedBatchId = null;
  let runningBatchId = null;
  let stagingBatchId = null;
  let latestActiveBatchId = null;
  let latestBatchId = null;

  for (const b of batches) {
    if (!b) continue;
    if (!latestBatchId) latestBatchId = b.id;
    if (!b.archived && !latestActiveBatchId) latestActiveBatchId = b.id;
    const c = batchCounts(b);
    if (b.status === "running") {
      runningBatches++;
      runningTasks += c.running;
      blockedTasks += c.blocked;
      queuedTasks += c.queued;
      rateLimitedTasks += c.rateLimited;
      if (c.blocked > 0 && !blockedBatchId) blockedBatchId = b.id;
      if (!runningBatchId) runningBatchId = b.id;
    } else if (b.status === "draft") {
      draftBatches++;
      if (b.isStaging) {
        stagingTaskCount += c.total;
        stagingBatchId = b.id;
      }
    }
  }

  const priorityBatchId = blockedBatchId || runningBatchId || stagingBatchId || latestActiveBatchId || latestBatchId;
  let label = "Pilot";
  let tone = "idle";
  if (blockedTasks > 0) {
    label = `Pilot · ${blockedTasks} blocked`;
    tone = "blocked";
  } else if (strategyRunning) {
    label = "Pilot · planning…";
    tone = "running";
  } else if (runningTasks > 0 || runningBatches > 0) {
    label = `Pilot · ${runningTasks || runningBatches} running`;
    tone = "running";
  } else if (rateLimitedTasks > 0) {
    label = `Pilot · ${rateLimitedTasks} limited`;
    tone = "warning";
  } else if (stagingTaskCount > 0) {
    label = `Pilot · Draft (${stagingTaskCount})`;
    tone = "draft";
  }

  return {
    updatedAt: now,
    runningBatches,
    runningTasks,
    blockedTasks,
    queuedTasks,
    rateLimitedTasks,
    draftBatches,
    stagingTaskCount,
    priorityBatchId,
    label,
    tone,
  };
}

/** Drain staging inbox items into the staging Draft batch, skipping existing active keys. */
export function drainInboxIntoBatch({ stagingBatch, allBatches = [], inbox = [], defaults = {} }) {
  const seen = new Set(collectActiveDedupeKeys(allBatches));
  const added = [];
  let skipped = 0;
  for (const item of Array.isArray(inbox) ? inbox : []) {
    const dk = item?.dedupeKey || "";
    if (dk && seen.has(dk)) {
      skipped++;
      continue;
    }
    const task = addTaskToBatch(stagingBatch, item, defaults);
    if (dk) seen.add(dk);
    added.push(task);
  }
  return { added, skipped, addedCount: added.length };
}

/** Only bind the tab requested for this launch, never Core's setup shell. */
export function setupHandoff(rt, jobs, spaces, now = Date.now()) {
  const pending = rt.pendingSetup;
  const job = jobs.find(j => pending.jobId && j.id === pending.jobId);
  if (job?.state === "failed") return { error: job.error || "Worktree setup failed." };
  const spaceId = job?.spaceId || rt.spaceId;
  const tabs = spaces.find(s => s.id === spaceId)?.tabs ?? [];
  const matches = tabs.filter(t => t.name === pending.tabName && !rt.previousTabIds?.includes(t.id));
  if (matches.length === 1) return { spaceId, tabId: matches[0].id };
  if (job?.state === "setup" || (!job && tabs.some(t => t.name === "setup"))) return null;
  if (now - (job?.ended || Date.parse(rt.launchedAt)) < 60000) return null;
  return { error: "Could not identify the agent tab after worktree setup." };
}

/** Native done may describe the shell before the agent has even started. */
export function observedStatus(rt, status, missing, now = Date.now()) {
  const expired = now - Date.parse(rt.launchedAt || rt.startedAt) >= 60000;
  if (missing) return expired ? "failed" : "";
  if (status !== "done") return status;
  if (rt.workingLaunch === rt.launchedAt && rt.launchedAt) return "done";
  return expired ? "unverified" : "";
}

export function canAutoClean(batch) {
  return batch.tasks.every(t => t.status === "done" &&
    (t.kind !== "impl" || t.runtime?.deliveryVerified === true));
}
