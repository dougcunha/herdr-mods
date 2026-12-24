// The parts of the helper that need no database.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { condition, editSql, format, literal, parseCsv, selectSql } from "../mods/db-client/helper/dml.mjs";
import { detect, looseJson, parseConnection } from "../mods/db-client/helper/detect.mjs";
import { promptOf, schemaText, sqlOf } from "../mods/db-client/helper/agent.mjs";
import { checkContract } from "../mods/db-client/helper/drivers.mjs";
import sqlserver from "../mods/db-client/helper/drivers/sqlserver.mjs";
import postgres from "../mods/db-client/helper/drivers/postgres.mjs";
import sqlite from "../mods/db-client/helper/drivers/sqlite.mjs";

const MS = sqlserver.dialect, PG = postgres.dialect, LITE = sqlite.dialect;
const columns = [{ name: "id", type: "int", pk: true }, { name: "na]me", type: "nvarchar(20)" }];

test("literal", () => {
  assert.equal(literal("it's", "text", PG), "'it''s'");
  assert.equal(literal("é", "nvarchar(5)", MS), "N'é'");
  assert.equal(literal("1); DROP TABLE x --", "int", MS), "N'1); DROP TABLE x --'");
  assert.equal(literal("12.50", "decimal(9,2)", MS), "12.50");
  assert.equal(literal("007", "varchar(3)", PG), "'007'");
  assert.deepEqual([literal(true, "bit", MS), literal("false", "boolean", PG), literal(null, "int", PG)], ["1", "FALSE", "NULL"]);
  assert.deepEqual([literal("0x01ff", "varbinary(2)", MS), literal("0x01ff", "bytea", PG), literal("0x01ff", "blob", LITE)], ["0x01ff", "'\\x01ff'::bytea", "x'01ff'"]);
});
test("select and filters", () => {
  const o = { schema: "dbo", name: "t", columns, limit: 10, offset: 20 };
  assert.equal(selectSql(o, MS), "SELECT * FROM [dbo].[t] ORDER BY [id] OFFSET 20 ROWS FETCH NEXT 10 ROWS ONLY");
  assert.equal(selectSql({ ...o, order: { column: "na]me", desc: true }, filters: [{ column: "id", op: "eq", value: 3 }], where: "1=1 -- x" }, PG), 'SELECT * FROM "dbo"."t" WHERE "id" = 3 AND (1=1 -- x\n) ORDER BY "na]me" DESC, "id" LIMIT 10 OFFSET 20');
  assert.match(condition({ column: "na]me", op: "contains", value: "50%_'" }, "text", MS), /LOWER\(CAST\(\[na\]\]me\] AS nvarchar\(max\)\)\) LIKE N'%50\\%\\_''%' ESCAPE '\\'/);
});
test("row edits need the key", () => {
  assert.deepEqual(editSql({ schema: "", name: "t", columns, changes: [{ kind: "update", key: { id: 1 }, values: { "na]me": null } }, { kind: "delete", key: { id: 2 } }, { kind: "insert", values: { id: 3 } }] }, LITE),
    ['UPDATE "t" SET "na]me" = NULL WHERE "id" = 1', 'DELETE FROM "t" WHERE "id" = 2', 'INSERT INTO "t" ("id") VALUES (3)']);
  assert.throws(() => editSql({ name: "t", columns: [columns[1]], changes: [{ kind: "delete", key: {} }] }, PG), /no primary key/);
  assert.throws(() => editSql({ name: "t", columns, changes: [{ kind: "delete", key: { id: null } }] }, PG), /no value for the key/);
  assert.throws(() => editSql({ name: "t", columns, changes: [{ kind: "update", key: { id: { cut: "a" } }, values: { id: 1 } }] }, PG), /too long/);
});
test("export formats", () => {
  const data = { columns: [{ name: "a", type: "int" }, { name: "a", type: "text" }], rows: [[1, 'x,"y"\n'], [null, "|"]] };
  assert.equal(format("csv", data, PG), 'a,a\r\n1,"x,""y""\n"\r\n,|\r\n');
  assert.deepEqual(JSON.parse(format("json", data, PG))[0], { a: 1, a_2: 'x,"y"\n' });
  assert.equal(format("markdown", data, PG).split("\n")[3], "| NULL | \\| |");
  assert.equal(format("insert", { ...data, table: { schema: "s", name: "t" } }, PG).split("\n").at(-2), "INSERT INTO \"s\".\"t\" (\"a\", \"a\") VALUES (NULL, '|');");
});
test("CSV", () => {
  assert.deepEqual(parseCsv('\uFEFFa;b\r\n"x;1";""\r\n;"q""q"\n').rows, [["a", "b"], ["x;1", ""], [null, 'q"q']]);
  assert.equal(parseCsv("a\tb\n1\t2").sep, "\t");
  assert.throws(() => parseCsv('a\n"b'), /quote with no end/);
  const t = "a,b\r\n1,\"\"\r\n,x\r\n";
  assert.equal(format("csv", { columns: [{ name: "a" }, { name: "b" }], rows: parseCsv(t).rows.slice(1) }, PG), t);
});
test("connection strings", () => {
  assert.deepEqual(parseConnection("Server=tcp:h,1433;Initial Catalog=db;User ID=u;Password=\"p;1\""), { driver: "sqlserver", values: { address: "h,1433", login: "sql", user: "u", database: "db" }, password: "p;1" });
  assert.equal(parseConnection("Data Source=.;Database=db;Integrated Security=True").values.login, "windows");
  assert.equal(parseConnection("Host=h;Port=5433;Username=u;Password=p;Database=d").values.port, 5433);
  assert.deepEqual(parseConnection("postgres://u:p%40@h/d"), { driver: "postgres", values: { host: "h", port: 5432, user: "u", database: "d" }, password: "p@" });
  assert.equal(parseConnection("Data Source=app.db").driver, "sqlite");
  for (const x of ["", "hello", "https://a/b?c=d", "Server=h;Port=3306;Database=x"]) assert.equal(parseConnection(x), null, x);
  assert.deepEqual(looseJson('{ // c\n "a": "http://x", /* b */ "b": [1,], }'), { a: "http://x", b: [1] });
});
test("detect reads a project", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-db-detect-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "node_modules")); fs.mkdirSync(path.join(dir, "api"));
  fs.writeFileSync(path.join(dir, "node_modules/.env"), "DATABASE_URL=postgres://a/b");
  fs.writeFileSync(path.join(dir, ".env"), 'DATABASE_URL="postgres://u:p@h/d"\n');
  fs.writeFileSync(path.join(dir, "api/appsettings.Development.json"), '{ "ConnectionStrings": { "Main": "Server=.;Database=x;Trusted_Connection=True" } }');
  fs.writeFileSync(path.join(dir, "api/fake.db"), "no");
  assert.deepEqual(detect(dir).map((x) => [x.driver, x.source]).sort(), [["postgres", ".env"], ["sqlserver", "api/appsettings.Development.json"]]);
});
test("the text for the agent", () => {
  const cols = [{ schema: "s", table: "orders", name: "id", type: "int" }, { schema: "s", table: "people", name: "id", type: "int" }];
  assert.match(schemaText(cols, "all people"), /^s\.people\(id int\)\ns\.orders/);
  assert.match(promptOf({ request: "R", dialect: "SQLite", schema: "x" }), /<structure>\nx\n<\/structure>[\s\S]*R$/);
  assert.equal(sqlOf("Here:\n```sql\nselect 1;\n```\nDone"), "select 1;\n");
  assert.equal(sqlOf("select 1"), "select 1\n");
});
test("the drivers of the mod pass the contract", () => { for (const d of [sqlserver, postgres, sqlite]) assert.equal(checkContract(d), null); assert.match(checkContract({ contract: 2 }), /contract 2/); });
