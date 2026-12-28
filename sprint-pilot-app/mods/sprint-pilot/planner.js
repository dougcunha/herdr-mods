// Deterministic Waves -> Tracks -> Steps execution planner with Manual Pin preservation.
// Pure JS (zero `herdr` imports — unit tested in Node).

import { priorityRank } from "./model.js";

export const STEP_MODES = ["sdd-flow", "sdd-hotfix", "work", "plan", "investigate", "custom"];

export const STEP_MODE_LABEL = {
  "sdd-flow": "SDD flow",
  "sdd-hotfix": "SDD hotfix",
  work: "Work on it",
  plan: "Plan first",
  investigate: "Investigate",
  custom: "Custom",
};

/** Short ASCII slug suitable for git branch names and IDs. */
export function slug(text, max = 36) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
}

/** Suggest a branch name for a WorkItem and Step mode. */
export function suggestBranchName(workItem, mode = "sdd-flow") {
  if (workItem?.kind === "slack") {
    const titleSlug = slug(workItem?.title || workItem?.slack?.channelName || "slack", 28);
    return `agent/slack-${titleSlug || "msg"}`;
  }
  if (workItem?.kind === "adhoc") {
    const titleSlug = slug(workItem?.title || "task", 28);
    return `agent/adhoc-${titleSlug || "task"}`;
  }
  const key = workItem?.jira?.key || slug(workItem?.id || "task", 16);
  const titleSlug = slug(workItem?.title || "work", 28);
  const prefix = mode === "sdd-hotfix" ? "agent/hotfix-" : "agent/";
  return `${prefix}${key}${titleSlug ? `-${titleSlug}` : ""}`;
}

/** Build the launch prompt for a Step. Preserves explicit custom prompts and handover context. */
export function buildStepPrompt(step, workItem, track = null) {
  const handoffNotes = String(track?.handoffNotes ?? "").trim();
  const nextPrompt = String(step?.nextPrompt ?? "").trim();
  const appendHandoff = (base) => {
    if (!handoffNotes) return base;
    return `${base}\n\nHandoff context from previous machine:\n${handoffNotes}`;
  };
  if (nextPrompt) {
    return appendHandoff(nextPrompt);
  }
  if (step?.mode === "custom" && String(step.prompt ?? "").trim()) return appendHandoff(String(step.prompt).trim());
  if (workItem?.kind === "slack" && workItem.slack) {
    const s = workItem.slack;
    const ref = s.permalink ? ` (${s.permalink})` : "";
    const linked = workItem.linkedJiraKey ? ` Related Jira: ${workItem.linkedJiraKey}.` : "";
    return appendHandoff(`Handle this Slack request from ${s.author || "a teammate"} in ${s.channelName || "Slack"}${ref}:${linked}\n\n"${s.preview || workItem.title}"\n\nFollow repository conventions and report your changes and tests when finished.`);
  }
  if (workItem?.kind === "adhoc") {
    const notes = workItem.notes ? `\n\nNotes:\n${workItem.notes}` : "";
    const linked = workItem.linkedJiraKey ? ` Related Jira: ${workItem.linkedJiraKey}.` : "";
    return appendHandoff(`Work on task: ${workItem.title}.${linked}${notes}\n\nFollow repository conventions and report your changes and tests when finished.`);
  }
  const key = workItem?.jira?.key ?? "";
  const title = workItem?.title ?? "";
  const url = workItem?.url ? ` (${workItem.url})` : "";
  if (step?.mode === "sdd-flow" && key) return appendHandoff(`/sdd-triar --jira ${key} --modo auto`);
  if (step?.mode === "sdd-hotfix" && key) return appendHandoff(`/sdd-hotfix ${key}`);
  if (step?.mode === "plan") return appendHandoff(`Plan the implementation for ${key ? `${key}: ` : ""}${title}${url}. Write a concise plan and wait for confirmation before editing files.`);
  if (step?.mode === "investigate") return appendHandoff(`Investigate ${key ? `${key}: ` : ""}${title}${url}. Summarize root cause, affected files, and recommended next steps without making destructive changes.`);
  if (String(step?.prompt ?? "").trim()) return appendHandoff(String(step.prompt).trim());
  return appendHandoff(`Work on ${key ? `${key}: ` : ""}${title}${url}. Follow repository conventions and report your changes and tests when finished.`);
}

