import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeMachineMismatch,
  classifyTrackHandover,
  applyPauseMetadata,
  buildRehydrationPlan,
} from "../mods/sprint-pilot/handover-model.js";
import { buildStepPrompt } from "../mods/sprint-pilot/planner.js";

test("analyzeMachineMismatch detects paused checkpoints and different machines", () => {
  const base = {
    updatedByMachine: "desktop-work",
    pausedAt: null,
    waves: [{ tracks: [{ status: "in_progress", steps: [{ status: "pending" }, { status: "done" }] }] }],
  };
  assert.equal(analyzeMachineMismatch(base, "desktop-work").isHandover, false);
  assert.equal(analyzeMachineMismatch(base, "laptop-home").isHandover, true);
  assert.equal(analyzeMachineMismatch({ ...base, pausedAt: "2026-12-28T12:00:00Z" }, "desktop-work").isHandover, true);
  assert.equal(analyzeMachineMismatch(base, "laptop-home").activeTrackCount, 1);
  assert.equal(analyzeMachineMismatch(base, "laptop-home").pendingStepCount, 1);
});

test("classifyTrackHandover covers ready, dirty, no_upstream, unpushed, missing, and error", () => {
  assert.equal(classifyTrackHandover({ exists: false }).state, "missing");
  assert.equal(classifyTrackHandover({ exists: true, error: "boom" }).state, "error");
  assert.equal(classifyTrackHandover({ exists: true, dirtyCount: 2, hasUpstream: true }).state, "dirty");
  assert.equal(classifyTrackHandover({ exists: true, dirtyCount: 0, hasUpstream: false }).state, "no_upstream");
  assert.equal(classifyTrackHandover({ exists: true, dirtyCount: 0, hasUpstream: true, aheadCount: 3 }).state, "unpushed");
  assert.equal(classifyTrackHandover({ exists: true, dirtyCount: 0, hasUpstream: true, aheadCount: 0 }).ready, true);
});

test("applyPauseMetadata stamps pause fields without mutating original plan", () => {
  const plan = {
    updatedByMachine: "desktop-work",
    pausedAt: null,
    waves: [{ tracks: [{ id: "tr-1", handoffNotes: "", steps: [{ id: "s-1", nextPrompt: null }] }] }],
  };
  const paused = applyPauseMetadata(plan, {
    machineId: "desktop-work",
    handoffNotesByTrack: { "tr-1": "Fix failing test" },
    nextPromptByStep: { "s-1": "Run npm test and push" },
    nowIso: "2026-12-28T15:00:00Z",
  });
  assert.equal(plan.pausedAt, null);
  assert.equal(paused.pausedAt, "2026-12-28T15:00:00Z");
  assert.equal(paused.waves[0].tracks[0].handoffNotes, "Fix failing test");
  assert.equal(paused.waves[0].tracks[0].steps[0].nextPrompt, "Run npm test and push");
});

test("buildRehydrationPlan identifies live, recreatable, and missing-repo tracks", () => {
  const plan = {
    workItems: {
      "jira:P-1": { jira: { key: "P-1" }, title: "One" },
      "jira:P-2": { jira: { key: "P-2" }, title: "Two" },
      "jira:P-3": { jira: { key: "P-3" }, title: "Three" },
    },
    waves: [{
      name: "Wave 1",
      tracks: [
        { id: "t1", name: "T1", repoRemote: "github.com/example/api", branch: "agent/P-1", status: "in_progress", steps: [{ id: "s1", workItemId: "jira:P-1", status: "pending" }] },
        { id: "t2", name: "T2", repoRemote: "github.com/example/web", branch: "agent/P-2", status: "in_progress", steps: [{ id: "s2", workItemId: "jira:P-2", status: "pending" }] },
        { id: "t3", name: "T3", repoRemote: "github.com/example/missing", branch: "agent/P-3", status: "pending", steps: [{ id: "s3", workItemId: "jira:P-3", status: "pending" }] },
      ],
    }],
  };
  const binding = { tracks: { t1: { spaceId: "s-live" } } };
  const catalog = [
    { repoRemote: "github.com/example/api", name: "api", localPath: "D:/MyProjects/api" },
    { repoRemote: "github.com/example/web", name: "web", localPath: "D:/MyProjects/web" },
  ];
  const out = buildRehydrationPlan(plan, binding, catalog, [{ id: "s-live" }]);
  assert.equal(out[0].alreadyBound, true);
  assert.equal(out[1].alreadyBound, false);
  assert.equal(out[1].missingRepo, false);
  assert.equal(out[1].localRepoPath, "D:/MyProjects/web");
  assert.equal(out[2].missingRepo, true);
});

test("buildStepPrompt includes nextPrompt and handoffNotes when present", () => {
  const wi = { id: "jira:P-1", kind: "jira", title: "Fix rounding", jira: { key: "P-1" } };
  assert.equal(buildStepPrompt({ mode: "sdd-flow" }, wi), "/sdd-triar --jira P-1 --modo auto");
  const resumed = buildStepPrompt(
    { mode: "sdd-flow", nextPrompt: "Continue fixing split tax test" },
    wi,
    { handoffNotes: "Test fails on 0.01 diff" },
  );
  assert.match(resumed, /Continue fixing split tax test/);
  assert.match(resumed, /Test fails on 0\.01 diff/);
});
