# Design review — 01-agent-sessions-registry — designreview_03

- Scope: product
- Target: tasks/prd-01-agent-sessions-registry/prd.md
- Round: 3, the single extra round after the cap of 2 (DEC-14). Previous round: designreview_02
- Base: HEAD e89ba901fed5bcebb32ef045d18cc6a1a6a24b4a
- Target artifacts: prd.md sha256 3777deee633c60df1f68a23ddf6b74c819556c69a592a6ccddab43d2acedb351
- Clean round: no. Consecutive clean rounds: 0
- Resolution applied: yes
- State: ACCEPTED WITH PENDING ITEMS
- Revised prd.md sha256 after the resolution: ff1ceb3f882d4c14d7cb68878abe8ae5d0773fb56f0bcdd3d19c267cf568785e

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
| comprehension | completed | [Report](comprehension.md) | 0 | 6 | 3 |
| zoom-out | completed | [Report](zoom-out.md) | 0 | 5 | 3 |

The 17 raw findings yield 15 distinct items (9 Major, 6 Minor). Both lenses reported the undefined "management" and the undetectable incompatible clients.

## Comprehension paraphrase

## What it proposes

Herdr can confuse agent conversations because it recognizes them by folder, time, title or terminal, so a terminal can inherit another conversation and two parts of the kit can continue the same session. This slice proposes a shared registry, served by the PowerMods Core daemon over SQLite, that gives each conversation a stable identity, records who is running it, and decides which actions (transfer, stop, delete, resume) are allowed. It also imports the existing Agent Resume terminal records and Structured chats, keeps history after a terminal closes, and never brings back a removed record by itself. The outcome is that conversations stay distinct across restarts, competing actions cannot create two owners, and failures are visible. Discovery, process control and UI belong to later slices 02 to 05.

## How the current system works, according to the artifacts

A provider session runs either in a terminal through its CLI or in Structured mode through the Agent Chat helper, and a handoff moves it between the two. Agent Resume finds terminal sessions by matching folder and time, and keeps claimed Codex IDs in memory for two days. Session Hub browses provider history and can continue a session without asking the other two. Agent Chat stores chat summaries and messages in its own store and deletes them there. PowerMods Core provides shared services through a layout block, with an optional local Node daemon that the person can turn off.

Comparison with the intent: matches. The reader identified the incident, the registry responsibilities (identity, owner, permitted actions), the import of existing records, the rule on removed records and the boundary with slices 02 to 05. No divergence finding.

## Findings

Status of every item: new. No finding of rounds 1 and 2 reopened. The exact text of each edit is in Proposed edits.