function repoShort(repoRemote) {
  const r = String(repoRemote ?? "").trim();
  if (!r || r === "unassigned") return "unassigned";
  return r.split("/").filter(Boolean).pop() || r;
}

function clonePlan(plan) {
  return JSON.parse(JSON.stringify(plan ?? { waves: [], workItems: {} }));
}

function renumberWaves(plan) {
  plan.waves = (plan.waves ?? []).filter((w) => Array.isArray(w.tracks) && w.tracks.length > 0);
  plan.waves.forEach((w, i) => {
    w.order = i + 1;
    if (!w.id) w.id = `wave-${i + 1}`;
    if (!w.name || /^Wave \d+$/.test(w.name)) w.name = `Wave ${i + 1}`;
    w.tracks = (w.tracks ?? []).filter((tr) => Array.isArray(tr.steps) && tr.steps.length > 0);
  });
  plan.waves = plan.waves.filter((w) => w.tracks.length > 0);
  plan.waves.forEach((w, i) => { w.order = i + 1; });
  return plan;
}

function sortWorkItems(items) {
  return [...items].sort((a, b) => {
    const ar = a.jira?.reopened ? 0 : 1;
    const br = b.jira?.reopened ? 0 : 1;
    if (ar !== br) return ar - br;
    const pr = priorityRank(a.priorityName || a.priority) - priorityRank(b.priorityName || b.priority);
    if (pr !== 0) return pr;
    return String(a.jira?.key ?? a.id).localeCompare(String(b.jira?.key ?? b.id));
  });
}

/**
 * Compute wave indices for items respecting `blocked_by` / `blocks` links (cycle-safe).
 * Reopened and highest/high items prefer Wave 0 (displayed as Wave 1).
 */
function computeWaveIndices(items) {
  const byKey = new Map();
  for (const it of items) {
    if (it.jira?.key) byKey.set(it.jira.key, it);
  }
  const blockers = new Map(); // workItem.id -> Set<blockerWorkItem.id>
  for (const it of items) {
    if (!blockers.has(it.id)) blockers.set(it.id, new Set());
    for (const link of it.jira?.links ?? []) {
      if (link.done) continue;
      const other = byKey.get(link.key);
      if (!other || other.id === it.id) continue;
      if (link.type === "blocked_by") {
        blockers.get(it.id).add(other.id);
      } else if (link.type === "blocks") {
        if (!blockers.has(other.id)) blockers.set(other.id, new Set());
        blockers.get(other.id).add(it.id);
      }
    }
  }

  const memo = new Map();
  const visiting = new Set();
  const depth = (id) => {
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) return 0; // cycle guard
    visiting.add(id);
    let maxParent = -1;
    for (const bId of blockers.get(id) ?? []) {
      maxParent = Math.max(maxParent, depth(bId));
    }
    visiting.delete(id);
    const d = maxParent + 1;
    memo.set(id, d);
    return d;
  };

  const out = new Map();
  for (const it of items) {
    const depDepth = depth(it.id);
    if (depDepth > 0) {
      out.set(it.id, depDepth);
    } else if (it.jira?.reopened || priorityRank(it.priorityName || it.priority) <= 1) {
      out.set(it.id, 0);
    } else {
      out.set(it.id, 1);
    }
  }

  // If no item landed in wave 0, shift waves down so the first populated wave starts at 0.
  const minW = Math.min(...out.values(), 0);
  if (minW > 0 && out.size > 0) {
    for (const [k, v] of out) out.set(k, v - minW);
  }
  return out;
}

/**
 * Build a deterministic Waves -> Tracks -> Steps ExecutionPlan while preserving
 * all pinned placements (`pinned: true`) from `existingPlan`.
 */
