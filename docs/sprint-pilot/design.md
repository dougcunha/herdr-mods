# Sprint Pilot — Design Document

Status: Proposed  
Date: 2026-12-28  
Scope: `sprint-pilot-app` (`mods/sprint-pilot`) and `powermods-core-app` (`mods/powermods-core`)

---

## 1. Overview

**Sprint Pilot** is a cross-repository, cross-space Herdr app mod designed for developers juggling many parallel AI coding agents, Jira sprint tickets, Slack requests, and ad-hoc tasks. It answers four operational questions in one place:

1. **What needs my attention right now?** (Reopened Jira tickets, new Jira comments, blocked/done agents, PRs with requested changes or conflicts, and unanswered Slack mentions/DMs/threads/Later items.)
2. **Which Jira tickets are out of sync with real work?** (Status Drift detected from local branches, worktrees, agents, commits, and PRs—with one-click, human-confirmed transitions.)
3. **What is the best execution order and worktree split?** (An instant deterministic **Waves → Tracks → Steps** plan, optionally refined on demand by AI in Fast or Deep mode while respecting Manual Pins.)
4. **How do I execute and pause cleanly across machines?** (Direct single-step/wave launches **or** an autonomous Orchestrator Agent coordinated through a portable Semantic Checkpoint and the **PowerMods Core Worktree Bridge**.)

### Goals

1. Provide a wide Dock cockpit plus a compact status bar chip (`props.part = "status"`) for ambient attention counts.
2. Unify Jira active-sprint issues (plus reopened issues), Slack pending items, and ad-hoc notes into one first-class `WorkItem` model.
3. Correlate local/remote development evidence against Jira statuses to surface **Status Drift** with one-click transitions—never auto-mutating Jira.
4. Model execution as **Waves → Tracks → Steps** mapped cleanly onto `powermods-core` (`1 Track = 1 repo + 1 worktree + 1 Herdr space`, `Steps = sequential tabs`).
5. Support **Hybrid Execution** over one checkpoint: direct launches from the UI **or** a dedicated **Orchestrator Agent** tab using `hc` primitives and the **PowerMods Core Worktree Bridge**.
6. Keep checkpoints portable across machines by separating semantic progress from volatile local Herdr bindings, with an explicit **"Pause for another machine"** handover workflow.

### Non-Goals

- Replacing `issues-app` for detailed single-issue reading, editing, attachments, or `Issue Actions`.
- Automatically transitioning Jira issues or performing final production merges/pushes without explicit human confirmation.
- Running raw `git worktree add`/`remove` from the mod or from the Orchestrator Agent (all worktrees go through `powermods-core`).
- Continuous background AI re-planning or polling Slack through an LLM/MCP agent.
- Storing Jira or Slack API tokens in `shared.json`, `settings.json`, or plan checkpoint files.

---

## 2. Architecture & Component Boundaries

```
+---------------------------------------------------------------------------------+
| sprint-pilot-app (mods/sprint-pilot)                                            |
|                                                                                 |
|  - Wide Dock dialog: Needs You, Drift, Unified Queue, Waves/Tracks/Steps,       |
|    Slack preview/reply, Strategy AI trigger, Handover dialog                    |
|  - Status bar chip (props.part = "status"): live attention counters             |
|  - Jira REST client (reads OS Cred Mgr: herdr-jira:<site>)                      |
|  - Slack Web API client (reads OS Cred Mgr: herdr-slack:<workspace>)            |
|  - Drift & Needs-You collector (git, gh, panes(), terminals(), daily-log)       |
|  - Deterministic planner + on-demand AI strategy runner (Fast / Deep)           |
|  - Portable checkpoint store + local machine binding store                      |
+--------+-------------------------+------------------------+---------------------+
         |                         |                        |
  REST / fetch()             shared() / globalThis     files (JSON)
         |                         |                        |
         v                         v                        v
+-----------------+  +----------------------------+  +----------------------------+
| External APIs   |  | powermods-core-app         |  | Portable Plans Directory   |
| - Jira Cloud    |  | - worktrees().create/remove|  | <plansDir>/<planId>.json   |
| - Slack Web API |  | - Worktree Bridge RPC pump |  | (OneDrive/Dropbox/Syncthing|
| - GitHub (gh)   |  |   data/powermods-core/     |  |  or private Git repo)      |
+-----------------+  |   bridge/{req,res}-*.json  |  +-------------+--------------+
                     +-------------+--------------+                ^
                                   ^                               |
                                   | bridge-client.mjs             | read/update
                                   |                               | checkpoint
                     +-------------+-------------------------------+--------------+
                     | Orchestrator Agent tab (claude / codex / agy)              |
                     | - Dedicated Herdr space/tab                                |
                     | - Drives Tracks via hc run / wait --children / read / send |
                     | - Resolves merge conflicts autonomously                    |
                     | - Pauses ONLY for business ambiguity / unrecoverable error |
                     |   / enabled Wave Gate                                      |
                     +------------------------------------------------------------+
```

