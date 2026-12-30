# PRD — Agent session recovery

## Problem and context

Agent Resume is a kit mod that starts agent sessions again after a reboot. For that it must know which provider session runs in each terminal. It keeps this binding as labels on the terminal. Nine other kit mods read the `resume.*` labels, most of them `resume.session` as the identity of a session: Agent Cards, Agent Chat, Agent Wall, Daily Log, Handoff, Kanban, PowerMods Core, Session Hub and Tab Namer.

Today the binding does not have the same strength for every provider:

| Provider | Source of the session ID today | Weak point |
| --- | --- | --- |
| Claude Code | A hook that runs inside the terminal at session start and end | None known: the hook knows its terminal |
| Antigravity | A hook at session start, which runs at the first prompt | No ID before the first prompt |
| OpenCode | A plugin inside the terminal | None known |
| Codex | No hook. Agent Resume reads the first line of the Codex session files and matches by folder and start time | An inference. The session file has no terminal or process field |
| Any provider without its hook | The ID in the command of the terminal, or none (`last session`) | A new conversation in the same process is not reported |

The inference for Codex fails with 2 Codex terminals in one folder. After one conversation moved to Structured execution and its terminal closed, Agent Resume gave that session to the other terminal. Opening the conversation again focused unrelated work. Agent Resume now remembers claimed Codex IDs in memory for 2 days; that memory does not survive a restart of the app, and other windows do not see it. A second weak point is in the restart: for a terminal with no known ID, Agent Resume types the "last session" command of the provider when the folder has one agent of that kind, and that command can open a conversation that belongs elsewhere.

Codex has no hook in Agent Resume because its README states that a Codex hook cannot know the terminal of its session. A test on 2026-12-29 shows that this no longer holds (see Assumptions and sources): with Codex 0.180.0 on Windows, a session start hook of Codex got the terminal of its own session and the right session ID in every tested case, which are a new session, a new conversation in the same process and a resumed session, with and without the shared background daemon of Codex.

This slice therefore removes both guesses. Codex gets a hook like the other 3 providers, and Agent Resume no longer types the "last session" command. The rule of the slice is: a missing ID is acceptable, a wrong ID is not. Agent Resume treats a binding as verified only when a hook reported it from that terminal, and it restarts automatically only a verified binding.

The first slice of this series, tasks/prd-01-agent-sessions-registry/prd.md, defines a registry in PowerMods Core. It gives each conversation one identity, records who runs it and accepts a binding as verified only with evidence of a listed class. This slice makes Agent Resume a correct source of that evidence.

This slice delivers changes in Agent Resume only: its scanner, its restart, its panel and indicator, the hooks and the plugin that it installs, a new hook for Codex, and its install, update and rollback steps. The nine label readers keep their behavior in this slice. The actions that need a verified binding for a transfer, a stop or a delete ship in slices 03 to 05.

Terms used below:

