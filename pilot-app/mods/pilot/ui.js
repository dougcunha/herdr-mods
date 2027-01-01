import { loadingRow } from "./loading.js";
// Pure GPUI rendering helpers for Pilot dialog, pickers, and `pilot-status` chip.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, TextView } from "gpui-base";
import { closeOverlay, exec, props, shared, window as appWindow } from "herdr";
import { COMMAND_PRESETS, batchCounts, isTaskEditable, isQaStatus, sortBatchesForSidebar, batchCode, formatBatchTimeRange } from "./model.js";
import { filterJiraIssues } from "./jira-picker-model.js";
import { formatDuration, normalizeDecisions, normalizeLearnings, currentReport, formatReportMarkdown } from "./report-model.js";
import { formatElapsed, describeGaps } from "./strategy-model.js";

export const MOD = "pilot";
export const SPINNER = `mods/${MOD}/spinner.svg`;
export const iconPath = (name) => `mods/${MOD}/icons/${name}.svg`;
const PROVIDERS = ["claude", "codex", "agy", "opencode", "copilot"];
const EFFORTS = ["", "low", "medium", "high", "xhigh"];

export const tint = (hex, alpha = "22") => (/^#[0-9a-f]{6}$/i.test(hex || "") ? `${hex}${alpha}` : hex);

export function closeDialog() {
  const o = props()?.overlay;
  if (o) closeOverlay(o);
  else {
    const d = shared("kanban.panelDialog");
    if (d?.overlay) closeOverlay(d.overlay);
  }
}

export function statusColor(status, t) {
  switch (status) {
    case "running": return t.accent;
    case "blocked": return t.ansi1;
    case "done": return t.ansi2;
    case "failed":
    case "rate_limited": return t.ansi1;
    case "queued": return t.ansi3;
    case "cancelled": return t.dim;
    default: return t.muted;
  }
}

export function taskKindLabel(task) {
  return task?.kind === "qa" ? "QA" : "Impl";
}

export function presetLabel(id) {
  return COMMAND_PRESETS.find((p) => p.id === id)?.label || id || "Custom";
}

function repoLabel(task, repos = []) {
  if (task.repoPath) {
    const hit = repos.find((r) => r.localPath === task.repoPath || Object.values(r.machinePaths ?? {}).includes(task.repoPath));
    return { name: hit?.name || task.repoPath.split("/").pop(), path: task.repoPath, missing: false };
  }
  if (task.repoRemote) {
    const hit = repos.find((r) => r.repoRemote === task.repoRemote);
    return { name: hit?.name || task.repoRemote.split("/").pop(), path: hit?.localPath || task.repoRemote, missing: false };
  }
  return { name: "Select repository…", path: "", missing: true };
}

export function pill(t, text, color, { id = null, onClick = null, tip = null } = {}) {
  const el = div()
    .when(Boolean(id), (e) => e.id(id))
    .flex_none().px(6).py(1).rounded(5).text_size(11).font_medium()
    .bg(tint(color, "1f")).border_1().border_color(tint(color, "55")).text_color(color)
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .child(text);
  if (onClick) {
    return el.cursor_pointer().hover((s) => s.bg(tint(color, "33")))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); });
  }
  return el;
}

export function btn(t, id, label, onClick, { kind = "plain", disabled = false, icon = null, spin = false, tip = null, dimmed = false } = {}) {
  // `dimmed` looks disabled but stays clickable, so the click can explain why.
  const off = disabled || dimmed;
  const bg = kind === "primary" ? t.accent : kind === "danger" ? tint(t.ansi1, "20") : t.raised;
  const fg = kind === "primary" ? t.background : kind === "danger" ? t.ansi1 : t.foreground;
  const border = kind === "primary" ? t.accent : kind === "danger" ? tint(t.ansi1, "66") : t.border;
  const iconEl = spin
    ? svg(SPINNER).size(12).text_color(off ? t.dim : fg).spin(900)
    : icon ? svg(iconPath(icon)).size(12).text_color(off ? t.dim : fg) : null;
  return h_flex().id(id).flex_none().h(26).px(9).gap(5).items_center().rounded(6)
    .border_1().border_color(border).bg(off ? t.surface : bg)
    .text_size(12).font_medium().text_color(off ? t.dim : fg)
    .when(!disabled, (e) => e.cursor_pointer().hover((s) => s.opacity(0.9)))
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); if (!disabled && onClick) onClick(cx); })
    .when(Boolean(iconEl), (e) => e.child(iconEl))
    .child(label);
}

export function iconBtn(t, id, iconName, onClick, { tip = null, danger = false } = {}) {
  const fg = danger ? t.ansi1 : t.muted;
  return h_flex().id(id).flex_none().w(24).h(24).items_center().justify_center().rounded(5)
    .cursor_pointer().hover((s) => s.bg(t.hover))
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => { cx.stop_propagation(); if (onClick) onClick(cx); })
    .child(svg(iconPath(iconName)).size(13).text_color(fg));
}

export function renderStatusChip(t, summary, onClick) {
  const tone = summary?.tone || "idle";
  const label = summary?.label || "Pilot";
  const color = tone === "blocked" ? t.ansi1 : tone === "running" ? t.accent : tone === "warning" ? t.ansi3 : tone === "draft" ? t.ansi4 : t.muted;
  return h_flex().id("pilot-status").size_full().px(8).gap(5).items_center().justify_center()
    .cursor_pointer().hover((s) => s.bg(t.hover))
    .tooltip("Open Pilot")
    .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
    .when(tone === "running", (e) => e.child(svg(SPINNER).size(11).text_color(color).spin(900)))
    .when(tone !== "running", (e) => e.child(svg(`mods/${MOD}/pilot.svg`).size(12).text_color(color)))
    .child(div().text_size(11).font_medium().text_color(tone === "idle" ? t.muted : color).truncate().child(label));
}

