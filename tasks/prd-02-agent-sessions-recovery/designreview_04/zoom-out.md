# Goldfish zoom-out — designreview_04

Target: `D:\MyProjects\herdr-mods-agent-chat\tasks\prd-02-agent-sessions-recovery\prd.md`. Cited files read: `tasks/prd-01-agent-sessions-registry/prd.md`, `agent-resume-app/README.md`, `agent-resume-app/mods/agent-resume/{main.js,scanner.js,resume.js,hooks/herdr-agent-resume.ps1}`, `SETUP-PROMPT.md`, `CONTEXT.md`, `agent-cards-app/mods/agent-cards/context.js`.

## Findings

### The terminal check does not stop a shared-daemon hook on the terminal that started the daemon
- Severity: Blocker
- Scope: `prd.md#FR-02`, `prd.md#Assumptions and sources` (A3)
- Fact: A hook may write when "its process descends from the shell of that terminal". A3 says that this covers an older Codex that runs hooks outside the session terminal: "such a hook writes nothing". `agent-resume-app/README.md` (How it works, lines 106-108) says that the shared daemon has the environment of the terminal that started it. A daemon that terminal A started can also be a process descendant of the shell of A. A hook of a session in terminal B then names terminal A, passes the check, and writes the ID of B with a source marker.
- Impact: A wrong ID is bound as verified, class (b), and restarts automatically. This breaks OBJ-01 and the rule "a wrong ID is not". The Codex version is not limited, so the implementer has no other guard.
- Recommendation: State a requirement that rejects a report from a shared or background Codex process even when it descends from the terminal shell, or state a minimum Codex version below which Agent Resume installs no hook and accepts no report. Add the case "daemon started by terminal A, session in terminal B" to the OBJ-01 matrix.

### The Codex hook has no rule for nested and headless runs
- Severity: Major
- Scope: `prd.md#FR-18`, `prd.md#FR-02`, `prd.md#Out of scope`
- Fact: FR-18 asks only that the hook follow FR-02. A `codex exec` or a subagent that an agent or a script runs inside a terminal descends from the shell of that terminal, so it passes FR-02. The existing hook excludes one-shot runs and sub-agents for Claude Code and Antigravity (`herdr-agent-resume.ps1:88-89,240-253`). The PRD states no such rule for Codex. "Headless sessions" under Out of scope does not say that the hook must not write for them.
- Impact: With a hook in the user hooks file, every Codex run fires it. A `codex exec` started by a Claude Code terminal can replace its `resume.agent` and `resume.session` with a verified headless session. The next reboot resumes the wrong conversation.
- Recommendation: Require that a one-shot run, a sub-agent and a run that another agent started write nothing. Add the case to the OBJ-01 matrix and to the validation of A1.

### Unconfirmed labels of the old Codex match still restart automatically
- Severity: Major
- Scope: `prd.md#Table B` row 4, `prd.md#FR-06`, `prd.md#FR-19`, `prd.md#US-05`
- Fact: The problem section says that the folder-and-time match gave a session to the wrong terminal. FR-19 keeps such labels as unconfirmed, and Table B row 4 restarts them with that ID. The duplicate rule (row 2) does not apply when only one terminal holds the wrong ID, which is the recorded incident (the other terminal closed). US-05 asks for "No wrong restart from old data", and OBJ-01 asks for zero wrong IDs "resumed".
- Impact: The slice ships, the person reboots, and Agent Resume resumes the sessions that the removed inference assigned wrongly. A notification after the command is typed does not prevent it.
- Recommendation: Do not restart an unconfirmed Codex binding automatically (show it with `Confirm`), or change OBJ-01 and US-05 to accept this risk explicitly.

### The "last session" guess stays for 3 providers
- Severity: Major
- Scope: `prd.md#FR-05`, `prd.md#Table B` row 6, `prd.md#FR-14`
- Fact: The problem section names the "last session" command as the second source of wrong sessions, and the slice rule is "a missing ID is acceptable, a wrong ID is not". Table B row 6 keeps the command for Claude Code, Antigravity and OpenCode. Its 3 conditions do not show which conversation the command opens: a session from outside Herdr, a closed terminal or a headless run in the same folder passes them. Without the registry, FR-14 removes one of the 3 conditions, which leaves the rule of today (`main.js:39-45`).
- Impact: OBJ-01 fails for these providers. The implementer keeps a setting and adds a registry query to make a guess somewhat safer.
- Recommendation: Never type the "last session" command automatically, for any provider, and remove the setting "Auto resume the last session". The panel button stays as a deliberate act. If the owner keeps the guess, state it as an exception to the slice rule and to OBJ-01.

