import test from "node:test";
import assert from "node:assert/strict";
import { buildOrchestratorBrief, approveWaveGate, clearStepDecision, resolveAgentRunArgv } from "../mods/sprint-pilot/orchestrator-model.js";

test("buildOrchestratorBrief documents guardrails, bridge CLI, autonomous conflicts, and wave gates", () => {
  const plan = {
    planId: "sprint-proj",
    title: "PROJ — Sprint 42",
    strategyMode: "fast",
    workItems: {
      "jira:PROJ-1": { id: "jira:PROJ-1", jira: { key: "PROJ-1" }, title: "Fix rounding" },
    },
    waves: [
      {
        id: "wave-1",
        name: "Wave 1",
        gate: { pauseAfter: true, approved: false },
        tracks: [
          {
            id: "tr-1",
            repoRemote: "github.com/example/billing-api",
            branch: "agent/PROJ-1",
            baseBranch: "main",
            status: "pending",
            handoffNotes: "Test reproduced on split tax",
            steps: [{ id: "step-1", workItemId: "jira:PROJ-1", mode: "sdd-flow", status: "pending", nextPrompt: "Fix floor rounding" }],
          },
        ],
      },
    ],
  };

  const brief = buildOrchestratorBrief({
    plan: {
      ...plan,
      waves: [{
        ...plan.waves[0],
        tracks: [{ ...plan.waves[0].tracks[0], machine: "linux-dev" }],
      }],
    },
    checkpointPath: "C:/plans/sprint-proj.json",
    bindingPath: "C:/bindings/sprint-proj.json",
    bridgeClientPath: "C:/mods/sprint-pilot/bridge-client.mjs",
    repoCatalog: [{ repoRemote: "github.com/example/billing-api", localPath: "D:/MyProjects/billing-api", osRequirement: "any", stack: ".NET", machinePaths: { "linux-dev": "/home/dev/billing-api" } }],
    machines: [{ id: "linux-dev", os: "linux", online: true, excluded: false, workingAgents: 0, limit: 3 }],
    executionConfig: { defaultAgent: "codex", executionModel: "gpt-5", allowedAgents: ["codex", "claude"] },
  });

  assert.match(brief, /C:\/plans\/sprint-proj\.json/);
  assert.match(brief, /C:\/bindings\/sprint-proj\.json/);
  assert.match(brief, /bridge-client\.mjs/);
  assert.match(brief, /--on "<machine>"/);
  assert.match(brief, /linux-dev/);
  assert.match(brief, /gpt-5/);
  assert.match(brief, /NEVER run raw `git worktree add`/);
  assert.match(brief, /Resolve git merge or rebase conflicts \*\*autonomously\*\*/);
  assert.match(brief, /NEVER transition Jira issues directly/);
  assert.match(brief, /Wave Gate: PAUSE AFTER WAVE/);
  assert.match(brief, /D:\/MyProjects\/billing-api/);
  assert.match(brief, /Test reproduced on split tax/);
  assert.match(brief, /Fix floor rounding/);
});

test("approveWaveGate and clearStepDecision update plan immutably", () => {
  const plan = {
    waves: [{
      id: "wave-1",
      gate: { pauseAfter: true, approved: false },
      tracks: [{
        id: "tr-1",
        steps: [{ id: "step-1", status: "needs_input", needsDecision: "Round half up or down?" }],
      }],
    }],
  };

  const approved = approveWaveGate(plan, "wave-1");
  assert.equal(plan.waves[0].gate.approved, false);
  assert.equal(approved.waves[0].gate.approved, true);

  const cleared = clearStepDecision(approved, "step-1");
  assert.equal(cleared.waves[0].tracks[0].steps[0].needsDecision, null);
  assert.equal(cleared.waves[0].tracks[0].steps[0].status, "pending");
});

test("resolveAgentRunArgv reads .run from knownAgents() items and falls back cleanly", () => {
  const list = [
    { key: "claude", name: "Claude Code", run: ["claude", "--model", "opus"], installed: true },
    { key: "codex", name: "Codex", run: ["codex"], installed: true },
  ];
  assert.deepEqual(resolveAgentRunArgv(list, "codex"), { matchedKey: "codex", argv: ["codex"] });
  assert.deepEqual(resolveAgentRunArgv(list, "claude"), { matchedKey: "claude", argv: ["claude", "--model", "opus"] });
  assert.deepEqual(resolveAgentRunArgv([], "agy"), { matchedKey: "agy", argv: ["agy"] });
});
