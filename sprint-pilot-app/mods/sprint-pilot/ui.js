// Shared GPUI primitives for Sprint Pilot (follows git-dash / powermods-core visual language).

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { props, shared, closeOverlay, exec, window as appWindow } from "herdr";
import { buildStrategyProgressState, formatElapsed } from "./strategy-model.js";

export const SPINNER = "mods/sprint-pilot/spinner.svg";
export const iconPath = (name) => `mods/sprint-pilot/icons/${name}.svg`;

export const tint = (color, alpha = "22") => (/^#[0-9a-f]{6}$/i.test(color || "") ? color + alpha : color);

const dialogId = () => props()?.overlay ?? shared("kanban.panelDialog")?.id ?? null;

export function closeDialog() {
  const id = dialogId();
  if (!id) return false;
  closeOverlay(id);
  return true;
}

export function dialogKeys(el, handle) {
  return el.track_focus(handle)
    .on_mouse_down("left", () => { if (dialogId()) handle.focus(); })
    .on_key_down((e, cx) => { if (e.key === "escape" && closeDialog()) cx.stop_propagation(); });
}

export function openUrl(url) {
  const target = String(url ?? "").trim();
  if (!/^(https?|slack):\/\//i.test(target) || /[\r\n\0]/.test(target)) return;
  let os = "windows";
  try { os = appWindow().platform; } catch { /* default */ }
  if (os === "windows") {
    const safe = target.replace(/'/g, "''");
    exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", `Start-Process -FilePath '${safe}'`]).catch(() => {});
  } else if (os === "macos") {
    exec("open", [target]).catch(() => {});
  } else {
    exec("xdg-open", [target]).catch(() => {});
  }
}

/** Tinted rounded square icon container matching powermods-core / mods-hub. */
export function iconTile(t, name, color, size = 26, { rawPath = null } = {}) {
  const fg = color || t.accent;
  const r = Math.max(5, Math.round(size * 0.28));
  const ic = Math.max(11, Math.round(size * 0.54));
  return div().size(size).flex_none().flex().items_center().justify_center()
    .rounded(r).bg(tint(fg, "20")).border_1().border_color(tint(fg, "38"))
    .child(svg(rawPath || iconPath(name)).size(ic).flex_none().text_color(fg));
}

export function pill(t, label, color, { bgAlpha = "22", mono = false, id = null, tip = "", icon = "" } = {}) {
  const fg = color || t.muted;
  return h_flex().when(Boolean(id), (e) => e.id(id)).h(20).px(6).gap(4).flex_none().items_center().rounded(5).text_size(10.5)
    .bg(tint(fg, bgAlpha)).border_1().border_color(tint(fg, "33")).text_color(fg).font_medium()
    .when(mono, (e) => e.font_family("JetBrains Mono"))
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .when(Boolean(icon), (e) => e.child(svg(iconPath(icon)).size(10.5).flex_none().text_color(fg)))
    .child(div().truncate().child(label));
}

export function btn(t, id, label, onClick, { kind = "plain", small = false, disabled = false, tip = "", icon = "", spin = false } = {}) {
  const isPrimary = kind === "primary";
  const isWarn = kind === "warn";
  const isAccent = kind === "accent";
  const isSuccess = kind === "success";
  const bg = isPrimary
    ? t.accent
    : isWarn
      ? tint(t.ansi3, "24")
      : isSuccess
        ? tint(t.ansi2, "24")
        : isAccent
          ? tint(t.accent, "22")
          : t.raised;
  const fg = isPrimary
    ? (t.background || "#111111")
    : isWarn
      ? t.ansi3
      : isSuccess
        ? t.ansi2
        : isAccent
          ? t.accent
          : t.foreground;
  const border = isPrimary
    ? t.accent
    : isWarn
      ? tint(t.ansi3, "55")
      : isSuccess
        ? tint(t.ansi2, "55")
        : isAccent
          ? tint(t.accent, "55")
          : t.border;
  const iconSize = small ? 11.5 : 13;
  return h_flex().id(id).flex_none().items_center().justify_center().gap(5)
    .h(small ? 23 : 28).px(small ? 8 : 11).rounded(6)
    .border_1().border_color(border).bg(bg).text_color(fg)
    .text_size(small ? 10.5 : 11.5).font_medium()
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .when(disabled, (e) => e.opacity(0.45))
    .when(!disabled, (e) => e.cursor_pointer().hover((s) => s.opacity(0.88)).on_click((e, cx) => onClick(e, cx)))
    .when(spin, (e) => e.child(svg(SPINNER).size(iconSize).flex_none().text_color(fg).spin(900)))
    .when(!spin && Boolean(icon), (e) => e.child(svg(iconPath(icon)).size(iconSize).flex_none().text_color(fg)))
    .child(div().truncate().child(label));
}

/** Compact square icon button for header utilities and card chrome. */
export function iconBtn(t, id, iconName, onClick, { active = false, disabled = false, spin = false, tip = "", size = 25, iconSize = 13.5, color = null } = {}) {
  const fg = disabled ? t.dim : (color || (active || spin ? t.accent : t.muted));
  return div().id(id).size(size).flex_none().flex().items_center().justify_center().rounded(6)
    .when(active, (e) => e.border_1().border_color(tint(t.accent, "55")).bg(tint(t.accent, "20")))
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .when(disabled, (e) => e.opacity(0.45))
    .when(!disabled, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((e, cx) => onClick(e, cx)))
    .child(spin
      ? svg(SPINNER).size(iconSize).flex_none().text_color(fg).spin(900)
      : svg(iconPath(iconName)).size(iconSize).flex_none().text_color(fg));
}

export function priorityColor(t, priority) {
  const p = String(priority ?? "").toLowerCase();
  if (p === "highest") return t.ansi1;
  if (p === "high") return t.ansi3;
  if (p === "medium") return t.accent;
  return t.dim;
}

export function stepStatusColor(t, status) {
  if (status === "running") return t.accent;
  if (status === "done") return t.ansi2;
  if (status === "needs_input" || status === "blocked") return t.ansi3;
  if (status === "failed") return t.ansi1;
  return t.muted;
}

export function needsKindMeta(t, kind) {
  switch (kind) {
    case "agent_blocked": return { label: "BLOCKED", icon: "alert", color: t.ansi1, tip: "A live coding agent working on this task is blocked and waiting for your answer." };
    case "reopened": return { label: "REOPENED", icon: "refresh", color: t.ansi3, tip: "This issue was reopened or returned from a completed status." };
    case "status_drift": return { label: "DRIFT", icon: "zap", color: t.accent, tip: "Local git/agent/PR activity does not match the current Jira status." };
    case "pr_feedback": return { label: "PR", icon: "branch", color: t.ansi1, tip: "An open pull request has requested changes or merge conflicts." };
    case "slack_pending": return { label: "SLACK", icon: "message", color: t.ansi5 || t.accent, tip: "Pending Slack mention, DM, thread reply, or saved item awaiting your action." };
    case "new_comment": return { label: "COMMENT", icon: "message", color: t.ansi6 || t.accent, tip: "Another user posted a newer comment on this Jira issue." };
    case "agent_done": return { label: "DONE", icon: "check", color: t.ansi2, tip: "A live coding agent finished its turn on this task." };
    default: return { label: "INFO", icon: "alert", color: t.muted, tip: "Actionable update detected for this item." };
  }
}

export function originMeta(t, kind) {
  if (kind === "slack") return { label: "SLACK", icon: "message", color: t.ansi5 || t.accent, tip: "Originated from a Slack mention, DM, thread, or saved item." };
  if (kind === "adhoc") return { label: "ADHOC", icon: "plus", color: t.ansi6 || t.muted, tip: "Ad-hoc task added manually in Sprint Pilot." };
  return { label: "JIRA", icon: "layers", color: t.accent, tip: "Synced from your Jira Cloud sprint." };
}

function styledInput(t, state) {
  return div().px(8).py(5).rounded(6).border_1().border_color(t.input || t.border).bg(t.background)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(Input.new(state).text_size(11.5).text_color(t.foreground));
}

/** 4-tile ambient KPI summary strip rendered beneath the header. */
export function renderKpiStrip(t, {
  needsCount = 0,
  driftCount = 0,
  slackCount = 0,
  blockedCount = 0,
  waveCount = 0,
  trackCount = 0,
  stepCount = 0,
  strategyMode = "deterministic",
  strategyRun = null,
  orchStatus = null,
  mismatch = null,
  machineId = "local",
  onFocusNeeds,
  onStrategy = null,
  onOrch,
  onHandover,
}) {
  const attColor = blockedCount > 0 ? t.ansi1 : needsCount > 0 ? t.ansi3 : t.ansi2;
  const attSub = needsCount === 0
    ? "No drift, blockers, or alerts"
    : [
      blockedCount > 0 ? `${blockedCount} blocked` : "",
      driftCount > 0 ? `${driftCount} drift` : "",
      slackCount > 0 ? `${slackCount} Slack` : "",
    ].filter(Boolean).join(" · ") || `${needsCount} actionable`;

  const stratRunning = strategyRun?.status === "running";
  const stratReady = strategyRun?.status === "ready";
  const stratLabel = stratRunning
    ? `Refining ${formatElapsed(Date.now() - (Number(strategyRun.startedAt) || Date.now()))}`
    : stratReady
      ? "AI Ready"
      : (strategyMode === "deep" ? "AI Deep" : strategyMode === "fast" ? "AI Fast" : "Deterministic");
  const stratColor = stratRunning ? t.accent : stratReady ? t.ansi2 : (strategyMode === "deep" || strategyMode === "fast" ? t.accent : t.muted);
  const stratSub = stratRunning
    ? (strategyRun.mode === "deep" ? "Deep code scan running in background" : "Fast metadata pass running in background")
    : stratReady
      ? "Proposal ready — click to review & apply"
      : `${waveCount} wave${waveCount === 1 ? "" : "s"}, ${trackCount} parallel track${trackCount === 1 ? "" : "s"}`;

  const orchRunning = Boolean(orchStatus?.running);
  const orchColor = orchRunning ? t.ansi2 : t.accent;
  const orchTitle = orchRunning ? `Running · ${orchStatus.status}` : "Ready to launch";
  const orchSub = orchRunning ? "Click to focus Orchestrator tab" : "Uses PowerMods Core Bridge";

  const isHo = Boolean(mismatch?.isHandover);
  const hoColor = isHo ? t.ansi3 : t.muted;
  const hoTitle = isHo ? `From ${mismatch.fromMachine}` : machineId || "local";
  const hoSub = isHo ? "Paused — click to resume here" : "Local checkpoint active";

  const card = (id, color, icon, title, value, sub, { activeTint = false, onClick = null, tip = "", badge = null } = {}) =>
    h_flex().id(id).flex_1().min_w(0).px(10).py(8).gap(9).items_center().rounded(8)
      .border_1().border_color(activeTint ? tint(color, "55") : t.border)
      .bg(activeTint ? tint(color, "12") : t.surface)
      .when(Boolean(tip), (e) => e.tooltip(tip))
      .when(Boolean(onClick), (e) => e.cursor_pointer().hover((s) => s.bg(tint(color, "18")).border_color(tint(color, "66"))).on_click(onClick))
      .child(iconTile(t, icon, color, 28))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(5).items_center()
          .child(div().text_size(10).font_medium().text_color(t.dim).truncate().child(title))
          .when(Boolean(badge), (b) => b.child(badge)))
        .child(div().text_size(13).font_medium().text_color(activeTint ? color : t.foreground).truncate().child(value))
        .child(div().text_size(10).text_color(t.muted).truncate().child(sub)));

  return h_flex().w_full().gap(8).items_stretch()
    .child(card(
      "kpi-attention",
      attColor,
      needsCount > 0 ? "alert" : "check",
      "ATTENTION",
      needsCount > 0 ? `${needsCount} item${needsCount === 1 ? "" : "s"}` : "All clear",
      attSub,
      { activeTint: needsCount > 0, onClick: onFocusNeeds, tip: "Toggle the Needs You & Status Drift section." },
    ))
    .child(card(
      "kpi-plan",
      stratReady ? t.ansi2 : t.accent,
      stratRunning ? "sparkles" : "layers",
      "EXECUTION PLAN",
      `${waveCount}W · ${trackCount}T · ${stepCount}S`,
      stratSub,
      {
        activeTint: stratRunning || stratReady,
        onClick: onStrategy,
        badge: pill(t, stratLabel, stratColor, { bgAlpha: "20", mono: stratRunning, icon: stratReady ? "check" : (stratRunning || strategyMode !== "deterministic" ? "sparkles" : "") }),
        tip: "Summary of Waves, Tracks (worktrees), and sequential Steps. Click to open AI Strategy.",
      },
    ))
    .child(card(
      "kpi-orch",
      orchColor,
      "bot",
      "ORCHESTRATOR",
      orchTitle,
      orchSub,
      { activeTint: orchRunning, onClick: onOrch, tip: "Launch or focus the dedicated Orchestrator Agent space." },
    ))
    .child(card(
      "kpi-handover",
      hoColor,
      "handoff",
      "HANDOVER",
      hoTitle,
      hoSub,
      { activeTint: isHo, onClick: onHandover, tip: "Open Multi-Machine Handover (Pause or Resume)." },
    ));
}

/** Full centered loading card with spinner, progress bar, and step-by-step checklist. */
export function renderLoadingCard(t, progress) {
  const pct = Math.max(0, Math.min(100, Math.round(progress?.pct ?? 10)));
  const detail = progress?.detail || "Preparing sprint cockpit…";
  const stages = progress?.stages ?? [];
  const trackW = 396;
  const fillW = Math.max(8, Math.round((trackW * pct) / 100));

  return v_flex().w_full().flex_1().min_h(0).py(48).items_center().justify_center()
    .child(
      v_flex().w(440).p(22).gap(14).rounded(10).border_1().border_color(t.border).bg(t.surface)
        .child(
          h_flex().gap(10).items_center()
            .child(iconTile(t, "layers", t.accent, 30, { rawPath: SPINNER }))
            .child(div().flex_1().text_size(14).font_medium().text_color(t.foreground).child("Loading Sprint Pilot"))
            .child(pill(t, `${pct}%`, t.accent, { bgAlpha: "24", mono: true })),
        )
        .child(div().text_size(11.5).text_color(t.muted).truncate().child(detail))
        .child(
          h_flex().w(trackW).h(6).rounded_full().bg(t.raised).overflow_hidden()
            .child(div().w(fillW).h(6).rounded_full().bg(t.accent)),
        )
        .when(stages.length > 0, (e) => e.child(
          v_flex().pt(2).gap(7).children(stages.map((st) => {
            const isDone = st.state === "done";
            const isActive = st.state === "active";
            return h_flex().gap(8).items_center().text_size(11.5)
              .child(
                h_flex().size(14).flex_none().items_center().justify_center()
                  .when(isDone, (x) => x.child(svg(iconPath("check")).size(12).flex_none().text_color(t.ansi2)))
                  .when(isActive, (x) => x.child(svg(SPINNER).size(12).flex_none().text_color(t.accent).spin(900)))
                  .when(!isDone && !isActive, (x) => x.child(div().size(6).rounded_full().bg(t.dim).opacity(0.45))),
              )
              .child(div().flex_1().min_w(0).truncate()
                .text_color(isDone ? t.muted : isActive ? t.foreground : t.dim)
                .when(isActive, (x) => x.font_medium())
                .child(st.label))
              .when(Boolean(st.note), (x) => x.child(
                div().flex_none().text_size(10.5).font_family("JetBrains Mono").text_color(isActive ? t.accent : t.dim).child(st.note),
              ));
          })),
        )),
    );
}

/** Compact inline progress strip shown beneath the header when refreshing existing data. */
export function renderRefreshBar(t, progress) {
  const pct = Math.max(0, Math.min(100, Math.round(progress?.pct ?? 10)));
  const detail = progress?.detail || "Refreshing…";
  const barW = 140;
  const fillW = Math.max(6, Math.round((barW * pct) / 100));

  return h_flex().flex_none().w_full().px(16).py(6).gap(10).items_center()
    .border_b_1().border_color(tint(t.accent, "44")).bg(tint(t.accent, "12"))
    .child(svg(SPINNER).size(12).flex_none().text_color(t.accent).spin(900))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.foreground).child(detail))
    .child(
      h_flex().w(barW).h(4).flex_none().rounded_full().bg(t.raised).overflow_hidden()
        .child(div().w(fillW).h(4).rounded_full().bg(t.accent)),
    )
    .child(div().flex_none().w(30).text_size(10.5).font_family("JetBrains Mono").text_color(t.accent).child(`${pct}%`));
}

