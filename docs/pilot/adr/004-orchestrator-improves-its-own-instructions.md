# ADR 004 — The Orchestrator Improves Its Own Instructions

- **Status:** Accepted
- **Date:** 2027-01-01

## Context
The Orchestrator reads permanent rules from `ORCHESTRATOR.md` and `WORKER.md` of the workspace repository. A correction that the user made in one batch was lost in the next one, unless the user edited those files by hand.

Measured on 5 real Orchestrator sessions of 4 batches:

- The context at the end had 209,000 to 588,000 tokens, with no compaction.
- The user wrote 2 to 15 messages per session after the first prompt.
- The text of a conversation without the tool output had 33,000 to 86,000 tokens.
- The Orchestrators recorded 14 to 39 entries per batch in `decisions`.

## Decision
- The Orchestrator itself does the reflection. It logs corrections, errors, and obstacles in `learnings` of the Batch JSON while the batch runs, the same way as `decisions`.
- **Manual improvement** is always on, but only an explicit request to change the instructions changes the files. Every other correction goes to the log.
- **Self-improvement** is a switch per batch, off by default. The Orchestrator reads it after the final summary, so the user can change it until then. It asks 1 question per rule, and asks to continue after each 8 rules.
- The Orchestrator edits a temporary clone of the remote and asks for a PR or a direct push. It never merges the PR.
- A rule of the playbook is stronger than the rest of the brief, except the Mandatory Guardrails and the Narrow Escalation Boundary. Before, "always ask before…" lost against the fixed text "do not ask".
- A defect of Pilot gets no rule that works around it. The Orchestrator offers an issue in the public kit repository and shows the exact text first.

## Considered Options
- **A separate agent that reads the transcript:** Estimated at about 0.6 million cached tokens per batch, against 1.7 to 3.5 million for 6 more turns of the Orchestrator (6% to 16% of its session). Rejected for now: it needs a transcript reader per agent, a trigger, and a guard against a second run. It can use the same `learnings` later if the rules are weak.
- **A separate agent with Jev as a filter:** Rejected. Jev scores statements and does not write rules, the text already fits in 1 agent without a filter, and the conversation would go to an external service.
- **Only an instruction at the end of the brief, with no log:** Rejected. A batch can continue in another session, which then does not know the corrections of the first one.
- **A worktree through PowerMods Core:** Rejected for this edit. It opens a Herdr space and needs a layout that runs the core. A clone of the remote is up to date by definition and leaves the shared folder clean.

## Consequences
- `saveBatch` keeps `decisions` and `learnings` of the file, because only the agent writes them. Before, a save from memory could delete entries that the agent had just written.
- The Orchestrator judges its own work. The log with evidence and the approval of each rule limit that risk.
- A correction that the user makes in the tab of a worker counts only if the Orchestrator sees it on the screen.
- After a PR, the rule works for the next batches only when the user merges it.
- The learnings of a deleted batch no longer count as evidence.
