# Design review — 02-agent-sessions-recovery — designreview_04

- Scope: product
- Target: tasks/prd-02-agent-sessions-recovery/prd.md
- Round: 1 of 2, new cycle after the redraft of DEC-15. Previous round of the cycle: —
- Base: HEAD e89ba901fed5bcebb32ef045d18cc6a1a6a24b4a
- Target artifacts: prd.md sha256 f825d1bcb310584988afd577d24b5914d4971f3a0a37cedc6d4255238c4751c3
- Clean round: no. Consecutive clean rounds: 0
- Resolution applied: yes
- State: IN PROGRESS
- Revised prd.md sha256 after the resolution: 311d56f85f39b8a58d2b33360d9401f7a42872310ca043a665c6e004b6fc027e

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
| comprehension | completed | [Report](comprehension.md) | 0 | 10 | 4 |
| zoom-out | completed | [Report](zoom-out.md) | 1 | 6 | 1 |

The 22 raw findings yield 16 distinct items (1 Blocker, 11 Major, 4 Minor). Both lenses reported the hook check, the facts behind Table A that have no stated storage, the journal, and the causes of Table C that need observations which nobody supplies.

## Comprehension paraphrase

### What it proposes

Agent Resume can attach the wrong provider session to a terminal, mainly for Codex, where it guesses from folder and start time. The slice removes that guess, adds a Codex session start hook, and classifies every binding as verified or unconfirmed (or the terminal as without an ID) by the evidence behind it. Restarts after a reboot follow a fixed table, the panel shows why a terminal did not restart or is not verified, and a journal records each change. The same rules feed the registry of slice 01 when it is on, and apply alone when it is off.

### How the current system works, according to the artifacts

Hooks (Claude Code, Antigravity) and a TUI plugin (OpenCode) write `resume.*` labels on the herdr-core terminal. For Codex, and for any agent without a hook, the Agent Resume block records the terminal itself; for Codex it matches session files by folder and time. Every 3 s the scanner looks for a labeled terminal with a new shell pid and no agent, and types the resume command, or the "last session" command when there is no ID and the folder has one agent of that kind. Nine other mods read these labels, and slice 01 (not built by this slice) defines a registry with owners and grants.

Comparison with the intent: matches. The reader states the removed guess, the Codex hook, the 3 states, the restart table and the 2 modes as the owner decided them. No divergence finding.

## Findings

The proposed text of the whole PRD is [prd.proposed.md](prd.proposed.md). The column Proposed edit names the part of that file that answers each item.

