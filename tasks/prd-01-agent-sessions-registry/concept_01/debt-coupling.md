# Lens debt-coupling — concept_01

## Findings

### Session Hub can bypass a pending transfer
- Severity: Major
- Challenge: Session Hub finds a live terminal by label and machine, then can launch a provider resume command directly (session-hub-app/mods/session-hub/continue.js:12–13,32–46). During the gap between source exit and destination activation, a second window can launch the same session. The proposed list of consumers omits this entry point.
- Alternative or requirement: Include Session Hub in the ownership contract for managed conversations. Require a Core operation before launch, return the current owner or pending status on conflict, and distinguish deliberate resume from browsing external history. Exercise Continue from another window during handoff.

### The scanner loses evidence before Core can judge it
- Severity: Major
- Challenge: Codex infers a new conversation from folder, timing and candidate count, then emits only address and ID (agent-resume-app/mods/agent-resume/codex.js:73–99). The scanner remembers claims for two days and distinguishes explicit resume commands from folder matching (agent-resume-app/mods/agent-resume/scanner.js:90–100). A unique binding can still assign the wrong session if Core receives both kinds of evidence in the same shape.
- Alternative or requirement: Have discovery report the evidence source and observed terminal lifetime. Keep provider heuristics in Agent Resume. Core should reject stale observations and keep inferred matches provisional until independent confirmation. Test a delayed scan from before /new arriving after a confirmed binding.

### Chat and Core can each accept a different revision
- Severity: Major
- Challenge: Chat checks a local revision on release and deletion, checks a turn on stop and rejects missing chats before dispatch (agent-chat-app/mods/agent-chat/helper/server.mjs:89–90,195–224). Reserving a Core revision alone leaves room for another message before release. A crash after Chat commits deletion but before acknowledgement leaves retries facing a missing chat.
- Alternative or requirement: Define the boundary in slice 01. Bind the Core operation ID to the exact Chat source ID and expected Chat revision. Require Chat to reject conflicting sends during transfer and durably acknowledge cleanup by operation ID so retries can recover a prior result. Keep file ownership and draft invalidation inside Agent Chat (agent-chat-app/mods/agent-chat/attachments.js:7–13,58–73). Specify how pending work resumes after management is re-enabled.

### Session prerequisites could disable unrelated worktree commands
- Severity: Minor
- Challenge: The same client version check guards every worktree caller (powermods-core-app/client/core.js:7–24). The required worktree integration and client synchronization rules in AGENTS.md:116–122 affect many unrelated mods (tools/sync-core-client.mjs:12–27). Applying the session version or daemon prerequisite in core() would spread that dependency to them.
- Alternative or requirement: Scope capability and management checks to sessions(). Resolve the API on each call because reload replaces it (powermods-core-app/mods/powermods-core/api.js:1–5). Register session consumers in the existing synchronization script. Verify worktrees remain available with management disabled or an older Core.

End of report.
