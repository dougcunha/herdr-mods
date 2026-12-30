# Workflow — 01-agent-sessions-registry

## Human decisions

- DEC-01 (2026-12-29, HIL 0). The owner selected EGM for all slices ("Vamos de egm"). Use monitored mode. See tasks/triage-log.jsonl.
- DEC-02 (2026-12-29, slicing). The owner replied "1" to the numbered options for five, seven or three PRDs. This approves the five outcomes and dependencies below. Registry placement and implementation remain open.
- DEC-03 (2026-12-29, interview). The owner requested interactive questions and reported they were invisible in both clients. Use visible numbered questions until the client supports them. The owner answered the numbered fallback.

- DEC-04 (2026-12-29, registry interview round 1). The owner answered "1A 2C 3A 4A". See brief.md BD-02 through BD-05 for the exact scope. Import discovery belongs to 02 and presentation to 04 and 05. Registry placement remains open.

- DEC-05 (2026-12-29, registry interview round 2). The owner restated the four prompts in order and chose A, A, A, B (Q5–Q8). See brief.md BD-06 through BD-09. Confirmed removal must delete local Herdr data and preserve provider originals.

- DEC-06 (2026-12-29, registry interview round 3). The owner answered Q9–Q12 in order with separate machine histories, starting folder outside Git, confirmed Stop and delete, and deliberate reimport or resume only. See brief.md BD-10 through BD-13. No registry owner has been selected.

- DEC-07 (2026-12-29, Q13). The owner selected "A. PowerMods Core" as the canonical session registry owner. See brief.md BD-14. The choice leaves storage, helper access and layout availability open.

- DEC-08 (2026-12-29, Q14). The owner answered "B" to the persistence options. Only the existing PowerMods Core daemon accesses registry SQLite. See brief.md BD-15. The choice does not authorize changing any live setting.

- DEC-09 (2026-12-29, Q15 B and Q16 B). The owner requires disabling session management before switching off the daemon and requires the PowerMods Core block in custom layouts. See BD-16 and BD-17. No changes to installed settings or layouts were authorized.

- DEC-10 (2026-12-29, HIL Hypothesis). The owner chose the six independent lenses and continuation in the same session. This authorizes concept review only.

- DEC-11 (2026-12-29, HIL Brief). The owner approved the reviewed brief with all proposed changes and requested PRD 01 in this session. Reviewed hash in concept_01/round.md. Approved SHA-256 after recording acceptance: 6a7212045c0bf5535133aa2269b8e2dcacc55f957cb45384b31e8d54b3e5f1ab. No implementation authorization.

- DEC-12 (2026-12-29, design resolution). The owner approved all five edits DR01-01 through DR01-05 and requested a second independent review in this session. This clarifies the local deletion boundary in BD-09 by preserving independent Daily Log activity. Close view keeps active work running. Preserve known account context, invalidate old grants on /new and document the existing mitigation.

- DEC-13 (2026-12-29, round 2 resolution). The owner answered "1A 2A", approving DR02-01 through DR02-04 and continuing here. Restrict the registry to inspection and retry during incomplete import, allow local-only removal of verified inactive unbound chats, scope incompatible writers and clarify the user-assigned conversation name. The design cap decision remains separate.

- DEC-14 (2026-12-29, product design cap). The owner answered "1A 2B", authorizing one extra independent product review and ending this session. Start the extra round in the next session. Do not ask for the cap decision again.

- DEC-15 (2026-12-29, round 3 resolution). The owner chose "Aplicar todas as edições" for the 15 findings of designreview_03. This approves the 9 FIX edits and the proposed answers to the 6 ESCALATE items: session management is one Core setting per computer, on by default except where the person had turned the daemon off, and this slice delivers the contract, the setting and the Core status (DR03-02); one registry per desktop computer, with no coordination between 2 desktops that reach one remote conversation (DR03-03); 3 evidence classes for "verified" (DR03-04); a provider with no class (a) or (b) evidence, Codex today, needs one confirmation by the person before transfer, stop or delete (DR03-05); incompatible instances are recognized by 2 signals, and the rollout has an explicit step to reload every window (DR03-07); the global block of DEC-13 stays, with its reason recorded and automatic restart suspended during it (DR03-08). Exact text: designreview_03/designreview.md under Proposed edits.

- DEC-16 (2026-12-29, product design cap, extra round). The owner chose "Aceitar com pendências". The product review of PRD 01 ends as ACCEPTED WITH PENDING ITEMS: the 15 edits of DEC-15 have no independent re-audit. Present them at the joint HIL 1. The owner also chose to continue in the same session. This does not approve the PRD.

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

## Recovery events

- REC-01 (2026-12-29). A Claude Code session resumed the feature from D:/MyProjects/herdr-mods (branch beta), because the SDD skills are installed only there. It writes by absolute path inside this workspace only. The checkpoint, the brief hash (DEC-11) and HEAD e89ba90 matched. It ran designreview_03 under DEC-14 with 2 fresh Goldfish. The round is not clean: 15 findings (9 Major, 6 Minor), 6 of them ESCALATE, and churn on DR03-08 against the DR02-01 fix.

- REC-02 (2026-12-29). Slice 02 found facts and took decisions that this PRD must follow before the joint HIL 1 (slice 02 workflow.md FACT-01, FACT-02, DEC-15 to DEC-20; slice 02 prd.md, Constraints and dependencies). Four texts of prd.md are affected: (1) FR-02 says "Codex is such a provider today: its hooks cannot know the terminal", which a test contradicts: a Codex 0.180.0 session start hook reports its own terminal and session ID. (2) FR-08 must name the Resume button of Agent Resume among the entry points that need a grant. (3) The rule that verified evidence is tied to the current source lifetime must say that, for a restart grant, the evidence is the last hook report of the terminal before it lost its shell. (4) The default of session management must be off on a computer that lacks a prerequisite of the Core daemon (Node.js 22 or newer, a shown layout with the PowerMods Core block). The edits of DEC-15 that concern Codex confirmation by the person (DR03-05) need a review against these facts. These are material changes: they pass through sdd-create-prd with an update and a product review before the joint HIL 1. Not applied yet.

## Next step

The product review of this PRD ended as ACCEPTED WITH PENDING ITEMS (DEC-15, DEC-16). Revised prd.md SHA-256: ff1ceb3f882d4c14d7cb68878abe8ae5d0773fb56f0bcdd3d19c267cf568785e. The PRD is not approved: the joint HIL 1 remains pending until slices 02 to 05 have reviewed PRDs. Continue the run with the Elephant Phase of 02-agent-sessions-recovery. At the joint HIL 1, present the pending items of designreview_03/designreview.md under Accepted pending items.
