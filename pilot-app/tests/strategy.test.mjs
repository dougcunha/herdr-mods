import test from "node:test";
import assert from "node:assert/strict";
import { createBatch, addTaskToBatch, normalizeBatchTitle } from "../mods/pilot/model.js";
import {
  buildStrategyPayload, buildStrategyPrompt, matchCatalogRepo,
  extractJsonProposal, validateProposal, computeStrategyDiff, applyChangesToBatch,
  strategyGaps, describeGaps,
} from "../mods/pilot/strategy-model.js";

test("AI Strategy preserves lockedFields, rejects disallowed providers, and builds diff", () => {
  const b = createBatch({ title: "Draft" });
  const t1 = addTaskToBatch(b, { source: "jira", key: "WIN-1", site: "s", title: "API change", lockedFields: ["command"] });
  const initialCmd = t1.command.text;
  const t2 = addTaskToBatch(b, { source: "jira", key: "WIN-2", site: "s", title: "UI change" });

  const raw = '```json\n' + JSON.stringify({
    summary: "Run API first, then UI",
    tasks: [
      { id: t1.id, waveIndex: 1, provider: "codex", command: "SHOULD BE IGNORED", reason: "Backend specialist" },
      { id: t2.id, waveIndex: 2, provider: "disallowed-bot", worktreeMode: "share", shareWithTaskId: t1.id, reason: "Needs API" },
    ],
  }) + '\n```';

  const parsed = extractJsonProposal(raw);
  const res = validateProposal(b, parsed, { allowedProviders: ["claude", "codex"] });
  assert.equal(res.ok, true);
  assert.equal(res.warnings.length, 1);

  const diff = computeStrategyDiff(b, res.changes);
  assert.equal(diff.length, 2);
  assert.equal(diff[0].fields.some((f) => f.field === "command"), false);
  assert.equal(diff[0].fields.some((f) => f.field === "provider" && f.to === "codex"), true);

  applyChangesToBatch(b, res.changes);
  assert.equal(t1.agent.provider, "codex");
  assert.equal(t1.command.text, initialCmd);
  assert.notEqual(t1.command.text, "SHOULD BE IGNORED");
  assert.equal(t2.worktree.mode, "share");
  assert.equal(t2.worktree.shareWithTaskId, t1.id);
  assert.equal(b.waves.length, 2);
});

test("AI Strategy rejects circular shareWithTaskId proposals", () => {
  const b = createBatch({ title: "Draft" });
  const t1 = addTaskToBatch(b, { source: "jira", key: "A-1", site: "s", title: "A" });
  const t2 = addTaskToBatch(b, { source: "jira", key: "A-2", site: "s", title: "B" });

  const res = validateProposal(b, {
    tasks: [
      { id: t1.id, worktreeMode: "share", shareWithTaskId: t2.id },
      { id: t2.id, worktreeMode: "share", shareWithTaskId: t1.id },
    ],
  });
  assert.equal(res.ok, false);
  assert.match(res.error, /circular/i);
});

