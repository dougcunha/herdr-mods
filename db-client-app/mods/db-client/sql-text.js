// Reads SQL text without running it: tokens, statements, dangerous and writing statements.
// This file has no imports: the mod (in Herdr) and the helper (in Node) both read it.
//
// Dialect keys used here: batch ("go": the batches end at a GO line; else ";"), brackets (true: [name]),
// backticks (true: `name`), dollarQuotes (true: $tag$ … $tag$), hashComments (true: # …).

const WORD = /[\p{L}_@#][\p{L}\p{N}_@#$]*/uy;
const NUMBER = /\d+(\.\d+)?/y;

/** The tokens of `sql`: { type: "comment" | "string" | "ident" | "word" | "number" | "punct", start, end, text, open? }.
 *  `open` marks a comment, string or name that has no end. White space gives no token. */
export function tokens(sql, dialect = {}) {
  const out = [], n = sql.length;
  let i = 0;
  const push = (type, end, open = false) => { out.push({ type, start: i, end, text: sql.slice(i, end), ...(open && { open }) }); i = end; };
  const until = (type, close, doubled) => {
    let j = i + 1;
    for (;;) {
      j = sql.indexOf(close, j);
      if (j < 0) return push(type, n, true);
      if (doubled && sql[j + 1] === close) { j += 2; continue; }
      return push(type, j + 1);
    }
  };
  while (i < n) {
    const c = sql[i], two = sql.slice(i, i + 2);
    if (/\s/.test(c)) { i++; continue; }
    if (two === "--" || (c === "#" && dialect.hashComments)) { const e = sql.indexOf("\n", i); push("comment", e < 0 ? n : e, e < 0); continue; }
    if (two === "/*") {
      let depth = 1, j = i + 2;
      while (j < n && depth) {
        if (sql.startsWith("*/", j)) { depth--; j += 2; }
        else if (dialect.nestedComments !== false && sql.startsWith("/*", j)) { depth++; j += 2; }
        else j++;
      }
      push("comment", j, depth > 0);
      continue;
    }
    if (c === "'") {
      // E'…' of PostgreSQL has backslash escapes.
      const prev = out.at(-1);
      if (dialect.dollarQuotes && prev?.type === "word" && prev.end === i && /^e$/i.test(prev.text)) {
        let j = i + 1;
        while (j < n && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "\\" || sql[j] === "'" ? 2 : 1;
        push("string", Math.min(n, j + 1), j >= n);
      } else until("string", "'", true);
      continue;
    }
    if (c === '"') { until("ident", '"', true); continue; }
    if (c === "[" && dialect.brackets) { until("ident", "]", true); continue; }
    if (c === "`" && dialect.backticks) { until("ident", "`", true); continue; }
    if (c === "$" && dialect.dollarQuotes) {
      const tag = /^\$[\p{L}_]?[\p{L}\p{N}_]*\$/u.exec(sql.slice(i, i + 80))?.[0];
      if (tag) { const e = sql.indexOf(tag, i + tag.length); push("string", e < 0 ? n : e + tag.length, e < 0); continue; }
    }
    WORD.lastIndex = NUMBER.lastIndex = i;
    if (WORD.test(sql)) { push("word", WORD.lastIndex); continue; }
    if (NUMBER.test(sql)) { push("number", NUMBER.lastIndex); continue; }
    push("punct", i + 1);
  }
  return out;
}

const up = (t) => (t?.type === "word" ? t.text.toUpperCase() : "");

/** The text ranges that end at `;`. A CREATE … BEGIN … END body (a trigger, a routine) stays whole. */
function bySemicolon(sql, toks, from, to) {
  const out = [];
  let start = from, body = 0, create = false, first = true;
  const add = (end, last) => {
    const inside = toks.filter((t) => t.start >= start && t.end <= end && t.type !== "comment" && t.text !== ";");
    if (inside.length) out.push({ start: inside[0].start, end: last ? inside.at(-1).end : end });
    start = end; body = 0; create = false; first = true;
  };
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.start < from || t.end > to || t.type === "comment") continue;
    const w = up(t);
    if (first) { create = w === "CREATE" || w === "ALTER"; first = false; }
    if (create && w === "BEGIN") body++;
    else if (create && body && w === "CASE") body++;
    else if (create && body && w === "END") body--;
    if (t.text === ";" && t.type === "punct" && !body) add(t.end, false);
  }
  add(to, true);
  return out.map((r) => ({ ...r, text: sql.slice(r.start, r.end) }));
}

