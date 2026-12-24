// SQL text for table data, row edits, table DDL and exports. Pure functions: nothing here runs SQL.

import { quoteName, quotePath } from "../sql-text.js";
import { fail } from "./values.mjs";

const NUMERIC = /^(tiny|small|big|medium)?int(eger)?\b|^(decimal|numeric|number|real|float|double|money|smallmoney|serial|bigserial|oid)\b/i;
const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;

/** `value` as SQL text for a column of `type`. */
export function literal(value, type, d) {
  if (value === null || value === undefined) return "NULL";
  const t = String(type ?? "").toLowerCase();
  if (typeof value === "boolean" || /^(bit|bool|boolean)\b/.test(t)) {
    const on = value === true || /^(1|true|t|yes)$/i.test(String(value)), off = value === false || /^(0|false|f|no)$/i.test(String(value));
    if (on || off) return d.bool === "true" ? (on ? "TRUE" : "FALSE") : on ? "1" : "0";
  }
  const text = String(value);
  if ((typeof value === "number" || NUMERIC.test(t)) && NUMBER.test(text)) return text;
  if (/^(var)?binary|^blob|^bytea|^image|^(row|time)?stamp$|^rowversion/.test(t) && !(t === "timestamp" && d.dollarQuotes) && /^0x([0-9a-f]{2})*$/i.test(text)) {
    return d.unicode ? text : d.dollarQuotes ? `'\\x${text.slice(2)}'::bytea` : `x'${text.slice(2)}'`;
  }
  return `${d.unicode ? "N" : ""}'${text.replace(/'/g, "''")}'`;
}

const asText = (name, d) => `LOWER(CAST(${quoteName(name, d)} AS ${d.unicode ? "nvarchar(max)" : "text"}))`;

