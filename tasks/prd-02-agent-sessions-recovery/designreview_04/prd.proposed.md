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

This slice therefore removes both guesses. Codex gets a hook like the other 3 providers, and the "last session" command is no longer typed automatically. The rule of the slice is: a missing ID is acceptable, a wrong ID is not. Agent Resume treats a binding as verified only when the provider reports it from that terminal or when the person confirms it.

The first slice of this series, tasks/prd-01-agent-sessions-registry/prd.md, defines a registry in PowerMods Core. It gives each conversation one identity, records who runs it and accepts a binding as verified only with evidence of a listed class. This slice makes Agent Resume a correct source of that evidence.

This slice delivers changes in Agent Resume only: its scanner, its restart, its panel and indicator, the hooks and the plugin that it installs, a new hook for Codex, and its install, update and rollback steps. The nine label readers keep their behavior in this slice. The actions that need a verified binding for a transfer, a stop or a delete ship in slices 03 to 05.

Terms used below:

- Conversation: one provider session, the Agent Session of CONTEXT.md. A transfer changes who may run it, between Terminal and Structured execution. It is not the Handoff of CONTEXT.md.
- Binding: the statement that one terminal runs one conversation. It is written in the labels `resume.agent`, `resume.session` and `resume.pid` of the terminal. Bound ID: the ID in the session label, verified or unconfirmed.
- Hook: the script or plugin that Agent Resume installs in a provider. It runs when a conversation starts and writes the labels. Hook report: one run of a hook that writes a session ID. A hook reports once for each conversation: at its start for Claude Code and OpenCode, and at its first prompt for Antigravity and Codex. It also reports when a session is resumed.
- Source marker: a mark that only a hook writes, together with the session ID that it reports. It proves that the ID came from a hook.
- Evidence class: the kind of proof behind a binding, from the registry PRD. Class (b): the provider reported the ID from inside that execution; here, a hook report. Class (c): the person confirmed the binding; here, `Confirm` on the card. The registry PRD words class (c) as a confirmation "among the candidate conversations" and must take this wider wording before the joint approval of the PRDs. Class (a) of the registry PRD is not used by this slice.
- Verified binding: a binding with evidence of class (b) or (c). Unconfirmed binding: a session label without such evidence, for example a label written before this slice. Terminal without an ID: a terminal with an agent and no session label. The registry PRD calls every conversation that is not verified provisional: that covers an unconfirmed binding and a terminal without an ID.
- Scanner: the part of Agent Resume that reads the terminals and their labels at each pass, classifies each binding, writes the state label and decides restarts. It runs in the Agent Resume block of a shown layout.
- A terminal lost its shell: after a reboot or a restart of herdr-core, the terminal has a new shell and no agent. Agent Resume sees it because the shell pid differs from the label `resume.pid`.
- Attempt mark: the existing label `resume.tried`. It holds the shell pid of the last restart attempt, so that a restart is typed once for a shell.
- Hold: the existing label `resume.hold`, which stops the automatic restart of a terminal. A hook sets it when it could not record a flag that limits the agent, so that the agent does not restart with more permissions. This slice does not change it.
- Session management: the Core setting that turns the registry on, defined in the registry PRD. It is one setting for the computer. Restart grant: the answer of the registry to an automatic restart, which the registry PRD lists among the requests that it arbitrates (its FR-08).
- Machine: a computer where terminals run. This computer: the computer whose Herdr app the person uses now.

## Outcomes and metrics

