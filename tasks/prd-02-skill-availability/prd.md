# PRD — Skill Availability for Agent Launchers

## Problem and context

Herdr mods that launch coding agents with skill commands (starting with the `issues-app` **Start agent** dialog, which defaults to `/sdd-triar` and `/sdd-hotfix` for Jira issues) assume the referenced skill is already discoverable by the chosen agent harness (`claude`, `codex`, `agy`, `opencode`). In practice, new git worktrees start with zero skill Links, a skill may exist in the Catalog or a cached Source clone without being linked in the current project, a skill may exist only in another harness's global folder, and Codex rejects `/skill` in favor of `$skill`.

This feature introduces a shared availability and linking service owned by `skill-bundles`, automatic Manifest syncing for new worktrees in `powermods-core`, and proactive inline checks with Codex prefix adaptation in the `issues-app` `AgentDialog`.

## Outcomes and metrics

| ID | Expected outcome | Metric or evidence |
| --- | --- | --- |
| OBJ-01 | Agents launched from `issues-app` `AgentDialog` (in open spaces or new worktrees) reliably have required skills discoverable across `claude`, `codex`, `agy`, and `opencode`. | Unit/integration tests pass for all 4 harnesses + local/remote path resolution + Codex `/skill` → `$skill` rewrite. |
| OBJ-02 | New worktrees created by `powermods-core` start with their project Manifest (`skills.yaml`) already linked without manual setup commands or polluting `git status`. | Integration test proves Manifest Links and `.git/info/exclude` are created in a new worktree before `prepare`/setup while Git remains clean. |

## Stories and journeys

| ID | User | Need | Benefit | Flow or edge |
| --- | --- | --- | --- | --- |
| US-01 | Developer starting a Jira issue agent | See inline whether the prompt's skill (e.g., `/sdd-triar`) is available for the selected harness, account, and target (`New worktree` vs `Open space`). | Avoid broken sessions when a skill or Bundle is missing. | Missing in Manifest, present in Catalog (single or multiple Bundles), present in Source clone, Local Conflict, not found, or `skill-bundles` disabled. |
| US-02 | Developer creating a new worktree | Have `skills.yaml` auto-linked and confirmed Extra skills linked via `prepare` without editing `skills.yaml` inside the feature branch. | Worktree starts ready with a clean diff for the PR. | Projected availability excludes main checkout Extra skills. |
| US-03 | Developer using Codex | Have recognized `/skill` invocations automatically rewritten to `$skill` on launch. | `/sdd-triar` and `/sdd-hotfix` work on Codex without manual edits. | Non-Codex harnesses keep `/skill`. |

## Functional requirements

| ID | Requirement | Acceptance criterion |
| --- | --- | --- |
| FR-01 | `skill-bundles` exposes a versioned `globalThis.skillBundles` service (`version`, `alive()`, `inspect()`, `ensure()`, `syncManifest()`, `extractPromptSkills()`, `adaptPromptForAgent()`), consumed via a dedicated synced client `skill-bundles-app/client/skills-client.js` (synced by `tools/sync-skills-client.mjs`). | Calling `skills-client.js` helpers works when `skill-bundles` is alive, detects version mismatch, and degrades gracefully (returning unavailable status without throwing) when `skill-bundles` is disabled or unmounted. `node tools/sync-skills-client.mjs --check` exits 0. |
| FR-02 | Hybrid skill detection extracts `/skill` and `$skill` references at prompt start or line/section start and accepts an explicit `skills: [...]` list; filters harness built-in commands (e.g., `/help`, `/compact`, `/plan`, `/clear`, `/model`, `/status`, `/init`, `/config`, `/plugin`, `/skills`, `/resume`) and non-skill path tokens while keeping unrecognized leading `/skill` invocations surfaced as `not_found`. | Pure extraction tests confirm built-ins and file paths (e.g., `/api/v1`, `/src/app.js`) are ignored, explicit `skills` are included and deduplicated, and an unknown leading `/my-missing-skill` is returned as a Skill Requirement. |
| FR-03 | Availability check is harness- and account-aware for `claude`, `codex`, `agy` (Antigravity), and `opencode`, honoring `CLAUDE_CONFIG_DIR` / `CODEX_HOME`, both locally and on remote spaces (`on`), including Antigravity's `.agents/skills.json` + `.agents/skills-roots/` requirement on Windows. | Tests verify a skill present only in `~/.claude/skills` is reported available for `claude` and missing for `codex`/`agy`; custom `CODEX_HOME`/`CLAUDE_CONFIG_DIR` overrides are honored; Windows `agy` checks `.agents/skills.json`. |
| FR-04 | When inspecting for a new worktree (`projected: true`) before the directory exists, availability is projected strictly from `(Manifest skills.yaml targets + Git-tracked Local skills + selected harness/account global skills)`, excluding Extra skills of the main checkout. | Test proves an Extra skill linked only in the main checkout is reported missing in `projected: true` mode, whereas a Manifest skill and a Git-tracked Local skill are reported available. |
| FR-05 | Missing skills resolve in layers: `Missing` in Manifest → link; `Conflict` with Local skill → treat as available with subtle note (never overwrite); in Catalog → default to full Bundle with `"Only <skill>"` option (if in multiple Bundles, multi-select chips pre-selecting the Bundle with fewest missing skills, tie-breaking by smallest total size then name); only in cached Source clone → offer linking from that Source; not found anywhere or `skill-bundles` unavailable → non-blocking warning with shortcut to `skill-bundles`. Default persistence is **Extra skill** (`.git/info/exclude`, clean `git status`); optional *"Save to `skills.yaml`"* is offered only in Open space, never in a new worktree. | Tests cover every resolution state, multi-bundle tie-break selection, Extra link creation with clean `git status`, and confirm `persist` is disallowed/ignored for new worktrees. |
| FR-06 | `powermods-core` auto-links a repository's `skills.yaml` inside every newly created worktree in `runCreate` (after `copyIgnored`, before `prepare` and setup commands) when `skill-bundles` is alive, controlled by `powermods-core.autoLinkSkills` (boolean, default `true` in `kit.json`). Failures warn and do not abort worktree creation. | Integration test proves Manifest Links are created when `autoLinkSkills` is enabled and skipped when `false` or when `skill-bundles` is unavailable; a failing sync logs/notifies a warning and still completes worktree creation. |
| FR-07 | `issues-app` `AgentDialog` runs a debounced availability check whenever prompt, mode, agent, account, target (`worktree` vs `space`), repo, or space changes; renders inline status/controls only when the prompt requires at least one skill; never writes to disk before **Start agent** is clicked; applies selected Extra links via `prepare` (new worktree) or before `tab.new` (open space). | Component/helper tests validate state derivation, selection toggling (Bundle vs Only skill, multi-bundle, Save to `skills.yaml` hidden for worktree), non-blocking Start, and `herdr-app check` passes on installed copies. |
| FR-08 | When the chosen agent is `codex`, recognized `/skill` invocations in the prompt are automatically adapted to `$skill` on launch (with an inline note in the dialog); `claude`, `agy`, and `opencode` keep `/skill`. | Pure rewrite tests confirm `/sdd-triar --jira ABC-1 --modo auto` becomes `$sdd-triar --jira ABC-1 --modo auto` for `codex`, stays `/sdd-triar ...` for other harnesses, and leaves non-skill paths untouched. |

