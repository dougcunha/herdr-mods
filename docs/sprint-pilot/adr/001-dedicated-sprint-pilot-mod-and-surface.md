# ADR 001: Dedicated Sprint Pilot Mod and Dual UI Surface

Status: Accepted  
Date: 2026-12-28

## Context

Working across many coding agents in parallel creates a coordination problem that spans repositories, spaces, Jira sprints, Slack threads, and ad-hoc requests. Users lose track of reopened Jira tickets, unanswered Slack threads, drift between local worktrees/agents and remote Jira status, and how to sequence or parallelize tasks safely across worktrees.

Existing mods in this repository solve adjacent, narrower problems:

- **`issues-app`** is scoped to browsing and acting on issues of the **currently focused space/repository** (plus Start agent and Issue Actions).
- **`daily-log-app`** provides a cross-repo retrospective of completed work in a wide dialog.
- **`powermods-core-app`** owns shared worktree creation, setup, and persistent status-row services.
- **`repo-launcher-app`** maintains the registry of known repositories across machines.

Embedding a cross-repo sprint cockpit, Slack inbox, AI execution planner, and orchestrator state machine inside `issues-app` would bloat a space-scoped panel and blur responsibilities. Conversely, splitting Jira strategy and Slack follow-ups into two separate mods would break the user's goal of seeing all competing work in one strategic queue.

## Decision

Build **Sprint Pilot** (`sprint-pilot-app` / `mods/sprint-pilot`) as a **dedicated kit mod** with a **dual UI surface**:

1. **Wide Dock Dialog:** Primary cockpit opened from the Dock (matching the ergonomics of `daily-log` and `git-dash`) so Waves, parallel Tracks, drift indicators, Slack requests, and handover controls have enough horizontal space.
2. **Status Bar Chip (`props.part = "status"`):** Lightweight status-row item showing compact live counts (Jira reopened/drift, unanswered Slack items, running waves) and clicking straight into the dialog so urgent items stay visible while the cockpit is closed.

Sprint Pilot reuses existing kit foundations instead of duplicating them:

- Jira credentials from the OS Credential Manager (`herdr-jira:<site>`), following `issues-app`'s exact contract.
- Repository-to-component mapping from `.herdr/jira.toml`.
- Known local repositories from `repo-launcher`.
- Worktree creation and setup exclusively through `powermods-core`.
- Kit conventions: `kit.json`, `kitOff()`/`offView()` (`herdr-mods.disabled`), `shared()` preferences (never `localStorage`-only), and `mods-hub` icon entry.

## Alternatives Considered

1. **Add a new tab/view inside `issues-app`**
   - *Pros:* Direct access to `issues-app`'s existing Jira helpers without copying files.
   - *Cons:* Mixes single-space issue navigation with cross-repo sprint orchestration, Slack Web API integration, multi-machine checkpointing, and Orchestrator management.
2. **Split into two mods (Jira Strategy + Slack Inbox)**
   - *Pros:* Smaller individual modules.
   - *Cons:* Prevents unified prioritization, linking, and `Waves → Tracks → Steps` planning across Jira issues and Slack requests in a single screen.
3. **Dock panel only (no status bar chip)**
   - *Pros:* Simpler layout setup.
   - *Cons:* Reopened issues, status drift, and unanswered Slack threads go unnoticed whenever the dialog is closed.

## Consequences

- **Positive:**
  - Keeps `issues-app` focused on single-space issue browsing while giving sprint-level coordination a clean home.
  - Provides continuous ambient visibility via the status bar chip and generous planning space via the wide dialog.
  - Reuses existing credential stores, `.herdr/jira.toml`, `repo-launcher`, and `powermods-core` services.
- **Negative / Trade-offs:**
  - Because Herdr mods cannot import files from other mod folders, small helper clients (`jira-client.js`, `core.js`) must be kept in sync (using existing repo sync scripts/tests).
  - Requires adding a `sprint-pilot` entry to `dock/panels.json` and a status-row block to layouts that want the chip.
