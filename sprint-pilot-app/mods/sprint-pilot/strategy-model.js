// Pure AI strategy payload builder, JSON proposal extractor, validator, pin-preserving merger,
// and diff calculator (zero `herdr` imports — unit tested in Node).

import { STEP_MODES, buildStepPrompt, suggestBranchName, slug } from "./planner.js";

const NON_JIRA_MODES = new Set(["work", "plan", "investigate", "custom"]);

function truncate(text, max) {
  const s = String(text ?? "").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function clonePlan(plan) {
  return JSON.parse(JSON.stringify(plan ?? { waves: [], workItems: {} }));
}

function repoShort(repoRemote) {
  const r = String(repoRemote ?? "").trim();
  if (!r || r === "unassigned") return "unassigned";
  return r.split("/").filter(Boolean).pop() || r;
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

function indexPlanSteps(plan) {
  const byItem = new Map();
  for (const [wi, w] of (plan?.waves ?? []).entries()) {
    for (const tr of w.tracks ?? []) {
      for (const [si, s] of (tr.steps ?? []).entries()) {
        if (s?.workItemId) {
          byItem.set(s.workItemId, { wi, wave: w, track: tr, step: s, si });
        }
      }
    }
  }
  return byItem;
}

/**
 * Build a secret-free structured payload for Fast (metadata) or Deep (code) AI strategy refinement.
 */
export function buildStrategyPayload({ plan, workItems = [], evidenceMap = new Map(), repoCatalog = [], machines = [], mode = "fast" } = {}) {
  const resolvedMode = mode === "deep" ? "deep" : "fast";
  const allItems = workItems.length ? workItems : Object.values(plan?.workItems ?? {});
  const byItem = indexPlanSteps(plan);

  const items = allItems
    .filter((w) => w && !w.handled && byItem.has(w.id))
    .map((w) => {
      const ev = evidenceMap?.get?.(w.id) ?? { branches: [], prs: [] };
      const loc = byItem.get(w.id);
      return {
        id: w.id,
        kind: w.kind,
        key: w.jira?.key || null,
        title: w.title,
        priority: w.priority || "medium",
        status: w.status || "",
        reopened: Boolean(w.jira?.reopened),
        components: Array.isArray(w.jira?.components) ? w.jira.components : [],
        parentKey: w.jira?.parentKey || null,
        links: Array.isArray(w.jira?.links) ? w.jira.links : [],
        linkedJiraKey: w.linkedJiraKey || null,
        repoHint: w.repoHint || "",
        notes: truncate(w.notes, 300),
        slack: w.kind === "slack" && w.slack ? {
          channelName: w.slack.channelName || "",
          author: w.slack.author || "",
          signal: w.slack.signal || "",
          preview: truncate(w.slack.preview, 240),
        } : null,
        activeBranches: (ev.branches ?? []).map((b) => ({ branch: b.branch, worktree: Boolean(b.worktree) })),
        openPrs: (ev.prs ?? []).map((pr) => ({
          number: pr.number,
          headRefName: pr.headRefName,
          reviewDecision: pr.reviewDecision || "",
          mergeable: pr.mergeable || "",
        })),
        pinned: Boolean(loc?.step?.pinned || loc?.track?.pinned || loc?.wave?.pinned),
      };
    });

  const lockedWaves = [];
  const lockedTracks = [];
  const lockedSteps = [];
  const currentWaves = (plan?.waves ?? []).map((w, wi) => {
    if (w.pinned) lockedWaves.push({ waveId: w.id, waveIndex: wi, name: w.name });
    return {
      id: w.id,
      name: w.name,
      pinned: Boolean(w.pinned),
      tracks: (w.tracks ?? []).map((tr) => {
        if (tr.pinned || w.pinned) {
          lockedTracks.push({ trackId: tr.id, waveIndex: wi, repoRemote: tr.repoRemote, branch: tr.branch });
        }
        return {
          id: tr.id,
          name: tr.name,
          repoRemote: tr.repoRemote,
          branch: tr.branch,
          baseBranch: tr.baseBranch || "main",
          machine: tr.machine || "local",
          machinePinned: Boolean(tr.machinePinned),
          pinned: Boolean(tr.pinned || w.pinned),
          steps: (tr.steps ?? []).map((s, si) => {
            if (s.pinned || tr.pinned || w.pinned) {
              lockedSteps.push({ stepId: s.id, workItemId: s.workItemId, waveIndex: wi, trackId: tr.id, order: si, mode: s.mode });
            }
            return { id: s.id, workItemId: s.workItemId, mode: s.mode, pinned: Boolean(s.pinned || tr.pinned || w.pinned) };
          }),
        };
      }),
    };
  });

  const repositories = (repoCatalog ?? []).map((r) => ({
    name: r.name || "",
    repoRemote: r.repoRemote || "",
    osRequirement: r.osRequirement || "any",
    stack: r.stack || "",
    ...(resolvedMode === "deep" && r.localPath ? { localPath: r.localPath } : {}),
  }));

  const availableMachines = (machines ?? [])
    .filter((m) => m && m.online && !m.excluded)
    .map((m) => ({
      id: m.id,
      os: m.os || "unknown",
      workingAgents: Number(m.workingAgents) || 0,
      limit: Number(m.limit) || 3,
      repos: (m.repos ?? []).map((r) => r.repoRemote || r.name).filter(Boolean),
    }));

  return {
    mode: resolvedMode,
    project: plan?.project || "DEFAULT",
    planId: plan?.planId || "default",
    title: plan?.title || "",
    repositories,
    machines: availableMachines,
    items,
    currentWaves,
    lockedPins: { waves: lockedWaves, tracks: lockedTracks, steps: lockedSteps },
  };
}

/**
 * Build the headless strategy agent prompt. Always reads contextFile and writes strict JSON to outputFile.
 */
export function buildStrategyPrompt({ mode = "fast", contextFile, outputFile, repoPaths = [] } = {}) {
  const isDeep = mode === "deep";
  const lines = [
    "You are a software delivery strategist optimizing a Herdr Sprint Pilot execution plan (Waves -> Tracks -> Steps).",
    `Read the input JSON file at: ${contextFile}`,
    `Write ONLY valid JSON (no markdown fences, no commentary) to: ${outputFile}`,
    "",
    "Strict rules:",
    "- Do NOT edit any repository file. Do NOT run git write commands (commit, checkout, push, worktree).",
    "- Keep ALL items listed in `lockedPins` in their exact waveIndex, trackId, branch, mode, and relative order.",
    "- Include every open `items[].id` exactly once across all waves/tracks/steps. Never invent new item IDs.",
    "- Put reopened and highest/high items in Wave 1 unless blocked by another item.",
    "- Respect `blocks` / `blocked_by` dependencies strictly: a blocked item must be in a later wave than its blocker.",
    "- Each Track is one repository + one git worktree/branch; steps in a Track execute sequentially in one space.",
    "- Only use step modes from: sdd-flow, sdd-hotfix, work, plan, investigate (non-jira items must use work, plan, or investigate).",
    "- Respect OS compatibility and repository availability from `machines` and `repositories[].osRequirement`: never assign a Windows-only repo (e.g. Delphi or .NET Framework) to a Linux machine, and preserve `machinePinned: true` tracks.",
    "- Output schema:",
    '{ "waves": [{ "name": "Wave 1 — ...", "tracks": [{ "id": "track-...", "name": "...", "repoRemote": "...", "branch": "agent/...", "baseBranch": "main", "machine": "local or remote machine id", "rationale": "short reason", "steps": [{ "workItemId": "jira:PROJ-1", "mode": "sdd-flow" }] }] }], "rationale": { "track-...": "short reason" }, "warnings": ["optional risk note"] }',
  ];
  if (isDeep && repoPaths.length) {
    lines.push(
      "",
      "Deep (Code) mode instructions:",
      "- Inspect these local repositories READ-ONLY to check file/module/route/migration overlap before approving parallel Tracks in the same repo:",
      ...repoPaths.map((p) => `  - ${p}`),
      "- If two tasks in the same repo touch the same files or migrations, serialize them into one Track or separate Waves and explain in `warnings`.",
    );
  }
  return lines.join("\n") + "\n";
}

/** Extract a JSON object from raw stdout or fenced markdown text. */
export function extractJsonProposal(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  try {
    const direct = JSON.parse(raw);
    if (direct && typeof direct === "object" && !Array.isArray(direct)) return direct;
  } catch { /* try fenced */ }

  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  if (fence?.[1]) {
    try {
      const parsed = JSON.parse(fence[1].trim());
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch { /* try braces */ }
  }

  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    } catch { /* invalid */ }
  }
  return null;
}

function validModeForItem(rawMode, item, fallbackMode) {
  const m = String(rawMode ?? "").trim();
  if (!STEP_MODES.includes(m)) return fallbackMode;
  if (item?.kind !== "jira" && !NON_JIRA_MODES.has(m)) return fallbackMode === "sdd-flow" || fallbackMode === "sdd-hotfix" ? "work" : fallbackMode;
  return m;
}

/** Compare two plans and produce a concise diff summary for preview UI. */
export function computePlanDiff(beforePlan, afterPlan) {
  const beforeIdx = indexPlanSteps(beforePlan);
  const afterIdx = indexPlanSteps(afterPlan);
  const movedWave = [];
  const regrouped = [];
  const modeChanged = [];
  let pinnedPreservedCount = 0;

  for (const [itemId, after] of afterIdx.entries()) {
    const before = beforeIdx.get(itemId);
    if (!before) continue;
    const wiObj = afterPlan?.workItems?.[itemId] ?? beforePlan?.workItems?.[itemId];
    const label = wiObj?.jira?.key || wiObj?.title?.slice(0, 28) || itemId;
    if (before.step.pinned || before.track.pinned || before.wave.pinned) {
      pinnedPreservedCount++;
      continue;
    }
    if (before.wi !== after.wi) {
      movedWave.push({ workItemId: itemId, label, fromWave: before.wi + 1, toWave: after.wi + 1 });
    }
    if (before.track.id !== after.track.id || before.track.branch !== after.track.branch) {
      regrouped.push({ workItemId: itemId, label, fromTrack: before.track.name, toTrack: after.track.name });
    }
    if (before.step.mode !== after.step.mode) {
      modeChanged.push({ workItemId: itemId, label, fromMode: before.step.mode, toMode: after.step.mode });
    }
  }

  const rationales = [];
  for (const w of afterPlan?.waves ?? []) {
    for (const tr of w.tracks ?? []) {
      if (tr.rationale) rationales.push({ trackId: tr.id, trackName: tr.name, rationale: tr.rationale });
    }
  }

  const waveCountBefore = (beforePlan?.waves ?? []).length;
  const waveCountAfter = (afterPlan?.waves ?? []).length;
  const trackCountBefore = (beforePlan?.waves ?? []).reduce((n, w) => n + (w.tracks?.length ?? 0), 0);
  const trackCountAfter = (afterPlan?.waves ?? []).reduce((n, w) => n + (w.tracks?.length ?? 0), 0);
  const hasChanges = movedWave.length > 0 || regrouped.length > 0 || modeChanged.length > 0 || rationales.length > 0;

  return {
    movedWave,
    regrouped,
    modeChanged,
    waveCountBefore,
    waveCountAfter,
    trackCountBefore,
    trackCountAfter,
    pinnedPreservedCount,
    rationales,
    hasChanges,
  };
}

/**
 * Validate an AI strategy proposal and merge it onto `currentPlan` while strictly preserving
 * every Manual Pin (wave, track, step) and never dropping an open WorkItem.
 */
export function validateAndMergeProposal(currentPlan, rawProposal, { mode = "fast", machines = [], repoCatalog = [] } = {}) {
  if (!currentPlan || typeof currentPlan !== "object") {
    return { ok: false, error: "No current plan to refine." };
  }
  if (!rawProposal || !Array.isArray(rawProposal.waves) || !rawProposal.waves.length) {
    return { ok: false, error: "AI proposal is missing a non-empty `waves` array." };
  }

  const warnings = Array.isArray(rawProposal.warnings)
    ? rawProposal.warnings.map((w) => String(w ?? "").trim()).filter(Boolean)
    : [];
  const rationalesMap = rawProposal.rationale && typeof rawProposal.rationale === "object"
    ? rawProposal.rationale
    : {};

  const base = clonePlan(currentPlan);
  const beforeIdx = indexPlanSteps(base);
  const validItemIds = new Set(beforeIdx.keys());
  const pinnedIds = new Set();
  const placedIds = new Set();

  // Seed result waves with all pinned items locked in their original wave/track/order.
  const waveBuckets = new Map();
  const ensureWave = (wi, meta = {}) => {
    if (!waveBuckets.has(wi)) {
      waveBuckets.set(wi, {
        id: meta.id || `wave-${wi + 1}`,
        name: meta.name || `Wave ${wi + 1}`,
        order: wi + 1,
        gate: meta.gate ?? { pauseAfter: false, approved: false },
        pinned: Boolean(meta.pinned),
        tracks: [],
      });
    }
    return waveBuckets.get(wi);
  };

  for (const [wi, w] of (base.waves ?? []).entries()) {
    const pinnedTracks = [];
    for (const tr of w.tracks ?? []) {
      const keepWhole = Boolean(tr.pinned || w.pinned);
      const keptSteps = (tr.steps ?? []).filter((s) => s?.workItemId && (s.pinned || keepWhole));
      if (!keptSteps.length) continue;
      for (const s of keptSteps) {
        pinnedIds.add(s.workItemId);
        placedIds.add(s.workItemId);
      }
      pinnedTracks.push({ ...tr, steps: keptSteps });
    }
    if (pinnedTracks.length || w.pinned) {
      const bucket = ensureWave(wi, w);
      bucket.tracks.push(...pinnedTracks);
    }
  }

  // Merge AI-proposed unpinned items.
  for (const [wi, pw] of rawProposal.waves.entries()) {
    const bucket = ensureWave(wi, { name: pw?.name || `Wave ${wi + 1}` });
    for (const pt of Array.isArray(pw?.tracks) ? pw.tracks : []) {
      const stepsOut = [];
      let skippedPinned = false;
      for (const ps of Array.isArray(pt?.steps) ? pt.steps : []) {
        const itemId = typeof ps?.workItemId === "string" ? ps.workItemId.trim() : "";
        if (!itemId) continue;
        if (!validItemIds.has(itemId)) {
          warnings.push(`Ignored unknown item ID from AI proposal: ${itemId}`);
          continue;
        }
        if (pinnedIds.has(itemId)) { skippedPinned = true; continue; }
        if (placedIds.has(itemId)) continue;
        const orig = beforeIdx.get(itemId);
        const item = base.workItems?.[itemId];
        const nextMode = validModeForItem(ps.mode, item, orig?.step?.mode || "work");
        const nextStep = {
          ...orig.step,
          mode: nextMode,
          pinned: false,
          prompt: nextMode === "custom" ? orig.step.prompt : buildStepPrompt({ ...orig.step, mode: nextMode }, item),
        };
        stepsOut.push(nextStep);
        placedIds.add(itemId);
      }
      if (!stepsOut.length) continue;
      const firstItem = base.workItems?.[stepsOut[0].workItemId];
      const trackId = typeof pt?.id === "string" && pt.id.trim()
        ? pt.id.trim()
        : `track-${slug(repoShort(pt?.repoRemote || firstItem?.repoHint), 12)}-${wi + 1}-${bucket.tracks.length + 1}`;
      // Ensure unique track id across wave bucket (avoid colliding with pinned track id).
      const uniqueTrackId = bucket.tracks.some((t) => t.id === trackId) ? `${trackId}-ai` : trackId;
      const repoRemote = typeof pt?.repoRemote === "string" && pt.repoRemote.trim()
        ? pt.repoRemote.trim()
        : (firstItem?.repoHint || "unassigned");
      const branch = (!skippedPinned && typeof pt?.branch === "string" && pt.branch.trim())
        ? pt.branch.trim()
        : suggestBranchName(firstItem, stepsOut[0].mode);
      const rationale = String(pt?.rationale || rationalesMap[trackId] || rationalesMap[uniqueTrackId] || "").trim();
      const origTrack = beforeIdx.get(stepsOut[0].workItemId)?.track;
      let nextMachine = origTrack?.machine ?? null;
      let nextMachinePinned = Boolean(origTrack?.machinePinned);
      let nextMachineReason = origTrack?.machineReason || "";
      if (!nextMachinePinned && typeof pt?.machine === "string" && pt.machine.trim() && Array.isArray(machines) && machines.length) {
        const wantMach = pt.machine.trim();
        const mach = machines.find((m) => m && (m.id === wantMach || m.name === wantMach));
        const repoMeta = (repoCatalog ?? []).find((r) => (r.repoRemote && r.repoRemote === repoRemote) || (r.name && r.name.toLowerCase() === repoShort(repoRemote).toLowerCase()));
        const reqOs = String(repoMeta?.osRequirement ?? "any").toLowerCase();
        if (!mach || mach.excluded || !mach.online) {
          warnings.push(`Ignored unavailable or excluded machine "${wantMach}" suggested for ${repoShort(repoRemote)}.`);
        } else if (reqOs !== "any" && mach.os && mach.os !== "unknown" && mach.os !== reqOs) {
          warnings.push(`Ignored OS-incompatible machine "${wantMach}" (${mach.os}) for ${repoShort(repoRemote)} (requires ${reqOs}).`);
        } else {
          nextMachine = mach.id === "local" ? null : mach.id;
          nextMachineReason = `Suggested by AI (${mach.id}, ${mach.os || "online"})`;
        }
      }
      const fallbackName = firstItem?.jira?.key
        ? `${firstItem.jira.key} · ${firstItem.title.slice(0, 32)}`
        : (firstItem?.title?.slice(0, 36) || uniqueTrackId);
      bucket.tracks.push({
        id: uniqueTrackId,
        name: (!skippedPinned && typeof pt?.name === "string" && pt.name.trim()) ? pt.name.trim() : fallbackName,
        repoRemote,
        branch,
        baseBranch: typeof pt?.baseBranch === "string" && pt.baseBranch.trim() ? pt.baseBranch.trim() : "main",
        machine: nextMachine,
        machinePinned: nextMachinePinned,
        machineReason: nextMachineReason,
        osRequirement: origTrack?.osRequirement || "any",
        stack: origTrack?.stack || "",
        pinned: false,
        status: stepsOut.some((s) => s.status === "running") ? "in_progress" : stepsOut.every((s) => s.status === "done") ? "done" : "pending",
        handoffNotes: origTrack?.handoffNotes || "",
        rationale,
        steps: stepsOut,
      });
    }
  }

  // Keep any unpinned open item omitted by the AI so nothing is ever lost.
  for (const [itemId, orig] of beforeIdx.entries()) {
    if (placedIds.has(itemId)) continue;
    warnings.push(`Retained omitted item ${itemId} in its original position.`);
    const bucket = ensureWave(orig.wi, orig.wave);
    let tr = bucket.tracks.find((t) => t.id === orig.track.id);
    if (!tr) {
      tr = { ...orig.track, steps: [] };
      bucket.tracks.push(tr);
    }
    tr.steps.push(orig.step);
    placedIds.add(itemId);
  }

  const orderedWaves = [...waveBuckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, w]) => w);

  const proposedPlan = renumberWaves({
    ...base,
    strategyMode: mode === "deep" ? "deep" : "fast",
    updatedAt: new Date().toISOString(),
    waves: orderedWaves,
  });

  return {
    ok: true,
    proposedPlan,
    diff: computePlanDiff(base, proposedPlan),
    warnings,
  };
}