export function buildDeterministicPlan(workItems = [], evidenceMap = new Map(), existingPlan = null, opts = {}) {
  const {
    project = "DEFAULT",
    title = `${project} — Active Sprint`,
    defaultMode = "sdd-flow",
    waveGateDefault = false,
    machineId = "local",
  } = opts;

  const pinnedInExisting = new Set();
  for (const w of existingPlan?.waves ?? []) {
    for (const tr of w.tracks ?? []) {
      for (const s of tr.steps ?? []) {
        if (s?.workItemId && (s.pinned || tr.pinned || w.pinned)) pinnedInExisting.add(s.workItemId);
      }
    }
  }
  const openItems = sortWorkItems((workItems ?? []).filter((w) => {
    if (!w || w.handled) return false;
    if (w.kind === "slack") return Boolean(w.scheduled || pinnedInExisting.has(w.id));
    if (w.kind === "adhoc") return w.scheduled !== false || pinnedInExisting.has(w.id);
    return w.statusCategory !== "done";
  }));
  const openIds = new Set(openItems.map((w) => w.id));
  const itemSnapshot = {};
  for (const w of openItems) itemSnapshot[w.id] = w;

  const prev = existingPlan ? clonePlan(existingPlan) : null;
  const pinnedIds = new Set();
  const prevStepByItem = new Map();
  const waveMap = new Map(); // waveIndex -> wave object

  if (prev?.waves?.length) {
    for (const [wi, w] of prev.waves.entries()) {
      for (const tr of w.tracks ?? []) {
        for (const s of tr.steps ?? []) {
          if (s?.workItemId && openIds.has(s.workItemId)) prevStepByItem.set(s.workItemId, s);
        }
      }
      const keptTracks = [];
      for (const tr of w.tracks ?? []) {
        const keepTrackWhole = Boolean(tr.pinned || w.pinned);
        const keptSteps = (tr.steps ?? []).filter((s) => s?.workItemId && openIds.has(s.workItemId) && (s.pinned || keepTrackWhole));
        if (!keptSteps.length) continue;
        for (const s of keptSteps) pinnedIds.add(s.workItemId);
        keptTracks.push({ ...tr, steps: keptSteps });
      }
      if (keptTracks.length) {
        waveMap.set(wi, {
          id: w.id || `wave-${wi + 1}`,
          name: w.name || `Wave ${wi + 1}`,
          order: wi + 1,
          gate: w.gate ?? { pauseAfter: Boolean(waveGateDefault), approved: false },
          pinned: Boolean(w.pinned),
          tracks: keptTracks,
        });
      }
    }
  }

  const unpinned = openItems.filter((w) => !pinnedIds.has(w.id));
  const waveIndices = computeWaveIndices(openItems);

  // If wave 0 ended up empty (e.g. only Medium/Low items), keep a tight wave sequence.
  const ensureWave = (idx) => {
    if (!waveMap.has(idx)) {
      waveMap.set(idx, {
        id: `wave-${idx + 1}`,
        name: `Wave ${idx + 1}`,
        order: idx + 1,
        gate: { pauseAfter: Boolean(waveGateDefault), approved: false },
        pinned: false,
        tracks: [],
      });
    }
    return waveMap.get(idx);
  };

  for (const it of unpinned) {
    const idx = waveIndices.get(it.id) ?? 0;
    const wave = ensureWave(idx);
    const ev = evidenceMap?.get?.(it.id) ?? { branches: [], agents: [], prs: [], commits: [] };
    const activeBranch = ev.branches?.find((b) => b?.worktree)?.branch ?? ev.branches?.[0]?.branch ?? "";
    const repoRemote = it.repoHint || "unassigned";
    const parentKey = it.jira?.parentKey || null;
    const prevStep = prevStepByItem.get(it.id);
    const mode = prevStep?.mode || (it.kind === "jira" ? defaultMode : "work");

    const step = {
      id: prevStep?.id || `step-${slug(it.jira?.key || it.id, 24)}`,
      workItemId: it.id,
      mode,
      prompt: prevStep?.mode === "custom" ? prevStep.prompt : buildStepPrompt({ mode }, it),
      pinned: false,
      status: prevStep?.status || (ev.agents?.some((a) => a.status === "working") ? "running" : ev.agents?.some((a) => a.status === "done") ? "done" : "pending"),
      summary: prevStep?.summary ?? "",
      prUrl: prevStep?.prUrl ?? ev.prs?.[0]?.url ?? null,
      nextPrompt: prevStep?.nextPrompt ?? null,
      readyForJiraTransition: prevStep?.readyForJiraTransition ?? null,
      attempts: prevStep?.attempts ?? 0,
      needsDecision: prevStep?.needsDecision ?? null,
    };

    // Group into an existing unpinned Track when:
    // (a) it shares the exact active local branch in this Wave, or
    // (b) it shares the same parent/epic and same repo in this Wave.
    let targetTrack = null;
    if (activeBranch) {
      targetTrack = wave.tracks.find((tr) => !tr.pinned && tr.branch === activeBranch && tr.repoRemote === repoRemote);
    }
    if (!targetTrack && parentKey && repoRemote !== "unassigned") {
      targetTrack = wave.tracks.find((tr) => !tr.pinned && tr.groupParent === parentKey && tr.repoRemote === repoRemote);
    }
    if (targetTrack) {
      targetTrack.steps.push(step);
      continue;
    }

    const branch = activeBranch || suggestBranchName(it, mode);
    const short = repoShort(repoRemote);
    const trackId = `track-${slug(short, 14)}-${slug(it.jira?.key || it.id, 18)}`;
    wave.tracks.push({
      id: trackId,
      name: it.jira?.key ? `${it.jira.key} · ${it.title.slice(0, 32)}` : it.title.slice(0, 40),
      repoRemote,
      branch,
      baseBranch: "main",
      groupParent: parentKey,
      pinned: false,
      status: step.status === "running" ? "in_progress" : step.status === "done" ? "done" : "pending",
      handoffNotes: "",
      steps: [step],
    });
  }

  const orderedWaves = [...waveMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, w]) => w);

  const plan = {
    schemaVersion: 1,
    planId: prev?.planId || `sprint-${slug(project, 16) || "default"}`,
    title: prev?.title || title,
    project,
    strategyMode: prev?.strategyMode || "deterministic",
    pausedAt: prev?.pausedAt ?? null,
    updatedAt: new Date().toISOString(),
    updatedByMachine: machineId,
    workItems: itemSnapshot,
    waves: orderedWaves,
  };
  return renumberWaves(plan);
}

