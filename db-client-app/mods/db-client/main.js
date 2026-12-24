// Database: a client for SQL Server, PostgreSQL, SQLite and driver plugins.
//
// The workbench is 1 screen (the tree at the left, tabs at the right) that opens in a modal, in a window (PowerDock,
// or a floating window) or in a tab. A local Node helper (helper/server.mjs) holds the drivers and the sessions, so
// a query or a transaction goes on when the workbench closes. The parts of this class are in tree.js, editor.js,
// table.js, menus.js and sheets.js.

import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { appHome, checking, closeOverlay, nextCommand, notify, openOverlay, panes, props, run, setShared, shared, spaces, theme } from "herdr";
import { rpc } from "./client.js";
import { editorMethods } from "./editor.js";
import { moveCell, pickedRows } from "./grid.js";
import { menuMethods } from "./menus.js";
import { sheetMethods } from "./sheets.js";
import { MOD, S, activeTab, connection, dialectOf, driver, homeDatabase, objectName, place, setPlace, uid } from "./state.js";
import { changeCount, tableMethods } from "./table.js";
import { treeMethods } from "./tree.js";
import { quotePath } from "./sql-text.js";
import { CLEAR, button, empty, envColor, ico, iconButton, kbd, spinner, tint, zoom } from "./ui.js";

// The mods-hub can turn this mod off (shared "herdr-mods.disabled"). Then it draws nothing and closes its overlay.
const kitOff = () => { const v = shared("herdr-mods.disabled"); return Array.isArray(v) && v.includes(MOD); };
const offView = () => { const o = props()?.overlay; if (o) closeOverlay(o); return div(); };

const PANEL = "database"; // the id in dock/panels.json, and of the panel in PowerDock
const dockReady = () => { const v = shared("herdr-mods.disabled"); return !(Array.isArray(v) && v.includes("power-dock")) && Boolean(shared("power-dock.movable")?.includes(PANEL) || dockState()); };
const dockState = () => { const s = shared("power-dock.routing")?.panels?.[PANEL]?.state; return s && s !== "local" ? s : null; };

/** True in the PowerDock window, which has its own buttons to move a panel. */
const inDock = () => /[\\/]herdr-power-dock[\\/]?$/.test(appHome());

/** Opens the workbench in a place: "modal", "window" or "tab". */
function openAt(where) {
  if (where === "tab") {
    const ids = new Set(spaces().find((s) => s.active)?.tabs.map((x) => x.id) ?? []), open = panes().find((p) => p.mod === MOD && ids.has(p.tab));
    return open ? run("pane.focus", { pane: open.pane }) : run("tab.new", { name: "Database", mod: MOD, props: { place: "tab" } });
  }
  if (where === "window" && dockReady()) return setShared("power-dock.barAction", { panelId: PANEL, action: dockState() ? "focus" : "move-tab", direct: true, id: uid(), at: Date.now() });
  openOverlay(where === "window" ? { mod: MOD, kind: "window", key: MOD, width: 0.75, height: 0.8, props: { place: "window" } } : { mod: MOD, kind: "dialog", modal: true, width: 0.94, height: 0.92, props: { place: "modal" } });
}