### Credential & State Isolation

- **Jira credentials:** Reused strictly from the OS Credential Manager (`herdr-jira:<site>`, identical to `issues-app`). Never written to `shared.json` or plan checkpoints.
- **Slack credentials:** Stored exclusively in the OS Credential Manager (`herdr-slack:<workspace>`). Never passed to the Orchestrator Agent or written to plan checkpoints.
- **Bridge boundary:** `bridge-client.mjs` communicates only with `powermods-core`'s local bridge directory inside `~/.config/herdr-app/data/powermods-core/bridge/`; it never handles Jira or Slack tokens.
- **Kit compliance:** Reads `herdr-mods.disabled` via `kitOff()`/`offView()` and skips timed polling when disabled.

---

## 3. Data Model & Storage

### 3.1 Storage Locations

| Artifact | Location | Portable? |
|---|---|---|
| Semantic Checkpoint | `<plansDir>/<planId>.json` (default `~/.config/herdr-app/data/sprint-pilot/plans/`) | **Yes** |
| Volatile Machine Binding | `~/.config/herdr-app/data/sprint-pilot/bindings/<planId>.json` | No (local only) |
| Local UI / Slack Snooze Cache | `~/.config/herdr-app/data/sprint-pilot/local-state.json` | No (local only) |
| Worktree Bridge RPC | `~/.config/herdr-app/data/powermods-core/bridge/{req,res}-<id>.json` | No (ephemeral) |
| Jira Token | OS Credential Manager (`herdr-jira:<site>`) | No (OS store) |
| Slack Token | OS Credential Manager (`herdr-slack:<workspace>`) | No (OS store) |

### 3.2 `WorkItem` Schema

```json
{
  "id": "jira:PROJ-123",
  "kind": "jira",
  "title": "Fix invoice rounding on partial refunds",
  "priority": "high",
  "status": "In Progress",
  "url": "https://example.atlassian.net/browse/PROJ-123",
  "jira": {
    "site": "example.atlassian.net",
    "project": "PROJ",
    "key": "PROJ-123",
    "sprint": "Sprint 42",
    "sprintState": "active",
    "issueType": "Bug",
    "assignee": "accountId-123",
    "reopened": false,
    "lastOtherCommentAt": null,
    "components": ["Billing API"],
    "parentKey": "PROJ-100",
    "links": [{ "type": "blocks", "key": "PROJ-124" }]
  },
  "slack": null,
  "linkedJiraKey": null,
  "repoHint": "github.com/org/billing-api",
  "notes": "",
  "snoozedUntil": null,
  "handled": false
}
```

For `kind: "slack"`, `slack` holds `{ workspace, channelId, channelName, ts, threadTs, permalink, deepLink, signal: "mention" | "dm" | "thread" | "saved", author, preview, updatedAt }`. For `kind: "adhoc"`, both `jira` and `slack` are `null`, and `title`/`notes`/`priority` carry the request.

