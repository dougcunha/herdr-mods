// The suggestions of the SQL editor. No imports of Herdr, so the tests run it in Node.

import { quoteName, statementAt, tokens } from "./sql-text.js";

const KEYWORDS = ["SELECT", "FROM", "WHERE", "GROUP BY", "ORDER BY", "HAVING", "INNER JOIN", "LEFT JOIN", "RIGHT JOIN", "FULL JOIN", "CROSS JOIN", "JOIN", "ON", "AS", "AND", "OR", "NOT", "IN", "EXISTS", "BETWEEN", "LIKE",
  "IS NULL", "IS NOT NULL", "NULL", "DISTINCT", "UNION", "UNION ALL", "EXCEPT", "INTERSECT", "CASE", "WHEN", "THEN", "ELSE", "END", "WITH", "INSERT INTO", "VALUES", "UPDATE", "SET", "DELETE FROM", "CREATE TABLE",
  "CREATE INDEX", "CREATE VIEW", "ALTER TABLE", "DROP TABLE", "ADD", "COLUMN", "CONSTRAINT", "PRIMARY KEY", "FOREIGN KEY", "REFERENCES", "DEFAULT", "UNIQUE", "CHECK", "BEGIN", "COMMIT", "ROLLBACK", "ASC", "DESC", "OVER", "PARTITION BY"];
const FUNCTIONS = ["COUNT", "SUM", "AVG", "MIN", "MAX", "COALESCE", "CAST", "NULLIF", "UPPER", "LOWER", "TRIM", "SUBSTRING", "REPLACE", "ROUND", "ABS", "CONCAT", "ROW_NUMBER", "RANK", "LAG", "LEAD"];
const TABLE_WORDS = new Set(["FROM", "JOIN", "INTO", "UPDATE", "TABLE", "TRUNCATE", "REFERENCES"]);
const RESERVED = new Set([...KEYWORDS.flatMap((k) => k.split(" ")), "TABLE", "INDEX", "VIEW", "USER", "KEY", "LEFT", "RIGHT", "INNER", "FULL", "CROSS", "OUTER", "LIMIT", "OFFSET", "FETCH", "TOP", "USING", "RETURNING", "OUTPUT"]);

