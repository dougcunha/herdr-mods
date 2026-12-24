# Run database drivers in a Node helper of `db-client`

A mod cannot open a database socket, so `db-client` starts its own local Node.js helper that holds the drivers, the database sessions and the open transactions. It follows the transport rules of the PowerMods Core daemon: loopback only, a random port and a token.

## Considered Options

- **Add the drivers to the PowerMods Core daemon:** Rejected because a driver or plugin crash would stop services of other mods, and plugin code would share a process with them.
- **A .NET helper:** Rejected although the integrated Windows login needs no extra driver there. It would add a runtime that the kit does not require, and each plugin would be a compiled DLL.
- **The command-line tools of each database:** Rejected because a transaction cannot stay open between two calls and the output is fragile to parse.

## Consequences

- `npm` installs the drivers on first use. The integrated Windows login of SQL Server depends on the native module `msnodesqlv8`.
- Closing the workbench does not end a session. The helper rolls back a transaction after 10 minutes without use and when Herdr quits.
- The main window and the PowerDock companion must connect to the same helper.