| ID | Lens | Severity | Scope in prd.md | Fact | Status | Category | Justification | Proposed edit | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DR03-01 | comprehension | Major | FR-10 | "Closing" names 2 events: the end of execution and the close of a view. "Active results" has no definition. | new | FIX | The owner decided both rules (BD-05, DEC-12). The text must name each event. | FR-10, 2 sentences | applied by human (DEC-15) |
| DR03-02 | both | Major | FR-12, FR-11, FR-14, NFR-04, NFR-05, User experience, Out of scope | "Management" has no definition, default, reach or off behavior. The PRD does not say which surfaces this slice delivers. | new | ESCALATE | The brief defines the off behavior, but no decision records the default or the surfaces of this slice. | New paragraph in Problem and context | applied by human (DEC-15) |
| DR03-03 | comprehension | Major | FR-04, FR-05, FR-08, FR-13, Constraints | The PRD does not say which computer holds the registry or what it guarantees for a session that 2 desktops reach. | new | ESCALATE | BD-15 implies one registry per desktop. No decision covers 2 desktops and 1 remote session (powermods-core-app/README.md:100: remote machines bypass the helper). | New bullet in Constraints | applied by human (DEC-15) |
| DR03-04 | comprehension | Major | FR-01, FR-02, FR-09, FR-11, Assumptions | "Verified" and "independent confirmation" have no criterion: no evidence classes, no trusted reporter. | new | ESCALATE | A product rule on evidence classes is a new obligation. | New paragraph before the FR table | applied by human (DEC-15) |
| DR03-05 | zoom-out | Major | FR-02, Assumptions | Codex hooks cannot know the terminal (agent-resume-app/README.md:106–112). Codex terminals can stay provisional, and the transfer that works today is then refused. | new | ESCALATE | The fact holds. BD-04 accepts a wait for a reliable ID, but no decision covers a provider that never supplies one. | Append to FR-02 | applied by human (DEC-15) |
| DR03-06 | comprehension | Major | FR-11, FR-09, FR intro, Out of scope | The PRD does not say whether this slice stops a process or deletes data. | new | FIX | Constraints already gives slice 03 the confirmations. The FR intro must state the split. | Append to the FR intro | applied by human (DEC-15) |
| DR03-07 | both | Major | FR-13 | An old client does not talk to the registry. The PRD gives no signal that shows it runs or that it stopped. | new | ESCALATE | The rule of DEC-13 cannot be tested as written. The signal and the accepted limit are a rollout decision. | Append to FR-13 | applied by human (DEC-15) |
| DR03-08 | zoom-out | Major | FR-12, FR-08 | One unreadable store blocks every grant, also the automatic restart of verified terminal conversations. The PRD gives no risk for a global block. | new | ESCALATE | The owner chose this rule in DEC-13, which the Goldfish cannot read. Churn: the finding is in the scope of the DR02-01 fix, and a revert of that fix resolves it. | Append to FR-12 | applied by human (DEC-15) |
| DR03-09 | zoom-out | Major | Problem and context, FR-02 | "Handoff" in the PRD contradicts CONTEXT.md:38–40. "Conversation" has no stated relation to Agent Session (CONTEXT.md:30–32). | new | FIX | The PRD already uses "transfer" for the same change. | Problem and context, FR-02 | applied by human (DEC-15) |
| DR03-10 | comprehension | Minor | FR-02, FR-06, FR-08, FR-10 | Core revision, Chat revision, local revision, destination and 3 uses of "source" have no definition. | new | FIX | A short list of terms costs little. | New Terms list | applied by human (DEC-15) |
| DR03-11 | comprehension | Minor | FR-05, FR-06, FR-11, FR-12, FR-13, NFR-01, User experience | Legacy label, Daily Log, writer lock, context probe, heartbeat, host and Herdr consumers have no definition or link. | new | FIX | Same list of terms. | New Terms list | applied by human (DEC-15) |
| DR03-12 | comprehension | Minor | Constraints | The sibling slices are identifiers only, with no order or plan. | new | FIX | The sibling PRDs do not exist yet, so the PRD must state the series. | New bullet in Constraints | applied by human (DEC-15) |
| DR03-13 | zoom-out | Minor | Discarded alternatives | No row covers a smaller fix on the existing stores. | new | FIX | The brief rejected it (BD-14 and its Q13 B alternative). | New row | applied by human (DEC-15) |
| DR03-14 | zoom-out | Minor | Constraints, acceptance gate | SQLite and the access path look like design, and the new role of the daemon is not stated. | new | FIX | They are owner decisions (BD-14, BD-15). The text must say so and name the change of role. | Append to the first bullet of Constraints | applied by human (DEC-15) |
| DR03-15 | zoom-out | Minor | FR-03 | The user-assigned conversation name has no origin. | new | FIX | Tab Namer already lets the person name a tab (tab-namer-app/mods/tab-namer/kit.json). | FR-03, 1 phrase | applied by human (DEC-15) |

## Proposed edits

### DR03-01 — FR-10

Replace "Closing removes the conversation from active results and retains history until explicit removal." with:

> A conversation becomes closed when its execution ends: the person closes the agent or its terminal, or the agent exits. A closed conversation leaves active results (the conversations with a running, pending or unverified owner) and stays in history until explicit removal.

Replace "Closing a view leaves a running owner active." with:

> Closing only a view (a tab, pane or window that shows the conversation) does not end execution: the running owner stays active and the conversation stays in active results.

### DR03-02 — new paragraph at the end of Problem and context

> Session management is one PowerMods Core setting for the computer, shown with the daemon setting in the Core settings. When it is on, the registry records observations, imports existing records and issues grants. When it is off, the registry records nothing new and issues no grant. Its existing records are preserved, and Agent Resume, Agent Chat and Session Hub work as they do without a registry. It is on by default for a new installation and after an upgrade. The exception is a person who had turned the daemon off: there the daemon and session management both stay off until the person turns them on.
>
> This slice delivers the registry contract, the session management setting and the registry status of the Core block. With only this slice installed, no card, list or action of another mod changes. The confirmation dialogs, history lists and actions that the criteria name ship with slices 03 to 05. Here 2 test clients exercise those criteria.

