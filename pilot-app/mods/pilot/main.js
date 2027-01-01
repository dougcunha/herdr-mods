import { withDialog, openOverlay } from "./resizable-dialog.js";
// Pilot: multi-batch AI task orchestrator.
// Mounts as both the Dock dialog (`pilot`) and the always-mounted status bar chip (`pilot-status`).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, h_resizable, resizable_panel } from "gpui-base";
import { theme, props, shared, setShared, checking, closeOverlay, nextCommand, notify, run, settings, spaces, panes, terminals, hc, home } from "herdr";
import { worktrees } from "./core.js";
import {
  KEY_PILOT_INBOX, KEY_PILOT_STATUS, KEY_PILOT_FOCUS, KEY_PILOT_REV, KEY_PILOT_REPORT_RUN,
  createBatch, rerunDraft, addTaskToBatch, removeTaskFromBatch, addWaveToBatch,
  renderPresetCommand, suggestBranch, lockField, unlockField, batchCounts, isTaskEditable, isTaskEligibleForAutoMerge,
  batchCode, nextBatchCode, normalizeBatchCode, normalizeBatchTitle,
  isBatchArchived, archiveBatch, unarchiveBatch, historySelection, toggleHistorySelection, findRepoPath,
} from "./model.js";
import { loadBatch, saveBatch, patchBatch, deleteBatch, updateHistory, ensureStagingBatch, syncActiveKeysFromDisk } from "./store.js";
import { buildRepoCatalog, discoverMachines } from "./machines.js";
import { readWorkspaceConfig } from "./workspace.js";
import { getJiraTargets, fetchJiraIssues } from "./jira-picker.js";
import { buildChecklistDialogProps, buildIssueDetailDialogProps } from "./jira-picker-model.js";
import { detectAccounts } from "./agent-accounts.js";
import { isWaveComplete } from "./scheduler.js";
import { nextFallbackProfile } from "./fallback-model.js";
import { tickSupervisor, drainInbox } from "./supervisor.js";
import { getStrategyRun, startStrategyRun, pollStrategyRun, cancelStrategyRun, discardStrategyRun } from "./strategy.js";
import { computeStrategyDiff, applyChangesToBatch, strategyGaps, describeGaps } from "./strategy-model.js";
import { launchOrchestrator, reopenOrchestrator } from "./orchestrator.js";
import { findOrchestratorTerminal } from "./orchestrator-model.js";
import { SkillCheck } from "./skill-check.js";
import { planChoices } from "./skill-check-model.js";
import { skillParams } from "./skill-launch.js";
import { focusTarget, launchFallbackTab } from "./launch.js";
import { formatReportMarkdown, currentReport } from "./report-model.js";
import { generateBatchReport, startAiSummaryRun, pollAiSummaryRun } from "./report.js";
import { cleanupBatch, sweepAllMerged } from "./cleanup.js";
import { demoBatches } from "./demo.js";
import {
  MOD, iconPath, closeDialog, statusColor, taskKindLabel, presetLabel, pill, btn, iconBtn,
  renderStatusChip, renderSidebar, renderActionBar, renderStrategyBanner,
  renderTaskEditor, renderRepoPickerModal, renderBranchPickerModal, renderJiraPickerModal, renderReportView, skillUi,
} from "./ui.js";

const kitOff = () => {
  const v = shared("herdr-mods.disabled");
  return Array.isArray(v) && v.includes(MOD);
};
/** The width of the batch list, as the person last dragged it. */
const KEY_SIDEBAR_WIDTH = "pilot.sidebarWidth";
const SIDEBAR = { min: 200, max: 480, start: 232 };
/** The row with the Start buttons needs this width. The smallest dialog (760) has room for both. */
const WORKSPACE_MIN = 548;
const sidebarWidth = () => Math.min(SIDEBAR.max, Math.max(SIDEBAR.min, Number(shared(KEY_SIDEBAR_WIDTH)) || SIDEBAR.start));
const offView = () => {
  const o = props()?.overlay;
  if (o) closeOverlay(o);
  return div();
};

class Pilot extends View {
  init(given, cx) {
    this.props = (given && Object.keys(given).length ? given : props()) || {};
    this.part = this.props.part === "status" ? "status" : "dialog";
    if (this.part === "status") {
      this.initStatus(cx);
      return;
    }
    this.initDialog(cx);
  }

  // ---- Always-mounted Status Bar Chip (`pilot-status`) ------------------------------------

  initStatus(cx) {
    this.statusDemo = false;
    if (checking()) return;
    cx.timer.after(800, (tcx) => {
      if (kitOff()) return;
      tcx.spawn(async (scx) => {
        await tickSupervisor({ waitMs: (ms) => new Promise((r) => scx.timer.after(ms, r)) });
        scx.notify();
      });
    });
    cx.timer.every(3000, (tcx) => {
      if (kitOff() || this.statusDemo) return;
      tcx.spawn(async (scx) => {
        await tickSupervisor({ waitMs: (ms) => new Promise((r) => scx.timer.after(ms, r)) });
        scx.notify();
      });
    });
    cx.spawn(async (scx) => {
      for (;;) {
        const c = await nextCommand();
        if (kitOff()) continue;
        if (c === "open") {
          const sum = shared(KEY_PILOT_STATUS);
          if (sum?.priorityBatchId) {
            setShared(KEY_PILOT_FOCUS, { batchId: sum.priorityBatchId, at: Date.now() });
          }
          run("mod.open", { name: MOD });
        } else if (c === "status-demo") {
          this.statusDemo = !this.statusDemo;
          setShared(KEY_PILOT_STATUS, this.statusDemo
            ? { updatedAt: Date.now(), runningTasks: 2, blockedTasks: 1, label: "Pilot · 1 blocked", tone: "blocked" }
            : { updatedAt: Date.now(), runningTasks: 0, blockedTasks: 0, label: "Pilot", tone: "idle" });
          scx.notify();
        }
      }
    });
  }

  // ---- Dialog (`pilot`) -------------------------------------------------------------------

