// Multi-machine handover runner: WIP pre-flight checks, safe commit+push (never force-push),
// optional Git sync for `plansDir`, and Machine B worktree rehydration through PowerMods Core.

import { exec, shared, spaces } from "herdr";
import { worktrees } from "./core.js";
import { resolveChoice } from "./launch.js";
import { savePlan, saveBinding, plansDir } from "./store.js";
import { classifyTrackHandover, buildRehydrationPlan } from "./handover-model.js";

let cachedHostname = null;

async function git(cwd, args, timeout = 15000) {
  const r = await exec("git", args, { cwd, timeout }).catch((e) => ({ code: -1, stdout: "", stderr: String(e?.message ?? e) }));
  return {
    ok: r?.code === 0,
    out: String(r?.stdout ?? "").trim(),
    err: String(r?.stderr ?? r?.stdout ?? "").trim(),
  };
}

/** Resolve the current machine identifier (setting > OS hostname > "local"). */
export async function resolveMachineId() {
  const configured = shared("sprint-pilot.machineName");
  if (typeof configured === "string" && configured.trim()) return configured.trim();
  if (cachedHostname) return cachedHostname;
  const r = await exec("hostname", [], { timeout: 4000 }).catch(() => null);
  const host = r?.code === 0 ? String(r.stdout ?? "").trim().split(/\r?\n/)[0] : "";
  cachedHostname = host || "local";
  return cachedHostname;
}

function findTrackWorktreePath(track, binding, evidenceMap) {
  const boundPath = binding?.tracks?.[track.id]?.worktreePath;
  if (boundPath) return boundPath;
  for (const s of track.steps ?? []) {
    const ev = evidenceMap?.get?.(s.workItemId);
    const match = ev?.branches?.find((b) => b?.worktree && b.path && b.branch === track.branch);
    if (match?.path) return match.path;
  }
  return "";
}

/** Inspect every Track's local worktree for uncommitted changes and unpushed commits. */
export async function inspectHandoverTracks(plan, binding = {}, evidenceMap = new Map()) {
  const entries = [];
  for (const w of plan?.waves ?? []) {
    for (const tr of w.tracks ?? []) {
      const worktreePath = findTrackWorktreePath(tr, binding, evidenceMap);
      if (!worktreePath) {
        entries.push({
          trackId: tr.id,
          trackName: tr.name,
          waveName: w.name || `Wave ${w.order ?? 1}`,
          repoRemote: tr.repoRemote,
          branch: tr.branch,
          worktreePath: "",
          dirtyCount: 0,
          aheadCount: 0,
          hasUpstream: false,
          handoffNotes: tr.handoffNotes || "",
          status: classifyTrackHandover({ exists: false }),
        });
        continue;
      }

      const st = await git(worktreePath, ["status", "--porcelain"]);
      if (!st.ok) {
        entries.push({
          trackId: tr.id,
          trackName: tr.name,
          waveName: w.name || `Wave ${w.order ?? 1}`,
          repoRemote: tr.repoRemote,
          branch: tr.branch,
          worktreePath,
          dirtyCount: 0,
          aheadCount: 0,
          hasUpstream: false,
          handoffNotes: tr.handoffNotes || "",
          status: classifyTrackHandover({ exists: true, error: st.err || "Could not read git status" }),
        });
        continue;
      }

      const dirtyCount = st.out ? st.out.split(/\r?\n/).filter(Boolean).length : 0;
      const up = await git(worktreePath, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]);
      const hasUpstream = up.ok && Boolean(up.out);
      let aheadCount = 0;
      if (hasUpstream) {
        const rev = await git(worktreePath, ["rev-list", "--count", "@{u}..HEAD"]);
        aheadCount = rev.ok ? (Number(rev.out) || 0) : 0;
      }
      entries.push({
        trackId: tr.id,
        trackName: tr.name,
        waveName: w.name || `Wave ${w.order ?? 1}`,
        repoRemote: tr.repoRemote,
        branch: tr.branch,
        worktreePath,
        dirtyCount,
        aheadCount,
        hasUpstream,
        handoffNotes: tr.handoffNotes || "",
        status: classifyTrackHandover({ exists: true, dirtyCount, aheadCount, hasUpstream }),
      });
    }
  }
  return entries;
}

/**
 * Safely commit dirty changes (WIP commit) and push the branch to origin without force-pushing.
 */
