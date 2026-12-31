# TechSpec — Skill Availability for Agent Launchers

## Sources and traceability

- PRD: `tasks/prd-02-skill-availability/prd.md`
- Applicable instructions, rules, and skills: `AGENTS.md`, `sdd-lean` workflow (`workflow.md`)
- Domain & architecture docs: `skill-bundles-app/CONTEXT.md`, `skill-bundles-app/docs/adr/0002-links-to-the-clone.md`, `powermods-core-app/DESIGN.md`
- Evidence in existing code:
  - `skill-bundles-app/mods/skill-bundles/link-skills.mjs` (`read`, `apply`, `clonesOf`, `desiredSkillsIndex`, `syncSkillsIndex`, `main`)
  - `skill-bundles-app/mods/skill-bundles/main.js` (`SkillBundles`, `KEY`, `kitOff`, `C.place`, `C.linkScript`)
  - `skill-bundles-app/mods/skill-bundles/catalog.js` (`place`, `linkScript`, `ensureClone`, `ensureSource`)
  - `powermods-core-app/mods/powermods-core/api.js` (`globalThis.powermods` registration pattern)
  - `powermods-core-app/mods/powermods-core/worktree.js` (`runCreate`, `prepare` callback)
  - `powermods-core-app/mods/powermods-core/kit.json` (settings schema)
  - `tools/sync-core-client.mjs` (client sync pattern)
  - `issues-app/mods/issues/agent-dialog.js` (`AgentDialog`, `start`, `create`, `render`)
  - `issues-app/mods/issues/prompts.js` (`DEFAULTS.sdd`, `DEFAULTS.hotfix`)
  - `issues-app/mods/issues/agent-accounts.js` (`ACCOUNT_AGENTS`, `buildAgentLaunch`)

## Solution summary

Implement a versioned, harness-aware Skill Availability and linking service exposed by `skill-bundles` on `globalThis.skillBundles` and consumed through a dedicated synced client (`skill-bundles-app/client/skills-client.js`). The filesystem engine lives inside `skill-bundles-app/mods/skill-bundles/link-skills.mjs` (two new ops: `availability` and `sync-manifest`) so both local and remote spaces (`on`) share one dependency-free implementation.

In `powermods-core`, `runCreate` performs automatic **Worktree Sync** of the project Manifest (`skills.yaml`) after `copyIgnored` and before `prepare`/setup commands, controlled by `powermods-core.autoLinkSkills` (default `true`). In `issues-app`, a small dedicated module (`skill-check.js`) integrates into `AgentDialog` to run debounced availability checks, render inline resolution controls (Extra skill by default; optional `"Save to skills.yaml"` only in Open space), apply confirmed Links on **Start agent**, and rewrite recognized `/skill` invocations to `$skill` for Codex.

## Technical decisions

