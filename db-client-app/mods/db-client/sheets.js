// The dialogs inside of the workbench ("sheets"): 1 object with a title, a body and buttons.
//
// { title, symbol, width, body(t) -> elements, submit?(cx), label?, danger?, disabled?(), extra?(t) -> elements,
//   error, busy, note, close?() }

import { div } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState } from "gpui-base";
import { agents as liveAgents, focused, hc, home, notify, panes, pickFiles, readTextFile, setShared, spaces, writeTextFile } from "herdr";
import { dataFolder, rpc } from "./client.js";
import { S, agent, connection, driver, driverOf, homeDatabase, uid } from "./state.js";
import { ENV_LABEL, ago, button, duration, empty, envColor, field, ico, iconButton, labeled, mono, notice, pill, plural, segmented, spinner, tint, toggle } from "./ui.js";

const slash = (p) => String(p ?? "").replace(/\\/g, "/");
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
const downloads = () => `${slash(home())}/Downloads`;
const safe = (s) => String(s).replace(/[^\p{L}\p{N}_.-]+/gu, "_");
const lines = (t, text, max = 220) => div().id("sheet-lines").w_full().max_h(max).p(10).rounded(7).bg(t.background).border_1().border_color(t.border).overflow_y_scrollbar()
  .child(v_flex().w_full().gap(4).children((Array.isArray(text) ? text : String(text).split("\n")).slice(0, 300).map((x) => div().w_full().text_size(11.5).font_family(mono()).child(String(x) || " "))));
const row = (label, control) => h_flex().w_full().gap(10).items_center().child(div().flex_1().min_w(0).text_size(12).child(label)).child(control);

/** The folder of the project on the screen, on this computer, or null. */
export function projectFolder() {
  const f = focused(), p = panes().find((x) => x.pane === f?.pane && x.terminal), s = spaces().find((x) => x.active);
  return s?.machine ? null : (p?.cwd ?? s?.folder ?? null);
}

