# Design review — 02-agent-sessions-recovery — designreview_05

- Scope: product
- Target: tasks/prd-02-agent-sessions-recovery/prd.md
- Round: 2 of 2. Previous round of the cycle: designreview_04
- Base: HEAD e89ba901fed5bcebb32ef045d18cc6a1a6a24b4a
- Target artifacts: prd.md sha256 311d56f85f39b8a58d2b33360d9401f7a42872310ca043a665c6e004b6fc027e
- Clean round: no. Consecutive clean rounds: 0
- Resolution applied: yes
- State: IN PROGRESS
- Revised prd.md sha256 after the resolution: e13bee70cb8a6ab3283eeab3785791f2c0ed1dc788781d1b69455cc7055793c9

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
| comprehension | completed | [Report](comprehension.md) | 0 | 8 | 3 |
| zoom-out | completed | [Report](zoom-out.md) | 0 | 4 | 3 |

The 18 raw findings yield 15 distinct items (0 Blocker, 9 Major, 6 Minor). Both lenses reported the blind `Confirm`, the version rule without a place to apply it, and the "typed once" claim that the attempt mark does not give. One Minor is settled from earlier rounds. This is the first round of this PRD without a Blocker.

## Comprehension paraphrase

### What it proposes

Agent Resume types the resume command of a coding agent after a reboot, but today it can attach the wrong session to a terminal: it guesses the Codex session by folder and start time, and it types the "last session" command on its own. The expected outcome is that a missing ID is possible but a wrong ID is not, and that the person sees why a terminal did not restart or is not verified. The solution is a session start hook for Codex, removal of both guesses, a source marker that only hooks write, a new `resume.state` label (hook verified, person verified, unconfirmed), a `Confirm` action, and fixed tables for state, automatic restart and card causes. The same rules apply with and without the PowerMods Core registry of slice 01. With the registry, a restart also needs a grant.

### How the current system works, according to the artifacts

Hooks (Claude Code, Antigravity) and a plugin (OpenCode) write `resume.*` labels on the herdr-core terminal. For Codex, Agent Resume reads the session files and matches them by folder and time, and for agents without a hook it records an empty ID or the ID from the terminal command. A scanner in the Agent Resume block of the shown layout finds a new shell by its different pid, types the resume command once for each shell, and removes labels when an agent exits. Nine other kit mods read these labels. The registry of slice 01 is not yet built and will give each conversation one identity and one owner.

Comparison with the intent: matches. No divergence finding.

## Findings

The proposed text of the whole PRD is [prd.proposed.md](prd.proposed.md). The column Proposed edit names the part of that file that answers each item.

