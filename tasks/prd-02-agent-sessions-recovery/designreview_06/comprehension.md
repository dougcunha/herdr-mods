# Goldfish comprehension — designreview_06

Target: `tasks/prd-02-agent-sessions-recovery/prd.md`. Cited files read: `tasks/prd-01-agent-sessions-registry/prd.md`, `CONTEXT.md`, `agent-resume-app/README.md`, `agent-resume-app/mods/agent-resume/` (`main.js`, `scanner.js`, `resume.js`, `panel.js`, `codex.js`, `kit.json`, `hooks/herdr-agent-resume.ps1`, `hooks/opencode-tui.js`), `session-hub-app/mods/session-hub/continue.js`, `SETUP-PROMPT.md` (agent hooks), `agent-chat-app/HANDOFF.md` (follow-up validation).

## Paraphrase

### What it proposes

Agent Resume sometimes gives a terminal the wrong session, because it guesses the Codex session from folder and time and types a "last session" command. The PRD removes both guesses: Codex gets a session start hook, and no automatic restart uses "last session". A new source marker label says that a hook reported the session ID, and only such a verified binding restarts automatically. Unconfirmed bindings and terminals without an ID show a cause and a next step, and the person acts with Resume or Forget. The expected result is that a missing ID can occur, but a wrong ID cannot.

### How the current system works, according to the artifacts

Hooks or plugins (Claude Code, Antigravity, OpenCode) write `resume.*` labels on each herdr-core terminal. For Codex, Agent Resume reads session files and matches by folder and start time. A scanner in the Agent Resume block detects a new shell pid after a reboot and types the resume command. With no ID, it can type the "last session" command. Nine other mods read the labels. The registry of slice 01 is not built yet; it will arbitrate owners and grants.

## Findings

### Forget cannot stop the next read of the command
- Severity: Blocker
- Scope: `prd.md#FR-09`, `#FR-11`, `#FR-12`, Table D 12, Constraints ("one new label")
- Fact: Forget removes the binding labels. After that, the scanner must never take an ID from the command of that terminal again. FR-12 says it records that ID "once for a terminal". The PRD allows only one new label (the source marker, written only by hooks), puts every fact in labels, and has no journal. No label or store records "already read" or "forgotten". Today `recordWithoutHook` (`resume.js:185-189`) records any terminal without `resume.agent` again.
- Impact: An implementer keeps the fact in memory. After an app restart, or in another window or computer, the forgotten ID comes back. Scenario 12 fails. It is also unclear if a forgotten terminal still has a card (Table C "After Forget", OBJ-04), because today Forget removes the terminal from the list.
- Recommendation: Say which persistent fact Forget leaves on the terminal, who writes it, and if the card stays.

### The attempt mark cannot show which scanner owns it
- Severity: Major
- Scope: `prd.md#FR-06`, Terms "Attempt mark"
- Fact: The mark holds the shell pid. FR-06 says the scanner writes it, reads it again, and "types only if its own mark stands". All scanners write the same value for the same shell.
- Impact: A scanner cannot know its own mark. Two windows or two computers can both type the command, not only "in the same instant".
- Recommendation: Require a mark that is unique for each writer, or remove the claim and state the real limit. Say how an older version reads the changed mark.

### FR-15 and FR-12 disagree on Codex started with an ID
- Severity: Major
- Scope: `prd.md#FR-15`, `#FR-12`, Table D 11
- Fact: FR-15 says the scanner records an unlabeled Codex terminal "without an ID". FR-12 says it records the ID of the command that started the terminal, as unconfirmed. FR-15 also keeps the "Agents without a hook" setting for other providers. With that setting off, the Continue label of scenario 11 is not written today.
- Impact: Continue of a Codex session can show no ID or an unconfirmed ID. The result of scenario 11 depends on a setting that it does not name.
- Recommendation: State, per provider and per setting value, if the ID from the command is recorded.

### A verified binding can move to another conversation, outside the known gap
- Severity: Major
- Scope: `prd.md#FR-01`, Table A "Known gap", `#OBJ-01`
- Fact: A refresh of `resume.pid` never changes the state. The only gap in the text is a new conversation in a running agent before its report. Today the refresh runs when any agent of the same kind runs in a new shell. After a reboot, a person can start Codex or Antigravity by hand, and no hook reports before the first prompt. If the hook fails, is not trusted, or Codex is older than 0.180.0, no report ever comes. The old ID and marker stay.
- Impact: The card shows "verified" for a conversation that does not run there, and the next reboot restarts it.
- Recommendation: Add these cases to the known gap, or say when a new agent process makes the old marker invalid.

