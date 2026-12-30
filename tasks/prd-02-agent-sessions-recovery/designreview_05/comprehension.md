# Goldfish comprehension — designreview_05

Target: `tasks/prd-02-agent-sessions-recovery/prd.md`. Cited or linked files read: `tasks/prd-01-agent-sessions-registry/prd.md`, `CONTEXT.md`, `agent-resume-app/README.md`, `agent-resume-app/mods/agent-resume/` (`main.js`, `scanner.js`, `codex.js`, `resume.js`, `panel.js`, `headers.js`, `kit.json`, `mod.json`, `hooks/herdr-agent-resume.ps1`, `hooks/opencode-tui.js`), `session-hub-app/mods/session-hub/continue.js`, `SETUP-PROMPT.md`, `agent-chat-app/HANDOFF.md`, `powermods-core-app/README.md`.

## Paraphrase

### What it proposes

Agent Resume types the resume command of a coding agent after a reboot, but today it can attach the wrong session to a terminal: it guesses the Codex session by folder and start time, and it types the "last session" command on its own. The expected outcome is that a missing ID is possible but a wrong ID is not, and that the person sees why a terminal did not restart or is not verified. The solution is a session start hook for Codex, removal of both guesses, a source marker that only hooks write, a new `resume.state` label (hook verified, person verified, unconfirmed), a `Confirm` action, and fixed tables for state, automatic restart and card causes. The same rules apply with and without the PowerMods Core registry of slice 01. With the registry, a restart also needs a grant.

### How the current system works, according to the artifacts

Hooks (Claude Code, Antigravity) and a plugin (OpenCode) write `resume.*` labels on the herdr-core terminal. For Codex, Agent Resume reads the session files and matches them by folder and time, and for agents without a hook it records an empty ID or the ID from the terminal command. A scanner in the Agent Resume block of the shown layout finds a new shell by its different pid, types the resume command once for each shell, and removes labels when an agent exits. Nine other kit mods read these labels. The registry of slice 01 is not yet built and will give each conversation one identity and one owner.

## Findings

### A terminal without an ID after a reboot has no usable cause or next step
- Severity: Major
- Scope: `prd.md#Table C`, `#Table B` row 2, `#OBJ-02`, `#US-02`
- Fact: Table B row 2 does not restart a terminal with no bound ID. The only Table C row for it is "No ID", with the cause "The hook has not reported for this conversation" and the next step "Send a prompt". After a reboot that terminal has a shell and no agent. No "Not restarted" cause says "no ID", and the row does not name the Resume button, which FR-05 keeps for this case.
- Impact: The implementer shows "Send a prompt" for a terminal that has no agent to receive it. A person who follows it types a prompt into a shell. OBJ-02 is not met in the main reboot case.
- Recommendation: Add a Table C row for "lost its shell and has no ID", with its cause, its next step (Resume with the "last session" warning, or type the resume command with the ID) and what ends it. Limit "Send a prompt" to a terminal where an agent runs.

### Table C does not say which rows need a lost shell
- Severity: Minor
- Scope: `prd.md#Table C`, rows "Not restarted" and "Not verified"
- Fact: The row "Not restarted: An unconfirmed Codex binding" has no condition that the terminal lost its shell. It comes before "Not verified" and the first row wins.
- Impact: Read literally, a running Codex with an old label (the upgrade case of US-05) shows "Not restarted" with a Resume button, and "Not verified" never applies to Codex.
- Recommendation: State that the "Not restarted" rows apply only to a terminal that lost its shell and has not restarted.

### "Tries again at a later pass" conflicts with the once-for-each-shell attempt mark
- Severity: Major
- Scope: `prd.md#Table C` row "Not restarted" (first), `#Terms` "Attempt mark", `#FR-06`
- Fact: The row includes "the restart command ran and the agent did not start" and "the shell is not ready", and says for all causes "It ends when the cause ends: the scanner tries again at a later pass". The attempt mark makes a restart typed once for a shell. "The shell is not ready" has no definition.
- Impact: An implementer can clear the mark to retry and type the failing command again and again, or keep the mark and break the sentence in Table C.
- Recommendation: Say which causes are tried again automatically, that a failed command is not (only Resume), and what "the shell is not ready" means.

### Manual Resume against the registry is not specified
- Severity: Major
- Scope: `prd.md#FR-06`, `#FR-05`, `#Table B`, `#Table C` rows "Needs attention" and "Not restarted"
- Fact: Grants, duplicate IDs and another owner are rules for the automatic restart only. The document does not say if the Resume button asks for a grant, reports to the registry, or is blocked when another owner holds the conversation, grants are suspended or the registry is not reachable. Table C offers "Resume on the card" for a refused grant and for suspended grants. The registry PRD FR-08 allows one owner across all managed entry points.
- Impact: One implementer lets Resume bypass a refused grant and starts a second owner. Another blocks it and the next step in Table C does nothing.
- Recommendation: State the behavior of Resume for each of these conditions, and say if it counts as a managed entry point.

