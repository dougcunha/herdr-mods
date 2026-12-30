# Brief — Agent session registry

- State: approved
- Originating request: Give a conversation a stable identity so people can move between Chat and Terminal without managing two lists or losing their history.
- Date: 2026-12-29

## Overview

People using Herdr can have two Codex conversations in one project. When one terminal closed during a handoff, Agent Resume associated its session with the other terminal. Returning to Terminal then focused the wrong conversation. Agent Resume now remembers claimed IDs in memory. Structured chats also have their own saved rows and sidebar. Neither an address nor a working folder reliably identifies a conversation across these transitions.

The registry must give Agent Resume, Agent Chat and the three layouts a consistent way to refer to a conversation. The owner approved planning this as the first of five slices. PowerMods Core owns the registry. Its existing local daemon is the only process that accesses the registry database across Herdr windows.

## Anchored hypothesis

If PowerMods Core gives each conversation a stable identity and its daemon coordinates registry writes across windows, people can switch between Chat and Terminal without losing their card or opening a different conversation. The test is to move one of two Codex conversations in the same folder in both directions, restart Herdr and recover both with their original histories and no duplicate cards. If Core or the daemon is unavailable, the switch must fail before interrupting the current agent.

## First technical proposal

Approved with the amendments in Lens analysis. BD-14 through BD-17 establish ownership, access and prerequisites.

    Agent Resume (discovery)       Agent Chat (execution and messages)
                    \                 /
                     Core session API  <--- Cards, Kanban, Wall
                             |
                   mounted Core status block
                             |
                   existing local Core daemon
                             |
                  registry SQLite (metadata only)

### Availability and settings

Expose a versioned sessions API alongside worktrees in powermods-core-app/mods/powermods-core/api.js:18–26 and check its presence through powermods-core-app/client/core.js:12–23. The Core status block owns daemon startup, heartbeat and release (powermods-core-app/mods/powermods-core/main.js:57–67,126). Check registry support in the daemon handshake separately from the context probe route (daemon.js:372–377 and daemon-server.mjs:14,447,500 in that folder).

Keep an existing daemon opt-out. Require enabling the daemon before enabling session management. While management is enabled, block the daemon off action and explain the required order in Settings (powermods-core-app/mods/powermods-core/kit.json:50–55). Disabling management stops new registry operations and preserves existing records. A custom layout missing Core should explain how to add the status block. The consumer cannot start a replacement service. On outages, keep existing terminals usable, suspend registry mutations and reconcile current state after reconnecting.

### Identity and history

Allocate a local conversation ID even before the provider returns an ID. Bind the provider, machine and verified session ID to that record on confirmation. Treat terminal addresses, process IDs and working directories as observations. Conflicts require verification before attaching, stopping or sending. A provisional card may merge with one verified existing record. A confirmed /new starts another record. Enforce uniqueness for verified bindings across windows. Agent Resume supplies observations from agent-resume-app/mods/agent-resume/main.js:124–138.

Group records by machine and repository across worktrees. Retain the observed branch, starting directory and last worktree path so a missing worktree does not erase history. Outside Git use the starting folder. Only allow a replacement path on explicit selection and provider support. Offline history exposes known metadata and disables resume.

Import metadata from existing Herdr records and Structured chats in repeatable batches keyed by source identity. Preserve existing messages and source IDs in Agent Chat (agent-chat-app/mods/agent-chat/helper/server.mjs:29–45,151–196). Repeating migration must not duplicate records. Reconcile counts and ambiguous bindings before retiring any old navigation. Import unrelated CLI history only on request.

### Ownership and failure recovery

Use a revision and operation ID for each change of execution owner. The daemon verifies the revision and records pending work before the execution layer can stop the verified source. Confirm exit before activating the destination. If the response is lost, query the pending operation and actual provider state before continuing. Another window cannot start a competing transfer. Slice 03 implements process control around agent-chat-app/mods/agent-chat/main.js:192,221–229. A failed transfer leaves one recoverable conversation.

Closing retains history. For confirmed Stop and delete, verify termination first. If stopping fails, preserve history. After confirmation, keep cleanup pending until Agent Chat acknowledges removal of its local conversation data and exclusive attachment copies. Only then finalize registry deletion. Preserve provider originals and shared files. Reject background recreation from a scanned transcript alone. Explicit import, deliberate resume or verified creation of a new conversation can create records. Test stale discovery events, interrupted cleanup and rerunning migration after removal.

### Review cases

