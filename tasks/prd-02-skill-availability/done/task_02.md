# Stable execution context

Load in this exact order:

1. `tasks/prd-02-skill-availability/prd.md`
2. `tasks/prd-02-skill-availability/techspec.md`
3. This file

Use the current PRD and TechSpec versions already loaded; recover only missing or changed sources. This order does not guarantee a host cache hit.

---

# T02 — Proactive skill check and Codex adaptation in issues-app AgentDialog

## Outcome

`issues-app` `AgentDialog` proactively detects required skills in the prompt, checks availability for the selected harness, account, and target (`New worktree` projected vs `Open space` live), displays non-blocking inline controls (Bundle by default, `"Only <skill>"`, multi-bundle multi-select, `"Save to skills.yaml"` only in Open space), applies confirmed Links only on **Start agent** (via `prepare` in worktrees or before `tab.new` in Open space), and automatically adapts recognized `/skill` invocations to `$skill` when launching Codex.

## Dependencies and boundaries

- Depends on: T01
- Unblocks: —
- In scope: `CMP-05`, tests `TC-01`, `TC-02`, `TC-07`, `TC-10`, copying updated mods to `~/.config/herdr-app/mods/`, running `herdr-app check` on installed copies.
- Out of scope: Modifying pre-existing dirty files in `issues-app/` (`README.md`, `kit.json`, `links.js`, `main.js`, `preview*.png`, `comment-actions.js`, `tests/comment-actions.test.mjs`), `prs/agent-dialog.js`, `actions-store.js`, or other mods.

## Traceability

| Source | Section | Obligation covered |
| --- | --- | --- |
| FR-02 | `prd.md#functional-requirements` | Hybrid detection & built-in/path filtering verified |
| FR-05 | `prd.md#functional-requirements` | Bundle/Only-skill/multi-bundle UI state + Open-space-only `persist` |
| FR-07 | `prd.md#functional-requirements` | Proactive debounced inline UI & launch-time linking in `AgentDialog` |
| FR-08 | `prd.md#functional-requirements` | Codex `/` → `$` prefix adaptation on launch + inline note |
| NFR-02, NFR-03 | `prd.md#non-functional-requirements` | Non-blocking behavior, remote `on` passthrough, installed `herdr-app check` |

## Context to recover on demand

- Applicable skills and rules: `AGENTS.md` (copy mods to `~/.config/herdr-app/mods/`, run `herdr-app check` on installed copy, `cx.spawn` for async handlers, no cross-mod imports)
- Existing code: `issues-app/mods/issues/agent-dialog.js` (`init`, `fillPrompt`, `pickMode`, `pickTarget`, `pickSpace`, `pickAccount`, `loadRepo`, `start`, `create`, `render`)
- Existing code: `issues-app/mods/issues/skills-client.js` (created/synced in T01)
- Existing code: `issues-app/mods/issues/links.js` (reuse kit `button`, `chip`, `icon` helpers — read-only, do NOT modify `links.js`)

## Work

- [x] T02.1 Create `issues-app/mods/issues/skill-check-model.js` and `issues-app/mods/issues/skill-check.js` encapsulating pure state/selection helpers (`buildSkillPlan`, `toggleBundle`, `selectOnlySkill`, `toggleSkip`, `togglePersist`, `resolveApplyPayload`, `hasPendingApply`, `codexRewriteFor`), debounced `SkillCheck` controller with sequence guard, and inline GPUI render helper.
- [x] T02.2 Wire `SkillCheck` into `issues-app/mods/issues/agent-dialog.js` with minimal hooks: trigger check on state changes (prompt/mode/agent/account/target/repo/space), render inline block inside **Task** section only when skills are detected, rewrite prompt with `adaptPromptForAgent` for Codex, apply confirmed links before `tab.new` (Open space) or inside `worktrees().create({ prepare })` (New worktree, `persist: false`).
- [x] T02.3 Create `issues-app/tests/skill-check.test.mjs` covering `TC-01`, `TC-02`, and `TC-07`.
- [x] T02.4 Copy only changed mod files of `skill-bundles`, `powermods-core`, and `issues` to `~/.config/herdr-app/mods/` (without overwriting unrelated files) and run `herdr-app check` on the installed copies, plus `node tools/sync-skills-client.mjs --check` and all unit/integration suites.

## Acceptance criteria

