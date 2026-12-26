// What the mod can ask the helper: 1 function for each method of POST /rpc.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ACTIONS, PARTS, scriptText } from "../scripts.js";
import { dangers, quoteName, writes } from "../sql-text.js";
import { agents, askAgent, promptOf, schemaText } from "./agent.mjs";
import { hits } from "./deps.mjs";
import { detect } from "./detect.mjs";
import { condition, countSql, editSql, format, literal, parseCsv, selectSql, tableDdl } from "./dml.mjs";
import { createDrivers } from "./drivers.mjs";
import { createJobs } from "./jobs.mjs";
import { createPlugins } from "./plugins.mjs";
import { createSessions } from "./sessions.mjs";
import { createStore } from "./store.mjs";
import { createTasks } from "./tasks.mjs";
import { fail, short } from "./values.mjs";
import * as vault from "./vault.mjs";

const EXPORT_MAX = 500_000, CLIP_MAX = 5_000_000;
const clean = (d) => ({ id: d.id, name: d.name, fields: d.fields, dialect: d.dialect, features: { ...d.features, dependencies: Boolean(d.dependencies), searchSource: Boolean(d.searchSource), snapshots: Boolean(d.createSnapshot) } });
const expand = (p) => path.resolve(String(p ?? "").trim().replace(/^~(?=[\\/]|$)/, os.homedir()));

