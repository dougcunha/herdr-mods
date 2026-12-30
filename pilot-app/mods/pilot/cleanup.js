// Safe final Cleanup phase: deletes ONLY clean, merged Pilot-created worktrees via
// PowerMods Core (`worktrees().remove`), then deletes ONLY the local git branch (never remote).

import { exec } from "herdr";
import { worktrees } from "./core.js";
import { evaluateCleanupCandidate, summarizeCleanupResults } from "./cleanup-model.js";
import { loadAllBatches, saveBatch } from "./store.js";
import { buildStructuredReport } from "./report-model.js";

async function gitCmd(cwd, args, on) {
  const r = await exec("git", args, { cwd, on }).catch(() => ({ code: -1, stdout: "", stderr: "git failed" }));
  return { ok: r.code === 0, out: String(r.stdout ?? "").trim(), err: String(r.stderr || r.stdout || "").trim() };
}

async function checkPrMerged(cwd, branch, on) {
  if (!branch) return { ghAvailable: false, merged: false };
  const r = await exec("gh", ["pr", "list", "--head", branch, "--state", "merged", "--limit", "1", "--json", "number,state,url"], { cwd, on }).catch(() => null);
  if (!r || r.code !== 0) return { ghAvailable: false, merged: false };
  try {
    const list = JSON.parse(r.stdout || "[]");
    const hit = Array.isArray(list) ? list.find((p) => p?.state === "MERGED") : null;
    return { ghAvailable: true, merged: Boolean(hit), url: hit?.url || "" };
  } catch {
    return { ghAvailable: true, merged: false };
  }
}

/** Clean all eligible merged Pilot-created worktrees and local branches in one Batch. */
export async function cleanupBatch(batch, { trigger = "manual" } = {}) {
  const entries = [];
  const now = new Date().toISOString();

  for (const task of batch.tasks ?? []) {
    const rt = task.runtime ?? {};
    const on = task.machine && task.machine !== "local" ? task.machine : undefined;
    const baseEval = evaluateCleanupCandidate({ task, mainCheckoutPath: task.repoPath });
    if (baseEval.state === "not_eligible" || baseEval.state === "cleaned") {
      if (baseEval.state === "not_eligible") {
        rt.cleanup = { state: "not_eligible", reason: baseEval.reason, at: now, method: "", branchDeleted: false };
      }
      continue;
    }

    const repo = task.repoPath;
    const wtPath = rt.worktreePath;
    const branch = rt.branch || task.worktree?.branch || "";
    const baseRef = rt.baseBranch || "origin/main";
    if (!repo) {
      rt.cleanup = { state: "skipped", reason: "missing repository path", at: now, method: "", branchDeleted: false };
      entries.push({ taskId: task.id, key: task.key || task.id, ...rt.cleanup });
      continue;
    }

    // Check worktree existence & dirty state (fail-safe: unknown status skips cleanup).
    const st = await gitCmd(wtPath, ["status", "--porcelain"], on);
    const missing = !st.ok && /no such file|cannot find|not a git repository/i.test(st.err);
    const exists = st.ok || !missing;
    if (exists && !st.ok) {
      rt.cleanup = { state: "skipped", reason: st.err || "could not verify worktree clean state", at: now, method: "", branchDeleted: false };
      entries.push({ taskId: task.id, key: task.key || task.id, branch, worktreePath: wtPath, ...rt.cleanup });
      continue;
    }
    const dirty = st.ok && Boolean(st.out);

    // Fetch base branch (best-effort) before ancestor check.
    const slashIdx = baseRef.indexOf("/");
    if (slashIdx > 0) {
      await gitCmd(repo, ["fetch", baseRef.slice(0, slashIdx), baseRef.slice(slashIdx + 1)], on);
    }

    const anc = branch ? await gitCmd(repo, ["merge-base", "--is-ancestor", branch, baseRef], on) : { ok: false };
    const pr = anc.ok ? { ghAvailable: true, merged: false } : await checkPrMerged(repo, branch, on);
    if (pr.url && !rt.prUrl) rt.prUrl = pr.url;

    const decision = evaluateCleanupCandidate({
      task,
      mainCheckoutPath: repo,
      exists,
      dirty,
      ancestorMerged: anc.ok,
      prMerged: pr.merged,
      ghAvailable: pr.ghAvailable,
    });

    if (!decision.eligible) {
      rt.cleanup = { state: decision.state, reason: decision.reason, at: now, method: "", branchDeleted: false };
      entries.push({ taskId: task.id, key: task.key || task.id, branch, worktreePath: wtPath, ...rt.cleanup });
      continue;
    }

    try {
      await worktrees().remove({ repo, path: wtPath, branch, on: on ?? null, force: false, closeSpace: true });
      let branchDeleted = false;
      if (branch) {
        const del = await gitCmd(repo, ["branch", "-D", branch], on);
        branchDeleted = del.ok;
      }
      rt.cleanup = {
        state: "cleaned",
        reason: decision.reason,
        at: now,
        method: decision.method,
        branchDeleted,
      };
      entries.push({ taskId: task.id, key: task.key || task.id, branch, worktreePath: wtPath, ...rt.cleanup });
    } catch (e) {
      rt.cleanup = {
        state: "error",
        reason: String(e?.message ?? e).slice(0, 180),
        at: now,
        method: decision.method,
        branchDeleted: false,
      };
      entries.push({ taskId: task.id, key: task.key || task.id, branch, worktreePath: wtPath, ...rt.cleanup });
    }
  }

  const summary = summarizeCleanupResults(entries);
  batch.cleanupHistory = [...(batch.cleanupHistory ?? []), { at: now, trigger, summary, entries }];
  batch.report = buildStructuredReport(batch);
  await saveBatch(batch);
  return { summary, entries };
}

/** Sweep all completed Batches for merged Pilot-created worktrees and local branches. */
export async function sweepAllMerged() {
  const all = await loadAllBatches();
  const doneBatches = all.filter((b) => b.status === "done");
  const allEntries = [];
  for (const batch of doneBatches) {
    const hasPending = (batch.tasks ?? []).some(
      (t) => t.runtime?.createdByPilot && t.runtime?.worktreePath && t.runtime?.cleanup?.state !== "cleaned",
    );
    if (!hasPending) continue;
    const res = await cleanupBatch(batch, { trigger: "sweep" });
    allEntries.push(...res.entries.map((e) => ({ ...e, batchId: batch.id, batchTitle: batch.title })));
  }
  return { summary: summarizeCleanupResults(allEntries), entries: allEntries };
}
