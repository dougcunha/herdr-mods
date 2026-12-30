import { withDialog, openOverlay } from "./resizable-dialog.js";
// PowerMods Core: shared services for the mods of the herdr-mods kit. The first service manages git
// worktrees: 1 root folder for every worktree, and 1 setup (files to copy, commands to run) for each new one.
// See DESIGN.md in the herdr-mods repository.
//
// Roles (props.part):
//   "status"   the status bar item ("ModsCore"). It keeps the core loaded, puts the API on globalThis and runs the queue.
//   "service"  the worktree queue only, with no view, for the companion window of PowerDock. The issue actions, the
//              reminders and the helper stay with the status copy of the main window.
//   "trust"    the dialog that asks before the commands of a repository's .herdr/worktree.json run.
//   "reminder" the dialog for setting, editing, snoozing, or completing an agent reminder.
//   (none)     the dialog (mod.open:powermods-core): the setup commands of the Settings.
// The last worktrees show in the Worktrees tab of the PowerMods dialog (mods-hub); a click on the status
// item opens that tab.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { theme, props, shared, setShared, closeOverlay, run, nextCommand, notify, settings } from "herdr";
import { register } from "./api.js";
import { STATE, pump, leave, jobs } from "./worktree.js";
import { pumpIssueActions, activeIssueActionCount } from "./issue-actions.js";
import {
  pumpReminders, dueReminders, scheduledReminders, openReminderDialog,
  completeReminder, resolveFocusedAgent, focusNextDue, agentLabel,
} from "./reminders.js";
import { initReminderDialog, renderReminderDialog } from "./reminder-dialog.js";
import { initAgentsDialog, renderAgentsDialog } from "./agents-dialog.js";
import { pumpDailyRecorder } from "./daily-recorder.js";
import { initDaemon, pumpDaemon, releaseDaemon, daemonTooltip } from "./daemon.js";
import { pumpBridge } from "./bridge.js";
import { KEY, rootSetting, filesSetting, globalCommands, migrateSettings } from "./paths.js";

const MOD = "powermods-core";
const ICON = "mods/powermods-core/core.svg";
const CLOCK_ICON = "mods/powermods-core/clock.svg";
const RUNNING = new Set(["git", "copy", "trust", "setup"]);
const STATE_TEXT = { git: "git worktree add", copy: "copying files", trust: "waiting for your answer", setup: "setup running", done: "done", failed: "failed" };

/**
 * Opens the Worktrees tab of the PowerMods dialog (mods-hub): it shows the jobs of the core. The tab
 * that the dialog opens on is the field `tab` of the shared key `mods-hub`. Without mods-hub, the
 * dialog of the core opens.
 */
function openWorktrees() {
  try {
    const hub = shared("mods-hub");
    setShared("mods-hub", { ...(hub && typeof hub === "object" ? hub : {}), tab: "worktrees" });
    run("mod.open", { name: "mods-hub" });
  } catch {
    run("mod.open", { name: MOD });
  }
}