Owner decision inside this edit: the default. Alternative: off by default, and the person turns it on.

### DR03-03 — new bullet in Constraints and dependencies

> There is one registry for each computer that runs the Herdr desktop app. All Herdr windows of that computer share it. It also records the conversations that those windows run on remote machines, each under its machine (FR-04). The one-owner rule (FR-08) holds among the clients of one registry. Two computers that reach the same remote conversation have separate registries, and this slice does not coordinate them: the writer lock of the provider is the only protection in that case.

Owner decision inside this edit: the stated limit for 2 desktops. Alternative: one registry on each execution machine, which is a larger scope.

### DR03-04 — new paragraph after the introduction of Functional requirements

> Verified has one meaning in every requirement: evidence of a listed class ties the fact to the current source lifetime. For the binding of an execution to a provider session ID, the classes are: (a) the kit started or resumed that execution with that ID; (b) the provider reported the ID from inside that execution, together with the identity of its terminal or helper; (c) the person confirmed the binding among the candidate conversations. For an exit or a termination, the component that controls the process observed its end; a missing status is not enough. For a host, the machine proved the identity that the record holds; an equal name is not enough. Agent Resume, the Agent Chat helper and Session Hub report evidence with its class. One piece of evidence of a listed class verifies the fact. The registry never upgrades an inference by itself. 02-agent-sessions-recovery decides which classes each provider can supply.

Owner decision inside this edit: the 3 classes, and class (c) in particular (see DR03-05).

### DR03-05 — append to FR-02

> When a provider supplies no evidence of class (a) or (b) for a terminal that the person started by hand, the conversation stays provisional. Codex is such a provider today: its hooks cannot know the terminal. Transfer, stop and delete stay blocked until the person confirms the binding (class c), also when only one candidate exists.

Owner decision: class (c) keeps the Codex transfer with one confirmation by the person. Alternatives: accept that these conversations cannot be transferred, stopped or deleted through the registry; or let a single candidate count as verified, which contradicts the first sentence of FR-02.

### DR03-06 — append to the introduction of Functional requirements

> The registry stops no process and deletes no data outside its own records. In FR-09 and FR-11 it authorizes the action, records the pending operation and completes its own record only after the component that owns the process or the store acknowledges the result. 03-agent-sessions-execution implements those stops, cleanups and acknowledgements. In this slice the 2 test clients supply them, and the existing delete path of Agent Chat does not change.

### DR03-07 — append to FR-13, after the Session Hub example

> The registry recognizes an incompatible instance by 2 signals: the installed version of each kit mod that can act on conversations (Agent Chat, Agent Resume, Session Hub), and a helper that answers the registry without registry support. A window that still runs code loaded before an update gives no signal, and the registry cannot detect it. The rollout therefore has an explicit step: reload every Herdr window before session management issues the first transfer grant. The rollout notes state this limit.

Owner decision inside this edit: the accepted limit and the explicit reload step.

### DR03-08 — append to FR-12

> Reason for the restriction: until the import accounts for the unreadable store, that store can hold the current owner of any conversation, also one whose terminal record looks verified. A grant could then start a second owner. During the restriction, automatic restart is suspended like every other grant. The status says so and offers retry. The person can still start an agent by hand in a terminal.

Owner decision: keep the global block of DEC-13 and record its reason and its effect on automatic restart. Alternative: limit the block to the records that the unreadable store can own and let automatic restart continue for the others.

### DR03-09 — Problem and context and FR-02

In Problem and context, replace "A conversation is one provider session." with:

> A conversation is one provider session, the Agent Session of CONTEXT.md. This PRD says conversation to separate it from the execution that runs it.

Replace "A handoff changes who may run that session." with:

> A transfer changes who may run that session, between Terminal and Structured. It is not the Handoff of CONTEXT.md, which is a document that carries work into a new session.

In FR-02, replace "never authorize handoff, stop or deletion" with "never authorize transfer, stop or deletion".

### DR03-10 and DR03-11 — new Terms list at the end of Problem and context

