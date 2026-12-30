# Context snapshot — 01-agent-sessions-registry

> Hints for the next session, not an authority: artifacts, manifests, handoffs, reports, and code win on conflict. Protocol: the `sdd-snapshot` skill.

## Header

- status: superseded
- generated: 2026-12-29
- stage: planning
- stage_source: workflow.md
- covers_through: designreview_03 ACCEPTED WITH PENDING ITEMS (DEC-15, DEC-16); the entries below predate that resolution
- authored_code: yes
- git_head: e89ba90
- worktree: 34 status entries: agent-chat-app, agent-resume-app, agent-wall-app, dock-app, kanban-app, mods-hub-app, tasks (all older than this planning phase, except tasks)
- next_step: sdd-review-design — 01-agent-sessions-registry, designreview_03, step 6 (resolution gate), then step 7 (accept or return only)
- other_eligible: —
- superseded_by: tasks/prd-02-agent-sessions-recovery/context-snapshot.md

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

- Why next: The extra product round (DEC-14) ran with 2 fresh Goldfish. It is not clean: 15 findings (9 Major, 6 Minor). Each has a category and an exact edit. The owner has not answered the resolution gate.
- Read first: checkpoint.json, then designreview_03/designreview.md sections Findings and Proposed edits. Read prd.md only to apply approved edits.
- Known change points: prd.md sections Problem and context, Functional requirements (intro, FR-02, FR-03, FR-10, FR-12, FR-13), Constraints and dependencies, Discarded alternatives.
- Applicable entries: D-01, D-11, D-12, D-13, D-18, L-02, L-03, O-13, O-14.
- Watch out: Planning only. No implementation, commit, push, setup bump or installation is authorized. Do not start a fourth review round in this cycle.

## Decisions

- [D-01] (when: now) The owner selected monitored EGM for every slice. — src: workflow.md#Human decisions; until: owner changes process
- [D-02] (when: on-select: HIL 1; slices) Five slices in dependency order 01 to 05; the joint HIL 1 presents all 5 PRDs. — src: workflow.md#Approved scope; until: joint HIL 1 decided
- [D-11] (when: now) PowerMods Core owns the canonical registry. Agent Resume discovers and recovers. Agent Chat handles providers and UI. — src: workflow.md#Human decisions; until: owner revises scope
- [D-12] (when: now) Only the existing Core daemon reads and writes registry SQLite. Provider transcripts and Structured messages stay separate. — src: workflow.md#Human decisions; until: owner revises scope
- [D-13] (when: now) Disable management before disabling the daemon. Custom layouts require the Core block. — src: workflow.md#Human decisions; until: owner revises scope
- [D-18] (when: now) The coordinator runs from D:/MyProjects/herdr-mods (beta) because the SDD skills exist only there. Write by absolute path inside D:/MyProjects/herdr-mods-agent-chat only. — src: workflow.md#Recovery events; until: skills exist in the feature worktree

## Learnings

- [L-01] (when: on-select: registry) Two agents in one folder previously shared a mistaken session ID after handoff. Preserve this regression case. — src: agent-chat-app/HANDOFF.md#Follow-up validation on Windows; until: regression covered
- [L-02] (when: on-run: Goldfish; delegated reviewer; explorer) A subagent starts in D:/MyProjects/herdr-mods. Its instruction must say that relative paths resolve against the workspace, or it reads the beta checkout. Record this in the report limitations. — src: designreview_03/designreview.md#Limitations; until: D-18 expires
- [L-03] (when: now) AskUserQuestion works in Claude Code and the owner's global rule requires it. The numbered-text fallback of DEC-03 is for a client without a visible question tool. — src: workflow.md#Human decisions; until: owner changes process
- [L-04] (when: on-select: DR03-08; FR-12) DR03-08 is churn against the DR02-01 fix that the owner chose in DEC-13. The proposal keeps the global block and records its reason; narrowing it is the alternative. — src: designreview_03/designreview.md#Proposed edits; until: resolution recorded

## Code map

- [M-01] (when: on-select: registry) Existing persistence and handoff entry points are listed in the brief. — src: brief.md#First technical proposal; until: proposal revised
- [M-02] (when: on-select: DR03-05; DR03-03; DR03-09; DR03-15) Evidence checked at e89ba90: agent-resume-app/README.md:106–112 (Codex hooks cannot know the terminal), powermods-core-app/README.md:100 (remote machines bypass the helper; the daemon exits when idle), CONTEXT.md:30–40 (Agent Session, Handoff), tab-namer-app/mods/tab-namer/kit.json (person-given tab name). — src: —; until: those files change

## Open threads

- [O-13] (when: now) Resolution gate of designreview_03 awaits the owner: 6 ESCALATE (DR03-02 management default and surfaces, 03 registry per desktop, 04 evidence classes, 05 Codex confirmation by the person, 07 undetectable old windows, 08 global block) and 9 FIX. Then the cap question offers only accept with pending items or return to drafting. — src: designreview_03/designreview.md#Findings; until: resolution and final state recorded
- [O-14] (when: on-select: HIL 1) The folders of slices 02 to 05 hold only checkpoint.json and workflow.md. Each needs its Elephant Phase, PRD and product review before the joint HIL 1. — src: workflow.md#Next step; until: the 4 sibling PRDs are written