| ID | Lens | Severity | Scope in prd.md | Fact | Status | Category | Justification | Proposed edit | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DR04-01 | both | Blocker | FR-02, Assumptions (A3) | The check "the hook process descends from the shell of the terminal" does not stop a hook of a shared daemon that the same terminal started, and the test did not record which process starts the hook, so the check can also reject every real report. | new | ESCALATE | The check was a mechanism of the session, not a tested fact. A rule by version is a new obligation: the Codex hook counts only from a tested Codex version, 0.180.0 first; on an older Codex no hook is installed and a Codex marker is ignored. | FR-02, NFR-05, Assumptions (fact, A2, A3), Discarded alternatives | applied by human (DEC-17) |
| DR04-02 | zoom-out | Major | FR-18, FR-02, Out of scope | A one-shot Codex run or a sub-agent inside a terminal fires the hook and can replace the labels of the agent of that terminal. The existing hook excludes these runs for Claude Code and Antigravity (herdr-agent-resume.ps1:88–89,240–253). | new | FIX | The same rule for Codex, and the case in OBJ-01. | FR-02, OBJ-01, A1, Out of scope | applied by human (DEC-17) |
| DR04-03 | zoom-out | Major | Table B row 4, FR-06, FR-19, US-05 | An unconfirmed label of the old Codex match still restarts automatically. With one terminal left, which is the recorded incident, the wrong session resumes at the first reboot after the upgrade. | new | ESCALATE | The owner approved the restart of an unconfirmed bound ID (DEC-09). Proposal: an unconfirmed Codex binding never restarts automatically; the person uses Confirm or Resume once. The other 3 providers keep the restart, because a hook wrote their old labels. | Table B row 4, Table C, US-05, OBJ-01, Discarded alternatives | applied by human (DEC-17) |
| DR04-04 | zoom-out | Major | FR-05, Table B row 6, FR-14 | The automatic "last session" command stays for 3 providers, against the rule of the slice. Its 3 conditions do not show which conversation the command opens. | new | ESCALATE | The owner kept this command for an agent without a hook in the concept interview. Proposal: no automatic "last session" for any provider, the setting "Auto resume the last session" removed, and the Resume button kept as a deliberate act with a warning text. | FR-05, Table B row 2, FR-15, User experience, Discarded alternatives | applied by human (DEC-17) |
| DR04-05 | both | Major | Table A rows 2 to 5, FR-10, FR-12, FR-15, US-04 | Rows 2 to 5 need facts with no stated storage: that Agent Resume typed a restart, that a command already counted, that the person confirmed. The scanner reads only the command that started a terminal, not a command typed in a shell. An old command can verify a stale ID. | new | FIX | Every fact moves into the labels. A restart never changes the state, because the marker survives a reboot. The state label records a confirmation by the person. A command is no longer evidence: the hook reports a resumed session at its first prompt, and a label from the command that started a terminal is unconfirmed. | Terms, FR-01, FR-09, FR-10, FR-12, Table A, US-04 | applied by human (DEC-17) |
| DR04-06 | both | Major | OBJ-04, FR-17, FR-14, FR-16, NFR-03, Constraints | The journal adds a record to the store of slice 01, does not exist without the registry, conflicts with the privacy rule of the registry PRD, and makes the card reason depend on it. | new | ESCALATE | The owner approved the journal and its bounds (DEC-09). With no inference, the labels say how a binding was verified. Proposal: remove the journal, take the card cause from Table C in both modes, and leave the diagnostics of grants to the registry PRD. | OBJ-04, FR-17 removed, FR-16, NFR-03, NFR-06, US-07, Out of scope, Discarded alternatives | applied by human (DEC-17) |
| DR04-07 | both | Major | Table C rows "No ID", FR-16, NFR-06 | The 3 causes "no prompt yet", "hook not installed" and "hook does not report" need the time of the last prompt and a read of the provider configuration on each machine. No requirement supplies them. | new | FIX | One cause, "the hook has not reported for this conversation", with one next step. The stored hook failure of NFR-06 leaves. | Table C, NFR-06 | applied by human (DEC-17) |
| DR04-08 | comprehension | Major | US-03, FR-09, Table A, Table C | US-03 says that the next prompt reports the session after Forget. A hook reports once for each conversation. | new | FIX | After Forget the ID returns at the next conversation or resume. | Terms (Hook), US-03, FR-09, Table C | applied by human (DEC-17) |
| DR04-09 | comprehension | Major | FR-15, FR-18, FR-19, Table C | The PRD does not say whether the scanner still records a Codex terminal that has no labels when the setting "Agents without a hook" is off, as it does today. | new | FIX | It does, as today. | FR-15 | applied by human (DEC-17) |
| DR04-10 | comprehension | Major | OBJ-02, FR-16, Table B, Table C | Table C has no row for a refused "last session" restart, for "Auto resume" off, for a failed resume, or for Antigravity before its first prompt, and it does not say which row wins. | new | FIX | Rows added or merged, and the first row that fits wins. | Table B, Table C, FR-16 | applied by human (DEC-17) |
| DR04-11 | comprehension | Major | FR-06, FR-14, FR-15, OBJ-03 | "Not available for a time" blocks every restart and "lacks a prerequisite" allows restarts without a grant. No criterion separates them, and "Core block not shown" is a property of one window. | new | ESCALATE | This refines DEC-10. Proposal: only the setting decides the mode, for the whole computer. With session management on, a window that cannot reach the registry does not restart automatically. The case of a computer without a prerequisite moves to the registry PRD: its default must be off there. | FR-06, FR-14, OBJ-03, Constraints | applied by human (DEC-17) |
| DR04-12 | comprehension | Major | FR-11, User experience, Table C | A card of another machine is "read-only", but its causes end with Forget, and the scanner restarts remote terminals. | new | FIX | Every fact is in the labels of the terminal, which every computer reads the same way. A remote card has the same actions as a local one. | FR-11, Table C, User experience | applied by human (DEC-17) |
| DR04-13 | comprehension | Minor | Table B, FR-06, Table C | "Bound ID", "lost its shell", "attempt mark", "restart grant" and "another owner" have no definition. | new | FIX | Terms added. | Terms, Table B row 3 | applied by human (DEC-17) |
| DR04-14 | comprehension | Minor | FR-13 | The import makes every existing label unconfirmed, also one that already has a marker. | new | FIX | A label enters with the state that Table A gives it. | FR-13 | applied by human (DEC-17) |
| DR04-15 | comprehension | Minor | FR-14, US-05, NFR-02 | A rollback leaves the Codex hook entry in the hooks file of Codex. | new | FIX | The rollback step of the README removes the entry. | FR-14, US-05 | applied by human (DEC-17) |
| DR04-16 | zoom-out | Minor | FR-02, FR-06, FR-10, FR-17, Terms | The PRD fixes label names, the process check, the attempt mark and the journal fields. | settled (inherited, DR03-13) | — | Label names are a contract with other mods. The process check leaves with DR04-01 and the journal fields leave with DR04-06, if the owner approves them. | — | settled |