### 3.3 `ExecutionPlan` / `SemanticCheckpoint` Schema

```json
{
  "schemaVersion": 1,
  "planId": "sprint-42-proj",
  "title": "PROJ — Sprint 42",
  "project": "PROJ",
  "strategyMode": "fast",
  "pausedAt": null,
  "updatedAt": "2026-12-28T15:30:00Z",
  "updatedByMachine": "desktop-work",
  "workItems": {},
  "waves": [
    {
      "id": "wave-1",
      "name": "Wave 1 — Reopened & Urgent Fixes",
      "order": 1,
      "gate": { "pauseAfter": false, "approved": false },
      "pinned": false,
      "tracks": [
        {
          "id": "track-billing-api-1",
          "name": "Billing refund fix",
          "repoRemote": "github.com/org/billing-api",
          "branch": "agent/PROJ-123-refund-rounding",
          "baseBranch": "main",
          "pinned": false,
          "status": "in_progress",
          "handoffNotes": "",
          "steps": [
            {
              "id": "step-1",
              "workItemId": "jira:PROJ-123",
              "mode": "sdd-flow",
              "prompt": "/sdd-triar --jira PROJ-123 --modo auto",
              "pinned": true,
              "status": "running",
              "summary": "",
              "prUrl": null,
              "nextPrompt": null,
              "readyForJiraTransition": null,
              "attempts": 1,
              "needsDecision": null
            }
          ]
        }
      ]
    }
  ]
}
```

### 3.4 `VolatileMachineBinding` Schema (Local Only)

```json
{
  "planId": "sprint-42-proj",
  "machineId": "desktop-work",
  "orchestrator": { "spaceId": "s9", "tabId": "tab21", "terminalAddress": "t40" },
  "tracks": {
    "track-billing-api-1": {
      "localRepoPath": "D:/MyProjects/billing-api",
      "worktreePath": "C:/Users/example/.herdr/worktrees/billing-api/agent-PROJ-123-refund-rounding",
      "spaceId": "s12",
      "lastSeenAt": "2026-12-28T15:30:00Z"
    }
  },
  "steps": {
    "step-1": { "tabId": "tab34", "terminalAddress": "t45" }
  }
}
```

### 3.5 Preferences (`shared()` / `kit.json`)

Preferences declared in `mods/sprint-pilot/kit.json` and editable in **PowerMods → Settings → Sprint Pilot** (always read from `shared()` on render/timer, never `localStorage`-only):

| Key | Type | Default | Description |
|---|---|---|---|
| `sprint-pilot.plansDir` | string | `""` (`~/.config/herdr-app/data/sprint-pilot/plans/`) | Folder for portable plan/checkpoint JSON files (supports `~`, synced folders, or a private Git repo). |
| `sprint-pilot.gitSync` | boolean | `false` | Enables explicit pull/push sync buttons when `plansDir` is inside a Git repository. |
| `sprint-pilot.statusMappings` | object | `{}` | Per-project Jira status mapping (`{ "PROJ": { "started": "In Progress", "readyForTest": "Ready to Test", "todo": ["To Do", "Backlog"] } }`). |
| `sprint-pilot.slackPollSec` | number | `120` | Slack Web API polling interval in seconds. |
| `sprint-pilot.slackReplyEnabled` | boolean | `true` | Enables optional confirmed inline Slack replies when `chat:write` is granted. |
| `sprint-pilot.strategyAgent` | string | `"claude"` | Preferred agent (`claude`, `codex`, `agy`) for Fast/Deep AI strategy refinement. |
| `sprint-pilot.orchestratorAgent` | string | `"claude"` | Default agent (`claude`, `codex`, `agy`) launched for **Run with Orchestrator**. |
| `sprint-pilot.waveGateDefault` | boolean | `false` | Whether new Waves pause after completion for approval before starting the next Wave. |
| `sprint-pilot.lang` | string | inherits `herdr-mods.lang` | UI language override (note: all repository text/UI stays English per `AGENTS.md` unless user-configured). |

