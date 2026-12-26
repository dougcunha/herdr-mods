// SQL Server. Two ways to connect: msnodesqlv8 (ODBC: exact decimals, and the login of the Windows user) and
// tedious (JavaScript only, no ODBC driver needed, no login of the Windows user).

import { quotePath } from "../../sql-text.js";
import { tableDdl } from "../dml.mjs";
import { cell, fail } from "../values.mjs";

const lit = (s) => (s == null ? "NULL" : `N'${String(s).replace(/'/g, "''")}'`);
const braces = (s) => "{" + String(s).replace(/}/g, "}}") + "}";
const ODBC = ["ODBC Driver 18 for SQL Server", "ODBC Driver 17 for SQL Server", "ODBC Driver 13 for SQL Server", "SQL Server Native Client 11.0"];
const clean = (m) => String(m ?? "").replace(/^(\[[^\]]*\])+/, "").trim();
let odbc = null;

const kindOf = (type) => (type === "date" ? "date" : type === "time" ? "time" : "datetime");
/** The digits of a datetime2 or a time after the milliseconds. */
function withNanos(v, kind) {
  const text = cell(v, kind);
  const extra = v instanceof Date && v.nanosecondsDelta ? Math.round(v.nanosecondsDelta * 1e7) : 0;
  if (!extra || kind === "date") return text;
  const [head, ms = "000"] = text.split(".");
  return `${head}.${ms.padEnd(3, "0")}${String(extra).padStart(4, "0")}`.replace(/0+$/, "");
}

/** The numbers come as text (numeric_string). Only a decimal and a large bigint stay text: JavaScript would round them. */
function number(v, type) {
  if (!/^(tinyint|smallint|int|bigint|float|real)$/.test(type)) return v;
  const n = Number(v);
  return Number.isFinite(n) && (type !== "bigint" || Number.isSafeInteger(n)) ? n : v;
}

function makeResult(maxRows, stop) {
  const r = { sets: [], messages: [], affected: [] };
  let set = null, stopped = false;
  return {
    r,
    get stopped() { return stopped; },
    columns(list) { set = { columns: list, rows: [], truncated: false }; r.sets.push(set); },
    /** A row to fill, or null when the page of the set is full. */
    row() {
      if (!set) return null;
      if (set.rows.length >= maxRows) {
        set.truncated = true;
        if (stop && !stopped) { stopped = true; stop(); }
        return null;
      }
      const row = [];
      set.rows.push(row);
      return row;
    },
    count(n) { if (n >= 0) r.affected.push(n); set = null; },
    info(text, level = "info") { r.messages.push({ text: clean(text), level }); },
    get types() { return set?.columns ?? []; },
  };
}

function odbcError(e) {
  const line = e.lineNumber > 0 ? e.lineNumber : undefined;
  return fail(clean(e.message), e.sqlstate === "28000" || e.code === 18456 ? "LOGIN" : /^(08|HYT)/.test(e.sqlstate ?? "") ? "CONNECT" : "SQL", { line, number: e.code });
}

