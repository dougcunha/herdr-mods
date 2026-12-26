// Needs a local SQL Server with the Windows login: DB_CLIENT_MSSQL=localhost. It makes and drops 1 test database.
// DB_CLIENT_MSSQL_WAY=tedious is not possible with the Windows login, so the tedious way has its own run (see README).
import test from "node:test";
import assert from "node:assert/strict";
import driver from "../mods/db-client/helper/drivers/sqlserver.mjs";
import { quoteName } from "../mods/db-client/sql-text.js";
import { checkCancel, checkDriver, checkScripts, checkSources, first, load, packages, TEST_DB } from "./suite.mjs";

const address = process.env.DB_CLIENT_MSSQL, q = (n) => quoteName(n, driver.dialect);
const open = (database) => driver.connect({ address, login: "windows", database, timeout: 5 }, { load });

test("SQL Server", { skip: !address || !packages, timeout: 60_000 }, async (t) => {
  const admin = await open("master");
  for (const sql of driver.createSql(TEST_DB, q)) await admin.run(sql);
  let s = null, name = TEST_DB;
  try {
    s = await open(name);
    await checkDriver(t, driver, s, { schema: "dbo", ddl: [
      "CREATE TABLE parent(id int IDENTITY PRIMARY KEY, name nvarchar(50) NOT NULL DEFAULT 'x')",
      "CREATE TABLE child(id int NOT NULL PRIMARY KEY, parent_id int NULL REFERENCES parent(id) ON DELETE CASCADE, [odd ]]\"name] nvarchar(20) NULL)",
      "CREATE INDEX ix_child ON child(parent_id)", "CREATE VIEW v_child AS SELECT id, parent_id FROM child", "CREATE TRIGGER tr_child ON child AFTER INSERT AS RETURN",
      "SET NOCOUNT ON; INSERT parent(name) VALUES('a'); INSERT child VALUES(1,1,'it''s'),(2,1,NULL); SET NOCOUNT OFF"] });
    await t.test("schemas, also an empty one", async () => {
      await s.run("CREATE SCHEMA [empty one]");
      assert.deepEqual(await driver.schemas(s), ["dbo", "empty one"]);
    });
    await t.test("triggers, sequences, types and synonyms", async () => {
      for (const sql of ["CREATE SEQUENCE sq AS decimal(18,0) START WITH 5 INCREMENT BY 2 CACHE 10", "CREATE TYPE [empty one].code FROM nvarchar(20) NOT NULL", "CREATE SYNONYM syn FOR dbo.parent",
        "CREATE TYPE lines AS TABLE (id int NOT NULL PRIMARY KEY, [a ]] b] decimal(9,2) NULL DEFAULT 1, n int CHECK (n > 0), INDEX ix_n (n DESC))"]) await s.run(sql);
      await checkSources(driver, s, [["trigger", "tr_child", "child"], ["sequence", "sq"], ["type", "code"], ["synonym", "syn", "[dbo].[parent]"], ["type", "lines", "table type"]]);
    });
    await t.test("parameters, links and the search in the source", async () => {
      for (const sql of ["CREATE PROCEDURE p_child @id int, @name [empty one].code = N'x', @total decimal(9,2) OUTPUT AS SELECT @total = count(*) FROM child WHERE id = @id", "CREATE FUNCTION f_rows(@id int) RETURNS TABLE AS RETURN SELECT * FROM dbo.v_child WHERE id = @id",
        "CREATE FUNCTION f_one(@id int) RETURNS int AS BEGIN RETURN @id END", "CREATE PROCEDURE p_far AS SELECT * FROM otherdb.dbo.things; EXEC p_child 1, N'a', NULL"]) await s.run(sql);
      const p = (await driver.objects(s)).find((o) => o.name === "p_child");
      assert.deepEqual(await driver.parameters(s, p), [{ name: "@id", type: "int", mode: "in" }, { name: "@name", type: "[empty one].[code]", mode: "in" }, { name: "@total", type: "decimal(9,2)", mode: "out" }]);
      const links = async (kind, name) => { const o = (await driver.objects(s)).find((x) => x.kind === kind && x.name === name), r = await driver.dependencies(s, o); return [r.usedBy, r.uses].map((l) => l.map((x) => x.name)); };
      assert.deepEqual(await links("table", "child"), [["p_child", "tr_child", "v_child"], ["parent"]]);
      assert.deepEqual(await links("procedure", "p_far"), [[], ["p_child", "things"]]);
      assert.deepEqual((await links("table", "parent"))[0], ["child", "syn"]);
      assert.deepEqual((await driver.searchSource(s, "FROM CHILD")).map((x) => x.object.name), ["p_child", "v_child"]);
    });
    await t.test("the scripts of the menus", async () => {
      const seen = await checkScripts(driver, s, { may: [[/^(insert|upsert) /, /NULL/], [/^move /, /new_schema/], [/^new-key /, /./], [/^new-trigger child/, /tr_child/], [/^column-(drop|type|null) /, /./], [/^(truncate|drop) parent/, /FOREIGN KEY/], [/^index-constraint PK__parent/, /./], [/^drop code/, /./], [/^schema-drop dbo/, /dbo/], [/^execute p_far/, /otherdb/]] });
      assert.ok(["execute", "modify", "disable", "enable", "rename", "restart", "index-drop", "key-drop", "new table", "new schema"].every((x) => seen.has(x)));
    });
    await t.test("snapshots", async () => {
      const snap = `${name}_ss`, count = async () => Number(first(await s.run("SELECT count(*) FROM child"))[0]);
      try {
        await driver.createSnapshot(admin, { database: name, name: snap });
        assert.equal((await driver.databases(admin)).find((d) => d.name === snap).snapshotOf, name);
        await driver.createSnapshot(admin, { database: name, name: `${snap}2` });
        await assert.rejects(driver.restoreSnapshot(admin, { database: name, snapshot: snap }), /other snapshots/);
        for (const sql of driver.dropSql(`${snap}2`, q, false)) await admin.run(sql);
        await s.run("DELETE FROM child");
        assert.equal(await count(), 0);
        await s.close();
        await driver.restoreSnapshot(admin, { database: name, snapshot: snap });
        s = await open(name);
        assert.equal(await count(), 2);
        assert.equal(first(await admin.run(`SELECT user_access_desc FROM sys.databases WHERE name = '${name}'`))[0], "MULTI_USER");
      } finally { for (const n of [snap, `${snap}2`]) await admin.run(`IF DB_ID('${n}') IS NOT NULL DROP DATABASE [${n}]`); }
    });
    await t.test("exact values", async () => {
      const r = await s.run(`SELECT CAST(9007199254740993 AS bigint), CAST(1.10 AS decimal(9,2)), CAST('2024-01-02 03:04:05.1234567' AS datetime2), CAST('2024-01-02' AS date), CAST('03:04:05' AS time(0)), 0x01FF, CAST(1 AS bit), CAST(NULL AS int), REPLICATE(CAST('x' AS varchar(max)), 9000)`);
      const row = first(r);
      assert.equal(row[8].length, 9000);
      assert.deepEqual(row.slice(0, 8), ["9007199254740993", "1.10", "2024-01-02 03:04:05.1234567", "2024-01-02", "03:04:05", "0x01ff", true, null]);
    });
    await t.test("messages, line numbers and partial results", async () => {
      const r = await s.run("PRINT 'hi'; SELECT 1 a; SELECT 2 b");
      assert.deepEqual(r.messages.map((m) => m.text), ["hi"]);
      assert.equal(r.sets.length, 2);
      await assert.rejects(s.run("SELECT 1 a;\nSELECT 1/0"), (e) => e.line === 2 && e.partial.sets.length >= 1);
    });
    await t.test("cancel", () => checkCancel(s, "WAITFOR DELAY '00:00:20'"));
    await t.test("rename with an open session", async () => {
      assert.equal(await driver.sessions(admin, name), 1);
      const to = `${name}_b`;
      for (const sql of driver.renameSql(name, to, q, true)) await admin.run(sql);
      name = to;
      assert.ok((await driver.databases(admin)).some((d) => d.name === to));
    });
    await t.test("backup and restore", async () => {
      const { folder } = await driver.backupInfo(admin), file = `${folder}\\${name}.bak`;
      await driver.backup(admin, { database: name, file });
      try { await driver.restore(admin, { database: `${name}_r`, file }); assert.ok((await driver.databases(admin)).some((d) => d.name === `${name}_r`)); } finally {
        await admin.run(`IF DB_ID('${name}_r') IS NOT NULL DROP DATABASE [${name}_r]; EXEC master.dbo.xp_delete_file 0, N'${file}'`).catch((e) => t.diagnostic(`cleanup: ${e.message}`));
      }
    });
  } finally {
    await s?.close();
    for (const sql of driver.dropSql(name, q, true)) await admin.run(sql);
    await admin.close();
  }
});
test("tedious reaches the server, and a login that fails says so", { skip: !address || !packages, timeout: 20_000 }, () =>
  assert.rejects(driver.connect({ address, login: "sql", user: "no_such_user_herdr", password: "x", timeout: 5 }, { load: (n) => { if (n === "msnodesqlv8") throw Object.assign(new Error("no"), { code: "NO_PACKAGE" }); return load(n); } }), (e) => e.code === "LOGIN" && /no_such_user_herdr/.test(e.message)));
test("a login that fails says so", { skip: !address || !packages, timeout: 20_000 }, () =>
  assert.rejects(driver.connect({ address, login: "sql", user: "no_such_user_herdr", password: "x;y}z", timeout: 5 }, { load }), (e) => e.code === "LOGIN"));
