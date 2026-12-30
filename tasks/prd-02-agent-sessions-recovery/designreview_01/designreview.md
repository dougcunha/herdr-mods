# Design review — 02-agent-sessions-recovery — designreview_01

- Scope: product
- Target: tasks/prd-02-agent-sessions-recovery/prd.md
- Round: 1 of 2. Previous round of the cycle: —
- Base: HEAD e89ba901fed5bcebb32ef045d18cc6a1a6a24b4a
- Target artifacts: prd.md sha256 a66be735d4ef6621dd34b30d8b4faac6656e3beeb1b66f2866f92f04fa3e9729
- Clean round: no. Consecutive clean rounds: 0
- Resolution applied: yes
- State: IN PROGRESS
- Revised prd.md sha256 after the resolution: 3e450aa940a3a014a225c2453ee9d97002880b00a11924b87d13f866c2433bae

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
| comprehension | completed | [Report](comprehension.md) | 5 | 6 | 4 |
| zoom-out | completed | [Report](zoom-out.md) | 1 | 7 | 2 |

The 25 raw findings yield 18 distinct items (5 Blocker, 8 Major, 5 Minor). Both lenses reported the missing claimant rule, the second meaning of `resume.hold`, the undefined journal and the unstated prerequisites of the daemon host.

## Comprehension paraphrase

### What it proposes

Agent Resume sometimes attaches the wrong provider session to a terminal, above all for Codex, where it guesses by folder and time, and it can restart a terminal with a "last session" command that opens unrelated work. The expected outcome is that a wrong ID is never written or resumed: an unknown ID is acceptable, and the person settles it in one step. The solution classes each binding as verified, unconfirmed or provisional, infers only when one candidate remains, makes other terminals wait with a reason and a choice view, records refusals, and journals each decision. The scanner moves to the Core daemon when session management is on, and each computer acts only on its own terminals. This is slice 02 of 5 and feeds evidence to the registry of slice 01.

### How the current system works, according to the artifacts

Hooks or a plugin inside the terminal write `resume.*` labels for Claude Code, Antigravity and OpenCode. For Codex the Agent Resume block reads the session files of today and yesterday and matches by folder and start time. After a reboot, a labeled terminal with a new shell pid and no agent gets the resume command typed in it, or the "last session" command when no ID is known and the folder has one such agent. Claimed Codex IDs are kept in memory for 2 days. Eleven other mods read `resume.session` as the identity of the session. The registry, which slice 01 specifies and which this slice presupposes, issues grants and accepts verification only with evidence of class (a), (b) or (c).

Comparison with the intent: matches. The reader identified the rule "a missing ID is acceptable, a wrong ID is not", the 3 identity states, the waiting state, the choice view, the daemon host and the one-owner rule across computers. No divergence finding. The reader repeats "eleven other mods", which is an error of the PRD (DR01-17).

## Findings

Status of every item: new. This is the first round of the cycle and nothing is inherited. The exact text of each edit is in Proposed edits, under the same ID.

