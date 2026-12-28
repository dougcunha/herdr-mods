# ADR 005: Hybrid Execution, Orchestrator Agent Guardrails, and PowerMods Core Worktree Bridge

Status: Accepted  
Date: 2026-12-28

## Context

Once a sprint **Execution Plan** (`Waves → Tracks → Steps`) exists, the user wants both:

- **Low-friction direct control** for simple cases (clicking to launch one Step or one Wave right from Sprint Pilot).
- **True agentic orchestration** for complex multi-wave plans: launching a dedicated **Orchestrator Agent** in Herdr that reads the plan checkpoint, coordinates parallel worker agents with `hc` (`hc run`, `hc wait --children any|all`, `hc read`, `hc send`, `hc label`), handles sequencing and merge conflicts, and updates the checkpoint continuously.

However, this repository enforces a strict architectural rule: **mods never run raw `git worktree add` or `git worktree remove` directly**. Worktree creation must go through `powermods-core` so ignored files, `.herdr/worktree.json` setup scripts, trust prompts, verified remote base fetching, and Herdr space creation all happen consistently. Because `worktrees().create()` lives inside the `herdr-app` JS runtime (not inside an external shell or Node daemon), an Orchestrator Agent running in an `hc` terminal cannot call `globalThis.powermods` directly.

## Decision

1. **Hybrid Execution Over One Shared Checkpoint:**
   - Both direct mod execution and the **Orchestrator Agent** operate on the exact same **Semantic Checkpoint** file.
   - Users can launch a single Step or Wave straight from Sprint Pilot, **or** click **"Run with Orchestrator"** to spawn a visible interactive Orchestrator tab (`claude`, `codex`, or `agy`).

2. **Herdr Topology (`1 space per worktree`):**
   - Each active **Track** gets its own isolated Herdr space created by `powermods-core` (keeping Files, Git, Changes, and worktree removal coherent with the rest of the kit).
   - Sequential **Steps** inside the same Track run as tabs inside that Track's space.
   - The **Orchestrator Agent** runs in its own dedicated space/tab so it never collides with a worker Track's branch or sidebar state.

3. **PowerMods Core Worktree Bridge:**
   - Extend `powermods-core` with a lightweight local RPC bridge for trusted local CLI/agent callers (such as the Orchestrator Agent):
     - Request JSON written to `~/.config/herdr-app/data/powermods-core/bridge/req-<id>.json` (via a tiny CLI helper bundled with `sprint-pilot`, e.g., `bridge-client.mjs`).
     - `powermods-core`'s existing 500ms `pump()` inside `herdr-app` validates the request, invokes `worktrees().create()` / `worktrees().remove()` (preserving trust approval, copy rules, setup tabs, and remote base checks), and writes `~/.config/herdr-app/data/powermods-core/bridge/res-<id>.json` with `{ ok, path, spaceId, branch, setup, error }`.
     - The CLI helper polls/waits for the matching response file, cleans up processed files, and prints the JSON result to the Orchestrator Agent.
   - The Orchestrator Agent prompt explicitly forbids running raw `git worktree add`/`remove` and requires using the Worktree Bridge.

4. **Orchestrator Guardrails:**
   - **Autonomous within a Wave:** Launches parallel Tracks, waits on children (`hc wait --children any|all`), inspects progress (`hc read`), answers purely technical clarifications within established repo conventions, retries transient failures within bounded limits, and sequences the next Step in each Track.
   - **Autonomous merge conflict resolution:** When a Track hits a git merge or rebase conflict (for example, merging updated base branch or integrating two completed Tracks), the Orchestrator **must resolve the conflict itself** (or delegate to a worker agent in that worktree) and verify tests/build—do **not** pause solely because a merge conflict occurred.
   - **Escalate ONLY on:**
     1. **Business or product ambiguity** that the Orchestrator cannot safely resolve from ticket/repo/Slack context.
     2. **Unrecoverable technical failure** after bounded retries (e.g., failing test suite or broken external dependency that cannot be fixed cleanly).
     3. **Optional Wave Gate** when enabled by the user between Wave *N* and Wave *N+1*.
   - **Hard boundaries:** Never transition Jira issues and never perform final production merges/pushes without explicit human confirmation. Instead, record `readyForJiraTransition` and integration status in the checkpoint.

## Alternatives Considered

1. **Orchestrator-only execution (no direct launch buttons)**
   - *Pros:* One execution path.
   - *Cons:* Overkill for launching a single quick ticket or re-running one Step.
2. **Deterministic-only runner inside `sprint-pilot`/`powermods-core`**
   - *Pros:* Zero extra agent token usage during execution.
   - *Cons:* Cannot reason about worker output, resolve merge conflicts, adapt prompts between Steps, or distinguish business ambiguity from technical hiccups.
3. **Single shared "Mission Space" with one tab per agent across different worktrees**
   - *Pros:* Fewer spaces in the sidebar.
   - *Cons:* Breaks `powermods-core`'s 1-worktree=1-space lifecycle, confuses Files/Git/Changes sidebars (which follow the space's root folder), and complicates cleanup.
4. **Let the Orchestrator call `git worktree add` directly**
   - *Pros:* No bridge needed in `powermods-core`.
   - *Cons:* Violates the repository's `powermods-core` worktree rule and skips `.herdr/worktree.json`, ignored file copies, setup scripts, trust prompts, and remote base checks.
5. **Pause and ask the user on every merge conflict**
   - *Pros:* Conservative git safety.
   - *Cons:* Interrupts flow unnecessarily when an agent can resolve conflicts and validate with tests.

## Consequences

- **Positive:**
  - Keeps 100% of worktree creation going through `powermods-core` with full setup and trust integrity.
  - Preserves both snappy single-click launches and autonomous multi-wave orchestration over the same checkpoint.
  - Dramatically reduces developer interruptions by resolving merge conflicts autonomously and escalating only true business ambiguities.
- **Negative / Trade-offs:**
  - Adds a small file-based RPC bridge surface to `powermods-core` (which must validate input fields strictly, enforce request TTL/cleanup, and reject execution when `powermods-core` is not running).
  - Running an Orchestrator Agent consumes tokens while coordinating a wave (mitigated by `hc wait --children` instead of busy polling).