> Terms used below:
>
> - Source execution and destination: in a transfer, the execution that owns the conversation before it, and the execution that receives it.
> - Import source: a store of records that existed before the registry. There are 2: the labels that Agent Resume wrote on terminals, and the Structured chat store of Agent Chat. An unbound record has no provider ID yet.
> - Source files: the files of the person in the working folder.
> - Core revision: the counter that the registry increases at each change of a conversation record. Chat revision, also called local revision: the change marker that Agent Chat keeps for each stored chat.
> - Legacy label: the `resume.session` label of Agent Resume on a terminal, written before the registry (agent-resume-app/README.md, How it works).
> - Daily Log: an optional kit mod that shows the work of a day. It keeps its own copies of session labels (powermods-core-app/README.md).
> - Writer lock: the lock of a provider that refuses a second writer of one session (agent-chat-app/HANDOFF.md).
> - Context probe and heartbeat: existing calls of the Core daemon. The probe reads the context use of a session and the heartbeat keeps the daemon alive (powermods-core-app/README.md, Local helper daemon). NFR-01 refers to their current deadlines.
> - Host: the machine that a machine name pointed to when the record was written. The same name can later point to another machine.
> - Herdr consumers: the kit mods that read the registry: Agent Resume, Agent Chat, Session Hub, Agent Cards, Kanban and Agent Wall.

### DR03-12 — new bullet at the start of Constraints and dependencies

> This PRD is slice 01 of 5, in this order: 01 registry; 02 recovery (needs 01); 03 execution (needs 01 and 02); 04 navigation (needs 01 to 03); 05 chat (needs 03 and 04). Each sibling PRD is tasks/prd-[slice]/prd.md when it is written.

### DR03-13 — new row in Discarded alternatives

> | Make the claim memory of Agent Resume durable, or extend the owner check of the Agent Chat helper | Each store sees only its own side. Known conversations must stay accessible when Agent Resume or Agent Chat is off, and 2 windows need one arbiter (OBJ-02). |

### DR03-14 — append to the first bullet of Constraints and dependencies

> These are owner decisions, not open design. Today that daemon is an optional cache for context probes that exits when idle (powermods-core-app/README.md, Local helper daemon). The decision gives it a required role while session management is on. The TechSpec defines its lifecycle and the schema.

### DR03-15 — FR-03

Replace "user-assigned conversation name (distinct from the generated title and provider account)" with:

> the name that the person gave the tab of the conversation with Tab Namer, when there is one (distinct from the generated title and provider account; this slice adds no rename action)

## Settled findings

None inherited: rounds 1 and 2 settled no finding without an edit. None settled in this round: all 15 findings were fixed with an edit under DEC-15, and a fix does not settle.

## Accepted pending items

The owner accepted the PRD with pending items (DEC-16). No finding is open. All 15 edits of this round were applied without an independent re-audit:

- Major, owner decisions (ESCALATE): DR03-02 session management and delivered surfaces; DR03-03 one registry per desktop computer; DR03-04 evidence classes for "verified"; DR03-05 confirmation by the person for a provider without class (a) or (b) evidence; DR03-07 signals of an incompatible instance and the reload step; DR03-08 reason for the global block of FR-12 and suspended automatic restart.
- Major, FIX: DR03-01 closed conversation against closed view (FR-10); DR03-06 the registry stops no process and deletes no outside data; DR03-09 "transfer" in place of "handoff".
- Minor, FIX: DR03-10 and DR03-11 list of terms; DR03-12 order of the 5 slices; DR03-13 discarded smaller alternative; DR03-14 owner decision on storage and the new role of the daemon; DR03-15 origin of the person-given name.

The project design review before HIL 2 reads this PRD again as a cited source. Present these items at the joint HIL 1.

## Limitations

- The coordinator session runs from D:/MyProjects/herdr-mods (branch beta), where the SDD skills are installed. The feature workspace is D:/MyProjects/herdr-mods-agent-chat. The instruction to each Goldfish therefore stated that relative paths resolve against the workspace, in addition to the items of the Goldfish contract.
- The extra round is not clean and shows churn (DR03-08). No further round was available. The owner applied all edits (DEC-15) and accepted with pending items (DEC-16).
- The prd.md hash in the header is the audited version. The revised hash covers the 15 applied edits, which no Goldfish read.
