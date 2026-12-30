# Design review — 02-agent-sessions-recovery — designreview_06

- Scope: product
- Target: tasks/prd-02-agent-sessions-recovery/prd.md
- Round: 3, the single extra round after the cap of 2 (DEC-19). Previous round of the cycle: designreview_05
- Base: HEAD e89ba901fed5bcebb32ef045d18cc6a1a6a24b4a
- Target artifacts: prd.md sha256 e13bee70cb8a6ab3283eeab3785791f2c0ed1dc788781d1b69455cc7055793c9
- Clean round: no. Consecutive clean rounds: 0
- Resolution applied: yes
- State: ACCEPTED WITH PENDING ITEMS
- Revised prd.md sha256 after the resolution: 184262313f95bf6337002e2071a07bb6729060297b72d256a43d8ed6484163e2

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
| comprehension | completed | [Report](comprehension.md) | 1 | 8 | 5 |
| zoom-out | completed | [Report](zoom-out.md) | 0 | 4 | 3 |

The 21 raw findings yield 16 distinct items (1 Blocker, 8 Major, 7 Minor). Both lenses reported that Forget and "record once" have no persistent fact behind them, that the attempt mark cannot tell one scanner from another, and that a failed restart is hidden by the order of Table C. One Minor is settled from earlier rounds.

## Comprehension paraphrase

### What it proposes

Agent Resume sometimes gives a terminal the wrong session, because it guesses the Codex session from folder and time and types a "last session" command. The PRD removes both guesses: Codex gets a session start hook, and no automatic restart uses "last session". A new source marker label says that a hook reported the session ID, and only such a verified binding restarts automatically. Unconfirmed bindings and terminals without an ID show a cause and a next step, and the person acts with Resume or Forget. The expected result is that a missing ID can occur, but a wrong ID cannot.

### How the current system works, according to the artifacts

Hooks or plugins (Claude Code, Antigravity, OpenCode) write `resume.*` labels on each herdr-core terminal. For Codex, Agent Resume reads session files and matches by folder and start time. A scanner in the Agent Resume block detects a new shell pid after a reboot and types the resume command. With no ID, it can type the "last session" command. Nine other mods read the labels. The registry of slice 01 is not built yet; it will arbitrate owners and grants.

Comparison with the intent: matches. No divergence finding.

## Findings

The exact text of each edit is in Proposed edits, under the same ID. The file [prd.proposed.md](prd.proposed.md) is the PRD with all of them applied, and [proposed-edits.json](proposed-edits.json) is the list in machine form.