/** Locate `{ waveIdx, trackIdx, stepIdx }` for a stepId. */
function findStep(plan, stepId) {
  for (let wi = 0; wi < (plan?.waves ?? []).length; wi++) {
    const tracks = plan.waves[wi].tracks ?? [];
    for (let ti = 0; ti < tracks.length; ti++) {
      const steps = tracks[ti].steps ?? [];
      for (let si = 0; si < steps.length; si++) {
        if (steps[si].id === stepId) return { wi, ti, si, wave: plan.waves[wi], track: tracks[ti], step: steps[si] };
      }
    }
  }
  return null;
}

/** Move a Step to `waveIdx + delta` (creating a new wave if past the end) and pin it. */
export function moveStepWave(plan, stepId, delta) {
  const next = clonePlan(plan);
  const loc = findStep(next, stepId);
  if (!loc || !delta) return next;
  const targetWi = loc.wi + delta;
  if (targetWi < 0) return next;

  const [step] = loc.track.steps.splice(loc.si, 1);
  step.pinned = true;
  const item = next.workItems?.[step.workItemId];

  if (targetWi >= next.waves.length) {
    next.waves.push({
      id: `wave-${Date.now().toString(36)}`,
      name: `Wave ${next.waves.length + 1}`,
      order: next.waves.length + 1,
      gate: { pauseAfter: false, approved: false },
      pinned: false,
      tracks: [],
    });
  }
  const destWave = next.waves[Math.min(targetWi, next.waves.length - 1)];
  destWave.tracks.push({
    id: `track-${slug(repoShort(loc.track.repoRemote), 12)}-${Date.now().toString(36).slice(-4)}`,
    name: item?.jira?.key ? `${item.jira.key} · ${item.title.slice(0, 32)}` : loc.track.name,
    repoRemote: loc.track.repoRemote,
    branch: item ? suggestBranchName(item, step.mode) : loc.track.branch,
    baseBranch: loc.track.baseBranch || "main",
    groupParent: item?.jira?.parentKey ?? null,
    pinned: true,
    status: step.status === "running" ? "in_progress" : step.status === "done" ? "done" : "pending",
    handoffNotes: "",
    steps: [step],
  });
  next.updatedAt = new Date().toISOString();
  return renumberWaves(next);
}

/** Reorder a Step up or down within its Track and pin it. */
export function moveStepOrder(plan, trackId, stepId, delta) {
  const next = clonePlan(plan);
  for (const w of next.waves ?? []) {
    const tr = (w.tracks ?? []).find((t) => t.id === trackId);
    if (!tr) continue;
    const i = tr.steps.findIndex((s) => s.id === stepId);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= tr.steps.length) return next;
    const tmp = tr.steps[i];
    tr.steps[i] = tr.steps[j];
    tr.steps[j] = tmp;
    tr.steps[i].pinned = true;
    tr.steps[j].pinned = true;
    tr.pinned = true;
    next.updatedAt = new Date().toISOString();
    return next;
  }
  return next;
}

