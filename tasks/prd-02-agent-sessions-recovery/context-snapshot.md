# Context snapshot — 02-agent-sessions-recovery

> Hints for the next session, not an authority: artifacts, manifests, handoffs, reports, and code win on conflict. Protocol: the `sdd-snapshot` skill.

## Header

- status: superseded
- generated: 2026-12-29
- stage: planning
- stage_source: workflow.md
- covers_through: slice 02 — brief approved (DEC-08); first PRD reviewed in 3 rounds and accepted (DEC-12), then superseded: FACT-01 and FACT-02 show that a Codex hook reports its own terminal and session; prd.md redrafted without inference (DEC-15) and with the scanner in the Agent Resume block (DEC-16)
- authored_code: yes
- git_head: e89ba90
- worktree: 34 status entries: agent-chat-app, agent-resume-app, agent-wall-app, dock-app, kanban-app, mods-hub-app, tasks (all older than this planning phase, except tasks)
- next_step: sdd-review-design — 02-agent-sessions-recovery, designreview_04, new cycle round 1 of 2 (2 lenses dispatched)
- other_eligible: —
- superseded_by: tasks/prd-03-agent-sessions-execution/context-snapshot.md

## Load map

| Tier | Load when |
| --- | --- |
| `now` | Session start: header, next step brief, open threads waiting on the user |
| `on-select` | Chosen unit matches a trigger: task or finding ID, affected file, or traceability ID |
| `on-edit` | About to edit or create a path matching a trigger |
| `on-run` | About to run a matching command, or it just failed |
| `on-demand` | A gist is not enough: follow its `src:` pointer, that section only |

Review and QA sessions load only the header, next step brief, `Open threads`, and `on-run` entries.

Entry shape: `- [ID] (when: tier: trigger; trigger) gist — src: path#section; until: condition`

## Next step brief

- Why next: The redrafted PRD 02 needs its product review. The joint HIL 1 needs the PRDs of slices 02 to 05.
- Read first: tasks/prd-02-agent-sessions-recovery/checkpoint.json, then workflow.md sections Human decisions (DEC-15, DEC-16) and Checked facts, then designreview_04/designreview.md. Read prd.md only to apply approved edits.
- Known change points: agent-resume-app/mods/agent-resume/codex.js:64–99 (folder and time match), agent-resume-app/mods/agent-resume/scanner.js (claim memory, changed in the worktree), session-hub-app/mods/session-hub/continue.js:12–46.
- Applicable entries: D-01, D-02, D-11, D-18, D-21, L-02, L-03, L-05, L-06, L-07, O-14, O-15, O-20.
- Watch out: Planning only. No implementation, commit, push, setup bump or installation is authorized. Slice 01 is not approved: HIL 1 is joint.

## Decisions

- [D-01] (when: now) The owner selected monitored EGM for every slice. — src: workflow.md#Human decisions; until: owner changes process
- [D-02] (when: on-select: HIL 1; slices) Five slices in dependency order 01 to 05; the joint HIL 1 presents all 5 PRDs. — src: workflow.md#Approved scope; until: joint HIL 1 decided
- [D-11] (when: now) PowerMods Core owns the registry, only its daemon touches registry SQLite, and management needs the daemon and a mounted Core block. Agent Resume owns discovery and recovery. — src: ../prd-01-agent-sessions-registry/workflow.md#Human decisions; until: owner revises scope
- [D-18] (when: now) The coordinator runs from D:/MyProjects/herdr-mods (beta) because the SDD skills exist only there. Write by absolute path inside D:/MyProjects/herdr-mods-agent-chat only. — src: ../prd-01-agent-sessions-registry/workflow.md#Recovery events; until: skills exist in the feature worktree
- [D-21] (when: now) PRD 02 in one line: Codex gets a session start hook; no inference, no candidates, no screen read, no refusals; hooks write a source marker and report only from inside their terminal; a bound ID restarts, verified or unconfirmed; Codex without an ID never gets `last`; one scanner in the Agent Resume block; resume.state label; journal of 2,000 entries and 30 days. The approved brief is overridden where DEC-15 and DEC-16 say so. — src: workflow.md#Human decisions; until: PRD 02 approved at HIL 1

