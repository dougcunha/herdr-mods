# Design review — 02-agent-sessions-recovery — designreview_02

- Scope: product
- Target: tasks/prd-02-agent-sessions-recovery/prd.md
- Round: 2 of 2. Previous round of the cycle: designreview_01
- Base: HEAD e89ba901fed5bcebb32ef045d18cc6a1a6a24b4a
- Target artifacts: prd.md sha256 3e450aa940a3a014a225c2453ee9d97002880b00a11924b87d13f866c2433bae
- Clean round: no. Consecutive clean rounds: 0
- Resolution applied: yes
- State: IN PROGRESS
- Revised prd.md sha256 after the resolution: c6c16f140277bd1bf57a7a29f36732220f4469e6dff46963c093c48a0ff65e06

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
| comprehension | completed | [Report](comprehension.md) | 3 | 6 | 1 |
| zoom-out | completed | [Report](zoom-out.md) | 0 | 4 | 4 |

The 18 raw findings yield 16 distinct items (3 Blocker, 9 Major, 4 Minor). Both lenses reported the hold that installed hooks erase. One Major is settled from round 1.

## Comprehension paraphrase

### What it proposes

Agent Resume restarts agent sessions after a reboot, but for some providers, mainly Codex, it guesses which session belongs to which terminal, and the guess can be wrong. The goal is that no wrong session is ever written or resumed: every binding carries an evidence class and is shown as verified or unconfirmed, inference happens only when one candidate and one claimant remain, and otherwise the terminal waits and the person chooses (or the ID is read from `/status`). One scanner, hosted in the Core daemon when session management is on and in the Agent Resume block when it is off, decides bindings, records refusals and a journal, and the panel explains each state. Each computer binds only its own terminals.

### How the current system works, according to the artifacts

Hooks or plugins (Claude Code, Antigravity, OpenCode) write `resume.*` labels on the terminal. For Codex, the Agent Resume block reads the session files of today and yesterday and matches by folder and start time, with an in-memory claim list of 2 days. Every 3 s it finds terminals with a new shell and types the resume command with the ID, or the "last session" command when there is no ID. A `resume.hold` label, written for a limiting flag, stops the automatic restart. Nine other mods read the labels, and PowerMods Core runs an optional Node daemon that the registry of slice 01 makes its host.

Comparison with the intent: matches. The reader states the claimant rule, the 2 hosts, the journal and the one-owner rule across computers as the owner decided them. No divergence finding.

## Findings

The exact text of each edit is in Proposed edits, under the same ID.