| ID | Expected outcome | Metric or evidence |
| --- | --- | --- |
| OBJ-01 | Agent Resume never writes a wrong session as verified and never restarts a guess, in the known scenarios. | Zero wrong session IDs verified or restarted automatically across this matrix: 2 Codex terminals in one folder in both start orders; a new conversation in one of them; one terminal closed after a transfer; a reboot with both; a reboot while one of them has sent no prompt; a Codex label from the old match at the first reboot after the upgrade; 2 terminals that hold the same ID from labels written before this slice; a one-shot Codex run or a sub-agent inside a terminal of another agent; a Codex older than the tested version; a session that Continue of Session Hub started, followed by a new conversation in the same process. Every scenario has an automated test of the rules of Tables A and B. |
| OBJ-02 | When Agent Resume does not know, the person sees why and what to do. | Every terminal that did not restart or has no verified binding shows one cause and one next step from Table C. |
| OBJ-03 | Recovery works without Agent Chat and without the registry. | With Agent Chat off, the scanner, the restart and the panel work. With session management off, the same rules apply without the registry (FR-14). |
| OBJ-04 | The person can see how a binding was verified. | The card of each terminal shows whether a hook or the person verified its binding, or that it is unconfirmed, and the current cause from Table C. |

## Stories and journeys

| ID | User | Need | Benefit | Flow or edge |
| --- | --- | --- | --- | --- |
| US-01 | Developer with 2 Codex terminals in one folder | Each terminal keeps its own conversation | No work lands in the wrong conversation | Start both in either order, send prompts, start a new conversation in one, close one after a transfer. |
| US-02 | Developer after a reboot | Sessions come back without a click when that is safe | No manual restart | Terminals with a verified ID restart. A terminal without an ID does not, and says why. |
| US-03 | Developer who sees a wrong or old session on a card | Drop it | The next restart does not open it | Use Forget on the card. The terminal has no ID until its next conversation or resume, when the hook reports the current session. |
| US-04 | Developer who wants an outside conversation in Herdr | Bring it in on purpose | Unrelated history never appears by itself | Use Continue in Session Hub, or type the resume command with the ID in a Herdr terminal. The hook reports it at the first prompt. |
| US-05 | Existing kit user at the upgrade | Keep running sessions and labels | No wrong restart from old data | Upgrade with sessions running, get the Codex hook, reboot, confirm or resume the old Codex labels, then roll back to the previous version. |
| US-06 | Person with 2 computers | The 2 computers do not fight over one terminal | A remote terminal keeps one state | Open the same remote machine from 2 computers. |
| US-07 | Person who reports a problem | Find why a terminal did not restart or is not verified | A report that can be acted on | Read the cause and the next step on the card. |

## Functional requirements

The registry PRD defines grants, evidence classes, import accounting and the suspension of grants. This slice reports observations to the registry and obeys its answers. Agent Resume types every restart command; the registry never does. FR-03, FR-04, FR-07, FR-08 and FR-17 of earlier drafts are removed; their numbers are not used again.