  initDialog(cx) {
    this.handle = cx.focus_handle();
    this.batches = [];
    this.selectedId = null;
    this.expandedTaskId = null;
    this.tab = "tasks";
    this.reportView = "summary";
    this.reportMarkdownSource = false;
    this.showArchived = false;
    this.historyIds = new Set();
    this.historyArchived = false;
    this.historyBusy = false;
    this.confirmHistoryDelete = false;
    this.confirmDeleteBatchId = null;
    this.seenRev = shared(KEY_PILOT_REV) ?? 0;
    this.reloading = false;
    this.strategyStarting = false;
    this.strategyStartingMode = "fast";
    this.repos = [];
    this.machines = [];
    this.accounts = [];
    this.commandTemplates = { sddCommandTemplate: "", hotfixCommandTemplate: "", qaCommandTemplate: "" };
    this.picker = null;
    this.demo = false;
    this.demoStrategy = null;
    this.addingTask = false;
    this.splitId = `pilot-split-${Math.random().toString(36).slice(2)}`;
    this.editingBatchCode = false;
    this.editingBatchTitle = false;
    this.newTaskInput = InputState.new({ placeholder: "Task title (e.g. Fix flaky checkout test)…" });
    this.batchCodeInput = InputState.new({ placeholder: "ID (e.g. PERMS)" });
    this.batchTitleInput = InputState.new({ placeholder: "Batch title" });
    this.cmdInput = InputState.new({ placeholder: "Initial command…" });
    this.branchInput = InputState.new({ placeholder: "branch name" });
    this.modelInput = InputState.new({ placeholder: "model (optional)" });
    this.fallbackModelInput = InputState.new({ placeholder: "model (optional)" });
    this.repoSearchInput = InputState.new({ placeholder: "Search repositories (name or path)…" });
    this.branchSearchInput = InputState.new({ placeholder: "Filter branches…" });
    this.jiraSearchInput = InputState.new({ placeholder: "Filter or type Jira key (e.g. WIN-3730) and press Enter…" });
    this.jiraReqId = 0;
    this.batchCodeInput.on("blur", (_e, bcx) => this.commitBatchCode(bcx));
    this.batchTitleInput.on("blur", (_e, bcx) => this.commitBatchTitle(bcx));
    this.cmdInput.on("change", (_e, ccx) => ccx.notify());
    for (const inp of [this.cmdInput, this.branchInput, this.modelInput, this.fallbackModelInput]) {
      inp.on("blur", (_e, bcx) => this.flushExpandedInputs(bcx));
    }
    this.repoSearchInput.on("change", (_e, ccx) => ccx.notify());
    this.branchSearchInput.on("change", (_e, ccx) => ccx.notify());
    this.jiraSearchInput.on("change", (_e, ccx) => ccx.notify());
    this.loadError = "";

    if (checking()) {
      this.batches = demoBatches();
      this.selectedId = this.batches[1]?.id ?? this.batches[0]?.id ?? null;
      return;
    }

    cx.timer.after(40, () => { try { this.handle.focus(); } catch { /* ignore */ } });
    cx.spawn(async (scx) => {
      await this.reload(scx);
      this.repos = buildRepoCatalog();
      const [dm, accs, wsCfg] = await Promise.all([
        discoverMachines(this.repos),
        detectAccounts(null, home()).catch(() => []),
        readWorkspaceConfig().catch(() => null),
      ]);
      this.machines = dm.machines;
      this.accounts = accs;
      if (wsCfg?.commandTemplates) this.commandTemplates = wsCfg.commandTemplates;
      scx.notify();
    });

    // Live 1s elapsed timer + fast polling while AI Strategy or AI Report runs.
    cx.timer.every(1000, (tcx) => {
      if (kitOff()) return;
      const strat = getStrategyRun();
      const rep = shared(KEY_PILOT_REPORT_RUN);
      if (strat?.status === "running" || rep?.status === "running") {
        tcx.spawn(async (scx) => {
          if (strat?.status === "running") await pollStrategyRun(loadBatch);
          if (rep?.status === "running") await pollAiSummaryRun(loadBatch, saveBatch);
          scx.notify();
        });
        tcx.notify();
      }
    });

    cx.spawn(async (scx) => {
      for (;;) {
        const c = await nextCommand();
        if (kitOff()) continue;
        if (c === "demo" || c === "demo-history" || c === "demo-report" || c === "demo-strategy") {
          this.historyIds.clear();
          this.confirmHistoryDelete = false;
        }
        if (c === "demo-history") {
          this.demo = true;
          this.batches = demoBatches();
          this.selectedId = this.batches[1].id;
          this.tab = "tasks";
          this.historyArchived = false;
          this.historyIds = new Set(this.batches.filter(b => b.status === "done").map(b => b.id));
          scx.notify();
        } else if (c === "demo") {
          this.demo = !this.demo;
          if (this.demo) {
            this.batches = demoBatches();
            this.selectedId = this.batches[1]?.id ?? this.batches[0]?.id ?? null;
          } else {
            this.demoStrategy = null;
            await this.reload(scx);
          }
          scx.notify();
        } else if (c === "demo-strategy") {
          if (this.demoStrategy) {
            this.demoStrategy = null;
          } else {
            this.demo = true;
            this.batches = demoBatches();
            const staging = this.batches.find((b) => b.id === "demo_staging") ?? this.batches[0];
            this.selectedId = staging?.id ?? null;
            this.tab = "tasks";
            const [t1, t2, t3] = staging?.tasks ?? [];
            this.demoStrategy = {
              status: "ready",
              batchId: staging?.id ?? "",
              mode: "deep",
              batchCode: "EXP",
              batchTitle: "Export filters and permission cache",
              summary: "Deep strategy across 2 repositories and 2 Waves: feature work and Redis caching can run in parallel inside Wave 1 with dedicated worktrees, while the billing webhook retry hotfix runs in Wave 2 after API changes land to avoid merge conflicts and keep review diffs isolated. All presets, models, and commands have been checked against repository history and CI rules.",
              changes: [
                t1 ? { taskId: t1.id, label: t1.key || t1.title, patch: { repoPath: "D:/MyProjects/web-app", preset: "sdd", command: "/sdd-triar --jira APP-214 --modo auto → /sdd-feature APP-214" } } : null,
                t2 ? { taskId: t2.id, label: t2.key || t2.title, patch: { repoPath: "D:/MyProjects/api", preset: "work", provider: "codex", command: "Implement Redis permission cache with TTL invalidation and integration tests" } } : null,
                t3 ? { taskId: t3.id, label: t3.key || t3.title, patch: { waveIndex: 2, repoPath: "D:/MyProjects/api", preset: "hotfix", command: "/sdd-triar --jira APP-220 --modo auto → /sdd-hotfix APP-220" } } : null,
              ].filter(Boolean),
            };
          }
          scx.notify();
        } else if (c === "demo-report") {
          this.demo = true;
          this.batches = demoBatches();
          const done = this.batches.find((b) => b.id === "demo_done") ?? this.batches[0];
          this.selectedId = done?.id ?? null;
          this.tab = "report";
          this.reportView = this.reportView === "markdown" ? "summary" : "markdown";
          this.reportMarkdownSource = false;
          scx.notify();
        } else if (c === "sweep") {
          await sweepAllMerged();
          await this.reload(scx);
          scx.notify();
        }
      }
    });
  }

  async reload(cx) {
    if (this.demo || this.reloading) return;
    this.reloading = true;
    try {
      await drainInbox();
      const { batches } = await syncActiveKeysFromDisk();
      this.batches = batches;
      const valid = historySelection(batches, this.historyIds, this.historyArchived);
      if (valid.length !== this.historyIds.size) {
        this.historyIds = new Set(valid.map(b => b.id));
        this.confirmHistoryDelete = false;
      }
      const wsCfg = await readWorkspaceConfig().catch(() => null);
      if (wsCfg?.commandTemplates) this.commandTemplates = wsCfg.commandTemplates;
      const focus = shared(KEY_PILOT_FOCUS);
      if (focus?.batchId && this.batches.some((b) => b.id === focus.batchId)) {
        this.selectedId = focus.batchId;
        if (focus.tab) this.tab = focus.tab;
        setShared(KEY_PILOT_FOCUS, null);
      } else if (!this.selectedId || !this.batches.some((b) => b.id === this.selectedId)) {
        this.selectedId = this.pickFallbackBatchId();
      }
      this.seenRev = shared(KEY_PILOT_REV) ?? 0;
      this.loadError = "";
    } catch (e) {
      this.loadError = String(e?.message ?? e);
    } finally {
      this.reloading = false;
    }
    cx.notify();
  }

  pickFallbackBatchId(excludeId = null) {
    const candidates = (this.batches ?? []).filter((b) => b?.id && b.id !== excludeId);
    const stg = candidates.find((b) => b.isStaging && b.status === "draft");
    if (stg) return stg.id;
    const active = candidates.find((b) => !b.archived);
    if (active) return active.id;
    return candidates[0]?.id ?? null;
  }

  currentBatch() {
    return this.batches.find((b) => b.id === this.selectedId) ?? null;
  }

  loadTaskInputs(task) {
    if (!task) return;
    this.cmdInput.set_value(String(task.command?.text ?? ""));
    this.branchInput.set_value(String(task.worktree?.branch ?? ""));
    this.modelInput.set_value(String(task.agent?.model ?? ""));
    const fb = Array.isArray(task.agent?.fallbackOverride) && task.agent.fallbackOverride.length
      ? task.agent.fallbackOverride[0]
      : null;
    this.fallbackModelInput.set_value(String(fb?.model ?? ""));
  }

  flushExpandedInputs(cx, { persist = true } = {}) {
    const batch = this.currentBatch();
    if (!batch || !this.expandedTaskId) return false;
    const task = (batch.tasks ?? []).find((t) => t.id === this.expandedTaskId);
    if (!task) return false;
    let changed = false;

    const cmdVal = this.cmdInput.value();
    if (cmdVal !== String(task.command?.text ?? "")) {
      task.command.text = cmdVal;
      task.command.customized = true;
      lockField(task, "command");
      changed = true;
    }

    const brVal = this.branchInput.value();
    if (brVal !== String(task.worktree?.branch ?? "")) {
      task.worktree.branch = brVal;
      lockField(task, "worktree");
      changed = true;
    }

    const modVal = this.modelInput.value();
    if (modVal !== String(task.agent?.model ?? "")) {
      task.agent.model = modVal;
      lockField(task, "agent");
      changed = true;
    }

    const fb = Array.isArray(task.agent?.fallbackOverride) && task.agent.fallbackOverride.length
      ? task.agent.fallbackOverride[0]
      : null;
    if (fb) {
      const fbModVal = this.fallbackModelInput.value();
      if (fbModVal !== String(fb.model ?? "")) {
        task.agent.fallbackOverride = [{ ...fb, model: fbModVal }];
        lockField(task, "agent");
        changed = true;
      }
    }

    if (changed && persist && cx) this.persist(batch, cx);
    return changed;
  }

