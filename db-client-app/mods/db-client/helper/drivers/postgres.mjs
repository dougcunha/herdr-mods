// PostgreSQL, with the `pg` package. The values come as the text of the server, so no digit is lost.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { quotePath } from "../../sql-text.js";
import { around, finder, mentions } from "../deps.mjs";
import { fail } from "../values.mjs";

const lit = (s) => (s == null ? "NULL" : `'${String(s).replace(/'/g, "''")}'`);
const TYPES = { 16: "bool", 17: "bytea", 18: "char", 19: "name", 20: "bigint", 21: "smallint", 23: "integer", 25: "text", 26: "oid", 114: "json", 700: "real", 701: "double", 1042: "char", 1043: "varchar",
  1082: "date", 1083: "time", 1114: "timestamp", 1184: "timestamptz", 1186: "interval", 1700: "numeric", 2950: "uuid", 3802: "jsonb", 1007: "integer[]", 1009: "text[]", 1015: "varchar[]" };
const raw = { getTypeParser: () => (v) => v };

function value(v, oid) {
  if (v === null) return null;
  if (oid === 16) return v === "t";
  if (oid === 21 || oid === 23 || oid === 700 || oid === 701) { const n = Number(v); return Number.isFinite(n) ? n : v; }
  if (oid === 20) { const n = Number(v); return Number.isSafeInteger(n) ? n : v; }
  if (oid === 17) return v.replace(/^\\x/, "0x");
  return v;
}

const ssl = (c) => (c.ssl === "off" || !c.ssl ? false : { rejectUnauthorized: c.ssl === "verify" });

function pgError(e, partial) {
  const code = ["28P01", "28000"].includes(e.code) ? "LOGIN" : /^[0-9A-Z]{5}$/.test(e.code ?? "") ? "SQL" : "CONNECT";
  const text = [e.message || e.code || String(e), e.detail, e.hint && `Hint: ${e.hint}`].filter(Boolean).join("\n");
  // Before the login ends, a server on Windows writes its messages in the code page of Windows, not in UTF-8.
  if (code === "LOGIN" && text.includes("\uFFFD")) return fail(`The server refused the user or the password (${e.code}).`, code, { number: e.code });
  return fail(text, code, { position: Number(e.position) || undefined, number: e.code, partial });
}

/** pg_dump, pg_restore or psql: in the folder that the person wrote, in the PATH, or in the usual folder of Windows. */
function tool(name, folder) {
  const file = process.platform === "win32" ? `${name}.exe` : name;
  if (folder) {
    const full = join(folder, file);
    if (!existsSync(full)) throw fail(`${file} is not in ${folder}.`, "NO_TOOL");
    return full;
  }
  if (process.platform === "win32") {
    for (let v = 25; v >= 10; v--) {
      const full = join(process.env.ProgramFiles ?? "C:/Program Files", "PostgreSQL", String(v), "bin", file);
      if (existsSync(full)) return full;
    }
  }
  return file;
}

function runTool(name, args, config, ctx) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, PGPASSWORD: config.password ?? "", PGSSLMODE: config.ssl === "verify" ? "verify-full" : config.ssl === "require" ? "require" : "prefer", PGCLIENTENCODING: "UTF8" };
    const p = spawn(tool(name, config.tools), ["-h", config.host || "localhost", "-p", String(config.port || 5432), "-U", config.user, "-w", ...args], { env, windowsHide: true });
    let err = "";
    p.stdout.resume();
    p.stderr.setEncoding("utf8").on("data", (d) => { err = (err + d).slice(-20_000); });
    ctx?.onCancel?.(() => p.kill());
    p.on("error", (e) => reject(e.code === "ENOENT" ? fail(`${name} was not found. Write the folder of the PostgreSQL programs in the connection.`, "NO_TOOL") : e));
    p.on("close", (code) => (code === 0 ? resolve(err.trim().split(/\r?\n/).filter(Boolean)) : reject(fail(err.trim() || `${name} ended with code ${code}.`))));
  });
}