| ID | Requirement | Acceptance criterion |
| --- | --- | --- |
| FR-01 | Classify each binding by its evidence. | The scanner applies Table A to every terminal at each pass and, with session management on, reports the result to the registry. Nothing else makes a binding verified. Every fact that Table A uses is in the labels of the terminal, so every window and every computer gets the same result, with or without the registry and after a restart of the app. A refresh of `resume.pid` and a restart never change the state of a binding. |
| FR-02 | Make hook evidence carry its own origin. | Each hook and the plugin write the source marker together with the session ID. No other code writes or refreshes the marker. A marker for another ID than `resume.session` counts as absent. A hook writes nothing for a one-shot run, for a sub-agent and for a run that another agent started, as the hooks of Claude Code and Antigravity do today. The Codex hook counts only on a Codex version that the kit has tested for the behavior of the Assumptions; the first is 0.180.0. On an older Codex, Agent Resume installs no Codex hook and ignores a Codex marker, and the terminal has no ID. A hook of an older version of Agent Resume keeps working and produces unconfirmed bindings. |
| FR-05 | Never type the "last session" command automatically. | No automatic restart types the "last session" command, for any provider. The setting "Auto resume the last session" is removed. The Resume button of the panel still types it for a terminal without an ID, as a deliberate act of the person, and the card says that the command opens the last session of the folder, which can be another conversation. |
| FR-06 | Restart automatically only what is safe. | For a terminal that lost its shell, the scanner applies Table B. With session management on, it first asks the registry for a restart grant. A restart with an unconfirmed ID says so in its notification, names the terminal and points to the panel. While session management is on and this window cannot reach the registry, or the registry suspends grants, nothing restarts automatically, and the panel shows the status and the next step that the registry PRD defines for that case. A restart is typed once: the attempt mark keeps a second window or a second computer from typing it again. |
| FR-09 | Let the person confirm or drop an unconfirmed binding. | The card of an unconfirmed binding has `Confirm`. It records in the state label that the person confirmed that ID (class c), and the confirmation holds while the session label has that ID. Forget stays as it is: it removes the labels. After Forget the terminal has no ID until its hook reports again, at the start of the next conversation or after a resume. No other correction action is added. |
| FR-10 | Keep the label as a copy that states how far it can be trusted. | `resume.session` holds the bound ID. The new label `resume.state` names the ID that it describes and says one of 3 things: a hook verified it, the person verified it, or it is unconfirmed. A reader treats the first 2 as verified, and an absent state or a state for another ID as unconfirmed. Every path that clears the session label clears the state label. In this slice only the Agent Resume panel reads `resume.state`; the nine other readers do not change. The label is the contract that slice 03 gives to the readers that start actions. |
| FR-11 | Keep one state for a terminal that 2 computers see. | Every fact about a binding is in the labels of its terminal, and hooks run on the machine of their terminal, so every computer reads the same state. The card of a terminal of another machine names its machine and has the same actions as a local card (Resume, Forget, `Confirm`). Two computers that see one terminal write the same state for it. |
| FR-12 | Keep automatic discovery apart from deliberate import. | Agent Resume reads no provider session file. A provider session enters through Agent Resume in 2 ways only: its hook reports it from a Herdr terminal, or the command that started a Herdr terminal names it, which is how Continue of Session Hub starts a session. A label from such a command is unconfirmed until the hook reports. A resume command that the person types in a shell is reported by the hook at the first prompt. This slice adds no import screen. |
| FR-13 | Bring the existing labels into the registry without trusting them. | At the first run with session management on, the order is: owners that the registry already knows, then the existing labels, then grants. Each existing label is one input of the registry import and enters with the state that Table A gives it. Two terminals with the same ID both need attention (Table C). |
| FR-14 | Apply the same rules without the registry. | With session management off, Tables A, B and C apply without the registry: no grant is asked, and the conditions that name the registry do not apply. Only the setting decides the mode, so every window of the computer works in the same mode. After a rollback to the version before this slice, that version works as it did, with its own match for Codex; it ignores the marker and the state label. The rollback step of the README removes the Codex hook entry. |
| FR-15 | Run the scanner in the Agent Resume block, under the settings of the person. | One scanner serves both modes and runs in each window whose shown layout has the Agent Resume block, as before this slice. Two windows give the same result: the labels that they write have the same values, the registry keeps one observation, and a restart is typed once (FR-06). The scanner obeys the settings "Auto resume" and "Agents without a hook" and the on and off switch of the mod: with Agent Resume off, it writes no label and types no restart. It shows a card for a Codex terminal without labels as it does today, also when "Agents without a hook" is off; for the other providers that setting applies as today. |
| FR-16 | Say why a terminal did not restart or is not verified. | Each row of Table C has its own card text and next step, in both modes. When 2 rows fit, the first one in the table wins. The identity state reads `unconfirmed` as text, apart from the run state of the card, and a verified card says whether a hook or the person verified it. A condition that affects every terminal (grants suspended, registry not reachable) shows once as a banner in the panel and in the indicator. The indicator counts the terminals that need attention apart from the session count. |
| FR-18 | Give Codex a hook. | Agent Resume installs a session start hook for Codex with the same install and update steps as for the other providers, and its README and the kit setup say so in place of "Codex needs nothing". The hook follows FR-02. The install step tells the person when Codex asks to trust the new hook. |
| FR-19 | Remove the inference for Codex. | No code of Agent Resume gives a terminal a session by folder and time, and the claim memory of Codex IDs is removed. A Codex label that the old match wrote stays on its terminal as an unconfirmed binding until a hook report replaces it or the person uses `Confirm` or Forget. |

