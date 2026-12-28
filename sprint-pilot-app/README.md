# Sprint Pilot

Cross-repository Jira sprint cockpit for the Herdr app (Phases 1–3). Open **Sprint Pilot** from the Dock, the status bar chip, or the Command Palette to see what needs your attention across Jira, Slack, and ad-hoc tasks, catch status drift between local work and Jira, organize work into parallel worktrees (**Waves → Tracks → Steps**) deterministically or with on-demand AI refinement (`Fast` / `Deep`), launch steps/waves or a dedicated **Orchestrator Agent** through [PowerMods Core](../powermods-core-app/README.md), and pause/resume cleanly across machines.

Design & ADRs: [`docs/sprint-pilot/design.md`](../docs/sprint-pilot/design.md).

## What it does

### Phase 1 — Jira Sprint Cockpit, Drift & Deterministic Plan
- **Needs You & Status Drift:** Aggregates reopened Jira issues (matching `issues-app` rules, including reopened issues outside the active sprint), new comments from others (last 14 days), blocked or finished local agents, PRs with requested changes or merge conflicts, and local-vs-Jira status drift.
- **Evidence-based drift:** Matches Jira issue keys (`PROJ-123`) across local git worktrees, branches, recent commits, open GitHub PRs (`gh`), and live Herdr agent panes.
- **Human-owned Jira transitions:** Suggests `To Do → In Progress` and `In Progress → Ready to Test` (configurable per project) with one-click **Move** buttons, including required-field forms when a Jira transition screen asks for them. Never transitions Jira automatically.
- **Deterministic Waves → Tracks → Steps plan:** Orders reopened and high-priority items into Wave 1, respects `blocks` / `is blocked by` links (cycle-safe), groups subtasks sharing the same parent and repository into sequential steps, and binds active local branches to their existing track.
- **Manual Pins & Editing:** Move steps across waves (`W−` / `W+`), reorder steps within a track (`↑` / `↓`), split steps into parallel tracks, merge compatible tracks, switch a track's target repository, cycle step modes (`SDD flow`, `SDD hotfix`, `Work on it`, `Plan first`, `Investigate`), toggle **Wave Gate**, and pin placements so **Reset unpinned** preserves your choices.
- **Direct Launch via PowerMods Core:** **Start** and **Start Wave** create isolated worktrees and Herdr spaces through `powermods-core` (or open a new tab when the track already has a live space).
- **Portable Plan Files:** Saves plans as JSON under `~/.config/herdr-app/data/sprint-pilot/plans/` (configurable to a synced folder or private Git repo) while keeping local space/path bindings strictly local under `data/sprint-pilot/bindings/`.

### Phase 2 — Slack Web API, Unified Work Items & Status Bar Chip
- **Direct Slack Web API integration:** Connects directly to `https://slack.com/api/*` using a token stored exclusively in the OS Credential Manager (`herdr-slack:<workspace>` — never in `shared.json`, settings, or plan files).
- **Graceful scope validation:** Calls `auth.test` and inspects granted scopes (`x-oauth-scopes`). A **User Token (`xoxp-`)** enables `@mentions` (`search:read`), unanswered DMs (`im:read`, `im:history`), joined threads with newer replies (`search:read` or channel history scopes), Saved/Later items (`stars:read`), author names (`users:read`), and optional inline replies (`chat:write`). Bot tokens (`xoxb-`) degrade gracefully with clear notices.
- **Inline Preview & Confirmed Replies:** Preview thread replies inside Sprint Pilot, jump straight to the Slack desktop app (`slack://`), link a Slack item to an open Jira issue, snooze (`1h`) or mark handled (auto-reopens when a newer reply arrives), or send a **two-step confirmed inline reply** (`chat.postMessage`).
- **Unified Inbox & Ad-hoc Work Items:** Add meeting notes, follow-ups, or requests as first-class ad-hoc Work Items (`+ Ad-hoc`) and schedule both Slack and ad-hoc items directly into Waves/Tracks/Steps.
- **Status Bar Chip (`props.part = "status"`):** Ambient clickable chip showing live attention counts (Jira, Slack, and running waves) and running a leader-leased background Slack poll.