/** Inline picker shown when no Jira transition matches the suggested target status. */
export function renderTransitionPicker(t, picker, { busy, onPick, onCancel }) {
  return v_flex().w_full().p(12).gap(9).rounded(8)
    .border_1().border_color(tint(t.accent, "66")).border_l(3).bg(t.surface)
    .child(h_flex().gap(8).items_center()
      .child(iconTile(t, "zap", t.accent, 24))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(12).font_medium().text_color(t.foreground).child(`Choose a Jira transition for ${picker.key}`))
        .child(div().text_size(10.5).text_color(t.muted).child(`"${picker.suggested}" is not available from "${picker.currentStatus || "current"}". Pick one of the available workflow transitions:`)))
      .child(iconBtn(t, "tr-pick-close", "close", onCancel, { tip: "Cancel transition picker.", size: 24, iconSize: 13 })))
    .child(h_flex().flex_wrap().gap(6).children(
      (picker.transitions ?? []).map((tr) =>
        btn(t, `tr-pick-${tr.id}`, tr.to || tr.name, (_e, cx) => onPick(tr, cx), {
          kind: tr.category === "done" ? "success" : tr.category === "indeterminate" ? "accent" : "plain",
          small: true,
          disabled: busy,
          icon: tr.category === "done" ? "check" : "zap",
          tip: `Run Jira transition "${tr.name}" → "${tr.to}"${tr.screen ? " (opens required fields)" : ""}.`,
        }),
      ),
    ));
}