- Conversation: one provider session, the Agent Session of CONTEXT.md. A transfer changes who may run it, between Terminal and Structured execution. It is not the Handoff of CONTEXT.md.
- Binding: the statement that one terminal runs one conversation. It is written in the labels `resume.agent`, `resume.session` and `resume.pid` of the terminal. Bound ID: the ID in the session label, verified or unconfirmed. A binding belongs to one run of the agent in that terminal, and to the restarts that Agent Resume types with its ID (FR-20).
- Hook: the script or plugin that Agent Resume installs in a provider. It runs when a conversation starts and writes the labels. Hook report: one run of a hook that writes a session ID. A hook reports once for each conversation: at its start for Claude Code and OpenCode, and at its first prompt for Antigravity and Codex. It also reports when a session is resumed.
- Source marker: one new label that only a hook writes. It names the session ID that the hook reported. The TechSpec sets its name; it is the contract that slice 03 gives to the readers that start actions.
- Evidence class: the kind of proof behind a binding, from the registry PRD. This slice supplies class (b) only: the provider reported the ID from inside that execution, which here is a hook report. It supplies no class (a) and no class (c).
- Verified binding: a session label with a source marker for the same ID. It is the last conversation that a hook reported from that terminal. Unconfirmed binding: a session label without a source marker, which a version before this slice or a hook of an older version wrote. Terminal without an ID: a terminal with an agent and no session label. The registry PRD calls every conversation that is not verified provisional: that covers an unconfirmed binding and a terminal without an ID.
- Scanner: the part of Agent Resume that reads the terminals and their labels at each pass, classifies each binding and decides restarts. It runs in the Agent Resume block of a shown layout.
- A terminal lost its shell: after a reboot or a restart of herdr-core, the terminal has a new shell and no agent. Agent Resume sees it because the shell pid differs from the label `resume.pid`.
- Attempt mark: the existing label `resume.tried`. It holds the shell pid of the last restart that Agent Resume typed. The scanner does not type a restart again in a shell that has the mark, and the mark tells it which agent runs it started itself.
- Hold: the existing label `resume.hold`, which stops the automatic restart of a terminal. A hook sets it when it could not record a flag that limits the agent, so that the agent does not restart with more permissions. This slice does not change it.
- Shell wait: the existing setting of Agent Resume, 1 to 30 s, that a new shell gets before the scanner types in it.
- Session management: the Core setting that turns the registry on, defined in the registry PRD. It is one setting for the computer. Restart grant: the answer of the registry to a restart, which the registry PRD lists among the requests that it arbitrates (its FR-08).
- Machine: a computer where terminals run. This computer: the computer whose Herdr app the person uses now.

## Outcomes and metrics

| ID | Expected outcome | Metric or evidence |
| --- | --- | --- |
| OBJ-01 | Agent Resume never shows as verified a session that no hook reported from that terminal, and never restarts a guess. | Every scenario of Table D gives its expected result, and each one has an automated test of the rules of Tables A and B and of FR-20. The known gap of Table A is the one accepted exception. |
| OBJ-02 | When Agent Resume does not restart or does not know, the person sees why and what to do. | Every terminal that lost its shell and did not restart, and every terminal with a running agent and no verified binding, shows one cause and one next step from Table C. A terminal whose agent ended in the same shell needs no restart and leaves the panel as before this slice. |
| OBJ-03 | Recovery works without Agent Chat and without the registry. | With Agent Chat off, the scanner, the restart and the panel work. With session management off, the same rules apply without the registry (FR-14). |
| OBJ-04 | The person can see whether a binding is verified. | The card of each terminal shows that its binding is verified or `unconfirmed`, or that it has no ID, and the current cause from Table C. |

## Stories and journeys

| ID | User | Need | Benefit | Flow or edge |
| --- | --- | --- | --- | --- |
| US-01 | Developer with 2 Codex terminals in one folder | Each terminal keeps its own conversation | No work lands in the wrong conversation | Start both in either order, send prompts, start a new conversation in one, close one after a transfer. |
| US-02 | Developer after a reboot | Sessions come back without a click when that is safe | No manual restart | Terminals with a verified ID restart. Every other terminal does not, and says why. |
| US-03 | Developer who sees a wrong or old session on a card | Drop it | The next restart does not open it | Use Forget on the card. The terminal has no ID until its next conversation or resume, when the hook reports the current session. |
| US-04 | Developer who wants an outside conversation in Herdr | Bring it in on purpose | Unrelated history never appears by itself | Use Continue in Session Hub, or type the resume command with the ID in a Herdr terminal. The terminal has no ID until the hook reports, at the start or at the first prompt. |
| US-05 | Existing kit user at the upgrade | Keep running sessions and labels | No wrong restart from old data | Upgrade with sessions running, get the Codex hook, reboot, use Resume on the terminals that still have old labels, then roll back to the previous version. |
| US-06 | Person with 2 computers | The 2 computers read one state for a terminal | A remote terminal is not shown in 2 ways | Open the same remote machine from 2 computers. |
| US-07 | Person who reports a problem | Find why a terminal did not restart or is not verified | A report that can be acted on | Read the cause and the next step on the card. |

## Functional requirements

The registry PRD defines grants, evidence classes, import accounting and the suspension of grants. This slice reports observations to the registry and obeys its answers. Agent Resume types every restart command; the registry never does. FR-03, FR-04, FR-07, FR-08, FR-10 and FR-17 of earlier drafts are removed; their numbers are not used again.