| ID | Lens | Severity | Scope in prd.md | Fact | Status | Category | Justification | Proposed edit | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DR02-01 | comprehension | Blocker | FR-04, FR-03, Claimant, OBJ-01 | A claimant is a terminal with no bound ID. Terminal A is bound, terminal B has sent no prompt, and A starts a new conversation: B is the only claimant and gets the conversation of A. | reopened from DR01-01 | FIX | The claimant rule of round 1 left out bound terminals. The fix counts every Codex terminal of the folder whose agent runs. Consequence for the person: with 2 Codex terminals in one folder, the second one never gets a binding by inference and needs a choice or a screen read. | Terms, OBJ-01, FR-04 | applied by human (DEC-10) |
| DR02-02 | comprehension | Blocker | FR-01, FR-06, FR-04 | A restart typed by Agent Resume is class (a), and the command it leaves names an ID, which is class (c). A restart of an unconfirmed binding therefore makes it verified after one reboot. | new | FIX | A restart keeps the state that the binding had. Classes from a command apply only when the ID did not come from an inference. | OBJ-01, FR-01 | applied by human (DEC-10) |
| DR02-03 | comprehension | Blocker | Waiting terminal, FR-04, FR-05, FR-16, OBJ-01 | A waiting terminal binds nothing "until the person chooses", but FR-16 lists causes that end by themselves (no first prompt, grants suspended, daemon not available). Read literally, an Antigravity terminal never accepts the ID that its hook reports. | new | ESCALATE | Two readings are defensible for a terminal with 2 or more candidates: it stays until the person chooses, or it binds when the ambiguity ends. Proposal: 2 states. "Needs a choice" (a refusal, a duplicate ID) ends only by a choice or verified evidence. "Waits for a cause" (the rest) ends with its cause. | Terms, FR-06, FR-16 | applied by human (DEC-10) |
| DR02-04 | both | Major | FR-05, FR-02, FR-14, NFR-02 | The PRD does not define the hold. Installed hooks overwrite that label at each event, and FR-02 keeps old hooks working, so "a hook event never removes a waiting state" cannot be met. | reopened from DR01-09 | FIX | The fix defines the hold, lets a hook report of an ID end the waiting state, makes the scanner set the hold again when an old hook removed it, and states the limit of the time between. | Terms, FR-05 | applied by human (DEC-10) |
| DR02-05 | comprehension | Major | FR-02, FR-01, FR-07, FR-08, FR-10, FR-14 | FR-02 makes every label without a marker unconfirmed, and no scanner code writes the marker. Bindings of class (a), (b) by screen and (c) come from no hook. | new | FIX | The marker rule is for hook labels only. The class of a binding that the scanner decided is in `resume.state` and in the registry. | FR-02 | applied by human (DEC-10) |
| DR02-06 | comprehension | Major | US-03, FR-07, FR-09 | US-03 promises a change of choice later. A choice is verified, and `Choose session` and `Not this session` show only for waiting or unconfirmed terminals. | new | FIX | `Choose session` shows on every Codex card of this machine. | FR-07 | applied by human (DEC-10) |
| DR02-07 | comprehension | Major | FR-14, FR-03 | The claim memory has no stated lifetime. Today it is 2 days. | new | FIX | 30 days after a terminal last held the ID, the same age as the journal. | FR-14 | applied by human (DEC-10) |
| DR02-08 | comprehension | Major | FR-03 | "First seen" is not "the agent started": an agent that started while no scanner ran gets a late time, its own session is left out, and a later session can be the single candidate. | new | FIX | The limit is the start that the scanner observed, with the 5 s tolerance of today; otherwise the creation time of the terminal. | FR-03 | applied by human (DEC-10) |
| DR02-09 | comprehension | Major | FR-11, FR-06 | A restart of a remote terminal "stays as before", and FR-06 requires a grant and owner checks. | new; churn against the DR01-08 fix | FIX | The registry of this computer holds no conversation of another machine. Only the notification of FR-06 applies there. | FR-11 | applied by human (DEC-10) |
| DR02-10 | zoom-out | Major | OBJ-03, FR-06, FR-14, FR-15 | Session management is on by default after an upgrade. A person without Node.js 22 or without the Core block then loses automatic restart, while US-05 promises a safe upgrade. The lens also asks to take the block host to the owner again. | reopened from DR01-08 | ESCALATE | The host is not reopened: the owner chose the daemon 3 times, and the PRD records the reason and the discarded alternative. The upgrade case is a new decision. Proposal: a missing prerequisite counts as session management off for recovery, so the block scans under FR-14; a daemon that is only temporarily not available keeps "no inference and no restart". | OBJ-03, FR-15 | applied by human (DEC-10) |
| DR02-11 | zoom-out | Major | FR-13, FR-14, FR-17 | Refusals and waiting states are in labels with session management off and in the registry store with it on. Nothing moves them when the setting changes, so a refused session can be bound again. | new | FIX | Refusals and waiting states are in labels in both modes. Claimed IDs move to the import when the setting turns on, and registry owners move to the claim memory when it turns off. | OBJ-01, FR-14 | applied by human (DEC-10) |
| DR02-12 | zoom-out | Major | FR-08, A1 | The screen read adds a second choice path on an unproven premise. | settled (DR01-12) | — | The owner kept the contest in round 1 (workflow.md DEC-09). | — | settled |
| DR02-13 | zoom-out | Minor | FR-01, NFR-05 | The session file that the agent process holds open is a certain source in the existing probe, and FR-01 gives it no class. | new | ESCALATE | A new evidence rule. Proposal: class (b) on Linux and macOS, and it settles a terminal that waits with 2 or more candidates. | FR-01, FR-16 | applied by human (DEC-10) |
| DR02-14 | both | Minor | FR-16, FR-03, Constraints | Two leftovers of round 1: the cause "the recorded session is outside the window" has no window, and the first constraint still says that the registry PRD gives the journal limits. | new | FIX | Both lines are corrected. | FR-16, Constraints | applied by human (DEC-10) |
| DR02-15 | zoom-out | Minor | FR-05, FR-17, Constraints | The PRD still fixes mechanisms: shared code between the probe and recovery, the order of the tests, the journal fields and limits. | reopened from DR01-18 | FIX | Partial. The probe bullet and the tests bullet now state results. The journal fields and limits stay, because round 1 asked for a bound (DR01-11) and the owner approved it. | Constraints | applied by human (DEC-10) |
| DR02-16 | zoom-out | Minor | FR-07, FR-10 | FR-07 asks for a contract that later slices call, and no story of this slice uses it. | new | DECLINE | The owner placed the confirmation at the actions of later slices, so the view must be callable. Slice 03 defines the caller. | — | declined |