---

## 4. Needs-You & Status Drift Engine

### 4.1 Jira Scope

By default, Sprint Pilot fetches from the default Jira project (`shared("issues.defaultJira")`, reusing `issues-app` resolution order):

- **Assigned to me** in active sprints (`sprint in openSprints()`), **plus**
- **Reopened issues** assigned to me even if outside the active sprint.

Quick filter chips toggle: **Mine (default)**, **All sprint**, and **Unassigned**.

### 4.2 Needs-You Aggregation

A dedicated top section surfaces items requiring immediate human action across five signal categories:

| Signal | Source | Trigger |
|---|---|---|
| **Reopened** | Jira issue status/history | Matches `issues-app` rules (`reopen`/`reabert`, passed through Done category, or user-configured reopened/returned-from statuses). |
| **New Jira comment** | Jira issue comments | Latest comment authored by another user is newer than the current user's last comment or status transition. |
| **Agent blocked / done** | `panes()`, `terminals()` | Live agent terminal matching a Track/issue key is `blocked` or `done`. |
| **PR feedback / conflict** | `gh pr list` / `view` | Linked PR has `CHANGES_REQUESTED` or `CONFLICTING` merge state. |
| **Slack pending** | Slack Web API | Unhandled `@mention`, unanswered DM, joined thread with newer reply from someone else, or saved/Later item. |

### 4.3 Evidence-Based Status Drift Rules

Local and remote evidence are matched to Jira issues by extracting `\b[A-Z][A-Z0-9_]+-\d+\b` from branch names, worktree names, terminal/tab titles, commit subjects, and PR titles/branches.

| Jira Category / Current Status | Observed Drift Evidence | Suggested Target | Action |
|---|---|---|---|
| Not started (e.g., `To Do`, `Backlog`) | Active worktree/branch, running agent, or local commits found | `mapping.started` (auto-detect: `In Progress`, `Em andamento`, `Doing`) | One-click Move |
| In progress (e.g., `In Progress`, `Doing`) | Step marked `readyForJiraTransition`, agent finished with new commits, or non-draft PR opened/merged | `mapping.readyForTest` (auto-detect: `Ready to Test`, `Code Review`, `QA`, `Review`) | One-click Move |
| Any non-Done | Checkpoint Step flagged `needsDecision` | *(no status move)* | Focus Orchestrator / Answer |

Transitions reuse `issues-app`'s required-field transition pattern: if the chosen Jira transition requires fields (e.g., Resolution or Fix versions), an inline form collects them before calling the REST API. **Sprint Pilot never auto-transitions a Jira issue.**

---

## 5. Slack Web API Integration

### 5.1 Auth & Scope Validation

Credentials live in the OS Credential Manager under `herdr-slack:<workspace>`. On connect (and periodically on error), Sprint Pilot calls `auth.test` to resolve `user_id`, `team_id`, `team`, and inspects `x-oauth-scopes`:

| Signal Collector | Required Scope(s) | Behavior When Missing |
|---|---|---|
| `@mentions` | `search:read` (User Token `xoxp-*`) | Disabled with scope hint badge |
| Unanswered DMs | `im:read`, `im:history` | Disabled with scope hint badge |
| Joined threads w/ new reply | `conversations.history`/`replies` (`channels:history`, `groups:history`, `mpim:history`) or `search:read` | Degrades to readable channels only |
| Saved / Later items | `stars:read` | Disabled with scope hint badge |
| User display names / avatars | `users:read` | Falls back to raw user IDs |
| Inline reply (optional) | `chat:write` | Read-only mode; opens `slack://` instead |

If a workspace admin only issues a Bot Token (`xoxb-*`), Sprint Pilot stays functional for channels where the bot is invited and displays a clear notice explaining which personal collectors require a User Token.

### 5.2 Polling & Deduplication