| ID | Lens | Severity | Scope in prd.md | Fact | Status | Category | Justification | Proposed edit | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DR05-01 | comprehension | Major | Table C, Table B row 2, OBJ-02, US-02 | After a reboot, a terminal without an ID has a shell and no agent. Its only cause in Table C says "Send a prompt", and no row names the Resume button. | new | FIX | A row for a terminal that lost its shell and has no ID. | Table C | applied by human (DEC-18) |
| DR05-02 | comprehension | Minor | Table C | The rows "Not restarted" do not say that they need a lost shell, so a running Codex with an old label reads "Not restarted". | new | FIX | The condition is stated above the table. | Table C | applied by human (DEC-18) |
| DR05-03 | comprehension | Major | Table C, Attempt mark, FR-06 | "The scanner tries again at a later pass" for a failed command conflicts with the attempt mark, and "the shell is not ready" has no definition. | new | FIX | Each row says whether the scanner tries again. The term Shell wait replaces "not ready". | Terms, Table B, Table C | applied by human (DEC-18) |
| DR05-04 | comprehension | Major | FR-06, FR-05, Table B, Table C | The PRD does not say whether the Resume button asks for a grant, or what it does when another owner holds the conversation or the registry cannot be reached. The registry PRD allows one owner across all managed entry points. | new | ESCALATE | A new obligation that also changes the registry PRD: with session management on, the Resume button needs a grant like the automatic restart, and it is blocked when the registry gives none. | FR-06, Table C, Constraints | applied by human (DEC-18) |
| DR05-05 | both | Major | FR-09, Table B, Table C, User experience | `Confirm` makes a binding verified, and the card shows only the start of an ID. The person confirms blind. A wrong old Codex label becomes verified. | new | ESCALATE | The owner approved `Confirm` (DEC-09, DEC-17). Proposal: remove it. Resume and the next hook report verify without a guess. A later slice can ask for a confirmation at the action that needs it. Class (c) then leaves this slice, and the registry PRD keeps its wording. | Terms, FR-09, Table A, Table C, Out of scope, Discarded alternatives | applied by human (DEC-18) |
| DR05-06 | comprehension | Major | Table B row 5, FR-12, OBJ-01 | A label from the command of a terminal is unconfirmed and still restarts for 3 providers, although a command keeps its ID after a new conversation. OBJ-01 gives no expected result for its scenarios. | new | ESCALATE | The owner kept the restart of an unconfirmed ID for 3 providers (DEC-17). Proposal: only a verified binding restarts automatically, for every provider. Cost: at the first reboot after the upgrade, each session that ran during the upgrade needs one Resume. Table D gives the expected result of each scenario. | OBJ-01, Table B rows 3 and 5, Table C, Table D, US-05 | applied by human (DEC-18) |
| DR05-07 | comprehension | Major | FR-09, US-03, FR-12, FR-15 | After Forget, the existing code records the ID of the command of the terminal again within seconds. | new | FIX | The ID of a command is recorded once for a terminal and never after Forget. | FR-09, FR-12, Table D row 12 | applied by human (DEC-18) |
| DR05-08 | both | Major | FR-02, FR-18, FR-01, NFR-05, A2 | The version rule has no place where it is applied: no label carries a Codex version, the scanner cannot ignore a marker by version, and the behavior on macOS and Linux is undefined. | reopened from DR04-01 | ESCALATE | The rule moves into the hook: it tests its own Codex and writes nothing below 0.180.0. The choice for other systems is new: the proposal gates by version only and requires a test on each listed system before a release. The alternative is a hook that writes on Windows only until those tests exist. | FR-02, FR-18, NFR-05, A2, Table C | applied by human (DEC-18) |
| DR05-09 | both | Major | FR-06, FR-15, US-06 | The attempt mark is read, then written, with no exclusive step. Two windows or 2 computers can both type the restart. | new | FIX | The grant makes the restart exclusive among the windows of one computer. Without the registry and between 2 computers the PRD states the remaining race as a limit that exists today. | FR-06, US-06 | applied by human (DEC-18) |
| DR05-10 | zoom-out | Major | FR-02, FR-10, Table A | The source marker and `resume.state` say the same thing, and the scanner copies one into the other. The copy can be stale when no window shows the block. | new | FIX | One new label, the source marker, written by hooks only. FR-10 is removed. This refines the owner decision "a copy with a state label": the session label stays for the nine readers, and the marker is the state. | Terms, FR-01, FR-02, Table A, Constraints, Discarded alternatives | applied by human (DEC-18) |
| DR05-11 | comprehension | Minor | FR-10, FR-14, NFR-02 | The clearing rule does not name the marker, and a marker can stay on a terminal after a rollback. | new | FIX | Every path that clears or replaces the session label clears the marker. A leftover marker names an ID that a hook reported for that terminal, so it stays true. | FR-02, FR-14 | applied by human (DEC-18) |
| DR05-12 | comprehension | Minor | FR-15 | "A card for a Codex terminal without labels" can be read as a card with no label written. | new | FIX | The scanner records the agent and the shell pid, without an ID, as today. | FR-15 | applied by human (DEC-18) |
| DR05-13 | zoom-out | Minor | FR-12, NFR-01, A1 | "Reads no provider session file" can stop the hook from telling a one-shot run from an interactive session. | new | FIX | The ban is on a scan to find a session. A hook may read the file of the ID that it reports. | FR-02, FR-12, NFR-01 | applied by human (DEC-18) |
| DR05-14 | zoom-out | Minor | FR-05, User experience | The removed setting is also declared in kit.json, which the PowerMods Settings tab shows. | new | FIX | The setting leaves every place that shows it. | FR-05, User experience | applied by human (DEC-18) |
| DR05-15 | zoom-out | Minor | Terms, FR-10, FR-18 | The PRD fixes label names. | settled (inherited, DR04-16) | — | The existing names are a contract with other mods. The name of the one new label is left to the TechSpec (DR05-10). | — | settled |

