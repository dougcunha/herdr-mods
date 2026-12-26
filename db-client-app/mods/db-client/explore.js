// The work on the objects of the tree: scripts in an editor, what uses an object, the search in the source code, and
// the snapshots of a database.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { notify } from "herdr";
import { rpc } from "./client.js";
import { S, connection, driverOf, hasRows, objectName, snapshotOf } from "./state.js";
import { actionsFor } from "./scripts.js";
import { objectIcon } from "./tree.js";
import { button, field, ico, iconButton, labeled, mono, notice, plural, spinner } from "./ui.js";

const SYMBOL = { sql: "sql", new: "plus", run: "play", change: "pencil", drop: "trash" };
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };

export const exploreMethods = {
  // ---- scripts
  /** The menu items of the actions of scripts.js for an object, or a part of a table, in 1 group. */
  scripts(r, object, group, part = null) {
    const c = connection(r.connection);
    return actionsFor(c?.driver, object, part, c?.readOnly || Boolean(snapshotOf(r.connection, r.database))).filter((a) => a.group === group)
      .map((a) => ({ label: a.label, symbol: a.action === "modify" ? "pencil" : SYMBOL[group], danger: a.danger, run: (cx) => this.openScript(r, a, object, part, cx) }));
  },
  /** An item that opens a menu of its own, or nothing when it would be empty. */
  sub: (label, symbol, items) => (items.length ? [{ label, symbol, items }] : []),
  openScript(r, a, object, part, cx) {
    this.act(cx, async (cx) => {
      const { sql } = await this.guard(cx, r.connection, () => rpc(cx, "tree.script", { connection: r.connection, database: r.database ?? null, action: a.action, object, part }));
      this.later((cx) => this.newSql(r, cx, { sql, title: `${a.group === "new" ? "New " : ""}${a.label.replace("…", "")}${a.group === "new" ? "" : ` ${part?.name ?? object.name}`}` }));
    });
  },

  // ---- lists of objects
  /** Opens an object of a list: its rows, or its source at a line. */
  openFound(at, object, line, cx) {
    this.closeSheet(cx);
    const r = { ...at, object };
    if (hasRows(object) && !line) this.openData(r, cx); else this.openSource(r, cx, line);
  },
  foundRow(t, id, at, object, cx_) {
    const out = object.kind === "external";
    return h_flex().id(id).w_full().h(28).flex_none().px(8).gap(8).items_center().rounded(6).when(!out, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.openFound(at, object, cx_?.line, cx)))
      .child(ico(out ? "external" : objectIcon(object.kind), 13, t.muted)).child(div().flex_1().min_w(0).truncate().text_size(12.5).child(objectName(object)))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(out ? "other database" : object.kind))
      .when(!out, (e) => e.child(iconButton(t, `${id}-go`, "list", (cx) => { this.closeSheet(cx); this.reveal(at, object, cx); }, { size: 20, tooltip: "Show in the tree" })));
  },
  openDependencies(r, cx) {
    const at = { connection: r.connection, database: r.database ?? null };
    let found = null, problem = null;
    const list = (t, id, title, items) => v_flex().w_full().gap(2).child(div().text_size(11.5).text_color(t.muted).child(`${title} (${items.length})`))
      .children(items.length ? items.slice(0, 300).map((o, i) => this.foundRow(t, `${id}-${i}`, at, o)) : [div().px(8).py(4).text_size(12).text_color(t.dim).child("Nothing")]);
    this.openSheet({ title: `Dependencies of ${objectName(r.object)}`, symbol: "compare", width: 560, label: "Close",
      body: (t) => [problem ? notice(t, "error", problem) : !found ? h_flex().py(20).justify_center().child(spinner(t)) : null, found && list(t, "by", "Used by", found.usedBy), found && list(t, "us", "Uses", found.uses),
        found && notice(t, "info", "SQL that a routine builds as text (dynamic SQL) is not here. Use the search in the source code to find it.")] }, cx);
    cx.spawn(async (cx) => { try { found = await this.guard(cx, at.connection, () => rpc(cx, "tree.dependencies", { ...at, object: r.object })); } catch (e) { problem = e.message; } cx.notify(); });
  },
  openCodeSearch(at, cx, text = "") {
    const c = connection(at?.connection);
    if (!c) return;
    if (!driverOf(c.id)?.features?.searchSource) return void notify({ title: "This driver cannot search in the source code", level: "warning", timeout: 3500 });
    let found = null, busy = false, problem = null, last = "", turn = 0;
    const search = this.input({ value: text, placeholder: "Text in a view, routine or trigger. Then press Enter", submit: (_v, cx) => go(cx) });
    const go = (cx) => {
      last = search.value().trim();
      if (!last) return;
      const mine = ++turn;
      busy = true; problem = null;
      cx.notify();
      cx.spawn(async (cx) => {
        let r = null, bad = null;
        try { r = await this.guard(cx, c.id, () => rpc(cx, "tree.searchSource", { connection: c.id, database: at.database ?? null, text: last })); } catch (e) { bad = e.message; }
        if (mine === turn) { found = r; problem = bad; busy = false; }
        cx.notify();
      });
    };
    this.openSheet({ title: `Search in the source code${at.database ? ` of ${at.database}` : ""}`, symbol: "search", width: 760, label: "Close", focus: search,
      body: (t) => [h_flex().w_full().gap(8).items_center().child(div().flex_1().min_w(0).child(field(t, search, { symbol: "search", height: 28 }))).child(button(t, "cs-go", "Search", (cx) => go(cx), { small: true, busy })),
        problem && notice(t, "error", problem), found && div().text_size(11.5).text_color(t.muted).child(`${plural(found.length, "object")}${found.length === 300 ? " (limit reached)" : ""} with "${last}"`),
        ...(found ?? []).slice(0, 100).map((x, i) => v_flex().w_full().flex_none().rounded(7).bg(t.background).border_1().border_color(t.border).p(3).child(this.foundRow(t, `cs-${i}`, at, x.object, { line: x.hits[0]?.line ?? 1 }))
          .children(x.hits.map((h, n) => h_flex().id(`cs-${i}-${n}`).w_full().h(22).px(8).gap(8).items_center().rounded(5).cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.openFound(at, x.object, h.line, cx))
            .child(div().w(38).flex_none().text_right().text_size(11).text_color(t.dim).child(String(h.line))).child(div().flex_1().min_w(0).truncate().text_size(11.5).font_family(mono()).text_color(t.muted).child(h.text))))),
        found?.length > 100 && notice(t, "info", "Only the first 100 objects are here. Write more text.")] }, cx);
    if (text) go(cx);
  },

  // ---- snapshots
  openSnapshot(at, cx) {
    const input = this.input({ value: `${at.database}_ss_${stamp()}`, submit: (_v, cx) => this.submitSheet(cx) });
    this.openSheet({ title: `Create a snapshot of ${at.database}`, symbol: "camera", label: "Create", focus: input,
      body: (t) => [labeled(t, "Name", field(t, input, { code: true }), "A snapshot is a read-only copy of the database at this moment. Its files are in the folder of the data files, on the server."),
        notice(t, "info", "A snapshot is not a backup: it needs the files of its database.")],
      submit: async (cx) => {
        const { name } = await this.guard(cx, at.connection, () => rpc(cx, "snapshot.create", { ...at, name: input.value() }));
        S.open.add(`d|${at.connection}|${at.database}`); S.open.add(`snapshots|${at.connection}|${at.database}`);
        await this.loadConnection(cx, at.connection, true);
        this.loadObjects(cx, at.connection, at.database);
        this.toast(`Snapshot ${name} created`, cx);
      } }, cx);
  },
  /** what: "restore" (the database gets the data of the snapshot) or "drop". */
  openSnapshotAction(at, of, what, cx) {
    const c = connection(at.connection), production = c.environment === "production", restore = what === "restore", target = restore ? of : at.database, input = this.input({ placeholder: target, change: (_v, cx) => cx.notify(), submit: (_v, cx) => this.submitSheet(cx) });
    const sheet = this.openSheet({ title: restore ? `Restore ${of} from a snapshot` : `Drop the snapshot ${at.database}`, symbol: restore ? "upload" : "trash", danger: true, label: restore ? "Restore" : "Drop", focus: production ? input : null, info: null, disabled: () => production && input.value() !== target,
      body: (t) => [notice(t, "error", restore ? `${of} gets the data and the objects of ${at.database}. All later changes are lost, and you cannot undo it.` : `This deletes the snapshot ${at.database}. The database ${of} does not change.`),
        restore && notice(t, "warn", `All sessions of ${of} are disconnected${sheet.info?.sessions ? ` (${plural(sheet.info.sessions, "other session")} now)` : ""}, and their open transactions roll back. The restore also breaks the chain of the log backups: make a full backup after it.`),
        production && labeled(t, `Write ${target} to confirm`, field(t, input, { code: true }))],
      submit: async (cx) => {
        const p = { connection: c.id, snapshot: at.database, database: of, confirm: production ? input.value() : true };
        if (restore) await this.task(cx, await this.guard(cx, c.id, () => rpc(cx, "snapshot.restore", p))); else await this.guard(cx, c.id, () => rpc(cx, "snapshot.drop", p));
        // The helper closed the sessions of these databases, and their open transactions with them.
        for (const x of S.tabs) if (x.connection === c.id && (x.database === at.database || (restore && x.database === of))) { const r = S.runs.get(x.id); if (r) r.tx = false; if (!restore) x.database = of; }
        if (!restore) this.treeAt = null;
        await this.loadConnection(cx, c.id, true);
        if (restore && S.data.has(`d|${c.id}|${of}`)) await this.loadObjects(cx, c.id, of, true);
        this.persist(cx);
        this.toast(restore ? `${of} is restored from ${at.database}` : `Snapshot ${at.database} dropped`, cx);
      } }, cx);
    if (restore) this.usersOf({ connection: c.id, database: of }, sheet, cx);
  },
};