export default class Database extends View {
  init(given, cx) {
    const p = (given && Object.keys(given).length ? given : props()) || {};
    this.overlay = p.overlay ?? null;
    this.place = p.place ?? (this.overlay ? "modal" : "tab");
    this.handle = cx.focus_handle();
    this.editors = new Map(); this.wheres = new Map();
    this.wants = []; this.sheet = null; this.menu = null; this.strip = null; this.grid = null; this.drag = null; this.cellEdit = null; this.inTree = false;
    if (kitOff()) return;
    // `mod.open` makes a dialog. When the person chose an other place, the dialog closes and the workbench opens there.
    if (this.overlay && !p.place && place() !== "modal" && !checking()) { this.leaving = true; cx.timer.after(1, () => { closeOverlay(this.overlay); openAt(place()); }); return; }
    this.initTree();
    this.handle.focus();
    if (checking()) return;
    // Runs what later() collected. A timer callback has a live cx, which new text fields and editors need.
    cx.spawn(async (cx) => {
      for (;;) {
        if (!this.wants.length) await new Promise((r) => { this.pump = r; });
        this.pump = null;
        await new Promise((done) => cx.timer.after(1, (cx) => { try { for (const f of this.wants.splice(0)) f(cx); } finally { cx.notify(); done(); } }));
      }
    });
    cx.spawn(async (cx) => { for (;;) { this.command(await nextCommand(), cx); cx.notify(); } });
    this.start(cx);
    cx.timer.every(1000, (cx) => { if ([...S.runs.values()].some((r) => r.state === "running")) cx.notify(); });
    cx.timer.every(30_000, (cx) => { if (S.ready) cx.spawn(async (cx) => { for (const n of await rpc(cx, "notes").catch(() => [])) { const r = S.runs.get(n.tab); if (r) r.tx = false; notify({ title: "Database", body: n.text, level: "warning", timeout: 8000 }); } }); });
  }
  start(cx) {
    S.problem = null;
    cx.spawn(async (cx) => {
      try {
        if (!S.ready) {
          const w = await rpc(cx, "workspace.get");
          Object.assign(S, { tabs: w.tabs ?? [], active: w.active, favorites: w.favorites ?? [], queries: w.queries ?? [], treeWidth: w.layout?.treeWidth ?? S.treeWidth, split: w.layout?.split ?? S.split });
          S.agents = await rpc(cx, "agent.list");
        }
        [S.drivers] = [await rpc(cx, "drivers.list"), await this.readConnections(cx)];
        // The helper can hold work from before: a running query, or an open transaction.
        for (const x of S.tabs.filter((y) => y.kind === "sql" && !S.runs.has(y.id))) {
          const r = await rpc(cx, "run.ofTab", { tab: x.id });
          if (r.job) { const g = { job: r.job, base: 0, state: "running", started: Date.now(), messages: [], sets: [], at: 0, grids: [], pages: [], tx: r.tx }; S.runs.set(x.id, g); }
        }
        S.ready = true;
      } catch (e) { S.problem = { code: e.code, message: e.message }; }
      this.later((cx) => {
        if (!S.ready) return cx.notify();
        for (const x of S.tabs) { const r = S.runs.get(x.id); if (r?.state === "running") cx.spawn((cx) => this.follow(cx, x, r)); }
        this.select(activeTab()?.id ?? S.tabs[0]?.id ?? null, cx);
      });
    });
  }
  async readConnections(cx) { S.connections = await rpc(cx, "conn.list"); cx.notify(); }
  async reload(cx) { this.act(cx, async (cx) => { S.drivers = await rpc(cx, "drivers.list"); await this.readConnections(cx); }); }
  /** Drops what the tree knows about a connection. */
  forget(id) { for (const m of [S.data, S.errors]) for (const k of [...m.keys()]) if (k === id || k.split("|")[1] === id) m.delete(k); for (const k of [...S.open]) if (k !== id && k.split("|")[1] === id) S.open.delete(k); }

  close() {
    const list = S.tabs.filter((x) => S.runs.get(x.id)?.tx), busy = [...S.runs.values()].filter((r) => r.state === "running").length;
    if (this.moving || this.leaving) return;
    if (list.length) notify({ title: "Database: a transaction is open", body: `${list.map((x) => x.title).join(", ")}. It rolls back after 10 minutes without use.`, level: "warning", timeout: 8000, action: { name: "mod.open", args: { name: MOD } } });
    else if (busy) notify({ title: "Database: a query still runs", body: "Open Database again to see its result.", level: "info", timeout: 5000 });
  }