### "Verified after a reboot" conflicts with the registry definition
- Severity: Major
- Scope: `prd.md#Table A`, `#FR-13`, Constraints (texts of the registry PRD)
- Fact: This PRD says a verified binding stays verified after a reboot, and imports each label with its Table A state. The registry PRD says verified evidence "ties the fact to the current source lifetime", which ends on execution replacement. The list of registry texts to change does not include this rule.
- Impact: The registry imports the label as provisional, or refuses the restart grant. The two slices get different implementations.
- Recommendation: Say how hook evidence from before a reboot counts in the registry, or add the registry text to the list of changes.

### No completion or failure report for a restart grant
- Severity: Major
- Scope: `prd.md#FR-06`, Table C rows 3 and 6
- Fact: The registry PRD keeps a granted operation pending until the component acknowledges the result (its FR-09). While it is pending, it rejects other transfers and automatic restarts. This PRD says only that Agent Resume asks for a grant. It does not say when or how it reports success, a failed start, or a `send` that did not run. It also does not give the order of grant and attempt mark.
- Impact: A grant can stay pending and block Resume. If the mark comes before a refused grant, "tries again when the status changes" cannot occur.
- Recommendation: Define the order (grant, mark, send) and the result that Agent Resume reports, with a time limit for a failed start.

### Resume with "last session" has no conversation for the grant
- Severity: Major
- Scope: `prd.md#FR-05`, `#FR-06`, Table C row "The terminal has no ID"
- Fact: With session management on, the Resume button asks for a restart grant. A registry grant applies to a selected conversation. The "last session" command has no known conversation.
- Impact: One implementer blocks the button. Another one gets a grant for the provisional record and can open a conversation that another owner runs (FR-08 of the registry).
- Recommendation: Say if this command needs a grant, for which record, and what the one-owner rule does here.

### The labels that the Codex hook writes are not listed
- Severity: Major
- Scope: `prd.md#FR-18`, `#FR-02`
- Fact: FR-02 names only the session ID and the marker. FR-18 does not say if the Codex hook writes `resume.agent`, `resume.pid`, `resume.args`, `resume.hold` and clears `resume.tried`. The README says today that Codex flags are not recorded.
- Impact: The lost-shell test needs `resume.pid`. Without `args` and `hold`, a Codex with a limiting flag (for example a sandbox flag) restarts automatically without it, or stale flags stay.
- Recommendation: List the labels of the Codex hook and its flag and hold rule.

### Table C has no row for a terminal with no agent in the same shell
- Severity: Major
- Scope: `prd.md#Table C`, `#OBJ-02`, User experience
- Fact: "Not restarted" rows apply only to a lost shell. "Not verified" and "No ID" rows apply only when an agent runs. A card in the "stopped" state (same shell, no agent) with an unconfirmed or empty ID fits no row. Antigravity and OpenCode can also keep a status after exit (README, Limits).
- Impact: OBJ-02 ("every terminal that ... has no verified binding shows one cause") cannot pass.
- Recommendation: Add the row, or limit OBJ-02.

### A failed Resume of an unconfirmed binding is hidden
- Severity: Minor
- Scope: `prd.md#Table C`
- Fact: "The binding is unconfirmed" is above "command was typed and the agent did not start", and the first row wins.
- Impact: After a failed Resume, the card tells the person to do the same action and does not report the failure.
- Recommendation: Put the failure row above the unconfirmed and no-ID rows.

### "The hook then verifies it" omits the first prompt
- Severity: Minor
- Scope: `prd.md#Table C` rows "unconfirmed", `#US-05`
- Fact: Codex and Antigravity hooks run at the first prompt, also after a resume. The next step does not say that a prompt is necessary.
- Impact: The person uses Resume, reboots before a prompt, and the terminal does not restart again.
- Recommendation: Add "send a prompt" for Codex and Antigravity.

### The rollback claim about a stale marker is not proved
- Severity: Minor
- Scope: `prd.md#FR-14`
- Fact: The text says that a marker left after a rollback stays true if the same ID is written there again. The old Codex match can write an old ID back after the conversation changed.
- Impact: After a new upgrade, an inferred label reads as verified.
- Recommendation: State this limit, or require that the rollback step clears the markers.

### Some next steps and prerequisites are only references
- Severity: Minor
- Scope: `prd.md#Table C` row 3, `#Constraints`
- Fact: "The step that the registry status gives": the registry PRD names statuses but no step for each. "A prerequisite of the Core daemon" is not named.
- Impact: The card texts and the default of the setting cannot be tested.
- Recommendation: List the step for each status and name the prerequisite.

### Two computers with different versions or settings are not covered
- Severity: Minor
- Scope: `prd.md#FR-11`, `#US-06`
- Fact: Settings belong to each computer. A computer with the previous version still types "last session" and restarts unconfirmed labels on a shared remote terminal. The PRD does not say this.
- Impact: The promise "never restarts a guess" does not hold in this case.
- Recommendation: State the limit, and say which computer's settings control a remote restart.

End of report.