- Runs on a configurable timer (`slackPollSec`, default `120s`), skipped when `kitOff()` is true and backed off cleanly on HTTP `429` (`Retry-After`).
- Converts messages into `WorkItem` (`kind: "slack"`) entries deduplicated by `(workspace, channelId, threadTs || ts)`.
- Automatically resolves a pending item when the current user posts a newer reply in that DM/thread on Slack.

### 5.3 Supported Actions

- **Preview** message and recent thread replies inside Sprint Pilot.
- **Open in Slack** via `slack://channel?team=<T>&id=<C>&message=<ts>` deep-link (falling back to HTTPS permalink).
- **Link to Jira issue / Plan** (attaches Slack context to an existing Jira Work Item or schedules it as its own Track/Step).
- **Snooze / Mark handled** (persisted locally and cleared if a newer reply arrives later).
- **Reply inline** (only when `chat:write` is granted and `slackReplyEnabled` is true): displays channel name, thread snippet, and requires an explicit **Send reply** confirmation click before calling `chat.postMessage`.

---

## 6. Strategy Engine (`Waves → Tracks → Steps`)

### 6.1 Deterministic Baseline (Instant)

Runs locally whenever Work Items load or refresh (zero AI tokens):

1. Group any item with an already-existing local branch/worktree into its matching Track so live work is never duplicated.
2. Map each item to a repository (`repoRemote`) using `.herdr/jira.toml` components → Jira project default → `repo-launcher` hint → `"unassigned"`.
3. Place **reopened** items and `highest`/`high` priority items into **Wave 1**; place blocked items strictly after their blocker's Wave (`issuelinks`: `blocks` / `is blocked by`).
4. Group closely related subtasks sharing the same parent/epic and repository into sequential Steps within one Track unless explicitly pinned apart.
5. Assign parallel Tracks in the same Wave when they target different repositories or independent items in the same repository.
6. Preserve all existing **Manual Pins** (`pinned: true`) untouched.

### 6.2 On-Demand AI Refinement (`Fast` vs `Deep`)

Clicking **Plan / Refine with AI** spawns a headless agent (`strategyAgent`) writing a validated JSON proposal:

- **`Fast (Metadata)`** *(default, ~10–25s)*: passes JSON containing sprint Jira issues (summary, description excerpt, type, priority, status, components, labels, links, reopened flag), pending Slack Work Items, active git branches/worktrees, PR states, and locked Manual Pins.
- **`Deep (Code)`** *(optional)*: runs with read access to the mapped local repositories so the agent can check real file/module touchpoints (routes, migrations, shared packages) before approving parallel Tracks in the same repo.

The prompt requires strict JSON matching `{ waves: [...], rationale: { [trackId]: "..." }, warnings: [...] }`. Sprint Pilot validates every Work Item ID, preserves all Manual Pins, and shows a **diff preview (Apply / Discard)** before updating the Semantic Checkpoint.

---

## 7. Hybrid Execution, Orchestrator Agent & PowerMods Core Bridge

### 7.1 Direct Launch vs. Orchestrator Agent

Both modes operate on the same Semantic Checkpoint file:

- **Direct Launch (from UI):**
  - Click **Start Step** → opens a tab in the Track's bound space (or creates the Track worktree/space via `powermods-core` first).
  - Click **Start Wave** → creates/reuses all Track spaces in that Wave via `powermods-core` and launches each Track's first incomplete Step.
- **Run with Orchestrator:**
  - Opens a dedicated space/tab running the configured `orchestratorAgent` (`claude`, `codex`, or `agy`) with a structured system brief containing the checkpoint path, `bridge-client.mjs` path, and guardrail rules.
  - Updates `binding.orchestrator` in the local `VolatileMachineBinding` file so Sprint Pilot can jump to or inspect the Orchestrator at any time.

### 7.2 PowerMods Core Worktree Bridge

To obey the repository rule that all worktrees go through `powermods-core`:

- **Request file:** `~/.config/herdr-app/data/powermods-core/bridge/req-<id>.json`
  ```json
  {
    "id": "br_1766930000_a1b2",
    "action": "create",
    "repo": "D:/MyProjects/billing-api",
    "branch": "agent/PROJ-123-refund-rounding",
    "base": "origin/main",
    "name": "PROJ-123",
    "select": false,
    "createdAt": 1766930000000
  }
  ```
- **Processor (`powermods-core`):** Inside `powermods-core`'s 500ms `pump()`, check the `bridge/` folder for pending `req-*.json` files (ignoring expired requests older than 60s), validate fields, invoke `worktrees().create()` / `worktrees().remove()` (keeping trust dialogs, file copies, `.herdr/worktree.json` setup tabs, and remote base verification intact), and atomically write `res-<id>.json`:
  ```json
  {
    "id": "br_1766930000_a1b2",
    "ok": true,
    "path": "C:/Users/example/.herdr/worktrees/billing-api/agent-PROJ-123-refund-rounding",
    "spaceId": "s12",
    "branch": "agent/PROJ-123-refund-rounding",
    "setup": "none",
    "error": null
  }
  ```
- **CLI helper (`bridge-client.mjs`):** Called by the Orchestrator Agent (`node bridge-client.mjs create --repo ... --branch ... --base ...`). Writes `req-<id>.json`, waits for `res-<id>.json` (up to setup timeout), deletes processed files, and prints the JSON response to stdout. Fails clearly if `powermods-core` is not running in the active layout.

### 7.3 Orchestrator Execution Loop & Guardrails

1. Read the Semantic Checkpoint JSON and identify the earliest Wave with incomplete Tracks/Steps.
2. For each pending Track in that Wave, call `bridge-client.mjs create` (never raw `git worktree add`) and record the returned `spaceId`/`worktreePath` only in the local binding file.
3. Launch worker agents inside each Track's space using `hc run --bg` (with `herdr.space=<spaceId>` label so panes stay visible in Herdr).
4. Wait efficiently using `hc wait --children any` (no busy polling loops).
5. On child completion/blocking:
   - Inspect output via `hc read`.
   - If the worker hit a **purely technical issue** (flaky test, missing import, build error) → instruct the worker to fix and retry (bounded retries).
   - If a **git merge or rebase conflict** occurs → **resolve it autonomously** (delegate conflict resolution in the worktree, re-run tests/build, and continue).
   - If the worker hit a **business/product ambiguity** not answerable from the ticket, Slack context, or repo docs → record `needsDecision` on the Step, set status to `needs_input`, trigger a Herdr toast notification, and pause that Track (continuing unrelated Tracks if independent).
   - When a Step succeeds → mark `status: "done"`, write `summary`, `prUrl` (if opened), and `readyForJiraTransition` (suggestion only—never call Jira writes). Advance to the next Step in the same Track as a new tab in that Track's space.
6. When all Tracks in Wave *N* complete:
   - If `wave.gate.pauseAfter` is `true`, pause, notify the user, and wait for approval in the checkpoint.
   - Otherwise proceed automatically to Wave *N+1*.

---

## 8. Multi-Machine Handover & Recovery

### 8.1 Pause for Another Machine (Machine A)

1. Offer to pause/stop a running Orchestrator cleanly once its checkpoint write completes.
2. Scan every Track listed in Machine A's local `VolatileMachineBinding`:
   - Check `git status --porcelain` (dirty working tree) and `git rev-list --count @{u}..HEAD` (unpushed commits).
3. Display a concise pre-flight checklist:
   - Clean & pushed → ready.
   - Dirty or unpushed → offer one-click **WIP commit + push** (`wip: sprint-pilot handover <planId>`) per Track or for all Tracks (never force-pushing, never discarding changes).
4. Update the Semantic Checkpoint with `pausedAt`, `updatedByMachine`, per-Track `handoffNotes`, and per-Step `nextPrompt`.
5. If `sprint-pilot.gitSync` is enabled, offer one-click `git commit && git push` for `plansDir`.

