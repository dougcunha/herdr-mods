# Goldfish comprehension — designreview_01

Target: `tasks/prd-02-agent-sessions-recovery/prd.md`. Cited files read: `tasks/prd-01-agent-sessions-registry/prd.md`, `CONTEXT.md`, `agent-resume-app/README.md`, `agent-resume-app/mods/agent-resume/{main,scanner,codex,resume,panel}.js` (hooks by search), `agent-chat-app/HANDOFF.md` (Follow-up validation), `agent-chat-app/mods/agent-chat/reply.js`, `powermods-core-app/README.md` (Local helper daemon), `powermods-core-app/mods/powermods-core/context-probe.mjs`, `session-hub-app/mods/session-hub/continue.js`.

## Paraphrase

### What it proposes
Agent Resume sometimes attaches the wrong provider session to a terminal, above all for Codex, where it guesses by folder and time, and it can restart a terminal with a "last session" command that opens unrelated work. The expected outcome is that a wrong ID is never written or resumed: an unknown ID is acceptable, and the person settles it in one step. The solution classes each binding as verified, unconfirmed or provisional, infers only when one candidate remains, makes other terminals wait with a reason and a choice view, records refusals, and journals each decision. The scanner moves to the Core daemon when session management is on, and each computer acts only on its own terminals. This is slice 02 of 5 and feeds evidence to the registry of slice 01.

### How the current system works, according to the artifacts
Hooks or a plugin inside the terminal write `resume.*` labels for Claude Code, Antigravity and OpenCode. For Codex the Agent Resume block reads the session files of today and yesterday and matches by folder and start time. After a reboot, a labeled terminal with a new shell pid and no agent gets the resume command typed in it, or the "last session" command when no ID is known and the folder has one such agent. Claimed Codex IDs are kept in memory for 2 days. Eleven other mods read `resume.session` as the identity of the session. The registry, which slice 01 specifies and which this slice presupposes, issues grants and accepts verification only with evidence of class (a), (b) or (c).

## Findings

### Restart rule does not cover unconfirmed bindings of providers without candidates
- Severity: Blocker
- Scope: `prd.md#FR-06`, `#FR-02`, `#FR-03`, `#US-05`, Out of scope
- Fact: FR-02 makes every existing label unconfirmed. FR-06 restarts "a verified binding" and "an unconfirmed binding with 1 candidate". Candidates are defined only for Codex (FR-03), and candidate discovery for Claude Code, Antigravity and OpenCode is out of scope. For Codex, FR-06 also does not say if the 1 candidate must be the bound ID, or what happens when the terminal has a bound ID and other sessions of the folder are also candidates.
- Impact: One implementer never restarts an upgraded Claude, agy or OpenCode terminal (0 candidates), which breaks US-05 and OBJ-03. Another restarts every bound ID. For Codex, a bound terminal in a folder with older sessions can be restarted or made to wait.
- Recommendation: State restart eligibility as a table: provider, state (verified, unconfirmed with ID, no ID) and number of candidates, with the role of the bound ID.

### "Exactly 1 candidate" binds the session of another terminal
- Severity: Blocker
- Scope: `prd.md#FR-03`, `#FR-04`, `#OBJ-01`
- Fact: FR-04 says "With exactly 1 candidate, the scanner binds it as unconfirmed" and gives no condition on the number of Codex terminals in the folder. Codex writes the session file at the first prompt (`codex.js:8`). With terminals A and B in one folder, when only B has sent a prompt, A has exactly 1 candidate: the session of B. The registry exclusion does not apply before B is bound. The current code guards this case (`codex.js:81-85`), and the PRD does not.
- Impact: The wrong ID that OBJ-01 forbids is written, depending on scan order.
- Recommendation: State the rule for 1 session and 2 or more terminals that can own it (also the time relation between the session start and the start of the agent).