/** Inline required-fields transition panel when a Jira move has a screen with required fields. */
export function renderTransitionForm(t, form, { busy, error, onToggle, onBack, onSubmit }) {
  return v_flex().w_full().p(12).gap(10).rounded(8)
    .border_1().border_color(tint(t.accent, "66")).border_l(3).bg(t.surface)
    .child(h_flex().gap(8).items_center()
      .child(iconTile(t, "zap", t.accent, 24))
      .child(div().text_size(12).font_medium().text_color(t.foreground).child(`Move ${form.key} → ${form.tr.to}`))
      .child(div().flex_1())
      .child(div().text_size(10.5).text_color(t.muted).child("Required workflow fields")))
    .children(form.fields.map((f) => v_flex().gap(4)
      .child(div().text_size(11).font_medium().text_color(t.foreground).child(f.name))
      .when(f.kind === "choice", (e) => e.child(
        h_flex().flex_wrap().gap(5).children(f.allowed.slice(0, 30).map((opt) => {
          const picked = form.picked.get(f.id)?.has(opt.id);
          return div().id(`tr-opt-${f.id}-${opt.id}`).px(8).py(4).rounded(5).border_1()
            .border_color(picked ? t.accent : t.border)
            .bg(picked ? tint(t.accent, "24") : t.raised)
            .text_size(11).text_color(picked ? t.accent : t.foreground)
            .cursor_pointer()
            .on_click((_e, cx) => onToggle(f, opt.id, cx))
            .child(opt.name);
        })),
      ))
      .when(f.kind === "text" || f.kind === "number", (e) => e.child(styledInput(t, form.picked.get(f.id))))
      .when(f.kind === "other", (e) => e.child(
        div().text_size(10.5).text_color(t.ansi3).child("This field cannot be filled here — complete this transition in Jira."),
      ))))
    .when(Boolean(error), (e) => e.child(div().text_size(11).text_color(t.ansi1).child(error)))
    .child(h_flex().gap(8).items_center()
      .child(btn(t, "tr-form-back", "Back", onBack, { small: true, disabled: busy, icon: "close", tip: "Cancel this Jira transition and return to the sprint view." }))
      .child(div().flex_1())
      .child(btn(t, "tr-form-submit", busy ? "Moving…" : `Move → ${form.tr.to}`, onSubmit, { kind: "primary", small: true, disabled: busy, icon: "zap", spin: busy, tip: `Submit required fields and move ${form.key} to ${form.tr.to} in Jira.` })));
}

/** Inline Slack Web API setup panel (token stored strictly in OS Credential Manager). */
export function renderSlackSetupCard(t, state, { onSave, onDisconnect, onClose }) {
  const auth = state.auth;
  const caps = auth?.capabilities;
  const slkColor = t.ansi5 || t.accent;
  const scopePill = (id, label, active, tip) =>
    pill(t, label, active ? t.ansi2 : t.dim, { bgAlpha: active ? "24" : "18", id, tip, icon: active ? "check" : "" });

  return v_flex().w_full().p(12).gap(10).rounded(8)
    .border_1().border_color(tint(slkColor, "66")).border_l(3).bg(t.surface)
    .child(h_flex().gap(8).items_center()
      .child(iconTile(t, "message", slkColor, 26))
      .child(div().text_size(12.5).font_medium().text_color(t.foreground).child("Slack Connection"))
      .when(Boolean(auth?.ok), (e) => e.child(pill(t, `${auth.team || auth.workspace} · ${auth.tokenType}`, t.ansi2, { bgAlpha: "24", icon: "check" })))
      .child(div().flex_1())
      .child(iconBtn(t, "slk-close", "close", onClose, { tip: "Hide Slack connection settings.", size: 24, iconSize: 13 })))
    .child(div().text_size(11).text_color(t.muted)
      .child("Store a Slack token in your OS Credential Manager (herdr-slack:<workspace>). A User Token (xoxp-) unlocks @mentions, DMs, joined threads, and Saved items."))
    .child(h_flex().gap(8).items_end()
      .child(v_flex().w(180).gap(3)
        .child(div().text_size(10.5).text_color(t.muted).child("Workspace slug"))
        .child(styledInput(t, state.workspaceInput)))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().text_size(10.5).text_color(t.muted).child("Token (xoxp-… or xoxb-…, cleared after save)"))
        .child(styledInput(t, state.tokenInput)))
      .child(btn(t, "slk-save", state.busy ? "Testing…" : "Test & Save", onSave, { kind: "primary", small: true, disabled: state.busy, icon: "check", spin: state.busy, tip: "Validate token via auth.test and save it to your OS Credential Manager." }))
      .when(Boolean(auth?.ok), (e) => e.child(
        btn(t, "slk-disconnect", "Disconnect", onDisconnect, { kind: "warn", small: true, disabled: state.busy, icon: "trash", tip: "Remove the stored Slack token from your OS Credential Manager." }),
      )))
    .when(Boolean(caps), (e) => e.child(
      v_flex().gap(5)
        .child(h_flex().flex_wrap().gap(5)
          .child(scopePill("cap-mentions", "Mentions", caps.mentions, "Requires search:read on a User Token (xoxp-)."))
          .child(scopePill("cap-dms", "DMs", caps.dms, "Requires im:read and im:history."))
          .child(scopePill("cap-threads", "Threads", caps.threads, "Requires search:read or channel history scopes."))
          .child(scopePill("cap-saved", "Saved", caps.saved, "Requires stars:read."))
          .child(scopePill("cap-users", "Names", caps.users, "Requires users:read."))
          .child(scopePill("cap-reply", "Inline reply", caps.reply, "Requires chat:write (always asks for confirmation before sending).")))
        .when(caps.isBotToken, (b) => b.child(
          div().text_size(10.5).text_color(t.ansi3).child("Bot Token (xoxb-) detected: personal @mentions, DMs, and Saved items are unavailable. Use a User Token (xoxp-) for full monitoring."),
        )),
    ))
    .when(Boolean(state.error), (e) => e.child(div().text_size(11).text_color(t.ansi1).child(state.error)))
    .when(Boolean(state.notice), (e) => e.child(div().text_size(11).text_color(t.ansi2).child(state.notice)));
}