## Learnings

- [L-01] (when: on-select: registry; recovery) Two agents in one folder previously shared a mistaken session ID after a transfer. Preserve this regression case. — src: agent-chat-app/HANDOFF.md#Follow-up validation on Windows; until: regression covered
- [L-02] (when: on-run: Goldfish; delegated reviewer; explorer) A subagent starts in D:/MyProjects/herdr-mods. Its instruction must say that relative paths resolve against the workspace, or it reads the beta checkout. Record this in the report limitations. — src: ../prd-01-agent-sessions-registry/designreview_03/designreview.md#Limitations; until: D-18 expires
- [L-03] (when: now) AskUserQuestion works in Claude Code and the owner's global rule requires it. The numbered-text fallback of DEC-03 is for a client without a visible question tool. — src: workflow.md#Human decisions; until: owner changes process
- [L-05] (when: on-select: PRD draft; review) Three product rounds on PRD 01 found 5, 4 and 15 items. Most were project terms without a definition and rules without a named actor. Define terms, the acting component and the delivered surfaces in the first draft of each sibling PRD, and use "transfer", not "handoff" (CONTEXT.md). — src: ../prd-01-agent-sessions-registry/designreview_03/designreview.md#Findings; until: PRD 05 reviewed
- [L-06] (when: on-select: brief; lenses; architecture) In slice 02 the lenses reopened 2 of the 3 architecture choices and one product decision that rested on a false premise (pid equality). Check the facts behind each option (who writes a label, what a CLI really returns) before the options go to the owner. — src: brief.md#Lens analysis; until: brief of slice 05 approved
- [L-07] (when: on-select: brief; concept; slice 03; slice 04; slice 05) A README claim about Codex was false and the whole inference design rested on it. Before the interview of a slice, list the facts about external tools that the design rests on and test the ones that a short experiment settles. — src: workflow.md#Checked facts; until: brief of slice 05 approved

## Code map

- [M-02] (when: on-select: Codex; evidence; remote) Evidence checked at e89ba90: agent-resume-app/README.md:106–112 (Codex hooks cannot know the terminal), powermods-core-app/README.md:100 (remote machines bypass the helper), CONTEXT.md:30–40 (Agent Session, Handoff). — src: —; until: those files change

## Open threads

- [O-18] (when: on-select: review; redraft) The first PRD 02 had Blockers in every round (5, 3, 2), all in the inference rules. Those rules are gone. State any remaining rule as a table, as Tables A, B and C do. — src: designreview_03/designreview.md#Limitations; until: PRD 02 review closed
- [O-19] (when: on-run: codex test; hc) To test Codex: use a scratch folder with .codex/hooks.json and `--dangerously-bypass-hook-trust`, type with `hc keys` (hc send adds a tag and Git Bash converts a leading slash), and remove the trust entry that Codex adds to ~/.codex/config.toml. Not tested yet: a hook in the user hooks file, /clear, macOS, Linux, a remote machine, older Codex. — src: workflow.md#Checked facts; until: slice 02 TechSpec written
- [O-20] (when: on-select: HIL 1; slice 01) Two texts of PRD 01 must change before the joint HIL 1: its FR-02 says that Codex hooks cannot know the terminal (false, FACT-01), and its class (c) wording must cover Confirm and a command that names the ID. — src: prd.md#Constraints and dependencies; until: PRD 01 corrected
- [O-14] (when: now) The folders of slices 02 to 05 hold only checkpoint.json and workflow.md. Each needs its Elephant Phase, PRD and product review before the joint HIL 1. — src: workflow.md#Next step; until: the 4 sibling PRDs are written
- [O-15] (when: on-select: HIL 1) PRD 01 was accepted with pending items: 15 edits without an independent re-audit, 6 of them owner decisions. Present them at the joint HIL 1. — src: ../prd-01-agent-sessions-registry/designreview_03/designreview.md#Accepted pending items; until: joint HIL 1 decided
