// Needs a PostgreSQL for tests: DB_CLIENT_PG=postgres://user:password@host:port. It makes and drops test databases.
import test from "node:test";
import assert from "node:assert/strict";
import driver from "../mods/db-client/helper/drivers/postgres.mjs";
import { quoteName } from "../mods/db-client/sql-text.js";
import { checkCancel, checkDriver, checkScripts, checkSources, first, load, packages, TEST_DB } from "./suite.mjs";

const url = process.env.DB_CLIENT_PG ? new URL(process.env.DB_CLIENT_PG) : null, q = (n) => quoteName(n, driver.dialect);
const base = url && { host: url.hostname, port: url.port, user: url.username, password: url.password };
const open = (database, more) => driver.connect({ ...base, database, ...more }, { load });

test("PostgreSQL", { skip: !url || !packages, timeout: 60_000 }, async (t) => {
  const admin = await open("postgres");
  for (const sql of driver.createSql(TEST_DB, q)) await admin.run(sql);
  let s = null, name = TEST_DB;
  try {
    s = await open(name);
    await checkDriver(t, driver, s, { schema: "public", ddl: [
      "CREATE TABLE parent(id serial PRIMARY KEY, name text NOT NULL DEFAULT 'x')",
      "CREATE TABLE child(id int PRIMARY KEY, parent_id int REFERENCES parent(id) ON DELETE CASCADE, \"odd ]\"\"name\" text)",
      "CREATE INDEX ix_child ON child(parent_id)", "CREATE VIEW v_child AS SELECT id, parent_id FROM child",
      "CREATE FUNCTION f_tr(a int, b text) RETURNS int LANGUAGE sql AS $$ SELECT 1 $$", "CREATE FUNCTION f_tr() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$",
      "CREATE TRIGGER tr_child AFTER INSERT ON child FOR EACH ROW EXECUTE FUNCTION f_tr()", "INSERT INTO parent(name) VALUES('a')", "INSERT INTO child VALUES(1,1,'it''s'),(2,1,NULL)", "CREATE TYPE mood AS ENUM ('ok')"] });
    await t.test("schemas, also an empty one", async () => {
      await s.run('CREATE SCHEMA "empty one"');
      assert.deepEqual(await driver.schemas(s), ["empty one", "public"]);
    });
    await t.test("triggers, sequences, types and materialized views", async () => {
      for (const sql of ["CREATE SEQUENCE sq AS integer START 5 INCREMENT 2 MAXVALUE 99 CYCLE", "CREATE TYPE \"empty one\".pair AS (a int, \"b c\" varchar(5))", "CREATE TYPE size AS ENUM ('s', 'it''s')", "CREATE TYPE span AS RANGE (SUBTYPE = date)",
        "CREATE DOMAIN positive AS numeric(9,2) DEFAULT 1 NOT NULL CHECK (VALUE > 0)", "CREATE MATERIALIZED VIEW mv AS SELECT id FROM child", "CREATE TABLE ident(id int GENERATED ALWAYS AS IDENTITY)"]) await s.run(sql);
      await checkSources(driver, s, [["trigger", "tr_child", "child"], ["sequence", "sq"], ["type", "pair", "composite"], ["type", "size", "enum"], ["type", "span", "range"], ["type", "positive", "domain"], ["materialized view", "mv"]]);
      assert.ok(!(await driver.objects(s)).some((o) => /^ident_/.test(o.name) || (o.kind === "type" && o.name === "child")));
      assert.equal((await driver.table(s, { schema: "public", name: "mv" })).columns.length, 1);
    });
    await t.test("parameters, links and the search in the source", async () => {
      for (const sql of ["CREATE PROCEDURE p_child(a int, INOUT total bigint) LANGUAGE plpgsql AS $$ BEGIN SELECT count(*) INTO total FROM child c JOIN public.parent p ON true; END $$", "CREATE FUNCTION f_child(size) RETURNS TABLE(id int) LANGUAGE sql AS $$ SELECT id FROM v_child $$",
        "CREATE TABLE sized(id int PRIMARY KEY, s size, n int DEFAULT nextval('sq'))"]) await s.run(sql);
      const list = await driver.objects(s), of = (n) => list.find((o) => o.name === n);
      assert.deepEqual(await driver.parameters(s, of("p_child")), [{ name: "a", type: "integer", mode: "in" }, { name: "total", type: "bigint", mode: "inout" }]);
      assert.deepEqual(await driver.parameters(s, of("f_child")), [{ name: "", type: "size", mode: "in" }]);
      const links = async (kind, name) => { const o = (await driver.objects(s)).find((x) => x.kind === kind && x.name === name), r = await driver.dependencies(s, o); return [r.usedBy, r.uses].map((l) => l.map((x) => x.name)); };
      assert.deepEqual(await links("table", "child"), [["mv", "p_child", "tr_child", "v_child"], ["parent"]]);
      assert.deepEqual(await links("table", "sized"), [[], ["size", "sq"]]);
      assert.deepEqual(await links("view", "v_child"), [["f_child"], ["child"]]);
      assert.deepEqual((await driver.searchSource(s, "FROM CHILD")).map((x) => x.object.name), ["mv", "p_child", "v_child"]);
    });
    await t.test("the scripts of the menus", async () => {
      const seen = await checkScripts(driver, s, { outside: ["statistics"], may: [[/^(insert|upsert) /, /null/], [/^update ident/, /no column/], [/^move /, /new_schema|owned sequence/], [/^new-trigger child/, /tr_child/], [/^upsert ident/, /no primary key/], [/^new-key /, /other_table/], [/^(truncate|drop|column-drop|index-constraint|key-drop|schema-drop) /, /foreign key|depend/], [/^column-(type|null) /, /used by a view|identity|primary key|trigger|contains null/]] });
      assert.ok(["execute", "modify", "refresh", "disable", "value", "move", "schema-cascade", "index-constraint", "key-rename", "new function"].every((x) => seen.has(x)));
    });
    await t.test("exact values", async () => {
      const r = await s.run("SELECT 9007199254740993::bigint, 1.10::numeric, '2024-01-02 03:04:05.123456'::timestamp, true, NULL::int, '\\x01ff'::bytea, '{\"a\": 1}'::jsonb, 'ok'::mood, ARRAY[1,2]");
      assert.deepEqual(first(r), ["9007199254740993", "1.10", "2024-01-02 03:04:05.123456", true, null, "0x01ff", '{"a": 1}', "ok", "{1,2}"]);
      assert.equal(r.sets[0].columns[7].type, "mood");
    });
    await t.test("overloaded functions have their own source", async () => {
      const list = (await driver.objects(s)).filter((o) => o.name === "f_tr");
      assert.equal(list.length, 2);
      assert.match(await driver.source(s, list.find((o) => o.args)), /SELECT 1/);
    });
    await t.test("an error in a transaction still shows the transaction", async () => {
      await s.run("BEGIN");
      await assert.rejects(s.run("SELECT 1/0"));
      assert.equal(await s.transaction(), true);
      await s.run("ROLLBACK");
    });
    await t.test("a large read stops at the limit", async () => {
      const r = await s.run("SELECT generate_series(1, 50000000)", { maxRows: 3, stopAtMax: true });
      assert.deepEqual([r.sets[0].rows.length, r.sets[0].truncated, r.sets[0].columns.length], [3, true, 1]);
    });
    await t.test("cancel", () => checkCancel(s, "SELECT pg_sleep(20)"));
    await t.test("read only", async () => {
      const ro = await open(name, { readOnly: true });
      await assert.rejects(ro.run("DELETE FROM child"), /read-only/);
      await ro.close();
    });
    await t.test("rename with an open session", async () => {
      assert.equal(await driver.sessions(admin, name), 1);
      for (const sql of driver.renameSql(name, `${name}_b`, q, true)) await admin.run(sql);
      name += "_b";
      assert.ok((await driver.databases(admin)).some((d) => d.name === name));
    });
  } finally {
    await s?.close();
    for (const sql of driver.dropSql(name, q, true)) await admin.run(sql);
    await admin.close();
  }
});
test("a login that fails says so", { skip: !url || !packages, timeout: 20_000 }, () => assert.rejects(open("postgres", { user: "no_such_user" }), (e) => e.code === "LOGIN"));
