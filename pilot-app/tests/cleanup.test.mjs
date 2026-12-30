import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { evaluateCleanupCandidate, summarizeCleanupResults } from "../mods/pilot/cleanup-model.js";

test("evaluateCleanupCandidate strictly enforces Pilot-owned, clean, and merged rules", () => {
  const baseTask = {
    worktree: { mode: "new" },
    runtime: { createdByPilot: true, worktreePath: "D:/wt/t1", cleanup: { state: "pending" } },
  };

  assert.equal(evaluateCleanupCandidate({ task: { ...baseTask, runtime: { ...baseTask.runtime, createdByPilot: false } } }).state, "not_eligible");
  assert.equal(evaluateCleanupCandidate({ task: { ...baseTask, worktree: { mode: "existing" } } }).state, "not_eligible");
  assert.equal(evaluateCleanupCandidate({ task: { ...baseTask, worktree: { mode: "share" } } }).state, "not_eligible");
  assert.equal(evaluateCleanupCandidate({ task: baseTask, mainCheckoutPath: "D:\\wt\\t1" }).state, "skipped");
  assert.equal(evaluateCleanupCandidate({ task: baseTask, exists: true, dirty: true, ancestorMerged: true }).state, "skipped");
  assert.equal(evaluateCleanupCandidate({ task: baseTask, ancestorMerged: false, prMerged: false, ghAvailable: false }).reason, "not merged by git ancestor (gh unavailable)");

  const ancOk = evaluateCleanupCandidate({ task: baseTask, ancestorMerged: true });
  assert.equal(ancOk.eligible, true);
  assert.equal(ancOk.method, "git_ancestor");

  const prOk = evaluateCleanupCandidate({ task: baseTask, ancestorMerged: false, prMerged: true });
  assert.equal(prOk.eligible, true);
  assert.equal(prOk.method, "gh_pr_merged");

  const sum = summarizeCleanupResults([
    { state: "cleaned", branchDeleted: true },
    { state: "skipped", branchDeleted: false },
    { state: "error", branchDeleted: false },
  ]);
  assert.deepEqual(sum, { cleaned: 1, skipped: 1, errors: 1, branchesDeleted: 1, total: 3 });
});

test("integration: git merge-base --is-ancestor correctly distinguishes merged vs unmerged branches", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pilot-clean-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();

  git("init", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  fs.writeFileSync(path.join(dir, "a.txt"), "init\n");
  git("add", ".");
  git("commit", "-m", "init");

  git("checkout", "-b", "agent/merged");
  fs.writeFileSync(path.join(dir, "m.txt"), "merged\n");
  git("add", ".");
  git("commit", "-m", "merged work");
  git("checkout", "main");
  git("merge", "--no-ff", "agent/merged", "-m", "merge agent/merged");

  git("checkout", "-b", "agent/open");
  fs.writeFileSync(path.join(dir, "o.txt"), "open\n");
  git("add", ".");
  git("commit", "-m", "open work");
  git("checkout", "main");

  let mergedOk = false;
  try { git("merge-base", "--is-ancestor", "agent/merged", "main"); mergedOk = true; } catch { mergedOk = false; }
  let openOk = false;
  try { git("merge-base", "--is-ancestor", "agent/open", "main"); openOk = true; } catch { openOk = false; }

  assert.equal(mergedOk, true);
  assert.equal(openOk, false);
});