export function renderSidebar(t, { batches, selectedId, historyIds = new Set(), historyArchived, busy, confirming, onMark, onHistory, showArchived = false, onToggleArchived, onSelect, onNewBatch, onSweep }) {
  const sorted = sortBatchesForSidebar(batches);
  const groups = [
    { key: "running", label: "Running", items: sorted.filter((b) => b.status === "running" || b.status === "paused") },
    { key: "draft", label: "Draft", items: sorted.filter((b) => b.status === "draft") },
    { key: "done", label: "Done", items: sorted.filter((b) => b.status === "done" && !b.archived) },
  ];
  const archivedItems = sorted.filter((b) => b.status === "done" && Boolean(b.archived));

  const selectAll = (items, key) => {
    const eligible = items.filter(b => !b.isStaging);
    const all = eligible.every(b => historyIds.has(b.id));
    return pill(t, all ? "Clear all" : "Select all", t.accent, {
      id: "select-all-" + key,
      onClick: (cx) => onMark(eligible, cx),
      tip: "Toggle all batches in this section",
    });
  };
  const count = historyIds.size;
  const renderBatchCard = (b) => {
    const checked = historyIds.has(b.id);
    const c = batchCounts(b);
    const active = b.id === selectedId;
    const timeRange = formatBatchTimeRange(b);
    const badgeText = b.status === "running"
      ? `${c.running}r · ${c.done}/${c.total}`
      : b.status === "done"
        ? `${c.done}/${c.total}`
        : `${c.total} ${c.total === 1 ? "task" : "tasks"}`;
    return v_flex().id(`batch-${b.id}`).px(8).py(6).gap(3).rounded(6).cursor_pointer()
      .when(Boolean(b.archived) && !active, (e) => e.opacity(0.72))
      .border_1().border_color(active ? t.accent : tint(t.border, "00"))
      .bg(active ? tint(t.accent, "18") : t.surface)
      .hover((s) => s.bg(active ? tint(t.accent, "22") : t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); onSelect(b.id, cx); })
      .child(h_flex().gap(6).items_center()
        .when(b.status === "done" && !b.isStaging, (e) => e.child(
          h_flex().id("mark-" + b.id).size(16).flex_none().rounded(4)
            .border_1().border_color(checked ? t.accent : t.dim)
            .bg(checked ? t.accent : t.background).items_center().justify_center()
            .hover(s => s.border_color(t.accent))
            .tooltip((checked ? "Deselect " : "Select ") + batchCode(b))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); onMark([b], cx); })
            .when(checked, x => x.child(div().text_size(12).font_medium().text_color(t.background).child("✓"))),
        ))
        .child(pill(t, batchCode(b), b.archived ? t.muted : t.accent))
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_medium().text_color(t.foreground)
          .child(b.title || b.id))
        .when(Boolean(b.isStaging), (e) => e.child(pill(t, "staging", t.ansi4))))
      .child(h_flex().gap(6).items_center()
        .child(div().text_size(11).text_color(t.dim).child(badgeText))
        .when(c.blocked > 0, (e) => e.child(pill(t, `${c.blocked} blocked`, t.ansi1)))
        .when(c.rateLimited > 0, (e) => e.child(pill(t, `${c.rateLimited} limited`, t.ansi3))))
      .when(Boolean(timeRange.short), (e) => e.child(
        h_flex().min_w(0).gap(4).items_center().tooltip(timeRange.full)
          .child(svg(iconPath("clock")).size(10).flex_none().text_color(t.dim))
          .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(timeRange.short)),
      ));
  };

  return v_flex().size_full().min_w(0).min_h(0).border_r_1().border_color(t.border).bg(t.surface)
    .child(v_flex().flex_none().p(10).gap(6).border_b_1().border_color(t.border)
      .child(h_flex().gap(6).items_center()
        .child(svg(`mods/${MOD}/pilot.svg`).size(15).text_color(t.accent))
        .child(div().flex_1().font_medium().text_size(14).child("Pilot"))
        .child(btn(t, "new-batch", "New", onNewBatch, { kind: "primary", icon: "plus", tip: "Create a new batch" })))
      .child(btn(t, "sweep-merged", "Sweep merged", onSweep, { icon: "trash", tip: "Clean merged Pilot-created worktrees across all completed batches" })))
    .when(count > 0, e => e.child(v_flex().flex_none().p(10).gap(6).bg(tint(t.accent, "10"))
      .child(h_flex().items_center().gap(4)
        .child(div().flex_1().text_size(12).font_medium().text_color(t.foreground)
          .child(count + " selected · " + (historyArchived ? "Archived" : "Done")))
        .when(!busy, row => row.child(pill(t, "Clear", t.accent, { id: "clear-history", onClick: cx => onMark([], cx) }))))
      .when(busy, box => box.child(div().text_size(12).text_color(t.muted).child("Updating history…")))
      .when(!busy && confirming, box => box
        .child(div().text_size(12).whitespace_normal().text_color(t.foreground)
          .child("Permanently delete selected batches and reports? Git worktrees and branches stay intact."))
        .child(h_flex().gap(6)
          .child(btn(t, "cancel-history", "Cancel", cx => onHistory("cancel", cx)))
          .child(btn(t, "confirm-history", "Delete " + count, cx => onHistory("delete", cx), { kind: "danger" }))))
      .when(!busy && !confirming, box => box.child(h_flex().gap(6)
        .child(btn(t, "move-history", historyArchived ? "Restore" : "Archive", cx => onHistory(historyArchived ? "restore" : "archive", cx), { icon: historyArchived ? "archive-restore" : "archive" }))
        .child(btn(t, "delete-history", "Delete", cx => onHistory("delete", cx), { kind: "danger", icon: "trash" }))))
    ))
    .child(v_flex().id("pilot-sidebar-list").flex_1().min_h(0).p(8).gap(10).overflow_y_scrollbar()
      .children(groups.map((g) => v_flex().gap(4)
        .child(h_flex().px(6).gap(6).items_center()
          .child(div().text_size(11).font_medium().text_color(t.dim).child(g.label.toUpperCase()))
          .child(div().text_size(11).text_color(t.dim).child(String(g.items.length)))
          .when(g.key === "done" && g.items.length > 0, row => row.child(div().flex_1()).child(selectAll(g.items, g.key))))
        .when(!g.items.length, (e) => e.child(div().px(8).py(2).text_size(11).text_color(t.dim).child("None")))
        .children(g.items.map(renderBatchCard))))
      .when(archivedItems.length > 0, (e) => e.child(v_flex().gap(4)
        .child(h_flex().id("toggle-archived").px(6).py(3).gap(5).items_center().rounded(5).cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); onToggleArchived?.(cx); })
          .child(svg(iconPath(showArchived ? "chevron-down" : "chevron-right")).size(11).text_color(t.dim))
          .child(div().text_size(11).font_medium().text_color(t.dim).child("ARCHIVED"))
          .child(div().text_size(11).text_color(t.dim).child(String(archivedItems.length)))
          .when(showArchived, row => row.child(div().flex_1()).child(selectAll(archivedItems, "archived"))))
        .when(showArchived, (el) => el.children(archivedItems.map(renderBatchCard))))));
}

export function renderStrategyBanner(t, stratRun, diffRows, handlers, { starting = false, startingMode = "fast" } = {}) {
  if (starting) {
    const label = startingMode === "deep" ? "Deep" : "Fast";
    return h_flex().id("strategy-starting").flex_none().min_w(0).mx(14).mt(10).px(12).py(9).gap(10).items_center().overflow_hidden()
      .rounded(8).border_1().border_color(tint(t.accent, "66")).bg(tint(t.accent, "14"))
      .child(svg(SPINNER).size(14).flex_none().text_color(t.accent).spin(900))
      .child(div().flex_1().min_w(0).whitespace_normal().text_size(12).font_medium().text_color(t.foreground)
        .child(`Starting AI Strategy (${label})… preparing task context and launching agent.`));
  }
  if (!stratRun) return null;
  if (stratRun.status === "running") {
    const modeLabel = stratRun.mode === "deep" ? "Deep" : "Fast";
    return v_flex().id("strategy-running").flex_none().min_w(0).mx(14).mt(10).px(12).py(9).gap(4).overflow_hidden()
      .rounded(8).border_1().border_color(tint(t.accent, "66")).bg(tint(t.accent, "14"))
      .child(h_flex().w_full().min_w(0).gap(10).items_center()
        .child(svg(SPINNER).size(14).flex_none().text_color(t.accent).spin(900))
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_medium().text_color(t.foreground)
          .child(`AI Strategy (${modeLabel}) running with ${stratRun.provider}${stratRun.model ? ` / ${stratRun.model}` : ""} · ${formatElapsed(stratRun.startedAt)}`))
        .child(btn(t, "strategy-cancel", "Cancel", handlers.onCancel, { kind: "danger" })))
      .when(Boolean(stratRun.lastLine), (e) => e.child(
        div().w_full().min_w(0).pl(24).text_size(11).text_color(t.muted).truncate().child(stratRun.lastLine),
      ));
  }
  if (stratRun.status === "error") {
    return h_flex().id("strategy-error").flex_none().min_w(0).mx(14).mt(10).px(12).py(9).gap(10).items_start().overflow_hidden()
      .rounded(8).border_1().border_color(tint(t.ansi1, "66")).bg(tint(t.ansi1, "14"))
      .child(svg(iconPath("alert")).size(14).flex_none().mt(2).text_color(t.ansi1))
      .child(div().flex_1().min_w(0).whitespace_normal().text_size(12).line_height("17px").text_color(t.ansi1).child(`AI Strategy error: ${stratRun.error}`))
      .child(btn(t, "strategy-discard-err", "Dismiss", handlers.onDiscard));
  }
  if (stratRun.status === "ready") {
    const batchRows = [
      stratRun.batchTitle && ["Title", `→ ${stratRun.batchTitle}`],
      stratRun.batchCode && ["Batch ID", `→ [${stratRun.batchCode}] (prefix for agent tabs)`],
    ].filter(Boolean);
    const hasChanges = diffRows.length > 0 || batchRows.length > 0;
    const modeLabel = stratRun.mode === "deep" ? "Deep" : "Fast";
    const changeCount = diffRows.length + batchRows.length;
    return v_flex().id("strategy-diff").flex_none().min_w(0).mx(14).mt(10).p(12).gap(8)
      .rounded(8).border_1().border_color(tint(t.ansi2, "66")).bg(tint(t.ansi2, "10")).overflow_hidden()
      .child(h_flex().flex_none().w_full().min_w(0).gap(8).items_center()
        .child(svg(iconPath("sparkles")).size(14).flex_none().text_color(t.ansi2))
        .child(div().flex_none().text_size(12).font_medium().text_color(t.foreground)
          .child(hasChanges ? `AI Strategy proposal (${modeLabel})` : "AI Strategy — no changes needed"))
        .when(hasChanges, (e) => e.child(pill(t, `${changeCount} ${changeCount === 1 ? "change" : "changes"}`, t.ansi2)))
        .child(div().flex_1().min_w(0))
        .child(btn(t, "strategy-discard", hasChanges ? "Discard" : "Dismiss", handlers.onDiscard))
        .when(hasChanges, (e) => e.child(btn(t, "strategy-apply", "Apply", handlers.onApply, { kind: "primary" }))))
      .child(v_flex().id("strategy-diff-body").w_full().min_w(0).max_h(220).gap(8).overflow_y_scrollbar()
        .when(Boolean(stratRun.summary) || !hasChanges, (e) => e.child(
          div().w_full().min_w(0).whitespace_normal().text_size(12).line_height("17px")
            .text_color(stratRun.summary ? t.foreground : t.muted)
            .child(stratRun.summary || "Current task settings already look good."),
        ))
        .when(hasChanges, (e) => e.child(
          v_flex().w_full().min_w(0).pt(8).gap(5).border_t_1().border_color(tint(t.ansi2, "33"))
            .children(batchRows.map(([label, text]) => h_flex().w_full().min_w(0).gap(8).items_start().text_size(11).line_height("16px")
              .child(div().w(88).flex_none().font_medium().text_color(t.accent).truncate().child(label))
              .child(div().flex_1().min_w(0).whitespace_normal().text_color(t.foreground).child(text))))
            .children(diffRows.map((row) => h_flex().w_full().min_w(0).gap(8).items_start().text_size(11).line_height("16px")
              .child(div().w(88).flex_none().font_medium().text_color(t.foreground).truncate().child(row.label))
              .child(div().flex_1().min_w(0).whitespace_normal().text_color(t.muted)
                .child(row.fields.map((f) => `${f.field}: ${f.from} → ${f.to}`).join(" · "))))),
        )));
  }
  return null;
}