/** Inline quick-add form for creating a first-class Ad-hoc WorkItem. */
export function renderAdhocForm(t, form, repoCatalog, { onPriority, onRepo, onJira, onSubmit, onCancel }) {
  const repos = repoCatalog ?? [];
  const prioBtn = (p, label) => {
    const active = form.priority === p;
    const pCol = priorityColor(t, p);
    return h_flex().id(`ah-prio-${p}`).px(8).py(4).gap(5).items_center().rounded(5).border_1().cursor_pointer()
      .border_color(active ? pCol : t.border)
      .bg(active ? tint(pCol, "22") : t.raised)
      .text_size(10.5).font_medium().text_color(active ? pCol : t.muted)
      .on_click((_e, cx) => onPriority(p, cx))
      .child(div().size(6).rounded_full().bg(pCol))
      .child(label);
  };
  return v_flex().w_full().p(12).gap(9).rounded(8)
    .border_1().border_color(tint(t.accent, "66")).border_l(3).bg(t.surface)
    .child(h_flex().gap(8).items_center()
      .child(iconTile(t, "plus", t.accent, 26))
      .child(div().text_size(12.5).font_medium().text_color(t.foreground).child("New Ad-hoc Work Item"))
      .child(div().flex_1())
      .child(iconBtn(t, "ah-cancel", "close", onCancel, { tip: "Close this form without creating an item.", size: 24, iconSize: 13 })))
    .child(h_flex().gap(8).items_end()
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().text_size(10.5).text_color(t.muted).child("Title"))
        .child(styledInput(t, form.titleInput)))
      .child(v_flex().flex_none().gap(3)
        .child(div().text_size(10.5).text_color(t.muted).child("Priority"))
        .child(h_flex().gap(4)
          .child(prioBtn("highest", "Highest"))
          .child(prioBtn("high", "High"))
          .child(prioBtn("medium", "Medium"))
          .child(prioBtn("low", "Low")))))
    .child(v_flex().gap(3)
      .child(div().text_size(10.5).text_color(t.muted).child("Notes (optional context passed to the agent)"))
      .child(styledInput(t, form.notesInput)))
    .child(h_flex().gap(8).items_center().flex_wrap()
      .child(h_flex().id("ah-repo-cycle").px(8).py(4).gap(5).items_center().rounded(5).border_1().border_color(t.border).bg(t.raised)
        .text_size(10.5).font_family("JetBrains Mono").text_color(form.repoRemote ? t.accent : t.dim).cursor_pointer()
        .tooltip("Click to cycle target repository.")
        .on_click((_e, cx) => onRepo(cx))
        .child(svg(iconPath("repo")).size(11).flex_none())
        .child(form.repoRemote ? form.repoRemote.split("/").pop() : (repos.length ? "unassigned (click)" : "unassigned")))
      .child(h_flex().id("ah-jira-cycle").px(8).py(4).gap(5).items_center().rounded(5).border_1().border_color(t.border).bg(t.raised)
        .text_size(10.5).font_family("JetBrains Mono").text_color(form.linkedJiraKey ? t.accent : t.dim).cursor_pointer()
        .tooltip("Click to cycle open sprint Jira issue link.")
        .on_click((_e, cx) => onJira(cx))
        .child(svg(iconPath("link")).size(11).flex_none())
        .child(form.linkedJiraKey || "No Jira link"))
      .child(div().flex_1())
      .when(Boolean(form.error), (e) => e.child(div().text_size(11).text_color(t.ansi1).child(form.error)))
      .child(btn(t, "ah-add-inbox", "Add to Inbox", (_e, cx) => onSubmit(false, cx), { small: true, icon: "inbox", tip: "Save this task in the Unified Inbox without scheduling it yet." }))
      .child(btn(t, "ah-add-wave", "Add to Wave 1", (_e, cx) => onSubmit(true, cx), { kind: "primary", small: true, icon: "plus", tip: "Create this task and schedule it immediately in Wave 1." })));
}

/** Inline Slack message & thread preview card with two-step confirmed reply. */
export function renderSlackPreviewCard(t, preview, {
  canReply,
  onClose,
  onSchedule,
  onLink,
  onSnooze,
  onDone,
  onReviewReply,
  onCancelConfirm,
  onSendReply,
}) {
  const item = preview.item;
  const s = item?.slack;
  if (!s) return div();
  const slkColor = t.ansi5 || t.accent;
  const deepUrl = s.deepLink || s.permalink;

  return v_flex().w_full().p(12).gap(9).rounded(8)
    .border_1().border_color(tint(slkColor, "66")).border_l(3).bg(t.surface)
    .child(h_flex().gap(7).items_center()
      .child(iconTile(t, "message", slkColor, 26))
      .child(div().text_size(12.5).font_medium().text_color(t.foreground).child(s.channelName || "Slack"))
      .child(div().text_size(11).text_color(t.muted).child(`· ${s.author} · ${s.signal}`))
      .when(Boolean(item.linkedJiraKey), (e) => e.child(pill(t, `→ ${item.linkedJiraKey}`, t.accent, { icon: "link" })))
      .child(div().flex_1())
      .when(Boolean(deepUrl), (e) => e.child(btn(t, "sp-slk-open", "Slack", () => openUrl(deepUrl), { small: true, icon: "external", tip: "Open this message directly in the Slack desktop app." })))
      .child(btn(t, "sp-slk-plan", item.scheduled ? "In Plan" : "Wave 1", onSchedule, { small: true, icon: item.scheduled ? "check" : "plus", disabled: Boolean(item.scheduled), tip: "Schedule this Slack request into Wave 1 of your execution plan." }))
      .child(btn(t, "sp-slk-link", "Link", onLink, { small: true, icon: "link", tip: "Link this Slack message to an open Jira issue." }))
      .child(btn(t, "sp-slk-snz", "1h", (_e, cx) => onSnooze(60, cx), { small: true, icon: "clock", tip: "Hide this Slack item from Needs You for 1 hour." }))
      .child(btn(t, "sp-slk-done", "Done", onDone, { small: true, icon: "check", tip: "Mark as handled (reappears automatically if a newer reply arrives)." }))
      .child(iconBtn(t, "sp-slk-close", "close", onClose, { tip: "Close preview.", size: 24, iconSize: 13 })))
    .child(v_flex().p(10).gap(6).rounded(6).border_1().border_color(t.border).bg(t.background)
      .when(preview.loading, (e) => e.child(
        h_flex().gap(6).items_center().text_size(11).text_color(t.muted)
          .child(svg(SPINNER).size(12).text_color(t.accent).spin(900))
          .child("Loading thread replies…"),
      ))
      .when(!preview.loading && preview.messages.length > 0, (e) => e.children(preview.messages.map((m, i) =>
        v_flex().gap(2).when(i > 0, (x) => x.pt(6).border_t_1().border_color(tint(t.border, "66")))
          .child(div().text_size(10.5).font_medium().text_color(m.isMe ? t.accent : t.foreground).child(m.isMe ? `${m.author} (you)` : m.author))
          .child(div().text_size(11.5).text_color(t.foreground).child(m.text || "(attachment)")),
      )))
      .when(!preview.loading && !preview.messages.length, (e) => e.child(
        v_flex().gap(3)
          .child(div().text_size(11.5).text_color(t.foreground).child(s.preview || item.title))
          .when(Boolean(preview.reason), (x) => x.child(div().text_size(10.5).text_color(t.dim).child(preview.reason))),
      )))
    .when(!canReply, (e) => e.child(
      div().text_size(10.5).text_color(t.dim).child("Inline reply disabled (needs chat:write scope and Inline replies enabled in PowerMods Settings)."),
    ))
    .when(canReply && !preview.confirming, (e) => e.child(
      h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).child(styledInput(t, preview.replyInput)))
        .child(btn(t, "sp-slk-review", "Review reply", onReviewReply, { kind: "accent", small: true, icon: "eye", tip: "Preview exact channel and thread before confirming send." })),
    ))
    .when(canReply && preview.confirming, (e) => e.child(
      v_flex().p(9).gap(7).rounded(6).border_1().border_color(tint(t.ansi3, "77")).bg(tint(t.ansi3, "16"))
        .child(div().text_size(11).font_medium().text_color(t.ansi3)
          .child(`Confirm send to ${s.channelName}${s.threadTs ? " (thread reply)" : " (channel message)"}:`))
        .child(div().px(8).py(6).rounded(5).bg(t.background).border_1().border_color(t.border).text_size(11.5).text_color(t.foreground)
          .child(preview.confirmText))
        .child(h_flex().gap(8).items_center()
          .child(btn(t, "sp-slk-back", "Edit", onCancelConfirm, { small: true, disabled: preview.sending, tip: "Go back and edit your reply before sending." }))
          .child(div().flex_1())
          .child(btn(t, "sp-slk-send", preview.sending ? "Sending…" : "Confirm & Send", onSendReply, { kind: "primary", small: true, disabled: preview.sending, icon: "check", spin: preview.sending, tip: "Post this message to Slack now via chat.postMessage." }))),
    ))
    .when(Boolean(preview.error), (e) => e.child(div().text_size(11).text_color(t.ansi1).child(preview.error)));
}