### Table A — state of a binding

The scanner uses the first row that fits.

| Row | Observation in the labels of the terminal | State |
| --- | --- | --- |
| 1 | The session label has a source marker for the same ID. | Verified by a hook, class (b). |
| 2 | The state label records that the person confirmed this ID. | Verified by the person, class (c). |
| 3 | A session label with neither: a label from before this slice, from a hook of an older version, from the old Codex match, or from the command that started the terminal. | Unconfirmed. |
| 4 | No session label. | Terminal without an ID. |

The labels of a terminal survive a reboot. A verified binding is therefore still verified after it, and an unconfirmed one stays unconfirmed until its hook reports, which happens at the first prompt after the resume for Codex and Antigravity.

Known gap: a hook reports a conversation once, at its start or at its first prompt. Between the start of a new conversation in a running agent and that report, the labels still name the earlier conversation. A restart in that time resumes the earlier conversation; the new one has no content yet.

### Table B — automatic restart of a terminal that lost its shell

The scanner uses the first row that fits.

| Row | Terminal | Automatic restart |
| --- | --- | --- |
| 1 | A hold is set, or the setting "Auto resume" is off. | No, as before this slice. |
| 2 | No bound ID, for any provider. | No. The "last session" command is never typed automatically. |
| 3 | Another terminal holds the same bound ID, or the registry records that conversation with an owner that is not this terminal. | No. The terminal needs attention. |
| 4 | Unconfirmed bound ID of Codex. | No. Such a label can come from the old match by folder and time. |
| 5 | Verified bound ID of any provider, or unconfirmed bound ID of Claude Code, Antigravity or OpenCode. | Yes, with that ID. For an unconfirmed ID, the notification says so. |

With session management on, every "yes" also needs a restart grant.

### Table C — causes on a card, and what ends each one

When 2 rows fit, the first one wins.

| State | Cause | Next step, and what ends it |
| --- | --- | --- |
| Needs attention | 2 terminals hold the same ID. | Forget on the terminal that does not run that conversation. It also ends when a hook report gives one of them another ID. |
| Needs attention | The registry records the bound conversation with an owner that is not this terminal. | Go to that owner, or Forget. It ends when that owner ends. |
| Not restarted | A hold is set; "Auto resume" is off; the restart grant was refused; grants are suspended; the registry is not reachable; the shell is not ready; the restart command ran and the agent did not start. | Resume on the card, or the step that the registry status gives. It ends when the cause ends: the scanner tries again at a later pass. |
| Not restarted | An unconfirmed Codex binding. | `Confirm`, or Resume on the card. |
| Not verified | The binding is unconfirmed. | `Confirm`. It also ends at the next hook report, at the start of the next conversation or after a resume. |
| No ID | The hook has not reported for this conversation. | Send a prompt. If the state stays, the hook is missing, fails, or the Codex is older than the tested version: the card names the README section. After Forget, the ID returns at the next conversation or resume. |

## Non-functional requirements

| ID | Attribute | Limit or criterion |
| --- | --- | --- |
| NFR-01 | Responsiveness | A pass with no change causes zero label writes and zero registry writes. Agent Resume reads no provider session file. |
| NFR-02 | Compatibility | Labels and hooks of earlier versions keep working and give unconfirmed bindings. New Agent Resume with a Core that has no registry works as with session management off. A rollback needs no cleanup of labels. |
| NFR-03 | Privacy | Labels and logs hold IDs, times and cause codes only: no prompt text, no screen text and no credentials. |
| NFR-04 | Accessibility | States and causes are text, not color only. The card actions work with the keyboard, show focus, and cancel without sending keys to a terminal. |
| NFR-05 | Platform | Windows, macOS and Linux. The Codex hook is tested on Windows only (see Assumptions). |
| NFR-06 | Diagnosability | A failed pass of the scanner shows its error in the panel, with the time of the last completed pass. |

## User experience

