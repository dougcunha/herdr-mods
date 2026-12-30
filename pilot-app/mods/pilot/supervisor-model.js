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
