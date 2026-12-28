# ADR 004: Waves → Tracks → Steps Plan Model and Two-Tier Hybrid AI Strategy

Status: Accepted  
Date: 2026-12-28

## Context

To execute sprint work efficiently with multiple coding agents, developers must answer three strategic questions at once:

1. **In what order** should items run (respecting priority, reopened urgency, and blockers/dependencies)?
2. **Which items can run in parallel** safely in separate worktrees without stepping on the same branch or codebase area?
3. **Which items belong together** sequentially in the same worktree/branch (for example, closely related subtasks or follow-up fixes)?

A flat list hides parallelism and shared worktrees. Relying solely on an LLM to build the plan makes opening the cockpit slow and breaks offline/instant use, while always running deep repository inspection wastes time when metadata alone is enough.

## Decision

1. **Plan Structure: `Waves → Tracks → Steps`:**
   - **Wave:** Ordered execution stage whose child **Tracks** are intended to run in parallel.
   - **Track:** One repository (`repoRemote`) + one git worktree/branch (`branch`, `baseBranch`). Maps 1:1 to a dedicated Herdr space when active.
   - **Step:** One sequential task inside a Track, pointing to a **Work Item** (`jira`, `slack`, or `adhoc`) and carrying a **Step Mode** (`SDD flow`, `SDD hotfix`, `Work on it`, `Plan first`, `Investigate`, or `Custom`) matching `issues-app`.

2. **Hybrid Deterministic + On-Demand AI Strategy:**
   - **Deterministic Baseline (instant, zero AI cost):** Whenever Sprint Pilot loads or refreshes, it builds a usable baseline plan locally using:
     - Priority and **reopened items first**
     - Jira `issuelinks` (`blocks` / `is blocked by` / `relates to`) and parent/epic grouping
     - Repository mapping from `.herdr/jira.toml` components (with fallback to repo-launcher/project defaults)
     - Existing active branches/worktrees (placing work already on a branch into its Track to avoid collisions)
   - **On-Demand AI Refinement (`Plan / Refine with AI`):** Users explicitly trigger a headless agent to propose or refine waves, groupings, worktree splits, step modes, and execution rationale using two selectable modes:
     - **`Fast (Metadata)`** *(default)*: Inspects structured JSON of sprint Jira issues, Slack summaries, active worktrees/branches, and PR state (~10–25s).
     - **`Deep (Code)`** *(optional)*: Also inspects local repository checkouts to detect real file/module overlap before recommending parallel Tracks.

3. **Manual Editing & Pin Preservation:**
   - Users can drag/move Steps across Tracks or Waves, reorder Waves, split/merge Tracks, and edit Step Modes manually.
   - Any user-modified placement becomes a **Manual Pin**. Subsequent deterministic refreshes or AI refinement runs must preserve Manual Pins and optimize only unpinned items around them.

## Alternatives Considered

1. **Flat prioritized list with badges ("new worktree" / "depends on X")**
   - *Pros:* Very simple list layout.
   - *Cons:* Hard to visualize what runs concurrently versus sequentially, and awkward to hand off to an Orchestrator Agent.
2. **Execution Kanban board**
   - *Pros:* Familiar status columns.
   - *Cons:* Optimizes for status tracking (already handled by `kanban` and `agent-cards`), not wave/worktree execution strategy.
3. **100% deterministic with no AI**
   - *Pros:* Predictable and free.
   - *Cons:* Cannot infer semantic overlap between ticket descriptions, Slack context, or source code modules.
4. **Always-on background AI re-planning**
   - *Pros:* Plan always reflects AI suggestions automatically.
   - *Cons:* Burns quota constantly, shifts the plan unexpectedly under the user, and fights manual organization.
5. **Always run deep code inspection**
   - *Pros:* Highest conflict-detection fidelity every time.
   - *Cons:* Too slow for routine sprint check-ins where metadata suffices.

## Consequences

- **Positive:**
  - Instant, useful plan on first open with zero AI latency.
  - Clear visual mapping from **Waves → Tracks → Steps** directly onto Herdr spaces (Tracks) and tabs (Steps).
  - Manual planning decisions stay durable via Manual Pins even when re-running AI refinement.
- **Negative / Trade-offs:**
  - AI refinement requires a strict JSON output schema and validator so malformed agent responses never corrupt the plan.
  - `Deep (Code)` mode depends on local checkouts being present and reasonably current on the machine running the planner.