## Proposed edits

The proposed edit is one new text for the whole PRD: [prd.proposed.md](prd.proposed.md). It keeps the IDs that stay. On approval, that file replaces prd.md byte for byte.

What changes against the audited text, by section:

- Problem and context: the slice removes "both guesses"; the scope adds the rollback step. Terms: the hook reports once for each conversation (DR04-08); class (c) is `Confirm` only and class (a) is not used (DR04-05); new terms bound ID, lost its shell, attempt mark and restart grant (DR04-13).
- Outcomes: OBJ-01 names the new scenarios (DR04-02, DR04-03) and says "verified or restarted automatically"; OBJ-03 has one condition (DR04-11); OBJ-04 is "the person can see how a binding was verified" (DR04-06).
- Stories: US-03 (DR04-08), US-04 (DR04-05), US-05 (DR04-03, DR04-15), US-07 (DR04-06).
- FR-01: every fact of Table A is in the labels (DR04-05). FR-02: no process check; a rule by tested Codex version; nothing written for one-shot runs and sub-agents (DR04-01, DR04-02). FR-05: no automatic "last session" for any provider, the setting removed (DR04-04). FR-06: one rule for a registry that cannot be reached (DR04-11). FR-09: `Confirm` is recorded in the state label; Forget and the next report (DR04-05, DR04-08). FR-10: the state label says who verified (DR04-05). FR-11: same actions on a remote card (DR04-12). FR-12: 2 ways in, no command typed in a shell (DR04-05). FR-13 (DR04-14). FR-14: the setting alone decides the mode; rollback step (DR04-11, DR04-15). FR-15: a Codex terminal without labels still gets a card (DR04-09). FR-16: causes from Table C in both modes, first row wins (DR04-06, DR04-10). FR-17: removed (DR04-06).
- Table A: 4 rows in place of 7 (DR04-05). Table B: 5 rows; no "last session" row; an unconfirmed Codex binding does not restart (DR04-03, DR04-04, DR04-10). Table C: 6 rows; one cause for "No ID"; no "Read-only" row (DR04-07, DR04-10, DR04-12).
- NFR-03, NFR-05, NFR-06: without the journal, the process check and the stored hook failure (DR04-01, DR04-06, DR04-07).
- Constraints: 3 texts of the registry PRD to change, with the default of session management (DR04-11); no journal bullet (DR04-06).
- Out of scope and Discarded alternatives: the rejected options of DR04-01, DR04-03, DR04-04, DR04-05 and DR04-06.
- Assumptions: the fact states what the test did not record; A1 adds the one-shot check; A2 and A3 follow the rule by version (DR04-01, DR04-02).

## Inherited from the previous cycle (designreview_01 to designreview_03)

The redraft removed the rules that most earlier findings were about: the inference, candidates, claimants, the choice view, the screen read, refusals, the claim memory and the daemon as a scanner process. The settled findings on those rules have no scope any more.

Settled findings that still have a scope:

- DR03-13 and its earlier forms (DR01-18, DR02-15): the PRD keeps label names, the bounds of the journal and the place of the scanner, because other mods depend on the labels and the owner decided the other 2 (workflow.md DEC-09, DEC-16). A finding that only asks to move these to the TechSpec is settled.
- Owner decisions that a finding cannot reopen by itself: no inference for Codex (DEC-15) and one scanner in the Agent Resume block (DEC-16).

## Settled findings

- DR04-16: settled, inherited from DR03-13.

## Limitations

- The coordinator session runs from D:/MyProjects/herdr-mods (branch beta), where the SDD skills are installed. The feature workspace is D:/MyProjects/herdr-mods-agent-chat. The instruction to each Goldfish therefore stated that relative paths resolve against the workspace, in addition to the items of the Goldfish contract.
- The proposed edit is a full new text, because 4 of the 5 owner decisions of this round remove or reshape whole tables. The report maps each item to the part that changes.
- DR04-01 comes from a mechanism that the session wrote into the redraft (the process check) without a test behind it.