The Agent Resume panel stays the home of recovery. A card keeps its run state (active, waiting for resume, resume failed, stopped) and adds an identity line. A verified binding shows the start of its ID as today and who verified it. An unconfirmed binding shows `unconfirmed` with `Confirm`. A terminal without an ID shows the cause and the next step of Table C. A card of another machine names its machine.

The person is not interrupted when a binding is unconfirmed: the panel and the indicator show the state. A restart that used an unconfirmed ID is never shown as a plain success: its notification says that the session is unconfirmed and that Forget drops it.

A condition that affects every terminal shows once, as a banner in the panel and in the indicator. The setting "Auto resume the last session" leaves the panel, the hint of "Agents without a hook" says that such a terminal is resumed only with the Resume button, and the README replaces its text about Codex.

## Constraints and dependencies

- This PRD is slice 02 of 5: 01 registry; 02 recovery (needs 01); 03 execution (needs 01 and 02); 04 navigation (needs 01 to 03); 05 chat (needs 03 and 04). It depends on the registry PRD for grants, evidence classes, import accounting, the suspension of grants and the statuses of a registry that cannot be reached.
- Three texts of the registry PRD must change before the joint approval of the PRDs. Its FR-02 says that Codex hooks cannot know the terminal, which the test of this slice contradicts. Its class (c) must take the wording of this PRD. Its default for session management must be off on a computer that lacks a prerequisite of the Core daemon, so that an upgrade does not stop the automatic restart there.
- Owner decisions, recorded here with their reasons so that the TechSpec does not reopen them. No inference for Codex and no automatic "last session" command: every rule that guessed a session was a source of wrong bindings, and the provider can report the session itself. One scanner in the Agent Resume block in both modes: without session files to read, a second scanner process would add only a writer handshake and a settings channel. The label stays a copy with a state label: the nine readers keep working, and every fact about a binding is in one place that all windows and computers read.
- The rules of Tables A and B have automated tests for every scenario of OBJ-01, and those tests run without the Herdr app.
- Known limit until slice 03: a mod that starts an action on a session (Agent Chat, Agent Wall, Handoff) still reads `resume.session` without its state and can act on an unconfirmed ID. Agent Cards, Agent Wall and Kanban also match a session on their own when the label is empty. Slice 03 gets the list of these readers and one shared helper.
- Planning and implementation follow the kit rules of AGENTS.md: the on and off switch of the Mods tab, shared keys for preferences, the installed copy of each mod, and a higher setup version with release notes for the new hook and the removed setting.

## Out of scope

- Process control of a transfer, grants for stop and delete, and the change of the nine label readers (slice 03).
- Card rendering in Agent Cards, Kanban and Agent Wall (slice 04), and the Chat and Terminal switch (slice 05).
- Any way to find the session of a terminal whose hook did not report: a list of candidate sessions, a read of the provider screen, a read of provider files, or the command line of a running agent process.
- A history of binding changes. The registry PRD owns the diagnostics of grants and refusals (its FR-14).
- A new screen for deliberate import.
- Terminals that an agent started as helpers, and headless sessions: their hooks write nothing (FR-02).
- A change of the context meter of Agent Cards, which keeps its own match of Codex sessions.

## Discarded alternatives