/** Extract a Step from a multi-step Track into its own parallel Track in the same Wave. */
export function splitStepToNewTrack(plan, stepId) {
  const next = clonePlan(plan);
  const loc = findStep(next, stepId);
  if (!loc || loc.track.steps.length < 2) return next;
  const [step] = loc.track.steps.splice(loc.si, 1);
  step.pinned = true;
  const item = next.workItems?.[step.workItemId];
  loc.wave.tracks.splice(loc.ti + 1, 0, {
    id: `track-${slug(repoShort(loc.track.repoRemote), 12)}-${Date.now().toString(36).slice(-4)}`,
    name: item?.jira?.key ? `${item.jira.key} · ${item.title.slice(0, 32)}` : (step.id),
    repoRemote: loc.track.repoRemote,
    branch: item ? suggestBranchName(item, step.mode) : `${loc.track.branch}-split`,
    baseBranch: loc.track.baseBranch || "main",
    groupParent: item?.jira?.parentKey ?? null,
    pinned: true,
    status: step.status === "running" ? "in_progress" : step.status === "done" ? "done" : "pending",
    handoffNotes: "",
    steps: [step],
  });
  next.updatedAt = new Date().toISOString();
  return renumberWaves(next);
}

/** Merge `sourceTrackId` steps into `targetTrackId` inside the same Wave (same repo or unassigned). */
export function mergeTrackInto(plan, sourceTrackId, targetTrackId) {
  const next = clonePlan(plan);
  if (!sourceTrackId || sourceTrackId === targetTrackId) return next;
  for (const w of next.waves ?? []) {
    const src = w.tracks.find((t) => t.id === sourceTrackId);
    const dst = w.tracks.find((t) => t.id === targetTrackId);
    if (!src || !dst) continue;
    const compatible = src.repoRemote === dst.repoRemote || src.repoRemote === "unassigned" || dst.repoRemote === "unassigned";
    if (!compatible) return next;
    if (dst.repoRemote === "unassigned") dst.repoRemote = src.repoRemote;
    for (const s of src.steps) {
      s.pinned = true;
      dst.steps.push(s);
    }
    dst.pinned = true;
    w.tracks = w.tracks.filter((t) => t.id !== sourceTrackId);
    next.updatedAt = new Date().toISOString();
    return renumberWaves(next);
  }
  return next;
}

/** Toggle `pinned` on a step, track, or wave. */
export function togglePin(plan, kind, id) {
  const next = clonePlan(plan);
  for (const w of next.waves ?? []) {
    if (kind === "wave" && w.id === id) {
      w.pinned = !w.pinned;
      next.updatedAt = new Date().toISOString();
      return next;
    }
    for (const tr of w.tracks ?? []) {
      if (kind === "track" && tr.id === id) {
        tr.pinned = !tr.pinned;
        next.updatedAt = new Date().toISOString();
        return next;
      }
      if (kind === "step") {
        const s = tr.steps.find((x) => x.id === id);
        if (s) {
          s.pinned = !s.pinned;
          next.updatedAt = new Date().toISOString();
          return next;
        }
      }
    }
  }
  return next;
}

/** Change a Step's execution mode and regenerate its prompt (unless custom). */
export function setStepMode(plan, stepId, mode) {
  const next = clonePlan(plan);
  if (!STEP_MODES.includes(mode)) return next;
  const loc = findStep(next, stepId);
  if (!loc) return next;
  loc.step.mode = mode;
  loc.step.pinned = true;
  const item = next.workItems?.[loc.step.workItemId];
  if (mode !== "custom") loc.step.prompt = buildStepPrompt(loc.step, item);
  next.updatedAt = new Date().toISOString();
  return next;
}

/** Toggle the Wave Gate pause flag on a Wave. */
export function toggleWaveGate(plan, waveId) {
  const next = clonePlan(plan);
  const w = (next.waves ?? []).find((x) => x.id === waveId);
  if (!w) return next;
  w.gate = { ...(w.gate ?? { pauseAfter: false, approved: false }), pauseAfter: !w.gate?.pauseAfter };
  next.updatedAt = new Date().toISOString();
  return next;
}

