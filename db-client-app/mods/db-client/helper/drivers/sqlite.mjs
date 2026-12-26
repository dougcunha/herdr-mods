// SQLite, with the module of Node (no package). The file is the database, so a connection has 1 database.

import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { around, finder, mentions } from "../deps.mjs";
import { fail } from "../values.mjs";

const lit = (s) => (s == null ? "NULL" : `'${String(s).replace(/'/g, "''")}'`);
export const expand = (file) => path.resolve(String(file ?? "").trim().replace(/^~(?=[\\/]|$)/, os.homedir()));

export default {
  contract: 1,
  id: "sqlite",
  name: "SQLite",
  packages: {},
  dialect: {
    batch: ";", brackets: true, backticks: true, nestedComments: false, quote: ['"', '"'], paging: "limit", defaultSchema: "", bool: "1",
    tx: { begin: "BEGIN", commit: "COMMIT", rollback: "ROLLBACK" },
    keywords: ["PRAGMA", "AUTOINCREMENT", "GLOB", "VACUUM", "WITHOUT ROWID", "ON CONFLICT", "RETURNING", "TEXT", "INTEGER", "REAL", "BLOB", "NUMERIC", "LIMIT", "OFFSET", "ATTACH", "EXPLAIN QUERY PLAN"],
    functions: ["DATETIME", "DATE", "STRFTIME", "JULIANDAY", "IFNULL", "LENGTH", "SUBSTR", "INSTR", "GROUP_CONCAT", "JSON_EXTRACT", "TYPEOF", "PRINTF", "RANDOM", "LAST_INSERT_ROWID"],
  },
  features: { databases: false, schemas: false, rename: true, backup: "file", backupExt: "db" },
  fields: [{ id: "file", label: "File", type: "file", required: true, placeholder: "C:/data/app.db" }],

  async connect(config, { create = false } = {}) {
    if (!config.file) throw fail("Choose the database file.");
    const file = expand(config.file);
    if (!create && !fs.existsSync(file)) throw fail(`${file} does not exist.`, "CONNECT");
    let worker = null, tx = false, pending = new Map(), n = 0, cancelled = false;
    const start = () => new Promise((resolve, reject) => {
      const w = fork(fileURLToPath(new URL("./sqlite-worker.mjs", import.meta.url)), [file, config.readOnly ? "ro" : "rw"], { serialization: "advanced", windowsHide: true, execArgv: ["--no-warnings"] });
      w.on("message", (m) => {
        if (m.ready) { worker = w; return resolve(); }
        tx = m.tx;
        const p = pending.get(m.id);
        pending.delete(m.id);
        if (m.error) m.fatal ? reject(fail(m.error, "CONNECT")) : p?.reject(fail(m.error, "SQL", { partial: m.partial })); else p?.resolve(m.result);
      });
      const gone = (e) => {
        if (worker === w) worker = null;
        const was = tx;
        tx = false;
        reject(fail(e?.message ?? "The database closed.", "CONNECT"));
        for (const p of pending.values()) p.reject(cancelled ? fail(`The query was cancelled.${was ? " The open transaction was rolled back." : ""}`, "CANCELLED") : fail(e?.message ?? "The database closed.", "CONNECT"));
        pending.clear();
      };
      w.on("error", gone);
      w.on("exit", () => gone());
    });
    const call = async (message) => {
      if (!worker) await start();
      return new Promise((resolve, reject) => { const id = ++n; pending.set(id, { resolve, reject }); worker.send({ id, ...message }); });
    };
    await start();
    return {
      file,
      run: (sql, { maxRows = 1000 } = {}) => { cancelled = false; return call({ sql, maxRows }); },
      backupTo: (to) => call({ backupTo: to }),
      transaction: async () => tx,
      async cancel() { cancelled = true; worker?.kill("SIGKILL"); },
      async close() { const w = worker; if (!w) return; const end = new Promise((r) => w.once("exit", r)); w.send({ close: true }); await end; },
    };
  },

  databases: async (s) => [{ name: path.basename(s.file), system: false, detail: "" }],

  async objects(s) {
    const r = await s.run("SELECT type, name, CASE type WHEN 'trigger' THEN tbl_name END FROM sqlite_master WHERE type IN ('table','view','trigger') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name", { maxRows: 100_000 });
    return r.sets[0].rows.map(([kind, name, detail]) => ({ kind, schema: "", name, rows: null, ...(detail && { detail }) }));
  },

  async dependencies(s, object) {
    const r = await s.run("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('table','view','trigger') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name; SELECT m.name, f.\"table\" FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table'", { maxRows: 200_000 });
    const rows = r.sets[0].rows, list = rows.map(([kind, name, table]) => ({ key: `${kind}|${name}`, object: { kind, schema: "", name, ...(kind === "trigger" && { detail: table }) } })), find = finder(list, this.dialect);
    const links = r.sets[1].rows.flatMap(([from, to]) => find("", to, "", ["table"]).map((x) => [`table|${from}`, x.key]));
    // SQLite has no list of the links: the text of a view or a trigger has them.
    for (const [kind, name, table, sql] of rows) if (kind !== "table") for (const to of [...mentions(sql, find, "", this.dialect), ...(kind === "trigger" ? find("", table, "").map((x) => x.key) : [])]) links.push([`${kind}|${name}`, to]);
    return around(list, links, `${object.kind}|${object.name}`);
  },
  /** The objects with `text` in their source: [{ object, text }]. */
  async searchSource(s, text) {
    const r = await s.run(`SELECT type, name, tbl_name, sql FROM sqlite_master WHERE type IN ('view','trigger') AND instr(lower(sql), lower(${lit(text)})) > 0 ORDER BY name`, { maxRows: 300 });
    return r.sets[0].rows.map(([kind, name, table, sql]) => ({ object: { kind, schema: "", name, ...(kind === "trigger" && { detail: table }) }, text: sql }));
  },

  async columns(s) {
    const r = await s.run("SELECT m.name, p.name, p.type FROM sqlite_master m JOIN pragma_table_xinfo(m.name) p WHERE m.type IN ('table','view') AND p.hidden <> 1 ORDER BY m.name, p.cid", { maxRows: 200_000 });
    return r.sets[0].rows.map(([table, name, type]) => ({ schema: "", table, name, type: String(type).toLowerCase() }));
  },

  async table(s, { name }) {
    const r = await s.run(`SELECT name, type, "notnull", dflt_value, pk, hidden FROM pragma_table_xinfo(${lit(name)}) WHERE hidden <> 1;
      SELECT l.name, l."unique", l.origin, (SELECT group_concat(name, ', ') FROM (SELECT name FROM pragma_index_info(l.name) ORDER BY seqno)), m.sql FROM pragma_index_list(${lit(name)}) l LEFT JOIN sqlite_master m ON m.name = l.name;
      SELECT id, "from", "table", "to", on_delete, on_update FROM pragma_foreign_key_list(${lit(name)}) ORDER BY id, seq;
      SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ${lit(name)} ORDER BY name;
      SELECT sql FROM sqlite_master WHERE name = ${lit(name)}`, { maxRows: 5000 });
    const [cols, idx, fks, triggers, sql] = r.sets.map((x) => x.rows), keys = new Map();
    if (!cols.length) throw fail(`${name} does not exist.`);
    for (const [id, from, table, to, del, upd] of fks) {
      if (!keys.has(id)) keys.set(id, { name: `→ ${table}`, kind: "foreign", columns: [], refTable: table, refColumns: [], onDelete: del, onUpdate: upd });
      keys.get(id).columns.push(from); keys.get(id).refColumns.push(to);
    }
    const pks = cols.filter((c) => c[4] > 0).length;
    return {
      ddl: [sql[0]?.[0], ...idx.map((i) => i[4]), ...triggers.map((t) => t[1])].filter(Boolean).map((x) => `${x};`).join("\n\n"),
      columns: cols.map(([n, type, notnull, def, pk, hidden]) => ({ name: n, type: type || "", nullable: !notnull && !pk, default: def, pk: pk > 0, computed: hidden > 1 ? "generated" : null, serial: pks === 1 && pk > 0 && /^integer$/i.test(type) })),
      indexes: idx.map(([n, unique, origin, columns, definition]) => ({ name: n, unique: unique === 1, primary: origin === "pk", constraint: origin !== "c", columns: (columns ?? "expression").split(", "), definition })),
      keys: [...keys.values()], triggers: triggers.map(([n, definition]) => ({ name: n, definition })),
    };
  },

  async source(s, { kind, name }) {
    const r = await s.run(`SELECT sql FROM sqlite_master WHERE type = ${lit(kind)} AND name = ${lit(name)}`);
    return `${r.sets[0].rows[0]?.[0] ?? ""};\n`;
  },

  // A database is a file: the helper closes its sessions, then these work on the file.
  async createFile(file) {
    const full = expand(file);
    if (fs.existsSync(full)) throw fail(`${full} exists already.`);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const s = await this.connect({ file: full }, { create: true });
    await s.run("PRAGMA user_version = 0; VACUUM");
    await s.close();
    return full;
  },
  renameFile(file, name) {
    const full = expand(file), to = path.join(path.dirname(full), name);
    if (!name || path.basename(name) !== name) throw fail("Write only a file name.");
    if (fs.existsSync(to)) throw fail(`${to} exists already.`);
    // The journal files belong to the name of the database.
    if (["-wal", "-journal"].some((x) => fs.existsSync(full + x) && fs.statSync(full + x).size > 0)) throw fail("An other program has the database open. Close it first.");
    fs.renameSync(full, to);
    for (const x of ["-wal", "-shm", "-journal"]) fs.rmSync(full + x, { force: true });
    return to;
  },
  dropFile(file) {
    const full = expand(file);
    if (fs.readFileSync(full).subarray(0, 15).toString() !== "SQLite format 3" && fs.statSync(full).size > 0) throw fail(`${full} is not a SQLite file.`);
    for (const x of ["", "-wal", "-shm", "-journal"]) fs.rmSync(full + x, { force: true });
    return full;
  },

  backupInfo: async (s) => ({ folder: path.dirname(s.file), where: "on this computer" }),
  async backup(s, { file }) { await s.backupTo(expand(file)); return []; },
};
