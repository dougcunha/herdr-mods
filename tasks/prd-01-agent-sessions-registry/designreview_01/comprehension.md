# Goldfish comprehension — designreview_01

Target: tasks/prd-01-agent-sessions-registry/prd.md

## What it proposes

Herdr should recognize a conversation across terminal changes, restarts and transfers even when two conversations look alike. A registry behind PowerMods Core will preserve history links, distinguish tentative matches from verified ones and authorize only one competing action at a time. Independent clients will test the registry before later features connect discovery, execution and navigation.

## How the current system works, according to the artifacts

Agent Resume infers which Codex conversation belongs to a terminal using folder and timing evidence. A previous mistaken association led someone to unrelated work, and the cited incident report describes a temporary in-memory guard against reusing claimed IDs. Session Hub can resume provider history independently, while Agent Chat keeps Structured chats in a separate store. Core currently offers an optional local daemon for context probes.

## Project vocabulary checked

- Herdr, Terminal, Structured, Agent Chat, Agent Resume, Session Hub, Continue, PowerMods Core, Core block, local helper daemon, context probe and heartbeat.
- Provider, provider ID, conversation, handoff, execution owner, grant, provisional association, source lifetime, /new, Core revision and Chat revision.
- Machine, repository, worktree, starting folder, Herdr evidence, external history, import, reconciliation, close, removal and Stop and delete.

## Findings

### Import eligibility has no source list
- Severity: Major
- Scope: `prd.md#FR-06`, FR-07 and OBJ-03
- Fact: The PRD counts every available input and requires incomplete results for missing sources. It names Structured chats but leaves the other surviving Herdr records unspecified. The cited Core README describes an optional daily-log session file, and the cited Continue code reads terminal labels. Neither establishes whether these count as import inputs.
- Impact: Two clients can report complete coverage over different source sets. One could skip surviving records or classify a normal absence of optional data as an incomplete migration.
- Recommendation: Name the eligible record families, distinguish optional sources from expected sources and define which inputs count toward OBJ-03. Leave file formats to the TechSpec.

### The lifetime used to validate an observation is ambiguous
- Severity: Major
- Scope: `prd.md#FR-01`, FR-02 and FR-08
- Fact: The text refers to the same lifetime and the current source lifetime. The cited Codex matcher describes /new as a new session within the same agent. The PRD does not say which boundary invalidates an earlier confirmation when the terminal and process both survive.
- Impact: A client could reuse the previous conversation's confirmation for a new provisional observation before the next provider ID arrives.
- Recommendation: Define the lifetime in conversation terms and state which evidence or grants become unusable when a new conversation starts within a running process.

### Closing a running conversation has no stated effect on ownership
- Severity: Major
- Scope: `prd.md#FR-10` and FR-11
- Fact: Closing hides a conversation from active results. Only Stop and delete specifies termination. The PRD leaves open whether Close is available to a running owner and what another window sees if it requests Continue afterward.
- Impact: One implementation could hide a running process while another stops it or releases its ownership. These outcomes differ for both work in progress and duplicate launch prevention.
- Recommendation: State the precondition for Close, its effect on execution ownership and the expected response to Continue while any prior owner is still running.

End of report.
