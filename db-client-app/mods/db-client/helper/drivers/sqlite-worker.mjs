// 1 SQLite database in its own process: a long query does not stop the helper. To cancel, the helper ends the
// process, because SQLite in Node has no other way to stop a query. SQLite then rolls back from its journal.

import { DatabaseSync, backup } from "node:sqlite";
import { cell } from "../values.mjs";
import { split } from "../../sql-text.js";

const DIALECT = { brackets: true, backticks: true, nestedComments: false };
const [file, mode] = process.argv.slice(2);
let db;
try {
  db = new DatabaseSync(file, { readOnly: mode === "ro", timeout: 5000 });
  db.exec(mode === "ro" ? "SELECT count(*) FROM sqlite_master" : "PRAGMA foreign_keys = ON; SELECT count(*) FROM sqlite_master");
} catch (e) { process.send({ error: e.message, fatal: true }, () => process.exit(1)); }

function run(sql, maxRows) {
  const out = { sets: [], messages: [], affected: [] };
  for (const { text } of split(sql, DIALECT)) {
    try {
      const s = db.prepare(text), columns = s.columns();
      s.setReadBigInts(true);
      if (columns.length) {
        s.setReturnArrays(true);
        const set = { columns: columns.map((c) => ({ name: c.name, type: (c.type ?? "").toLowerCase() })), rows: [], truncated: false };
        out.sets.push(set);
        for (const row of s.iterate()) {
          if (set.rows.length >= maxRows) { set.truncated = true; break; }
          set.rows.push(row.map((v) => cell(v)));
        }
      } else {
        const r = s.run();
        if (/^\s*(insert|update|delete|replace|with)\b/i.test(text.replace(/^(\s|--.*\n|\/\*[\s\S]*?\*\/)+/, ""))) out.affected.push(Number(r.changes));
      }
    } catch (e) { e.partial = out; throw e; }
  }
  return out;
}

process.on("disconnect", () => process.exit());
process.on("message", async ({ id, sql, maxRows, backupTo, close }) => {
  try {
    if (close) { db.close(); process.exit(); return; }
    const result = backupTo ? await backup(db, backupTo) : run(sql, maxRows);
    process.send({ id, result, tx: db.isTransaction });
  } catch (e) {
    process.send({ id, error: e.message, partial: e.partial, tx: db.isTransaction });
  }
});
if (db) process.send({ ready: true });