/** The GO batches: { start, end, text, count }. A GO line can have a count. */
function byGo(sql, toks) {
  const out = [];
  let start = 0;
  const add = (end, count) => {
    const inside = toks.filter((t) => t.start >= start && t.end <= end && t.type !== "comment");
    if (inside.length) out.push({ start: inside[0].start, end: inside.at(-1).end, text: sql.slice(inside[0].start, inside.at(-1).end), count });
  };
  for (const t of toks) {
    if (up(t) !== "GO") continue;
    const ls = sql.lastIndexOf("\n", t.start - 1) + 1, le = sql.indexOf("\n", t.end), line = sql.slice(ls, le < 0 ? sql.length : le);
    const m = /^\s*GO(?:\s+(\d+))?\s*(?:--.*)?$/i.exec(line);
    if (!m) continue;
    add(ls, m[1] ? Number(m[1]) : 1);
    start = le < 0 ? sql.length : le;
  }
  add(sql.length, 1);
  return out;
}

/** What the server gets, 1 item for each call: GO batches, or statements that end at `;`. */
export function split(sql, dialect = {}) {
  const toks = tokens(sql, dialect);
  return dialect.batch === "go" ? byGo(sql, toks) : bySemicolon(sql, toks, 0, sql.length).map((s) => ({ ...s, count: 1 }));
}

/** True for a batch that makes or changes a routine, a trigger or a view: in SQL Server it has the whole batch. */
function isModule(toks, b) {
  const [a, ...rest] = toks.filter((t) => t.start >= b.start && t.end <= b.end && t.type !== "comment").slice(0, 5).map(up);
  return (a === "CREATE" || a === "ALTER") && /^(PROC|PROCEDURE|FUNCTION|TRIGGER|VIEW)$/.test(rest[0] === "OR" ? rest[2] : rest[0]);
}

/** The statement at `offset`: between two `;` (and two GO lines). Just after a `;` it is the one before it. */
export function statementAt(sql, offset, dialect = {}) {
  const toks = tokens(sql, dialect);
  const parts = dialect.batch === "go" ? byGo(sql, toks).flatMap((b) => (isModule(toks, b) ? [b] : bySemicolon(sql, toks, b.start, b.end))) : bySemicolon(sql, toks, 0, sql.length);
  if (!parts.length) return null;
  return parts.find((p) => offset >= p.start && offset <= p.end)
    ?? parts.findLast((p) => p.end <= offset && !sql.slice(p.end, offset).includes("\n"))
    ?? parts.find((p) => p.start >= offset) ?? parts.at(-1);
}

const STARTERS = new Set(["SELECT", "INSERT", "UPDATE", "DELETE", "MERGE", "CREATE", "ALTER", "DROP", "TRUNCATE", "EXEC", "EXECUTE", "DECLARE", "IF", "BEGIN", "END", "PRINT", "USE", "GO", "RETURN", "WHILE"]);
// The words before UPDATE or DELETE that make it a part of an other statement.
const PART = new Set(["ON", "FOR", "AFTER", "BEFORE", "OF", "OR", "THEN", "DO", "INSTEAD", "GRANT", "REVOKE", "DENY", "KEY", "NO", ","]);

