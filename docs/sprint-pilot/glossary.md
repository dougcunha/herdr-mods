# Sprint Pilot — Domain Glossary

Status: Proposed  
Date: 2026-12-28

This glossary defines the canonical domain terms used across the **Sprint Pilot** design, ADRs, schemas, and future implementation.

---

### Sprint Pilot
A dedicated cross-repository, cross-space Herdr app mod (`sprint-pilot-app` / `mods/sprint-pilot`) that unifies active-sprint Jira issues, pending Slack requests, ad-hoc work items, local agent/worktree status drift, strategic execution planning, and optional orchestrated execution in a single cockpit.

### Work Item
A first-class unit of work managed in Sprint Pilot regardless of origin. Every Work Item carries a `kind` (`jira` | `slack` | `adhoc`), priority, status, optional repository/component hint, optional Jira issue linkage, and execution metadata so non-Jira requests can participate in the same queue and execution plan as sprint tickets.

### Needs-You Signal
An actionable attention item surfaced at the top of Sprint Pilot whenever human judgment or response is required. Aggregates five sources: (1) reopened Jira issues, (2) new Jira comments from other users after the user's last activity, (3) local agents in `blocked` or `done` state, (4) pull requests with `changes requested` or merge conflicts, and (5) pending Slack mentions, DMs, threads, or saved/Later items.

### Status Drift
A mismatch between a Jira issue's remote status and the observed state of local or remote development activity (for example, an issue still in `To Do` while an agent or branch is actively working on it, or still in `In Progress` after an agent finished with commits or an open PR).

### Drift Evidence
The concrete signals collected for a Jira issue key (e.g., `PROJ-123`) to detect Status Drift: matching git branches or worktrees, live or recent coding agent sessions (`panes()`, `daily-log`), local commits, and GitHub pull request state (`gh`).

### Project Status Mapping
A configurable per-Jira-project mapping (with automatic fallback detection for common status names) that translates observed lifecycle milestones—such as work started or ready for verification—into concrete Jira target status names (e.g., `In Progress`, `Ready to Test`) for one-click transition suggestions.

### Execution Plan
The structured strategy document for a sprint or working session, organized as **Waves → Tracks → Steps** and persisted as a portable **Semantic Checkpoint**.

### Wave
An ordered stage within an Execution Plan containing one or more **Tracks** that can safely execute in parallel without sharing the same branch/worktree or conflicting on tracked work.

### Track
A single parallel execution lane inside a Wave, bound to exactly one repository (`repoRemote`) and one git worktree/branch (`branch` based on `baseBranch`). In Herdr, each active Track maps to its own isolated space following `powermods-core`'s one-space-per-worktree model.

### Step
An ordered, sequential unit of work inside a Track. Multiple Steps in the same Track share that Track's worktree and space (running as tabs). Each Step references a **Work Item** and specifies a **Step Mode** and optional prompt or notes.

### Step Mode
The execution template assigned to a Step, reusing `issues-app` conventions:
- **`SDD flow`**: `/sdd-triar --jira <KEY> --modo auto`
- **`SDD hotfix`**: `/sdd-hotfix <KEY>` (branched from production)
- **`Work on it`**: direct implementation prompt
- **`Plan first`**: design/planning prompt before coding
- **`Investigate`**: read-only root-cause investigation prompt
- **`Custom`**: user- or AI-authored prompt template (also used for Slack/ad-hoc Work Items)

### Manual Pin
An explicit user lock on a Work Item, Step, Track, or Wave placement (for example, moving an item into Wave 1, merging two tasks into the same Track, or fixing Step order). AI strategy refinement respects Manual Pins and must not overwrite them.

### Strategy Mode
The inspection depth selected when invoking on-demand AI planning or refinement:
- **`Fast (Metadata)`** (default): reads sprint Jira metadata, Slack summaries, active worktrees/branches, and PR state (typically 10–25 seconds).
- **`Deep (Code)`** (optional): additionally inspects local repositories to identify real file/module overlap before placing tasks into parallel Tracks.

### Hybrid Execution
Running an Execution Plan over one shared checkpoint through either direct mod actions (launching a single Step or Wave straight from Sprint Pilot) or an **Orchestrator Agent** tab driving multi-step/multi-wave execution.

### Orchestrator Agent
A visible, interactive coding agent tab (`claude`, `codex`, or `agy`) launched by Sprint Pilot in its own dedicated space/tab. It reads the Execution Plan checkpoint, requests worktrees via the **PowerMods Core Worktree Bridge**, spawns and monitors worker agents with `hc` primitives (`hc run`, `hc wait --children any|all`, `hc read`, `hc send`, `hc label`), resolves merge conflicts autonomously, and keeps the checkpoint updated.

### Orchestrator Guardrail
The boundary rules governing Orchestrator Agent autonomy:
- Acts autonomously within a Wave and **resolves git merge/rebase conflicts on its own** (with test verification).
- Pauses and notifies the user only on **business/product ambiguity** it cannot safely answer, unrecoverable technical failure after bounded retries, or an enabled **Wave Gate**.
- Never transitions Jira issues or performs final production merges/pushes without explicit human confirmation.

### Wave Gate
An optional pause point between two consecutive Waves in an Execution Plan. When enabled, the Orchestrator Agent stops after completing Wave *N*, updates the checkpoint, and waits for human approval before launching Wave *N+1*.

### PowerMods Core Worktree Bridge
A lightweight file/command RPC bridge allowing the external **Orchestrator Agent** (running inside an `hc` terminal) to request worktree creation and removal through `powermods-core` inside `herdr-app`, preserving copied ignored files, `.herdr/worktree.json` setup commands, trust approval, remote base verification, and space creation instead of running raw `git worktree add`.

### Semantic Checkpoint
The portable, machine-independent JSON state of an Execution Plan (`planId`, Work Items, Waves/Tracks/Steps, `repoRemote`, `branch`, `baseBranch`, step statuses, summaries, `prUrl`, `nextPrompt`, `handoffNotes`, `readyForJiraTransition`, timestamps). Safe to sync across machines via cloud storage or a private Git repository.

### Volatile Machine Binding
Machine-local runtime associations (`machineId`, `localRepoPath`, `worktreePath`, `spaceId`, `tabId`, `terminalAddress`) stored separately from the Semantic Checkpoint so terminal and space IDs from Machine A never corrupt or block resumption on Machine B.

### Machine Handover
The explicit **"Pause for another machine"** workflow that scans active Track worktrees for uncommitted or unpushed work, offers WIP commit + push, writes `handoffNotes` to the Semantic Checkpoint, and allows Machine B to rehydrate each Track by resolving `repoRemote` through `repo-launcher`, recreating missing worktrees via `powermods-core` on the pushed remote branch, and resuming at the next incomplete Step.

### Status Bar Chip
The compact Sprint Pilot block (`props.part = "status"`) in the Herdr status row showing live counts of pending attention items (Jira drift/reopened, unanswered Slack items, and running waves) so alerts stay visible even when the cockpit dialog is closed.