### The person has nothing to check before `Confirm`
- Severity: Major
- Scope: `prd.md#FR-09`, `#User experience`, `#US-05`
- Fact: `Confirm` makes a binding verified (class c). The card content named for an unconfirmed binding is `unconfirmed` and `Confirm`. Only a verified card is said to show "the start of its ID". No title, time or other cue is required, and Agent Resume reads no session file. The unconfirmed Codex labels come from the match that the PRD says can be wrong.
- Impact: The person confirms blindly. A wrong old label becomes "verified by the person", which breaks "a wrong ID is not" and OBJ-01.
- Recommendation: Say what the card shows before `Confirm` and how the person compares it with the conversation in the terminal (for example the full ID, and a warning that says to use Resume or Forget if unsure).

### A command-derived ID is restarted automatically although it can be stale
- Severity: Major
- Scope: `prd.md#Table B` row 5, `#FR-12`, `#OBJ-01`, `#Discarded alternatives` (command line row)
- Fact: A label from the command of a terminal is unconfirmed, and Table B restarts an unconfirmed ID of Claude Code, Antigravity and OpenCode. The PRD also says that a command keeps its ID after a new conversation in the same process. When the hook is missing or fails, the label keeps the old ID. OBJ-01 lists "Continue of Session Hub, followed by a new conversation" and expects zero wrong restarts, but states no expected result and no hook condition.
- Impact: The earlier conversation is restarted automatically in a case that the metric says cannot occur, or the test writer assumes a working hook and does not test the gap.
- Recommendation: Exclude command-derived IDs from the automatic restart, or state this as an accepted gap and limit OBJ-01. Give the expected result of each OBJ-01 scenario, including "a reboot while one of them has sent no prompt", which the "Known gap" of Table A also touches.

### Forget can be undone by the command of the terminal
- Severity: Major
- Scope: `prd.md#FR-09`, `#US-03`, `#FR-12`, `#FR-15`
- Fact: FR-09 says that after Forget the terminal has no ID until its hook reports. FR-12 keeps the command of the terminal as a source. In the current code, a terminal without `resume.agent` is recorded again with the ID of its command (`scanner.js`, `unlabeledAgents`; `resume.js`, `recordWithoutHook`). The freshness limit of `sessionFromCommand` applies only to a command that runs through a shell (`-Command`, the Windows form).
- Impact: With the existing path, a dropped ID can return within seconds (at least for a command that runs the agent directly), and the next restart opens it.
- Recommendation: State that a command ID is recorded at most once for a terminal and never after Forget, and how every window knows that (a label).

### The Codex version gate has no mechanism
- Severity: Major
- Scope: `prd.md#FR-02`, `#FR-18`, `#FR-01`, `#NFR-05`, `#A2`
- Fact: On an older Codex "Agent Resume installs no Codex hook and ignores a Codex marker". The PRD does not say who reads the Codex version, on which machine, when (install, hook run or scan), or how the scanner knows the version that wrote a marker. Table A does not use a version, and FR-01 says all its facts are in labels. Today hooks are installed by the person's agent from the README and `SETUP-PROMPT.md`, not by the mod. A2 says a system where it fails "is not a tested one under FR-02", but FR-02 gates by version only.
- Impact: Different implementations: a check at install only (wrong after a downgrade or on a remote machine) or in the scanner (not in Table A, and different between computers, against FR-11). Behavior on macOS and Linux is undefined.
- Recommendation: Say where the version is checked (for example the hook writes no marker on an older Codex), and whether the hook is installed on macOS and Linux.

### "Typed once" across 2 computers has no sufficient mechanism
- Severity: Major
- Scope: `prd.md#FR-06`, `#FR-15`, `#US-06`
- Fact: The only stated protection is the attempt mark, a label that a scanner reads and then writes. Two scanners can both read no mark in the same pass before either writes it. The registry is one for each computer (registry PRD, Constraints), so its grant does not arbitrate between 2 computers.
- Impact: The implementer assumes that the label is enough. Two computers or windows can type the command twice, the second time into the agent that the first one started.
- Recommendation: Give the rule that makes the claim exclusive (for example a compare-and-set, or a re-read before send), or state the remaining race as a limit.

### The state label and source marker after Forget or a rollback
- Severity: Minor
- Scope: `prd.md#FR-10`, `#FR-14`, `#NFR-02`
- Fact: "Every path that clears the session label clears the state label" does not mention the source marker. The version before this slice clears only its own labels, so after a rollback both can stay on a terminal. A later write of the same ID then matches them.
- Impact: After a new upgrade, a label written by the old match can read as verified.
- Recommendation: Include the marker in the clearing rule and say how a leftover marker or state after a rollback is treated.

### "A card for a Codex terminal without labels" is unclear
- Severity: Minor
- Scope: `prd.md#FR-15`
- Fact: Cards come from terminals with `resume.agent`. Today the scanner writes these labels for a Codex terminal even when "Agents without a hook" is off.
- Impact: A reader can think that a card is drawn without writing any label.
- Recommendation: Say that the scanner still records a Codex terminal (agent and shell pid, no ID) when that setting is off.

End of report.