const plain = (t) => (t.type === "ident" ? t.text.slice(1, t.open ? undefined : -1) : t.text);
const isName = (t) => t && (t.type === "ident" || (t.type === "word" && !RESERVED.has(t.text.toUpperCase())));
/** The name as the person can write it: quoted only when it must be. */
export const nameText = (name, d) => ((d.lower ? /^[a-z_][a-z0-9_$]*$/ : /^[\p{L}_][\p{L}\p{N}_$#]*$/u).test(name) && !RESERVED.has(name.toUpperCase()) ? name : quoteName(name, d));

/** The tables that a statement uses: [{ schema, name, alias }]. */
export function tablesOf(toks) {
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i].type === "word" ? toks[i].text.toUpperCase() : "";
    if (!["FROM", "JOIN", "INTO", "UPDATE"].includes(w)) continue;
    let j = i + 1;
    for (;;) {
      if (!isName(toks[j])) break;
      const path = [plain(toks[j++])];
      while (toks[j]?.text === "." && isName(toks[j + 1])) { path.push(plain(toks[j + 1])); j += 2; }
      if (toks[j]?.type === "word" && toks[j].text.toUpperCase() === "AS") j++;
      const alias = isName(toks[j]) ? plain(toks[j++]) : null;
      out.push({ schema: path.length > 1 ? path.at(-2) : null, name: path.at(-1), alias });
      if (toks[j]?.text !== ",") break;
      j++;
    }
  }
  return out;
}

/**
 * The suggestions at `offset`: { from, to, items: [{ text, label, kind, detail }] }, or null.
 * columns: [{ schema, table, name, type }] of the database. objects: [{ kind, schema, name }]. force: also with no letters.
 */
export function suggest({ sql, offset, dialect: d = {}, columns = [], objects = [], force = false, limit = 24 }) {
  const all = tokens(sql, d), here = all.find((t) => t.start < offset && t.end >= offset);
  if (here && (here.type === "string" || here.type === "number" || (here.type === "comment" && (here.open || here.end > offset || here.text.startsWith("--"))))) return null;
  const typed = here && (here.type === "word" || (here.type === "ident" && (here.open || here.end > offset))) ? here : null;
  const from = typed?.start ?? offset, prefix = typed ? sql.slice(typed.type === "ident" ? from + 1 : from, offset) : "";
  const part = statementAt(sql, offset, d), toks = all.filter((t) => t.type !== "comment" && part && t.start >= part.start && t.end <= part.end);
  const before = all.filter((t) => t.type !== "comment" && t.end <= from), last = before.at(-1), word = last?.type === "word" ? last.text.toUpperCase() : "";
  const used = tablesOf(toks), same = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase(), items = [], seen = new Set();
  const low = prefix.toLowerCase();
  const add = (text, kind, detail, rank, label = text) => {
    const l = label.toLowerCase(), hit = !low ? 0 : l.startsWith(low) ? 0 : l.split(/[_ ]/).some((x) => x.startsWith(low)) ? 1 : low.length > 1 && l.includes(low) ? 2 : -1;
    if (hit < 0 || (l === low && kind === "keyword") || seen.has(`${kind === "column" ? "c" : "x"}|${text}`)) return;
    seen.add(`${kind === "column" ? "c" : "x"}|${text}`);
    items.push({ text, label, kind, detail: detail ?? "", rank: hit * 10 + rank });
  };
  const columnsOf = (ref, rank) => { for (const c of columns) if (same(c.table, ref.name) && (!ref.schema || same(c.schema, ref.schema))) add(nameText(c.name, d), "column", c.type, rank, c.name); };
  const addTables = (rank, schema = null) => {
    for (const o of objects) {
      if (!["table", "view", "materialized view", "synonym"].includes(o.kind) && !(o.kind === "function" && rank > 3)) continue;
      if (schema !== null && !same(o.schema, schema)) continue;
      const path = schema === null && o.schema && !same(o.schema, d.defaultSchema) ? `${nameText(o.schema, d)}.` : "";
      add(path + nameText(o.name, d), o.kind, schema === null ? o.schema : "", rank, o.name);
    }
  };

  if (last?.text === "." && last.end === from) {
    const owner = before.at(-2);
    if (!owner || !["word", "ident"].includes(owner.type)) return null;
    const name = plain(owner), refs = used.filter((x) => same(x.alias, name) || (!x.alias && same(x.name, name)));
    for (const r of refs) columnsOf(r, 0);
    if (!items.length) addTables(0, name);
    if (!items.length) columnsOf({ name }, 1);
  } else {
    if (!prefix && !force && !(TABLE_WORDS.has(word) && offset > last.end)) return null;
    if (TABLE_WORDS.has(word)) { addTables(0); for (const s of new Set(objects.map((o) => o.schema).filter(Boolean))) add(nameText(s, d), "schema", "", 1, s); } else {
      for (const r of used) { columnsOf(r, 0); if (r.alias) add(nameText(r.alias, d), "alias", r.name, 1, r.alias); }
      for (const k of [...KEYWORDS, ...(d.keywords ?? [])]) add(k, "keyword", "", 2);
      for (const f of [...FUNCTIONS, ...(d.functions ?? [])]) add(f, "function", "", 3);
      if (prefix) addTables(4);
    }
  }
  if (!items.length || (items.length === 1 && items[0].text === sql.slice(from, offset))) return null;
  items.sort((a, b) => a.rank - b.rank || (a.kind === "column" && b.kind === "column" ? 0 : a.label.length - b.label.length || (a.label < b.label ? -1 : 1)));
  return { from, to: offset, items: items.slice(0, limit) };
}