async function native(config, sql) {
  const open = (name) => new Promise((resolve, reject) => {
    const parts = [`Driver={${name}}`, `Server=${braces(config.address)}`, `Database=${braces(config.database || "master")}`, "APP=Herdr Database",
      config.login === "windows" ? "Trusted_Connection=Yes" : `UID=${braces(config.user)};PWD=${braces(config.password ?? "")}`,
      `Encrypt=${config.encrypt === false ? "no" : "yes"}`, `TrustServerCertificate=${config.trust === false ? "no" : "yes"}`,
      ...(config.readOnly ? ["ApplicationIntent=ReadOnly"] : [])];
    sql.open({ conn_str: parts.join(";") + ";", conn_timeout: config.timeout ?? 15 }, (e, c) => (e ? reject(e) : resolve(c)));
  });
  let conn = null, last = null;
  for (const name of odbc ? [odbc] : ODBC) {
    try { conn = await open(name); odbc = name; break; } catch (e) {
      last = e;
      if (e.sqlstate !== "IM002" && !/IM002|data source name not found|can't open lib/i.test(e.message)) throw odbcError(e);
    }
  }
  if (!conn) throw fail(clean(last?.message) || "No ODBC driver", "NO_ODBC");
  let current = null, cancelled = false;
  return {
    cancel() { cancelled = true; if (current) conn.cancelQuery(current, () => {}); },
    close: () => new Promise((resolve) => conn.close(() => resolve())),
    run(text, { maxRows = 1000, stopAtMax = false } = {}) {
      return new Promise((resolve, reject) => {
        cancelled = false;
        let error = null, row = null, q = null;
        const out = makeResult(maxRows, stopAtMax ? () => conn.cancelQuery(q, () => {}) : null);
        q = conn.queryRaw({ query_str: text, numeric_string: true });
        current = q;
        q.on("meta", (m) => out.columns(m.map((c) => ({ name: c.name, type: c.sqlType }))));
        q.on("row", () => { row = out.row(); });
        q.on("column", (i, v, more) => {
          if (!row) return;
          const type = out.types[i]?.type ?? "";
          const next = v instanceof Date ? withNanos(v, kindOf(type)) : typeof v === "string" ? number(v, type) : cell(v);
          row[i] = more && typeof next === "string" ? (row[i] ?? "") + next : row[i] !== undefined && typeof next === "string" ? row[i] + next : next;
        });
        q.on("rowcount", (n) => out.count(n));
        q.on("info", (e) => { if (!/^Changed (database context|language setting)/.test(clean(e.message))) out.info(e.message); });
        q.on("error", (e) => { if (!out.stopped) { if (error) out.info(error.message, "error"); error = e; } });
        q.on("free", () => {
          current = null;
          if (cancelled) return reject(fail("The query was cancelled.", "CANCELLED", { partial: out.r }));
          if (error) return reject(Object.assign(odbcError(error), { partial: out.r }));
          resolve(out.r);
        });
      });
    },
  };
}

async function pure(config, tds) {
  const [server, instance] = config.address.split("\\"), [host, port] = server.split(",");
  const conn = new tds.Connection({
    server: host.trim() === "." ? "localhost" : host.trim(),
    authentication: { type: "default", options: { userName: config.user, password: config.password ?? "" } },
    options: { database: config.database || "master", ...(instance ? { instanceName: instance } : { port: Number(port) || 1433 }), encrypt: config.encrypt !== false, useUTC: true,
      trustServerCertificate: config.trust !== false, requestTimeout: 0, connectTimeout: (config.timeout ?? 15) * 1000, appName: "Herdr Database", readOnlyIntent: Boolean(config.readOnly), rowCollectionOnDone: false },
  });
  await new Promise((resolve, reject) => conn.connect((e) => (e ? reject(fail(e.message, e.code === "ELOGIN" ? "LOGIN" : "CONNECT")) : resolve())));
  let out = null, cancelled = false, lost = null;
  conn.on("infoMessage", (m) => { if (![5701, 5703].includes(m.number)) out?.info(m.message); });
  conn.on("error", (e) => { lost = e; });
  return {
    cancel() { cancelled = true; conn.cancel(); },
    close: async () => conn.close(),
    run(text, { maxRows = 1000, stopAtMax = false } = {}) {
      if (lost) return Promise.reject(fail(lost.message, "CONNECT"));
      return new Promise((resolve, reject) => {
        cancelled = false;
        out = makeResult(maxRows, stopAtMax ? () => conn.cancel() : null);
        const mine = out;
        const req = new tds.Request(text, (e) => {
          if (cancelled) return reject(fail("The query was cancelled.", "CANCELLED", { partial: mine.r }));
          if (e && !mine.stopped) {
            const first = e.errors?.at(-1) ?? e;
            return reject(fail(first.message, "SQL", { line: first.lineNumber, number: first.number, partial: mine.r }));
          }
          resolve(mine.r);
        });
        req.on("columnMetadata", (cols) => mine.columns(cols.map((c) => ({ name: c.colName, type: c.type.name.toLowerCase().replace(/n$/, "") }))));
        req.on("row", (cols) => {
          const row = mine.row();
          if (row) cols.forEach((c, i) => { row[i] = c.value instanceof Date ? withNanos(c.value, kindOf(mine.types[i].type)) : cell(c.value); });
        });
        for (const ev of ["done", "doneInProc"]) req.on(ev, (n) => { if (n != null) mine.count(n); });
        conn.execSqlBatch(req);
      });
    },
  };
}

const OBJECTS = { U: "table", V: "view", P: "procedure", PC: "procedure", FN: "function", IF: "function", TF: "function", FS: "function", FT: "function", TR: "trigger", SN: "synonym", SO: "sequence" };
const on = (v) => Number(v) === 1 || v === true;
const typeName = (t, len, p, sc) => (/^n(var)?char$/.test(t) ? `${t}(${len < 0 ? "max" : len / 2})` : /char$|binary$/.test(t) ? `${t}(${len < 0 ? "max" : len})`
  : /^(decimal|numeric)$/.test(t) ? `${t}(${p},${sc})` : /^(datetime2|time|datetimeoffset)$/.test(t) ? `${t}(${sc})` : t);

/** The CREATE TYPE … AS TABLE. In a table type, a constraint has no name and an index is in the list of the columns. */
function typeDdl(object, info, d) {
  const plain = info.indexes.filter((i) => !i.constraint && !i.primary), column = (c) => (/ DESC$/.test(c) ? `${quotePath([c.slice(0, -5)], d)} DESC` : quotePath([c], d));
  const lines = plain.map((i) => `,\n  INDEX ${quotePath([i.name], d)}${i.unique ? " UNIQUE" : ""}${i.clustered ? " CLUSTERED" : ""} (${i.columns.map(column).join(", ")})`).join("");
  return tableDdl(object, { ...info, indexes: info.indexes.filter((i) => !plain.includes(i)), triggers: [] }, d)
    .replace(/^CREATE TABLE (.*) \($/m, (_m, path) => `CREATE TYPE ${path} AS TABLE (`).replace(/^ {2}CONSTRAINT \[(?:[^\]]|\]\])*\] /gm, "  ").replace(/\n\);\n$/, () => `${lines}\n);\n`);
}