  // ---- helpers
  /** Runs async work. An error shows as a notification. */
  act(cx, fn) { cx.spawn(async (cx) => { try { await fn(cx); } catch (e) { if (!e.quiet) notify({ title: "Database", body: e.message, level: "error", timeout: 8000 }); } cx.notify(); }); }
  /** Work for just after this moment, with a fresh cx: state objects need a handler, and render cannot start work. */
  later(fn) { this.wants.push(fn); this.pump?.(); }
  toast(title, cx) { notify({ title, level: "success", timeout: 2500 }); cx?.notify?.(); }
  /** Runs `fn` again after the person gives a missing password, or after npm installs the packages of a driver. */
  async guard(cx, id, fn) {
    for (;;) {
      try { return await fn(); } catch (e) {
        const c = connection(id), refused = e.code === "LOGIN" && ["ask", "store"].includes(c?.secret);
        if (e.code === "PASSWORD" || refused) {
          const password = await this.ask((cx) => this.askPassword(cx, id, refused ? e.message : ""));
          if (password === null) throw Object.assign(e, { quiet: true });
          await rpc(cx, "conn.password", { id, password });
          S.failed.clear();
        } else if (e.code === "NEEDS_INSTALL") await this.installDriver(cx, e.driver ?? connection(id)?.driver);
        else throw e;
      }
    }
  }
  /** A question from inside async work: the sheet opens in a handler. */
  ask(open) { return new Promise((resolve) => this.later((cx) => open(cx).then(resolve))); }
  async installDriver(cx, id) {
    notify({ title: `Installing the packages of ${driver(id)?.name ?? id}`, body: "npm runs 1 time for each driver.", level: "info", timeout: 5000 });
    await this.task(cx, await rpc(cx, "drivers.install", { driver: id }));
  }
  input({ value = "", placeholder = "", change = null, submit = null } = {}) {
    const s = InputState.new({ value, placeholder });
    if (change) s.on("change", (_e, cx) => change(s.value(), cx));
    if (submit) s.on("submit", (_e, cx) => submit(s.value(), cx));
    s.on("focus", () => { this.grid = null; this.inTree = false; this.strip = null; });
    return s;
  }
  persist(cx) {
    if (!S.ready) return;
    S.saving = (S.saving ?? 0) + 1;
    const mine = S.saving;
    cx.timer.after(700, (cx) => { if (mine === S.saving) cx.spawn((cx) => this.saveNow(cx)); });
  }
  saveNow(cx) {
    const tabs = S.tabs.map(({ id, kind, title, connection, database, sql, autoCommit, object, query }) => ({ id, kind, title, connection, database, sql, autoCommit, object, query }));
    return rpc(cx, "workspace.set", { patch: { tabs, active: S.active, favorites: S.favorites, queries: S.queries, layout: { treeWidth: S.treeWidth, split: S.split } } }).catch(() => {});
  }

