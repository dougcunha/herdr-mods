import test from "node:test";
import assert from "node:assert/strict";
import { createBatch, addTaskToBatch } from "../mods/pilot/model.js";
import { skillParams, inspectSkills, linkSkills, orchestratorSkills } from "../mods/pilot/skill-launch.js";
import { planChoices, selectOnlySkill, codexRewriteFor } from "../mods/pilot/skill-check-model.js";
import { buildContinuationPrompt } from "../mods/pilot/fallback-model.js";
import { buildOrchestratorBrief } from "../mods/pilot/orchestrator-model.js";
import { buildChecklistDialogProps } from "../mods/pilot/jira-picker-model.js";
import { parseCliArgs } from "../mods/pilot/bridge-client.mjs";

const item = { name: "sdd-triar", status: "in_catalog", bundles: [{ name: "sdd", missingCount: 3 }] };
const fakeService = (calls) => ({
  version: 1,
  alive: () => true,
  inspect: async () => ({ available: true, items: [item], knownSkills: ["sdd-triar"] }),
  ensure: async (req) => { calls.push(req); return { ok: true }; },
});
const query = { prompt: "/sdd-triar --jira A-1", agent: "codex", target: "worktree", project: "D:/r", projected: true };

test("launch keeps the saved skill choice and links it", async (t) => {
  const calls = [];
  globalThis.skillBundles = fakeService(calls);
  t.after(() => { delete globalThis.skillBundles; });
  const first = await inspectSkills(query);
  assert.deepEqual(first.items[0].selectedBundles, ["sdd"]);
  const choices = planChoices(selectOnlySkill(first, "sdd-triar"));
  const plan = await inspectSkills({ ...query, choices });
  assert.equal(await linkSkills(plan, { target: "worktree", project: "D:/wt" }), "");
  assert.deepEqual(calls[0].skills, ["sdd-triar"]);
  assert.deepEqual(calls[0].bundles, []);
  assert.equal(codexRewriteFor(query.prompt, "codex", plan).text, "$sdd-triar --jira A-1");
});

test("skill parameters follow the worktree mode", () => {
  const b = createBatch({ title: "Draft" });
  const a = addTaskToBatch(b, { title: "A", repoPath: "D:/r/a" });
  const s = addTaskToBatch(b, { title: "B", worktreeMode: "share", shareWithTaskId: a.id });
  const e = addTaskToBatch(b, { title: "C", worktreeMode: "existing", existingSpaceId: "s1" });
  assert.equal(skillParams(a, b).target, "worktree");
  assert.equal(skillParams(s, b).project, "D:/r/a");
  assert.equal(skillParams(s, b).target, "space");
  assert.equal(skillParams(e, b, [], () => "D:/open").project, "D:/open");
});

test("fallback keeps the command at a line start, so codex gets the $ prefix", () => {
  const prompt = buildContinuationPrompt({ task: { title: "T", command: { text: "/sdd-triar --jira A-1" } } });
  assert.match(codexRewriteFor(prompt, "codex", null).text, /\n\$sdd-triar --jira A-1/);
});

test("orchestrator brief uses $ for a codex task and keeps the stored command", () => {
  const b = createBatch({ title: "Draft" });
  const task = addTaskToBatch(b, { source: "jira", key: "A-1", title: "T" }, { provider: "codex", preset: "sdd", sddCommandTemplate: "/sdd-triar --jira {key} --modo auto" });
  const brief = buildOrchestratorBrief({ batch: b, batchFilePath: "b.json", bridgeClientPath: "c.mjs" });
  assert.match(brief, /Command: `\$sdd-triar --jira A-1/);
  assert.match(task.command.text, /^\/sdd-triar/);
});

test("checklist dialog props carry the checkout and the machine", () => {
  const task = { source: "jira", key: "A-1", issueMeta: { site: "x.atlassian.net" }, machine: "linux" };
  assert.deepEqual(buildChecklistDialogProps(task, { repoMain: "/srv/r" }).repo, { main: "/srv/r", on: "linux" });
  assert.equal(buildChecklistDialogProps(task).repo, null);
  assert.equal(buildChecklistDialogProps({ source: "github", key: "#1" }), null);
});

test("orchestrator gets the skill flags of a new worktree, and the bridge reads them", async (t) => {
  globalThis.skillBundles = fakeService([]);
  t.after(() => { delete globalThis.skillBundles; });
  const b = createBatch({ title: "Draft" });
  const a = addTaskToBatch(b, { source: "jira", key: "A-1", title: "T", repoPath: "D:/r" }, { preset: "sdd", sddCommandTemplate: "/sdd-triar --jira {key} --modo auto" });
  const { flags } = await orchestratorSkills(b);
  assert.equal(flags[a.id], '--bundles "sdd"');
  assert.match(buildOrchestratorBrief({ batch: b, batchFilePath: "b", bridgeClientPath: "c", skillFlags: flags }), /Extra skills: add `--bundles "sdd"`/);
  const { req } = parseCliArgs(["create", "--repo", "D:/r", "--branch", "x", "--bundles", "sdd", "--skill-repos", "a=o/r"]);
  assert.deepEqual(req.bundles, ["sdd"]);
  assert.deepEqual(req.repos, { a: "o/r" });
});

test("a saved choice wins over the default of a new check", async (t) => {
  globalThis.skillBundles = fakeService([]);
  t.after(() => { delete globalThis.skillBundles; });
  const plan = await inspectSkills({ ...query, choices: { items: [{ name: "sdd-triar", action: "skip" }] } });
  assert.equal(plan.items[0].action, "skip");
});
