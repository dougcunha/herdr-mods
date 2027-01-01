import test from "node:test";
import assert from "node:assert/strict";
import { createBatch, rerunDraft, keepAgentLists } from "../mods/pilot/model.js";
import { buildOrchestratorBrief } from "../mods/pilot/orchestrator-model.js";
import { buildStructuredReport, formatReportMarkdown, normalizeLearnings, currentReport } from "../mods/pilot/report-model.js";

const brief = (batch, instructions, more = {}) => buildOrchestratorBrief({
  batch,
  batchFilePath: "C:/data/pilot/batches/b1.json",
  bridgeClientPath: "C:/mods/pilot/bridge-client.mjs",
  instructions,
  ...more,
});
const repo = { folder: "C:/cache/pilot/acme/rules", hasRemote: true, prefix: "" };

test("the brief names the instruction files, also when they do not exist yet", () => {
  const text = brief(createBatch({ code: "QA" }), repo);
  assert.match(text, /`C:\/cache\/pilot\/acme\/rules\/ORCHESTRATOR\.md`/);
  assert.match(text, /`C:\/cache\/pilot\/acme\/rules\/WORKER\.md`/);
  assert.match(text, /If a file does not exist, create it/);
  assert.doesNotMatch(text, /## Team \/ Workspace Playbook/);
  assert.doesNotMatch(brief(createBatch(), null), /## Learnings & Instruction Updates/);
});

test("the learning log and the manual improvement do not depend on the switch", () => {
  for (const selfImprovement of [false, true]) {
    const text = brief(createBatch({ selfImprovement }), repo);
    assert.match(text, /### Learning log \(always on\)/);
    assert.match(text, /ONLY when the user explicitly asks you to change your instructions/);
    assert.match(text, new RegExp(`The switch was \\*\\*${selfImprovement ? "ON" : "OFF"}\\*\\* at launch`));
    assert.match(text, /read `selfImprovement` in the Batch JSON again/);
  }
});

test("the reflection reads the other batches, asks 1 question per rule and stops after 8", () => {
  const text = brief(createBatch({ selfImprovement: true }), repo);
  assert.match(text, /other batch files in `C:\/data\/pilot\/batches`/);
  assert.match(text, /1 question per rule/);
  assert.match(text, /After each 8 rules.*There are still X learnings identified/);
  assert.match(text, /repository is PUBLIC/);
});

test("rules go through a fresh clone, and the user merges the PR", () => {
  const text = brief(createBatch({ code: "QA-WIN", autoMergePr: true }), { ...repo, prefix: "pilot/" });
  assert.match(text, /git clone --depth 1/);
  assert.match(text, /Edit `pilot\/ORCHESTRATOR\.md` or `pilot\/WORKER\.md`/);
  assert.match(text, /`pilot\/rules-qa-win-<topic>`/);
  assert.match(text, /The user merges this PR: do not merge it/);
  assert.match(text, /Never force-push/);
});

test("without a remote the files change in place, with no question about a PR", () => {
  const text = brief(createBatch(), { folder: "C:/data/pilot", hasRemote: false });
  assert.match(text, /Edit them directly in `C:\/data\/pilot`\. Do not ask about a PR/);
  assert.doesNotMatch(text, /git clone --depth 1/);
});

test("a playbook rule is stronger than the autonomy rules, but not than the guardrails", () => {
  const text = brief(createBatch(), repo, { playbook: "- Always ask before you delete a PRD." });
  assert.match(text, /take precedence over every default of this brief, including the autonomy rules/);
  assert.match(text, /Only the \*\*Mandatory Guardrails\*\* and the \*\*Narrow Escalation Boundary\*\* are stronger/);
  assert.match(text, /2 exceptions: a rule of the Team \/ Workspace Playbook that tells you to ask/);
});

test("a save keeps the lists that the agent wrote after the copy in memory was read", () => {
  const inMemory = { id: "b1", status: "done", decisions: [], learnings: [] };
  const onDisk = { id: "b1", status: "running", decisions: [{ id: "DEC-01" }], learnings: [{ id: "LRN-01" }] };
  const saved = keepAgentLists(inMemory, onDisk);
  assert.equal(saved.status, "done");
  assert.deepEqual(saved.decisions, onDisk.decisions);
  assert.deepEqual(saved.learnings, onDisk.learnings);
  assert.deepEqual(keepAgentLists({ decisions: [1] }, null), { decisions: [1] }, "a new batch has no file");
  assert.deepEqual(keepAgentLists({ learnings: [] }, { id: "old" }), { learnings: [] }, "a file from before this field");
});

test("a rerun copies the switch and starts with no learnings", () => {
  const source = createBatch({ selfImprovement: true });
  source.learnings = [{ summary: "x" }];
  const draft = rerunDraft(source, "R1");
  assert.equal(draft.selfImprovement, true);
  assert.deepEqual(draft.learnings, []);
  assert.equal(createBatch().selfImprovement, false);
});

test("learnings of the agent are normalized, and bad entries are left out", () => {
  const list = normalizeLearnings({ learnings: [null, "text", { summary: " " }, { summary: "Jira needs Story Points", status: "odd" }, { rule: "Ask first", status: "declined", type: "correction" }] });
  assert.deepEqual(list.map((l) => [l.id, l.type, l.status]), [["LRN-01", "correction", "logged"], ["LRN-02", "correction", "declined"]]);
  assert.deepEqual(normalizeLearnings({}), []);
});

test("the report shows learnings that came after it was made", () => {
  const b = createBatch({ title: "Sprint" });
  b.report = buildStructuredReport(b);
  assert.doesNotMatch(formatReportMarkdown(currentReport(b)), /## Learnings/);
  b.learnings = [{ summary: "Jira | needs points", status: "applied", rule: "Set Story Points", file: "WORKER.md", link: "https://github.com/acme/rules/pull/3" }];
  const md = formatReportMarkdown(currentReport(b));
  assert.match(md, /## Learnings/);
  assert.match(md, /Jira \/ needs points .*\[applied\]\(https:\/\/github\.com\/acme\/rules\/pull\/3\) \| WORKER\.md: Set Story Points/);
  b.title = "New name";
  assert.match(formatReportMarkdown(currentReport(b)), /# Pilot Report — New name/);
  assert.equal(currentReport({}), null);
});
