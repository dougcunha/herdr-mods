# Database for the Herdr app

![Database](preview.png)

A database client inside Herdr for **SQL Server**, **PostgreSQL** and **SQLite**, with driver plugins for other databases. Press `Alt+B`, or click **Database** in the Dock bar. The design decisions are in [`docs/db-client-plan.md`](../docs/db-client-plan.md). The look of the tree follows [DBX](https://github.com/t8y2/dbx).

## What it does

- **Connections.** Each one has a name, an environment (**Dev**, **Test**, **Production**, with a color), a read-only switch and its own auto commit default. **Test** checks it before you save.
- **Find connections in the project.** Reads `appsettings*.json`, `.env` files and SQLite files in the folder of the active space, and opens the form with the values. Nothing is saved before you click **Save**.
- **Tree.** Each database shows all of its schemas, also the empty ones. A schema has groups for its tables, views, materialized views, procedures, functions, triggers, sequences, types and synonyms, and a table has its columns, indexes, keys and triggers. Double-click a table to see its data, or another object to see its source. SQLite has no schemas, so its groups are directly in the database. Filter by text and type, show only the open connections, or press Enter in the filter to search all databases. Right-click an item for its actions. **Favorites** stay at the top.
- **Scripts from the menus.** The menu of an item writes SQL in a new editor, and nothing runs before you click **Run**:
  - **Generate SQL:** SELECT, INSERT, UPDATE, DELETE and INSERT or UPDATE, with the columns of the table.
  - **New:** a schema, table, view, procedure, function, sequence, type or synonym, and a column, index, foreign key or trigger of a table.
  - **Change:** rename, move to an other schema, update the statistics, rebuild the indexes, enable or disable a trigger, and more.
  - **Modify** gives the source as an `ALTER` or a `CREATE OR REPLACE`. **Execute** gives the call with its parameters and their types.
  - **Drop** and **Truncate.** Columns, indexes, keys and schemas have a **Drop** too.
- **Dependencies.** Shows what uses an object, and what the object uses.
- **Search in the source code** (`Ctrl+Shift+F`). Finds a text in the views, routines and triggers of a database. A click opens the source at that line.
- **Snapshots** (SQL Server). The menu of a database creates a snapshot, restores the database from it, and drops it. The snapshots are inside of their database in the tree, and you can open them like a database.
- **SQL editors.** Syntax colors, and suggestions of tables, columns, aliases, keywords and functions in the strip below the editor. Each editor has its own session. Its tabs come back after a restart.
- **Transactions.** With **Auto commit** off, the editor opens a transaction at the first statement and shows **Commit** and **Rollback**. If you close Database, the transaction and a running query go on. A transaction rolls back after 10 minutes without use, and about 1 minute after Herdr closes.
- **Results.** Sort with a click on a column, filter by a value, hide, resize and move columns, open a long value, and copy or export rows as CSV, JSON, Markdown or INSERT.
- **Table data.** Pages of 500 rows, a WHERE field, and row edits for a table with a primary key: double-click a cell. **Save** shows the SQL first and runs all of it in 1 transaction. When a statement does not change exactly 1 row, nothing is saved.
- **Databases.** Create, rename, drop, back up and restore. The dialog shows how many other sessions use the database.
- **Files.** Import a CSV file into a table, and run a `.sql` file.
- **Agents.** **Write SQL with an agent** (`Ctrl+I`) fills the editor with the SQL of Claude Code or Codex. **Fix with agent** does it for an error. **Send to an open agent** gives an agent of Herdr the SQL and its error, or the structure of a database.
- **History and saved queries** (`Ctrl+H`).

## Where it opens

A **modal**, a **window** or a **tab**. The button at the top right moves it, and your open tabs, results and transactions move with it. **Settings** of PowerMods sets the usual place. A window is [PowerDock](../power-dock-app) when it is installed and on, else a floating window in Herdr.

## Keys

| Key | What it does |
| --- | --- |
| `Ctrl+Enter` | Runs the selection, or the statement at the cursor (between two `;`, or two `GO` lines) |
| `Ctrl+Shift+Enter` | Runs all of the text |
| `Tab` | Takes the marked suggestion |
| `Ctrl+J` / `Ctrl+K` | Marks the next or the previous suggestion |
| `Ctrl+Space` | Shows suggestions |
| `Esc` | Closes the suggestions, a dialog, or the modal; cancels a running query |
| `Ctrl+T` / `Ctrl+W` | New SQL editor / closes the tab |
| `Ctrl+S` | Saves the query with a name, or saves the row edits |
| `Ctrl+I` / `Ctrl+H` / `Ctrl+F` | Agent / history / filter of the tree |
| `Ctrl+Shift+F` | Search in the source code of the selected database |
| `F5` | Reads the tree item or the table again |
| Arrows, `Enter`, `Ctrl+C`, `Ctrl+A`, `Delete` | In the grid: move, show the value, copy, select all, mark rows to delete |

## Safety

- **Dangerous SQL** (`DROP`, `TRUNCATE`, and `DELETE` or `UPDATE` without `WHERE`) asks first. In **Production** you write the name of the database.
- **Read-only** blocks all SQL that can write, before it goes to the server. PostgreSQL and SQLite sessions are also read-only on the server side. For SQL Server the block is only in the mod: a login without write permission is the safe way.
- **Passwords** are in the credential store of the system (Windows Credential Manager, macOS Keychain, Secret Service), in an environment variable, or only in memory (**Ask**). They are never in a file or in the shared state of Herdr.
- **History:** `data/db-client/history.jsonl` keeps the text of the last 2,000 statements. When a statement has a secret, the file has it too. **Clear the history** deletes the file.

## What it runs

- **A helper:** `node helper/server.mjs`, 1 process for each computer. It listens only on `127.0.0.1`, on a random port, and needs a random token that is in `data/db-client/helper.json`. It ends after 10 minutes without use, or 1 minute after Herdr closes. It needs Node.js 22.16 or later.
- **npm**, 1 time for each driver: `msnodesqlv8` and `tedious` for SQL Server, `pg` for PostgreSQL, into `data/db-client/packages/`. The install scripts of the packages do not run. SQLite needs no package.
- **`powershell`**, `security` or `secret-tool` for the credential store.
- **`pg_dump`, `pg_restore` and `psql`** for the backups of PostgreSQL. When they are not in the `PATH`, write their folder in the connection.
- **`claude` or `codex`** without a terminal, only when you click **Write**, with your account. They get your text, the names and types of the tables and columns, and the SQL and the error when you send them. They get no rows, no password, no tools and no project folder.
- **`hc send`**, only when you click **Send**, and `git`, only to add a plugin from a URL.
- **Network:** the database servers that you add, the npm registry, and the Git URL of a plugin.

It writes only in `~/.config/herdr-app/data/db-client/`, and the files that you export or back up.

## Notes for each database

- **SQL Server.** The tree does not show `sys`, `INFORMATION_SCHEMA`, and the schemas of the fixed roles. It shows `guest` only when it has objects. The Windows login needs the Microsoft ODBC Driver 17 or 18 for SQL Server. Without an ODBC driver, the SQL Server login uses `tedious`, which rounds large decimal values. A backup is a file on the **server**. SQL Server restores a database from a snapshot only when the database has 1 snapshot, and the restore disconnects all of its sessions. The dependencies come from the catalog of the server, which does not have dynamic SQL.
- **PostgreSQL.** The tree does not show `information_schema`, the `pg_*` schemas, and aggregate functions. The dependencies of a routine come from its text. The row counts of the tree are the estimates of the server.
- **SQLite.** The file is the database: rename and delete work on the file. The mod turns on foreign keys.

## Driver plugins

Add a plugin in PowerMods, **Settings**, **Database**, **Database drivers**: write a folder or a Git URL and click **Add…**. The dialog shows the source, the commit and the packages before it installs. A new plugin starts turned off. A plugin is a program that runs with your account and gets the password of its connections: install it only when you trust the source.

A plugin is a folder with 2 files. [`examples/memory`](examples/memory) is a complete one.

`plugin.json`: `{ "id", "name", "version", "description", "contract": 1, "packages": { "<npm package>": "^1.2.3" } }`. The packages must be versions of the npm registry.

`driver.mjs` exports by default:

| Key | What it is |
| --- | --- |
| `contract`, `id`, `name`, `packages` | The same as in `plugin.json` |
| `fields` | The form: `{ id, label, type: "text" \| "number" \| "select" \| "bool" \| "file" \| "password", default?, required?, placeholder?, options?, when? }` |
| `dialect` | `quote` (2 characters), `paging` (`"limit"` or `"fetch"`), `tx` (`begin`, `commit`, `rollback`), and optional: `batch` (`";"` or `"go"`), `defaultSchema`, `lower`, `brackets`, `backticks`, `dollarQuotes`, `hashComments`, `unicode`, `bool`, `keywords`, `functions` |
| `features` | Optional: `databases: false` (1 database for each connection), `backup` (`"file"` or `"server"`), `backupExt` |
| `connect(config, { load })` | Gives a session. `load(name)` gives an npm package. Throw an error with `code: "LOGIN"` for a refused login and `"CONNECT"` for a lost connection |
| `databases(s)` | `[{ name, system?, offline?, detail? }]` |
| `objects(s)` | `[{ kind, schema, name, rows?, detail? }]`. `kind` is `"table"`, `"view"`, `"materialized view"`, `"procedure"`, `"function"`, `"trigger"`, `"sequence"`, `"type"` or `"synonym"`. `detail` is the dim text at the right. `on` is the table of a trigger, when `DROP TRIGGER` needs `ON <table>` |
| `schemas(s)` | Optional: `[name]` of all schemas. Without it, the tree shows only the schemas that have objects |
| `columns(s)` | `[{ schema, table, name, type }]` of all tables, for the suggestions |
| `table(s, { schema, name })` | `{ columns: [{ name, type, nullable, default, pk }], indexes, keys, triggers, ddl? }` |
| `source(s, object)` | The SQL that makes an object that is not a table |
| `dependencies(s, object)` | Optional: `{ uses: [object], usedBy: [object] }`. The menu shows **Dependencies** only with it |
| `searchSource(s, text)` | Optional: `[{ object, text }]`, the objects with `text` in their source. `text` of the answer is the source |
| `createSnapshot(s, { database, name })`, `restoreSnapshot(s, { database, snapshot })` | Optional. A snapshot has `snapshotOf` (the name of its database) in the list of `databases(s)` |
| Optional | `createSql`, `renameSql`, `dropSql`, `sessions`, `adminDatabase`, `backup`, `restore`, `backupInfo`: see `helper/drivers/postgres.mjs` |

A session has `run(sql, { maxRows, stopAtMax })` → `{ sets: [{ columns: [{ name, type }], rows, truncated }], messages: [{ text, level }], affected: [n] }`, `cancel()`, `close()` and `transaction()` → true while a transaction is open. A value is `null`, a boolean, a number or a text.

## Install

Copy `mods/db-client` to `~/.config/herdr-app/mods/`, add the key of [`keys.json`](keys.json), and add this entry to `~/.config/herdr-app/dock/panels.json`:

```json
{ "id": "database", "label": "Database", "icon": "mods/db-client/icons/database.svg", "mod": "db-client", "opens": "tab", "place": "mod", "name": "Database" }
```

## Tests

`node --test db-client-app/tests/*.test.mjs` runs the tests that need no server. To test the servers, set:

- `DB_CLIENT_PACKAGES`: a folder where `npm i pg tedious msnodesqlv8` ran.
- `DB_CLIENT_PG`: `postgres://user:password@host:port`. `DB_CLIENT_PG_TOOLS`: the folder of `pg_dump`.
- `DB_CLIENT_MSSQL`: a SQL Server that takes your Windows login.

The tests make and drop only databases with the name `herdr_dbclient_test_*`. They do not test a successful SQL Server login through `tedious`.
