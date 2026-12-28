// Sprint Pilot (Phases 1–3): cross-repository Jira sprint cockpit, Slack Web API inbox,
// ad-hoc Work Items, ambient status bar chip, AI Strategy (Fast/Deep), Orchestrator Agent
// (via PowerMods Core Worktree Bridge), and multi-machine handover.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { theme, props, shared, setShared, checking, closeOverlay, nextCommand, notify, run, spaces } from "herdr";
import { resolveProject, fetchSprintIssues, currentStatusMapping, transitions as fetchTransitions, transitionFields, moveIssue, fieldValue } from "./jira.js";
import { collectEvidence } from "./evidence.js";
import { correlateEvidence, detectDrift, matchTransition, buildNeedsYou } from "./drift.js";
import {
  STEP_MODES, STEP_MODE_LABEL, buildDeterministicPlan, moveStepWave, moveStepOrder,
  splitStepToNewTrack, mergeTrackInto, togglePin, setStepMode, toggleWaveGate,
  resetUnpinned, scheduleWorkItem, removeWorkItemFromPlan, setTrackRepo, slug,
} from "./planner.js";
import {
  loadPlan, savePlan, loadBinding, plansDir,
  loadLocalState, saveLocalState, loadSlackCache, saveSlackCache,
} from "./store.js";
import { launchStep, launchWave, focusTarget, trackSpaceId } from "./launch.js";
import { cleanWorkspace, validWorkspace, storeSlackToken, removeSlackToken } from "./slack-client.js";
import { configuredWorkspace, clearSlackAuthCache, testSlackAuth, fetchSlackWorkItems, fetchThreadPreview, postSlackReply } from "./slack.js";
import { applyLocalSlackState, createAdhocWorkItem, computeStatusSummary } from "./slack-model.js";
import {
  getStrategyRun, startBackgroundStrategy, loadStrategyResult,
  cancelStrategyRun, discardStrategyRun, pollStrategyRun,
  validateConfiguredModels, demoStrategyProposal, demoStrategyRunningState,
} from "./strategy.js";
import { formatElapsed } from "./strategy-model.js";
import { approveWaveGate, clearStepDecision } from "./orchestrator-model.js";
import { orchestratorStatus, launchOrchestrator } from "./orchestrator.js";
import { analyzeMachineMismatch, applyPauseMetadata, buildRehydrationPlan } from "./handover-model.js";
import { resolveMachineId, inspectHandoverTracks, wipCommitAndPush, gitSyncPull, gitSyncPush, rehydrateTracksOnMachine } from "./handover.js";
import { suggestMachineForTrack, assignSuggestedMachines, setTrackMachine, clearTrackMachinePin } from "./machines-model.js";
import { discoverMachines } from "./machines.js";
import { demoSnapshot, demoHandoverEntries } from "./demo.js";
import {
  SPINNER, iconPath, iconTile, iconBtn, tint, dialogKeys, closeDialog, openUrl, pill, btn, priorityColor,
  stepStatusColor, needsKindMeta, originMeta, osBadgeLabel, renderKpiStrip, renderMachinesBar, renderMachinePicker,
  renderTransitionPicker, renderTransitionForm, renderLoadingCard,
  renderRefreshBar, renderSlackSetupCard, renderAdhocForm, renderSlackPreviewCard,
  renderResumeBanner, renderStrategyBanner, renderStrategyCard, renderHandoverCard,
} from "./ui.js";

const MOD = "sprint-pilot";
const ICON = `mods/${MOD}/pilot.svg`;
const KEY_SUMMARY = "sprint-pilot.statusSummary";
const KEY_FOCUS = "sprint-pilot.openFocus";
const KEY_LEADER = "sprint-pilot.pollLeader";
const LEASE_MS = 45000;
const STATUS_BEAT_MS = 15000;
const COPY_ID = `sp-${Math.random().toString(36).slice(2, 8)}`;

const LOAD_STAGES = [
  { id: "project", label: "Resolve Jira project" },
  { id: "repos", label: "Scan local repositories, branches & PRs" },
  { id: "jira", label: "Fetch active sprint, reopened issues & comments" },
  { id: "slack", label: "Check Slack mentions, DMs, threads & saved items" },
  { id: "plan", label: "Compute status drift & execution plan" },
];

function makeProgress(stageId, pct, detail, note = "") {
  const idx = LOAD_STAGES.findIndex((s) => s.id === stageId);
  return {
    stage: stageId,
    pct,
    detail,
    stages: LOAD_STAGES.map((s, i) => ({
      id: s.id,
      label: s.label,
      state: i < idx ? "done" : i === idx ? "active" : "pending",
      note: i === idx ? note : "",
    })),
  };
}

const kitOff = () => {
  const v = shared("herdr-mods.disabled");
  return Array.isArray(v) && v.includes(MOD);
};
const offView = () => {
  const o = props()?.overlay;
  if (o) closeOverlay(o);
  return div();
};

const shortRepo = (remote) => {
  const r = String(remote ?? "").trim();
  if (!r || r === "unassigned") return "unassigned";
  return r.split("/").filter(Boolean).pop() || r;
};

const nextMode = (mode, kind = "jira") => {
  const base = kind === "jira"
    ? STEP_MODES.filter((m) => m !== "custom")
    : ["work", "plan", "investigate"];
  const idx = base.indexOf(mode);
  return base[(idx + 1) % base.length];
};

const isStatusAlive = () => Date.now() - (globalThis.__sprintPilotStatusBeat || 0) < 10000;

const isSnoozed = (wi, nowMs = Date.now()) => {
  if (!wi?.snoozedUntil) return false;
  const ms = new Date(wi.snoozedUntil).getTime();
  return Number.isFinite(ms) && ms > nowMs;
};

export default class SprintPilot extends View {
  init(given, cx) {
    this.props = (given && Object.keys(given).length ? given : props()) || {};
    this.part = this.props.part === "status" ? "status" : "dialog";
    if (this.part === "status") {
      this.initStatus(cx);
      return;
    }
    this.initDialog(cx);
  }

  // ---- Status Bar Chip (`props.part = "status"`) -------------------------------------------