  // ---- tabs
  active() { return activeTab(); }
  select(id, cx) {
    if (this.cellEdit) this.endEdit(true, cx);
    const x = S.tabs.find((y) => y.id === id);
    S.active = x?.id ?? null;
    this.strip = null; this.grid = null;
    if (x) { this.ensureEditor(x); this.ensureTable(x, cx); if (x.kind === "sql" && !this.sheet) this.focusEditor(x, cx); }
    cx.notify();
  }
  addTab(x, cx) { S.tabs.push(x); this.select(x.id, cx); this.persist(cx); return x; }
  newSql(target, cx, { sql = "", title = null, query = null } = {}) {
    target ??= this.target();
    const c = connection(target?.connection);
    if (!c) return null;
    let n = 1;
    while (S.tabs.some((x) => x.title === `SQL ${n}`)) n++;
    return this.addTab({ id: uid(), kind: "sql", title: title ?? `SQL ${n}`, connection: c.id, database: target.database ?? homeDatabase(c.id), sql, autoCommit: c.autoCommit !== false, query }, cx);
  }
  openData(r, cx) {
    const same = S.tabs.find((x) => x.kind === "data" && x.connection === r.connection && x.database === (r.database ?? null) && x.object.schema === r.object.schema && x.object.name === r.object.name);
    if (same) return this.select(same.id, cx);
    const { kind, schema, name } = r.object;
    this.addTab({ id: uid(), kind: "data", title: name, connection: r.connection, database: r.database ?? null, object: { kind, schema, name } }, cx);
  }
  newSelect(r, cx) {
    const d = dialectOf(r.connection), path = quotePath([r.object.schema, r.object.name], d);
    this.newSql(r, cx, { sql: d.paging === "fetch" ? `SELECT TOP 100 *\nFROM ${path};\n` : `SELECT *\nFROM ${path}\nLIMIT 100;\n` });
  }
  openSource(r, cx) { this.act(cx, async (cx) => { const { sql } = await this.guard(cx, r.connection, () => rpc(cx, "tree.ddl", { connection: r.connection, database: r.database, object: r.object })); this.later((cx) => this.newSql(r, cx, { sql, title: r.object.name })); }); }
  dropObject(r, verb, cx) {
    this.act(cx, async (cx) => {
      const c = connection(r.connection), o = r.object, production = c.environment === "production", drop = verb === "DROP", sql = `${drop ? `DROP ${o.kind.toUpperCase()}` : verb} ${quotePath([o.schema, o.name], dialectOf(c.id))}${o.args != null ? `(${o.args})` : ""}`;
      const text = drop || c.driver !== "sqlite" ? sql : `DELETE FROM ${quotePath([o.schema, o.name], dialectOf(c.id))}`;
      if (!(await this.confirm(cx, { title: `${drop ? "Drop" : "Truncate"} ${objectName(o)}`, text: `${c.name}${r.database ? ` · ${r.database}` : ""}. You cannot undo it.`, list: text, danger: true, label: drop ? "Drop" : "Truncate", word: production ? o.name : null }))) return;
      const tab = `drop-${uid()}`, { job } = await rpc(cx, "run.start", { tab, connection: c.id, database: r.database, sql: text, confirmed: true });
      let s;
      do s = await rpc(cx, "run.poll", { job, wait: 1000 }); while (s.state === "running");
      await rpc(cx, "tab.close", { tab });
      if (s.error) throw new Error(s.error.message);
      this.toast(`${objectName(o)} ${drop ? "dropped" : "truncated"}`, cx);
      this.loadObjects(cx, c.id, r.database ?? null, true);
    });
  }
  closeTab(id, cx) {
    const x = S.tabs.find((y) => y.id === id), n = x?.kind === "data" ? changeCount(S.tables.get(id)) : 0, tx = S.runs.get(id)?.tx, busy = S.runs.get(id)?.state === "running";
    const go = (cx) => {
      const i = S.tabs.findIndex((y) => y.id === id);
      if (i < 0) return;
      S.tabs.splice(i, 1);
      this.editors.get(id)?.release(); this.wheres.get(id)?.release();
      for (const m of [this.editors, this.wheres, S.runs, S.tables]) m.delete(id);
      if (S.active === id) this.select((S.tabs[i] ?? S.tabs[i - 1])?.id ?? null, cx);
      this.act(cx, (cx) => rpc(cx, "tab.close", { tab: id }));
      this.persist(cx);
    };
    if (!n && !tx && !busy) return go(cx);
    this.act(cx, async (cx) => { if (await this.confirm(cx, { title: `Close ${x.title}?`, text: tx ? "The open transaction rolls back." : busy ? "The running query is cancelled." : `${n} unsaved change${n === 1 ? "" : "s"} will be lost.`, danger: true, label: "Close" })) this.later(go); });
  }
  changeDatabase(x, id, database, cx) {
    const r = S.runs.get(x.id);
    if (r?.tx || r?.state === "running") return void notify({ title: "End the query or the transaction first", level: "warning", timeout: 3000 });
    if (x.connection !== id) x.autoCommit = connection(id)?.autoCommit !== false;
    Object.assign(x, { connection: id, database });
    this.persist(cx);
    this.act(cx, async (cx) => { await rpc(cx, "tab.close", { tab: x.id }); S.runs.delete(x.id); if (!S.data.has(id)) await this.loadConnection(cx, id); x.database ??= homeDatabase(id); });
  }
  disconnect(ids, cx) {
    this.act(cx, async (cx) => {
      const tx = S.tabs.filter((x) => ids.includes(x.connection) && S.runs.get(x.id)?.tx);
      if (tx.length && !(await this.confirm(cx, { title: "Roll back the open transactions?", text: tx.map((x) => x.title).join(", "), danger: true, label: "Close" }))) return;
      for (const id of ids) { await rpc(cx, "conn.disconnect", { id }); this.forget(id); S.open.delete(id); for (const x of S.tabs) if (x.connection === id && S.runs.get(x.id)) S.runs.get(x.id).tx = false; }
      await this.readConnections(cx);
    });
  }

