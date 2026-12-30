# Lens ux-ergonomics — concept_01

## Findings

### "Waits for the person" still types `resume --last` under the current setting
- Severity: Blocker
- Challenge: With 2 or more candidates the scanner binds nothing (brief step 4), and BD-06 says that the terminal waits for the person. The current code types the "last" command for a terminal with no ID when `autoLast` is on (default) and the folder has one agent of that kind (`agent-resume-app/mods/agent-resume/main.js:39-47`, `resume.js:151`). One Codex terminal in a folder with 2 or more unowned sessions (BD-06, a session started outside Herdr) then gets `codex resume --last` with no click, possibly the wrong session. The panel also offers a Resume button that does the same, and its footer tells the person that this is normal (`panel.js:119`). The brief gives no rule that tells "no candidates" from "several candidates".
- Alternative or requirement: State that a terminal with 2 or more candidates, with a refused session, or with unreadable candidates never gets `last`, neither automatically nor from Resume. Resume opens the candidate choice. Define what the settings "Auto resume the last session" and "Agents without a hook" mean after this change, and change their hint texts (`panel.js:94-97`).

### The confirmation has no defined surface or reachable entry point
- Severity: Major
- Challenge: BD-07 puts the confirmation "at the action that needs it (transfer, stop, delete, resume)". Transfer, stop and delete are not in Agent Resume. Step 7 says that "the block" sends `/status` and that "the action shows the candidates", but the brief does not say which mod draws the list, how another mod asks for it, or what occurs when the Agent Resume block is not in a shown layout or the mod is off. The panel "does not interrupt", so for this slice the only action that exists is Resume. The status bar indicator counts only sessions without a known ID (`main.js:175,201`) and does not count the new state.
- Alternative or requirement: Define one confirmation view (candidates, "none of these", cancel) that this slice owns, its entry from the panel card (for example `Choose session`), and the contract that later slices call. Make the indicator and its tooltip count "needs a choice" apart from the normal session count.

### The screen read types into the person's terminal, and its empty-composer guard does not exist
- Severity: Major
- Challenge: Step 7 says that the draft detector exists (`reply.js:84`). `codexDraft` returns the composer text, and an empty Codex composer shows placeholder text ("Ask Codex to do anything", `agent-chat-app/tests/delivery.test.mjs:127`), so the function returns that text and not an empty string. It returns null for a picker or an unknown footer. The guard either always fails, or a list of placeholder texts must be kept for each Codex version. Also, the person clicks Delete or Transfer in one place and `/status` appears in a terminal that can be hidden or in use. A keypress between the check and the send joins the typed text, and `hc send` can wait up to 60 s while the terminal holds unsent text (`reply.js:3`).
- Alternative or requirement: Validate A-01 and the empty-composer detection before this path enters the PRD. Show a progress state that names the terminal ("Reading the session from <place>...") with Cancel and a short time limit. When the read fails, say why in one line and then show the candidates. Consider an explicit button ("Read from screen") in place of typing as a side effect of another action. If detection is not reliable, ship confirmation by the person only.

### `Not this session` can bind the next wrong session and has no undo
- Severity: Major
- Challenge: BD-11 says that the action removes the binding and shows the other candidates. With exactly 1 other candidate, step 4 and BD-06 bind it as inferred and can restart it with no click, so the person rejects one guess and gets another one typed into the shell. A mistaken click records a permanent refusal and no path reverses it. On the card, it sits beside `Forget` as a third small button (`panel.js:226-235`, 11.5 px text), and the two labels do not tell the person how they differ. The brief also does not say what the action does while the agent runs, or whether a verified binding has it.
- Alternative or requirement: After a refusal, the terminal waits for an explicit choice, with no automatic inference or restart. Give an undo, or let "none of these" and the candidate list include the refused session, marked as refused. Show the action only for unconfirmed bindings, away from `Forget`, with a tooltip that gives its result.

### An automatic restart of a guess looks the same as a safe restart
- Severity: Major
- Challenge: BD-06 keeps the zero-click restart of an inferred binding and accepts that the inference can be wrong. The toast says "Codex session resumed" with level `success` (`main.js:111-115`). `unconfirmed` shows only in the panel (BD-07), and the 11 readers show the inferred ID as fact (BD-17). The person has no signal to check the conversation before the next prompt goes into it.
- Alternative or requirement: When a restart used an inferred ID, the toast says so, names the terminal and the first line of the first message, and tells the person to open the panel to correct it. The card gets a `Confirm` action beside `Not this session`, so the person can clear the state without a destructive action.

### No message tells why there is no candidate or why the restart did not run
- Severity: Major
- Challenge: The brief adds several causes of waiting: remote machine offline or without Node 22.5 (BD-09, "Consequences"), unreadable import source that suspends every restart (BD-05), a session with another owner (step 3), a refused grant (step 6), and the daemon off. Each one ends in an empty list or a terminal that does not move. The panel has one failure text for all button errors: "The command did not run. Is a shell open in that terminal?" (`panel.js:57`), which is false for these causes.
- Alternative or requirement: List the causes in the PRD, each with a card text and a next step (for example "Node 22.5 or newer is not on <machine>", "<machine> is offline, Retry", "This session is open in <place>, Go to terminal"). Show a global suspension (BD-05) as a banner in the panel and in the indicator, not on each card only. Say when the data is stale because the daemon is off.

### The candidate fields may not separate the sessions
- Severity: Minor
- Challenge: BD-12 shows start time, branch and first message. Sessions from the same kind of task often start with the same first line (a slash command or a pasted template), and after `/new` the person recognizes the recent work, not the first prompt. The header read returns no branch today (`headers.js:19-20`). The panel is a 480 px popup, popups size to their content, and Esc closes them before the mod sees the key (repository `AGENTS.md`, runtime traps).
- Alternative or requirement: Add the last activity time and, if the read is bounded, the last message of the person. Keep the visible terminal reachable from the list ("Go to terminal"). Give the list a fixed height with scroll, its own Back control, and define the fallback text for an empty first line.

### State words are internal and mix two different axes
- Severity: Minor
- Challenge: The brief uses inferred, provisional, verified and unconfirmed. The card already has a run state (`active`, `waiting for resume`, `resume failed`, `stopped`; `panel.js:14-19`) with a colored dot. "Waiting" will then mean both "waiting for resume" and "waiting for the person".
- Alternative or requirement: Use one user word for the identity state (`unconfirmed`), written as text and not by color only, apart from the run state. Use a different phrase for the choice state (for example `choose a session`). Put these terms in the README.

End of report.