| ID | Requirement | Acceptance criterion |
| --- | --- | --- |
| FR-01 | Classify each binding by its evidence. | The scanner applies Table A to every terminal at each pass and, with session management on, reports the result to the registry. Nothing else makes a binding verified, and the scanner writes no session ID: only hooks do. Table A uses only the labels of the terminal, so every window and every computer gets the same result, with or without the registry and after a restart of the app. |
| FR-02 | Make hook evidence carry its own origin. | Each hook and the plugin write the source marker together with the session ID. No other code writes or refreshes the marker, and every path that clears or replaces the session label clears it. A marker for another ID than `resume.session` counts as absent. A hook writes nothing for a one-shot run and for a sub-agent, as the hooks do today; to apply this rule a hook may read the session file of the ID that it reports. A hook also writes nothing in a terminal that another agent started (a terminal with a parent): this rule is new for every hook and the plugin, and it makes the README sentence "sub-agents are not recorded" true. The Codex hook tests the version of its own Codex and writes nothing below 0.180.0, the first version that the kit tested. A hook of an older version of Agent Resume keeps working and produces unconfirmed bindings. |
| FR-05 | Never type the "last session" command. | Agent Resume never types the "last session" command of a provider, neither automatically nor from the Resume button. The settings "Auto resume the last session" and "Agents without a hook" are removed in every place that shows them, the PowerMods Settings tab included. For a terminal without an ID, the card shows what the person can type in the terminal: the resume command with an ID, or the command of the provider for its last session. |
| FR-06 | Restart automatically only a verified binding. | For a terminal that lost its shell, the scanner applies Table B. The Resume button of a card types the resume command for the bound ID of that terminal, verified or unconfirmed; a terminal without an ID has no Resume button. With session management on, an automatic restart and the Resume button both ask the registry for a restart grant first; when the registry refuses, suspends grants or cannot be reached, neither types a command, and the card shows the status and the next step that the registry gives. After a grant, Agent Resume types the command and then reports to the registry whether the agent started, so that no grant stays open. The person can always type a command in the terminal by hand. The scanner does not type a restart twice in one shell. With session management on, the grant gives at most one restart command for a shell among the windows of this computer. Without the registry, and between 2 computers, 2 scanners can both type one; this limit exists before this slice. |
| FR-09 | Let the person drop a binding. | Forget stays on every card: it removes the labels of the binding, the source marker included. When an agent still runs in the terminal, the scanner records it again as a terminal without an ID (FR-15), so the card stays and shows "No ID". The ID returns only when the hook reports, at the start of the next conversation or after a resume. This slice adds no action that makes a binding verified by a click. |
| FR-11 | Keep one state for a terminal that 2 computers see. | Every fact about a binding is in the labels of its terminal, and hooks run on the machine of their terminal, so every computer reads the same state. The card of a terminal of another machine names its machine and has the same actions as a local card (Resume, Forget). A restart is decided by the computer that types it, with its own version and its own "Auto resume" setting. Known limit: a computer that still runs the version before this slice applies the old rules to a terminal that it sees, the "last session" command included. |
| FR-12 | Keep automatic discovery apart from deliberate import. | Agent Resume reads no provider session file to find the session of a terminal, and it takes no ID from a command. A provider session enters through Agent Resume in one way only: its hook reports it from a Herdr terminal. Continue of Session Hub and a resume command that the person types in a terminal are the 2 deliberate entry points: each starts the provider with the ID, and the hook then reports it. This slice adds no import screen. |
| FR-13 | Bring the existing labels into the registry without trusting them. | At the first run with session management on, the order is: owners that the registry already knows, then the existing labels, then grants. Each existing label is one input of the registry import and enters with the state that Table A gives it. A verified label of a terminal that lost its shell is evidence from the last run of that terminal; the registry accepts it for a restart grant (see Constraints). Two terminals with the same ID both need attention (Table C). |
| FR-14 | Apply the same rules without the registry. | With session management off, Tables A, B and C and FR-20 apply without the registry: no grant is asked, and the rows that name the registry do not apply. Only the setting decides the mode, so every window of the computer works in the same mode. After a rollback to the version before this slice, that version works as it did, with its own match for Codex; it ignores the source marker, and the rollback step of the README removes the Codex hook entry. Known limit: a marker stays on its terminal after a rollback. If the old match writes the same ID there again and the kit is then upgraded once more, that label reads as verified. |
| FR-15 | Run the scanner in the Agent Resume block, under the settings of the person. | One scanner serves both modes and runs in each window whose shown layout has the Agent Resume block, as before this slice. Two windows give the same result, because they read the same labels. The scanner obeys the setting "Auto resume" and the on and off switch of the mod: with Agent Resume off, it writes no label and types no restart. For every provider alike, it records a terminal where a known agent runs and that has no labels (its agent and its shell pid, without an ID), so that every agent terminal has a card. It does not record a terminal that another agent started. |
| FR-16 | Say why a terminal did not restart or is not verified. | Each row of Table C has its own card text and next step, in both modes. When 2 rows fit, the first one in the table wins. The identity state reads `unconfirmed` as text, apart from the run state of the card, and an unconfirmed card shows the whole ID. A condition that affects every terminal (grants suspended, registry not reachable) shows once as a banner in the panel and in the indicator. The indicator counts the terminals that need attention apart from the session count. |
| FR-18 | Give Codex a hook. | Agent Resume has a session start hook for Codex with the same install and update steps as for the other providers, and its README and the kit setup say so in place of "Codex needs nothing". The hook writes the same labels as the hook of Claude Code: the agent, the session ID, the shell pid, the flags that it can record, the hold when a flag that limits the agent cannot be kept, and the source marker. It follows FR-02. The install step tells the person when Codex asks to trust the new hook. |
| FR-19 | Remove the inference for Codex. | No code of Agent Resume gives a terminal a session by folder and time, and the claim memory of Codex IDs is removed. A Codex label that the old match wrote stays on its terminal as an unconfirmed binding until a hook report replaces it or the person uses Forget. |
| FR-20 | End a binding when another run of the agent starts. | When an agent runs in a new shell of a terminal and Agent Resume did not type the restart in that shell, the scanner removes the session label and the source marker of that terminal. The terminal has no ID until the hook reports. When Agent Resume typed the restart, the binding stays. A hook report in the new shell writes the binding of the new run, and the scanner does not remove it. |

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