  // ---- places
  moveTo(where, cx) { if (where === this.place) return; this.moving = true; this.act(cx, async (cx) => { await this.saveNow(cx); this.leave(); openAt(where); }); }
  keepPlace(where, cx) { setPlace(where); this.toast("Saved. The settings of PowerMods have it too", cx); }
  leave() { if (this.overlay) closeOverlay(this.overlay); else { const p = panes().find((x) => x.mod === MOD && x.focused) ?? panes().find((x) => x.mod === MOD); if (p) run("pane.close", { pane: p.pane }); } }
  openHub() { setShared("mods-hub", { ...(shared("mods-hub") ?? {}), tab: "settings", section: MOD }); run("mod.open", { name: "mods-hub" }); }

  // ---- menus, drags and keys
  openMenu(e, items, cx) {
    // A click event has no position: the last move of the mouse has it.
    const at = e.position ?? this.mouse ?? { x: 0, y: 0 }, z = zoom(), o = this.origin ?? { x: 0, y: 0 };
    this.menu = { x: (at.x - o.x) / z, y: (at.y - o.y) / z, items, at: -1 };
    this.handle.focus();
    cx.timer.after(40, () => { if (this.menu) this.handle.focus(); });
    cx.notify();
  }
  pickItem(i, cx) { const m = this.menu.items[i]; if (!m || m === "-" || m.disabled) return; this.menu = null; m.run(cx); cx.notify(); }
  startDrag(d) { this.drag = d; }
  focusGrid(g, src, on, cx) { if (this.cellEdit) this.endEdit(true, cx); this.grid = { g, src, on: on ?? this.dataOn }; this.inTree = false; this.strip = null; this.handle.focus(); cx.timer.after(40, () => { if (this.grid) this.handle.focus(); }); }
  focusTree(cx) { this.grid = null; this.inTree = true; this.strip = null; this.handle.focus(); cx.timer.after(40, () => { if (this.inTree) this.handle.focus(); }); }

