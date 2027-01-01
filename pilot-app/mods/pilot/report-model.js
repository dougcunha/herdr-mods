// Pure Final Report builder and Markdown formatter.
// Zero herdr/gpui imports: tested directly with `node --test`.

function durationSec(startedAt, endedAt) {
  if (!startedAt || !endedAt) return null;
  const s = new Date(startedAt).getTime();
  const e = new Date(endedAt).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return null;
  return Math.round((e - s) / 1000);
}

export function formatDuration(sec) {
  if (sec == null) return "—";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function sanitizeCell(text) {
  return String(text ?? "").replace(/\s+/g, " ").replace(/\|/g, "/").trim() || "—";
}

/** Normalize autonomous orchestrator decisions from a batch object. */
export function normalizeDecisions(batch) {
  const raw = Array.isArray(batch?.decisions) && batch.decisions.length
    ? batch.decisions
    : Array.isArray(batch?.orchestrator?.decisions) && batch.orchestrator.decisions.length
      ? batch.orchestrator.decisions
      : [];
  const out = [];
  for (const d of raw) {
    if (!d || typeof d !== "object") continue;
    const question = String(d.question ?? "").trim();
    const choice = String(d.choice ?? "").trim();
    if (!question && !choice) continue;
    out.push({
      id: String(d.id ?? "").trim() || `DEC-${String(out.length + 1).padStart(2, "0")}`,
      at: String(d.at ?? "").trim(),
      taskKey: String(d.taskKey ?? "").trim(),
      question,
      choice,
      reason: String(d.reason ?? "").trim(),
      reversible: d.reversible === false ? false : true,
    });
  }
  return out;
}

const LEARNING_STATUS = new Set(["logged", "applied", "declined"]);

/** Normalize the learnings that the Orchestrator logged in the batch file. */
export function normalizeLearnings(batch) {
  const out = [];
  for (const l of Array.isArray(batch?.learnings) ? batch.learnings : []) {
    const text = (key) => String(l?.[key] ?? "").trim();
    if (!text("summary") && !text("rule")) continue;
    out.push({
      id: text("id") || `LRN-${String(out.length + 1).padStart(2, "0")}`,
      at: text("at"),
      type: text("type") || "correction",
      taskKey: text("taskKey"),
      summary: text("summary"),
      evidence: text("evidence"),
      status: LEARNING_STATUS.has(text("status")) ? text("status") : "logged",
      rule: text("rule"),
      file: text("file"),
      link: text("link"),
    });
  }
  return out;
}

/** The report with the title and the learnings of now: both can change after the report is made. */
export const currentReport = (batch) => (batch?.report
  ? { ...batch.report, batchTitle: batch.title || batch.report.batchTitle, learnings: normalizeLearnings(batch) }
  : null);

/** Build the structured deterministic completion report for a Batch. */
export function buildStructuredReport(batch, { now = new Date().toISOString() } = {}) {
  const tasks = (batch?.tasks ?? []).map((t) => ({
    id: t.id,
    key: t.key || t.id,
    title: t.title || "",
    status: t.status,
    durationSec: durationSec(t.runtime?.startedAt, t.runtime?.endedAt),
    repoRemote: t.repoRemote || "",
    machine: t.machine || "local",
    branch: t.runtime?.branch || t.worktree?.branch || "",
    worktreePath: t.runtime?.worktreePath || "",
    createdByPilot: Boolean(t.runtime?.createdByPilot),
    commitsCount: Number(t.runtime?.commitsCount) || 0,
    prUrl: t.runtime?.prUrl || "",
    provider: t.agent?.provider || "",
    model: t.agent?.model || "",
    fallbacks: Array.isArray(t.runtime?.fallbackEvents) ? t.runtime.fallbackEvents : [],
    lastError: t.runtime?.lastError || "",
    cleanup: t.runtime?.cleanup || { state: "pending", reason: "", branchDeleted: false },
  }));

  const decisions = normalizeDecisions(batch);
  const fallbackTotal = tasks.reduce((sum, t) => sum + t.fallbacks.length, 0);
  const cleanedCount = tasks.filter((t) => t.cleanup?.state === "cleaned").length;
  const skippedCleanup = tasks.filter((t) => t.cleanup?.state === "skipped" || t.cleanup?.state === "error").length;

  return {
    generatedAt: now,
    batchId: batch?.id || "",
    batchTitle: batch?.title || "",
    executionMode: batch?.executionMode || "deterministic",
    totalDurationSec: durationSec(batch?.startedAt, batch?.completedAt || now),
    counts: {
      total: tasks.length,
      done: tasks.filter((t) => t.status === "done").length,
      failed: tasks.filter((t) => t.status === "failed").length,
      cancelled: tasks.filter((t) => t.status === "cancelled").length,
      rateLimited: tasks.filter((t) => t.status === "rate_limited").length,
      fallbacks: fallbackTotal,
      cleaned: cleanedCount,
      skippedCleanup,
      decisions: decisions.length,
    },
    decisions,
    tasks,
    aiSummary: batch?.report?.aiSummary || "",
    aiSummaryStatus: batch?.report?.aiSummaryStatus || "pending",
  };
}

/** Export a Batch report (structured metrics + AI summary + decisions + learnings + cleanup log) to Markdown. */
export function formatReportMarkdown(report) {
  if (!report) return "";
  const c = report.counts ?? {};
  const decisions = Array.isArray(report.decisions) ? report.decisions : [];
  const lines = [
    `# Pilot Report — ${report.batchTitle || report.batchId}`,
    "",
    `- **Generated:** ${report.generatedAt}`,
    `- **Mode:** ${report.executionMode}`,
    `- **Duration:** ${formatDuration(report.totalDurationSec)}`,
    `- **Tasks:** ${c.done ?? 0}/${c.total ?? 0} done · ${c.failed ?? 0} failed · ${c.rateLimited ?? 0} rate-limited · ${c.cancelled ?? 0} cancelled`,
    `- **Fallbacks used:** ${c.fallbacks ?? 0}`,
    `- **Cleanup:** ${c.cleaned ?? 0} removed · ${c.skippedCleanup ?? 0} skipped/pending`,
  ];

  if (decisions.length > 0 || report.executionMode === "orchestrator") {
    lines.push(`- **Autonomous decisions:** ${c.decisions ?? decisions.length}`);
  }

  if (report.aiSummary) {
    lines.push("", "## Executive summary", "", report.aiSummary.trim());
  }

  if (decisions.length > 0) {
    lines.push(
      "",
      "## Autonomous decisions",
      "",
      "| ID | Task | Question | Decision | Reason |",
      "| --- | --- | --- | --- | --- |",
    );
    for (const d of decisions) {
      lines.push(`| ${sanitizeCell(d.id)} | ${sanitizeCell(d.taskKey)} | ${sanitizeCell(d.question)} | ${sanitizeCell(d.choice)} | ${sanitizeCell(d.reason)} |`);
    }
  }

  const learnings = Array.isArray(report.learnings) ? report.learnings : [];
  if (learnings.length > 0) {
    lines.push(
      "",
      "## Learnings",
      "",
      "| ID | Type | What happened | Evidence | Status | Rule |",
      "| --- | --- | --- | --- | --- | --- |",
    );
    for (const l of learnings) {
      const status = l.link ? `[${l.status}](${sanitizeCell(l.link)})` : l.status;
      const rule = [l.file, l.rule].filter(Boolean).join(": ");
      lines.push(`| ${sanitizeCell(l.id)} | ${sanitizeCell(l.type)} | ${sanitizeCell(l.summary)} | ${sanitizeCell(l.evidence)} | ${status} | ${sanitizeCell(rule)} |`);
    }
  }

  lines.push(
    "",
    "## Tasks",
    "",
    "| Task | Status | Duration | Branch | Commits | PR | Fallbacks | Cleanup |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const t of report.tasks ?? []) {
    const pr = t.prUrl ? `[PR](${t.prUrl})` : "—";
    const cl = t.cleanup?.state === "cleaned"
      ? `removed${t.cleanup.branchDeleted ? " + branch" : ""}`
      : `${t.cleanup?.state || "—"}${t.cleanup?.reason ? ` (${t.cleanup.reason})` : ""}`;
    lines.push(`| ${t.key}: ${t.title.replace(/\|/g, "/")} | ${t.status} | ${formatDuration(t.durationSec)} | ${t.branch || "—"} | ${t.commitsCount} | ${pr} | ${t.fallbacks.length} | ${cl} |`);
  }
  return lines.join("\n") + "\n";
}

/** Build the prompt for the detached AI executive summary job. */
export function buildReportSummaryPrompt(report, outputFile) {
  return [
    "Write a concise executive summary (3-6 bullet points in English) of this completed Pilot batch.",
    "Highlight outcomes, PR links, key autonomous decisions made by the orchestrator, fallbacks triggered, failures requiring attention, and worktree cleanup results.",
    `Write plain Markdown ONLY to: ${outputFile}`,
    "",
    "Report data:",
    JSON.stringify({
      batchTitle: report.batchTitle,
      counts: report.counts,
      decisions: report.decisions ?? [],
      tasks: report.tasks.map((t) => ({
        key: t.key, title: t.title, status: t.status, branch: t.branch,
        commitsCount: t.commitsCount, prUrl: t.prUrl, fallbacks: t.fallbacks.length,
        lastError: t.lastError, cleanup: t.cleanup,
      })),
    }, null, 2),
  ].join("\n");
}