| ID | PRD obligations | Decision | Reason and evidence | Alternatives and trade-offs |
| --- | --- | --- | --- | --- |
| DEC-01 | FR-01, FR-03, NFR-02 | Use project/worktree **Links** via `skill-bundles` (`link-skills.mjs` + `.git/info/exclude`) as the sole mechanism for all 4 harnesses. | Codex has no CLI flag for extra session skill dirs (`--add-dir` is sandbox-only, `CODEX_HOME` breaks auth/accounts); Claude `--plugin-dir` namespaces skills (`/plugin:skill`); `agy` ignores junctions on Windows without `.agents/skills.json` and `--add-dir` pollutes Active Workspaces; OpenCode env var requires staged folders. | Hybrid session-flag injection rejected for added complexity and Codex mismatch. |
| DEC-02 | FR-01, NFR-03 | Register `globalThis.skillBundles` (`version: 1`) from a new `skill-bundles-app/mods/skill-bundles/service.js` mounted by `main.js`, consumed via `skill-bundles-app/client/skills-client.js` copied by `tools/sync-skills-client.mjs`. | Matches `powermods-core/api.js` and `tools/sync-core-client.mjs`; keeps `skill-bundles` owner of Catalog, Clone, remote `place(on)`, and `link-skills.mjs`. | Putting logic in `powermods-core` would couple unrelated domains; direct script invocation duplicates settings/remote resolution. |
| DEC-03 | FR-06, FR-07 | Two-level worktree sync: `powermods-core` `runCreate` calls `syncManifest` (gated by `powermods-core.autoLinkSkills`, default `true`, non-fatal warning on error); `issues-app` `AgentDialog` links confirmed Extra skills/Bundles in `worktrees().create({ prepare })`. | All worktree-creating mods benefit automatically from Manifest sync, while task-specific Extra skills stay scoped to the calling dialog with explicit consent. | Doing everything in `issues-app` leaves other mods' worktrees unlinked until migrated. |
| DEC-04 | FR-04 | Add `projected: true` mode in `link-skills.mjs` `op: "availability"` that computes availability strictly from `(Manifest skills.yaml targets + Git-tracked Local skills + harness/account global skills)`, ignoring main checkout Extra skills. | Prevents false positives when an Extra skill exists only in the main checkout before the new worktree exists on disk. | Inheriting main checkout Extra skills would silently leak temporary skills across branches. |
| DEC-05 | FR-03, NFR-02 | Implement harness- and account-aware discovery in `link-skills.mjs` `op: "availability"` covering `claude`, `codex`, `agy`/`antigravity`, `opencode`, and fallback. | Runs via `node` on the target machine (`on`), accurately checking Windows junctions and `.agents/skills.json` + `.agents/skills-roots/` for `agy`. | Checking only in the mod JS host cannot access remote machines or arbitrary filesystem roots cleanly. |
| DEC-06 | FR-02, FR-08 | Keep `extractPromptSkills(text, explicitSkills)` and `adaptPromptForAgent(text, agentKey, knownSkills)` as pure functions in `skills-client.js` (also re-exported by `globalThis.skillBundles`). | Extraction and Codex `/`→`$` rewrite remain deterministic, unit-testable, and functional even when `skill-bundles` is disabled or unmounted. | Putting pure text parsing only behind `skill-bundles` would break Codex rewrite when the mod is off. |
| DEC-07 | FR-01, FR-07 | Absorb new logic into new cohesive modules (`skill-bundles/service.js`, `issues/skill-check.js`) rather than refactoring large existing files (`main.js`, `link-skills.mjs`, `agent-dialog.js`). | Existing files are above 300 lines, so keeping edits minimal avoids preparatory refactoring risk and preserves existing behavior. | Preparatory refactoring of `agent-dialog.js` / `link-skills.mjs` / `main.js` would expand blast radius beyond `sdd-lean`. |
| DEC-08 | FR-05, FR-07 | Enforce persistence guardrail in both UI and service: `persist: true` (`skills.yaml` update) is only shown and honored when `target === "space"`; new worktree launches always force Extra skill persistence. | Prevents dirtying `skills.yaml` in a fresh feature/hotfix branch before the agent even starts. | Allowing `skills.yaml` edits inside new worktrees risks unintended PR diffs. |

## Components and flow

| ID | Component | New or modified | Responsibility | Dependencies |
| --- | --- | --- | --- | --- |
| CMP-01 | `skill-bundles-app/mods/skill-bundles/link-skills.mjs` | Modified | Add `op: "availability"` (harness/account scan, projected worktree support, layered Catalog/Bundle/Source lookup) and `op: "sync-manifest"` (idempotent link of Manifest `Missing` skills and Copies + `.agents/skills.json` index update). | Node built-ins only |
| CMP-02 | `skill-bundles-app/mods/skill-bundles/service.js` + `main.js` | New + Modified | Register `globalThis.skillBundles` (version 1) implementing `alive`, `inspect`, `ensure`, `syncManifest`, `extractPromptSkills`, `adaptPromptForAgent`, wrapping `C.place(on)`, `C.linkScript`, `formatManifest`/`writeFileOn`, and respecting `kitOff()` + `skill-bundles.job`/`skill-bundles.changed`. | `CMP-01`, `catalog.js`, `manifest.js`, `remote.js` |
| CMP-03 | `skill-bundles-app/client/skills-client.js` + `tools/sync-skills-client.mjs` | New + New | Shared consumer client (`skillsService`, `maybeSkillsService`, `extractPromptSkills`, `adaptPromptForAgent`) copied to `powermods-core-app/mods/powermods-core/skills-client.js` and `issues-app/mods/issues/skills-client.js`. | `herdr` (`shared`), zero external deps |
| CMP-04 | `powermods-core-app/mods/powermods-core/worktree.js` + `kit.json` | Modified | Add `powermods-core.autoLinkSkills` boolean setting (default `true`). In `runCreate`, after `copyIgnored` and before `r.prepare`, invoke `maybeSkillsService()?.syncManifest({ project: path, on })` when enabled; warn via `notify` / `notes` without aborting on failure. | `CMP-03` |
| CMP-05 | `issues-app/mods/issues/skill-check.js` + `agent-dialog.js` | New + Modified | Encapsulate debounced state, Bundle/Only-skill/multi-bundle/persist selection state, inline rendering helper, Codex rewrite, and `ensure()` invocation before `tab.new` or inside `worktrees().create({ prepare })`. Minimal hook edits in `agent-dialog.js`. | `CMP-03`, `issues-app/mods/issues/links.js` |
| CMP-06 | `skill-bundles-app/CONTEXT.md` + `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md` | Modified + New | Record new domain glossary terms and ADR documenting the harness trade-offs, two-level worktree sync, and Links decision. | — |