| ID | Lens | Severity | Scope in prd.md | Fact | Status | Category | Justification | Proposed edit | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DR01-01 | both | Blocker | FR-03, FR-04, OBJ-01 | "Exactly 1 candidate" has no condition on the number of terminals that can own it. With 2 terminals without an ID and 1 session file, the scanner can bind the session to the terminal that did not write it. The current code has this guard (codex.js:78–85) and the PRD lost it. | new | FIX | The finding holds and breaks OBJ-01. The fix restores the guard as the claimant rule and adds the scenario to OBJ-01. | Terms, OBJ-01, FR-04 | applied by human (DEC-09) |
| DR01-02 | comprehension | Blocker | FR-06, FR-02, FR-03, US-05 | Restart eligibility covers only "verified" and "unconfirmed with 1 candidate". An upgraded Claude Code, Antigravity or OpenCode label is unconfirmed and has no candidates, so one reading never restarts it. | new | FIX | The owner decided that a legacy label stays usable for a restart and blocks only transfer, stop and delete. The fix states the eligibility by cases. | FR-06 | applied by human (DEC-09) |
| DR01-03 | comprehension | Blocker | FR-03, FR-16 | The candidate window has no start, end, length or compared time. | new | FIX | The times that the current match uses (first-seen time of the agent, creation time of the terminal, start time of the session) define it. | FR-03 | applied by human (DEC-09) |
| DR01-04 | comprehension | Blocker | FR-05, FR-03 | A Codex terminal with zero candidates (before its first prompt, or with every session recorded for another execution) can still get `codex resume --last`. | new | ESCALATE | The fix removes the automatic "last session" command for Codex, which is a change of behavior that no decision covers. | FR-05, Discarded alternatives | applied by human (DEC-09) |
| DR01-05 | comprehension | Blocker | FR-14, OBJ-03, FR-07, FR-09 | "As before this slice" with session management off contradicts the waiting state, the refusals and the choice that the same PRD keeps there. | new | ESCALATE | The owner decided that the block keeps a scan path, not which rules it runs. The proposal: the same rules in both modes, with labels in place of the registry, and a stated list of what is absent. | OBJ-03, FR-14 | applied by human (DEC-09) |
| DR01-06 | comprehension | Major | FR-01, FR-04, FR-08 | A typed command is not a report of the provider, so class (b) is wrong for it, and it keeps the old ID after a new conversation in the same process. | new | ESCALATE | Class (c) fits a command that the person chose. The new rule that a possible new conversation which cannot be attributed makes the verified Codex bindings of the folder unconfirmed is a new obligation. | FR-01, FR-04 | applied by human (DEC-09) |
| DR01-07 | comprehension | Major | FR-01, FR-12 | Continue of Session Hub writes no mark, so the scanner cannot tell it from a typed command, and Session Hub does not change in this slice. | new | FIX | Both are a command that names an ID. One rule covers both. | FR-01 | applied by human (DEC-09) |
| DR01-08 | both | Major | FR-11, FR-06, FR-15, OBJ-03, Out of scope | Two undeclared losses. (1) Today this computer restarts a hook-bound terminal of any machine; "restarts only its own terminals" ends that for a server without the kit. (2) With session management on and no Node.js 22 or no Core block, automatic restart stops, also for verified sessions. | new | ESCALATE | (1) The owner accepted the loss of Codex discovery there, not the loss of every restart. Proposal: a restart by a bound ID of a remote terminal stays as today. (2) The owner decided "no inference and no restart when the daemon is not available"; the fix declares it in OBJ-03. | OBJ-03, FR-11, Out of scope | applied by human (DEC-09) |
| DR01-09 | both | Major | FR-05, FR-14, NFR-02 | `resume.hold` already means "a limiting flag could not be kept", and hooks clear it. The previous version obeys it only for the automatic restart: its Resume button ignores it and its matcher knows no refusal. The rollback guarantee of FR-14 and NFR-02 cannot be met. | new | FIX | The fix keeps the 2 causes apart, says which event clears each, and limits the rollback guarantee to what the old code obeys. | FR-05, FR-14, NFR-02 | applied by human (DEC-09) |
| DR01-10 | both | Major | FR-15, FR-06, Constraints, Terms, Discarded alternatives | The PRD does not say which process types the restart, shows the notification and writes labels, nor the prerequisites of the daemon (Core block, Node.js 22). It gives no reason for the daemon host and no discarded alternative for a scanner in the block. | new | FIX | The owner chose the daemon host twice (after 8 lens findings against it). The decision is not reopened. The fix adds the split of actions, the prerequisites, the reason and the discarded alternative. | Terms, FR-15, Constraints, Discarded alternatives | applied by human (DEC-09) |
| DR01-11 | both | Major | FR-17, FR-03, FR-05, Constraints, US-07, OBJ-04 | The registry PRD defines no journal, no journal limit and no refusal record, and its privacy rule excludes provider IDs from diagnostics. FR-17 has no bound and US-07 has no place to read an entry. | new | ESCALATE | Ownership, bounds, the reading surface and the rule for IDs are new obligations: this slice owns both records, 2,000 entries and 30 days, the card and `Copy diagnostics`, full IDs stored and shortened IDs in an export. | FR-17, Constraints | applied by human (DEC-09) |
| DR01-12 | zoom-out | Major | FR-08, A1 | The screen read adds a second path for a choice that FR-07 already settles in one view. | new | CONTEST | prd.md, Constraints and dependencies, records the screen read as an owner decision, and FR-08 states that it falls away when A1 fails. The owner kept it after 4 lens findings against it. DR01-10 adds its reason to that bullet. | — | contest kept by human (DEC-09) |
| DR01-13 | zoom-out | Major | Constraints, Problem and context | "One reader and one policy" reaches Agent Cards, which ships a generated copy of the probe, and the Session Hub reader that the PRD reuses reads the whole file and is optional. | new | FIX | The fix limits the rule to the daemon, declares the limit for the Agent Cards copy, and reuses only the rules of the Session Hub reader under the read limit of NFR-01. | Problem and context, Constraints | applied by human (DEC-09) |
| DR01-14 | comprehension | Minor | Terms, FR-01, Out of scope | "Provisional" means "no bound ID" here and "not verified" in the registry PRD. | new | FIX | One name for each state and a mapping to the registry term. | Terms, FR-01, Out of scope | applied by human (DEC-09) |
| DR01-15 | comprehension | Minor | FR-03, FR-07 | FR-03 leaves refused sessions out of the candidates and FR-07 shows them in the list of candidates. | new | FIX | The view shows both apart, and only candidates count. | FR-03, FR-07 | applied by human (DEC-09) |
| DR01-16 | both | Minor | FR-10 | The values of `resume.state` are not listed, and no reader outside Agent Resume uses the label in this slice. | new | FIX | The fix lists the 2 states and says that the label is the contract for slice 03. The label itself is an owner decision and stays. | FR-10 | applied by human (DEC-09) |
| DR01-17 | comprehension | Minor | Problem and context, FR-10, Out of scope | The PRD says eleven other mods read the labels. A search finds nine. | new | FIX | The count was wrong: 12 files in 9 mods. The fix lists the nine mods. | Problem and context, FR-10 | applied by human (DEC-09) |
| DR01-18 | zoom-out | Minor | FR-05, FR-08, FR-10, FR-15, NFR-01, Constraints | The PRD fixes encodings and mechanisms that belong to the TechSpec. | new | FIX | The fix removes the encoding of `resume.state`, the per-file cache and the name of the hold label from the requirements. The label names that other mods depend on, the `/status` command and the host stay, as compatibility contracts or owner decisions. | FR-05, FR-10, NFR-01 | applied by human (DEC-09) |