## Proposed edits

The proposed edit is one new text for the whole PRD: [prd.proposed.md](prd.proposed.md). It keeps the IDs that stay. On approval, that file replaces prd.md byte for byte.

What changes against the audited text, by section:

- Problem and context: a binding is verified only by a hook report, and only a verified binding restarts automatically. Terms: the source marker is the one new label and its name is left to the TechSpec (DR05-10); this slice supplies class (b) only (DR05-05); new term Shell wait (DR05-03).
- Outcomes: OBJ-01 points to the new Table D (DR05-06); OBJ-04 loses "who verified" (DR05-05).
- Stories: US-02, US-04, US-05 and US-06 follow the new rules.
- FR-01, FR-02: one marker, cleared with the session label; the Codex version test inside the hook; a hook may read the file of the ID that it reports (DR05-08, DR05-10, DR05-11, DR05-13). FR-05: the setting leaves every place (DR05-14). FR-06: the Resume button needs a grant; the limit of the attempt mark (DR05-04, DR05-09). FR-09: Forget only, and no ID from the command after it (DR05-05, DR05-07). FR-10: removed (DR05-10). FR-11: no `Confirm`. FR-12: the ID of a command is recorded once (DR05-07, DR05-13). FR-14: leftover marker after a rollback (DR05-11). FR-15 (DR05-12). FR-16: an unconfirmed card shows the whole ID.
- Table A: 3 rows (DR05-05, DR05-10). Table B: 5 rows; an unconfirmed binding never restarts (DR05-06). Table C: 9 rows, each with what the scanner does next; the "Not restarted" rows need a lost shell (DR05-01, DR05-02, DR05-03, DR05-04). Table D: new, 12 scenarios with their expected result (DR05-06).
- NFR-05: a test on each listed system before a release (DR05-08).
- Constraints: 3 texts of the registry PRD to change: the Codex text, the Resume button in its FR-08, and the default of session management. The class (c) wording no longer needs a change (DR05-04, DR05-05).
- Out of scope and Discarded alternatives: `Confirm`, the automatic restart of an unconfirmed binding, and the second label.
- Assumptions: A2 follows NFR-05 (DR05-08).

## Inherited from designreview_04 and the previous cycle

Settled:

- DR04-16 and its earlier forms (DR01-18, DR02-15, DR03-13): the PRD keeps the names of the labels that other mods read. A finding that only asks to move them to the TechSpec is settled.
- Owner decisions that a finding cannot reopen by itself: no inference for Codex (DEC-15); one scanner in the Agent Resume block (DEC-16); a tested Codex version in place of a process check, no automatic restart of an unconfirmed Codex binding, no automatic "last session" command, no journal, and the setting alone decides the mode (DEC-17).

The other 15 items of designreview_04 were fixed: the same problem in the same scope in this round counts as reopened.

## Settled findings

- DR05-15: settled, inherited from DR04-16.

## Design cap decision

The owner applied the proposed text (DEC-18) and chose the single extra round (DEC-19): designreview_06. No finding is open; the edits for the 14 fixed items have no independent re-audit yet. This is the last regular round. It has no Blocker and 9 Major items, so it is not clean. No item is churn. Blocker counts of this PRD by round: 5, 3, 2 in the first cycle, then 1 and 0 in this cycle.

## Limitations

- The coordinator session runs from D:/MyProjects/herdr-mods (branch beta), where the SDD skills are installed. The feature workspace is D:/MyProjects/herdr-mods-agent-chat. The instruction to each Goldfish therefore stated that relative paths resolve against the workspace, in addition to the items of the Goldfish contract.
- The proposed edit is a full new text, because the owner decisions of this round reshape the 3 tables and add a fourth.
