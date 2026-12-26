// The left column: the toolbox, the filters and the tree of connections, databases and objects.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { notify } from "herdr";
import { rpc } from "./client.js";
import { S, activeTab, connection, dbKey, driver, driverOf, hasRows, homeDatabase, objectName, snapshotLabel, snapshotOf } from "./state.js";
import { CLEAR, ENV_LABEL, button, chip, envColor, ico, iconButton, plural, field, spinner, tint, zoom } from "./ui.js";

const ROW = 25;
// The kinds of objects: [kind, label of the group, icon, type filter].
const GROUPS = [["table", "Tables", "table", "table"], ["view", "Views", "view", "view"], ["materialized view", "Materialized views", "view", "view"], ["procedure", "Procedures", "routine", "routine"], ["function", "Functions", "routine", "routine"],
  ["trigger", "Triggers", "zap", "other"], ["sequence", "Sequences", "list", "other"], ["type", "Types", "puzzle", "other"], ["synonym", "Synonyms", "external", "other"]];
const TYPES = [["all", "All"], ["table", "Tables"], ["view", "Views"], ["routine", "Routines"], ["other", "Other"]];
const wanted = (type, kind) => type === "all" || GROUPS.some((g) => g[0] === kind && g[3] === type);
export const objectId = (connectionId, database, o) => `o|${dbKey(connectionId, database)}|${o.kind}|${o.schema}|${o.name}|${o.oid ?? ""}`;
export const objectIcon = (kind) => GROUPS.find((g) => g[0] === kind)?.[2] ?? "table";

