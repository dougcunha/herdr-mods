// What an object uses, and what uses it. The drivers give the links; the text of a routine gives the ones that the
// catalog of the database does not have.

import { tablesOf } from "../complete.js";
import { tokens } from "../sql-text.js";

/** list: [{ key, object }]. links: [[key of the user, key of the used]]. Gives { uses, usedBy } of `key`. */
export function around(list, links, key) {
  const of = new Map(list.map((x) => [x.key, x.object])), uses = new Map(), usedBy = new Map();
  for (const [from, to] of links) {
    if (from === to) continue;
    if (from === key && of.has(to)) uses.set(to, of.get(to));
    if (to === key && of.has(from)) usedBy.set(from, of.get(from));
  }
  const sorted = (m) => [...m.values()].sort((a, b) => `${a.schema}.${a.name}`.localeCompare(`${b.schema}.${b.name}`));
  return { uses: sorted(uses), usedBy: sorted(usedBy) };
}

/** Finds an object by its name. A name with no schema is in `home`, in the default schema, or in the only schema that has it. */
export function finder(list, dialect) {
  const low = (s) => String(s ?? "").toLowerCase(), byName = new Map();
  for (const x of list) { const k = low(x.object.name); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(x); }
  return (schema, name, home, kinds) => {
    const all = (byName.get(low(name)) ?? []).filter((x) => !kinds || kinds.includes(x.object.kind));
    if (schema) return all.filter((x) => low(x.object.schema) === low(schema));
    for (const s of [home, dialect.defaultSchema]) { const r = all.filter((x) => low(x.object.schema) === low(s)); if (r.length) return r; }
    return new Set(all.map((x) => x.object.schema)).size === 1 ? all : [];
  };
}

/** The keys of the objects that `sql` names: tables after FROM, JOIN, INTO and UPDATE, and calls of routines. */
export function mentions(sql, find, home, dialect) {
  const toks = tokens(sql, dialect).filter((t) => t.type !== "comment"), out = new Set();
  const plain = (t) => (t.type === "ident" ? t.text.slice(1, -1) : t.text);
  for (const x of tablesOf(toks)) for (const r of find(x.schema, x.name, home, ["table", "view", "materialized view", "function"])) out.add(r.key);
  for (let i = 0; i < toks.length - 1; i++) {
    if (toks[i + 1].text !== "(" || !["word", "ident"].includes(toks[i].type)) continue;
    const schema = toks[i - 1]?.text === "." && toks[i - 2] ? plain(toks[i - 2]) : null;
    for (const r of find(schema, plain(toks[i]), home, ["function", "procedure"])) out.add(r.key);
  }
  return [...out];
}

/** The lines of `text` that have `what`: [{ line, text }], 3 at most. */
export function hits(text, what) {
  const low = what.toLowerCase(), out = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) if (line.toLowerCase().includes(low)) { out.push({ line: i + 1, text: line.trim().slice(0, 200) }); if (out.length === 3) break; }
  return out;
}
