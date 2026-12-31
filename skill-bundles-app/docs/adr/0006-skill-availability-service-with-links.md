# 0006: Skill availability service using Links

Status: accepted (2026-12-31).

## Context

Mods that launch coding agents with skill commands (starting with the `issues-app` **Start agent** dialog, which defaults to `/sdd-triar` and `/sdd-hotfix` for Jira issues) assume the referenced skill is discoverable by the chosen harness (`claude`, `codex`, `agy`, `opencode`).

Four constraints shape the design:

1. **Fresh worktrees have no Links.** `powermods-core` creates worktrees without running `link-skills.mjs`, so even a project with a committed `skills.yaml` starts unlinked until a user configures a manual setup command.
2. **Workflow skills depend on sibling skills.** Invoking `/sdd-triar` or `/sdd-hotfix` calls other skills from the `sdd` (or `release`) Bundle; exposing a single isolated folder breaks mid-flow.
3. **Per-harness session flags are asymmetric and fragile.**
   - **Codex (`codex`)** has no CLI flag for arbitrary extra skill directories (`--add-dir` only expands writable sandbox paths; `-c skills.config` only toggles already-discovered skills; overriding `CODEX_HOME` breaks auth/sessions and collides with multi-account selection).
   - **Claude Code (`claude`)** `--plugin-dir` namespaces skills (`/plugin:skill`), breaking `/sdd-triar`; `--add-dir` grants file access to the whole staged folder.
   - **Antigravity (`agy`)** ignores NTFS directory junctions directly under `.agents/skills` on Windows (requiring `.agents/skills.json` + `.agents/skills-roots/`), and `--add-dir` adds the folder as an Active Workspace.
   - **OpenCode (`opencode`)** supports `OPENCODE_CONFIG_CONTENT` with a `skills` array, which still requires staging folders per session and wrapping environment variables.
4. **Codex invocation syntax differs.** Codex rejects `/skill-name` as an invalid slash command and requires `$skill-name`.

## Decision

- **Unified Links via `skill-bundles`.** Instead of per-harness session CLI flags or environment wrappers, all missing skills are made available through **Links** created by `link-skills.mjs` and hidden in `.git/info/exclude`. Every harness (`claude`, `codex`, `agy`, `opencode`) and remote machine (`on`) shares one mechanism.
- **Versioned service on `globalThis.skillBundles`.** `skill-bundles` registers `globalThis.skillBundles` (`version: 1`) with `alive()`, `inspect()`, `ensure()`, `syncManifest()`, `extractPromptSkills()`, and `adaptPromptForAgent()`. Consumers call it through a synced client (`skill-bundles-app/client/skills-client.js`, copied by `tools/sync-skills-client.mjs`) and degrade gracefully when `skill-bundles` is disabled or unmounted.
- **Two-level worktree sync.** `powermods-core` performs automatic **Worktree Sync** for the project's Manifest (`skills.yaml`) in every newly created worktree (before `prepare` and setup commands, gated by `powermods-core.autoLinkSkills`, default `true`). Calling dialogs apply user-confirmed **Extra skill** or Bundle Links inside the `prepare` callback.
- **Projected Worktree check.** Before a new worktree exists on disk, **Skill Availability** is evaluated strictly from the Manifest skills, Git-tracked Local skills, and the selected harness/account global skills — excluding Extra skills of the main checkout.
- **Harness- and account-aware discovery.** `link-skills.mjs` `op: "availability"` checks each harness's exact project and global/account roots (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, and Windows `.agents/skills.json` for `agy`).
- **Bundle granularity by default, Extra persistence by default.** Missing Catalog skills offer their full Bundle with an `"Only <skill>"` option (multi-bundle skills expose multi-select chips pre-selecting the Bundle with fewest missing skills, then smallest size, then name). Nothing is written before the user clicks **Start agent**. Persistence defaults to Extra skills (`.git/info/exclude`, clean `git status`); `"Save to skills.yaml"` is offered only in Open space, never in a new worktree.
- **Codex prefix adaptation.** When the selected agent is `codex`, recognized `/skill` invocations are rewritten to `$skill` on launch. Other harnesses keep `/skill`.

## Alternatives considered

| Alternative | Why rejected |
| --- | --- |
| Per-harness session injection (`--add-dir`, `--plugin-dir`, `OPENCODE_CONFIG_CONTENT`) | Does not work for Codex; adds staging directories, environment wrappers, Active Workspace pollution in `agy`, and slash namespacing breakage in Claude `--plugin-dir`. |
| Host the availability service in `powermods-core` | Couples unrelated domains (worktree lifecycle vs. Catalog/Clone/Manifest/source management). |
| Inherit main checkout Extra skills into new worktrees | Leaks temporary task-specific skills into unrelated branches and hides missing Manifest declarations. |
| Edit `skills.yaml` inside newly created worktrees | Leaves the new branch dirty before the agent starts and risks committing unintended Manifest changes in issue/hotfix PRs. |

## Consequences

- One mechanism works across all four harnesses, Windows/macOS/Linux, and remote machines (`on`).
- Every new worktree created through `powermods-core` receives its Manifest Links automatically with a clean `git status`.
- Pure text helpers (`extractPromptSkills`, `adaptPromptForAgent`) live in `skills-client.js`, so detection and Codex prefix adaptation work even if `skill-bundles` is disabled.
- Relies on Herdr sharing `globalThis` across mods in the same window (same documented trade-off as `powermods-core-app/DESIGN.md`); version and `alive()` checks prevent hard failures if the service is missing or outdated.
