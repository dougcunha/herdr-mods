// The functions of the helper against each database that is available (see README.md, "Tests").
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApi } from "../mods/db-client/helper/api.mjs";
import { packages } from "./suite.mjs";

const pg = process.env.DB_CLIENT_PG ? new URL(process.env.DB_CLIENT_PG) : null, name = `herdr_dbclient_test_api_${process.pid}`;
const only = process.env.DB_CLIENT_ONLY;
const ENGINES = {
  sqlite: { on: true, schema: "", values: (dir) => ({ file: path.join(dir, "x.db") }) },
  sqlserver: { on: Boolean(process.env.DB_CLIENT_MSSQL && packages), schema: "dbo", values: () => ({ address: process.env.DB_CLIENT_MSSQL, login: "windows" }) },
  postgres: { on: Boolean(pg && packages), schema: "public", values: () => ({ host: pg.hostname, port: Number(pg.port), user: pg.username }), password: pg?.password },
};

for (const [driver, e] of Object.entries(ENGINES)) test(`API: ${driver}`, { skip: !e.on || (only && only !== driver), timeout: 60_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-db-api-"));
  if (packages) { fs.mkdirSync(path.join(dir, "packages")); fs.symlinkSync(path.join(packages, "node_modules"), path.join(dir, "packages/node_modules"), "junction"); }
  const helper = await createApi(dir), { api } = helper;
  let database = driver === "sqlite" ? "x.db" : name, connection = null;
  const until = async (fn, ok) => { for (let i = 0; i < 400; i++) { const r = await fn(); if (ok(r)) return r; await new Promise((x) => setTimeout(x, 50)); } throw new Error("timeout"); };
  const run = async (sql, more = {}) => { const { job } = await api["run.start"]({ tab: "a", connection, database, sql, confirmed: true, ...more }); return { job, ...(await until(() => api["run.poll"]({ job, wait: 500 }), (r) => r.state !== "running")) }; };
  const task = async ({ task: id }) => { const r = await until(() => api["task.get"]({ task: id }), (x) => x.state !== "running"); assert.equal(r.state, "done", r.error?.message); return r.result; };
  const code = (c) => (err) => err.code === c;
  try {
    if (driver === "sqlite") await api["db.createFile"]({ driver, file: path.join(dir, "x.db") });
    const c = await api["conn.save"]({ connection: { name: "T", driver, values: e.values(dir), secret: e.password ? "ask" : "none" } });
    connection = c.id;
    if (e.password) {
      await assert.rejects(api["tree.databases"]({ connection }), code("PASSWORD"));
      await api["conn.password"]({ id: connection, password: e.password });
    }
    assert.ok(!fs.readFileSync(path.join(dir, "connections.json"), "utf8").includes(e.password ?? "\0"));
    if (driver !== "sqlite") await api["db.create"]({ connection, name: database });
    assert.ok((await api["tree.databases"]({ connection })).some((d) => d.name === database));
    const object = { kind: "table", schema: e.schema, name: "people" }, at = { tab: "d", connection, database, object };

    await t.test("run, pages, sort and filter", async () => {
      const made = await run(`CREATE TABLE people(id int NOT NULL PRIMARY KEY, name varchar(50) NULL, score decimal(9,2) NULL);\nINSERT INTO people VALUES (1,'Ana',1.50),(2,'bob',10),(3,NULL,2);`);
      assert.equal(made.state, "done", made.error?.message);
      const r = await run("SELECT id, name, score FROM people ORDER BY id; SELECT 5 AS five");
      assert.deepEqual(r.sets.map((s) => s.count), [3, 1]);
      assert.equal((await api["run.arrange"]({ job: r.job, order: { column: 2, desc: true } })).count, 3);
      assert.deepEqual((await api["run.page"]({ job: r.job })).rows.map((x) => x[0]), [2, 3, 1]);
      await api["run.arrange"]({ job: r.job, filters: [{ column: 1, op: "contains", value: "B" }] });
      assert.deepEqual((await api["run.page"]({ job: r.job })).rows.map((x) => x[1]), ["bob"]);
      assert.equal((await api.export({ kind: "csv", connection, database, job: r.job })).count, 1);
    });
    await t.test("the schemas", async () => assert.deepEqual(await api["tree.schemas"]({ connection, database }), e.schema ? [e.schema] : []));
    await t.test("the statement at the cursor, and the place of an error", async () => {
      const sql = "SELECT 1 AS a;\nSELECT nope FROM people;";
      assert.equal((await run(sql, { at: 3 })).sets[0].columns[0].name, "a");
      const r = await run(sql, { at: 20 });
      assert.equal(r.state, "error");
      if (r.error.offset !== null) assert.equal(sql.lastIndexOf("\n", r.error.offset), 14);
    });
    await t.test("dangerous statements and a read-only connection", async () => {
      assert.throws(() => api["run.start"]({ tab: "a", connection, database, sql: "DELETE FROM people" }), (x) => x.code === "CONFIRM" && x.dangers[0].kind === "delete-all");
      await api["conn.save"]({ connection: { ...c, readOnly: true }, password: e.password });
      assert.throws(() => api["run.start"]({ tab: "a", connection, database, sql: "INSERT INTO people(id) VALUES(9)", confirmed: true }), code("READ_ONLY"));
      await assert.rejects(api["data.apply"]({ ...at, columns: [{ name: "id", type: "int", pk: true }], changes: [{ kind: "delete", key: { id: 1 } }] }), code("READ_ONLY"));
      await api["conn.save"]({ connection: c, password: e.password });
    });
    await t.test("manual commit", async () => {
      assert.equal((await run("UPDATE people SET name = 'x' WHERE id = 1", { autoCommit: false })).tx, true);
      assert.equal(api.status().transactions.length, 1);
      await api["tx.end"]({ tab: "a", commit: false });
      assert.equal(api.status().transactions.length, 0);
      const r = await run("SELECT name FROM people WHERE id = 1");
      assert.deepEqual((await api["run.page"]({ job: r.job })).rows, [["Ana"]]);
      await run("UPDATE people SET name = 'y' WHERE id = 1", { autoCommit: false });
      await api["tab.close"]({ tab: "a" });
      assert.equal((await api["data.count"]({ ...at, columns: [{ name: "name", type: "text" }], filters: [{ column: "name", op: "eq", value: "Ana" }] })).count, 1);
    });
    let cols;
    await t.test("table data and row edits", async () => {
      const p = await api["data.page"]({ ...at, limit: 2 });
      cols = p.columns;
      assert.deepEqual([p.rows.length, p.more, cols[0].pk], [2, true, true]);
      await api["data.apply"]({ ...at, columns: cols, changes: [{ kind: "update", key: { id: 1 }, values: { name: "D'Ávila", score: "3.25" } }, { kind: "insert", values: { id: 4, name: "new" } }, { kind: "delete", key: { id: 3 } }] });
      const q = await api["data.page"]({ ...at, where: "id <> 2" });
      assert.deepEqual(q.rows.map((r) => [r[0], r[1]]), [[1, "D'Ávila"], [4, "new"]]);
      await assert.rejects(api["data.apply"]({ ...at, columns: cols, changes: [{ kind: "delete", key: { id: 1 } }, { kind: "delete", key: { id: 99 } }] }), /No row changed in statement 2/);
      assert.equal((await api["data.count"]({ ...at, columns: cols })).count, 3);
      await assert.rejects(api["data.page"]({ ...at, where: "1=1; DROP TABLE people" }), /only a condition/);
    });
    await t.test("DDL makes the same table again", async () => {
      const { sql } = await api["tree.ddl"]({ connection, database, object });
      const r = await run(sql.replaceAll("people", "people2").replace(/(CONSTRAINT \W?)/g, "$1z"));
      assert.equal(r.state, "done", `${r.error?.message}\n${sql}`);
      const a = await api["tree.table"]({ connection, database, object }), b = await api["tree.table"]({ connection, database, object: { ...object, name: "people2" } });
      assert.deepEqual(b.columns, a.columns);
    });
    await t.test("search in all databases", async () => assert.ok((await api["tree.search"]({ connection, text: "PEOPLE2" })).found.some((o) => o.database === database)));
    await t.test("export and import a file", async () => {
      const file = path.join(dir, "out.csv");
      assert.equal((await api.export({ ...at, kind: "csv", columns: cols, file })).count, 3);
      await assert.rejects(api.export({ ...at, kind: "csv", columns: cols, file }), code("EXISTS"));
      const read = await api["import.read"]({ file });
      assert.deepEqual(read.header, ["id", "name", "score"]);
      assert.deepEqual(await task(api["import.start"]({ file, map: read.header, connection, database, object: { ...object, name: "people2" } })), { count: 3 });
      const second = api["import.start"]({ file, map: read.header, connection, database, object: { ...object, name: "people2" } });
      const again = await until(() => api["task.get"](second), (x) => x.state !== "running");
      assert.equal(again.state, "error");
      assert.equal((await api["data.count"]({ ...at, object: { ...object, name: "people2" }, columns: cols })).count, 3);
    });
    await t.test("a file of SQL", async () => {
      const file = path.join(dir, "s.sql");
      fs.writeFileSync(file, "\uFEFFSELECT 1 AS a;\nSELECT 2 AS b;");
      assert.equal((await run("", { file })).sets.length, 2);
    });
    if (driver === "postgres" && process.env.DB_CLIENT_PG_TOOLS) await t.test("backup and restore with pg_dump", async () => {
      await api["conn.save"]({ connection: { ...c, values: { ...c.values, tools: process.env.DB_CLIENT_PG_TOOLS } }, password: e.password });
      const file = path.join(dir, "b.dump"), count = (db) => api["data.count"]({ ...at, database: db, columns: cols });
      await task(api["backup.start"]({ connection, database, file }));
      assert.throws(() => api["backup.start"]({ connection, database, file }), code("EXISTS"));
      await task(api["backup.restore"]({ connection, database: `${database}_r`, file, create: true }));
      assert.equal((await count(`${database}_r`)).count, 3);
      await api["data.apply"]({ ...at, columns: cols, changes: [{ kind: "delete", key: { id: 1 } }] });
      assert.throws(() => api["backup.restore"]({ connection, database, file }), code("CONFIRM"));
      await task(api["backup.restore"]({ connection, database, file, confirm: true }));
      assert.equal((await count(database)).count, 3);
      await api["db.drop"]({ connection, name: `${database}_r`, force: true, confirm: true });
    });
    if (driver === "sqlite") await t.test("backup", async () => { await task(api["backup.start"]({ connection, database, file: path.join(dir, "b.db") })); assert.ok(fs.statSync(path.join(dir, "b.db")).size > 0); });
    await t.test("rename and drop", async () => {
      const to = driver === "sqlite" ? "y.db" : `${name}_b`;
      await api["db.rename"]({ connection, from: database, to, force: true });
      database = to;
      assert.ok((await api["tree.databases"]({ connection })).some((d) => d.name === to));
      await assert.rejects(api["db.drop"]({ connection, name: to }), code("CONFIRM"));
      await api["db.drop"]({ connection, name: to, force: true, confirm: true });
      database = null;
      if (driver !== "sqlite") assert.ok(!(await api["tree.databases"]({ connection })).some((d) => d.name === to));
      else assert.ok(!fs.existsSync(path.join(dir, "y.db")));
    });
    await t.test("history", () => { const h = api["history.list"]({ text: "people2" }); assert.ok(h.length && h[0].name === "T"); });
  } finally {
    if (database && connection && driver !== "sqlite") await api["db.drop"]({ connection, name: database, force: true, confirm: true }).catch((x) => t.diagnostic(x.message));
    await helper.close();
    if (packages) fs.rmSync(path.join(dir, "packages/node_modules"), { force: true });
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
