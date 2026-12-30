# ADR 003 — Safe Final Cleanup of Merged Pilot-Created Worktrees

- **Status:** Accepted
- **Date:** 2026-12-29

## Context
Parallel agent execution creates many git worktrees that accumulate and consume disk space if left behind after branches merge.

## Decision
Add a final Cleanup phase (automatic on Batch completion, per-batch `Clean merged`, and global `Sweep merged`) that deletes **only** clean worktrees created by Pilot (`createdByPilot === true`, `mode === "new"`, never main checkouts or reused spaces) proven merged via `git merge-base --is-ancestor` OR `gh pr list --state merged` (covering Squash/Rebase merges). Removal goes exclusively through `powermods-core` (`worktrees().remove`), followed by deleting only the local git branch (`git branch -D`). Remote branches are never deleted.

## Consequences
- Disk usage stays bounded without risking uncommitted work or unmerged branches.
- Every removed or skipped worktree is audited in the Batch `Report`.
