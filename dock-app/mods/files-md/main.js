import { loadingRow } from "./loading.js";
import { withDialog, openOverlay } from "./resizable-dialog.js";
// A lazy file browser for the focused pane's folder, with bounded read-only previews:
// Markdown is rendered (with a Source toggle), code is highlighted, an image is drawn (Fit or 100%).
// The right-click menu can also open an image in the image-viewer mod, beside the terminal.
// Right-click a row for the menu (files-md-menu): open, show in the file manager, new file or folder,
// cut, copy, paste, duplicate, rename, delete, copy the path. A right-click below the rows acts on the root folder.
// The field at the top filters every file and folder of the root with a fuzzy match (fuzzy.js).
// In a wide space (a dialog, a tab, PowerDock) it shows 2 panes: the tree at the left, and at the right the preview
// of the chosen file or the list of the chosen folder. In a narrow space (the side panel) the preview replaces the tree.
// The bar below the filter shows the root folder: a button goes 1 folder up, and another goes back to the project folder.
// The keyboard works as in the yazi file manager (keys.js): the arrows or h j k l move, and the second pane follows.
import * as nodeFs from "fs/promises";
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, TextView, InputState, Input, ScrollHandle } from "gpui-base";
import { layout, setShared, spaces, panes, focused, readTextFile, watchFolder, theme, settings, window, run, closeOverlay, appHome, shared, props, hc, notify, checking, nextCommand } from "herdr";
import { WatchTracker, companionContext, isPanelSuspended, publishReady, shouldDiscardRead, unsupportedContextNotice } from "./panel-bridge.js";
import { tokens, matchEntry, segments } from "./fuzzy.js";
import { sanitizeMarkdown } from "./markdown.js";
import { linkTip } from "./links.js";
import { isMarkdown, isImage, isNonText, LANG, kindOf } from "./kinds.js";
import { lineRangeOf, lineStart, findDocMatches } from "./doc.js";
import { quote, directory, directories, fileIndex, INDEX_MAX, RESULTS_MAX } from "./disk.js";
import { FS } from "./actions.js";
import { IMAGE_DIR, IMAGE_MAX, ZOOM_STEPS, kb, hash, stageImage, removeFile, sweepImages } from "./images.js";
import { REMOTE_EDITOR_TTL, REMOTE_EDITOR_RETRY, remoteEditorsCache, remoteEditorsPending, probeRemoteEditors } from "./editors.js";
import { parentOf, nameOf, inside, ancestorsOf, treeRows, crumbsOf, placeOf, withPlace, stepRow, joinRoot, aboveRoot } from "./tree.js";
import { actionOf } from "./keys.js";
import { fileIcon, icon, iconButton, machineChip } from "./ui.js";
import { SET_KEY, SETS_DIR, SETS_KEY, readSet, validId } from "./icon-sets.js";

// The mods-hub can turn this mod off (shared "herdr-mods.disabled", a list of mod names). Then the mod draws
// nothing, closes its dialog and skips its timed work. The bars hide its blocks and buttons.
const kitOff = () => { const v = shared("herdr-mods.disabled"); return Array.isArray(v) && v.includes("files-md"); };
const offView = () => { const o = props()?.overlay; if (o) closeOverlay(o); return div(); };

function targetTerminal() {
  const f = focused();
  if (f?.terminal) return f.terminal;
  const all = panes();
  const active = spaces().find(s => s.active);
  const tabs = new Set((active?.tabs ?? []).map(t => t.id));
  return all.find(p => p.terminal && p.focused)?.terminal
    ?? all.find(p => p.terminal && tabs.has(p.tab))?.terminal
    ?? null;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const all = panes();
  let pane = f?.pane ? all.find(p => p.pane === f.pane) : null;
  // A mod pane (the Markdown reader) has no folder: keep the folder of a terminal in the same tab.
  if (pane && !pane.terminal) pane = all.find(p => p.tab === pane.tab && p.terminal && p.cwd && p.focused)
    || all.find(p => p.tab === pane.tab && p.terminal && p.cwd) || pane;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}

// Window px to the px of w() and h().
const unzoomed = px => px / (Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1);

const PER_FOLDER = 500, TOTAL = 5000;
// Cut or Copy keeps { path, name, cut, on } here; Paste in any copy of the panel reads it.
const CLIPBOARD = "files-md.clipboard";
// The place that the person left in each root (see placeOf in tree.js). A dialog is a new copy of the panel each time.
const PLACES = "files-md.places";
// The setting of PowerMods: false shows 1 pane also in a wide space.
const TWO_PANES = "files-md.twoPanes";
const MARK = 20; // px between the marks that scroll the Markdown preview
const CODE_LINE = 19.2; // px of a line of the editor at font size 12
const WIDE = 720; // px of the app: from this width there is space for 2 panes

