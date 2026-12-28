import test from "node:test";
import assert from "node:assert/strict";
import { correlateEvidence, detectDrift, matchTransition, buildNeedsYou } from "../mods/sprint-pilot/drift.js";
import { resolveProjectStatusMapping } from "../mods/sprint-pilot/model.js";

const makeItem = (key, { status = "To Do", statusCategory = "new", reopened = false, commentAt = null } = {}) => ({
  id: `jira:${key}`,
  kind: "jira",
  title: `Task ${key}`,
  priority: "high",
  status,
  statusCategory,
  url: `https://example.atlassian.net/browse/${key}`,
  jira: {
    site: "example.atlassian.net",
    project: "PROJ",
    key,
    reopened,
    lastOtherCommentAt: commentAt,
    lastOtherCommentAuthor: commentAt ? "Reviewer" : null,
    lastOtherCommentSnippet: commentAt ? "Please double check" : null,
  },
  handled: false,
});

test("correlateEvidence matches branches, agents, prs, and commits by issue key", () => {
  const items = [makeItem("PROJ-10"), makeItem("PROJ-20")];
  const map = correlateEvidence(items, {
    branches: [{ branch: "agent/PROJ-10-fix", worktree: true }],
    agents: [{ address: "t5", status: "working", branch: "agent/PROJ-10-fix" }],
    prs: [{ number: 7, headRefName: "feat/PROJ-20-api", title: "API change", isDraft: false, state: "OPEN" }],
    commits: [{ branch: "main", subject: "PROJ-10: fix edge case" }],
  });
  assert.equal(map.get("jira:PROJ-10").branches.length, 1);
  assert.equal(map.get("jira:PROJ-10").agents.length, 1);
  assert.equal(map.get("jira:PROJ-10").commits.length, 1);
  assert.equal(map.get("jira:PROJ-20").prs.length, 1);
});

test("detectDrift flags To Do -> In Progress and In Progress -> Ready to Test without false positives", () => {
  const mapping = resolveProjectStatusMapping("PROJ");
  const todo = makeItem("PROJ-10", { status: "To Do", statusCategory: "new" });
  const driftStart = detectDrift(todo, {
    branches: [{ branch: "agent/PROJ-10-fix", worktree: true }],
    agents: [],
    prs: [],
    commits: [],
  }, mapping);
  assert.equal(driftStart?.kind, "should_start");
  assert.equal(driftStart?.suggestedStatus, "In Progress");

  const inProg = makeItem("PROJ-11", { status: "In Progress", statusCategory: "indeterminate" });
  const driftReady = detectDrift(inProg, {
    branches: [],
    agents: [{ address: "t8", status: "done", branch: "agent/PROJ-11" }],
    prs: [{ number: 12, isDraft: false, state: "OPEN" }],
    commits: [{ hash: "abc" }],
  }, mapping);
  assert.equal(driftReady?.kind, "ready_for_test");
  assert.equal(driftReady?.suggestedStatus, "Ready to Test");

  // Already in Ready to Test -> no drift.
  const alreadyReady = makeItem("PROJ-12", { status: "Ready to Test", statusCategory: "indeterminate" });
  assert.equal(detectDrift(alreadyReady, {
    branches: [],
    agents: [{ address: "t9", status: "done" }],
    prs: [{ number: 13, isDraft: false, state: "OPEN" }],
    commits: [{ hash: "def" }],
  }, mapping), null);

  // Draft PR alone on In Progress -> no drift.
  assert.equal(detectDrift(inProg, {
    branches: [],
    agents: [],
    prs: [{ number: 14, isDraft: true, state: "OPEN" }],
    commits: [],
  }, mapping), null);
});

test("detectDrift treats subtasks without Ready to Test: ignores open PR, suggests Done on merged PR or done agent + commits", () => {
  const mapping = resolveProjectStatusMapping("PROJ");
  const sub = makeItem("WIN-3716", { status: "In Progress", statusCategory: "indeterminate" });
  sub.jira.subtask = true;
  sub.jira.issueType = "Sub-task";

  // Open non-draft PR alone must NOT suggest Ready to Test for a subtask.
  assert.equal(detectDrift(sub, {
    branches: [],
    agents: [],
    prs: [{ number: 173, isDraft: false, state: "OPEN" }],
    commits: [],
  }, mapping), null);

  // Merged PR -> suggests Done with targetCategory "done".
  const dMerged = detectDrift(sub, {
    branches: [],
    agents: [],
    prs: [{ number: 173, isDraft: false, state: "MERGED" }],
    commits: [],
  }, mapping);
  assert.equal(dMerged?.kind, "subtask_done");
  assert.equal(dMerged?.suggestedStatus, "Done");
  assert.equal(dMerged?.targetCategory, "done");

  // Done agent + commits -> suggests Done.
  const dAgent = detectDrift(sub, {
    branches: [],
    agents: [{ address: "t4", status: "done", branch: "feat/WIN-3716" }],
    prs: [],
    commits: [{ hash: "1234abcd" }],
  }, mapping);
  assert.equal(dAgent?.kind, "subtask_done");
  assert.equal(dAgent?.targetCategory, "done");

  // Localized done status matched via targetCategory fallback.
  const localized = [
    { id: "10", name: "Back", to: "To Do", category: "new" },
    { id: "20", name: "Encerrar", to: "Finalizado", category: "done" },
  ];
  assert.equal(matchTransition(localized, { suggestedStatus: "Done", candidates: ["Done"], targetCategory: "done" })?.id, "20");
});

test("matchTransition picks exact target first, then candidate", () => {
  const trs = [
    { id: "1", name: "Start", to: "Em andamento" },
    { id: "2", name: "Review", to: "Code Review" },
    { id: "3", name: "Move to QA", to: "Ready to Test" },
  ];
  assert.equal(matchTransition(trs, { suggestedStatus: "Ready to Test", candidates: ["Code Review"] })?.id, "3");
  assert.equal(matchTransition(trs, { suggestedStatus: "Missing", candidates: ["Em andamento"] })?.id, "1");
  assert.equal(matchTransition(trs, { suggestedStatus: "Nope", candidates: ["Also Nope"] }), null);
});

test("buildNeedsYou sorts blocked > reopened > drift > pr_feedback > new_comment > agent_done", () => {
  const items = [
    makeItem("PROJ-1", { status: "To Do", statusCategory: "new", reopened: true, commentAt: "2026-12-28T10:00:00Z" }),
    makeItem("PROJ-2", { status: "In Progress", statusCategory: "indeterminate" }),
  ];
  const ev = new Map([
    ["jira:PROJ-1", { branches: [], agents: [{ address: "t1", status: "blocked" }], prs: [], commits: [] }],
    ["jira:PROJ-2", { branches: [], agents: [{ address: "t2", status: "done" }], prs: [{ number: 5, reviewDecision: "CHANGES_REQUESTED", mergeable: "MERGEABLE" }], commits: [] }],
  ]);
  const drift = new Map([
    ["jira:PROJ-1", { kind: "should_start", suggestedStatus: "In Progress", reason: "agent active" }],
  ]);
  const list = buildNeedsYou(items, ev, drift, null);
  assert.deepEqual(
    list.map((x) => x.kind),
    ["agent_blocked", "reopened", "status_drift", "pr_feedback", "new_comment", "agent_done"],
  );
});