| ID | Lens | Severity | Scope in prd.md | Fact | Status | Category | Justification | Proposed edit | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DR06-01 | both | Blocker | FR-09, FR-11, FR-12, FR-15, Table D 11 and 12 | After Forget the scanner must never take the ID from the command of the terminal again, and it records that ID "once". No label keeps "already read" or "forgotten", so the ID returns after an app restart or in another window. FR-15 and FR-12 also disagree on a Codex that starts with an ID. | new; churn against the DR05-07 fix | ESCALATE | The cause is the ID from a command. Proposal: Agent Resume takes no ID from a command. A session enters only when its hook reports it. After Forget the card stays and shows "No ID". | Terms, US-04, FR-01, FR-09, FR-12, Table A, Table D, Out of scope, Discarded alternatives | applied by human (DEC-20) |
| DR06-02 | both | Major | FR-06, Attempt mark | The mark holds the shell pid, so 2 scanners write the same value and "its own mark" cannot be told. | new; churn against the DR05-09 fix | FIX | The read-back leaves. The PRD states the obligation (the grant gives one restart among the windows of a computer) and the limit that exists today. | Terms, FR-06 | applied by human (DEC-20) |
| DR06-03 | zoom-out | Major | FR-15, OBJ-02, User experience | The setting "Agents without a hook" and the Codex exception in the scanner have no reason left: every provider has a hook and no "last session" restart exists. With the setting off, a terminal whose hook did not report has no card. | new | ESCALATE | The removal of a setting is the owner's decision. Proposal: remove it and record every agent terminal the same way for all providers. | FR-05, FR-15, User experience, Discarded alternatives | applied by human (DEC-20) |
| DR06-04 | comprehension | Major | FR-01, Table A, OBJ-01 | After a reboot the person can start the agent by hand. Until a hook reports, the old ID and marker stay, the card shows "verified" for a conversation that does not run there, and the next reboot restarts it. | new | FIX | A binding belongs to one run of the agent. The scanner removes it when an agent runs in a new shell that Agent Resume did not restart. | Terms, FR-20 (new), Table D 14 and 15 | applied by human (DEC-20) |
| DR06-05 | comprehension | Major | Table A, FR-13, FR-06, Constraints | The registry PRD ties verified evidence to the current source lifetime, which ends at a reboot, and it keeps a granted operation open until a result comes. This PRD says neither how old hook evidence counts nor that Agent Resume reports a result. | new | ESCALATE | One more text of the registry PRD must change: for a restart grant, the evidence is the last hook report of the terminal. The report of the result is a FIX in FR-06. | FR-06, FR-13, Table A, Constraints | applied by human (DEC-20) |
| DR06-06 | comprehension | Major | FR-18, FR-02 | The PRD does not list the labels that the Codex hook writes. Without the shell pid the lost-shell test fails, and without flags and hold a Codex with a limiting flag restarts without it. | new | FIX | The same labels as the Claude Code hook. | FR-18 | applied by human (DEC-20) |
| DR06-07 | comprehension | Major | FR-05, FR-06, Table C | With session management on, the Resume button asks for a grant, and the "last session" command names no conversation to grant. | new | ESCALATE | The owner kept the command on the Resume button (DEC-17). Proposal: Agent Resume never types it. The card shows the command, and the person can type it. | Problem and context, FR-05, FR-06, Table C, Constraints, Discarded alternatives | applied by human (DEC-20) |
| DR06-08 | zoom-out | Major | FR-02, Out of scope, Table D 9 | "As the hooks do today" is false for a terminal that another agent started: no hook tests for a parent terminal, and only the scanner skips such a terminal when it has no labels. | new | FIX | The rule is stated as new for every hook and the plugin, with a scenario, and the scanner does not record such a terminal. | FR-02, FR-15, Table D 10, A1 | applied by human (DEC-20) |
| DR06-09 | comprehension | Major | Table C, OBJ-02 | No row fits a terminal whose agent ended in the same shell. | new | FIX | OBJ-02 names the 2 cases that need a cause. Table C says when each group of rows applies. | OBJ-02, Table C | applied by human (DEC-20) |
| DR06-10 | comprehension | Minor | FR-14 | A marker that stays after a rollback is not always true: the old match can write an old ID again. | new | FIX | Stated as a known limit. | FR-14 | applied by human (DEC-20) |
| DR06-11 | comprehension | Minor | FR-11, US-06 | A second computer with the previous version, or with other settings, still applies its own rules to a shared remote terminal. | new | FIX | Stated as a known limit, with the rule that the computer that types decides. | FR-11 | applied by human (DEC-20) |
| DR06-12 | zoom-out | Minor | OBJ-01, Table A, Table D 6 | OBJ-01 says "never shows a wrong session as verified", and the known gap accepts one case. | new | FIX | OBJ-01 names the gap as its one exception, and "verified" is defined as the last conversation that a hook reported. | Terms, OBJ-01, Table A | applied by human (DEC-20) |
| DR06-13 | both | Minor | Table C | The row for a failed restart is below the rows for hold, unconfirmed and no ID, so it never shows after a manual Resume. | new | FIX | The row moves up. | Table C | applied by human (DEC-20) |
| DR06-14 | comprehension | Minor | Table C, US-05 | "The hook then verifies it" omits that Codex and Antigravity report at the first prompt. | new | FIX | The next step says to send a prompt. | Table C | applied by human (DEC-20) |
| DR06-15 | comprehension | Minor | Table C, Constraints | "The step that the registry status gives" and "a prerequisite of the Core daemon" are references with no content. | new | FIX | The prerequisites are named, and the PRD says that the registry PRD owns the statuses and their steps. | Table C, Constraints | applied by human (DEC-20) |
| DR06-16 | zoom-out | Minor | Terms, FR-02, FR-06, Constraints | The PRD is written in terms of labels and mechanisms. | settled (inherited, DR05-15) | — | The labels are the contract with other mods. The read-back of the attempt mark leaves with DR06-02. | — | settled |

