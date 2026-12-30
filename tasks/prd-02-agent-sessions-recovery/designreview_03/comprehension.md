# Goldfish comprehension — designreview_03

Target: D:\MyProjects\herdr-mods-agent-chat\tasks\prd-02-agent-sessions-recovery\prd.md

Cited files read: tasks/prd-01-agent-sessions-registry/prd.md, CONTEXT.md, agent-resume-app/README.md, agent-resume-app/mods/agent-resume/{scanner.js, resume.js, codex.js, main.js (cited lines via search)}, agent-chat-app/HANDOFF.md (Follow-up validation).

## Paraphrase

### What it proposes

Agent Resume records which provider conversation runs in each terminal, but for Codex it guesses by folder and start time, and the "last session" command can reopen someone else's work. The goal is that a wrong session is never written or resumed, while a missing one is acceptable. Discovery marks each binding verified or unconfirmed by the evidence behind it, infers only when one session and one terminal fit, and otherwise leaves the terminal waiting with a reason and a one-step choice (screen read of `/status`, candidate list, Confirm, Not this session). The scanner moves into the PowerMods Core daemon when session management is on and stays in the Agent Resume block otherwise; each computer binds only its own terminals.

### How the current system works, according to the artifacts

Hooks (Claude Code, Antigravity) and a plugin (OpenCode) write `resume.*` labels on the terminal. Codex hooks cannot know their terminal, so Agent Resume reads the first line of recent session files and gives a terminal the newest interactive session of its folder that no other terminal holds; claimed IDs are remembered in memory for 2 days. After a reboot the terminal has a new shell with a different pid, and Agent Resume types the resume command, or the "last session" command when it has no ID and the folder has one agent of that kind. `resume.hold` stops the automatic restart, and nine other kit mods read the labels.

## Findings

### A terminal without an ID cannot be a claimant after a reboot, but must be bound then
- Severity: Blocker
- Scope: `prd.md#Terms used below` (Claimant), FR-03, FR-04, FR-06 (2), US-02
- Fact: A claimant is a Codex terminal whose "agent runs". FR-04 binds only when the terminal "is its only claimant". FR-06 (2) says that a Codex terminal without an ID "is first bound by FR-04 and then restarts", which happens when the terminal lost its shell and no agent runs. FR-03 also measures from "the start of the agent of that terminal" and does not say which start applies after that agent is gone.
- Impact: One implementer never binds at restart, so US-02 "single-candidate terminals restart" cannot happen. Another ignores "agent runs", and then 2 lost terminals (each not counted as a claimant) can both receive the same session, or a session that started after the reboot is taken. This breaks OBJ-01.
- Recommendation: State how candidates and claimants are computed for a terminal whose agent does not run: whether it counts as a claimant, which start limit applies (old agent start or terminal creation), and whether an end limit (the loss of the shell) excludes later sessions.

### "Waiting terminal" includes the terminals that FR-05 allows to get "last session"
- Severity: Blocker
- Scope: `prd.md#Terms used below` (Waiting terminal), FR-05, FR-06 (3)(4), FR-16
- Fact: A waiting terminal is one "for which discovery binds nothing now". FR-05 and FR-16 say a waiting terminal never gets the "last session" command. FR-05 and FR-06 (3) also allow that command for Claude Code, Antigravity and OpenCode "without their hook" and without an ID. Discovery binds nothing for such a terminal, and FR-16 lists "the hook is not installed" and "the agent runs and its hook does not report" as causes of waiting.
- Impact: By the definition and FR-16 the allowance of FR-05 never applies, and the setting "Auto resume the last session" does nothing. By FR-05 and FR-06 (3) it does apply. The restart rule cannot be implemented without a choice between them.
- Recommendation: Say whether an eligible hookless terminal is a waiting terminal. If it is not, exclude it in the definition and restrict the two hook causes of FR-16 to the terminals that fail the conditions of FR-05.