### Candidate window is not defined
- Severity: Blocker
- Scope: `prd.md#FR-03`, `#FR-16`
- Fact: "The window starts from the terminal (its creation time or its recorded session)". The PRD does not say which of the two applies, where the window ends, its length, or which session time is compared (start or last write). If the window starts at the recorded session, "the recorded session is outside the window" cannot occur. The two existing readers use 2 days (`codex.js:20`) and 7 days with last-write time (`context-probe.mjs:270,342`).
- Impact: The candidate set, and thus inference, waiting and restart, cannot be implemented or tested.
- Recommendation: Define the start, the end, the compared timestamp and the precedence between creation time and recorded session.

### Terminal with no candidate can still get the "last session" command
- Severity: Blocker
- Scope: `prd.md#FR-05`, `#FR-03`, Terms (Waiting terminal)
- Fact: The command applies "only when the registry has no candidate, owner or refusal for that terminal, which is the case of an agent without its hook". Codex has no hook at all. A Codex terminal before its first prompt, or one whose folder sessions are all recorded for other executions (and thus left out of the list by FR-03), has no candidate. The registry PRD does not say that the registry holds candidates; the scanner builds them.
- Impact: `codex resume --last` can open the conversation of another terminal, which is the failure that the problem section describes. "Owner for that terminal" can be read two ways.
- Recommendation: List the conditions on the folder and provider (not only on the terminal) that permit the command, and state the result for Codex with zero candidates.

### Behavior with session management off contradicts the new rules
- Severity: Blocker
- Scope: `prd.md#FR-14`, `#OBJ-03`, `#FR-07`, `#FR-09`
- Fact: FR-14 says that with management off, Agent Resume "discovers and restarts as before this slice". The same FR keeps the waiting state and refused IDs in labels, and OBJ-03 says that "discovery, restart and choice work" with Agent Chat off. "Before this slice" has no candidates, waiting state, Confirm or refusal, and it gives each Codex terminal the newest free session even with 2 candidates.
- Impact: The implementer cannot know if FR-01 to FR-10, FR-16 and FR-17 apply when management is off (the state of anyone who had the daemon turned off).
- Recommendation: Say for each FR if it applies with management off and what replaces the registry exclusions and grants there.

### Typed resume command is classed as verified evidence
- Severity: Major
- Scope: `prd.md#FR-01`, Problem table row 5, `#FR-08`
- Fact: A typed command with an ID is class (b), "read from the command of the agent process". The registry PRD defines (b) as "the provider reported the ID from inside that execution". A process command is not such a report. The problem table says that "a new conversation in the same process is not reported", so the command keeps the old ID after `/new`. FR-04 moves a binding only to a session in a folder with 1 Codex terminal.
- Impact: A stale ID gets a verified binding, which the registry PRD uses to permit transfer, stop and delete.
- Recommendation: Say why the command is class (b) or give it another class, and say when a later `/new` ends that evidence. Say also why a screen read (FR-08) meets the class (b) definition.

### No mechanism to recognize a Continue of Session Hub
- Severity: Major
- Scope: `prd.md#FR-01`, `#FR-12`, scope paragraph ("No other mod changes")
- Fact: Continue only starts a tab or space with an `argv` (`continue.js:44-46`). It writes no mark. FR-01 gives it class (a) and FR-12 makes it a deliberate entry point, distinct from a typed command (class b).
- Impact: The implementer changes Session Hub against the scope, or cannot tell Continue from any other command that holds an ID.
- Recommendation: State how the scanner detects a Continue, or treat it the same as a command with an ID.

### Remote machines without the kit lose automatic restart
- Severity: Major
- Scope: `prd.md#FR-11`, Out of scope, `#OBJ-03`
- Fact: A computer types restarts only for terminals of its own machine. Today hooks work on any machine where herdr-core runs (README, Limits), and this computer restarts those terminals. Out of scope names only "Codex discovery" for a server with no Herdr app.
- Impact: After a reboot of a server, no computer restarts its Claude, agy or OpenCode sessions. The PRD does not declare this loss and OBJ-03 says nothing gets worse.
- Recommendation: Say who restarts terminals of a machine that has no Herdr app with the kit, or declare the loss.