### Flow summary

1. **Dialog open / change (`issues-app`):** `AgentDialog` delegates to `SkillCheck.schedule(cx, ctx)` (debounced). `SkillCheck` extracts Skill Requirements via `extractPromptSkills(prompt)` and calls `maybeSkillsService()?.inspect({ project, agent, accountDir, on, projected, skills })`.
2. **Inspection (`skill-bundles`):** `service.js` resolves the project's Catalog Clone and `sourcesRoot` for `on`, runs `link-skills.mjs` with `{ op: "availability", ... }`, and returns per-skill status (`available`, `conflict`, `missing_manifest`, `in_catalog`, `in_source`, `not_found`) with candidate Bundles (each with `name`, `skills`, `missingCount`, `totalSkills`) and cached Source repo if applicable.
3. **Inline UI:** `SkillCheck.render()` shows nothing if no skills were requested; shows compact status if all are available; shows pre-selected Bundle/Extra controls (with `"Only <skill>"`, multi-bundle multi-select, and Open-space-only `"Save to skills.yaml"`) when resolvable; shows non-blocking warning with `"Open Skill Bundles"` shortcut if `not_found` or service unavailable; shows Codex rewrite note when `/skill` → `$skill` applies.
4. **Launch (`Start agent`):**
   - Prompt passes through `adaptPromptForAgent(prompt, agent.key, knownSkills)` for Codex.
   - **Open space:** if the user kept/selected links to apply, calls `ensure({ project, on, skills, bundles, persist, repos })` before `run("tab.new", ...)`.
   - **New worktree:** `powermods-core` `runCreate` creates the worktree, copies ignored files, runs `syncManifest({ project: path, on })` (if `powermods-core.autoLinkSkills !== false`), then runs `prepare` which calls `ensure({ project: path, on, skills, bundles, persist: false, repos })` for confirmed Extra selections, then runs setup and starts the agent.

## Contracts and data

### `globalThis.skillBundles` (version 1)

```js
globalThis.skillBundles = {
  version: 1,
  alive: () => boolean, // false when kitOff()
  extractPromptSkills: (text, explicitSkills?) => string[],
  adaptPromptForAgent: (text, agentKey, knownSkills?) => { text: string, rewritten: string[] },
  inspect: async ({ project, on, agent, accountDir, projected, skills }) => InspectResult,
  ensure: async ({ project, on, skills, bundles, repos, persist }) => EnsureResult,
  syncManifest: async ({ project, on }) => SyncResult,
};
```

- `InspectResult`:
  - `{ available: true, agent, projected, manifest: boolean, catalogRepo: string|null, catalogProblem: object|null, items: SkillItem[], knownSkills: string[] }`
  - `SkillItem`:
    - `name`: lowercase normalized skill name (original casing preserved if matched)
    - `status`: `"available" | "conflict" | "missing_manifest" | "in_catalog" | "in_source" | "not_found"`
    - `foundIn`: `"project" | "manifest" | "tracked_local" | "global" | "account" | null`
    - `sourceRepo`: `string | null` (for `in_source` or `missing_manifest`)
    - `bundles`: `Array<{ name: string, skills: string[], missingCount: number, totalSkills: number }>` (sorted by `missingCount` asc, `totalSkills` asc, `name` asc)
    - `note`: optional short human-readable string (e.g. local Conflict notice)