## Proposed edits

### DR02-01a — Terms: Claimant

Replace:

> - Claimant: a Codex terminal that can be the owner of a candidate: it is on the same machine and folder, it has no bound ID, and the session is a candidate for it under FR-03.

with:

> - Claimant: a Codex terminal that can have started a session: it is on the same machine and folder as the session, its agent runs, and the session started after the limit of FR-03 for that terminal. A terminal with a bound ID is also a claimant of every newer session, because the person can start a new conversation in it.

### DR02-03a, DR02-04a — Terms: Waiting terminal, Hold

Replace:

> - Waiting terminal: a terminal for which discovery binds nothing until the person chooses.

with:

> - Waiting terminal: a terminal for which discovery binds nothing now. It has one of 2 states. Needs a choice: it stays until the person or verified evidence settles it. Waits for a cause: the cause can end by itself, and the scanner then applies FR-04 again. FR-16 lists the causes of each state.
> - Hold: the existing mark on a terminal that stops its automatic restart. Today a hook sets it when it could not record a flag that limits the agent, for example a permission mode, so that the agent does not restart with more permissions.

### DR02-01b, DR02-02a, DR02-11a — OBJ-01

Replace:

> a waiting terminal or a refusal with 1 remaining terminal in the folder; a restart of the Core daemon while 2 Codex agents run.

with:

> a waiting terminal or a refusal with 1 remaining terminal in the folder; a new conversation in a bound terminal while a second terminal of the folder has sent no prompt; a restart of an unconfirmed binding, which stays unconfirmed; a refusal that survives a change of the session management setting in both directions; a restart of the Core daemon while 2 Codex agents run.

### DR02-10a — OBJ-03

Replace the whole row with:

> | OBJ-03 | Recovery works without Agent Chat and without the registry. | With Agent Chat off, discovery, restart and choice work. With session management off, or on a computer that lacks a prerequisite of the Core daemon, the same rules run in the Agent Resume block without the registry (FR-14, FR-15). Accepted cost of the daemon host: while the Core daemon has its prerequisites and is not available for a time, inference and automatic restart stop until it returns, and the panel says why. |

### DR02-02b, DR02-13 — FR-01

Replace the whole row with:

> | FR-01 | Report each observed binding with its evidence class. | A hook report that carries the source marker of FR-02: class (b). A restart that Agent Resume typed with the ID of a verified binding: class (a), because Agent Resume knows what it typed. A restart of an unconfirmed binding stays unconfirmed, and so does the command that it leaves on the agent process: the scanner knows the restarts that Agent Resume typed and never counts them as a choice of the person. A command of the agent process that names an ID that did not come from an inference, which the person typed or which Continue of Session Hub started: class (c), a deliberate choice of the person. The scanner reads the ID from the command with flags and their values skipped, and it does not tell the 2 origins apart. A session ID that the provider printed on the screen of that terminal (FR-08): class (b), a report of the provider from inside the execution. On Linux and macOS, a session file that the agent process holds open: class (b), and it settles a terminal that waits with 2 or more candidates. A Codex match by folder and start time: unconfirmed, never verified. No ID: a terminal without an ID. A refresh of `resume.pid` never changes the class of a binding. |

### DR02-05 — FR-02

Replace:

> An installed hook of an older version keeps working and produces unconfirmed bindings.

with:

> An installed hook of an older version keeps working and produces unconfirmed bindings. This rule covers the labels that a hook wrote. A binding that the scanner decided (a restart, a command, a screen read, a choice) needs no marker: its class is kept in `resume.state`, and also in the registry when session management is on.

### DR02-08 — FR-03

Replace:

