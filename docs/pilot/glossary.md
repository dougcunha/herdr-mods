# Pilot Glossary

- **Batch:** An independent execution front/lot containing ordered Waves and Tasks, tracked as `draft`, `running`, `paused`, or `done`.
- **Staging Batch:** The single active `draft` Batch (`isStaging: true`) that receives issues sent silently from `issues`. Auto-created if missing.
- **Batch title:** The name of the Batch for people. AI Strategy suggests it until the person types one (`titleLocked`). The batch code (`[CODE]`) is the short prefix of the tabs.
- **Wave:** An ordered stage (`1, 2, 3...`) inside a Batch. Waves advance automatically unless `pauseAfter: true` is set.
- **Task:** An executable unit inside a Wave backed by a Jira issue, GitHub issue, or manual title.
- **Worktree mode:**
  - `new`: Creates a fresh worktree via PowerMods Core (`worktrees().create`). Eligible for Cleanup when clean and merged.
  - `existing`: Opens a tab inside an already-open space/worktree without creating a git worktree. Never cleaned by Pilot.
  - `share`: Reuses another task's worktree inside the same Batch and executes sequentially after it.
- **Pinned field (`lockedFields`):** A task field manually edited or pinned by the user that AI Strategy must preserve unchanged.
- **Deterministic supervisor:** Zero-token timer loop inside the always-mounted `pilot-status` chip that drains `pilot.inbox`, dispatches queued tasks within concurrency caps, detects rate limits via `hc read`, triggers fallback tabs, builds reports, and runs cleanup.
- **Fallback chain:** Ordered list of `{ provider, model, effort, accountDir }` profiles used automatically when a running worker hits token/rate-limit exhaustion.
- **Instruction files:** `ORCHESTRATOR.md` (rules for the Orchestrator) and `WORKER.md` (rules for every worker) in the workspace folder. They hold the permanent rules. The brief is a copy for 1 batch.
- **Decision:** A choice that the Orchestrator made alone during a batch (`decisions` in the Batch JSON). It explains the past; it is not a rule.
- **Learning:** A correction, error, question or defect of Pilot that the Orchestrator logged with evidence (`learnings` in the Batch JSON). It is `logged`, `applied` (it became a rule or an issue) or `declined`.
- **Manual improvement:** The Orchestrator changes an instruction file during the batch because the user explicitly asked for it. Always on.
- **Self-improvement:** The step after the final summary where the Orchestrator proposes rules from the learnings. A switch per batch (`selfImprovement`).
- **Cleanup:** Final safety-checked removal of clean, merged Pilot-created worktrees (via PowerMods Core) and their local git branches only.