- `EnsureResult`:
  - `{ ok: boolean, linked: string[], converted: string[], persisted: boolean, errors: string[], catalogProblem?: object|null }`
- `SyncResult`:
  - `{ ok: boolean, skipped: boolean, reason?: string, linked: string[], converted: string[], errors: string[] }`

### Harness discovery matrix (`link-skills.mjs` `op: "availability"`)

| Agent key | Project roots (skipped when `projected: true` except Git-tracked Local + Manifest) | Global / Account roots |
| --- | --- | --- |
| `claude` | `.claude/skills` | `${accountDir \|\| ~/.claude}/skills` |
| `codex` | `.agents/skills` | `${accountDir \|\| ~/.codex}/skills`, `~/.agents/skills` |
| `agy` / `antigravity` | `.agents/skills` (non-junction or real dirs only on Windows) + `.agents/skills.json` `include_only` / scanned entries | `~/.gemini/config/skills`, `~/.agents/skills`, `~/.gemini/antigravity/skills`, `~/.gemini/antigravity/global_skills`, `~/.gemini/antigravity-cli/builtin/skills`, `~/.gemini/config/plugins/*/skills` |
| `opencode` | `.opencode/skills`, `.claude/skills`, `.agents/skills` | `~/.config/opencode/skills`, `~/.claude/skills`, `~/.agents/skills` |
| other | `.agents/skills`, `.claude/skills`, `.windsurf/skills` | `~/.agents/skills`, `~/.claude/skills` |

- Account overrides: `accountDir` is passed from `AgentDialog`'s selected account (`this.account?.dir`), covering `CLAUDE_CONFIG_DIR` and `CODEX_HOME`.
- Built-in filter list (in `extractPromptSkills`): `/help`, `/compact`, `/plan`, `/clear`, `/model`, `/status`, `/init`, `/config`, `/settings`, `/plugin`, `/plugins`, `/skills`, `/resume`, `/continue`, `/exit`, `/quit`, `/usage`, `/credits`, `/add-dir`, `/login`, `/logout`, `/review`, `/bug`, `/doctor`, `/cost`, `/memory`, `/permissions`, `/mcp`, `/agents`, `/hooks`, `/keybindings`, `/thinking`, `/voice`, `/feedback`, `/export`.
- Regex rules for `extractPromptSkills`: matches `(?<![A-Za-z0-9._:/-])([/$])([a-zA-Z][a-zA-Z0-9_-]{1,63})(?=\s|$|[:.,;)])` only at the start of the prompt or start of a line (ignoring indented code blocks / paths containing `/` immediately before or after the token, e.g., `/api/v1` or `foo/bar`).

### Settings

- `powermods-core-app/mods/powermods-core/kit.json`:
  - `{ "id": "autoLinkSkills", "type": "bool", "key": "powermods-core.autoLinkSkills", "default": true, "label": "Auto-link skills in new worktrees", "hint": "Automatically run skill-bundles Manifest sync (skills.yaml) inside every newly created worktree before setup commands and agent start." }`

## Integrations and interfaces

- `link-skills.mjs` `op: "availability"` / `op: "sync-manifest"` run through `C.linkScript(...)` with the existing 120s timeout and JSON stdout contract; exit 0 returns structured JSON, non-zero returns `{ error }`.
- `ensure()` respects `skill-bundles.changed` (updates timestamp after writes so other copies refresh). When `skill-bundles` is currently running another job (`skill-bundles.job`), `ensure()` returns a clear error instead of racing writes to `.git/info/exclude`.
- `syncManifest()` in `worktree.js` is wrapped in `try/catch`; any error is appended to `notes` and emitted as a warning toast without failing worktree creation.
- `open("skill-bundles")` button in `AgentDialog` opens `skill-bundles` via `run("skill-bundles.open")` (or fallback `openOverlay` only if needed; check `skill-bundles.open` command first).