## Settings

In **PowerMods → Settings → Sprint Pilot**:

- **Plans folder:** Folder for portable plan/checkpoint JSON files (default `~/.config/herdr-app/data/sprint-pilot/plans`).
- **Started status:** Default suggested Jira status when local work starts on a `To Do` issue (`In Progress`).
- **Ready status:** Default suggested Jira status when work finishes with commits or a PR on an `In Progress` issue (`Ready to Test`).
- **Per-project status mappings (JSON):** Optional overrides per Jira project key, e.g. `{"PROJ":{"started":"Doing","readyForTest":"QA"}}`.
- **Default agent:** Coding agent launched for **Start** / **Start Wave** (`claude`, `codex`, `agy`, `opencode`, `copilot`).
- **Default step mode:** Execution template pre-selected for Jira steps (`sdd-flow`, `sdd-hotfix`, `work`, `plan`, `investigate`).
- **Pause between waves by default:** Sets the Wave Gate flag on newly created waves.
- **Slack workspace slug:** Workspace slug whose token is stored in the OS Credential Manager (`herdr-slack:<workspace>`).
- **Slack poll interval:** Background Slack Web API polling interval in seconds (`30–900`, default `120`).
- **Allow confirmed inline Slack replies:** Enables two-step confirmed replies inside Sprint Pilot when `chat:write` is granted.
- **AI strategy provider & model:** Headless provider (`claude`, `codex`, `agy`, `opencode`) and optional `--model` override used when clicking **AI Strategy**.
- **Orchestrator provider & model:** Interactive provider (`claude`, `codex`, `agy`, `opencode`) and optional `--model` override launched when clicking **Orchestrator**.
- **Execution agent provider, model & allowed providers:** Default provider, optional `--model`, and comma-separated list of providers the Orchestrator may assign to Steps.
- **Excluded machines:** Comma-separated machine names (or `local`) kept out of Sprint Pilot orchestration and machine suggestions.
- **Per-repo OS requirements (JSON):** Optional overrides (`{"pos":"windows","pis":"any"}`) layered over automatic Delphi / .NET Framework / cross-platform .NET / Xcode detection.
- **Max parallel agents per machine (JSON):** Optional capacity limits per machine (default `3`).
- **Git sync for Plans folder:** Shows explicit **Pull Plans** and **Push Plans** buttons in **Handover** when your Plans folder is a Git repository.
- **Machine name (handover):** Optional friendly machine identifier recorded in portable plan checkpoints.

### Phase 4 — Multi-Machine Balancing & OS-Aware Suggestions
- **Machines bar & per-Track Machine Picker:** Lists non-excluded local/remote Herdr machines with OS badges (`WIN`, `LNX`, `MAC`), online status, active agent load (`working/limit`), and repository count. Auto-detects Windows-only repos (Delphi `.dpr`/`.dproj`/`.dfm`, `.NET Framework`, `net*-windows`) vs cross-platform repos (`.NET`, Node, Rust, Go, Python), suggests balanced compatible machines per Wave, and lets you override/pin any Track manually.
- **Remote Worktree Bridge v2:** `bridge-client.mjs` accepts `--on <machine>`, validated by `powermods-core` against online `ready` machines.

