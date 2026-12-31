import { withDialog } from "./resizable-dialog.js";
// PowerMods (mods-hub): the central dialog of the Herdr mods of
// https://github.com/dougcunha/herdr-mods.
//
// In the status row of a layout, it compares the version of SETUP-PROMPT.md
// on GitHub with the version of the last run of the prompt on this machine
// (data/herdr-mods-setup.json). When GitHub has a newer version, it shows an
// "Update mods" button and posts 1 toast. The button (or `mod.open`) opens
// this mod as a dialog with 5 pages (its size follows the window; see shell.js): Mods (the installed mods, where
// they come from, errors, local changes, a switch and, for the mods of other people, a newer version on GitHub and
// Uninstall), Settings, Worktrees (the last worktrees of PowerMods Core; only
// while the core runs), What's new (whats-new/<version>.md) and Update (the person
// chooses an agent, and the mod starts it in a new space with the prompt of
// SETUP-PROMPT.md, or with its section for 1 third-party mod).

import { View, div, svg } from "gpui-kit";
import { h_flex, InputState } from "gpui-base";
import { theme, props, run, notify, closeOverlay, knownAgents, panes, appHome, nextCommand, pickFolder, exec, window, settings, home, shared, readTextFile } from "herdr";
import { loadEnvNames } from "./checks.js";
import { loadPlugins } from "./plugins.js";
import { tint } from "./ui.js";
import { actionOf, chordOf, bindKey } from "./keys.js";
import { optionsOf, readField, writeField, sameFolder, normFolder, parseRepoSlug } from "./fields.js";
import {
  MOD, REPO, CHECK_EVERY, icon, channel, stateMatchesChannel, buildUpdateTask,
  download, downloadNotes, downloadNotesIndex, downloadReadme, noteVersions, compareVersions, canReturnToStable, installedVersion, readRecord,
  writePrompt, state, setState, updateAvailable,
} from "./setup.js";
import { scanMods, checkChanges, checkThird, thirdStatus, installedThird } from "./mods.js";
import { canTurnOff, offList, references, setOn, uninstall } from "./onoff.js";
import { renderWorktrees, coreLoaded } from "./worktrees.js";
import { agentStart } from "./core.js";
import { glyph } from "./icons.js";
import { frame, shell } from "./shell.js";
import { modsSubtitle, renderMods } from "./view-mods.js";
import { renderSettings } from "./view-settings.js";
import { renderNews, renderReadme, renderUpdate } from "./view-pages.js";

/** Opens a web page in the browser of this computer. */
function openUrl(url) {
  const platform = window()?.platform;
  const [cmd, args] = platform === "windows" ? ["explorer", [url]] : platform === "macos" ? ["open", [url]] : ["xdg-open", [url]];
  exec(cmd, args).catch(() => null);
}

/** The pages: the key, the name and the icon (of icons/). */
const TABS = [["mods", "Mods", "puzzle"], ["settings", "Settings", "sliders"], ["worktrees", "Worktrees", "branch"], ["news", "What's new", "sparkles"], ["update", "Update", "download"]];
/** The tabs that the dialog shows now: Worktrees only while PowerMods Core runs. */
const shownTabs = () => TABS.filter(([k]) => k !== "worktrees" || coreLoaded());
/** The mod whose `settings` make the "Kit" section: the settings of the whole kit. */
const KIT_SECTION = MOD;

/** How often a copy reads the local record again (the agent writes it at the end of a run). */
const READ_EVERY = 60 * 1000;

const errorText = (e) => String(e?.message ?? e);

