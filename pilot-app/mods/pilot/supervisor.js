// Deterministic supervisor loop hosted inside the always-mounted `pilot-status` chip.
// Zero idle LLM tokens: monitors live agent status, enforces concurrency, detects rate limits
// via `hc read`, opens fallback tabs in the same worktree, generates reports, and runs cleanup.

import { exec, agents, panes, terminals, spaces, hc, shared, setShared, notify, playSound } from "herdr";
import {
  KEY_PILOT_INBOX, KEY_PILOT_STATUS, KEY_PILOT_LEADER, KEY_PILOT_ACTIVE_KEYS,
  collectActiveDedupeKeys,
} from "./model.js";
import { loadAllBatches, loadBatch, saveBatch, ensureStagingBatch } from "./store.js";
import { computeReadyTasks, isBatchComplete } from "./scheduler.js";
import { detectRateLimit, nextFallbackProfile } from "./fallback-model.js";
import { launchTask, launchFallbackTab } from "./launch.js";
import { buildRepoCatalog } from "./machines.js";
import { readWorkspaceConfig } from "./workspace.js";
import { pollStrategyRun, getStrategyRun } from "./strategy.js";
import { capturedSession } from "./orchestrator-model.js";
import { generateBatchReport, startAiSummaryRun, pollAiSummaryRun } from "./report.js";
import { cleanupBatch } from "./cleanup.js";
import { setupHandoff, observedStatus, canAutoClean, computeStatusSummary, drainInboxIntoBatch } from "./supervisor-model.js";

const LEASE_MS = 15000;
const COPY_ID = `pilot-${Math.random().toString(36).slice(2, 8)}`;
let tickInFlight = false;
let drainPromise = null;
const notifiedBlocked = new Set();
const lastRateCheck = new Map();

function hasLease() {
  const now = Date.now();
  const leader = shared(KEY_PILOT_LEADER);
  if (leader && leader.copy !== COPY_ID && now - (leader.at ?? 0) < LEASE_MS) return false;
  setShared(KEY_PILOT_LEADER, { copy: COPY_ID, at: now });
  return true;
}

function defaultTaskSettings() {
  return {
    preset: String(shared("pilot.defaultPreset") || "sdd"),
    provider: String(shared("pilot.defaultProvider") || "claude"),
    model: String(shared("pilot.defaultModel") ?? "").trim(),
    effort: String(shared("pilot.defaultEffort") ?? "").trim(),
  };
}

/** Drain `pilot.inbox` items pushed by `issues` into the active Staging Draft batch. */
export async function drainInbox() {
  if (drainPromise) return drainPromise;
  drainPromise = (async () => {
    const inbox = shared(KEY_PILOT_INBOX);
    if (!Array.isArray(inbox) || inbox.length === 0) return false;
    const all = await loadAllBatches();
    const staging = await ensureStagingBatch();
    const wsCfg = await readWorkspaceConfig();
    const res = drainInboxIntoBatch({
      stagingBatch: staging,
      allBatches: all,
      inbox,
      defaults: { ...defaultTaskSettings(), ...wsCfg.commandTemplates },
    });
    setShared(KEY_PILOT_INBOX, []);
    if (res.addedCount > 0) {
      await saveBatch(staging);
      const updatedBatches = await loadAllBatches();
      const strat = getStrategyRun();
      setShared(KEY_PILOT_STATUS, computeStatusSummary(updatedBatches, { strategyRunning: strat?.status === "running" }));
      return true;
    }
    return false;
  })();
  try {
    return await drainPromise;
  } finally {
    drainPromise = null;
  }
}

/** Synchronize running tasks against Herdr's native agents/panes/terminals lists. */
async function gitHead(task) {
  const cwd = task.runtime.worktreePath;
  if (!cwd) return "";
  const on = task.machine && task.machine !== "local" ? task.machine : undefined;
  const res = await exec("git", ["rev-parse", "--verify", "HEAD"], { cwd, on }).catch(() => null);
  return res?.code === 0 ? res.stdout.trim() : "";
}

async function hasNewChanges(task) {
  const { initialHead, worktreePath: cwd } = task.runtime;
  if (!initialHead || !cwd) return false;
  const on = task.machine && task.machine !== "local" ? task.machine : undefined;
  const head = await gitHead(task);
  if (!head || head === initialHead) return false;
  const ancestor = await exec("git", ["merge-base", "--is-ancestor", initialHead, head], { cwd, on }).catch(() => null);
  if (ancestor?.code !== 0) return false;
  const diff = await exec("git", ["diff", "--quiet", initialHead, head, "--"], { cwd, on }).catch(() => null);
  return diff?.code === 1;
}

