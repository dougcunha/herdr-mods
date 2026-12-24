// An example of a driver plugin for the Database mod: an empty SQLite database in memory.
// The README of db-client-app describes each part of the contract.

import { DatabaseSync } from "node:sqlite";

const cell = (v) => (typeof v === "bigint" ? (Number.isSafeInteger(Number(v)) ? Number(v) : String(v)) : v instanceof Uint8Array ? `0x${Buffer.from(v).toString("hex")}` : v);
const names = async (s, sql) => (await s.run(sql)).sets[0]?.rows ?? [];

export default {
  contract: 1,
  id: "memory",
  name: "SQLite in memory",
  packages: {},
  dialect: { batch: ";", quote: ['"', '"'], paging: "limit", defaultSchema: "", tx: { begin: "BEGIN", commit: "COMMIT", rollback: "ROLLBACK" }, keywords: [], functions: [] },
  features: {},
  fields: [{ id: "label", label: "Label", type: "text", default: "memory" }],

  async connect() {
    const db = new DatabaseSync(":memory:");
    return {
      async run(sql, { maxRows = 1000 } = {}) {
        const s = db.prepare(sql), columns = s.columns();
        s.setReadBigInts(true);
        if (!columns.length) return { sets: [], messages: [], affected: [Number(s.run().changes)] };
        s.setReturnArrays(true);
        const rows = s.all().map((r) => r.map(cell));
        return { sets: [{ columns: columns.map((c) => ({ name: c.name, type: "" })), rows: rows.slice(0, maxRows), truncated: rows.length > maxRows }], messages: [], affected: [] };
      },
      cancel() {},
      close: async () => db.close(),
      transaction: async () => db.isTransaction,
    };
  },
  databases: async () => [{ name: "memory" }],
  objects: async (s) => (await names(s, "SELECT type, name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name")).map(([kind, name]) => ({ kind, schema: "", name })),
  columns: async (s) => (await names(s, "SELECT m.name, p.name, p.type FROM sqlite_master m JOIN pragma_table_info(m.name) p ORDER BY 1, p.cid")).map(([table, name, type]) => ({ schema: "", table, name, type })),
  table: async (s, { name }) => ({
    columns: (await names(s, `SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info('${name.replace(/'/g, "''")}')`)).map(([n, type, notnull, def, pk]) => ({ name: n, type, nullable: !notnull, default: def, pk: pk > 0 })),
    indexes: [], keys: [], triggers: [],
  }),
  source: async (s, { name }) => (await names(s, `SELECT sql FROM sqlite_master WHERE name = '${name.replace(/'/g, "''")}'`))[0]?.[0] ?? "",
};