/** Compact OS pill code. */
export function osBadgeLabel(os) {
  const v = String(os ?? "").toLowerCase();
  if (v === "windows") return "WIN";
  if (v === "linux") return "LNX";
  if (v === "macos" || v === "darwin") return "MAC";
  return "OS";
}

/** Compact strip showing online/offline non-excluded machines, OS badges, load, and repo counts. */
export function renderMachinesBar(t, { machines = [], excludedCount = 0, onOpenSettings }) {
  const visible = (machines ?? []).filter((m) => m && !m.excluded);
  if (!visible.length && !excludedCount) return div();

  return h_flex().w_full().px(10).py(6).gap(6).items_center().flex_wrap()
    .rounded(8).border_1().border_color(t.border).bg(t.surface)
    .child(h_flex().gap(5).items_center().pr(4).flex_none()
      .child(svg(iconPath("monitor")).size(12.5).flex_none().text_color(t.accent))
      .child(div().text_size(10.5).font_medium().text_color(t.muted).child("MACHINES")))
    .children(visible.map((m) => {
      const online = Boolean(m.online);
      const osLbl = osBadgeLabel(m.os);
      const load = Number(m.workingAgents) || 0;
      const limit = Number(m.limit) || 3;
      const dotCol = online ? t.ansi2 : t.dim;
      const over = online && load >= limit;
      return h_flex().id(`mb-${m.id}`).h(22).px(7).gap(5).items_center().rounded(5)
        .border_1().border_color(over ? tint(t.ansi3, "55") : t.border)
        .bg(online ? t.background : tint(t.raised, "44"))
        .when(!online, (e) => e.opacity(0.6))
        .tooltip(`${m.label || m.id} (${m.os || "unknown"}) · ${online ? "online" : "offline"} · ${load}/${limit} working agents · ${(m.repos ?? []).length} repo(s)`)
        .child(div().size(6).rounded_full().flex_none().bg(dotCol))
        .child(div().text_size(10.5).font_medium().text_color(online ? t.foreground : t.muted).child(m.id === "local" ? "local" : m.id))
        .child(div().text_size(9.5).font_family("JetBrains Mono").text_color(m.os === "windows" ? t.accent : m.os === "linux" ? t.ansi2 : t.muted).child(osLbl))
        .child(div().text_size(10).font_family("JetBrains Mono").text_color(over ? t.ansi3 : t.dim).child(`${load}/${limit}`));
    }))
    .child(div().flex_1())
    .when(excludedCount > 0, (e) => e.child(
      pill(t, `${excludedCount} excluded`, t.dim, { tip: "Some machines are excluded in PowerMods → Settings → Sprint Pilot → Excluded machines." }),
    ))
    .when(Boolean(onOpenSettings), (e) => e.child(
      iconBtn(t, "mb-settings", "sliders", onOpenSettings, { tip: "Configure excluded machines, OS rules, models, and providers in PowerMods Settings.", size: 22, iconSize: 12.5 }),
    ));
}

/** Inline per-Track machine selector showing OS compatibility, repo presence, and load. */
export function renderMachinePicker(t, picker, { onPick, onAuto, onCancel }) {
  const reqOs = picker.repoInfo?.osRequirement || "any";
  const stack = picker.repoInfo?.stack || "";
  const reqLabel = reqOs !== "any" ? `Requires ${reqOs}${stack ? ` · ${stack}` : ""}` : (stack ? `Cross-platform · ${stack}` : "Any OS");
  const reqColor = reqOs !== "any" ? t.ansi3 : t.ansi2;

  return v_flex().w_full().p(12).gap(9).rounded(8)
    .border_1().border_color(tint(t.accent, "66")).border_l(3).bg(t.surface)
    .child(h_flex().gap(8).items_center()
      .child(iconTile(t, "monitor", t.accent, 26))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(12).font_medium().text_color(t.foreground).truncate().child(`Select machine for ${picker.trackName}`))
        .child(div().text_size(10.5).font_family("JetBrains Mono").text_color(t.muted).truncate().child(picker.repoRemote)))
      .child(pill(t, reqLabel, reqColor, { bgAlpha: "24", icon: reqOs !== "any" ? "shield" : "check" }))
      .child(btn(t, "mp-auto", "Auto-suggest", onAuto, { small: true, icon: "sparkles", tip: "Clear manual pin and let Sprint Pilot choose the best compatible machine." }))
      .child(iconBtn(t, "mp-close", "close", onCancel, { tip: "Close machine picker.", size: 24, iconSize: 13 })))
    .child(v_flex().rounded(7).border_1().border_color(t.border).bg(t.background).children(
      (picker.candidates ?? []).map((c, idx) => {
        const isCurrent = (picker.currentMachine || "local") === c.id;
        return h_flex().id(`mp-row-${c.id}`).px(10).py(7).gap(8).items_center()
          .when(idx > 0, (r) => r.border_t_1().border_color(tint(t.border, "55")))
          .when(!c.compatible, (r) => r.opacity(0.62))
          .child(div().size(7).rounded_full().flex_none().bg(c.online ? (c.compatible ? t.ansi2 : t.ansi3) : t.dim))
          .child(div().w(120).flex_none().text_size(11.5).font_medium().text_color(t.foreground).truncate().child(c.id === "local" ? "local (this PC)" : c.label))
          .child(pill(t, osBadgeLabel(c.os), c.os === "windows" ? t.accent : c.os === "linux" ? t.ansi2 : t.muted, { mono: true }))
          .child(pill(t, `load ${c.load}/${c.limit}`, c.load >= c.limit ? t.ansi3 : t.dim, { mono: true }))
          .child(div().flex_1().min_w(0).text_size(10.5).text_color(c.compatible ? t.muted : t.ansi3).truncate()
            .child(c.hasAffinity ? `Active work here · ${c.reason}` : c.reason))
          .when(isCurrent, (x) => x.child(pill(t, "Selected", t.accent, { bgAlpha: "24", icon: "check" })))
          .child(btn(t, `mp-pick-${c.id}`, isCurrent ? "Keep" : "Use", (_e, cx) => onPick(c.id, cx), {
            kind: isCurrent ? "accent" : (c.compatible ? "primary" : "plain"),
            small: true,
            disabled: !c.online,
            icon: c.compatible ? "check" : "alert",
            tip: c.compatible ? `Pin this Track to ${c.label}.` : `Override warning and pin to ${c.label} (${c.reason}).`,
          }));
      }),
    ));
}

/** Compact top banner shown when a loaded plan was paused or updated on another machine. */
export function renderResumeBanner(t, mismatch, { onOpenHandover, onDismiss }) {
  const from = mismatch?.fromMachine || "another machine";
  const whenText = mismatch?.pausedAt ? ` · paused ${String(mismatch.pausedAt).replace("T", " ").slice(0, 16)}` : "";
  return h_flex().w_full().px(12).py(8).gap(9).items_center().rounded(8)
    .border_1().border_color(tint(t.ansi3, "66")).border_l(3).bg(tint(t.ansi3, "16"))
    .child(svg(iconPath("handoff")).size(15).flex_none().text_color(t.ansi3))
    .child(pill(t, "HANDOVER", t.ansi3, { bgAlpha: "28" }))
    .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.foreground)
      .child(`Checkpoint from ${from}${whenText} — ${mismatch?.activeTrackCount ?? 0} active track(s), ${mismatch?.pendingStepCount ?? 0} pending step(s).`))
    .child(btn(t, "hb-open", "Resume handover", onOpenHandover, { kind: "warn", small: true, icon: "play", tip: "Open the Handover panel to inspect repo mapping and recreate worktrees via PowerMods Core." }))
    .child(iconBtn(t, "hb-dismiss", "close", onDismiss, { tip: "Dismiss this handover banner for the current session.", size: 22, iconSize: 12 }));
}