  commitBatchCode(cx) {
    if (!this.editingBatchCode) return;
    this.editingBatchCode = false;
    const batch = this.currentBatch();
    if (!batch) { cx?.notify(); return; }
    const raw = this.batchCodeInput.value().trim();
    if (!raw) {
      batch.codeLocked = false;
      this.persist(batch, cx);
      return;
    }
    const next = normalizeBatchCode(raw);
    if (next && (next !== batch.code || !batch.codeLocked)) {
      batch.code = next;
      batch.codeLocked = true;
      this.persist(batch, cx);
      return;
    }
    cx?.notify();
  }

  /** An empty title gives the title back to AI Strategy. */
  commitBatchTitle(cx) {
    if (!this.editingBatchTitle) return;
    this.editingBatchTitle = false;
    const batch = this.currentBatch();
    const title = normalizeBatchTitle(this.batchTitleInput.value());
    if (!batch || (title === batch.title && batch.titleLocked)) { cx?.notify(); return; }
    this.saveFields(batch, title ? { title, titleLocked: true } : { titleLocked: false }, cx);
  }

  /** The text field of the batch ID or the batch title in the header. */
  headerInput(t, input, commit, cancel) {
    return div().px(6).py(2).rounded(5).border_1().border_color(t.accent).bg(t.surface)
      .on_mouse_down("left", (_e, cx) => { try { input.focus(); } catch { /* ignore */ } cx.stop_propagation(); })
      .on_key_down((ev, cx) => {
        if (ev.key === "enter" || ev.key === "return") {
          cx.stop_propagation();
          commit(cx);
        } else if (ev.key === "escape") {
          cx.stop_propagation();
          cancel();
          try { this.handle.focus(); } catch { /* ignore */ }
          cx.notify();
        }
      })
      .child(Input.new(input));
  }

  persist(batch, cx) {
    if (this.demo) { cx.notify(); return; }
    cx.spawn(async (scx) => {
      await saveBatch(batch);
      this.seenRev = shared(KEY_PILOT_REV) ?? 0;
      scx.notify();
    });
  }

  /** Changes fields of a batch. After the start, an Orchestrator writes the same file: only these fields go into it. */
  saveFields(batch, patch, cx) {
    Object.assign(batch, patch);
    cx.notify();
    if (this.demo || batch.status === "draft") { this.persist(batch, cx); return; }
    cx.spawn(async (scx) => {
      try {
        await patchBatch(batch.id, patch);
        this.seenRev = shared(KEY_PILOT_REV) ?? 0;
      } catch (e) {
        notify({ title: "Could not save the batch", body: String(e?.message ?? e).slice(0, 240), level: "error", timeout: 6000 });
        await this.reload(scx);
      }
      scx.notify();
    });
  }

  closePicker(cx) {
    this.picker = null;
    try { this.handle.focus(); } catch { /* ignore */ }
    cx.notify();
  }

  openRepoPicker(task, cx) {
    this.flushExpandedInputs(cx, { persist: false });
    this.repos = buildRepoCatalog();
    this.repoSearchInput.set_value("");
    this.picker = { kind: "repo", taskId: task.id, machineFilter: "all" };
    cx.timer.after(20, () => { try { this.repoSearchInput.focus(); } catch { /* ignore */ } });
    cx.notify();
  }

  openBranchPicker(task, target, cx) {
    this.flushExpandedInputs(cx, { persist: false });
    if (!task.repoPath) {
      notify({ title: "Select a repository first", body: "Choose a repository to browse its branches.", level: "warning", timeout: 4000 });
      return;
    }
    this.branchSearchInput.set_value("");
    this.picker = { kind: "branch", taskId: task.id, target, isHotfix: task.command?.preset === "hotfix", loading: true, error: "", branches: [], sourceTab: null };
    cx.timer.after(20, () => { try { this.branchSearchInput.focus(); } catch { /* ignore */ } });
    cx.notify();
    this.fetchBranchesForPicker(task, cx);
  }

  fetchBranchesForPicker(task, cx) {
    const on = task.machine && task.machine !== "local" ? task.machine : null;
    cx.spawn(async (scx) => {
      try {
        const res = await worktrees().bases(task.repoPath, on);
        if (this.picker?.kind === "branch" && this.picker.taskId === task.id) {
          this.picker.branches = Array.isArray(res?.branches) ? res.branches : [];
          this.picker.loading = false;
          this.picker.error = "";
        }
      } catch (e) {
        if (this.picker?.kind === "branch" && this.picker.taskId === task.id) {
          this.picker.loading = false;
          this.picker.error = String(e?.message ?? e);
        }
      }
      scx.notify();
    });
  }

  openJiraDetail(batch, task) {
    const disabled = shared("herdr-mods.disabled");
    if (Array.isArray(disabled) && disabled.includes("issues")) {
      notify({
        title: "Issues mod is disabled",
        body: "Enable the Issues mod in PowerMods to open Jira issue details and run actions.",
        level: "warning",
        timeout: 4500,
      });
      return;
    }
    const defaultSite = String(shared("issues.defaultJira")?.site ?? "").trim();
    const dialogProps = buildIssueDetailDialogProps(batch, task, { defaultSite });
    if (!dialogProps) {
      notify({
        title: "Missing Jira site",
        body: `Could not resolve a Jira site for ${task?.key || "this task"}.`,
        level: "warning",
        timeout: 4500,
      });
      return;
    }
    openOverlay({ mod: "issues", kind: "dialog", width: 0.62, height: 0.85, props: dialogProps });
  }

  openChecklist(task) {
    const disabled = shared("herdr-mods.disabled");
    if (Array.isArray(disabled) && disabled.includes("issues")) {
      notify({ title: "Issues mod is disabled", body: "Enable the Issues mod in PowerMods to open the Jira checklist.", level: "warning", timeout: 4500 });
      return;
    }
    const on = task.machine && task.machine !== "local" ? task.machine : null;
    const dialogProps = buildChecklistDialogProps(task, {
      defaultSite: String(shared("issues.defaultJira")?.site ?? "").trim(),
      repoMain: findRepoPath(task, this.repos, on),
    });
    if (!dialogProps) {
      notify({ title: "No Jira site for this task", body: "Set the default Jira site in Issues first.", level: "warning", timeout: 4500 });
      return;
    }
    openOverlay({ mod: "issues", kind: "dialog", width: 640, height: 600, props: dialogProps });
  }

  // The skill check of the expanded task. Every change of the command, agent or worktree starts a new check.
  followSkills(batch, rcx) {
    const task = (batch?.tasks ?? []).find((t) => t.id === this.expandedTaskId);
    if (!task || !isTaskEditable(task)) return;
    const folderOf = (id) => (spaces() ?? []).find((s) => s.id === id)?.folder;
    const params = { ...skillParams(task, batch, this.repos, folderOf), prompt: this.cmdInput.value() };
    const key = JSON.stringify([task.id, params]);
    if (key === this.skillKey) return;
    this.skillKey = key;
    rcx.timer.after(0, (tcx) => {
      // One check for each task, so the choices of a task never reach an other one.
      if (this.skill?.taskId !== task.id) {
        const check = new SkillCheck();
        check.onChange = (plan, cx) => {
          const current = this.currentBatch();
          const target = current?.tasks.find((t) => t.id === task.id);
          if (!target) return;
          target.skillChoices = planChoices(plan, target.skillChoices);
          check.seed = target.skillChoices;
          this.persist(current, cx);
        };
        this.skill = { taskId: task.id, check };
      }
      this.skill.check.schedule(tcx, { ...params, seed: task.skillChoices ?? null });
      tcx.notify();
    });
  }