## Errors, security, and recovery

- **Errors and edges:**
  - `skill-bundles` disabled or not mounted in layout → `maybeSkillsService()` returns `null`; `AgentDialog` shows non-blocking warning and lets **Start agent** continue; `worktree.js` skips Manifest sync cleanly.
  - Project has no `skills.yaml` → `syncManifest` returns `{ ok: true, skipped: true, reason: "no_manifest" }`.
  - Project has `catalogProblem` (e.g., `catalog_other` / `catalog_invalid`) → `inspect` surfaces `catalogProblem` as a non-blocking warning; `ensure`/`syncManifest` refuse to link from the wrong Catalog.
  - Skill name validation → every skill name passed to `link-skills.mjs` continues to be checked against `SAFE_NAME`.
  - `persist: true` requested with `projected` / new worktree → refused or forced to `false` inside `AgentDialog` (`DEC-08`).
- **User files and sensitive data:** Local `Conflict` skills and Git-tracked `.agents/skills.json` are never overwritten or removed.
- **Concurrency and idempotency:**
  - `AgentDialog` uses a monotonic sequence counter (`this.skillSeq`) so stale async `inspect` responses are discarded.
  - `sync-manifest` and `ensure` are idempotent: re-running when Links already point to the target changes nothing.
  - `ensure` checks `skill-bundles.job` before mutating `.git/info/exclude`.
- **Rollback or reversal:** Removing Extra Links uses existing `skill-bundles` panel actions or removing entries from `.git/info/exclude`; setting `powermods-core.autoLinkSkills` to `false` disables automatic Manifest sync immediately.

## Sequencing

| Step | Depends on | Verifiable result |
| --- | --- | --- |
| T01 | — | Domain docs (`CONTEXT.md`, ADR 0006), `link-skills.mjs` new ops, `service.js` + `main.js`, `skills-client.js` + `sync-skills-client.mjs`, `powermods-core` `worktree.js` + `kit.json`, passing unit/integration tests and `--check`. |
| T02 | T01 | `issues-app` `skill-check.js` + `agent-dialog.js` hooks, passing unit tests, synced installed copies in `~/.config/herdr-app/mods/`, and clean `herdr-app check`. |

## Test approach

- **Profile:**
  - Stack: Node.js `v26.13.1` ESM (`.mjs`/`.js`), zero-dependency `link-skills.mjs`, Herdr desktop app mods.
  - Runner: built-in `node --test` (`node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs issues-app/tests/*.test.mjs`).
  - Client sync check: `node tools/sync-skills-client.mjs --check` and `node tools/sync-core-client.mjs --check`.
  - Herdr mod validation (on installed copies only, per `AGENTS.md`): `herdr-app check ~/.config/herdr-app/mods/skill-bundles ~/.config/herdr-app/mods/powermods-core ~/.config/herdr-app/mods/issues`.
- **End-to-end:** No automated UI click runner exists in the repository (`AGENTS.md`: `agent-desktop` cannot click). Integration tests exercise real temporary Git repos, worktrees, junctions/symlinks, and `link-skills.mjs` subprocesses; visual/click verification in Herdr is covered by manual acceptance below.
- **Platforms:** Verified locally on Windows (`win32`, NTFS junctions + `.agents/skills.json`). macOS/Linux symlink branches follow existing `link-skills.mjs` logic and remain unverified on non-Windows hosts in this environment.
- **Manual acceptance (owner: user after T02):**
  1. Open Herdr `issues` panel on a Jira issue with `SDD flow` (`/sdd-triar`) in a repo lacking `sdd` links; confirm inline Bundle proposal appears before clicking **Start agent**.
  2. Switch agent between Claude, Codex, and Antigravity; verify harness-specific status and Codex `/sdd-triar` → `$sdd-triar` note.
  3. Switch between **New worktree** (no `"Save to skills.yaml"` toggle) and **Open space** (toggle visible).
  4. Click **Start agent** once and verify `cx.spawn` handler completes cleanly, links are created, and `git status` is clean.

