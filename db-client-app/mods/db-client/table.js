// The table tab: the rows of a table or a view in pages, with filters, order and row edits.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { notify } from "herdr";
import { rpc } from "./client.js";
import { isCut, newGrid, pickedRows, renderGrid } from "./grid.js";
import { S, connection, snapshotOf } from "./state.js";
import { button, duration, empty, envColor, field, iconButton, notice, pill, plural } from "./ui.js";

const LIMIT = 500;
const OPS = { eq: "=", ne: "≠", contains: "contains", null: "is NULL", "not-null": "is not NULL" };
const fresh = () => ({ columns: null, rows: [], more: false, offset: 0, order: null, filters: [], where: "", ms: 0, total: null, loading: false, error: null, grid: newGrid(), edits: new Map(), inserts: [], deletes: new Set() });
export const changeCount = (d) => (d ? d.edits.size + d.inserts.length + d.deletes.size : 0);

export const tableMethods = {
  ensureTable(x, cx) {
    if (x?.kind !== "data") return;
    if (!S.tables.has(x.id)) { S.tables.set(x.id, fresh()); if (connection(x.connection)) this.readPage(x, {}, cx); }
    if (!this.wheres.has(x.id)) this.wheres.set(x.id, this.input({ value: S.tables.get(x.id).where, placeholder: "WHERE condition, for example: id > 10", submit: (v, cx) => this.readPage(x, { where: v, offset: 0 }, cx) }));
  },
  /** Reads a page. `change`: the new order, filters, where or offset. Unsaved edits stop it. */
  readPage(x, change, cx) {
    const d = S.tables.get(x.id);
    if (d.loading) return;
    if (changeCount(d)) return void notify({ title: "Save or discard the changes first", level: "warning", timeout: 3000 });
    const next = { order: d.order, filters: d.filters, where: d.where, offset: d.offset, ...change }, same = !("where" in change || "filters" in change);
    Object.assign(d, { loading: true, error: null });
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await this.guard(cx, x.connection, () => rpc(cx, "data.page", { tab: x.id, connection: x.connection, database: x.database, object: x.object, limit: LIMIT, ...next }));
        Object.assign(d, next, { columns: r.columns, rows: r.rows, more: r.more, ms: r.ms, total: same ? d.total : null });
        Object.assign(d.grid, { y: 0, rows: new Set(), cell: null });
        const c = connection(x.connection);
        if (c) c.connected = true;
      } catch (e) { d.error = e.quiet ? "The connection needs a password." : e.message; if ("where" in change) d.where = change.where; }
      d.loading = false;
      cx.notify();
    });
  },
  countRows(x, cx) { const d = S.tables.get(x.id); this.act(cx, async (cx) => { d.total = (await rpc(cx, "data.count", { tab: x.id, connection: x.connection, database: x.database, object: x.object, columns: d.columns, filters: d.filters, where: d.where })).count; }); },

  tableSource(d) {
    const n = d.rows.length;
    return {
      columns: d.columns, count: n + d.inserts.length, start: d.offset, order: d.order && { column: d.columns.findIndex((c) => c.name === d.order.column), desc: d.order.desc },
      row: (r) => (r >= n ? d.columns.map((c) => d.inserts[r - n][c.name]) : d.edits.has(r) ? d.rows[r].map((v, i) => { const e = d.edits.get(r); return d.columns[i].name in e ? e[d.columns[i].name] : v; }) : d.rows[r]),
      mark: (r, name) => r < n && d.edits.has(r) && name in d.edits.get(r),
      rowMark: (r) => (r >= n ? "new" : d.deletes.has(r) ? "deleted" : null),
    };
  },
  canEdit(x) { const d = S.tables.get(x.id); return x.object.kind === "table" && !connection(x.connection)?.readOnly && !snapshotOf(x.connection, x.database) && Boolean(d?.columns?.some((c) => c.pk)); },
  setCell(x, r, c, value) {
    const d = S.tables.get(x.id), n = d.rows.length, name = d.columns[c].name;
    if (r >= n) { if (value === undefined) delete d.inserts[r - n][name]; else d.inserts[r - n][name] = value; return; }
    const e = { ...d.edits.get(r) };
    if (value === d.rows[r][c] || (value !== null && d.rows[r][c] !== null && !isCut(d.rows[r][c]) && String(value) === String(d.rows[r][c]))) delete e[name]; else e[name] = value;
    if (Object.keys(e).length) d.edits.set(r, e); else d.edits.delete(r);
  },
  editCell(x, r, c, cx) {
    const d = S.tables.get(x.id), v = this.tableSource(d).row(r)?.[c];
    if (!this.canEdit(x) || d.deletes.has(r) || isCut(v)) return false;
    const state = this.input({ value: v === null || v === undefined ? "" : String(v), submit: (_v, cx) => this.endEdit(true, cx) });
    this.cellEdit = { tab: x.id, r, c, state, was: v };
    state.focus();
    cx.timer.after(40, () => state.focus());
    cx.notify();
    return true;
  },
  endEdit(keep, cx) {
    const e = this.cellEdit, x = S.tabs.find((y) => y.id === e?.tab);
    this.cellEdit = null;
    if (!e) return;
    const text = e.state.value();
    // An empty field that was NULL (or the default) stays as it was: "Set NULL" and an empty text are different.
    if (keep && x && !(text === "" && (e.was === null || e.was === undefined))) this.setCell(x, e.r, e.c, text);
    this.handle.focus();
    cx.timer.after(40, () => this.handle.focus());
    cx.notify();
  },
  changesOf(d) {
    const key = (r) => Object.fromEntries(d.columns.map((c, i) => [c, d.rows[r][i]]).filter(([c]) => c.pk).map(([c, v]) => [c.name, v]));
    return [...[...d.deletes].map((r) => ({ kind: "delete", key: key(r) })), ...[...d.edits].filter(([r]) => !d.deletes.has(r)).map(([r, values]) => ({ kind: "update", key: key(r), values })), ...d.inserts.map((values) => ({ kind: "insert", values }))];
  },
  discard(x, cx) { const d = S.tables.get(x.id); d.edits = new Map(); d.inserts = []; d.deletes = new Set(); this.cellEdit = null; cx.notify(); },
  saveChanges(x, cx) {
    if (this.cellEdit) this.endEdit(true, cx);
    const d = S.tables.get(x.id), changes = this.changesOf(d), at = { connection: x.connection, database: x.database, object: x.object, columns: d.columns, changes };
    if (!changes.length) return;
    this.act(cx, async (cx) => {
      const { sql } = await rpc(cx, "data.sql", at), c = connection(x.connection);
      const ok = await this.confirm(cx, { title: `Save ${plural(changes.length, "change")} in ${x.object.name}`, text: `${c.name}${x.database ? ` · ${x.database}` : ""}. All statements run in 1 transaction.`, list: sql, label: "Save", danger: c.environment === "production", word: c.environment === "production" ? x.object.name : null });
      if (!ok) return;
      await rpc(cx, "data.apply", { tab: x.id, ...at });
      this.discard(x, cx);
      notify({ title: `${plural(changes.length, "change")} saved in ${x.object.name}`, level: "success", timeout: 2500 });
      this.readPage(x, {}, cx);
    });
  },

  renderData(t, x) {
    const d = S.tables.get(x.id), c = connection(x.connection);
    if (!c) return empty(t, "server", "The connection of this tab does not exist any more");
    if (!d || (!d.columns && d.loading)) return empty(t, null, `Reading ${x.object.name}…`);
    if (!d.columns) return empty(t, "alert", "The table cannot be read", d.error ?? "", button(t, "dt-again", "Try again", (cx) => this.readPage(x, {}, cx), { symbol: "refresh" }));
    const n = changeCount(d), edit = this.canEdit(x), g = d.grid, src = this.tableSource(d), picked = pickedRows(g);
    const bar = h_flex().w_full().h(38).flex_none().px(8).gap(6).items_center().border_b(1).border_color(t.border)
      .child(div().size(7).flex_none().rounded(4).bg(envColor(t, c.environment))).child(div().flex_none().max_w(220).truncate().text_size(11.5).text_color(t.muted).child(`${c.name}${x.database ? ` · ${x.database}` : ""}`))
      .child(div().flex_1().min_w(0).when(Boolean(this.wheres.get(x.id)), (e) => e.child(field(t, this.wheres.get(x.id), { symbol: "filter", code: true, height: 26 }))))
      .child(iconButton(t, "dt-refresh", "refresh", (cx) => this.readPage(x, {}, cx), { tooltip: "Read again (F5)", busy: d.loading }))
      .when(edit, (e) => e
        .child(iconButton(t, "dt-add", "plus", (cx) => { d.inserts.push({}); const r = d.rows.length + d.inserts.length - 1; g.y = 1e9; g.rows = new Set([r]); g.cell = { r, c: 0 }; this.focusGrid(g, src, null, cx); cx.notify(); }, { tooltip: "Add a row" }))
        .child(iconButton(t, "dt-del", "trash", (cx) => this.deleteRows(x, picked, cx), { tooltip: "Mark the selected rows to delete (Delete)", disabled: !picked.length })))
      .when(n > 0, (e) => e.child(button(t, "dt-save", `Save ${plural(n, "change")}`, (cx) => this.saveChanges(x, cx), { small: true, primary: true, symbol: "check", tooltip: "Shows the SQL first (Ctrl+S)" })).child(button(t, "dt-undo", "Discard", (cx) => this.discard(x, cx), { small: true })))
      .child(iconButton(t, "dt-export", "download", (cx) => this.openExport({ connection: x.connection, database: x.database, tab: x.id, object: x.object, columns: d.columns, filters: d.filters, where: d.where, order: d.order, name: x.object.name }, cx), { tooltip: "Export" }));
    const chips = d.filters.length ? h_flex().w_full().px(8).py(5).gap(5).flex_none().flex_wrap().border_b(1).border_color(t.border).children(d.filters.map((f, i) =>
      h_flex().id(`df-${i}`).h(20).px(7).gap(5).items_center().rounded(10).bg(t.raised).text_size(11).cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Remove the filter").on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => this.readPage(x, { filters: d.filters.filter((y) => y !== f), offset: 0 }, cx)).child(div().max_w(260).truncate().child(`${f.column} ${OPS[f.op]}${/null/.test(f.op) ? "" : ` ${f.value}`}`)).child("×"))) : null;
    const from = d.offset + 1, to = d.offset + d.rows.length;
    const foot = h_flex().w_full().h(28).flex_none().px(8).gap(6).items_center().bg(t.surface).border_t(1).border_color(t.border).text_size(11.5).text_color(t.muted)
      .child(iconButton(t, "dt-prev", "back", (cx) => this.readPage(x, { offset: Math.max(0, d.offset - LIMIT) }, cx), { size: 22, disabled: !d.offset, tooltip: "Previous page" }))
      .child(d.rows.length ? `Rows ${from.toLocaleString("en-US")} to ${to.toLocaleString("en-US")}` : "No rows")
      .child(button(t, "dt-next", "Next", (cx) => this.readPage(x, { offset: d.offset + LIMIT }, cx), { small: true, disabled: !d.more }))
      .child(d.total === null ? button(t, "dt-count", "Count all", (cx) => this.countRows(x, cx), { small: true }) : div().child(`of ${d.total.toLocaleString("en-US")}`))
      .child(div().flex_1()).when(!edit, (e) => e.child(pill(t, x.object.kind !== "table" ? "View" : c.readOnly || snapshotOf(x.connection, x.database) ? "Read-only" : "No primary key: read-only"))).child(duration(d.ms));
    const on = {
      sort: (i, cx) => { const name = d.columns[i].name, o = d.order; this.readPage(x, { offset: 0, order: o?.column !== name ? { column: name, desc: false } : o.desc ? null : { column: name, desc: true } }, cx); },
      head: (i, e, cx) => this.openMenu(e, this.columnMenu(g, src, i, { sort: (desc) => (cx) => this.readPage(x, { offset: 0, order: desc === null ? null : { column: d.columns[i].name, desc } }, cx), filter: this.dataFilter(x, i) }), cx),
      cell: (r, col, e, cx) => this.openMenu(e, [...this.cellMenu(g, src, r, col, { connection: x.connection, database: x.database, object: x.object, filter: this.dataFilter(x, col) }),
        ...(edit ? ["-", ...(col !== null ? [{ label: "Edit", symbol: "pencil", run: (cx) => this.editCell(x, r, col, cx) }, { label: "Set NULL", run: (cx) => { this.setCell(x, r, col, null); cx.notify(); }, disabled: d.deletes.has(r) }] : []), { label: "Delete rows", symbol: "trash", danger: true, key: "Del", run: (cx) => this.deleteRows(x, pickedRows(g), cx) }] : [])], cx),
      open: (r, col, cx) => { if (!this.editCell(x, r, col, cx)) this.openCell(src, r, col, this.fullCell(x, r, col), cx); },
      view: (r, col, cx) => this.openCell(src, r, col, this.fullCell(x, r, col), cx),
      remove: (cx) => this.deleteRows(x, pickedRows(g), cx),
      copy: (rows, kind, cx) => this.copyRows({ connection: x.connection, database: x.database, kind, object: x.object, columns: d.columns, rows: rows.map((r) => src.row(r)) }, cx),
    };
    this.dataOn = on;
    const editing = this.cellEdit?.tab === x.id ? this.cellEdit : null;
    return v_flex().size_full().min_h(0).child(bar).when(Boolean(chips), (e) => e.child(chips)).when(Boolean(d.error), (e) => e.child(div().p(8).child(notice(t, "error", d.error))))
      .child(div().flex_1().min_h(0).w_full().child(renderGrid(t, this, `g-${x.id}`, g, src, on, editing))).child(foot);
  },
  dataFilter(x, i) { const d = S.tables.get(x.id), column = d.columns[i]?.name; return (op, value) => (cx) => this.readPage(x, { offset: 0, filters: [...d.filters.filter((f) => f.column !== column || f.op !== op), { column, op, value }] }, cx); },
  fullCell(x, r, c) {
    const d = S.tables.get(x.id);
    return () => { const key = Object.fromEntries(d.columns.map((k, i) => [k, d.rows[r]?.[i]]).filter(([k]) => k.pk).map(([k, v]) => [k.name, v])); return (cx) => rpc(cx, "data.cell", { tab: x.id, connection: x.connection, database: x.database, object: x.object, columns: d.columns, key, column: d.columns[c].name }); };
  },
  deleteRows(x, rows, cx) {
    const d = S.tables.get(x.id), n = d.rows.length;
    if (!this.canEdit(x)) return;
    const all = rows.filter((r) => r < n).every((r) => d.deletes.has(r));
    for (const r of rows.filter((r) => r < n)) if (all) d.deletes.delete(r); else d.deletes.add(r);
    const gone = new Set(rows.filter((r) => r >= n).map((r) => r - n));
    if (gone.size) { d.inserts = d.inserts.filter((_v, i) => !gone.has(i)); d.grid.rows = new Set(); d.grid.cell = null; }
    cx.notify();
  },
};