## Non-functional requirements

| ID | Attribute | Limit or criterion |
| --- | --- | --- |
| NFR-01 | Responsiveness | A pass with no change causes zero label writes and zero registry writes. The scanner reads no provider session file. |
| NFR-02 | Compatibility | Labels and hooks of earlier versions keep working and give unconfirmed bindings. New Agent Resume with a Core that has no registry works as with session management off. A rollback needs no cleanup of labels. |
| NFR-03 | Privacy | Labels and logs hold IDs, times and cause codes only: no prompt text, no screen text and no credentials. |
| NFR-04 | Accessibility | States and causes are text, not color only. The card actions work with the keyboard, show focus, and cancel without sending keys to a terminal. |
| NFR-05 | Platform | Windows, macOS and Linux. The Codex hook is tested on Windows only (see Assumptions). Before a release, it is tested on each system that the README lists for Codex, or the README names the systems where it is not tested. |
| NFR-06 | Diagnosability | A failed pass of the scanner shows its error in the panel, with the time of the last completed pass. |

## User experience

The Agent Resume panel stays the home of recovery. A card keeps its run state (active, waiting for resume, resume failed, stopped) and adds an identity line. A verified binding shows the start of its ID as today. An unconfirmed binding shows `unconfirmed` and its whole ID. A terminal without an ID says so. Each card that did not restart or is not verified shows the cause and the next step of Table C. A card of another machine names its machine.

The person is not interrupted when a binding is unconfirmed: the panel and the indicator show the state.

A condition that affects every terminal shows once, as a banner in the panel and in the indicator. The settings "Auto resume the last session" and "Agents without a hook" leave the panel and the PowerMods Settings tab, and the README replaces its text about Codex, about agents without a hook and about sub-agents.

## Constraints and dependencies