- `AgentDialog` renders nothing extra when no Skill Requirement is detected.
- Missing skills display inline options (Bundle default, `"Only <skill>"`, multi-bundle multi-select, `"Save to skills.yaml"` only when `target === "space"`).
- Nothing is written to disk before **Start agent** is clicked; stale async responses are ignored.
- Codex launches rewrite recognized `/skill` invocations to `$skill` and show an inline note.
- `not_found` or unavailable `skill-bundles` shows a non-blocking warning with a shortcut to open `skill-bundles` and leaves **Start agent** enabled.
- `issues-app/tests/skill-check.test.mjs`, full affected test suites, `node tools/sync-skills-client.mjs --check`, and `herdr-app check` all exit 0.

## Verification

- Unit: `node --test issues-app/tests/skill-check.test.mjs`
- Full regression: `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs issues-app/tests/*.test.mjs`
- Sync check: `node tools/sync-skills-client.mjs --check`
- Installed mod check: `herdr-app check` on `~/.config/herdr-app/mods/skill-bundles`, `~/.config/herdr-app/mods/powermods-core`, and `~/.config/herdr-app/mods/issues`
- Quality profile: `QA-01..QA-05` scoped to `T02` diff.
- Manual: Ask user to click **Start agent** in live Herdr app (per `AGENTS.md`: `herdr-app check` does not exercise async click handlers inside `cx.spawn`).
- Environment dependency: Node.js v26.13.1, `herdr-app` CLI.

## Affected files

- Create: `issues-app/mods/issues/skill-check.js`
- Modify: `issues-app/mods/issues/agent-dialog.js`
- Create: `issues-app/tests/skill-check.test.mjs`
- Install copies (outside repo): `~/.config/herdr-app/mods/{skill-bundles,powermods-core,issues}/`

## Observability and recovery

- Operational signal: inline status/warning/error inside `AgentDialog` **Task** section and existing `notify()` toasts on launch.
- Recovery: revert `agent-dialog.js` and remove `skill-check.js`; re-copy installed mods.

## Handoff

- Produced result: Added pure selection model (`skill-check-model.js`) and debounced inline GPUI controller (`skill-check.js`), wired `SkillCheck` into `issues-app/mods/issues/agent-dialog.js` (checking on state changes, inline UI only when skills are detected, Open-space-only `persist`, Codex `/`→`$` rewrite, launch-time linking via `ensure()` or `prepare`), added `issues-app/tests/skill-check.test.mjs`, copied all changed mod files to `~/.config/herdr-app/mods/`, and validated with `herdr-app check`.
- Changed files:
  - Created: `issues-app/mods/issues/skill-check-model.js`, `issues-app/mods/issues/skill-check.js`, `issues-app/tests/skill-check.test.mjs`
  - Modified: `issues-app/mods/issues/agent-dialog.js`
  - Installed outside repo (`~/.config/herdr-app/mods/`): `skill-bundles/{link-skills.mjs,service.js,skills-client.js,main.js}`, `powermods-core/{kit.json,paths.js,skills-client.js,worktree-skills.js,worktree.js}`, `issues/{skills-client.js,skill-check-model.js,skill-check.js,agent-dialog.js}`
- Checks:
  - `node --test issues-app/tests/skill-check.test.mjs` → exit 0 (`3/3 pass`)
  - `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs issues-app/tests/*.test.mjs` → exit 0 (`50/50 pass`)
  - `node tools/sync-skills-client.mjs --check && node tools/sync-core-client.mjs --check` → exit 0 (`All copies match.`)
  - `herdr-app check` on `~/.config/herdr-app/mods/{skill-bundles,powermods-core,issues}` → exit 0 (0 diagnostics)
  - Quality profile `QA-01..QA-04` → exit 0 (`0 hits`); `QA-05` line counts: `skill-check-model.js` (163), `skill-check.js` (243), `skills-client.js` (131) — `0` new reservation hits.
- Validated state: Windows (`win32`) local Node.js v26.13.1 + installed Herdr mods checked. Pre-existing dirty files in `issues-app/` and `tasks/prd-01-pilot-refactor/` untouched.
- Open items: Manual visual + click acceptance in live Herdr app (to exercise `cx.spawn` click handler per `AGENTS.md`) and independent `sdd-review-code`.

### ADR candidates

None - direct TechSpec implementation or local decision.
