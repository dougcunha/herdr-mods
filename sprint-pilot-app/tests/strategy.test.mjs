import test from "node:test";
import assert from "node:assert/strict";
import {
  buildStrategyPayload,
  buildStrategyPrompt,
  extractJsonProposal,
  validateAndMergeProposal,
  computePlanDiff,
  formatElapsed,
  extractLiveActivityLine,
  buildStrategyProgressState,
  summarizeProposal,
} from "../mods/sprint-pilot/strategy-model.js";
import { buildDeterministicPlan, moveStepWave } from "../mods/sprint-pilot/planner.js";

const mkItem = (key, { priority = "medium", repo = "github.com/example/api", kind = "jira" } = {}) => ({
  id: `${kind}:${key}`,
  kind,
  title: `Task ${key}`,
  priority,
  priorityName: priority,
  status: "To Do",
  statusCategory: "new",
  repoHint: repo,
  jira: kind === "jira" ? { key, project: "PROJ", components: [], links: [], reopened: false } : null,
  slack: kind === "slack" ? { channelName: "#ops", author: "Sam", signal: "mention", preview: "check this", token: "SECRET_MUST_NOT_LEAK" } : null,
  scheduled: true,
});

test("buildStrategyPayload omits secrets and includes localPath only in deep mode", () => {
  const items = [mkItem("PROJ-1", { priority: "high" }), mkItem("s1", { kind: "slack" })];
  const plan = buildDeterministicPlan(items, new Map(), null, { project: "PROJ" });
  const catalog = [{ name: "api", repoRemote: "github.com/example/api", localPath: "D:/MyProjects/api" }];

  const fast = buildStrategyPayload({
    plan,
    workItems: items,
    repoCatalog: catalog,
    machines: [
      { id: "local", os: "windows", online: true, excluded: false, workingAgents: 1, limit: 4, repos: catalog },
      { id: "excl", os: "linux", online: true, excluded: true, workingAgents: 0, limit: 2, repos: catalog },
    ],
    mode: "fast",
  });
  assert.equal(fast.mode, "fast");
  assert.equal(fast.repositories[0].localPath, undefined);
  assert.equal(fast.machines.length, 1);
  assert.equal(fast.machines[0].id, "local");
  assert.equal(JSON.stringify(fast).includes("SECRET_MUST_NOT_LEAK"), false);

  const deep = buildStrategyPayload({ plan, workItems: items, repoCatalog: catalog, mode: "deep" });
  assert.equal(deep.mode, "deep");
  assert.equal(deep.repositories[0].localPath, "D:/MyProjects/api");

  const prompt = buildStrategyPrompt({ mode: "deep", contextFile: "/tmp/ctx.json", outputFile: "/tmp/out.json", repoPaths: ["D:/MyProjects/api"] });
  assert.match(prompt, /READ-ONLY/);
  assert.match(prompt, /D:\/MyProjects\/api/);
});

test("extractJsonProposal parses raw, fenced, and surrounded JSON objects", () => {
  assert.deepEqual(extractJsonProposal('{"waves":[]}'), { waves: [] });
  assert.deepEqual(extractJsonProposal('Result:\n```json\n{"waves":[{"name":"W1"}]}\n```\nDone'), { waves: [{ name: "W1" }] });
  assert.deepEqual(extractJsonProposal('Some text {"waves":[{"name":"W2"}]} trailing'), { waves: [{ name: "W2" }] });
  assert.equal(extractJsonProposal("not json at all"), null);
});

test("validateAndMergeProposal preserves Manual Pins, drops unknown IDs, retains omitted items, and computes diff", () => {
  const items = [
    mkItem("PROJ-1", { priority: "high" }),
    mkItem("PROJ-2", { priority: "low" }),
    mkItem("PROJ-3", { priority: "medium" }),
    mkItem("slk-1", { kind: "slack" }),
  ];
  let plan = buildDeterministicPlan(items, new Map(), null, { project: "PROJ" });
  // Pin PROJ-2 into Wave 1 (index 0)
  const step2Id = plan.waves.flatMap((w) => w.tracks).flatMap((t) => t.steps).find((s) => s.workItemId === "jira:PROJ-2").id;
  plan = moveStepWave(plan, step2Id, -1);

  // Proposal tries to move pinned PROJ-2 to Wave 2, adds unknown ID, omits PROJ-3, gives invalid sdd-flow to Slack item
  const proposal = {
    waves: [
      {
        name: "Wave 1",
        tracks: [
          { id: "tr-1", name: "Slack track", repoRemote: "github.com/example/api", rationale: "Quick ops fix", steps: [{ workItemId: "slack:slk-1", mode: "sdd-flow" }] },
        ],
      },
      {
        name: "Wave 2",
        tracks: [
          { id: "tr-2", name: "Ignored move", repoRemote: "github.com/example/api", steps: [{ workItemId: "jira:PROJ-2", mode: "plan" }, { workItemId: "jira:GHOST-99", mode: "work" }] },
          { id: "tr-3", name: "Moved P1", repoRemote: "github.com/example/api", steps: [{ workItemId: "jira:PROJ-1", mode: "investigate" }] },
        ],
      },
    ],
    warnings: ["Shared billing file"],
  };

  const res = validateAndMergeProposal(plan, proposal, { mode: "deep" });
  assert.equal(res.ok, true);
  assert.equal(res.proposedPlan.strategyMode, "deep");
  assert.ok(res.warnings.some((w) => w.includes("GHOST-99")));
  assert.ok(res.warnings.some((w) => w.includes("PROJ-3")));

  const findLoc = (p, itemId) => {
    for (const [wi, w] of p.waves.entries()) {
      for (const tr of w.tracks) {
        const s = tr.steps.find((x) => x.workItemId === itemId);
        if (s) return { wi, tr, s };
      }
    }
    return null;
  };

  // Pinned PROJ-2 stayed in Wave 1 with original mode
  const loc2 = findLoc(res.proposedPlan, "jira:PROJ-2");
  assert.equal(loc2.wi, 0);
  assert.equal(loc2.s.pinned, true);

  // Slack item rejected sdd-flow and kept non-Jira mode
  const locSlk = findLoc(res.proposedPlan, "slack:slk-1");
  assert.equal(locSlk.s.mode, "work");
  assert.equal(locSlk.tr.rationale, "Quick ops fix");

  // Omitted PROJ-3 was retained
  assert.ok(findLoc(res.proposedPlan, "jira:PROJ-3"));

  const diff = computePlanDiff(plan, res.proposedPlan);
  assert.equal(diff.pinnedPreservedCount, 1);
  assert.ok(diff.movedWave.some((m) => m.workItemId === "jira:PROJ-1"));
  assert.ok(diff.modeChanged.some((m) => m.workItemId === "jira:PROJ-1" && m.toMode === "investigate"));
  assert.equal(diff.hasChanges, true);
});

