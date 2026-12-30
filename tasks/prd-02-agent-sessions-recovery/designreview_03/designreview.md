# Design review — 02-agent-sessions-recovery — designreview_03

- Scope: product
- Target: tasks/prd-02-agent-sessions-recovery/prd.md
- Round: 3, the single extra round after the cap of 2 (DEC-11). Previous round of the cycle: designreview_02
- Base: HEAD e89ba901fed5bcebb32ef045d18cc6a1a6a24b4a
- Target artifacts: prd.md sha256 c6c16f140277bd1bf57a7a29f36732220f4469e6dff46963c093c48a0ff65e06
- Clean round: no. Consecutive clean rounds: 0
- Resolution applied: yes
- State: ACCEPTED WITH PENDING ITEMS
- Revised prd.md sha256 after the resolution: bf090a5dcb9504c18c594cf37c38779365972de8b6ac45b690fd1e270787515d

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
| comprehension | completed | [Report](comprehension.md) | 2 | 4 | 2 |
| zoom-out | completed | [Report](zoom-out.md) | 0 | 4 | 1 |

The 13 raw findings stay 13 items (2 Blocker, 8 Major, 3 Minor). One Major is settled from the earlier rounds.

## Comprehension paraphrase

### What it proposes

Agent Resume records which provider conversation runs in each terminal, but for Codex it guesses by folder and start time, and the "last session" command can reopen someone else's work. The goal is that a wrong session is never written or resumed, while a missing one is acceptable. Discovery marks each binding verified or unconfirmed by the evidence behind it, infers only when one session and one terminal fit, and otherwise leaves the terminal waiting with a reason and a one-step choice (screen read of `/status`, candidate list, Confirm, Not this session). The scanner moves into the PowerMods Core daemon when session management is on and stays in the Agent Resume block otherwise; each computer binds only its own terminals.

### How the current system works, according to the artifacts

Hooks (Claude Code, Antigravity) and a plugin (OpenCode) write `resume.*` labels on the terminal. Codex hooks cannot know their terminal, so Agent Resume reads the first line of recent session files and gives a terminal the newest interactive session of its folder that no other terminal holds; claimed IDs are remembered in memory for 2 days. After a reboot the terminal has a new shell with a different pid, and Agent Resume types the resume command, or the "last session" command when it has no ID and the folder has one agent of that kind. `resume.hold` stops the automatic restart, and nine other kit mods read the labels.

Comparison with the intent: matches. No divergence finding.

## Findings

The exact text of each edit is in Proposed edits, under the same ID.

