# Lens yagni-reuse — concept_01

## Findings

### Separate the registry proof from the live handoff
- Severity: Major
- Challenge: The proposed acceptance case in tasks/prd-01-agent-sessions-registry/brief.md:57 requires live transfers and correct focus, while lines 47 and 59 assign execution and cards to later slices. Agent Chat already checks activity, revision and provider ID on release and guards deletion by revision (agent-chat-app/mods/agent-chat/helper/server.mjs:196–219). Recreating these checks in Core still cannot prove process exit or focus.
- Alternative or requirement: Keep the live round trip as an integration gate for the later slices. For slice 01, exercise two clients, two verified IDs in one folder, a competing revision, a pending operation across restart and repeated completion with the same operation ID. Assert that only the selected record changes and an unavailable daemon grants no transition. Leave process checks in Agent Chat.

### Reuse Session Hub for explicit CLI discovery
- Severity: Major
- Challenge: Session Hub already reads local and remote provider stores and retains offline results (session-hub-app/README.md:52–67). A second scanner duplicates that work. Its rebuildable index contains full messages and unrelated CLI sessions, so using it as the default Herdr import would also undermine BD-03 and BD-13.
- Alternative or requirement: Accept an explicitly selected metadata row through the same import contract used for known records. Reuse Session Hub’s selection or provider readers when the import UI lands. Keep Core independent of the optional hub and its index. Test that rebuilding the index alone cannot restore a deleted record.

### Reuse discovery without promoting guesses to verified IDs
- Severity: Major
- Challenge: Agent Resume already accepts excluded IDs, but ranks remaining candidates by folder and timing and skips /new detection with multiple terminals in a folder (agent-resume-app/mods/agent-resume/codex.js:64–94). Claims expire after two days (agent-resume-app/mods/agent-resume/scanner.js:96–99). Persisting a guessed label as verified would preserve a wrong association across restarts.
- Alternative or requirement: Feed durable exclusions scoped by provider and machine into the existing matcher. Keep its output provisional until independent evidence binds the terminal to the provider ID. Test reversed start order and ambiguous /new without adding a second matcher in Core.

### Export existing chat metadata without attaching
- Severity: Minor
- Challenge: The helper’s saved summaries omit the provider ID stored as remote (agent-chat-app/mods/agent-chat/helper/server.mjs:74–81). Attach checks folder availability, resolves hosts and can seed messages (lines 151–193). Calling it during import would exclude offline records and risk modifying history.
- Alternative or requirement: Extend the helper with a read-only batched projection of existing chat IDs, remote IDs and grouping metadata. Preserve unbound rows by source ID. Keep transcript loading and provider contact out of migration.

### Use Core’s existing worktree and client utilities
- Severity: Minor
- Challenge: Core already resolves linked checkouts and parses branch information (powermods-core-app/mods/powermods-core/paths.js:122–140). AGENTS.md:115–122 requires synchronization of Core client changes. The target list in tools/sync-core-client.mjs:12–27 omits Agent Chat and Agent Resume, so ad hoc client copies could diverge.
- Alternative or requirement: Capture the last successful checkout and branch through Core’s existing utilities while the folder is reachable. Preserve that group on lookup failure. Add direct consumers to the synchronization list as they adopt the sessions API and verify the copies with --check.

End of report.
