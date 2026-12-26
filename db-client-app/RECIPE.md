# Database

A database client for the Herdr app: a tree of connections and objects, SQL editors, a result grid and row edits, for SQL Server, PostgreSQL, SQLite and driver plugins.

![Database](preview.png)

## What you see

1 workbench with a 38 px header (a database icon, `Database`, the number of open connections, the button that moves it, a close button in an overlay). Below it, the tree at the left (280 px, with a drag edge) and tabs at the right.

1. **Tree.** A 36 px toolbox (new connection, new SQL editor, create a database, refresh, history, open connections only, more tools), a filter field, the chips `All`, `Tables`, `Views`, `Routines`, `Other`, and rows of 25 px: an arrow, an icon with a color for its kind, the name, and a dim detail at the right (the driver, the row count, the type). The icon of a connection has the color of its environment. The levels are connection, database, schema, kind of object, object.
2. **SQL tab.** A 38 px bar (`Run`, `Run all`, the connection and database, `Commit` and `Rollback` while a transaction is open, `Auto commit`, agent, save), the editor, a 27 px suggestion strip, a drag line, and the results: a tab for each result and `Messages`.
3. **Table tab.** The WHERE field, refresh, add and delete a row, `Save n changes`, `Discard`, export, the grid, and a footer with the page and `Count all`. A changed cell is yellow, a new row green, a deleted row red.
4. **Grid.** A 28 px header, rows of 25 px, a gutter with the row numbers. It draws only the rows and columns in view.
5. **Dialogs** draw inside of the workbench, over a dim back.

## How it works

The mod has no database code. `client.js` starts `helper/server.mjs` (Node) and calls it with HTTP on `127.0.0.1` and a token. The helper has the drivers (`helper/drivers/`), 1 session for each editor, the jobs, and the files in `data/db-client/`. `scripts.js` writes the SQL of the menus of the tree, `explore.js` has the dialogs for dependencies, source search and snapshots. `sql-text.js` reads SQL text for both sides: statements, dangerous SQL and SQL that writes. `complete.js` makes the suggestions.

The editor of Herdr keeps `Tab` and writes a new line at `Ctrl+Enter`. The mod sees the 2 spaces of `Tab` and takes the suggestion, and it takes the new line of `Ctrl+Enter` out before it runs.

## Make your own

Ask your agent: "Read `db-client-app/README.md` and `db-client-app/mods/db-client/` in the herdr-mods repository, and build a database client mod for my Herdr app with these drivers: …"
