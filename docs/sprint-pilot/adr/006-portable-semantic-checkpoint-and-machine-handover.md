# ADR 006: Portable Semantic Checkpoint and Multi-Machine Handover

Status: Accepted  
Date: 2026-12-28

## Context

Herdr's `shared.json` state is strictly local to each machine, and runtime identifiers (`spaceId`, `tabId`, `terminalAddress`, local checkout paths, worktree directories) are meaningless on a second computer. A developer who starts executing a sprint plan on a desktop at work and later resumes on a laptop at home cannot rely on `shared.json` or live `hc` remote control alone—especially when the first machine is powered off or asleep.

## Decision

1. **Configurable Portable Plan Directory:**
   - Persist `ExecutionPlan` / checkpoint files as human-readable JSON in a configurable folder (default `~/.config/herdr-app/data/sprint-pilot/plans/`, configurable via `shared("sprint-pilot.plansDir")` in `mods-hub`).
   - Users can point this folder to a cloud-synced directory (OneDrive, Dropbox, Syncthing) or to a private Git repository with optional pull/push sync actions—matching `daily-log-app`'s configurable day-files pattern.

2. **Strict Separation of Semantic State vs. Volatile Machine Bindings:**
   - **Semantic Checkpoint** (`<plansDir>/<planId>.json` — portable across machines):
     - Plan metadata, `WorkItem` snapshots, `Waves → Tracks → Steps`, Manual Pins, Wave Gates.
     - Logical git identity per Track: `repoRemote` (normalized remote URL), `branch`, `baseBranch`.
     - Execution progress per Step: `status`, `summary`, `prUrl`, `nextPrompt`, `handoffNotes`, `readyForJiraTransition`, `updatedAt`, `updatedByMachine`.
   - **Volatile Machine Binding** (`~/.config/herdr-app/data/sprint-pilot/bindings/<planId>.json` — strictly local, never synced):
     - `machineId`, `localRepoPath`, `worktreePath`, `spaceId`, `tabId`, `terminalAddress`, `lastSeenAt`.
   - Neither Sprint Pilot nor the Orchestrator Agent writes absolute local paths or Herdr `spaceId`/`terminalAddress` fields into the portable Semantic Checkpoint.

3. **Explicit "Pause for another machine" Handover Flow:**
   - **On Machine A (Pause):**
     1. Stops/pauses the Orchestrator (if running) after saving current progress.
     2. Scans every active Track worktree for uncommitted changes or unpushed commits.
     3. Presents a pre-flight summary offering one-click **WIP commit + push** for dirty/unpushed branches (never silently discarding work or force-pushing).
     4. Writes structured `handoffNotes`, `nextPrompt`, and `pausedAt` to the Semantic Checkpoint (and triggers optional Git sync push if enabled).
   - **On Machine B (Resume):**
     1. Reads the Semantic Checkpoint (after optional Git sync pull).
     2. Maps each Track's `repoRemote` to the local checkout via `repo-launcher`'s repository list (prompting the user only if a repo is missing locally).
     3. Uses `powermods-core` to recreate any missing worktree checked out on the pushed remote `branch`.
     4. Binds the newly created local `spaceId`/`worktreePath` into Machine B's local `MachineBinding` file and resumes execution directly from the next incomplete Step using `handoffNotes` and `nextPrompt`.

## Alternatives Considered

1. **Store plans only in `shared.json`**
   - *Pros:* Zero extra filesystem code.
   - *Cons:* Not portable across machines and mixes large evolving checkpoints into Herdr's global shared state file.
2. **Require a dedicated private Git repo with automatic background commits**
   - *Pros:* Built-in version history across machines.
   - *Cons:* Adds mandatory Git setup friction for users who already sync folders with OneDrive/Dropbox/Syncthing, and risks noisy merge conflicts on automatic commits.
3. **Rely exclusively on `hc machine` remote orchestration**
   - *Pros:* Keeps worktrees on Machine A without pushing WIP branches.
   - *Cons:* Fails whenever Machine A is asleep, offline, or turned off when the user switches computers.

## Consequences

- **Positive:**
  - Seamless pause/resume across computers even when the originating machine is completely offline.
  - Clean separation guarantees local Herdr IDs and OS-specific paths never break another machine's checkpoint.
  - Safe pre-flight checks prevent leaving uncommitted work stranded on Machine A.
- **Negative / Trade-offs:**
  - Handover requires network/remote access to push and fetch WIP branches for active Tracks.
  - Simultaneous edits to the same plan JSON from two machines via a cloud-synced folder require last-write-wins/conflict-file warnings (mitigated by explicit pause/resume timestamps and `updatedByMachine` metadata).