class ModsUpdate extends View {
  init(_props, cx) {
    this.dialog = !!props()?.overlay;
    this.local = null; // the version of the last run here; null until read
    this.checking = false;
    this.checkingChannel = null;
    this.seenChannel = channel();
    if (this.dialog) return this.initDialog(cx);

    cx.timer.every(READ_EVERY, (cx) => {
      if (window()?.visible === false) { this.readDue = true; return; }
      this.readLocal(cx);
    });
    cx.timer.every(10 * 60 * 1000, (cx) => {
      if (window()?.visible === false) { this.checkDue = true; return; }
      this.check(cx, false);
    });
    this.readLocal(cx);
    this.check(cx, false);
    // `herdr-app do mods-hub.check` (or a key bound to it) checks GitHub now. `mods-hub.off-<mod>` and
    // `mods-hub.on-<mod>` turn a mod off and on, as its switch in the Mods tab does.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand());
        if (c === "check") {
          this.readLocal(cx);
          this.check(cx, true);
        }
        // `mods-hub.open-<tab>` (mods, settings, worktrees, news, update) opens the dialog on that tab.
        const tab = c.match(/^open-(.+)$/)?.[1];
        if (tab && TABS.some(([k]) => k === tab)) {
          setState({ tab, newsSeen: state().remote });
          run("mod.open", { name: MOD });
        }
        const turn = c.match(/^(on|off)-(.+)$/);
        if (turn) {
          const mods = await scanMods(await readRecord()).catch(() => []);
          const m = mods.find((x) => x.name === turn[2]);
          if (m && canTurnOff(m)) await setOn(m, turn[1] === "on", mods).catch((e) => notify({ title: `Could not turn ${turn[2]} ${turn[1]}`, body: errorText(e), level: "error" }));
          else notify({ title: "PowerMods", body: `${turn[2]} is not a mod that can be turned off.`, level: "error" });
        }
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Data

  readLocal(cx) {
    cx.spawn(async (cx) => {
      this.local = await installedVersion();
      this.record = await readRecord();
      this.thirdNames = await installedThird().catch(() => []);
      this.announce();
      cx.notify();
    });
  }

  /** Asks GitHub for the last commit of the installed third-party mods (once a day, or `force`). */
  checkThirdParty(cx, force) {
    cx.spawn(async (cx) => {
      const names = this.thirdNames ?? await installedThird().catch(() => []);
      this.thirdNames = names;
      if (await checkThird(names, force).catch(() => false)) cx.notify();
    });
  }

  /** The installed third-party mods that GitHub has a newer version of. A mod that is off does not count. */
  thirdUpdates() {
    const off = offList();
    return (this.thirdNames ?? []).filter((n) => !off.includes(n) && thirdStatus(n, this.record) === "update");
  }

  /** Downloads SETUP-PROMPT.md when the last check is old (or `force`). */
  check(cx, force) {
    this.checkThirdParty(cx, force);
    const ch = channel();
    const s = state();
    const staleChannel = !stateMatchesChannel(s, ch);
    if (this.checking && this.checkingChannel === ch) return;
    if (!force && !staleChannel) {
      if (Date.now() - (s.checkedAt ?? 0) < CHECK_EVERY) return;
      if (Date.now() - (s.startedAt ?? 0) < 5000) return;
    }
    if (staleChannel) {
      // Clear channel-scoped state immediately so numbers from the previous branch never flash.
      setState({ channel: ch, remote: null, checkedAt: 0, startedAt: Date.now(), error: null, skipped: null, notified: null, newsSeen: null });
      if (this.dialog) this.clearNotes();
    } else {
      setState({ channel: ch, startedAt: Date.now() });
      // In the dialog, a forced check also downloads the release notes again.
      if (this.dialog && force) this.clearNotes();
    }
    this.checking = true;
    this.checkingChannel = ch;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const { version } = await download(ch);
        if (channel() !== ch) {
          if (this.checkingChannel === ch) { this.checking = false; this.checkingChannel = null; cx.notify(); }
          return;
        }
        setState({ channel: ch, remote: version, checkedAt: Date.now(), startedAt: 0, error: null });
      } catch (e) {
        if (channel() !== ch) {
          if (this.checkingChannel === ch) { this.checking = false; this.checkingChannel = null; cx.notify(); }
          return;
        }
        // Keep the last version that we know for this channel.
        setState({ channel: ch, checkedAt: Date.now(), startedAt: 0, error: errorText(e) });
      }
      if (this.checkingChannel === ch) { this.checking = false; this.checkingChannel = null; }
      this.announce();
      if (this.dialog) this.loadNotes(cx);
      cx.notify();
    });
  }

  clearNotes() {
    this.notes.clear();
    this.notesIndex = null;
  }

  /** Downloads the release notes that the "What's new" tab shows and that are not loaded yet. */
  loadNotes(cx) {
    const ch = channel();
    const s = state();
    if (this.local == null || s.remote == null || !stateMatchesChannel(s, ch)) return;
    // The list of versions is read again for each new version on GitHub.
    const key = `${ch} ${s.remote}`;
    if (this.notesIndex?.key !== key) {
      if (this.indexLoading === key) return;
      this.indexLoading = key;
      cx.spawn(async (cx) => {
        const list = await downloadNotesIndex(ch);
        if (this.indexLoading !== key) return;
        this.indexLoading = null;
        this.notesIndex = { key, list };
        this.loadNotes(cx);
        cx.notify();
      });
      return;
    }
    const wanted = noteVersions(this.local, s.remote, this.notesIndex.list).filter((n) => !this.notes.has(n));
    if (!wanted.length) return;
    for (const n of wanted) this.notes.set(n, { loading: true });
    cx.notify();
    cx.spawn(async (cx) => {
      await Promise.all(wanted.map(async (n) => {
        try {
          const text = await downloadNotes(n, ch);
          if (channel() === ch) this.notes.set(n, { text });
        } catch (e) {
          if (channel() === ch) this.notes.set(n, { error: errorText(e) });
        }
      }));
      cx.notify();
    });
  }

  /** Posts 1 toast for each new version. Only the status copies do it. */
  announce() {
    const ch = channel();
    if (this.dialog || this.local == null || !updateAvailable(this.local, ch)) return;
    const { remote, notified } = state();
    if (notified === remote) return;
    setState({ notified: remote });
    notify({
      title: ch === "main" ? "Herdr mods update" : `Herdr mods update (${ch})`,
      body: ch === "main"
        ? `Version ${remote} is available. Click to update.`
        : `Beta version ${remote} is available. Click to update.`,
      level: "info",
      icon: icon("update"),
      timeout: 15000,
      action: { name: "mod.open", args: { name: MOD } },
    });
  }

  // ---------------------------------------------------------------------------
  // Dialog

  initDialog(cx) {
    // The dialog of PowerMods Core reads it. While it is set, that dialog writes `goTo` to the shared state in place of
    // a `mod.open`, which closes a dialog that is open.
    globalThis.modsHubDialog = props()?.overlay ?? null;
    this.goTo = state().goTo;
    this.agents = null; // installed agents; null until known
    this.busy = null; // the key of the agent that starts
    this.launchError = null;
    this.tab = null; // "mods", "news" or "update"; set when the local version is known
    this.notes = new Map(); // version -> { loading } | { text } (null text: no file) | { error }
    this.notesIndex = null; // { key: "<channel> <version on GitHub>", list }: the versions that have notes
    this.indexLoading = null; // the key of the list that loads now
    // Mods tab
    this.mods = null; // scanMods() result; null until read
    this.record = null; // the setup record
    this.changes = new Map(); // mod name -> checkChanges() result (null: nothing to compare)
    this.filter = "kit";
    this.openMod = null; // the name of the chosen mod
    this.modBusy = null; // the name of the mod that turns on or off, or that goes away
    this.confirm = null; // { name, refs }: the question before an uninstall; refs null: still counting
    this.modQuery = ""; // the text of the search field, in lower case
    this.modSearch = InputState.new({ placeholder: "Search all mods" });
    this.modSearch.on("change", (_e, cx) => { this.modQuery = this.modSearch.value().trim().toLowerCase(); this.confirm = null; cx.notify(); });
    this.size = null; // the size of the dialog, at zoom 1
    this.openJob = null; // Worktrees tab: the id of the expanded row
    this.readme = null; // { app, name, loading } | { app, name, text } | { app, name, error }
    // Settings tab
    this.capture = null; // { id, action }: a key field that waits for the new keys
    this.keyAsk = null; // { action, chord, other }: the new keys run another action now
    this.keyError = null;
    this.inputs = new Map(); // field id -> InputState of a text field
    this.cloneBusy = null; // field/row key while cloning a Catalog into the home cache
    this.query = ""; // the text of the filter field, in lower case
    this.search = InputState.new({ placeholder: "Filter the settings of all mods" });
    this.search.on("change", (_e, cx) => { this.query = this.search.value().trim().toLowerCase(); cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(40, () => this.handle.focus());
    this.loadMods(cx);
    // The Worktrees tab shows times ("40 s ago"): draw it again every second.
    cx.timer.every(1000, (cx) => { if (this.shownTab() === "worktrees" && window()?.visible !== false) cx.notify(); });
    cx.spawn(async (cx) => {
      this.local = await installedVersion();
      this.tab = this.startTab();
      if (this.tab === "news") setState({ newsSeen: state().remote });
      this.loadNotes(cx);
      cx.notify();
      try {
        this.agents = (await knownAgents()).filter((a) => a.installed && a.run?.length);
      } catch (e) {
        this.agents = [];
        this.launchError = errorText(e);
      }
      cx.notify();
    });
    // The dialog shows the newest state: check again if the last check is older than 5 minutes.
    if (Date.now() - (state().checkedAt ?? 0) > 5 * 60 * 1000) this.check(cx, true);
  }

  close() {
    if (this.dialog) globalThis.modsHubDialog = null;
    if (props()?.overlay) closeOverlay(props().overlay);
  }

  launch(agent, cx) {
    if (this.busy) return;
    this.busy = agent.key;
    this.launchError = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let path;
      let version;
      const ch = channel();
      try {
        const setup = await download(ch);
        if (!setup.prompt) throw new Error("SETUP-PROMPT.md has no prompt-start and prompt-end markers");
        version = setup.version;
        setState({ channel: ch, remote: version, checkedAt: Date.now(), startedAt: 0, error: null });
        path = await writePrompt(setup.prompt);
      } catch (e) {
        this.busy = null;
        this.launchError = errorText(e);
        cx.notify();
        return;
      }
      // The task is 1 short line: the prompt has many lines, quotes and `$`,
      // which a shell or a terminal can change. The agent reads the file.
      // A third-party mod: the agent does only the section of the prompt for 1 mod.
      const third = this.thirdUpdate;
      const from = !third && canReturnToStable(version, this.local ?? 0, ch) ? this.local : null;
      const task = buildUpdateTask({ path, version, repo: REPO, channel: ch, third, from });
      const spaceName = third ? `Update ${third}` : ch === "main" ? "Mods update" : `Mods update (${ch})`;
      const before = new Set(panes().map((p) => p.terminal).filter(Boolean));
      try {
        // It starts in ~/.config/herdr-app: the AGENTS.md of the Herdr app is there.
        run("space.new", { name: spaceName, folder: appHome(), machine: "", ...agentStart(agent.run, task) });
      } catch (e) {
        this.busy = null;
        this.launchError = errorText(e);
        cx.notify();
        return;
      }
      // Focus the new terminal, so every layout shows it (the kanban layout
      // follows the focused pane, not the selected space).
      let tries = 0;
      const focusNew = (cx) => {
        const fresh = panes().find((p) => p.terminal && !before.has(p.terminal));
        if (fresh) run("pane.focus", { terminal: fresh.terminal });
        if (fresh || ++tries >= 20) return this.close();
        cx.timer.after(100, focusNew);
      };
      focusNew(cx);
    });
  }

  skip(cx) {
    setState({ skipped: state().remote });
    cx.notify();
  }

  /**
   * The first tab: What's new when an update is available and the dialog did
   * not show its notes yet, else the last tab that the person clicked, else Mods.
   */
  startTab() {
    const s = state();
    if (this.local != null && updateAvailable(this.local) && s.newsSeen !== s.remote) return "news";
    return shownTabs().some(([k]) => k === s.tab) ? s.tab : "mods";
  }

  /** The tab that the dialog shows. */
  shownTab() {
    const tab = this.tab ?? "mods";
    return shownTabs().some(([k]) => k === tab) ? tab : "mods";
  }

  /** Reads the mods folder and the record, then checks the kit mods for local changes. */
  loadMods(cx) {
    this.mods = null;
    this.changes.clear();
    cx.notify();
    cx.spawn(async (cx) => {
      this.record = await readRecord();
      try {
        this.mods = await scanMods(this.record);
      } catch (e) {
        this.mods = [];
        this.modsError = errorText(e);
      }
      this.thirdNames = this.mods.filter((m) => m.origin === "third").map((m) => m.name);
      // If the host refuses the state in a task, a click on the tab or on a section makes it.
      try { this.prepareInputs(); } catch (e) { console.log(`mods-hub: text fields wait for a click (${errorText(e)})`); }
      // Open on the third-party list when one of them has an update (and the kit has none).
      if (this.filter === "kit" && !this.filterSet && this.thirdUpdates().length && !updateAvailable(this.local ?? 0)) this.filter = "third";
      cx.notify();
      loadEnvNames(this.sections().flatMap((s) => s.fields)).then(() => cx.notify()).catch(() => null);
      this.checkThirdParty(cx, false);
      const files = this.record?.files ?? {}, third = this.record?.third ?? {};
      for (const m of this.mods.filter((m) => m.origin === "kit" || m.origin === "third")) {
        const recorded = m.origin === "kit" ? files[m.name] : third[m.name]?.files;
        this.changes.set(m.name, await checkChanges(m.name, recorded).catch(() => null));
        cx.notify();
      }
    });
  }

  /** Opens the Update tab to update third-party mod `name` with an agent. */
  askThirdUpdate(name, cx) {
    this.thirdUpdate = name;
    this.selectTab("update", cx);
  }

  openUrl(url) { openUrl(url); }

  chooseMod(name, cx) {
    if (this.openMod !== name) this.confirm = null;
    this.openMod = name;
    cx.notify();
  }

  chooseOrigin(key, cx) {
    this.filter = key;
    this.filterSet = true;
    this.openMod = null;
    this.confirm = null;
    this.clearModSearch(cx);
  }

  clearModSearch(cx) {
    if (this.modQuery) this.modSearch.set_value("");
    this.modQuery = "";
    cx.notify();
  }

  clearFilter(cx) {
    this.search.set_value("");
    this.query = "";
    cx.notify();
  }

  /** Opens the Settings page on the section of mod `name`. */
  openSettings(name, cx) {
    this.selectTab("settings", cx);
    this.selectSection(name, cx);
  }

  /** Turns mod `m` on or off (see onoff.js). */
  turn(m, on, cx) {
    if (this.modBusy) return;
    this.modBusy = m.name;
    this.confirm = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await setOn(m, on, this.mods); }
      catch (e) { notify({ title: `Could not turn ${m.title || m.name} ${on ? "on" : "off"}`, body: errorText(e), level: "error" }); }
      this.modBusy = null;
      cx.notify();
    });
  }

  /** Shows the question before an uninstall, and counts what goes away with the mod. */
  askUninstall(m, cx) {
    const ask = this.confirm = { name: m.name, refs: null };
    this.openMod = m.name;
    cx.notify();
    cx.spawn(async (cx) => {
      ask.refs = await references(m, this.mods).catch(() => ({ panel: 0, key: 0, block: 0 }));
      cx.notify();
    });
  }

  /** Uninstalls mod `m`: its folder moves to backups/ (see onoff.js). */
  uninstall(m, cx) {
    if (this.modBusy) return;
    this.modBusy = m.name;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const backup = await uninstall(m, this.mods);
        this.openMod = null;
        // The status item reads the installed third-party mods again.
        setState({ modsChanged: Date.now() });
        notify({ title: `${m.title || m.name} is uninstalled`, body: `Its files are in ${backup}.`, level: "success", timeout: 12000 });
      } catch (e) {
        notify({ title: `Could not uninstall ${m.title || m.name}`, body: errorText(e), level: "error", timeout: 12000 });
      }
      this.modBusy = null;
      this.confirm = null;
      this.loadMods(cx);
    });
  }

  /** Shows the README of an app folder, downloaded from GitHub. */
  showReadme(mod, cx) {
    const app = mod.app;
    const ch = channel();
    this.readme = { app, name: mod.name, loading: true };
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const text = await downloadReadme(app, ch);
        if (channel() === ch && this.readme?.app === app) this.readme = { app, name: mod.name, text: text ?? "*This folder has no README.md on GitHub.*" };
      } catch (e) {
        if (channel() === ch && this.readme?.app === app) this.readme = { app, name: mod.name, error: errorText(e) };
      }
      cx.notify();
    });
  }

  selectTab(key, cx) {
    this.tab = key;
    this.readme = null;
    this.capture = null;
    this.keyAsk = null;
    this.confirm = null;
    setState({ tab: key });
    if (key === "settings") this.prepareInputs();
    if (key === "news") this.loadNotes(cx);
    cx.notify();
  }

  // ---------------------------------------------------------------------------
  // Settings

  /** The sections of the Settings tab: "Kit" (the settings of mods-hub), then each kit mod with settings. */
  sections() {
    const kit = (this.mods ?? []).filter((m) => m.origin === "kit" && m.settings.length);
    const own = kit.find((m) => m.name === KIT_SECTION);
    return [
      ...(own ? [{ id: KIT_SECTION, label: "Kit", icon: glyph("package"), fields: own.settings, credit: own.credit }] : []),
      ...kit.filter((m) => m.name !== KIT_SECTION).map((m) => ({ id: m.name, label: m.title || m.name, icon: m.icon, fields: m.settings, credit: m.credit })),
    ];
  }

  /** The section that the tab shows: the saved one (`section`), else the first. */
  shownSection(list) {
    return list.find((s) => s.id === state().section) ?? list[0] ?? null;
  }

  selectSection(id, cx) {
    this.capture = null;
    this.keyAsk = null;
    // A click on a section while the filter is on shows the whole section.
    if (this.query) this.clearFilter(cx);
    setState({ section: id });
    this.prepareInputs();
    this.sections().find((s) => s.id === id)?.fields.forEach((f, i) => { if (f.type === "plugin-list") loadPlugins(this, this.fieldId(id, f, i), f, cx); });
    cx.notify();
  }

  /**
   * The sections with the fields that match the filter text, or null when the filter is empty.
   * Each word must be in the label, the hint, the option names or the name of the section.
   * Each field keeps its index `i`: its id (fieldId) must not change.
   */
  filtered(list) {
    const words = this.query.split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    return list.map((s) => ({
      ...s,
      found: s.fields.map((f, i) => ({ f, i })).filter(({ f }) => {
        const text = [s.label, s.id, f.group, f.label, f.hint, f.button, f.placeholder, ...optionsOf(f).map((o) => o.label ?? o.value)]
          .filter((x) => x != null).join(" ").toLowerCase();
        return words.every((w) => text.includes(w));
      }),
    })).filter((s) => s.found.length);
  }

  /** The id of the control of 1 field. fieldRow uses the same id. */
  fieldId(section, f, i) {
    return `mh-${section}-${f.id ?? i}`;
  }

  /**
   * Creates the InputState of each text field that has none yet. InputState.new() cannot run in
   * render, so call this from init, an event handler or a task, before the Settings tab shows.
   */
  prepareInputs() {
    for (const s of this.sections()) {
      s.fields.forEach((f, i) => {
        if (!["text", "folder-map", "plugin-list"].includes(f.type)) return;
        const id = this.fieldId(s.id, f, i);
        if (this.inputs.has(id)) return;
        // The field of a folder-map holds the name of the next row: "Add folder…" reads it.
        const input = InputState.new({ placeholder: f.placeholder ?? "", value: f.type === "text" ? String(readField(f) ?? "") : "" });
        if (f.type === "text") input.on("change", () => writeField(f, input.value()));
        this.inputs.set(id, input);
      });
    }
  }

  cacheRootFor(f) {
    const primary = String(shared("power-dock.primaryAppHome") || appHome()).replace(/\\/g, "/").replace(/\/+$/, "");
    return `${primary}/cache/${f.cacheSubdir || "skill-bundles"}`;
  }

  /** Clones a GitHub Catalog into `cacheRoot/<slug>` unless it is already there. Never touches existing custom folders. */
  async cloneToCache(slug, cacheRoot, gitUrl = "") {
    const dir = `${cacheRoot}/${slug}`;
    if ((await readTextFile(`${dir}/bundles.yaml`).catch(() => null)) !== null) return { dir, already: true };
    const head = await exec("git", ["-C", dir, "rev-parse", "--git-dir"], { timeout: 15000 }).catch(() => ({ code: -1 }));
    if (head.code === 0) return { error: `${dir} is already a Git clone without bundles.yaml. Is ${slug} a Catalog?` };
    const useGh = !gitUrl && (await exec("gh", ["auth", "status"], { timeout: 15000 }).catch(() => ({ code: -1 }))).code === 0;
    const r = useGh
      ? await exec("gh", ["repo", "clone", slug, dir], { timeout: 180000 }).catch((e) => ({ code: -1, stdout: "", stderr: errorText(e) }))
      : await exec("git", ["clone", "--", gitUrl || `git@github.com:${slug}.git`, dir], { timeout: 180000 }).catch((e) => ({ code: -1, stdout: "", stderr: errorText(e) }));
    if (r.code !== 0) {
      const msg = `${r.stderr ?? ""}\n${r.stdout ?? ""}`.trim().split(/\r?\n/).filter((l) => l.trim()).slice(-4).join("\n");
      return { error: msg || "Clone failed." };
    }
    if ((await readTextFile(`${dir}/bundles.yaml`).catch(() => null)) === null) return { error: `${slug} has no bundles.yaml at its root.` };
    return { dir, already: false };
  }

  /** Adds a folder-map row backed by the home cache clone, cloning it first when needed. */
  addMapCached(f, id, cx) {
    if (this.cloneBusy) return;
    const input = this.inputs.get(id);
    const raw = String(input?.value?.() ?? "").trim();
    if (!raw) {
      notify({ title: "Write the repository first.", body: f.placeholder ?? f.label, level: "info" });
      return;
    }
    const slug = f.repoName ? parseRepoSlug(raw) : raw;
    if (!slug) {
      notify({ title: "Invalid repository", body: "Write owner/name (or a GitHub URL).", level: "error" });
      return;
    }
    this.cloneBusy = `${id}:add`;
    cx.notify();
    const cacheRoot = this.cacheRootFor(f);
    cx.spawn(async (cx) => {
      const res = await this.cloneToCache(slug, cacheRoot);
      this.cloneBusy = null;
      if (res.error) {
        notify({ title: `Could not clone ${slug}`, body: res.error, level: "error", timeout: 10000 });
      } else {
        const rows = readField(f).filter((r) => r.name.toLowerCase() !== slug.toLowerCase());
        writeField(f, [...rows, { name: slug, folder: "" }]);
        input?.set_value?.("");
        notify({ title: res.already ? "Catalog added (home cache)" : "Cloned to home cache", body: res.dir, level: "success", timeout: 8000 });
      }
      cx.notify();
    });
  }

  /** A folder-map field: adds the row { name of the text field, picked folder }. A row with that name is replaced. */
  addMapRow(f, id, cx) {
    const input = this.inputs.get(id);
    const raw = String(input?.value?.() ?? "").trim();
    if (!raw) {
      notify({ title: "Write the name first.", body: f.placeholder ?? f.label, level: "info" });
      return;
    }
    const name = f.repoName ? parseRepoSlug(raw) : raw;
    if (!name) {
      notify({ title: "Invalid repository", body: "Write owner/name (or a GitHub URL).", level: "error" });
      return;
    }
    cx.spawn(async (cx) => {
      const dir = await pickFolder({ prompt: "Use this folder" }).catch(() => null);
      if (!dir) return;
      const rows = readField(f).filter((r) => r.name.toLowerCase() !== name.toLowerCase());
      writeField(f, [...rows, { name, folder: normFolder(dir) }]);
      input.set_value?.("");
      cx.notify();
    });
  }

  /** Picks or replaces the local folder of an existing folder-map row while keeping row order. */
  setMapRowFolder(f, rowName, cx) {
    cx.spawn(async (cx) => {
      const dir = await pickFolder({ prompt: "Use this folder" }).catch(() => null);
      if (!dir) return;
      const folder = normFolder(dir);
      const rows = readField(f).map((r) => (r.name.toLowerCase() === rowName.toLowerCase() ? { ...r, folder } : r));
      writeField(f, rows);
      cx.notify();
    });
  }

  /** Switches a folder-map row to the home cache clone without changing the previous local folder. */
  useMapRowCache(f, id, row, cx) {
    if (this.cloneBusy) return;
    const slug = parseRepoSlug(row.name);
    if (!slug) {
      notify({ title: "Invalid Catalog name", body: "Write the Catalog name as owner/name to clone it into the home cache.", level: "error" });
      return;
    }
    this.cloneBusy = `${id}:${row.name.toLowerCase()}`;
    cx.notify();
    const cacheRoot = this.cacheRootFor(f);
    cx.spawn(async (cx) => {
      const res = await this.cloneToCache(slug, cacheRoot);
      this.cloneBusy = null;
      if (res.error) {
        notify({ title: `Could not clone ${slug}`, body: res.error, level: "error", timeout: 10000 });
      } else {
        const rows = readField(f).map((r) => (r.name.toLowerCase() === row.name.toLowerCase() ? { name: slug, folder: "" } : r));
        writeField(f, rows);
        notify({
          title: `Switched ${slug} to home cache`,
          body: `Cloned to ${res.dir}. Your previous folder was not changed — use Link all in Skill Bundles to relink projects.`,
          level: "success",
          timeout: 12000,
        });
      }
      cx.notify();
    });
  }

  /** Picks a local folder for a text field and updates both shared state and the InputState. */
  pickTextFieldFolder(f, id, cx) {
    cx.spawn(async (cx) => {
      const dir = await pickFolder({ prompt: "Use this folder" }).catch(() => null);
      if (!dir) return;
      const folder = normFolder(dir);
      writeField(f, folder);
      this.inputs.get(id)?.set_value?.(folder);
      cx.notify();
    });
  }

  /** Clones or pulls a GitHub workspace repo into the home cache and syncs `skills.yaml` via Skill Bundles. */
  syncWorkspaceRepo(f, id, cx) {
    if (this.cloneBusy) return;
    const raw = String(this.inputs.get(id)?.value?.() ?? readField(f) ?? "").trim();
    const slug = parseRepoSlug(raw);
    if (!slug) {
      notify({ title: "Invalid repository", body: "Write owner/name (or a GitHub URL).", level: "error" });
      return;
    }
    writeField(f, slug);
    this.inputs.get(id)?.set_value?.(slug);
    this.cloneBusy = id;
    cx.notify();
    const cacheRoot = this.cacheRootFor(f);
    const dir = `${cacheRoot}/${slug}`;
    cx.spawn(async (cx) => {
      let gitAction = "ready";
      const head = await exec("git", ["-C", dir, "rev-parse", "--git-dir"], { timeout: 15000 }).catch(() => ({ code: -1 }));
      if (head.code !== 0) {
        const useGh = (await exec("gh", ["auth", "status"], { timeout: 15000 }).catch(() => ({ code: -1 }))).code === 0;
        const r = useGh
          ? await exec("gh", ["repo", "clone", slug, dir], { timeout: 180000 }).catch((e) => ({ code: -1, stdout: "", stderr: errorText(e) }))
          : await exec("git", ["clone", "--", `git@github.com:${slug}.git`, dir], { timeout: 180000 }).catch((e) => ({ code: -1, stdout: "", stderr: errorText(e) }));
        if (r.code !== 0) {
          this.cloneBusy = null;
          const msg = `${r.stderr ?? ""}\n${r.stdout ?? ""}`.trim().split(/\r?\n/).filter((l) => l.trim()).slice(-4).join("\n");
          notify({ title: `Could not clone ${slug}`, body: msg || "Clone failed.", level: "error", timeout: 10000 });
          cx.notify();
          return;
        }
        gitAction = "cloned";
      } else {
        const st = await exec("git", ["-C", dir, "status", "--porcelain"], { timeout: 15000 }).catch(() => ({ code: -1, stdout: "" }));
        if (st.code === 0 && !String(st.stdout ?? "").trim()) {
          const pull = await exec("git", ["-C", dir, "pull", "--ff-only"], { timeout: 30000 }).catch(() => ({ code: -1 }));
          gitAction = pull.code === 0 ? "pulled" : "kept (pull skipped)";
        } else {
          gitAction = "kept (local edits)";
        }
      }

      let syncNote = "";
      let syncWarning = false;
      const sb = globalThis.skillBundles;
      if (sb?.alive?.() && typeof sb.syncManifest === "function") {
        const res = await sb.syncManifest({ project: dir }).catch((e) => ({ ok: false, reason: "error", errors: [errorText(e)] }));
        if (res?.skipped && res.reason === "no_manifest") {
          syncNote = "No skills.yaml found.";
        } else if (res?.ok) {
          const count = (res.linked?.length ?? 0) + (res.converted?.length ?? 0);
          syncNote = count > 0 ? `Synced ${count} skill link(s).` : "Skills already up to date.";
        } else if (res && !res.skipped) {
          syncWarning = true;
          syncNote = `Skills sync warning: ${(res.errors ?? []).join("; ") || res.reason || "failed"}.`;
        }
      }

      const foundFiles = [];
      for (const name of ["ORCHESTRATOR.md", "WORKER.md", "pilot.json"]) {
        if ((await readTextFile(`${dir}/${name}`).catch(() => null)) !== null) foundFiles.push(name);
      }
      this.cloneBusy = null;
      const parts = [
        dir,
        foundFiles.length ? `Found: ${foundFiles.join(", ")}.` : "No ORCHESTRATOR.md, WORKER.md, or pilot.json yet.",
        syncNote,
      ].filter(Boolean);
      notify({
        title: `${slug} ${gitAction}`,
        body: parts.join(" "),
        level: syncWarning ? "warning" : "success",
        timeout: 10000,
      });
      cx.notify();
    });
  }

  /** Clones the default Catalog into the home cache and clears the custom folder text field. */
  useTextFieldCache(f, id, cx) {
    if (this.cloneBusy) return;
    const slug = f.homeCacheKey ? parseRepoSlug(shared(f.homeCacheKey)) : null;
    if (!slug) {
      writeField(f, "");
      this.inputs.get(id)?.set_value?.("");
      notify({ title: "Cleared custom clone folder", level: "info" });
      cx.notify();
      return;
    }
    this.cloneBusy = id;
    cx.notify();
    const cacheRoot = this.cacheRootFor(f);
    const gitUrl = f.gitUrlKey ? String(shared(f.gitUrlKey) ?? "").trim() : "";
    cx.spawn(async (cx) => {
      const res = await this.cloneToCache(slug, cacheRoot, gitUrl);
      this.cloneBusy = null;
      if (res.error) {
        notify({ title: `Could not clone ${slug}`, body: res.error, level: "error", timeout: 10000 });
      } else {
        writeField(f, "");
        this.inputs.get(id)?.set_value?.("");
        notify({
          title: `Switched ${slug} to home cache`,
          body: `Using ${res.dir}. Your previous folder was not changed — use Link all in Skill Bundles to relink projects.`,
          level: "success",
          timeout: 12000,
        });
      }
      cx.notify();
    });
  }

  addFolder(f, cx) {
    cx.spawn(async (cx) => {
      const dir = await pickFolder({ prompt: "Use this folder" }).catch(() => null);
      if (!dir) return;
      const list = readField(f);
      if (list.some((p) => sameFolder(p) === sameFolder(dir))) {
        notify({ title: "This folder is in the list already.", body: dir, level: "info" });
        return;
      }
      writeField(f, [...list, normFolder(dir)]);
      cx.notify();
    });
  }

  /** Saves `chord` for the action of a key field. A key of another action needs `replace`. */
  saveKey(action, chord, replace, cx) {
    this.keyError = null;
    cx.spawn(async (cx) => {
      try {
        await bindKey(action, chord, replace);
        this.capture = null;
        this.keyAsk = null;
        // A change of keys.json does not redraw the mods; a change of shared state redraws all of them.
        setState({ keysChanged: Date.now() });
      } catch (e) {
        const text = errorText(e);
        if (text.startsWith("taken:")) this.keyAsk = { action, chord, other: text.slice(6) };
        else this.keyError = text;
      }
      cx.notify();
    });
  }

  onKey(e, cx) {
    if (this.capture && !this.keyAsk) {
      const chord = chordOf(e);
      if (!chord) return;
      const other = actionOf(chord);
      if (other && other !== this.capture.action) this.keyAsk = { action: this.capture.action, chord, other };
      else this.saveKey(this.capture.action, chord, false, cx);
      cx.notify();
      return;
    }
    // A focused text field (a setting) keeps Esc from Herdr: close the dialog here.
    if (e.key === "escape" && props()?.overlay) {
      closeOverlay(props().overlay);
      cx.stop_propagation();
      return;
    }
    // Esc closes the dialog before the mod sees it: Backspace and ← go back from a README.
    if (this.readme && (e.key === "backspace" || e.key === "left")) {
      this.readme = null;
      cx.notify();
      return;
    }
    if (this.shownTab() !== "update") return;
    const n = Number(e.key);
    if (Number.isInteger(n) && n >= 1 && n <= 9 && this.agents?.[n - 1]) this.launch(this.agents[n - 1], cx);
  }

  // ---------------------------------------------------------------------------
  // Drawing

  render(cx) {
    const ch = channel();
    if (ch !== this.seenChannel) {
      this.seenChannel = ch;
      if (this.dialog) {
        this.clearNotes();
        this.readme = null;
        cx.spawn(async (cx) => this.check(cx, true));
      } else if (window()?.visible !== false) {
        cx.spawn(async (cx) => this.check(cx, false));
      } else {
        this.checkDue = true;
      }
    }
    if (!this.dialog && window()?.visible !== false) {
      if (this.readDue) { this.readDue = false; this.readLocal(cx); }
      if (this.checkDue) { this.checkDue = false; this.check(cx, false); }
      const changed = state().modsChanged;
      if (changed !== this.modsChanged) { this.modsChanged = changed; this.readLocal(cx); }
    }
    const { goTo, tab } = state();
    if (this.dialog && goTo !== this.goTo) {
      this.goTo = goTo;
      if (TABS.some(([k]) => k === tab)) cx.spawn(async (cx) => this.selectTab(tab, cx));
    }
    return this.dialog ? this.renderDialog(theme()) : this.renderStatus(theme());
  }

  /** The status row item: same bar look as workspace-status (chrome fill, top border, 11.8 px text). */
  renderStatus(t) {
    const s = state();
    const ch = channel();
    const isBeta = ch !== "main";
    const matched = stateMatchesChannel(s, ch);
    const local = this.local ?? 0;
    const update = this.local != null && updateAvailable(local, ch);
    const button = h_flex().id("mu-open").h(20).px(6).gap(6).items_center().rounded(5).cursor_pointer()
      .on_click(() => run("mod.open", { name: MOD }));
    const bar = h_flex().id("mods-hub").size_full().pr(14).items_center().justify_end()
      .bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8);
    if (update) {
      return bar.child(button.px(8).bg(tint(t.accent)).text_color(t.accent).font_medium()
        .hover((st) => st.bg(t.accent).text_color(t.accent_foreground))
        .tooltip(`Version ${s.remote} (${ch} channel) of the Herdr mods is available (your last setup run: ${local || "none recorded"}). Click to choose an agent.`)
        .child(svg(icon("update")).size(12))
        .child(isBeta ? `Update ${ch}` : "Update mods"));
    }
    const third = this.thirdUpdates();
    const thirdTip = third.length ? ` Third-party updates: ${third.join(", ")} (Mods page).` : "";
    const err = matched ? s.error : null;
    const tip = (err ? `Could not check GitHub (${ch}): ${err}` : `Herdr mods: setup version ${local || "none recorded"}. Channel: ${ch}. Click to open PowerMods.`) + thirdTip;
    // The block is 130 px wide: a beta version is long and shows alone.
    const label = local ? (local.includes("-") ? local : `mods v${local}`) : (isBeta ? `mods (${ch})` : "mods");
    return bar.child(button.text_color(t.dim)
      .hover((st) => st.bg(t.hover).text_color(t.foreground))
      .tooltip(tip)
      .child(svg(icon(this.checking ? "refresh" : "check")).size(12))
      .child(label)
      // Third-party updates: a small count in the accent color; the kit's "Update mods" button stays for the kit.
      .when(third.length > 0, (el) => el.child(div().text_color(t.accent).font_medium().child(`↑${third.length}`))));
  }

  /** The dialog: the pages at the left, the shown page at the right (see shell.js). */
  renderDialog(t) {
    const s = state(), ch = channel(), isBeta = ch !== "main", matched = stateMatchesChannel(s, ch);
    const remote = matched ? s.remote : null, err = matched ? s.error : null;
    const local = this.local ?? 0, tab = this.shownTab(), { width } = frame(this.size);
    const update = this.local != null && updateAvailable(local, ch), thirds = this.thirdUpdates().length;
    const back = this.local != null && canReturnToStable(remote, local, ch);
    const yours = local ? `You have version ${local}` : "No setup run recorded";
    const status = (this.checking || !matched) && remote == null ? { icon: "clock", color: t.muted, title: isBeta ? `Checking ${ch}…` : "Checking GitHub…", text: yours }
      : remote == null ? { icon: "alert", color: t.blocked, title: isBeta ? `Could not check ${ch}` : "Could not check GitHub", text: err ?? yours }
      : update ? { icon: "download", color: t.accent, title: `Version ${remote} is available`, text: yours }
      : back ? { icon: "info", color: t.muted, title: "Ahead of stable", text: `Stable is v${remote} · installed v${local}` }
      : compareVersions(remote, local) > 0 ? { icon: "info", color: t.muted, title: `Version ${remote} skipped`, text: yours }
      : { icon: "shield", color: t.ansi2, title: isBeta ? `Up to date · ${ch}` : "Up to date", text: compareVersions(local, remote) > 0 ? `${ch} is v${remote} · installed v${local}` : `Version ${remote}` };

    const badges = {
      mods: thirds ? { text: `↑${thirds}`, color: t.accent } : null,
      news: update && s.newsSeen !== remote ? { text: "New", color: t.accent } : null,
      update: update ? { text: `v${remote}`, color: t.accent } : null,
    };
    const pages = shownTabs().map(([key, label, icon]) => ({
      key, label, icon, on: tab === key, badge: badges[key],
      onClick: (cx) => { this.thirdUpdate = null; this.selectTab(key, cx); },
    }));
    const subtitle = {
      mods: () => modsSubtitle(this),
      settings: () => "The settings of the kit mods. A change is saved at once.",
      worktrees: () => "The last worktrees that PowerMods Core made or removed.",
      news: () => (update ? `The changes after version ${local || "0"}, newest first.` : "The changes of the version that you have.") + (isBeta ? ` (${ch} channel)` : ""),
      update: () => (this.thirdUpdate ? `An agent updates ${this.thirdUpdate}.` : isBeta ? "An agent installs and updates mods from the beta branch." : "An agent installs the new mods and updates the ones that you did not change."),
    }[tab]();
    const readme = tab === "mods" ? this.readme : null;
    const head = readme ? { title: "README", subtitle: `${readme.app}/README.md`, onBack: (cx) => { this.readme = null; cx.notify(); } }
      : { title: TABS.find(([k]) => k === tab)[1], subtitle };
    const body = readme ? renderReadme(t, readme)
      : tab === "settings" ? renderSettings(t, this, width)
      : tab === "worktrees" ? renderWorktrees(t, this)
      : tab === "news" ? renderNews(t, this)
      : tab === "update" ? renderUpdate(t, this, width, update, back ? remote : null)
      : renderMods(t, this, width);

    return div().id("mods-hub-dialog").size_full().bg(t.popover).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      // A click takes the keyboard from the dialog, and Esc then does nothing: take it back. Text fields and the text
      // that can be selected stop their mouse down (keepFocus in ui.js).
      .on_mouse_down("left", () => this.handle.focus())
      .on_key_down((e, cx) => this.onKey(e, cx))
      // The size comes with the zoom of the app; w() and h() are without it.
      .on_size_change((size, cx) => {
        const zoom = settings().zoom || 1, next = { width: Math.round(size.width / zoom), height: Math.round(size.height / zoom) };
        if (next.width === this.size?.width && next.height === this.size?.height) return;
        this.size = next;
        cx.notify();
      })
      .child(shell(t, {
        size: this.size,
        version: local ? `Version ${local}${isBeta ? ` · ${ch}` : ""}` : (isBeta ? `Channel: ${ch}` : "Mods for Herdr"),
        pages, head, body,
        status: {
          ...status, update, back, checking: this.checking,
          onCheck: (cx) => { this.check(cx, true); if (tab === "mods") this.loadMods(cx); },
          onUpdate: (cx) => { this.thirdUpdate = null; this.selectTab("update", cx); },
          onSkip: (cx) => this.skip(cx),
        },
        onClose: () => this.close(),
      }));
  }
}

export default withDialog(ModsUpdate, "mods-hub", { width: 0.84, height: 0.88 });
