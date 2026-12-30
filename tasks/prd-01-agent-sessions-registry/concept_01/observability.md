# Lens observability — concept_01

## Findings

### A running helper can mask an unusable registry
- Severity: Major
- Challenge: A route handshake establishes support even if SQLite cannot open, migrate or commit. Current health and tooltip data describe helper connectivity and probe activity (powermods-core-app/mods/powermods-core/daemon-server.mjs:267–285 and daemon.js:379–402). Support could see a healthy helper while every handoff fails.
- Alternative or requirement: Expose registry readiness separately through Core with capability version, last successful reconciliation time and a safe reason code for disabled, incompatible, migrating, storage failure or disconnected states. Mark stale observations after disconnect. Verify with an unwritable database while context probes still work. Check the installed app after asynchronous updates because herdr-app check misses those states (AGENTS.md:189).

### Lost acknowledgements leave no support trail across windows
- Severity: Major
- Challenge: brief.md:47–49 defines a pending operation query for transfers. Once reconciliation completes, support lacks evidence of which window won, which revision was rejected or whether cleanup reached Agent Chat. Core's bounded log records generic request failures (powermods-core-app/mods/powermods-core/daemon-server.mjs:60–70,538–540). Window-local storage fragments the evidence (AGENTS.md:192).
- Alternative or requirement: Reuse the bounded daemon log for transition outcomes with timestamp, opaque operation and window IDs, revision, phase and safe reason code. Include rejected attempts and cleanup acknowledgements. Expose pending count and oldest age through Core. Exclude messages, paths, tokens, provider IDs and raw exceptions. Drop an acknowledgement after commit, restart and verify support can trace the retry to one outcome without opening either database.

### Migration totals can hide a missing conversation
- Severity: Minor
- Challenge: brief.md:43 calls for count reconciliation. Merges, deliberate deletion, retries and unverified bindings can all reduce the number of new cards. A total cannot explain which happened.
- Alternative or requirement: Report per-source batch outcomes for created, already linked, merged, suppressed after deletion, ambiguous and failed records. Check that each input has one outcome on both initial import and replay, and distinguish an unavailable source from an empty one.

End of report.
