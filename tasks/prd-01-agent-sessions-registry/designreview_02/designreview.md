# Design review — 01-agent-sessions-registry — designreview_02

- Scope: product
- Target: tasks/prd-01-agent-sessions-registry/prd.md
- Round: 2 of 2. Previous round: designreview_01
- Base: HEAD e89ba901fed5bcebb32ef045d18cc6a1a6a24b4a
- Target artifacts: prd.md sha256 05e05119b34f7072248b477e422c3d18fcc34dceccb95cc324f79ebb28ebf3e8
- Clean round: no. Consecutive clean rounds: 0
- Resolution applied: yes
- State: IN PROGRESS

## Git status --porcelain

~~~text
 M agent-resume-app/mods/agent-resume/main.js
 M agent-resume-app/mods/agent-resume/scanner.js
 M agent-resume-app/tests/resume.test.mjs
 M agent-wall-app/README.md
 M agent-wall-app/RECIPE.md
 M agent-wall-app/layouts/agent-wall.json
 M agent-wall-app/mods/agent-wall/kit.json
 M agent-wall-app/mods/agent-wall/main.js
 M agent-wall-app/mods/agent-wall/target.js
 M agent-wall-app/preview-src.png
 M agent-wall-app/preview.png
 M agent-wall-app/tests/target.test.mjs
 M dock-app/README.md
 M dock-app/layouts/main-dock.json
 M dock-app/preview-src.png
 M dock-app/preview.png
 M kanban-app/README.md
 M kanban-app/RECIPE.md
 M kanban-app/layouts/kanban.json
 M kanban-app/mods/kanban/kit.json
 M kanban-app/mods/kanban/main.js
 M kanban-app/preview-src.png
 M kanban-app/preview.json
 M kanban-app/preview.png
 M mods-hub-app/mods/mods-hub/icons.js
 M tasks/triage-log.jsonl
?? agent-chat-app/
?? agent-wall-app/mods/agent-wall/view-switch.js
?? mods-hub-app/mods/mods-hub/icons/chat.svg
?? tasks/prd-01-agent-sessions-registry/
?? tasks/prd-02-agent-sessions-recovery/
?? tasks/prd-03-agent-sessions-execution/
?? tasks/prd-04-agent-sessions-navigation/
?? tasks/prd-05-agent-sessions-chat/
~~~

## Lenses

| Lens | State | File | Blocker | Major | Minor |
| --- | --- | --- | ---: | ---: | ---: |
| comprehension | completed | [Report](comprehension.md) | 0 | 2 | 1 |
| zoom-out | completed | [Report](zoom-out.md) | 0 | 1 | 0 |

## Comprehension paraphrase

## What it proposes

People can accidentally return to the wrong conversation when two agents share a folder. A registry accessed through PowerMods Core would give each conversation a durable identity, track its execution owner and authorize competing actions across windows. Two clients would exercise the rules for import, handoff, restart and deletion before later slices connect discovery, execution and navigation.

## How the current system works, according to the artifacts

Agent Resume associates terminal activity with candidate provider sessions using folder and time. Its in-memory record of previously claimed Codex IDs protects against reassignment for two days. Agent Chat retains Structured history separately, and Session Hub can launch a provider session independently. Core already offers a local helper for context probes, which users can disable.

Comparison with the intent: matches. The reader identified the incident, existing mitigation, registry responsibilities and the boundary between two-client exercises and live integration. None of DR01-01 through DR01-05 reopened. The new cases require clarification without reverting those changes. No churn.

## Findings

| ID | Lens | Severity | Scope in prd.md | Fact | Status | Category | Justification | Proposed edit | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DR02-01 | comprehension | Major | FR-06, FR-12, FR-13 | Incomplete import has no defined readiness outcome. | new | ESCALATE | The decision determines whether a verified terminal can transfer when another expected source is unreadable. | Append to FR-12: While an expected source is unreadable, show available history as incomplete and allow inspection and retry only. Existing agents remain usable. Issue no registry grants, including transfers or removal, even for two verified terminal records when the expected Structured store is unreadable. Restore normal eligibility after retry accounts for every expected input and reconciles pending ownership. Isolated ambiguous records remain individually blocked. An absent optional installation does not trigger this restriction. | Applied under DEC-13 |
| DR02-02 | zoom-out | Major | FR-02, FR-10, FR-11 | An inactive imported chat without a provider ID may be impossible to remove. | new | ESCALATE | Scope local cleanup independently of authority over an inferred provider session. | Append to FR-02: For a Structured chat that never acquired a provider ID, verified local identity, confirmed inactivity and the current local revision suffice only for confirmed local removal under FR-10 and FR-11. A late binding or change of activity invalidates consent. Never stop or modify a potential provider match. Suppress replay of that local source and verify its removed data stays absent. | Applied under DEC-13 |
| DR02-03 | comprehension | Major | FR-13 | The mixed-version gate does not specify the affected actors or scope. | new | FIX | Separate incompatible kit clients from per-conversation provider locks. | Replace “Block managed transfers until incompatible writers have exited.” with “Block all managed transfers sharing this registry while a running Herdr window or helper can launch, resume, stop, transfer or delete managed conversations without honoring Core grants. For example, an older Session Hub that can bypass Core blocks transfers until the incompatible instance exits and pending work reconciles. An unrelated CLI does not block rollout. A provider writer lock blocks only the affected conversation.” | Applied under DEC-13 |
| DR02-04 | comprehension | Minor | FR-03 | User name is ambiguous. | new | FIX | The selected name belongs to the conversation. | Replace “user name” with “user-assigned conversation name (distinct from the generated title and provider account)”. | Applied under DEC-13 |

## Settled findings

None. All five first-round edits were present during re-audit. All four new items were fixed under DEC-13. No unresolved findings remain. The round was not clean before fixes.

## Design cap decision

No open findings and no blockers. Four applied fixes have no independent re-audit yet.

- Major — DR02-01 incomplete import (FR-12), DR02-02 local-only removal (FR-02), DR02-03 incompatible writers (FR-13).
- Minor — DR02-04 conversation name (FR-03).

Revised PRD SHA-256: 3777deee633c60df1f68a23ddf6b74c819556c69a592a6ccddab43d2acedb351. DEC-14 authorizes one extra independent round in the next session.

## Limitations

None. Both reports completed. PRD hash and worktree status matched the reservation. The normal two-round limit has been reached. Resume at the reservation of designreview_03. No further extra round is available.