| ID | Obligations | Level | Scenario | Expected result | Command or suite |
| --- | --- | --- | --- | --- | --- |
| TC-01 | FR-02 | unit | `extractPromptSkills` with leading `/sdd-triar`, line-start `$domain-modeling`, built-in `/compact`, path `/api/v1`, explicit list, and unknown `/custom-missing` | Returns deduplicated `sdd-triar`, `domain-modeling`, explicit items, and `custom-missing`; ignores `/compact` and `/api/v1`. | `issues-app/tests/skill-check.test.mjs` |
| TC-02 | FR-08 | unit | `adaptPromptForAgent` for `codex` vs `claude`/`agy`/`opencode` | Rewrites recognized `/skill` to `$skill` only for `codex`; leaves other harnesses and file paths unchanged. | `issues-app/tests/skill-check.test.mjs` |
| TC-03 | FR-03 | integration | `link-skills.mjs` `op: "availability"` across `claude`, `codex`, `agy` (Windows `.agents/skills.json`), `opencode`, and custom `accountDir` | Each harness detects only its own roots and account override; `agy` respects `.agents/skills.json` on Windows. | `skill-bundles-app/tests/availability.test.mjs` |
| TC-04 | FR-04 | integration | `op: "availability"` with `projected: true` on a repo with Manifest skill, Git-tracked Local skill, and Extra skill | Manifest and Git-tracked Local are `available`; main checkout Extra skill is NOT treated as available. | `skill-bundles-app/tests/availability.test.mjs` |
| TC-05 | FR-05 | integration | Layered resolution: `missing_manifest`, `conflict`, `in_catalog` (single & multi-bundle tie-break), `in_source`, `not_found`, and `sync-manifest` idempotency | Correct status/bundles ordering; `sync-manifest` links missing Manifest skills cleanly with empty `git status` and skips when no `skills.yaml`. | `skill-bundles-app/tests/availability.test.mjs` |
| TC-06 | FR-01, FR-06 | unit/integration | `powermods-core` Manifest sync helper respects `autoLinkSkills` (`true`/`false`), missing `skill-bundles`, and swallows errors with warning | Enabled + alive invokes `syncManifest`; disabled/missing skips; thrown error returns warning note without aborting. | `powermods-core-app/tests/worktree-skills.test.mjs` |
| TC-07 | FR-05, FR-07 | unit | `SkillCheck` selection model: default full Bundle, toggle `"Only <skill>"`, multi-bundle multi-select, `persist` hidden/disabled for `worktree` and allowed for `space`, graceful warning when service unavailable | Matches all FR-05/FR-07 state transitions. | `issues-app/tests/skill-check.test.mjs` |
| TC-08 | FR-01 | check | Client copy parity | Exit 0, all copies match sources. | `node tools/sync-skills-client.mjs --check` |
| TC-09 | NFR-01 | check | Domain docs updated | `skill-bundles-app/CONTEXT.md` contains the 4 new terms; `0006-skill-availability-service-with-links.md` exists and follows ADR format. | Manual read / diff |
| TC-10 | NFR-02, NFR-03 | check | Herdr runtime validation on installed copies | Exit 0 with no import/syntax errors across `skill-bundles`, `powermods-core`, and `issues`. | `herdr-app check` on installed copies |

## Quality profile

| ID | Rule | Class | Verification command | Prior justification |
| --- | --- | --- | --- | --- |
| QA-01 | No empty `catch {}` or `.catch(() => {})` in newly added/modified lines | blocking | `git diff -U0 -- <files> \| rg '^\+.*(catch\s*(\([^)]*\))?\s*\{\s*\}|\.catch\(\s*\(\)\s*=>\s*\{\s*\}\s*\))'` | — |
| QA-02 | No shell command string interpolation (`shell: true`, `execSync` with unescaped input) in new code | blocking | `git diff -U0 -- <files> \| rg '^\+.*(shell:\s*true|\bexecSync\(|child_process\.exec\()'` | — |
| QA-03 | No cross-mod imports (`from "../"`) inside mod folders (`AGENTS.md`) | blocking | `rg -n 'from\s+["'\'']\.\./' skill-bundles-app/mods powermods-core-app/mods issues-app/mods/issues/skill-*.js` | — |
| QA-04 | No direct `git worktree add` or `git worktree remove` outside `powermods-core` (`AGENTS.md`) | blocking | `rg -n 'worktree["'\'']?\s*,\s*["'\''](add|remove)' skill-bundles-app issues-app` | — |
| QA-05 | Keep new modules concise (<300 lines where practical) and avoid 4+ positional params on new functions | reservation | Line count check on `service.js`, `skills-client.js`, `skill-check.js` | — |

