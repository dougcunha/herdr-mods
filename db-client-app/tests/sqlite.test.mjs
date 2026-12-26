import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import driver from "../mods/db-client/helper/drivers/sqlite.mjs";
import { checkCancel, checkDriver, checkScripts, checkSources, first } from "./suite.mjs";

test("SQLite", { timeout: 60_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-dbclient-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const file = await driver.createFile(path.join(dir, "a.db"));
  await assert.rejects(driver.createFile(file), /exists already/);
  const s = await driver.connect({ file });
  await checkDriver(t, driver, s, { schema: "", ddl: [
    "CREATE TABLE parent(id integer PRIMARY KEY, name text NOT NULL DEFAULT 'x')",
    "CREATE TABLE child(id int PRIMARY KEY, parent_id int REFERENCES parent(id) ON DELETE CASCADE, \"odd ]\"\"name\" text)",
    "CREATE INDEX ix_child ON child(parent_id); CREATE VIEW v_child AS SELECT id, parent_id FROM child",
    "CREATE TRIGGER tr_child AFTER INSERT ON child BEGIN UPDATE parent SET name = 'b' WHERE id = 1; SELECT 1; END",
    "INSERT INTO parent(name) VALUES('a'); INSERT INTO child VALUES(1,1,'it''s'),(2,1,NULL)"] });
  await t.test("triggers", () => checkSources(driver, s, [["trigger", "tr_child", "child"]]));
  await t.test("links and the search in the source", async () => {
    const links = async (kind, name) => { const o = (await driver.objects(s)).find((x) => x.kind === kind && x.name === name), r = await driver.dependencies(s, o); return [r.usedBy, r.uses].map((l) => l.map((x) => x.name)); };
    assert.deepEqual(await links("table", "child"), [["tr_child", "v_child"], ["parent"]]);
    assert.deepEqual(await links("trigger", "tr_child"), [[], ["child", "parent"]]);
    assert.deepEqual((await driver.searchSource(s, "FROM CHILD")).map((x) => x.object.name), ["v_child"]);
  });
  await t.test("the scripts of the menus", async () => { await checkScripts(driver, s, { may: [[/^(insert|upsert) parent/, /NOT NULL/], [/^new-trigger child/, /tr_child/], [/^column-drop /, /PRIMARY KEY|error in/]] }); });
  await t.test("exact values", async () => assert.deepEqual(first(await s.run("SELECT 9007199254740993, 1.5, x'01ff', NULL, 'é'")), ["9007199254740993", 1.5, "0x01ff", null, "é"]));
  await t.test("the DDL has the index and the trigger", async () => assert.match((await driver.table(s, { name: "child" })).ddl, /CREATE TABLE child[\s\S]*ix_child[\s\S]*tr_child/));
  await t.test("cancel", () => checkCancel(s, "WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r) SELECT count(*) FROM r"));
  await t.test("read only", async () => {
    const ro = await driver.connect({ file, readOnly: true });
    await assert.rejects(ro.run("DELETE FROM child"), /readonly/);
    await ro.close();
  });
  await t.test("backup, rename and drop", async () => {
    const copy = path.join(dir, "copy.db");
    await driver.backup(s, { file: copy });
    await s.close();
    const to = driver.renameFile(file, "b.db");
    assert.ok(fs.existsSync(to) && !fs.existsSync(file));
    const c = await driver.connect({ file: copy });
    assert.equal(first(await c.run("SELECT count(*) FROM child"))[0], 2);
    await c.close();
    driver.dropFile(to);
    assert.ok(!fs.existsSync(to));
    fs.writeFileSync(path.join(dir, "note.txt"), "not a database at all");
    assert.throws(() => driver.dropFile(path.join(dir, "note.txt")), /not a SQLite file/);
  });
  await assert.rejects(driver.connect({ file: path.join(dir, "none.db") }), /does not exist/);
});