export function renderActionBar(t, batch, { strategyRunning, strategyMode, gaps = [], confirmDelete = false, onAiFast, onAiDeep, onOrchestrator, onOpenOrchestrator, orchestratorReady = false, onStart, onRunAgain, onCleanMerged, onArchive, onUnarchive, onRequestDelete, onConfirmDelete, onCancelDelete }) {
  const counts = batchCounts(batch);
  const noTasks = counts.total === 0;
  const timeRange = formatBatchTimeRange(batch);
  if (batch.status === "draft") {
    return h_flex().flex_none().min_w(0).px(14).py(8).gap(8).items_center().border_b_1().border_color(t.border).bg(t.surface)
      .child(div().text_size(11).font_medium().text_color(t.muted).child("AI Strategy:"))
      .child(btn(t, "ai-fast", "AI Fast", onAiFast, {
        icon: "sparkles",
        spin: strategyRunning && strategyMode === "fast",
        disabled: noTasks || strategyRunning,
        tip: "Pre-fill Waves, repos, agents & commands from task metadata",
      }))
      .child(btn(t, "ai-deep", "AI Deep", onAiDeep, {
        icon: "code",
        spin: strategyRunning && strategyMode === "deep",
        disabled: noTasks || strategyRunning,
        tip: "Pre-fill strategy by inspecting local repository code",
      }))
      .child(div().flex_1())
      .when(gaps.length > 0, (e) => e.child(
        div().id("strategy-gaps").flex_none().text_size(11).text_color(t.ansi3).tooltip(describeGaps(gaps))
          .child(`${gaps.length} incomplete ${gaps.length === 1 ? "task" : "tasks"}`),
      ))
      .child(btn(t, "start-orch", "Start with Orchestrator", onOrchestrator, {
        icon: "bot",
        disabled: noTasks || strategyRunning,
        dimmed: gaps.length > 0,
        tip: gaps.length ? `Fill the execution strategy first\n${describeGaps(gaps)}` : "Launch an autonomous Orchestrator Agent following these task configs",
      }))
      .child(btn(t, "start-batch", "Start batch", onStart, {
        kind: "primary",
        icon: "play",
        disabled: noTasks || strategyRunning,
        dimmed: gaps.length > 0,
        tip: gaps.length ? `Fill the execution strategy first\n${describeGaps(gaps)}` : "Run deterministically with zero idle LLM cost",
      }));
  }
  const openOrchestrator = () => btn(t, "open-orch", "Orchestrator", onOpenOrchestrator, {
    icon: "bot",
    disabled: !orchestratorReady,
    tip: orchestratorReady
      ? "Show the Orchestrator agent. A closed session opens again."
      : `No session id was saved for this Orchestrator. Search Session Hub for ${batch.id}.`,
  });
  if (batch.status === "running") {
    return h_flex().flex_none().min_w(0).px(14).py(8).gap(8).items_center().border_b_1().border_color(t.border).bg(t.surface)
      .child(pill(t, `${counts.running} running`, t.accent))
      .child(pill(t, `${counts.queued} queued`, t.ansi3))
      .child(pill(t, `${counts.done} done`, t.ansi2))
      .when(counts.blocked > 0, (e) => e.child(pill(t, `${counts.blocked} blocked`, t.ansi1)))
      .when(Boolean(timeRange.short), (e) => e.child(
        h_flex().flex_none().gap(4).items_center().tooltip(timeRange.full)
          .child(svg(iconPath("clock")).size(11).flex_none().text_color(t.dim))
          .child(div().text_size(11).text_color(t.dim).child(timeRange.short)),
      ))
      .child(div().flex_1())
      .child(div().text_size(11).text_color(t.dim).child(batch.executionMode === "orchestrator" ? "Orchestrator mode" : "Supervisor active in status bar"))
      .when(Boolean(batch.orchestrator), (e) => e.child(openOrchestrator()));
  }
  return h_flex().flex_none().min_w(0).px(14).py(8).gap(8).items_center().border_b_1().border_color(t.border).bg(t.surface)
    .child(pill(t, `${counts.done}/${counts.total} done`, t.ansi2))
    .when(counts.failed > 0, (e) => e.child(pill(t, `${counts.failed} failed`, t.ansi1)))
    .when(Boolean(timeRange.short), (e) => e.child(
      h_flex().flex_none().gap(4).items_center().tooltip(timeRange.full)
        .child(svg(iconPath("clock")).size(11).flex_none().text_color(t.dim))
        .child(div().text_size(11).text_color(t.dim).child(timeRange.short)),
    ))
    .child(div().flex_1())
    .when(Boolean(batch.orchestrator), (e) => e.child(openOrchestrator()))
    .when(batch.tasks.length > 0, (e) => e.child(btn(t, "run-again", "Run again", onRunAgain, { kind: "primary", tip: "Copy all tasks into a new draft for review" })))
    .child(btn(t, "clean-merged", "Clean merged", onCleanMerged, { icon: "trash", tip: "Remove clean, merged Pilot-created worktrees and local branches" }))
    .when(!batch.archived, (e) => e.child(
      btn(t, "archive-batch", "Archive", onArchive, { icon: "archive", tip: "Move this completed batch to Archived while keeping its report" }),
    ))
    .when(Boolean(batch.archived), (e) => e.child(
      btn(t, "unarchive-batch", "Unarchive", onUnarchive, { icon: "archive-restore", tip: "Restore this batch to the Done list" }),
    ))
    .when(!confirmDelete, (e) => e.child(
      btn(t, "delete-done-batch", "Delete", onRequestDelete, { kind: "danger", icon: "trash", tip: "Permanently delete this batch and its saved report (does not delete git worktrees or branches)" }),
    ))
    .when(confirmDelete, (e) => e
      .child(btn(t, "cancel-delete-done-batch", "Cancel", onCancelDelete))
      .child(btn(t, "confirm-delete-done-batch", "Confirm delete", onConfirmDelete, { kind: "danger", icon: "trash", tip: "Click again to permanently delete this batch" })));
}

