# Goldfish zoom-out — designreview_01

Target: tasks/prd-01-agent-sessions-registry/prd.md

## Findings

### Preserve the provider account across changes of owner
- Severity: Major
- Scope: `prd.md#FR-02`, FR-05, FR-08
- Fact: The confirmation rules distinguish provider, machine and source lifetime but omit account. Session Hub already selects the saved account and refuses Continue when it is missing (`session-hub-app/mods/session-hub/continue.js:34–40`).
- Impact: A verified machine with an available default account could pass the registry checks even when the selected session requires a different account. A handoff could fail after the source was stopped.
- Recommendation: Require managed entry points to preserve known account context and report unavailable or conflicting account evidence before interrupting the source. Include a non-default account that disappears in the acceptance exercise.

### Define the boundary of surviving Herdr history
- Severity: Major
- Scope: `prd.md#OBJ-03`, FR-06, FR-07, FR-11
- Fact: The PRD counts every available input but does not identify which Herdr records qualify. Core already keeps an optional 90-day Daily Log history derived from terminal labels, keyed solely by session ID (`powermods-core-app/mods/powermods-core/daily-recorder.js:3–10,55–76`). This can outlive a closed terminal and shares its evidence.
- Impact: Two implementations could report complete migration with different histories. Treating a copied label as corroboration could also reproduce a mistaken match. The promised scope of local deletion is unclear for this history.
- Recommendation: Name the eligible source categories, explicitly include or exclude Daily Log for both import and removal, and require copied observations to retain their original evidentiary weight. Test an installation with only a Daily Log reference left.

### Distinguish the fixed incident from the remaining gap
- Severity: Minor
- Scope: `prd.md#Problem and context`
- Fact: The cited incident already has a verified fix using two days of in-memory claims (`agent-chat-app/HANDOFF.md:102`). The problem statement omits that outcome.
- Impact: A reader could mistake the original sequence for a current reproduction and miss why durable evidence across restarts matters.
- Recommendation: State what the existing fix covers and explain that its in-memory protection does not provide persistent cross-window ownership or recovery.

End of report.
