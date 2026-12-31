import test from "node:test";
import assert from "node:assert/strict";
import {
  createBatch, addTaskToBatch, removeTaskFromBatch, addWaveToBatch,
  renderPresetCommand, appendWorkerInstructions, suggestBranch, pickBaseBranch, collectActiveDedupeKeys,
  isTaskEditable, isTaskEligibleForAutoMerge, batchCounts, batchIndexEntry, sortBatchesForSidebar, lockField, unlockField,
  isBatchArchived, canArchiveBatch, canUnarchiveBatch, canDeleteBatch, archiveBatch, unarchiveBatch,
  formatBatchTimeRange,
  isQaStatus, isHotfixIssueType, inferTaskKind,
  normalizeBatchCode, batchCode, nextBatchCode, formatBatchTabName,
} from "../mods/pilot/model.js";

test("batch creation, wave/task management, and share cleanup on task removal", () => {
  const b = createBatch({ title: "Staging", isStaging: true });
  assert.equal(b.waves.length, 1);
  assert.equal(b.isStaging, true);
  assert.equal(b.status, "draft");

  const t1 = addTaskToBatch(b, {
    source: "jira",
    key: "WIN-101",
    site: "acme.atlassian.net",
    title: "Fix login timeout",
    repoRemote: "github.com/acme/web",
  }, { provider: "codex", model: "gpt-5-codex", sddCommandTemplate: "/sdd-triar --jira {key} --modo auto" });
  assert.equal(t1.command.preset, "sdd");
  assert.equal(t1.command.text, "/sdd-triar --jira WIN-101 --modo auto");
  assert.equal(t1.agent.provider, "codex");
  assert.equal(t1.dedupeKey, "jira:acme.atlassian.net:WIN-101");

  const t2 = addTaskToBatch(b, {
    source: "jira",
    key: "WIN-102",
    site: "acme.atlassian.net",
    title: "Hotfix prod crash",
    suggestedPreset: "hotfix",
    worktreeMode: "share",
    shareWithTaskId: t1.id,
  }, { hotfixCommandTemplate: "/sdd-hotfix {key}" });
  assert.equal(t2.command.text, "/sdd-hotfix WIN-102");
  assert.equal(t2.worktree.branch.startsWith("hotfix/WIN-102"), true);

  removeTaskFromBatch(b, t1.id);
  assert.equal(b.tasks.length, 1);
  assert.equal(b.tasks[0].worktree.mode, "new");
  assert.equal(b.tasks[0].worktree.shareWithTaskId, "");

  const w2 = addWaveToBatch(b);
  assert.equal(w2.index, 2);
});