### `resume.hold` gets a second meaning and the rollback guarantee does not hold
- Severity: Major
- Scope: `prd.md#FR-05`, `#FR-14`, `#NFR-02`
- Fact: `resume.hold` already holds the name of a flag that could not be kept (`resume.js:9`), the old panel shows it as "<value> could not be kept", and the Windows hook and the OpenCode plugin clear it at each report. The old panel Resume button ignores it and types the "last session" command. The previous version also does not know the new refusal label, so its matcher (`codex.js:64-99`) can give a refused session again to a running terminal and then restart it.
- Impact: NFR-02 ("no terminal that the previous version restarts with a refused or waiting session") and FR-14 cannot be met as written, and a flag hold and a waiting reason overwrite each other.
- Recommendation: Define how the two hold reasons live together, what a hook event does to a waiting state, and limit the rollback guarantee to what the old code obeys. Name the refusal label.

### Host of the scanner: prerequisites and actions are not stated
- Severity: Major
- Scope: `prd.md#FR-15`, `#FR-06`, Constraints, Terms (Scanner, Core daemon)
- Fact: The scanner moves to the daemon, but "Agent Resume types the restart command". The PRD does not say which process types the command, shows the restart notification and writes the labels. It does not say that the daemon lives only while a PowerMods Core block is mounted (it exits within 90 s of the last heartbeat; `powermods-core-app/README.md`) or that it needs Node.js 22+.
- Impact: A person with the Agent Resume block but no Core block loses recovery, and the implementer can put the typing on either side.
- Recommendation: State the split of actions between daemon and block, and the prerequisites (Core block, Node version) with the behavior when each is missing.

### Journal limits and journal access do not exist
- Severity: Major
- Scope: `prd.md#FR-17`, Constraints (first bullet), `#US-07`, `#OBJ-04`
- Fact: The PRD says it depends on the registry PRD for "the journal limits". The registry PRD defines no journal and no journal limit. FR-17 says "bounded" with no bound. US-07 tells the person to read the journal entry, but no requirement says where or how.
- Impact: The size and retention of the journal are invented at implementation, and US-07 has no surface.
- Recommendation: Give the bound here and state how the person reads an entry.

### "Provisional" has two meanings
- Severity: Minor
- Scope: `prd.md` Terms (Verified binding), `#FR-01`
- Fact: Here, provisional is "a terminal with an agent and no bound ID". In the registry PRD, a conversation stays provisional until verified, so an inferred Codex binding is still provisional.
- Impact: The report to the registry can mark an inferred binding as not provisional.
- Recommendation: Map unconfirmed, waiting and provisional to the registry states.

### Refused sessions: left out of candidates but shown in the list
- Severity: Minor
- Scope: `prd.md#FR-03`, `#FR-07`
- Fact: FR-03 leaves refused sessions out of the list. FR-07 shows "the candidates" and also shows refused sessions, marked. A refused session is by FR-03 not a candidate.
- Impact: The count used by FR-04 and FR-06 and the content of the view can be mixed.
- Recommendation: Say that the view shows candidates plus refused sessions and that only candidates count.

### Values of `resume.state` are not listed
- Severity: Minor
- Scope: `prd.md#FR-10`
- Fact: "`resume.state` holds the state and the ID in one value". The possible states are not listed.
- Impact: Slice 03 readers have no defined contract.
- Recommendation: List the states.

### Count of label readers is not verifiable
- Severity: Minor
- Scope: `prd.md#Problem and context`, `#FR-10`, Out of scope
- Fact: The PRD says "eleven other kit mods" read `resume.session` and names 8. A search of the `mods` folders of the workspace finds 9 other mods that use `resume.*` labels: agent-cards, agent-chat, agent-wall, daily-log, handoff, kanban, powermods-core, session-hub and tab-namer.
- Impact: Slice 03 can look for readers that do not exist or trust an incomplete list.
- Recommendation: List the mods or correct the number.

End of report.