Check same-folder sessions across two windows, /new before provider identification, provider ID collision across machines, restart during transfer, repeated migration, unavailable Core, disabled daemon on upgrade, missing worktrees, offline remotes and deletion followed by rescan. Confirm that disabling Agent Resume leaves known records accessible through Core. Verify how each supported layout mounts Core before assuming coverage.

## Goals and non-goals

- Proposed acceptance case. With two Codex sessions in one folder, transfer one twice and restart Herdr. Both retain separate identities and histories. The unrelated session never receives focus or a message intended for the other.
- Preserve the existing Structured records and leave provider transcripts intact.
- Recovery policy, process control, card rendering and UI removal belong to slices 02 through 05.

## Decisions

| ID | Decision | Type | Reason and evidence | Decided by |
| --- | --- | --- | --- | --- |
| BD-01 | Plan shared identity before changing navigation. | Product | Five-slice approval in workflow.md DEC-02 | Owner |
| BD-02 | Give /new a separate conversation identity and keep the prior conversation in history. | Product | A terminal may host successive conversations. Q1 A | Owner |
| BD-03 | Include known Herdr sessions and existing Structured chats by default. Offer explicit import for external CLI sessions. | Product | Keep unrelated CLI history out of the default list. Q2 C | Owner |
| BD-04 | Show a provisional card immediately. Enable handoff only once the provider ID is reliable. | Product | A first prompt may be required to obtain an ID. Q3 A | Owner |
| BD-05 | Closing an agent removes it from active views and keeps it in history until explicit removal. | Product | Closing and removing have different user intent. Q4 A | Owner |
| BD-06 | Group history by repository across worktrees and show each conversation's branch. | Product | Q5 A. Keep conversations distinct within a project. | Owner |
| BD-07 | Keep history after worktree removal and allow explicit selection of a replacement folder when supported by the provider. | Product | Q6 A. Never silently redirect execution. | Owner |
| BD-08 | Show known remote conversations as offline and block resume until reconnection. | Product | Q7 A. No requirement to mirror remote transcripts. | Owner |
| BD-09 | Require confirmation to remove a conversation and delete its local Herdr data. Preserve provider originals. | Product | Q8 B. Hiding the entry alone is insufficient. | Owner |
| BD-10 | Separate histories by machine even for the same repository. | Product | Q9 A. Group worktrees within a machine. | Owner |
| BD-11 | Group non-Git conversations by the directory where each started. | Product | Q10 A. Preserve context outside repositories. | Owner |
| BD-12 | Offer Stop and delete for an active agent with explicit confirmation. | Product | Q11 B. Support one action for both steps. | Owner |
| BD-13 | Restore a deleted entry only on deliberate import or explicit resume. | Product | Q12 A. Background discovery must respect removal. | Owner |
| BD-14 | PowerMods Core owns the canonical session registry and exposes its contract. Agent Resume provides discovery and recovery. Agent Chat retains provider communication and rendering. | Technical | Q13 A. The registry can serve known sessions when Agent Resume is disabled. | Owner |
| BD-15 | Use a Core SQLite database exclusively through the existing local daemon. Require the daemon for all registry operations. Keep provider transcripts and Structured messages separate. | Technical | Q14 B. Centralize writes across windows without a second database access path. | Owner |
| BD-16 | Require the daemon while session management is enabled. Disable session management before turning off the daemon. | Product | Q15 B. Preserve previous opt-outs. | Owner |
| BD-17 | Require the PowerMods Core block in custom layouts for registry access. | Technical | Q16 B. Keep lifecycle control with the mounted Core block. | Owner |

## Interview evidence

The current attach operation matches provider, session ID and machine (agent-chat-app/mods/agent-chat/helper/server.mjs:151–160). Its checks require an existing local folder or a reachable remote identity. Worktrees can be removed independently through PowerMods Core (powermods-core-app/README.md:3–7). History visibility, grouping and permission to resume need separate rules.

The current delete operation removes chat and message rows and clears in-memory session entries (agent-chat-app/mods/agent-chat/helper/server.mjs:208–224). Attachment copies and drafts have separate storage (helper/server.mjs:54–60 and agent-chat-app/mods/agent-chat/attachments.js:7–13). The design must account for conversation-specific copies while protecting source files and other conversations.

A release or stop request alone does not prove termination. If stopping fails or the machine disconnects before confirmation, preserve local history and report the incomplete action. The execution slice owns stop verification. The registry owns deletion and protection against accidental rediscovery. Test a rescan and restart after deletion, followed by explicit import.