### Waiting Claude Code, Antigravity and OpenCode terminals have no choice to make
- Severity: Major
- Scope: `prd.md` FR-05, FR-07, FR-09, FR-16, User experience, Out of scope
- Fact: FR-05 says Resume on a waiting terminal opens the choice of FR-07, and User experience says a waiting terminal shows `choose a session` and `Choose session`. FR-07 offers `Choose session` for Codex terminals, and Out of scope excludes candidate discovery for the other providers without a hook. Yet any provider can reach "needs a choice" (a refusal through `Not this session` on an unconfirmed binding, or 2 terminals with the same ID), and that state ends only by choice, `Confirm` or verified evidence.
- Impact: The implementer can show an empty choice view or a button that does nothing, and the person has no stated next step for a refused Claude Code binding.
- Recommendation: State, for each provider other than Codex, what the card shows and offers in each waiting state, what Resume does, and which action ends the state.

### Evidence classes in FR-01 do not match their definitions
- Severity: Major
- Scope: `prd.md#Terms used below` (Evidence class), FR-01; registry PRD, "Verified has one meaning"
- Fact: Class (c) is "the person confirmed the binding among the candidates", class (b) is "the provider reported the ID from inside that execution", with the terminal identity. FR-01 gives class (c) to an ID in a command that the person typed or that Continue of Session Hub started (no candidates, no confirmation, and Continue fits class (a), "the kit started or resumed"). It gives class (b) to a session file that the agent process holds open, which is an observation by the scanner and not a provider report.
- Impact: A registry built from the slice 01 definitions can reject or downgrade these reports, or slice 02 sends a class that means something else in the journal.
- Recommendation: Widen the definitions of (b) and (c) here and say that the registry PRD must take them, or map these 2 observations to classes whose definitions cover them.

### `resume.state` cannot keep the evidence class
- Severity: Major
- Scope: `prd.md` FR-02 (last sentence), FR-10, FR-14
- Fact: FR-02 says the class of a scanner binding "is kept in `resume.state`". FR-10 says `resume.state` has 2 states, `verified` and `unconfirmed`, plus the ID. "Class" is defined as (a), (b) or (c). With session management off there is no registry and no journal.
- Impact: One implementer puts a, b or c in the label and breaks the 2-state contract that slice 03 readers get; another drops the class, and after session management turns on the import has no class to report.
- Recommendation: Say whether the label keeps only verified/unconfirmed, and if the class must survive without the registry, where it is kept.

### Where refusals live and when they end is unclear
- Severity: Major
- Scope: `prd.md` FR-07, FR-09, FR-14, FR-17, Constraints (second and third items)
- Fact: FR-14 says refusals and waiting states "are kept in labels of the terminal in both modes". FR-17 and Constraints say the refusals are a record that "the registry store keeps". No text says which copy wins, or what Forget, an exit of the agent, another agent in the same terminal or a closed terminal do to a refusal. Today those paths remove all `resume.*` labels (README, "Forget").
- Impact: The two copies can diverge, or a Forget or agent change erases the refusal and the inference picks the refused session again (US-03).
- Recommendation: Name the authoritative copy, the role of the other one, and the events that remove a refusal or a waiting state.

### No rule tells "hook not installed" from "hook does not report"
- Severity: Minor
- Scope: `prd.md` FR-16, Out of scope (third item)
- Fact: Both are separate causes with their own card text and next step. No text says how the scanner detects either one, or how long it waits (Antigravity reports only at the first prompt).
- Impact: The implementer invents a heuristic, and the card can tell the person to install a hook that is installed.
- Recommendation: State the detection rule, or merge the two causes into one text.

### "Host" has a different meaning in the registry PRD
- Severity: Minor
- Scope: `prd.md#Terms used below` (Scanner, Host); registry PRD, terms (Host)
- Fact: Here the host is "the process that runs the scanner". In the registry PRD, on which this slice depends, "Host" is the machine that a machine name pointed to.
- Impact: In the journal fields and in the TechSpec, "host" can be read as the machine or as the process.
- Recommendation: Use a different term here, for example "scanner process".

End of report.