| ID | Lens | Severity | Scope in prd.md | Fact | Status | Category | Justification | Proposed edit | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DR03-01 | comprehension | Blocker | Claimant, FR-03, FR-04, FR-06, US-02 | A claimant is a terminal whose agent runs. At a restart no agent runs, and FR-06 binds a Codex terminal without an ID by FR-04 at that moment. FR-03 does not say which start limit applies then, nor that a session that started after the reboot is not a candidate. | new; churn against the DR02-01 fix | FIX | The round 2 fix added "its agent runs". The fix covers a terminal that lost its shell and adds an end limit. | Terms, OBJ-01, FR-03 | applied by human (DEC-12) |
| DR03-02 | comprehension | Blocker | Waiting terminal, FR-05, FR-06, FR-16 | A waiting terminal is one for which discovery binds nothing, and it never gets "last session". FR-05 allows that command for a hookless terminal without an ID, for which discovery also binds nothing, and FR-16 lists the hook causes as causes of waiting. | new; churn against the DR02-03 fix | FIX | A hookless terminal that meets the conditions of FR-05 is not a waiting terminal. The 2 hook causes become notices. | Terms, FR-16 | applied by human (DEC-12) |
| DR03-03 | comprehension | Major | FR-05, FR-07, FR-09, FR-16, User experience | Claude Code, Antigravity and OpenCode can reach "needs a choice", and they have no candidates and no `Choose session`. | new | FIX | The card states the step that ends the state: start or resume the agent so that its hook reports, or Forget. | FR-16 | applied by human (DEC-12) |
| DR03-04 | comprehension | Major | Evidence class, FR-01 | FR-01 gives class (c) to a command that names an ID and class (b) to an open session file. The definitions of (b) and (c), here and in the registry PRD, do not cover them. | reopened from DR01-06 | ESCALATE | The fix widens 2 definitions that the registry PRD also holds, so that PRD must change before the joint approval. | Terms | applied by human (DEC-12) |
| DR03-05 | comprehension | Major | FR-02, FR-10, FR-14 | FR-02 keeps "the class" in `resume.state`, which has 2 states and cannot hold (a), (b) or (c). | new; churn against the DR02-05 fix | FIX | The label keeps verified or unconfirmed. The class is in the registry and the journal, and it is not kept without the registry. | FR-02 | applied by human (DEC-12) |
| DR03-06 | comprehension | Major | FR-07, FR-09, FR-14, FR-17, Constraints | Refusals are "in labels in both modes" and also "a record that the registry store keeps". No text says which copy wins, or what Forget, an agent exit or a closed terminal do to a refusal. | new | FIX | The labels hold the refusal. The store keeps only its journal entry. The fix lists the events that end a refusal. | FR-09, FR-17, Constraints | applied by human (DEC-12) |
| DR03-07 | zoom-out | Major | Problem and context, Discarded alternatives, Assumptions | The PRD does not say why Codex has no hook and does not assess a fix on the provider side. Codex 0.180.0 lists the feature `daemon_auto_start` (confirmed with `codex features list`). Whether a hook runs inside the terminal with that daemon off is not checked. | new | FIX | The fix states the reason and adds the assumption A3 with its effect: if it holds, most of FR-03, FR-04 and FR-08 serve only a leftover case. | Problem and context, Assumptions | applied by human (DEC-12) |
| DR03-08 | zoom-out | Major | FR-14, FR-13 | Without the registry, FR-14 builds a durable claim memory with copies in both directions. The registry PRD discarded "make the claim memory of Agent Resume durable". | new; churn against the DR02-07 and DR02-11 fixes | ESCALATE | The owner approved those 2 fixes (DEC-10). Proposal: reduce the mode without the registry to the safe rules, keep the claim memory as it is today, and copy nothing between it and the registry. Refusals and waiting states stay in labels. | FR-14 | applied by human (DEC-12) |
| DR03-09 | zoom-out | Major | FR-01, FR-09, FR-16 | The command of a process does not change after a new conversation. An implementer can apply its ID again at each scan and override a move or a refusal as verified. | new | FIX | The ID of a command is evidence once, for the first conversation of that process. | OBJ-01, FR-01 | applied by human (DEC-12) |
| DR03-10 | zoom-out | Major | FR-15, FR-14, OBJ-03, Constraints, Discarded alternatives | Two scanner hosts cost more than the stated benefit, and the stated reason does not separate the options: the daemon also needs a shown block. | settled (owner decision kept in DEC-06, DEC-08, DEC-09, refined in DEC-10) | — | The decision is not reopened. The lens is right that the recorded reason is weak: the benefit that remains is one scanner for all windows. | — | settled |
| DR03-11 | comprehension | Minor | FR-16, Out of scope | No rule tells "hook not installed" from "hook does not report". | new | FIX | The fix gives the rule: the provider configuration names the hook or not, and a time limit for the report. | FR-16 | applied by human (DEC-12) |
| DR03-12 | comprehension | Minor | Terms | "Host" is a process here and a machine in the registry PRD. | new | FIX | The term becomes "scanner host". | Terms | applied by human (DEC-12) |
| DR03-13 | zoom-out | Minor | FR-07, FR-14, FR-15, FR-17, Constraints | The PRD fixes storage, journal fields and limits, the host and a contract for later slices. | reopened from DR01-18 and DR02-15 | DECLINE | These items are owner decisions or answers to earlier findings (DR01-11, DR02-11, DR02-16). | — | declined |

## Proposed edits

### DR03-07a — Problem and context, provider table, Codex row

Replace:

> | Codex | Agent Resume reads the first line of the Codex session files and matches by folder and start time | An inference. The session file has no terminal or process field |

with:

> | Codex | Agent Resume reads the first line of the Codex session files and matches by folder and start time. Codex has no hook here because it runs its hooks in a shared background daemon, which has the environment of the terminal that started the daemon and not of the session | An inference. The session file has no terminal or process field |

### DR03-04 — Terms: Evidence class

Replace:

> Class (b): the provider reported the ID from inside that execution. Class (c): the person confirmed the binding among the candidates.

with:

> Class (b): the provider showed the ID from inside that execution, by a hook report, on the screen of the terminal, or by the session file that its process holds open. Class (c): the person chose the ID for that terminal, among the candidates or by a command that names it. This PRD widens (b) and (c) beyond the wording of the registry PRD, which must take these definitions before the joint approval of the PRDs.

### DR03-01a — Terms: Claimant

Replace:

> its agent runs, and the session started after the limit of FR-03 for that terminal.

with:

> its agent runs, or ran until the terminal lost its shell, and the session is inside the limits of FR-03 for that terminal.

### DR03-02a — Terms: Waiting terminal

Replace:

> - Waiting terminal: a terminal for which discovery binds nothing now. It has one of 2 states.

with:

> - Waiting terminal: a terminal that discovery holds back. A terminal without an ID that meets the conditions of FR-05 for the "last session" command is not a waiting terminal. A waiting terminal has one of 2 states.

### DR03-12 — Terms: Host

Replace:

> Host: the process that runs the scanner.

with:

> Scanner host: the process that runs the scanner, which is the Core daemon or the Agent Resume block. In this PRD "host" always means that process, not the machine that the registry PRD calls a host.

### DR03-01b — OBJ-01

Replace:

> a reboot with both;

with:

> a reboot with both, also when neither has an ID;

### DR03-09a — OBJ-01

Replace:

> a restart of an unconfirmed binding, which stays unconfirmed;

with:

> a restart of an unconfirmed binding, which stays unconfirmed; a command that names an ID, followed by a new conversation in the same process;

### DR03-09b — FR-01

Replace:

> The scanner reads the ID from the command with flags and their values skipped, and it does not tell the 2 origins apart.

with:

> The scanner reads the ID from the command with flags and their values skipped, and it does not tell the 2 origins apart. The ID of a command is evidence once, for the first conversation of that process: it never overrides a refusal, a later choice, a later hook report or screen read, or a move that FR-04 made.

### DR03-05 — FR-02

Replace:

> needs no marker: its class is kept in `resume.state`, and also in the registry when session management is on.

with:

> needs no marker: `resume.state` keeps whether it is verified or unconfirmed, and the registry and the journal keep its class when session management is on. Without the registry the class is not kept.

### DR03-01c — FR-03

Replace:

> When the scanner did not observe the start, the limit is the creation time of the terminal.

with:

> When the scanner did not observe the start, the limit is the creation time of the terminal. For a terminal that lost its shell, the same start limit applies, and a session that started after the scanner last saw the agent of that terminal run is not a candidate, because that terminal cannot have started it.

### DR03-06a — FR-09

Replace:

> Both actions are apart from Forget and have a tooltip that states the result.

with:

> Both actions are apart from Forget and have a tooltip that states the result. A refusal belongs to one terminal and one session. The labels of the terminal hold it; the registry store keeps only the journal entry of it. Forget and the exit of the agent keep the refusals of the terminal. A refusal ends when the person chooses that session again, when an agent of another provider starts in the terminal, or when the terminal closes.

### DR03-08 — FR-14

Replace the whole row with:

> | FR-14 | Stay safe without the registry, and lose no refusal when the setting changes. | With session management off, the scanner runs in the Agent Resume block, and FR-01 to FR-05, FR-07 to FR-10 and FR-16 apply. Refusals and waiting states live in labels of the terminal in both modes, so a change of the setting in either direction loses none. Without the registry, the only owners that the scanner knows are the sessions that live terminals hold and the claim memory as it is before this slice: in one window, for 2 days. This slice does not make that memory durable and does not copy owners between it and the registry. Absent without the registry: grants (FR-06 restarts without one), every owner that only the registry knows, the import of FR-13, the evidence class and the journal of FR-17. Known limit: with session management off, a conversation that moved to Structured execution is protected only by that claim memory, as before this slice. When session management turns on, the import of FR-13 reads the labels: a binding whose state label says verified enters as verified, with the label as its source. After a rollback to the version before this slice, the only guarantee is that a waiting terminal is not restarted automatically, within the limit of FR-05. That version does not know refusals, and its Resume button can still type the "last session" command. |

### DR03-02b, DR03-03, DR03-11 — FR-16

Replace the whole row with:

> | FR-16 | Say why a terminal waits or did not restart, and what ends each state. | Needs a choice: a refusal on this terminal, or 2 terminals with the same ID. This state ends only by a choice, by `Confirm`, or by verified evidence for that terminal (a hook report with the marker, a screen read, a command that names an ID, an open session file). Waits for a cause: 2 or more candidates or claimants; no session found, which covers a Codex before its first prompt; the reader cannot cover the dates of FR-03; the conversation is open in another place; restart grant refused; grants suspended; Core daemon not available; shell not ready. This state ends when its cause ends, and FR-04 then applies again; for Codex the person can also end it with `Choose session`. In both states there is no "last session" command and no automatic restart. A waiting terminal of Claude Code, Antigravity or OpenCode has no candidates and no `Choose session`: its card states the step that ends the state, which is to start or resume the agent in that terminal so that its hook reports, or Forget, and Resume shows that text. A terminal without an ID of those providers shows one of 2 hook notices, and it waits only when it does not meet the conditions of FR-05. Hook not installed: the configuration of the provider on this machine does not name the hook of Agent Resume. Hook does not report: the configuration names it, the agent has run for 1 minute or more, for Antigravity after its first prompt, and no report came. Each cause has its own card text and next step, and a terminal of another machine has its own text and no action. The identity state reads `unconfirmed` and the choice state reads `choose a session`, as text and apart from the run state of the card. The indicator counts the terminals that need a choice, and those that wait with 2 or more candidates or claimants, apart from the session count. |