### Command evidence (row 4) can verify a stale or unconfirmed ID
- Severity: Major
- Scope: `prd.md#Table A` rows 3 and 4, `prd.md#FR-15`
- Fact: Row 4 verifies the ID in the command of the agent process when "Agent Resume did not type that command", and "the command counts once, for the first conversation of that process"; only a later hook report replaces it. The PRD does not say what keeps either fact after an app restart, in a second window, or without the journal. The current code clears the only trace of a typed restart once the agent runs (`scanner.js:26`, `resume.tried=`). When a hook of an older version reports a new conversation, the label holds the new ID with no marker, row 1 does not fit, and row 4 still reads the old ID from the command.
- Impact: An implementer can classify a restart that Agent Resume typed as typed by the person, which raises an unconfirmed ID to verified against row 3. An old command can also overwrite or outrank a newer ID. This is an inference of the kind that the slice removes.
- Recommendation: Say which recorded fact marks a command as typed by Agent Resume and a command as already counted, and that both survive restarts and windows. Say that row 4 applies only when the terminal has no ID or the same ID. Or drop row 4: the hook already reports a resumed conversation at its first prompt.

### The binding journal is larger than the need and does not exist in one of the two modes
- Severity: Major
- Scope: `prd.md#OBJ-04`, `prd.md#FR-17`, `prd.md#FR-14`, `prd.md#NFR-03`
- Fact: FR-17 adds a new record type to the registry store of slice 01, with 9 fields, 2 retention limits, a copy action and ID shortening. FR-14 says that without the registry "there is no journal", while OBJ-04 requires an answer "for any binding change or refused restart" and FR-17 makes the last entry the reason on the card (Table C already gives that reason). The registry PRD already requires tracing of rejected actions (its FR-14) and forbids provider IDs in diagnostics (its NFR-03); the copied export holds the first 8 characters of each ID.
- Impact: The implementer changes the registry schema of another slice and builds a store and export, and OBJ-04 and the card reason still fail when session management is off. Two windows can also write the same change twice.
- Recommendation: Take the card reason from the current classification (Table A/B/C), which needs no history and works in both modes. Then either remove the journal or give diagnostics to the registry slice, and align OBJ-04 and the ID rule with that PRD.

### Table C causes need observations that no requirement supplies
- Severity: Major
- Scope: `prd.md#Table C` rows "No ID", `prd.md#FR-16`, `prd.md#NFR-06`
- Fact: Three causes are told apart: no prompt sent yet, hook not installed, hook does not report. They need the time of the last prompt and a read of the provider configuration on each machine, also remote ones. No requirement gives Agent Resume either observation; with a silent hook it cannot tell "no prompt" from "prompt sent". Row "no prompt yet" is for Codex only, although Antigravity also reports at the first prompt (problem table). NFR-06 makes the hook store its last failure, and no card, panel or export reads it.
- Impact: The implementer guesses the cause from agent status (another inference, shown to the person as fact) or builds prompt tracking and remote configuration readers that no outcome asks for.
- Recommendation: Use one cause, "the hook has not reported", with one next step (send a prompt; if the state stays, check the hook, README section). Or name the observation behind each cause and its source, including remote machines. Remove the stored hook failure or say who shows it.

### Implementation detail in the PRD
- Severity: Minor
- Scope: `prd.md#FR-02`, `prd.md#FR-06`, `prd.md#FR-10`, `prd.md#FR-17`, `prd.md#Terms used below`
- Fact: The PRD fixes label names, the process-ancestry check, the reuse of the shell pid attempt mark, the journal fields and the scanner version. The acceptance gate says "Implementation details remain in the TechSpec".
- Impact: The TechSpec is bound to mechanisms that are not product outcomes, for example a terminal check that does not hold (first finding).
- Recommendation: State the outcomes (a report counts only from the session's own terminal; a restart is typed once; readers can tell verified from unconfirmed) and move the mechanisms to the TechSpec. Keep the existing label names only where they are a contract with other mods.

End of report.