  openJiraPicker(cx) {
    this.flushExpandedInputs(cx, { persist: false });
    this.jiraSearchInput.set_value("");
    const targets = getJiraTargets();
    this.picker = {
      kind: "jira",
      targets,
      targetId: targets[0]?.id || "",
      loading: Boolean(targets.length),
      error: targets.length ? "" : "No Jira site configured. Link a Jira site in Issues first.",
      issues: [],
      lastRemoteQuery: "",
    };
    cx.timer.after(20, () => { try { this.jiraSearchInput.focus(); } catch { /* ignore */ } });
    cx.notify();
    if (targets.length) this.fetchJiraForPicker(cx, "");
  }

  fetchJiraForPicker(cx, query = "") {
    if (this.picker?.kind !== "jira") return;
    const target = (this.picker.targets ?? []).find((tg) => tg.id === this.picker.targetId);
    if (!target) {
      this.picker.loading = false;
      this.picker.error = "No Jira site selected.";
      cx.notify();
      return;
    }
    const reqId = ++this.jiraReqId;
    const q = String(query ?? "").trim();
    this.picker.loading = true;
    this.picker.error = "";
    this.picker.lastRemoteQuery = q;
    cx.notify();
    cx.spawn(async (scx) => {
      try {
        const res = await fetchJiraIssues({
          site: target.site,
          project: target.project,
          filter: target.filter,
          query: q,
        });
        if (this.picker?.kind === "jira" && reqId === this.jiraReqId) {
          this.picker.issues = Array.isArray(res?.issues) ? res.issues : [];
          this.picker.loading = false;
          this.picker.error = "";
        }
      } catch (e) {
        if (this.picker?.kind === "jira" && reqId === this.jiraReqId) {
          this.picker.loading = false;
          this.picker.error = String(e?.message ?? e);
        }
      }
      scx.notify();
    });
  }

  runStrategy(batch, mode, cx) {
    if (!batch || !batch.tasks.length || this.strategyStarting) return;
    this.flushExpandedInputs(cx, { persist: false });
    this.strategyStarting = true;
    this.strategyStartingMode = mode;
    cx.notify();
    cx.spawn(async (scx) => {
      try {
        this.repos = buildRepoCatalog();
        await saveBatch(batch);
        await startStrategyRun({ batch, repoCatalog: this.repos, machines: this.machines, mode });
        notify({
          title: `AI Strategy (${mode === "deep" ? "Deep" : "Fast"}) started`,
          body: `Analyzing ${batch.tasks.length} ${batch.tasks.length === 1 ? "task" : "tasks"} in the background…`,
          level: "info",
          timeout: 4000,
        });
      } catch (err) {
        notify({ title: "AI Strategy failed", body: String(err?.message ?? err).slice(0, 240), level: "error", timeout: 6000 });
      } finally {
        this.strategyStarting = false;
      }
      scx.notify();
    });
  }

  changeHistory(action, cx) {
    if (this.historyBusy) return;
    if (action === "cancel") {
      this.confirmHistoryDelete = false;
      cx.notify();
      return;
    }
    const archived = this.historyArchived;
    const targets = historySelection(this.batches, this.historyIds, archived);
    const ids = new Set(targets.map(b => b.id));
    if (!ids.size || ids.size !== this.historyIds.size) {
      this.historyIds.clear();
      this.confirmHistoryDelete = false;
      cx.notify();
      return;
    }
    if (action === "delete" && !this.confirmHistoryDelete) {
      this.confirmHistoryDelete = true;
      cx.notify();
      return;
    }
    this.historyBusy = true;
    this.confirmHistoryDelete = false;
    this.confirmDeleteBatchId = null;
    cx.notify();
    cx.spawn(async (scx) => {
      try {
        if (!this.demo) await updateHistory(ids, archived, action);
        if (action === "delete") this.batches = this.batches.filter(b => !ids.has(b.id));
        else for (const b of targets) {
          if (archived) unarchiveBatch(b);
          else archiveBatch(b);
        }
        if (ids.has(this.selectedId) && action !== "restore") {
          this.selectedId = this.pickFallbackBatchId();
          this.expandedTaskId = null;
          this.tab = "tasks";
          if (this.currentBatch()?.archived) this.showArchived = true;
        }
        const verb = { archive: "Archived", restore: "Restored", delete: "Deleted" }[action];
        notify({ title: verb + " " + ids.size + (ids.size === 1 ? " batch" : " batches"), level: "success", timeout: 3000 });
      } catch (error) {
        notify({ title: "Check batch history", body: String(error), level: "error", timeout: 6000 });
      } finally {
        this.historyIds.clear();
        this.historyBusy = false;
        await this.reload(scx);
        scx.notify();
      }
    });
  }

  openRerun(batch, cx, task = null) {
    cx.spawn(async (scx) => {
      try {
        const draft = rerunDraft(batch, nextBatchCode(this.batches), task);
        if (this.demo) this.batches.unshift(draft);
        else { await saveBatch(draft); await this.reload(scx); }
        this.selectedId = draft.id;
        this.expandedTaskId = null;
        this.tab = "tasks";
      } catch (e) {
        notify({ title: "Could not create rerun", body: String(e), level: "error" });
      }
      scx.notify();
    });
  }

  startBatch(batch, cx, mode = "deterministic") {
    const edited = this.flushExpandedInputs(cx, { persist: false });
    if (!batch || !batch.tasks.length) {
      notify({ title: "Add at least one task first", level: "warning", timeout: 3000 });
      return;
    }
    const gaps = strategyGaps(batch, buildRepoCatalog(), (spaces() ?? []).map((s) => s.id));
    if (gaps.length) {
      const first = batch.tasks.find((t) => t.id === gaps[0].taskId);
      this.tab = "tasks";
      this.expandedTaskId = first.id;
      this.loadTaskInputs(first);
      notify({ title: "Fill the execution strategy first", body: describeGaps(gaps), level: "warning", timeout: 6000 });
      if (edited) this.persist(batch, cx);
      cx.notify();
      return;
    }
    cx.spawn(async (scx) => {
      try {
        if (mode === "orchestrator") {
          await launchOrchestrator({ batch, cx: scx });
          notify({ title: `Orchestrator started for "${batch.title}"`, level: "success", timeout: 4000 });
        } else {
          batch.executionMode = "deterministic";
          batch.status = "running";
          batch.isStaging = false;
          batch.startedAt = batch.startedAt || new Date().toISOString();
          await saveBatch(batch);
          await tickSupervisor({ waitMs: (ms) => new Promise((r) => scx.timer.after(ms, r)) });
          notify({ title: `Started "${batch.title}"`, body: "Supervisor is dispatching tasks within concurrency limits.", level: "success", timeout: 4000 });
        }
        await this.reload(scx);
      } catch (e) {
        notify({ title: "Could not start batch", body: String(e?.message ?? e).slice(0, 240), level: "error", timeout: 6000 });
      }
      scx.notify();
    });
  }

  openOrchestrator(batch, cx) {
    if (this.demo || this.openingOrchestrator) return;
    this.openingOrchestrator = true;
    cx.spawn(async (scx) => {
      try {
        await reopenOrchestrator({ batchId: batch.id, cx: scx });
        await this.reload(scx);
        scx.notify();
        closeDialog();
      } catch (e) {
        notify({ title: "Could not open the Orchestrator", body: String(e?.message ?? e).slice(0, 240), level: "error", timeout: 6000 });
      } finally {
        this.openingOrchestrator = false;
      }
    });
  }