export function renderTaskEditor(t, task, batch, ctx) {
  const editable = isTaskEditable(task);
  const locked = new Set(task.lockedFields ?? []);
  const pinToggle = (field) => {
    const isLocked = locked.has(field);
    return pill(t, isLocked ? "Pinned" : "Pin", isLocked ? t.ansi3 : t.dim, {
      id: `pin-${task.id}-${field}`,
      tip: isLocked ? "AI Strategy will keep this field unchanged" : "Lock this field against AI Strategy edits",
      onClick: editable ? (cx) => ctx.onToggleLock(task, field, cx) : null,
    });
  };

  const otherTasks = (batch.tasks ?? []).filter((x) => x.id !== task.id);
  const presets = COMMAND_PRESETS.filter((p) => !p.jiraOnly || task.source === "jira");
  const cmdInput = ctx.getCommandInput(task);
  const branchInput = ctx.getBranchInput(task);
  const modelInput = ctx.getModelInput(task);
  const fallbackModelInput = ctx.getFallbackModelInput(task);

  const repo = repoLabel(task, ctx.repos ?? []);
  const hasMultiWaves = (batch.waves?.length ?? 0) > 1;
  const onlineMachines = (ctx.machines ?? []).filter((m) => m.online && !m.excluded);
  const showMachine = onlineMachines.length > 1 || (task.machine && task.machine !== "local");
  const waveTitle = (batch.waves ?? []).find((w) => w.id === task.waveId)?.title || "Wave 1";

  const matchingAccounts = (ctx.accounts ?? []).filter((a) => a.agent === task.agent?.provider);
  const activeAccountLabel = matchingAccounts.find((a) => a.dir === task.agent?.accountDir)?.label || "default";

  const fbOverride = Array.isArray(task.agent?.fallbackOverride) && task.agent.fallbackOverride.length
    ? task.agent.fallbackOverride[0]
    : null;
  const fbMatchingAccounts = fbOverride ? (ctx.accounts ?? []).filter((a) => a.agent === fbOverride.provider) : [];
  const fbAccountLabel = fbOverride
    ? (fbMatchingAccounts.find((a) => a.dir === fbOverride.accountDir)?.label || "default")
    : "default";

  const cycleAccount = (cx) => {
    if (!matchingAccounts.length) return;
    const opts = [{ dir: "", label: "default" }, ...matchingAccounts];
    const idx = opts.findIndex((a) => a.dir === (task.agent?.accountDir || ""));
    const next = opts[(idx + 1) % opts.length];
    ctx.onPatchTask(task, { agent: { ...task.agent, accountDir: next.dir } }, cx);
  };
  const cycleFbAccount = (cx) => {
    if (!fbOverride || !fbMatchingAccounts.length) return;
    const opts = [{ dir: "", label: "default" }, ...fbMatchingAccounts];
    const idx = opts.findIndex((a) => a.dir === (fbOverride.accountDir || ""));
    const next = opts[(idx + 1) % opts.length];
    ctx.onPatchTask(task, { agent: { ...task.agent, fallbackOverride: [{ ...fbOverride, accountDir: next.dir }] } }, cx);
  };
  const cycleMachine = (cx) => {
    if (!onlineMachines.length) return;
    const idx = onlineMachines.findIndex((m) => m.id === task.machine);
    const next = onlineMachines[(idx + 1) % onlineMachines.length];
    ctx.onPatchTask(task, { machine: next.id }, cx);
  };
  const cycleShare = (cx) => {
    if (!otherTasks.length) return;
    const idx = otherTasks.findIndex((x) => x.id === task.worktree?.shareWithTaskId);
    const next = otherTasks[(idx + 1) % otherTasks.length];
    ctx.onPatchTask(task, { worktree: { ...task.worktree, mode: "share", shareWithTaskId: next.id } }, cx);
  };
  const cycleSpace = (cx) => {
    const list = ctx.spaces ?? [];
    if (!list.length) return;
    const idx = list.findIndex((s) => s.id === task.worktree?.existingSpaceId);
    const next = list[(idx + 1) % list.length];
    const tabIds = new Set((next.tabs ?? []).map((tb) => tb.id));
    const livePane = (ctx.panes ?? []).find((p) => p?.tab && tabIds.has(p.tab) && p.cwd);
    ctx.onPatchTask(task, { worktree: { ...task.worktree, mode: "existing", existingSpaceId: next.id, existingPath: livePane?.cwd || next.folder || "" } }, cx);
  };

  return v_flex().mt(6).pt(10).gap(9).border_t_1().border_color(t.border)
    // Task kind (Impl / QA) + Jira metadata chips
    .child(h_flex().gap(8).items_center().flex_wrap()
      .child(div().w(74).flex_none().text_size(11).text_color(t.muted).child("Type"))
      .child(pill(t, "Impl", task.kind === "qa" ? t.muted : t.ansi6, {
        id: `kind-${task.id}-impl`,
        tip: "Implementation task (writes code/PR)",
        onClick: editable ? (cx) => ctx.onSetKind(task, "impl", cx) : null,
      }))
      .child(pill(t, "QA", task.kind === "qa" ? t.ansi5 : t.muted, {
        id: `kind-${task.id}-qa`,
        tip: "QA verification task (runs test script and checks acceptance criteria)",
        onClick: editable ? (cx) => ctx.onSetKind(task, "qa", cx) : null,
      }))
      .when(Boolean(task.issueMeta?.issueType), (e) => e.child(pill(t, task.issueMeta.issueType, t.dim)))
      .when(Boolean(task.issueMeta?.status), (e) => e.child(pill(t, task.issueMeta.status, t.dim)))
      .when(task.source === "jira" && Boolean(task.key), (e) => e.child(
        btn(t, `ed-jira-${task.id}`, "Jira details", (cx) => ctx.onOpenJiraDetail(task, cx), {
          icon: "eye",
          tip: "Open Jira issue details to edit fields or run actions",
        }),
      ))
      .when(task.source === "jira" && Boolean(task.key), (e) => e.child(
        btn(t, `ed-check-${task.id}`, "Checklist", (cx) => ctx.onOpenChecklist(task, cx), {
          icon: "check",
          tip: "Check and fill the Jira fields, or run an issue action",
        }),
      ))
      .child(div().flex_1())
      .child(pinToggle("kind")))
    // Repository (opens searchable Repo Picker modal)
    .child(h_flex().gap(8).items_center().flex_wrap()
      .child(div().w(74).flex_none().text_size(11).text_color(t.muted).child("Repository"))
      .child(h_flex().id(`repo-${task.id}`).h(26).px(9).gap(6).items_center().rounded(6)
        .border_1().border_color(repo.missing ? tint(t.ansi3, "77") : t.border)
        .bg(repo.missing ? tint(t.ansi3, "14") : t.raised)
        .when(editable, (e) => e.cursor_pointer().hover((s) => s.border_color(t.accent)))
        .tooltip(repo.path ? `${repo.path}\nClick to change repository` : "Open repository picker")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); if (editable) ctx.onOpenRepoPicker(task, cx); })
        .child(svg(iconPath("repo")).size(12).text_color(repo.missing ? t.ansi3 : t.accent))
        .child(div().text_size(12).font_medium().text_color(repo.missing ? t.ansi3 : t.foreground).child(repo.name))
        .when(Boolean(repo.path) && repo.path !== repo.name, (e) => e.child(
          div().max_w(280).truncate().text_size(11).text_color(t.dim).child(`· ${repo.path}`),
        )))
      .when(hasMultiWaves, (e) => e
        .child(div().text_size(11).text_color(t.muted).child("Wave"))
        .child(btn(t, `wave-${task.id}`, waveTitle, (cx) => ctx.onMoveWave(task, cx), { disabled: !editable, tip: "Move task to next wave" })))
      .when(showMachine, (e) => e
        .child(div().text_size(11).text_color(t.muted).child("Machine"))
        .child(btn(t, `mach-${task.id}`, task.machine || "local", cycleMachine, { disabled: !editable, tip: "Select target machine" })))
      .child(div().flex_1())
      .child(pinToggle("repo")))
    // Worktree mode & branch/base pickers
    .child(h_flex().gap(8).items_center().flex_wrap()
      .child(div().w(74).flex_none().text_size(11).text_color(t.muted).child("Worktree"))
      .children(["new", "existing", "share"].map((m) => pill(t, m === "new" ? "New" : m === "existing" ? "Existing" : "Share", task.worktree?.mode === m ? t.accent : t.muted, {
        id: `wt-${task.id}-${m}`,
        onClick: editable ? (cx) => ctx.onPatchTask(task, { worktree: { ...task.worktree, mode: m } }, cx) : null,
      })))
      .when(task.worktree?.mode === "new", (e) => e
        .child(h_flex().gap(4).items_center()
          .child(div().text_size(11).text_color(t.dim).child("Branch"))
          .child(div().w(190).px(6).py(2).rounded(5).border_1().border_color(t.input).bg(t.background).text_size(11)
            .on_mouse_down("left", (_e, cx) => { try { branchInput.focus(); } catch { /* ignore */ } cx.stop_propagation(); })
            .child(Input.new(branchInput)))
          .child(btn(t, `pick-br-${task.id}`, "Browse…", (cx) => ctx.onOpenBranchPicker(task, "branch", cx), {
            icon: "branch",
            disabled: !editable,
            tip: "Pick an existing branch from this repository",
          })))
        .child(h_flex().gap(4).items_center()
          .child(div().text_size(11).text_color(t.dim).child("Base"))
          .child(btn(t, `pick-base-${task.id}`, task.worktree?.baseBranch || (task.command?.preset === "hotfix" ? "Auto (production)" : "Auto (main / master)"), (cx) => ctx.onOpenBranchPicker(task, "base", cx), {
            icon: "branch",
            disabled: !editable,
            tip: "Choose base branch for this new worktree",
          }))))
      .when(task.worktree?.mode === "existing", (e) => e.child(
        btn(t, `space-${task.id}`, (ctx.spaces ?? []).find((s) => s.id === task.worktree?.existingSpaceId)?.name || "Pick open space…", cycleSpace, { disabled: !editable }),
      ))
      .when(task.worktree?.mode === "share", (e) => e.child(
        btn(t, `share-${task.id}`, otherTasks.find((x) => x.id === task.worktree?.shareWithTaskId)?.key || "Pick task…", cycleShare, { disabled: !editable || !otherTasks.length }),
      ))
      .child(div().flex_1())
      .child(pinToggle("worktree")))
    // Agent profile
    .child(h_flex().gap(8).items_center().flex_wrap()
      .child(div().w(74).flex_none().text_size(11).text_color(t.muted).child("Agent"))
      .children(PROVIDERS.map((prov) => pill(t, prov, task.agent?.provider === prov ? t.accent : t.muted, {
        id: `prov-${task.id}-${prov}`,
        onClick: editable ? (cx) => ctx.onPatchTask(task, { agent: { ...task.agent, provider: prov, accountDir: "" } }, cx) : null,
      })))
      .when(matchingAccounts.length > 0, (e) => e.child(
        btn(t, `acct-${task.id}`, `acct: ${activeAccountLabel}`, cycleAccount, { disabled: !editable, tip: "Cycle PowerMods Core account" }),
      ))
      .child(h_flex().gap(4).items_center()
        .child(div().text_size(11).text_color(t.dim).child("Model"))
        .child(div().w(116).px(6).py(2).rounded(5).border_1().border_color(t.input).bg(t.background).text_size(11)
          .on_mouse_down("left", (_e, cx) => { try { modelInput.focus(); } catch { /* ignore */ } cx.stop_propagation(); })
          .child(Input.new(modelInput))))
      .children(EFFORTS.map((eff) => pill(t, eff || "default", task.agent?.effort === eff ? t.ansi4 : t.dim, {
        id: `eff-${task.id}-${eff || "def"}`,
        onClick: editable ? (cx) => ctx.onPatchTask(task, { agent: { ...task.agent, effort: eff } }, cx) : null,
      })))
      .child(div().flex_1())
      .child(pinToggle("agent")))
    // Fallback row (mirrors Agent controls)
    .child(h_flex().gap(8).items_center().flex_wrap()
      .child(div().w(74).flex_none().text_size(11).text_color(t.muted).child("Fallback"))
      .child(pill(t, "Global", !fbOverride ? t.accent : t.muted, {
        id: `fb-global-${task.id}`,
        tip: "Use the global fallback chain configured in PowerMods Settings",
        onClick: editable ? (cx) => ctx.onSetFallbackOverride(task, null, cx) : null,
      }))
      .children(PROVIDERS.map((prov) => pill(t, prov, fbOverride?.provider === prov ? t.accent : t.muted, {
        id: `fb-prov-${task.id}-${prov}`,
        onClick: editable ? (cx) => ctx.onSetFallbackOverride(task, {
          provider: prov,
          model: fbOverride?.provider === prov ? (fbOverride.model || "") : "",
          effort: fbOverride?.effort || "",
          accountDir: "",
        }, cx) : null,
      })))
      .when(Boolean(fbOverride) && fbMatchingAccounts.length > 0, (e) => e.child(
        btn(t, `fb-acct-${task.id}`, `acct: ${fbAccountLabel}`, cycleFbAccount, { disabled: !editable, tip: "Cycle fallback account" }),
      ))
      .when(Boolean(fbOverride), (e) => e
        .child(h_flex().gap(4).items_center()
          .child(div().text_size(11).text_color(t.dim).child("Model"))
          .child(div().w(116).px(6).py(2).rounded(5).border_1().border_color(t.input).bg(t.background).text_size(11)
            .on_mouse_down("left", (_e, cx) => { try { fallbackModelInput.focus(); } catch { /* ignore */ } cx.stop_propagation(); })
            .child(Input.new(fallbackModelInput))))
        .children(EFFORTS.map((eff) => pill(t, eff || "default", (fbOverride.effort || "") === eff ? t.ansi4 : t.dim, {
          id: `fb-eff-${task.id}-${eff || "def"}`,
          onClick: editable ? (cx) => ctx.onSetFallbackOverride(task, { ...fbOverride, effort: eff }, cx) : null,
        })))))
    // Command presets + always-visible editable input
    .child(v_flex().gap(5)
      .child(h_flex().gap(6).items_center().flex_wrap()
        .child(div().w(74).flex_none().text_size(11).text_color(t.muted).child("Command"))
        .children(presets.map((p) => pill(t, p.label, task.command?.preset === p.id ? t.accent : t.muted, {
          id: `preset-${task.id}-${p.id}`,
          onClick: editable ? (cx) => ctx.onPickPreset(task, p.id, cx) : null,
        })))
        .child(div().flex_1())
        .child(pinToggle("command")))
      .child(div().w_full().px(8).py(4).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12)
        .on_mouse_down("left", (_e, cx) => { try { cmdInput.focus(); } catch { /* ignore */ } cx.stop_propagation(); })
        .child(Input.new(cmdInput)))
      .children([ctx.renderSkillCheck?.(task)].filter(Boolean)))
    // Runtime actions when locked / active
    .when(!editable || Boolean(task.runtime?.lastError), (e) => e.child(
      h_flex().min_w(0).gap(8).items_center()
        .when(Boolean(task.runtime?.lastError), (x) => x.child(div().flex_1().min_w(0).text_size(11).text_color(t.ansi1).truncate().child(task.runtime.lastError)))
        .when(!task.runtime?.lastError, (x) => x.child(div().flex_1().min_w(0).text_size(11).text_color(t.dim).child("Task is running or finished (read-only).")))
        .when(Boolean(task.runtime?.spaceId), (x) => x.child(btn(t, `focus-${task.id}`, "Focus", (cx) => ctx.onFocusTask(task, cx))))
        .when(Boolean(task.runtime?.spaceId) && ["running", "blocked", "failed", "rate_limited"].includes(task.status), (x) => x.child(btn(t, `fb-btn-${task.id}`, "Fallback", (cx) => ctx.onManualFallback(task, cx), { tip: "Switch to next fallback profile in the same worktree" })))
        .when(task.status === "done" || task.status === "rate_limited" || task.status === "failed", (x) => x.child(btn(t, `retry-${task.id}`, "Retry", (cx) => ctx.onRetryTask(task, cx), { kind: "primary" })))
        .when(task.status === "running" || task.status === "blocked", (x) => x.child(btn(t, `cancel-${task.id}`, "Cancel", (cx) => ctx.onCancelTask(task, cx), { kind: "danger" }))),
    ));
}

