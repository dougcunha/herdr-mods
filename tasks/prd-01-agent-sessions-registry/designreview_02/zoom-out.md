# Goldfish zoom-out — designreview_02

Target: tasks/prd-01-agent-sessions-registry/prd.md

## Findings

### Removal of an inactive, unbound Structured chat lacks an acceptance case
- Severity: Major
- Scope: `prd.md#FR-02`, `prd.md#FR-06`, `prd.md#FR-10`, `prd.md#FR-11`
- Fact: FR-06 imports unbound chats. FR-02 requires independent evidence tied to a current source lifetime for deletion. An inactive chat whose provider never returned an ID may have no such lifetime left. Agent Chat assigns a local ID before provider identification (`agent-chat-app/mods/agent-chat/helper/server.mjs:134–137`, `agent-chat-app/mods/agent-chat/helper/session.mjs:52`) and supports removal by local identity, inactivity and revision (`server.mjs:208–223`). The PRD does not say whether that evidence suffices for local removal.
- Impact: A client could permanently prevent someone from deleting a failed first prompt, or treat permission to remove a local chat as authority over a guessed provider match.
- Recommendation: Specify the outcome for an imported, verifiably inactive Structured chat with no provider ID. Allow confirmed removal of its independently identified local data at the current revision, preserve all possible provider matches and reject stale confirmation after a late binding. Verify that replay cannot restore the removed local data.

End of report.
