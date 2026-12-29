import test from "node:test";
import assert from "node:assert/strict";
import { createBatch, addTaskToBatch } from "../mods/pilot/model.js";
import {
  buildStructuredReport, formatReportMarkdown, formatDuration, normalizeDecisions, buildReportSummaryPrompt,
} from "../mods/pilot/report-model.js";

test("report model aggregates counts, fallbacks, cleanup, and exports markdown", () => {
  const b = createBatch({ title: "Release 1" });
  b.startedAt = "2026-12-29T10:00:00Z";
  b.completedAt = "2026-12-29T10:05:30Z";

  const t1 = addTaskToBatch(b, { source: "jira", key: "WIN-10", site: "s", title: "Fix export" });
  t1.status = "done";
  t1.runtime.startedAt = "2026-12-29T10:00:00Z";
  t1.runtime.endedAt = "2026-12-29T10:02:00Z";
  t1.runtime.commitsCount = 2;
  t1.runtime.prUrl = "https://github.com/acme/app/pull/7";
  t1.runtime.fallbackEvents = [{ from: "claude", to: "codex", reason: "429" }];
  t1.runtime.cleanup = { state: "cleaned", reason: "GitHub PR merged", branchDeleted: true };

  const t2 = addTaskToBatch(b, { source: "jira", key: "WIN-11", site: "s", title: "Docs update" });
  t2.status = "failed";
  t2.runtime.cleanup = { state: "skipped", reason: "branch not merged yet", branchDeleted: false };

  const report = buildStructuredReport(b, { now: "2026-12-29T10:05:31Z" });
  assert.equal(report.counts.done, 1);
  assert.equal(report.counts.failed, 1);
  assert.equal(report.counts.fallbacks, 1);
  assert.equal(report.counts.cleaned, 1);
  assert.equal(report.counts.skippedCleanup, 1);
  assert.equal(report.counts.decisions, 0);
  assert.equal(formatDuration(report.totalDurationSec), "5m 30s");

  report.aiSummary = "- Completed WIN-10 with PR #7.\n- WIN-11 failed and needs review.";
  const md = formatReportMarkdown(report);
  assert.match(md, /# Pilot Report — Release 1/);
  assert.match(md, /Executive summary/);
  assert.match(md, /\[PR\]\(https:\/\/github\.com\/acme\/app\/pull\/7\)/);
  assert.match(md, /removed \+ branch/);
});

test("report model normalizes autonomous decisions from batch or orchestrator fallback", () => {
  const b = createBatch({ title: "Auto Batch" });
  b.executionMode = "orchestrator";
  b.decisions = [
    {
      taskKey: "WIN-20",
      question: "Keep old | new API?",
      choice: "Keep backward compatibility\nadd optional field",
      reason: "Matches ticket constraint",
      reversible: true,
    },
    null,
    { question: "", choice: "" },
  ];

  const report = buildStructuredReport(b, { now: "2026-12-29T12:00:00Z" });
  assert.equal(report.counts.decisions, 1);
  assert.equal(report.decisions[0].id, "DEC-01");
  assert.equal(report.decisions[0].taskKey, "WIN-20");

  const md = formatReportMarkdown(report);
  assert.match(md, /\*\*Autonomous decisions:\*\* 1/);
  assert.match(md, /## Autonomous decisions/);
  assert.match(md, /\| DEC-01 \| WIN-20 \| Keep old \/ new API\? \| Keep backward compatibility add optional field \| Matches ticket constraint \|/);

  const prompt = buildReportSummaryPrompt(report, "C:/tmp/summary.md");
  assert.match(prompt, /autonomous decisions/i);
  assert.match(prompt, /DEC-01/);

  const legacy = { orchestrator: { decisions: [{ id: "DEC-99", taskKey: "WIN-30", choice: "Proceed", reason: "Tests pass", reversible: false }] } };
  const normLegacy = normalizeDecisions(legacy);
  assert.equal(normLegacy.length, 1);
  assert.equal(normLegacy[0].id, "DEC-99");
  assert.equal(normLegacy[0].reversible, false);
});