PowerMods Core is required by the kit (powermods-core-app/mods/powermods-core/kit.json:5), yet its API depends on the running layout (powermods-core-app/client/core.js:9–16). Agent Resume stops scanning when disabled (agent-resume-app/mods/agent-resume/main.js:33,58). The existing chat helper owns its SQLite database and may shut down when idle (agent-chat-app/mods/agent-chat/helper/server.mjs:29,273).

Core already publishes a versioned API (powermods-core-app/mods/powermods-core/api.js:18–26). Its optional Node daemon is shared across Herdr windows while a Core status block is mounted (powermods-core-app/mods/powermods-core/daemon.js:1–8). Current context probes can run through one-shot calls when disabled (powermods-core-app/README.md:40,95–100). This is a transport precedent. Persistent writes and conflict handling would be new capabilities. A layout without the Core API needs a separate availability policy.

The existing daemon preference defaults to enabled and offers one-shot context probes when disabled (powermods-core-app/mods/powermods-core/kit.json:50–55). The current availability check tests the context probe route (powermods-core-app/mods/powermods-core/daemon.js:372–377). Registry clients must check registry support independently. Disabling or losing the daemon blocks registry operations, including handoff and deletion. Never terminate a running CLI on the assumption that registration succeeded.

## Discarded alternatives

The owner chose separate conversations over a single chain per terminal, opt-in external import over automatic import or exclusion, immediate provisional cards over delayed visibility, and explicit removal over automatic expiry. See BD-02 through BD-05.

The owner declined a separate history per worktree, mandatory restoration of missing worktrees, hiding disconnected machines and list-only removal. See BD-06 through BD-09.

The owner declined merging machines, pooling unrelated folders, requiring a separate close action and automatic reappearance after deletion. See BD-10 through BD-13.

Q13 B would couple the registry to optional Agent Resume availability. Q13 C would give a separate service ownership and a separate lifecycle despite Core already exposing a shared service API. The owner chose Core. A Node helper remains an implementation option under that ownership.

Q14 A adds a second database access path through one-shot Node calls. Q14 C requires coordination across shared-state writers without established transaction guarantees. The owner chose a single daemon for registry access. The existing fallback for unrelated context probes is outside this decision.

Q15 A would allow a required service to be disabled while management remains enabled. Q16 A would require a second lifecycle outside the mounted Core block. The owner selected explicit prerequisites for both.

## Lens analysis

All six independent lenses completed concept_01. No blockers. The reports contain 25 findings (18 major, 7 minor). After merging overlaps there are 18 findings (14 major, 4 minor). Each reference identifies the file under concept_01 and the one-based finding number in that report. See [round record](concept_01/round.md) for the input hash.

### Accepted amendments

These accepted responses amend the first proposal. Slice 01 defines the registry contract and its two-client tests. Slice 02 supplies discovery evidence and intentional import. Slice 03 enforces ownership across Agent Chat, Agent Resume and Session Hub. Slices 04 and 05 present the returned status and actions. The end-to-end switch remains a joint integration gate.