  // Note: Parameter is named `rcx` so no inner click callback can accidentally close over an expired render context.
  render(rcx) {
    if (kitOff()) return offView();
    const t = theme();

    if (this.part === "status") {
      const summary = shared(KEY_PILOT_STATUS) ?? { label: "Pilot", tone: "idle" };
      return renderStatusChip(t, summary, () => {
        if (summary?.priorityBatchId) {
          setShared(KEY_PILOT_FOCUS, { batchId: summary.priorityBatchId, at: Date.now() });
        }
        run("mod.open", { name: MOD });
      });
    }

    // Refresh when supervisor or another copy updates batches on disk, or when items wait in inbox.
    const rev = shared(KEY_PILOT_REV) ?? 0;
    const pendingInbox = Array.isArray(shared(KEY_PILOT_INBOX)) && shared(KEY_PILOT_INBOX).length > 0;
    if (!this.demo && !this.reloading && (rev !== this.seenRev || pendingInbox)) {
      this.seenRev = rev;
      rcx.timer.after(0, (tcx) => {
        tcx.spawn(async (scx) => { await this.reload(scx); });
      });
    }

    const batch = this.currentBatch();
    const stratRun = this.demoStrategy || getStrategyRun();
    const stratForBatch = stratRun && batch && stratRun.batchId === batch.id ? stratRun : null;
    const strategyRunning = this.strategyStarting || stratRun?.status === "running";
    const strategyMode = this.strategyStarting ? this.strategyStartingMode : (stratRun?.mode || "fast");
    const diffRows = stratForBatch?.status === "ready"
      ? computeStrategyDiff(batch, stratForBatch.changes ?? [])
      : [];

    this.followSkills(batch, rcx);

    const editorCtx = {
      repos: this.repos,
      machines: this.machines,
      accounts: this.accounts,
      spaces: spaces() ?? [],
      panes: panes() ?? [],
      getCommandInput: () => this.cmdInput,
      getBranchInput: () => this.branchInput,
      getModelInput: () => this.modelInput,
      getFallbackModelInput: () => this.fallbackModelInput,
      onOpenRepoPicker: (task, cx) => this.openRepoPicker(task, cx),
      onOpenBranchPicker: (task, target, cx) => this.openBranchPicker(task, target, cx),
      onOpenJiraDetail: (task) => this.openJiraDetail(batch, task),
      onOpenChecklist: (task) => this.openChecklist(task),
      renderSkillCheck: (task) => (this.skill?.taskId === task.id ? this.skill.check.render(t, skillUi(t)) : null),
      onMoveWave: (task, cx) => {
        const waves = [...(batch.waves ?? [])].sort((a, b) => a.index - b.index);
        if (waves.length < 2) return;
        const idx = waves.findIndex((w) => w.id === task.waveId);
        const next = waves[(idx + 1) % waves.length];
        task.waveId = next.id;
        lockField(task, "wave");
        this.persist(batch, cx);
      },
      onSetFallbackOverride: (task, profile, cx) => {
        task.agent.fallbackOverride = profile ? [profile] : null;
        if (this.expandedTaskId === task.id) {
          this.fallbackModelInput.set_value(String(profile?.model ?? ""));
        }
        lockField(task, "agent");
        this.persist(batch, cx);
      },
      onManualFallback: (task, cx) => {
        cx.spawn(async (scx) => {
          const next = nextFallbackProfile(task, shared("pilot.fallbackChain") || "[]");
          if (!next) {
            notify({ title: "No fallback profile remaining", body: "Configure pilot.fallbackChain in PowerMods Settings or set a per-task override.", level: "warning", timeout: 5000 });
            return;
          }
          const prevProfile = {
            provider: task.runtime.activeProvider || task.agent?.provider,
            model: task.runtime.activeModel || task.agent?.model,
            effort: task.runtime.activeEffort || task.agent?.effort,
          };
          try {
            const priorTabs = [...new Set([...(task.runtime.previousTabIds ?? []), ...(task.runtime.tabId ? [task.runtime.tabId] : [])])];
            task.runtime.previousTabIds = priorTabs;
            if (task.runtime?.terminalAddress) await hc(["kill", task.runtime.terminalAddress]).catch(() => {});
            const fb = await launchFallbackTab({ batch, task, profile: next.profile, reason: "manual fallback", previousProfile: prevProfile, waitMs: (ms) => new Promise((r) => scx.timer.after(ms, r)), excludeTabIds: priorTabs });
            if (fb?.previousTabIds?.length) task.runtime.previousTabIds = fb.previousTabIds;
            task.runtime.fallbackIndex = next.nextIndex;
            task.runtime.activeProvider = next.profile.provider;
            task.runtime.activeModel = next.profile.model;
            task.runtime.activeEffort = next.profile.effort;
            task.runtime.terminalAddress = fb?.pane?.terminal || "";
            task.runtime.tabId = fb?.pane?.tab || "";
            task.runtime.launchedAt = new Date().toISOString();
            task.runtime.lastError = "";
            task.runtime.fallbackEvents = [
              ...(task.runtime.fallbackEvents ?? []),
              { at: new Date().toISOString(), from: prevProfile, to: next.profile, reason: "manual fallback" },
            ];
            task.status = "running";
            await saveBatch(batch);
            notify({ title: `Switched to fallback ${next.profile.provider}`, level: "success", timeout: 4000 });
          } catch (e) {
            notify({ title: "Fallback launch failed", body: String(e?.message ?? e).slice(0, 220), level: "error", timeout: 6000 });
          }
          scx.notify();
        });
      },
      onPatchTask: (task, patch, cx) => {
        Object.assign(task, patch);
        if ("repoRemote" in patch || "repoPath" in patch) lockField(task, "repo");
        if ("machine" in patch) lockField(task, "machine");
        if ("worktree" in patch) lockField(task, "worktree");
        if ("agent" in patch) lockField(task, "agent");
        this.persist(batch, cx);
      },
      onToggleLock: (task, field, cx) => {
        if ((task.lockedFields ?? []).includes(field)) unlockField(task, field);
        else lockField(task, field);
        this.persist(batch, cx);
      },
      onSetKind: (task, kind, cx) => {
        const nextKind = kind === "qa" ? "qa" : "impl";
        task.kind = nextKind;
        lockField(task, "kind");
        if (nextKind === "qa" && task.source === "jira" && (!task.command.customized || task.command.preset !== "qa")) {
          task.command.preset = "qa";
          task.command.text = renderPresetCommand(
            "qa",
            { source: task.source, key: task.key, title: task.title, url: task.url },
            this.commandTemplates,
          );
          task.command.customized = false;
          task.worktree.branch = suggestBranch(task.source, task.key, task.title, "qa");
          if (this.expandedTaskId === task.id) {
            this.cmdInput.set_value(task.command.text);
            this.branchInput.set_value(task.worktree.branch);
          }
        } else if (nextKind === "impl" && task.command.preset === "qa") {
          const nextPreset = task.source === "jira" ? "sdd" : "work";
          task.command.preset = nextPreset;
          task.command.text = renderPresetCommand(
            nextPreset,
            { source: task.source, key: task.key, title: task.title, url: task.url },
            this.commandTemplates,
          );
          task.command.customized = false;
          task.worktree.branch = suggestBranch(task.source, task.key, task.title, nextPreset);
          if (this.expandedTaskId === task.id) {
            this.cmdInput.set_value(task.command.text);
            this.branchInput.set_value(task.worktree.branch);
          }
        }
        this.persist(batch, cx);
      },
      onPickPreset: (task, preset, cx) => {
        task.command.preset = preset;
        if (preset === "qa") task.kind = "qa";
        else if (preset === "sdd" || preset === "hotfix" || preset === "work") task.kind = "impl";
        lockField(task, "command");
        if (preset !== "custom") {
          task.command.text = renderPresetCommand(
            preset,
            { source: task.source, key: task.key, title: task.title, url: task.url },
            this.commandTemplates,
          );
          task.command.customized = false;
          if (preset === "hotfix" || preset === "qa" || preset === "plan" || preset === "investigate") {
            task.worktree.branch = suggestBranch(task.source, task.key, task.title, preset);
          }
          if (this.expandedTaskId === task.id) {
            this.cmdInput.set_value(task.command.text);
            this.branchInput.set_value(task.worktree.branch);
          }
        }
        this.persist(batch, cx);
      },
      onFocusTask: (task) => focusTarget({ address: task.runtime?.terminalAddress, spaceId: task.runtime?.spaceId }),
      onRetryTask: (task, cx) => {
        if (batch.status === "done" || task.status === "done") return this.openRerun(batch, cx, task);
        task.status = "pending";
        task.runtime.lastError = "";
        this.persist(batch, cx);
      },
      onCancelTask: (task, cx) => {
        cx.spawn(async (scx) => {
          if (task.runtime?.terminalAddress) await hc(["kill", task.runtime.terminalAddress]).catch(() => {});
          task.status = "cancelled";
          task.runtime.endedAt = new Date().toISOString();
          await saveBatch(batch);
          scx.notify();
        });
      },
    };

    const pickerTask = this.picker && batch ? (batch.tasks ?? []).find((tk) => tk.id === this.picker.taskId) : null;
    const modal = this.picker?.kind === "repo" && pickerTask
      ? renderRepoPickerModal(t, {
        picker: this.picker,
        repos: this.repos,
        query: this.repoSearchInput.value(),
        searchInput: this.repoSearchInput,
        onFilterMachine: (m, cx) => { this.picker.machineFilter = m; cx.notify(); },
        onClose: (cx) => this.closePicker(cx),
        onPick: (repo, cx) => {
          const pickedPath = repo.localPath || repo.machinePaths?.[repo.machine] || "";
          pickerTask.repoRemote = repo.repoRemote || "";
          pickerTask.repoPath = pickedPath;
          if (repo.machine) pickerTask.machine = repo.machine;
          lockField(pickerTask, "repo");
          this.closePicker(cx);
          this.persist(batch, cx);
        },
      })
      : this.picker?.kind === "branch" && pickerTask
        ? renderBranchPickerModal(t, {
          picker: this.picker,
          query: this.branchSearchInput.value(),
          searchInput: this.branchSearchInput,
          onSelectSource: (src, cx) => { this.picker.sourceTab = src; cx.notify(); },
          onRefresh: (cx) => {
            this.picker.loading = true;
            this.picker.error = "";
            cx.notify();
            this.fetchBranchesForPicker(pickerTask, cx);
          },
          onClose: (cx) => this.closePicker(cx),
          onPickAuto: (cx) => {
            pickerTask.worktree.baseBranch = "";
            lockField(pickerTask, "worktree");
            this.closePicker(cx);
            this.persist(batch, cx);
          },
          onPick: (b, cx) => {
            if (this.picker.target === "base") {
              pickerTask.worktree.baseBranch = b.remote ? `${b.remote}/${b.name}` : b.name;
            } else {
              pickerTask.worktree.branch = b.name;
              if (this.expandedTaskId === pickerTask.id) this.branchInput.set_value(b.name);
            }
            lockField(pickerTask, "worktree");
            this.closePicker(cx);
            this.persist(batch, cx);
          },
        })
        : this.picker?.kind === "jira" && batch
          ? renderJiraPickerModal(t, {
            picker: this.picker,
            query: this.jiraSearchInput.value(),
            searchInput: this.jiraSearchInput,
            existingKeys: new Set((batch.tasks ?? []).map((tk) => tk.dedupeKey).filter(Boolean)),
            onSelectTarget: (tg, cx) => {
              this.picker.targetId = tg.id;
              this.fetchJiraForPicker(cx, this.jiraSearchInput.value());
            },
            onSearch: (cx) => this.fetchJiraForPicker(cx, this.jiraSearchInput.value()),
            onRefresh: (cx) => this.fetchJiraForPicker(cx, this.jiraSearchInput.value()),
            onClose: (cx) => this.closePicker(cx),
            onPick: (item, cx) => {
              const dup = (batch.tasks ?? []).some((tk) => tk.dedupeKey && tk.dedupeKey === item.dedupeKey);
              if (dup) {
                notify({ title: "Already in batch", body: `${item.key} is already in "${batch.title}".`, level: "warning", timeout: 3000 });
                return;
              }
              addTaskToBatch(batch, item, {
                provider: String(shared("pilot.defaultProvider") || "claude"),
                model: String(shared("pilot.defaultModel") ?? "").trim(),
                effort: String(shared("pilot.defaultEffort") ?? "").trim(),
                preset: String(shared("pilot.defaultPreset") || "sdd"),
                ...this.commandTemplates,
              });
              notify({ title: `Added ${item.key} to "${batch.title}"`, level: "success", timeout: 2500 });
              this.persist(batch, cx);
            },
          })
          : null;

    if (this.historyIds.size && !this.historyBusy &&
        historySelection(this.batches, this.historyIds, this.historyArchived).length !== this.historyIds.size) {
      this.historyIds.clear();
      this.confirmHistoryDelete = false;
    }
    const sidebar = renderSidebar(t, {
      batches: this.batches,
      selectedId: this.selectedId,
      historyIds: this.historyIds,
      historyArchived: this.historyArchived,
      busy: this.historyBusy,
      confirming: this.confirmHistoryDelete,
      onMark: (items, cx) => {
        if (this.historyBusy) return;
        const archived = Boolean(items[0]?.archived);
        const current = archived === this.historyArchived ? this.historyIds : new Set();
        this.historyIds = items.length ? toggleHistorySelection(current, items) : new Set();
        this.historyArchived = archived;
        this.confirmHistoryDelete = false;
        this.confirmDeleteBatchId = null;
        cx.notify();
      },
      onHistory: (action, cx) => this.changeHistory(action, cx),
      showArchived: this.showArchived,
      onToggleArchived: (cx) => {
        if (this.historyBusy) return;
        if (this.historyArchived) this.historyIds.clear();
        this.confirmHistoryDelete = false;
        this.showArchived = !this.showArchived;
        cx.notify();
      },
      onSelect: (id, cx) => {
        this.flushExpandedInputs(cx, { persist: true });
        this.commitBatchTitle(cx);
        this.selectedId = id;
        this.expandedTaskId = null;
        this.editingBatchCode = false;
        this.confirmDeleteBatchId = null;
        this.picker = null;
        this.tab = "tasks";
        cx.notify();
      },
      onNewBatch: (cx) => {
        cx.spawn(async (scx) => {
          const b = createBatch({ code: nextBatchCode(this.batches), title: `Batch ${this.batches.length + 1}`, autoMergePr: shared("pilot.autoMergePr") === true, selfImprovement: shared("pilot.selfImprovement") === true });
          if (this.demo) this.batches.unshift(b);
          else { await saveBatch(b); await this.reload(scx); }
          this.selectedId = b.id;
          this.tab = "tasks";
          scx.notify();
        });
      },
      onSweep: (cx) => {
        cx.spawn(async (scx) => {
          const res = await sweepAllMerged();
          notify({
            title: "Sweep merged finished",
            body: `${res.summary.cleaned} removed (${res.summary.branchesDeleted} branches) · ${res.summary.skipped} skipped.`,
            level: res.summary.errors ? "warning" : "success",
            timeout: 6000,
          });
          await this.reload(scx);
        });
      },
    });

    const workspace = !batch
      ? v_flex().flex_1().items_center().justify_center().gap(10).p(24)
          .child(svg(`mods/${MOD}/pilot.svg`).size(28).text_color(t.dim))
          .child(div().text_size(14).font_medium().text_color(t.muted).child("No batches yet"))
          .child(div().text_size(12).text_color(t.dim).child("Select issues in Issues → Send to Pilot, or click New to create a batch."))
          .child(btn(t, "empty-new-batch", "New batch", (cx) => {
            cx.spawn(async (scx) => {
              const b = await ensureStagingBatch();
              await this.reload(scx);
              this.selectedId = b.id;
              scx.notify();
            });
          }, { kind: "primary", icon: "plus" }))
      : v_flex().flex_1().min_w(0).h_full().min_h(0)
          // Row 1: Batch ID, Title & view switch
          .child(h_flex().flex_none().min_w(0).px(14).py(10).gap(8).items_center().border_b_1().border_color(t.border)
            .when(!this.editingBatchCode, (e) => e.child(
              pill(t, batchCode(batch), t.accent, {
                id: "batch-code-pill",
                tip: "Batch identifier (used as [ID] prefix on agent tabs; auto-suggested by AI Strategy or click to edit)",
                onClick: (cx) => {
                  this.editingBatchCode = true;
                  this.batchCodeInput.set_value(batchCode(batch));
                  cx.timer.after(20, () => { try { this.batchCodeInput.focus(); } catch { /* ignore */ } });
                  cx.notify();
                },
              }),
            ))
            .when(this.editingBatchCode, (e) => e.child(
              this.headerInput(t, this.batchCodeInput, (cx) => this.commitBatchCode(cx), () => { this.editingBatchCode = false; }).w(96).text_size(11.5),
            ))
            .when(!this.editingBatchTitle, (e) => e
              .child(div().min_w(0).font_medium().text_size(15).truncate().child(batch.title))
              .child(iconBtn(t, "rename-batch", "pencil", (cx) => {
                this.editingBatchTitle = true;
                this.batchTitleInput.set_value(batch.title || "");
                cx.timer.after(20, () => { try { this.batchTitleInput.focus(); } catch { /* ignore */ } });
                cx.notify();
              }, { tip: "Rename the batch. AI Strategy suggests a title until you type one. An empty title gives it back to AI Strategy." })))
            .when(this.editingBatchTitle, (e) => e.child(
              this.headerInput(t, this.batchTitleInput, (cx) => this.commitBatchTitle(cx), () => { this.editingBatchTitle = false; }).w(320).text_size(13),
            ))
            .child(pill(t, batch.status, statusColor(batch.status, t)))
            .when(isBatchArchived(batch), (e) => e.child(pill(t, "archived", t.dim)))
            .child(div().flex_1())
            .child(pill(t, "Plan", this.tab === "tasks" ? t.accent : t.muted, { id: "tab-tasks", onClick: (cx) => { this.tab = "tasks"; cx.notify(); } }))
            .child(pill(t, "Report", this.tab === "report" ? t.accent : t.muted, { id: "tab-report", onClick: (cx) => { this.tab = "report"; cx.notify(); } }))
            .when(batch.status === "draft" && !batch.isStaging, (e) => e
              .child(iconBtn(t, "del-batch", "trash", (cx) => cx.spawn(async (scx) => {
                await deleteBatch(batch.id);
                this.selectedId = null;
                await this.reload(scx);
              }), { tip: "Delete draft batch", danger: true })))
            .child(iconBtn(t, "close-pilot", "close", closeDialog, { tip: "Close" })))
          // Row 2: Contextual Action bar
          .child(renderActionBar(t, batch, {
            strategyRunning,
            strategyMode,
            gaps: batch.status === "draft" ? strategyGaps(batch, this.repos, (spaces() ?? []).map((s) => s.id)) : [],
            confirmDelete: this.confirmDeleteBatchId === batch.id,
            onAiFast: (cx) => this.runStrategy(batch, "fast", cx),
            onAiDeep: (cx) => this.runStrategy(batch, "deep", cx),
            onOrchestrator: (cx) => this.startBatch(batch, cx, "orchestrator"),
            onOpenOrchestrator: (cx) => this.openOrchestrator(batch, cx),
            orchestratorReady: Boolean(batch.orchestrator?.sessionId || findOrchestratorTerminal(terminals() ?? [], batch.orchestrator)),
            onRunAgain: (cx) => this.openRerun(batch, cx),
            onStart: (cx) => this.startBatch(batch, cx, "deterministic"),
            onCleanMerged: (cx) => cx.spawn(async (scx) => {
              const res = await cleanupBatch(batch, { trigger: "manual" });
              notify({
                title: "Cleanup finished",
                body: `${res.summary.cleaned} removed · ${res.summary.skipped} skipped`,
                level: res.summary.errors ? "warning" : "success",
                timeout: 5000,
              });
              await this.reload(scx);
            }),
            onArchive: (cx) => {
              if (!archiveBatch(batch)) return;
              this.confirmDeleteBatchId = null;
              const nextId = this.pickFallbackBatchId(batch.id);
              const title = batch.title || batch.id;
              cx.spawn(async (scx) => {
                if (!this.demo) await saveBatch(batch);
                const fallback = this.batches.find((b) => b.id === nextId && !b.archived);
                if (fallback) {
                  this.selectedId = fallback.id;
                } else {
                  this.selectedId = batch.id;
                  this.showArchived = true;
                }
                notify({ title: `Archived "${title}"`, body: "Moved to Archived in the sidebar. Its report is still saved.", level: "success", timeout: 3500 });
                scx.notify();
              });
            },
            onUnarchive: (cx) => {
              if (!unarchiveBatch(batch)) return;
              this.confirmDeleteBatchId = null;
              const title = batch.title || batch.id;
              cx.spawn(async (scx) => {
                if (!this.demo) await saveBatch(batch);
                this.selectedId = batch.id;
                notify({ title: `Restored "${title}" to Done`, level: "success", timeout: 3000 });
                scx.notify();
              });
            },
            onRequestDelete: (cx) => {
              this.confirmDeleteBatchId = batch.id;
              cx.notify();
            },
            onCancelDelete: (cx) => {
              this.confirmDeleteBatchId = null;
              cx.notify();
            },
            onConfirmDelete: (cx) => {
              this.confirmDeleteBatchId = null;
              const title = batch.title || batch.id;
              const nextId = this.pickFallbackBatchId(batch.id);
              cx.spawn(async (scx) => {
                if (this.demo) {
                  this.batches = this.batches.filter((b) => b.id !== batch.id);
                  this.selectedId = nextId;
                } else {
                  await deleteBatch(batch.id);
                  this.selectedId = nextId;
                  await this.reload(scx);
                }
                notify({ title: `Deleted "${title}"`, level: "success", timeout: 3000 });
                scx.notify();
              });
            },
          }))
          // AI Strategy progress / diff / error banner
          .when(this.strategyStarting || Boolean(stratForBatch), (e) => e.child(
            renderStrategyBanner(t, stratForBatch, diffRows, {
              onCancel: (cx) => cx.spawn(async (scx) => { await cancelStrategyRun(); scx.notify(); }),
              onDiscard: (cx) => {
                if (this.demoStrategy) this.demoStrategy = null;
                else discardStrategyRun();
                cx.notify();
              },
              onApply: (cx) => {
                this.flushExpandedInputs(cx, { persist: false });
                applyChangesToBatch(batch, stratForBatch?.changes ?? [], { batchCode: stratForBatch?.batchCode || "", batchTitle: stratForBatch?.batchTitle || "" });
                if (this.expandedTaskId) {
                  const cur = (batch.tasks ?? []).find((tk) => tk.id === this.expandedTaskId);
                  if (cur) this.loadTaskInputs(cur);
                }
                if (this.demoStrategy) this.demoStrategy = null;
                else discardStrategyRun();
                this.persist(batch, cx);
              },
            }, { starting: this.strategyStarting, startingMode: this.strategyStartingMode }),
          ))
          // Body
          .when(this.tab === "report", (e) => e.child(renderReportView(t, batch, {
            onChangeView: (v, cx) => {
              this.reportView = v;
              cx.notify();
            },
            onToggleSource: (src, cx) => {
              this.reportMarkdownSource = Boolean(src);
              cx.notify();
            },
            onRegenerate: (cx) => cx.spawn(async (scx) => {
              const target = this.demo ? batch : ((await loadBatch(batch.id)) || batch);
              await generateBatchReport(target);
              await saveBatch(target);
              await startAiSummaryRun(target).catch(() => {});
              await saveBatch(target);
              if (!this.demo) await this.reload(scx);
              else scx.notify();
            }),
            onCopy: (cx) => {
              const md = formatReportMarkdown(currentReport(batch));
              cx.write_to_clipboard(md);
              notify({ title: "Report copied as Markdown", level: "success", timeout: 2500 });
            },
          }, { view: this.reportView, markdownSource: this.reportMarkdownSource })))
          .when(this.tab === "tasks", (e) => e.child(
            v_flex().id("pilot-waves").flex_1().min_w(0).min_h(0).p(14).gap(12).overflow_y_scrollbar()
              // Quick toolbar
              .child(h_flex().gap(8).items_center().flex_wrap()
                .child(btn(t, "add-from-jira", "Add from Jira", (cx) => this.openJiraPicker(cx), { kind: "primary", icon: "inbox" }))
                .child(btn(t, "add-task", "Add manual", (cx) => { this.addingTask = !this.addingTask; cx.notify(); }, { icon: "plus" }))
                .child(btn(t, "add-wave", "Add wave", (cx) => { addWaveToBatch(batch); this.persist(batch, cx); }, { icon: "layers" }))
                .child(pill(t, batch.autoMergePr ? "Auto-merge PR: ON" : "Auto-merge PR: OFF", batch.autoMergePr ? t.ansi2 : t.dim, {
                  id: "toggle-automerge",
                  tip: "Allow agents to auto-merge PRs when their worktree is dedicated or they are the last task sharing it",
                  onClick: (cx) => { batch.autoMergePr = !batch.autoMergePr; this.persist(batch, cx); },
                }))
                .when(batch.status === "draft" || batch.executionMode === "orchestrator", (e) => e.child(
                  pill(t, batch.selfImprovement ? "Self-improvement: ON" : "Self-improvement: OFF", batch.selfImprovement ? t.ansi2 : t.dim, {
                    id: "toggle-self-improvement",
                    tip: batch.status === "done"
                      ? "The Orchestrator reads this switch when the batch ends. To run the step now, ask the Orchestrator."
                      : "At the end of the batch, the Orchestrator looks for corrections and obstacles and proposes permanent rules for ORCHESTRATOR.md and WORKER.md. Only with Start with Orchestrator.",
                    onClick: batch.status === "done" ? null : (cx) => this.saveFields(batch, { selfImprovement: !batch.selfImprovement }, cx),
                  })))
                .child(div().flex_1())
                .child(div().text_size(11).text_color(t.dim).child(`${batchCounts(batch).total} ${batchCounts(batch).total === 1 ? "task" : "tasks"} · ${batch.waves.length} ${batch.waves.length === 1 ? "wave" : "waves"}`)))
              .when(this.addingTask, (e) => e.child(
                h_flex().gap(8).p(8).rounded(8).border_1().border_color(t.border).bg(t.surface).items_center()
                  .child(div().flex_1().px(6).py(3).rounded(5).border_1().border_color(t.input).bg(t.background).text_size(12)
                    .on_mouse_down("left", (_e, cx) => { try { this.newTaskInput.focus(); } catch { /* ignore */ } cx.stop_propagation(); })
                    .child(Input.new(this.newTaskInput)))
                  .child(btn(t, "add-task-confirm", "Add", (cx) => {
                    const title = this.newTaskInput.value().trim();
                    if (!title) return;
                    addTaskToBatch(batch, { source: "manual", title }, {
                      provider: String(shared("pilot.defaultProvider") || "claude"),
                      model: String(shared("pilot.defaultModel") ?? "").trim(),
                      effort: String(shared("pilot.defaultEffort") ?? "").trim(),
                    });
                    this.newTaskInput.set_value("");
                    this.addingTask = false;
                    this.persist(batch, cx);
                  }, { kind: "primary" }))
                  .child(btn(t, "add-task-cancel", "Cancel", (cx) => { this.addingTask = false; cx.notify(); })),
              ))
              .children([...(batch.waves ?? [])].sort((a, b) => a.index - b.index).map((wave) => {
                const waveTasks = (batch.tasks ?? []).filter((tk) => tk.waveId === wave.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
                const showResume = batch.status === "running" && wave.pauseAfter && !wave.gateApproved && isWaveComplete(batch, wave.id);
                return v_flex().min_w(0).p(10).gap(8).rounded(8).border_1().border_color(showResume ? t.ansi3 : t.border).bg(t.surface)
                  .child(h_flex().gap(8).items_center()
                    .child(div().text_size(12).font_medium().text_color(t.foreground).child(wave.title))
                    .child(div().text_size(11).text_color(t.dim).child(`${waveTasks.length} ${waveTasks.length === 1 ? "task" : "tasks"}`))
                    .child(div().flex_1())
                    .when(showResume, (e) => e.child(btn(t, `resume-${wave.id}`, "Resume wave", (cx) => {
                      wave.gateApproved = true;
                      cx.spawn(async (scx) => {
                        await saveBatch(batch);
                        await tickSupervisor({ waitMs: (ms) => new Promise((r) => scx.timer.after(ms, r)) });
                        await this.reload(scx);
                      });
                    }, { kind: "primary", icon: "play" })))
                    .child(pill(t, wave.pauseAfter ? "Pause after wave: ON" : "Pause after wave: OFF", wave.pauseAfter ? t.ansi3 : t.dim, {
                      id: `gate-${wave.id}`,
                      onClick: (cx) => { wave.pauseAfter = !wave.pauseAfter; this.persist(batch, cx); },
                    })))
                  .when(!waveTasks.length, (e) => e.child(div().px(6).py(4).text_size(11).text_color(t.dim).child("No tasks in this wave.")))
                  .children(waveTasks.map((task) => {
                    const expanded = this.expandedTaskId === task.id;
                    const jiraStatus = task.source === "jira" ? task.issueMeta?.status?.trim() : "";
                    const title = div().min_w(0).truncate().text_size(12).text_color(t.foreground).child(task.title);
                    const repoShort = task.repoRemote ? task.repoRemote.split("/").pop() : (task.repoPath ? task.repoPath.split("/").pop() : "");
                    return v_flex().min_w(0).px(10).py(8).rounded(6).border_1().border_color(expanded ? t.accent : t.border).bg(t.background)
                      .child(h_flex().id(`task-hdr-${task.id}`).min_w(0).gap(6).items_center().cursor_pointer()
                        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                        .on_click((_e, cx) => {
                          cx.stop_propagation();
                          this.flushExpandedInputs(cx, { persist: true });
                          if (expanded) {
                            this.expandedTaskId = null;
                          } else {
                            this.expandedTaskId = task.id;
                            this.loadTaskInputs(task);
                          }
                          cx.notify();
                        })
                        .child(svg(iconPath(expanded ? "chevron-down" : "chevron-right")).size(12).text_color(t.dim))
                        .child(pill(t, task.status, statusColor(task.status, t)))
                        .child(pill(t, taskKindLabel(task), task.kind === "qa" ? t.ansi5 : t.ansi6, {
                          tip: [task.issueMeta?.issueType, task.issueMeta?.status].filter(Boolean).join(" · ") || (task.kind === "qa" ? "QA task" : "Implementation task"),
                        }))
                        .when(Boolean(task.key), e => e.child(div().text_size(11).font_medium().text_color(t.accent).child(task.key)))
                        .child(jiraStatus
                          ? v_flex().flex_1().min_w(0).gap(3).items_start()
                            .child(title)
                            .child(pill(t, "Jira · " + jiraStatus, t.ansi4, {
                              tip: "Jira status at import: " + jiraStatus,
                            }).max_w(180).truncate())
                          : title.flex_1())
                        .child(pill(t, presetLabel(task.command?.preset), t.ansi4))
                        .child(repoShort ? pill(t, repoShort, t.muted) : pill(t, "Pick repo", t.ansi3, { tip: "Click to expand and select a repository" }))
                        .child(pill(t, task.worktree?.mode || "new", t.dim))
                        .when(Boolean(batch.autoMergePr) && task.kind !== "qa", (e) => {
                          const am = isTaskEligibleForAutoMerge(batch, task);
                          return e.child(am.eligible
                            ? pill(t, "auto-merge", t.ansi2, { tip: `Eligible for PR auto-merge (${am.reason})` })
                            : pill(t, "wait share", t.dim, { tip: `Will not auto-merge yet (${am.reason})` }));
                        })
                        .child(pill(t, task.agent?.provider || "claude", t.muted))
                        .when(task.source === "jira" && Boolean(task.key), (e) => e.child(iconBtn(t, `jira-detail-${task.id}`, "eye", () => {
                          this.openJiraDetail(batch, task);
                        }, { tip: "Open Jira issue details (edit fields & run actions)" })))
                        .when(isTaskEditable(task) || task.status === "cancelled", (e) => e.child(iconBtn(t, `rm-${task.id}`, "trash", (cx) => {
                          if (this.expandedTaskId === task.id) this.expandedTaskId = null;
                          removeTaskFromBatch(batch, task.id);
                          this.persist(batch, cx);
                        }, { tip: "Remove task", danger: true }))))
                      .when(expanded, (e) => e.child(renderTaskEditor(t, task, batch, editorCtx)));
                  }));
              })),
          ));

    const zoom = settings().zoom || 1;
    return h_flex().id("pilot-root").relative().size_full().min_h(0).bg(t.background).text_color(t.foreground)
      .track_focus(this.handle)
      .on_mouse_down("left", () => { try { this.handle.focus(); } catch { /* ignore */ } })
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          if (this.picker) {
            this.closePicker(cx);
          } else {
            closeDialog();
          }
          cx.stop_propagation();
        }
      })
      // The panels of a split are in window pixels, not in the zoomed pixels of the rest of the view.
      .child(h_resizable(this.splitId).size_full()
        .on_resize((sizes) => { if (Number.isFinite(sizes?.[0])) setShared(KEY_SIDEBAR_WIDTH, Math.round(sizes[0] / zoom)); })
        .child(resizable_panel().size(sidebarWidth() * zoom).size_range(SIDEBAR.min * zoom, SIDEBAR.max * zoom).child(sidebar))
        .child(resizable_panel().size_range(WORKSPACE_MIN * zoom).child(h_flex().size_full().min_w(0).min_h(0).child(workspace))))
      .when(Boolean(modal), (e) => e.child(modal));
  }
}

export default withDialog(Pilot, "pilot", { width: 1160, height: 780, minWidth: 760, minHeight: 420 });
