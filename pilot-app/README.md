# Pilot (`pilot-app`)

Multi-batch AI task orchestrator for Herdr. Select issues in **Issues** and send them silently to Pilot's **Staging** Draft, configure Waves and per-task execution parameters inline (or pre-fill with AI Strategy), launch deterministically with zero idle LLM cost or with an optional Orchestrator Agent, recover automatically from rate-limit stops via fallback profiles, inspect the final AI completion report, and automatically clean up merged Pilot-created worktrees and local branches.

## Features

- **Silent staging from `issues`:** Toggle **Select** in `issues` (Jira & GitHub), pick items across filters/projects, and click **Send to Pilot**. Duplicates are skipped and rows already in Pilot display a `Pilot` badge.
- **Multi-batch workspace:** Left sidebar groups Batches into **Running**, **Draft**, and **Done** with progress and blocked counts, **New** batch, and global **Sweep merged**. Drag its right edge to change the width; Pilot keeps it.
- **Batch title:** Click the pencil next to the title to rename a batch, at any time. **AI Strategy** suggests a title from the tasks, and **Apply** sets it. A title that you typed stays. Clear it to let AI Strategy suggest one again.
- **2-level `Waves → Tasks`:** Tasks in the same Wave targeting different worktrees run in parallel; tasks sharing a worktree (`share` or `existing`) run sequentially. Toggle **Pause after wave** per Wave.
- **Inline task editor:** Expand any task to configure repository, machine, worktree mode (`new`, `existing`, `share`), agent provider/model/effort, command preset chips (`SDD flow`, `SDD hotfix`, `Work`, `Plan`, `Investigate`, `Custom`), editable command input, and AI pin locks.
- **AI Strategy (`Fast` & `Deep`):** Runs detached via `hc run --bg`, respects pinned fields, validates acyclic worktree sharing, and shows a diff preview (`Apply` / `Discard`).
- **Skill check and Codex:** The task editor checks the skills that the command calls, with the Skill Bundles service, and keeps your choice in the task. The launch links it. Codex tasks get `$skill`. With the Orchestrator, Pilot changes the prefix in the brief, links the skills of existing spaces at the start, and puts the `--skills` and `--bundles` flags of each new worktree in the brief.
- **Jira checklist:** **Checklist** in a Jira task opens the checklist dialog of `issues`, with **Actions…** for issue actions. Actions run in the repository of the task; an interactive one opens a space there when none is open.
- **Start gate:** **Start batch** and **Start with Orchestrator** stay dimmed until each task has its execution strategy: repository and branch (new worktree), open space (`existing`) or parent task (`share`), agent and command. A click shows the empty fields and opens the first incomplete task. Model, effort, base branch, account and fallback keep their defaults.
- **Hybrid execution:**
  - **Batch history** lets you check individual rows or choose **Select all** in Done or Archived. Switching sections replaces the selection. Archive, restore or delete from the sidebar. Deletion requires confirmation and leaves Git branches and worktrees intact.
  - **Run again** copies a finished batch into a draft. Expand a completed task and choose **Retry** to copy just that task. Review the draft before starting. New worktrees get a branch suffix if deletion was not confirmed. A single retry of a shared task uses a new worktree.
  - **Completion checks** require observed activity in the current deterministic launch. Implementation tasks also need a new commit with changes since launch. Unverified results stay blocked for review. A missing terminal after the startup grace period fails the task. Automatic cleanup skips batches with failed or unverified deliveries.
  - **Deterministic supervisor (default `Start`):** Runs inside the always-mounted `pilot-status` chip (zero idle LLM tokens), enforces concurrency caps (`pilot.maxConcurrent`, default `4`), tracks native `working` / `done` / `blocked` states, notifies on `blocked`, and automatically switches stalled rate-limited tabs to the next profile in `pilot.fallbackChain` inside the same worktree.
  - **Optional Orchestrator (`Orchestrator`):** Launches an interactive Orchestrator Agent tab obeying the exact batch config and `bridge-client.mjs` for PowerMods Core worktrees.
  - **Open the Orchestrator again:** A started batch has an **Orchestrator** button. It shows the terminal of the agent. After the agent closes, it resumes the same session (Claude Code, Codex, Antigravity or OpenCode). Pilot sets the id of a Claude session. For the other agents it reads the id that the [agent-resume](../agent-resume-app) mod writes on the terminal.
  - **Learnings and better instructions:** The Orchestrator logs your corrections, repeated errors and obstacles in the batch. The **Report** tab shows them under **Learnings**.
    - **Manual:** Ask the Orchestrator to change its instructions ("update your instructions to always ask before you delete a PRD"). It edits `ORCHESTRATOR.md` or `WORKER.md` at once. Other corrections only go to the log.
    - **Self-improvement:** Turn on the **Self-improvement** switch of the batch, next to **Auto-merge PR**. You can change it until the batch ends. After the final summary, the Orchestrator proposes permanent rules, 1 question per rule, and offers an issue for a defect of Pilot. **Settings → Pilot → Self-improvement by default** sets the switch of new batches.
    - In both cases it works in a new clone of the remote and asks for a PR or a direct push. You merge the PR.
- **Final Report:** Structured deterministic metrics plus detached AI executive summary with **Regenerate summary** and **Copy Markdown**.
- **Safe Cleanup phase:** Runs automatically on Batch completion and on demand via **Clean merged** or **Sweep merged**. Deletes **only** clean, merged Pilot-created worktrees (verified by `git merge-base --is-ancestor` OR `gh` `MERGED` PR) via PowerMods Core (`worktrees().remove`), then deletes only the local git branch (never remote branches, main checkouts, reused spaces, or dirty worktrees).

## Settings (`mods-hub`)

Configured under **PowerMods → Settings → Pilot** (`mods/pilot/kit.json`). Preferences are stored in `shared("pilot.*")` keys and read live.

## Tests

```bash
node --test pilot-app/tests/*.test.mjs issues-app/tests/pilot-stage.test.mjs
```