## Proposed edits

### DR06-07a — Problem and context, rule of the slice

Replace the whole row with:

> This slice therefore removes both guesses. Codex gets a hook like the other 3 providers, and Agent Resume no longer types the "last session" command. The rule of the slice is: a missing ID is acceptable, a wrong ID is not. Agent Resume treats a binding as verified only when a hook reported it from that terminal, and it restarts automatically only a verified binding.

### DR06-04a — Terms: Binding

Replace the whole row with:

> - Binding: the statement that one terminal runs one conversation. It is written in the labels `resume.agent`, `resume.session` and `resume.pid` of the terminal. Bound ID: the ID in the session label, verified or unconfirmed. A binding belongs to one run of the agent in that terminal, and to the restarts that Agent Resume types with its ID (FR-20).

### DR06-01a — Terms: Verified binding

Replace the whole row with:

> - Verified binding: a session label with a source marker for the same ID. It is the last conversation that a hook reported from that terminal. Unconfirmed binding: a session label without a source marker, which a version before this slice or a hook of an older version wrote. Terminal without an ID: a terminal with an agent and no session label. The registry PRD calls every conversation that is not verified provisional: that covers an unconfirmed binding and a terminal without an ID.

### DR06-02a — Terms: Attempt mark

Replace the whole row with:

> - Attempt mark: the existing label `resume.tried`. It holds the shell pid of the last restart that Agent Resume typed. The scanner does not type a restart again in a shell that has the mark, and the mark tells it which agent runs it started itself.

### DR06-12 — OBJ-01

Replace the whole row with:

> | OBJ-01 | Agent Resume never shows as verified a session that no hook reported from that terminal, and never restarts a guess. | Every scenario of Table D gives its expected result, and each one has an automated test of the rules of Tables A and B and of FR-20. The known gap of Table A is the one accepted exception. |

### DR06-09a — OBJ-02

Replace the whole row with:

> | OBJ-02 | When Agent Resume does not restart or does not know, the person sees why and what to do. | Every terminal that lost its shell and did not restart, and every terminal with a running agent and no verified binding, shows one cause and one next step from Table C. A terminal whose agent ended in the same shell needs no restart and leaves the panel as before this slice. |

### DR06-01b — US-04

Replace the whole row with:

> | US-04 | Developer who wants an outside conversation in Herdr | Bring it in on purpose | Unrelated history never appears by itself | Use Continue in Session Hub, or type the resume command with the ID in a Herdr terminal. The terminal has no ID until the hook reports, at the start or at the first prompt. |

### DR06-01c — FR-01

Replace the whole row with:

> | FR-01 | Classify each binding by its evidence. | The scanner applies Table A to every terminal at each pass and, with session management on, reports the result to the registry. Nothing else makes a binding verified, and the scanner writes no session ID: only hooks do. Table A uses only the labels of the terminal, so every window and every computer gets the same result, with or without the registry and after a restart of the app. |

### DR06-06, DR06-08 — FR-02

Replace the whole row with:

> | FR-02 | Make hook evidence carry its own origin. | Each hook and the plugin write the source marker together with the session ID. No other code writes or refreshes the marker, and every path that clears or replaces the session label clears it. A marker for another ID than `resume.session` counts as absent. A hook writes nothing for a one-shot run and for a sub-agent, as the hooks do today; to apply this rule a hook may read the session file of the ID that it reports. A hook also writes nothing in a terminal that another agent started (a terminal with a parent): this rule is new for every hook and the plugin, and it makes the README sentence "sub-agents are not recorded" true. The Codex hook tests the version of its own Codex and writes nothing below 0.180.0, the first version that the kit tested. A hook of an older version of Agent Resume keeps working and produces unconfirmed bindings. |

### DR06-07b, DR06-03 — FR-05

Replace the whole row with:

> | FR-05 | Never type the "last session" command. | Agent Resume never types the "last session" command of a provider, neither automatically nor from the Resume button. The settings "Auto resume the last session" and "Agents without a hook" are removed in every place that shows them, the PowerMods Settings tab included. For a terminal without an ID, the card shows what the person can type in the terminal: the resume command with an ID, or the command of the provider for its last session. |

### DR06-02b, DR06-05b — FR-06

Replace the whole row with:

> | FR-06 | Restart automatically only a verified binding. | For a terminal that lost its shell, the scanner applies Table B. The Resume button of a card types the resume command for the bound ID of that terminal, verified or unconfirmed; a terminal without an ID has no Resume button. With session management on, an automatic restart and the Resume button both ask the registry for a restart grant first; when the registry refuses, suspends grants or cannot be reached, neither types a command, and the card shows the status and the next step that the registry gives. After a grant, Agent Resume types the command and then reports to the registry whether the agent started, so that no grant stays open. The person can always type a command in the terminal by hand. The scanner does not type a restart twice in one shell. With session management on, the grant gives at most one restart command for a shell among the windows of this computer. Without the registry, and between 2 computers, 2 scanners can both type one; this limit exists before this slice. |

### DR06-01d — FR-09

Replace the whole row with:

> | FR-09 | Let the person drop a binding. | Forget stays on every card: it removes the labels of the binding, the source marker included. When an agent still runs in the terminal, the scanner records it again as a terminal without an ID (FR-15), so the card stays and shows "No ID". The ID returns only when the hook reports, at the start of the next conversation or after a resume. This slice adds no action that makes a binding verified by a click. |

### DR06-11 — FR-11

Replace the whole row with:

> | FR-11 | Keep one state for a terminal that 2 computers see. | Every fact about a binding is in the labels of its terminal, and hooks run on the machine of their terminal, so every computer reads the same state. The card of a terminal of another machine names its machine and has the same actions as a local card (Resume, Forget). A restart is decided by the computer that types it, with its own version and its own "Auto resume" setting. Known limit: a computer that still runs the version before this slice applies the old rules to a terminal that it sees, the "last session" command included. |

### DR06-01e — FR-12

Replace the whole row with:

> | FR-12 | Keep automatic discovery apart from deliberate import. | Agent Resume reads no provider session file to find the session of a terminal, and it takes no ID from a command. A provider session enters through Agent Resume in one way only: its hook reports it from a Herdr terminal. Continue of Session Hub and a resume command that the person types in a terminal are the 2 deliberate entry points: each starts the provider with the ID, and the hook then reports it. This slice adds no import screen. |

### DR06-05a — FR-13

Replace the whole row with:

> | FR-13 | Bring the existing labels into the registry without trusting them. | At the first run with session management on, the order is: owners that the registry already knows, then the existing labels, then grants. Each existing label is one input of the registry import and enters with the state that Table A gives it. A verified label of a terminal that lost its shell is evidence from the last run of that terminal; the registry accepts it for a restart grant (see Constraints). Two terminals with the same ID both need attention (Table C). |

### DR06-10 — FR-14

Replace the whole row with:

> | FR-14 | Apply the same rules without the registry. | With session management off, Tables A, B and C and FR-20 apply without the registry: no grant is asked, and the rows that name the registry do not apply. Only the setting decides the mode, so every window of the computer works in the same mode. After a rollback to the version before this slice, that version works as it did, with its own match for Codex; it ignores the source marker, and the rollback step of the README removes the Codex hook entry. Known limit: a marker stays on its terminal after a rollback. If the old match writes the same ID there again and the kit is then upgraded once more, that label reads as verified. |

### DR06-03b — FR-15

Replace the whole row with:

> | FR-15 | Run the scanner in the Agent Resume block, under the settings of the person. | One scanner serves both modes and runs in each window whose shown layout has the Agent Resume block, as before this slice. Two windows give the same result, because they read the same labels. The scanner obeys the setting "Auto resume" and the on and off switch of the mod: with Agent Resume off, it writes no label and types no restart. For every provider alike, it records a terminal where a known agent runs and that has no labels (its agent and its shell pid, without an ID), so that every agent terminal has a card. It does not record a terminal that another agent started. |

### DR06-06b — FR-18

Replace the whole row with:

> | FR-18 | Give Codex a hook. | Agent Resume has a session start hook for Codex with the same install and update steps as for the other providers, and its README and the kit setup say so in place of "Codex needs nothing". The hook writes the same labels as the hook of Claude Code: the agent, the session ID, the shell pid, the flags that it can record, the hold when a flag that limits the agent cannot be kept, and the source marker. It follows FR-02. The install step tells the person when Codex asks to trust the new hook. |

### DR06-04b — Functional requirements, new FR-20 after FR-19

Replace the whole row with:

> | FR-19 | Remove the inference for Codex. | No code of Agent Resume gives a terminal a session by folder and time, and the claim memory of Codex IDs is removed. A Codex label that the old match wrote stays on its terminal as an unconfirmed binding until a hook report replaces it or the person uses Forget. |
> | FR-20 | End a binding when another run of the agent starts. | When an agent runs in a new shell of a terminal and Agent Resume did not type the restart in that shell, the scanner removes the session label and the source marker of that terminal. The terminal has no ID until the hook reports. When Agent Resume typed the restart, the binding stays. A hook report in the new shell writes the binding of the new run, and the scanner does not remove it. |

### DR06-01f, DR06-04c, DR06-09b, DR06-13, DR06-14 — Tables A, B, C and D

Replace the block from "### Table A" up to "## Non-functional requirements" with:

### Table A — state of a binding

| Row | Observation in the labels of the terminal | State |
| --- | --- | --- |
| 1 | A session label with a source marker for the same ID. | Verified, class (b). |
| 2 | A session label without a source marker for it: a label from before this slice, from a hook of an older version, or from the old Codex match. | Unconfirmed. |
| 3 | No session label. | Terminal without an ID. |

The labels of a terminal survive a reboot. After it, a verified binding is still the last conversation that a hook reported from that terminal, and Table B can restart it.

Known gap: a hook reports a conversation once, at its start or at its first prompt. Between the start of a new conversation in a running agent and that report, the labels still name the earlier conversation, and the card shows it as verified. A restart in that time resumes the earlier conversation; the new one has no content yet.

### Table B — automatic restart of a terminal that lost its shell

The scanner uses the first row that fits, after the shell wait.

| Row | Terminal | Automatic restart |
| --- | --- | --- |
| 1 | A hold is set, or the setting "Auto resume" is off. | No, as before this slice. |
| 2 | No bound ID. | No. |
| 3 | Unconfirmed bound ID, for any provider. | No. A label without a source marker can be old or wrong. |
| 4 | Verified bound ID that another terminal also holds, or that the registry records with an owner that is not this terminal. | No. The terminal needs attention. |
| 5 | Verified bound ID. | Yes, with that ID. With session management on, after a restart grant. |

### Table C — causes on a card, and what ends each one

When 2 rows fit, the first one wins. The rows "Not restarted" apply only to a terminal that lost its shell and has no agent. The rows "Not verified" and "No ID" apply only while an agent runs.

| State | Cause | Next step, and what ends it |
| --- | --- | --- |
| Needs attention | 2 terminals hold the same ID. | Forget on the terminal that does not run that conversation. It also ends when a hook report gives one of them another ID. |
| Needs attention | The registry records the bound conversation with an owner that is not this terminal. | Go to that owner, or Forget. It ends when that owner ends. |
| Not restarted | The registry gave no grant for the restart: it refused, it suspends grants, or it cannot be reached. | The next step that the registry gives with its status. The scanner tries again when the status changes. The Resume button is blocked for the same cause. |
| Not restarted | A restart command was typed and the agent did not start. | Resume on the card, or type the command in the terminal. The scanner does not try again in the same shell. |
| Not restarted | The terminal has no ID. | Type in the terminal the resume command with the ID, or the command of the provider for its last session. The card shows both commands and has no Resume button. |
| Not restarted | The binding is unconfirmed. | Resume on the card, which resumes that ID; for Codex and Antigravity, then send a prompt, so that the hook verifies it. Forget, if the ID is not the right one. |
| Not restarted | A hold is set, or "Auto resume" is off. | Resume on the card. The scanner does not try again. |
| Not verified | An agent runs and its binding is unconfirmed. | No action is needed: the binding is verified at the next hook report, at the start of the next conversation or after a resume. |
| No ID | An agent runs and its hook has not reported for this run. | Send a prompt. If the state stays, the hook is missing or fails, or the Codex is older than 0.180.0: the card names the README section. After Forget, the ID returns at the next conversation or resume. |