async function syncLiveTaskStatuses(batch) {
  let changed = false;
  const liveAgents = agents() ?? [];
  const livePanes = panes() ?? [];
  const liveTerms = terminals() ?? [];
  const liveSpaces = spaces() ?? [];

  for (const task of batch.tasks ?? []) {
    if (task.status !== "running" && task.status !== "blocked") continue;
    const rt = task.runtime ?? {};
    if (rt.pendingSetup) {
      const target = setupHandoff(rt, shared("powermods-core.jobs") ?? [], liveSpaces);
      if (!target) continue;
      changed = true;
      rt.pendingSetup = null;
      if (target.error) {
        task.status = "failed";
        rt.lastError = target.error;
        rt.endedAt = new Date().toISOString();
        continue;
      }
      rt.spaceId = target.spaceId;
      rt.tabId = target.tabId;
      rt.terminalAddress = "";
      rt.launchedAt = new Date().toISOString();
      if (task.kind === "impl") rt.initialHead = await gitHead(task) || rt.initialHead;
    }
    const addr = rt.terminalAddress;
    const prevTabs = new Set(Array.isArray(rt.previousTabIds) ? rt.previousTabIds : []);
    let ag = addr ? liveAgents.find((a) => a.address === addr) : null;
    let pane = addr ? livePanes.find((p) => p.terminal === addr) : null;

    // Bind newly launched space/tab via agents(), panes(), or terminals(), excluding old fallback tabs.
    if (!ag && !pane && rt.spaceId) {
      const sp = liveSpaces.find((s) => s.id === rt.spaceId);
      const spTabs = new Set((sp?.tabs ?? []).map((tb) => tb.id).filter((id) => !prevTabs.has(id)));
      const candAgent = liveAgents.find((a) => a.space === rt.spaceId && (!rt.tabId ? !prevTabs.has(a.tab) : a.tab === rt.tabId));
      const candPane = livePanes.find((p) => p.terminal && (rt.tabId ? p.tab === rt.tabId : spTabs.has(p.tab)));
      if (candAgent) {
        ag = candAgent;
        rt.terminalAddress = candAgent.address;
        rt.tabId = candAgent.tab || rt.tabId;
        changed = true;
      } else if (candPane) {
        pane = candPane;
        rt.terminalAddress = candPane.terminal;
        rt.tabId = candPane.tab || rt.tabId;
        changed = true;
      }
    }

    const term = rt.terminalAddress ? liveTerms.find((t) => t.address === rt.terminalAddress) : null;
    let nativeStatus = ag?.status || pane?.status || term?.status || "";
    const spaceGone = Boolean(rt.spaceId && !liveSpaces.some((s) => s.id === rt.spaceId));

    if (batch.executionMode !== "orchestrator") {
      const missing = !ag && !pane && !term && Boolean(addr || spaceGone || rt.launchedAt);
      nativeStatus = observedStatus(rt, nativeStatus, missing);
      if (nativeStatus === "working" && rt.workingLaunch !== rt.launchedAt) {
        rt.workingLaunch = rt.launchedAt;
        changed = true;
      }
      if (nativeStatus === "working" && rt.lastError) {
        rt.lastError = "";
        changed = true;
      }
      if (nativeStatus === "failed") {
        task.status = "failed";
        rt.lastError = "Terminal disappeared before completion could be verified.";
        rt.endedAt = new Date().toISOString();
        notifiedBlocked.delete(task.id);
        changed = true;
        continue;
      }
      if (nativeStatus === "unverified") {
        if (rt.lastError !== "No agent activity observed. Check the terminal.") changed = true;
        rt.lastError = "No agent activity observed. Check the terminal.";
        nativeStatus = "blocked";
      }
      if (nativeStatus === "done" && task.kind === "impl") {
        if (await hasNewChanges(task)) {
          rt.deliveryVerified = true;
        } else {
          nativeStatus = "blocked";
          const message = "No new commit verified. Review the worktree and resume the agent.";
          if (rt.lastError !== message) changed = true;
          rt.lastError = message;
        }
      }
      if (!nativeStatus) continue;
    }

    if (nativeStatus === "blocked" && task.status !== "blocked") {
      task.status = "blocked";
      changed = true;
      if (batch.executionMode !== "orchestrator" && !notifiedBlocked.has(task.id)) {
        notifiedBlocked.add(task.id);
        try { playSound("blocked"); } catch { /* ignore */ }
        notify({
          title: `Pilot · ${task.key || task.title} needs you`,
          body: `Task is blocked in "${batch.title}". Parallel tasks keep running.`,
          level: "warning",
          timeout: 8000,
        });
      }
    } else if (nativeStatus === "working" && task.status === "blocked") {
      task.status = "running";
      notifiedBlocked.delete(task.id);
      changed = true;
    } else if (nativeStatus === "done" && task.status !== "done") {
      task.status = "done";
      rt.endedAt = new Date().toISOString();
      notifiedBlocked.delete(task.id);
      changed = true;
    } else if (batch.executionMode === "orchestrator" && rt.terminalAddress && !ag && !pane && !term) {
      // Previously bound terminal exited cleanly or closed.
      task.status = "done";
      rt.endedAt = new Date().toISOString();
      notifiedBlocked.delete(task.id);
      changed = true;
    } else if (batch.executionMode === "orchestrator" && spaceGone && rt.launchedAt && Date.now() - new Date(rt.launchedAt).getTime() > 60000) {
      // Target space itself was closed after launch grace period.
      task.status = "done";
      rt.endedAt = new Date().toISOString();
      notifiedBlocked.delete(task.id);
      changed = true;
    }
  }
  return changed;
}

