# Goldfish comprehension — designreview_04

Target: `tasks/prd-02-agent-sessions-recovery/prd.md`. Read for context: `tasks/prd-01-agent-sessions-registry/prd.md`, `CONTEXT.md`, `agent-resume-app/README.md`, `agent-resume-app/mods/agent-resume/{main,scanner,resume}.js`, `SETUP-PROMPT.md` (Agent hooks).

## Paraphrase

### What it proposes

Agent Resume can attach the wrong provider session to a terminal, mainly for Codex, where it guesses from folder and start time. The slice removes that guess, adds a Codex session start hook, and classifies every binding as verified or unconfirmed (or the terminal as without an ID) by the evidence behind it. Restarts after a reboot follow a fixed table, the panel shows why a terminal did not restart or is not verified, and a journal records each change. The same rules feed the registry of slice 01 when it is on, and apply alone when it is off.

### How the current system works, according to the artifacts

Hooks (Claude Code, Antigravity) and a TUI plugin (OpenCode) write `resume.*` labels on the herdr-core terminal. For Codex, and for any agent without a hook, the Agent Resume block records the terminal itself; for Codex it matches session files by folder and time. Every 3 s the scanner looks for a labeled terminal with a new shell pid and no agent, and types the resume command, or the "last session" command when there is no ID and the folder has one agent of that kind. Nine other mods read these labels, and slice 01 (not built by this slice) defines a registry with owners and grants.

## Findings

### Forget is said to be repaired by the next prompt, but hooks report only once per conversation
- Severity: Major
- Scope: `prd.md#US-03`, `#FR-09`, `#Table A` (known gap), `#Table C`
- Fact: US-03 says "Use Forget on the card. The next prompt in that terminal reports the right session." The known gap says "a hook reports a conversation at its first prompt", the test says the Codex hook "ran at the first prompt of each conversation", and README says agy runs `SessionStart` at the first prompt of a session. Claude Code runs its hook at session start, not at each prompt.
- Impact: After Forget in a running conversation no hook runs again, so the terminal stays without an ID until a new conversation or a resume. The same applies to Table C "A hook report for that terminal" and to the Codex "No ID" row ("no prompt was sent yet", "The first prompt"), which shows a false cause after Forget. An implementer would either fail US-03 or add per-prompt hooks that the PRD does not ask for.
- Recommendation: State which event produces the next report for each provider. Either require a hook on each prompt, or say that after Forget the ID returns only at the next conversation start, and add that cause to Table C.

### Rows 2 to 5 of Table A rest on facts with no stated source or storage
- Severity: Major
- Scope: `prd.md#Table A`, `#FR-10`, `#FR-15`
- Fact: The scanner must know that "Agent Resume typed a restart with the ID" of a verified or unconfirmed binding (rows 2, 3), that it "did not type that command" (row 4), that the command already "counts once" (row 4) and that the person used `Confirm` (row 5). The only described persistent data are the labels and `resume.state`, which holds 2 states and an ID but no class. The existing attempt mark holds only a shell pid. The journal does not exist without the registry. FR-15 requires the same result in every window and FR-01 reapplies Table A at each pass.
- Impact: Implemented from memory, a `Confirm` or a restart class is lost when the app restarts or differs between 2 windows; row 6 then turns a confirmed binding back into unconfirmed. Each implementer would invent a different carrier.
- Recommendation: Say what persists each of these facts (for example what `resume.state` or another label records), who writes it, and how long it lasts, in both modes.

### How the scanner reads the command of the agent process is not explained
- Severity: Major
- Scope: `prd.md#Table A` row 4, `#US-04`, `#FR-12`, provider table
- Fact: Row 4 uses "the command of the agent process". The problem table and README use "the command of the terminal", and the current code reads only the terminal `argv` (`resume.js`, `sessionFromCommand`), only when it first records an unlabeled terminal. A resume command typed in a shell (US-04) is not in the terminal `argv`.
- Impact: Built on the current code, a typed `claude --resume <id>` or `codex resume <id>` is never class (c), so the second deliberate entry point of FR-12 does not work as written.
- Recommendation: Name the source of the agent process command line (who reads it, on which machines) or limit row 4 to the terminal command and correct US-04 and FR-12.

### The test does not show that the Codex hook passes the descent check
- Severity: Major
- Scope: `prd.md#FR-02`, `#Assumptions and sources`, `#Problem and context`
- Fact: FR-02 lets a hook write only when "its process descends from the shell of that terminal". The 2026-12-29 test says the hook "received the terminal of its own session", including with the shared daemon on. It does not say that the hook process descended from that shell. A2 to A4 do not cover this for the daemon case.
- Impact: If Codex passes the terminal to a hook that the daemon starts, the FR-02 check rejects every report and FR-18 delivers no IDs, while FR-19 has removed the only other source.
- Recommendation: State that the test verified process ancestry with the daemon on, or record it as an assumption to validate before the TechSpec, with the fallback. Say the same for the agy hook and the OpenCode plugin.

### Who records a Codex terminal before its hook reports is not stated
- Severity: Major
- Scope: `prd.md#FR-15`, `#FR-18`, `#FR-19`, `#Table C`
- Fact: FR-18 requires that a Codex terminal whose hook has not reported shows the cause. Such a terminal has no `resume.agent` label. Today the scanner records Codex even with "Agents without a hook" off (`scanner.js`, `agent !== "codex" && !noHook`). The PRD says Codex now has a hook like the others and that the scanner obeys the setting "agents without a hook".
- Impact: An implementer who treats Codex like the other providers skips the record when the setting is off; the terminal has no card and no reason, against OBJ-02.
- Recommendation: Say whether the scanner records an unlabeled Codex terminal regardless of that setting, and apply the same answer to the other providers.