- This PRD is slice 02 of 5: 01 registry; 02 recovery (needs 01); 03 execution (needs 01 and 02); 04 navigation (needs 01 to 03); 05 chat (needs 03 and 04). It depends on the registry PRD for grants, evidence classes, import accounting, the suspension of grants and the statuses of a registry that cannot be reached.
- Four texts of the registry PRD must change before the joint approval of the PRDs. Its FR-02 says that Codex hooks cannot know the terminal, which the test of this slice contradicts. Its FR-08 must name the Resume button of Agent Resume among the entry points that need a grant. Its rule that verified evidence is tied to the current source lifetime must say that, for a restart grant, the evidence is the last hook report of the terminal before it lost its shell. Its default for session management must be off on a computer that lacks a prerequisite of the Core daemon, which are Node.js 22 or newer and a shown layout with the PowerMods Core block, so that an upgrade does not stop the automatic restart there. The registry PRD (its FR-12) requires a distinct status and a safe next step for each case in which it gives no grant; the cards of this slice show them as the registry gives them.
- Owner decisions, recorded here with their reasons so that the TechSpec does not reopen them. No inference for Codex, no "last session" command, no ID from a command and no automatic restart of an unconfirmed binding: every rule that guessed a session was a source of wrong bindings, and the provider can report the session itself. One scanner in the Agent Resume block in both modes: without session files to read, a second scanner process would add only a writer handshake and a settings channel. The session label stays where the nine readers expect it, and one new label, the source marker, says that a hook verified it: every fact about a binding is in one place that all windows and computers read.
- The rules of Tables A and B have automated tests for every scenario of Table D, and those tests run without the Herdr app.
- Known limit until slice 03: a mod that starts an action on a session (Agent Chat, Agent Wall, Handoff) still reads `resume.session` without the source marker and can act on an unconfirmed ID. Agent Cards, Agent Wall and Kanban also match a session on their own when the label is empty. Slice 03 gets the list of these readers and one shared helper.
- Planning and implementation follow the kit rules of AGENTS.md: the on and off switch of the Mods tab, shared keys for preferences, the installed copy of each mod, and a higher setup version with release notes for the new hook and the removed setting.

## Out of scope

- Process control of a transfer, grants for stop and delete, and the change of the nine label readers (slice 03).
- Card rendering in Agent Cards, Kanban and Agent Wall (slice 04), and the Chat and Terminal switch (slice 05).
- Any way to find the session of a terminal whose hook did not report: a list of candidate sessions, a read of the provider screen, a scan of provider files, or the ID in a command.
- A confirmation of a binding by the person. A later slice can ask for it at the action that needs it.
- A history of binding changes. The registry PRD owns the diagnostics of grants and refusals (its FR-14).
- A new screen for deliberate import.
- Terminals that an agent started as helpers, and headless sessions: their hooks write nothing (FR-02).
- A change of the context meter of Agent Cards, which keeps its own match of Codex sessions.

## Discarded alternatives

| Alternative | Reason for rejection |
| --- | --- |
| Keep the match by folder and start time as a fallback for a Codex without a hook | Three review rounds of an earlier draft found every blocking defect in those rules: each fix opened a new case of a wrong binding. A terminal without an ID is acceptable; a wrong ID is not. |
| Keep the automatic "last session" command for an agent without a hook | It opens the newest session of the folder, which can belong to another terminal or to no terminal of Herdr. |
| Restart an unconfirmed binding automatically | A label without a source marker can come from the old Codex match or from a hook of an older version. The person resumes it once, and the hook then verifies it. |
| A `Confirm` button that makes a binding verified | The card has nothing that tells the person which conversation an ID is. Resume and the next hook report verify without a guess. |
| Let the person choose among candidate sessions, or read the session ID from the Codex screen | Both serve only a terminal whose hook did not report. They add a list of sessions, a parser of the provider screen and a record of refusals for a case that the first prompt ends. |
| Take the ID from the command that started a terminal, or from the command line of a running agent | A command keeps its ID after a new conversation in the same process. To use it once, and never after Forget, Agent Resume would need a second persistent record on the terminal. The hook reports the session at its start or at its first prompt. |
| Keep the "last session" command on the Resume button | The command names no conversation, so the registry has nothing to grant, and it can open a conversation that another owner runs. The card shows the command, and the person can type it. |
| Keep the setting "Agents without a hook" | All 4 providers have a hook, and the "last session" command is gone. The setting would only hide the card of a terminal whose hook did not report. |
| Accept a hook report when the hook process descends from the shell of the terminal | A shared daemon that a terminal started also descends from that shell, so the check does not separate the 2 cases. A tested minimum version does. |
| A second label that copies the state of a binding | The source marker already says that a hook verified the ID. A copy needs a second writer and can be stale when no window shows the Agent Resume block. |
| Keep a journal of binding changes | With no inference, the labels say whether a binding is verified. A journal would add a record to the store of another slice and would not exist without the registry. |
| Run the scanner in the Core daemon | With no session files to read, the scanner only reads labels. A second process would need a handshake for one writer and a channel for the settings of the mod. |
| Bind and restart a terminal only from the computer of its machine | A machine without the Herdr app would lose every automatic restart that works today. Labels already make the state the same for every computer. |

