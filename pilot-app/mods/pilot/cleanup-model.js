// Pure Cleanup eligibility evaluator (strict safety rules: FR-16, DEC-09).
// Zero herdr/gpui imports: tested directly with `node --test`.

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/**
 * Evaluate whether a task's worktree and local branch may be safely cleaned.
 * Only clean, merged Pilot-created worktrees are eligible — never main checkout,
 * never `existing` or `share` tasks, never dirty worktrees.
 */
export function evaluateCleanupCandidate({
  task,
  mainCheckoutPath = "",
  exists = true,
  dirty = false,
  ancestorMerged = false,
  prMerged = false,
  ghAvailable = true,
} = {}) {
  const rt = task?.runtime ?? {};
  const wtMode = task?.worktree?.mode || "new";

  if (rt.cleanup?.state === "cleaned") {
    return { eligible: false, state: "cleaned", reason: "already cleaned", method: rt.cleanup.method || "" };
  }
  if (!rt.createdByPilot || wtMode !== "new") {
    return { eligible: false, state: "not_eligible", reason: "not created by Pilot", method: "" };
  }
  if (!rt.worktreePath) {
    return { eligible: false, state: "not_eligible", reason: "no worktree path recorded", method: "" };
  }
  if (mainCheckoutPath && norm(mainCheckoutPath) === norm(rt.worktreePath)) {
    return { eligible: false, state: "skipped", reason: "refusing to touch main checkout", method: "" };
  }
  if (exists && dirty) {
    return { eligible: false, state: "skipped", reason: "uncommitted or untracked changes", method: "" };
  }
  if (ancestorMerged) {
    return { eligible: true, state: "eligible", reason: "ancestor of base branch", method: "git_ancestor" };
  }
  if (prMerged) {
    return { eligible: true, state: "eligible", reason: "GitHub PR merged", method: "gh_pr_merged" };
  }
  return {
    eligible: false,
    state: "skipped",
    reason: ghAvailable ? "branch not merged yet" : "not merged by git ancestor (gh unavailable)",
    method: "",
  };
}

export function summarizeCleanupResults(entries = []) {
  let cleaned = 0;
  let skipped = 0;
  let errors = 0;
  let branchesDeleted = 0;
  for (const e of entries) {
    if (e.state === "cleaned") {
      cleaned++;
      if (e.branchDeleted) branchesDeleted++;
    } else if (e.state === "error") errors++;
    else if (e.state === "skipped") skipped++;
  }
  return { cleaned, skipped, errors, branchesDeleted, total: entries.length };
}
