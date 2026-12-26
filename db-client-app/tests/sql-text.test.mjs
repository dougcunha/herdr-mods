import test from "node:test";
import assert from "node:assert/strict";
import { split, statementAt, dangers, writes, quotePath } from "../mods/db-client/sql-text.js";

const MS = { batch: "go", brackets: true, quote: ["[", "]"] }, PG = { dollarQuotes: true }, LITE = { brackets: true, backticks: true, nestedComments: false };
const texts = (sql, d) => split(sql, d).map((s) => s.text);
const kinds = (sql, d = PG) => dangers(sql, d).map((x) => x.kind);

test("split ignores ; in strings, comments, names and dollar quotes", () => {
  assert.deepEqual(texts("select ';'; -- a;b\nselect \"a;b\" /* ; /* ; */ ; */;", PG), ["select ';';", "select \"a;b\" /* ; /* ; */ ; */;"]);
  assert.deepEqual(texts("do $x$ begin; end $x$; select $1;", PG), ["do $x$ begin; end $x$;", "select $1;"]);
  assert.deepEqual(texts("select E'it\\';s'; select 'a'';b'", PG), ["select E'it\\';s';", "select 'a'';b'"]);
  assert.deepEqual(texts("  -- only a comment\n ;; ", PG), []);
});
test("split keeps a trigger body whole", () => {
  assert.equal(texts("create trigger t after insert on a begin update b set c=case when 1 then 2 end; delete from d; end; select 1;", LITE).length, 2);
  assert.equal(texts("begin; select 1; end;", LITE).length, 3);
});
test("split at GO lines, with a count, not in strings", () => {
  const s = split("declare @a int; select @a\nGO\nselect '\nGO\n'\ngo 3 -- x\n", MS);
  assert.deepEqual(s.map((x) => [x.text, x.count]), [["declare @a int; select @a", 1], ["select '\nGO\n'", 3]]);
});
test("statementAt finds the statement of the cursor", () => {
  const sql = "select 1;\nselect 2;\n\nselect 3";
  assert.equal(statementAt(sql, 3, PG).text, "select 1;");
  assert.equal(statementAt(sql, 9, PG).text, "select 1;");
  assert.equal(statementAt(sql, 10, PG).text, "select 2;");
  assert.equal(statementAt(sql, sql.length, PG).text, "select 3");
  assert.equal(statementAt("a;\nGO\nb; c", 7, MS).text, "b;");
  assert.equal(statementAt("  ", 1, PG), null);
});
test("dangers finds writes without WHERE and drops", () => {
  assert.equal(dangers("DELETE FROM a; SELECT 1", PG)[0].text, "DELETE FROM a");
  assert.deepEqual(kinds("delete from a"), ["delete-all"]);
  assert.deepEqual(kinds("delete from a where id=1; update a set b=1"), ["update-all"]);
  assert.deepEqual(kinds("update a set b=(select 1 where 1=1)"), ["update-all"]);
  assert.deepEqual(kinds("with x as (select 1) delete from a where 1=1"), []);
  assert.deepEqual(kinds("drop database x; drop table y; truncate table z"), ["drop-database", "drop", "truncate"]);
  assert.deepEqual(kinds("delete from a select 1 where 1=1", MS), ["delete-all"]);
  assert.deepEqual(kinds("update a set x=1\nupdate b set y=2 where id=1", MS), ["update-all"]);
  assert.deepEqual(kinds("create table a(b int references c on delete cascade on update set null)"), []);
  assert.deepEqual(kinds("insert into a values(1) on conflict(id) do update set b=1"), []);
  assert.deepEqual(kinds("select * from a for update"), []);
  assert.deepEqual(kinds("select 'drop table x' -- drop table y"), []);
  assert.deepEqual(kinds("select [delete], x.[drop] from t", MS), []);
  assert.deepEqual(kinds("update statistics t", MS), []);
});
test("writes finds what a read-only connection must block", () => {
  for (const q of ["insert into a values(1)", "with x as (delete from a returning *) select * from x", "select * into b from a", "exec sp_who", "set default_transaction_read_only=off", "pragma user_version=2", "begin read write", "copy a from '/x'", "select 1; do $$ begin end $$"]) assert.equal(writes(q, PG), true, q);
  for (const q of ["select 1", "select replace(a,'x','y') from t", "explain select 1", "with x as (select 1) select * from x", "select t.update from t", "pragma user_version", "select 'delete'", "show all"]) assert.equal(writes(q, PG), false, q);
});
test("a routine of SQL Server is 1 statement, also with ; in it", () => {
  const body = "CREATE OR ALTER PROC p AS\nSELECT 1;\nSELECT 2;";
  assert.equal(statementAt(`${body}\nGO\nSELECT 3; SELECT 4`, 40, MS).text, body);
  assert.equal(statementAt("SELECT 3; SELECT 4", 14, MS).text, "SELECT 4");
});
test("quotePath escapes the closing quote", () => assert.equal(quotePath(["a", "", "b]c"], MS), "[a].[b]]c]"));