| ID | Lens and finding | Severity | Challenge | Proposed change | Status |
| --- | --- | --- | --- | --- | --- |
| CL01-01 | yagni-reuse #1 | Major | Separate registry acceptance from the live switch | Verify two clients, conflicting revisions, restart with a pending operation, duplicate completion and refusal while unavailable. Keep the live round trip and focus checks as integration gates for slices 03–05. | Accepted |
| CL01-02 | yagni-reuse #2 | Major | External discovery could silently import unrelated chats | Reuse Session Hub selection or readers for intentional imports. Never bulk import its rebuildable index. Rebuilding it cannot recreate deleted conversations. Keep Core usable without the hub. | Accepted |
| CL01-03 | yagni-reuse #3, debt-coupling #2, migration-compatibility #3 | Major | Stale or inferred labels can bind the wrong conversation permanently | Import only surviving Herdr evidence. Agent Resume reports provenance and terminal lifetime. Keep folder and timing matches provisional. Preserve provisional source identity across restarts or defer ambiguous matches. Reject stale observations after /new. Test reversed starts, expired claims and a legacy label conflicting with a Structured row. | Accepted |
| CL01-04 | yagni-reuse #4, performance-resources #1, migration-compatibility #2 | Major | Summary-only imports lose host identity while attaching can load every message | Export versioned, bounded metadata pages keyed by chat ID with saved host identity, optional provider ID and change marker. Reconcile late IDs, preserve unbound rows and mark unsupported exports incomplete. Avoid attach, host contact and transcript reads. Verify bounded memory as transcripts grow. | Accepted |
| CL01-05 | performance-resources #2 | Major | Background discovery can block the scanner | Batch changes outside the scan loop with bounded concurrency, backoff and one reconciliation on reconnect. Preserve distinct creation events. Unchanged scans produce no writes. | Accepted |
| CL01-06 | performance-resources #3 | Major | Bulk work can starve the daemon | Cap rows and encoded bytes below the request limit, yield between short checkpointed transactions and never wait on a provider inside one. Measure heartbeat, probe and handoff latency during imports and stalled cleanup. | Accepted |
| CL01-07 | ux-ergonomics #1 | Major | Identical titles can hide which session is selected | Return title, activity and a stable distinguishing cue. Preserve selection across merges. Test identical titles in both history and confirmation dialogs. | Accepted |
| CL01-08 | ux-ergonomics #2 | Major | Unavailable actions require distinct remedies | Expose allowed actions, execution status and specific reasons for pending identification, conflict, transfer, missing Core or failure. Include keyboard-accessible recovery actions and distinguish empty from unavailable history. | Accepted |
| CL01-09 | ux-ergonomics #3 | Major | A stale deletion dialog can stop newly resumed work | Bind consent to ID, revision and execution state. Refresh and reconfirm on change. Explain local deletion, protect provider history, support keyboard cancellation and show incomplete cleanup after restart. | Accepted |
| CL01-10 | debt-coupling #1 | Major | Session Hub can bypass a pending transfer | Include session-hub-app/mods/session-hub/continue.js:12–46 in the contract. Reserve managed resume through Core and return the current owner or pending state on conflict. Test Continue in another window between source exit and destination activation. Browsing never imports. | Accepted |
| CL01-11 | migration-compatibility #1 | Major | Legacy writers can bypass ownership on rollout or downgrade | Start with observational import. Require incompatible writers to exit before enabling transfers. Refuse unsupported schemas, retain legacy formats and reconcile pending operations before disabling or downgrading. Test rollback between source exit and destination acknowledgement. | Accepted |
| CL01-12 | migration-compatibility #4, debt-coupling #3 | Major | Core and Chat revisions can diverge and a lost deletion response can strand cleanup | Bind operation ID, Core revision, chat ID and Chat revision. Fence conflicting sends during transfer. Agent Chat records cleanup inventory and durable outcomes by operation before acknowledging. Retry only unfinished cleanup after restart or re-enable. Never infer completion from a missing row. Keep minimal opaque suppression keys for removed sources and bindings until deliberate restoration. Retain no deleted content. Test a crash after deletion commit and before acknowledgement. | Accepted |
| CL01-13 | observability #1 | Major | A healthy daemon may have an unusable database | Report registry readiness, capability, last reconciliation, stale status and safe reason codes separately. Verify an unwritable database while probes work, including live asynchronous UI states. | Accepted |
| CL01-14 | observability #2 | Major | A lost acknowledgement can leave no diagnostic trace | Use bounded daemon logs for time, opaque window and operation IDs, revision, phase, rejection or acknowledgement and safe reason. Report pending count and oldest age. Exclude messages, paths, tokens, provider IDs and raw errors. Trace one outcome after restart. | Accepted |
| CL01-15 | yagni-reuse #5, migration-compatibility #5, debt-coupling #4 | Minor | New session requirements could break existing Core clients | Reuse Core checkout and branch utilities. Retain last known grouping on lookup failure. Resolve sessions() afresh per call, check its capability separately and keep the worktree minimum unchanged. Sync new consumers via tools/sync-core-client.mjs and verify --check. Test worktrees on older Core and with management off. | Accepted |
| CL01-16 | performance-resources #4 | Minor | Redraw costs could grow with all retained history | Page indexed history separately from active sessions. Publish revision changes only. Verify stable active response sizes and idle redraw counts. | Accepted |
| CL01-17 | ux-ergonomics #4 | Minor | The existing daemon setting suggests a fallback | Show live effective settings, distinguish probes from registry access and test opt-out upgrades and conflicting changes across windows. | Accepted |
| CL01-18 | observability #3 | Minor | Totals can hide missing conversations | Record one import outcome per source on first run and replay, distinguishing new, linked, merged, suppressed, ambiguous and failed. Distinguish an unavailable source from an empty one. | Accepted |

## Open questions

None at HIL Brief. The owner approved all 18 amendments including Session Hub participation and opaque deletion exclusions.