### Phase 3 — AI Strategy, Orchestrator Agent & Multi-Machine Handover
- **On-demand AI Strategy (`AI Strategy`):** Refine the plan in **Fast (Metadata)** mode (default) or **Deep (Code)** mode (read-only local repo overlap scan) using a headless coding agent running detached in the background via **Herdr Core** (`hc run --bg`). Safe to close the dialog while generating — Sprint Pilot shows a full-width progress banner, elapsed timer, animated progress bar, stage checklist, live activity line, **Cancel** button, status bar chip counter, and toast + sound notifications when ready. Every proposal is strictly validated, preserves all Manual Pins, retains omitted items with warnings, and shows a **Diff Preview** with **Apply Proposal** / **Discard**.
- **Orchestrator Agent (`Orchestrator`):** Launches (or focuses) a dedicated Herdr space with a structured guardrail brief (`data/sprint-pilot/orchestrator/<planId>-brief.md`). The Orchestrator uses `bridge-client.mjs` to create worktrees exclusively through **PowerMods Core's Worktree Bridge**, resolves merge/rebase conflicts autonomously, pauses only on business ambiguity / unrecoverable errors / enabled **Wave Gates**, never writes Jira directly, and keeps local bindings separate from the portable checkpoint. Sprint Pilot polls the checkpoint every 3 s while open to reflect live updates, **Approve Gate**, and escalated `needsDecision` notes.
- **Multi-Machine Handover (`Handover`):**
  - **Pause here:** Scans active Track worktrees for uncommitted changes and unpushed commits, offers one-click **WIP Commit & Push** (never force-pushes), saves handoff notes and `pausedAt` metadata, and provides optional explicit **Pull Plans** / **Push Plans** when `Git sync for Plans folder` is enabled.
  - **Resume here:** Shows a handover banner automatically when a checkpoint was paused or updated on another computer, maps `repoRemote` values to local checkouts, and recreates missing worktrees through **PowerMods Core**.

## What it runs

- `git` (`rev-parse`, `remote get-url`, `worktree list`, `branch`, `log`) in local repositories from `repo-launcher` and open local panes.
- `gh pr list` (read-only) for repositories whose `origin` is on GitHub.
- OS credential store (`powershell` PasswordVault, `security`, or `secret-tool`) to read the existing Jira token (`herdr-jira:<site>`) and store/read the Slack token (`herdr-slack:<workspace>`).
- `fetch()` to your Jira Cloud site (reads active sprint/reopened issues; transitions only on click) and `https://slack.com/api/*` (reads mentions/DMs/threads/saved items; posts replies only after two-step confirmation).
- `powershell` (`Start-Process`), `open`, or `xdg-open` to open HTTPS or `slack://` links.
- `powermods-core` (`worktrees().bases` and `worktrees().create`) when you click **Start**, **Start Wave**, or **Recreate Worktrees & Resume**; `bridge-client.mjs` calls the local **PowerMods Core Worktree Bridge** from the Orchestrator Agent.
- Headless coding agent (`claude`, `codex`, `agy`, or `opencode`) only on demand when clicking **Run AI Refinement** (writes proposal JSON inside a temp folder on Windows so sandboxes stay clean).
- `git` (`status`, `add`, `commit`, `push`, `pull --rebase --autostash`, `fetch`, `rev-list`, `rev-parse`) only when you trigger WIP handover pushes, Plans folder Git sync, or worktree rehydration (never force-pushes).
- Files: portable plan JSON under `Plans folder`; local bindings, `local-state.json`, `slack-cache.json`, and Orchestrator briefs under `~/.config/herdr-app/data/sprint-pilot/`.

## Install

1. Copy `mods/sprint-pilot/` to `~/.config/herdr-app/mods/sprint-pilot/` (`mod.json` before `main.js`).
2. Add the panel entry to `~/.config/herdr-app/dock/panels.json`:

   ```json
   { "id": "sprint-pilot", "label": "Sprint Pilot", "icon": "mods/sprint-pilot/pilot.svg", "mod": "sprint-pilot" }
   ```

3. Add the status bar chip block to `status-row` in your layouts (`main-dock.json`, `kanban.json`, `agent-wall.json`):

   ```json
   { "id": "sprint-pilot-status", "type": "block", "content": { "mod": "sprint-pilot", "props": { "part": "status" } }, "size": { "px": 168 } }
   ```

4. Run `herdr-app check ~/.config/herdr-app/mods/sprint-pilot`.
5. Preview with sample data anytime via `herdr-app do mod.open --name sprint-pilot` and `herdr-app do sprint-pilot.demo` (`strategy-demo`, `handover-demo`, and `status-demo` are also available).