  onKey(e, cx) {
    const m = e.modifiers ?? {}, ctrl = m.control || m.platform, k = e.key, x = this.active(), done = () => { cx.stop_propagation(); cx.notify(); };
    if (this.menu) {
      const n = this.menu.items.length, step = (d) => { let i = this.menu.at; do i = (i + d + n) % n; while (this.menu.items[i] === "-" || this.menu.items[i].disabled); this.menu.at = i; };
      if (k === "escape") this.menu = null; else if (k === "down") step(1); else if (k === "up") step(-1); else if (k === "enter") this.pickItem(this.menu.at, cx);
      return done();
    }
    if (this.sheet) { if (k === "escape") { this.closeSheet(cx); done(); } else if (k === "enter" && !e.is_held) { if (this.sheet.submit) this.submitSheet(cx); else this.closeSheet(cx); done(); } return; }
    if (this.cellEdit) { if (k === "escape") { this.endEdit(false, cx); done(); } else if (k === "tab") { const { tab, r, c } = this.cellEdit, d = S.tables.get(tab); this.endEdit(true, cx); if (c + 1 < d.columns.length) this.later((cx) => this.editCell(x, r, c + 1, cx)); done(); } return; }
    const s = this.strip;
    if (s) {
      if (k === "escape") { this.strip = null; return done(); }
      if (ctrl && (k === "j" || k === "k")) { s.at = (s.at + (k === "j" ? 1 : s.items.length - 1)) % s.items.length; return done(); }
    }
    if (ctrl && k === "enter" && x?.kind === "sql") { this.runSql(x, m.shift ? "all" : "here", cx); return done(); }
    if (ctrl && k === "space" && x?.kind === "sql") { this.complete(x, cx, true); return done(); }
    if (ctrl && k === "t") { this.newSql(null, cx); return done(); }
    if (ctrl && k === "w" && x) { this.closeTab(x.id, cx); return done(); }
    if (ctrl && k === "h") { this.openHistory(cx); return done(); }
    if (ctrl && k === "i" && x?.kind === "sql") { this.openAgent(x, cx); return done(); }
    if (ctrl && k === "s" && x) { if (x.kind === "sql") this.openSaveQuery(x, cx); else this.saveChanges(x, cx); return done(); }
    if (ctrl && k === "f" && !this.grid) { this.search.focus(); return done(); }
    if (k === "f5") { if (this.inTree && this.treeAt) this.refreshRow(this.treeAt, cx); else if (x?.kind === "data") this.readPage(x, {}, cx); else if (x) this.runSql(x, "here", cx); return done(); }
    if (k === "escape") {
      if (S.runs.get(x?.id)?.state === "running") this.cancelRun(x, cx); else if (this.search.value() || S.search) { this.search.set_value(""); this.query = ""; S.search = null; } else if (this.overlay && this.place === "modal") closeOverlay(this.overlay); else return;
      return done();
    }
    if (this.inTree && !ctrl && !m.alt && this.treeKey(e, cx)) return done();
    const G = this.grid;
    if (!G) return;
    const { g, src, on } = G, move = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1], pageup: [-20, 0], pagedown: [20, 0] }[k];
    if (move) moveCell(g, src, ...move);
    else if (k === "home") moveCell(g, src, ctrl ? -1e9 : 0, ctrl ? 0 : -1e6); else if (k === "end") moveCell(g, src, ctrl ? 1e9 : 0, ctrl ? 0 : 1e6);
    else if (ctrl && k === "a") g.rows = new Set(Array.from({ length: Math.min(src.count, 10_000) }, (_v, i) => i));
    else if (ctrl && k === "c") { const rows = pickedRows(g), v = g.cell && src.row(g.cell.r)?.[g.cell.c]; if (rows.length <= 1 && g.cell && (v === null || typeof v !== "object")) { cx.write_to_clipboard(v == null ? "" : String(v)); this.toast("Value copied", cx); } else if (rows.length) on.copy(rows, "tsv", cx); } else if (k === "enter" && g.cell) (on.view ?? on.open)(g.cell.r, g.cell.c, cx);
    else if (k === "delete" && g.rows.size) on.remove?.(cx); else return;
    done();
  }

  /** Commands for tests: `herdr-app do db-client.<name>`. */
  command(c, cx) {
    const name = String(c), r = this.rows?.[this.rows.findIndex((y) => y.id === this.treeAt?.id)];
    if (name === "focus") this.handle.focus();
    else if (name === "new") this.openConnection(null, cx); else if (name === "sql") this.newSql(null, cx); else if (name === "run") { if (this.active()?.kind === "sql") this.runSql(this.active(), "all", cx); } else if (name === "history") this.openHistory(cx); else if (name === "detect") this.openDetect(cx); else if (name === "agent") { if (this.active()?.kind === "sql") this.openAgent(this.active(), cx); } else if (name === "esc") this.onKey({ key: "escape" }, { stop_propagation() {}, notify() {}, timer: cx.timer, spawn: (f) => cx.spawn(f) });
    else if (["down", "up", "left", "right", "enter"].includes(name)) this.treeKey({ key: name }, cx); else if (name === "menu" && r) this.openMenu({ position: { x: 200, y: 200 } }, this.rowMenu(r), cx);
    else if (["modal", "window", "tab"].includes(name)) this.moveTo(name, cx);
  }

  // ---- drawing
  render(cx) {
    if (kitOff()) return offView();
    if (this.leaving) return div();
    const t = theme(), x = this.active(), narrow = (this.width ?? 1000) < 620;
    let main;
    if (S.problem) main = empty(t, "alert", S.problem.code === "NO_NODE" ? "Node.js is needed" : "The helper did not start", S.problem.message, button(t, "again", "Try again", (cx) => this.start(cx), { symbol: "refresh" }));
    else if (!S.ready) main = empty(t, null, "Starting…");
    else main = h_flex().size_full().min_h(0).items_start().when(!narrow || !x, (e) => e.child(this.renderTree(t)).child(div().id("tree-edge").w(4).h_full().flex_none().bg(t.border).cursor_col_resize().hover((s) => s.bg(t.accent))
      .on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); const from = S.treeWidth; this.startDrag({ x: ev.position.x, y: ev.position.y, move: (dx) => { S.treeWidth = Math.max(210, Math.min((this.width ?? 1000) * 0.55, from + dx)); }, end: (cx) => this.persist(cx) }); })))
      .child(v_flex().flex_1().min_w(0).h_full().child(this.renderTabs(t))
        .child(div().id("pane").flex_1().min_h(0).w_full().on_size_change((s, cx) => { const h = s.height / zoom(); if (h !== this.paneH) { this.paneH = h; cx.notify(); } })
          .child(!x ? this.renderStart(t) : x.kind === "sql" ? this.renderSql(t, x) : this.renderData(t, x))));
    return v_flex().id("db-client").relative().size_full().min_h(0).overflow_hidden().bg(t.surface).text_color(t.foreground).text_size(13).track_focus(this.handle)
      .on_size_change((s, cx) => { this.width = s.width / zoom(); this.height = s.height / zoom(); cx.notify(); })
      .on_key_down((e, cx) => this.onKey(e, cx))
      .on_mouse_move((e) => { this.mouse = e.position; if (e.local_position) this.origin = { x: e.position.x - e.local_position.x, y: e.position.y - e.local_position.y }; })
      .on_window_mouse_move((e, cx) => { const d = this.drag; if (!d) return; if (e.pressed_button !== "left") { this.drag = null; return; } this.dragged = true; d.move((e.position.x - d.x) / zoom(), (e.position.y - d.y) / zoom()); cx.notify(); })
      .on_window_mouse_up("left", (_e, cx) => { if (!this.drag) return; this.drag.end?.(cx); this.drag = null; cx.timer.after(60, () => { this.dragged = false; }); })
      .child(this.renderHead(t)).child(div().flex_1().min_h(0).w_full().child(main))
      .when(Boolean(this.sheet), (e) => e.child(this.renderSheet(t))).when(Boolean(this.menu), (e) => e.child(this.renderMenu(t)));
  }
  renderHead(t) {
    const live = S.connections.filter((c) => c.connected).length;
    return h_flex().w_full().h(38).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border).bg(t.chrome ?? t.surface)
      .child(ico("database", 15, t.accent)).child(div().text_size(13).font_medium().child("Database")).child(div().text_size(11.5).text_color(t.dim).child(live ? `${live} open connection${live === 1 ? "" : "s"}` : ""))
      .child(div().flex_1())
      .when(!inDock(), (e) => e.child(iconButton(t, "place", { modal: "panel", window: "window", tab: "tab" }[this.place] ?? "panel", (cx, e) => this.openMenu(e, this.placeMenu(), cx), { tooltip: "Open in a modal, a window or a tab" })))
      .when(Boolean(this.overlay), (e) => e.child(iconButton(t, "close", "close", () => closeOverlay(this.overlay), { tooltip: "Close" })));
  }
  renderTabs(t) {
    return h_flex().id("tabs").w_full().h(34).flex_none().items_center().bg(t.surface).border_b(1).border_color(t.border).overflow_x_scroll().children(S.tabs.map((x) => {
      const on = x.id === S.active, c = connection(x.connection), n = x.kind === "data" ? changeCount(S.tables.get(x.id)) : 0, r = S.runs.get(x.id);
      return h_flex().id(`tab-${x.id}`).h_full().max_w(210).flex_none().pl(10).pr(5).gap(6).items_center().cursor_pointer().border_r(1).border_color(t.border).bg(on ? t.background : CLEAR).when(!on, (e) => e.hover((s) => s.bg(t.hover)))
        .tooltip([x.title, c?.name, x.database].filter(Boolean).join(" · ")).on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.select(x.id, cx); }).on_mouse_down("middle", (_e, cx) => this.closeTab(x.id, cx))
        .child(r?.state === "running" ? spinner(t, 12) : ico(x.kind === "data" ? (x.object.kind === "view" ? "view" : "table") : "sql", 12, c ? envColor(t, c.environment) : t.dim))
        .child(div().min_w(0).truncate().text_size(12).text_color(on ? t.foreground : t.muted).child(x.title)).when(n > 0 || Boolean(r?.tx), (e) => e.child(div().size(6).flex_none().rounded(3).bg(t.ansi3)))
        .child(iconButton(t, `tx-${x.id}`, "close", (cx) => this.closeTab(x.id, cx), { size: 18, tooltip: "Close (Ctrl+W)" }));
    })).child(iconButton(t, "tab-new", "plus", (cx) => this.newSql(null, cx), { tooltip: "New SQL editor (Ctrl+T)", disabled: !this.target() }));
  }
  renderStart(t) {
    const line = (keys, label) => h_flex().w(270).gap(8).items_center().text_size(12).text_color(t.muted).child(div().flex_1().child(label)).children(keys.map((k) => kbd(t, k)));
    return v_flex().size_full().items_center().justify_center().gap(9).child(h_flex().size(52).mb(6).rounded(26).items_center().justify_center().bg(tint(t.accent, "1a")).child(ico("database", 24, t.accent)))
      .child(line(["Ctrl+T"], "New SQL editor")).child(line(["Ctrl+↵"], "Run the statement at the cursor")).child(line(["Ctrl+I"], "Write SQL with an agent")).child(line(["Ctrl+H"], "History and saved queries")).child(line(["Ctrl+F"], "Filter the tree"));
  }
  renderMenu(t) {
    const m = this.menu, W = 270, H = m.items.reduce((n, i) => n + (i === "-" ? 9 : 27), 10), max = Math.max(120, (this.height ?? 700) - 16), h = Math.min(H, max);
    return div().id("menu-back").absolute().inset_0().on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.menu = null; cx.notify(); }).on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu = null; cx.notify(); }).on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(v_flex().id("menu").absolute().left(Math.max(8, Math.min(m.x, (this.width ?? 1000) - W - 8))).top(Math.max(8, Math.min(m.y, (this.height ?? 700) - h - 8))).w(W).h(h).p(5).rounded(9).bg(t.popover).border_1().border_color(t.border).shadow_lg().overflow_y_scroll().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .children(m.items.map((i, n) => (i === "-" ? div().w_full().h(1).my(4).flex_none().bg(t.border) : h_flex().id(`mi-${n}`).w_full().h(27).flex_none().px(8).gap(8).items_center().rounded(6).text_size(12.5).text_color(i.danger ? t.ansi1 : t.foreground).opacity(i.disabled ? 0.4 : 1).bg(n === m.at ? t.hover : CLEAR)
          .when(!i.disabled, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); this.pickItem(n, cx); }))
          .child(div().w(14).flex_none().child(i.on ? ico("check", 13, t.accent) : i.symbol ? ico(i.symbol, 13, i.danger ? t.ansi1 : t.muted) : div())).child(div().flex_1().min_w(0).truncate().child(i.label)).when(Boolean(i.key), (e) => e.child(div().text_size(10.5).text_color(t.dim).child(i.key)))))));
  }
}

Object.assign(Database.prototype, treeMethods, editorMethods, tableMethods, menuMethods, sheetMethods);