/** Full-width high-contrast banner pinned directly beneath the dialog header for background AI Strategy runs. */
export function renderStrategyBanner(t, run, { cardOpen = false, onOpen, onCancel, onDiscard } = {}) {
  if (!run) return div();

  if (run.status === "running") {
    const prog = buildStrategyProgressState(run);
    const modeTag = run.mode === "deep" ? "DEEP" : "FAST";
    const modelTag = String(run.model || "").trim() || "default";
    return h_flex().flex_none().w_full().px(14).py(9).gap(10).items_center()
      .border_b(2).border_color(tint(t.accent, "88")).bg(tint(t.accent, "18"))
      .child(svg(SPINNER).size(15).flex_none().text_color(t.accent).spin(900))
      .child(pill(t, `AI STRATEGY · ${modeTag}`, t.accent, { bgAlpha: "2c", id: "sb-mode-pill" }))
      .child(pill(t, `${run.agentKey || "claude"} · ${modelTag}`, t.muted, { mono: true, id: "sb-agent-pill" }))
      .child(pill(t, prog.elapsedClock, t.foreground, { bgAlpha: "24", mono: true, id: "sb-elapsed-pill" }))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(11.5).font_medium().text_color(t.foreground).truncate().child(prog.phase))
        .child(div().text_size(10).text_color(t.muted).truncate().child("Safe to close dialog — runs in background and notifies when done.")))
      .child(
        h_flex().w(140).h(6).flex_none().rounded_full().bg(t.raised).overflow_hidden()
          .child(div().w(`${prog.pct}%`).h(6).rounded_full().bg(t.accent).loop("opacity", { from: 0.55, to: 1, period: 1100 })),
      )
      .child(div().flex_none().w(34).text_size(11).font_family("JetBrains Mono").font_medium().text_color(t.accent).child(`${prog.pct}%`))
      .when(!cardOpen && Boolean(onOpen), (e) => e.child(
        btn(t, "sb-open", "Show Progress", onOpen, { kind: "accent", small: true, icon: "eye", tip: "Open the AI Strategy card to inspect stage-by-stage progress." }),
      ))
      .when(Boolean(onCancel), (e) => e.child(
        btn(t, "sb-cancel", "Cancel", onCancel, { kind: "warn", small: true, icon: "close", tip: "Stop the background AI Strategy process and discard temp files." }),
      ));
  }

  if (run.status === "ready" && !cardOpen) {
    const elapsed = formatElapsed((Number(run.endedAt) || Date.now()) - (Number(run.startedAt) || Date.now()));
    return h_flex().flex_none().w_full().px(14).py(9).gap(10).items_center()
      .border_b(2).border_color(tint(t.ansi2, "88")).bg(tint(t.ansi2, "18"))
      .child(svg(iconPath("check")).size(15).flex_none().text_color(t.ansi2))
      .child(pill(t, "AI STRATEGY READY", t.ansi2, { bgAlpha: "2c", id: "sb-ready-pill" }))
      .child(pill(t, elapsed, t.muted, { mono: true }))
      .child(div().flex_1().min_w(0).text_size(11.5).font_medium().text_color(t.foreground).truncate()
        .child(run.summary || "Proposal ready for review & apply."))
      .when(Boolean(onOpen), (e) => e.child(
        btn(t, "sb-review", "Review & Apply", onOpen, { kind: "primary", small: true, icon: "check", tip: "Open the AI Strategy diff preview to apply or discard." }),
      ))
      .when(Boolean(onDiscard), (e) => e.child(
        btn(t, "sb-discard", "Discard", onDiscard, { small: true, icon: "close", tip: "Discard this proposal and remove temp files." }),
      ));
  }

  if (run.status === "failed" && !cardOpen) {
    return h_flex().flex_none().w_full().px(14).py(8).gap(10).items_center()
      .border_b(2).border_color(tint(t.ansi1, "88")).bg(tint(t.ansi1, "18"))
      .child(svg(iconPath("alert")).size(15).flex_none().text_color(t.ansi1))
      .child(pill(t, "AI STRATEGY FAILED", t.ansi1, { bgAlpha: "2c", id: "sb-failed-pill" }))
      .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.ansi1).truncate()
        .child(run.error || "Background AI Strategy refinement failed."))
      .when(Boolean(onOpen), (e) => e.child(
        btn(t, "sb-inspect", "Inspect", onOpen, { small: true, icon: "eye", tip: "Open AI Strategy card to review the error." }),
      ))
      .when(Boolean(onDiscard), (e) => e.child(
        btn(t, "sb-dismiss", "Dismiss", onDiscard, { small: true, icon: "close", tip: "Dismiss this failed run." }),
      ));
  }

  return div();
}