test("AI Strategy payload, prompt, repo resolution, QA status, and hotfix routing", () => {
  const b = createBatch({ title: "Smart Batch" });
  const tQa = addTaskToBatch(b, {
    source: "jira",
    key: "WIN-1",
    site: "colibri.atlassian.net",
    title: "[DConnect] Verify dashboard permissions",
    status: "Ready to test",
    components: ["DConnect"],
  });
  const tBug = addTaskToBatch(b, {
    source: "jira",
    key: "WIN-2",
    site: "colibri.atlassian.net",
    title: "[PIS] Crash on empty token",
    issueType: "Emergency",
    status: "Ready to start",
  });
  // Override preset/kind to ensure AI Strategy proposal applies them
  tQa.kind = "impl";
  tQa.command.preset = "sdd";
  tBug.command.preset = "sdd";

  const repoCatalog = [
    { name: "dconnect", localPath: "D:/Projetos/dconnect", repoRemote: "github.com/acme/dconnect", machine: "local" },
    { name: "pis", localPath: "D:/Projetos/pis", repoRemote: "", machine: "linux-dev" },
  ];

  const payload = buildStrategyPayload({
    batch: b,
    repoCatalog,
    machines: [],
    allowedProviders: ["claude", "codex"],
    mode: "fast",
    sddCommandTemplate: "/sdd-triar --jira {key} --modo auto",
    hotfixCommandTemplate: "/sdd-hotfix {key}",
    qaCommandTemplate: "/colibri-testar-tarefa {key}",
  });
  assert.equal(payload.repos[0].localPath, "D:/Projetos/dconnect");
  assert.equal(payload.sddCommandTemplate, "/sdd-triar --jira {key} --modo auto");
  assert.equal(payload.hotfixCommandTemplate, "/sdd-hotfix {key}");
  assert.equal(payload.qaCommandTemplate, "/colibri-testar-tarefa {key}");
  assert.equal(payload.tasks[0].issueMeta.status, "Ready to test");
  assert.deepEqual(payload.tasks[0].issueMeta.components, ["DConnect"]);

  const genericPrompt = buildStrategyPrompt({
    mode: "fast",
    contextFile: "C:/tmp/ctx.json",
    outputFile: "C:/tmp/out.json",
  });
  assert.doesNotMatch(genericPrompt, /DConnect/);
  assert.doesNotMatch(genericPrompt, /Ok p\/ teste/);
  assert.doesNotMatch(genericPrompt, /sdd-triar/);
  assert.doesNotMatch(genericPrompt, /sdd-hotfix/);
  assert.doesNotMatch(genericPrompt, /Team \/ Workspace Strategy Rules/);

  const prompt = buildStrategyPrompt({
    mode: "fast",
    contextFile: "C:/tmp/ctx.json",
    outputFile: "C:/tmp/out.json",
    sddCommandTemplate: "/sdd-triar --jira {key} --modo auto",
    hotfixCommandTemplate: "/sdd-hotfix {key}",
    qaCommandTemplate: "/colibri-testar-tarefa {key}",
    strategyInstructions: "Infer Colibri repos from [DConnect].",
  });
  assert.match(prompt, /Repository discovery/);
  assert.match(prompt, /Ready to test/);
  assert.match(prompt, /\/sdd-triar --jira \{key\} --modo auto/);
  assert.match(prompt, /\/colibri-testar-tarefa \{key\}/);
  assert.match(prompt, /\/sdd-hotfix \{key\}/);
  assert.match(prompt, /Team \/ Workspace Strategy Rules:/);
  assert.match(prompt, /Infer Colibri repos from \[DConnect\]\./);

  assert.equal(matchCatalogRepo({ repoName: "dconnect" }, repoCatalog)?.localPath, "D:/Projetos/dconnect");

  const res = validateProposal(b, {
    summary: "Mapped repos, QA task, and emergency hotfix",
    tasks: [
      { id: tQa.id, repoName: "dconnect", kind: "qa", preset: "qa", command: "/colibri-testar-tarefa WIN-1", reason: "Jira Ready to test" },
      { id: tBug.id, repoPath: "D:/Projetos/pis", preset: "hotfix", command: "/sdd-hotfix WIN-2", reason: "Emergency bug" },
    ],
  }, { allowedProviders: ["claude", "codex"], repoCatalog });

  assert.equal(res.ok, true);
  applyChangesToBatch(b, res.changes);
  assert.equal(tQa.repoPath, "D:/Projetos/dconnect");
  assert.equal(tQa.repoRemote, "github.com/acme/dconnect");
  assert.equal(tQa.kind, "qa");
  assert.equal(tQa.command.preset, "qa");
  assert.equal(tQa.command.text, "/colibri-testar-tarefa WIN-1");

  assert.equal(tBug.repoPath, "D:/Projetos/pis");
  assert.equal(tBug.machine, "linux-dev");
  assert.equal(tBug.kind, "impl");
  assert.equal(tBug.command.preset, "hotfix");
  assert.equal(tBug.command.text, "/sdd-hotfix WIN-2");

  const diff = computeStrategyDiff(b, res.changes);
  assert.equal(diff.length, 2);
});

test("AI Strategy suggests batchCode when unlocked and ignores it when locked", () => {
  const b = createBatch({ code: "P1", title: "Permissions Sprint" });
  const t1 = addTaskToBatch(b, { source: "jira", key: "WIN-1", site: "s", title: "Fix perms" });

  const payload = buildStrategyPayload({ batch: b });
  assert.equal(payload.batchCode, "P1");
  assert.equal(payload.batchCodeLocked, false);

  const prompt = buildStrategyPrompt({ mode: "fast", contextFile: "c.json", outputFile: "o.json" });
  assert.match(prompt, /"batchCode": "SHORT-ID"/);

  const res = validateProposal(b, {
    summary: "Named batch PERMS",
    batchCode: "perms",
    tasks: [{ id: t1.id, reason: "ok" }],
  });
  assert.equal(res.ok, true);
  assert.equal(res.batchCode, "PERMS");

  applyChangesToBatch(b, res.changes, { batchCode: res.batchCode });
  assert.equal(b.code, "PERMS");

  b.codeLocked = true;
  const lockedRes = validateProposal(b, { batchCode: "OTHER", tasks: [] });
  assert.equal(lockedRes.batchCode, "");
  applyChangesToBatch(b, [], { batchCode: "OTHER" });
  assert.equal(b.code, "PERMS");
});