export async function createApi(dir) {
  const store = createStore(dir), drivers = createDrivers(dir), tasks = createTasks(), notes = [];
  await drivers.start();
  const plugins = createPlugins({ dir, drivers });
  const passwords = new Map(); // connection id -> password, only in memory

  async function secret(c) {
    const field = drivers.get(c.driver).fields.find((f) => f.type === "password");
    if (!field || (field.when && !Object.entries(field.when).every(([k, v]) => c.values[k] === v)) || c.secret === "none") return "";
    if (passwords.has(c.id)) return passwords.get(c.id);
    if (c.secret === "env") {
      const v = process.env[c.secretEnv];
      if (v === undefined) throw fail(`The environment variable ${c.secretEnv} is not set. After you set it, start Herdr again.`, "LOGIN");
      return v;
    }
    const v = c.secret === "store" ? await vault.readPassword(c.id) : null;
    if (v === null) throw fail(`Write the password of ${c.name}.`, "PASSWORD");
    passwords.set(c.id, v);
    return v;
  }
  const sessions = createSessions({ store, drivers, secret,
    // The next try asks for the password again, or reads it again from the store.
    onRefused: (c) => passwords.delete(c.id),
    onRollback: (s) => notes.push({ at: Date.now(), tab: s.key.replace(/^tab:/, ""), text: "The open transaction was rolled back after 10 minutes without use." }) });
  const jobs = createJobs({ sessions, store });

  const conn = (id) => { const c = store.connection(id); return { c, driver: drivers.get(c.driver) }; };
  const meta = async (id, database, fn) => { const s = await sessions.meta(id, database ?? null); return sessions.use(s, (session) => fn(session, s.driver, s)); };
  const canWrite = (c) => { if (c.readOnly) throw fail("The connection is read-only.", "READ_ONLY"); };
  const structure = (id, database, object) => meta(id, database, (s, d) => d.table(s, object));
  /** The session that works on a database from the outside (create, rename, drop, restore). */
  const admin = (id, target, fn) => { const { driver } = conn(id); return meta(id, driver.adminDatabase?.(target) ?? (driver.id === "sqlserver" ? "master" : null), fn); };
  const runAll = async (s, list, undo) => { try { for (const sql of list) await s.run(sql); } catch (e) { for (const sql of undo ?? []) await s.run(sql).catch(() => {}); throw e; } };
  const needsConfirm = (c, name, confirm) => {
    if (confirm !== (c.environment === "production" ? name : true)) throw fail("Confirm the action.", "CONFIRM");
  };
  const favorite = (id, from, to) => store.patchWorkspace({ favorites: store.workspace().favorites.flatMap((f) => (f.connection !== id || f.database !== from ? [f] : to ? [{ ...f, database: to }] : [])) });

  const api = {
    // ---- drivers and connections
    "drivers.list": () => drivers.all().map((d) => ({ ...clean(d), ready: drivers.ready(d), packages: d.packages ?? {} })),
    "drivers.install": ({ driver }) => { const d = drivers.get(driver); return tasks.start("install", `Packages of ${d.name}`, () => drivers.install(d)); },
    "conn.list": () => store.connections().map((c) => ({ ...c, connected: sessions.isConnected(c.id) })),
    async "conn.save"({ connection, password = null }) {
      const c = store.saveConnection(connection, drivers.get(connection.driver));
      await sessions.closeWhere((s) => s.connection === c.id);
      passwords.delete(c.id);
      if (password !== null && password !== "" && c.secret === "store") await vault.savePassword(c.id, password);
      if (password !== null && password !== "" && c.secret === "ask") passwords.set(c.id, password);
      if (c.secret !== "store" && connection.id) await vault.deletePassword(c.id);
      return c;
    },
    async "conn.test"({ connection, password = null }) {
      const d = drivers.get(connection.driver);
      if (!drivers.ready(d)) throw fail(`The packages of ${d.name} are not installed yet.`, "NEEDS_INSTALL", { driver: d.id });
      const stored = connection.id && !password ? await secret(store.connection(connection.id)).catch(() => "") : "";
      const env = connection.secret === "env" ? process.env[connection.secretEnv] ?? "" : "";
      const started = Date.now(), s = await d.connect({ ...connection.values, readOnly: connection.readOnly, password: password || env || stored }, { load: drivers.loader(d) });
      await s.close();
      return { ms: Date.now() - started };
    },
    async "conn.delete"({ id }) {
      await sessions.closeWhere((s) => s.connection === id);
      passwords.delete(id);
      await vault.deletePassword(id);
      store.deleteConnection(id);
    },
    "conn.password": ({ id, password }) => { store.connection(id); passwords.set(id, password); },
    async "conn.disconnect"({ id }) { await sessions.closeWhere((s) => s.connection === id); if (store.connection(id).secret === "ask") passwords.delete(id); },
    "conn.detect": ({ folder }) => detect(expand(folder)),

    // ---- the tree
    "tree.databases": ({ connection }) => meta(connection, null, (s, d) => d.databases(s)),
    "tree.objects": ({ connection, database }) => meta(connection, database, (s, d) => d.objects(s)),
    /** The names of the schemas, also of the empty ones. A driver with no schemas, or a plugin that cannot list them, gives []. */
    "tree.schemas": ({ connection, database }) => meta(connection, database, (s, d) => d.schemas?.(s) ?? []),
    "tree.table": ({ connection, database, object }) => structure(connection, database, object),
    "tree.columns": ({ connection, database }) => meta(connection, database, (s, d) => d.columns(s)),
    async "tree.ddl"({ connection, database, object }) {
      const { driver } = conn(connection);
      if (object.kind !== "table") return { sql: await meta(connection, database, (s, d) => d.source(s, object)) };
      return { sql: tableDdl(object, await structure(connection, database, object), driver.dialect) };
    },
    /** The SQL of an action of the menus (scripts.js). It does not run. part: a column, an index or a key of the table. */
    "tree.script": async ({ connection, database, action, object, part = null }) => {
      const { driver } = conn(connection), needs = (part ? PARTS : ACTIONS)[action]?.needs, context = { id: driver.id, d: driver.dialect, o: object, p: part };
      if (needs === "table") context.info = await structure(connection, database, object);
      if (needs === "source") context.source = await meta(connection, database, (s, d) => d.source(s, object));
      if (needs === "parameters") context.params = await meta(connection, database, (s, d) => d.parameters(s, object));
      return { sql: scriptText(action, context) };
    },
    "tree.dependencies": ({ connection, database, object }) => meta(connection, database, (s, d) => d.dependencies(s, object)),
    /** Looks for `text` in the source of the views, routines and triggers of a database: [{ object, hits: [{ line, text }] }]. */
    "tree.searchSource": async ({ connection, database, text }) => {
      if (!String(text ?? "").trim()) return [];
      return (await meta(connection, database, (s, d) => d.searchSource(s, text))).map((x) => ({ object: x.object, hits: hits(x.text, text) }));
    },
    /** Objects with `text` in the name, in every database of the connection. A database that cannot be read is in `skipped`. */
    async "tree.search"({ connection, text, limit = 300 }) {
      const words = String(text).toLowerCase().split(/\s+/).filter(Boolean), found = [], skipped = [];
      if (!words.length) return { found, skipped };
      for (const db of await meta(connection, null, (s, d) => d.databases(s))) {
        if (db.offline || db.snapshotOf || (db.system && !/^(master|postgres)$/.test(db.name))) continue;
        const before = sessions.live.has(`meta:${connection}:${db.name}`);
        try {
          for (const o of await meta(connection, db.name, (s, d) => d.objects(s))) if (words.every((w) => `${o.schema}.${o.name}`.toLowerCase().includes(w))) found.push({ ...o, database: db.name });
        } catch { skipped.push(db.name); }
        if (!before) await sessions.close(`meta:${connection}:${db.name}`);
        if (found.length >= limit) break;
      }
      return { found: found.slice(0, limit), skipped };
    },

    // ---- databases
    async "db.info"({ connection, name }) {
      const { driver } = conn(connection);
      const open = [...sessions.live.values()].filter((s) => s.connection === connection && s.config.database === name).length;
      return { sessions: driver.sessions ? Math.max(0, (await admin(connection, name, (s, d) => d.sessions(s, name))) - open) : 0, open: sessions.openTransactions().filter((x) => x.connection === connection && (x.database ?? name) === name).length };
    },
    async "db.create"({ connection, name }) {
      const { c, driver } = conn(connection);
      canWrite(c);
      name = String(name ?? "").trim();
      if (!name) throw fail("Write a name.");
      if (!driver.createSql) throw fail(`${driver.name} cannot create a database here.`);
      await admin(connection, name, (s) => runAll(s, driver.createSql(name, (n) => quoteName(n, driver.dialect))));
      return { name };
    },
    async "db.createFile"({ driver, file }) { return { file: await drivers.get(driver).createFile(file) }; },
    async "db.rename"({ connection, from, to, force = false }) {
      const { c, driver } = conn(connection);
      canWrite(c);
      to = String(to ?? "").trim();
      if (!to || to === from) throw fail("Write a new name.");
      await sessions.closeWhere((s) => s.connection === connection && (!driver.renameSql || s.config.database === from));
      if (driver.renameFile) {
        const file = driver.renameFile(c.values.file, to);
        store.saveConnection({ ...c, values: { ...c.values, file } }, driver);
      } else {
        const q = (n) => quoteName(n, driver.dialect);
        await admin(connection, from, (s) => runAll(s, driver.renameSql(from, to, q, force), force ? driver.renameUndo?.(from, q) : null));
        if (c.values.database === from) store.saveConnection({ ...c, values: { ...c.values, database: to } }, driver);
      }
      favorite(connection, from, to);
    },
    async "db.drop"({ connection, name, force = false, confirm }) {
      const { c, driver } = conn(connection);
      canWrite(c);
      needsConfirm(c, name, confirm);
      await sessions.closeWhere((s) => s.connection === connection && (!driver.dropSql || s.config.database === name));
      if (driver.dropFile) driver.dropFile(c.values.file);
      else {
        const q = (n) => quoteName(n, driver.dialect);
        await admin(connection, name, (s) => runAll(s, driver.dropSql(name, q, force), force ? driver.dropUndo?.(name, q) : null));
      }
      favorite(connection, name, null);
    },

    // ---- snapshots of a database
    async "snapshot.create"({ connection, database, name }) {
      const { c, driver } = conn(connection);
      canWrite(c);
      name = String(name ?? "").trim();
      if (!name) throw fail("Write a name.");
      if (!driver.createSnapshot) throw fail(`${driver.name} has no snapshots.`);
      await admin(connection, database, (s, d) => d.createSnapshot(s, { database, name }));
      return { name };
    },
    async "snapshot.restore"({ connection, database, snapshot, confirm }) {
      const { c, driver } = conn(connection);
      canWrite(c);
      if (!driver.restoreSnapshot) throw fail(`${driver.name} has no snapshots.`);
      needsConfirm(c, database, confirm);
      return tasks.start("restore", `Restore of ${database}`, async () => {
        await sessions.closeWhere((s) => s.connection === connection && [database, snapshot].includes(s.config.database));
        await admin(connection, database, (s, d) => d.restoreSnapshot(s, { database, snapshot }));
        return { database };
      });
    },
    async "snapshot.drop"({ connection, snapshot, confirm }) {
      const { c, driver } = conn(connection);
      canWrite(c);
      needsConfirm(c, snapshot, confirm);
      const db = (await admin(connection, snapshot, (s, d) => d.databases(s))).find((x) => x.name === snapshot);
      if (!db?.snapshotOf) throw fail(`${snapshot} is not a snapshot.`);
      await sessions.closeWhere((s) => s.connection === connection && s.config.database === snapshot);
      await admin(connection, snapshot, (s) => runAll(s, driver.dropSql(snapshot, (n) => quoteName(n, driver.dialect), false)));
      favorite(connection, snapshot, null);
    },

    // ---- running SQL
    "run.start": (p) => {
      if (!p.file) return jobs.start(p);
      const file = expand(p.file);
      if (fs.statSync(file).size > 64 * 1024 * 1024) throw fail("The file is larger than 64 MB.");
      return jobs.start({ ...p, sql: fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""), at: null });
    },
    "run.poll": (p) => jobs.poll(p),
    "run.cancel": ({ job }) => jobs.cancel(job),
    "run.page": (p) => jobs.page(p),
    "run.cell": (p) => jobs.cell(p),
    "run.arrange": (p) => jobs.arrange(p),
    "run.ofTab": ({ tab }) => ({ job: jobs.ofTab(tab), tx: Boolean(sessions.find(tab)?.tx) }),
    async "tx.end"({ tab, commit }) {
      const s = sessions.find(tab);
      if (!s?.tx) return;
      await sessions.use(s, (session) => session.run(s.driver.dialect.tx[commit ? "commit" : "rollback"]));
      s.tx = await s.session.transaction();
    },
    async "tab.close"({ tab }) { await sessions.close(`tab:${tab}`); jobs.drop(tab); },

    // ---- table data
    async "data.page"({ tab, connection, database, object, columns = null, filters = [], where = "", order = null, offset = 0, limit = 500 }) {
      const { driver } = conn(connection);
      // The text of the person goes into a SELECT: it must not be able to write or to add a statement.
      if (where && (writes(where, driver.dialect) || dangers(where, driver.dialect).length || where.includes(";"))) throw fail("Write only a condition, for example: id > 10");
      const cols = columns ?? (await structure(connection, database, object)).columns, s = await sessions.editor(tab, connection, database);
      const sql = selectSql({ ...object, columns: cols, filters, where, order, limit: limit + 1, offset }, driver.dialect), started = Date.now();
      const r = await sessions.use(s, (session) => session.run(sql, { maxRows: limit + 1 })), set = r.sets[0];
      return { columns: set.columns.map((c, i) => ({ ...c, type: cols[i]?.name === c.name ? cols[i].type : c.type, pk: Boolean(cols[i]?.name === c.name && cols[i].pk) })), rows: set.rows.slice(0, limit).map((r) => r.map(short)), more: set.rows.length > limit, ms: Date.now() - started, sql };
    },
    async "data.count"({ tab, connection, database, object, columns, filters = [], where = "" }) {
      const s = await sessions.editor(tab, connection, database), { driver } = conn(connection);
      if (where && (writes(where, driver.dialect) || where.includes(";"))) throw fail("Write only a condition.");
      return { count: Number((await sessions.use(s, (x) => x.run(countSql({ ...object, columns, filters, where }, driver.dialect)))).sets[0].rows[0][0]) };
    },
    async "data.cell"({ tab, connection, database, object, columns, key, column }) {
      const s = await sessions.editor(tab, connection, database), d = conn(connection).driver.dialect;
      const where = columns.filter((c) => c.pk).map((c) => condition({ column: c.name, op: "eq", value: key[c.name] }, c.type, d)).join(" AND ");
      if (!where) throw fail("The table has no primary key, so the full value cannot be read here. Use a SELECT.");
      const r = await sessions.use(s, (x) => x.run(selectSql({ ...object, columns, where, limit: 1 }, d)));
      return { value: r.sets[0].rows[0]?.[columns.findIndex((c) => c.name === column)] ?? null };
    },
    "data.cancel": ({ tab }) => sessions.find(tab)?.session.cancel(),
    "data.sql": ({ connection, object, columns, changes }) => ({ sql: editSql({ ...object, columns, changes }, conn(connection).driver.dialect) }),
    /** Applies the row edits in 1 transaction. Each statement must change exactly 1 row, else all of them roll back. */
    async "data.apply"({ tab, connection, database, object, columns, changes }) {
      const { c, driver } = conn(connection), d = driver.dialect;
      canWrite(c);
      const list = editSql({ ...object, columns, changes }, d), s = await sessions.editor(tab, connection, database), started = Date.now();
      await sessions.use(s, async (session) => {
        await session.run(d.tx.begin);
        try {
          for (const [i, sql] of list.entries()) {
            // A trigger can add its own counts before the count of the statement.
            const n = (await session.run(sql)).affected.at(-1);
            if (n !== undefined && n !== 1) throw fail(`${n === 0 ? "No row" : `${n} rows`} changed in statement ${i + 1}. An other person can have changed the row. Nothing was saved.`);
          }
          await session.run(d.tx.commit);
        } catch (e) { await session.run(d.tx.rollback).catch(() => {}); throw e; }
      });
      store.addHistory({ at: started, connection, name: c.name, database, sql: `${list.join(";\n")};`, ms: Date.now() - started, state: "done", rows: 0 });
      return { count: list.length };
    },

    // ---- export and import
    /** Exports a result (job, set), some of its rows, or a table. To a file, or as text for the clipboard. */
    async export({ kind, connection, database, job = null, set = 0, picked = null, object = null, columns = null, filters = [], where = "", order = null, tab = null, rows = null, header = true, file = null, overwrite = false }) {
      const { driver } = conn(connection), d = driver.dialect;
      let data, cut = false;
      if (rows) data = { columns, rows };
      else if (job) { data = jobs.rows(job, set); cut = Boolean(jobs.set(job, set).truncated); if (picked) data = { ...data, rows: picked.map((i) => data.rows[i]).filter(Boolean) }; }
      else {
        const s = await sessions.editor(tab, connection, database);
        if (where && (writes(where, d) || where.includes(";"))) throw fail("Write only a condition.");
        const r = (await sessions.use(s, (x) => x.run(selectSql({ ...object, columns, filters, where, order, limit: EXPORT_MAX + 1 }, d), { maxRows: EXPORT_MAX }))).sets[0];
        data = { columns: r.columns.map((c, i) => ({ ...c, type: columns[i]?.type ?? c.type })), rows: r.rows };
        cut = r.truncated;
      }
      const text = format(kind, { ...data, header, table: object }, d);
      if (!file) { if (text.length > CLIP_MAX) throw fail("The text is too long for the clipboard. Export to a file."); return { text, count: data.rows.length, cut }; }
      const full = expand(file);
      if (fs.existsSync(full) && !overwrite) throw fail(`${full} exists already.`, "EXISTS");
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, (kind === "csv" ? "\uFEFF" : "") + text);
      return { file: full, count: data.rows.length, cut };
    },
    "import.read": ({ file, separator = null }) => {
      const full = expand(file);
      if (fs.statSync(full).size > 256 * 1024 * 1024) throw fail("The file is larger than 256 MB.");
      const { rows, sep } = parseCsv(fs.readFileSync(full, "utf8"), separator);
      if (!rows.length) throw fail("The file has no rows.");
      return { header: rows[0].map((v) => v ?? ""), sample: rows.slice(0, 6), count: rows.length, separator: sep };
    },
    /** map: the target column of each CSV column, or null. All rows go in 1 transaction. */
    "import.start": ({ file, separator = null, header = true, map, connection, database, object }) => {
      const { c, driver } = conn(connection), d = driver.dialect;
      canWrite(c);
      return tasks.start("import", `Import into ${object.name}`, async (ctx) => {
        const info = await structure(connection, database, object), { rows } = parseCsv(fs.readFileSync(expand(file), "utf8"), separator), list = header ? rows.slice(1) : rows;
        const used = map.map((name, i) => ({ i, col: info.columns.find((x) => x.name === name) })).filter((x) => x.col);
        if (!used.length) throw fail("Choose at least 1 column.");
        if (list.some((r) => r.length !== map.length)) throw fail(`Line ${list.findIndex((r) => r.length !== map.length) + (header ? 2 : 1)} of the file has a different number of columns.`);
        const key = `tab:import-${crypto.randomUUID()}`, s = await sessions.editor(key.slice(4), connection, database), path = [object.schema, object.name].filter(Boolean).map((n) => quoteName(n, d)).join(".");
        const identity = driver.id === "sqlserver" && used.some((x) => x.col.identity), head = `INSERT INTO ${path} (${used.map((x) => quoteName(x.col.name, d)).join(", ")}) VALUES `;
        try {
          return await sessions.use(s, async (session) => {
            ctx.onCancel(() => session.cancel());
            await session.run(d.tx.begin);
            try {
              if (identity) await session.run(`SET IDENTITY_INSERT ${path} ON`);
              for (let at = 0; at < list.length; at += 200) {
                if (ctx.cancelled) throw fail("The import was cancelled.", "CANCELLED");
                await session.run(head + list.slice(at, at + 200).map((r) => `(${used.map((x) => literal(r[x.i], x.col.type, d)).join(", ")})`).join(",\n"));
                ctx.progress(`${Math.min(list.length, at + 200)} of ${list.length} rows`);
              }
              if (identity) await session.run(`SET IDENTITY_INSERT ${path} OFF`);
              await session.run(d.tx.commit);
              return { count: list.length };
            } catch (e) { await session.run(d.tx.rollback).catch(() => {}); throw e; }
          });
        } finally { await sessions.close(key); }
      });
    },

    // ---- backup
    "backup.info": ({ connection, database }) => meta(connection, database, (s, d) => d.backupInfo(s)),
    "backup.start": ({ connection, database, file, overwrite = false }) => {
      const { driver } = conn(connection);
      if (!driver.backup) throw fail(`${driver.name} has no backup here.`);
      const local = driver.features.backup === "file", full = local ? expand(file) : String(file).trim();
      if (local && fs.existsSync(full)) { if (!overwrite) throw fail(`${full} exists already.`, "EXISTS"); }
      if (local) fs.mkdirSync(path.dirname(full), { recursive: true });
      return tasks.start("backup", `Backup of ${database}`, async (ctx) => {
        const { c } = conn(connection), run = (s, d, x) => d.backup(s, { database, file: full, config: x.config, ctx });
        await (driver.adminDatabase || driver.id === "sqlserver" ? admin(connection, database, run) : meta(connection, database, run));
        return { file: full, name: c.name };
      });
    },
    "backup.restore": ({ connection, database, file, create = false, confirm }) => {
      const { c, driver } = conn(connection);
      canWrite(c);
      if (!driver.restore) throw fail(`${driver.name} has no restore here. Create a connection to the copy of the file.`);
      if (!create) needsConfirm(c, database, confirm);
      return tasks.start("restore", `Restore of ${database}`, async (ctx) => {
        await sessions.closeWhere((s) => s.connection === connection && s.config.database === database);
        if (create && driver.adminDatabase) await admin(connection, database, (s) => runAll(s, driver.createSql(database, (n) => quoteName(n, driver.dialect))));
        await admin(connection, database, (s, d, x) => d.restore(s, { database, file: driver.features.backup === "file" ? expand(file) : file, force: !create, config: x.config, ctx }));
        return { database };
      });
    },

    // ---- agent
    "agent.list": () => agents(),
    "agent.ask": async ({ agent, connection, database, request, sql = "", error = "" }) => {
      if (!String(request ?? "").trim()) throw fail("Write what the SQL must do.");
      const { driver } = conn(connection), columns = await meta(connection, database, (s, d) => d.columns(s));
      return tasks.start("agent", `SQL from ${agent}`, (ctx) => askAgent({ agent, prompt: promptOf({ request, dialect: driver.name, schema: schemaText(columns, `${request} ${sql}`), sql, error }) }, ctx));
    },
    "agent.schema": async ({ connection, database, text = "" }) => ({ text: schemaText(await meta(connection, database, (s, d) => d.columns(s)), text) }),

    // ---- tasks, files of the mod
    "task.get": ({ task }) => tasks.get(task),
    "task.cancel": ({ task }) => tasks.cancel(task),
    "workspace.get": () => store.workspace(),
    "workspace.set": ({ patch }) => { store.patchWorkspace(patch); },
    "history.list": (p) => store.history(p),
    "history.clear": () => store.clearHistory(),
    notes: () => notes.splice(0),
    status: () => ({ transactions: sessions.openTransactions(), running: jobs.running() || tasks.running() }),
    ...plugins,
  };
  // A driver that is off, replaced or gone keeps no session.
  for (const m of ["plugins.enable", "plugins.install", "plugins.remove"]) {
    api[m] = async (p) => {
      const r = await plugins[m](p), on = drivers.all();
      await sessions.closeWhere((s) => !on.includes(s.driver));
      return r;
    };
  }

  return {
    api,
    async sweep() { await sessions.sweep(); jobs.sweep(); tasks.sweep(); },
    busy: () => sessions.busy() || jobs.running() || tasks.running(),
    pending: () => sessions.openTransactions().length > 0,
    close: () => sessions.closeWhere(() => true),
  };
}
