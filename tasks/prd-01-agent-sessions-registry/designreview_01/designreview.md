# Design review — 01-agent-sessions-registry — designreview_01

- Scope: product
- Target: tasks/prd-01-agent-sessions-registry/prd.md
- Round: 1 of 2. No previous round.
- Base: HEAD e89ba901fed5bcebb32ef045d18cc6a1a6a24b4a
- Target artifacts: prd.md sha256 c5689a7c211695fe3b61839f84c7d788115549b184d2661195d548a6804637ca
- Clean round: no. Consecutive clean rounds: 0
- Resolution applied: yes
- State: IN PROGRESS

## Git status --porcelain

~~~text
 M agent-resume-app/mods/agent-resume/main.js
 M agent-resume-app/mods/agent-resume/scanner.js
 M agent-resume-app/tests/resume.test.mjs
 M agent-wall-app/README.md
 M agent-wall-app/RECIPE.md
 M agent-wall-app/layouts/agent-wall.json
 M agent-wall-app/mods/agent-wall/kit.json
 M agent-wall-app/mods/agent-wall/main.js
 M agent-wall-app/mods/agent-wall/target.js
 M agent-wall-app/preview-src.png
 M agent-wall-app/preview.png
 M agent-wall-app/tests/target.test.mjs
 M dock-app/README.md
 M dock-app/layouts/main-dock.json
 M dock-app/preview-src.png
 M dock-app/preview.png
 M kanban-app/README.md
 M kanban-app/RECIPE.md
 M kanban-app/layouts/kanban.json
 M kanban-app/mods/kanban/kit.json
 M kanban-app/mods/kanban/main.js
 M kanban-app/preview-src.png
 M kanban-app/preview.json
 M kanban-app/preview.png
 M mods-hub-app/mods/mods-hub/icons.js
 M tasks/triage-log.jsonl
?? agent-chat-app/
?? agent-wall-app/mods/agent-wall/view-switch.js
?? mods-hub-app/mods/mods-hub/icons/chat.svg
?? tasks/prd-01-agent-sessions-registry/
?? tasks/prd-02-agent-sessions-recovery/
?? tasks/prd-03-agent-sessions-execution/
?? tasks/prd-04-agent-sessions-navigation/
?? tasks/prd-05-agent-sessions-chat/
~~~

## Lenses

| Lens | State | File | Blocker | Major | Minor |
| --- | --- | --- | ---: | ---: | ---: |
| comprehension | completed | [Report](comprehension.md) | 0 | 3 | 0 |
| zoom-out | completed | [Report](zoom-out.md) | 0 | 2 | 1 |

## Comprehension paraphrase

## What it proposes

Herdr should recognize a conversation across terminal changes, restarts and transfers even when two conversations look alike. A registry behind PowerMods Core will preserve history links, distinguish tentative matches from verified ones and authorize only one competing action at a time. Independent clients will test the registry before later features connect discovery, execution and navigation.

## How the current system works, according to the artifacts

Agent Resume infers which Codex conversation belongs to a terminal using folder and timing evidence. A previous mistaken association led someone to unrelated work, and the cited incident report describes a temporary in-memory guard against reusing claimed IDs. Session Hub can resume provider history independently, while Agent Chat keeps Structured chats in a separate store. Core currently offers an optional local daemon for context probes.

Comparison with the intent: matches. The reader correctly separated registry decisions from later discovery, process control and navigation. Both lenses identified the same migration gap. Six raw findings yield five distinct items.

## Findings

| ID | Lens | Severity | Scope in prd.md | Fact | Status | Category | Justification | Proposed edit | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DR01-01 | Both | Major | OBJ-03, FR-06, FR-07, FR-11 | The import denominator and Daily Log deletion boundary are unspecified. | new | ESCALATE | The optional Daily Log copies labels and can outlive them for 90 days. Its session ID alone cannot prove ownership (daily-recorder.js:3–10,55–76). | Append to FR-06: Count each surviving Agent Resume terminal record and each stored Structured chat by source identity. An absent optional installation contributes no inputs. An expected but unreadable source is incomplete. Daily Log alone contributes zero inputs. Copies of a label never corroborate that label. Append to FR-11: Exclude Daily Log activity records from conversation deletion and disclose their separate retention in the confirmation. | Applied by human decision DEC-12 |
| DR01-02 | comprehension | Major | FR-10, FR-11 | Closing a view may hide a live owner or accidentally allow another launch. | new | ESCALATE | The owner decided retention on close but did not specify permission to interrupt work. | Append to FR-10: Closing a view leaves a running owner active. Continue returns the existing owner. Mark a conversation closed only after confirmed execution end with no transfer pending. A pending transfer returns its current status. Unverified ownership blocks a second launch. | Applied by human decision DEC-12 |
| DR01-03 | zoom-out | Major | FR-02, FR-05, FR-08 | A known non-default account may be missing when the destination starts. | new | ESCALATE | Session Hub checks saved account availability (session-hub-app/mods/session-hub/continue.js:34–40). Extending this prerequisite to every managed entry point changes acceptance. | Append to FR-08: Preserve the verified account context where known. Before interrupting the source, block the grant if the required account is missing, conflicting or cannot be selected. Report the reason without credentials. Test removal of a saved non-default account while the default remains available. | Applied by human decision DEC-12 |
| DR01-04 | comprehension | Major | FR-01, FR-02, FR-08 | The terminal and process can survive a change of conversation. | new | FIX | Clarifies the existing ban on stale evidence and grants. | Append to FR-01: A source lifetime covers one conversation in one execution, ending on execution replacement or a new conversation in that process. On observing /new, invalidate prior evidence and grants for that execution immediately, even before the new provider ID arrives. Keep the new observation provisional until verified. | Applied by human decision DEC-12 |
| DR01-05 | zoom-out | Minor | Problem and context | The incident description omits the existing mitigation. | new | FIX | Readers need to distinguish the verified incident fix from the remaining durability gap. | Insert after the incident: Agent Resume now remembers claimed IDs in memory for two days, which prevented reassignment in the retest. That protection does not establish durable ownership across windows or restarts. | Applied by human decision DEC-12 |

## Settled findings

None. All five changes applied under DEC-12 and sent for re-audit. Revised PRD SHA-256: 05e05119b34f7072248b477e422c3d18fcc34dceccb95cc324f79ebb28ebf3e8.

## Limitations

None. Both reports are complete. Target hash and worktree status matched the reservation.
