import test from "node:test";
import assert from "node:assert/strict";
import { nameText, suggest } from "../mods/db-client/complete.js";

const d = { quote: ['"', '"'], lower: true, defaultSchema: "public" };
const objects = [{ kind: "table", schema: "public", name: "orders" }, { kind: "table", schema: "public", name: "Order Items" }, { kind: "view", schema: "sales", name: "totals" }];
const columns = [["orders", "id", "int"], ["orders", "customer_id", "int"], ["orders", "created", "date"]].map(([table, name, type]) => ({ schema: "public", table, name, type }));
const at = (text, more) => { const offset = text.indexOf("¦"); return suggest({ sql: text.replace("¦", ""), offset, dialect: d, objects, columns, ...more }); };
const labels = (text, more) => (at(text, more)?.items ?? []).map((x) => x.text);

test("tables after FROM, also with no letters", () => {
  assert.deepEqual(labels("select * from ¦").slice(0, 3).sort(), ['"Order Items"', "orders", "sales.totals"]);
  assert.equal(labels("select * from ord¦")[0], "orders");
  assert.deepEqual(labels("select * from sales.¦"), ["totals"]);
});
test("columns of an alias and of the used tables, also before FROM", () => {
  assert.deepEqual(labels("select o.¦ from orders o"), ["id", "customer_id", "created"]);
  assert.deepEqual(labels("select o.cu¦ from orders as o"), ["customer_id"]);
  assert.equal(labels("select cre¦ from orders")[0], "created");
  assert.equal(labels("select cust¦ from orders where 1=1; select 2")[0], "customer_id");
  assert.ok(!labels("select 1 from orders; select crea¦").includes("created"));
});
test("a word inside of a name", () => assert.ok(labels("select id¦ from orders").includes("customer_id")));
test("nothing in strings, comments and numbers", () => {
  for (const x of ["select 'or¦'", "select 1 -- or¦", "select 1¦", "select ¦", "/* or¦ */ select 1"]) assert.equal(at(x), null, x);
  assert.ok(labels("select ¦ from orders", { force: true }).includes("created"));
});
test("the replaced range", () => { const r = at("select * from ord¦ers"); assert.deepEqual([r.from, r.to], [14, 17]); });
test("names that need quotes", () => assert.deepEqual([nameText("select", d), nameText("Abc", d), nameText("Abc", { quote: ["[", "]"] }), nameText("a b", { quote: ["[", "]"] })], ['"select"', '"Abc"', "Abc", "[a b]"]));