export function renderRepoPickerModal(t, { picker, repos, query, searchInput, onPick, onFilterMachine, onClose }) {
  const q = String(query ?? "").trim().toLowerCase();
  const machineNames = [...new Set((repos ?? []).map((r) => r.machine || "local"))];
  const filtered = (repos ?? []).filter((r) => {
    if (picker.machineFilter && picker.machineFilter !== "all" && (r.machine || "local") !== picker.machineFilter) return false;
    if (!q) return true;
    const hay = `${r.name || ""} ${r.localPath || ""} ${r.repoRemote || ""} ${r.root || ""}`.toLowerCase();
    return hay.includes(q);
  });

  return div().id("repo-picker-backdrop").absolute().inset_0().bg("#00000088")
    .flex().items_center().justify_center()
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClose(cx); })
    .child(v_flex().id("repo-picker-card").w(560).rounded(10).border_1().border_color(t.border).bg(t.background).overflow_hidden()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().flex_none().px(14).py(10).gap(8).items_center().border_b_1().border_color(t.border).bg(t.surface)
        .child(svg(iconPath("repo")).size(14).text_color(t.accent))
        .child(div().flex_1().text_size(13).font_medium().text_color(t.foreground).child("Select repository"))
        .child(div().text_size(11).text_color(t.dim).child(`${filtered.length}`))
        .child(iconBtn(t, "repo-picker-close", "close", onClose, { tip: "Close" })))
      .child(v_flex().flex_none().p(10).gap(8).border_b_1().border_color(t.border)
        .child(div().w_full().px(8).py(4).rounded(6).border_1().border_color(t.input).bg(t.surface).text_size(12)
          .on_mouse_down("left", (_e, cx) => { try { searchInput.focus(); } catch { /* ignore */ } cx.stop_propagation(); })
          .child(Input.new(searchInput)))
        .when(machineNames.length > 1, (e) => e.child(
          h_flex().gap(6).flex_wrap()
            .child(pill(t, "All", (picker.machineFilter || "all") === "all" ? t.accent : t.muted, { id: "rp-m-all", onClick: (cx) => onFilterMachine("all", cx) }))
            .children(machineNames.map((m) => pill(t, m, picker.machineFilter === m ? t.accent : t.muted, { id: `rp-m-${m}`, onClick: (cx) => onFilterMachine(m, cx) }))),
        )))
      .child(v_flex().id("repo-picker-list").w_full().h(380).p(8).gap(4).overflow_y_scrollbar()
        .when(!filtered.length, (e) => e.child(div().p(14).text_size(12).text_color(t.dim).child("No matching repositories found.")))
        .children(filtered.slice(0, 120).map((r) => {
          const pathText = r.localPath || r.machinePaths?.[r.machine] || r.repoRemote || "";
          return h_flex().id(`rp-${r.name}-${pathText}`).px(10).py(7).gap(8).items_center().rounded(6).cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); onPick(r, cx); })
            .child(svg(iconPath("repo")).size(13).text_color(t.muted))
            .child(v_flex().flex_1().min_w(0).gap(1)
              .child(div().text_size(12).font_medium().text_color(t.foreground).truncate().child(r.name))
              .child(div().text_size(11).text_color(t.dim).truncate().child(pathText)))
            .when(r.machine && r.machine !== "local", (e) => e.child(pill(t, r.machine, t.ansi5)));
        }))));
}