### DR03-06b — FR-17

Replace:

> This slice owns 2 records that the registry store keeps and that the registry PRD does not define: the refusals and the binding journal.

with:

> This slice owns the binding journal, a record that the registry store keeps and that the registry PRD does not define. A refusal has a journal entry; the refusal itself lives in the labels of its terminal (FR-09).

### DR03-06c — Constraints, registry store bullet

Replace:

> - This slice adds 2 kinds of record to the registry store, the refusals and the binding journal (FR-17).

with:

> - This slice adds 1 kind of record to the registry store, the binding journal (FR-17).

### DR03-07b — Assumptions and sources, new A3

Replace:

> - Fact checked: the first message of a Codex conversation

with:

> - A3, assumption to validate before the TechSpec: with the shared daemon of Codex turned off (Codex 0.180.0 lists the feature `daemon_auto_start`), a Codex hook runs inside the terminal of its session and can report its ID. Not checked. If A3 holds, Codex gets class (b) evidence like the other providers. The inference of FR-03 and FR-04, the screen read of FR-08 and the claim memory then serve only a Codex that runs with that daemon, and the TechSpec starts from the hook.
> - Fact checked: the first message of a Codex conversation

## Inherited from designreview_01 and designreview_02

Settled: DR01-12 and DR02-12 (the screen read stays; contest kept by the owner, DEC-09); DR02-16 (the view stays callable by later slices; declined). The daemon host is an owner decision that the owner kept 3 times (DEC-06, DEC-08, DEC-09) and that DEC-10 refined for a missing prerequisite: a finding that only asks to move the scanner back to the block is settled. Every other item of rounds 1 and 2 was fixed: the same problem in the same scope in this round counts as reopened.

## Settled findings

- DR03-10: settled, inherited (the daemon host is an owner decision).
- DR03-13: declined in this round (Minor).
- Inherited and not raised again: DR01-12 and DR02-12 (the screen read stays), DR02-16.

## Accepted pending items

The owner accepted the PRD with pending items (DEC-12), against the session's recommendation to return it to drafting. No finding is open. 16 edits for 11 items were applied without an independent re-audit:

- Blocker: DR03-01 candidates and claimants of a terminal that lost its shell (Terms, FR-03); DR03-02 a hookless terminal that may get the "last session" command is not a waiting terminal (Terms, FR-16).
- Major, owner decisions (ESCALATE): DR03-04 wider evidence classes (b) and (c), which the registry PRD must also take; DR03-08 reduced mode without the registry (FR-14).
- Major, FIX: DR03-03 waiting terminals of providers without candidates (FR-16); DR03-05 the state label keeps no class (FR-02); DR03-06 where a refusal lives and what ends it (FR-09, FR-17); DR03-07 reason for the missing Codex hook and assumption A3; DR03-09 the ID of a command is evidence once (FR-01).
- Minor, FIX: DR03-11 rule for the 2 hook notices (FR-16); DR03-12 the term "scanner host".

Risk that the owner accepted: the Blockers of the 3 rounds (5, 3, 2) were all in the inference rules, and the fixes of this round are the third set that no Goldfish read. The project design review before HIL 2 reads this PRD again as a cited source. Present these items at the joint HIL 1.

## Superseded

After this acceptance, a test showed that a Codex session start hook reports its own terminal and session ID (workflow.md FACT-01 and FACT-02). The owner returned the PRD to drafting without the inference (DEC-15) and moved the scanner to the Agent Resume block (DEC-16). The accepted text of this cycle is kept as prd.accepted-DEC-12.md in this folder. A new review cycle starts at designreview_04.

## Limitations

- The coordinator session runs from D:/MyProjects/herdr-mods (branch beta), where the SDD skills are installed. The feature workspace is D:/MyProjects/herdr-mods-agent-chat. The instruction to each Goldfish therefore stated that relative paths resolve against the workspace, in addition to the items of the Goldfish contract.
- The extra round is not clean. No further round is available (DEC-11). Four items are churn against fixes of round 2 (DR03-01, DR03-02, DR03-05, DR03-08): each fix of the inference rules opened a new case in the next round.
- Blocker counts of the 3 rounds: 5, 3, 2. The Blockers of rounds 2 and 3 are all in the rules of FR-03 to FR-06 and FR-16, which the PRD states as prose inside table cells.
- A3 (DR03-07) is not checked. If it holds, the provider can report the Codex session from a hook, and the scope of this slice changes.
