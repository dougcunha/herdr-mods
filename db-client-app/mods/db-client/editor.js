// The SQL tab: the editor, its completion strip, running, transactions and the results.

import { div } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState } from "gpui-base";
import { notify, settings, theme } from "herdr";
import { rpc } from "./client.js";
import { suggest } from "./complete.js";
import { newGrid, renderGrid } from "./grid.js";
import { S, connection, dbKey, dialectOf, driverOf, maxRows } from "./state.js";
import { button, duration, empty, envColor, ico, iconButton, kbd, mono, notice, pill, plural, spinner, tint, toggle, zoom } from "./ui.js";

const PAGE = 500, STRIP = 27;
const KIND = { column: ["C", "ansi4"], table: ["T", "accent"], view: ["V", "ansi5"], "materialized view": ["V", "ansi5"], synonym: ["Y", "ansi2"], keyword: ["K", "dim"], function: ["ƒ", "ansi6"], alias: ["A", "ansi3"], schema: ["S", "ansi2"] };
const DANGER = { "drop-database": "Drops a database", drop: "Drops an object", truncate: "Deletes all rows of a table", "delete-all": "DELETE without WHERE", "update-all": "UPDATE without WHERE" };

export const editorMethods = {
  /** The editor state of a tab. Call it from init or a handler, never from render. */
  ensureEditor(x) {
    if (x?.kind !== "sql" || this.editors.has(x.id)) return;
    const t = theme();
    const state = EditorState.new({ language: "sql", value: x.sql ?? "", font_family: mono(), font_size: Number(settings().font_size) || 13, tab_size: 2, folding: false,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi6, constant: t.ansi6, boolean: t.ansi6, operator: t.muted, variable: t.foreground, punctuation: t.muted } });
    let before = x.sql ?? "";
    state.on("change", (_e, cx) => {
      const text = state.value();
      if (text === x.sql) return;
      before = x.sql ?? "";
      x.sql = text;
      // The editor keeps the Tab key: it writes 2 spaces. With suggestions on the screen, that means "take this one".
      const s = this.strip?.tab === x.id ? this.strip : null, at = state.selected_range().end;
      if (s && at === s.to + 2 && text === `${before.slice(0, s.to)}  ${before.slice(s.to)}`) this.accept(s.at, cx, at); else this.complete(x, cx);
      this.persist(cx);
      cx.notify();
    });
    // Ctrl+Enter also writes a new line in the editor. Take it out again, then run.
    state.on("submit", (e, cx) => {
      if (!e.secondary) return;
      const text = state.value(), end = state.selected_range().end, start = text.lastIndexOf("\n", end - 1), old = before.slice(start, before.length - (text.length - end));
      if (start >= 0 && before === text.slice(0, start) + old + text.slice(end)) { state.set_selected_range({ start, end }); state.replace(old); state.set_selected_range({ start, end: start + old.length }); }
      this.strip = null;
      this.runSql(x, "here", cx);
    });
    state.on("focus", (_e, cx) => { this.grid = null; this.inTree = false; cx.notify(); });
    this.editors.set(x.id, state);
  },
  focusEditor(x, cx) { const e = this.editors.get(x?.id); if (!e) return; e.focus(); cx.timer.after(40, () => e.focus()); },

  complete(x, cx, force = false) {
    const e = this.editors.get(x.id), sel = e.selected_range(), key = dbKey(x.connection, x.database);
    if (sel.start !== sel.end) { this.strip = null; return; }
    if (!S.data.has(`cols|${key}`)) this.loadColumns(cx, x.connection, x.database);
    const columns = S.data.get(`cols|${key}`) ?? [];
    // The tree has the objects only after the person opens the database there.
    const objects = S.data.get(`d|${key}`) ?? [...new Map(columns.map((c) => [`${c.schema}.${c.table}`, { kind: "table", schema: c.schema, name: c.table }])).values()];
    const r = suggest({ sql: x.sql, offset: sel.end, dialect: dialectOf(x.connection), columns, objects, force });
    this.strip = r ? { ...r, tab: x.id, at: 0 } : null;
  },
  /** Writes suggestion `i`. `end`: the end of the replaced text, when the Tab key added spaces after the word. */
  accept(i, cx, end = null) {
    const s = this.strip, e = this.editors.get(s?.tab);
    if (!e || !s.items[i]) return;
    this.strip = null;
    e.set_selected_range({ start: s.from, end: end ?? s.to });
    e.replace(s.items[i].text);
    this.strip = null;
    e.focus();
    cx.notify();
  },
  insertText(text, cx) { const x = this.active(), e = x && this.editors.get(x.id); if (!e) return; e.replace(text); this.focusEditor(x, cx); },

  /** mode: "here" (the selection, else the statement at the cursor), "all", or { file }. */
  runSql(x, mode, cx) {
    const old = S.runs.get(x.id);
    if (old?.state === "running" || !connection(x.connection)) return;
    const e = this.editors.get(x.id), sel = e.selected_range(), text = e.value();
    let base = 0, p = { sql: text, at: null };
    if (mode.file) p = { sql: "", file: mode.file }; else if (mode === "here" && sel.start !== sel.end) { base = sel.start; p.sql = text.slice(sel.start, sel.end); } else if (mode === "here") p.at = sel.end;
    this.strip = null;
    cx.spawn(async (cx) => {
      const params = { ...p, tab: x.id, connection: x.connection, database: x.database, autoCommit: x.autoCommit !== false, maxRows: maxRows() };
      try {
        await this.guard(cx, x.connection, async () => {
          let job;
          try { ({ job } = await rpc(cx, "run.start", params)); } catch (err) {
            if (err.code !== "CONFIRM") throw err;
            const c = connection(x.connection), production = err.environment === "production";
            const ok = await this.confirm(cx, { title: production ? "Dangerous SQL in production" : "Dangerous SQL", danger: true, label: "Run it", word: production ? x.database ?? c.name : null,
              text: `${c.name}${x.database ? ` · ${x.database}` : ""}`, list: err.dangers.map((d) => `${DANGER[d.kind] ?? d.kind}: ${d.text}`) });
            if (!ok) return;
            params.confirmed = true;
            ({ job } = await rpc(cx, "run.start", params));
          }
          const run = { job, base, state: "running", started: Date.now(), messages: [], sets: [], at: 0, grids: [], pages: [], tx: Boolean(old?.tx) };
          S.runs.set(x.id, run);
          cx.notify();
          await this.follow(cx, x, run);
          if (["PASSWORD", "NEEDS_INSTALL", "LOGIN"].includes(run.error?.code)) throw Object.assign(new Error(run.error.message), run.error);
        });
      } catch (err) { if (!err.quiet) S.runs.set(x.id, { state: "error", error: { message: err.message, code: err.code }, messages: [], sets: [], at: "messages", grids: [], pages: [], tx: Boolean(S.runs.get(x.id)?.tx) }); }
      cx.notify();
    });
  },
  /** Asks for the state of a job until it ends. A new copy of the workbench goes on with it. */
  async follow(cx, x, run) {
    while (run.state === "running") {
      try { Object.assign(run, await rpc(cx, "run.poll", { job: run.job, wait: 1000 })); } catch (e) { Object.assign(run, { state: "error", error: { message: e.message, code: e.code }, sets: [] }); }
      cx.notify();
    }
    if (S.runs.get(x.id) !== run) return;
    run.grids = run.sets.map(newGrid);
    run.pages = run.sets.map(() => new Map());
    run.at = run.sets.length && !run.error ? 0 : "messages";
    const c = connection(x.connection);
    if (c && !["CONNECT", "LOGIN", "PASSWORD"].includes(run.error?.code)) c.connected = true;
    // A script can change the objects: the tree reads them again when it shows them.
    if (/\b(create|alter|drop|rename|sp_rename|truncate)\b/i.test(x.sql ?? "") && S.data.has(`d|${dbKey(x.connection, x.database)}`)) this.loadObjects(cx, x.connection, x.database, true);
  },
  cancelRun(x, cx) { const r = S.runs.get(x.id); if (r?.job) this.act(cx, (cx) => rpc(cx, "run.cancel", { job: r.job })); },
  endTx(x, commit, cx) {
    this.act(cx, async (cx) => {
      await rpc(cx, "tx.end", { tab: x.id, commit });
      const r = S.runs.get(x.id);
      if (r) r.tx = false;
      notify({ title: commit ? "The transaction is committed" : "The transaction is rolled back", level: "success", timeout: 2500 });
    });
  },

  /** The source of a result for the grid. Its rows come in pages from the helper. */
  runSource(x, run, set) {
    const info = run.sets[set], pages = run.pages[set];
    return {
      columns: info.columns, count: info.count, order: info.order,
      row: (r) => pages.get(Math.floor(r / PAGE))?.[r % PAGE] ?? null,
      need: (a, b) => { for (let p = Math.floor(a / PAGE); p <= Math.floor(b / PAGE); p++) if (!pages.has(p)) { pages.set(p, null); this.later((cx) => this.act(cx, async (cx) => { try { pages.set(p, (await rpc(cx, "run.page", { job: run.job, set, offset: p * PAGE, limit: PAGE })).rows); } catch (e) { pages.delete(p); if (e.code === "NO_JOB") { run.state = "error"; run.sets = []; run.at = "messages"; run.error = { message: e.message }; } else throw e; } })); } },
    };
  },
  arrange(x, run, set, { order, filters }, cx) {
    this.act(cx, async (cx) => {
      const info = run.sets[set], r = await rpc(cx, "run.arrange", { job: run.job, set, order: order === undefined ? info.order : order, filters: filters ?? info.filters });
      if (order !== undefined) info.order = order;
      if (filters) info.filters = filters;
      info.count = r.count;
      run.pages[set] = new Map();
      Object.assign(run.grids[set], { y: 0, rows: new Set(), cell: null });
    });
  },

  renderSql(t, x) {
    const c = connection(x.connection), run = S.runs.get(x.id), busy = run?.state === "running", state = this.editors.get(x.id), h = this.paneH ?? 600;
    if (!c) return empty(t, "server", "The connection of this tab does not exist any more", "Copy the SQL to an other editor.");
    const wide = (this.width ?? 1000) - S.treeWidth > 860, color = envColor(t, c.environment), many = driverOf(x.connection)?.features?.databases !== false;
    const bar = h_flex().w_full().h(38).flex_none().px(8).gap(6).items_center().border_b(1).border_color(t.border)
      .child(busy ? button(t, "run-stop", "Cancel", (cx) => this.cancelRun(x, cx), { symbol: "stop", small: true, danger: true, tooltip: "Cancel the query (Esc)" })
        : button(t, "run", "Run", (cx) => this.runSql(x, "here", cx), { symbol: "play", small: true, primary: true, tooltip: "Run the selection or the statement at the cursor (Ctrl+Enter)" }))
      .child(button(t, "run-all", "Run all", (cx) => this.runSql(x, "all", cx), { small: true, disabled: busy, tooltip: "Run the whole text (Ctrl+Shift+Enter)" }))
      .child(h_flex().id("sql-db").h(24).min_w(0).flex_shrink_1().px(8).gap(6).items_center().rounded(7).border_1().border_color(t.border).bg(t.raised).text_size(11.5).cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Choose the connection and the database")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((e, cx) => this.openMenu(e, this.databaseMenu(x), cx))
        .child(div().size(7).flex_none().rounded(4).bg(color)).child(div().min_w(0).truncate().child(`${c.name}${many && x.database ? ` · ${x.database}` : ""}`)).child(div().text_size(9).text_color(t.dim).child("▼")))
      .when(wide && c.environment === "production", (e) => e.child(pill(t, "Production", color))).when(wide && c.readOnly, (e) => e.child(pill(t, "Read-only")))
      .child(div().flex_1())
      .when(Boolean(run?.tx), (e) => e.when(wide, (b) => b.child(pill(t, "Open transaction", t.ansi3)))
        .child(button(t, "tx-commit", "Commit", (cx) => this.endTx(x, true, cx), { small: true, symbol: "check", disabled: busy })).child(button(t, "tx-rollback", "Rollback", (cx) => this.endTx(x, false, cx), { small: true, symbol: "back", disabled: busy })))
      .child(h_flex().gap(6).items_center().text_size(11.5).text_color(t.muted).child(wide ? "Auto commit" : "Auto").child(toggle(t, "sql-auto", x.autoCommit !== false, (cx) => {
        if (x.autoCommit === false && run?.tx) return void notify({ title: "Commit or roll back the open transaction first", level: "warning", timeout: 3500 });
        x.autoCommit = x.autoCommit === false; this.persist(cx); cx.notify();
      })))
      .child(iconButton(t, "sql-ai", "sparkles", (cx) => this.openAgent(x, cx), { tooltip: "Write SQL with an agent (Ctrl+I)" }))
      .child(iconButton(t, "sql-save", "star", (cx) => this.openSaveQuery(x, cx), { tooltip: "Save the query with a name (Ctrl+S)" }));

    const top = Math.round(Math.max(90, Math.min(h - 38 - 120, (h - 38) * S.split)));
    return v_flex().size_full().min_h(0).child(bar)
      .child(v_flex().w_full().h(top).flex_none().min_h(0)
        .child(div().flex_1().min_h(0).w_full().bg(t.background).on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.grid = null; }).when(Boolean(state), (e) => e.child(Editor.new(state).size_full())))
        .child(this.renderStrip(t, x)))
      .child(div().id("split").w_full().h(5).flex_none().bg(t.border).cursor_row_resize().hover((s) => s.bg(t.accent))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); const from = S.split; this.startDrag({ x: e.position.x, y: e.position.y, move: (_dx, dy) => { S.split = Math.max(0.12, Math.min(0.85, from + dy / (h - 38))); } }); }))
      .child(div().flex_1().min_h(0).w_full().child(this.renderRun(t, x, run)));
  },
  renderStrip(t, x) {
    const s = this.strip?.tab === x.id ? this.strip : null, box = h_flex().id("strip").w_full().h(STRIP).flex_none().px(6).gap(3).items_center().overflow_hidden().border_t(1).border_color(t.border).bg(t.surface);
    if (!s) return box.gap(10).px(10).text_size(11).text_color(t.dim).child(h_flex().gap(4).items_center().child(kbd(t, "Ctrl+↵")).child("run")).child(h_flex().gap(4).items_center().child(kbd(t, "Ctrl+Space")).child("suggestions"));
    const from = Math.max(0, s.at - 3);
    return box.child(kbd(t, "Tab")).children(s.items.slice(from, from + 14).map((item, n) => {
      const i = from + n, on = i === s.at, [letter, key] = KIND[item.kind] ?? ["·", "dim"];
      return h_flex().id(`sg-${i}`).h(21).px(7).gap(5).flex_none().items_center().rounded(5).cursor_pointer().text_size(12).font_family(mono()).bg(on ? tint(t.accent, "30") : "#00000000").text_color(on ? t.foreground : t.muted).hover((e) => e.bg(t.hover))
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.accept(i, cx); })
        .child(div().text_size(10).font_bold().text_color(t[key]).child(letter)).child(item.label).when(on && Boolean(item.detail), (e) => e.child(div().text_size(10.5).text_color(t.dim).child(item.detail)));
    })).child(div().flex_1()).when(s.items.length > 1, (e) => e.child(div().flex_none().text_size(10.5).text_color(t.dim).child("Ctrl+J / Ctrl+K")));
  },
  renderRun(t, x, run) {
    if (!run) return empty(t, "play", "No result yet", "Ctrl+Enter runs the selection, or the statement at the cursor.");
    if (run.state === "running") return empty(t, null, "The query runs…", `${duration(Date.now() - run.started)}${run.step?.of > 1 ? ` · statement ${run.step.at} of ${run.step.of}` : ""}`);
    const set = run.at === "messages" ? null : run.sets[run.at];
    const tab = (id, label, on, pick) => h_flex().id(`rt-${id}`).h_full().px(10).gap(5).items_center().cursor_pointer().text_size(11.5).border_b(2).border_color(on ? t.accent : "#00000000").text_color(on ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { run.at = pick; cx.notify(); }).child(label);
    const bar = h_flex().w_full().h(30).flex_none().pr(6).items_center().bg(t.surface).border_b(1).border_color(t.border)
      .children(run.sets.slice(0, 12).map((s, i) => tab(i, run.sets.length > 1 ? `Result ${i + 1}` : "Result", run.at === i, i)))
      .child(tab("m", `Messages${run.messages.length ? ` (${run.messages.length})` : ""}`, run.at === "messages", "messages"))
      .child(div().flex_1())
      .when(Boolean(set?.filters.length), (e) => e.child(button(t, "rf-clear", `Clear ${plural(set.filters.length, "filter")}`, (cx) => this.arrange(x, run, run.at, { filters: [] }, cx), { small: true, symbol: "close" })))
      .child(div().px(8).flex_none().text_size(11).text_color(set?.truncated ? t.ansi3 : t.dim).child(set ? `${set.count !== set.total ? `${set.count.toLocaleString("en-US")} of ` : ""}${plural(set.total, "row")}${set.truncated ? " (limit reached)" : ""} · ${duration(set.ms)}` : duration(run.ms ?? 0)))
      .when(Boolean(set), (e) => e.child(iconButton(t, "run-export", "download", (cx) => this.openExport({ connection: x.connection, database: x.database, job: run.job, set: run.at, name: "result" }, cx), { tooltip: "Export the result" })));
    if (!set) {
      const err = run.error;
      return v_flex().size_full().min_h(0).child(bar).child(v_flex().id("messages").flex_1().min_h(0).w_full().p(10).gap(8).overflow_y_scrollbar()
        .when(Boolean(err), (e) => e.child(notice(t, run.state === "cancelled" ? "info" : "error", `${err.message}${err.line ? ` (line ${err.line} of the statement)` : ""}`, h_flex().gap(6)
          .when(err.offset != null, (b) => b.child(button(t, "err-go", "Show", (cx) => { const e2 = this.editors.get(x.id), at = Math.min(e2.value().length, run.base + err.offset); e2.set_selected_range({ start: at, end: at }); this.focusEditor(x, cx); }, { small: true })))
          .when(run.state !== "cancelled" && S.agents.length > 0, (b) => b.child(button(t, "err-fix", "Fix with agent", (cx) => this.openAgent(x, cx, err.message), { small: true, symbol: "sparkles" })).child(button(t, "err-send", "Send to an open agent", (cx) => this.sendToAgent({ text: `${x.sql}\n\n/* ${driverOf(x.connection).name}: ${err.message} */\n`, what: "the SQL and its error", message: "Find the cause of this SQL error." }, cx), { small: true }))))))
        .when(!err && !run.messages.length, (e) => e.child(notice(t, "ok", "Done.")))
        .children(run.messages.map((m) => h_flex().w_full().gap(8).items_start().text_size(12).font_family(mono()).child(ico(m.level === "error" ? "alert" : m.level === "count" ? "check" : "info", 12, m.level === "error" ? t.ansi1 : t.dim)).child(div().flex_1().min_w(0).child(m.text)))));
    }
    const g = run.grids[run.at], src = this.runSource(x, run, run.at), at = run.at;
    if (!g) return empty(t, null, "Reading…");
    return v_flex().size_full().min_h(0).child(bar).child(div().flex_1().min_h(0).w_full().child(src.count || src.columns.length ? renderGrid(t, this, `g-${x.id}-${at}`, g, src, this.runGridActions(x, run, at, g, src)) : empty(t, "table", "No rows")));
  },
  runGridActions(x, run, set, g, src) {
    const filter = (f) => (cx) => this.arrange(x, run, set, { filters: [...run.sets[set].filters.filter((y) => y.column !== f.column || y.op !== f.op), f] }, cx);
    const ctx = { connection: x.connection, database: x.database };
    return {
      sort: (i, cx) => { const o = src.order; this.arrange(x, run, set, { order: o?.column !== i ? { column: i, desc: false } : o.desc ? null : { column: i, desc: true } }, cx); },
      head: (i, e, cx) => this.openMenu(e, this.columnMenu(g, src, i, { sort: (desc) => (cx) => this.arrange(x, run, set, { order: desc === null ? null : { column: i, desc } }, cx), filter: (op, value) => filter({ column: i, op, value }) }), cx),
      cell: (r, c, e, cx) => this.openMenu(e, this.cellMenu(g, src, r, c, { ...ctx, filter: (op, value) => filter({ column: c, op, value }), rowsFor: { job: run.job, set } }), cx),
      open: (r, c, cx) => this.openCell(src, r, c, () => (cx) => rpc(cx, "run.cell", { job: run.job, set, row: r, column: c }), cx),
      copy: (rows, kind, cx) => this.copyRows({ ...ctx, kind, job: run.job, set, picked: rows }, cx),
    };
  },
};