## Proposed edits

### DR01-17 — Problem and context, first paragraph

Replace:

> Eleven other kit mods read the label `resume.session` as the identity of a session, among them Agent Cards, Agent Chat, Agent Wall, Kanban, Session Hub, Handoff, Tab Namer and Daily Log.

with:

> Nine other kit mods read the `resume.*` labels, most of them `resume.session` as the identity of a session: Agent Cards, Agent Chat, Agent Wall, Daily Log, Handoff, Kanban, PowerMods Core, Session Hub and Tab Namer.

### DR01-13a — Problem and context, scope paragraph

Replace:

> No other mod changes in this slice.

with:

> The nine label readers keep their behavior in this slice.

### DR01-14, DR01-01, DR01-10 — Terms: verified binding, claimant, Core daemon

Replace:

> Unconfirmed binding: a binding that discovery inferred. Provisional: a terminal with an agent and no bound ID.

with:

> Unconfirmed binding: a binding that discovery inferred, or a label without proof of its origin (FR-02). Terminal without an ID: a terminal with an agent and no bound ID. The registry PRD calls every conversation that is not verified provisional: that covers both an unconfirmed binding and a terminal without an ID.
> - Claimant: a Codex terminal that can be the owner of a candidate: it is on the same machine and folder, it has no bound ID, and the session is a candidate for it under FR-03.

### DR01-10a — Terms: Core daemon

Replace:

> - Core daemon: the shared local background process of PowerMods Core that holds the registry.

with:

> - Core daemon: the shared local background process of PowerMods Core that holds the registry. It runs only while a shown layout has the PowerMods Core block, and it needs Node.js 22 or newer.

### DR01-01a — OBJ-01

Replace:

> a reboot with both; a waiting terminal or a refusal

with:

> a reboot with both; 2 terminals without an ID and 1 session file, in both start orders; a waiting terminal or a refusal

### DR01-05a, DR01-08a — OBJ-03

Replace the whole row with:

> | OBJ-03 | Recovery works without Agent Chat and without the registry. | With Agent Chat off, discovery, restart and choice work. With session management off, the same rules run in the Agent Resume block without the registry (FR-14). Accepted cost of the daemon host: with session management on and the Core daemon not available, inference and automatic restart stop until the person restores the daemon or turns session management off, and the panel says which. |