- Verification scope: only files created or modified by `T01` and `T02`.
- Escalation trigger: 8+ reservation hits, a new file exceeding 600 lines, or duplication in 3+ places.

### Terrain baseline

Measured at Git base `53fca06`:

| File | Lines | Exported members | Functions >=4 params | Cases | Pre-existing hits | Destination |
| --- | --- | --- | --- | --- | --- | --- |
| `skill-bundles-app/mods/skill-bundles/main.js` | 1573 | 0 | 3 (lines `93, 367, 742`) | 0 | 5 empty catches (`162, 177, 866, 1166, 1192`) | Recorded (minimal registration call to `service.js`) |
| `skill-bundles-app/mods/skill-bundles/link-skills.mjs` | 1412 | 7 | 4 (lines `191, 242, 510, 632`) | 0 | 16 empty catches (`359, 386, 399, 489, 500, 569, 658, 687`, ...) | Recorded (2 op helpers + dispatch lines) |
| `powermods-core-app/mods/powermods-core/worktree.js` | 385 | 13 | 1 (line `166`) | 0 | 0 empty catches | Recorded (1 call site in `runCreate`, no new export) |
| `issues-app/mods/issues/agent-dialog.js` | 790 | 2 | 1 (line `93`) | 0 | 0 empty catches | Absorbed in `DEC-07` (new `skill-check.js` module) |

- Preparatory refactoring: **not recommended** — debt is pre-existing and contact is kept minimal via dedicated new modules (`service.js`, `skill-check.js`).

## Observability and rollout

- Signals: `notify()` warning toast when `powermods-core` Manifest auto-link fails; inline status/error rendering in `AgentDialog`; `skill-bundles.changed` shared event updated after `ensure()`.
- Migration and compatibility: Purely additive (`globalThis.skillBundles`, `powermods-core.autoLinkSkills` defaults to `true`). Older consumers continue working unchanged.
- Rollout and rollback: Copy updated mods to `~/.config/herdr-app/mods/`. Disable auto-link instantly via `powermods-core.autoLinkSkills = false` in PowerMods Settings.

## Risks and open items

- Risk: `globalThis` sharing across mods is undocumented in Herdr (same as `powermods-core`). Mitigation: versioned API + `alive()` check + graceful fallback in `skills-client.js`.
- Risk: `issues-app/mods/issues/agent-dialog.js` changes do not yet apply to `prs/agent-dialog.js` (different file, 713 lines). Mitigation: explicitly out of scope for `02-skill-availability`; follow-up delivery will sync other mods.
- Risk: `herdr-app check` does not exercise async `cx.spawn` click handlers. Mitigation: manual acceptance step 4 verifies clicking **Start agent** in the live app.

## Relevant files

- Create: `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md`
- Create: `skill-bundles-app/mods/skill-bundles/service.js`
- Create: `skill-bundles-app/client/skills-client.js`
- Create: `tools/sync-skills-client.mjs`
- Create: `powermods-core-app/mods/powermods-core/skills-client.js` (synced)
- Create: `issues-app/mods/issues/skills-client.js` (synced)
- Create: `issues-app/mods/issues/skill-check.js`
- Create: `skill-bundles-app/tests/availability.test.mjs`
- Create: `powermods-core-app/tests/worktree-skills.test.mjs`
- Create: `issues-app/tests/skill-check.test.mjs`
- Modify: `skill-bundles-app/CONTEXT.md`
- Modify: `skill-bundles-app/mods/skill-bundles/link-skills.mjs`
- Modify: `skill-bundles-app/mods/skill-bundles/main.js`
- Modify: `powermods-core-app/mods/powermods-core/worktree.js`
- Modify: `powermods-core-app/mods/powermods-core/kit.json`
- Modify: `issues-app/mods/issues/agent-dialog.js`
