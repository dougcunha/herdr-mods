# Context snapshot — 03-agent-sessions-execution

> Hints for the next session, not an authority: artifacts, manifests, handoffs, reports, and code win on conflict. Protocol: the `sdd-snapshot` skill.

## Header

- status: active
- generated: 2026-12-29
- stage: planning
- stage_source: workflow.md
- covers_through: slice 02 — prd.md redrafted on a hook-only basis and reviewed; designreview_06 ACCEPTED WITH PENDING ITEMS (slice 02 DEC-20); slice 01 PRD has 4 texts to change (slice 01 REC-02)
- authored_code: yes
- git_head: e89ba90
- worktree: 34 status entries: agent-chat-app, agent-resume-app, agent-wall-app, dock-app, kanban-app, mods-hub-app, tasks (all older than this planning phase, except tasks)
- next_step: sdd-explore-concept — 03-agent-sessions-execution (Elephant Phase, phase concept), under sdd-orchestrate-prds
- other_eligible: sdd-create-prd --update — 01-agent-sessions-registry (the 4 texts of REC-02), before the joint HIL 1
- superseded_by: —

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

- Why next: Slices 01 and 02 have reviewed PRDs, both accepted with pending items. Slice 03 is next in dependency order. The joint HIL 1 needs the PRDs of slices 03 to 05 and the update of PRD 01.
- Read first: tasks/prd-03-agent-sessions-execution/checkpoint.json and workflow.md, then the sdd-explore-concept skill. From slice 02, read prd.md sections Problem and context, Table A, Table B and Constraints and dependencies. From slice 01, read prd.md FR-08 to FR-13.
- Known change points: agent-chat-app/mods/agent-chat/main.js:192,221–229 (process control of a transfer), agent-chat-app/mods/agent-chat/handoff.js:19–48 and binding.js:3–13 (readers of the session label), session-hub-app/mods/session-hub/continue.js:12–46.
- Applicable entries: D-01, D-02, D-11, D-18, D-22, L-02, L-03, L-05, L-06, L-07, L-08, O-14, O-15, O-20, O-21.
- Watch out: Planning only. No implementation, commit, push, setup bump or installation is authorized. Before the interview, list the facts about external tools that the design of slice 03 rests on and test the ones that a short experiment settles (L-07).

## Decisions

- [D-01] (when: now) The owner selected monitored EGM for every slice. — src: workflow.md#Human decisions; until: owner changes process
- [D-02] (when: on-select: HIL 1; slices) Five slices in dependency order 01 to 05; the joint HIL 1 presents all 5 PRDs. — src: workflow.md#Approved scope; until: joint HIL 1 decided
- [D-11] (when: now) PowerMods Core owns the registry, only its daemon touches registry SQLite, and management needs the daemon and a mounted Core block. Agent Resume owns discovery and recovery. — src: ../prd-01-agent-sessions-registry/workflow.md#Human decisions; until: owner revises scope
- [D-18] (when: now) The coordinator runs from D:/MyProjects/herdr-mods (beta) because the SDD skills exist only there. Write by absolute path inside D:/MyProjects/herdr-mods-agent-chat only. — src: ../prd-01-agent-sessions-registry/workflow.md#Recovery events; until: skills exist in the feature worktree
- [D-22] (when: now) What slice 02 gives slice 03: a binding is verified only when a hook reported it (session label plus a source marker for the same ID); an unconfirmed binding has no marker; Agent Resume takes no ID from a command, types no "last session" command and adds no confirmation by the person, which a later slice can ask for at its action; the Resume button needs a registry grant; slice 03 owns the list of label readers that start actions (Agent Chat, Agent Wall, Handoff) and one shared helper. — src: ../prd-02-agent-sessions-recovery/prd.md#Constraints and dependencies; until: brief of slice 03 approved

## Learnings