/** 1 condition of a filter: { column, op, value }. */
export function condition({ column, op, value }, type, d) {
  const name = quoteName(column, d);
  if (op === "null" || value === null) return `${name} IS ${op === "ne" || op === "not-null" ? "NOT " : ""}NULL`;
  if (op === "not-null") return `${name} IS NOT NULL`;
  if (op === "contains") return `${asText(column, d)} LIKE ${literal(`%${String(value).toLowerCase().replace(/[\\%_[]/g, "\\$&")}%`, "text", d)} ESCAPE '\\'`;
  const eq = { eq: "=", ne: "<>", gt: ">", lt: "<", ge: ">=", le: "<=" }[op];
  if (!eq) throw fail(`Unknown filter ${op}.`);
  return op === "ne" ? `(${name} <> ${literal(value, type, d)} OR ${name} IS NULL)` : `${name} ${eq} ${literal(value, type, d)}`;
}

const whereOf = ({ filters = [], where = "" }, types, d) => {
  const parts = filters.map((f) => condition(f, types.get(f.column), d));
  if (where.trim()) parts.push(`(${where.trim()}\n)`);
  return parts.length ? ` WHERE ${parts.join(" AND ")}` : "";
};

/** The SELECT of a page of a table. Without an order, the primary key keeps the pages stable. */
export function selectSql({ schema, name, columns, filters, where, order = null, limit = 500, offset = 0 }, d) {
  const types = new Map(columns.map((c) => [c.name, c.type])), pk = columns.filter((c) => c.pk);
  const by = [...(order ? [`${quoteName(order.column, d)}${order.desc ? " DESC" : ""}`] : []), ...pk.filter((c) => c.name !== order?.column).map((c) => quoteName(c.name, d))];
  const head = `SELECT * FROM ${quotePath([schema, name], d)}${whereOf({ filters, where }, types, d)}`;
  if (d.paging === "fetch") return `${head} ORDER BY ${by.length ? by.join(", ") : "(SELECT NULL)"} OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`;
  return `${head}${by.length ? ` ORDER BY ${by.join(", ")}` : ""} LIMIT ${limit} OFFSET ${offset}`;
}
export const countSql = ({ schema, name, columns, filters, where }, d) =>
  `SELECT COUNT(*) FROM ${quotePath([schema, name], d)}${whereOf({ filters, where }, new Map(columns.map((c) => [c.name, c.type])), d)}`;

/** The statements of the row edits. changes: [{ kind: "insert" | "update" | "delete", key: { col: old value }, values: { col: new } }]. */
export function editSql({ schema, name, columns, changes }, d) {
  const path = quotePath([schema, name], d), types = new Map(columns.map((c) => [c.name, c.type])), pk = columns.filter((c) => c.pk).map((c) => c.name);
  const val = (c, v) => {
    if (!types.has(c)) throw fail(`The table has no column ${c}.`);
    if (v && typeof v === "object") throw fail(`The value of ${c} is too long to use here.`);
    return literal(v, types.get(c), d);
  };
  const row = (key) => {
    if (!pk.length) throw fail("The table has no primary key, so its rows cannot be changed here.");
    return pk.map((c) => {
      if (key?.[c] === undefined || key[c] === null) throw fail(`The row has no value for the key ${c}.`);
      return `${quoteName(c, d)} = ${val(c, key[c])}`;
    }).join(" AND ");
  };
  return changes.map(({ kind, key, values = {} }) => {
    const cols = Object.keys(values);
    if (kind === "delete") return `DELETE FROM ${path} WHERE ${row(key)}`;
    if (kind === "update") {
      if (!cols.length) throw fail("The change has no value.");
      return `UPDATE ${path} SET ${cols.map((c) => `${quoteName(c, d)} = ${val(c, values[c])}`).join(", ")} WHERE ${row(key)}`;
    }
    if (kind !== "insert") throw fail(`Unknown change ${kind}.`);
    return cols.length ? `INSERT INTO ${path} (${cols.map((c) => quoteName(c, d)).join(", ")}) VALUES (${cols.map((c) => val(c, values[c])).join(", ")})` : `INSERT INTO ${path} DEFAULT VALUES`;
  });
}

/** The CREATE TABLE of the structure that a driver gives. */
export function tableDdl({ schema, name }, info, d) {
  if (info.ddl) return `${info.ddl}\n`;
  const q = (n) => quoteName(n, d), path = quotePath([schema, name], d), list = (cols) => cols.map((c) => (/ DESC$/.test(c) ? `${q(c.slice(0, -5))} DESC` : q(c))).join(", ");
  const lines = info.columns.map((c) => {
    if (c.computed && d.unicode) return `  ${q(c.name)} AS ${c.computed}`;
    const type = c.computed ? `${c.type} GENERATED ALWAYS AS (${c.computed}) STORED` : c.type;
    return `  ${q(c.name)} ${type}${c.identity ? (d.unicode ? " IDENTITY" : " GENERATED BY DEFAULT AS IDENTITY") : ""}${c.nullable ? "" : " NOT NULL"}${c.default != null && !c.identity ? ` DEFAULT ${c.default}` : ""}`;
  });
  if (info.keys.some((k) => k.kind === "primary")) for (const k of info.keys) lines.push(`  CONSTRAINT ${q(k.name)} ${k.definition}`);
  else {
    for (const i of info.indexes.filter((x) => x.constraint || x.primary)) lines.push(`  CONSTRAINT ${q(i.name)} ${i.primary ? "PRIMARY KEY" : "UNIQUE"}${d.unicode ? (i.clustered ? " CLUSTERED" : " NONCLUSTERED") : ""} (${list(i.columns)})`);
    for (const k of info.keys) {
      if (k.kind === "foreign" && k.columns) {
        const act = (w, v) => (v && v !== "NO ACTION" ? ` ON ${w} ${v}` : "");
        lines.push(`  CONSTRAINT ${q(k.name)} FOREIGN KEY (${list(k.columns)}) REFERENCES ${quotePath([k.refSchema, k.refTable], d)} (${list(k.refColumns)})${act("DELETE", k.onDelete)}${act("UPDATE", k.onUpdate)}`);
      } else if (k.definition) lines.push(`  CONSTRAINT ${q(k.name)} ${k.kind === "check" && !/^check/i.test(k.definition) ? "CHECK " : ""}${k.definition}`);
    }
  }
  const after = info.indexes.filter((i) => !i.constraint && !i.primary).map((i) => (i.definition ? `${i.definition};`
    : `CREATE ${i.unique ? "UNIQUE " : ""}${i.clustered ? "CLUSTERED " : ""}INDEX ${q(i.name)} ON ${path} (${list(i.columns)})${i.include?.length ? ` INCLUDE (${list(i.include)})` : ""}${i.filter ? ` WHERE ${i.filter}` : ""};`));
  return [`CREATE TABLE ${path} (\n${lines.join(",\n")}\n);`, ...after, ...info.triggers.filter((t) => t.definition).map((t) => `${t.definition};`)].join("\n\n") + "\n";
}

const csvCell = (v, sep) => { if (v === null) return ""; const s = String(v); return s === "" || s.includes(sep) || /["\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** The rows as text. format: "csv" | "tsv" | "json" | "markdown" | "insert". */
export function format(kind, { columns, rows, header = true, table = null }, d) {
  const names = columns.map((c) => c.name);
  if (kind === "csv" || kind === "tsv") { const sep = kind === "csv" ? "," : "\t"; return [...(header ? [names] : []), ...rows].map((r) => r.map((v) => csvCell(v, sep)).join(sep)).join("\r\n") + "\r\n"; }
  if (kind === "json") {
    const seen = new Map(), keys = names.map((n) => { const k = n || "column", i = seen.get(k) ?? 0; seen.set(k, i + 1); return i ? `${k}_${i + 1}` : k; });
    return `${JSON.stringify(rows.map((r) => Object.fromEntries(r.map((v, i) => [keys[i], v]))), null, 2)}\n`;
  }
  if (kind === "markdown") {
    const line = (r) => `| ${r.map((v) => (v === null ? "NULL" : String(v).replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>"))).join(" | ")} |`;
    return [line(names), `| ${names.map(() => "---").join(" | ")} |`, ...rows.map(line)].join("\n") + "\n";
  }
  if (kind !== "insert") throw fail(`Unknown format ${kind}.`);
  const path = table ? quotePath([table.schema, table.name], d) : quoteName("table_name", d), cols = names.map((n) => quoteName(n, d)).join(", ");
  return rows.map((r) => `INSERT INTO ${path} (${cols}) VALUES (${r.map((v, i) => literal(v, columns[i].type, d)).join(", ")});`).join("\n") + "\n";
}

/** The records of a CSV text. The separator is the most frequent one of , ; tab and | in the first line. */
export function parseCsv(text, sep = null) {
  text = text.replace(/^\uFEFF/, "");
  if (!sep) {
    const line = text.slice(0, text.search(/\r?\n|$/)).replace(/"[^"]*"/g, "");
    sep = [",", ";", "\t", "|"].reduce((a, b) => (line.split(b).length > line.split(a).length ? b : a));
  }
  const rows = [];
  let row = [], field = "", quoted = false, was = false;
  const end = () => { row.push(field === "" && !was ? null : field); field = ""; was = false; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (c === '"' && field === "") { quoted = true; was = true; } else if (c === sep) end();
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      end();
      if (row.length > 1 || row[0] !== null) rows.push(row);
      row = [];
    } else field += c;
  }
  if (quoted) throw fail("The CSV file has a quote with no end.");
  if (field !== "" || was || row.length) { end(); rows.push(row); }
  return { rows, sep };
}
