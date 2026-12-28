import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDeterministicPlan,
  moveStepWave,
  moveStepOrder,
  splitStepToNewTrack,
  mergeTrackInto,
  togglePin,
  setStepMode,
  toggleWaveGate,
  resetUnpinned,
  buildStepPrompt,
  suggestBranchName,
} from "../mods/sprint-pilot/planner.js";

const item = (key, { priority = "medium", priorityName = "Medium", reopened = false, repo = "github.com/example/api", parentKey = null, links = [] } = {}) => ({
  id: `jira:${key}`,
  kind: "jira",
  title: `Title for ${key}`,
  priority,
  priorityName,
  status: "To Do",
  statusCategory: "new",
  url: `https://example.atlassian.net/browse/${key}`,
  jira: { site: "example.atlassian.net", project: "PROJ", key, reopened, parentKey, links },
  repoHint: repo,
});

const stepWave = (plan, itemId) => {
  for (const [wi, w] of plan.waves.entries()) {
    for (const tr of w.tracks) {
      if (tr.steps.some((s) => s.workItemId === itemId)) return wi;
    }
  }
  return -1;
};

test("buildDeterministicPlan prioritizes reopened and high items, orders blockers, and guards cycles", () => {
  const items = [
    item("PROJ-1", { priority: "low", priorityName: "Low" }),
    item("PROJ-2", { priority: "high", priorityName: "High", links: [{ type: "blocks", key: "PROJ-3", done: false }] }),
    item("PROJ-3", { priority: "highest", priorityName: "Highest", links: [{ type: "blocked_by", key: "PROJ-2", done: false }] }),
    item("PROJ-4", { reopened: true, priority: "medium", priorityName: "Medium" }),
    // Cycle pair
    item("PROJ-5", { links: [{ type: "blocked_by", key: "PROJ-6", done: false }] }),
    item("PROJ-6", { links: [{ type: "blocked_by", key: "PROJ-5", done: false }] }),
  ];
  const plan = buildDeterministicPlan(items, new Map(), null, { project: "PROJ" });
  assert.equal(stepWave(plan, "jira:PROJ-4"), 0);
  assert.equal(stepWave(plan, "jira:PROJ-2"), 0);
  assert.ok(stepWave(plan, "jira:PROJ-3") > stepWave(plan, "jira:PROJ-2"));
  assert.ok(stepWave(plan, "jira:PROJ-1") >= 1);
  // Cycle must still place both items cleanly without crashing.
  assert.ok(stepWave(plan, "jira:PROJ-5") >= 0);
  assert.ok(stepWave(plan, "jira:PROJ-6") >= 0);
});

test("buildDeterministicPlan groups subtasks with same parent and repo into one Track", () => {
  const items = [
    item("PROJ-10", { priority: "high", priorityName: "High", parentKey: "PROJ-100", repo: "github.com/example/api" }),
    item("PROJ-11", { priority: "high", priorityName: "High", parentKey: "PROJ-100", repo: "github.com/example/api" }),
    item("PROJ-12", { priority: "high", priorityName: "High", parentKey: "PROJ-100", repo: "github.com/example/web" }),
  ];
  const plan = buildDeterministicPlan(items, new Map(), null, { project: "PROJ" });
  assert.equal(plan.waves[0].tracks.length, 2);
  const apiTrack = plan.waves[0].tracks.find((tr) => tr.repoRemote === "github.com/example/api");
  assert.equal(apiTrack.steps.length, 2);
});

test("buildDeterministicPlan binds items with active local branch to that Track branch", () => {
  const items = [item("PROJ-20", { priority: "high", priorityName: "High" })];
  const ev = new Map([
    ["jira:PROJ-20", { branches: [{ branch: "feat/PROJ-20-custom", worktree: true }], agents: [], prs: [], commits: [] }],
  ]);
  const plan = buildDeterministicPlan(items, ev, null, { project: "PROJ" });
  assert.equal(plan.waves[0].tracks[0].branch, "feat/PROJ-20-custom");
});

test("Manual Pins survive resetUnpinned and rebuilds", () => {
  const items = [
    item("PROJ-1", { priority: "low", priorityName: "Low" }),
    item("PROJ-2", { priority: "high", priorityName: "High" }),
  ];
  let plan = buildDeterministicPlan(items, new Map(), null, { project: "PROJ" });
  const lowStepId = plan.waves[1].tracks[0].steps[0].id;
  // Move low-priority item into Wave 1 (index 0) — automatically pins it.
  plan = moveStepWave(plan, lowStepId, -1);
  assert.equal(stepWave(plan, "jira:PROJ-1"), 0);

  const rebuilt = resetUnpinned(plan, items, new Map(), { project: "PROJ" });
  assert.equal(stepWave(rebuilt, "jira:PROJ-1"), 0);
});

test("split, reorder, merge, pin, mode, and wave gate helpers update plan cleanly", () => {
  const items = [
    item("PROJ-10", { priority: "high", priorityName: "High", parentKey: "PROJ-100", repo: "github.com/example/api" }),
    item("PROJ-11", { priority: "high", priorityName: "High", parentKey: "PROJ-100", repo: "github.com/example/api" }),
  ];
  let plan = buildDeterministicPlan(items, new Map(), null, { project: "PROJ" });
  const tr = plan.waves[0].tracks[0];
  const [s1, s2] = tr.steps;

  plan = moveStepOrder(plan, tr.id, s2.id, -1);
  assert.equal(plan.waves[0].tracks[0].steps[0].id, s2.id);

  plan = splitStepToNewTrack(plan, s1.id);
  assert.equal(plan.waves[0].tracks.length, 2);

  const [tA, tB] = plan.waves[0].tracks;
  plan = mergeTrackInto(plan, tB.id, tA.id);
  assert.equal(plan.waves[0].tracks.length, 1);
  assert.equal(plan.waves[0].tracks[0].steps.length, 2);

  plan = togglePin(plan, "wave", plan.waves[0].id);
  assert.equal(plan.waves[0].pinned, true);

  plan = toggleWaveGate(plan, plan.waves[0].id);
  assert.equal(plan.waves[0].gate.pauseAfter, true);

  plan = setStepMode(plan, s1.id, "sdd-hotfix");
  const updatedStep = plan.waves[0].tracks[0].steps.find((s) => s.id === s1.id);
  assert.equal(updatedStep.mode, "sdd-hotfix");
  assert.equal(updatedStep.prompt, "/sdd-hotfix PROJ-10");
});

test("buildStepPrompt and suggestBranchName match issues-app conventions", () => {
  const wi = item("PROJ-77");
  assert.equal(buildStepPrompt({ mode: "sdd-flow" }, wi), "/sdd-triar --jira PROJ-77 --modo auto");
  assert.equal(buildStepPrompt({ mode: "sdd-hotfix" }, wi), "/sdd-hotfix PROJ-77");
  assert.equal(buildStepPrompt({ mode: "custom", prompt: "Do X" }, wi), "Do X");
  assert.equal(suggestBranchName(wi, "sdd-flow"), "agent/PROJ-77-title-for-proj-77");
  assert.equal(suggestBranchName(wi, "sdd-hotfix"), "agent/hotfix-PROJ-77-title-for-proj-77");
});