## Non-functional requirements

| ID | Attribute | Limit or criterion |
| --- | --- | --- |
| NFR-01 | Domain documentation | Update `skill-bundles-app/CONTEXT.md` (`Skill Requirement`, `Skill Availability`, `Projected Worktree`, `Worktree Sync`) and create `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md`. |
| NFR-02 | Cross-platform & remote parity | Works locally on Windows/macOS/Linux and over remote spaces (`on`), respecting NTFS junctions and `.agents/skills.json` for `agy` on Windows. |
| NFR-03 | Non-blocking & resilient | Availability checks never block typing or clicking **Start agent**; missing/disabled `skill-bundles` or link errors degrade gracefully with clear messages. |

## User experience

- When a prompt has no detected Skill Requirements, `AgentDialog` renders nothing extra (zero visual noise).
- When a skill is detected:
  - All available (including Local `Conflict` note): compact inline green/muted status line.
  - Missing in Manifest / Catalog / Source clone: inline section inside **Task** (below prompt) showing what will be linked on **Start agent**, pre-selected as **Extra skill** (Bundle chip(s) or `"Only <skill>"`). In **Open space** only, an unchecked `"Save to skills.yaml"` toggle appears.
  - Not found or `skill-bundles` unavailable: non-blocking yellow warning with a link button to open `skill-bundles` (does not disable **Start agent**).
  - Codex selected with rewritten `/skill` → `$skill`: subtle inline note showing the adapted invocation prefix.
- No files or links are written until the user clicks **Start agent**.

## Constraints and dependencies

- All repository text (code, UI strings, comments, docs, ADRs) must be written in English (`AGENTS.md`).
- Mods cannot import files outside their own mod folder; cross-mod service calls use `globalThis.skillBundles` (same pattern as `globalThis.powermods`), with a synced `skills-client.js`.
- Worktree creation goes exclusively through `powermods-core` (`worktrees().create()`).
- Follow `herdr-mods.disabled` check (`kitOff()`) when exposing and calling `skill-bundles`.
- Installed copies in `~/.config/herdr-app/mods/` must be updated before running `herdr-app check` (never run `herdr-app check` on repository folders).

## Out of scope

- Migrating `issues-app/mods/issues/actions-store.js` (`scanSkills`), `issues-app/mods/prs/agent-dialog.js`, `pilot-app`, `spec-board-app`, `automations-app`, `quick-actions-app`, or `repo-launcher-app` (deferred to follow-up deliveries).
- Per-harness session CLI flag injection (`--add-dir`, `--plugin-dir`, `OPENCODE_CONFIG_CONTENT`).
- Editing `skills.yaml` inside newly created worktrees.
- Automatic cleanup/removal of Extra skills when an agent session closes.

## Assumptions and sources

- Source: 3-round `/grill-with-docs` session confirmed by user (`tasks/prd-02-skill-availability/workflow.md#d-grill-01`).
- Source: `skill-bundles-app/CONTEXT.md` and `skill-bundles-app/docs/adr/0002-links-to-the-clone.md`.
- Source: CLI flag verification run on installed `agy`, `claude`, `codex`, and `opencode` binaries plus official OpenCode JSON schema (`https://opencode.ai/config.json`) and Antigravity CLI docs (`https://antigravity.google/docs/cli/reference.md`).
- Assumption: `globalThis` remains shared across mods loaded in the same Herdr window (same documented trade-off as `powermods-core-app/DESIGN.md`).

## PRD acceptance gate

- [x] Every requirement has an ID and an observable criterion.
- [x] Metrics, boundaries, and out-of-scope items are explicit.
- [x] Internal rules came from the user or an identified project source.
- [x] Implementation details remain in the TechSpec.