export const sheetMethods = {
  openSheet(sheet, cx) {
    this.menu = null;
    this.strip = null;
    this.sheet = { width: 520, error: null, busy: false, ...sheet };
    (sheet.focus ?? this.handle).focus();
    cx.timer.after(50, () => { if (this.sheet?.title === sheet.title) (sheet.focus ?? this.handle).focus(); });
    cx.notify();
    return this.sheet;
  },
  closeSheet(cx) { const s = this.sheet; this.sheet = null; s?.close?.(); this.handle.focus(); cx.timer.after(40, () => { if (!this.sheet) this.handle.focus(); }); cx.notify(); },
  submitSheet(cx) {
    const s = this.sheet;
    if (!s?.submit || s.busy || s.disabled?.()) return;
    s.busy = true; s.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { if ((await s.submit(cx, s)) !== false && this.sheet === s) this.closeSheet(cx); } catch (e) { if (!e.quiet) s.error = e.message; }
      s.busy = false;
      cx.notify();
    });
  },
  renderSheet(t) {
    const s = this.sheet;
    return div().id("sheet-back").absolute().inset_0().bg("#00000066").on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_mouse_down("right", (_e, cx) => cx.stop_propagation()).on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(v_flex().size_full().items_center().justify_center().p(20)
        .child(v_flex().id("sheet").w(s.width).max_w(Math.max(300, (this.width ?? 900) - 40)).max_h(Math.max(240, (this.height ?? 700) - 40)).rounded(12).bg(t.popover).border_1().border_color(t.border).shadow_lg()
          .child(h_flex().w_full().h(46).flex_none().px(14).gap(9).items_center().border_b(1).border_color(t.border).child(ico(s.symbol ?? "database", 15, s.danger ? t.ansi1 : t.accent)).child(div().flex_1().min_w(0).truncate().text_size(14).font_medium().child(s.title))
            .child(iconButton(t, "sheet-x", "close", (cx) => this.closeSheet(cx), { tooltip: "Close (Esc)" })))
          .child(v_flex().id("sheet-body").w_full().flex_1().min_h(0).p(14).gap(11).overflow_y_scrollbar().children(s.body(t).filter(Boolean)).when(Boolean(s.error), (e) => e.child(notice(t, "error", s.error))))
          .when(!s.bare, (e) => e.child(h_flex().w_full().flex_none().px(14).py(10).gap(8).items_center().border_t(1).border_color(t.border).children((s.extra?.(t) ?? []).filter(Boolean)).child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(s.busy ? s.note ?? "" : ""))
            .when(!s.only && Boolean(s.submit), (b) => b.child(button(t, "sheet-no", "Cancel", (cx) => this.closeSheet(cx))))
            .child(button(t, "sheet-ok", s.label ?? "OK", (cx) => (s.submit ? this.submitSheet(cx) : this.closeSheet(cx)), { primary: true, danger: s.danger, busy: s.busy, disabled: s.disabled?.() ?? false }))))));
  },

  /** Asks the person. `word`: the text to write before the button works. Gives true or false. */
  confirm(cx, { title, text = "", list = null, label = "OK", danger = false, word = null, only = false }) {
    return new Promise((resolve) => {
      let ok = false;
      const input = word ? this.input({ placeholder: word, change: (_v, cx) => cx.notify(), submit: (_v, cx) => this.submitSheet(cx) }) : null;
      this.openSheet({ title, symbol: danger ? "alert" : "info", danger, label, only, focus: input, disabled: () => Boolean(word) && input.value() !== word, submit: () => { ok = true; }, close: () => resolve(ok),
        body: (t) => [text && div().text_size(12.5).text_color(t.muted).child(text), list && lines(t, list), word && labeled(t, `Write ${word} to confirm`, field(t, input, { code: true }))] }, cx);
    });
  },
  askPassword(cx, id, refused = "") {
    return new Promise((resolve) => {
      let value = null;
      const input = this.input({ submit: (_v, cx) => this.submitSheet(cx) }), c = connection(id);
      input.set_masked(true);
      this.openSheet({ title: `Password of ${c.name}`, symbol: "key", width: 400, label: "Connect", focus: input, submit: () => { value = input.value(); }, close: () => { input.release(); resolve(value); },
        body: (t) => [refused && notice(t, "error", refused), labeled(t, c.values.user ? `User ${c.values.user}` : "Password", field(t, input), "The helper keeps it in memory until you close the connection.")] }, cx);
    });
  },
  /** Waits for a task of the helper. Shows its step in the open sheet. */
  async task(cx, { task }) {
    const sheet = this.sheet;
    for (;;) {
      const r = await rpc(cx, "task.get", { task });
      if (r.state === "done") return r.result;
      if (r.state === "error") throw Object.assign(new Error(r.error.message), { code: r.error.code });
      if (r.state === "cancelled") throw Object.assign(new Error("Cancelled."), { quiet: true });
      if (sheet) sheet.note = `${r.text || "Working…"} · ${duration(Date.now() - r.started)}`;
      cx.notify();
      if (sheet?.busy && this.sheet !== sheet) { await rpc(cx, "task.cancel", { task }); throw Object.assign(new Error("Cancelled."), { quiet: true }); }
      await cx.sleep(400);
    }
  },

  // ---- connections
  openConnection(from, cx, password = "") {
    const c = { id: null, name: "", driver: S.drivers[0]?.id, values: {}, environment: "dev", readOnly: false, autoCommit: true, secret: "store", secretEnv: "", ...JSON.parse(JSON.stringify(from ?? {})) };
    if (!S.drivers.length) return void this.confirm(cx, { title: "No drivers", text: "All drivers are turned off in the settings of PowerMods.", only: true });
    if (!driver(c.driver)) return void this.confirm(cx, { title: "The driver is off", text: `Turn on the driver ${c.driver} in the settings of PowerMods.`, only: true });
    const text = (value, more) => this.input({ value: String(value ?? ""), submit: (_v, cx) => this.submitSheet(cx), change: (_v, cx) => { sheet.tested = null; cx.notify(); }, ...more });
    let inputs = {};
    const build = () => {
      inputs = {};
      for (const f of driver(c.driver).fields) {
        if (c.values[f.id] === undefined && f.default !== undefined) c.values[f.id] = f.default;
        if (["select", "bool"].includes(f.type)) continue;
        inputs[f.id] = text(f.type === "password" ? password : c.values[f.id], { placeholder: f.placeholder ?? (f.type === "password" && c.id && c.secret === "store" ? "Saved. Write a new one to change it" : "") });
        if (f.type === "password") inputs[f.id].set_masked(true);
      }
    };
    const name = text(c.name, { placeholder: "My database" }), env = text(c.secretEnv, { placeholder: "DB_PASSWORD" });
    const read = () => {
      const values = { ...c.values };
      let secret = null;
      for (const f of driver(c.driver).fields) if (inputs[f.id]) { const v = inputs[f.id].value(); if (f.type === "password") secret = v; else values[f.id] = f.type === "number" ? Number(v) || undefined : v; }
      return { connection: { ...c, name: name.value(), values, secretEnv: env.value(), secret: driver(c.driver).fields.some((f) => f.type === "password") ? c.secret : "none" }, password: secret || null };
    };
    const visible = (f) => !f.when || Object.entries(f.when).every(([k, v]) => c.values[k] === v);
    const sheet = this.openSheet({
      title: c.id ? `Edit ${c.name}` : "New connection", symbol: "plug", width: 560, label: "Save", focus: name, tested: null,
      extra: (t) => [button(t, "cn-test", "Test", (cx) => {
        sheet.testing = true; sheet.error = null; sheet.tested = null; cx.notify();
        cx.spawn(async (cx) => {
          const go = () => rpc(cx, "conn.test", read());
          try { let r; try { r = await go(); } catch (e) { if (e.code !== "NEEDS_INSTALL") throw e; await this.installDriver(cx, e.driver); r = await go(); } sheet.tested = `The connection works (${duration(r.ms)}).`; } catch (e) { sheet.error = e.message; }
          sheet.testing = false; cx.notify();
        });
      }, { symbol: "zap", busy: sheet.testing })],
      submit: async (cx) => {
        const saved = await rpc(cx, "conn.save", read());
        await this.readConnections(cx);
        this.forget(saved.id);
        S.open.add(saved.id);
        this.loadConnection(cx, saved.id, true);
      },
      body: (t) => {
        const d = driver(c.driver), out = [];
        out.push(labeled(t, "Name", field(t, name)));
        if (!c.id) out.push(labeled(t, "Database type", h_flex().flex_wrap().gap(6).child(segmented(t, "cn-driver", S.drivers.map((x) => ({ value: x.id, label: x.name })), c.driver, (v, cx) => { c.driver = v; c.values = {}; build(); cx.notify(); }))));
        const small = [];
        for (const f of d.fields.filter(visible)) {
          if (f.type === "bool") small.push(row(f.label, toggle(t, `cf-${f.id}`, Boolean(c.values[f.id]), (cx) => { c.values[f.id] = !c.values[f.id]; cx.notify(); })));
          else if (f.type === "select") out.push(labeled(t, f.label, h_flex().child(segmented(t, `cf-${f.id}`, f.options, c.values[f.id], (v, cx) => { c.values[f.id] = v; cx.notify(); }))));
          else if (f.type === "file") out.push(labeled(t, f.label, h_flex().w_full().gap(6).child(div().flex_1().min_w(0).child(field(t, inputs[f.id], { code: true }))).child(button(t, `cp-${f.id}`, "Browse…", (cx) => cx.spawn(async () => { const r = await pickFiles({ prompt: "Database file", multiple: false }); if (r?.[0]) inputs[f.id].set_value(slash(r[0])); })))));
          else out.push(labeled(t, f.label, field(t, inputs[f.id], { code: f.type !== "password" })));
          if (f.type === "password") {
            out.push(labeled(t, "Where the password is", h_flex().child(segmented(t, "cn-secret", [{ value: "store", label: "System store" }, { value: "ask", label: "Ask" }, { value: "env", label: "Variable" }, { value: "none", label: "None" }], c.secret, (v, cx) => { c.secret = v; cx.notify(); })),
              { store: "The credential store of the system keeps it. The file of the connections never has it.", ask: "The mod asks for it when it connects.", env: "The mod reads an environment variable of Herdr.", none: "The server needs no password." }[c.secret]));
            if (c.secret === "env") out.push(labeled(t, "Variable", field(t, env, { code: true })));
          }
        }
        return [...out, ...small, labeled(t, "Environment", h_flex().child(segmented(t, "cn-env", Object.entries(ENV_LABEL).map(([value, label]) => ({ value, label, color: envColor(t, value) })), c.environment, (v, cx) => { c.environment = v; cx.notify(); })), c.environment === "production" ? "Dangerous SQL needs the name of the database to run." : ""),
          row("Read-only: blocks all SQL that writes", toggle(t, "cn-ro", c.readOnly, (cx) => { c.readOnly = !c.readOnly; cx.notify(); })), row("New editors start with auto commit", toggle(t, "cn-ac", c.autoCommit, (cx) => { c.autoCommit = !c.autoCommit; cx.notify(); })), sheet.tested && notice(t, "ok", sheet.tested)];
      },
    }, cx);
    build();
    cx.notify();
  },
  deleteConnection(c, cx) {
    this.act(cx, async (cx) => {
      if (!(await this.confirm(cx, { title: `Delete the connection ${c.name}`, text: "The saved password goes too. The database stays as it is.", danger: true, label: "Delete" }))) return;
      await rpc(cx, "conn.delete", { id: c.id });
      this.forget(c.id);
      S.favorites = S.favorites.filter((f) => f.connection !== c.id);
      this.treeAt = null;
      await this.readConnections(cx);
    });
  },
  openDetect(cx) {
    const folder = projectFolder(), input = this.input({ value: slash(folder), placeholder: "Folder of a project", submit: (_v, cx) => find(cx) });
    let found = null, busy = false;
    const find = (cx) => { busy = true; sheet.error = null; cx.notify(); cx.spawn(async (cx) => { try { found = await rpc(cx, "conn.detect", { folder: input.value() }); } catch (e) { sheet.error = e.message; } busy = false; cx.notify(); }); };
    const sheet = this.openSheet({ title: "Find connections in a project", symbol: "search", width: 620, label: "Close", body: (t) => [
      labeled(t, "Folder", h_flex().w_full().gap(6).child(div().flex_1().min_w(0).child(field(t, input, { code: true }))).child(button(t, "dc-find", "Find", find, { symbol: "search", busy })), "Reads appsettings*.json, .env files and SQLite files. Nothing is saved before you click Save."),
      ...(found ?? []).map((f, i) => { const d = driver(f.driver); return h_flex().id(`dc-${i}`).w_full().px(10).py(7).gap(9).items_center().rounded(7).bg(t.background).border_1().border_color(t.border)
        .child(ico("database", 14, t.accent)).child(v_flex().flex_1().min_w(0).child(div().truncate().text_size(12.5).child(f.name)).child(div().truncate().text_size(11).text_color(t.dim).child(`${d?.name ?? `${f.driver} (off)`} · ${f.values.address ?? f.values.host ?? f.values.file}${f.values.database ? ` · ${f.values.database}` : ""} · ${f.source}`)))
        .child(button(t, `dc-use-${i}`, "Use…", (cx) => this.openConnection({ name: f.name, driver: f.driver, values: f.values, secret: f.password ? "store" : "ask" }, cx, f.password), { small: true, disabled: !d })); }),
      found && !found.length && notice(t, "info", "No connection was found in this folder."),
    ] }, cx);
    if (folder) find(cx);
  },

  // ---- databases
  openCreate(id, cx) {
    const c = connection(id), input = this.input({ placeholder: "new_database", submit: (_v, cx) => this.submitSheet(cx) });
    this.openSheet({ title: `Create a database in ${c.name}`, symbol: "database-plus", label: "Create", focus: input, body: (t) => [labeled(t, "Name", field(t, input, { code: true }))],
      submit: async (cx) => { const { name } = await this.guard(cx, id, () => rpc(cx, "db.create", { connection: id, name: input.value() })); S.open.add(id); await this.loadConnection(cx, id, true); this.toast(`Database ${name} created`, cx); } }, cx);
  },
  openCreateFile(cx) {
    const input = this.input({ value: `${slash(projectFolder() ?? home())}/new.db`, submit: (_v, cx) => this.submitSheet(cx) });
    this.openSheet({ title: "Create a SQLite database", symbol: "database-plus", label: "Create", focus: input, body: (t) => [labeled(t, "File", field(t, input, { code: true }), "The mod also saves a connection to the file.")],
      submit: async (cx) => { const { file } = await rpc(cx, "db.createFile", { driver: "sqlite", file: input.value() }), base = slash(file).split("/").at(-1); let name = base; for (let n = 2; S.connections.some((c) => c.name.toLowerCase() === name.toLowerCase()); n++) name = `${base} (${n})`;
        const c = await rpc(cx, "conn.save", { connection: { name, driver: "sqlite", values: { file: slash(file) }, secret: "none" } }); await this.readConnections(cx); S.open.add(c.id); this.loadConnection(cx, c.id, true); } }, cx);
  },
  /** How many other sessions use the database, for the rename and the drop. */
  usersOf(at, sheet, cx) { cx.spawn(async (cx) => { try { sheet.info = await rpc(cx, "db.info", { connection: at.connection, name: at.database }); } catch { sheet.info = { sessions: 0, open: 0 }; } cx.notify(); }); },
  usersNote: (t, sheet) => sheet.info && (sheet.info.sessions || sheet.info.open) ? [notice(t, "warn", [sheet.info.sessions && `${plural(sheet.info.sessions, "other session")} ${sheet.info.sessions === 1 ? "uses" : "use"} the database.`, sheet.info.open && `${plural(sheet.info.open, "open transaction")} of this mod rolls back.`].filter(Boolean).join(" ")),
    sheet.info.sessions > 0 && row("Disconnect the other sessions", toggle(t, "db-force", sheet.force, (cx) => { sheet.force = !sheet.force; cx.notify(); }))] : [],
  openRename(at, cx) {
    const c = connection(at.connection), input = this.input({ value: at.database, submit: (_v, cx) => this.submitSheet(cx) });
    const sheet = this.openSheet({ title: `Rename ${at.database}`, symbol: "pencil", label: "Rename", focus: input, force: false, info: null, body: (t) => [labeled(t, "New name", field(t, input, { code: true })), ...sheetMethods.usersNote(t, sheet)],
      submit: async (cx) => {
        const to = input.value().trim();
        await this.guard(cx, c.id, () => rpc(cx, "db.rename", { connection: c.id, from: at.database, to, force: sheet.force }));
        for (const x of S.tabs) if (x.connection === c.id && x.database === at.database) x.database = to;
        await this.afterDatabase(c.id, cx);
      } }, cx);
    this.usersOf(at, sheet, cx);
  },
  openDrop(at, cx) {
    const c = connection(at.connection), production = c.environment === "production", file = driver(c.driver)?.features?.databases === false, input = this.input({ placeholder: at.database, change: (_v, cx) => cx.notify(), submit: (_v, cx) => this.submitSheet(cx) });
    const sheet = this.openSheet({ title: file ? "Delete the database file" : `Drop the database ${at.database}`, symbol: "trash", danger: true, label: file ? "Delete the file" : "Drop", focus: production ? input : null, force: false, info: null, disabled: () => production && input.value() !== at.database,
      body: (t) => [notice(t, "error", file ? `This deletes the file ${c.values.file} and all of its data.` : `This deletes ${at.database} on ${c.name} and all of its data. You cannot undo it.`), ...sheetMethods.usersNote(t, sheet), production && labeled(t, `Write ${at.database} to confirm`, field(t, input, { code: true }))],
      submit: async (cx) => {
        await this.guard(cx, c.id, () => rpc(cx, "db.drop", { connection: c.id, name: at.database, force: sheet.force, confirm: production ? input.value() : true }));
        this.toast(file ? "The file is deleted" : `Database ${at.database} dropped`, cx);
        if (file) { await rpc(cx, "conn.delete", { id: c.id }); this.forget(c.id); await this.readConnections(cx); } else { for (const x of S.tabs) if (x.connection === c.id && x.database === at.database) x.database = homeDatabase(c.id); await this.afterDatabase(c.id, cx); }
      } }, cx);
    if (!file) this.usersOf(at, sheet, cx);
  },
  async afterDatabase(id, cx) { this.forget(id); S.open.add(id); this.treeAt = null; await this.readConnections(cx); await this.loadConnection(cx, id, true); S.favorites = (await rpc(cx, "workspace.get")).favorites; this.persist(cx); },

  openBackup(at, cx) {
    const c = connection(at.connection), d = driver(c.driver), server = d.features.backup === "server", name = `${safe(at.database ?? c.name)}-${stamp()}.${d.features.backupExt}`, input = this.input({ value: server ? name : `${downloads()}/${name}`, submit: (_v, cx) => this.submitSheet(cx) });
    let where = server ? "on the server" : "on this computer";
    const run = async (cx, overwrite) => this.task(cx, await rpc(cx, "backup.start", { ...at, file: input.value(), overwrite }));
    this.openSheet({ title: `Backup of ${at.database ?? c.name}`, symbol: "download", label: "Back up", focus: input, body: (t) => [labeled(t, "File", field(t, input, { code: true }), `The file is ${where}.`)],
      submit: async (cx) => {
        try { await run(cx, false); } catch (e) { if (e.code !== "EXISTS") throw e; if (!(await this.confirm(cx, { title: "Replace the file?", text: e.message, danger: true, label: "Replace" }))) return; await run(cx, true); }
        notify({ title: `Backup of ${at.database ?? c.name} is ready`, body: `${input.value()} (${where})`, level: "success", timeout: 6000 });
      } }, cx);
    this.act(cx, async (cx) => { const i = await this.guard(cx, c.id, () => rpc(cx, "backup.info", at)); where = i.where; if (server && i.folder && input.value() === name) input.set_value(`${i.folder}${/[\\/]$/.test(i.folder) ? "" : i.folder.includes("/") ? "/" : "\\"}${name}`); });
  },
  openRestore(at, cx) {
    const c = connection(at.connection), d = driver(c.driver), server = d.features.backup === "server", production = c.environment === "production", file = this.input({ placeholder: server ? "Path on the server" : `backup.${d.features.backupExt} or .sql`, submit: (_v, cx) => this.submitSheet(cx) }), name = this.input({ value: `${at.database ?? "db"}_restored`, change: (_v, cx) => cx.notify() }), word = this.input({ placeholder: at.database, change: (_v, cx) => cx.notify() });
    let create = true;
    this.openSheet({ title: `Restore in ${c.name}`, symbol: "upload", danger: false, label: "Restore", focus: file, disabled: () => (create ? !name.value().trim() : production && word.value() !== at.database),
      body: (t) => [labeled(t, "Backup file", h_flex().w_full().gap(6).child(div().flex_1().min_w(0).child(field(t, file, { code: true }))).when(!server, (e) => e.child(button(t, "rs-pick", "Browse…", (cx) => cx.spawn(async () => { const r = await pickFiles({ prompt: "Backup file", multiple: false }); if (r?.[0]) file.set_value(slash(r[0])); }))))),
        labeled(t, "Into", h_flex().child(segmented(t, "rs-to", [{ value: true, label: "A new database" }, { value: false, label: `Over ${at.database}` }], create, (v, cx) => { create = v; cx.notify(); }))),
        create ? labeled(t, "Name of the new database", field(t, name, { code: true })) : notice(t, "error", `This replaces the data of ${at.database}. You cannot undo it.`), !create && production && labeled(t, `Write ${at.database} to confirm`, field(t, word, { code: true }))],
      submit: async (cx) => {
        const database = create ? name.value().trim() : at.database;
        if (!create && !production && !(await this.confirmOver(cx, at.database))) return;
        await this.task(cx, await rpc(cx, "backup.restore", { connection: c.id, database, file: file.value(), create, confirm: production ? word.value() : true }));
        await this.afterDatabase(c.id, cx);
        notify({ title: `${database} is restored`, level: "success", timeout: 5000 });
      } }, cx);
  },
  confirmOver(cx, name) { return this.confirm(cx, { title: `Replace the data of ${name}?`, danger: true, label: "Replace" }); },

  // ---- objects
  pin(r, on, cx) {
    const same = (f) => f.connection === r.connection && f.database === r.database && f.object.kind === r.object.kind && f.object.schema === r.object.schema && f.object.name === r.object.name && f.object.args === r.object.args;
    S.favorites = on ? [...S.favorites, { connection: r.connection, database: r.database ?? null, object: r.object }] : S.favorites.filter((f) => !same(f));
    this.persist(cx);
    cx.notify();
  },
  openCell(src, r, c, full, cx) {
    const col = src.columns[c], v = src.row(r)?.[c], cut = v && typeof v === "object";
    let state = null, wrap = true;
    const show = (value) => {
      let text = value === null ? "NULL" : String(value), language = "text";
      if (typeof value === "string" && /^\s*[[{]/.test(value)) try { text = JSON.stringify(JSON.parse(value), null, 2); language = "json"; } catch { /* Not JSON: it shows as text. */ }
      if (/^\s*<[?\w]/.test(text)) language = "xml";
      state = EditorState.new({ language, value: text, readonly: true, font_family: mono(), font_size: 12.5, soft_wrap: wrap });
      sheet.size = typeof value === "string" ? value.length : null; sheet.value = value;
    };
    const sheet = this.openSheet({ title: col.name || "Value", symbol: "view", width: 760, label: "Close", loading: Boolean(cut),
      body: (t) => [h_flex().gap(8).items_center().text_size(11.5).text_color(t.dim).child(pill(t, col.type || "value")).child(sheet.size != null ? plural(sheet.size, "character") : ""), div().w_full().h(Math.min(460, Math.max(200, (this.height ?? 700) - 260))).rounded(7).border_1().border_color(t.border).overflow_hidden().child(state ? Editor.new(state).size_full() : sheet.error ? div() : empty(t, null, "Reading the full value…"))],
      extra: (t) => [button(t, "cv-copy", "Copy", (cx) => { cx.write_to_clipboard(sheet.value === null ? "" : String(sheet.value)); this.toast("Value copied", cx); }, { symbol: "copy", disabled: !state }), button(t, "cv-wrap", wrap ? "No wrap" : "Wrap", () => { wrap = !wrap; state?.set_soft_wrap(wrap); }, { disabled: !state })] }, cx);
    if (!cut) return show(v ?? null);
    cx.spawn(async (cx) => { try { const r2 = await full()(cx); this.later((cx) => { show(r2.value); cx.notify(); }); } catch (e) { sheet.error = e.message; } cx.notify(); });
  },
  openFilter(name, filter, cx) {
    let op = "contains";
    const input = this.input({ submit: (_v, cx) => this.submitSheet(cx) });
    this.openSheet({ title: `Filter ${name}`, symbol: "filter", width: 420, label: "Filter", focus: input, submit: (cx) => { filter(op, input.value())(cx); },
      body: (t) => [h_flex().child(segmented(t, "fl-op", [{ value: "contains", label: "Contains" }, { value: "eq", label: "Equal" }, { value: "ne", label: "Not equal" }], op, (v, cx) => { op = v; cx.notify(); })), field(t, input, { code: true })] }, cx);
  },

  // ---- export and import
  openExport(p, cx) {
    let kind = "csv", clip = false;
    const file = this.input({ value: `${downloads()}/${safe(p.name)}.csv`, submit: (_v, cx) => this.submitSheet(cx) }), EXT = { csv: "csv", json: "json", markdown: "md", insert: "sql" }, { name: _n, ...at } = p;
    this.openSheet({ title: `Export ${p.name}`, symbol: "download", label: "Export",
      body: (t) => [labeled(t, "Format", h_flex().child(segmented(t, "ex-kind", [{ value: "csv", label: "CSV" }, { value: "json", label: "JSON" }, { value: "markdown", label: "Markdown" }, { value: "insert", label: "INSERT" }], kind, (v, cx) => { file.set_value(file.value().replace(/\.\w+$/, `.${EXT[v]}`)); kind = v; cx.notify(); }))),
        labeled(t, "To", h_flex().child(segmented(t, "ex-to", [{ value: false, label: "File" }, { value: true, label: "Clipboard" }], clip, (v, cx) => { clip = v; cx.notify(); }))), !clip && labeled(t, "File", field(t, file, { code: true })), notice(t, "info", at.job ? "Exports the rows that the query read, with the filters and the order of the grid." : "Exports all rows of the table that match the filters, up to 500,000.")],
      submit: async (cx) => {
        const go = (overwrite) => rpc(cx, "export", { ...at, kind, ...(clip ? {} : { file: file.value(), overwrite }) });
        let r;
        try { r = await go(false); } catch (e) { if (e.code !== "EXISTS") throw e; if (!(await this.confirm(cx, { title: "Replace the file?", text: e.message, danger: true, label: "Replace" }))) return; r = await go(true); }
        if (clip) cx.write_to_clipboard(r.text);
        notify({ title: `${plural(r.count, "row")} exported${r.cut ? " (limit reached: there are more)" : ""}`, body: clip ? "On the clipboard" : slash(r.file), level: r.cut ? "warning" : "success", timeout: 5000 });
      } }, cx);
  },
  exportObject(r, cx) { this.act(cx, async (cx) => { const info = await this.guard(cx, r.connection, () => rpc(cx, "tree.table", { connection: r.connection, database: r.database, object: r.object })); this.openExport({ connection: r.connection, database: r.database, tab: `export-${uid()}`, object: r.object, columns: info.columns, name: r.object.name }, cx); }); },
  openImport(r, cx) {
    this.act(cx, async (cx) => {
      const file = (await pickFiles({ prompt: "CSV file", multiple: false }))?.[0];
      if (!file) return;
      const at = { connection: r.connection, database: r.database, object: r.object };
      const [read, info] = [await rpc(cx, "import.read", { file }), await this.guard(cx, r.connection, () => rpc(cx, "tree.table", at))], names = info.columns.filter((c) => !c.computed && !c.generated).map((c) => c.name);
      let header = true;
      const map = read.header.map((h, i) => names.find((n) => n.toLowerCase() === String(h).trim().toLowerCase()) ?? (read.header.some((x) => names.some((n) => n.toLowerCase() === String(x).trim().toLowerCase())) ? null : names[i] ?? null));
      this.openSheet({ title: `Import into ${r.object.name}`, symbol: "upload", width: 620, label: "Import", disabled: () => !map.some(Boolean),
        body: (t) => [div().text_size(12).text_color(t.muted).child(`${slash(file).split("/").at(-1)} · ${plural(read.count - (header ? 1 : 0), "row")} · separator ${read.separator === "\t" ? "Tab" : read.separator}`), row("The first line has the names of the columns", toggle(t, "im-head", header, (cx) => { header = !header; cx.notify(); })),
          ...read.header.map((h, i) => h_flex().w_full().gap(10).items_center().child(div().flex_1().min_w(0).truncate().text_size(12).child(header ? h || `Column ${i + 1}` : `Column ${i + 1}`)).child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).font_family(mono()).child(read.sample.slice(header ? 1 : 0, 3).map((x) => x[i] ?? "NULL").join(", "))).child("→")
            .child(button(t, `im-${i}`, map[i] ?? "Skip", (cx, e) => this.openMenu(e, [{ label: "Skip", on: !map[i], run: (cx) => { map[i] = null; cx.notify(); } }, ...names.map((n) => ({ label: n, symbol: "column", on: map[i] === n, run: (cx) => { const old = map.indexOf(n); if (old >= 0) map[old] = null; map[i] = n; cx.notify(); } }))], cx), { small: true }))),
          notice(t, "info", "All rows go in 1 transaction: an error leaves the table as it was. An empty field is NULL.")],
        submit: async (cx) => { const { count } = await this.task(cx, await rpc(cx, "import.start", { file, separator: read.separator, header, map, ...at })); this.toast(`${plural(count, "row")} imported`, cx); this.refreshRow({ kind: "database", connection: r.connection, database: r.database }, cx); } }, cx);
    });
  },
  runFile(at, cx) { this.act(cx, async (cx) => { const file = (await pickFiles({ prompt: "SQL file", multiple: false }))?.[0]; if (!file) return; this.later((cx) => { const x = this.newSql(at, cx, { title: slash(file).split("/").at(-1), sql: `-- ${slash(file)}\n` }); this.runSql(x, { file }, cx); }); }); },

  // ---- history and saved queries
  openHistory(cx, tab = "history") {
    let list = null;
    const search = this.input({ placeholder: "Search…", change: (_v, cx) => read(cx) }), x = this.active(), use = (e) => (cx) => { this.closeSheet(cx); const id = connection(e.connection) ? e.connection : this.target()?.connection; if (id) this.newSql({ connection: id, database: e.database ?? homeDatabase(id) }, cx, { sql: e.sql, title: e.title ?? undefined, query: e.id ?? null }); };
    const read = (cx) => cx.spawn(async (cx) => { const text = search.value(); if (tab === "history") list = await rpc(cx, "history.list", { text }).catch(() => []); else { const w = text.toLowerCase(); list = S.queries.filter((q) => `${q.title} ${q.sql}`.toLowerCase().includes(w)); } cx.notify(); });
    this.openSheet({ title: "History and saved queries", symbol: "history", width: 760, label: "Close", focus: search,
      extra: (t) => [tab === "history" && list?.length > 0 && button(t, "hs-clear", "Clear the history", (cx) => this.act(cx, async (cx) => { if (await this.confirm(cx, { title: "Clear the history?", danger: true, label: "Clear" })) await rpc(cx, "history.clear"); }), { symbol: "trash" })],
      body: (t) => [h_flex().w_full().gap(8).items_center().child(segmented(t, "hs-tab", [{ value: "history", label: "History" }, { value: "saved", label: "Saved" }], tab, (v, cx) => { tab = v; list = null; read(cx); })).child(div().flex_1().min_w(0).child(field(t, search, { symbol: "search", height: 28 }))),
        !list ? h_flex().py(20).justify_center().child(spinner(t)) : !list.length ? notice(t, "info", tab === "history" ? "No SQL in the history." : "No saved queries. Ctrl+S in an editor saves one.") : null,
        ...(list ?? []).slice(0, 80).map((e, i) => h_flex().id(`hs-${i}`).w_full().px(10).py(7).gap(9).items_center().rounded(7).bg(t.background).border_1().border_color(t.border).cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => use(e)(cx))
          .child(ico(tab === "saved" ? "star-fill" : e.state === "error" ? "alert" : "sql", 13, tab === "saved" ? t.ansi3 : e.state === "error" ? t.ansi1 : t.dim)).child(v_flex().flex_1().min_w(0).gap(2).child(div().truncate().text_size(12).font_family(mono()).child(tab === "saved" ? e.title : e.sql.replace(/\s+/g, " ").slice(0, 200)))
            .child(div().truncate().text_size(11).text_color(t.dim).child(tab === "saved" ? e.sql.replace(/\s+/g, " ").slice(0, 160) : `${e.name}${e.database ? ` · ${e.database}` : ""} · ${ago(e.at)} · ${duration(e.ms)}`)))
          .when(tab === "saved", (b) => b.child(iconButton(t, `hs-del-${i}`, "trash", (cx) => { S.queries = S.queries.filter((q) => q.id !== e.id); this.persist(cx); read(cx); }, { tooltip: "Delete the saved query" })))
          .when(x?.kind === "sql" && tab === "history", (b) => b.child(button(t, `hs-in-${i}`, "Insert", (cx) => { this.closeSheet(cx); this.insertText(e.sql, cx); }, { small: true }))))] }, cx);
    read(cx);
  },
  openSaveQuery(x, cx) {
    const old = S.queries.find((q) => q.id === x.query), input = this.input({ value: old?.title ?? "", placeholder: "Name of the query", submit: (_v, cx) => this.submitSheet(cx) });
    this.openSheet({ title: "Save the query", symbol: "star", width: 420, label: "Save", focus: input, body: (t) => [labeled(t, "Name", field(t, input))],
      submit: (cx) => { const title = input.value().trim(); if (!title) throw new Error("Write a name."); const same = S.queries.find((q) => q.title.toLowerCase() === title.toLowerCase()), q = { id: same?.id ?? (old?.title === title ? old.id : uid()), title, sql: x.sql, connection: x.connection, database: x.database }; S.queries = [...S.queries.filter((y) => y.id !== q.id), q].sort((a, b) => a.title.localeCompare(b.title)); Object.assign(x, { query: q.id, title }); this.persist(cx); this.toast(`Saved as ${title}`, cx); } }, cx);
  },

  // ---- agents
  openAgent(x, cx, error = "") {
    if (!S.agents.length) return void this.confirm(cx, { title: "No agent", text: "This function needs Claude Code or Codex on this computer.", only: true });
    const input = this.input({ value: error ? "Fix the error of this SQL." : "", placeholder: "For example: the 10 customers with the most orders in 2026", submit: (_v, cx) => this.submitSheet(cx) });
    let pick = agent(), withSql = Boolean(x.sql?.trim());
    this.openSheet({ title: "Write SQL with an agent", symbol: "sparkles", width: 600, label: "Write", focus: input,
      body: (t) => [labeled(t, "What the SQL must do", field(t, input, { height: 34 })), S.agents.length > 1 && labeled(t, "Agent", h_flex().child(segmented(t, "ag-pick", S.agents.map((a) => ({ value: a, label: a === "claude" ? "Claude Code" : "Codex" })), pick, (v, cx) => { pick = v; setShared("db-client.agent", v); cx.notify(); }))), x.sql?.trim() && row("Send the SQL of the editor", toggle(t, "ag-sql", withSql, (cx) => { withSql = !withSql; cx.notify(); })), error && lines(t, error, 90),
        notice(t, "info", "The agent gets your text and the names and types of the tables and columns, with your account. It gets no rows and no password. The SQL comes to the editor and does not run.")],
      submit: async (cx) => {
        const { sql } = await this.task(cx, await this.guard(cx, x.connection, () => rpc(cx, "agent.ask", { agent: pick, connection: x.connection, database: x.database, request: input.value(), sql: withSql ? x.sql : "", error })));
        this.later((cx) => {
          const e = this.editors.get(x.id);
          if (!e) return;
          // As typing: 1 undo brings the old text back.
          const end = e.value().length;
          e.set_selected_range(withSql || !e.value().trim() ? { start: 0, end } : { start: end, end });
          e.replace(withSql || !e.value().trim() ? sql : `\n\n${sql}`);
          this.strip = null;
          this.focusEditor(x, cx);
          cx.notify();
        });
      } }, cx);
  },
  /** Writes `text` to a file and asks an open agent of this computer to read it. The person writes the message. */
  sendToAgent({ text, what, message = "" }, cx) {
    const list = liveAgents().filter((a) => !a.address.includes("/"));
    if (!list.length) return void this.confirm(cx, { title: "No open agent", text: "Open an agent in a terminal of Herdr on this computer first.", only: true });
    let to = list.find((a) => a.focused) ?? list[0];
    const input = this.input({ value: message, placeholder: "Your message to the agent", submit: (_v, cx) => this.submitSheet(cx) });
    this.openSheet({ title: `Send ${what} to an agent`, symbol: "external", width: 560, label: "Send", focus: input, disabled: () => !to,
      body: (t) => [labeled(t, "Message", field(t, input, { height: 34 }), "The mod adds the path of a file with the text to your message."), ...list.map((a, i) => h_flex().id(`sa-${i}`).w_full().px(10).py(7).gap(9).items_center().rounded(7).bg(to === a ? tint(t.accent, "1c") : t.background).border_1().border_color(to === a ? t.accent : t.border).cursor_pointer().on_click((_e, cx) => { to = a; cx.notify(); })
        .child(ico("sparkles", 13, t.accent)).child(div().flex_1().min_w(0).truncate().text_size(12.5).child(`${a.space_name} · ${a.tab_name || a.title}`)).child(pill(t, a.status)))],
      submit: async (cx) => {
        const file = `${dataFolder()}/for-agent.sql`;
        await writeTextFile(file, text, await readTextFile(file));
        const r = await hc(["send", to.address, `${input.value().trim() || `Read ${what}.`} (${what}: ${file})`]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || "The terminal did not take the text.");
        this.toast(`Sent to ${to.tab_name || to.space_name}`, cx);
      } }, cx);
  },
  sendSchema(at, cx) { this.act(cx, async (cx) => { const { text } = await this.guard(cx, at.connection, () => rpc(cx, "agent.schema", at)), c = connection(at.connection); this.sendToAgent({ text: `-- ${driverOf(at.connection).name}${at.database ? `, database ${at.database}` : ""} (${c.name})\n${text}`, what: "the structure of the database" }, cx); }); },
};