/** Inline AI Strategy refinement card (`Fast (Metadata)` default & `Deep (Code)` optional) with progress & diff preview. */
export function renderStrategyCard(t, state, { onMode, onRun, onCancel, onValidate, onApply, onDiscard, onClose }) {
  const isDeep = state.mode === "deep";
  const isRunning = Boolean(state.running && state.run?.status === "running");
  const modelTag = String(state.model ?? "").trim() || "default";
  const modePill = (m, label, icon, tip) => {
    const active = state.mode === m;
    return h_flex().id(`str-mode-${m}`).px(9).py(4).gap(5).items_center().rounded(6).border_1()
      .border_color(active ? t.accent : t.border)
      .bg(active ? tint(t.accent, "24") : t.raised)
      .text_size(11).font_medium()
      .text_color(active ? t.accent : t.muted)
      .tooltip(tip)
      .when(Boolean(state.running), (e) => e.opacity(0.5))
      .when(!state.running, (e) => e.cursor_pointer().on_click((_e, cx) => onMode(m, cx)))
      .child(svg(iconPath(icon)).size(12).flex_none().text_color(active ? t.accent : t.muted))
      .child(label);
  };

  const prop = state.proposal;
  const diff = prop?.diff;
  const warnings = prop?.warnings ?? [];
  const prog = isRunning ? buildStrategyProgressState(state.run) : null;

  return v_flex().w_full().p(12).gap(10).rounded(8)
    .border_1().border_color(tint(t.accent, "66")).border_l(3).bg(t.surface)
    .child(h_flex().gap(8).items_center()
      .child(iconTile(t, "sparkles", t.accent, 26))
      .child(div().text_size(12.5).font_medium().text_color(t.foreground).child("AI Strategy Refinement"))
      .child(pill(t, `${state.agentKey || "claude"} · ${modelTag}`, t.accent, { bgAlpha: "22", mono: true, icon: "bot", tip: "Configured in PowerMods Settings → Sprint Pilot → AI & Agents." }))
      .when(Boolean(prop?.ok), (e) => e.child(pill(t, `${prop.mode === "deep" ? "DEEP" : "FAST"} PROPOSAL`, t.ansi2, { bgAlpha: "24", icon: "check" })))
      .child(div().flex_1())
      .child(iconBtn(t, "str-close", "close", onClose, { tip: isRunning ? "Hide card (AI Strategy keeps running in background)." : "Close the AI Strategy panel.", size: 24, iconSize: 13 })))
    .child(h_flex().gap(8).items_center().flex_wrap()
      .child(modePill("fast", "Fast (Metadata)", "zap", "Uses Jira sprint metadata, Slack summaries, active branches, and PR states (~10–25s)."))
      .child(modePill("deep", "Deep (Code)", "code", "Also lets the agent inspect local repositories read-only to detect overlapping files and migrations."))
      .child(div().flex_1().min_w(0).text_size(11).text_color(t.muted).truncate()
        .child(isDeep ? "Read-only code overlap scan across local repositories." : "Fast pass over metadata, blockers, branches, and PRs."))
      .when(Boolean(onValidate), (e) => e.child(
        btn(t, "str-validate", state.validating ? "Validating…" : "Validate", onValidate, { small: true, disabled: Boolean(state.running || state.validating), icon: "check", spin: Boolean(state.validating), tip: "Probe configured Plan, Orchestrator, and Execution providers + models before running." }),
      ))
      .child(btn(t, "str-run", state.running ? "Running…" : "Run AI Refinement", onRun, { kind: "primary", small: true, disabled: Boolean(state.running || state.validating), icon: "sparkles", spin: Boolean(state.running), tip: "Run the configured headless agent in the background to propose a refined plan while preserving all Manual Pins." })))
    .when(Boolean(isRunning && prog), (pEl) => pEl.child(
      v_flex().p(12).gap(10).rounded(7)
        .border_1().border_color(tint(t.accent, "66")).bg(tint(t.accent, "0f"))
        .child(h_flex().gap(9).items_center()
          .child(iconTile(t, "sparkles", t.accent, 28, { rawPath: SPINNER }))
          .child(div().flex_1().min_w(0).text_size(12.5).font_medium().text_color(t.foreground).truncate()
            .child(state.run.mode === "deep" ? "Generating AI Plan — Deep (Code Inspection)" : "Generating AI Plan — Fast (Metadata)"))
          .child(pill(t, prog.elapsedClock, t.foreground, { bgAlpha: "26", mono: true, icon: "clock", id: "str-prog-elapsed" }))
          .child(pill(t, `${prog.pct}%`, t.accent, { bgAlpha: "28", mono: true, id: "str-prog-pct" }))
          .when(Boolean(onCancel), (cEl) => cEl.child(
            btn(t, "str-cancel", "Cancel", onCancel, { kind: "warn", small: true, icon: "close", tip: "Terminate the background AI Strategy agent and clean up temp files." }),
          )))
        .child(
          h_flex().w_full().h(8).rounded_full().bg(t.raised).overflow_hidden()
            .child(div().w(`${prog.pct}%`).h(8).rounded_full().bg(t.accent).loop("opacity", { from: 0.55, to: 1, period: 1100 })),
        )
        .child(v_flex().gap(6).children(prog.stages.map((st) => {
          const isDone = st.state === "done";
          const isActive = st.state === "active";
          return h_flex().gap(8).items_center().text_size(11.5)
            .child(
              h_flex().size(14).flex_none().items_center().justify_center()
                .when(isDone, (x) => x.child(svg(iconPath("check")).size(12).flex_none().text_color(t.ansi2)))
                .when(isActive, (x) => x.child(svg(SPINNER).size(12).flex_none().text_color(t.accent).spin(900)))
                .when(!isDone && !isActive, (x) => x.child(div().size(6).rounded_full().bg(t.dim).opacity(0.45))),
            )
            .child(div().flex_1().min_w(0).truncate()
              .text_color(isDone ? t.muted : isActive ? t.foreground : t.dim)
              .when(isActive, (x) => x.font_medium())
              .child(st.label))
            .when(Boolean(st.note), (x) => x.child(
              div().flex_none().text_size(10.5).font_family("JetBrains Mono").text_color(isActive ? t.accent : t.dim).child(st.note),
            ));
        })))
        .when(Boolean(state.run.lastLine), (aEl) => aEl.child(
          h_flex().px(8).py(5).gap(7).items_center().rounded(5).bg(t.background).border_1().border_color(t.border)
            .child(svg(iconPath("code")).size(12).flex_none().text_color(t.accent))
            .child(div().flex_1().min_w(0).text_size(10.5).font_family("JetBrains Mono").text_color(t.muted).truncate().child(state.run.lastLine)),
        ))
        .child(h_flex().gap(6).items_center().text_size(10.5).text_color(t.muted)
          .child(svg(iconPath("shield")).size(12).flex_none().text_color(t.ansi2))
          .child(div().flex_1().child("Running in background via Herdr Core — you can close this dialog safely. Sprint Pilot will notify you when the proposal is ready."))),
    ))
    .when(Boolean(state.validation?.text), (e) => {
      const vOk = Boolean(state.validation.ok);
      const col = vOk ? t.ansi2 : t.ansi1;
      return e.child(
        h_flex().p(8).gap(6).items_center().rounded(6).bg(tint(col, "16")).border_1().border_color(tint(col, "55"))
          .child(svg(iconPath(vOk ? "check" : "alert")).size(13).flex_none().text_color(col))
          .child(div().flex_1().text_size(11).text_color(col).child(state.validation.text)),
      );
    })
    .when(Boolean(state.error), (e) => e.child(
      h_flex().p(8).gap(6).items_center().rounded(6).bg(tint(t.ansi1, "16")).border_1().border_color(tint(t.ansi1, "55"))
        .child(svg(iconPath("alert")).size(13).flex_none().text_color(t.ansi1))
        .child(div().flex_1().text_size(11).text_color(t.ansi1).child(state.error)),
    ))
    .when(Boolean(prop?.ok && diff), (e) => e.child(
      v_flex().p(11).gap(9).rounded(7).border_1().border_color(t.border).bg(t.background)
        .child(h_flex().gap(6).items_center().flex_wrap()
          .child(div().text_size(11.5).font_medium().text_color(t.foreground).child("Proposed Changes (Preview)"))
          .child(pill(t, `Waves ${diff.waveCountBefore} → ${diff.waveCountAfter}`, t.muted, { mono: true, icon: "layers" }))
          .child(pill(t, `Tracks ${diff.trackCountBefore} → ${diff.trackCountAfter}`, t.muted, { mono: true, icon: "branch" }))
          .child(pill(t, `${diff.pinnedPreservedCount} pin${diff.pinnedPreservedCount === 1 ? "" : "s"} preserved`, t.ansi2, { bgAlpha: "24", icon: "pin" })))
        .when(diff.movedWave.length > 0, (mEl) => mEl.child(
          v_flex().gap(3)
            .child(h_flex().gap(5).items_center()
              .child(svg(iconPath("zap")).size(11).text_color(t.accent))
              .child(div().text_size(10.5).font_medium().text_color(t.accent).child("Wave changes")))
            .children(diff.movedWave.slice(0, 8).map((mv) =>
              div().pl(16).text_size(11).text_color(t.foreground).child(`${mv.label}: Wave ${mv.fromWave} → Wave ${mv.toWave}`),
            )),
        ))
        .when(diff.modeChanged.length > 0, (mEl) => mEl.child(
          v_flex().gap(3)
            .child(div().text_size(10.5).font_medium().text_color(t.accent).child("Mode changes"))
            .children(diff.modeChanged.slice(0, 8).map((mc) =>
              div().pl(16).text_size(11).text_color(t.foreground).child(`${mc.label}: ${mc.fromMode} → ${mc.toMode}`),
            )),
        ))
        .when(diff.rationales.length > 0, (rEl) => rEl.child(
          v_flex().gap(3)
            .child(h_flex().gap(5).items_center()
              .child(svg(iconPath("sparkles")).size(11).text_color(t.muted))
              .child(div().text_size(10.5).font_medium().text_color(t.muted).child("Track rationales")))
            .children(diff.rationales.slice(0, 6).map((rt) =>
              div().pl(16).text_size(11).text_color(t.muted).truncate().child(`${rt.trackName}: ${rt.rationale}`),
            )),
        ))
        .when(warnings.length > 0, (wEl) => wEl.child(
          v_flex().p(8).gap(3).rounded(6).bg(tint(t.ansi3, "16")).border_1().border_color(tint(t.ansi3, "55"))
            .children(warnings.slice(0, 6).map((w) =>
              h_flex().gap(6).items_center()
                .child(svg(iconPath("alert")).size(12).flex_none().text_color(t.ansi3))
                .child(div().flex_1().text_size(10.5).text_color(t.ansi3).child(w)),
            )),
        ))
        .child(h_flex().gap(8).items_center().pt(2)
          .child(btn(t, "str-discard", "Discard", onDiscard, { small: true, icon: "close", tip: "Discard this AI proposal and keep the current plan." }))
          .child(div().flex_1())
          .child(btn(t, "str-apply", "Apply Proposal", onApply, { kind: "primary", small: true, icon: "check", tip: "Apply this AI proposal to the checkpoint while keeping every Manual Pin intact." }))),
    ));
}

