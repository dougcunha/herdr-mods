// Sample multi-batch state for Pilot preview/demo mode (`herdr-app do pilot.demo`).

import { createBatch, addTaskToBatch, addWaveToBatch } from "./model.js";
import { buildStructuredReport } from "./report-model.js";

export function demoBatches() {
  const staging = createBatch({ id: "demo_staging", title: "Staging", isStaging: true });
  addTaskToBatch(staging, {
    source: "jira",
    key: "APP-214",
    status: "Refined",
    site: "acme.atlassian.net",
    title: "Add export filter by date range",
    repoRemote: "github.com/acme/web-app",
    repoPath: "D:/MyProjects/web-app",
    priority: "High",
    issueType: "Story",
  }, { preset: "sdd", provider: "claude", model: "sonnet" });
  addTaskToBatch(staging, {
    source: "github",
    key: "#88",
    repoRemote: "github.com/acme/api",
    repoPath: "D:/MyProjects/api",
    title: "Cache user permissions in Redis",
    priority: "Medium",
  }, { preset: "work", provider: "codex", model: "gpt-5-codex" });
  const w2 = addWaveToBatch(staging, "Wave 2");
  addTaskToBatch(staging, {
    source: "jira",
    key: "APP-220",
    site: "acme.atlassian.net",
    title: "Update billing webhook retry policy",
    suggestedPreset: "hotfix",
    waveId: w2.id,
    repoRemote: "github.com/acme/api",
    repoPath: "D:/MyProjects/api",
  }, { provider: "claude", model: "opus" });

  const running = createBatch({ id: "demo_running", title: "Hotfix Batch" });
  running.status = "running";
  running.startedAt = new Date(Date.now() - 420000).toISOString();
  const r1 = addTaskToBatch(running, {
    source: "jira",
    key: "OPS-19",
    status: "In progress",
    site: "acme.atlassian.net",
    title: "Fix checkout rounding on discount coupons",
    repoRemote: "github.com/acme/web-app",
    suggestedPreset: "hotfix",
  });
  r1.status = "running";
  r1.runtime.startedAt = new Date(Date.now() - 400000).toISOString();
  r1.runtime.createdByPilot = true;
  r1.runtime.branch = "hotfix/OPS-19-checkout-rounding";
  const r2 = addTaskToBatch(running, {
    source: "jira",
    key: "OPS-22",
    status: "Refined",
    site: "acme.atlassian.net",
    title: "Handle expired OAuth token cleanly",
    repoRemote: "github.com/acme/api",
  });
  r2.status = "blocked";
  r2.runtime.startedAt = new Date(Date.now() - 360000).toISOString();
  const r3 = addTaskToBatch(running, {
    source: "manual",
    title: "Re-check nightly migration script",
    repoRemote: "github.com/acme/api",
  });
  r3.status = "queued";

  const done = createBatch({ id: "demo_done", title: "Refactor Sprint" });
  done.status = "done";
  done.startedAt = new Date(Date.now() - 1800000).toISOString();
  done.completedAt = new Date(Date.now() - 900000).toISOString();
  const d1 = addTaskToBatch(done, {
    source: "jira",
    key: "APP-190",
    site: "acme.atlassian.net",
    title: "Migrate logger to structured JSON",
    repoRemote: "github.com/acme/api",
  });
  d1.status = "done";
  d1.runtime.createdByPilot = true;
  d1.runtime.worktreePath = "D:/MyProjects/wt/api-app-190";
  d1.runtime.branch = "agent/APP-190-structured-logger";
  d1.runtime.commitsCount = 3;
  d1.runtime.prUrl = "https://github.com/acme/api/pull/412";
  d1.runtime.fallbackEvents = [{ at: new Date().toISOString(), from: { provider: "claude" }, to: { provider: "codex" }, reason: "429 rate limit" }];
  d1.runtime.cleanup = { state: "cleaned", reason: "GitHub PR merged", method: "gh_pr_merged", branchDeleted: true };
  done.selfImprovement = true;
  done.learnings = [
    { id: "LRN-01", at: done.completedAt, type: "question", taskKey: "APP-190", summary: "The worker asked which log level the new logger must use.", evidence: "The same question came in 2 batches.", status: "applied", rule: "Use the log level info for new loggers.", file: "WORKER.md", link: "https://github.com/acme/pilot-rules/pull/8" },
    { id: "LRN-02", at: done.completedAt, type: "correction", taskKey: "", summary: "The user asked for the PR link before the summary.", evidence: "\"Send me the link first.\"", status: "logged" },
  ];
  done.report = buildStructuredReport(done);
  done.report.aiSummary = "- Completed APP-190 (3 commits, PR #412 merged).\n- Auto-fallback switched claude → codex after HTTP 429.\n- Cleanup removed the worktree and deleted local branch `agent/APP-190-structured-logger`.";
  done.report.aiSummaryStatus = "done";

  const release = createBatch({ id: "demo_release", code: "API", title: "API updates" });
  release.status = "done";
  addTaskToBatch(release, { title: "Refresh API documentation" }).status = "done";
  return [running, staging, done, release];
}
