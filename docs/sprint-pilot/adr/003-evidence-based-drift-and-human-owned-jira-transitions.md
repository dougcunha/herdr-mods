# ADR 003: Evidence-Based Status Drift Detection and Human-Owned Jira Transitions

Status: Accepted  
Date: 2026-12-28

## Context

When juggling multiple agents and worktrees in parallel, two Jira failures happen constantly:

1. **Missed attention items:** A ticket is reopened, receives a new comment, has a blocked/finished agent locally, or has a PR with requested changes—and sits unnoticed.
2. **Status Drift:** An agent starts implementing `PROJ-123` (or finishes with commits and a PR), yet Jira remains stuck in `To Do` or `In Progress` instead of moving to `In Progress` or `Ready to Test`.

At the same time, automatically transitioning Jira issues without confirmation risks moving tickets prematurely (for example, when an agent stops halfway, hits a business question, or writes a draft PR) or failing silently on required Jira transition screen fields.

## Decision

1. **Default Jira Scope:**
   - Load the current user's issues in the active sprint **plus** reopened issues (even if outside the active sprint) for the default Jira project (reusing `issues-app`'s default project / `shared("issues.defaultJira")` configuration).
   - Provide quick scope toggles for **All sprint** and **Unassigned** issues.

2. **Aggregated "Needs You" Section:**
   - Surface a high-visibility **Needs You** group at the top of the cockpit combining:
     1. **Reopened** Jira issues (reusing `issues-app`'s detection rules: status/history matching `reopen`/`reabert`, passing through Done-category status, plus user-configured reopened/returned-from statuses).
     2. **New Jira comments** posted by another user after the current user's last activity on the issue.
     3. **Local agents** in `blocked` or `done` state (from `panes()` / `terminals()`).
     4. **Pull requests** with `changes requested` or merge conflicts (via `gh`).
     5. **Pending Slack items** (mentions, unanswered DMs, threads awaiting reply, saved/Later items).

3. **Evidence-Based Status Drift Detection:**
   - Correlate local and remote signals by Jira issue key (`\b[A-Z][A-Z0-9_]+-\d+\b`):
     - Active git branches / worktrees (`git worktree list`, `repo-launcher` checkouts)
     - Running, blocked, or finished coding agents (`panes()`, `daily-log` session links)
     - Recent commits referencing the issue key
     - GitHub PR existence, review, and merge state (`gh`)
   - Compare observed evidence against a **configurable per-project status mapping** (e.g., `started -> "In Progress"`, `readyForTest -> "Ready to Test"`), with automatic detection of common Jira status names when unconfigured.
   - Surface drift warnings alongside the exact **Drift Evidence** that triggered them (e.g., *"Agent finished on branch `agent/PROJ-123-fix`, 3 commits, PR #42 open"*).

4. **Human-Owned Jira Transitions:**
   - **Never** auto-transition Jira issues in the background or from the Orchestrator Agent.
   - Always present **one-click transition buttons** that invoke Jira transitions directly, including a form for any required workflow fields (matching `issues-app`'s `TransitionMenu` pattern).
   - When the Orchestrator Agent finishes a Step, it may only record `readyForJiraTransition` in the Semantic Checkpoint so Sprint Pilot promotes the one-click suggestion to the user.

## Alternatives Considered

1. **Auto-move to `In Progress` on agent launch, confirm for `Ready to Test`**
   - *Pros:* Eliminates one click for starting work.
   - *Cons:* Still mutates shared team Jira state automatically when launching exploratory/investigation runs or aborted setups; breaks strict predictability.
2. **On-demand AI diff audit for every ticket**
   - *Pros:* Deeper semantic check of whether acceptance criteria are truly met.
   - *Cons:* Expensive and slow for continuous cockpit scanning; can always be added as an optional future enhancement without blocking deterministic evidence correlation.
3. **Track only `Reopened` and basic `To Do`/`In Progress` drift (ignore comments and PRs)**
   - *Pros:* Fewer API calls and fewer signals.
   - *Cons:* Misses real blockers such as QA comments or PR review feedback that require immediate developer response.

## Consequences

- **Positive:**
  - Zero risk of accidental or premature Jira status mutations.
  - Developers see *why* a transition is suggested (concrete branch, agent, commit, or PR evidence).
  - Consolidates all human-actionable interruptions into one predictable top-level **Needs You** view.
- **Negative / Trade-offs:**
  - Requires keeping a small click action for each Jira transition (mitigated by one-click buttons right on the drift card and status bar counter awareness).
  - Auto-detection of common status names may miss custom team workflows until the user configures the per-project status mapping.