/** Inline Multi-Machine Handover card (Pause on Machine A / Resume on Machine B / optional Git sync). */
export function renderHandoverCard(t, state, {
  onMode,
  onScan,
  onWipPush,
  onWipPushAll,
  onPauseSave,
  onGitPull,
  onGitPush,
  onResume,
  onClose,
}) {
  const tabBtn = (m, label, icon) => {
    const active = state.tab === m;
    return h_flex().id(`ho-tab-${m}`).px(9).py(4).gap(5).items_center().rounded(6).border_1().cursor_pointer()
      .border_color(active ? t.accent : t.border)
      .bg(active ? tint(t.accent, "24") : t.raised)
      .text_size(11).font_medium().text_color(active ? t.accent : t.muted)
      .on_click((_e, cx) => onMode(m, cx))
      .child(svg(iconPath(icon)).size(11.5).flex_none().text_color(active ? t.accent : t.muted))
      .child(label);
  };

  const entries = state.entries ?? [];
  const needsPushCount = entries.filter((e) => e.status?.needsPush).length;
  const rehydrate = state.rehydrate ?? [];
  const missingRepoCount = rehydrate.filter((r) => r.missingRepo).length;
  const pendingRecreate = rehydrate.filter((r) => !r.alreadyBound && !r.missingRepo).length;
  const statusMeta = (st) => {
    if (st === "ready") return { color: t.ansi2, icon: "check" };
    if (st === "dirty" || st === "unpushed" || st === "no_upstream") return { color: t.ansi3, icon: "alert" };
    if (st === "error") return { color: t.ansi1, icon: "alert" };
    return { color: t.dim, icon: "clock" };
  };

  return v_flex().w_full().p(12).gap(10).rounded(8)
    .border_1().border_color(tint(t.ansi3, "66")).border_l(3).bg(t.surface)
    .child(h_flex().gap(8).items_center().flex_wrap()
      .child(iconTile(t, "handoff", t.ansi3, 26))
      .child(div().text_size(12.5).font_medium().text_color(t.foreground).child("Multi-Machine Handover"))
      .child(pill(t, state.machineId || "local", t.muted, { mono: true, icon: "terminal" }))
      .child(tabBtn("pause", "Pause here", "clock"))
      .child(tabBtn("resume", "Resume here", "play"))
      .child(div().flex_1())
      .when(Boolean(state.gitSyncEnabled), (gEl) => gEl.child(
        h_flex().gap(4).flex_none()
          .child(btn(t, "ho-git-pull", state.syncing ? "…" : "Pull Plans", onGitPull, { small: true, disabled: state.busy || state.syncing, icon: "refresh", spin: state.syncing, tip: "Run git pull --rebase --autostash in your Plans folder." }))
          .child(btn(t, "ho-git-push", state.syncing ? "…" : "Push Plans", onGitPush, { small: true, disabled: state.busy || state.syncing, icon: "branch", tip: "Commit and push checkpoint changes in your Plans folder (never force-pushes)." })),
      ))
      .child(iconBtn(t, "ho-close", "close", onClose, { tip: "Close the Handover panel.", size: 24, iconSize: 13 })))
    .child(h_flex().gap(5).items_center().text_size(10.5).font_family("JetBrains Mono").text_color(t.dim)
      .child(svg(iconPath("repo")).size(11).flex_none().text_color(t.dim))
      .child(div().truncate().child(state.plansDir || "")))
    .when(state.tab === "pause", (pEl) => pEl.child(
      v_flex().gap(8)
        .child(h_flex().gap(8).items_center()
          .child(div().text_size(11).text_color(t.muted).flex_1().child("Pre-flight check across active Track worktrees. Dirty or unpushed branches can be WIP-committed and pushed safely (never force-pushed)."))
          .child(btn(t, "ho-scan", state.scanning ? "Scanning…" : "Rescan", onScan, { small: true, disabled: state.scanning || state.busy, icon: "refresh", spin: state.scanning, tip: "Re-check git status and unpushed commit counts for every Track worktree." }))
          .when(needsPushCount > 0, (e) => e.child(
            btn(t, "ho-push-all", `WIP Push All (${needsPushCount})`, onWipPushAll, { kind: "warn", small: true, disabled: state.busy, icon: "branch", tip: "Commit dirty changes as WIP and push every unpushed Track branch." }),
          )))
        .when(entries.length > 0, (lEl) => lEl.child(
          v_flex().rounded(7).border_1().border_color(t.border).bg(t.background).children(entries.map((entry, idx) => {
            const sm = statusMeta(entry.status.state);
            return h_flex().id(`ho-ent-${idx}`).px(10).py(7).gap(8).items_center()
              .when(idx > 0, (r) => r.border_t_1().border_color(tint(t.border, "66")))
              .child(pill(t, entry.status.label, sm.color, { bgAlpha: "24", icon: sm.icon }))
              .child(v_flex().flex_1().min_w(0).gap(1)
                .child(div().text_size(11.5).font_medium().text_color(t.foreground).truncate().child(entry.trackName))
                .child(h_flex().gap(6).items_center().text_size(10.5).font_family("JetBrains Mono").text_color(t.dim)
                  .child(svg(iconPath("branch")).size(10.5).flex_none())
                  .child(div().truncate().child(`${entry.repoRemote} · ${entry.branch}`))))
              .when(entry.status.needsPush, (bEl) => bEl.child(
                btn(t, `ho-push-${idx}`, state.busyKey === entry.trackId ? "Pushing…" : "WIP Commit & Push", (_e, cx) => onWipPush(entry, cx), { kind: "accent", small: true, disabled: state.busy, icon: "branch", spin: state.busyKey === entry.trackId, tip: `Commit any dirty files as WIP and push ${entry.branch} to origin.` }),
              ));
          })),
        ))
        .child(v_flex().gap(3)
          .child(div().text_size(10.5).text_color(t.muted).child("Handoff note for the next machine (optional, saved in the portable checkpoint)"))
          .child(styledInput(t, state.noteInput)))
        .child(h_flex().gap(8).items_center()
          .when(Boolean(state.error), (e) => e.child(div().text_size(11).text_color(t.ansi1).flex_1().child(state.error)))
          .when(Boolean(state.notice && !state.error), (e) => e.child(div().text_size(11).text_color(t.ansi2).flex_1().child(state.notice)))
          .when(!state.error && !state.notice, (e) => e.child(div().flex_1()))
          .child(btn(t, "ho-save-pause", state.busy ? "Saving…" : "Save Paused Checkpoint", onPauseSave, { kind: "primary", small: true, disabled: state.busy, icon: "check", spin: state.busy, tip: "Stamp pausedAt, machine name, and handoff notes into the portable checkpoint JSON." }))),
    ))
    .when(state.tab === "resume", (rEl) => rEl.child(
      v_flex().gap(8)
        .child(div().text_size(11).text_color(t.muted)
          .child(`Last updated by ${state.mismatch?.fromMachine || "local"}${state.mismatch?.pausedAt ? ` (paused ${String(state.mismatch.pausedAt).replace("T", " ").slice(0, 16)})` : ""}. Missing worktrees are recreated through PowerMods Core on their pushed branch.`))
        .when(rehydrate.length > 0, (lEl) => lEl.child(
          v_flex().rounded(7).border_1().border_color(t.border).bg(t.background).children(rehydrate.map((item, idx) =>
            h_flex().id(`ho-reh-${idx}`).px(10).py(7).gap(8).items_center()
              .when(idx > 0, (r) => r.border_t_1().border_color(tint(t.border, "66")))
              .child(pill(
                t,
                item.alreadyBound ? "LIVE" : item.missingRepo ? "MISSING REPO" : "RECREATE",
                item.alreadyBound ? t.ansi2 : item.missingRepo ? t.ansi1 : t.accent,
                { bgAlpha: "24", icon: item.alreadyBound ? "check" : item.missingRepo ? "alert" : "branch" },
              ))
              .child(v_flex().flex_1().min_w(0).gap(1)
                .child(div().text_size(11.5).font_medium().text_color(t.foreground).truncate().child(`${item.trackName} (${item.waveName})`))
                .child(div().text_size(10.5).font_family("JetBrains Mono").text_color(t.dim).truncate()
                  .child(item.missingRepo ? `Clone or open ${item.repoRemote} first` : `${item.branch} → ${item.localRepoPath}`)))
              .when(Boolean(item.handoffNotes), (hEl) => hEl.child(pill(t, "Note", t.ansi3, { icon: "message", tip: item.handoffNotes }))),
          )),
        ))
        .child(h_flex().gap(8).items_center()
          .when(missingRepoCount > 0, (e) => e.child(div().text_size(10.5).text_color(t.ansi3).child(`${missingRepoCount} repo(s) not found locally.`)))
          .when(Boolean(state.error), (e) => e.child(div().text_size(11).text_color(t.ansi1).flex_1().child(state.error)))
          .when(Boolean(state.notice && !state.error), (e) => e.child(div().text_size(11).text_color(t.ansi2).flex_1().child(state.notice)))
          .when(!state.error && !state.notice, (e) => e.child(div().flex_1()))
          .child(btn(t, "ho-resume-btn", state.busy ? "Recreating…" : `Recreate Worktrees & Resume (${pendingRecreate})`, onResume, { kind: "primary", small: true, disabled: state.busy || pendingRecreate === 0, icon: "play", spin: state.busy, tip: "Fetch origin and recreate each missing Track worktree through PowerMods Core, binding them locally on this machine." }))),
    ));
}