test("formatElapsed formats standard clock and compact strings", () => {
  assert.equal(formatElapsed(-500), "00:00");
  assert.equal(formatElapsed(42000), "00:42");
  assert.equal(formatElapsed(84000), "01:24");
  assert.equal(formatElapsed(3912000), "1:05:12");
  assert.equal(formatElapsed(42000, { compact: true }), "42s");
  assert.equal(formatElapsed(84000, { compact: true }), "1m 24s");
  assert.equal(formatElapsed(3912000, { compact: true }), "1h 05m");
});

test("extractLiveActivityLine strips ANSI codes, fences, and JSON punctuation", () => {
  const sample = [
    "\x1b[32mChecking overlap in billing-api/src/refund.ts\x1b[0m",
    "```json",
    "{",
    "  \"waves\": [",
    "  ]",
    "}",
    "```",
  ].join("\n");
  assert.equal(extractLiveActivityLine(sample), "Checking overlap in billing-api/src/refund.ts");
  assert.equal(extractLiveActivityLine("  \n{}\n[]\n```\n"), "");
});

test("buildStrategyProgressState progresses through deep/fast stages and ready state", () => {
  const base = {
    mode: "deep",
    status: "running",
    startedAt: 1000,
    itemCount: 6,
    repoCount: 2,
    repoNames: ["billing-api", "pos-client"],
    agentKey: "claude",
    model: "sonnet",
    hasOutputFile: false,
    hasStdout: false,
  };

  const packing = buildStrategyProgressState(base, 2500);
  assert.equal(packing.stages.length, 4);
  assert.equal(packing.stages[0].state, "active");
  assert.equal(packing.pct, 12);

  const inspecting = buildStrategyProgressState(base, 20000);
  assert.equal(inspecting.stages[0].state, "done");
  assert.equal(inspecting.stages[1].state, "active");
  assert.equal(inspecting.stages[1].note, "billing-api, pos-client");
  assert.ok(inspecting.pct >= 22 && inspecting.pct <= 60);

  const synthesizing = buildStrategyProgressState({ ...base, hasStdout: true }, 90000);
  assert.equal(synthesizing.stages[2].state, "active");
  assert.ok(synthesizing.pct >= 60 && synthesizing.pct <= 88);

  const validating = buildStrategyProgressState({ ...base, hasOutputFile: true }, 95000);
  assert.equal(validating.stages[3].state, "active");
  assert.equal(validating.pct, 92);

  const ready = buildStrategyProgressState({ ...base, status: "ready", endedAt: 100000, hasOutputFile: true }, 120000);
  assert.equal(ready.pct, 100);
  assert.ok(ready.stages.every((s) => s.state === "done"));
  assert.equal(ready.elapsedClock, "01:39");

  const fast = buildStrategyProgressState({ ...base, mode: "fast" }, 12000);
  assert.equal(fast.stages.length, 3);
  assert.equal(fast.stages[1].state, "active");
});

test("summarizeProposal formats concise wave/track/diff summary", () => {
  assert.equal(
    summarizeProposal({
      proposedPlan: { waves: [{ tracks: [{}, {}] }, { tracks: [{}] }] },
      diff: { movedWave: [{}, {}], modeChanged: [], pinnedPreservedCount: 1, hasChanges: true },
    }),
    "2 waves · 3 tracks · 2 wave changes · 1 pin preserved",
  );
  assert.equal(
    summarizeProposal({
      proposedPlan: { waves: [{ tracks: [{}] }] },
      diff: { movedWave: [], modeChanged: [], pinnedPreservedCount: 0, hasChanges: false },
    }),
    "1 wave · 1 track · no structural changes",
  );
});
