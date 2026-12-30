// Pure Wave/worktree/concurrency scheduler for Pilot batches.
// Zero herdr/gpui imports: tested directly with `node --test`.

import { TASK_TERMINAL_STATES } from "./model.js";

const ACTIVE_SLOT_STATES = new Set(["running", "blocked"]);
const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** Parse global + per-machine concurrency limits. */
export function parseMachineLimits(defaultCap = 4, rawMap = "") {
  const cap = Math.max(1, Math.min(12, Number(defaultCap) || 4));
  let map = {};
  if (rawMap && typeof rawMap === "object" && !Array.isArray(rawMap)) {
    map = rawMap;
  } else if (typeof rawMap === "string" && rawMap.trim()) {
    try {
      const parsed = JSON.parse(rawMap);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) map = parsed;
    } catch { /* fall back to default cap */ }
  }
  return {
    defaultCap: cap,
    limitFor(machineId = "local") {
      const key = String(machineId || "local").trim();
      const val = Number(map[key]);
      return Number.isFinite(val) && val > 0 ? Math.min(12, Math.round(val)) : cap;
    },
  };
}

/** Resolve the root task ID for a `share` worktree chain, returning null on cycle/missing. */
export function resolveShareRoot(task, taskMap) {
  let cur = task;
  const visited = new Set();
  while (cur?.worktree?.mode === "share" && cur.worktree.shareWithTaskId) {
    if (visited.has(cur.id)) return null;
    visited.add(cur.id);
    const parent = taskMap.get(cur.worktree.shareWithTaskId);
    if (!parent) return null;
    cur = parent;
  }
  return cur;
}

/** True when any task in the batch has a circular `shareWithTaskId` reference. */
export function findShareCycles(batch) {
  const map = new Map((batch?.tasks ?? []).map((t) => [t.id, t]));
  const cycles = [];
  for (const t of batch?.tasks ?? []) {
    if (t.worktree?.mode === "share" && t.worktree.shareWithTaskId && !resolveShareRoot(t, map)) {
      cycles.push(t.id);
    }
  }
  return cycles;
}

/** Canonical mutual-exclusion key for worktrees so tasks sharing a worktree serialize. */
export function resolveWorktreeKey(task, batch) {
  if (!task) return "";
  const wt = task.worktree ?? {};
  const machine = String(task.machine || "local").toLowerCase();
  if (wt.mode === "existing") {
    if (wt.existingSpaceId) return `space:${machine}:${wt.existingSpaceId}`;
    if (wt.existingPath) return `path:${machine}:${norm(wt.existingPath)}`;
  }
  if (wt.mode === "share" && wt.shareWithTaskId) {
    const map = new Map((batch?.tasks ?? []).map((t) => [t.id, t]));
    const root = resolveShareRoot(task, map);
    if (root) return `taskwt:${root.id}`;
  }
  if (task.runtime?.worktreePath) return `path:${machine}:${norm(task.runtime.worktreePath)}`;
  if (wt.mode === "new") return `taskwt:${task.id}`;
  return `taskwt:${task.id}`;
}

export function isWaveComplete(batch, waveId) {
  const tasks = (batch?.tasks ?? []).filter((t) => t.waveId === waveId);
  return tasks.every((t) => TASK_TERMINAL_STATES.has(t.status));
}

export function isBatchComplete(batch) {
  const tasks = batch?.tasks ?? [];
  if (!tasks.length) return false;
  return tasks.every((t) => TASK_TERMINAL_STATES.has(t.status));
}

/** Return the earliest incomplete Wave in a batch, or null when all waves finish. */
export function currentWave(batch) {
  const waves = [...(batch?.waves ?? [])].sort((a, b) => a.index - b.index);
  for (const w of waves) {
    if (!isWaveComplete(batch, w.id)) return w;
  }
  return null;
}

/**
 * Compute ready tasks across all `running` batches in deterministic mode, obeying:
 * - Wave order and `pauseAfter` gates
 * - `shareWithTaskId` dependency (parent task must reach terminal state `done` first)
 * - Worktree mutual exclusion (no two active tasks on the same worktree/space)
 * - Per-machine concurrency caps (`defaultCap` + optional overrides)
 */
export function computeReadyTasks(batches = [], { defaultCap = 4, machineLimits = "" } = {}) {
  const limits = parseMachineLimits(defaultCap, machineLimits);
  const runningByMachine = new Map();
  const busyWorktrees = new Set();

  // First pass: account for every already-active task across all running batches.
  for (const batch of batches) {
    if (batch?.status !== "running") continue;
    for (const t of batch.tasks ?? []) {
      if (!ACTIVE_SLOT_STATES.has(t.status)) continue;
      const m = t.machine || "local";
      runningByMachine.set(m, (runningByMachine.get(m) ?? 0) + 1);
      busyWorktrees.add(resolveWorktreeKey(t, batch));
    }
  }

  const toLaunch = [];
  const toQueue = [];
  const toFail = [];
  const pausedWaves = [];

  for (const batch of batches) {
    if (batch?.status !== "running" || batch.executionMode === "orchestrator") continue;
    const waves = [...(batch.waves ?? [])].sort((a, b) => a.index - b.index);
    const taskMap = new Map((batch.tasks ?? []).map((t) => [t.id, t]));

    let gateBlocked = false;
    for (const wave of waves) {
      if (isWaveComplete(batch, wave.id)) {
        if (wave.pauseAfter && !wave.gateApproved) {
          pausedWaves.push({ batchId: batch.id, waveId: wave.id, title: wave.title });
          gateBlocked = true;
          break;
        }
        continue;
      }

      if (gateBlocked) break;

      const candidates = (batch.tasks ?? [])
        .filter((t) => t.waveId === wave.id && (t.status === "pending" || t.status === "queued"))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      for (const task of candidates) {
        // Wait for shared worktree parent to finish creating/using its worktree.
        if (task.worktree?.mode === "share" && task.worktree.shareWithTaskId) {
          const parent = taskMap.get(task.worktree.shareWithTaskId);
          if (!parent || !resolveShareRoot(task, taskMap)) {
            toFail.push({ batchId: batch.id, taskId: task.id, error: "Shared worktree parent is missing or circular." });
            continue;
          }
          if (!parent.runtime?.worktreePath && TASK_TERMINAL_STATES.has(parent.status)) {
            toFail.push({ batchId: batch.id, taskId: task.id, error: `Shared worktree parent "${parent.key || parent.id}" finished (${parent.status}) without creating a worktree.` });
            continue;
          }
          if (!parent.runtime?.worktreePath || !TASK_TERMINAL_STATES.has(parent.status)) {
            toQueue.push({ batchId: batch.id, taskId: task.id, reason: "waiting_shared_worktree" });
            continue;
          }
        }

        const wtKey = resolveWorktreeKey(task, batch);
        if (busyWorktrees.has(wtKey)) {
          toQueue.push({ batchId: batch.id, taskId: task.id, reason: "worktree_busy" });
          continue;
        }

        const machine = task.machine || "local";
        const used = runningByMachine.get(machine) ?? 0;
        const cap = limits.limitFor(machine);
        if (used >= cap) {
          toQueue.push({ batchId: batch.id, taskId: task.id, reason: "concurrency_cap" });
          continue;
        }

        runningByMachine.set(machine, used + 1);
        busyWorktrees.add(wtKey);
        toLaunch.push({ batch, task, wave });
      }
      // Do not launch tasks from a later Wave until the current Wave completes.
      break;
    }
  }

  return { toLaunch, toQueue, toFail, pausedWaves };
}