- [L-02] (when: on-run: Goldfish; delegated reviewer; explorer) A subagent starts in D:/MyProjects/herdr-mods. Its instruction must say that relative paths resolve against the workspace, or it reads the beta checkout. Record this in the report limitations. — src: ../prd-01-agent-sessions-registry/designreview_03/designreview.md#Limitations; until: D-18 expires
- [L-03] (when: now) AskUserQuestion works in Claude Code and the owner's global rule requires it. Do not mark an option "(Recommended)" at a HIL gate: Autopick would answer for the owner. — src: —; until: owner changes process
- [L-05] (when: on-select: PRD draft; review) Review rounds find project terms without a definition, rules without a named actor and rules in prose inside table cells. Define terms and actors in the first draft, state each rule as a table, and give each scenario its expected result. — src: ../prd-02-agent-sessions-recovery/prd.md#Functional requirements; until: PRD 05 reviewed
- [L-06] (when: on-select: brief; lenses; architecture) Check the facts behind each option (who writes a label, what a CLI really returns) before the options go to the owner. — src: ../prd-02-agent-sessions-recovery/brief.md#Lens analysis; until: brief of slice 05 approved
- [L-07] (when: now) A README claim about Codex was false and a whole design rested on it. The first PRD 02 took 3 review rounds with 10 Blockers before a 15-minute test removed its premise. List and test the load-bearing external facts before the interview. — src: ../prd-02-agent-sessions-recovery/workflow.md#Checked facts; until: brief of slice 05 approved
- [L-08] (when: on-select: resolution; proposed edit) When a round changes whole tables, give the owner one full proposed text (prd.proposed.md) plus a per-item map, and build it from the current PRD with a checked edit list. Do not write into the redraft a mechanism that no test supports. — src: ../prd-02-agent-sessions-recovery/designreview_06/designreview.md#Findings; until: PRD 05 reviewed

## Code map

- [M-02] (when: on-select: Codex; hook; evidence) Facts tested on 2026-12-29 with Codex 0.180.0 on Windows: a SessionStart hook gets the HC_TERMINAL_ID and session ID of its own terminal at the first prompt of each conversation (new, /new, resume), with the shared daemon on or off; `/status` shows the ID on its third tab. — src: ../prd-02-agent-sessions-recovery/workflow.md#Checked facts; until: Codex version changes
- [M-03] (when: on-run: codex test; hc) To test Codex: a scratch folder with .codex/hooks.json and `--dangerously-bypass-hook-trust`; type with `hc keys` (hc send adds an origin tag and Git Bash converts a leading slash); remove the trust entry that Codex adds to ~/.codex/config.toml (keep a copy before the test). — src: —; until: slice 05 TechSpec written

## Open threads

- [O-14] (when: now) The folders of slices 03 to 05 hold only checkpoint.json and workflow.md. Each needs its Elephant Phase, PRD and product review before the joint HIL 1. — src: workflow.md#Next step; until: the 3 sibling PRDs are written
- [O-15] (when: on-select: HIL 1) PRD 01 and PRD 02 were accepted with pending items: edits without an independent re-audit. Present them at the joint HIL 1. — src: ../prd-02-agent-sessions-recovery/designreview_06/designreview.md#Accepted pending items; until: joint HIL 1 decided
- [O-20] (when: now) PRD 01 has 4 texts to change before the joint HIL 1 (Codex hook fact, Resume button in FR-08, hook evidence of the last run for a restart grant, default of session management without the daemon prerequisites). They are material: sdd-create-prd with an update, then a product review. — src: ../prd-01-agent-sessions-registry/workflow.md#Recovery events; until: PRD 01 updated and reviewed
- [O-21] (when: on-select: A1; TechSpec of slice 02) Not tested yet for slice 02: a Codex hook in the user hooks file, the trust prompt of Codex, /clear, macOS, Linux, a remote machine, a Codex older than 0.180.0, and how a hook knows that its terminal has a parent. — src: ../prd-02-agent-sessions-recovery/prd.md#Assumptions and sources; until: slice 02 TechSpec written