### Table D — scenarios of OBJ-01

| # | Scenario | Expected result |
| --- | --- | --- |
| 1 | 2 Codex terminals in one folder, started in either order; each sends a prompt. | Each terminal is verified with its own ID. |
| 2 | One of them starts a new conversation and sends a prompt. | That terminal is verified with the new ID. The other one does not change. |
| 3 | One terminal closes after its conversation moved to Structured execution. | The other terminal keeps its own ID. |
| 4 | A reboot with both verified. | Each terminal restarts with its own ID. |
| 5 | A reboot while one of them has sent no prompt. | That terminal has no ID and does not restart. Its card says so and shows the commands to type. |
| 6 | A reboot after a new conversation started and before its first prompt. | The terminal restarts the earlier conversation. This is the known gap of Table A. |
| 7 | A Codex label from the old match, at the first reboot after the upgrade. | The terminal is unconfirmed and does not restart. Its card offers Resume and Forget. |
| 8 | 2 terminals hold the same ID. | Neither restarts. Both need attention. |
| 9 | A one-shot Codex run or a sub-agent inside a terminal of another agent. | The labels of that terminal do not change. |
| 10 | An interactive agent in a terminal that another agent started. | That terminal gets no labels and no card. |
| 11 | A Codex older than 0.180.0 with the hook installed. | The hook writes nothing. The terminal has no ID. |
| 12 | Continue of Session Hub starts a Codex session, and a reboot comes before its first prompt. | The terminal has no ID and does not restart. After a first prompt, it is verified with that ID. |
| 13 | Forget on a terminal where an agent runs. | The card stays and shows "No ID". No ID returns before the next hook report. |
| 14 | After a reboot, the person starts the agent by hand in a terminal that had a verified binding, and sends no prompt. | The scanner removes the old binding. The terminal has no ID. |
| 15 | After a reboot, Agent Resume restarts a verified binding. | The binding stays verified with the same ID. |


### DR06-07c — User experience, last paragraph

Replace the whole row with:

> A condition that affects every terminal shows once, as a banner in the panel and in the indicator. The settings "Auto resume the last session" and "Agents without a hook" leave the panel and the PowerMods Settings tab, and the README replaces its text about Codex, about agents without a hook and about sub-agents.

### DR06-05c, DR06-15 — Constraints, registry PRD bullet

Replace the whole row with:

> - Four texts of the registry PRD must change before the joint approval of the PRDs. Its FR-02 says that Codex hooks cannot know the terminal, which the test of this slice contradicts. Its FR-08 must name the Resume button of Agent Resume among the entry points that need a grant. Its rule that verified evidence is tied to the current source lifetime must say that, for a restart grant, the evidence is the last hook report of the terminal before it lost its shell. Its default for session management must be off on a computer that lacks a prerequisite of the Core daemon, which are Node.js 22 or newer and a shown layout with the PowerMods Core block, so that an upgrade does not stop the automatic restart there. The registry PRD (its FR-12) requires a distinct status and a safe next step for each case in which it gives no grant; the cards of this slice show them as the registry gives them.

### DR06-07f — Constraints, owner decisions bullet

Replace:

> No inference for Codex, no automatic "last session" command and no automatic restart of an unconfirmed binding:

with:

> No inference for Codex, no "last session" command, no ID from a command and no automatic restart of an unconfirmed binding:

### DR06-01g — Out of scope, third bullet

Replace:

> a list of candidate sessions, a read of the provider screen, a scan of provider files, or the command line of a running agent process.

with:

> a list of candidate sessions, a read of the provider screen, a scan of provider files, or the ID in a command.

### DR06-07e — Discarded alternatives, automatic last session row

Replace the whole row with:

> | Keep the automatic "last session" command for an agent without a hook | It opens the newest session of the folder, which can belong to another terminal or to no terminal of Herdr. |

### DR06-01i — Discarded alternatives, unconfirmed restart row

