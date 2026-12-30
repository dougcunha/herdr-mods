# Goldfish comprehension — designreview_02

Target: D:\MyProjects\herdr-mods-agent-chat\tasks\prd-02-agent-sessions-recovery\prd.md (linked context read: tasks\prd-01-agent-sessions-registry\prd.md, CONTEXT.md, agent-resume-app\README.md, agent-resume-app\mods\agent-resume\{main.js, scanner.js, codex.js, resume.js, panel.js, hooks}, agent-chat-app\HANDOFF.md, session-hub-app\mods\session-hub\continue.js)

## Paraphrase

### What it proposes

Agent Resume restarts agent sessions after a reboot, but for some providers, mainly Codex, it guesses which session belongs to which terminal, and the guess can be wrong. The goal is that no wrong session is ever written or resumed: every binding carries an evidence class and is shown as verified or unconfirmed, inference happens only when one candidate and one claimant remain, and otherwise the terminal waits and the person chooses (or the ID is read from `/status`). One scanner, hosted in the Core daemon when session management is on and in the Agent Resume block when it is off, decides bindings, records refusals and a journal, and the panel explains each state. Each computer binds only its own terminals.

### How the current system works, according to the artifacts

Hooks or plugins (Claude Code, Antigravity, OpenCode) write `resume.*` labels on the terminal. For Codex, the Agent Resume block reads the session files of today and yesterday and matches by folder and start time, with an in-memory claim list of 2 days. Every 3 s it finds terminals with a new shell and types the resume command with the ID, or the "last session" command when there is no ID. A `resume.hold` label, written for a limiting flag, stops the automatic restart. Nine other mods read the labels, and PowerMods Core runs an optional Node daemon that the registry of slice 01 makes its host.

## Findings

### A new conversation of a bound terminal can be given to an idle neighbor
- Severity: Blocker
- Scope: `prd.md#FR-04`, `#FR-03`, term "Claimant", `#OBJ-01`
- Fact: A claimant is a Codex terminal with no bound ID. FR-04 binds when exactly 1 candidate and 1 claimant exist. "Nothing moves" with 2 or more Codex terminals applies only to the terminal that has a bound ID. Case: A is bound, B is in the same folder and has sent no prompt, A starts a new conversation. The new session started after B was first seen and is not recorded, so B is its only claimant.
- Impact: The implementer binds A's new conversation to B and restarts B with it. This is a wrong ID in a listed OBJ-01 scenario ("2 Codex terminals in one folder", "a new conversation in one of them").
- Recommendation: State that a bound Codex terminal of the folder whose agent runs also blocks inference for the others (counts as a claimant of newer sessions), or another rule that covers this case.

### A restart with an inferred ID turns it into verified evidence
- Severity: Blocker
- Scope: `prd.md#FR-01`, `#FR-06`, `#FR-04`
- Fact: FR-01 gives class (a) to any "restart that Agent Resume typed with an ID", and class (c) to any agent command that names an ID. FR-06 types restarts with unconfirmed IDs. Both rules then match that execution. FR-04 says "An inference never becomes verified by itself", and FR-01 only protects the class against a `resume.pid` refresh.
- Impact: After one reboot, every guessed binding becomes `verified`, loses `Not this session`, and authorizes the actions of later slices.
- Recommendation: Say that a restart, and the command it leaves on the process, keeps the class that the binding had; classes (a) and (c) from a command apply only to launches that did not come from an inferred binding.

### Verified evidence without a source marker counts as unconfirmed
- Severity: Major
- Scope: `prd.md#FR-02`, `#FR-01`, `#FR-07`, `#FR-08`, `#FR-10`, `#FR-14`
- Fact: FR-02 says a label without a marker is unconfirmed "until a new hook event or one confirmation by the person", and no scanner code writes the marker. Bindings of class (a) (typed restart), (b) (screen read) and (c) (command) come from no hook and no confirmation.
- Impact: One implementer treats them as unconfirmed because there is no marker; another writes `resume.state=verified`. Without the registry there is no other place named for the class.
- Recommendation: Say that the marker rule applies only to hook-written labels, and name where the class of a scanner-decided binding is kept, with and without the registry.