export function renderBranchPickerModal(t, { picker, query, searchInput, onPick, onPickAuto, onSelectSource, onRefresh, onClose }) {
  const q = String(query ?? "").trim().toLowerCase();
  const isBase = picker.target === "base";
  const all = picker.branches ?? [];

  const groups = new Map();
  for (const b of all) {
    const key = b.remote ?? "local";
    if (!groups.has(key)) groups.set(key, { key, label: b.remote || "Local", items: [] });
    const full = b.remote ? `${b.remote}/${b.name}` : b.name;
    if (!q || full.toLowerCase().includes(q) || String(b.oid ?? "").startsWith(q)) {
      const list = groups.get(key).items;
      if (b.highlight || b.ref === "HEAD") list.unshift(b);
      else list.push(b);
    }
  }
  const rank = (g) => (g.key === "origin" ? 0 : g.key === "local" ? 2 : 1);
  const sortedGroups = [...groups.values()].sort((a, b) => rank(a) - rank(b));
  const activeGroup = sortedGroups.find((g) => g.key === picker.sourceTab && g.items.length)
    ?? sortedGroups.find((g) => g.items.length)
    ?? sortedGroups[0];
  const visibleItems = (activeGroup?.items ?? []).slice(0, 120);

  return div().id("branch-picker-backdrop").absolute().inset_0().bg("#00000088")
    .flex().items_center().justify_center()
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClose(cx); })
    .child(v_flex().id("branch-picker-card").w(560).rounded(10).border_1().border_color(t.border).bg(t.background).overflow_hidden()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().flex_none().px(14).py(10).gap(8).items_center().border_b_1().border_color(t.border).bg(t.surface)
        .child(svg(iconPath("branch")).size(14).text_color(t.accent))
        .child(div().flex_1().text_size(13).font_medium().text_color(t.foreground).child(isBase ? "Choose base branch" : "Choose existing branch"))
        .child(iconBtn(t, "bp-refresh", "refresh", onRefresh, { tip: "Refresh branches" }))
        .child(iconBtn(t, "bp-close", "close", onClose, { tip: "Close" })))
      .child(v_flex().flex_none().p(10).gap(8).border_b_1().border_color(t.border)
        .child(div().w_full().px(8).py(4).rounded(6).border_1().border_color(t.input).bg(t.surface).text_size(12)
          .on_mouse_down("left", (_e, cx) => { try { searchInput.focus(); } catch { /* ignore */ } cx.stop_propagation(); })
          .child(Input.new(searchInput)))
        .when(sortedGroups.length > 0, (e) => e.child(
          h_flex().gap(6).flex_wrap()
            .children(sortedGroups.map((g) => pill(t, `${g.label} (${g.items.length})`, activeGroup?.key === g.key ? t.accent : t.muted, {
              id: `bp-src-${g.key}`,
              onClick: (cx) => onSelectSource(g.key, cx),
            }))),
        )))
      .child(v_flex().id("branch-picker-list").w_full().h(360).p(8).gap(4).overflow_y_scrollbar()
        .when(isBase && !picker.loading && !picker.error, (e) => e.child(
          h_flex().id("bp-auto").px(10).py(7).gap(8).items_center().rounded(6).cursor_pointer()
            .border_1().border_color(tint(t.accent, "44")).bg(tint(t.accent, "10"))
            .hover((s) => s.bg(tint(t.accent, "1f")))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); onPickAuto(cx); })
            .child(svg(iconPath("sparkles")).size(13).text_color(t.accent))
            .child(v_flex().flex_1().min_w(0).gap(1)
              .child(div().text_size(12).font_medium().text_color(t.foreground).child(picker.isHotfix ? "Auto (production)" : "Auto (main / master)"))
              .child(div().text_size(11).text_color(t.dim).child("Uses origin/main or origin/master for features; origin/production* only for hotfixes"))),
        ))
        .when(picker.loading, (e) => e.child(
          loadingRow(t, MOD, "Loading branches from PowerMods Core…").p(16).justify_center(),
        ))
        .when(Boolean(picker.error) && !picker.loading, (e) => e.child(
          div().p(14).text_size(12).text_color(t.ansi1).child(picker.error),
        ))
        .when(!picker.loading && !picker.error && !visibleItems.length, (e) => e.child(
          div().p(14).text_size(12).text_color(t.dim).child("No matching branches."),
        ))
        .when(!picker.loading && !picker.error, (e) => e.children(visibleItems.map((b) => {
          const status = b.disabled ? "In use" : b.offline ? "Cached" : b.diff ? "Differs" : b.highlight ? "Default" : "";
          const sColor = b.disabled ? t.muted : b.offline || b.diff ? t.ansi3 : t.accent;
          const disabledPick = !isBase && b.disabled;
          return h_flex().id(`bp-${b.ref}`).px(10).py(6).gap(8).items_center().rounded(6)
            .when(disabledPick, (x) => x.opacity(0.55))
            .when(!disabledPick, (x) => x.cursor_pointer().hover((s) => s.bg(t.hover))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => { cx.stop_propagation(); onPick(b, cx); }))
            .child(svg(iconPath("branch")).size(13).text_color(b.highlight ? t.accent : t.muted))
            .child(v_flex().flex_1().min_w(0).gap(1)
              .child(div().text_size(12).font_medium().text_color(t.foreground).truncate().child(b.name))
              .child(div().text_size(10.5).text_color(t.dim).child(`${b.remote || "local"} · ${String(b.oid ?? "").slice(0, 8)}`)))
            .when(Boolean(status), (x) => x.child(pill(t, status, sColor)));
        })))));
}