/**
 * Format elapsed milliseconds as `MM:SS` (or `H:MM:SS`) by default,
 * or compact (`42s`, `1m 24s`, `1h 05m`) for status bar chips.
 */
export function formatElapsed(ms, { compact = false } = {}) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (compact) {
    if (hrs > 0) return `${hrs}h ${pad(mins)}m`;
    if (mins > 0) return `${mins}m ${pad(secs)}s`;
    return `${secs}s`;
  }
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Extract the latest informative non-JSON line from headless agent stdout,
 * stripping ANSI escape sequences, fenced code/JSON blocks, and JSON structure lines.
 */
export function extractLiveActivityLine(stdoutText) {
  const lines = String(stdoutText ?? "").split(/\r?\n/);
  let inFence = false;
  let last = "";
  for (const raw of lines) {
    const clean = raw.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "").trim();
    if (!clean) continue;
    if (clean.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (/^[{}[\],":\s]+$/.test(clean)) continue;
    if (/^"[^"]+"\s*:\s*[\[{]?\s*$/.test(clean)) continue;
    last = clean;
  }
  return last.length > 120 ? `${last.slice(0, 119)}…` : last;
}

/**
 * Compute progress percentage, active phase label, and stage checklist for a running/ready strategy job.
 */
export function buildStrategyProgressState(run, nowMs = Date.now()) {
  const mode = run?.mode === "deep" ? "deep" : "fast";
  const status = run?.status || "running";
  const startedAt = Number(run?.startedAt) || nowMs;
  const endedAt = status === "running" ? nowMs : (Number(run?.endedAt) || nowMs);
  const elapsedMs = Math.max(0, endedAt - startedAt);
  const elapsedClock = formatElapsed(elapsedMs);
  const elapsedCompact = formatElapsed(elapsedMs, { compact: true });
  const itemCount = Number(run?.itemCount) || 0;
  const repoNames = Array.isArray(run?.repoNames) ? run.repoNames.filter(Boolean) : [];
  const repoCount = Number(run?.repoCount) || repoNames.length;
  const agentKey = String(run?.agentKey || "claude");
  const model = String(run?.model || "").trim();
  const hasOutputFile = Boolean(run?.hasOutputFile);
  const hasStdout = Boolean(run?.hasStdout);

  const inspectNote = repoNames.length
    ? `${repoNames.slice(0, 3).join(", ")}${repoNames.length > 3 ? ` +${repoNames.length - 3}` : ""}`
    : (repoCount ? `${repoCount} repos` : "");
  const agentNote = model ? `${agentKey} · ${model}` : agentKey;

  const defs = mode === "deep"
    ? [
        { id: "pack", label: "Pack sprint context, branches, PRs & Manual Pins", note: itemCount ? `${itemCount} items` : "" },
        { id: "inspect", label: "Inspect local repositories read-only for code overlap", note: inspectNote },
        { id: "synthesize", label: "Synthesize Waves → Tracks → Steps & machine placement", note: agentNote },
        { id: "validate", label: "Validate Manual Pins & compute plan diff", note: hasOutputFile ? "proposal.json" : "" },
      ]
    : [
        { id: "pack", label: "Pack sprint context, branches, PRs & Manual Pins", note: itemCount ? `${itemCount} items` : "" },
        { id: "synthesize", label: "Analyze priorities, blockers & propose execution plan", note: agentNote },
        { id: "validate", label: "Validate Manual Pins & compute plan diff", note: hasOutputFile ? "proposal.json" : "" },
      ];

  let pct = 10;
  let activeIdx = 0;

  if (status === "ready") {
    pct = 100;
    activeIdx = defs.length;
  } else if (hasOutputFile) {
    pct = 92;
    activeIdx = defs.length - 1;
  } else if (mode === "deep") {
    if (elapsedMs < 3500) {
      activeIdx = 0;
      pct = 12;
    } else if (elapsedMs < 35000 || (!hasStdout && elapsedMs < 45000)) {
      activeIdx = 1;
      const t = Math.min(1, Math.max(0, (elapsedMs - 3500) / (35000 - 3500)));
      pct = 22 + Math.round(t * 38);
    } else {
      activeIdx = 2;
      pct = Math.min(88, 60 + Math.round(28 * (1 - Math.exp(-(elapsedMs - 35000) / 140000))));
    }
  } else {
    if (elapsedMs < 2500) {
      activeIdx = 0;
      pct = 15;
    } else {
      activeIdx = 1;
      pct = Math.min(88, 28 + Math.round(60 * (1 - Math.exp(-(elapsedMs - 2500) / 45000))));
    }
  }

  const stages = defs.map((d, i) => ({
    ...d,
    state: status === "ready" || i < activeIdx ? "done" : i === activeIdx ? "active" : "pending",
  }));

  const phase = status === "ready"
    ? "Proposal ready for review"
    : status === "failed"
      ? (run?.error ? "Strategy refinement failed" : "Failed")
      : (defs[activeIdx]?.label || "Refining plan…");

  return { elapsedMs, elapsedClock, elapsedCompact, pct, phase, stages };
}

/** Build a concise 1-line summary of a validated AI strategy proposal. */
export function summarizeProposal(proposal) {
  const waves = proposal?.proposedPlan?.waves ?? [];
  const waveCount = waves.length;
  const trackCount = waves.reduce((n, w) => n + (w?.tracks?.length ?? 0), 0);
  const diff = proposal?.diff;
  const parts = [
    `${waveCount} wave${waveCount === 1 ? "" : "s"}`,
    `${trackCount} track${trackCount === 1 ? "" : "s"}`,
  ];
  if (diff) {
    if (diff.movedWave?.length) {
      parts.push(`${diff.movedWave.length} wave change${diff.movedWave.length === 1 ? "" : "s"}`);
    } else if (diff.modeChanged?.length) {
      parts.push(`${diff.modeChanged.length} mode change${diff.modeChanged.length === 1 ? "" : "s"}`);
    } else if (!diff.hasChanges) {
      parts.push("no structural changes");
    }
    if (diff.pinnedPreservedCount > 0) {
      parts.push(`${diff.pinnedPreservedCount} pin${diff.pinnedPreservedCount === 1 ? "" : "s"} preserved`);
    }
  }
  return parts.join(" · ");
}