export async function wipCommitAndPush(entry, planId = "plan") {
  if (!entry?.worktreePath) return { ok: false, committed: false, pushed: false, error: "Worktree path is not available locally." };
  let committed = false;
  if (entry.dirtyCount > 0) {
    const add = await git(entry.worktreePath, ["add", "-A"]);
    if (!add.ok) return { ok: false, committed: false, pushed: false, error: add.err || "git add failed." };
    const msg = `wip: sprint-pilot handover ${planId}`;
    const commit = await git(entry.worktreePath, ["commit", "-m", msg]);
    if (!commit.ok) return { ok: false, committed: false, pushed: false, error: commit.err || "git commit failed." };
    committed = true;
  }

  const pushArgs = entry.hasUpstream ? ["push"] : ["push", "-u", "origin", entry.branch];
  const push = await git(entry.worktreePath, pushArgs, 60000);
  if (!push.ok) return { ok: false, committed, pushed: false, error: push.err || "git push failed." };
  return { ok: true, committed, pushed: true, error: "" };
}

/** Inspect whether `plansDir` is a Git repository for optional explicit sync. */
export async function gitSyncStatus(dir = plansDir()) {
  const inside = await git(dir, ["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok || inside.out !== "true") {
    return { isRepo: false, branch: "", dirtyCount: 0, error: "" };
  }
  const [branch, st] = await Promise.all([
    git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]),
    git(dir, ["status", "--porcelain"]),
  ]);
  return {
    isRepo: true,
    branch: branch.out || "",
    dirtyCount: st.out ? st.out.split(/\r?\n/).filter(Boolean).length : 0,
    error: "",
  };
}

export async function gitSyncPull(dir = plansDir()) {
  const res = await git(dir, ["pull", "--rebase", "--autostash"], 60000);
  return { ok: res.ok, output: res.out || res.err };
}

export async function gitSyncPush(dir = plansDir(), planId = "plan") {
  const st = await git(dir, ["status", "--porcelain"]);
  if (st.ok && st.out) {
    const add = await git(dir, ["add", "-A"]);
    if (!add.ok) return { ok: false, output: add.err };
    const commit = await git(dir, ["commit", "-m", `chore(sprint-pilot): sync checkpoint ${planId}`]);
    if (!commit.ok) return { ok: false, output: commit.err };
  }
  const push = await git(dir, ["push"], 60000);
  return { ok: push.ok, output: push.out || push.err };
}

/**
 * Recreate missing Track worktrees on the current machine through PowerMods Core,
 * checking out each pushed branch and storing new local bindings.
 */
export async function rehydrateTracksOnMachine({ plan, binding, repoCatalog = [], trackIds = null, machineId = "local" }) {
  const items = buildRehydrationPlan(plan, binding, repoCatalog, spaces() ?? []);
  const allow = Array.isArray(trackIds) ? new Set(trackIds) : null;
  const recreated = [];
  const skipped = [];
  const errors = [];

  for (const item of items) {
    if (allow && !allow.has(item.trackId)) continue;
    if (item.alreadyBound) {
      skipped.push({ trackId: item.trackId, reason: "already bound to a live space" });
      continue;
    }
    if (item.missingRepo || !item.localRepoPath) {
      errors.push({ trackId: item.trackId, error: `Repository "${item.repoRemote}" is not available locally.` });
      continue;
    }
    try {
      await git(item.localRepoPath, ["fetch", "origin"], 60000);
      const choice = await resolveChoice(item.localRepoPath, item.branch, item.nextStepMode);
      const r = await worktrees().create({
        repo: item.localRepoPath,
        branch: item.branch,
        choice,
        name: item.trackName,
        select: false,
      });
      binding.tracks = {
        ...(binding.tracks ?? {}),
        [item.trackId]: {
          localRepoPath: item.localRepoPath,
          worktreePath: r.path,
          spaceId: r.spaceId,
          lastSeenAt: new Date().toISOString(),
        },
      };
      recreated.push({ trackId: item.trackId, path: r.path, spaceId: r.spaceId });
    } catch (e) {
      errors.push({ trackId: item.trackId, error: String(e?.message ?? e) });
    }
  }

  plan.pausedAt = null;
  plan.updatedByMachine = machineId;
  plan.updatedAt = new Date().toISOString();
  await Promise.all([saveBinding(binding), savePlan(plan)]);
  return { recreated, skipped, errors };
}
