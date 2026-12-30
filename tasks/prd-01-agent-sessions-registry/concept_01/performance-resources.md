# Lens performance-resources — concept_01

## Findings

### Migration can load every message into memory
- Severity: Major
- Challenge: The Structured summary omits the provider session ID (`agent-chat-app/mods/agent-chat/helper/server.mjs:72–74`). The existing attach lookup resolves the remote host and walks chats through `load` (lines 157–160), which reads all messages and caches each session (lines 89–97). Reusing that lookup for import could retain the entire transcript corpus even with small registry write batches. Offline hosts would also delay local migration.
- Alternative or requirement: Have Agent Chat export bounded pages of identity and grouping fields directly from stored chat data. Skip message reads, transcript seeding and host checks during export. Verify that increasing transcript size at fixed chat count leaves migration memory bounded and disconnected machines remain visible.

### Discovery can monopolize Core during outages
- Severity: Major
- Challenge: Agent Resume scans every three seconds and includes running Codex terminals even without changes (`agent-resume-app/mods/agent-resume/scanner.js:3,169–181`). The scanner skips ticks until its serial work completes (`agent-resume-app/mods/agent-resume/main.js:69–106`). With the existing two-second Core deadline and four open request limit (`powermods-core-app/mods/powermods-core/daemon.js:9–12`), two sequential timed-out observations already exceed one scan period. Unbounded parallel requests compete with heartbeats and interactive handoffs.
- Alternative or requirement: Send changed observations in bounded batches outside the scanner’s critical path. Preserve distinct creation and /new events. Limit outstanding background work, back off on failure and reconcile current observations once on reconnect. Verify that unchanged scans produce no registry writes and a stalled daemon leaves terminal discovery responsive across two windows.

### Bulk work shares the daemon with interactive requests
- Severity: Major
- Challenge: Core caps request bodies at 512 KiB and already limits probe concurrency and queue depth (`powermods-core-app/mods/powermods-core/daemon-server.mjs:15–19,235,395–414`). Repeatable batches lack byte and execution bounds. Large requests can fail repeatedly, and lengthy synchronous SQLite operations can stall the same server’s heartbeat and probe routes (lines 452–462,500–509). Holding a write transaction while waiting for stop or cleanup would also delay unrelated ownership changes.
- Alternative or requirement: Cap encoded bytes and rows per import, checkpoint each short transaction and yield between batches. Commit pending state before external work and recheck the revision in a separate completion transaction. During a large import on a modest machine, verify heartbeats and probes stay within their deadlines and a stalled remote cleanup permits a local handoff.

### Retained history can amplify redraws across windows
- Severity: Minor
- Challenge: BD-05 keeps closed sessions indefinitely. The existing chat refresh sorts every summary (`agent-chat-app/mods/agent-chat/helper/server.mjs:117`). Repeating this across layouts or publishing the entire list through shared state makes active updates scale with archived history. `AGENTS.md:192` warns that shared updates rerender every copy.
- Alternative or requirement: Separate active reads from indexed, cursor-paged history by machine and repository or starting folder. Publish a compact revision signal only on changes. Verify that adding archived records leaves active response size and unchanged-window redraw counts stable.

End of report.