class PowerModsCore extends View {
  init(given, cx) {
    // Read props once: props() in a later callback can answer for another copy.
    this.props = (given && Object.keys(given).length ? given : props()) || {};
    this.part = ["status", "service", "trust", "reminder", "agents"].includes(this.props.part) ? this.props.part : "dialog";
    register();
    this.handle = cx.focus_handle();

    if (this.part === "status") {
      this.copy = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      migrateSettings();
      pump(cx, this.copy);
      pumpBridge(cx, this.copy);
      pumpIssueActions(cx, this.copy);
      pumpReminders(cx);
      initDaemon(cx, this.copy);
      cx.timer.every(500, (cx) => { pump(cx, this.copy); pumpBridge(cx, this.copy); pumpIssueActions(cx, this.copy); pumpReminders(cx); pumpDailyRecorder(cx); pumpDaemon(cx, this.copy); });
      // `herdr-app do powermods-core.open` opens the dialog of the setup commands, `.worktrees` the
      // Worktrees tab of PowerMods, `.remind` / `.remind-done` act on the focused agent.
      cx.spawn(async () => {
        for (;;) {
          const c = await nextCommand();
          if (c === "open") run("mod.open", { name: MOD });
          if (c === "worktrees") openWorktrees();
          if (c === "agents") openOverlay({ kind: "dialog", mod: MOD, width: 700, height: 640, props: { part: "agents" } });
          if (c === "remind") {
            const target = resolveFocusedAgent();
            if (target) openReminderDialog(target);
            else notify({ title: "No focused agent", body: "Focus an agent pane first to set a reminder.", level: "info", timeout: 4000 });
          }
          if (c === "remind-done") {
            const target = resolveFocusedAgent();
            if (target && completeReminder(target.address)) {
              notify({ title: "Reminder completed", body: agentLabel(target), level: "success", timeout: 3000 });
            } else {
              notify({ title: "No active reminder", body: "The focused agent has no active reminder.", level: "info", timeout: 3000 });
            }
          }
        }
      });
      return;
    }
    if (this.part === "service") {
      this.copy = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      pump(cx, this.copy);
      cx.timer.every(500, (cx) => pump(cx, this.copy));
      return;
    }
    if (this.part === "reminder") {
      initReminderDialog(this, cx);
      return;
    }
    if (this.part === "agents") {
      initAgentsDialog(this, cx);
      return;
    }
    if (this.part === "trust") {
      this.job = STATE.jobs.get(this.props.job) ?? null;
      cx.timer.after(40, () => this.handle.focus());
      // Answered in another way, or the job is gone: the question closes.
      cx.timer.every(500, () => { if (!this.job || this.job.trust !== undefined || !STATE.jobs.has(this.job.id)) this.closeDialog(); });
      return;
    }
    this.commands = TextareaState.new({ value: globalCommands().join("\n"), rows: 8, placeholder: "npx skills add owner/repo --yes\nnpm install" });
    this.commands.on("change", (_e, cx) => { this.dirty = true; cx.notify(); });
    this.dirty = false;
    cx.timer.after(40, () => this.handle.focus());
  }

  /** A trust dialog closed without an answer (Esc, a click beside it): the commands do not run. */
  async close(cx) {
    if (this.part === "trust" && this.job && this.job.trust === undefined) this.job.trust = false;
    if (this.part === "service") leave(this.copy);
    if (this.part === "status") {
      leave(this.copy);
      await releaseDaemon(this.copy, cx);
    }
  }

  closeDialog() { const o = this.props.overlay ?? props()?.overlay; if (o) closeOverlay(o); }

  answer(yes) {
    if (this.job) this.job.trust = yes;
    this.closeDialog();
  }

  saveCommands(cx) {
    const lines = this.commands.value().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    setShared(KEY.run, lines.length ? lines : null);
    this.dirty = false;
    cx.notify();
  }

  render() {
    const t = theme();
    if (this.part === "status") return this.statusView(t);
    if (this.part === "service") return div();
    if (this.part === "trust") return this.trustView(t);
    if (this.part === "reminder") return renderReminderDialog(this, t);
    if (this.part === "agents") return renderAgentsDialog(this, t);
    return this.dialogView(t);
  }

  // ---- views ----------------------------------------------------------------------------------------