export default {
  contract: 1,
  id: "sqlserver",
  name: "SQL Server",
  packages: { msnodesqlv8: "^6.3.1", tedious: "^20.6.0" },
  dialect: {
    batch: "go", brackets: true, quote: ["[", "]"], paging: "fetch", defaultSchema: "dbo", unicode: true, bool: "bit",
    tx: { begin: "BEGIN TRANSACTION", commit: "COMMIT", rollback: "IF @@TRANCOUNT > 0 ROLLBACK" },
    keywords: ["TOP", "OUTPUT", "NOLOCK", "CROSS APPLY", "OUTER APPLY", "TRY", "CATCH", "THROW", "PRINT", "NVARCHAR", "VARCHAR", "INT", "BIGINT", "DECIMAL", "DATETIME2", "DATE", "BIT", "UNIQUEIDENTIFIER", "IDENTITY", "GO", "EXEC", "PROCEDURE"],
    functions: ["GETDATE", "SYSDATETIME", "ISNULL", "LEN", "CHARINDEX", "DATEADD", "DATEDIFF", "CONVERT", "TRY_CONVERT", "FORMAT", "STRING_AGG", "NEWID", "SCOPE_IDENTITY", "OBJECT_ID", "STUFF", "IIF", "JSON_VALUE"],
  },
  features: { databases: true, schemas: true, rename: true, backup: "server", backupExt: "bak" },
  fields: [
    { id: "address", label: "Server", type: "text", required: true, default: "localhost", placeholder: "host, host\\instance or host,port" },
    { id: "login", label: "Login", type: "select", default: "windows", options: [{ value: "windows", label: "Windows" }, { value: "sql", label: "SQL Server" }] },
    { id: "user", label: "User", type: "text", when: { login: "sql" }, required: true },
    { id: "password", label: "Password", type: "password", when: { login: "sql" } },
    { id: "database", label: "Database", type: "text", placeholder: "master" },
    { id: "encrypt", label: "Encrypt", type: "bool", default: true },
    { id: "trust", label: "Trust the server certificate", type: "bool", default: true },
  ],

  async connect(config, { load }) {
    if (!config.address) throw fail("Write the server.");
    let way = null, why = null;
    try { way = await native(config, await load("msnodesqlv8")); } catch (e) {
      if (e.code !== "NO_ODBC" && e.code !== "NO_PACKAGE") throw e;
      why = e;
    }
    if (!way) {
      if (config.login === "windows") throw fail(`The Windows login needs the ODBC Driver 18 for SQL Server. ${why.message}`, "NO_ODBC");
      way = await pure(config, await load("tedious"));
    }
    return {
      ...way,
      async transaction() {
        const r = await way.run("SELECT @@TRANCOUNT");
        return Number(r.sets[0].rows[0][0]) > 0;
      },
    };
  },

  async databases(s) {
    const r = await s.run("SELECT name, CASE WHEN database_id <= 4 THEN 1 ELSE 0 END, state_desc FROM sys.databases WHERE HAS_DBACCESS(name) = 1 OR state <> 0 ORDER BY name", { maxRows: 10_000 });
    return r.sets[0].rows.map(([name, system, state]) => ({ name, system: Number(system) === 1, offline: state !== "ONLINE", detail: state === "ONLINE" ? "" : state.toLowerCase() }));
  },

  /** The schemas of the server (sys, INFORMATION_SCHEMA, guest and those of the fixed roles) are not here. */
  async schemas(s) {
    const r = await s.run("SELECT name FROM sys.schemas WHERE schema_id > 4 AND schema_id < 16384 OR schema_id = 1 ORDER BY name", { maxRows: 10_000 });
    return r.sets[0].rows.map(([name]) => name);
  },

  async objects(s) {
    const r = await s.run(`SELECT RTRIM(o.type), s.name, o.name, (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = o.object_id AND p.index_id IN (0,1)), OBJECT_NAME(o.parent_object_id), y.base_object_name
      FROM sys.objects o JOIN sys.schemas s ON s.schema_id = o.schema_id LEFT JOIN sys.synonyms y ON y.object_id = o.object_id
      WHERE o.is_ms_shipped = 0 AND o.type IN (${Object.keys(OBJECTS).map((x) => `'${x}'`).join(",")}) ORDER BY s.name, o.name;
      SELECT s.name, t.name, t.is_table_type FROM sys.types t JOIN sys.schemas s ON s.schema_id = t.schema_id WHERE t.is_user_defined = 1 ORDER BY s.name, t.name`, { maxRows: 200_000 });
    return [...r.sets[0].rows.map(([type, schema, name, rows, parent, target]) => ({ kind: OBJECTS[type], schema, name, rows: type === "U" ? Number(rows ?? 0) : null, ...((parent ?? target) && { detail: parent ?? target }) })),
      ...r.sets[1].rows.map(([schema, name, table]) => ({ kind: "type", schema, name, rows: null, ...(on(table) && { detail: "table type" }) }))];
  },

  async columns(s) {
    const r = await s.run(`SELECT s.name, o.name, c.name, t.name FROM sys.columns c JOIN sys.objects o ON o.object_id = c.object_id JOIN sys.schemas s ON s.schema_id = o.schema_id
      JOIN sys.types t ON t.user_type_id = c.user_type_id WHERE o.is_ms_shipped = 0 AND o.type IN ('U','V') ORDER BY o.object_id, c.column_id`, { maxRows: 200_000 });
    return r.sets[0].rows.map(([schema, table, name, type]) => ({ schema, table, name, type }));
  },

  /** id: the SQL of the object id, for a table type. */
  async table(s, { schema, name }, id = `OBJECT_ID(${lit(`[${schema.replace(/]/g, "]]")}].[${name.replace(/]/g, "]]")}]`)})`) {
    const r = await s.run(`SELECT c.name, t.name, c.max_length, c.precision, c.scale, c.is_nullable, c.is_identity, c.is_computed, d.definition, cc.definition,
        CASE WHEN EXISTS (SELECT 1 FROM sys.index_columns ic JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id WHERE i.is_primary_key = 1 AND ic.object_id = c.object_id AND ic.column_id = c.column_id) THEN 1 ELSE 0 END
      FROM sys.columns c JOIN sys.types t ON t.user_type_id = c.user_type_id LEFT JOIN sys.default_constraints d ON d.object_id = c.default_object_id
      LEFT JOIN sys.computed_columns cc ON cc.object_id = c.object_id AND cc.column_id = c.column_id WHERE c.object_id = ${id} ORDER BY c.column_id;
      SELECT i.name, i.is_unique, i.is_primary_key, i.is_unique_constraint, c.name, ic.is_descending_key, ic.is_included_column, i.type_desc, i.filter_definition FROM sys.indexes i JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
      JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id WHERE i.object_id = ${id} AND i.type > 0 ORDER BY i.index_id, ic.is_included_column, ic.key_ordinal, ic.index_column_id;
      SELECT f.name, pc.name, rs.name, ro.name, rc.name, f.delete_referential_action_desc, f.update_referential_action_desc FROM sys.foreign_keys f JOIN sys.foreign_key_columns k ON k.constraint_object_id = f.object_id
      JOIN sys.columns pc ON pc.object_id = k.parent_object_id AND pc.column_id = k.parent_column_id JOIN sys.objects ro ON ro.object_id = k.referenced_object_id JOIN sys.schemas rs ON rs.schema_id = ro.schema_id
      JOIN sys.columns rc ON rc.object_id = k.referenced_object_id AND rc.column_id = k.referenced_column_id WHERE f.parent_object_id = ${id} ORDER BY f.name, k.constraint_column_id;
      SELECT name, definition FROM sys.check_constraints WHERE parent_object_id = ${id} ORDER BY name;
      SELECT name FROM sys.triggers WHERE parent_id = ${id} ORDER BY name`, { maxRows: 5000 });
    const [cols, idx, fks, checks, triggers] = r.sets.map((x) => x.rows);
    if (!cols.length) throw fail(`${schema}.${name} does not exist.`);
    const indexes = new Map(), keys = new Map();
    for (const [n, unique, primary, constraint, col, desc, included, kind, filter] of idx) {
      if (!indexes.has(n)) indexes.set(n, { name: n, unique: on(unique), primary: on(primary), constraint: on(constraint), clustered: kind === "CLUSTERED", filter, columns: [], include: [] });
      indexes.get(n)[on(included) ? "include" : "columns"].push(on(included) ? col : col + (on(desc) ? " DESC" : ""));
    }
    for (const [n, col, rs, rt, rc, del, upd] of fks) {
      if (!keys.has(n)) keys.set(n, { name: n, kind: "foreign", columns: [], refSchema: rs, refTable: rt, refColumns: [], onDelete: del.replace("_", " "), onUpdate: upd.replace("_", " ") });
      keys.get(n).columns.push(col); keys.get(n).refColumns.push(rc);
    }
    return {
      columns: cols.map((c) => ({ name: c[0], type: typeName(...c.slice(1, 5)), nullable: on(c[5]), identity: on(c[6]), computed: c[9] ?? null, default: c[8] ?? null, pk: on(c[10]), generated: c[1] === "timestamp" })),
      indexes: [...indexes.values()], keys: [...keys.values(), ...checks.map(([n, definition]) => ({ name: n, kind: "check", definition }))], triggers: triggers.map(([n]) => ({ name: n })),
    };
  },

  async source(s, { kind, schema, name }) {
    const path = quotePath([schema, name], this.dialect), mine = `SCHEMA_NAME(x.schema_id) = ${lit(schema)} AND x.name = ${lit(name)}`;
    const one = async (sql) => { const row = (await s.run(sql)).sets[0].rows[0]; if (!row) throw fail(`${schema}.${name} does not exist.`); return row; };
    if (kind === "synonym") return `CREATE SYNONYM ${path} FOR ${(await one(`SELECT x.base_object_name FROM sys.synonyms x WHERE ${mine}`))[0]};\n`;
    if (kind === "sequence") {
      const text = (c) => `CAST(x.${c} AS nvarchar(50))`;
      const [type, precision, start, step, min, max, cycle, cached, size] = await one(`SELECT TYPE_NAME(x.user_type_id), x.precision, ${["start_value", "increment", "minimum_value", "maximum_value"].map(text).join(", ")}, x.is_cycling, x.is_cached, x.cache_size FROM sys.sequences x WHERE ${mine}`);
      return `CREATE SEQUENCE ${path} AS ${typeName(type, 0, precision, 0)}\n  START WITH ${start}\n  INCREMENT BY ${step}\n  MINVALUE ${min}\n  MAXVALUE ${max}\n  ${on(cycle) ? "CYCLE" : "NO CYCLE"}\n  ${on(cached) ? `CACHE${size ? ` ${size}` : ""}` : "NO CACHE"};\n`;
    }
    if (kind === "type") {
      const [table, base, len, precision, scale, nullable, id, clr] = await one(`SELECT x.is_table_type, TYPE_NAME(x.system_type_id), x.max_length, x.precision, x.scale, x.is_nullable, (SELECT y.type_table_object_id FROM sys.table_types y WHERE y.user_type_id = x.user_type_id), x.is_assembly_type FROM sys.types x WHERE ${mine}`);
      if (on(clr)) throw fail(`${name} is a type of an assembly (CLR). It has no SQL source.`);
      if (!on(table)) return `CREATE TYPE ${path} FROM ${typeName(base, len, precision, scale)}${on(nullable) ? "" : " NOT NULL"};\n`;
      return typeDdl({ schema, name }, await this.table(s, { schema, name }, Number(id)), this.dialect);
    }
    const r = await s.run(`SELECT m.definition FROM sys.sql_modules m JOIN sys.objects o ON o.object_id = m.object_id JOIN sys.schemas s ON s.schema_id = o.schema_id WHERE s.name = ${lit(schema)} AND o.name = ${lit(name)}`);
    const text = r.sets[0].rows[0]?.[0];
    if (!text) throw fail(`The source of ${name} is encrypted or not in SQL (CLR), or you have no permission to read it.`);
    return text;
  },

  async sessions(s, name) {
    const r = await s.run(`SELECT COUNT(*) FROM sys.dm_exec_sessions WHERE database_id = DB_ID(${lit(name)}) AND is_user_process = 1 AND session_id <> @@SPID`);
    return Number(r.sets[0].rows[0][0]);
  },
  createSql: (name, q) => [`CREATE DATABASE ${q(name)}`],
  renameSql: (from, to, q, force) => (force
    ? [`ALTER DATABASE ${q(from)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE`, `ALTER DATABASE ${q(from)} MODIFY NAME = ${q(to)}`, `ALTER DATABASE ${q(to)} SET MULTI_USER`]
    : [`ALTER DATABASE ${q(from)} MODIFY NAME = ${q(to)}`]),
  /** Runs when a forced rename fails half way: the database must not stay in single user mode. */
  renameUndo: (from, q) => [`ALTER DATABASE ${q(from)} SET MULTI_USER`],
  dropSql: (name, q, force) => [...(force ? [`ALTER DATABASE ${q(name)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE`] : []), `DROP DATABASE ${q(name)}`],
  dropUndo: (name, q) => [`ALTER DATABASE ${q(name)} SET MULTI_USER`],

  async backupInfo(s) {
    const r = await s.run("SELECT CAST(SERVERPROPERTY('InstanceDefaultBackupPath') AS nvarchar(400)), CAST(SERVERPROPERTY('MachineName') AS nvarchar(200))");
    const [folder, machine] = r.sets[0].rows[0];
    return { folder: folder ?? "", where: `on the server (${machine})` };
  },
  async backup(s, { database, file }) {
    const r = await s.run(`BACKUP DATABASE [${database.replace(/]/g, "]]")}] TO DISK = ${lit(file)} WITH COPY_ONLY, INIT, CHECKSUM`);
    return r.messages.map((m) => m.text);
  },
  async restore(s, { database, file, force }) {
    const db = `[${database.replace(/]/g, "]]")}]`;
    const files = await s.run(`RESTORE FILELISTONLY FROM DISK = ${lit(file)}`);
    const paths = (await s.run("SELECT CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS nvarchar(400)), CAST(SERVERPROPERTY('InstanceDefaultLogPath') AS nvarchar(400))")).sets[0].rows[0];
    const safe = database.replace(/[^\p{L}\p{N}_-]/gu, "_");
    const moves = files.sets[0].rows.map((row, i) => `MOVE ${lit(row[0])} TO ${lit(`${row[2] === "L" ? paths[1] : paths[0]}${safe}_${i}.${row[2] === "L" ? "ldf" : i ? "ndf" : "mdf"}`)}`);
    if (force) await s.run(`ALTER DATABASE ${db} SET SINGLE_USER WITH ROLLBACK IMMEDIATE`);
    try {
      const r = await s.run(`RESTORE DATABASE ${db} FROM DISK = ${lit(file)} WITH ${[...moves, "CHECKSUM", ...(force ? ["REPLACE"] : [])].join(", ")}`);
      return r.messages.map((m) => m.text);
    } finally { if (force) await s.run(`ALTER DATABASE ${db} SET MULTI_USER`).catch(() => {}); }
  },
};