### Table C does not cover every case that OBJ-02 promises
- Severity: Major
- Scope: `prd.md#OBJ-02`, `#FR-16`, `#Table B`, `#Table C`
- Fact: OBJ-02 requires one reason and next step for every terminal that did not restart or has no verified binding. No row covers: a non-Codex terminal without an ID whose hook has not reported yet (Antigravity before the first prompt); Table B row 6 refused by the setting, by 2 terminals in the folder or by the registry; auto resume off; a resume that failed.
- Impact: These cards show no reason, or the implementer invents texts and next steps.
- Recommendation: Add a row for each case, or narrow OBJ-02. Also say which reason wins when 2 rows fit, since OBJ-02 promises exactly one.

### "A prompt was sent" and "the hook is not installed" have no detection mechanism
- Severity: Major
- Scope: `prd.md#Table C` ("No ID" rows), `#FR-18`
- Fact: One cause needs the scanner to know that "a prompt was sent 1 minute or more ago". Nothing says how it learns this; if the hook is broken, the hook cannot tell it. Another needs the scanner to read the provider configuration "on this machine", with no word on remote machines, where the card is shown by another computer.
- Impact: The "hook does not report" and "no prompt yet" causes cannot be told apart, and a remote card may report the configuration of the wrong computer.
- Recommendation: Name the signal for a sent prompt (for example the agent status), name which files are read, and state the reason for a terminal of another machine.

### "Not available for a time" and "lacks a prerequisite" lead to opposite behavior and are not separated
- Severity: Major
- Scope: `prd.md#FR-06`, `#FR-14`, `#FR-15`, `#OBJ-03`
- Fact: A registry that "is not available for a time" blocks every restart. One that "lacks a prerequisite on this computer" lets restarts run without grants. No criterion or time limit separates them. "Core block not shown" is a property of one window's layout, while the registry is one per computer.
- Impact: A stopped daemon can be read as either case. Two windows with different layouts can act under different rules, one restarting without a grant what the other refuses, against FR-15.
- Recommendation: List which observed statuses of the registry fall in each case, and decide the mode per computer, not per window.

### The card reason depends on a journal that does not exist without the registry
- Severity: Major
- Scope: `prd.md#FR-14`, `#FR-16`, `#FR-17`, `#OBJ-04`
- Fact: FR-17 says "The card shows the last entry of its terminal as its reason" and offers `Copy diagnostics`. FR-14 says there is no journal without the registry. FR-16 takes the card text from Table C, a second source.
- Impact: With session management off, an implementer may show no reason at all. With it on, the last journal entry (for example a typed restart) can differ from the current Table C cause. OBJ-04 has no stated limit for the registry-off mode.
- Recommendation: Say that the reason comes from Table C in both modes and the journal entry is extra detail, and state that OBJ-04 applies only with the registry.

### Cards of other machines are read-only, yet the remedies need actions on them
- Severity: Major
- Scope: `prd.md#FR-11`, `#User experience`, `#Table C`
- Fact: "A card of another machine is read-only", but FR-11 removes only `Confirm` and the scanner still restarts remote terminals. It is not said whether `Resume` and `Forget` remain. The "Needs attention" rows end with Forget. A remote terminal also matches a second "Read-only" row whose end is "—".
- Impact: If read-only removes Forget, 2 remote terminals with one ID can never be cleared from this computer.
- Recommendation: List the actions of a remote card and say how its other reasons combine with "Read-only".

### Terms used in the rules have no definition
- Severity: Minor
- Scope: `prd.md#Table B`, `#FR-06`, `#Table C`
- Fact: "Bound ID" (verified or unconfirmed is implied only), "lost its shell", "the existing attempt mark" (the `resume.tried` label), "shell not ready", "restart grant" (the registry PRD defines grants but none for restart), and in Table B row 6 "another owner" for a terminal that has no conversation to compare with.
- Impact: A reader must open the code to decode the tables, and row 6 can be read as "any owner".
- Recommendation: Add these to "Terms used below" with the label names, and say "other than what" in row 6.

### The journal stores session IDs that the registry PRD keeps out of diagnostics
- Severity: Minor
- Scope: `prd.md#FR-17`, `#Constraints and dependencies`
- Fact: The journal in the registry store holds session IDs and the export shortens them. Registry NFR-03 says diagnostics of a rejected attempt or restart contain no provider IDs. The list of registry texts to change does not include it.
- Impact: The 2 PRDs can be approved with conflicting privacy rules for the same store.
- Recommendation: Say that the journal is not the diagnostics of registry NFR-03, or add that text to the list of changes.

### Import of existing labels ignores labels that already have a marker
- Severity: Minor
- Scope: `prd.md#FR-13`
- Fact: FR-13 says each existing label enters as unconfirmed (row 6). Hooks of this slice write markers also while session management is off, so at the first run with it on a label can fit row 1.
- Impact: An implementer may import verified bindings as unconfirmed, or see FR-01 and FR-13 disagree.
- Recommendation: Say that row 6 applies only to labels without a matching marker, or that the next pass raises them.

### Rollback leaves the Codex hook registered
- Severity: Minor
- Scope: `prd.md#FR-14`, `#US-05`, `#NFR-02`
- Fact: A rollback "needs no cleanup of labels". The new Codex hook stays in the user hooks file and, if it points into the mod folder like the other hooks, its script may no longer exist in the previous version.
- Impact: Codex may report a hook error at each conversation after a rollback.
- Recommendation: State the rollback step for the hook entry, or why none is needed.

End of report.