### 8.2 Resume on Another Machine (Machine B)

1. Optionally pull `plansDir` if `gitSync` is enabled.
2. Load `<plansDir>/<planId>.json` and notice `updatedByMachine !== currentMachine`.
3. For each active/pending Track, resolve `repoRemote` to a local checkout via `repo-launcher`'s registry (prompting the user to pick/clone if missing).
4. Recreate missing worktrees via `powermods-core` checked out on the pushed remote `branch` and store the new local `spaceId`/`worktreePath` in Machine B's `VolatileMachineBinding`.
5. Resume execution directly from the next incomplete Step using `handoffNotes` and `nextPrompt` (either directly or via a fresh Orchestrator Agent tab).

---

## 9. UI Surfaces & Herdr Integration

### 9.1 Wide Dock Dialog (`mod.open:sprint-pilot`)

Organized in four clean regions inside a wide dialog (following `daily-log` / `git-dash` sizing):

1. **Header Bar:** Plan selector / sprint title, scope toggles (`Mine` | `All sprint` | `Unassigned`), **Refresh**, **Plan / Refine with AI** (Fast / Deep dropdown), **Run with Orchestrator**, **Pause / Handover**, and settings cog.
2. **Needs You & Drift Banner (collapsible, expanded when non-empty):**
   - Grouped compact rows for Reopened, New Jira comment, Blocked/Done agent, PR feedback/conflict, Status Drift (with one-click Move button + evidence text), and Pending Slack (Preview / Open in Slack / Link / Snooze / Reply).
3. **Waves → Tracks → Steps Canvas:**
   - Ordered Wave cards showing Wave Gate toggle (`Pause after Wave`) and **Start Wave** button.
   - Parallel Track cards inside each Wave showing `repoRemote`, branch, active Herdr space jump button, status badge, and AI rationale.
   - Ordered Step rows inside each Track showing Work Item origin badge (`JIRA` / `SLACK` / `ADHOC`), priority, Step Mode pill, Manual Pin icon, drift badge, and direct **Start / Focus** controls. Drag or arrow buttons move Steps across Tracks/Waves and mark them pinned.
4. **Unplanned / Inbox Drawer (side or collapsible section):**
   - Unassigned/unscheduled Jira, Slack, and ad-hoc items with quick **+ Add ad-hoc item**, **Link to Jira**, and **Place in Wave/Track** actions.

### 9.2 Status Bar Chip (`props.part = "status"`)

Compact clickable item in the layout's status row (skipping rendering when `kitOff()` is true):

- Example compact states:
  - Idle & clean: `Pilot`
  - Attention needed: `Pilot · 2 Jira · 3 Slack`
  - Wave running: `Pilot · W1 running · 1 needs you`
- Clicking opens the `sprint-pilot` Dock dialog directly to the **Needs You** view when alerts are present, or the active Wave otherwise.

### 9.3 Kit Integration Files (During Implementation)

- `sprint-pilot-app/mods/sprint-pilot/` (`mod.json` with `"place": "none"` written before `main.js`, `"title": "Sprint Pilot"`, `kit.json`, icon SVG).
- `dock/panels.json` entry (`{ "id": "sprint-pilot", "label": "Sprint Pilot", "icon": "mods/sprint-pilot/pilot.svg", "mod": "sprint-pilot" }`).
- Status-row block (`{ "id": "sprint-pilot-status", "type": "block", "content": { "mod": "sprint-pilot", "props": { "part": "status" } }, "size": { "px": 150 } }`) in `main-dock` and `kanban` layouts.
- Icon entry in `mods-hub/icons.js` and SVG in `mods-hub/icons/`.
- `SETUP-PROMPT.md` version bump + `whats-new/<N>.md` release note entry on each shipped phase.

---

## 10. Phased Implementation Plan