### DR01-06a, DR01-07 — FR-01

Replace the whole row with:

> | FR-01 | Report each observed binding with its evidence class. | A hook report that carries the source marker of FR-02: class (b). A restart that Agent Resume typed with an ID: class (a), because Agent Resume knows what it typed. A command of the agent process that names an ID, which the person typed or which Continue of Session Hub started: class (c), a deliberate choice of the person. The scanner reads the ID from the command with flags and their values skipped, and it does not tell the 2 origins apart. A session ID that the provider printed on the screen of that terminal (FR-08): class (b), a report of the provider from inside the execution. A Codex match by folder and start time: unconfirmed, never verified. No ID: a terminal without an ID. A refresh of `resume.pid` never changes the class of a binding. |

### DR01-03, DR01-15a — FR-03

Replace the whole row with:

> | FR-03 | Build the candidates of a Codex terminal from safe sources only. | For a terminal without an ID, the candidates are the interactive Codex sessions of the same machine and folder that started after the agent of that terminal was first seen. When that time is not known, the limit is the creation time of the terminal. For a terminal with a bound ID, the only candidates for a move are sessions that started after the bound session. The compared time is the start time of the session. There is no other age limit: the reader covers every date from that limit to now, and when it cannot, the terminal waits with that reason. The list leaves out every session that the registry has recorded for another execution, open or closed. A session that this terminal refused is not a candidate. A terminal of another machine never gets a candidate from this computer. |

### DR01-01b, DR01-06b — FR-04

Replace the whole row with:

> | FR-04 | Infer only when one answer remains. | The scanner binds a session to a terminal without an ID only when exactly 1 candidate remains and exactly 1 claimant exists for it. With 2 or more candidates, or 2 or more claimants, every claimant waits. The binding is unconfirmed. For a terminal with a bound ID: when a newer session that the registry has never recorded appears in the folder and the folder has 1 Codex terminal, the terminal moves to it as unconfirmed and the older conversation stays in history. With 2 or more Codex terminals in the folder, nothing moves, and every verified Codex binding of that folder becomes unconfirmed, because the scanner cannot tell which terminal started the new conversation. An inference never becomes verified by itself. |

### DR01-04, DR01-09a — FR-05

Replace the whole row with:

> | FR-05 | Never send the "last session" command where it can open a conversation of another terminal. | A waiting terminal never gets the "last session" command, neither automatically nor from the Resume button: Resume opens the choice of FR-07. For Codex the command is never typed automatically: a Codex terminal with zero candidates waits with the reason "no session found". For Claude Code, Antigravity and OpenCode without their hook, the command applies only when the folder has 1 terminal of that agent on that machine, the registry records no conversation of that provider in that folder with another owner, and the terminal has no refusal. Versions before this slice do not restart a waiting terminal automatically either: the waiting state uses the hold that those versions obey. A hold that a limiting flag caused and a waiting state live together: a choice never removes a flag hold, and a hook event never removes a waiting state. |

### DR01-02 — FR-06

Replace the whole row with:

> | FR-06 | Restart automatically only what is safe. | For a terminal that lost its shell, Agent Resume asks the registry for a restart grant and then types the command. Eligibility: (1) a terminal with a bound ID of any provider, verified or unconfirmed, restarts with that ID, unless the registry records another owner for that conversation or 2 terminals hold the same ID; then they wait. (2) A Codex terminal without an ID is first bound by FR-04 and then restarts; when FR-04 binds nothing, it waits. (3) A terminal without an ID of another provider gets the "last session" command only under FR-05. (4) A waiting terminal does not restart. A restart with an unconfirmed ID says so in its notification, names the terminal and, for Codex, the first message of the conversation, and points to the panel. While the registry suspends grants, nothing restarts and the panel names the unreadable source. When the Core daemon is on but not available, there is no inference and no automatic restart, and the panel says why. |

### DR01-15b — FR-07

Replace:

> This slice owns one choice view: the candidates, "none of these" and cancel.

with:

> This slice owns one choice view: the candidates, apart from them the sessions that this terminal refused, "none of these" and cancel. Only candidates count for FR-04 and FR-06.

### DR01-15c — FR-07

Replace:

> A refused session shows in the list, marked as refused, and the person can choose it again.

with:

> The person can choose a refused session again, which removes the refusal.

### DR01-16, DR01-18a — FR-10

Replace the whole row with:

> | FR-10 | Keep the label as a copy that states how far it can be trusted. | `resume.session` holds the bound ID, verified or unconfirmed. The new label `resume.state` has 2 states, `verified` and `unconfirmed`, and names the ID that it describes. A reader treats an absent state, or a state for another ID, as unconfirmed. Every path that clears the session label clears the state label. In this slice only the Agent Resume panel reads `resume.state`; the nine other readers do not change. The label is the contract that slice 03 gives to the readers that start actions. |

### DR01-08b — FR-11

Replace the whole row with:

> | FR-11 | Give each terminal one owner across computers. | A computer infers, binds and writes session labels only for terminals of its own machine. For a terminal of another machine it reads the labels and shows the card with the name of the machine, without Confirm, Not this session and Choose session. No Codex file of another machine is read. A restart by a bound ID of a terminal of another machine stays as before this slice: this computer types it, and the existing attempt mark on the terminal keeps a second computer from typing it again. Two computers that show the same remote terminal never write its session or state labels. |

### DR01-05b, DR01-09b — FR-14

Replace the whole row with:

> | FR-14 | Apply the same rules without the registry. | With session management off, the scanner runs in the Agent Resume block, and FR-01 to FR-05, FR-07 to FR-10 and FR-16 apply. The labels replace the registry: a session that a live terminal holds has an owner, and refusals and waiting states are kept in labels. The claim memory of Codex IDs is shared by all windows and survives a restart of the app. Absent without the registry: grants (FR-06 restarts without one), owners that only the registry knows, the import of FR-13 and the journal of FR-17. Known limit: with session management off, a conversation that moved to Structured execution is protected only by the claim memory. After a rollback to the version before this slice, the only guarantee is that a waiting terminal is not restarted automatically. That version does not know refusals, and its Resume button can still type the "last session" command. |

### DR01-10b — FR-15

Replace the whole row with:

> | FR-15 | Run one scanner at a time, under the settings of the person. | The scanner decides bindings and writes the session and state labels. The Agent Resume block types the restart commands and shows the notifications, the panel and the indicator, in both modes. With session management on, the scanner runs in the Core daemon; with it off, in the Agent Resume block. Only one host writes labels at any moment, also when Agent Resume and Core have different versions. The daemon obeys the Agent Resume settings (auto resume, agents without a hook, auto resume the last session) and the on and off switch of the mod: with Agent Resume off, no label is written and no restart is typed. The time when an agent was first seen survives a restart of the daemon. When a prerequisite of the daemon is missing (no shown Core block, or no Node.js 22), FR-06 applies and the panel names the missing prerequisite. |

### DR01-11 — FR-17

Replace the whole row with:

> | FR-17 | Record why each binding changed, and whether discovery runs. | This slice owns 2 records that the registry store keeps and that the registry PRD does not define: the refusals and the binding journal. The journal gets one entry for each bind, refusal, confirmation, clear, move to a newer session, grant, refused grant and typed restart: time, machine, terminal, shell pid, old and new ID, evidence class, source, the candidate IDs with the reason for each exclusion, and the host and version of the scanner. It is written on a change only and keeps at most 2,000 entries and 30 days. The card shows the last entry of its terminal as its reason, and `Copy diagnostics` on the card copies the entries of that terminal. The journal holds session IDs, as the labels do. A copied export shortens each ID to its first 8 characters and holds no folder path. The panel shows the scanner host, its last completed pass and its last error, and says "discovery is not running since" with the time and the reason when that is the case. |

### DR01-18b — NFR-01

Replace:

> Reads of a session file are bounded: the header, and a limited read for the first message, cached for each file.

with:

> Reads of a session file are bounded: the header, and a limited read for the first message that is not repeated for an unchanged file.

### DR01-09c — NFR-02

Replace:

> A rollback leaves no terminal that the previous version restarts with a refused or waiting session.

with:

> A rollback leaves no waiting terminal that the previous version restarts automatically. The previous version does not obey refusals (FR-14).

### DR01-10c, DR01-12 — Constraints, owner decisions bullet

Replace:

> - Owner decisions on architecture, recorded here so that the TechSpec does not reopen them: the scanner runs in the Core daemon when session management is on (FR-15); the label stays a copy with a state label (FR-10); the screen read comes before the confirmation by the person, under the assumption A1 (FR-08); each computer handles only its own terminals, and no Codex file is read on another machine (FR-11).

with:

> - Owner decisions on architecture, recorded here with their reasons so that the TechSpec does not reopen them. The scanner runs in the Core daemon when session management is on (FR-15): one scanner for the computer, in every layout that has the Core block. The label stays a copy with a state label (FR-10): the nine readers keep working. The screen read comes before the confirmation by the person, under the assumption A1 (FR-08): the ID then comes from the provider, and nothing checks a manual pick. Each computer binds only its own terminals, and no Codex file is read on another machine (FR-11): a terminal has one program that decides its binding.
> - This slice adds 2 kinds of record to the registry store, the refusals and the binding journal (FR-17). The registry PRD does not define them, so the TechSpec of the registry must leave room for them, or this slice adds them to the store.

### DR01-13b — Constraints, probe and Session Hub bullets

Replace:

> - The Core context probe already matches Codex terminals to session files for the context meter of Agent Cards. Recovery and the probe must use one reader and one candidate policy, so that the meter never shows a session that recovery refuses or gives to another terminal.
> - Candidate details reuse the Session Hub reader of Codex sessions (title, branch, first message without injected text) where it has the value.

with:

> - The Core context probe already matches Codex terminals to session files for the context meter of Agent Cards. In the Core daemon, recovery and the probe use one header reader and one candidate policy, so that the meter of a terminal with a bound ID shows that session. Known limit: the generated copy of the probe inside Agent Cards, which runs without the daemon, and the match that Agent Cards does for an empty label keep their own rule in this slice, so the meter of a waiting terminal can show another session.
> - Candidate details reuse the rules of the Session Hub reader of Codex sessions for the title, the branch and the filter of injected text, not its unbounded file read: the limit of NFR-01 applies. These rules are part of Agent Resume, so the choice view works when Session Hub is not installed.

### DR01-14b — Out of scope

Replace:

> Such a terminal stays provisional, and the panel says how to install the hook.

with:

> Such a terminal stays without an ID, and the panel says how to install the hook.

### DR01-08c — Out of scope

Replace:

> - Codex discovery for a machine that has no Herdr app with the kit, such as a server.

with:

> - Codex discovery, the choice view and the correction actions for a machine that has no Herdr app with the kit, such as a server. A restart by a bound ID still works there (FR-11).

### DR01-10d — Discarded alternatives, new rows

Replace:

> | Read the session stores of the other providers for agents without a hook | Three more readers for a case that the hook already solves. |

with:

> | Read the session stores of the other providers for agents without a hook | Three more readers for a case that the hook already solves. |
> | Keep one scanner in the Agent Resume block that reports to the registry | Each window would scan, and discovery would stop when no shown layout has the Agent Resume block. The owner chose one scanner for the computer and accepted that 2 hosts stay. |
> | Confirmation by the person as the only evidence for a hand-started Codex | Nothing checks the pick of the person. The screen read takes the ID from the provider itself. |
> | Let the "last session" command restart a Codex terminal with zero candidates | It opens the newest session of the folder, which can belong to another terminal or to no terminal of Herdr. |

## Settled findings

None inherited. Settled in this round: DR01-12, contested and kept by the owner (DEC-09). The other 17 items were fixed with an edit, and a fix does not settle.

The Out of scope section had one more "eleven label readers" that the edit list of DR01-17 missed. It was corrected to "nine" under the same approved fix.

## Limitations

- The coordinator session runs from D:/MyProjects/herdr-mods (branch beta), where the SDD skills are installed. The feature workspace is D:/MyProjects/herdr-mods-agent-chat. The instruction to each Goldfish therefore stated that relative paths resolve against the workspace, in addition to the items of the Goldfish contract.
- The approved brief of this slice says "eleven other mods" (DR01-17). The brief is not edited: its approval is tied to its hash, and the count does not change a decision.
- DR01-09 shows that the mechanism named in the brief for the waiting state (`resume.hold` with a reason) needs a second cause beside the flag hold. The fix keeps the decision (a waiting terminal never gets the "last session" command, and old versions do not restart it automatically) and leaves the encoding to the TechSpec.