test("preset commands, branch suggestions, active dedupe keys, locks, and sidebar sort", () => {
  assert.match(renderPresetCommand("sdd", { source: "jira", key: "ABC-1", title: "X" }), /spec-driven workflow/);
  assert.match(renderPresetCommand("hotfix", { source: "jira", key: "ABC-2", title: "Y" }), /targeted hotfix/);
  assert.equal(renderPresetCommand("sdd", { source: "jira", key: "ABC-1", title: "X" }, { sddCommandTemplate: "/sdd-triar --jira {key} --modo auto" }), "/sdd-triar --jira ABC-1 --modo auto");
  assert.equal(renderPresetCommand("hotfix", { source: "jira", key: "ABC-2", title: "Y" }, { hotfixCommandTemplate: "/sdd-hotfix {key}" }), "/sdd-hotfix ABC-2");
  assert.equal(renderPresetCommand("qa", { source: "jira", key: "ABC-3", title: "Z" }, { qaCommandTemplate: "/qa-verify {key}" }), "/qa-verify ABC-3");
  assert.match(renderPresetCommand("plan", { source: "github", key: "#42", title: "Refactor" }), /Plan the work on GitHub #42/);
  assert.match(suggestBranch("github", "#42", "Add cache", "work"), /^agent\/issue-42-add-cache/);

  const draft = createBatch({ title: "D", isStaging: true });
  draft.updatedAt = "2026-12-29T10:00:00Z";
  addTaskToBatch(draft, { source: "jira", key: "P-1", site: "s", title: "A" });
  const running = createBatch({ title: "R" });
  running.status = "running";
  running.updatedAt = "2026-12-29T09:00:00Z";
  const tRun = addTaskToBatch(running, { source: "github", key: "#9", repoRemote: "o/r", title: "B" });
  tRun.status = "running";
  const done = createBatch({ title: "Done" });
  done.status = "done";
  done.updatedAt = "2026-12-29T11:00:00Z";
  addTaskToBatch(done, { source: "jira", key: "P-9", site: "s", title: "Old" });

  const activeKeys = collectActiveDedupeKeys([draft, running, done]);
  assert.deepEqual(activeKeys.sort(), ["gh:o/r:#9", "jira:s:P-1"]);

  assert.equal(isTaskEditable(tRun), false);
  assert.equal(isTaskEditable({ status: "pending" }), true);
  assert.equal(isTaskEditable({ status: "queued" }), true);
  assert.deepEqual(sortBatchesForSidebar([done, draft, running]).map((x) => x.title), ["R", "D", "Done"]);

  const counts = batchCounts(running);
  assert.equal(counts.running, 1);
  assert.equal(counts.total, 1);

  lockField(tRun, "command");
  lockField(tRun, "command");
  assert.deepEqual(tRun.lockedFields, ["command"]);
  unlockField(tRun, "command");
  assert.deepEqual(tRun.lockedFields, []);
});

test("Jira status and issueType route QA and hotfix defaults cleanly", () => {
  assert.equal(isQaStatus("Ready to test"), true);
  assert.equal(isQaStatus("Ok p/ teste"), true);
  assert.equal(isQaStatus("In test"), true);
  assert.equal(isQaStatus("In Progress"), false);
  assert.equal(isHotfixIssueType("Emergency"), true);
  assert.equal(isHotfixIssueType("Hotfix"), true);
  assert.equal(isHotfixIssueType("Improvement"), false);
  assert.equal(inferTaskKind({ status: "Ready to test" }), "qa");
  assert.equal(inferTaskKind({ status: "Ready to start" }), "impl");

  const b = createBatch({ title: "Smart Defaults" });
  const tQa = addTaskToBatch(b, {
    source: "jira",
    key: "WIN-3730",
    site: "colibri.atlassian.net",
    title: "Dashboard permissions",
    status: "Ready to test",
    components: ["DConnect"],
  }, { qaCommandTemplate: "/colibri-testar-tarefa {key}" });
  assert.equal(tQa.kind, "qa");
  assert.equal(tQa.command.preset, "qa");
  assert.equal(tQa.command.text, "/colibri-testar-tarefa WIN-3730");
  assert.match(tQa.worktree.branch, /^agent\/qa-WIN-3730/);
  assert.deepEqual(tQa.issueMeta.components, ["DConnect"]);

  const tHf = addTaskToBatch(b, {
    source: "jira",
    key: "WIN-3731",
    site: "colibri.atlassian.net",
    title: "Crash on invoice close",
    issueType: "Emergency",
    status: "Ready to start",
  }, { hotfixCommandTemplate: "/sdd-hotfix {key}" });
  assert.equal(tHf.kind, "impl");
  assert.equal(tHf.command.preset, "hotfix");
  assert.equal(tHf.command.text, "/sdd-hotfix WIN-3731");
});

test("appendWorkerInstructions appends playbook and extra instructions only when provided", () => {
  assert.equal(appendWorkerInstructions("Run task"), "Run task");
  assert.equal(appendWorkerInstructions("Run task", { workerPlaybook: "  ", workerInstructions: "" }), "Run task");
  assert.equal(
    appendWorkerInstructions("Run task", { workerPlaybook: "- Commit submodules." }),
    "Run task\n\n## Worker Playbook\n\n- Commit submodules.",
  );
  assert.equal(
    appendWorkerInstructions("Run task", { workerInstructions: "Keep PR draft." }),
    "Run task\n\n## Extra Worker Instructions\n\nKeep PR draft.",
  );
  assert.equal(
    appendWorkerInstructions("Run task\n", { workerPlaybook: "- Rule A", workerInstructions: "Rule B" }),
    "Run task\n\n## Worker Playbook\n\n- Rule A\n\n## Extra Worker Instructions\n\nRule B",
  );
});

test("pickBaseBranch uses main/master for features and production only for hotfixes", () => {
  const branches = [
    { ref: "refs/heads/master", name: "master", oid: "111" },
    { ref: "refs/remotes/origin/master", name: "master", remote: "origin", oid: "222" },
    { ref: "refs/remotes/origin/production", name: "production", remote: "origin", oid: "333", highlight: true },
  ];

  assert.equal(pickBaseBranch(branches, { preset: "sdd" })?.ref, "refs/remotes/origin/master");
  assert.equal(pickBaseBranch(branches, { preset: "work" })?.ref, "refs/remotes/origin/master");
  assert.equal(pickBaseBranch(branches, { preset: "hotfix" })?.ref, "refs/remotes/origin/production");
  assert.equal(pickBaseBranch(branches, { baseHint: "origin/production", preset: "sdd" })?.ref, "refs/remotes/origin/production");

  const withMain = [
    { ref: "refs/remotes/origin/main", name: "main", remote: "origin", oid: "444" },
    ...branches,
  ];
  assert.equal(pickBaseBranch(withMain, { preset: "sdd" })?.ref, "refs/remotes/origin/main");
  assert.equal(pickBaseBranch(withMain, { preset: "hotfix" })?.ref, "refs/remotes/origin/production");
});

test("isTaskEligibleForAutoMerge allows only dedicated worktrees or the final task in a shared group", () => {
  const b = createBatch({ title: "Merge Test" });
  const t1 = addTaskToBatch(b, { source: "jira", key: "WIN-1", site: "s", title: "Parent" });
  const t2 = addTaskToBatch(b, { source: "jira", key: "WIN-2", site: "s", title: "Child", worktreeMode: "share", shareWithTaskId: t1.id });
  const tSolo = addTaskToBatch(b, { source: "jira", key: "WIN-3", site: "s", title: "Solo" });
  const tQa = addTaskToBatch(b, { source: "jira", key: "WIN-4", site: "s", title: "Verify", status: "Ready to test" });

  assert.equal(isTaskEligibleForAutoMerge(b, tSolo).eligible, false);

  b.autoMergePr = true;
  assert.deepEqual(isTaskEligibleForAutoMerge(b, tSolo), { eligible: true, reason: "dedicated worktree", blockingKeys: [] });
  assert.equal(isTaskEligibleForAutoMerge(b, tQa).eligible, false);

  const e1 = isTaskEligibleForAutoMerge(b, t1);
  assert.equal(e1.eligible, false);
  assert.deepEqual(e1.blockingKeys, ["WIN-2"]);

  const e2 = isTaskEligibleForAutoMerge(b, t2);
  assert.equal(e2.eligible, true);
  assert.equal(e2.reason, "last task sharing this worktree");

  t2.status = "cancelled";
  assert.equal(isTaskEligibleForAutoMerge(b, t1).eligible, true);
});

test("batch identifier helpers normalize, sequence, fallback, and prefix tab names", () => {
  assert.equal(normalizeBatchCode(" auth fix! "), "AUTH-FIX");
  assert.equal(normalizeBatchCode("very long identifier name"), "VERY-LONG-ID");
  assert.equal(nextBatchCode([]), "P1");
  assert.equal(nextBatchCode([{ code: "P1" }, { code: "PERMS" }, { code: "P4" }]), "P5");

  const b = createBatch({ id: "b_abc123", code: "perms", title: "Permissions" });
  assert.equal(b.code, "PERMS");
  assert.equal(batchCode(b), "PERMS");
  assert.equal(formatBatchTabName(b, "WIN-3730"), "[PERMS] WIN-3730");
  assert.equal(formatBatchTabName(b, "[PERMS] WIN-3730"), "[PERMS] WIN-3730");
  assert.equal(formatBatchTabName(b, "very-long-task-title-that-exceeds-limit", 24).length, 24);

  assert.equal(batchCode({ id: "b_xyz9" }), "P-YZ9");
});

test("archive, unarchive, delete eligibility, index metadata, and sidebar ordering", () => {
  const staging = createBatch({ id: "b_stg", title: "Staging", isStaging: true });
  const draft = createBatch({ id: "b_drf", title: "Draft" });
  const running = createBatch({ id: "b_run", title: "Running" });
  running.status = "running";
  const doneActive = createBatch({ id: "b_done1", title: "Done Active" });
  doneActive.status = "done";
  const doneArchived = createBatch({ id: "b_done2", title: "Done Archived" });
  doneArchived.status = "done";

  assert.equal(archiveBatch(draft, "2026-01-01T00:00:00.000Z"), false);
  assert.equal(archiveBatch(running, "2026-01-01T00:00:00.000Z"), false);
  assert.equal(canArchiveBatch(draft), false);
  assert.equal(canArchiveBatch(doneActive), true);
  assert.equal(canUnarchiveBatch(doneActive), false);

  assert.equal(canDeleteBatch(staging), false);
  assert.equal(canDeleteBatch(draft), true);
  assert.equal(canDeleteBatch(running), false);
  assert.equal(canDeleteBatch(doneActive), true);

  assert.equal(archiveBatch(doneArchived, "2026-02-01T12:00:00.000Z"), true);
  assert.equal(isBatchArchived(doneArchived), true);
  assert.equal(doneArchived.archivedAt, "2026-02-01T12:00:00.000Z");
  assert.equal(canArchiveBatch(doneArchived), false);
  assert.equal(canUnarchiveBatch(doneArchived), true);
  assert.equal(canDeleteBatch(doneArchived), true);

  const entry = batchIndexEntry(doneArchived);
  assert.equal(entry.archived, true);
  assert.equal(entry.archivedAt, "2026-02-01T12:00:00.000Z");

  const sorted = sortBatchesForSidebar([doneArchived, draft, doneActive, running]);
  assert.deepEqual(sorted.map((b) => b.id), ["b_run", "b_drf", "b_done1", "b_done2"]);

  assert.equal(unarchiveBatch(doneArchived, "2026-02-02T12:00:00.000Z"), true);
  assert.equal(isBatchArchived(doneArchived), false);
  assert.equal(doneArchived.archivedAt, null);
  assert.equal(canArchiveBatch(doneArchived), true);
  assert.equal(canUnarchiveBatch(doneArchived), false);
  assert.equal(unarchiveBatch(doneArchived), false);
});

test("formatBatchTimeRange formats local start and end times and index stores timestamps", () => {
  const draft = createBatch({ id: "b_t0", title: "Draft" });
  assert.deepEqual(formatBatchTimeRange(draft), { short: "", full: "" });

  const s1 = new Date(2026, 11, 29, 14, 12, 5).toISOString();
  const eSame = new Date(2026, 11, 29, 16, 28, 42).toISOString();
  const eNext = new Date(2026, 11, 30, 1, 5, 9).toISOString();

  const running = createBatch({ id: "b_t1", title: "Running" });
  running.startedAt = s1;
  assert.deepEqual(formatBatchTimeRange(running), {
    short: "Started 29/12 14:12",
    full: "Started: 2026-12-29 14:12:05",
  });

  const doneSame = createBatch({ id: "b_t2", title: "Done Same Day" });
  doneSame.startedAt = s1;
  doneSame.completedAt = eSame;
  assert.deepEqual(formatBatchTimeRange(doneSame), {
    short: "29/12 14:12 → 16:28",
    full: "Started: 2026-12-29 14:12:05\nEnded: 2026-12-29 16:28:42",
  });

  const doneCross = createBatch({ id: "b_t3", title: "Done Next Day" });
  doneCross.startedAt = s1;
  doneCross.completedAt = eNext;
  assert.deepEqual(formatBatchTimeRange(doneCross), {
    short: "29/12 14:12 → 30/12 01:05",
    full: "Started: 2026-12-29 14:12:05\nEnded: 2026-12-30 01:05:09",
  });

  const entry = batchIndexEntry(doneSame);
  assert.equal(entry.startedAt, s1);
  assert.equal(entry.completedAt, eSame);
});
