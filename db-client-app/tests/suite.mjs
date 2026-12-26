// The checks that every driver must pass. The packages come from $DB_CLIENT_PACKAGES (a folder with node_modules).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { ACTIONS, PARTS, actionsFor, scriptText } from "../mods/db-client/scripts.js";
import { dropSql, quoteName, quotePath, split } from "../mods/db-client/sql-text.js";

export const packages = process.env.DB_CLIENT_PACKAGES;
export const load = async (name) => createRequire(join(packages, "package.json"))(name);
export const TEST_DB = `herdr_dbclient_test_${process.pid}`;
export const first = (r) => r.sets[0].rows[0];

/** Tables, a view, a trigger, keys, transactions, errors and the row limit, in the session `s`. */
export async function checkDriver(t, driver, s, { ddl, schema }) {
  const d = driver.dialect;
  for (const sql of ddl) await s.run(sql);
  await t.test("objects", async () => {
    const list = await driver.objects(s);
    assert.ok(list.some((o) => o.kind === "table" && o.name === "parent" && o.schema === schema));
    assert.ok(list.some((o) => o.kind === "view" && o.name === "v_child"));
  });
  await t.test("columns of all tables", async () => {
    const list = (await driver.columns(s)).filter((c) => c.table === "child");
    assert.deepEqual(list.map((c) => c.name), ["id", "parent_id", "odd ]\"name"]);
  });
  await t.test("the structure of a table", async () => {
    const i = await driver.table(s, { schema, name: "child" });
    assert.deepEqual(i.columns.map((c) => c.pk), [true, false, false]);
    assert.deepEqual(i.columns.map((c) => c.nullable), [false, true, true]);
    assert.ok(i.indexes.some((x) => x.name === "ix_child" && !x.unique));
    const f = i.keys.find((k) => k.kind === "foreign");
    assert.equal(f.refTable, "parent");
    assert.equal(i.triggers.length, 1);
    await assert.rejects(driver.table(s, { schema, name: "missing" }), /missing/);
  });
  await t.test("the source of a view", async () => assert.match(await driver.source(s, (await driver.objects(s)).find((o) => o.name === "v_child")), /v_child[\s\S]*parent_id/i));
  await t.test("names with quotes", async () => {
    const r = await s.run(`SELECT ${quoteName('odd ]"name', d)} FROM ${quotePath([schema, "child"], d)} ORDER BY id`);
    assert.deepEqual(r.sets[0].columns.map((c) => c.name), ['odd ]"name']);
    assert.equal(first(r)[0], "it's");
  });
  await t.test("the row limit", async () => {
    const r = await s.run(`SELECT id FROM ${quotePath([schema, "child"], d)} ORDER BY id`, { maxRows: 1, stopAtMax: true });
    assert.equal(r.sets[0].rows.length, 1);
    assert.equal(r.sets[0].truncated, true);
    assert.equal((await s.run("SELECT 7")).sets[0].rows[0][0], 7);
  });
  await t.test("errors keep the session", async () => {
    await assert.rejects(s.run("SELECT * FROM no_such_table"), (e) => e.code === "SQL" && /no_such_table/.test(e.message));
    assert.equal(first(await s.run("SELECT 1"))[0], 1);
  });
  await t.test("transactions", async () => {
    const count = async () => Number(first(await s.run(`SELECT count(*) FROM ${quotePath([schema, "parent"], d)}`))[0]);
    const before = await count();
    assert.equal(await s.transaction(), false);
    await s.run(d.tx.begin);
    const r = await s.run(`DELETE FROM ${quotePath([schema, "child"], d)}`);
    assert.deepEqual(r.affected, [2]);
    assert.equal(await s.transaction(), true);
    await s.run(d.tx.rollback);
    assert.equal(await s.transaction(), false);
    assert.equal(await count(), before);
  });
}

/** Each object of `names` is in the list with its kind and detail, and its source makes it again after a DROP. */
export async function checkSources(driver, s, names) {
  const find = async (kind, name) => (await driver.objects(s)).find((o) => o.kind === kind && o.name === name);
  for (const [kind, name, detail] of names) {
    const o = await find(kind, name);
    assert.ok(o, `${kind} ${name}`);
    assert.equal(o.detail, detail, name);
    const sql = await driver.source(s, o);
    await s.run(dropSql(o, driver.dialect));
    assert.equal(await find(kind, name), undefined, name);
    await s.run(sql);
    assert.equal(await driver.source(s, await find(kind, name)), sql);
  }
}

/** Runs each script of the menus for each object, and for each part of the tables, and rolls it back.
 *  `may`: [[pattern of "<action> <name>", pattern of the error]] for the scripts that need a change of the person first. */
export async function checkScripts(driver, s, { may = [], outside = [] }) {
  const d = driver.dialect, seen = new Set(), wrong = [];
  const run = async (action, o, p = null) => {
    const c = { id: driver.id, d, o, p }, needs = (p ? PARTS : ACTIONS)[action].needs, id = `${action} ${p?.name ?? o.name}`;
    if (needs === "table") c.info = await driver.table(s, o);
    if (needs === "source") c.source = await driver.source(s, o);
    if (needs === "parameters") c.params = await driver.parameters(s, o);
    seen.add(action);
    let error = null, sql = "";
    if (!outside.includes(action)) await s.run(d.tx.begin);
    try { sql = scriptText(action, c); for (const part of split(sql, d)) await s.run(part.text); } catch (e) { error = e; }
    if (await s.transaction()) await s.run(d.tx.rollback);
    if (error && !may.some(([a, b]) => a.test(id) && b.test(error.message))) wrong.push(`${id}: ${error?.message ?? "no error"}\n${sql}`);
  };
  for (const o of await driver.objects(s)) {
    for (const a of actionsFor(driver.id, o)) await run(a.action, o);
    if (o.kind !== "table") continue;
    const i = await driver.table(s, o);
    for (const p of [...i.columns.map((x) => ({ ...x, what: "column" })), ...i.indexes.map((x) => ({ ...x, what: "index" })), ...i.keys.map((x) => ({ ...x, what: "key" }))]) for (const a of actionsFor(driver.id, o, p)) await run(a.action, o, p);
  }
  for (const o of [{ kind: "schema", name: d.defaultSchema, schema: d.defaultSchema }, { kind: "database", name: "x", schemas: driver.features.schemas }]) for (const a of actionsFor(driver.id, o)) await run(a.action, o);
  assert.deepEqual(wrong, []);
  return seen;
}

/** A query that takes seconds stops soon after cancel(). */
export async function checkCancel(s, sql) {
  const started = Date.now(), run = s.run(sql);
  setTimeout(() => s.cancel(), 300);
  await assert.rejects(run, (e) => e.code === "CANCELLED");
  assert.ok(Date.now() - started < 5000);
  assert.equal(first(await s.run("SELECT 1"))[0], 1);
}