const USER = "n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'";
/** The objects with their ids: [{ key, object }]. The first letter of the key is the catalog of the id. */
async function listAll(s) {
  const r = await s.run(`SELECT CASE c.relkind WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized view' WHEN 'S' THEN 'sequence' ELSE 'table' END k, n.nspname s, c.relname o, CASE WHEN c.relkind IN ('r','p') THEN greatest(c.reltuples, 0)::bigint END r, NULL a, c.oid::bigint i, CASE c.relkind WHEN 'f' THEN 'foreign' END e
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r','p','v','m','f','S') AND n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
      AND NOT (c.relkind = 'S' AND EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'i'))
    UNION ALL SELECT CASE p.prokind WHEN 'p' THEN 'procedure' ELSE 'function' END, n.nspname, p.proname, NULL, pg_get_function_identity_arguments(p.oid), p.oid::bigint, CASE WHEN p.prorettype = 'trigger'::regtype THEN 'trigger' END
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.prokind IN ('f','p','w') AND n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.classid = 'pg_proc'::regclass AND d.deptype IN ('e', 'i'))
    UNION ALL SELECT 'trigger', n.nspname, t.tgname, NULL, NULL, t.oid::bigint, c.relname
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE NOT t.tgisinternal AND n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
    UNION ALL SELECT 'type', n.nspname, t.typname, NULL, NULL, t.oid::bigint, CASE t.typtype WHEN 'e' THEN 'enum' WHEN 'd' THEN 'domain' WHEN 'r' THEN 'range' ELSE 'composite' END
      FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace LEFT JOIN pg_class c ON c.oid = t.typrelid WHERE (t.typtype IN ('e','d','r') OR (t.typtype = 'c' AND c.relkind = 'c')) AND n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = t.oid AND d.deptype = 'e') ORDER BY 2, 3`, { maxRows: 200_000 });
  // reltuples is an estimate, and it is -1 (here 0) before the first ANALYZE.
  return r.sets[0].rows.map(([kind, schema, name, rows, args, oid, detail]) => ({ key: `${{ function: "p", procedure: "p", trigger: "t", type: "y" }[kind] ?? "c"}${oid}`, object: { kind, schema, name, rows: rows || null, estimate: true, ...(args != null && { args, oid }), ...(/^(trigger|type)$/.test(kind) && { oid }), ...(kind === "trigger" && { on: detail }), ...(detail && { detail }) } }));
}

