// Pure multi-machine handover helpers (zero `herdr` imports — unit tested in Node).

function clonePlan(plan) {
  return JSON.parse(JSON.stringify(plan ?? { waves: [], workItems: {} }));
}

/**
 * Determine whether a loaded plan was paused or last updated on another machine.
 */
export function analyzeMachineMismatch(plan, localMachineId = "local") {
  const fromMachine = String(plan?.updatedByMachine ?? "").trim() || "local";
  const pausedAt = plan?.pausedAt || null;
  const local = String(localMachineId ?? "").trim() || "local";
  const differentMachine = Boolean(fromMachine && fromMachine !== "local" && local !== "local" && fromMachine !== local);
  let activeTrackCount = 0;
  let pendingStepCount = 0;
  for (const w of plan?.waves ?? []) {
    for (const tr of w.tracks ?? []) {
      if (tr.status !== "done") activeTrackCount++;
      for (const s of tr.steps ?? []) {
        if (s.status !== "done") pendingStepCount++;
      }
    }
  }
  return {
    isHandover: Boolean(pausedAt) || differentMachine,
    fromMachine,
    pausedAt,
    differentMachine,
    activeTrackCount,
    pendingStepCount,
  };
}

/**
 * Classify a Track worktree's readiness to be handed off to another machine.
 */
export function classifyTrackHandover({ exists = false, dirtyCount = 0, aheadCount = 0, hasUpstream = false, error = "" } = {}) {
  if (error) {
    return { state: "error", label: "Error", needsCommit: false, needsPush: false, ready: false };
  }
  if (!exists) {
    return { state: "missing", label: "Not local", needsCommit: false, needsPush: false, ready: true };
  }
  if (dirtyCount > 0) {
    return {
      state: "dirty",
      label: `${dirtyCount} dirty`,
      needsCommit: true,
      needsPush: true,
      ready: false,
    };
  }
  if (!hasUpstream) {
    return {
      state: "no_upstream",
      label: "No remote branch",
      needsCommit: false,
      needsPush: true,
      ready: false,
    };
  }
  if (aheadCount > 0) {
    return {
      state: "unpushed",
      label: `${aheadCount} unpushed`,
      needsCommit: false,
      needsPush: true,
      ready: false,
    };
  }
  return { state: "ready", label: "Clean & pushed", needsCommit: false, needsPush: false, ready: true };
}

/**
 * Stamp pause metadata, machine identity, per-track handoff notes, and per-step nextPrompt onto a plan clone.
 */
export function applyPauseMetadata(plan, {
  machineId = "local",
  handoffNotesByTrack = {},
  nextPromptByStep = {},
  nowIso = new Date().toISOString(),
} = {}) {
  const next = clonePlan(plan);
  next.pausedAt = nowIso;
  next.updatedAt = nowIso;
  next.updatedByMachine = String(machineId || "local").trim() || "local";
  for (const w of next.waves ?? []) {
    for (const tr of w.tracks ?? []) {
      if (Object.prototype.hasOwnProperty.call(handoffNotesByTrack, tr.id)) {
        tr.handoffNotes = String(handoffNotesByTrack[tr.id] ?? "").trim();
      }
      for (const s of tr.steps ?? []) {
        if (Object.prototype.hasOwnProperty.call(nextPromptByStep, s.id)) {
          const val = String(nextPromptByStep[s.id] ?? "").trim();
          s.nextPrompt = val || null;
        }
      }
    }
  }
  return next;
}

/**
 * Plan which Track worktrees need to be recreated on Machine B from the portable Semantic Checkpoint.
 */
export function buildRehydrationPlan(plan, binding = {}, repoCatalog = [], liveSpaces = []) {
  const liveSpaceIds = new Set((liveSpaces ?? []).map((s) => s.id));
  const out = [];

  for (const w of plan?.waves ?? []) {
    for (const tr of w.tracks ?? []) {
      if (tr.status === "done") continue;
      const bound = binding?.tracks?.[tr.id];
      const alreadyBound = Boolean(bound?.spaceId && liveSpaceIds.has(bound.spaceId));
      const want = String(tr.repoRemote ?? "").trim().toLowerCase();
      const repo = (!want || want === "unassigned")
        ? null
        : (repoCatalog.find((r) => String(r?.repoRemote ?? "").toLowerCase() === want)
          ?? repoCatalog.find((r) => String(r?.name ?? "").toLowerCase() === want.split("/").pop())
          ?? null);
      const nextStep = (tr.steps ?? []).find((s) => s.status !== "done") ?? tr.steps?.[0] ?? null;
      const wi = nextStep ? plan?.workItems?.[nextStep.workItemId] : null;
      out.push({
        trackId: tr.id,
        trackName: tr.name,
        waveName: w.name || `Wave ${w.order ?? 1}`,
        repoRemote: tr.repoRemote,
        branch: tr.branch,
        baseBranch: tr.baseBranch || "main",
        handoffNotes: tr.handoffNotes || "",
        alreadyBound,
        spaceId: alreadyBound ? bound.spaceId : null,
        localRepoPath: repo?.localPath || null,
        missingRepo: !repo?.localPath,
        nextStepId: nextStep?.id || null,
        nextStepMode: nextStep?.mode || "work",
        nextStepTitle: wi?.jira?.key || wi?.title || nextStep?.id || "",
        nextPrompt: nextStep?.nextPrompt || null,
      });
    }
  }
  return out;
}
