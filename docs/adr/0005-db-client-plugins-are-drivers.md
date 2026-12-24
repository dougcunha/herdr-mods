# Limit `db-client` plugins to database drivers

A `db-client` plugin adds one database type and nothing else: connection fields, tree queries, SQL dialect and execution. SQL Server, PostgreSQL and SQLite use the same contract, so it has three real uses before it is public. A plugin comes from a local folder or a Git URL.

## Considered Options

- **Plugins that also add tools to the toolbox:** Rejected for now because the contract would grow before a second real use exists.
- **Only drivers published in this repository:** Rejected because each new database would need a pull request here.

## Consequences

- A plugin is trusted code. It runs with the permissions of the person's account and gets the password of the connection. The mod shows its source and dependencies, asks before the install, and leaves a new plugin turned off.
- The `mods-hub` Settings tab gets a `plugin-list` field type that other mods can use.