  statusView(t) {
    const running = jobs().filter((j) => RUNNING.has(j.state));
    const actRunning = activeIssueActionCount();
    const due = dueReminders();
    const sched = scheduledReminders();
    const totalRunning = running.length + actRunning;
    const failed = jobs().find((j) => j.state === "failed" && Date.now() - (j.ended ?? j.at) < 10 * 60000);
    const color = totalRunning ? t.working : failed ? t.blocked : t.dim;
    const alertColor = t.ansi3 || t.blocked;
    // "ModsCore", with the number of running setups / issue actions after it.
    const parts = [];
    if (running.length) parts.push(`${running.map((j) => `${j.branch ?? "?"} (${STATE_TEXT[j.state]})`).join(", ")}`);
    if (actRunning) parts.push(`${actRunning} issue ${actRunning === 1 ? "action" : "actions"} running`);
    if (due.length) parts.push(`${due.length} reminder${due.length === 1 ? "" : "s"} due`);
    if (sched.length) parts.push(`Scheduled reminders: ${sched.map((r) => r.note ? `${r.label} (${r.note})` : r.label).join(", ")}`);
    const baseTip = totalRunning ? `PowerMods Core: ${parts.join(" · ")}. Click to see the worktrees.`
      : failed ? `PowerMods Core: the setup of ${failed.branch ?? "a worktree"} failed. Click to see the worktrees.`
      : "PowerMods Core: worktrees, background issue actions, and agent reminders. Click to see worktrees.";
    const helperTip = daemonTooltip();
    const tip = `${!totalRunning && parts.length ? `${baseTip} (${parts.join(" · ")})` : baseTip} ${helperTip}`;
    const dueTip = `Reminders due: ${due.map((r) => (r.note ? `${r.label} — ${r.note}` : r.label)).join(", ")}. Click to focus.`;
    return h_flex().id("pmc-status").size_full().pr(8).gap(4).items_center().justify_end()
      .bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8)
      .when(due.length > 0, (row) => row.child(h_flex().id("pmc-reminders-due").h(20).px(6).gap(4).items_center().rounded(5).cursor_pointer()
        .bg(`${alertColor}24`)
        .text_color(alertColor)
        .hover((s) => s.bg(`${alertColor}3a`))
        .tooltip(dueTip)
        .on_click(() => focusNextDue())
        .child(svg(CLOCK_ICON).size(11.5).loop("opacity", { from: 0.45, to: 1, period: 1000 }))
        .child(div().font_medium().child(String(due.length)))))
      .child(h_flex().id("pmc-open").h(20).px(6).gap(5).items_center().rounded(5).cursor_pointer()
        .text_color(color)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(tip)
        .on_click(() => openWorktrees())
        .child(svg(ICON).size(12))
        .child(div().child("ModsCore"))
        .when(totalRunning > 0, (e) => e.child(div().font_medium().child(String(totalRunning)))));
  }

  trustView(t) {
    const info = this.job?.trustInfo;
    const keys = (e, cx) => { if (e.key === "escape") { this.answer(false); cx.stop_propagation(); } if (e.key === "enter") { this.answer(true); cx.stop_propagation(); } };
    const root = v_flex().id("pmc-trust").size_full().bg(t.popover).text_color(t.foreground).text_size(12.5)
      .track_focus(this.handle).on_key_down(keys);
    if (!info) {
      return root.p(16).gap(10).child(div().child("This question is no longer open."))
        .child(h_flex().child(this.button(t, "pmc-close", "Close", () => this.closeDialog())));
    }
    return root
      .child(v_flex().flex_none().gap(3).px(16).pt(14).pb(12).border_b_1().border_color(t.border)
        .child(h_flex().gap(10).items_center()
          .child(div().flex_1().min_w(0).font_medium().text_size(14).child("Run the setup commands of this repository?"))
          .child(this.closeButton(t, "pmc-trust-close", "Close: skip them", () => this.answer(false))))
        .child(div().text_size(11.5).text_color(t.muted).child(`${info.repo}${info.on ? ` on ${info.on}` : ""} · .herdr/worktree.json`)))
      .child(v_flex().id("pmc-trust-body").flex_1().min_h(0).overflow_y_scrollbar().px(16).py(12).gap(10)
        .child(div().text_color(t.muted).child("These commands come from the repository, so another person can have written them. They run in the new worktree with your account. Read them before you say yes."))
        .child(v_flex().gap(4).p(10).rounded(6).bg(t.surface).border_1().border_color(t.border).font_family("Menlo").text_size(11.5)
          .children(info.commands.map((c, i) => div().id(`pmc-cmd-${i}`).child(`$ ${c}`))))
        .child(div().text_size(11.5).text_color(t.dim).child("Yes: the core keeps your answer until this file changes. No: the worktree opens without these commands.")))
      .child(h_flex().flex_none().px(16).py(10).gap(8).items_center().border_t_1().border_color(t.border).bg(t.surface)
        .child(div().flex_1().text_size(11.5).text_color(t.dim).child("Enter runs · Esc skips"))
        .child(this.button(t, "pmc-no", "Skip them", () => this.answer(false)))
        .child(this.button(t, "pmc-yes", "Run them", () => this.answer(true), true)));
  }

  /**
   * The dialog of the setup commands. Its size follows the window (mod.json): the commands at the left and the
   * folders and the setup of a repository at the right, or all in 1 column in a narrow window.
   */
  dialogView(t) {
    const width = this.size?.width ?? 900, wide = width >= 760;
    const commands = this.commandsCard(t, wide), side = [this.foldersCard(t), this.repositoryCard(t)];
    return v_flex().id("pmc-dialog").size_full().bg(t.popover).text_color(t.foreground).text_size(12.5)
      .track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.closeDialog(); cx.stop_propagation(); } })
      // The size comes with the zoom of the app; w() and h() are without it.
      .on_size_change((size, cx) => {
        const width = Math.round(size.width / (settings().zoom || 1));
        if (width === this.size?.width) return;
        this.size = { width };
        cx.notify();
      })
      .child(h_flex().flex_none().gap(12).px(20).pt(16).pb(14).items_center().border_b_1().border_color(t.border)
        .child(this.tile(t, "core", 34))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().font_medium().text_size(15).child("PowerMods Core"))
          .child(div().truncate().text_size(12).text_color(t.dim).child("The setup of every new worktree")))
        .child(this.button(t, "pmc-worktrees", "Worktrees", () => this.openHub({ tab: "worktrees" }), false, "branch"))
        .child(this.button(t, "pmc-settings", "Settings", () => this.openHub({ tab: "settings", section: MOD }), false, "sliders"))
        .child(this.closeButton(t, "pmc-close-x", "Close (Esc)", () => this.closeDialog())))
      .child(wide
        ? h_flex().w_full().flex_1().min_h(0).p(20).gap(14).items_start()
          .child(commands)
          .child(v_flex().id("pmc-side").w(Math.round(width * 0.38)).flex_none().h_full().gap(14).overflow_y_scrollbar().children(side))
        : v_flex().id("pmc-setup").w_full().flex_1().min_h(0).p(16).gap(12).overflow_y_scrollbar().child(commands).children(side));
  }

  /** Closes this dialog and opens PowerMods (mods-hub) on a page. Commands that are not saved keep the dialog open. */
  openHub(patch) {
    if (this.dirty) {
      notify({ title: "Save the commands first", body: "The dialog closes when you open PowerMods.", level: "info", timeout: 4000 });
      return;
    }
    const hub = shared("mods-hub");
    this.closeDialog();
    // PowerMods can be open under this dialog. `mod.open` would close it: a new `goTo` makes it show the page.
    const open = Boolean(globalThis.modsHubDialog);
    // newsSeen: without it, PowerMods opens on What's new while an update has notes that nobody saw.
    setShared("mods-hub", { ...(hub && typeof hub === "object" ? hub : {}), newsSeen: hub?.remote, goTo: Date.now(), ...patch });
    if (!open) run("mod.open", { name: "mods-hub" });
  }

  /** A rounded square with an icon of this mod. */
  tile(t, name, size) {
    return div().size(size).flex_none().flex().items_center().justify_center().rounded(Math.round(size * 0.26)).bg(`${t.accent}1f`)
      .child(svg(`mods/${MOD}/${name}.svg`).size(Math.round(size * 0.5)).text_color(t.accent));
  }

  /** A card with an icon, a title and a hint. */
  card(t, icon, title, hint) {
    return v_flex().w_full().flex_none().p(14).gap(11).rounded(10).bg(t.background).border_1().border_color(t.border)
      .child(h_flex().w_full().flex_none().gap(11).items_center()
        .child(this.tile(t, icon, 30))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().font_medium().text_size(13).child(title))
          .child(div().text_size(11.5).text_color(t.dim).child(hint))));
  }

  commandsCard(t, wide) {
    const card = this.card(t, "terminal", "Commands for every new worktree", "1 command for each line. A line that starts with # is a comment.");
    return (wide ? card.w("auto").flex_1().min_w(0).h_full() : card)
      .child(div().w_full().when(wide, (e) => e.flex_1().min_h(0)).when(!wide, (e) => e.h(190))
        .px(10).py(8).rounded(8).border_1().border_color(this.dirty ? t.accent : t.input).bg(t.popover).font_family("Menlo").text_size(12)
        .child(Textarea.new(this.commands).size_full()))
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child("They run in a \"setup\" tab of the new space (PowerShell on Windows, sh elsewhere), before the commands of the repository."))
      .child(h_flex().flex_none().gap(10).items_center()
        .child(this.button(t, "pmc-save", this.dirty ? "Save" : "Saved", (cx) => this.saveCommands(cx), this.dirty))
        .when(this.dirty, (e) => e.child(div().text_size(11.5).text_color(t.ansi3).child("Not saved"))));
  }

  foldersCard(t) {
    const row = (label, value) => v_flex().w_full().gap(2)
      .child(div().text_size(11).text_color(t.dim).child(label))
      .child(div().w_full().text_size(12).text_color(t.muted).child(value));
    return this.card(t, "folder", "Folders", "Change them in Settings.")
      .child(row("Worktrees", `${rootSetting()}/<repository>/<branch>`))
      .child(row("Files for every worktree (this computer)", filesSetting()));
  }

  repositoryCard(t) {
    const row = (icon, name, text) => h_flex().w_full().gap(9).items_start()
      .child(div().pt(2).flex_none().child(svg(`mods/${MOD}/${icon}.svg`).size(13).text_color(t.dim)))
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.muted).child(`${name}: ${text}`));
    return this.card(t, "branch", "The setup of a repository", ".herdr/worktree.json")
      .child(div().w_full().p(10).rounded(8).bg(t.popover).border_1().border_color(t.border).font_family("Menlo").text_size(11.5).text_color(t.muted)
        .child('{\n  "copy": [".env"],\n  "run": ["npm install"],\n  "runWindows": ["npm install"]\n}'))
      .child(row("copy", "copy", "git-ignored files of the main checkout (globs). .worktreeinclude works too."))
      .child(row("terminal", "run", "its commands. The core asks you before they run, and again when the file changes."));
  }

  /** The × at the right end of the title row of a dialog (the same look as the title row of the dock's dialogs). */
  closeButton(t, id, tooltip, onClick) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(8).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(tooltip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); })
      .child(svg("mods/powermods-core/close.svg").size(13).text_color(t.muted));
  }

  button(t, id, text, onClick, primary = false, icon = "") {
    return h_flex().id(id).h(28).px(11).gap(7).flex_none().items_center().rounded(7).cursor_pointer().text_size(12)
      .when(primary, (e) => e.bg(t.solid).text_color(t.solid_foreground))
      .when(!primary, (e) => e.border_1().border_color(t.border).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => onClick(cx))
      .when(Boolean(icon), (e) => e.child(svg(`mods/${MOD}/${icon}.svg`).size(13).text_color(t.muted)))
      .child(text);
  }
}

export default withDialog(PowerModsCore, "powermods-core", { width: 0.66, height: 0.76 });