/** The dangerous statements: [{ kind, text }]. kind: "drop", "truncate", "delete-all", "update-all", "drop-database". */
export function dangers(sql, dialect = {}) {
  const toks = tokens(sql, dialect).filter((t) => t.type !== "comment"), out = [];
  const add = (kind, t, k) => {
    let last = k;
    while (last < k + 5 && toks[last + 1] && toks[last + 1].text !== ";") last++;
    out.push({ kind, text: sql.slice(t.start, toks[last].end).replace(/\s+/g, " ").slice(0, 90) });
  };
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], w = up(t), before = toks[k - 1], prev = up(before) || before?.text;
    if (prev === "." || prev === "AS") continue;
    if (w === "DROP" && toks[k + 1]?.type === "word" && !["IDENTITY", "NOT", "DEFAULT", "EXPRESSION"].includes(up(toks[k + 1]))) add(up(toks[k + 1]) === "DATABASE" ? "drop-database" : "drop", t, k);
    else if (w === "TRUNCATE" && toks[k + 1]?.text !== "(") add("truncate", t, k);
    else if ((w === "DELETE" || w === "UPDATE") && !PART.has(prev) && toks[k + 1] && !["(", ",", ")", "="].includes(toks[k + 1].text) && up(toks[k + 1]) !== "STATISTICS") {
      let depth = 0, where = false;
      for (let j = k + 1; j < toks.length; j++) {
        const x = toks[j];
        if (x.text === "(") depth++;
        else if (x.text === ")") { if (--depth < 0) break; }
        else if (depth) continue;
        else if (x.text === ";" || STARTERS.has(up(x))) break;
        else if (up(x) === "WHERE") { where = true; break; }
      }
      if (!where) add(w === "DELETE" ? "delete-all" : "update-all", t, k);
    }
  }
  return out;
}

const WRITES = new Set(["INSERT", "UPDATE", "DELETE", "MERGE", "CREATE", "ALTER", "DROP", "TRUNCATE", "EXEC", "EXECUTE", "CALL", "GRANT", "REVOKE", "DENY", "INTO",
  "VACUUM", "REINDEX", "ATTACH", "DETACH", "BACKUP", "RESTORE", "DBCC", "BULK", "SHUTDOWN"]);
const WRITES_FIRST = new Set(["REPLACE", "COPY", "DO", "LOCK", "KILL", "COMMENT", "REFRESH", "ANALYZE", "RECONFIGURE", "CLUSTER", "RESET", "IMPORT", "DISABLE", "ENABLE"]);

/** True when the text can change data, objects or the read-only setting. Used for a read-only connection. */
export function writes(sql, dialect = {}) {
  let first = true;
  const toks = tokens(sql, dialect).filter((t) => t.type !== "comment");
  for (let k = 0; k < toks.length; k++) {
    const w = up(toks[k]);
    if (toks[k].text === ";") { first = true; continue; }
    const name = toks[k - 1]?.text === "." || up(toks[k - 1]) === "AS" || toks[k + 1]?.text === "(";
    if (w && !name && WRITES.has(w)) return true;
    if (first && WRITES_FIRST.has(w)) return true;
    if (first && (w === "SET" || w === "BEGIN" || w === "START") && toks.slice(k + 1, k + 8).some((t) => /read_only|session|^write$/i.test(t.text))) return true;
    if (first && w === "PRAGMA" && toks.slice(k, k + 6).some((t) => t.text === "=" || t.text === "(")) return true;
    first = false;
  }
  return false;
}

/** `name` quoted for the dialect. */
export const quoteName = (name, dialect = {}) => {
  const [a, b] = dialect.quote ?? ['"', '"'];
  return a + String(name).split(b).join(b + b) + b;
};
/** `schema.name`, quoted. An empty schema is left out. */
export const quotePath = (parts, dialect) => parts.filter(Boolean).map((p) => quoteName(p, dialect)).join(".");
/** The DROP of an object of the tree. `on`: the table of a trigger, for a database where the table owns the name. */
export const dropSql = ({ kind, schema, name, args, on }, dialect) => `DROP ${kind.toUpperCase()} ${on ? `${quoteName(name, dialect)} ON ${quotePath([schema, on], dialect)}` : quotePath([schema, name], dialect)}${args != null ? `(${args})` : ""}`;