## Assumptions and sources

- Product rules come from the owner's concept interview for this slice, from the approved concept review, and from the owner's decisions after the test below.
- Fact checked on 2026-12-29 (Windows, Codex CLI 0.180.0, 5 conversations in 4 terminals, a hooks file in the project folder): a session start hook of Codex received the terminal of its own session and the session ID in every case. The cases were a new session with the shared daemon of Codex on, with `--no-daemon` and with `--disable daemon_auto_start`; a new conversation in the same process; and `codex resume` with an ID in another terminal. In the case with the shared daemon on, the test terminal had not started that daemon. The hook ran at the first prompt of each conversation. The reported ID was equal to the ID in the name of the session file. The test did not record which process started the hook.
- A1, assumption to validate before the TechSpec: a hook in the user hooks file of Codex (`~/.codex/hooks.json`) behaves like the hook in a project folder of the test, Codex asks the person once to trust it, and the hook can tell a one-shot run, a sub-agent and a terminal with a parent from an interactive session in a terminal of the person. That file exists on the test computer with another session start hook. If A1 fails, the install step of FR-18 or the rule of FR-02 changes.
- A2, assumption to validate before a release: a Codex hook gets the terminal of its session on macOS and Linux, and on a remote machine, as on Windows. Until then NFR-05 applies.
- A3, assumption: an older Codex ran its hooks in a shared daemon with the environment of another terminal, as agent-resume-app/README.md (How it works) describes. The lowest Codex version with the tested behavior is not known; FR-02 starts at 0.180.0.
- A4, assumption: Codex also runs the session start hook after it clears or compacts a conversation, when that gives a new session ID. Not tested. If it does not, the labels name the earlier ID until the next start, which is the known gap of Table A.
- Current behavior: the labels and the forget rules in agent-resume-app/README.md (How it works, Limits); the scan loop and the "last session" rule in agent-resume-app/mods/agent-resume/main.js:39–45,69–137; the restart command, the attempt mark and the shell wait in agent-resume-app/mods/agent-resume/main.js:147–154 and resume.js:157–168; the Codex match in agent-resume-app/mods/agent-resume/codex.js:64–99; the claim memory, the pid refresh and the record of an unlabeled terminal in agent-resume-app/mods/agent-resume/scanner.js:21–28,67–88,94–100; the read of the command that started a terminal in agent-resume-app/mods/agent-resume/resume.js:126–135,185–189; the hook rules for one-shot runs and sub-agents in agent-resume-app/mods/agent-resume/hooks/herdr-agent-resume.ps1:88–89,240–253; the settings of the mod in agent-resume-app/mods/agent-resume/kit.json; the install step for hooks in SETUP-PROMPT.md, "Agent hooks of `agent-resume`".
- The incident is recorded in agent-chat-app/HANDOFF.md under Follow-up validation on Windows. Continue is in session-hub-app/mods/session-hub/continue.js:32–46.

## PRD acceptance gate

- [x] Every requirement has an ID and an observable criterion.
- [x] Metrics, boundaries, and out-of-scope items are explicit.
- [x] Internal rules came from the user or an identified project source.
- [x] Implementation details remain in the TechSpec.