/** Check live terminal tails for token/rate-limit exhaustion and trigger fallback tabs. */
async function checkRateLimitsAndFallback(batch, waitMs = null) {
  let changed = false;
  const now = Date.now();
  const globalChain = shared("pilot.fallbackChain") || "[]";

  for (const task of batch.tasks ?? []) {
    if (task.status !== "running" && task.status !== "blocked") continue;
    const addr = task.runtime?.terminalAddress;
    if (!addr) continue;
    if (now - (lastRateCheck.get(task.id) ?? 0) < 10000) continue;
    lastRateCheck.set(task.id, now);

    const r = await hc(["read", addr, "--lines", "40"]).catch(() => null);
    if (!r || r.code !== 0 || !r.stdout) continue;
    const hit = detectRateLimit(r.stdout);
    if (!hit) continue;

    const prevProfile = {
      provider: task.runtime.activeProvider || task.agent?.provider,
      model: task.runtime.activeModel || task.agent?.model,
      effort: task.runtime.activeEffort || task.agent?.effort,
    };
    const next = nextFallbackProfile(task, globalChain);
    await hc(["kill", addr]).catch(() => {});

    if (!next) {
      task.status = "rate_limited";
      task.runtime.endedAt = new Date().toISOString();
      task.runtime.rateLimitMatched = hit.match;
      task.runtime.lastError = `Rate limit hit (${hit.match}) and no fallback profile remains.`;
      changed = true;
      try { playSound("blocked"); } catch { /* ignore */ }
      notify({
        title: `Pilot · Rate limit exhausted`,
        body: `${task.key || task.title}: no fallback remaining.`,
        level: "error",
        timeout: 9000,
      });
      continue;
    }

    try {
      const priorTabs = [...new Set([...(task.runtime.previousTabIds ?? []), ...(task.runtime.tabId ? [task.runtime.tabId] : [])])];
      task.runtime.previousTabIds = priorTabs;
      const fb = await launchFallbackTab({ batch, task, profile: next.profile, reason: hit.match, previousProfile: prevProfile, waitMs, excludeTabIds: priorTabs });
      if (fb?.previousTabIds?.length) task.runtime.previousTabIds = fb.previousTabIds;
      task.runtime.fallbackIndex = next.nextIndex;
      task.runtime.activeProvider = next.profile.provider;
      task.runtime.activeModel = next.profile.model;
      task.runtime.activeEffort = next.profile.effort;
      task.runtime.terminalAddress = fb?.pane?.terminal || "";
      task.runtime.tabId = fb?.pane?.tab || "";
      task.runtime.launchedAt = new Date().toISOString();
      task.runtime.fallbackEvents = [
        ...(task.runtime.fallbackEvents ?? []),
        { at: new Date().toISOString(), from: prevProfile, to: next.profile, reason: hit.match },
      ];
      task.status = "running";
      notifiedBlocked.delete(task.id);
      changed = true;
      notify({
        title: `Pilot · Auto fallback triggered`,
        body: `${task.key || task.title}: switched ${prevProfile.provider} → ${next.profile.provider} in same worktree.`,
        level: "info",
        timeout: 6000,
      });
    } catch (e) {
      task.status = "rate_limited";
      task.runtime.lastError = `Fallback launch failed: ${String(e?.message ?? e)}`;
      changed = true;
    }
  }
  return changed;
}