  initStatus(cx) {
    this.polling = false;
    this.lastPollAt = 0;
    this.statusDemo = false;
    globalThis.__sprintPilotStatusBeat = Date.now();
    if (checking()) return;
    cx.timer.every(2000, (cx) => {
      globalThis.__sprintPilotStatusBeat = Date.now();
      if (kitOff()) return;
      const strat = getStrategyRun();
      if (strat?.status !== "running") return;
      cx.spawn(async (cx) => {
        await pollStrategyRun({ statusAlive: true });
        cx.notify();
      });
      cx.notify();
    });
    cx.timer.every(STATUS_BEAT_MS, (cx) => {
      if (!kitOff()) this.pollSlackStatus(cx);
    });
    cx.timer.after(1200, (cx) => {
      if (!kitOff()) this.pollSlackStatus(cx);
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (kitOff()) continue;
        if (c === "open") run("mod.open", { name: MOD });
        else if (c === "focus-strategy") {
          setShared(KEY_FOCUS, "strategy");
          if (!globalThis.__sprintPilotDialogOpen) run("mod.open", { name: MOD });
        }
        else if (c === "status-demo") {
          this.statusDemo = !this.statusDemo;
          if (this.statusDemo) {
            setShared(KEY_SUMMARY, {
              updatedAt: Date.now(),
              jiraAttention: 2,
              driftCount: 1,
              slackPending: 3,
              blockedCount: 1,
              runningWaves: 1,
              runningWaveLabel: "W1",
              totalNeedsYou: 5,
              slackConnected: true,
              slackError: "",
            });
          } else {
            setShared(KEY_SUMMARY, {
              updatedAt: Date.now(),
              jiraAttention: 0,
              driftCount: 0,
              slackPending: 0,
              blockedCount: 0,
              runningWaves: 0,
              runningWaveLabel: "",
              totalNeedsYou: 0,
              slackConnected: false,
              slackError: "",
            });
          }
          cx.notify();
        }
      }
    });
  }

  pollSlackStatus(cx) {
    if (this.polling || this.statusDemo) return;
    const ws = configuredWorkspace();
    if (!ws) return;
    const pollSec = Math.max(30, Number(shared("sprint-pilot.slackPollSec")) || 120);
    const now = Date.now();
    if (now - this.lastPollAt < pollSec * 1000) return;

    const leader = shared(KEY_LEADER);
    if (leader && leader.copy !== COPY_ID && now - (leader.at ?? 0) < LEASE_MS) return;
    setShared(KEY_LEADER, { copy: COPY_ID, at: now });

    this.polling = true;
    this.lastPollAt = now;
    cx.spawn(async (cx) => {
      try {
        const local = await loadLocalState();
        const res = await fetchSlackWorkItems(ws, local.slack);
        await saveSlackCache({
          updatedAt: Date.now(),
          items: res.items,
          auth: res.auth,
          error: res.error,
        });
        const prev = shared(KEY_SUMMARY) || {};
        const slackPending = res.items.filter((w) => !w.handled && !isSnoozed(w)).length;
        const jiraAttention = Number(prev.jiraAttention) || 0;
        setShared(KEY_SUMMARY, {
          ...prev,
          updatedAt: Date.now(),
          slackPending,
          totalNeedsYou: jiraAttention + slackPending,
          slackConnected: Boolean(res.auth?.ok),
          slackError: res.error || "",
        });
      } catch (e) {
        console.log(`sprint-pilot slack poll: ${e?.message ?? e}`);
      } finally {
        this.polling = false;
        cx.notify();
      }
    });
  }

  renderStatus(t) {
    const stratRun = getStrategyRun();
    if (stratRun?.status === "running") {
      const elapsed = formatElapsed(Date.now() - (Number(stratRun.startedAt) || Date.now()), { compact: true });
      const modeLbl = stratRun.mode === "deep" ? "Deep" : "Fast";
      return h_flex().id("sprint-pilot-status").size_full().px(6).items_center().justify_center()
        .bg(t.chrome).border_t(1).border_color(t.border).text_size(11.5)
        .child(
          h_flex().id("sp-status-btn").h(20).px(7).gap(5).items_center().rounded(5).cursor_pointer()
            .bg(tint(t.accent, "20")).border_1().border_color(tint(t.accent, "55"))
            .text_color(t.accent).font_medium()
            .hover((st) => st.opacity(0.9))
            .tooltip(`AI Strategy (${modeLbl}) running in background · ${elapsed} elapsed. Click to view progress.`)
            .on_click(() => {
              setShared(KEY_FOCUS, "strategy");
              run("mod.open", { name: MOD });
            })
            .child(svg(SPINNER).size(12).flex_none().text_color(t.accent).spin(900))
            .child(div().truncate().child(`Pilot · AI ${modeLbl} ${elapsed}`)),
        );
    }

    if (stratRun?.status === "ready") {
      return h_flex().id("sprint-pilot-status").size_full().px(6).items_center().justify_center()
        .bg(t.chrome).border_t(1).border_color(t.border).text_size(11.5)
        .child(
          h_flex().id("sp-status-btn").h(20).px(7).gap(5).items_center().rounded(5).cursor_pointer()
            .bg(tint(t.ansi2, "20")).border_1().border_color(tint(t.ansi2, "55"))
            .text_color(t.ansi2).font_medium()
            .hover((st) => st.opacity(0.9))
            .tooltip(`AI Strategy ready: ${stratRun.summary || "Click to review & apply."}`)
            .on_click(() => {
              setShared(KEY_FOCUS, "strategy");
              run("mod.open", { name: MOD });
            })
            .child(svg(ICON).size(12).flex_none().text_color(t.ansi2).loop("opacity", { from: 0.45, to: 1, period: 1100 }))
            .child(div().truncate().child("Pilot · AI Ready!")),
        );
    }

    const s = shared(KEY_SUMMARY) || {};
    const jira = Number(s.jiraAttention) || 0;
    const slack = Number(s.slackPending) || 0;
    const total = jira + slack;
    const blocked = Number(s.blockedCount) || 0;
    const running = Number(s.runningWaves) || 0;
    const waveLabel = s.runningWaveLabel || "W1";

    let text = "Pilot";
    let fg = t.muted;
    if (running > 0 && total > 0) {
      text = `Pilot · ${waveLabel} · ${total}!`;
      fg = blocked > 0 ? t.ansi1 : t.ansi3;
    } else if (running > 0) {
      text = `Pilot · ${waveLabel} run`;
      fg = t.accent;
    } else if (jira > 0 && slack > 0) {
      text = `Pilot · ${jira}J · ${slack}S`;
      fg = blocked > 0 ? t.ansi1 : t.ansi3;
    } else if (jira > 0) {
      text = `Pilot · ${jira} Jira`;
      fg = blocked > 0 ? t.ansi1 : t.ansi3;
    } else if (slack > 0) {
      text = `Pilot · ${slack} Slack`;
      fg = t.ansi5 || t.accent;
    }

    const tipParts = ["Open Sprint Pilot"];
    if (jira > 0) tipParts.push(`${jira} Jira item(s) need attention (${Number(s.driftCount) || 0} drift)`);
    if (slack > 0) tipParts.push(`${slack} Slack item(s) pending`);
    if (running > 0) tipParts.push(`${running} wave(s) running (${waveLabel})`);
    if (s.slackError) tipParts.push(`Slack warning: ${s.slackError}`);
    if (!jira && !slack && !running) tipParts.push("All clear");

    return h_flex().id("sprint-pilot-status").size_full().px(6).items_center().justify_center()
      .bg(t.chrome).border_t(1).border_color(t.border).text_size(11.5)
      .child(
        h_flex().id("sp-status-btn").h(20).px(7).gap(5).items_center().rounded(5).cursor_pointer()
          .text_color(fg)
          .hover((st) => st.bg(t.hover).text_color(t.foreground))
          .tooltip(tipParts.join(" · "))
          .on_click(() => {
            setShared(KEY_FOCUS, total > 0 ? "needs" : "waves");
            run("mod.open", { name: MOD });
          })
          .child(svg(ICON).size(12).flex_none().text_color(total > 0 ? fg : t.accent))
          .child(div().truncate().child(text)),
      );
  }

  // ---- Main Cockpit Dialog -----------------------------------------------------------------

  initDialog(cx) {
    this.keys = cx.focus_handle();
    this.scope = "mine";
    this.demo = false;
    this.loading = false;
    this.loadSeq = 0;
    this.progress = null;
    this.loadingDemo = false;
    this.error = "";
    this.notice = "";
    this.project = null;
    this.sprintLabel = "";
    this.jiraItems = [];
    this.slackItems = [];
    this.adhocItems = [];
    this.workItems = [];
    this.localState = { slack: {}, adhoc: [] };
    this.slackAuth = null;
    this.slackError = "";
    this.evidenceMap = new Map();
    this.driftMap = new Map();
    this.needsYou = [];
    this.repoCatalog = [];
    this.plan = null;
    this.binding = { planId: "default", machineId: "local", orchestrator: null, tracks: {}, steps: {} };
    this.needsExpanded = true;
    this.inboxExpanded = true;
    this.showSnoozed = false;
    this.busyKey = null;
    this.trForm = null;
    this.trPicker = null;
    this.trError = "";

    // Phase 2 inline panels
    this.slackSetup = null; // { workspaceInput, tokenInput, auth, busy, error, notice }
    this.adhocForm = null; // { titleInput, notesInput, priority, repoRemote, linkedJiraKey, error }
    this.slackPreview = null; // { item, loading, messages, reason, replyInput, confirming, confirmText, sending, error }
    this.linkPicker = null; // { item }

    // Phase 3 inline panels & multi-machine state
    this.machineId = "local";
    this.machineList = [];
    this.excludedMachines = [];
    this.machineLimits = {};
    this.machinePicker = null;
    this.strategyPanel = null; // { mode, agentKey, running, proposal, error }
    this.handoverPanel = null; // { tab, machineId, plansDir, gitSyncEnabled, scanning, busy, busyKey, syncing, entries, rehydrate, mismatch, noteInput, error, notice }
    this.handoverDismissed = false;
    this.orchBusy = false;
    this.demoStrategyRun = null;
    this.loadedResultRunId = null;
    this.loadedProposal = null;
    this.lastStratPollAt = 0;

    if (!checking()) globalThis.__sprintPilotDialogOpen = true;

    const focusHint = shared(KEY_FOCUS);
    const existingStrat = getStrategyRun();
    if (focusHint === "needs") {
      this.needsExpanded = true;
      setShared(KEY_FOCUS, null);
    } else if (focusHint === "strategy") {
      setShared(KEY_FOCUS, null);
    }

    if (checking()) return;
    cx.timer.after(40, () => { try { this.keys.focus(); } catch { /* ignore */ } });
    cx.timer.every(1000, (cx) => {
      if (kitOff() || this.demo) return;
      const sr = getStrategyRun();
      if (!sr) return;
      if (sr.status === "running") {
        cx.notify();
        const now = Date.now();
        if (now - this.lastStratPollAt >= 2000) {
          this.lastStratPollAt = now;
          cx.spawn(async (cx) => {
            await pollStrategyRun({ statusAlive: isStatusAlive() });
            this.syncStrategyRunState(cx);
          });
        }
      } else if (sr.status === "ready" && this.loadedResultRunId !== sr.runId) {
        this.syncStrategyRunState(cx);
      }
    });
    cx.timer.every(3000, (cx) => {
      if (kitOff() || this.demo || this.loading || !this.plan?.planId) return;
      this.syncExternalCheckpoint(cx);
    });
    if (focusHint === "strategy" || existingStrat?.status === "running" || existingStrat?.status === "ready") {
      this.syncStrategyRunState(cx, { openCard: true });
    }
    this.refresh(cx);

    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (kitOff()) continue;
        if (c === "refresh") this.refresh(cx);
        else if (c === "demo") this.toggleDemo(cx);
        else if (c === "waves-demo") this.openWavesDemo(cx);
        else if (c === "machines-demo") this.openMachinesDemo(cx);
        else if (c === "strategy-demo") this.openStrategyDemo(cx);
        else if (c === "strategy-running-demo") this.openStrategyRunningDemo(cx);
        else if (c === "focus-strategy") this.syncStrategyRunState(cx, { openCard: true });
        else if (c === "handover-demo") this.openHandoverDemo(cx);
        else if (c === "loading-demo") this.toggleLoadingDemo(cx);
        else if (c === "open-slack-setup") this.openSlackSetup(cx);
        else if (c === "open-adhoc") this.openAdhocForm(cx);
        else if (c === "open-strategy") this.openStrategyPanel(cx);
        else if (c === "open-handover") this.openHandoverPanel(cx);
        else if (c === "preview-first-slack") {
          const first = this.slackItems[0] || this.workItems.find((w) => w.kind === "slack");
          if (first) this.openSlackPreview(first, cx);
        }
        else if (c === "scope-mine") this.setScope("mine", cx);
        else if (c === "scope-all") this.setScope("all", cx);
        else if (c === "scope-unassigned") this.setScope("unassigned", cx);
        else if (c === "replan") this.replanUnpinned(cx);
        cx.notify();
      }
    });
  }

  async close() {
    if (this.part === "dialog") {
      globalThis.__sprintPilotDialogOpen = false;
    }
  }

  activeStrategyRun() {
    return this.demo ? this.demoStrategyRun : getStrategyRun();
  }

  syncStrategyRunState(cx, { openCard = false } = {}) {
    if (this.demo) return;
    const r = getStrategyRun();
    if (!r) {
      this.loadedResultRunId = null;
      this.loadedProposal = null;
      if (this.strategyPanel) {
        this.strategyPanel.running = false;
        this.strategyPanel.run = null;
      }
      cx.notify();
      return;
    }
    const ensurePanel = () => {
      if (!this.strategyPanel) {
        this.closeOtherPanels();
        this.strategyPanel = {
          mode: r.mode || "fast",
          agentKey: r.agentKey || String(shared("sprint-pilot.strategyAgent") || shared("sprint-pilot.defaultAgent") || "claude"),
          model: r.model ?? String(shared("sprint-pilot.strategyModel") ?? "").trim(),
          running: false,
          validating: false,
          validation: null,
          proposal: null,
          error: "",
          run: r,
        };
      }
    };
    if (r.status === "running") {
      if (openCard) ensurePanel();
      if (this.strategyPanel) {
        this.strategyPanel.mode = r.mode || this.strategyPanel.mode;
        this.strategyPanel.agentKey = r.agentKey || this.strategyPanel.agentKey;
        this.strategyPanel.model = r.model ?? this.strategyPanel.model;
        this.strategyPanel.running = true;
        this.strategyPanel.run = r;
        this.strategyPanel.error = "";
        this.strategyPanel.proposal = null;
      }
      cx.notify();
      return;
    }
    if (r.status === "ready") {
      if (openCard) ensurePanel();
      if (this.strategyPanel) {
        this.strategyPanel.running = false;
        this.strategyPanel.run = r;
        this.strategyPanel.error = "";
      }
      if (this.loadedResultRunId === r.runId && this.loadedProposal) {
        if (this.strategyPanel) this.strategyPanel.proposal = this.loadedProposal;
        cx.notify();
        return;
      }
      cx.spawn(async (cx) => {
        const res = await loadStrategyResult(r);
        if (getStrategyRun()?.runId !== r.runId) return;
        this.loadedResultRunId = r.runId;
        this.loadedProposal = res;
        if (this.strategyPanel) {
          this.strategyPanel.running = false;
          this.strategyPanel.run = getStrategyRun();
          if (res?.ok) this.strategyPanel.proposal = res;
          else this.strategyPanel.error = "Could not load validated AI strategy proposal from disk.";
        }
        cx.notify();
      });
      return;
    }
    if (r.status === "failed") {
      if (openCard) ensurePanel();
      if (this.strategyPanel) {
        this.strategyPanel.running = false;
        this.strategyPanel.run = r;
        this.strategyPanel.proposal = null;
        this.strategyPanel.error = r.error || "AI strategy refinement failed.";
      }
      cx.notify();
    }
  }

  syncExternalCheckpoint(cx) {
    const planId = this.plan?.planId;
    const knownUpdatedAt = this.plan?.updatedAt;
    if (!planId) return;
    cx.spawn(async (cx) => {
      const disk = await loadPlan(planId).catch(() => null);
      if (!disk || !disk.updatedAt || disk.updatedAt === knownUpdatedAt) return;
      if (this.demo || this.loading || this.plan?.planId !== planId) return;
      this.plan = disk;
      this.recomputeNeeds();
      this.publishSummary();
      cx.notify();
    });
  }

  publishSummary() {
    if (this.demo) return;
    setShared(KEY_SUMMARY, computeStatusSummary({
      needsYou: this.needsYou,
      workItems: this.workItems,
      plan: this.plan,
      slackAuth: this.slackAuth,
      slackError: this.slackError,
    }));
  }

  combineWorkItems() {
    const slack = applyLocalSlackState(this.slackItems, this.localState.slack);
    this.slackItems = slack;
    this.adhocItems = Array.isArray(this.localState.adhoc) ? this.localState.adhoc : [];
    this.workItems = [...this.jiraItems, ...slack, ...this.adhocItems];
  }

  toggleDemo(cx) {
    this.demo = !this.demo;
    this.loadingDemo = false;
    this.loadSeq++;
    this.loading = false;
    this.progress = null;
    this.trForm = null;
    this.trPicker = null;
    this.trError = "";
    this.slackSetup = null;
    this.adhocForm = null;
    this.slackPreview = null;
    this.linkPicker = null;
    this.strategyPanel = null;
    this.handoverPanel = null;
    this.machinePicker = null;
    this.demoStrategyRun = null;
    this.handoverDismissed = false;
    this.error = "";
    this.notice = "";
    if (this.demo) {
      const snap = demoSnapshot();
      this.machineId = "laptop-home";
      this.machineList = snap.machines ?? [];
      this.excludedMachines = (snap.machines ?? []).filter((m) => m.excluded).map((m) => m.id);
      this.machineLimits = {};
      this.project = snap.project;
      this.sprintLabel = snap.sprintLabel;
      this.workItems = snap.workItems;
      this.jiraItems = snap.workItems.filter((w) => w.kind === "jira");
      this.slackItems = snap.workItems.filter((w) => w.kind === "slack");
      this.adhocItems = snap.workItems.filter((w) => w.kind === "adhoc");
      this.slackAuth = snap.slackAuth;
      this.slackError = "";
      this.evidenceMap = snap.evidenceMap;
      this.driftMap = snap.driftMap;
      this.plan = snap.plan;
      this.needsYou = snap.needsYou;
      this.repoCatalog = snap.repoCatalog;
      this.needsExpanded = true;
      this.inboxExpanded = true;
      cx.notify();
      return;
    }
    this.refresh(cx);
  }

  setScope(scope, cx) {
    if (this.scope === scope && !this.demo) return;
    this.scope = scope;
    this.demo = false;
    this.refresh(cx);
  }

  toggleLoadingDemo(cx) {
    this.loadingDemo = !this.loadingDemo;
    this.loadSeq++;
    if (this.loadingDemo) {
      this.demo = false;
      this.plan = null;
      this.workItems = [];
      this.needsYou = [];
      this.error = "";
      this.notice = "";
      this.loading = true;
      this.progress = makeProgress("repos", 42, "Scanning billing-api (3/8)", "3/8");
      cx.notify();
      return;
    }
    this.loading = false;
    this.progress = null;
    this.refresh(cx);
  }

  setProgress(stageId, pct, detail, note, cx) {
    this.progress = makeProgress(stageId, pct, detail, note);
    cx.notify();
  }

  refresh(cx) {
    if (this.demo) return;
    this.loadingDemo = false;
    const seq = ++this.loadSeq;
    this.loading = true;
    this.error = "";
    this.trForm = null;
    this.trPicker = null;
    this.setProgress("project", 8, "Resolving Jira project…", "", cx);
    cx.spawn(async (cx) => {
      try {
        const [project, localState, slackCache, machineId] = await Promise.all([
          resolveProject().catch(() => null),
          loadLocalState().catch(() => ({ slack: {}, adhoc: [] })),
          loadSlackCache().catch(() => ({ updatedAt: 0, items: [], auth: null, error: "" })),
          resolveMachineId().catch(() => "local"),
        ]);
        if (seq !== this.loadSeq || this.demo) return;
        this.machineId = machineId;
        this.localState = localState;
        this.project = project;
        this.slackItems = slackCache.items ?? [];
        this.slackAuth = slackCache.auth ?? null;
        this.slackError = slackCache.error ?? "";

        this.setProgress("repos", 16, "Discovering local repositories…", "", cx);
        const ev = await collectEvidence(new Set(), ({ done, total, repo }) => {
          if (seq !== this.loadSeq || this.demo) return;
          const pct = total > 0 ? 16 + Math.round((done / total) * 32) : 48;
          const detail = repo
            ? `Scanning ${repo} (${done}/${total})`
            : total > 0 ? `Scanning ${total} local repositories…` : "No local repositories found";
          const note = total > 0 ? `${done}/${total}` : "";
          this.setProgress("repos", pct, detail, note, cx);
        });
        if (seq !== this.loadSeq || this.demo) return;
        this.repoCatalog = ev.repoCatalog;

        const machInfo = await discoverMachines(ev.repoCatalog).catch(() => ({ machines: [], excludedNames: [], limits: {} }));
        if (seq !== this.loadSeq || this.demo) return;
        this.machineList = machInfo.machines ?? [];
        this.excludedMachines = machInfo.excludedNames ?? [];
        this.machineLimits = machInfo.limits ?? {};

        let jiraItems = [];
        let sprintLabel = "Inbox";
        if (project) {
          this.setProgress("jira", 58, "Fetching active sprint, reopened issues & comments from Jira…", project.key, cx);
          const jiraRes = await fetchSprintIssues(project, this.scope, ev.repoCatalog);
          if (seq !== this.loadSeq || this.demo) return;
          jiraItems = jiraRes.items;
          sprintLabel = jiraRes.sprintLabel;
        } else {
          this.notice = "No Jira project linked yet — Slack & ad-hoc Work Items still work. Configure Jira in the Issues panel.";
        }
        this.jiraItems = jiraItems;
        this.sprintLabel = sprintLabel;

        const ws = configuredWorkspace();
        if (ws) {
          this.setProgress("slack", 76, "Checking Slack mentions, DMs, threads & saved items…", ws, cx);
          const slackRes = await fetchSlackWorkItems(ws, localState.slack);
          if (seq !== this.loadSeq || this.demo) return;
          this.slackItems = slackRes.items;
          this.slackAuth = slackRes.auth;
          this.slackError = slackRes.error || "";
          await saveSlackCache({
            updatedAt: Date.now(),
            items: slackRes.items,
            auth: slackRes.auth,
            error: slackRes.error || "",
          }).catch(() => {});
        } else {
          this.slackItems = [];
          this.slackAuth = null;
          this.slackError = "";
        }

        this.combineWorkItems();

        this.setProgress("plan", 92, "Computing status drift & Waves → Tracks → Steps plan…", `${this.workItems.length} items`, cx);
        const planKey = project?.key || "DEFAULT";
        const planId = `sprint-${slug(planKey, 16) || "default"}`;
        const [savedPlan, savedBinding] = await Promise.all([
          loadPlan(planId).catch(() => null),
          loadBinding(planId).catch(() => ({ planId, machineId: "local", orchestrator: null, tracks: {}, steps: {} })),
        ]);
        if (seq !== this.loadSeq || this.demo) return;
        this.binding = savedBinding;

        const evidenceMap = correlateEvidence(this.workItems, ev.rawEvidence);
        this.evidenceMap = evidenceMap;

        const defaultMode = String(shared("sprint-pilot.defaultMode") || "sdd-flow");
        const waveGateDefault = shared("sprint-pilot.waveGateDefault") === true;
        const rawPlan = buildDeterministicPlan(this.workItems, evidenceMap, savedPlan, {
          project: planKey,
          title: project ? `${project.key} — ${sprintLabel}` : "Sprint Pilot — Unified Plan",
          defaultMode,
          waveGateDefault,
          machineId: this.machineId,
        });
        const plan = assignSuggestedMachines(rawPlan, {
          machines: this.machineList,
          repoCatalog: this.repoCatalog,
          evidenceMap,
          limits: this.machineLimits,
        });
        this.plan = plan;
        await savePlan(plan).catch(() => {});

        this.recomputeNeeds();
        this.publishSummary();
      } catch (e) {
        if (seq === this.loadSeq && !this.demo) this.error = String(e?.message ?? e);
      } finally {
        if (seq === this.loadSeq) {
          this.loading = false;
          this.progress = null;
        }
        cx.notify();
      }
    });
  }

  recomputeNeeds() {
    const mapping = currentStatusMapping(this.project?.key ?? "");
    const stepByItem = new Map();
    for (const w of this.plan?.waves ?? []) {
      for (const tr of w.tracks ?? []) {
        for (const s of tr.steps ?? []) stepByItem.set(s.workItemId, s);
      }
    }
    const driftMap = new Map();
    for (const wi of this.workItems) {
      if (wi.kind !== "jira") continue;
      const d = detectDrift(wi, this.evidenceMap.get(wi.id), mapping, stepByItem.get(wi.id));
      if (d) driftMap.set(wi.id, d);
    }
    this.driftMap = driftMap;
    this.needsYou = buildNeedsYou(this.workItems, this.evidenceMap, driftMap, this.plan);
  }

  persistPlan(next, cx) {
    this.plan = next;
    this.recomputeNeeds();
    this.publishSummary();
    cx.notify();
    if (!this.demo) {
      cx.spawn(async () => { await savePlan(next).catch(() => {}); });
    }
  }

  persistLocal(cx) {
    if (this.demo) return;
    const snapshot = { slack: { ...this.localState.slack }, adhoc: [...this.localState.adhoc] };
    cx.spawn(async () => { await saveLocalState(snapshot).catch(() => {}); });
  }

  replanUnpinned(cx) {
    if (!this.plan) return;
    const defaultMode = String(shared("sprint-pilot.defaultMode") || "sdd-flow");
    const waveGateDefault = shared("sprint-pilot.waveGateDefault") === true;
    const next = resetUnpinned(this.plan, this.workItems, this.evidenceMap, {
      project: this.project?.key ?? "DEFAULT",
      title: this.plan.title,
      defaultMode,
      waveGateDefault,
      machineId: this.machineId,
    });
    this.persistPlan(next, cx);
    this.notice = "Rebuilt unpinned items around your Manual Pins.";
  }

  // ---- Phase 3: AI Strategy, Orchestrator & Multi-Machine Handover -------------------------

  closeOtherPanels() {
    this.slackSetup = null;
    this.adhocForm = null;
    this.slackPreview = null;
    this.linkPicker = null;
    this.strategyPanel = null;
    this.handoverPanel = null;
    this.trPicker = null;
    this.machinePicker = null;
  }

  openSettings() {
    try {
      const hub = shared("mods-hub");
      setShared("mods-hub", { ...(hub && typeof hub === "object" ? hub : {}), tab: "settings", section: MOD, goTo: Date.now() });
      run("mod.open", { name: "mods-hub" });
    } catch { /* ignore */ }
  }

  openMachinePicker(track, cx) {
    this.closeOtherPanels();
    const res = suggestMachineForTrack(track, {
      machines: this.machineList,
      repoCatalog: this.repoCatalog,
      evidenceMap: this.evidenceMap,
      limits: this.machineLimits,
    });
    this.machinePicker = {
      trackId: track.id,
      trackName: track.name,
      repoRemote: track.repoRemote,
      currentMachine: track.machine || "local",
      repoInfo: res.repoInfo,
      candidates: res.candidates,
    };
    cx.notify();
  }

  openMachinesDemo(cx) {
    if (!this.demo) this.toggleDemo(cx);
    this.needsExpanded = false;
    this.inboxExpanded = false;
    this.handoverDismissed = true;
    const posTrack = (this.plan?.waves ?? []).flatMap((w) => w.tracks ?? []).find((tr) => tr.repoRemote?.includes("pos-client"))
      ?? this.plan?.waves?.[0]?.tracks?.[0];
    if (posTrack) this.openMachinePicker(posTrack, cx);
    cx.notify();
  }

  currentMismatch() {
    if (!this.plan) return { isHandover: false, fromMachine: "local", pausedAt: null, activeTrackCount: 0, pendingStepCount: 0 };
    return analyzeMachineMismatch(this.plan, this.machineId);
  }

  openStrategyPanel(cx) {
    if (this.strategyPanel) { this.strategyPanel = null; cx.notify(); return; }
    this.closeOtherPanels();
    const active = this.activeStrategyRun();
    const agentKey = active?.agentKey || String(shared("sprint-pilot.strategyAgent") || shared("sprint-pilot.defaultAgent") || "claude");
    const model = active?.model ?? String(shared("sprint-pilot.strategyModel") ?? "").trim();
    this.strategyPanel = {
      mode: active?.mode || "fast",
      agentKey,
      model,
      running: active?.status === "running",
      validating: false,
      validation: null,
      proposal: this.demo ? null : (active?.status === "ready" ? this.loadedProposal : null),
      error: active?.status === "failed" ? (active.error || "AI strategy refinement failed.") : "",
      run: active,
    };
    if (!this.demo && active?.status === "ready" && this.loadedResultRunId !== active.runId) {
      this.syncStrategyRunState(cx, { openCard: true });
    }
    cx.notify();
  }

  openStrategyDemo(cx) {
    if (!this.demo) this.toggleDemo(cx);
    this.closeOtherPanels();
    this.demoStrategyRun = null;
    const proposal = demoStrategyProposal(this.plan);
    this.strategyPanel = {
      mode: "fast",
      agentKey: "claude",
      model: "sonnet",
      running: false,
      validating: false,
      validation: { ok: true, text: "All valid — Plan/Orchestrator/Execution: claude (sonnet) OK" },
      proposal,
      error: "",
      run: null,
    };
    cx.notify();
  }

  openStrategyRunningDemo(cx) {
    if (!this.demo) this.toggleDemo(cx);
    this.closeOtherPanels();
    this.needsExpanded = false;
    this.inboxExpanded = false;
    this.handoverDismissed = true;
    const run = demoStrategyRunningState();
    this.demoStrategyRun = run;
    this.strategyPanel = {
      mode: "deep",
      agentKey: run.agentKey,
      model: run.model,
      running: true,
      validating: false,
      validation: null,
      proposal: null,
      error: "",
      run,
    };
    cx.notify();
  }

  validateModelsInPanel(cx) {
    const st = this.strategyPanel;
    if (!st || st.validating || st.running) return;
    st.agentKey = String(shared("sprint-pilot.strategyAgent") || shared("sprint-pilot.defaultAgent") || "claude");
    st.model = String(shared("sprint-pilot.strategyModel") ?? "").trim();
    if (this.demo) {
      st.validation = { ok: true, text: "Demo: all configured providers and models validated." };
      cx.notify();
      return;
    }
    st.validating = true;
    st.validation = null;
    st.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = await validateConfiguredModels();
        if (this.strategyPanel !== st) return;
        st.validation = { ok: res.ok, text: res.ok ? res.text : res.error };
      } catch (e) {
        if (this.strategyPanel === st) st.validation = { ok: false, text: String(e?.message ?? e) };
      } finally {
        st.validating = false;
        cx.notify();
      }
    });
  }

  openWavesDemo(cx) {
    if (!this.demo) this.toggleDemo(cx);
    this.closeOtherPanels();
    this.needsExpanded = false;
    this.inboxExpanded = false;
    this.handoverDismissed = true;
    cx.notify();
  }

  runStrategyRefinement(cx) {
    const st = this.strategyPanel;
    if (!st || st.running || !this.plan) return;
    if (this.demo) {
      st.proposal = demoStrategyProposal(this.plan);
      st.error = "";
      this.demoStrategyRun = null;
      cx.notify();
      return;
    }
    const existing = getStrategyRun();
    if (existing?.status === "running") {
      this.syncStrategyRunState(cx, { openCard: true });
      return;
    }
    st.running = true;
    st.error = "";
    st.proposal = null;
    const mode = st.mode;
    const agentKey = String(shared("sprint-pilot.strategyAgent") || shared("sprint-pilot.defaultAgent") || "claude");
    const model = String(shared("sprint-pilot.strategyModel") ?? "").trim();
    st.agentKey = agentKey;
    st.model = model;
    this.loadedResultRunId = null;
    this.loadedProposal = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const run = await startBackgroundStrategy({
          plan: this.plan,
          workItems: this.workItems,
          evidenceMap: this.evidenceMap,
          repoCatalog: this.repoCatalog,
          machines: this.machineList,
          mode,
          agentKey,
          model,
        });
        if (this.strategyPanel === st) {
          st.run = run;
          st.running = true;
        }
        this.lastStratPollAt = Date.now();
        notify({
          title: `AI Strategy started (${mode === "deep" ? "Deep" : "Fast"})`,
          body: "Running in the background — safe to close Sprint Pilot. You will be notified when ready.",
          level: "info",
          timeout: 4500,
        });
      } catch (e) {
        if (this.strategyPanel === st) {
          st.running = false;
          st.error = String(e?.message ?? e);
        }
      } finally {
        cx.notify();
      }
    });
  }

  cancelStrategyRefinement(cx) {
    if (this.demo) {
      this.demoStrategyRun = null;
      if (this.strategyPanel) {
        this.strategyPanel.running = false;
        this.strategyPanel.run = null;
      }
      this.notice = "Demo: canceled background AI Strategy run.";
      cx.notify();
      return;
    }
    cx.spawn(async (cx) => {
      await cancelStrategyRun();
      this.loadedResultRunId = null;
      this.loadedProposal = null;
      if (this.strategyPanel) {
        this.strategyPanel.running = false;
        this.strategyPanel.run = null;
        this.strategyPanel.error = "";
      }
      this.notice = "Canceled background AI Strategy refinement.";
      cx.notify();
    });
  }

  discardStrategyProposal(cx) {
    this.loadedResultRunId = null;
    this.loadedProposal = null;
    if (this.strategyPanel) {
      this.strategyPanel.proposal = null;
      this.strategyPanel.error = "";
      this.strategyPanel.run = null;
      this.strategyPanel.running = false;
    }
    if (this.demo) {
      this.demoStrategyRun = null;
      cx.notify();
      return;
    }
    cx.spawn(async (cx) => {
      await discardStrategyRun();
      cx.notify();
    });
  }

  applyStrategyProposal(cx) {
    const prop = this.strategyPanel?.proposal ?? this.loadedProposal;
    if (!prop?.ok || !prop.proposedPlan) return;
    const next = { ...prop.proposedPlan, updatedByMachine: this.machineId, updatedAt: new Date().toISOString() };
    this.persistPlan(next, cx);
    this.strategyPanel = null;
    this.loadedResultRunId = null;
    this.loadedProposal = null;
    if (!this.demo) {
      cx.spawn(async () => { await discardStrategyRun(); });
    } else {
      this.demoStrategyRun = null;
    }
    this.notice = `Applied ${prop.mode === "deep" ? "Deep (Code)" : "Fast (Metadata)"} AI proposal (${prop.diff.pinnedPreservedCount} pin(s) preserved).`;
    cx.notify();
  }

  triggerOrchestrator(cx) {
    if (!this.plan || this.orchBusy) return;
    if (this.demo) {
      this.notice = "Demo: would open a dedicated Orchestrator Agent space using bridge-client.mjs (PowerMods Core Worktree Bridge).";
      cx.notify();
      return;
    }
    this.orchBusy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = await launchOrchestrator(cx, {
          plan: this.plan,
          binding: this.binding,
          repoCatalog: this.repoCatalog,
          machines: this.machineList,
        });
        notify({
          title: res.mode === "focused" ? "Focused Orchestrator" : "Orchestrator launched",
          body: res.mode === "focused" ? "Switched to running Orchestrator tab." : "Coordinating waves via PowerMods Core Worktree Bridge.",
          level: "success",
          timeout: 3500,
        });
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.orchBusy = false;
        cx.notify();
      }
    });
  }

  openHandoverPanel(cx, preferredTab = null) {
    if (this.handoverPanel && !preferredTab) { this.handoverPanel = null; cx.notify(); return; }
    this.closeOtherPanels();
    const mismatch = this.currentMismatch();
    const tab = preferredTab || (mismatch.isHandover ? "resume" : "pause");
    const noteInput = InputState.new({ placeholder: "What is next, open blockers, or test state…" });
    this.handoverPanel = {
      tab,
      machineId: this.machineId,
      plansDir: plansDir(),
      gitSyncEnabled: shared("sprint-pilot.gitSync") === true,
      scanning: false,
      busy: false,
      busyKey: null,
      syncing: false,
      entries: [],
      rehydrate: buildRehydrationPlan(this.plan, this.binding, this.repoCatalog, spaces() ?? []),
      mismatch,
      noteInput,
      error: "",
      notice: "",
    };
    cx.notify();
    if (!this.demo && this.plan) this.scanHandover(cx);
  }

  openHandoverDemo(cx) {
    if (!this.demo) this.toggleDemo(cx);
    this.openHandoverPanel(cx, "pause");
    if (this.handoverPanel) {
      this.handoverPanel.gitSyncEnabled = true;
      this.handoverPanel.entries = demoHandoverEntries(this.plan);
      this.handoverPanel.rehydrate = buildRehydrationPlan(this.plan, this.binding, this.repoCatalog, []);
    }
    cx.notify();
  }

  scanHandover(cx) {
    const ho = this.handoverPanel;
    if (!ho || !this.plan || ho.scanning) return;
    if (this.demo) {
      ho.entries = demoHandoverEntries(this.plan);
      ho.rehydrate = buildRehydrationPlan(this.plan, this.binding, this.repoCatalog, []);
      cx.notify();
      return;
    }
    ho.scanning = true;
    ho.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const entries = await inspectHandoverTracks(this.plan, this.binding, this.evidenceMap);
        if (this.handoverPanel !== ho) return;
        ho.entries = entries;
        ho.rehydrate = buildRehydrationPlan(this.plan, this.binding, this.repoCatalog, spaces() ?? []);
      } catch (e) {
        ho.error = String(e?.message ?? e);
      } finally {
        ho.scanning = false;
        cx.notify();
      }
    });
  }

  runWipPush(entry, cx) {
    const ho = this.handoverPanel;
    if (!ho || ho.busy) return;
    if (this.demo) {
      entry.dirtyCount = 0;
      entry.aheadCount = 0;
      entry.status = { state: "ready", label: "Clean & pushed", needsCommit: false, needsPush: false, ready: true };
      ho.notice = `Demo: WIP committed & pushed ${entry.branch}.`;
      cx.notify();
      return;
    }
    ho.busy = true;
    ho.busyKey = entry.trackId;
    ho.error = "";
    ho.notice = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await wipCommitAndPush(entry, this.plan?.planId || "plan");
        if (!r.ok) { ho.error = r.error; return; }
        ho.notice = `Pushed ${entry.branch}${r.committed ? " (WIP commit created)" : ""}.`;
        await this.refreshHandoverEntries(ho);
      } finally {
        ho.busy = false;
        ho.busyKey = null;
        cx.notify();
      }
    });
  }

  runWipPushAll(cx) {
    const ho = this.handoverPanel;
    if (!ho || ho.busy) return;
    const targets = ho.entries.filter((e) => e.status?.needsPush);
    if (!targets.length) return;
    if (this.demo) {
      for (const e of targets) {
        e.dirtyCount = 0;
        e.aheadCount = 0;
        e.status = { state: "ready", label: "Clean & pushed", needsCommit: false, needsPush: false, ready: true };
      }
      ho.notice = `Demo: WIP committed & pushed ${targets.length} branch(es).`;
      cx.notify();
      return;
    }
    ho.busy = true;
    ho.error = "";
    ho.notice = "";
    cx.notify();
    cx.spawn(async (cx) => {
      let pushed = 0;
      const errs = [];
      try {
        for (const entry of targets) {
          ho.busyKey = entry.trackId;
          cx.notify();
          const r = await wipCommitAndPush(entry, this.plan?.planId || "plan");
          if (r.ok) pushed++;
          else errs.push(`${entry.branch}: ${r.error}`);
        }
        if (errs.length) ho.error = errs.join(" · ");
        if (pushed) ho.notice = `Pushed ${pushed} branch(es).`;
        await this.refreshHandoverEntries(ho);
      } finally {
        ho.busy = false;
        ho.busyKey = null;
        cx.notify();
      }
    });
  }

  async refreshHandoverEntries(ho) {
    const entries = await inspectHandoverTracks(this.plan, this.binding, this.evidenceMap);
    if (this.handoverPanel === ho) ho.entries = entries;
  }

  savePausedCheckpoint(cx) {
    const ho = this.handoverPanel;
    if (!ho || !this.plan || ho.busy) return;
    const note = ho.noteInput.value().trim();
    const notesByTrack = {};
    if (note) {
      for (const w of this.plan.waves ?? []) {
        for (const tr of w.tracks ?? []) {
          if (tr.status !== "done") notesByTrack[tr.id] = note;
        }
      }
    }
    const next = applyPauseMetadata(this.plan, { machineId: this.machineId, handoffNotesByTrack: notesByTrack });
    this.persistPlan(next, cx);
    ho.mismatch = this.currentMismatch();
    ho.notice = `Saved paused checkpoint for ${this.machineId}.`;
    cx.notify();
  }

  runPlansGitSync(kind, cx) {
    const ho = this.handoverPanel;
    if (!ho || ho.syncing) return;
    if (this.demo) {
      ho.notice = `Demo: git ${kind} on ${ho.plansDir}.`;
      cx.notify();
      return;
    }
    ho.syncing = true;
    ho.error = "";
    ho.notice = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = kind === "pull" ? await gitSyncPull(plansDir()) : await gitSyncPush(plansDir(), this.plan?.planId || "plan");
        if (!res.ok) { ho.error = res.output || `git ${kind} failed.`; return; }
        ho.notice = `Plans folder git ${kind} succeeded.`;
        if (kind === "pull") this.refresh(cx);
      } finally {
        ho.syncing = false;
        cx.notify();
      }
    });
  }

  resumeOnThisMachine(cx) {
    const ho = this.handoverPanel;
    if (!ho || !this.plan || ho.busy) return;
    if (this.demo) {
      ho.notice = "Demo: would recreate missing Track worktrees via PowerMods Core and bind them locally.";
      cx.notify();
      return;
    }
    ho.busy = true;
    ho.error = "";
    ho.notice = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = await rehydrateTracksOnMachine({
          plan: this.plan,
          binding: this.binding,
          repoCatalog: this.repoCatalog,
          machineId: this.machineId,
        });
        ho.rehydrate = buildRehydrationPlan(this.plan, this.binding, this.repoCatalog, spaces() ?? []);
        ho.mismatch = this.currentMismatch();
        this.handoverDismissed = true;
        if (res.recreated.length) {
          ho.notice = `Recreated ${res.recreated.length} worktree(s) via PowerMods Core.`;
        } else {
          ho.notice = "No new worktrees needed.";
        }
        if (res.errors.length) {
          ho.error = res.errors.map((e) => e.error).join(" · ");
        }
        this.recomputeNeeds();
        this.publishSummary();
      } catch (e) {
        ho.error = String(e?.message ?? e);
      } finally {
        ho.busy = false;
        cx.notify();
      }
    });
  }

  // ---- Slack Setup & Actions ---------------------------------------------------------------

  openSlackSetup(cx) {
    if (this.slackSetup) { this.slackSetup = null; cx.notify(); return; }
    this.closeOtherPanels();
    this.slackSetup = {
      workspaceInput: InputState.new({ placeholder: "my-workspace", defaultValue: configuredWorkspace() || this.slackAuth?.workspace || "" }),
      tokenInput: InputState.new({ placeholder: "xoxp-… (User Token recommended)" }),
      auth: this.slackAuth,
      busy: false,
      error: "",
      notice: "",
    };
    cx.notify();
  }

  saveSlackSetup(cx) {
    const st = this.slackSetup;
    if (!st || st.busy) return;
    const ws = cleanWorkspace(st.workspaceInput.value());
    const tok = st.tokenInput.value().trim();
    if (!validWorkspace(ws)) {
      st.error = "Enter a valid workspace slug (e.g. my-team).";
      cx.notify();
      return;
    }
    if (!tok) {
      st.error = "Paste your Slack token (xoxp- or xoxb-).";
      cx.notify();
      return;
    }
    st.busy = true;
    st.error = "";
    st.notice = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const auth = await testSlackAuth(ws, tok);
        if (!auth?.ok) { st.error = auth?.error || "Slack auth.test failed."; return; }
        const storeErr = await storeSlackToken(ws, tok);
        if (storeErr) { st.error = storeErr; return; }
        setShared("sprint-pilot.slackWorkspace", ws);
        clearSlackAuthCache(ws);
        st.auth = auth;
        this.slackAuth = auth;
        st.tokenInput.set_value?.("");
        st.notice = `Connected to ${auth.team || ws} as ${auth.user || auth.userId}. Token saved to OS Credential Manager.`;
        if (!this.demo) this.refresh(cx);
      } catch (e) {
        st.error = String(e?.message ?? e);
      } finally {
        st.busy = false;
        cx.notify();
      }
    });
  }

  disconnectSlack(cx) {
    const st = this.slackSetup;
    const ws = cleanWorkspace(st?.workspaceInput?.value() || configuredWorkspace());
    if (!st || st.busy) return;
    st.busy = true;
    st.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (ws) await removeSlackToken(ws);
        clearSlackAuthCache(ws);
        setShared("sprint-pilot.slackWorkspace", "");
        this.slackAuth = null;
        this.slackItems = [];
        this.slackError = "";
        st.auth = null;
        st.notice = "Disconnected and removed token from OS Credential Manager.";
        this.combineWorkItems();
        this.recomputeNeeds();
        this.publishSummary();
      } catch (e) {
        st.error = String(e?.message ?? e);
      } finally {
        st.busy = false;
        cx.notify();
      }
    });
  }

  canInlineReply() {
    const enabled = shared("sprint-pilot.slackReplyEnabled") !== false;
    return enabled && Boolean(this.slackAuth?.capabilities?.reply);
  }

  openSlackPreview(item, cx) {
    if (!item?.slack) return;
    this.closeOtherPanels();
    const replyInput = InputState.new({ placeholder: `Reply in ${item.slack.channelName}…` });
    if (this.demo) {
      this.slackPreview = {
        item,
        loading: false,
        messages: [
          { ts: item.slack.threadTs || item.slack.ts, author: item.slack.author, isMe: false, text: item.slack.preview },
          { ts: item.slack.latestTs, author: "Alex Dev", isMe: true, text: "Checking the edge case now — will share an update shortly." },
        ].slice(0, item.slack.threadTs ? 2 : 1),
        reason: "",
        replyInput,
        confirming: false,
        confirmText: "",
        sending: false,
        error: "",
      };
      cx.notify();
      return;
    }
    this.slackPreview = {
      item,
      loading: true,
      messages: [],
      reason: "",
      replyInput,
      confirming: false,
      confirmText: "",
      sending: false,
      error: "",
    };
    cx.notify();
    const ws = configuredWorkspace() || item.slack.workspace;
    const threadTs = item.slack.threadTs || item.slack.ts;
    cx.spawn(async (cx) => {
      const res = await fetchThreadPreview(ws, item.slack.channelId, threadTs);
      if (this.slackPreview?.item?.id !== item.id) return;
      this.slackPreview.loading = false;
      this.slackPreview.messages = res.messages;
      this.slackPreview.reason = res.reason;
      cx.notify();
    });
  }

  sendConfirmedSlackReply(cx) {
    const p = this.slackPreview;
    if (!p || !p.confirming || p.sending) return;
    const text = p.confirmText.trim();
    if (!text) return;
    if (this.demo) {
      p.messages.push({ ts: String(Date.now() / 1000), author: "Alex Dev", isMe: true, text });
      p.confirming = false;
      p.confirmText = "";
      p.replyInput.set_value?.("");
      this.markSlackDone(p.item, cx);
      this.notice = `Demo: reply queued for ${p.item.slack.channelName}.`;
      cx.notify();
      return;
    }
    const ws = configuredWorkspace() || p.item.slack.workspace;
    p.sending = true;
    p.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await postSlackReply(ws, {
          channelId: p.item.slack.channelId,
          threadTs: p.item.slack.threadTs || null,
          text,
        });
        notify({ title: `Replied in ${p.item.slack.channelName}`, level: "success", timeout: 3000 });
        p.messages.push({ ts: String(Date.now() / 1000), author: this.slackAuth?.user || "you", isMe: true, text });
        p.confirming = false;
        p.confirmText = "";
        p.replyInput.set_value?.("");
        this.markSlackDone(p.item, cx);
      } catch (e) {
        p.error = String(e?.message ?? e);
      } finally {
        p.sending = false;
        cx.notify();
      }
    });
  }

  patchLocalSlack(item, patch, cx) {
    const prev = this.localState.slack[item.id] || {};
    this.localState.slack[item.id] = { ...prev, ...patch };
    Object.assign(item, patch);
    this.combineWorkItems();
    this.recomputeNeeds();
    this.publishSummary();
    this.persistLocal(cx);
    cx.notify();
  }

  snoozeSlack(item, minutes, cx) {
    const until = new Date(Date.now() + minutes * 60 * 1000).toISOString();
    this.patchLocalSlack(item, { snoozedUntil: until, handled: false }, cx);
    this.notice = `Snoozed ${item.slack?.channelName || "Slack item"} for ${minutes >= 60 ? `${minutes / 60}h` : `${minutes}m`}.`;
    if (this.slackPreview?.item?.id === item.id) this.slackPreview = null;
  }

  markSlackDone(item, cx) {
    this.patchLocalSlack(item, { handled: true, snoozedUntil: null, handledAtTs: item.slack?.latestTs || "" }, cx);
    this.notice = `Marked ${item.slack?.channelName || "Slack item"} as handled.`;
    if (this.slackPreview?.item?.id === item.id) this.slackPreview = null;
  }

  restoreItem(item, cx) {
    if (item.kind === "slack") {
      this.patchLocalSlack(item, { handled: false, snoozedUntil: null }, cx);
    } else if (item.kind === "adhoc") {
      item.handled = false;
      this.persistLocal(cx);
      this.recomputeNeeds();
      this.publishSummary();
      cx.notify();
    }
  }

  scheduleItemToWave(item, cx, waveIndex = 0) {
    if (!this.plan) {
      this.plan = buildDeterministicPlan(this.workItems, this.evidenceMap, null, {
        project: this.project?.key || "DEFAULT",
        title: "Sprint Pilot — Unified Plan",
      });
    }
    if (item.kind === "slack") {
      this.localState.slack[item.id] = { ...(this.localState.slack[item.id] || {}), scheduled: true };
      item.scheduled = true;
      this.persistLocal(cx);
    } else if (item.kind === "adhoc") {
      item.scheduled = true;
      this.persistLocal(cx);
    }
    const next = scheduleWorkItem(this.plan, item, { waveIndex, repoRemote: item.repoHint || "", mode: "work" });
    this.persistPlan(next, cx);
    this.notice = `Scheduled "${item.title.slice(0, 42)}" in Wave ${waveIndex + 1}.`;
  }

  unscheduleOrDeleteAdhoc(item, cx, deleteAll = false) {
    if (this.plan) {
      this.persistPlan(removeWorkItemFromPlan(this.plan, item.id), cx);
    }
    if (deleteAll && item.kind === "adhoc") {
      this.localState.adhoc = (this.localState.adhoc || []).filter((x) => x.id !== item.id);
      this.combineWorkItems();
      this.persistLocal(cx);
      this.recomputeNeeds();
      this.publishSummary();
      cx.notify();
    }
  }

  linkItemToJira(item, jiraKey, cx) {
    const key = jiraKey ? String(jiraKey).toUpperCase() : null;
    item.linkedJiraKey = key;
    if (item.kind === "slack") {
      this.localState.slack[item.id] = { ...(this.localState.slack[item.id] || {}), linkedJiraKey: key };
    }
    if (this.plan?.workItems?.[item.id]) {
      this.plan.workItems[item.id].linkedJiraKey = key;
      this.persistPlan(this.plan, cx);
    }
    this.persistLocal(cx);
    this.recomputeNeeds();
    this.linkPicker = null;
    this.notice = key ? `Linked to ${key}.` : "Cleared Jira link.";
    cx.notify();
  }

  // ---- Ad-hoc Creation ---------------------------------------------------------------------

  openAdhocForm(cx) {
    if (this.adhocForm) { this.adhocForm = null; cx.notify(); return; }
    this.closeOtherPanels();
    this.adhocForm = {
      titleInput: InputState.new({ placeholder: "Short task title (meeting note, follow-up, bug…)" }),
      notesInput: InputState.new({ placeholder: "Context or acceptance criteria…" }),
      priority: "medium",
      repoRemote: this.repoCatalog[0]?.repoRemote || "",
      linkedJiraKey: null,
      error: "",
    };
    cx.notify();
  }

  submitAdhocForm(scheduleNow, cx) {
    const f = this.adhocForm;
    if (!f) return;
    const title = f.titleInput.value().trim();
    if (!title) {
      f.error = "Enter a title first.";
      cx.notify();
      return;
    }
    const wi = createAdhocWorkItem({
      title,
      priority: f.priority,
      notes: f.notesInput.value().trim(),
      repoHint: f.repoRemote,
      linkedJiraKey: f.linkedJiraKey,
      scheduled: scheduleNow,
    });
    this.localState.adhoc = [...(this.localState.adhoc || []), wi];
    this.combineWorkItems();
    this.persistLocal(cx);
    this.adhocForm = null;
    if (scheduleNow) {
      this.scheduleItemToWave(wi, cx, 0);
    } else {
      this.recomputeNeeds();
      this.publishSummary();
      this.notice = `Added "${wi.title}" to the Unified Inbox.`;
      cx.notify();
    }
  }

  cycleTrackRepo(track, cx) {
    const remotes = [...this.repoCatalog.map((r) => r.repoRemote).filter(Boolean), "unassigned"];
    if (!remotes.length) return;
    const idx = remotes.indexOf(track.repoRemote);
    const nextRepo = remotes[(idx + 1) % remotes.length];
    this.persistPlan(setTrackRepo(this.plan, track.id, nextRepo), cx);
  }

  // ---- Jira Moves & Launches ---------------------------------------------------------------

  executeJiraTransition({ site, key, workItemId, tr }, cx) {
    if (!tr) return;
    this.trPicker = null;
    this.busyKey = workItemId;
    this.error = "";
    this.trError = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        let fields = [];
        if (tr.screen) {
          fields = await transitionFields(site, key, tr.id).catch(() => []);
        }
        if (fields.length) {
          const picked = new Map(fields.map((f) => [f.id, f.kind === "choice" ? new Set() : InputState.new({ placeholder: f.name })]));
          this.trForm = { site, key, workItemId, tr, fields, picked };
          return;
        }
        await moveIssue(site, key, tr.id);
        notify({ title: `${key} → ${tr.to}`, level: "success", timeout: 3000 });
        this.notice = `Moved ${key} → ${tr.to}`;
        this.loading = false;
        this.refresh(cx);
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.busyKey = null;
        cx.notify();
      }
    });
  }

  moveJira(workItem, drift, cx) {
    if (this.demo) {
      workItem.status = drift.suggestedStatus;
      workItem.statusCategory = drift.targetCategory || "indeterminate";
      this.recomputeNeeds();
      this.notice = `Demo: moved ${workItem.jira.key} → ${drift.suggestedStatus}`;
      cx.notify();
      return;
    }
    if (this.busyKey || !workItem?.jira?.site || !workItem?.jira?.key) return;
    this.busyKey = workItem.id;
    this.error = "";
    this.trError = "";
    this.trPicker = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let matched = null;
      try {
        const list = await fetchTransitions(workItem.jira.site, workItem.jira.key);
        const tr = matchTransition(list, drift);
        if (!tr) {
          if (list.length) {
            this.trPicker = {
              site: workItem.jira.site,
              key: workItem.jira.key,
              workItemId: workItem.id,
              currentStatus: workItem.status,
              suggested: drift.suggestedStatus,
              transitions: list,
            };
          } else {
            this.error = `No available Jira transitions for ${workItem.jira.key} from "${workItem.status}".`;
          }
          return;
        }
        matched = tr;
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.busyKey = null;
        cx.notify();
      }
      if (matched) {
        this.executeJiraTransition({ site: workItem.jira.site, key: workItem.jira.key, workItemId: workItem.id, tr: matched }, cx);
      }
    });
  }

  submitTransitionForm(cx) {
    const f = this.trForm;
    if (!f || this.busyKey) return;
    const values = {};
    for (const x of f.fields) {
      if (x.kind === "other") {
        this.trError = `${x.name} cannot be filled here — complete this transition in Jira.`;
        cx.notify();
        return;
      }
      const raw = f.picked.get(x.id);
      const val = x.kind === "choice" ? raw : raw.value().trim();
      if (x.kind === "choice" ? val.size === 0 : val === "") {
        this.trError = `${x.name} is required.`;
        cx.notify();
        return;
      }
      if (x.kind === "number" && !Number.isFinite(Number(val))) {
        this.trError = `${x.name} must be a number.`;
        cx.notify();
        return;
      }
      values[x.id] = fieldValue(x, val);
    }
    this.busyKey = f.workItemId;
    this.trError = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await moveIssue(f.site, f.key, f.tr.id, values);
        notify({ title: `${f.key} → ${f.tr.to}`, level: "success", timeout: 3000 });
        this.trForm = null;
        this.loading = false;
        this.refresh(cx);
      } catch (e) {
        this.trError = String(e?.message ?? e);
      } finally {
        this.busyKey = null;
        cx.notify();
      }
    });
  }

  startStep(track, step, cx) {
    const wi = this.plan?.workItems?.[step.workItemId];
    if (!wi) return;
    if (this.demo) {
      this.notice = `Demo: would launch ${wi.jira?.key ?? wi.title.slice(0, 24)} in ${shortRepo(track.repoRemote)} (${track.branch})`;
      cx.notify();
      return;
    }
    if (this.busyKey) return;
    this.busyKey = step.id;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = await launchStep({
          plan: this.plan,
          binding: this.binding,
          track,
          step,
          workItem: wi,
          repoCatalog: this.repoCatalog,
          select: true,
        });
        notify({ title: `Started ${wi.jira?.key ?? wi.title.slice(0, 24)}`, body: res.mode === "tab" ? "Opened tab in track space." : "Created worktree via PowerMods Core.", level: "success", timeout: 4000 });
        this.recomputeNeeds();
        this.publishSummary();
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.busyKey = null;
        cx.notify();
      }
    });
  }

  startWave(wave, cx) {
    if (this.demo) {
      this.notice = `Demo: would launch ${wave.tracks.length} parallel track(s) in ${wave.name}`;
      cx.notify();
      return;
    }
    if (this.busyKey) return;
    this.busyKey = wave.id;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const { started, errors } = await launchWave({
          plan: this.plan,
          binding: this.binding,
          wave,
          repoCatalog: this.repoCatalog,
        });
        if (started.length) notify({ title: `${wave.name} started`, body: `${started.length} track(s) launched.`, level: "success", timeout: 4000 });
        if (errors.length) this.error = errors.map((e) => e.error).join(" · ");
        this.recomputeNeeds();
        this.publishSummary();
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.busyKey = null;
        cx.notify();
      }
    });
  }

  // ---- Dialog Renderers --------------------------------------------------------------------

  renderHeader(t) {
    const scopeBtn = (id, label, tip) => {
      const active = this.scope === id && !this.demo;
      return h_flex().id(`scope-${id}`).h(23).px(8).items_center().rounded(5).cursor_pointer()
        .text_size(11).font_medium()
        .when(active, (e) => e.bg(t.accent).text_color(t.background || "#111111"))
        .when(!active, (e) => e.text_color(t.muted))
        .tooltip(tip)
        .hover((s) => s.opacity(0.9))
        .on_click((_e, cx) => this.setScope(id, cx))
        .child(label);
    };
    const vSep = () => div().w(1).h(18).flex_none().bg(t.border);

    const slackOk = Boolean(this.slackAuth?.ok);
    const orch = orchestratorStatus(this.binding);
    const mismatch = this.currentMismatch();
    const stratRun = this.activeStrategyRun();
    const stratRunning = stratRun?.status === "running";
    const stratReady = stratRun?.status === "ready";
    const stratBtnLabel = stratRunning
      ? `AI Strategy · ${formatElapsed(Date.now() - (Number(stratRun.startedAt) || Date.now()))}`
      : stratReady
        ? "AI Ready ●"
        : "AI Strategy";
    const stratBtnKind = stratRunning ? "accent" : stratReady ? "success" : (this.strategyPanel ? "accent" : "plain");
    return h_flex().flex_none().px(14).py(10).gap(7).items_center().border_b_1().border_color(t.border).bg(t.surface)
      .child(iconTile(t, "layers", t.accent, 30, { rawPath: ICON }))
      .child(v_flex().flex_none().gap(1)
        .child(h_flex().gap(6).items_center()
          .child(div().text_size(14).font_medium().text_color(t.foreground).child("Sprint Pilot"))
          .when(this.demo, (e) => e.child(pill(t, "DEMO", t.ansi3, { bgAlpha: "28", id: "sp-demo-pill", tip: "Showing sample demo data. Click Refresh to return to live data." }))))
        .child(div().text_size(10.5).text_color(t.dim)
          .child(this.project
            ? `${this.project.key} · ${this.sprintLabel || "Active Sprint"} · ${this.jiraItems.length} Jira · ${this.slackItems.filter((w) => !w.handled).length} Slack`
            : `${this.slackItems.filter((w) => !w.handled).length} Slack · ${this.adhocItems.filter((w) => !w.handled).length} ad-hoc`)))
      .child(div().flex_1())
      .child(h_flex().gap(2).p(2).rounded(6).border_1().border_color(t.border).bg(t.background)
        .child(scopeBtn("mine", "Mine", "Show your open issues in the active sprint, plus reopened issues assigned to you."))
        .child(scopeBtn("all", "All", "Show all open issues in the active sprint across the team."))
        .child(scopeBtn("unassigned", "Unassigned", "Show open issues in the active sprint with no assignee.")))
      .child(vSep())
      .child(btn(t, "sp-strategy-btn", stratBtnLabel, (_e, cx) => this.openStrategyPanel(cx), { kind: stratBtnKind, small: true, icon: stratReady ? "check" : "sparkles", spin: stratRunning, disabled: !this.plan && !stratRun, tip: "Refine Waves/Tracks/Steps with AI in Fast (Metadata) or Deep (Code) mode while preserving Manual Pins. Runs in background even if you close the dialog." }))
      .child(btn(t, "sp-orch-btn", this.orchBusy ? "Launching…" : (orch.running ? "Orchestrator ●" : "Orchestrator"), (_e, cx) => this.triggerOrchestrator(cx), { kind: orch.running ? "success" : "plain", small: true, icon: "bot", spin: this.orchBusy, disabled: !this.plan || this.orchBusy, tip: orch.running ? `Focus the running Orchestrator Agent (${orch.status}).` : "Launch an Orchestrator Agent in a dedicated space using the PowerMods Core Worktree Bridge." }))
      .child(btn(t, "sp-handover-btn", mismatch.isHandover ? "Handover !" : "Handover", (_e, cx) => this.openHandoverPanel(cx), { kind: mismatch.isHandover ? "warn" : (this.handoverPanel ? "accent" : "plain"), small: true, icon: "handoff", disabled: !this.plan, tip: "Pause for another machine (WIP commit + push) or resume a checkpoint from another computer." }))
      .child(vSep())
      .child(btn(t, "sp-adhoc-btn", "Ad-hoc", (_e, cx) => this.openAdhocForm(cx), { small: true, icon: "plus", tip: "Add an ad-hoc task (meeting note, follow-up, or request) to the Unified Inbox or Wave 1." }))
      .child(btn(t, "sp-slack-btn", slackOk ? "Slack ●" : "Slack", (_e, cx) => this.openSlackSetup(cx), { kind: slackOk ? "accent" : "plain", small: true, icon: "message", tip: slackOk ? `Slack connected (${this.slackAuth.team || this.slackAuth.workspace}). Click to view granted scopes or disconnect.` : "Connect Slack Web API using a token stored in your OS Credential Manager." }))
      .child(iconBtn(t, "sp-replan", "zap", (_e, cx) => this.replanUnpinned(cx), { disabled: !this.plan || this.loading, tip: "Reset unpinned items deterministically around your Manual Pins." }))
      .child(iconBtn(t, "sp-settings", "sliders", () => this.openSettings(), { tip: "Open Sprint Pilot settings in PowerMods (providers, models, excluded machines, OS rules)." }))
      .child(iconBtn(t, "sp-refresh", "refresh", (_e, cx) => this.refresh(cx), { spin: this.loading, disabled: this.loading, tip: "Re-scan local repositories, branches, live agents, PRs, Jira issues, and Slack." }))
      .child(iconBtn(t, "sp-close", "close", () => closeDialog(), { tip: "Close Sprint Pilot (Esc)." }));
  }

  renderLinkPicker(t) {
    const target = this.linkPicker?.item;
    if (!target) return div();
    const jiraOpts = this.jiraItems.slice(0, 14);
    return v_flex().w_full().p(10).gap(7).rounded(8).border_1().border_color(t.accent).bg(t.surface)
      .child(h_flex().gap(8).items_center()
        .child(div().text_size(11.5).font_medium().text_color(t.foreground).child(`Link "${target.title.slice(0, 48)}" to Jira issue:`))
        .child(div().flex_1())
        .when(Boolean(target.linkedJiraKey), (e) => e.child(
          btn(t, "lnk-clear", "Unlink", (_e, cx) => this.linkItemToJira(target, null, cx), { small: true, tip: "Remove the current Jira link." }),
        ))
        .child(btn(t, "lnk-cancel", "Cancel", (_e, cx) => { this.linkPicker = null; cx.notify(); }, { small: true, tip: "Close link picker." })))
      .child(h_flex().flex_wrap().gap(5).children(
        jiraOpts.length
          ? jiraOpts.map((j) => btn(t, `lnk-${j.jira.key}`, j.jira.key, (_e, cx) => this.linkItemToJira(target, j.jira.key, cx), {
            kind: target.linkedJiraKey === j.jira.key ? "primary" : "plain",
            small: true,
            tip: j.title,
          }))
          : [div().text_size(11).text_color(t.dim).child("No open Jira issues loaded to link.")],
      ));
  }

  renderNeedsYou(t) {
    const list = this.needsYou;
    const hasBlocked = list.some((ny) => ny.kind === "agent_blocked" || ny.kind === "pr_feedback");
    const hdrColor = hasBlocked ? t.ansi1 : list.length ? t.ansi3 : t.ansi2;
    return v_flex().w_full().rounded(8).border_1().border_color(list.length ? tint(hdrColor, "55") : t.border).border_l(3).bg(t.surface).overflow_hidden()
      .child(h_flex().id("ny-toggle").px(12).py(8).gap(8).items_center().cursor_pointer()
        .when(list.length > 0, (e) => e.bg(tint(hdrColor, "10")))
        .tooltip("Expand or collapse items needing your attention.")
        .hover((s) => s.bg(tint(hdrColor, "1a")))
        .on_click((_e, cx) => { this.needsExpanded = !this.needsExpanded; cx.notify(); })
        .child(svg(iconPath(this.needsExpanded ? "chevron-down" : "chevron-right")).size(13).flex_none().text_color(t.muted))
        .child(iconTile(t, list.length ? "alert" : "check", hdrColor, 22))
        .child(div().text_size(12).font_medium().text_color(t.foreground).child("Needs You & Status Drift"))
        .child(pill(t, String(list.length), hdrColor, { bgAlpha: "28" }))
        .child(div().flex_1())
        .when(Boolean(this.slackError), (e) => e.child(pill(t, "Slack warn", t.ansi3, { id: "ny-slk-err", icon: "alert", tip: this.slackError })))
        .when(!list.length, (e) => e.child(div().text_size(11).text_color(t.dim).child("All clear — no drift, blockers, or pending Slack items"))))
      .when(this.needsExpanded && list.length > 0, (e) => e.child(
        v_flex().border_t_1().border_color(t.border).children(list.map((ny, idx) => {
          const meta = needsKindMeta(t, ny.kind);
          const wi = this.workItems.find((w) => w.id === ny.workItemId);
          const isSlack = ny.kind === "slack_pending";
          return h_flex().id(`ny-row-${idx}`).px(12).py(7).gap(8).items_center()
            .border_l(2).border_color(tint(meta.color, "aa"))
            .hover((s) => s.bg(tint(t.hover, "88")))
            .when(idx > 0, (r) => r.border_t_1().border_color(tint(t.border, "55")))
            .child(h_flex().w(84).flex_none().justify_start().child(pill(t, meta.label, meta.color, { bgAlpha: "24", icon: meta.icon, id: `ny-kind-${idx}`, tip: meta.tip })))
            .child(div().flex_none().w(96).text_size(11).font_family("JetBrains Mono").font_medium().text_color(t.foreground).truncate().child(ny.key))
            .child(v_flex().flex_1().min_w(0).gap(1)
              .child(div().text_size(11.5).font_medium().text_color(t.foreground).truncate().child(ny.title))
              .child(div().text_size(10.5).text_color(t.muted).truncate().child(ny.detail)))
            .when(ny.kind === "status_drift" && Boolean(ny.drift && wi), (r) => r.child(
              btn(t, `ny-move-${idx}`, this.busyKey === wi.id ? "Moving…" : `Move → ${ny.drift.suggestedStatus}`, (_e, cx) => this.moveJira(wi, ny.drift, cx), { kind: "accent", small: true, icon: "zap", spin: this.busyKey === wi.id, disabled: Boolean(this.busyKey), tip: `Move ${wi.jira.key} to ${ny.drift.suggestedStatus} in Jira (prompts for required fields if needed).` }),
            ))
            .when(isSlack && Boolean(wi), (r) => r.child(
              h_flex().gap(4).flex_none()
                .child(btn(t, `ny-prev-${idx}`, "Preview", (_e, cx) => this.openSlackPreview(wi, cx), { kind: "accent", small: true, icon: "eye", tip: "Preview thread replies and optionally send a confirmed reply." }))
                .when(Boolean(ny.url), (u) => u.child(btn(t, `ny-sopen-${idx}`, "Slack", () => openUrl(ny.url), { small: true, icon: "external", tip: "Open this message directly in the Slack app." })))
                .child(btn(t, `ny-plan-${idx}`, wi.scheduled ? "Planned" : "Plan", (_e, cx) => this.scheduleItemToWave(wi, cx, 0), { small: true, icon: wi.scheduled ? "check" : "plus", disabled: Boolean(wi.scheduled), tip: "Add this Slack item to Wave 1 of your execution plan." }))
                .child(btn(t, `ny-link-${idx}`, "Link", (_e, cx) => { this.linkPicker = { item: wi }; cx.notify(); }, { small: true, icon: "link", tip: "Link this Slack message to an open Jira issue." }))
                .child(btn(t, `ny-snz-${idx}`, "1h", (_e, cx) => this.snoozeSlack(wi, 60, cx), { small: true, icon: "clock", tip: "Snooze this Slack item for 1 hour." }))
                .child(btn(t, `ny-done-${idx}`, "Done", (_e, cx) => this.markSlackDone(wi, cx), { kind: "success", small: true, icon: "check", tip: "Mark as handled (reopens if a newer reply arrives)." })),
            ))
            .when(!isSlack && Boolean(ny.agent?.address), (r) => r.child(
              btn(t, `ny-focus-${idx}`, "Focus", () => {
                if (!focusTarget({ address: ny.agent.address, paneId: ny.agent.pane, spaceId: ny.agent.space })) {
                  notify({ title: "Agent not open", body: `${ny.agent.address} is no longer active.`, level: "info", timeout: 2500 });
                }
              }, { small: true, icon: "terminal", tip: `Focus the live agent terminal (${ny.agent.address}) working on ${ny.key}.` }),
            ))
            .when(!isSlack && Boolean(ny.url), (r) => r.child(
              btn(t, `ny-open-${idx}`, "Open", () => openUrl(ny.url), { small: true, icon: "external", tip: `Open ${ny.key} in your browser.` }),
            ));
        })),
      ));
  }

  renderInbox(t) {
    const now = Date.now();
    const unscheduled = [...this.slackItems, ...this.adhocItems].filter((w) => {
      if (w.scheduled) return false;
      if (!this.showSnoozed && (w.handled || isSnoozed(w, now))) return false;
      return true;
    });
    const hiddenCount = [...this.slackItems, ...this.adhocItems].filter((w) => !w.scheduled && (w.handled || isSnoozed(w, now))).length;
    if (!unscheduled.length && !hiddenCount) return div();

    return v_flex().w_full().rounded(8).border_1().border_color(t.border).bg(t.surface).overflow_hidden()
      .child(h_flex().id("inb-toggle").px(12).py(8).gap(8).items_center().cursor_pointer()
        .tooltip("Expand or collapse unscheduled Slack and ad-hoc Work Items.")
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.inboxExpanded = !this.inboxExpanded; cx.notify(); })
        .child(svg(iconPath(this.inboxExpanded ? "chevron-down" : "chevron-right")).size(13).flex_none().text_color(t.muted))
        .child(iconTile(t, "inbox", t.ansi6 || t.accent, 22))
        .child(div().text_size(12).font_medium().text_color(t.foreground).child("Unified Inbox (Unplanned)"))
        .child(pill(t, String(unscheduled.length), t.ansi6 || t.muted, { bgAlpha: "22" }))
        .child(div().flex_1())
        .when(hiddenCount > 0, (e) => e.child(
          btn(t, "inb-snoozed", this.showSnoozed ? "Hide done/snoozed" : `Show ${hiddenCount} done/snoozed`, (_e, cx) => {
            cx.stop_propagation();
            this.showSnoozed = !this.showSnoozed;
            cx.notify();
          }, { small: true, icon: "eye", tip: "Toggle visibility of handled or snoozed items." }),
        )))
      .when(this.inboxExpanded && unscheduled.length > 0, (e) => e.child(
        v_flex().border_t_1().border_color(t.border).children(unscheduled.map((wi, idx) => {
          const orig = originMeta(t, wi.kind);
          const muted = wi.handled || isSnoozed(wi, now);
          return h_flex().id(`inb-row-${idx}`).px(12).py(7).gap(8).items_center()
            .hover((s) => s.bg(tint(t.hover, "88")))
            .when(idx > 0, (r) => r.border_t_1().border_color(tint(t.border, "55")))
            .when(muted, (r) => r.opacity(0.6))
            .child(pill(t, orig.label, orig.color, { bgAlpha: "24", icon: orig.icon, id: `inb-orig-${idx}`, tip: orig.tip }))
            .child(v_flex().flex_1().min_w(0).gap(1)
              .child(h_flex().gap(6).items_center()
                .child(div().text_size(11.5).font_medium().text_color(t.foreground).truncate().child(wi.title))
                .when(Boolean(wi.linkedJiraKey), (x) => x.child(pill(t, `→ ${wi.linkedJiraKey}`, t.accent, { icon: "link" })))
                .when(wi.handled, (x) => x.child(pill(t, "done", t.ansi2, { icon: "check" })))
                .when(isSnoozed(wi, now), (x) => x.child(pill(t, "snoozed", t.dim, { icon: "clock" }))))
              .child(div().text_size(10.5).text_color(t.muted).truncate()
                .child(wi.kind === "slack" ? `${wi.slack.channelName} · ${wi.slack.author}` : (wi.notes || wi.repoHint || "Ad-hoc task"))))
            .when(wi.kind === "slack", (r) => r.child(
              btn(t, `inb-prev-${idx}`, "Preview", (_e, cx) => this.openSlackPreview(wi, cx), { small: true, icon: "eye", tip: "Preview thread and reply options." }),
            ))
            .child(btn(t, `inb-link-${idx}`, "Link", (_e, cx) => { this.linkPicker = { item: wi }; cx.notify(); }, { small: true, icon: "link", tip: "Link this item to an open Jira issue." }))
            .when(!muted, (r) => r.child(
              btn(t, `inb-plan-${idx}`, "Wave 1", (_e, cx) => this.scheduleItemToWave(wi, cx, 0), { kind: "primary", small: true, icon: "plus", tip: "Schedule this item into Wave 1." }),
            ))
            .when(muted, (r) => r.child(
              btn(t, `inb-rest-${idx}`, "Restore", (_e, cx) => this.restoreItem(wi, cx), { small: true, icon: "refresh", tip: "Restore this item back to active." }),
            ))
            .when(wi.kind === "adhoc", (r) => r.child(
              iconBtn(t, `inb-del-${idx}`, "trash", (_e, cx) => this.unscheduleOrDeleteAdhoc(wi, cx, true), { color: t.ansi1, tip: "Delete this ad-hoc item.", size: 23, iconSize: 12.5 }),
            ));
        })),
      ));
  }

  renderStep(t, waveIdx, waveCount, track, step, stepIdx, stepCount) {
    const wi = this.plan?.workItems?.[step.workItemId];
    if (!wi) return div();
    const drift = wi.kind === "jira" ? this.driftMap.get(wi.id) : null;
    const ev = this.evidenceMap.get(wi.id);
    const key = wi.jira?.key || (wi.kind === "slack" ? (wi.slack?.channelName || "Slack") : "AD-HOC");
    const isBusy = this.busyKey === step.id;
    const modeLabel = STEP_MODE_LABEL[step.mode] || step.mode;
    const pCol = priorityColor(t, wi.priority);
    const sCol = stepStatusColor(t, step.status);
    const orig = originMeta(t, wi.kind);
    const linkedSlackCount = wi.kind === "jira"
      ? this.slackItems.filter((sl) => !sl.handled && sl.linkedJiraKey === wi.jira?.key).length
      : 0;

    return h_flex().id(`sp-step-${step.id}`).px(10).py(7).gap(7).items_center().rounded(6)
      .border_1().border_color(step.pinned ? tint(t.accent, "66") : t.border)
      .border_l(step.pinned ? 3 : 2)
      .bg(t.background)
      .hover((s) => s.bg(tint(t.hover, "66")))
      .child(div().id(`prio-${step.id}`).size(7).flex_none().rounded_full().bg(pCol).tooltip(`Priority: ${wi.priorityName || wi.priority}`))
      .child(pill(t, orig.label, orig.color, { bgAlpha: "22", icon: orig.icon, id: `orig-${step.id}`, tip: orig.tip }))
      .child(div().flex_none().w(74).text_size(11).font_family("JetBrains Mono").font_medium().text_color(t.foreground).truncate().child(key))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(6).items_center()
          .child(div().text_size(11.5).font_medium().text_color(t.foreground).truncate().child(wi.title))
          .when(Boolean(wi.jira?.reopened), (e) => e.child(pill(t, "reopened", t.ansi3, { icon: "refresh", id: `reop-${step.id}`, tip: "This issue was reopened or returned from a completed status." })))
          .when(linkedSlackCount > 0, (e) => e.child(pill(t, `${linkedSlackCount} Slack`, t.ansi5 || t.accent, { icon: "message", id: `lslk-${step.id}`, tip: `${linkedSlackCount} pending Slack item(s) linked to ${key}.` })))
          .when(Boolean(wi.linkedJiraKey), (e) => e.child(pill(t, `→ ${wi.linkedJiraKey}`, t.accent, { icon: "link", id: `ljir-${step.id}`, tip: `Linked to Jira issue ${wi.linkedJiraKey}.` })))
          .when(Boolean(drift), (e) => e.child(pill(t, `→ ${drift.suggestedStatus}`, t.accent, { icon: "zap", id: `drift-${step.id}`, tip: `Status drift: ${drift.reason}` }))))
        .child(h_flex().gap(6).items_center().text_size(10).text_color(t.dim)
          .child(div().child(wi.status || "Open"))
          .child(div().child("·"))
          .child(div().child(wi.priorityName || wi.priority))
          .when(wi.jira?.points != null, (e) => e.child(div().child(`· ${wi.jira.points} pts`)))
          .when(Boolean(ev?.prs?.length), (e) => e.child(div().text_color(t.accent).child(`· PR #${ev.prs[0].number}`))))
        .when(Boolean(step.needsDecision), (dEl) => dEl.child(
          h_flex().mt(2).px(7).py(4).gap(6).items_center().rounded(5).bg(tint(t.ansi3, "18")).border_1().border_color(tint(t.ansi3, "55"))
            .child(svg(iconPath("alert")).size(11.5).flex_none().text_color(t.ansi3))
            .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.ansi3).truncate().child(`Decision needed: ${step.needsDecision}`))
            .child(btn(t, `clr-dec-${step.id}`, "Clear", (_e, cx) => this.persistPlan(clearStepDecision(this.plan, step.id), cx), { small: true, icon: "check", tip: "Clear this escalated decision note and return the step to pending." })),
        )))
      .child(div().id(`mode-${step.id}`).px(7).py(3).flex_none().rounded(5).border_1().border_color(t.border).bg(t.surface)
        .text_size(10).font_medium().text_color(t.muted).cursor_pointer()
        .tooltip(`Step execution mode: ${modeLabel}. Click to cycle modes.`)
        .hover((s) => s.text_color(t.foreground).border_color(t.accent))
        .on_click((_e, cx) => this.persistPlan(setStepMode(this.plan, step.id, nextMode(step.mode, wi.kind)), cx))
        .child(modeLabel))
      .child(pill(t, step.status, sCol, { id: `st-${step.id}`, tip: `Step execution status: ${step.status}.` }))
      .child(h_flex().id(`pin-${step.id}`).h(23).px(6).gap(4).flex_none().items_center().justify_center().rounded(5).cursor_pointer()
        .text_size(10).font_medium().text_color(step.pinned ? t.accent : t.dim)
        .border_1().border_color(step.pinned ? tint(t.accent, "66") : t.border)
        .bg(step.pinned ? tint(t.accent, "22") : t.surface)
        .tooltip(step.pinned ? "Pinned: kept in place when Reset unpinned runs. Click to unpin." : "Pin this step so Reset unpinned and refreshes keep its wave, track, and order.")
        .hover((s) => s.text_color(t.accent).border_color(tint(t.accent, "55")))
        .on_click((_e, cx) => this.persistPlan(togglePin(this.plan, "step", step.id), cx))
        .child(svg(iconPath("pin")).size(11).flex_none().text_color(step.pinned ? t.accent : t.dim))
        .when(step.pinned, (x) => x.child("Pinned")))
      .when(track.steps.length > 1, (e) => e.child(
        h_flex().gap(2).flex_none()
          .child(btn(t, `ord-up-${step.id}`, "↑", (_e, cx) => this.persistPlan(moveStepOrder(this.plan, track.id, step.id, -1), cx), { small: true, disabled: stepIdx === 0, tip: "Run this step earlier inside this worktree/track (pins order)." }))
          .child(btn(t, `ord-dn-${step.id}`, "↓", (_e, cx) => this.persistPlan(moveStepOrder(this.plan, track.id, step.id, 1), cx), { small: true, disabled: stepIdx === stepCount - 1, tip: "Run this step later inside this worktree/track (pins order)." }))
          .child(btn(t, `split-${step.id}`, "Split", (_e, cx) => this.persistPlan(splitStepToNewTrack(this.plan, step.id), cx), { small: true, tip: "Extract this step into its own parallel worktree/track in the same wave." })),
      ))
      .child(h_flex().gap(2).flex_none()
        .child(btn(t, `wup-${step.id}`, "W−", (_e, cx) => this.persistPlan(moveStepWave(this.plan, step.id, -1), cx), { small: true, disabled: waveIdx === 0, tip: "Move this step to an earlier wave (pins placement)." }))
        .child(btn(t, `wdn-${step.id}`, "W+", (_e, cx) => this.persistPlan(moveStepWave(this.plan, step.id, 1), cx), { small: true, disabled: waveIdx > waveCount, tip: "Move this step to a later wave (creates a new wave if needed and pins placement)." })))
      .when(wi.kind !== "jira", (e) => e.child(
        iconBtn(t, `unpln-${step.id}`, "close", (_e, cx) => this.unscheduleOrDeleteAdhoc(wi, cx, false), { tip: "Remove from plan and return to Unified Inbox.", size: 22, iconSize: 12 }),
      ))
      .when(Boolean(drift), (e) => e.child(
        btn(t, `smove-${step.id}`, "Move", (_e, cx) => this.moveJira(wi, drift, cx), { kind: "accent", small: true, icon: "zap", disabled: Boolean(this.busyKey), tip: `Move ${key} → ${drift.suggestedStatus} in Jira (${drift.reason}).` }),
      ))
      .child(btn(t, `start-${step.id}`, isBusy ? "…" : (step.status === "running" ? "Tab" : "Start"), (_e, cx) => this.startStep(track, step, cx), { kind: step.status === "running" ? "plain" : "primary", small: true, icon: step.status === "running" ? "terminal" : "play", spin: isBusy, disabled: Boolean(this.busyKey), tip: step.status === "running" ? `Open a new agent tab for ${key} in this track's space.` : `Create a worktree via PowerMods Core and start the configured agent for ${key} (${modeLabel}).` }));
  }

  renderTrack(t, wave, waveIdx, waveCount, track) {
    const spaceId = trackSpaceId(track, this.binding);
    const mergeTarget = (wave.tracks ?? []).find((other) => other.id !== track.id && (other.repoRemote === track.repoRemote || other.repoRemote === "unassigned" || track.repoRemote === "unassigned"));
    const isUnassigned = !track.repoRemote || track.repoRemote === "unassigned";
    const accentCol = track.pinned ? t.accent : (isUnassigned ? t.ansi3 : t.border);
    const machId = track.machine || "local";
    const machObj = (this.machineList ?? []).find((m) => m.id === machId);
    const machOs = machObj?.os ? ` · ${osBadgeLabel(machObj.os)}` : "";
    const machLabel = `${machId}${machOs}`;
    const machTip = [
      track.machineReason || `Target machine: ${machId}`,
      track.osRequirement && track.osRequirement !== "any" ? `Repo requires ${track.osRequirement}` : "",
      track.stack ? `Stack: ${track.stack}` : "",
      "Click to choose or pin a machine.",
    ].filter(Boolean).join(" · ");
    const machColor = track.machinePinned ? t.accent : (machId !== "local" ? t.ansi2 : t.muted);
    return v_flex().w_full().p(10).gap(7).rounded(7).border_1().border_color(track.pinned ? tint(t.accent, "66") : t.border)
      .border_l(3).bg(t.surface)
      .child(h_flex().gap(7).items_center()
        .child(
          div().id(`trk-repo-btn-${track.id}`).cursor_pointer()
            .tooltip(isUnassigned ? "No repository assigned — click to cycle local repositories." : `Target repository: ${track.repoRemote} (click to switch)`)
            .on_click((_e, cx) => this.cycleTrackRepo(track, cx))
            .child(pill(t, shortRepo(track.repoRemote), isUnassigned ? t.ansi3 : t.accent, { mono: true, icon: "repo" })),
        )
        .child(
          div().id(`trk-mach-btn-${track.id}`).cursor_pointer()
            .tooltip(machTip)
            .on_click((_e, cx) => this.openMachinePicker(track, cx))
            .child(pill(t, machLabel, machColor, { mono: true, icon: track.machinePinned ? "pin" : "monitor" })),
        )
        .when(Boolean(track.osRequirement && track.osRequirement !== "any"), (oEl) => oEl.child(
          pill(t, `${osBadgeLabel(track.osRequirement)}${track.stack ? ` ${track.stack}` : ""}`, t.ansi3, { bgAlpha: "1e", icon: "shield", tip: `Repository requires ${track.osRequirement}${track.stack ? ` (${track.stack})` : ""}.` }),
        ))
        .child(
          h_flex().id(`trk-br-${track.id}`).gap(4).items_center().px(6).py(2).rounded(5).bg(t.background).border_1().border_color(tint(accentCol, "44"))
            .text_size(10.5).font_family("JetBrains Mono").text_color(t.muted).min_w(0)
            .tooltip(`Git branch for this track's worktree: ${track.branch}`)
            .child(svg(iconPath("branch")).size(10.5).flex_none().text_color(t.dim))
            .child(div().truncate().child(track.branch)),
        )
        .child(div().flex_1())
        .when(Boolean(spaceId), (e) => e.child(
          btn(t, `trk-space-${track.id}`, "Focus space", () => focusTarget({ spaceId }), { small: true, icon: "terminal", tip: "Switch to the existing Herdr space bound to this track's worktree." }),
        ))
        .when(Boolean(mergeTarget), (e) => e.child(
          btn(t, `trk-merge-${track.id}`, "Merge", (_e, cx) => this.persistPlan(mergeTrackInto(this.plan, track.id, mergeTarget.id), cx), { small: true, icon: "layers", tip: "Merge this track's steps sequentially into another track on the same repository in this wave (pins both)." }),
        ))
        .child(pill(t, `${track.steps.length} step${track.steps.length === 1 ? "" : "s"}`, t.muted)))
      .when(Boolean(track.rationale), (rEl) => rEl.child(
        h_flex().px(8).py(5).gap(6).items_center().rounded(5).bg(tint(t.accent, "12")).border_1().border_color(tint(t.accent, "33"))
          .tooltip(track.rationale)
          .child(svg(iconPath("sparkles")).size(11.5).flex_none().text_color(t.accent))
          .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.foreground).truncate().child(track.rationale)),
      ))
      .when(Boolean(track.handoffNotes), (hEl) => hEl.child(
        h_flex().px(8).py(5).gap(6).items_center().rounded(5).bg(tint(t.ansi3, "14")).border_1().border_color(tint(t.ansi3, "44"))
          .tooltip(track.handoffNotes)
          .child(svg(iconPath("handoff")).size(11.5).flex_none().text_color(t.ansi3))
          .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.ansi3).truncate().child(`Handoff: ${track.handoffNotes}`)),
      ))
      .children((track.steps ?? []).map((s, si) => this.renderStep(t, waveIdx, waveCount, track, s, si, track.steps.length)));
  }

  renderWave(t, wave, waveIdx, waveCount) {
    const gateOn = Boolean(wave.gate?.pauseAfter);
    const gateApproved = Boolean(wave.gate?.approved);
    const isBusy = this.busyKey === wave.id;
    return v_flex().w_full().rounded(9).border_1().border_color(t.border).bg(tint(t.raised, "44")).overflow_hidden()
      .child(h_flex().px(12).py(9).gap(8).items_center().border_b_1().border_color(tint(t.border, "aa")).bg(tint(t.accent, "10"))
        .child(pill(t, `W${waveIdx + 1}`, t.accent, { bgAlpha: "28", mono: true }))
        .child(div().text_size(12.5).font_medium().text_color(t.foreground).child(wave.name || `Wave ${waveIdx + 1}`))
        .child(pill(t, `${wave.tracks.length} parallel`, t.muted, { icon: "branch" }))
        .when(gateOn, (e) => e.child(pill(
          t,
          gateApproved ? "Gate Approved" : "Wave Gate",
          gateApproved ? t.ansi2 : t.ansi3,
          { bgAlpha: "28", icon: "shield", id: `wg-badge-${wave.id}`, tip: gateApproved ? "Wave Gate approved — Orchestrator may advance to the next wave." : "Pause gate enabled: review results after this wave before starting the next wave." },
        )))
        .child(div().flex_1())
        .when(gateOn && !gateApproved, (e) => e.child(
          btn(t, `gate-approve-${wave.id}`, "Approve Gate", (_e, cx) => {
            this.persistPlan(approveWaveGate(this.plan, wave.id), cx);
            this.notice = `Approved Wave Gate for ${wave.name || `Wave ${waveIdx + 1}`}.`;
          }, { kind: "warn", small: true, icon: "shield", tip: "Approve this Wave Gate so the Orchestrator Agent can proceed to the next wave." }),
        ))
        .child(btn(t, `gate-${wave.id}`, gateOn ? "Gate: ON" : "Gate: OFF", (_e, cx) => this.persistPlan(toggleWaveGate(this.plan, wave.id), cx), { kind: gateOn ? "warn" : "plain", small: true, icon: "shield", tip: gateOn ? "Wave Gate ON: pause after this wave completes before starting the next wave. Click to turn off." : "Wave Gate OFF: click to add a pause gate after this wave completes." }))
        .child(btn(t, `wave-start-${wave.id}`, isBusy ? "Starting…" : "Start Wave", (_e, cx) => this.startWave(wave, cx), { kind: "primary", small: true, icon: "play", spin: isBusy, disabled: Boolean(this.busyKey), tip: "Launch the first pending step of every track in this wave in parallel (creates worktrees via PowerMods Core)." })))
      .child(v_flex().p(10).gap(8).children((wave.tracks ?? []).map((tr) => this.renderTrack(t, wave, waveIdx, waveCount, tr))));
  }

  render() {
    if (kitOff()) return offView();
    const t = theme();
    if (this.part === "status") return this.renderStatus(t);

    const waves = this.plan?.waves ?? [];
    const mismatch = this.currentMismatch();
    const stratRun = this.activeStrategyRun();
    const root = v_flex().id("sprint-pilot-root").size_full().bg(t.background).text_color(t.foreground)
      .child(this.renderHeader(t))
      .when(Boolean(stratRun), (e) => e.child(
        renderStrategyBanner(t, stratRun, {
          cardOpen: Boolean(this.strategyPanel),
          onOpen: (_e, cx) => {
            if (!this.strategyPanel) this.openStrategyPanel(cx);
          },
          onCancel: (_e, cx) => this.cancelStrategyRefinement(cx),
          onDiscard: (_e, cx) => this.discardStrategyProposal(cx),
        }),
      ))
      .when(this.loading && waves.length > 0 && Boolean(this.progress), (e) => e.child(renderRefreshBar(t, this.progress)))
      .child(
        v_flex().flex_1().min_h(0).p(14).gap(12).overflow_y_scrollbar()
          .when(Boolean(this.error), (e) => e.child(
            h_flex().w_full().px(12).py(8).gap(8).items_center().rounded(7).border_1().border_color(tint(t.ansi1, "66")).bg(tint(t.ansi1, "18"))
              .child(div().flex_1().text_size(11.5).text_color(t.ansi1).child(this.error))
              .child(div().id("sp-err-x").text_size(12).text_color(t.muted).cursor_pointer().on_click((_e, cx) => { this.error = ""; cx.notify(); }).child("×")),
          ))
          .when(Boolean(this.notice), (e) => e.child(
            h_flex().w_full().px(12).py(7).gap(8).items_center().rounded(7).border_1().border_color(tint(t.accent, "55")).bg(tint(t.accent, "16"))
              .child(div().flex_1().text_size(11.5).text_color(t.foreground).child(this.notice))
              .child(div().id("sp-note-x").text_size(12).text_color(t.muted).cursor_pointer().on_click((_e, cx) => { this.notice = ""; cx.notify(); }).child("×")),
          ))
          .when(mismatch.isHandover && !this.handoverDismissed && !this.handoverPanel, (e) => e.child(
            renderResumeBanner(t, mismatch, {
              onOpenHandover: (_e, cx) => this.openHandoverPanel(cx, "resume"),
              onDismiss: (_e, cx) => { this.handoverDismissed = true; cx.notify(); },
            }),
          ))
          .when(Boolean(this.strategyPanel), (e) => e.child(
            renderStrategyCard(t, {
              ...this.strategyPanel,
              running: stratRun?.status === "running" ? true : Boolean(this.strategyPanel.running),
              run: stratRun ?? this.strategyPanel.run ?? null,
              agentKey: this.demo ? this.strategyPanel.agentKey : (stratRun?.agentKey || String(shared("sprint-pilot.strategyAgent") || shared("sprint-pilot.defaultAgent") || "claude")),
              model: this.demo ? this.strategyPanel.model : (stratRun?.model ?? String(shared("sprint-pilot.strategyModel") ?? "").trim()),
            }, {
              onMode: (m, cx) => { this.strategyPanel.mode = m; cx.notify(); },
              onRun: (_e, cx) => this.runStrategyRefinement(cx),
              onCancel: (_e, cx) => this.cancelStrategyRefinement(cx),
              onValidate: (_e, cx) => this.validateModelsInPanel(cx),
              onApply: (_e, cx) => this.applyStrategyProposal(cx),
              onDiscard: (_e, cx) => this.discardStrategyProposal(cx),
              onClose: (_e, cx) => { this.strategyPanel = null; cx.notify(); },
            }),
          ))
          .when(Boolean(this.handoverPanel), (e) => e.child(
            renderHandoverCard(t, this.handoverPanel, {
              onMode: (m, cx) => { this.handoverPanel.tab = m; cx.notify(); },
              onScan: (_e, cx) => this.scanHandover(cx),
              onWipPush: (entry, cx) => this.runWipPush(entry, cx),
              onWipPushAll: (_e, cx) => this.runWipPushAll(cx),
              onPauseSave: (_e, cx) => this.savePausedCheckpoint(cx),
              onGitPull: (_e, cx) => this.runPlansGitSync("pull", cx),
              onGitPush: (_e, cx) => this.runPlansGitSync("push", cx),
              onResume: (_e, cx) => this.resumeOnThisMachine(cx),
              onClose: (_e, cx) => { this.handoverPanel = null; cx.notify(); },
            }),
          ))
          .when(Boolean(this.slackSetup), (e) => e.child(
            renderSlackSetupCard(t, this.slackSetup, {
              onSave: (_e, cx) => this.saveSlackSetup(cx),
              onDisconnect: (_e, cx) => this.disconnectSlack(cx),
              onClose: (_e, cx) => { this.slackSetup = null; cx.notify(); },
            }),
          ))
          .when(Boolean(this.adhocForm), (e) => e.child(
            renderAdhocForm(t, this.adhocForm, this.repoCatalog, {
              onPriority: (p, cx) => { this.adhocForm.priority = p; cx.notify(); },
              onRepo: (cx) => {
                const remotes = [...this.repoCatalog.map((r) => r.repoRemote).filter(Boolean), ""];
                const idx = remotes.indexOf(this.adhocForm.repoRemote);
                this.adhocForm.repoRemote = remotes[(idx + 1) % remotes.length];
                cx.notify();
              },
              onJira: (cx) => {
                const keys = [null, ...this.jiraItems.map((j) => j.jira?.key).filter(Boolean)];
                const idx = keys.indexOf(this.adhocForm.linkedJiraKey);
                this.adhocForm.linkedJiraKey = keys[(idx + 1) % keys.length];
                cx.notify();
              },
              onSubmit: (scheduleNow, cx) => this.submitAdhocForm(scheduleNow, cx),
              onCancel: (_e, cx) => { this.adhocForm = null; cx.notify(); },
            }),
          ))
          .when(Boolean(this.slackPreview), (e) => e.child(
            renderSlackPreviewCard(t, this.slackPreview, {
              canReply: this.canInlineReply(),
              onClose: (_e, cx) => { this.slackPreview = null; cx.notify(); },
              onSchedule: (_e, cx) => this.scheduleItemToWave(this.slackPreview.item, cx, 0),
              onLink: (_e, cx) => { this.linkPicker = { item: this.slackPreview.item }; cx.notify(); },
              onSnooze: (min, cx) => this.snoozeSlack(this.slackPreview.item, min, cx),
              onDone: (_e, cx) => this.markSlackDone(this.slackPreview.item, cx),
              onReviewReply: (_e, cx) => {
                const txt = this.slackPreview.replyInput.value().trim();
                if (!txt) { this.slackPreview.error = "Type a reply first."; cx.notify(); return; }
                this.slackPreview.error = "";
                this.slackPreview.confirmText = txt;
                this.slackPreview.confirming = true;
                cx.notify();
              },
              onCancelConfirm: (_e, cx) => { this.slackPreview.confirming = false; cx.notify(); },
              onSendReply: (_e, cx) => this.sendConfirmedSlackReply(cx),
            }),
          ))
          .when(Boolean(this.linkPicker), (e) => e.child(this.renderLinkPicker(t)))
          .when(Boolean(this.machinePicker), (e) => e.child(
            renderMachinePicker(t, this.machinePicker, {
              onPick: (machId, cx) => {
                const next = setTrackMachine(this.plan, this.machinePicker.trackId, machId);
                this.persistPlan(next, cx);
                this.notice = `Pinned track "${this.machinePicker.trackName}" to ${machId}.`;
                this.machinePicker = null;
                cx.notify();
              },
              onAuto: (_e, cx) => {
                const cleared = clearTrackMachinePin(this.plan, this.machinePicker.trackId);
                const rebalanced = assignSuggestedMachines(cleared, {
                  machines: this.machineList,
                  repoCatalog: this.repoCatalog,
                  evidenceMap: this.evidenceMap,
                  limits: this.machineLimits,
                });
                this.persistPlan(rebalanced, cx);
                this.notice = `Rebalanced machine suggestion for "${this.machinePicker.trackName}".`;
                this.machinePicker = null;
                cx.notify();
              },
              onCancel: (_e, cx) => { this.machinePicker = null; cx.notify(); },
            }),
          ))
          .when(Boolean(this.trPicker), (e) => e.child(
            renderTransitionPicker(t, this.trPicker, {
              busy: Boolean(this.busyKey),
              onPick: (tr, cx) => this.executeJiraTransition({ site: this.trPicker.site, key: this.trPicker.key, workItemId: this.trPicker.workItemId, tr }, cx),
              onCancel: (_e, cx) => { this.trPicker = null; cx.notify(); },
            }),
          ))
          .when(Boolean(this.trForm), (e) => e.child(
            renderTransitionForm(t, this.trForm, {
              busy: Boolean(this.busyKey),
              error: this.trError,
              onToggle: (field, optId, cx) => {
                const set = this.trForm.picked.get(field.id);
                if (field.multi) { if (set.has(optId)) set.delete(optId); else set.add(optId); }
                else { const had = set.has(optId); set.clear(); if (!had) set.add(optId); }
                this.trError = "";
                cx.notify();
              },
              onBack: (_e, cx) => { this.trForm = null; this.trError = ""; cx.notify(); },
              onSubmit: (_e, cx) => this.submitTransitionForm(cx),
            }),
          ))
          .when(this.loading && !waves.length, (e) => e.child(renderLoadingCard(t, this.progress)))
          .when(!this.loading || waves.length > 0, (e) => {
            const trackCount = waves.reduce((n, w) => n + (w.tracks?.length ?? 0), 0);
            const stepCount = waves.reduce((n, w) => n + (w.tracks ?? []).reduce((m, tr) => m + (tr.steps?.length ?? 0), 0), 0);
            const stratMode = this.plan?.strategyMode || "deterministic";
            const stratLabel = stratMode === "deep" ? "AI Deep" : stratMode === "fast" ? "AI Fast" : "Deterministic";
            return e
              .child(renderKpiStrip(t, {
                needsCount: this.needsYou.length,
                driftCount: this.driftMap.size,
                slackCount: this.needsYou.filter((ny) => ny.kind === "slack_pending").length,
                blockedCount: this.needsYou.filter((ny) => ny.kind === "agent_blocked" || ny.kind === "pr_feedback").length,
                waveCount: waves.length,
                trackCount,
                stepCount,
                strategyMode: stratMode,
                strategyRun: stratRun,
                orchStatus: orchestratorStatus(this.binding),
                mismatch,
                machineId: this.machineId,
                onFocusNeeds: (_e, cx) => { this.needsExpanded = !this.needsExpanded; cx.notify(); },
                onStrategy: (_e, cx) => {
                  if (!this.strategyPanel) this.openStrategyPanel(cx);
                },
                onOrch: (_e, cx) => this.triggerOrchestrator(cx),
                onHandover: (_e, cx) => this.openHandoverPanel(cx, mismatch.isHandover ? "resume" : "pause"),
              }))
              .when(this.machineList.length > 0, (mEl) => mEl.child(
                renderMachinesBar(t, {
                  machines: this.machineList,
                  excludedCount: this.excludedMachines.length,
                  onOpenSettings: () => this.openSettings(),
                }),
              ))
              .child(this.renderNeedsYou(t))
              .child(this.renderInbox(t))
              .when(waves.length > 0, (wEl) => wEl.child(
                v_flex().w_full().gap(10)
                  .child(h_flex().items_center().gap(7)
                    .child(svg(iconPath("layers")).size(13).flex_none().text_color(t.accent))
                    .child(div().text_size(11.5).font_medium().text_color(t.muted).child("EXECUTION PLAN — WAVES → TRACKS → STEPS"))
                    .child(pill(t, stratLabel, stratMode === "deterministic" ? t.muted : t.accent, { icon: stratMode === "deterministic" ? "" : "sparkles" }))
                    .child(div().flex_1())
                    .child(h_flex().gap(5).items_center().text_size(10.5).text_color(t.dim)
                      .child(svg(iconPath("repo")).size(11).flex_none())
                      .child(div().truncate().child(plansDir()))))
                  .children(waves.map((w, wi) => this.renderWave(t, w, wi, waves.length))),
              ))
              .when(!this.loading && !waves.length && !this.error, (wEl) => wEl.child(
                v_flex().py(32).items_center().gap(6)
                  .child(div().text_size(13).text_color(t.muted).child("No scheduled items yet. Add an ad-hoc task, connect Slack, or configure Jira.")),
              ));
          }),
      );

    return dialogKeys(root, this.keys);
  }
}
