# Pilot Design

## Overview

Pilot (`pilot-app` / `mods/pilot`) replaces the earlier unpublished cockpit prototype with a focused multi-batch AI task orchestrator. Instead of pulling Jira sprints, Slack threads, and status drift into one dense screen, Pilot acts as a clean execution workbench fed quietly from `issues`.

## Architecture

- **Staging contract (`shared()`):**
  - `issues-app/mods/issues/pilot-stage.js` writes normalized Jira/GitHub items to `shared("pilot.inbox")` without opening Pilot.
  - Pilot publishes active `dedupeKey` strings to `shared("pilot.activeKeys")` so `issues` displays a `Pilot` badge and skips duplicates.
- **Persistence (`~/.config/herdr-app/data/pilot/batches/`):**
  - One JSON file per Batch plus `index.json`, written through `readTextFile`/`writeTextFile` (safe on Windows junctions and PowerDock).
- **2-level model (`Waves → Tasks`):**
  - `model.js` defines Batches, Waves, Tasks, command presets (`sdd`, `hotfix`, `work`, `plan`, `investigate`, `custom`), and lock toggles.
  - `scheduler.js` computes runnable tasks respecting Wave order, `pauseAfter` gates, worktree mutual exclusion, `shareWithTaskId` dependencies, and per-machine concurrency caps (default `4`).
- **AI Strategy (`strategy-model.js`, `strategy.js`):**
  - Detached `hc run --bg --no-parent` job (`Fast` metadata+catalog or `Deep` local repo inspection via `--add-dir`).
  - Validates acyclic `shareWithTaskId`, allowed providers, and preserves `lockedFields`.
- **Hybrid execution (`supervisor.js`, `launch.js`, `fallback-model.js`, `orchestrator.js`):**
  - Default deterministic supervisor lives in `pilot-status` (`props.part === "status"`), protected by a 15 s shared leader lease (`pilot.supervisorLeader`).
  - Periodic `hc read --lines 40` tail checks run `detectRateLimit()`, opening the next fallback profile in the same worktree/space with a continuation prompt.
  - Optional Orchestrator mode launches an interactive agent with a guardrail brief referencing `bridge-client.mjs` for PowerMods Core worktrees.
- **Instruction updates (`improvement-model.js`):**
  - The brief names the instruction files and has the rules for the learning log, the manual improvement and the self-improvement (ADR 004).
  - The Orchestrator writes `decisions` and `learnings` straight into the batch file. `saveBatch` keeps both lists of the file, and the switch goes through `patchBatch`, which changes only its field.
  - The Report reads `learnings` from the batch, not from `batch.report`, because the rules come after the report.
- **Final Report & Cleanup (`report-model.js`, `report.js`, `cleanup-model.js`, `cleanup.js`):**
  - Completion generates immediate structured metrics, launches a detached AI executive summary, and (when `pilot.autoCleanup !== false`) cleans eligible merged Pilot-created worktrees.
  - Cleanup requires `createdByPilot === true`, `worktree.mode === "new"`, non-main checkout, clean `git status --porcelain`, and merge proof via EITHER `git merge-base --is-ancestor` OR `gh pr list --state merged`. Removal uses `worktrees().remove()` exclusively, followed by `git branch -D` (local only).