const liveTerminals = () => terminals() ?? [];

/** Single deterministic supervisor tick called by the `pilot-status` chip timer. */
export async function tickSupervisor({ waitMs = null } = {}) {
  if (tickInFlight) return;
  if (!hasLease()) return;
  tickInFlight = true;
  try {
    await drainInbox();
    await pollStrategyRun(loadBatch);
    await pollAiSummaryRun(loadBatch, saveBatch);

    const batches = await loadAllBatches();
    const repoCatalog = buildRepoCatalog();
    let anyChanged = false;

    for (const batch of batches) {
      // Keep the session of the Orchestrator, to open it again later.
      const session = batch.status !== "draft" ? capturedSession(liveTerminals(), batch.orchestrator) : null;
      if (session) {
        Object.assign(batch.orchestrator, session);
        await saveBatch(batch, { touch: false });
        anyChanged = true;
      }

      if (batch.status === "done" && !batch.report) {
        await generateBatchReport(batch);
        await saveBatch(batch);
        await startAiSummaryRun(batch).catch(() => {});
        anyChanged = true;
        continue;
      }
      if (batch.status !== "running") continue;
      let changed = await syncLiveTaskStatuses(batch);
      if (batch.executionMode !== "orchestrator") {
        const fbChanged = await checkRateLimitsAndFallback(batch, waitMs);
        changed = changed || fbChanged;
      }

      if (isBatchComplete(batch)) {
        batch.status = "done";
        batch.completedAt = new Date().toISOString();
        await generateBatchReport(batch);
        await saveBatch(batch);
        await startAiSummaryRun(batch).catch(() => {});
        if (shared("pilot.autoCleanup") !== false && canAutoClean(batch)) {
          await cleanupBatch(batch, { trigger: "auto" }).catch(() => {});
        }
        anyChanged = true;
        continue;
      }

      if (changed) {
        await saveBatch(batch);
        anyChanged = true;
      }
    }

    // Schedule ready tasks across all running deterministic batches.
    const defaultCap = Math.max(1, Number(shared("pilot.maxConcurrent")) || 4);
    const machineLimits = shared("pilot.machineLimits") || "";
    const { toLaunch, toQueue, toFail } = computeReadyTasks(batches, { defaultCap, machineLimits });

    const touchedBatches = new Set();
    for (const f of toFail ?? []) {
      const b = batches.find((x) => x.id === f.batchId);
      const t = b?.tasks?.find((x) => x.id === f.taskId);
      if (t) {
        t.status = "failed";
        t.runtime.lastError = f.error;
        t.runtime.endedAt = new Date().toISOString();
        touchedBatches.add(b);
      }
    }
    for (const q of toQueue) {
      const b = batches.find((x) => x.id === q.batchId);
      const t = b?.tasks?.find((x) => x.id === q.taskId);
      if (t && t.status === "pending") {
        t.status = "queued";
        touchedBatches.add(b);
      }
    }

    for (const { batch, task } of toLaunch) {
      try {
        await launchTask({ batch, task, repoCatalog, select: false, waitMs });
        if (task.kind === "impl") {
          task.runtime.initialHead = await gitHead(task);
          task.runtime.deliveryVerified = false;
        }
      } catch (e) {
        task.status = "failed";
        task.runtime.lastError = String(e?.message ?? e);
        task.runtime.endedAt = new Date().toISOString();
        notify({
          title: `Pilot · Failed to start ${task.key || task.title}`,
          body: task.runtime.lastError.slice(0, 200),
          level: "error",
          timeout: 7000,
        });
      }
      touchedBatches.add(batch);
    }

    for (const b of touchedBatches) {
      await saveBatch(b);
      anyChanged = true;
    }

    if (anyChanged) {
      setShared(KEY_PILOT_ACTIVE_KEYS, collectActiveDedupeKeys(batches));
    }

    const strat = getStrategyRun();
    const summary = computeStatusSummary(batches, { strategyRunning: strat?.status === "running" });
    setShared(KEY_PILOT_STATUS, summary);
  } finally {
    tickInFlight = false;
  }
}