export default {
  contract: 1,
  id: "postgres",
  name: "PostgreSQL",
  packages: { pg: "^8.23.1" },
  dialect: {
    batch: ";", dollarQuotes: true, quote: ['"', '"'], paging: "limit", defaultSchema: "public", lower: true, bool: "true",
    tx: { begin: "BEGIN", commit: "COMMIT", rollback: "ROLLBACK" },
    keywords: ["ILIKE", "RETURNING", "LATERAL", "MATERIALIZED", "SERIAL", "BIGSERIAL", "TEXT", "INTEGER", "BIGINT", "NUMERIC", "BOOLEAN", "TIMESTAMPTZ", "JSONB", "UUID", "ON CONFLICT", "DO NOTHING", "DO UPDATE", "EXPLAIN", "ANALYZE", "FILTER", "LIMIT", "OFFSET"],
    functions: ["NOW", "TO_CHAR", "TO_DATE", "DATE_TRUNC", "EXTRACT", "STRING_AGG", "ARRAY_AGG", "JSONB_AGG", "JSON_BUILD_OBJECT", "GENERATE_SERIES", "GEN_RANDOM_UUID", "LENGTH", "POSITION", "SPLIT_PART", "REGEXP_REPLACE", "AGE", "UNNEST"],
  },
  features: { databases: true, schemas: true, rename: true, backup: "file", backupExt: "dump" },
  fields: [
    { id: "host", label: "Host", type: "text", required: true, default: "localhost" },
    { id: "port", label: "Port", type: "number", default: 5432 },
    { id: "user", label: "User", type: "text", required: true, default: "postgres" },
    { id: "password", label: "Password", type: "password" },
    { id: "database", label: "Database", type: "text", placeholder: "postgres" },
    { id: "ssl", label: "SSL", type: "select", default: "off", options: [{ value: "off", label: "Off" }, { value: "require", label: "Require" }, { value: "verify", label: "Verify" }] },
    { id: "tools", label: "Folder of pg_dump", type: "text", placeholder: "Only for backups, when it is not in the PATH" },
  ],

  async connect(config, { load }) {
    const pg = await load("pg");
    const options = { host: config.host || "localhost", port: Number(config.port) || 5432, user: config.user, password: config.password ?? "", database: config.database || "postgres",
      ssl: ssl(config), application_name: "Herdr Database", connectionTimeoutMillis: 15_000, keepAlive: true };
    const client = new pg.Client(options);
    let lost = null, notes = [], cancelled = false, stopping = null;
    client.on("error", (e) => { lost = e; });
    client.on("notice", (n) => notes.push({ text: n.message, level: "info" }));
    try { await client.connect(); } catch (e) { client.end().catch(() => {}); throw pgError(e); }
    const names = new Map();
    const s = {
      /** Sends a cancel request on a second connection, as psql does. */
      cancel() { cancelled = true; return s.stop(); },
      stop: () => (stopping ??= s.sendStop().finally(() => { stopping = null; })),
      async sendStop() {
        const other = new pg.Client(options);
        other.on("error", () => {});
        try { await other.connect(); await other.query("SELECT pg_cancel_backend($1)", [client.processID]); } catch { /* The query ends by itself. */ } finally { other.end().catch(() => {}); }
      },
      close: () => client.end().catch(() => {}),
      transaction: async () => ["T", "E"].includes(client.getTransactionStatus()),
      async run(text, { maxRows = 1000, stopAtMax = false } = {}) {
        if (lost) throw pgError(lost);
        cancelled = false;
        notes = [];
        const sets = new Map(), order = [];
        let stopped = false;
        const query = new pg.Query({ text, rowMode: "array", types: raw });
        const end = new Promise((resolve, reject) => { query.on("error", reject); query.on("end", resolve); });
        query.on("row", (row, result) => {
          let set = sets.get(result);
          if (!set) sets.set(result, set = { rows: [], truncated: false });
          if (set.rows.length < maxRows) set.rows.push(row);
          else { set.truncated = true; if (stopAtMax && !stopped) { stopped = true; s.stop(); } }
        });
        client.query(query);
        let error = null;
        try { await end; } catch (e) { error = e; }
        // A cancel request that is late would stop the next query.
        while (stopping) await stopping;
        // The rows of a stopped query have no final result: their fields are in the result of the row event.
        for (const r of [].concat(query._results ?? [])) order.push(r);
        for (const r of sets.keys()) if (!order.includes(r)) order.push(r);
        const out = { sets: [], messages: notes, affected: [] };
        for (const r of order) {
          if (r.fields?.length) {
            const set = sets.get(r) ?? { rows: [], truncated: false };
            const unknown = r.fields.filter((f) => !TYPES[f.dataTypeID] && !names.has(f.dataTypeID)).map((f) => f.dataTypeID);
            if (unknown.length && ["I", "T"].includes(client.getTransactionStatus())) {
              const t = await client.query({ text: `SELECT o, format_type(o, NULL) FROM unnest(ARRAY[${unknown.join(",")}]::oid[]) o`, rowMode: "array", types: raw }).catch(() => ({ rows: [] }));
              for (const [oid, name] of t.rows) names.set(Number(oid), name);
            }
            out.sets.push({ columns: r.fields.map((f) => ({ name: f.name, type: TYPES[f.dataTypeID] ?? names.get(f.dataTypeID) ?? String(f.dataTypeID) })), truncated: set.truncated,
              rows: set.rows.map((row) => row.map((v, i) => value(v, r.fields[i].dataTypeID))) });
          } else if (r.command && r.rowCount != null) out.affected.push(r.rowCount);
        }
        if (cancelled) throw fail("The query was cancelled.", "CANCELLED", { partial: out });
        if (error && !stopped) throw pgError(error, out);
        return out;
      },
    };
    if (config.readOnly) await s.run("SET default_transaction_read_only = on");
    return s;
  },

  async databases(s) {
    const r = await s.run("SELECT datname, datallowconn AND has_database_privilege(datname, 'CONNECT') FROM pg_database WHERE NOT datistemplate ORDER BY datname", { maxRows: 10_000 });
    return r.sets[0].rows.map(([name, open]) => ({ name, system: name === "postgres", offline: !open, detail: "" }));
  },

  async schemas(s) {
    const r = await s.run(`SELECT n.nspname FROM pg_namespace n WHERE n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema' ORDER BY 1`, { maxRows: 10_000 });
    return r.sets[0].rows.map(([name]) => name);
  },

  objects: async (s) => (await listAll(s)).map((x) => x.object),

  /** The parameters of a routine: [{ name, type, mode }]. The columns that a function gives back are not parameters. */
  async parameters(s, { kind, oid }) {
    const r = await s.run(`SELECT coalesce(p.proargnames[a.n], ''), format_type(a.t, NULL), coalesce(p.proargmodes[a.n], 'i')::text FROM pg_proc p, unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) WITH ORDINALITY a(t, n) WHERE p.oid = ${Number(oid)} ORDER BY a.n`);
    return r.sets[0].rows.map(([name, type, m]) => ({ name, type, mode: { i: "in", v: "in", o: "out", b: "inout" }[m] ?? "table" })).filter((x) => x.mode !== "table" && !(kind === "function" && x.mode === "out"));
  },

  async dependencies(s, object) {
    const list = await listAll(s), find = finder(list, this.dialect);
    const r = await s.run(`SELECT 'c' || r.ev_class, CASE d.refclassid WHEN 'pg_class'::regclass THEN 'c' WHEN 'pg_proc'::regclass THEN 'p' ELSE 'y' END || d.refobjid FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid WHERE d.classid = 'pg_rewrite'::regclass AND d.refclassid IN ('pg_class'::regclass, 'pg_proc'::regclass, 'pg_type'::regclass)
      UNION SELECT 'p' || d.objid, CASE d.refclassid WHEN 'pg_class'::regclass THEN 'c' WHEN 'pg_proc'::regclass THEN 'p' ELSE 'y' END || d.refobjid FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.refclassid IN ('pg_class'::regclass, 'pg_proc'::regclass, 'pg_type'::regclass)
      UNION SELECT 'c' || a.adrelid, CASE d.refclassid WHEN 'pg_class'::regclass THEN 'c' ELSE 'p' END || d.refobjid FROM pg_depend d JOIN pg_attrdef a ON a.oid = d.objid WHERE d.classid = 'pg_attrdef'::regclass AND d.refclassid IN ('pg_class'::regclass, 'pg_proc'::regclass)
      UNION SELECT 'c' || conrelid, 'c' || confrelid FROM pg_constraint WHERE contype = 'f'
      UNION SELECT 't' || oid, 'c' || tgrelid FROM pg_trigger WHERE NOT tgisinternal UNION SELECT 't' || oid, 'p' || tgfoid FROM pg_trigger WHERE NOT tgisinternal
      UNION SELECT 'c' || a.attrelid, 'y' || CASE WHEN t.typcategory = 'A' THEN t.typelem ELSE t.oid END FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid WHERE a.attnum > 0 AND NOT a.attisdropped;
      SELECT 'p' || p.oid, n.nspname, p.prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang WHERE l.lanname NOT IN ('c', 'internal') AND ${USER}`, { maxRows: 500_000 });
    const links = r.sets[0].rows.map(([a, b]) => [a, b]);
    // The server does not read the body of most routines: their text says what they use.
    for (const [key, schema, text] of r.sets[1].rows) for (const to of mentions(text, find, schema, this.dialect)) links.push([key, to]);
    return around(list, links, list.find((x) => x.object.kind === object.kind && x.object.schema === object.schema && x.object.name === object.name && (object.oid == null || String(x.object.oid) === String(object.oid)))?.key);
  },

  /** The objects with `text` in their source: [{ object, text }]. */
  async searchSource(s, text) {
    const has = (x) => `position(lower(${lit(text)}) IN lower(${x})) > 0`;
    const r = await s.run(`SELECT CASE WHEN p.prokind = 'p' THEN 'procedure' ELSE 'function' END, n.nspname, p.proname, pg_get_function_identity_arguments(p.oid), p.oid::bigint, pg_get_functiondef(p.oid)
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.prokind IN ('f','p','w') AND ${USER} AND ${has("p.prosrc")} AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.classid = 'pg_proc'::regclass AND d.deptype IN ('e', 'i'))
      UNION ALL SELECT CASE c.relkind WHEN 'm' THEN 'materialized view' ELSE 'view' END, n.nspname, c.relname, NULL, NULL, E'\\n' || pg_get_viewdef(c.oid, true) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('v','m') AND ${USER} AND ${has("pg_get_viewdef(c.oid, true)")}
      ORDER BY 2, 3`, { maxRows: 300 });
    return r.sets[0].rows.map(([kind, schema, name, args, oid, source]) => ({ object: { kind, schema, name, ...(args != null && { args, oid }) }, text: source }));
  },

  async columns(s) {
    const r = await s.run(`SELECT n.nspname, c.relname, a.attname, format_type(a.atttypid, a.atttypmod) FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE a.attnum > 0 AND NOT a.attisdropped AND c.relkind IN ('r','p','v','m','f') AND n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema' ORDER BY c.oid, a.attnum`, { maxRows: 200_000 });
    return r.sets[0].rows.map(([schema, table, name, type]) => ({ schema, table, name, type }));
  },

  async table(s, { schema, name }) {
    const id = `(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ${lit(schema)} AND c.relname = ${lit(name)} AND c.relkind IN ('r','p','v','m','f'))`;
    const r = await s.run(`SELECT a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull, a.attidentity::text, a.attgenerated::text, pg_get_expr(d.adbin, d.adrelid),
        EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = a.attrelid AND i.indisprimary AND a.attnum = ANY (i.indkey))
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = ${id} AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum;
      SELECT c.relname, i.indisunique, i.indisprimary, EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid AND k.contype IN ('p','u','x')), pg_get_indexdef(i.indexrelid),
        array_to_string(ARRAY(SELECT pg_get_indexdef(i.indexrelid, n, true) FROM generate_series(1, i.indnkeyatts) n), ', ') FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE i.indrelid = ${id} ORDER BY i.indisprimary DESC, c.relname;
      SELECT conname, contype::text, pg_get_constraintdef(oid), (SELECT relname FROM pg_class WHERE oid = confrelid) FROM pg_constraint WHERE conrelid = ${id} AND contype IN ('p','f','u','c') ORDER BY contype, conname;
      SELECT tgname, pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid = ${id} AND NOT tgisinternal ORDER BY tgname`, { maxRows: 5000 });
    const [cols, idx, cons, triggers] = r.sets.map((x) => x.rows), kinds = { p: "primary", f: "foreign", u: "unique", c: "check" };
    if (!cols.length) throw fail(`${schema}.${name} does not exist.`);
    return {
      columns: cols.map(([n, type, nullable, identity, generated, def, pk]) => ({ name: n, type, nullable, identity: Boolean(identity), computed: generated ? def : null, default: generated ? null : def, pk, serial: /^nextval\(/.test(def ?? "") })),
      indexes: idx.map(([n, unique, primary, constraint, definition, columns]) => ({ name: n, unique, primary, constraint, definition, columns: columns.split(", ") })),
      keys: cons.map(([n, kind, definition, refTable]) => ({ name: n, kind: kinds[kind], definition, refTable })),
      triggers: triggers.map(([n, definition]) => ({ name: n, definition })),
    };
  },

  async source(s, { kind, schema, name, oid }) {
    const id = `(SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ${lit(schema)} AND c.relname = ${lit(name)})`;
    const path = quotePath([schema, name], this.dialect), row = async (sql) => (await s.run(sql)).sets[0].rows[0];
    if (kind === "trigger") return `${(await row(`SELECT pg_get_triggerdef(${Number(oid)}, true)`))[0]};\n`;
    if (kind === "sequence") {
      const r = await row(`SELECT data_type::text, start_value::text, increment_by::text, min_value::text, max_value::text, cache_size::text, cycle FROM pg_sequences WHERE schemaname = ${lit(schema)} AND sequencename = ${lit(name)}`);
      if (!r) throw fail(`${schema}.${name} does not exist.`);
      const [type, start, step, min, max, cache, cycle] = r;
      return `CREATE SEQUENCE ${path} AS ${type}\n  START WITH ${start}\n  INCREMENT BY ${step}\n  MINVALUE ${min}\n  MAXVALUE ${max}\n  CACHE ${cache}\n  ${cycle ? "CYCLE" : "NO CYCLE"};\n`;
    }
    if (kind === "type") {
      const [type, body] = await row(`SELECT t.typtype::text, CASE t.typtype
          WHEN 'e' THEN (SELECT string_agg('  ' || quote_literal(e.enumlabel), E',\\n' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = t.oid)
          WHEN 'c' THEN (SELECT string_agg('  ' || quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod), E',\\n' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = t.typrelid AND a.attnum > 0 AND NOT a.attisdropped)
          WHEN 'r' THEN (SELECT '  SUBTYPE = ' || format_type(g.rngsubtype, NULL) FROM pg_range g WHERE g.rngtypid = t.oid)
          ELSE format_type(t.typbasetype, t.typtypmod) || coalesce(E'\\n  DEFAULT ' || t.typdefault, '') || CASE WHEN t.typnotnull THEN E'\\n  NOT NULL' ELSE '' END
            || coalesce((SELECT string_agg(E'\\n  CONSTRAINT ' || quote_ident(k.conname) || ' ' || pg_get_constraintdef(k.oid), '' ORDER BY k.conname) FROM pg_constraint k WHERE k.contypid = t.oid AND k.contype = 'c'), '') END
        FROM pg_type t WHERE t.oid = ${Number(oid)}`) ?? [];
      if (!type) throw fail(`${schema}.${name} does not exist.`);
      return type === "d" ? `CREATE DOMAIN ${path} AS ${body};\n` : `CREATE TYPE ${path} AS ${{ e: "ENUM ", r: "RANGE " }[type] ?? ""}(\n${body ?? ""}\n);\n`;
    }
    if (kind === "view" || kind === "materialized view") {
      const r = await s.run(`SELECT pg_get_viewdef(${id}, true), (SELECT relkind::text FROM pg_class WHERE oid = ${id})`);
      const [body, relkind] = r.sets[0].rows[0];
      return relkind === "m" ? `CREATE MATERIALIZED VIEW ${path} AS\n${body}` : `CREATE OR REPLACE VIEW ${path} AS\n${body}`;
    }
    const r = await s.run(`SELECT pg_get_functiondef(${Number(oid)})`);
    return `${r.sets[0].rows[0][0].trimEnd()};\n`;
  },

  async sessions(s, name) {
    const r = await s.run(`SELECT count(*) FROM pg_stat_activity WHERE datname = ${lit(name)} AND pid <> pg_backend_pid()`);
    return Number(r.sets[0].rows[0][0]);
  },
  /** The database that a session must use to create, rename or drop an other one. */
  adminDatabase: (target) => (target === "postgres" ? "template1" : "postgres"),
  createSql: (name, q) => [`CREATE DATABASE ${q(name)}`],
  renameSql: (from, to, q, force) => [...(force ? [`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ${lit(from)} AND pid <> pg_backend_pid()`] : []), `ALTER DATABASE ${q(from)} RENAME TO ${q(to)}`],
  dropSql: (name, q, force) => [...(force ? [`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ${lit(name)} AND pid <> pg_backend_pid()`] : []), `DROP DATABASE ${q(name)}`],

  backupInfo: async () => ({ folder: "", where: "on this computer" }),
  backup: (s, { database, file, config, ctx }) => runTool("pg_dump", ["-d", database, "-Fc", "-f", file], config, ctx),
  restore: (s, { database, file, force, config, ctx }) => (/\.sql$/i.test(file)
    ? runTool("psql", ["-d", database, "-v", "ON_ERROR_STOP=1", "-f", file], config, ctx)
    : runTool("pg_restore", ["-d", database, "--no-owner", "--exit-on-error", ...(force ? ["--clean", "--if-exists"] : []), file], config, ctx)),
};