class Files extends View {
  init(_props, cx) {
    this.props = props() || _props || {};
    this.companion = this.props.powerDockRole === "companion";
    this.loadedKey = null;
    this.watches = new WatchTracker();
    this.saved = new Map();
    // The folder that the person went up to, for each project folder. Only this copy of the panel keeps it.
    // this.landing: the row to choose in the next root (the folder that the person left).
    this.roots = new Map(); this.landing = null;
    // this.sel: the chosen row, { path, dir }, or null for the root. this.file: the file in the preview, or null.
    this.sel = null; this.width = 0; this.revealing = null; this.toOpen = null;
    this.treeScroll = ScrollHandle.new(); this.listScroll = ScrollHandle.new(); this.docScroll = ScrollHandle.new();
    this.lastIn = new Map(); // folder -> the row that was chosen in it, for the next time that the keyboard enters it
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set();
    this.handle = cx.focus_handle(); // the panel's own keyboard focus, for Esc in a dialog
    try { this.softWrap = localStorage.getItem("files-md.softWrap") === "1"; } catch { this.softWrap = false; }
    // The filter: its text field, the file index it searches, and the row that Enter opens.
    this.filter = InputState.new({ placeholder: "Filter files (press /)" });
    // Wait for a short pause in the typing, so a fast typist does not search on every key.
    this.filter.on("change", (_e, cx) => {
      const seq = this.typed = (this.typed ?? 0) + 1;
      cx.timer.after(70, cx => { if (this.typed === seq) { this.pick = 0; this.resultsScroll.scroll_to_item(0); this.search(cx); } });
    });
    this.filter.on("submit", (_e, cx) => this.openResult(this.results?.[this.pick], cx));
    this.query = ""; this.index = null; this.indexStale = true; this.results = null; this.pick = 0;
    this.resultsScroll = ScrollHandle.new();
    this.docSearch = InputState.new({ placeholder: "Find in document…" });
    this.docSearch.on("change", (_e, cx) => { this.docQuery = this.docSearch.value(); this.docMatchIdx = 0; cx.notify(); });
    this.docSearch.on("submit", (_e, cx) => this.stepDocMatch(1, cx));
    this.docSearchOpen = false; this.docQuery = ""; this.docMatchIdx = 0; this.docSelection = null; this.marks = 0;
    const p = this.props;
    if (p.openFile) {
      this.direct = {
        path: String(p.openFile),
        on: p.openOn ?? null,
        line: typeof p.line === "number" ? p.line : null,
        column: typeof p.column === "number" ? p.column : null,
      };
      this.showDirect(this.direct, cx);
      this.handle.focus();
      cx.timer.after(40, cx => { this.handle.focus(); cx.notify(); });
      sweepImages();
      return;
    }
    if (checking()) return;
    this.listIconSets().catch(() => {});
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (kitOff()) continue;
        if (c === "pd-suspend") { if (this.paused()) this.suspend(); cx.notify(); continue; }
        if (c === "pd-context") {
          if (this.paused()) this.suspend();
          else if (this.resumeDue || JSON.stringify(this.source()) !== this.context?.key) this.resume(cx, false);
          cx.notify();
          continue;
        }
        if (c === "refresh" && !this.paused()) { this.indexStale = true; this.refresh(cx, false); cx.notify(); continue; }
        if (c === "focus" && !this.paused()) this.keepPreviewKeys(cx);
        cx.notify();
      }
    });
    if (this.paused()) { this.resumeDue = true; return; }
    this.resume(cx);
    // The panel opens with the keyboard in the tree. It is on the screen only after the first frame, so focus it again.
    this.handle.focus();
    cx.timer.after(40, cx => { this.handle.focus(); cx.notify(); });
    sweepImages();
    // The optional third-party reader adds a menu item when it is installed.
    this.findReader();
  }

  // The icon set of the setting "Icon set", or null for the line icons. render() calls it: a set loads in the background,
  // and the line icons show until it is there (or when it is gone or broken).
  useIconSet(cx) {
    const value = shared(SET_KEY) ?? this.props.iconSet, id = validId(value) ? value : null;
    if (id === (this.iconSetId ?? null)) return;
    this.iconSetId = id; this.iconSet = null;
    if (!id || checking()) return;
    cx.spawn(async cx => {
      const text = await readTextFile(`${appHome()}/${SETS_DIR}/${id}/set.json`).catch(() => null);
      if (this.iconSetId !== id) return;
      this.iconSet = text ? readSet(id, text) : null;
      cx.notify();
    });
  }

  // Tells the Settings tab of mods-hub which sets are installed. The window of PowerDock leaves that to the main window.
  async listIconSets() {
    if (this.companion) return;
    const dir = `${appHome()}/${SETS_DIR}`, options = [];
    const names = await nodeFs.readdir(dir).catch(() => []);
    for (const id of names.filter(validId).sort()) {
      const text = await readTextFile(`${dir}/${id}/set.json`).catch(() => null), set = text ? readSet(id, text) : null;
      if (set) options.push({ value: id, label: set.name });
    }
    if (JSON.stringify(shared(SETS_KEY) ?? []) !== JSON.stringify(options)) setShared(SETS_KEY, options);
  }

  findReader() {
    try { readTextFile(`${appHome()}/mods/markdown-reader/mod.json`).then(text => { this.reader = text !== null; }).catch(() => {}); } catch {}
  }

  // The folder that the panel shows: the project folder, or the one above it that the person went up to.
  source() {
    const project = this.project(), root = this.roots.get(JSON.stringify(project));
    return root ? { ...project, cwd: root } : project;
  }

  outside() { return this.roots.has(JSON.stringify(this.project())); }

  // 1 folder up: the root changes, and the folder that the person left is the chosen row.
  goUp(cx) {
    const up = !this.direct && !this.paused() && aboveRoot(this.root);
    if (!up) return;
    this.roots.set(JSON.stringify(this.project()), up.root);
    this.landing = up.name;
    this.refresh(cx, false);
    cx.notify();
  }

  goProject(cx) {
    this.roots.delete(JSON.stringify(this.project()));
    this.refresh(cx, false);
    cx.notify();
  }

  // The folder of the focused pane, or in PowerDock the project of the main window.
  project() {
    if (!this.companion) return location();
    const context = companionContext(this.props, shared);
    return { cwd: context?.supported ? context.cwd : null, on: context?.machine ?? null, projectRev: context?.projectRev };
  }

  paused() {
    if (this.direct) return false;
    return kitOff() || window()?.visible === false || !this.inTab() && isPanelSuspended({
      panelId: "files", propsObj: this.props, sharedGet: shared, layoutTree: layout(), windowVisible: window()?.visible,
    }) || (this.companion && !this.source().cwd);
  }

  // A copy in a tab has the same props as the copy in the side panel, so a copy cannot tell which one it is. While the
  // shown tab has a pane of this mod, no copy pauses because the side panel is hidden or shows another panel.
  inTab() {
    if (this.companion) return false;
    const tab = focused()?.tab ?? spaces().find(s => s.active)?.tabs?.find(t => t.active)?.id;
    return Boolean(tab) && panes().some(p => p.tab === tab && p.mod === "files-md");
  }

  suspend() {
    this.watches.cancelAll();
    this.poll?.cancel();
    this.poll = null;
    this.watched = null;
    this.resumeDue = true;
    if (this.context && (!this.companion || this.loadedKey !== this.context?.key)) this.context = { ...this.context, inactive: true };
    this.loading = this.indexing = false;
  }

  resume(cx, drawing = false) {
    this.resumeDue = false;
    if (this.companion) {
      if (JSON.stringify(this.source()) !== this.loadedKey) this.refresh(cx, drawing);
      return;
    }
    this.refresh(cx, drawing);
    this.poll ??= cx.timer.every(10000, cx => {
      if (this.paused()) { this.suspend(); return; }
      this.refresh(cx);
    });
  }

  watch(root, cx) {
    // Windows and macOS watch all subfolders: above the project that can be a whole drive. There, the timer refreshes.
    if (this.on || this.watched === root || this.outside()) return;
    this.watched = root;
    const context = this.context;
    cx.spawn(async cx => {
      while (this.current(context)) {
        const events = await this.watches.wait(watchFolder, root);
        if (!events || !this.current(context)) break;
        this.indexStale = true;
        this.refresh(cx);
        if (this.query) this.search(cx);
      }
      if (this.context === context) this.watched = null;
    });
  }

  current(context) {
    if (!context || this.context !== context || context.inactive || this.paused()) return false;
    const source = this.source();
    return !shouldDiscardRead(context.projectRev, source.projectRev) && JSON.stringify(source) === context.key;
  }

  // The folder that the second pane lists: the chosen folder, or the folder of the chosen file.
  folder() {
    return this.sel ? this.sel.dir ? this.sel.path : parentOf(this.sel.path) : "";
  }

  // The folders to keep loaded: the root, the open folders of the tree and the listed folder.
  loadedFolders() {
    return [...new Set(["", ...this.folders, this.folder()])];
  }

  keepEntries(path, entries) {
    // Only the folders on the screen count. A few others stay, so a way back shows at once.
    const shown = this.loadedFolders(), used = shown.reduce((n, p) => n + (p === path ? 0 : this.entries.get(p)?.length ?? 0), 0);
    const others = [...this.entries.keys()].filter(p => p !== path && !shown.includes(p));
    for (const p of others.slice(0, Math.max(0, others.length - 40))) this.entries.delete(p);
    this.entries.delete(path);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(joinRoot(root, path), on);
    if (!this.current(context)) return;
    this.keepEntries(path, entries);
  }

  // Loads one folder in the background: a folder that opens in the tree or shows in the second pane.
  load(path, cx) {
    if (this.pending.has(path)) return;
    const context = this.context;
    this.pending.add(path);
    cx.spawn(async cx => {
      try { await this.loadFolder(path, context); }
      catch (e) { if (this.current(context)) this.error = String(e?.message ?? e); }
      finally { if (this.context === context) { this.pending.delete(path); this.tryReveal(); if (this.entering === path) { this.entering = null; if (this.entries.has(path) && this.sel?.path === path) this.enter(cx); } } cx.notify(); }
    });
  }

  // A folder that is gone (deleted, renamed, no access) leaves the open folders, and its parent is chosen in its place.
  dropFolder(path) {
    for (const folder of [...this.folders]) if (inside(folder, path)) this.folders.delete(folder);
    for (const folder of [...this.entries.keys()]) if (inside(folder, path)) this.entries.delete(folder);
    if (this.sel && !this.file && inside(this.folder(), path)) this.sel = parentOf(path) ? { path: parentOf(path), dir: true } : null;
  }

  // `drawing`: render() calls it. Herdr does not allow cx.notify() there.
  refresh(cx, drawing = false) {
    const source = this.source(), { cwd, on, projectRev } = source, next = JSON.stringify(source);
    if (next !== this.context?.key || this.context?.inactive) {
      this.watches.cancelAll();
      this.indexing = false;
      this.results = this.lastSearch = this.forwardFile = null;
      if (this.context && !this.companion) this.saved.set(this.context.key, { folders: this.folders, sel: this.sel, file: this.file });
      let saved = this.saved.get(next);
      const landing = this.landing;
      this.landing = null;
      if (landing) saved = { folders: (saved ?? placeOf(shared(PLACES), cwd, on))?.folders, sel: { path: landing, dir: true }, file: null };
      const place = saved ?? placeOf(shared(PLACES), cwd, on);
      this.context = { key: next, cwd, on, projectRev }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(place?.folders);
      this.pending = new Set(); this.show(null); this.watched = null; this.error = null; this.limited = false;
      this.loading = false;
      this.index = null; this.indexStale = true; this.indexError = null;
      this.sel = place?.sel ?? null;
      this.lastIn.clear(); this.entering = null; this.found = false;
      this.moved = (this.moved ?? 0) + 1; // a preview that waits (see follow()) belongs to the old root
      // A result of the filter opens a file without the folders above it: open them, so its row shows.
      if (!saved && this.sel) for (const p of ancestorsOf(this.sel.path)) this.folders.add(p);
      this.revealing = this.sel?.path ?? null;
      this.toOpen = null;
      if (saved?.file) this.show(saved.file, cx);
      // A new copy opens the last file only when it has 2 panes; else the tree shows its row.
      else if (place?.open && this.sel && !this.sel.dir) this.toOpen = this.sel.path;
      this.openLast(cx);
      if (this.query) this.search(cx, drawing);
    }
    // A folder on another machine has no folder watch: build its index again on the timer.
    else if (on && this.query) { this.indexStale = true; this.search(cx, drawing); }
    if (on) this.ensureRemoteEditors(on, cx);
    if (!cwd || this.loading) return;
    const context = this.context;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        const paths = this.loadedFolders();
        const lists = await directories(paths.map(p => joinRoot(cwd, p)), on);
        if (!this.current(context)) return;
        if (lists[0]?.error) throw new Error(lists[0].error);
        // A folder that is not on the screen can be old now: read it again when it shows.
        for (const path of [...this.entries.keys()]) if (!this.loadedFolders().includes(path)) this.entries.delete(path);
        const gone = new Set();
        paths.forEach((path, i) => {
          if (lists[i]?.error) { gone.add(path); this.dropFolder(path); }
          else if (lists[i] && this.loadedFolders().includes(path)) this.keepEntries(path, lists[i].entries);
        });
        if (!this.entries.has(this.folder()) && !gone.has(this.folder())) this.load(this.folder(), cx);
        if (!this.current(context)) return;
        this.error = null; this.loadedKey = context.key; if (!this.companion) this.watch(cwd, cx);
      } catch (e) { if (this.current(context)) this.error = String(e?.message ?? e); }
      finally {
        if (this.context === context) {
          this.loading = false;
          this.tryReveal();
          if (!this.pending.size) this.revealing = null;
        }
        if (this.companion && this.current(context)) publishReady({ panelId: "files", sharedGet: shared,
          sharedSet: setShared, projectRev, ok: !this.error, code: this.error ? "NOT_FOUND" : undefined, runFn: run });
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (inside(folder, path)) this.folders.delete(folder);
    } else {
      this.folders.add(path);
      this.load(path, cx);
    }
    cx.notify();
  }

  // 2 panes: there is space, and the person did not choose 1 pane. A file from a link shows alone.
  wide() {
    return !this.direct && this.width >= WIDE && shared(TWO_PANES) !== false;
  }

  // The second pane came on the screen: read the folder that it lists, if the arrows chose it while there was 1 pane.
  fillPane(cx) {
    if (this.wide() && !this.file && this.root && !this.entries.has(this.folder())) this.load(this.folder(), cx);
  }

  openLast(cx) {
    if (!this.toOpen || !this.wide()) return;
    const path = this.toOpen;
    this.toOpen = null;
    if (!this.file) this.show(path, cx);
  }

  // Keeps the open folders and the chosen row for the next copy of the panel. Not from render(): it draws every mod again.
  remember() {
    this.toOpen = null;
    this.moved = (this.moved ?? 0) + 1; // a click after a key: drop the preview that waits for the key (see follow())
    if (this.direct || !this.root) return;
    setShared(PLACES, withPlace(shared(PLACES), this.root, this.on, { folders: [...this.folders], sel: this.sel, open: Boolean(this.file) }));
  }

  // Scrolls the tree to a row, when the folders above it are loaded.
  tryReveal() {
    if (!this.revealing) return;
    const i = treeRows(this.entries, this.folders, TOTAL).findIndex(r => r.path === this.revealing);
    if (i < 0) return;
    this.treeScroll.scroll_to_item(i);
    this.revealing = null;
  }

  // Opens the folders above a path in the tree and scrolls to its row.
  reveal(path, cx) {
    this.revealing = path || null;
    for (const p of ancestorsOf(path)) if (!this.folders.has(p)) this.toggle(p, cx);
    this.tryReveal();
  }

  // A file: the preview shows it, and its row is the chosen one.
  openFile(path, cx) {
    this.entering = null;
    this.show(path, cx);
    this.remember();
    cx.notify();
  }

  // The preview closes. The chosen row stays, so the second pane lists the folder of the file.
  closeFile() {
    if (!this.file) return;
    this.forwardFile = this.file;
    this.show(null);
  }

  // A folder: it opens in the tree, and the second pane lists it.
  openFolder(path, cx) {
    this.entering = null;
    this.closeFile();
    this.sel = path ? { path, dir: true } : null;
    if (path && !this.folders.has(path)) this.toggle(path, cx);
    else if (!this.entries.has(path)) this.load(path, cx);
    this.listScroll.scroll_to_item(0);
    this.reveal(path, cx);
    this.remember();
    cx.notify();
  }

  // A click on a row of the tree. With 2 panes, a click on an open folder first lists it; the next click closes it.
  clickRow({ entry, path }, cx) {
    this.entering = null;
    this.keepKeys();
    if (!entry.dir) return this.openFile(path, cx);
    if (this.wide() && (!this.folders.has(path) || this.file || this.sel?.path !== path)) return this.openFolder(path, cx);
    this.sel = { path, dir: true };
    this.toggle(path, cx);
    this.remember();
  }

  // The keyboard moved to a row: the tree shows it, and a moment later the second pane shows its file or folder.
  // The wait keeps a held arrow key from reading each file on its way.
  moveTo({ path, entry }, cx) {
    this.sel = { path, dir: entry.dir };
    this.lastIn.set(parentOf(path), path);
    this.entering = null;
    this.revealing = path;
    this.tryReveal();
    this.follow(cx, cx => { if (this.sel?.path === path) this.peek(path, entry.dir, cx); });
    cx.notify();
  }

  follow(cx, fn) {
    const seq = this.moved = (this.moved ?? 0) + 1;
    cx.timer.after(130, cx => { if (this.moved === seq && !this.paused()) { fn(cx); this.remember(); cx.notify(); } });
  }

  peek(path, dir, cx) {
    if (!this.wide() || this.file === path) return;
    if (!dir) this.show(path, cx);
    else {
      this.closeFile();
      this.listScroll.scroll_to_item(0);
      if (!this.entries.has(path)) this.load(path, cx);
    }
  }

  // Moves the chosen row of the tree, or the chosen result of the filter.
  step(delta, cx) {
    if (this.results !== null) {
      const n = this.results.length;
      if (!n) return;
      this.pick = Math.max(0, Math.min(n - 1, this.pick + delta));
      this.resultsScroll.scroll_to_item(this.pick);
      const { path, dir } = this.results[this.pick].entry;
      if (this.wide()) this.follow(cx, cx => { this.found = true; this.sel = { path, dir }; this.peek(path, dir, cx); });
      cx.notify();
      return;
    }
    const row = stepRow(treeRows(this.entries, this.folders, TOTAL), this.sel?.path, delta);
    if (row) this.moveTo(row, cx);
  }

  // Forward: into the folder, to the row that was chosen there before, or into the file.
  enter(cx) {
    if (this.results !== null) return this.openResult(this.results[this.pick], cx);
    this.entering = null;
    if (!this.sel) return this.step(1, cx);
    const { path, dir } = this.sel;
    if (!dir) {
      if (!this.wide()) { this.openFile(path, cx); this.keepPreviewKeys(cx); }
      else if (this.file !== path) this.openFile(path, cx);
      else if (this.code && !this.rendered) this.code.focus();
      return;
    }
    const known = this.entries.get(path);
    if (!this.folders.has(path)) this.toggle(path, cx);
    // The first look at a folder takes a moment: load() calls this again when the files are there.
    if (!known) { this.entering = path; if (!this.pending.has(path)) this.load(path, cx); return; }
    const entry = known.find(e => `${path}/${e.name}` === this.lastIn.get(path)) ?? known[0];
    if (entry) this.moveTo({ path: `${path}/${entry.name}`, entry }, cx);
  }

  // Back: to the folder that holds the chosen row. The folder closes, so 1 key goes 1 folder up each time.
  // From a row of the root folder (not an open folder), the root itself goes 1 folder up.
  leave(cx) {
    if (this.results !== null) return this.clearFilter(cx);
    this.entering = null;
    if (!this.sel) return this.goUp(cx);
    const { path, dir } = this.sel, up = parentOf(path);
    if (!up && !(dir && this.folders.has(path))) return this.goUp(cx);
    this.lastIn.set(up, path);
    if (up) this.moveTo({ path: up, entry: { dir: true } }, cx);
    const close = up || (dir ? path : "");
    if (close && this.folders.has(close)) this.toggle(close, cx);
    this.tryReveal();
  }

  // The keys of the panel (keys.js), when no text field and no editor has the keyboard.
  navigate(e, cx) {
    const action = actionOf(e, this.lastKey);
    this.lastKey = { key: e.key, at: Date.now() };
    if (!action) return false;
    // The preview alone on the screen: the keys scroll it, and back leaves it.
    const alone = Boolean(this.file) && !this.wide();
    const [name, n] = action;
    if (name === "scroll") this.scrollPreview(n, cx);
    else if (name === "close") { if (!this.dialog()) return false; closeOverlay(this.dialog()); }
    else if (alone) {
      if (name === "step") this.scrollPreview(n, cx);
      else if (name === "leave" && !this.direct) this.back(cx);
      else return false;
    }
    else if (name === "step") this.step(n, cx);
    else if (name === "enter") this.enter(cx);
    else if (name === "leave") this.leave(cx);
    else if (name === "filter") this.filter.focus();
    else if (name === "menu") this.keyMenu();
    cx.notify();
    return true;
  }

  // Runs the filter on the index. Builds the index first when there is none or the files changed.
  search(cx, drawing = false) {
    if (this.paused()) return;
    const show = () => { if (!drawing) cx.notify(); };
    this.query = this.filter.value();
    const words = tokens(this.query);
    if (!words.length) { this.results = null; show(); return; }
    if ((!this.index || this.indexStale) && this.root && !this.indexing) {
      const context = this.context;
      this.indexing = true; this.indexStale = false;
      cx.spawn(async cx => {
        try { const index = await fileIndex(context.cwd, context.on); if (this.current(context)) { this.index = index; this.indexError = null; } }
        catch (e) { if (this.current(context)) this.indexError = String(e?.message ?? e); }
        finally { if (this.current(context)) { this.indexing = false; this.search(cx); } else cx.notify(); }
      });
    }
    // When the text only grows, a match must be in the last matches: search only those.
    const query = words.join(" "), last = this.lastSearch;
    const pool = last && last.index === this.index && query.startsWith(last.query) && words.length === last.words ? last.found.map(f => f.entry) : this.index ?? [];
    const found = [];
    for (const entry of pool) {
      const m = matchEntry(words, entry);
      if (m) found.push({ entry, m });
    }
    this.lastSearch = { index: this.index, query, words: words.length, found };
    found.sort((a, b) => b.m.score - a.m.score || a.entry.path.localeCompare(b.entry.path));
    this.total = found.length;
    this.results = found.slice(0, RESULTS_MAX);
    this.pick = Math.min(this.pick, Math.max(0, this.results.length - 1));
    show();
  }

  // Enter or a click on a result: a file opens in the preview (the filter stays, ← goes back to
  // the results); a folder clears the filter and shows the folder open in the tree.
  openResult(r, cx) {
    if (!r) return;
    const { path, dir } = r.entry;
    this.found = true;
    if (!dir) this.openFile(path, cx);
    else { this.openFolder(path, cx); this.clearFilter(cx); }
    this.keepPreviewKeys(cx);
  }

  clearFilter(cx) {
    this.moved = (this.moved ?? 0) + 1; // drops the preview of a result that waits (see follow())
    this.typed = (this.typed ?? 0) + 1; // drops a search that waits for the typing pause
    this.filter.set_value(""); this.query = ""; this.results = null; this.pick = 0;
    this.keepKeys();
    // The tree comes back: show the row that a result opened. With no result opened, the tree stays as it was.
    if (this.sel && this.found) { this.reveal(this.sel.path, cx); this.remember(); }
    this.found = false;
    cx.notify();
  }

  // The id of the dialog that shows this panel, or null in the side panel. The dock (tabs-dock or
  // kanban) keeps the open panel dialog in the shared key "kanban.panelDialog".
  dialog() {
    if (props()?.overlay) return props().overlay;
    return shared("kanban.panelDialog")?.id ?? null;
  }

  // A click on a row, a result or a button takes the keyboard from the filter field, and then no part of a dialog has
  // it. Give it to the panel: then the keys of the tree and Esc work.
  keepKeys() { this.handle.focus(); }

  // The same for a change that takes the field off the screen: a field keeps the keyboard for a moment, so focus again.
  keepPreviewKeys(cx) {
    this.keepKeys();
    cx.timer.after(40, () => this.handle.focus());
  }

  // Back from the preview (← or Esc), with the keyboard in the tree. The tree or the results are where the person left them.
  back(cx) {
    this.closeFile();
    const folder = this.folder(), list = this.entries.get(folder);
    if (!list) this.load(folder, cx);
    // The second pane lists the folder of the file: show the row of the file (the first row goes up, except in the root).
    else if (this.sel) this.listScroll.scroll_to_item(Math.max(0, list.findIndex(e => e.name === nameOf(this.sel.path))) + (parentOf(folder) ? 1 : 0));
    this.remember();
    cx.notify();
    this.keepPreviewKeys(cx);
  }

  // The filter field, with ↑/↓ to pick a result, Enter to open it and Esc to clear it. ↓ in an empty field goes to the tree.
  filterBar(t) {
    return h_flex().id("files-filter").h(34).flex_none().mx(6).mt(6).px(9).gap(7).items_center().rounded(8).border_1().border_color(t.border).bg(t.background)
      .on_key_down((e, cx) => {
        const n = this.results?.length ?? 0;
        if (e.key === "down" && this.results === null) this.keepKeys();
        else if ((e.key === "down" || e.key === "up") && n) this.step(e.key === "down" ? 1 : -1, cx);
        else if (e.key === "escape") {
          // Esc clears the text first; then it gives the keyboard to the tree, where the next Esc closes the dialog.
          if (this.query || this.filter.value()) this.clearFilter(cx);
          else this.keepKeys();
        }
        else return;
        cx.stop_propagation(); cx.notify();
      })
      .child(icon(t, "search", 13, "dim"))
      .child(div().flex_1().min_w(0).child(Input.new(this.filter).w_full().text_size(12.5).text_color(t.foreground)))
      .when(Boolean(this.query), el => el.child(div().id("files-filter-clear").flex_none().p(2).rounded(5).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => this.clearFilter(cx)).child(icon(t, "x", 12, "dim"))));
  }

  // Text with the matched characters in the accent color and bold.
  highlighted(text, indices, color, t) {
    return h_flex().min_w(0).overflow_hidden().text_color(color)
      .children(segments(text, indices).map(p => p.hit ? div().flex_none().text_color(t.accent).font_bold().child(p.text) : div().flex_none().child(p.text)));
  }

  resultRows(t) {
    return (this.results ?? []).map((r, i) => {
      const { path, name, dir } = r.entry, parent = path.slice(0, Math.max(0, path.length - name.length - 1));
      const kind = kindOf(name, dir, false);
      return h_flex().id(`found-${path}`).h(28).flex_none().px(8).gap(7).items_center().rounded(7).cursor_pointer()
        .when(i === this.pick, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
        .on_click((_e, cx) => { this.pick = i; this.keepKeys(); this.openResult(r, cx); })
        .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.contextMenu({ name, dir }, path, e); })
        .child(fileIcon(t, this.iconSet, kind, 14))
        .child(div().flex_none().max_w_full().child(this.highlighted(name, r.m.name, t.foreground, t)))
        .child(div().flex_1().min_w(0).text_size(11.5).child(this.highlighted(parent, r.m.path.filter(k => k < parent.length), t.dim, t)));
    });
  }

  // The commands that open `mod` beside the terminal of this tab, or null when the tab has none.
  // An open pane of the same mod is closed first, so repeated clicks do not stack panes.
  besidePlan(mod, props) {
    const f = focused(), tab = f?.tab, all = panes();
    const target = all.find(p => p.tab === tab && p.terminal && p.pane === f?.pane)
      || all.find(p => p.tab === tab && p.terminal && p.focused)
      || all.find(p => p.tab === tab && p.terminal);
    if (!target) return null;
    const old = all.find(p => p.tab === tab && p.mod === mod);
    return [...(old ? [["pane.close", { pane: old.pane }]] : []), ["pane.split", { pane: target.pane, direction: "right", mod, props }]];
  }

  // The items of the right-click menu for one row (see files-md-menu). Programs that act on this
  // computer's files are left out for a folder on another machine; copying a path stays.
  // The edit items: new file and folder, cut, copy, paste, duplicate, rename, delete. They run on the
  // machine of the folder. With no entry, they act on the root folder (a right-click below the rows).
  editItems(entry, path, native) {
    const win = !this.on && window()?.platform === "windows", fs = win ? FS.windows : FS.posix, on = this.on;
    const nativeOf = p => win ? p.replaceAll("/", "\\") : p;
    const folder = entry ? (entry.dir ? native : nativeOf(joinRoot(this.root, parentOf(path)))) : nativeOf(this.root);
    const items = [];
    if (!entry || entry.dir) {
      items.push({ label: "New file…", icon: "file-plus", on, ask: { title: "New file", value: "" }, exec: fs.newFile(folder), sep: true });
      items.push({ label: "New folder…", icon: "folder-plus", on, ask: { title: "New folder", value: "" }, exec: fs.newFolder(folder) });
    }
    if (entry) {
      items.push({ label: "Cut", icon: "scissors", share: [CLIPBOARD, { path: native, name: entry.name, cut: true, on }], sep: true });
      items.push({ label: "Copy", icon: "copy", share: [CLIPBOARD, { path: native, name: entry.name, cut: false, on }] });
    }
    const clip = shared(CLIPBOARD);
    if (clip?.path && (clip.on ?? null) === on) {
      const into = entry && !entry.dir ? folder : entry ? native : folder;
      items.push({ label: `Paste “${clip.name}”`, icon: "clipboard-paste", on, exec: fs.paste(clip.path, into, clip.cut),
        share: clip.cut ? [CLIPBOARD, null] : undefined, sep: !entry });
    }
    if (entry) {
      items.push({ label: "Duplicate", icon: "copy-plus", on, exec: fs.duplicate(native) });
      const dot = entry.dir ? -1 : entry.name.lastIndexOf(".");
      items.push({ label: "Rename…", icon: "pencil", on, ask: { title: `Rename “${entry.name}”`, value: entry.name, select: [0, dot > 0 ? dot : entry.name.length] },
        exec: fs.rename(native), sep: true });
      items.push({ label: "Delete", icon: "trash", on, danger: true, exec: fs.remove(native, entry.dir),
        confirm: { title: win ? `Move “${entry.name}” to the Recycle Bin?` : `Delete “${entry.name}” for good? You cannot undo this.`, button: "Delete" } });
    }
    return items;
  }

  menuItems(entry, path) {
    const platform = window()?.platform, win = platform === "windows", mac = platform === "macos";
    const abs = joinRoot(this.root, path), native = !this.on && win ? abs.replaceAll("/", "\\") : abs;
    if (!entry) return this.editItems(null, "", native).map((it, i) => i === 0 ? { ...it, sep: false } : it);
    const items = [];
    if (!this.on) {
      if (!entry.dir) items.push({ label: "Open with default app", icon: "external-link", exec: win ? ["powershell", ["-NoProfile", "-Command", "& { param($p) Invoke-Item -LiteralPath $p } " + quote(native)]] : mac ? ["open", [native]] : ["xdg-open", [native]] });
      const list = shared("herdr-mods.disabled"), off = Array.isArray(list) ? list : [];
      if (!entry.dir && isImage(entry.name) && !off.includes("image-viewer")) {
        const plan = this.besidePlan("image-viewer", { file: abs, fileOn: this.on });
        if (plan) items.push({ label: "Open in Image Viewer", icon: "image", cmds: plan });
      }
      // PowerMods can uninstall the reader while this panel is open: look again for the next menu.
      this.findReader();
      if (!entry.dir && isMarkdown(entry.name) && this.reader && !off.includes("markdown-reader")) {
        const plan = this.besidePlan("markdown-reader", { file: abs, fileOn: this.on, cwd: this.root, on: this.on, treeVisible: false });
        if (plan) items.push({ label: "Open in Markdown Reader", icon: "book-open", cmds: plan });
      }
      const manager = win ? "Explorer" : mac ? "Finder" : "file manager";
      items.push(entry.dir
        ? { label: `Open in ${manager}`, icon: "folder-open", exec: win ? ["explorer", [native]] : mac ? ["open", [native]] : ["xdg-open", [native]] }
        : { label: `Show in ${manager}`, icon: "folder-open", exec: win ? ["explorer", ["/select,", native]] : mac ? ["open", ["-R", native]] : ["xdg-open", [abs.slice(0, abs.lastIndexOf("/"))]] });
      if (entry.dir) {
        items.push({ label: "Open terminal here", icon: "terminal", cmds: [["terminal.open", { folder: abs, place: "right" }]] });
        items.push({ label: "Open in new space", icon: "square-plus", cmds: [["space.new", { folder: abs, machine: "" }]] });
      }
    }
    if (this.on && !entry.dir && !isNonText(entry.name)) {
      const editor = this.preferredRemoteEditor();
      if (editor) items.push({ label: `Edit in ${editor.name}`, icon: "pencil", cmds: this.editPlan(editor, abs), closeDialog: this.dialog() });
    }
    items.push(...this.editItems(entry, path, native));
    items.push({ label: "Copy path", icon: "copy", copy: native, sep: items.length > 0 });
    items.push({ label: "Copy relative path", icon: "link", copy: path || "." });
    items.push({ label: "Copy name", icon: "type", copy: entry.name });
    return items;
  }

  contextMenu(entry, path, e) {
    if (!this.current(this.context) || (this.companion && shared("power-dock.panelMode")?.files?.mode !== "active-rw")) return;
    const items = this.menuItems(entry, path);
    // 31 px a row, 5 px padding top and bottom, 9 px a divider.
    const height = items.length * 31 + 10 + items.filter((it, i) => it.sep && i > 0).length * 9;
    // "pointer" is the last spot that the layout saw, so in a dialog it is wrong. Use the spot of the click.
    const p = e?.position, at = p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : "pointer";
    openOverlay({ mod: "files-md-menu", kind: "popup", at, width: 250, height, props: { items, on: this.on, back: this.dialog() ? "files-md.focus" : null } });
  }

  // The menu of the chosen row from the keyboard: in the middle of the window, because a row does not know its place.
  keyMenu() {
    if (!this.current(this.context) || (this.companion && shared("power-dock.panelMode")?.files?.mode !== "active-rw")) return;
    const sel = this.results !== null ? this.results[this.pick]?.entry : this.sel;
    if (this.results !== null && !sel) return;
    const items = this.menuItems(sel ? { name: nameOf(sel.path), dir: sel.dir } : null, sel?.path ?? "");
    openOverlay({ mod: "files-md-menu", kind: "dialog", width: 280, height: Math.max(200, items.length * 31 + items.filter(i => i.sep).length * 9 + 24), props: { items, on: this.on, back: "files-md.focus" } });
  }

  show(path, cx) {
    if (path && path !== this.forwardFile) this.forwardFile = null;
    this.docSearchOpen = false; this.docQuery = ""; this.docMatchIdx = 0; this.docSelection = null;
    try { this.docSearch?.set_value(""); } catch {}
    this.code?.release(); this.code = null; this.file = path; if (path) this.sel = { path, dir: false }; this.marks = 0; this.topLine = 1; this.docScroll.release(); this.docScroll = ScrollHandle.new(); this.fileError = null; this.text = null; this.rendered = false;
    this.unstage(); this.picture = null;
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    if (isImage(path)) { this.showImage(path, context, cx); return; }
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(joinRoot(root, path), { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        this.text = text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text;
        // Markdown shows rendered; the Source button in the header switches to highlighted text.
        this.rendered = isMarkdown(path);
        if (!this.rendered) this.code = this.highlight(path);
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  ensureRemoteEditors(on, cx) {
    if (!on || checking() || remoteEditorsPending.has(on)) return;
    const cached = remoteEditorsCache.get(on);
    if (cached && Date.now() - cached.at < (cached.editors.length ? REMOTE_EDITOR_TTL : REMOTE_EDITOR_RETRY)) return;
    remoteEditorsPending.add(on);
    cx.spawn(async cx => {
      try {
        const info = await probeRemoteEditors(on);
        remoteEditorsCache.set(on, info);
      } catch {
        remoteEditorsCache.set(on, { windows: false, editors: [], at: Date.now() });
      } finally {
        remoteEditorsPending.delete(on);
        cx.notify();
      }
    });
  }

  remoteEditorInfo(on = this.on) {
    return on ? remoteEditorsCache.get(on) ?? null : null;
  }

  preferredRemoteEditor(on = this.on) {
    const info = this.remoteEditorInfo(on);
    if (!info?.editors?.length) return null;
    const pref = shared("files-md.remoteEditor");
    if (typeof pref === "string" && pref && pref !== "auto") {
      const match = info.editors.find(e => e.name === pref);
      if (match) return match;
    }
    return info.editors[0];
  }

  editPlan(editor, fullPath) {
    const info = this.remoteEditorInfo();
    const norm = String(fullPath || "").replaceAll("\\", "/");
    const slash = norm.lastIndexOf("/");
    const dir = slash > 0 ? norm.slice(0, slash) : (this.root || "");
    const filePath = info?.windows ? norm.replaceAll("/", "\\") : norm;
    const folder = dir ? (info?.windows ? dir.replaceAll("/", "\\") : dir) : "";
    const base = norm.split("/").pop() || norm;
    const prefPlace = shared("files-md.remoteEditPlace");
    const place = ["right", "down", "tab"].includes(prefPlace) ? prefPlace : "right";
    const argv = [editor.cmd, filePath];
    if (place === "tab" || !focused()?.pane) {
      return [["tab.new", { ...(this.context?.space ? { space: this.context.space } : {}), name: base, ...(folder ? { folder } : {}), argv }]];
    }
    return [["terminal.open", { argv, ...(folder ? { folder } : {}), place, name: base }]];
  }

  openInRemoteEditor(editor) {
    if (!editor || !this.on) return;
    const fullPath = this.direct ? this.direct.path : (this.root && this.file ? joinRoot(this.root, this.file) : null);
    if (!fullPath) return;
    const plan = this.editPlan(editor, fullPath);
    const dlg = this.dialog();
    if (dlg) closeOverlay(dlg);
    for (const [name, args] of plan) run(name, args ?? {});
  }

  showDirect(direct, cx) {
    this.docSearchOpen = false; this.docQuery = ""; this.docMatchIdx = 0; this.docSelection = null;
    try { this.docSearch?.set_value(""); } catch {}
    this.code?.release(); this.code = null;
    this.file = direct.path.split(/[\\/]/).pop() || direct.path;
    this.on = direct.on ?? null;
    if (this.on) this.ensureRemoteEditors(this.on, cx);
    this.fileError = null; this.text = null; this.rendered = false; this.lineRange = null;
    this.unstage(); this.picture = null;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(direct.path, { on: direct.on ?? null });
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        this.text = text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text;
        this.rendered = isMarkdown(direct.path);
        this.lineRange = lineRangeOf(this.rendered ? this.renderedMd(this.text) : this.text, direct.line);
        if (!this.rendered) this.code = this.highlight(direct.path);
      } catch {
        this.fileError = "Cannot preview this file (binary, too large, or unreadable)";
      } finally {
        cx.notify();
      }
    });
  }
  // this.picture: { staged, bytes, w, h } once it is ready; this.zoom: "fit" or a scale (1 = 100%).
  showImage(path, context, cx) {
    if (context.on) { this.fileError = "Images on another machine have no preview. Use Copy path, or open the folder on this computer."; return; }
    const ext = path.split(".").pop().toLowerCase(), rel = `${IMAGE_DIR}/${hash(path)}-${Date.now().toString(36)}.${ext}`;
    this.zoom = "fit";
    cx.spawn(async cx => {
      try {
        const out = await stageImage(joinRoot(context.cwd, path), `${appHome()}/${rel}`);
        // Another file opened while the copy ran: drop this copy.
        if (this.file !== path || !this.current(context)) { if (!out.big) removeFile(`${appHome()}/${rel}`); return; }
        if (out.big) { this.fileError = `This image is larger than ${kb(IMAGE_MAX)}.`; return; }
        this.staged = rel;
        this.picture = { staged: rel, ...out };
      } catch (e) { if (this.file === path && this.current(context)) this.fileError = String(e?.message ?? e); }
      finally { cx.notify(); }
    });
  }

  unstage() {
    if (this.staged) removeFile(`${appHome()}/${this.staged}`);
    this.staged = null;
  }

  async close() { this.suspend(); this.unstage(); }

  // The size that 100% means: the image's own size, or, when it is not known (SVG, WebP, macOS,
  // Linux), the box of the visible area, which the image fits inside.
  imageBase() {
    const p = this.picture, v = this.view;
    return p.w > 0 && p.h > 0 ? { w: p.w, h: p.h, known: true } : { w: v?.width ?? 400, h: v?.height ?? 300, known: false };
  }

  // The scale on screen: in Fit, the largest that fits the preview and is not above 100%.
  imageScale() {
    if (this.zoom !== "fit") return this.zoom;
    const b = this.imageBase(), v = this.view;
    return v ? Math.min(1, v.width / b.w, v.height / b.h) : 1;
  }

  // One zoom step in or out from the scale on screen (dir 1 or -1).
  zoomStep(dir, cx) {
    const now = this.imageScale();
    const next = dir > 0 ? ZOOM_STEPS.find(s => s > now + 1e-6) : [...ZOOM_STEPS].reverse().find(s => s < now - 1e-6);
    if (next) { this.zoom = next; cx.notify(); }
  }

  setZoom(zoom, cx) {
    this.keepKeys();
    this.zoom = zoom;
    cx.notify();
  }

  // The zoom bar of the header: Fit, −, the scale (a click sets 100%), +.
  zoomBar(t) {
    const s = this.imageScale();
    return h_flex().flex_none().gap(2).items_center()
      .child(iconButton(t, "files-zoom-fit", "fit", "Fit (F)", cx => this.setZoom("fit", cx), { on: this.zoom === "fit" }))
      .child(iconButton(t, "files-zoom-out", "zoom-out", "Zoom out (−)", cx => { this.keepKeys(); this.zoomStep(-1, cx); }, { disabled: s <= ZOOM_STEPS[0] + 1e-6 }))
      .child(div().id("files-zoom-100").w(46).h(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer().hover(s => s.bg(t.hover)).tooltip("Show at 100% (0)")
        .text_size(12).text_color(this.zoom === 1 ? t.accent : t.muted).on_click((_e, cx) => this.setZoom(1, cx)).child(`${Math.round(s * 100)}%`))
      .child(iconButton(t, "files-zoom-in", "zoom-in", "Zoom in (+)", cx => { this.keepKeys(); this.zoomStep(1, cx); }, { disabled: s >= ZOOM_STEPS.at(-1) - 1e-6 }));
  }

  // The image: centered and fit in Fit, else at the chosen scale with scrollbars.
  // Ctrl + mouse wheel zooms (one step per 40 px of wheel, so a touchpad does not race).
  imageView(t) {
    const p = this.picture, b = this.imageBase(), s = this.imageScale();
    const pic = image(p.staged).flex_none().w(b.w * s).h(b.h * s);
    const box = div().id(`files-img-${this.file}`).flex_1().min_h(0).min_w(0).p(10).bg(t.canvas)
      // The space for the image: this box minus its padding. on_size_change reports px with the app zoom applied,
      // while w() and h() are unzoomed: divide.
      .on_size_change((size, cx) => {
        const view = { width: Math.max(1, unzoomed(size.width) - 20), height: Math.max(1, unzoomed(size.height) - 20) };
        if (this.view?.width !== view.width || this.view?.height !== view.height) { this.view = view; cx.notify(); }
      })
      .on_scroll_wheel((e, cx) => {
        if (!(e.modifiers?.control || e.modifiers?.platform)) return;
        cx.stop_propagation();
        this.wheel = (this.wheel ?? 0) + (e.delta?.y ?? 0);
        if (Math.abs(this.wheel) < 40) return;
        this.zoomStep(this.wheel > 0 ? 1 : -1, cx);
        this.wheel = 0;
      });
    return this.zoom === "fit"
      ? box.flex().items_center().justify_center().overflow_hidden().child(pic)
      : box.overflow_scroll().child(pic);
  }

  // A read-only, highlighted view of the text of the open file.
  highlight(path) {
    const t = theme(), ext = path.includes(".") ? path.split(".").pop().toLowerCase() : "txt";
    return EditorState.new({
      language: LANG[ext] ?? ext,
      readonly: true,
      value: this.text,
      soft_wrap: Boolean(this.softWrap),
      tab_size: 2,
      font_family: settings().font_family,
      font_size: 12,
      syntax: {
        keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4,
        type: t.ansi3, number: t.ansi1, constant: t.ansi6,
        heading: t.ansi4, strong: t.ansi3, emphasis: t.ansi5, code: t.ansi2,
        quote: t.dim, list: t.ansi6, link: t.accent,
      },
    });
  }

  toggleWrap(cx) {
    this.softWrap = !this.softWrap;
    try { localStorage.setItem("files-md.softWrap", this.softWrap ? "1" : "0"); } catch {}
    if (this.code) this.code.set_soft_wrap(this.softWrap);
    cx.notify();
  }

  // Scrolls the preview by about n lines. A ScrollHandle can only show a child, so the Markdown view has a row of
  // empty marks, one each MARK px (see preview()): show the one at the new edge.
  scrollPreview(n, cx) {
    if (this.code && !this.rendered) {
      // The editor does not tell its scroll position, so the mouse wheel does not count here. It scrolls only to its cursor: put the cursor on the line that comes into view at the edge.
      const count = this.text.split("\n").length, shown = Math.max(1, Math.floor((this.codeHeight ?? 400) / CODE_LINE));
      this.topLine = Math.max(1, Math.min(Math.max(1, count - shown + 1), (this.topLine ?? 1) + n));
      const at = lineStart(this.text, n > 0 ? Math.min(count, this.topLine + shown - 1) : this.topLine);
      this.code.set_selected_range({ start: at, end: at });
    } else if (this.rendered) {
      const top = this.docScroll.offset().y, view = this.docScroll.viewport_size().height, max = this.docScroll.content_size().height;
      const edge = n > 0 ? Math.min(max, top + view + n * 20) : Math.max(0, top + n * 20);
      this.marks = Math.floor(Math.max(0, max - 1) / MARK) + 1;
      this.docScroll.scroll_to_item(1 + Math.min(this.marks - 1, Math.round(edge / MARK)));
    }
    cx.notify();
  }

  toggleSource(cx) {
    this.rendered = !this.rendered;
    if (!this.rendered && !this.code) this.code = this.highlight(this.direct?.path ?? this.file);
    cx.notify();
  }

  openDocSearch(cx) {
    this.docSearchOpen = true;
    cx.notify();
    cx.timer.after(40, () => this.docSearch.focus());
  }

  closeDocSearch(cx) {
    this.docSearchOpen = false;
    this.docQuery = "";
    this.docMatchIdx = 0;
    this.docSearch.set_value("");
    this.docSearch.blur();
    this.keepKeys();
    cx.notify();
  }

  renderedMd(raw) {
    if (this._mdCache?.raw === raw) return this._mdCache.out;
    const out = sanitizeMarkdown(raw);
    this._mdCache = { raw, out };
    return out;
  }

  stepDocMatch(delta, cx) {
    const n = findDocMatches(this.rendered ? this.renderedMd(this.text) : this.text, this.docQuery).length;
    if (!n) return;
    this.docMatchIdx = (this.docMatchIdx + delta + n) % n;
    cx.notify();
  }

  sendSelection(text, cx) {
    const term = targetTerminal();
    if (!term) {
      notify({ title: "Files", body: "No active terminal found.", level: "warning", timeout: 3000 });
      return;
    }
    cx.spawn(async () => {
      try {
        const r = await hc(["send", term, text]);
        if (r.code !== 0) throw new Error(r.stderr || "hc send failed");
        notify({ title: "Files", body: `Sent selection to ${term}`, level: "success", timeout: 2500 });
      } catch (e) {
        notify({ title: "Files", body: String(e?.message ?? e), level: "error", timeout: 5000 });
      }
    });
  }

  rows(t) {
    return treeRows(this.entries, this.folders, TOTAL).map(row => {
      const { entry, path, depth } = row, open = this.folders.has(path), kind = kindOf(entry.name, entry.dir, open, entry.link), tip = linkTip(entry);
      return h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer()
        .when(this.sel?.path === path, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
        .when(Boolean(tip), el => el.tooltip(tip))
        .on_click((_e, cx) => this.clickRow(row, cx))
        .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.contextMenu(entry, path, e); })
        // The arrow opens or closes the folder and does not change what the second pane shows.
        .child(entry.dir ? h_flex().id(`arrow-${path}`).w(12).h(28).flex_none().items_center()
          .on_click((_e, cx) => { cx.stop_propagation(); this.keepKeys(); this.toggle(path, cx); this.remember(); })
          .child(icon(t, `chevron-${open ? "down" : "right"}`, 12, "dim")) : div().w(12).flex_none())
        .child(fileIcon(t, this.iconSet, kind, 14))
        .child(div().flex_1().min_w(0).truncate().child(entry.name));
    });
  }

  // The root folder of the tree, with the buttons that go 1 folder up and back to the project folder.
  rootBar(t) {
    const up = aboveRoot(this.root);
    return h_flex().id("files-root").h(30).flex_none().mx(6).mt(4).gap(4).items_center()
      .child(iconButton(t, "files-up", "folder-up", up ? "Go up 1 folder (←)" : "This is the top folder", cx => { this.keepKeys(); this.goUp(cx); }, { disabled: !up }))
      .child(div().id("files-root-name").flex_1().min_w(0).tooltip(this.root).child(div().truncate().text_size(12).text_color(t.muted).child(this.rootName())))
      .when(this.outside(), el => el.child(iconButton(t, "files-project", "home", "Back to the project folder", cx => { this.keepKeys(); this.goProject(cx); })));
  }

  // The filter field, the root folder, then the results or the tree.
  browser(t) {
    return v_flex().id("files-browser").size_full().min_h(0)
      .when(Boolean(this.root), el => el.child(this.filterBar(t)).child(this.rootBar(t)))
      .when(this.results !== null, el => el.child(v_flex().id("files-found").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.resultsScroll).p(6)
        .children(this.resultRows(t))
        .when(!this.results.length || this.total > this.results.length || Boolean(this.indexError), el => el.child(div().p(8).text_size(12).text_color(t.dim)
          .child(this.indexError || (!this.results.length ? (this.indexing || !this.index ? "Indexing files…" : "No match")
            : `Showing the best ${this.results.length} of ${this.total} matches`))))
        .when(this.index?.length >= INDEX_MAX, el => el.child(div().p(8).text_size(11).text_color(t.dim).child(`The filter searches the first ${INDEX_MAX.toLocaleString("en-US")} files and folders`)))))
      .when(this.results === null, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.treeScroll).p(6)
        .when(Boolean(this.root), el => el.on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.contextMenu(null, "", e); }))
        .children(this.rows(t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(this.wide(), el => el.child(h_flex().h(26).flex_none().px(12).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(div().truncate().child("↑↓ move   ← back   → open   / filter   m menu"))));
  }

  rootName() { return this.root?.split(/[\\/]/).filter(Boolean).pop() ?? this.root ?? ""; }

  // The path of the second pane: the root, the folders and the file. A click on a folder lists it.
  breadcrumb(t) {
    // About 7 px a letter, in the pane minus its buttons.
    const path = this.file ?? this.folder(), parts = crumbsOf(path, 6, (this.width - this.treeWidth() - 260) / 7 - this.rootName().length), last = parts.length - 1;
    const crumb = (id, label, to, here) => div().id(id).min_w(0).px(4).py(2).rounded(5).truncate().text_color(here ? t.foreground : t.muted)
      .when(here, el => el.font_medium().flex_1())
      .when(!here, el => el.flex_none().max_w(150).cursor_pointer().hover(s => s.bg(t.hover)).on_click((_e, cx) => { this.keepKeys(); this.openFolder(to, cx); }))
      .child(label);
    return h_flex().id("files-crumbs").flex_1().min_w(0).overflow_hidden().items_center().gap(1)
      .child(fileIcon(t, this.iconSet, kindOf("", true), 14))
      .child(crumb("crumb-root", this.rootName(), "", !parts.length))
      .children(parts.flatMap((p, i) => {
        const here = i === last, kind = here && this.file ? kindOf(p.label, false) : null;
        return [icon(t, "chevron-right", 11, "dim"), ...(kind ? [fileIcon(t, this.iconSet, kind, 14)] : []), crumb(`crumb-${i}`, p.label, p.path, here)];
      }));
  }

  treeWidth() { return Math.round(Math.min(380, Math.max(240, this.width * 0.3))); }

  // The buttons of the preview at the right of its header.
  fileButtons(t) {
    const path = this.direct?.path ?? this.file, text = this.text !== null;
    const editor = this.on && !this.picture && !String(this.fileError ?? "").startsWith("Binary file") ? this.preferredRemoteEditor() : null;
    return h_flex().flex_none().gap(2).items_center()
      .when(Boolean(this.picture), el => el.child(this.zoomBar(t)))
      .when(Boolean(this.code) && !this.rendered && !this.picture, el => el.child(iconButton(t, "files-wrap", "wrap", "Wrap long lines", cx => { this.keepKeys(); this.toggleWrap(cx); }, { on: this.softWrap })))
      .when(Boolean(editor), el => el.child(iconButton(t, "files-edit-remote", "edit", `Edit in ${editor.name} on ${this.on}`, () => this.openInRemoteEditor(editor))))
      .when(this.rendered && text, el => el.child(iconButton(t, "files-doc-find", "search", "Find in document (Ctrl+F)", cx => { this.keepKeys(); this.docSearchOpen ? this.closeDocSearch(cx) : this.openDocSearch(cx); }, { on: this.docSearchOpen })))
      .when(text && isMarkdown(path), el => el.child(iconButton(t, "files-source", this.rendered ? "source" : "rendered", this.rendered ? "Show the source" : "Show the rendered text", cx => { this.keepKeys(); this.toggleSource(cx); })))
      .when(Boolean(this.direct) && Boolean(this.dialog()), el => el.child(iconButton(t, "files-direct-close", "x", "Close", () => closeOverlay(this.dialog()))));
  }

  // The buttons of the panel: refresh (PowerDock has no folder watch) and 1 or 2 panes, when there is space for 2.
  panelButtons(t) {
    const two = this.wide();
    return h_flex().flex_none().gap(2).items_center()
      .when(this.companion && !this.direct && Boolean(this.root), el => el.child(iconButton(t, "files-refresh", "refresh", "Refresh files", cx => { this.keepKeys(); this.indexStale = true; this.refresh(cx, false); }, { on: Boolean(this.loading) })))
      .when(!this.direct && this.width >= WIDE, el => el.child(iconButton(t, "files-panes", "two-panes", two ? "Show 1 pane" : "Show 2 panes", cx => { setShared(TWO_PANES, !two); this.keepPreviewKeys(cx); cx.timer.after(60, cx => { this.fillPane(cx); cx.notify(); }); }, { on: two })));
  }

  header(t, wide) {
    const bar = h_flex().id("files-header").h(42).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border);
    const chip = el => el.when(Boolean(this.on), el => el.child(machineChip(t, this.on)));
    const note = text => div().flex_none().text_size(12).text_color(t.dim).child(text);
    const size = [this.picture?.w ? `${this.picture.w}×${this.picture.h}` : null, this.picture ? kb(this.picture.bytes) : null].filter(Boolean).join(" · ");
    if (wide) {
      const list = this.file ? null : this.entries.get(this.folder()), folders = list?.filter(e => e.dir).length ?? 0;
      return bar.when(true, chip).child(this.breadcrumb(t))
        .when(Boolean(size), el => el.child(note(size)))
        .when(Boolean(list), el => el.child(note(`${folders} folder${folders === 1 ? "" : "s"} · ${list.length - folders} file${list.length - folders === 1 ? "" : "s"}`)))
        .when(Boolean(this.file), el => el.child(this.fileButtons(t)))
        .child(this.panelButtons(t));
    }
    if (!this.file) return bar.child(icon(t, "tree", 15, "accent")).child(div().font_medium().child("Files")).when(true, chip)
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(this.rootName()))
      .child(this.panelButtons(t));
    const path = this.direct?.path ?? this.file, name = this.file.split("/").pop(), kind = kindOf(name, false);
    const at = this.direct?.line ? `:${this.direct.line}${this.direct.column ? `:${this.direct.column}` : ""}` : "";
    return bar
      .when(!this.direct, el => el.child(iconButton(t, "files-back", "arrow-left", "Back to the files (Esc)", cx => this.back(cx))))
      .child(fileIcon(t, this.iconSet, kind, 15))
      .child(div().id("files-name").flex_1().min_w(0).tooltip(path).child(div().truncate().font_medium().child(name + at)))
      .when(true, chip)
      .when(Boolean(size), el => el.child(note(size)))
      .child(this.fileButtons(t)).child(this.panelButtons(t));
  }

  // The second pane without a preview: the files of the chosen folder. The tree already shows the files of the root
  // folder, so for the root there is only a hint.
  folderList(t) {
    const folder = this.folder(), list = this.entries.get(folder);
    if (!folder) return v_flex().id("files-hint").flex_1().min_h(0).p(20).items_center().justify_center().text_color(t.dim)
      .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.root && this.contextMenu(null, "", e); })
      .child(this.error || (!this.root ? "No folder" : !list ? "Loading files…" : list.length ? "Select a folder or a file in the list on the left" : "This folder is empty"));
    const row = (id, on) => h_flex().id(id).h(30).flex_none().px(10).gap(9).items_center().rounded(7).cursor_pointer().when(on, el => el.bg(t.selected)).hover(s => s.bg(t.hover));
    return v_flex().id("files-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.listScroll).p(8)
      .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.root && this.contextMenu({ name: nameOf(folder), dir: true }, folder, e); })
      .when(Boolean(parentOf(folder)), el => el.child(row("list-up", false).on_click((_e, cx) => { this.keepKeys(); this.openFolder(parentOf(folder), cx); })
        .child(icon(t, "up", 15, "dim")).child(div().text_color(t.muted).child(nameOf(parentOf(folder))))))
      .children((list ?? []).map(entry => {
        const path = `${folder}/${entry.name}`, kind = kindOf(entry.name, entry.dir, false, entry.link), tip = linkTip(entry);
        return row(`list-${path}`, this.sel?.path === path)
          .when(Boolean(tip), el => el.tooltip(tip))
          .on_click((_e, cx) => {
            this.keepKeys();
            if (entry.dir) return this.openFolder(path, cx);
            this.openFile(path, cx);
            this.reveal(path, cx);
          })
          .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.contextMenu(entry, path, e); })
          .child(fileIcon(t, this.iconSet, kind, 16))
          .child(div().flex_1().min_w(0).truncate().child(entry.name))
          .when(entry.dir, el => el.child(icon(t, "chevron-right", 12, "dim")));
      }))
      .when(!list?.length, el => el.child(div().p(10).text_size(12).text_color(t.dim).child(list ? "This folder is empty" : this.error || (this.root ? "Loading files…" : "No folder"))));
  }

  // The open file: the find bar, the bar of the selected text, and the text or the image.
  preview(t) {
    return v_flex().id("files-preview").flex_1().min_h(0).min_w(0)
      .when(this.rendered && this.text !== null && this.docSearchOpen, el => {
        const mdText = this.renderedMd(this.text);
        const matches = findDocMatches(mdText, this.docQuery);
        const countText = matches.length ? `${(this.docMatchIdx % matches.length) + 1} / ${matches.length}` : this.docQuery.trim() ? "0 matches" : "";
        return el.child(h_flex().id("files-doc-findbar").h(36).flex_none().px(10).gap(6).items_center().bg(t.surface).border_b(1).border_color(t.border)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_key_down((e, cx) => { if (e.key === "escape") { this.closeDocSearch(cx); cx.stop_propagation(); } })
          .child(icon(t, "search", 13, "dim"))
          .child(div().flex_1().min_w(0).child(Input.new(this.docSearch).w_full().text_size(12).text_color(t.foreground)))
          .when(Boolean(countText), e => e.child(div().flex_none().text_size(11).text_color(t.dim).child(countText)))
          .when(matches.length > 1, e => e
            .child(iconButton(t, "files-find-prev", "chevron-up", "Previous match", cx => this.stepDocMatch(-1, cx)))
            .child(iconButton(t, "files-find-next", "chevron-down", "Next match (Enter)", cx => this.stepDocMatch(1, cx))))
          .child(iconButton(t, "files-find-close", "x", "Close (Esc)", cx => this.closeDocSearch(cx))));
      })
      .when(this.rendered && this.text !== null && Boolean(this.docSelection), el => {
        const mdText = this.renderedMd(this.text);
        const sel = this.docSelection;
        const rawMd = sel.range ? mdText.slice(sel.range.start, sel.range.end) : sel.text;
        return el.child(h_flex().id("files-doc-selbar").h(32).flex_none().px(10).gap(6).items_center().bg(t.raised).border_b(1).border_color(t.border)
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(sel.text.replace(/\s+/g, " ").trim()))
          .child(h_flex().id("files-sel-copy").gap(5).items_center().px(8).py(2).rounded(5).cursor_pointer().text_size(11.5).bg(t.background).border_1().border_color(t.border)
            .text_color(t.foreground).hover(s => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.write_to_clipboard(rawMd); notify({ title: "Files", body: "Copied Markdown", level: "info", timeout: 2500 }); })
            .child(icon(t, "copy", 12, "muted")).child("Copy Markdown"))
          .child(h_flex().id("files-sel-send").gap(5).items_center().px(8).py(2).rounded(5).cursor_pointer().text_size(11.5).bg(t.accent).text_color(t.accent_foreground)
            .hover(s => s.opacity(0.9))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => this.sendSelection(rawMd, cx))
            .child(icon(t, "send", 12, "accent_foreground")).child("Send to terminal")));
      })
      .child(this.rendered && this.text !== null
        // The id changes with the file, so the rendered text and its scroll start over for each one.
        ? (() => {
            const hi = /^#[0-9a-f]{6}$/i.test(t.accent || "") ? t.accent + "33" : t.selection;
            const matchHi = /^#[0-9a-f]{6}$/i.test(t.accent || "") ? t.accent + "30" : t.selection;
            const activeHi = /^#[0-9a-f]{6}$/i.test(t.ansi3 || "") ? t.ansi3 + "55" : t.selection;
            const mdText = this.renderedMd(this.text);
            let md = TextView.markdown(`files-md-${this.direct?.path ?? this.file}`, mdText || "*This file is empty.*")
              .raw_html(false).w_full().text_size(13).text_color(t.foreground).selectable(true).scrollable(false)
              .on_selection_change((s, cx) => { this.docSelection = s; cx.notify(); });
            if (this.lineRange) md = md.highlight_range(this.lineRange.start, this.lineRange.end, hi);
            if (this.docSearchOpen && this.docQuery) {
              const matches = findDocMatches(mdText, this.docQuery);
              const cur = matches.length ? this.docMatchIdx % matches.length : -1;
              matches.forEach((m, i) => { md = md.highlight_range(m.start, m.end, i === cur ? activeHi : matchHi); });
            }
            return div().id(`files-doc-${this.direct?.path ?? this.file}`).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.docScroll).relative().p(14).child(md)
              .children(Array.from({ length: this.marks }, (_, i) => div().absolute().left(0).top(i * MARK).size(1)));
          })()
        : this.picture ? this.imageView(t)
        : this.code ? v_flex().id("files-code").flex_1().min_h(0).on_size_change(size => { this.codeHeight = unzoomed(size.height); }).child(Editor.new(this.code).flex_1().min_h(0)) : this.fileError ? div().p(12).text_color(t.dim).child(this.fileError)
          : loadingRow(t, "files-md", isImage(this.file) ? "Loading image…" : "Loading file…").p(12));
  }
  render(cx) {
    if (kitOff()) { this.suspend(); return offView(); }
    if (!this.direct && !checking()) {
      if (this.paused()) {
        if (!this.resumeDue) this.suspend();
        const notice = this.companion && unsupportedContextNotice(companionContext(this.props, shared));
        return notice ? div().p(14).text_color(theme().muted).child(notice) : div();
      }
      if (this.resumeDue || JSON.stringify(this.source()) !== this.context?.key) this.resume(cx, true);
    }
    this.useIconSet(cx);
    const t = theme(), wide = this.wide();
    return v_flex().id("files").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_mouse_down("back", (_e, cx) => {
        if (this.direct || !this.file) return;
        this.back(cx);
        cx.stop_propagation();
      })
      .on_mouse_down("forward", (_e, cx) => {
        if (this.file || !this.forwardFile) return;
        const p = this.forwardFile;
        this.forwardFile = null;
        this.openFile(p, cx);
        cx.stop_propagation();
      })
      .on_size_change((size, cx) => {
        const width = unzoomed(size.width);
        if (Math.abs(width - this.width) < 1) return;
        const was = this.wide();
        this.width = width;
        this.openLast(cx);
        if (was && !this.wide() && this.file) this.keepPreviewKeys(cx);
        if (!was) this.fillPane(cx);
        cx.notify();
      })
      // Esc in the preview goes back to the tree or the results. Else, in a dialog, Esc closes it
      // (the filter field handles its own Esc first).
      .on_key_down((e, cx) => {
        // Zoom keys of an image: + or = in, - out, 0 for 100%, f for Fit.
        const mine = this.handle.is_focused();
        if (mine && this.picture && ["+", "=", "-", "0", "f"].includes(e.key) && !e.modifiers?.control && !e.modifiers?.alt) {
          if (e.key === "0") this.setZoom(1, cx);
          else if (e.key === "f") this.setZoom("fit", cx);
          else this.zoomStep(e.key === "-" ? -1 : 1, cx);
          cx.stop_propagation();
          return;
        }
        if (e.key === "f" && (e.modifiers?.control || e.modifiers?.platform) && Boolean(this.file) && this.rendered && this.text !== null) {
          this.openDocSearch(cx);
          cx.stop_propagation();
          return;
        }
        if (e.key !== "escape") {
          if (mine && this.navigate(e, cx)) cx.stop_propagation();
          return;
        }
        if (this.docSearchOpen) { this.closeDocSearch(cx); cx.stop_propagation(); return; }
        if (this.direct && this.dialog()) closeOverlay(this.dialog());
        // The editor has the keyboard (→ on a file, or a click in it): Esc gives it back to the tree.
        else if (this.wide() && this.file && !mine) this.keepKeys();
        else if (this.results !== null && (this.wide() || !this.file)) this.clearFilter(cx);
        else if (this.file && !this.direct) this.back(cx);
        else if (this.dialog()) closeOverlay(this.dialog());
        // In the side panel, the keyboard goes back to the terminal of the tab: a field that lets it go does that.
        else if (mine && !this.companion && panes().some(p => p.terminal && p.tab === focused()?.tab)) { this.filter.focus(); this.filter.blur(); }
        else return;
        cx.stop_propagation();
      })
      .when(!wide, el => el.child(this.header(t, false)).child(this.file ? this.preview(t) : div().flex_1().min_h(0).child(this.browser(t))))
      .when(wide, el => el.child(div().flex().flex_row().flex_1().min_h(0)
        .child(div().w(this.treeWidth()).h_full().flex_none().border_r(1).border_color(t.border).child(this.browser(t)))
        .child(v_flex().flex_1().min_w(0).h_full().child(this.header(t, true)).child(this.file ? this.preview(t) : this.folderList(t)))));
  }
}

export default withDialog(Files, "files-md");