> For a terminal without an ID, the candidates are the interactive Codex sessions of the same machine and folder that started after the agent of that terminal was first seen. When that time is not known, the limit is the creation time of the terminal.

with:

> For a terminal without an ID, the candidates are the interactive Codex sessions of the same machine and folder that started after the start of the agent of that terminal. The scanner knows that start only when it observed it: it saw the terminal before the agent ran. A session that started up to 5 s before the observed start still counts. When the scanner did not observe the start, the limit is the creation time of the terminal.

### DR02-01c — FR-04

Replace the whole row with:

> | FR-04 | Infer only when one answer remains. | The scanner binds a session by inference only when the session is the only candidate of a terminal and that terminal is its only claimant. This rule covers a terminal without an ID and the move of a bound terminal to a newer session that the registry has never recorded. In effect the scanner infers only while 1 Codex terminal of the folder can have started the session. With 2 or more candidates, or 2 or more claimants, no terminal gets the session: a claimant without an ID waits, and a claimant with a verified binding becomes unconfirmed, because the scanner cannot tell which terminal started the new conversation. A move leaves the older conversation in history. A binding by inference is unconfirmed and never becomes verified by itself. |

### DR02-04b — FR-05

Replace:

> Versions before this slice do not restart a waiting terminal automatically either: the waiting state uses the hold that those versions obey. A hold that a limiting flag caused and a waiting state live together: a choice never removes a flag hold, and a hook event never removes a waiting state.

with:

> Versions before this slice do not restart a waiting terminal automatically either: the scanner sets the hold on it. The hold then has 2 possible causes, a limiting flag and a waiting state. They are recorded apart, and a choice never removes the flag cause. An older installed hook can remove the hold at one of its events. If that event reported an ID, the waiting state ends under FR-16. If it did not, the scanner sets the hold again at its next pass. Accepted limit: between those 2 moments, a version before this slice can restart that terminal.

### DR02-03b — FR-06

Replace:

> or 2 terminals hold the same ID; then they wait.

with:

> or 2 terminals hold the same ID; then each of them needs a choice (FR-16).

### DR02-06 — FR-07

Replace:

> It opens from `Choose session` on the card of a waiting or unconfirmed terminal and from Resume on a waiting terminal.

with:

> It opens from `Choose session` on the card of every Codex terminal of this machine, also one with a verified binding, so that the person can change an earlier choice, and from Resume on a waiting terminal. A new choice replaces the binding.

### DR02-09 — FR-11

Replace:

> A restart by a bound ID of a terminal of another machine stays as before this slice: this computer types it, and the existing attempt mark on the terminal keeps a second computer from typing it again.

with:

> A restart by a bound ID of a terminal of another machine stays as before this slice: this computer types it under the rules that exist today, which are a bound ID in the label, the auto resume setting, the hold, and the attempt mark that keeps a second computer from typing it again. The registry of this computer holds no conversation of another machine, so from FR-06 only the notification for an unconfirmed ID applies there: no grant and no owner check.

### DR02-07, DR02-11b — FR-14

Replace the whole row with:

> | FR-14 | Apply the same rules without the registry, and lose nothing when the setting changes. | With session management off, the scanner runs in the Agent Resume block, and FR-01 to FR-05, FR-07 to FR-10 and FR-16 apply. Refusals and waiting states are kept in labels of the terminal in both modes, so a change of the setting in either direction loses none. Without the registry, a session that a live terminal holds has an owner, and the claim memory of Codex IDs gives the other owners: it is shared by all windows, survives a restart of the app, and keeps an ID for 30 days after a terminal last held it. When session management turns on, each claimed ID is an input of the import of FR-13 and stays owned until the registry accounts for it. When it turns off, the Codex conversations that the registry records with an owner enter the claim memory. Absent without the registry: grants (FR-06 restarts without one), owners that only the registry learns afterward, the import of FR-13 and the journal of FR-17. Known limit: with session management off, a conversation that moved to Structured execution is protected only by the claim memory. After a rollback to the version before this slice, the only guarantee is that a waiting terminal is not restarted automatically, within the limit of FR-05. That version does not know refusals, and its Resume button can still type the "last session" command. |

### DR02-10b — FR-15

Replace:

> When a prerequisite of the daemon is missing (no shown Core block, or no Node.js 22), FR-06 applies and the panel names the missing prerequisite.

with:

> When a prerequisite of the daemon host is missing on this computer (no Node.js 22, or no Core block in the shown layout), session management counts as off for recovery: the scanner runs in the Agent Resume block under FR-14, and the panel names what the registry needs. When the daemon has its prerequisites and is not available for a time (it starts, or it stopped after an error), FR-06 applies: no inference and no automatic restart until it returns.

### DR02-03c, DR02-14a — FR-16

Replace the whole row with:

> | FR-16 | Say why a terminal waits or did not restart, and what ends each state. | Needs a choice: a refusal on this terminal, or 2 terminals with the same ID. This state ends only by a choice, by `Confirm`, or by verified evidence for that terminal (a hook report with the marker, a screen read, a command that names an ID, an open session file). Waits for a cause: 2 or more candidates or claimants; no session found, which covers a Codex before its first prompt; the reader cannot cover the dates of FR-03; the conversation is open in another place; restart grant refused; grants suspended; Core daemon not available; the agent runs and its hook does not report; the hook is not installed; shell not ready. This state ends when its cause ends, and FR-04 then applies again; the person can also end it with `Choose session`. In both states there is no "last session" command and no automatic restart. Each cause has its own card text and next step, and a terminal of another machine has its own text and no action. The identity state reads `unconfirmed` and the choice state reads `choose a session`, as text and apart from the run state of the card. The indicator counts the terminals that need a choice, and those that wait with 2 or more candidates or claimants, apart from the session count. |

### DR02-14b — Constraints, first bullet

Replace:

> It depends on the registry PRD for grants, evidence classes, import accounting, the suspension of grants and the journal limits.

with:

> It depends on the registry PRD for grants, evidence classes, import accounting and the suspension of grants.

### DR02-15a — Constraints, context probe bullet

Replace:

> - The Core context probe already matches Codex terminals to session files for the context meter of Agent Cards. In the Core daemon, recovery and the probe use one header reader and one candidate policy, so that the meter of a terminal with a bound ID shows that session.

with:

> - The Core context probe already matches Codex terminals to session files for the context meter of Agent Cards, by a rule of its own (the latest written session). Required result: for a terminal with a bound ID, the meter that the daemon serves shows the bound session. How the probe and recovery share code is for the TechSpec.

### DR02-15b — Constraints, tests bullet

Replace:

> - The matching rule, the classification and the restart eligibility are tested as code without the Herdr API, for every scenario of OBJ-01, before other work of this slice builds on them.

with:

> - The matching rule, the classification and the restart eligibility have automated tests for every scenario of OBJ-01, and those tests run without the Herdr app.

## Settled findings

- DR02-12: settled, inherited from DR01-12 of designreview_01.
- DR02-16: declined in this round (Minor).

The other 14 items were fixed with an edit under DEC-10, and a fix does not settle.

## Design cap decision

No finding is open. 18 edits for 14 items have no independent re-audit:

- Blocker: DR02-01 claimant rule with bound terminals (FR-04); DR02-02 a restart keeps the state of its binding (FR-01); DR02-03 the 2 waiting states and what ends each (FR-16).
- Major: DR02-04 hold and old hooks (FR-05); DR02-05 class of scanner-decided bindings (FR-02); DR02-06 change of a verified choice (FR-07); DR02-07 lifetime of the claim memory (FR-14); DR02-08 observed start of the agent (FR-03); DR02-09 restart of a remote terminal (FR-11); DR02-10 missing prerequisite of the daemon (FR-15, OBJ-03); DR02-11 refusals in labels in both modes (FR-14).
- Minor: DR02-13 open session file as class (b) (FR-01); DR02-14 two leftover lines; DR02-15 results in place of mechanisms in 2 constraints.

DEC-11 authorizes one extra independent round, designreview_03, in the same session. No further round is available after it.

## Limitations

- The coordinator session runs from D:/MyProjects/herdr-mods (branch beta), where the SDD skills are installed. The feature workspace is D:/MyProjects/herdr-mods-agent-chat. The instruction to each Goldfish therefore stated that relative paths resolve against the workspace, in addition to the items of the Goldfish contract.
- The round is not clean and it is the last regular round. Churn: DR02-09 is in the scope of the DR01-08 fix, and a revert of that fix would resolve it. Three items reopen fixes of round 1 (DR02-01, DR02-04, DR02-15) and one reopens an escalation (DR02-10).