| Alternative | Reason for rejection |
| --- | --- |
| Keep the match by folder and start time as a fallback for a Codex without a hook | Three review rounds of an earlier draft found every blocking defect in those rules: each fix opened a new case of a wrong binding. A terminal without an ID is acceptable; a wrong ID is not. |
| Keep the automatic "last session" command for an agent without a hook | It opens the newest session of the folder, which can belong to another terminal or to no terminal of Herdr. The Resume button keeps it as a deliberate act. |
| Restart an unconfirmed Codex label automatically | The old match wrote such labels, and the recorded incident is a wrong one. The person confirms it or resumes it once. |
| Let the person choose among candidate sessions, or read the session ID from the Codex screen | Both serve only a terminal whose hook did not report. They add a list of sessions, a parser of the provider screen and a record of refusals for a case that the first prompt ends. |
| Count the ID in the command line of a running agent as evidence | The scanner reads only the command that started a terminal, and a command keeps its ID after a new conversation in the same process. The hook reports a resumed session at its first prompt. |
| Accept a hook report when the hook process descends from the shell of the terminal | A shared daemon that a terminal started also descends from that shell, so the check does not separate the 2 cases. A tested minimum version does. |
| Keep a journal of binding changes | With no inference, the labels say how a binding was verified. A journal would add a record to the store of another slice and would not exist without the registry. |
| Run the scanner in the Core daemon | With no session files to read, the scanner only reads labels. A second process would need a handshake for one writer and a channel for the settings of the mod. |
| Trust an existing label when its shell pid matches | Agent Resume rewrites the shell pid label itself, so the match proves nothing. |
| Bind and restart a terminal only from the computer of its machine | A machine without the Herdr app would lose every automatic restart that works today. Labels already make the state the same for every computer. |

## Assumptions and sources

- Product rules come from the owner's concept interview for this slice, from the approved concept review, and from the owner's decisions after the test below.
- Fact checked on 2026-12-29 (Windows, Codex CLI 0.180.0, 5 conversations in 4 terminals, a hooks file in the project folder): a session start hook of Codex received the terminal of its own session and the session ID in every case. The cases were a new session with the shared daemon of Codex on, with `--no-daemon` and with `--disable daemon_auto_start`; a new conversation in the same process; and `codex resume` with an ID in another terminal. In the case with the shared daemon on, the test terminal had not started that daemon. The hook ran at the first prompt of each conversation. The reported ID was equal to the ID in the name of the session file. The test did not record which process started the hook.
- A1, assumption to validate before the TechSpec: a hook in the user hooks file of Codex (`~/.codex/hooks.json`) behaves like the hook in a project folder of the test, Codex asks the person once to trust it, and the hook can tell a one-shot run and a sub-agent from an interactive session. That file exists on the test computer with another session start hook. If A1 fails, the install step of FR-18 or the rule of FR-02 changes.
- A2, assumption: the hooks get the terminal of their session on macOS and Linux, and for a Codex on a remote machine. The macOS and Linux hook of Agent Resume is not tested on those systems (agent-resume-app/README.md, Limits). Where A2 fails for Codex, that system is not a tested one under FR-02.
- A3, assumption: an older Codex ran its hooks in a shared daemon with the environment of another terminal, as agent-resume-app/README.md (How it works) describes. The lowest Codex version with the tested behavior is not known; FR-02 starts at 0.180.0.
- A4, assumption: Codex also runs the session start hook after it clears or compacts a conversation, when that gives a new session ID. Not tested. If it does not, the labels name the earlier ID until the next start, which is the known gap of Table A.
- Current behavior: the labels and the forget rules in agent-resume-app/README.md (How it works, Limits); the scan loop and the "last session" rule in agent-resume-app/mods/agent-resume/main.js:39–45,69–137; the Codex match in agent-resume-app/mods/agent-resume/codex.js:64–99; the claim memory, the pid refresh and the record of an unlabeled Codex terminal in agent-resume-app/mods/agent-resume/scanner.js:21–28,67–88,94–100; the resume commands and the read of the command that started a terminal in agent-resume-app/mods/agent-resume/resume.js:19–22,126–135,185–189; the hook rules for one-shot runs and sub-agents in agent-resume-app/mods/agent-resume/hooks/herdr-agent-resume.ps1:88–89,240–253; the install step for hooks in SETUP-PROMPT.md, "Agent hooks of `agent-resume`".
- The incident is recorded in agent-chat-app/HANDOFF.md under Follow-up validation on Windows. Continue is in session-hub-app/mods/session-hub/continue.js:32–46.

## PRD acceptance gate

- [x] Every requirement has an ID and an observable criterion.
- [x] Metrics, boundaries, and out-of-scope items are explicit.
- [x] Internal rules came from the user or an identified project source.
- [x] Implementation details remain in the TechSpec.