test("AI Strategy replaces an automatic title and keeps a title that the person typed", () => {
  const b = createBatch({ title: "Staging", isStaging: true });
  assert.equal(b.titleLocked, false);
  assert.equal(buildStrategyPayload({ batch: b }).batchTitleLocked, false);
  assert.match(buildStrategyPrompt({ mode: "fast", contextFile: "c.json", outputFile: "o.json" }), /"batchTitle": "Short title"/);

  const res = validateProposal(b, { batchTitle: "  Permission cache\n and   export ", tasks: [] });
  assert.equal(res.batchTitle, "Permission cache and export");
  applyChangesToBatch(b, res.changes, { batchTitle: res.batchTitle });
  assert.equal(b.title, "Permission cache and export");
  assert.equal(b.titleLocked, false, "the next strategy can suggest another title");
  assert.equal(validateProposal(b, { batchTitle: b.title, tasks: [] }).batchTitle, "", "the same title is no change");

  b.title = "My title";
  b.titleLocked = true;
  assert.equal(validateProposal(b, { batchTitle: "Other", tasks: [] }).batchTitle, "");
  applyChangesToBatch(b, [], { batchTitle: "Other" });
  assert.equal(b.title, "My title");
});

test("a proposal without a title, or with an empty one, keeps the title", () => {
  const b = createBatch({ title: "Staging" });
  for (const batchTitle of [undefined, "", "   ", 7]) assert.equal(validateProposal(b, { batchTitle, tasks: [] }).batchTitle, "");
  applyChangesToBatch(b, [], {});
  assert.equal(b.title, "Staging");
  assert.equal(normalizeBatchTitle("x".repeat(80)).length, 60);
});

const catalog = [{ name: "api", repoRemote: "github.com/acme/api", localPath: "D:/r/api", machinePaths: {} }];
const ready = () => {
  const b = createBatch({ title: "Draft" });
  const t = addTaskToBatch(b, { title: "Task", repoPath: "D:/r/api" });
  return { b, t };
};
const missing = (b) => strategyGaps(b, catalog).flatMap((g) => g.missing);

test("start gate accepts a complete task with default model and effort", () => {
  const { b, t } = ready();
  assert.equal(t.agent.model, "");
  assert.equal(t.agent.effort, "");
  assert.deepEqual(strategyGaps(b, catalog), []);
});

test("start gate names each empty field of a new worktree", () => {
  const { b, t } = ready();
  t.repoPath = "";
  t.worktree.branch = " ";
  t.agent.provider = "";
  t.command.text = "  ";
  assert.deepEqual(missing(b), ["repository", "branch", "agent", "command"]);
});

test("start gate needs a checkout on the target machine", () => {
  const { b, t } = ready();
  t.repoPath = "";
  t.repoRemote = "github.com/acme/api";
  assert.deepEqual(missing(b), []);
  t.machine = "linux";
  assert.deepEqual(missing(b), ["repository checkout on linux"]);
  t.machine = "local";
  t.repoRemote = "github.com/acme/unknown";
  assert.deepEqual(missing(b), ["repository checkout on this machine"]);
});

test("start gate does not ask existing and shared worktrees for a repository", () => {
  const { b, t } = ready();
  const other = addTaskToBatch(b, { title: "Other", worktreeMode: "share" });
  assert.deepEqual(missing(b), ["shared task"]);
  other.worktree.shareWithTaskId = "gone";
  assert.deepEqual(missing(b), ["shared task"]);
  other.worktree.shareWithTaskId = t.id;
  assert.deepEqual(missing(b), []);
  t.worktree.mode = "share";
  t.worktree.shareWithTaskId = other.id;
  assert.deepEqual(missing(b), ["shared task", "shared task"]);
  t.worktree.mode = "existing";
  assert.deepEqual(missing(b), ["open space"]);
  t.worktree.existingSpaceId = "s1";
  assert.deepEqual(missing(b), []);
  assert.deepEqual(strategyGaps(b, catalog, ["s1"]), []);
  assert.equal(strategyGaps(b, catalog, ["s2"])[0].missing[0], "open space");
  t.worktree.existingSpaceId = "";
  t.worktree.existingPath = "D:/r/api";
  assert.deepEqual(strategyGaps(b, catalog, []), []);
});

test("one incomplete task blocks the batch and the text stays short", () => {
  const { b } = ready();
  for (const n of [1, 2, 3, 4]) addTaskToBatch(b, { title: `Empty ${n}` });
  const gaps = strategyGaps(b, catalog);
  assert.equal(gaps.length, 4);
  assert.match(describeGaps(gaps), /^Empty 1: repository\n[\s\S]*and 1 more$/);
});
