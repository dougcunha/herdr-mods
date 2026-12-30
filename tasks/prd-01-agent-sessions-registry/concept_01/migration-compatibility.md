# Lens migration-compatibility — concept_01

## Findings

### Old windows can bypass ownership during rollout and rollback
- Severity: Major
- Challenge: A daemon handshake gates only clients that use it. Agent Chat can disconnect and delete directly (agent-chat-app/mods/agent-chat/helper/server.mjs:195–224), and Agent Resume can automatically restart a labeled session on startup (agent-resume-app/mods/agent-resume/main.js:40–44,58–59,96–104). An old window or a downgrade during a pending handoff could restart the source after exit confirmation or remove the destination's history. Repeating an import cannot undo either action.
- Alternative or requirement: Keep initial imports observational until the execution paths participate. Define the cutover boundary across windows and helpers, require incompatible writers to exit before enabling transfers, and drain or reconcile pending operations before disablement or downgrade. Preserve legacy data formats and refuse writes to an unsupported registry schema. Exercise rollback after source exit and before destination acknowledgement.

### Structured summaries omit binding and remote identity
- Severity: Major
- Challenge: The existing list omits provider session ID and saved host (agent-chat-app/mods/agent-chat/helper/server.mjs:73–74,117–121). The helper checks the saved host on send (lines 140–143), and the provider ID may arrive later (agent-chat-app/mods/agent-chat/helper/session.mjs:51–52). Importing summary rows once can pass a count check while leaving a duplicate provisional card or associating an old machine name with a different host.
- Alternative or requirement: Specify a versioned metadata export from Agent Chat keyed by chat ID with saved host identity, provider ID when available and a change marker. Reconcile updates to existing source IDs, including late bindings. Preserve unresolved rows offline without invoking attach, which checks live paths and hosts (helper/server.mjs:153–157). Treat an unsupported export as incomplete migration.

### Terminal labels are a transient migration source
- Severity: Major
- Challenge: Agent Resume removes labels on exit and may record no session ID (agent-resume-app/mods/agent-resume/main.js:11–14,89–94,140–145). Codex labels can derive from folder and time matching (agent-resume-app/README.md:109–111). A label left by an older release could already point at the wrong session. Closed sessions without labels cannot be recovered from this source, and importing all transcripts would violate BD-03.
- Alternative or requirement: Define default coverage as surviving Herdr evidence at import time. Distinguish inferred or unknown legacy labels from verified bindings. Preserve provisional observations across retries with a durable source identifier independent of terminal address, or defer ambiguous matches. Test a stale label against an existing Structured row and a no-ID terminal across restart.

### A lost deletion acknowledgement can strand cleanup
- Severity: Major
- Challenge: The helper commits row deletion before returning success (agent-chat-app/mods/agent-chat/helper/server.mjs:208–225). A retry calls load first and throws “Chat not found” (lines 90,195). After a crash in that interval, the daemon cannot distinguish completed cleanup from missing chat rows with leftover attachment copies.
- Alternative or requirement: Persist the operation ID and cleanup inventory before removing rows. Make retries report completed cleanup or resume outstanding work after restart. Retain minimal durable suppression for the old source and verified binding across migration replays until deliberate restoration. Test a crash after the chat commit and before the daemon receives acknowledgement.

### A shared client version bump could disable worktrees
- Severity: Minor
- Challenge: The repository requires synchronized Core clients for worktrees (AGENTS.md:119–122). A single minimum version guards both existing worktree accessors (powermods-core-app/client/core.js:7–24). Raising it for sessions would break worktree clients against an older mounted Core during a partial update.
- Alternative or requirement: Keep the existing worktree minimum and check session capability separately. Verify an updated client against a version 1 Core with registry access unavailable.

End of report.
