# Read agent sessions with Node on each machine

`handoff` and `session-hub` run the same Node script on this computer and on each remote machine, and need Node 22.5 or newer there. The Daily Log avoids Node on remote machines (`collect.ps1` and `collect.py`), but it reads only JSONL files. Codex, Antigravity and OpenCode keep their sessions in SQLite, which Node reads with its built-in `node:sqlite`.

## Considered Options

- **Python as a second collector:** Rejected because each format change of an agent would need two fixes.
- **Copy the stores to this computer:** Rejected because the first copy can be hundreds of MB for each machine, and a database copied during a write can be damaged.

## Consequences

- A machine without Node 22.5 shows no sessions, only a line that says what it needs.