/** The rows of the tree, in order: { id, depth, kind, label, detail, symbol, open (null: no children), … }. */
export function treeRows({ query, type, onlyConnected }) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean), hit = (s) => words.every((w) => s.toLowerCase().includes(w)), rows = [];
  const state = (id, depth) => {
    if (S.errors.has(id)) rows.push({ id: `e|${id}`, depth, kind: "error", label: S.errors.get(id), of: id });
    else if (S.loading.has(id) && !S.data.has(id)) rows.push({ id: `l|${id}`, depth, kind: "loading", label: S.notes?.get(id) ?? "Loading…" });
  };
  const inside = (c, database, depth) => {
    const key = dbKey(c.id, database), id = `d|${key}`;
    state(id, depth);
    const list = S.data.get(id);
    if (!list) return;
    const objects = list.filter((o) => wanted(type, o.kind) && (!words.length || hit(objectName(o)))), bySchema = new Map();
    // An empty schema shows too, but not while a filter hides objects.
    if (type === "all") for (const s of S.data.get(`schemas|${key}`) ?? []) if (hit(s)) bySchema.set(s, []);
    for (const o of objects) { if (!bySchema.has(o.schema)) bySchema.set(o.schema, []); bySchema.get(o.schema).push(o); }
    const groups = (part, sid, at) => {
      for (const [kind, label, symbol] of GROUPS) {
        const items = part.filter((o) => o.kind === kind);
        if (!items.length) continue;
        const gid = `g|${sid}|${kind}`, open = words.length > 0 || S.open.has(gid);
        rows.push({ id: gid, depth: at, kind: "group", label, detail: items.length.toLocaleString("en-US"), symbol, open, connection: c.id, database, schema: part[0].schema, of: kind });
        if (!open) continue;
        for (const o of items) {
          const oid = objectId(c.id, database, o), oOpen = hasRows(o) ? S.open.has(oid) : null;
          rows.push({ id: oid, depth: at + 1, kind: "object", label: o.name + (o.args != null ? `(${o.args})` : ""), detail: o.rows != null ? `${o.estimate ? "~" : ""}${o.rows.toLocaleString("en-US")}` : o.detail ?? "", symbol, open: oOpen, connection: c.id, database, object: o });
          if (!oOpen) continue;
          state(oid, at + 2);
          const info = S.data.get(oid);
          if (!info) continue;
          for (const col of info.columns) rows.push({ id: `${oid}|c|${col.name}`, depth: at + 2, kind: "column", label: col.name, detail: `${col.type}${col.nullable ? "" : " · not null"}`, symbol: col.pk ? "key" : "column", pk: col.pk, open: null, connection: c.id, database, object: o, part: { what: "column", ...col } });
          for (const [what, title, sym] of [["indexes", "Indexes", "index"], ["keys", "Keys", "key"], ["triggers", "Triggers", "zap"]]) {
            if (!info[what].length) continue;
            const wid = `${oid}|${what}`, wOpen = S.open.has(wid);
            rows.push({ id: wid, depth: at + 2, kind: "group", label: title, detail: String(info[what].length), symbol: sym, open: wOpen, of: what, object: o, at: c.id, base: database });
            if (wOpen) for (const x of info[what]) {
              const trigger = what === "triggers" && list.find((y) => y.kind === "trigger" && y.schema === o.schema && y.name === x.name && y.detail === o.name);
              if (trigger) rows.push({ id: `${wid}|${x.name}`, depth: at + 3, kind: "object", label: x.name, detail: "", symbol: sym, open: null, connection: c.id, database, object: trigger });
              else rows.push({ connection: c.id, database, object: o, part: { ...x, what: { indexes: "index", keys: "key" }[what] ?? "trigger" }, id: `${wid}|${x.name}`, depth: at + 3, kind: "part", label: x.name, symbol: sym, open: null,
              detail: what === "indexes" ? `${x.columns.join(", ")}${x.unique ? " · unique" : ""}` : what === "keys" ? (x.refTable ? `${x.columns?.join(", ") ?? ""} → ${x.refTable}` : x.definition ?? x.kind) : "" });
            }
          }
        }
      }
    };
    // A database without schemas (SQLite) has its objects in the schema "".
    for (const [s, part] of bySchema) {
      const sid = `s|${key}|${s}`, open = part.length ? words.length > 0 || S.open.has(sid) : null;
      if (!s) { groups(part, sid, depth); continue; }
      rows.push({ id: sid, depth, kind: "schema", label: s, detail: part.length.toLocaleString("en-US"), symbol: "layers", open, connection: c.id, database });
      if (open) groups(part, sid, depth + 1);
    }
    if (!bySchema.size && !words.length) rows.push({ id: `n|${key}`, depth, kind: "none", label: "No objects" });
  };

  const favorites = S.favorites.filter((f) => connection(f.connection) && hit(objectName(f.object)));
  if (favorites.length) {
    const open = !S.open.has("favorites-closed");
    rows.push({ id: "favorites", depth: 0, kind: "favorites", label: "Favorites", detail: String(favorites.length), symbol: "star", open });
    if (open) for (const f of favorites) rows.push({ id: `f|${objectId(f.connection, f.database, f.object)}`, depth: 1, kind: "object", favorite: true, label: objectName(f.object), detail: [connection(f.connection).name, f.database].filter(Boolean).join(" · "), symbol: objectIcon(f.object.kind), open: null, ...f });
  }
  for (const c of S.connections) {
    if (onlyConnected && !c.connected) continue;
    const id = c.id, open = S.open.has(id), at = rows.length;
    rows.push({ id, depth: 0, kind: "connection", label: c.name, detail: driver(c.driver)?.name ?? `${c.driver} (off)`, symbol: "server", open, connection: id, env: c.environment, connected: c.connected, readOnly: c.readOnly });
    if (open) {
      state(id, 1);
      if (driver(c.driver)?.features?.databases === false) { if (S.data.has(id)) inside(c, null, 1); } else {
        const all = S.data.get(id) ?? [], snapshots = new Map();
        for (const d of all) if (d.snapshotOf && all.some((x) => x.name === d.snapshotOf)) snapshots.set(d.snapshotOf, [...(snapshots.get(d.snapshotOf) ?? []), d]);
        const database = (d, depth) => {
          const did = `d|${dbKey(id, d.name)}`, dOpen = S.open.has(did);
          const own = snapshots.get(d.name) ?? [];
          if (words.length && !S.data.has(did) && !hit(d.name) && !own.some((x) => hit(x.name))) return;
          const mark = rows.length;
          rows.push({ id: did, depth, kind: "database", label: depth > 1 ? snapshotLabel(d) : d.name, detail: d.detail || (d.system ? "system" : ""), symbol: d.snapshotOf ? "camera" : "database", open: d.offline ? null : dOpen, connection: id, database: d.name, system: d.system, offline: d.offline });
          // The snapshots of a database are inside of it.
          if (own.length && (dOpen || words.length)) {
            const gid = `snapshots|${dbKey(id, d.name)}`, open = words.length > 0 || S.open.has(gid), from = rows.length;
            rows.push({ id: gid, depth: depth + 1, kind: "group", label: "Snapshots", detail: String(own.length), symbol: "camera", open, connection: id, database: d.name, snapshots: true });
            if (open) for (const x of own) database(x, depth + 2);
            if (words.length && rows.length === from + 1) rows.pop();
          }
          if (dOpen || (words.length && S.data.has(did))) inside(c, d.name, depth + 1);
          if (words.length && rows.length === mark + 1 && !hit(d.name)) rows.pop();
        };
        for (const d of all) if (!snapshots.get(d.snapshotOf)) database(d, 1);
      }
    }
    if (words.length && rows.length === at + 1 && !hit(c.name)) rows.pop();
  }
  return rows;
}

