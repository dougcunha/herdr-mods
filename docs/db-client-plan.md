# Plan: the `db-client` mod

Status: design from the grilling session of 2026-12-24 (3 rounds). All 5 phases
built on 2026-12-24 (setup version 251), in 1 version. The section "Changes during
the build" has the decisions that the person has not confirmed yet.

## Goal

A database client inside Herdr. The person saves named connections, browses the
objects of a server in a tree, manages databases, and runs SQL in an editor with
highlighting, completion and transaction control. SQL Server, PostgreSQL and
SQLite come with the mod. Driver plugins add more databases. The look of the
tree follows [DBX](https://github.com/t8y2/dbx) (Apache-2.0).

## Names

- Mod: `db-client`. App folder: `db-client-app`. Title: "Database".
- Shared keys start with `db-client.`. Data folder: `data/db-client/`.
- The terms are in `CONTEXT.md` (the entries marked "Database").

## Decisions

| Topic | Decision |
| --- | --- |
| Engine | A Node helper of its own (ADR 0004): `node:sqlite`, `pg`, `tedious`, and `msnodesqlv8` for the integrated Windows login. `npm` installs the drivers on first use. |
| Screen | 1 workbench: the tree at the left, inner tabs (SQL editors, table data) at the right. Never a side panel. |
| Places | Modal, window or tab. A setting picks the default (first value: modal). A header button moves the workbench. "Window" is PowerDock when it is installed, else a floating Herdr window. |
| Plugins | Database drivers only (ADR 0005). The 3 built-in drivers use the same contract. |
| Plugin install | From a local folder or a Git URL. The mod shows the name, source and dependencies and asks first. A new plugin starts turned off. |
| Plugin settings | A new `plugin-list` field type in `mods-hub`: name, version, switch, remove, Add. |
| Machines | The helper runs only on this computer. The connection format reserves a field for an SSH tunnel. |
| Passwords | The credential store of the system (the method of `issues`), "ask every time", or an environment variable. Never in the JSON file or in `shared()`. |
| Auto commit | On. Each connection has its own default, and each editor has a switch. When off, the editor shows Commit, Rollback and an open transaction notice. |
| Safety | Each connection has an environment (dev, test, production) with a color. A dangerous statement asks first. In production the person types the database name. A read-only option blocks all writes. |
| Closing | A query or transaction continues when the workbench closes, and a notification tells the person. The helper rolls back after 10 minutes without use, or when Herdr quits. |
| Completion | A fixed strip below the editor. Tab accepts. |
| SQL from an agent | A dialog takes the prompt. A headless `claude` or `codex` gets the prompt, the dialect and the table structure, never rows or passwords. The SQL fills the editor and never runs by itself. |
| Backup | The native method of each database: `BACKUP DATABASE`, `pg_dump`/`pg_restore`, a copy of the SQLite file. The dialog says on which computer the file is. |

## Functions

- **Tree:** connection → database → schema → tables, views, procedures,
  functions → columns, indexes, keys, triggers. Lazy loading, text filter, type
  filter, connected-only filter, global object search, favorites.
- **Toolbox:** new connection, new SQL editor, refresh, create, rename and drop
  database, backup, restore, import, filters.
- **Editor:** highlighting, completion, run the selection, the statement at the
  cursor or the script, cancel, history with search, saved queries, tabs that
  come back after a restart.
- **Grid:** sort, filter by cell value, pages, copy and export (CSV, JSON,
  Markdown, INSERT), cell detail, row editing for tables with a primary key
  (shows the SQL first), hide, resize and move columns.
- **Structure:** DDL and source of objects in an editor.
- **Herdr:** send the schema, SQL or error to an open agent; write SQL with an
  agent; detect connections in the folder of the active space
  (`appsettings.json`, `.env`, SQLite files).
- **Data:** import CSV, run a `.sql` file with progress.

Not chosen: SQL formatter and snippets, execution plan, schema compare, ER
diagram.

## Defaults set without a question

- Each SQL editor has its own database session.
- The grid reads 500 rows for each page.
- Rename or drop with other sessions connected: the dialog shows how many and
  offers to disconnect them.
- SQLite: create makes a file, rename renames it, drop deletes it. The dialog
  shows the full path.
- Plugins update only when the person asks.
- Values found by connection detection go to the form. The mod saves nothing
  before the person clicks Save.

## Phases

Each phase ends with a usable version, 1 local commit and a new setup version.

1. Helper, driver contract, 3 drivers, connections, tree.
2. Editor, completion, transactions, history, result grid.
3. Create, rename and drop database, DDL, row editing, export.
4. External plugins and the `plugin-list` field.
5. Agent functions, connection detection, backup, import.

## Facts found during the session

- `EditorState` highlights SQL with `language: "sql"`. `"tsql"` has no
  highlighting. Tested on 2026-12-24 in herdr-app 0.1.21.
- `EditorState` gives the text and the selection. It does not give the pixel
  position of the cursor or the scroll offset, and it has no completion.
- A mod has no database sockets: only `exec` and `fetch`.
- The README and an open issue of `tedious` point to user and password also for
  Windows authentication. `msnodesqlv8` is a native module.
- `mods-hub` has no field type for a list of plugins (`fields.js`).
- `pg_dump` and `psql` are not in the PATH of the main computer.

## Changes during the build

- **1 setup version, not 5.** The person asked for the whole work with no stops.
- **SQL Server driver.** `msnodesqlv8` is first for both logins, because it keeps
  decimals exact. `tedious` is only for a computer with no ODBC driver.
- **SQLite sessions are processes.** Node cannot stop a running SQLite query, so a
  cancel ends the process, and an open transaction rolls back.
- **Keys.** The editor keeps `Tab` and writes a new line at `Ctrl+Enter`; the mod
  detects both. Herdr uses `Alt+↑↓`, so `Ctrl+J` and `Ctrl+K` change the suggestion.
- **Herdr closes:** the rollback comes about 1 minute later. The PowerDock window can
  start the helper, and its end must not stop the main window.
- **PowerDock:** Database is a guest panel. The bars got `"place": "mod"`.
- **Key** `Alt+B`, and a row limit of 10,000 for a query (a setting).
- **Schemas (version 252).** The tree always has the schema level, also with 1 schema or an empty schema.
  The only schema of a database opens by itself. Triggers, sequences, types, synonyms and
  materialized views have their own groups.
- **Menus write scripts (version 253).** Compared with SSMS, DBeaver and DataGrip. An action of the tree
  opens an editor with the SQL, as the person asked. Drop and Truncate do that too: they do not run by themselves
  any more. Snapshots use dialogs, because a restore must close sessions and leave the single user mode.
- **Restore over a database** in PostgreSQL uses `--clean`. It is not 1 transaction.

## Risks to test first

1. **Keys of the completion strip.** `on_key_down` runs on the focus path, and
   the editor can take Tab and the arrows first. Test with the person at the
   start of phase 2. If Tab does not arrive, choose an other key.
2. **`msnodesqlv8`** with the installed Node and ODBC driver: test in phase 1.
3. **PowerDock:** the companion is a second Herdr with its own profile. Both
   windows must use the same helper and the same data folder.
4. **Grid speed** with many columns: draw only the visible rows and columns.

## Tests

Driver tests run against the local SQL Server and PostgreSQL, only in databases
that the test creates (`herdr_dbclient_test_*`) and drops. SQLite tests use a
temporary file.
