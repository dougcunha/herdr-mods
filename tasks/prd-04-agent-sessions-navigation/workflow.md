# Workflow — 04-agent-sessions-navigation

## Human decisions

- DEC-01 (2026-12-29, HIL 0). The owner selected EGM for all slices ("Vamos de egm"). Use monitored mode. See tasks/triage-log.jsonl.
- DEC-02 (2026-12-29, slicing). The owner replied "1" to the numbered options for five, seven or three PRDs. This approves the five outcomes and dependencies below. Registry placement and implementation remain open.
- DEC-03 (2026-12-29, interview). The owner requested interactive questions and reported they were invisible in both clients. Use visible numbered questions until the client supports them. The owner answered the numbered fallback.

## Approved scope

| Slice | Owned outcome | Depends on |
| --- | --- | --- |
| 01-agent-sessions-registry | Keep one stable identity per conversation across terminal and Structured execution. Define the shared contract, persistence, and preservation of existing records. | None |
| 02-agent-sessions-recovery | Let Agent Resume discover and recover sessions without false matches, including when Agent Chat is disabled. Own recent-session discovery and restart behavior. | 01 |
| 03-agent-sessions-execution | Coordinate creation, exclusive ownership, handoff, cancellation and termination. Handle locks, provider capabilities, remote limits and failures without duplicate sends. | 01, 02 |
| 04-agent-sessions-navigation | Keep one card, name, position and focus in Agent Cards, Kanban and Agent Wall as the session changes execution mode. | 01, 02, 03 |
| 05-agent-sessions-chat | Expose Chat and Terminal with preferences and fallback behavior. Preserve access to earlier chats through common navigation before retiring the separate list. | 03, 04 |

## Worktree

Use D:/MyProjects/herdr-mods-agent-chat on feat/agent-chat. Base e89ba90 already has local changes in agent-chat-app, agent-resume-app, agent-wall-app, dock-app, kanban-app and mods-hub-app. See agent-chat-app/HANDOFF.md. Preserve those changes and the separate Pilot workspace. This request covers planning only. No release, commit, push, setup bump or installation.

## Next step

Wait for earlier concept and PRD drafting in the approved order. Then start the concept interview for this slice. Require hypothesis and brief decisions for each slice and a joint product review gate after all five PRDs.