/** Clear all unpinned placements and rebuild deterministically around Manual Pins. */
export function resetUnpinned(plan, workItems, evidenceMap, opts = {}) {
  return buildDeterministicPlan(workItems, evidenceMap, plan, opts);
}

/** Add a Slack or ad-hoc WorkItem directly into a chosen Wave as a pinned Track/Step. */
export function scheduleWorkItem(plan, workItem, { waveIndex = 0, repoRemote = "", mode = "work" } = {}) {
  const next = clonePlan(plan);
  if (!workItem?.id) return next;
  next.workItems = { ...(next.workItems ?? {}), [workItem.id]: { ...workItem, scheduled: true } };
  if (findStepByWorkItem(next, workItem.id)) {
    next.updatedAt = new Date().toISOString();
    return next;
  }
  while (next.waves.length <= waveIndex) {
    const idx = next.waves.length;
    next.waves.push({
      id: `wave-${idx + 1}-${Date.now().toString(36).slice(-3)}`,
      name: `Wave ${idx + 1}`,
      order: idx + 1,
      gate: { pauseAfter: false, approved: false },
      pinned: false,
      tracks: [],
    });
  }
  const resolvedMode = workItem.kind === "jira" ? mode : (mode === "sdd-flow" || mode === "sdd-hotfix" ? "work" : mode);
  const step = {
    id: `step-${slug(workItem.jira?.key || workItem.id, 24)}-${Date.now().toString(36).slice(-3)}`,
    workItemId: workItem.id,
    mode: resolvedMode,
    prompt: buildStepPrompt({ mode: resolvedMode }, workItem),
    pinned: true,
    status: "pending",
    summary: "",
    prUrl: null,
    nextPrompt: null,
    readyForJiraTransition: null,
    attempts: 0,
    needsDecision: null,
  };
  const remote = repoRemote || workItem.repoHint || "unassigned";
  const track = {
    id: `track-${slug(repoShort(remote), 12)}-${Date.now().toString(36).slice(-4)}`,
    name: workItem.jira?.key ? `${workItem.jira.key} · ${workItem.title.slice(0, 32)}` : workItem.title.slice(0, 40),
    repoRemote: remote,
    branch: suggestBranchName(workItem, resolvedMode),
    baseBranch: "main",
    groupParent: workItem.jira?.parentKey ?? null,
    pinned: true,
    status: "pending",
    handoffNotes: "",
    steps: [step],
  };
  next.waves[waveIndex].tracks.push(track);
  next.updatedAt = new Date().toISOString();
  return renumberWaves(next);
}

function findStepByWorkItem(plan, workItemId) {
  for (const w of plan?.waves ?? []) {
    for (const tr of w.tracks ?? []) {
      for (const s of tr.steps ?? []) {
        if (s.workItemId === workItemId) return { wave: w, track: tr, step: s };
      }
    }
  }
  return null;
}

/** Remove a WorkItem's step from the plan and prune empty tracks/waves. */
export function removeWorkItemFromPlan(plan, workItemId) {
  const next = clonePlan(plan);
  for (const w of next.waves ?? []) {
    for (const tr of w.tracks ?? []) {
      tr.steps = (tr.steps ?? []).filter((s) => s.workItemId !== workItemId);
    }
  }
  if (next.workItems && next.workItems[workItemId]) {
    next.workItems[workItemId] = { ...next.workItems[workItemId], scheduled: false };
  }
  next.updatedAt = new Date().toISOString();
  return renumberWaves(next);
}

/** Assign a target repository remote to a Track and pin it. */
export function setTrackRepo(plan, trackId, repoRemote) {
  const next = clonePlan(plan);
  const clean = String(repoRemote ?? "").trim() || "unassigned";
  for (const w of next.waves ?? []) {
    const tr = (w.tracks ?? []).find((t) => t.id === trackId);
    if (!tr) continue;
    tr.repoRemote = clean;
    tr.pinned = true;
    for (const s of tr.steps ?? []) {
      if (next.workItems?.[s.workItemId]) {
        next.workItems[s.workItemId] = { ...next.workItems[s.workItemId], repoHint: clean === "unassigned" ? "" : clean };
      }
    }
    next.updatedAt = new Date().toISOString();
    return next;
  }
  return next;
}