### Phase 1 — Jira Sprint Cockpit, Drift & Deterministic Plan
- Scaffold `sprint-pilot-app/mods/sprint-pilot/` (`mod.json`, `kit.json`, `kitOff()`, reused `jira-client.js` & `.herdr/jira.toml` reader).
- Implement Jira active-sprint + reopened loader with `Mine` / `All sprint` / `Unassigned` toggles.
- Implement **Needs You** (Reopened, new comments, blocked/done agents, PR conflicts/changes requested) and **Status Drift** engine with configurable per-project status mapping and one-click transitions (supporting required transition fields).
- Implement local deterministic **Waves → Tracks → Steps** planner, Manual Pins, direct Step/Wave launch via `powermods-core`, and portable plan JSON persistence (default local folder).
- **Exit Criteria:** User opens Sprint Pilot, sees reopened/drifted Jira issues with evidence, moves an issue in 1 click, organizes a sprint into Waves/Tracks/Steps, pins items, and launches a Track via `powermods-core`.

### Phase 2 — Slack Web API, Unified Work Items & Status Bar Chip
- Add OS Credential Manager storage (`herdr-slack:<workspace>`) and Slack Web API client with `auth.test` scope validation and graceful degradation.
- Collect `@mentions`, unanswered DMs, joined threads with newer replies, and saved/Later items as first-class `WorkItem` entries.
- Add ad-hoc Work Item creation, Jira linking, snooze/mark handled, `slack://` deep-link opening, and optional confirmed inline replies (`chat:write`).
- Ship the compact **Status Bar Chip** (`props.part = "status"`) with live attention counts across Jira, Slack, and running waves.
- **Exit Criteria:** Slack pendencies appear alongside Jira issues in the same cockpit and status bar chip; users can link, snooze, deep-link, or reply with confirmation, and schedule Slack/ad-hoc items into Waves/Tracks/Steps.

### Phase 3 — AI Strategy, Multi-Machine Handover & Orchestrator Agent
- Add on-demand **Plan / Refine with AI** (`Fast (Metadata)` default and `Deep (Code)` optional) with strict JSON validation, Manual Pin preservation, and Apply/Discard diff preview.
- Add **PowerMods Core Worktree Bridge** (`bridge/req-*.json` / `res-*.json` in `powermods-core` + `bridge-client.mjs` CLI helper).
- Add **Orchestrator Agent** launcher, structured guardrail brief (autonomous merge conflict resolution, escalate only on business ambiguity / unrecoverable errors / enabled Wave Gates, never write Jira directly), and live status integration.
- Add configurable `plansDir` (synced folder or Git repo with optional pull/push sync) and **"Pause for another machine"** pre-flight handover + Machine B rehydration via `repo-launcher` and `powermods-core`.
- **Exit Criteria:** User refines a plan with AI without losing pins, executes a multi-wave plan through an Orchestrator Agent using the PowerMods Core Bridge, pauses with WIP push on Machine A, and resumes on Machine B at the next incomplete Step.

---

## 11. References

- [Domain Glossary](glossary.md)
- [ADR 001: Dedicated Sprint Pilot Mod and Dual UI Surface](adr/001-dedicated-sprint-pilot-mod-and-surface.md)
- [ADR 002: Unified Work Items and Direct Slack Web API Integration](adr/002-unified-work-items-and-direct-slack-api.md)
- [ADR 003: Evidence-Based Status Drift Detection and Human-Owned Jira Transitions](adr/003-evidence-based-drift-and-human-owned-jira-transitions.md)
- [ADR 004: Waves → Tracks → Steps Plan Model and Two-Tier Hybrid AI Strategy](adr/004-waves-tracks-steps-with-hybrid-deterministic-ai-strategy.md)
- [ADR 005: Hybrid Execution, Orchestrator Agent Guardrails, and PowerMods Core Worktree Bridge](adr/005-hybrid-orchestrator-agent-and-powermods-core-bridge.md)
- [ADR 006: Portable Semantic Checkpoint and Multi-Machine Handover](adr/006-portable-semantic-checkpoint-and-machine-handover.md)
