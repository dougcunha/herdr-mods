# Goldfish comprehension — designreview_02

Target: tasks/prd-01-agent-sessions-registry/prd.md

## What it proposes

People can accidentally return to the wrong conversation when two agents share a folder. A registry accessed through PowerMods Core would give each conversation a durable identity, track its execution owner and authorize competing actions across windows. Two clients would exercise the rules for import, handoff, restart and deletion before later slices connect discovery, execution and navigation.

## How the current system works, according to the artifacts

Agent Resume associates terminal activity with candidate provider sessions using folder and time. Its in-memory record of previously claimed Codex IDs protects against reassignment for two days. Agent Chat retains Structured history separately, and Session Hub can launch a provider session independently. Core already offers a local helper for context probes, which users can disable.

## Terms reviewed

- Host and services include Herdr, the kit, layout blocks, PowerMods Core, the Node daemon, context probes, heartbeats, Agent Resume, Agent Chat, Session Hub, Continue and Daily Log.
- Execution concepts include providers (Codex, Claude Code, Antigravity and OpenCode), CLI, Terminal, Structured, helper, conversation, provider ID, account, terminal address, label, /new, source lifetime, owner, handoff, grant and activation.
- Registry concepts include provisional and verified associations, source identity, machine, repository, worktree, checkout, branch, history link, user name, import outcomes, replay, Core and Chat revisions, incompatible writers, reconciliation, Stop and delete, and exclusion keys.

## Findings

### The rollout gate does not identify which writers must exit
- Severity: Major
- Scope: `prd.md#FR-13`
- Fact: The transfer gate requires incompatible writers to exit. The sources describe a provider writer lock that can persist after terminal exit (agent-chat-app/HANDOFF.md, Follow-up validation), a helper that changes chat history and an independent Session Hub launch path. The PRD does not distinguish which of these actors the gate covers or whether it applies to one conversation or all transfers.
- Impact: One reader could block every transfer while an unrelated CLI is running. Another could check only a provider lock and allow an older client to bypass ownership decisions.
- Recommendation: Identify the actors subject to the rollout gate, the behavior that makes a writer incompatible and the scope of the block. Give one mixed-version example with the expected transfer decision.

### Incomplete import has no stated effect on readiness
- Severity: Major
- Scope: `prd.md#FR-06`, `prd.md#FR-12`, `prd.md#FR-13`
- Fact: An unreadable expected source makes import incomplete. Migration is an unavailable state that prevents grants. The PRD does not say whether an incomplete import keeps the registry in migration or allows management of verified records from readable sources.
- Impact: With an unreadable Structured store and two verified terminal records, clients could reach opposite decisions on whether a terminal transfer is eligible.
- Recommendation: State which actions remain available in this partial-import case and what event restores normal readiness.

### The name preserved during a mode change is ambiguous
- Severity: Minor
- Scope: `prd.md#FR-03`
- Fact: “User name” could mean a person's account name or a name they assigned to the conversation. Session Hub distinguishes row.name, row.title and row.account in session-hub-app/mods/session-hub/continue.js.
- Impact: A reader cannot tell which value to compare before and after a handoff.
- Recommendation: Name the intended value explicitly and distinguish it from the displayed title and provider account.

End of report.