export const treeMethods = {
  initTree() {
    this.treeTop = 0;
    this.treeAt = null;
    this.query = "";
    this.typeFilter = "all";
    this.onlyConnected = false;
    this.search = this.input({ placeholder: "Filter the tree…", change: (v, cx) => { this.query = v; this.treeTop = 0; if (!v) S.search = null; cx.notify(); }, submit: (_v, cx) => this.searchAll(cx) });
  },

  /** Loads a node of the tree. Keeps the old children while it loads again. `cx` must be of async work. */
  async load(cx, id, connectionId, read, force = false) {
    if (S.loading.has(id) || (S.data.has(id) && !force)) return;
    S.loading.add(id);
    S.errors.delete(id);
    cx.notify();
    try {
      S.data.set(id, await this.guard(cx, connectionId, () => read(cx)));
      const c = connection(connectionId);
      if (c) c.connected = true;
    } catch (e) {
      S.data.delete(id);
      if (e.quiet) S.open.delete(id); else S.errors.set(id, e.message);
    } finally { S.loading.delete(id); }
    cx.notify();
  },
  /** The load functions start their own async work, so a handler can call them. The promise ends with the work. */
  inWork: (cx, fn) => new Promise((done) => cx.spawn(async (cx) => { try { await fn(cx); } finally { done(); } })),
  loadConnection(cx, id, force = false) {
    return this.inWork(cx, async (cx) => {
      await this.load(cx, id, id, (cx) => rpc(cx, "tree.databases", { connection: id }), force);
      if (S.data.has(id) && driverOf(id)?.features?.databases === false) await this.readObjects(cx, id, null, force);
    });
  },
  /** The schemas and the objects of a database. The only schema opens by itself, the first time. */
  readObjects(cx, id, database, force) {
    const key = dbKey(id, database), first = !S.data.has(`d|${key}`);
    return this.load(cx, `d|${key}`, id, async (cx) => {
      const list = await rpc(cx, "tree.objects", { connection: id, database });
      // The list of the objects has the schemas in use, so the tree works without this one.
      const schemas = await rpc(cx, "tree.schemas", { connection: id, database }).catch(() => []), names = new Set([...schemas, ...list.map((o) => o.schema)]);
      S.data.set(`schemas|${key}`, schemas);
      // After a change, the open tables show their new columns.
      for (const k of [...S.data.keys()].filter((x) => x.startsWith(`o|${key}|`))) { const o = S.open.has(k) && list.find((x) => objectId(id, database, x) === k); if (o) this.loadTable(cx, { connection: id, database, object: o }, true); else S.data.delete(k); }
      if (first && names.size === 1) S.open.add(`s|${key}|${[...names][0]}`);
      return list;
    }, force);
  },
  loadObjects(cx, id, database, force = false) {
    const key = dbKey(id, database);
    // The columns are for the completion: the next use reads them again.
    if (force) S.data.delete(`cols|${key}`);
    return this.inWork(cx, (cx) => this.readObjects(cx, id, database, force));
  },
  loadColumns(cx, id, database) {
    const key = `cols|${dbKey(id, database)}`;
    if (S.data.has(key) || S.loading.has(key) || Date.now() - (S.failed.get(key) ?? 0) < 15_000) return;
    S.loading.add(key);
    cx.spawn(async (cx) => {
      // With no columns, the completion still has the keywords. It tries again later, for example after a password.
      try { S.data.set(key, await rpc(cx, "tree.columns", { connection: id, database })); } catch { S.failed.set(key, Date.now()); }
      S.loading.delete(key);
      cx.notify();
    });
  },
  loadTable(cx, r, force = false) { return this.inWork(cx, (cx) => this.load(cx, objectId(r.connection, r.database, r.object), r.connection, (cx) => rpc(cx, "tree.table", { connection: r.connection, database: r.database, object: r.object }), force)); },

  toggleRow(r, cx) {
    if (r.kind === "favorites") { if (S.open.has("favorites-closed")) S.open.delete("favorites-closed"); else S.open.add("favorites-closed"); return cx.notify(); }
    if (r.open === null || r.open === undefined) return;
    if (S.open.has(r.id)) { S.open.delete(r.id); return cx.notify(); }
    S.open.add(r.id);
    if (r.kind === "connection") this.loadConnection(cx, r.id, S.errors.has(r.id));
    if (r.kind === "database") this.loadObjects(cx, r.connection, r.database, S.errors.has(r.id));
    if (r.kind === "object") this.loadTable(cx, r);
    cx.notify();
  },
  /** A double click, or Enter: a table shows its data, a routine its source, the others open or close. */
  openRow(r, cx) {
    if (r.kind === "object") return hasRows(r.object) ? this.openData(r, cx) : this.openSource(r, cx);
    if (r.kind === "column") return this.insertText(r.label, cx);
    this.toggleRow(r, cx);
  },
  refreshRow(r, cx) {
    if (r.kind === "connection") return this.act(cx, async (cx) => {
      for (const k of [...S.data.keys()]) if (k.split("|")[1] === r.id && !S.open.has(k)) S.data.delete(k);
      await this.loadConnection(cx, r.id, true);
      for (const d of S.data.get(r.id) ?? []) if (S.open.has(`d|${dbKey(r.id, d.name)}`)) await this.loadObjects(cx, r.id, d.name, true);
    });
    // An object with no columns has nothing of its own to read: the list of the database has it.
    if (r.connection && (["database", "schema", "group"].includes(r.kind) || (r.kind === "object" && !hasRows(r.object)))) return r.snapshots ? this.loadConnection(cx, r.connection, true) : this.loadObjects(cx, r.connection, r.database, true);
    if (r.kind === "object") return this.loadTable(cx, r, true);
  },

  /** Opens the tree at an object, and selects it. */
  reveal({ connection: id, database }, o, cx) {
    const key = dbKey(id, database), oid = objectId(id, database, o), of = snapshotOf(id, database), sid = `s|${key}|${o.schema}`;
    this.search.set_value(""); this.query = ""; S.search = null; this.typeFilter = "all"; this.onlyConnected = false;
    for (const k of [id, `d|${key}`, sid, `g|${sid}|${o.kind}`, ...(of ? [`d|${dbKey(id, of)}`, `snapshots|${dbKey(id, of)}`] : [])]) S.open.add(k);
    this.act(cx, async (cx) => {
      await this.loadConnection(cx, id);
      if (of) this.loadObjects(cx, id, of);
      await this.loadObjects(cx, id, database);
      const rows = treeRows({ query: "", type: "all", onlyConnected: false }), at = rows.findIndex((r) => r.id === oid);
      if (at < 0) return void notify({ title: `${objectName(o)} is not in the tree`, level: "warning", timeout: 3000 });
      this.treeAt = rows[at];
      this.treeTop = Math.max(0, at * ROW - (this.treeH ?? 300) / 2);
      this.later((cx) => this.focusTree(cx));
    });
  },

  /** The database that the toolbox acts on: of the selected row, else of the open tab, else of the only connection. */
  target() {
    const r = this.treeAt, x = activeTab();
    if (r?.connection && connection(r.connection)) return { connection: r.connection, database: r.database ?? homeDatabase(r.connection) };
    if (x && connection(x.connection)) return { connection: x.connection, database: x.database };
    return S.connections.length === 1 ? { connection: S.connections[0].id, database: homeDatabase(S.connections[0].id) } : null;
  },

  searchAll(cx) {
    const text = this.query.trim(), list = S.connections.filter((c) => c.connected);
    if (!text || !list.length) return;
    const mine = (S.search = { text, busy: true, found: [], skipped: [] });
    cx.spawn(async (cx) => {
      for (const c of list) {
        try { const r = await rpc(cx, "tree.search", { connection: c.id, text }); mine.found.push(...r.found.map((o) => ({ connection: c.id, database: driverOf(c.id)?.features?.databases === false ? null : o.database, object: o }))); mine.skipped.push(...r.skipped); } catch (e) { mine.skipped.push(`${c.name} (${e.message})`); }
        if (S.search !== mine) return;
        cx.notify();
      }
      mine.busy = false;
      cx.notify();
    });
    cx.notify();
  },

  renderTree(t) {
    const target = this.target(), c = target && connection(target.connection), has = Boolean(target), many = has && driver(c?.driver)?.features?.databases !== false;
    const tools = h_flex().w_full().h(36).flex_none().px(6).gap(1).items_center().border_b(1).border_color(t.border)
      .child(iconButton(t, "tb-conn", "plug", (cx) => this.openConnection(null, cx), { tooltip: "New connection" }))
      .child(iconButton(t, "tb-sql", "sql", (cx) => this.newSql(target, cx), { tooltip: "New SQL editor (Ctrl+T)", disabled: !has }))
      .child(iconButton(t, "tb-create", "database-plus", (cx) => (many ? this.openCreate(target.connection, cx) : this.openCreateFile(cx)), { tooltip: many ? "Create a database" : "Create a SQLite file" }))
      .child(iconButton(t, "tb-refresh", "refresh", (cx) => (this.treeAt ? this.refreshRow(this.treeAt, cx) : this.reload(cx)), { tooltip: "Refresh the selected item (F5)" }))
      .child(iconButton(t, "tb-history", "history", (cx) => this.openHistory(cx), { tooltip: "History and saved queries (Ctrl+H)" }))
      .child(div().flex_1())
      .child(iconButton(t, "tb-live", "filter", (cx) => { this.onlyConnected = !this.onlyConnected; cx.notify(); }, { tooltip: "Show only the open connections", on: this.onlyConnected }))
      .child(iconButton(t, "tb-more", "more", (cx, e) => this.openMenu(e, this.toolMenu(target), cx), { tooltip: "More tools" }));
    const filters = v_flex().w_full().flex_none().p(8).gap(6)
      .child(field(t, this.search, { symbol: "search", height: 28 }))
      .child(h_flex().gap(4).children(TYPES.map(([v, label]) => chip(t, `tf-${v}`, label, this.typeFilter === v, (cx) => { this.typeFilter = v; this.treeTop = 0; cx.notify(); }))));

    let rows, foot = null;
    if (S.search) {
      rows = S.search.found.map((r) => ({ ...r, id: `q|${objectId(r.connection, r.database, r.object)}`, depth: 0, kind: "object", found: true, label: objectName(r.object), detail: [connection(r.connection)?.name, r.database].filter(Boolean).join(" · "), symbol: objectIcon(r.object.kind), open: null }));
      foot = h_flex().w_full().px(8).py(6).gap(8).items_center().text_size(11.5).text_color(t.muted).border_t(1).border_color(t.border).when(S.search.busy, (e) => e.child(spinner(t, 12)))
        .child(div().flex_1().min_w(0).child(`${plural(rows.length, "object")} in all databases${S.search.skipped.length ? `. Not read: ${S.search.skipped.slice(0, 3).join(", ")}` : ""}`))
        .child(button(t, "q-back", "Back", (cx) => { S.search = null; this.query = ""; this.search.set_value(""); cx.notify(); }, { small: true }));
    } else {
      rows = treeRows({ query: this.query.trim(), type: this.typeFilter, onlyConnected: this.onlyConnected });
      if (this.query.trim() && S.connections.some((x) => x.connected)) foot = h_flex().w_full().px(8).py(6).items_center().border_t(1).border_color(t.border).child(button(t, "q-all", "Search all databases (Enter)", (cx) => this.searchAll(cx), { small: true, symbol: "search" }));
    }
    this.rows = rows;
    const h = this.treeH ?? 300, max = Math.max(0, rows.length * ROW + 8 - h);
    this.treeTop = Math.max(0, Math.min(this.treeTop, max));
    const first = Math.floor(this.treeTop / ROW), list = [];
    for (let i = first; i < Math.min(rows.length, first + Math.ceil(h / ROW) + 1); i++) list.push(div().absolute().left(0).right(0).top(i * ROW - this.treeTop).h(ROW).child(this.treeRow(t, rows[i])));
    const thumb = max > 0 ? Math.max(24, (h * h) / (rows.length * ROW)) : 0;
    const body = div().id("tree").relative().flex_1().min_h(0).w_full().overflow_hidden()
      .on_size_change((s, cx) => { const n = s.height / zoom(); if (n !== this.treeH) { this.treeH = n; cx.notify(); } })
      .on_scroll_wheel((e, cx) => { cx.stop_propagation(); this.treeTop = Math.max(0, Math.min(max, this.treeTop - e.delta.y)); cx.notify(); })
      .children(list)
      .when(thumb > 0, (e) => e.child(div().id("tree-bar").absolute().right(2).w(6).rounded(3).bg(tint(t.foreground, "30")).top(((h - thumb) * this.treeTop) / max).h(thumb)
        .on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); const from = this.treeTop; this.startDrag({ x: ev.position.x, y: ev.position.y, move: (_dx, dy) => { this.treeTop = Math.max(0, Math.min(max, from + (dy * max) / (h - thumb))); } }); })))
      .when(!rows.length, (e) => e.child(v_flex().size_full().p(16).gap(8).items_center().justify_center().text_size(12).text_color(t.dim).text_center()
        .child(S.search?.busy ? "Searching…" : S.connections.length ? "Nothing matches the filters." : "No connections yet.")
        .when(!S.connections.length, (x) => x.child(button(t, "tree-new", "New connection", (cx) => this.openConnection(null, cx), { primary: true, symbol: "plus", small: true })).child(button(t, "tree-detect", "Find in this project", (cx) => this.openDetect(cx), { symbol: "search", small: true })))));
    return v_flex().w(S.treeWidth).h_full().flex_none().bg(t.surface).child(tools).child(filters).child(body).when(Boolean(foot), (e) => e.child(foot));
  },

  treeRow(t, r) {
    const on = this.treeAt?.id === r.id, pad = 6 + r.depth * 13;
    if (r.kind === "loading") return h_flex().size_full().pl(pad + 16).gap(7).items_center().text_size(12).text_color(t.dim).child(spinner(t, 12)).child(r.label);
    if (r.kind === "none") return h_flex().size_full().pl(pad + 16).items_center().text_size(12).text_color(t.dim).child(r.label);
    if (r.kind === "error") return h_flex().id(`tr-${r.id}`).size_full().pl(pad + 16).pr(8).gap(6).items_center().text_size(12).text_color(t.ansi1).cursor_pointer().tooltip(r.label)
      .on_click((_e, cx) => this.confirm(cx, { title: "The connection answered with an error", text: r.label, label: "Close", only: true })).child(ico("alert", 12, t.ansi1)).child(div().flex_1().min_w(0).truncate().child(r.label));
    const color = r.kind === "connection" ? envColor(t, r.env) : r.pk ? t.ansi3 : { table: t.accent, view: t.ansi5, routine: t.ansi6, database: t.ansi4, star: t.ansi3 }[r.symbol] ?? t.dim;
    return h_flex().id(`tr-${r.id}`).size_full().pl(pad).pr(8).gap(5).items_center().cursor_pointer().bg(on ? tint(t.accent, "20") : CLEAR).when(!on, (e) => e.hover((s) => s.bg(t.hover)))
      .when(r.label.length + (r.detail?.length ?? 0) > 26, (e) => e.tooltip([r.label, r.detail].filter(Boolean).join(" · ")))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.focusTree(cx); this.treeAt = r; if (e.click_count === 2 && r.kind !== "connection" && r.kind !== "database" && r.kind !== "group") this.openRow(r, cx); else if (e.click_count === 1 && r.kind !== "object") this.toggleRow(r, cx); cx.notify(); })
      .on_mouse_down("right", (e, cx) => { this.focusTree(cx); this.treeAt = r; const items = this.rowMenu(r); if (items.length) this.openMenu(e, items, cx); cx.notify(); })
      .child(r.open === null || r.open === undefined ? div().w(12).flex_none() : h_flex().id(`tc-${r.id}`).size(12).flex_none().items_center().justify_center().when(r.kind === "object", (e) => e.on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.toggleRow(r, cx); }))
        .child(S.loading.has(r.id) ? spinner(t, 10) : div().text_size(9).text_color(t.dim).child(r.open ? "▼" : "▶")))
      .child(ico(r.symbol, 13, color))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).when(r.kind === "connection", (e) => e.font_medium()).text_color(r.offline || (r.kind === "connection" && !r.connected) ? t.muted : t.foreground).child(r.label))
      .when(Boolean(r.readOnly), (e) => e.child(ico("lock", 11, t.dim)))
      .when(r.kind === "connection" && r.env !== "dev", (e) => e.child(div().flex_none().text_size(10).text_color(envColor(t, r.env)).child(ENV_LABEL[r.env])))
      .when(Boolean(r.detail) && !(r.kind === "connection" && r.env !== "dev"), (e) => e.child(div().flex_none().max_w(130).truncate().text_size(11).text_color(t.dim).child(r.detail)));
  },

  treeKey(e, cx) {
    const rows = this.rows ?? [], i = rows.findIndex((r) => r.id === this.treeAt?.id), r = rows[i], go = (n) => { this.treeAt = rows[Math.max(0, Math.min(rows.length - 1, n))] ?? null; const y = rows.indexOf(this.treeAt) * ROW, h = this.treeH ?? 300; if (y < this.treeTop) this.treeTop = y; if (y + ROW > this.treeTop + h) this.treeTop = y + ROW - h; };
    if (e.key === "down") go(i + 1); else if (e.key === "up") go(i - 1); else if (e.key === "home") go(0); else if (e.key === "end") go(rows.length);
    else if (e.key === "pagedown") go(i + 15); else if (e.key === "pageup") go(i - 15);
    else if (e.key === "right" && r) { if (r.open === false) this.toggleRow(r, cx); else go(i + 1); } else if (e.key === "left" && r) { if (r.open) this.toggleRow(r, cx); else { let p = i - 1; while (p > 0 && rows[p].depth >= r.depth) p--; go(p); } } else if (e.key === "enter" && r) this.openRow(r, cx); else return false;
    return true;
  },
};