### When a waiting terminal stops waiting is not defined
- Severity: Blocker
- Scope: `prd.md` term "Waiting terminal", `#FR-04`, `#FR-05`, `#FR-16`, `#OBJ-01`
- Fact: A waiting terminal binds nothing "until the person chooses". FR-05 says "a hook event never removes a waiting state". FR-16 lists as causes of waiting "no first prompt yet", "shell not ready", "grants suspended", "Core daemon not available" and "the agent runs and its hook does not report". These causes end without any choice.
- Impact: Taken literally, an Antigravity terminal before its first prompt never accepts the ID that its hook then reports, and a temporary suspension leaves terminals stuck until the person acts. Taken loosely, the OBJ-01 scenario "a waiting terminal or a refusal with 1 remaining terminal" has no expected result.
- Recommendation: Separate the sticky state (needs a choice) from temporary reasons, and state for each cause what ends it (choice, hook event, next pass).

### The hold that carries the waiting state is erased by hooks
- Severity: Major
- Scope: `prd.md#FR-05`, `#FR-02`, `#NFR-02`
- Fact: "The waiting state uses the hold that those versions obey" and "a hook event never removes a waiting state". The PRD never defines "hold" or "limiting flag". The hold is the label `resume.hold`, and installed hooks overwrite it on every start (`herdr-agent-resume.ps1:255`; `opencode-tui.js:88` writes `resume.hold=`). FR-02 keeps older hooks working. The label also holds one value, while FR-05 needs a flag hold and a waiting state at the same time.
- Impact: An older hook erases the waiting state, and a rolled-back version restarts that terminal.
- Recommendation: Name the label and how both reasons live in it, and say what happens when an older hook overwrites it.

### No way to correct a verified choice
- Severity: Major
- Scope: `prd.md#US-03`, `#FR-07`, `#FR-09`, "User experience"
- Fact: US-03 promises "change the choice later". A choice is class (c), so verified. `Not this session` shows only for unconfirmed bindings, and the choice view opens only for waiting or unconfirmed terminals.
- Impact: A wrong pick or a wrong `Confirm` cannot be corrected, except with Forget, which records no refusal.
- Recommendation: Give verified cards an entry to the choice view, or remove the promise.

### Lifetime of the claim memory is not stated
- Severity: Major
- Scope: `prd.md#FR-14`, `#FR-03`, "Problem and context"
- Fact: The claim memory lasts 2 days today (`scanner.js:99`). FR-14 makes it shared and durable but gives no retention, while FR-03 removes the age limit of candidates.
- Impact: With session management off, an implementer keeps 2 days, and a session that moved to Structured becomes a candidate again after that.
- Recommendation: State how long a claim lives and when it is removed.

### "First seen" can be later than the session of the agent
- Severity: Major
- Scope: `prd.md#FR-03`
- Fact: Candidates start after the agent "was first seen"; creation time applies only "When that time is not known". The text does not say that a time is unknown when the agent ran before the scanner saw it (today `since = 0`, `codex.js:78-85`), nor whether a tolerance applies (today 5 s).
- Impact: An agent started while no scanner ran gets a late first-seen time, its own session is excluded, and a later session can be the single candidate.
- Recommendation: Define "known" (the start was observed) and the comparison tolerance.

### Restart on a remote terminal has two rules
- Severity: Major
- Scope: `prd.md#FR-11`, `#FR-06`
- Fact: FR-11 says a restart by bound ID of a remote terminal "stays as before this slice". FR-06 requires a registry grant, waits on another owner or a duplicate ID, and adds a notice for unconfirmed IDs.
- Impact: The implementer either skips the grant and owner checks for remote terminals or applies them against FR-11.
- Recommendation: Say which FR-06 conditions apply to remote terminals.

### "Outside the window" has no window
- Severity: Minor
- Scope: `prd.md#FR-16`, `#FR-03`
- Fact: FR-16 lists "the recorded session is outside the window". No window is defined, and FR-03 says there is no other age limit.
- Impact: The implementer cannot tell when this reason applies or may keep the 2-day limit.
- Recommendation: Define the window or remove the cause.

End of report.