export function renderJiraPickerModal(t, { picker, query, searchInput, existingKeys, onSelectTarget, onSearch, onRefresh, onPick, onClose }) {
  const filtered = filterJiraIssues(picker.issues ?? [], query);
  const addedSet = existingKeys instanceof Set ? existingKeys : new Set(existingKeys ?? []);
  const targets = picker.targets ?? [];

  return div().id("jira-picker-backdrop").absolute().inset_0().bg("#00000088")
    .flex().items_center().justify_center()
    .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); onClose(cx); })
    .child(v_flex().id("jira-picker-card").w(620).rounded(10).border_1().border_color(t.border).bg(t.background).overflow_hidden()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().flex_none().px(14).py(10).gap(8).items_center().border_b_1().border_color(t.border).bg(t.surface)
        .child(svg(iconPath("inbox")).size(14).text_color(t.accent))
        .child(div().flex_1().text_size(13).font_medium().text_color(t.foreground).child("Add task from Jira"))
        .child(div().text_size(11).text_color(t.dim).child(`${filtered.length}`))
        .child(iconBtn(t, "jp-refresh", "refresh", onRefresh, { tip: "Reload issues from Jira" }))
        .child(iconBtn(t, "jp-close", "close", onClose, { tip: "Close" })))
      .child(v_flex().flex_none().p(10).gap(8).border_b_1().border_color(t.border)
        .child(h_flex().gap(6).items_center()
          .child(div().flex_1().px(8).py(4).rounded(6).border_1().border_color(t.input).bg(t.surface).text_size(12)
            .on_mouse_down("left", (_e, cx) => { try { searchInput.focus(); } catch { /* ignore */ } cx.stop_propagation(); })
            .on_key_down((e, cx) => {
              if (e.key === "enter" || e.key === "return") {
                cx.stop_propagation();
                onSearch(cx);
              }
            })
            .child(Input.new(searchInput)))
          .child(btn(t, "jp-search", "Search", onSearch, { kind: "primary", disabled: !targets.length || picker.loading, tip: "Query Jira remotely by key or text" })))
        .when(targets.length > 1, (e) => e.child(
          h_flex().gap(6).flex_wrap()
            .children(targets.map((tg) => pill(t, tg.label, picker.targetId === tg.id ? t.accent : t.muted, {
              id: `jp-tgt-${tg.id}`,
              onClick: (cx) => onSelectTarget(tg, cx),
            }))),
        )))
      .child(v_flex().id("jira-picker-list").w_full().h(380).p(8).gap(4).overflow_y_scrollbar()
        .when(picker.loading, (e) => e.child(
          loadingRow(t, MOD, "Loading issues from Jira…").p(16).justify_center(),
        ))
        .when(Boolean(picker.error) && !picker.loading, (e) => e.child(
          div().p(14).text_size(12).text_color(t.ansi1).child(picker.error),
        ))
        .when(!picker.loading && !picker.error && !filtered.length, (e) => e.child(
          div().p(14).text_size(12).text_color(t.dim).child("No matching issues. Press Search or Enter to query Jira directly by key (e.g. WIN-3730)."),
        ))
        .when(!picker.loading && !picker.error, (e) => e.children(filtered.slice(0, 80).map((it) => {
          const added = addedSet.has(it.dedupeKey);
          const meta = [it.issueType, it.status, ...(it.components ?? []), it.assignee].filter(Boolean).join(" · ");
          return h_flex().id(`jp-${it.dedupeKey}`).px(10).py(7).gap(8).items_center().rounded(6)
            .when(added, (x) => x.opacity(0.6))
            .when(!added, (x) => x.cursor_pointer().hover((s) => s.bg(t.hover))
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .on_click((_e, cx) => { cx.stop_propagation(); onPick(it, cx); }))
            .child(v_flex().flex_1().min_w(0).gap(2)
              .child(h_flex().gap(6).items_center().min_w(0)
                .child(div().flex_none().text_size(11.5).font_medium().text_color(t.accent).child(it.key))
                .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(it.title)))
              .when(Boolean(meta), (x) => x.child(div().text_size(10.5).text_color(t.dim).truncate().child(meta))))
            .when(added, (x) => x.child(pill(t, "Added", t.ansi2)))
            .when(!added && isQaStatus(it.status), (x) => x.child(pill(t, "QA", t.ansi5)))
            .when(!added, (x) => x.child(pill(t, "+ Add", t.accent)));
        }))))
      .child(h_flex().flex_none().px(14).py(8).gap(8).items_center().border_t_1().border_color(t.border).bg(t.surface)
        .child(div().flex_1().min_w(0).whitespace_normal().text_size(11).text_color(t.dim).child("Click an issue to add it to this batch. Press Enter or Search to query Jira remotely."))
        .child(btn(t, "jp-done", "Done", onClose))));
}

function renderDecisionsSection(t, decisions) {
  return v_flex().gap(6)
    .child(div().text_size(12).font_medium().text_color(t.foreground).child(`Autonomous decisions (${decisions.length})`))
    .children(decisions.map((d) => v_flex().px(10).py(8).gap(4)
      .rounded(6).border_1().border_color(t.border).bg(t.surface)
      .child(h_flex().gap(6).items_center().flex_wrap()
        .child(pill(t, d.id, t.ansi5))
        .when(Boolean(d.taskKey), (e) => e.child(pill(t, d.taskKey, t.accent)))
        .when(d.at, (e) => e.child(div().text_size(10.5).text_color(t.dim).child(d.at.slice(0, 19).replace("T", " ")))))
      .when(Boolean(d.choice), (e) => e.child(div().w_full().min_w(0).whitespace_normal().text_size(12).line_height("17px").font_medium().text_color(t.foreground).child(d.choice)))
      .when(Boolean(d.question), (e) => e.child(div().w_full().min_w(0).whitespace_normal().text_size(11.5).line_height("17px").text_color(t.muted).child(`Q: ${d.question}`)))
      .when(Boolean(d.reason), (e) => e.child(div().w_full().min_w(0).whitespace_normal().text_size(11).line_height("17px").text_color(t.dim).child(`Why: ${d.reason}`)))));
}

function renderLearningsSection(t, learnings) {
  const color = { applied: t.ansi2, declined: t.ansi1, logged: t.dim };
  const line = (size, tone, text) => div().w_full().min_w(0).whitespace_normal().text_size(size).line_height("17px").text_color(tone).child(text);
  return v_flex().gap(6)
    .child(div().text_size(12).font_medium().text_color(t.foreground).child(`Learnings (${learnings.length})`))
    .children(learnings.map((l, i) => v_flex().px(10).py(8).gap(4)
      .rounded(6).border_1().border_color(t.border).bg(t.surface)
      .child(h_flex().gap(6).items_center().flex_wrap()
        .child(pill(t, l.id, t.ansi4))
        .child(pill(t, l.type, t.muted))
        .when(Boolean(l.taskKey), (e) => e.child(pill(t, l.taskKey, t.accent)))
        .child(pill(t, l.status, color[l.status]))
        .when(Boolean(l.link), (e) => e.child(pill(t, "Open link", t.accent, { id: `learning-link-${i}`, tip: l.link, onClick: () => openUrl(l.link) })))
        .when(Boolean(l.at), (e) => e.child(div().text_size(10.5).text_color(t.dim).child(l.at.slice(0, 19).replace("T", " ")))))
      .when(Boolean(l.summary), (e) => e.child(line(12, t.foreground, l.summary)))
      .when(Boolean(l.rule), (e) => e.child(line(11.5, t.muted, `Rule${l.file ? ` (${l.file})` : ""}: ${l.rule}`)))
      .when(Boolean(l.evidence), (e) => e.child(line(11, t.dim, `Evidence: ${l.evidence}`)))));
}

