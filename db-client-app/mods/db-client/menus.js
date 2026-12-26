// The items of the menus: { label, symbol?, key?, run(cx), danger?, disabled?, on? }, or "-" for a line.

import { rpc } from "./client.js";
import { isCut, lineOf, moveColumn, pickedRows, shownColumns } from "./grid.js";
import { S, PLACES, connection, driver, driverOf, hasRows, homeDatabase, objectName, place } from "./state.js";
import { objectId } from "./tree.js";

const PLACE_LABEL = { modal: "Modal", window: "Window", tab: "Tab" };

export const menuMethods = {
  toolMenu(target) {
    const c = target && connection(target.connection), f = driver(c?.driver)?.features ?? {}, db = Boolean(target) && !c.readOnly;
    return [
      { label: "Find connections in the project…", symbol: "search", run: (cx) => this.openDetect(cx) },
      "-",
      { label: "Run a .sql file…", symbol: "play", disabled: !target, run: (cx) => this.runFile(target, cx) },
      { label: "Backup…", symbol: "download", disabled: !target || !f.backup, run: (cx) => this.openBackup(target, cx) },
      { label: "Restore…", symbol: "upload", disabled: !db || !f.backup || f.databases === false, run: (cx) => this.openRestore(target, cx) },
      "-",
      { label: "Close all connections", symbol: "plug", disabled: !S.connections.some((x) => x.connected), run: (cx) => this.disconnect(S.connections.filter((x) => x.connected).map((x) => x.id), cx) },
      { label: "Driver plugins and settings…", symbol: "puzzle", run: () => this.openHub() },
    ];
  },
  placeMenu() { const now = this.place; return PLACES.map((p) => ({ label: `Open in: ${PLACE_LABEL[p]}`, symbol: { modal: "panel", window: "window", tab: "tab" }[p], on: p === now, run: (cx) => this.moveTo(p, cx) })).concat(["-", { label: `Always open in: ${PLACE_LABEL[now]}`, disabled: place() === now, run: (cx) => this.keepPlace(now, cx) }]); },

  rowMenu(r) {
    const refresh = { label: "Refresh", symbol: "refresh", key: "F5", run: (cx) => this.refreshRow(r, cx) }, c = connection(r.connection), f = driver(c?.driver)?.features ?? {}, single = f.databases === false;
    if (r.kind === "connection") {
      const at = { connection: r.id, database: homeDatabase(r.id) };
      return [
        ...(c.connected ? [{ label: "Close the connection", symbol: "plug", run: (cx) => this.disconnect([r.id], cx) }] : [{ label: "Open the connection", symbol: "plug", run: (cx) => { S.open.add(r.id); this.loadConnection(cx, r.id, true); } }]),
        { label: "New SQL editor", symbol: "sql", key: "Ctrl+T", run: (cx) => this.newSql(at, cx) }, refresh, "-",
        ...(single ? [{ label: "Backup…", symbol: "download", run: (cx) => this.openBackup(at, cx) }, { label: "Rename the file…", symbol: "pencil", disabled: c.readOnly, run: (cx) => this.openRename({ connection: r.id, database: (S.data.get(r.id) ?? [])[0]?.name ?? String(c.values.file).split(/[\\/]/).at(-1) }, cx) }]
          : [{ label: "Create a database…", symbol: "database-plus", disabled: c.readOnly, run: (cx) => this.openCreate(r.id, cx) }]), "-",
        { label: "Edit the connection…", symbol: "pencil", run: (cx) => this.openConnection(c, cx) },
        { label: "Duplicate…", symbol: "copy", run: (cx) => this.openConnection({ ...c, id: null, name: `${c.name} copy` }, cx) },
        { label: "Delete the connection…", symbol: "trash", danger: true, run: (cx) => this.deleteConnection(c, cx) },
        ...(single ? [{ label: "Delete the database file…", symbol: "trash", danger: true, disabled: c.readOnly, run: (cx) => this.openDrop({ connection: r.id, database: (S.data.get(r.id) ?? [])[0]?.name ?? "" }, cx) }] : []),
      ];
    }
    if (r.kind === "database") {
      const at = { connection: r.connection, database: r.database }, fixed = c.readOnly || r.system;
      return [
        { label: "New SQL editor", symbol: "sql", disabled: r.offline, run: (cx) => this.newSql(at, cx) }, { label: "Write SQL with an agent…", symbol: "sparkles", disabled: r.offline || !S.agents.length, run: (cx) => { this.newSql(at, cx); this.openAgent(this.active(), cx); } }, refresh, "-",
        ...(f.backup ? [{ label: "Backup…", symbol: "download", disabled: r.offline, run: (cx) => this.openBackup(at, cx) }, { label: "Restore…", symbol: "upload", disabled: fixed, run: (cx) => this.openRestore(at, cx) }] : []),
        { label: "Send the structure to an agent…", symbol: "external", disabled: r.offline, run: (cx) => this.sendSchema(at, cx) }, "-",
        { label: "Copy the name", symbol: "copy", run: (cx) => cx.write_to_clipboard(r.database) },
        { label: "Rename…", symbol: "pencil", disabled: fixed, run: (cx) => this.openRename(at, cx) },
        { label: "Drop the database…", symbol: "trash", danger: true, disabled: fixed, run: (cx) => this.openDrop(at, cx) },
      ];
    }
    if (r.kind === "schema") return [{ label: "New SQL editor", symbol: "sql", run: (cx) => this.newSql({ connection: r.connection, database: r.database }, cx) }, refresh, "-", { label: "Copy the name", symbol: "copy", run: (cx) => cx.write_to_clipboard(r.label) }];
    if (r.kind === "group") return r.connection ? [refresh] : [];
    if (r.kind !== "object") return r.kind === "column" ? [{ label: "Copy the name", symbol: "copy", run: (cx) => cx.write_to_clipboard(r.label) }, { label: "Insert in the editor", symbol: "sql", disabled: this.active()?.kind !== "sql", run: (cx) => this.insertText(r.label, cx) }] : [];
    const o = r.object, data = hasRows(o), id = objectId(r.connection, r.database, o), pinned = S.favorites.some((x) => objectId(x.connection, x.database, x.object) === id);
    return [
      ...(data ? [{ label: "Show the data", symbol: "table", key: "Enter", run: (cx) => this.openData(r, cx) }, { label: "SELECT in an editor", symbol: "sql", run: (cx) => this.newSelect(r, cx) }] : []),
      { label: o.kind === "table" ? "Show the CREATE TABLE" : "Show the source", symbol: "eraser", run: (cx) => this.openSource(r, cx) },
      ...(r.favorite ? [] : [refresh]), "-",
      { label: pinned ? "Remove from the favorites" : "Add to the favorites", symbol: pinned ? "star-fill" : "star", run: (cx) => this.pin(r, !pinned, cx) },
      { label: "Copy the name", symbol: "copy", run: (cx) => cx.write_to_clipboard(objectName(o)) },
      ...(data ? ["-", { label: "Export…", symbol: "download", run: (cx) => this.exportObject(r, cx) }] : []),
      ...(o.kind === "table" ? [{ label: "Import a CSV file…", symbol: "upload", disabled: c.readOnly, run: (cx) => this.openImport(r, cx) }] : []),
      ...(c.readOnly ? [] : ["-", ...(o.kind === "table" ? [{ label: "Truncate…", symbol: "eraser", danger: true, run: (cx) => this.dropObject(r, "TRUNCATE TABLE", cx) }] : []), { label: `Drop the ${o.kind}…`, symbol: "trash", danger: true, run: (cx) => this.dropObject(r, "DROP", cx) }]),
    ];
  },

  databaseMenu(x) {
    const out = [];
    const set = (connectionId, database) => (cx) => this.changeDatabase(x, connectionId, database, cx);
    if (driverOf(x.connection)?.features?.databases !== false) for (const d of (S.data.get(x.connection) ?? []).filter((y) => !y.offline).slice(0, 60)) out.push({ label: d.name, symbol: "database", on: d.name === x.database, run: set(x.connection, d.name) });
    if (S.connections.length > 1) { if (out.length) out.push("-"); for (const c of S.connections.filter((y) => y.id !== x.connection)) out.push({ label: c.name, symbol: "server", run: set(c.id, homeDatabase(c.id)) }); }
    return out.length ? out : [{ label: "Load the databases", symbol: "refresh", run: (cx) => this.loadConnection(cx, x.connection, true) }];
  },

  columnMenu(g, src, i, { sort, filter }) {
    const c = src.columns[i], shown = shownColumns(g, src), at = shown.indexOf(i);
    return [
      { label: "Sort ascending", on: src.order?.column === i && !src.order.desc, run: sort(false) }, { label: "Sort descending", on: src.order?.column === i && src.order.desc, run: sort(true) }, { label: "No sort", disabled: src.order?.column !== i, run: sort(null) }, "-",
      { label: "Filter…", symbol: "filter", run: (cx) => this.openFilter(c.name, filter, cx) }, { label: "Only NULL", run: filter("null") }, { label: "Without NULL", run: filter("not-null") }, "-",
      { label: "Move left", disabled: at <= 0, run: (cx) => { moveColumn(g, src, i, -1); cx.notify(); } }, { label: "Move right", disabled: at >= shown.length - 1, run: (cx) => { moveColumn(g, src, i, 1); cx.notify(); } },
      { label: "Hide the column", disabled: shown.length < 2, run: (cx) => { g.hidden.add(i); cx.notify(); } },
      ...(g.hidden.size ? [{ label: `Show ${g.hidden.size} hidden`, symbol: "view", run: (cx) => { g.hidden.clear(); cx.notify(); } }] : []),
      { label: "Reset the columns", run: (cx) => { g.widths = {}; g.order = null; g.hidden.clear(); cx.notify(); } }, "-",
      { label: "Copy the name", symbol: "copy", run: (cx) => cx.write_to_clipboard(c.name) },
    ];
  },
  cellMenu(g, src, r, c, { filter }) {
    const v = c === null ? undefined : src.row(r)?.[c], rows = pickedRows(g), on = this.grid?.on, usable = c !== null && !isCut(v) && v !== undefined, short = usable && v !== null ? lineOf(v).slice(0, 24) : "NULL";
    return [
      ...(c !== null ? [{ label: "Show the value", symbol: "view", key: "Enter", run: (cx) => (on.view ?? on.open)(r, c, cx) }, { label: "Copy the value", symbol: "copy", key: "Ctrl+C", disabled: !usable, run: (cx) => cx.write_to_clipboard(v === null ? "" : String(v)) }] : []),
      ...[["tsv", "for a spreadsheet"], ["csv", "as CSV"], ["json", "as JSON"], ["markdown", "as Markdown"], ["insert", "as INSERT"]].map(([k, l]) => ({ label: `Copy ${rows.length === 1 ? "the row" : `${rows.length} rows`} ${l}`, run: (cx) => on.copy(rows, k, cx) })),
      ...(usable ? ["-", { label: `Only ${v === null ? "NULL" : `= ${short}`}`, symbol: "filter", run: filter(v === null ? "null" : "eq", v) }, { label: `Without ${short}`, run: filter(v === null ? "not-null" : "ne", v) }] : []),
    ];
  },
  copyRows(p, cx) {
    this.act(cx, async (cx) => { const r = await rpc(cx, "export", { ...p, header: p.kind !== "tsv" || p.rows?.length > 1 || p.picked?.length > 1 }); cx.write_to_clipboard(r.text); this.toast(`${r.count} row${r.count === 1 ? "" : "s"} copied`, cx); });
  },
};