Replace the whole row with:

> | Restart an unconfirmed binding automatically | A label without a source marker can come from the old Codex match or from a hook of an older version. The person resumes it once, and the hook then verifies it. |

### DR06-08b — Assumptions, A1

Replace the whole row with:

> - A1, assumption to validate before the TechSpec: a hook in the user hooks file of Codex (`~/.codex/hooks.json`) behaves like the hook in a project folder of the test, Codex asks the person once to trust it, and the hook can tell a one-shot run, a sub-agent and a terminal with a parent from an interactive session in a terminal of the person. That file exists on the test computer with another session start hook. If A1 fails, the install step of FR-18 or the rule of FR-02 changes.

### DR06-01h, DR06-03c, DR06-07d — Discarded alternatives, command row and 2 new rows

Replace the whole row with:

> | Take the ID from the command that started a terminal, or from the command line of a running agent | A command keeps its ID after a new conversation in the same process. To use it once, and never after Forget, Agent Resume would need a second persistent record on the terminal. The hook reports the session at its start or at its first prompt. |
> | Keep the "last session" command on the Resume button | The command names no conversation, so the registry has nothing to grant, and it can open a conversation that another owner runs. The card shows the command, and the person can type it. |
> | Keep the setting "Agents without a hook" | All 4 providers have a hook, and the "last session" command is gone. The setting would only hide the card of a terminal whose hook did not report. |

## Inherited from designreview_04, designreview_05 and the previous cycle

Settled:

- DR05-15 and its earlier forms (DR04-16, DR03-13, DR02-15, DR01-18): the PRD keeps the names of the existing labels that other mods read. The name of the one new label is left to the TechSpec. A finding that only asks to move the existing names to the TechSpec is settled.
- Owner decisions that a finding cannot reopen by itself: no inference for Codex (DEC-15); one scanner in the Agent Resume block (DEC-16); no automatic "last session" command, no journal, and the setting alone decides the mode (DEC-17); no `Confirm`, only a verified binding restarts automatically, the Resume button needs a grant, and the Codex hook tests its own version (DEC-18).

The other items of designreview_04 and designreview_05 were fixed: the same problem in the same scope in this round counts as reopened.

## Settled findings

- DR06-16: settled, inherited from DR05-15.

## Accepted pending items

The owner accepted the PRD with pending items (DEC-20). No finding is open. 28 edits for 15 items were applied without an independent re-audit:

- Blocker, owner decision (ESCALATE): DR06-01 no ID from a command; a session enters only through a hook report (FR-01, FR-09, FR-12, Table D).
- Major, owner decisions (ESCALATE): DR06-03 the setting "Agents without a hook" removed (FR-05, FR-15); DR06-05 hook evidence of the last run for a restart grant, which the registry PRD must accept (FR-13, Constraints); DR06-07 no "last session" command typed by Agent Resume (FR-05, FR-06, Table C).
- Major, FIX: DR06-02 obligation and limit for one restart in a shell (FR-06); DR06-04 new FR-20, a binding ends when another run of the agent starts; DR06-06 labels of the Codex hook (FR-18); DR06-08 no labels in a terminal that another agent started (FR-02, FR-15); DR06-09 scope of OBJ-02 and of the rows of Table C.
- Minor, FIX: DR06-10 to DR06-15.

Four texts of the registry PRD (slice 01) must change before the joint HIL 1: see prd.md, Constraints and dependencies. The project design review before HIL 2 reads this PRD again as a cited source. Present these items at the joint HIL 1.

## Limitations

- The coordinator session runs from D:/MyProjects/herdr-mods (branch beta), where the SDD skills are installed. The feature workspace is D:/MyProjects/herdr-mods-agent-chat. The instruction to each Goldfish therefore stated that relative paths resolve against the workspace, in addition to the items of the Goldfish contract.
- The extra round is not clean, and no further round is available (DEC-19). Two items are churn against fixes of round 2 (DR06-01, DR06-02).
- Blocker counts of this PRD by round: 5, 3, 2 in the first cycle; 1, 0, 1 in this cycle. The Blocker of this round comes from one remaining source of an ID that is not a hook, the command of a terminal, and the proposal removes that source.