function openUrl(url) {
  if (!/^https?:\/\/[^\s]+$/i.test(url ?? "")) return;
  const os = (() => { try { return appWindow().platform; } catch { return "macos"; } })();
  const [cmd, args] = os === "windows"
    ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
    : os === "linux"
      ? ["xdg-open", [url]]
      : ["open", [url]];
  exec(cmd, args).catch(() => null);
}

function fenceFor(text) {
  const s = String(text ?? "");
  let longest = 0;
  for (const m of s.matchAll(/`+/g)) {
    if (m[0].length > longest) longest = m[0].length;
  }
  return "`".repeat(Math.max(3, longest + 1));
}

function mdKey(prefix, text) {
  const s = String(text ?? "");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${prefix}-${s.length}-${(h >>> 0).toString(36)}`;
}

function renderMarkdownBox(t, prefix, markdown, { textSize = 12.5 } = {}) {
  return div().w_full().min_w(0)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(TextView.markdown(mdKey(prefix, markdown), markdown)
      .raw_html(false)
      .w_full()
      .text_size(textSize)
      .text_color(t.foreground)
      .selectable(true)
      .scrollable(false)
      .on_link_click((url) => openUrl(url)));
}

export function renderReportView(t, batch, handlers, { view = "summary", markdownSource = false } = {}) {
  const report = batch?.report;
  const decisions = report
    ? (Array.isArray(report.decisions) && report.decisions.length ? report.decisions : normalizeDecisions(batch))
    : normalizeDecisions(batch);
  const learnings = normalizeLearnings(batch);

  if (!report && decisions.length === 0 && learnings.length === 0) {
    return v_flex().flex_1().items_center().justify_center().p(24).gap(8)
      .child(div().text_size(13).text_color(t.muted).child("No report generated yet."))
      .child(div().text_size(12).text_color(t.dim).child("Pilot builds the structured report and AI executive summary automatically when a batch finishes."))
      .when(Boolean(batch?.tasks?.length), (e) => e.child(
        btn(t, "report-gen-empty", "Generate report", handlers.onRegenerate, { icon: "refresh" }),
      ));
  }

  if (!report) {
    return v_flex().id("pilot-report").flex_1().min_h(0).p(14).gap(12).overflow_y_scrollbar()
      .child(h_flex().min_w(0).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().font_medium().text_size(14).child(`Report — ${batch.title}`))
        .child(btn(t, "report-gen-live", "Generate report", handlers.onRegenerate, { icon: "refresh" })))
      .when(decisions.length > 0, (e) => e.child(renderDecisionsSection(t, decisions)))
      .when(learnings.length > 0, (e) => e.child(renderLearningsSection(t, learnings)));
  }

  const header = h_flex().min_w(0).gap(8).items_center()
    .child(div().flex_1().min_w(0).truncate().font_medium().text_size(14).child(`Report — ${batch.title}`))
    .child(pill(t, "Summary", view === "summary" ? t.accent : t.muted, {
      id: "report-view-summary",
      onClick: (cx) => handlers.onChangeView?.("summary", cx),
    }))
    .child(pill(t, "Markdown", view === "markdown" ? t.accent : t.muted, {
      id: "report-view-markdown",
      onClick: (cx) => handlers.onChangeView?.("markdown", cx),
    }))
    .child(btn(t, "report-regen", "Regenerate summary", handlers.onRegenerate, { icon: "refresh" }))
    .child(btn(t, "report-copy", "Copy Markdown", handlers.onCopy, { kind: "primary" }));

  if (view === "markdown") {
    const md = formatReportMarkdown(currentReport(batch));
    const fence = fenceFor(md);
    return v_flex().id("pilot-report").flex_1().min_w(0).min_h(0).p(14).gap(12).overflow_y_scrollbar()
      .child(header)
      .child(v_flex().w_full().min_w(0).p(14).gap(10).rounded(8).border_1().border_color(t.border).bg(t.surface)
        .child(h_flex().w_full().min_w(0).gap(6).items_center()
          .child(div().flex_1().min_w(0).text_size(12).font_medium().text_color(t.muted).child("Markdown preview"))
          .child(pill(t, "Rendered", !markdownSource ? t.accent : t.muted, {
            id: "report-md-rendered",
            onClick: (cx) => handlers.onToggleSource?.(false, cx),
          }))
          .child(pill(t, "Source", markdownSource ? t.accent : t.muted, {
            id: "report-md-source",
            onClick: (cx) => handlers.onToggleSource?.(true, cx),
          })))
        .child(markdownSource
          ? renderMarkdownBox(t, `pilot-rep-src-${batch.id}`, `${fence}markdown\n${md.replace(/\s+$/, "")}\n${fence}`, { textSize: 12 })
          : renderMarkdownBox(t, `pilot-rep-md-${batch.id}`, md, { textSize: 13 })));
  }

  const c = report.counts ?? {};
  return v_flex().id("pilot-report").flex_1().min_w(0).min_h(0).p(14).gap(12).overflow_y_scrollbar()
    .child(header)
    .child(h_flex().gap(8).flex_wrap()
      .child(pill(t, `${c.done ?? 0}/${c.total ?? 0} done`, t.ansi2))
      .child(pill(t, `${c.failed ?? 0} failed`, c.failed ? t.ansi1 : t.muted))
      .child(pill(t, `${c.rateLimited ?? 0} rate-limited`, c.rateLimited ? t.ansi3 : t.muted))
      .child(pill(t, `${c.fallbacks ?? 0} fallbacks`, t.ansi4))
      .when(decisions.length > 0, (e) => e.child(pill(t, `${decisions.length} ${decisions.length === 1 ? "decision" : "decisions"}`, t.ansi5)))
      .when(learnings.length > 0, (e) => e.child(pill(t, `${learnings.length} ${learnings.length === 1 ? "learning" : "learnings"}`, t.ansi4)))
      .child(pill(t, `${c.cleaned ?? 0} cleaned`, t.ansi2))
      .child(pill(t, formatDuration(report.totalDurationSec), t.muted)))
    .child(v_flex().w_full().min_w(0).p(12).gap(6).rounded(8).border_1().border_color(t.border).bg(t.surface)
      .child(div().text_size(12).font_medium().text_color(t.foreground).child("Executive summary"))
      .child(report.aiSummary
        ? renderMarkdownBox(t, `pilot-rep-sum-${batch.id}`, report.aiSummary, { textSize: 12.5 })
        : div().w_full().min_w(0).whitespace_normal().text_size(12).line_height("18px").text_color(t.dim)
          .child(report.aiSummaryStatus === "running" ? "Generating AI executive summary…" : "Summary pending.")))
    .when(decisions.length > 0, (e) => e.child(renderDecisionsSection(t, decisions)))
    .when(learnings.length > 0, (e) => e.child(renderLearningsSection(t, learnings)))
    .child(v_flex().gap(6)
      .child(div().text_size(12).font_medium().text_color(t.foreground).child("Tasks & cleanup log"))
      .children((report.tasks ?? []).map((rt) => h_flex().px(10).py(6).gap(8).items_center()
        .rounded(6).border_1().border_color(t.border).bg(t.surface).text_size(12)
        .child(pill(t, rt.status, statusColor(rt.status, t)))
        .child(div().w(84).flex_none().font_medium().truncate().child(rt.key))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(rt.title))
        .child(div().text_size(11).text_color(t.dim).child(rt.branch || "—"))
        .child(div().text_size(11).text_color(t.dim).child(`${rt.commitsCount}c`))
        .child(pill(t, rt.cleanup?.state || "pending", rt.cleanup?.state === "cleaned" ? t.ansi2 : rt.cleanup?.state === "error" ? t.ansi1 : t.dim)))));
}

/** The parts that the shared skill check (skill-check.js) draws with. */
export function skillUi(t) {
  return {
    fs: { meta: 12, tiny: 11 },
    icon: (name, color, size) => svg(iconPath(name)).size(size).flex_none().text_color(color),
    hint: (text) => div().text_size(11).text_color(t.dim).child(text),
    button: (id, label, _kind, enabled, onClick) => btn(t, id, label, onClick, { disabled: !enabled }),
    chip: (id, label, on, onClick) => pill(t, label, on ? t.accent : t.muted, { id, onClick }),
  };
}
