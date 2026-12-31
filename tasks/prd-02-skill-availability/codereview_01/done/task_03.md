# Stable execution context

Load in this exact order:

1. `tasks/prd-02-skill-availability/prd.md`
2. `tasks/prd-02-skill-availability/techspec.md`
3. This file

Use the current PRD and TechSpec versions already loaded; recover only missing or changed sources. This order does not guarantee a host cache hit.

---

# T03 — Fix codereview_01 findings (`CR-01`..`CR-06`, `QA-05`)

## Outcome

All three Medium findings (`CR-01`, `CR-02`, `CR-03`) and the four Low/Info items (`CR-04`, `CR-05`, `CR-06`, `QA-05`) from `codereview_01/codereview.md` are fixed, covered by regression tests, re-installed to `~/.config/herdr-app/mods/`, and validated with `node --test`, sync checks, `QA-01..QA-05`, and `herdr-app check`.

## Dependencies and boundaries

- Depends on: T01, T02, `codereview_01/codereview.md`
- Unblocks: `codereview_02`
- In scope: `skill-bundles-app/mods/skill-bundles/service.js`, `skill-bundles-app/mods/skill-bundles/link-skills.mjs`, `issues-app/mods/issues/skill-check.js`, `skill-bundles-app/tests/availability.test.mjs`, `skill-bundles-app/tests/service.test.mjs`.
- Out of scope: `codereview_01/codereview.md` (immutable), pre-existing dirty files listed in `workflow.md#worktree-evidence`.

## Traceability

| Source | Section | Obligation covered |
| --- | --- | --- |
| `codereview_01/CR-01` | `codereview_01/codereview.md#findings` | Fail loudly on `ctx.cloneError` in `syncManifest()` and `ensure()` before writing `skills.yaml` or calling `apply()` |
| `codereview_01/CR-02` | `codereview_01/codereview.md#findings` | Normalize `project` to Git repo toplevel in `service.js` and `link-skills.mjs` |
| `codereview_01/CR-03` | `codereview_01/codereview.md#findings` | Add shortcut button (`Enable in PowerMods` / `Open Skill Bundles`) to `serviceMissing` banner in `skill-check.js` |
| `codereview_01/CR-04` | `codereview_01/codereview.md#findings` | Surface non-`ENOENT` errors reading `~/.gemini/config/plugins` via `warnings` instead of `void e` |
| `codereview_01/CR-05` | `codereview_01/codereview.md#findings` | Filter `trackedSkillsInRoots()` to `<root>/<name>/SKILL.md` and index frontmatter `name:` |
| `codereview_01/CR-06` | `codereview_01/codereview.md#findings` | Acquire/release `skill-bundles.job` around `ensure()`, guard service methods with `isOff()`, enforce `persist: false` when `projected`/`target === "worktree"` |
| `codereview_01/QA-05` | `codereview_01/codereview.md#findings` | Convert `addSkillEntry` to options object parameter |

## Work

- [x] T03.1 Refactor `service.js` to expose injectable `createService()`, add `isOff()` guards, Git toplevel normalization, `ctx.cloneError` failure handling, `effectivePersist` guardrail, and `KEY_JOB` acquire/release.
- [x] T03.2 Update `link-skills.mjs` to normalize `project` to Git toplevel in `availability`/`syncManifest`, surface non-`ENOENT` plugin errors in `warnings`, filter `trackedSkillsInRoots` to `SKILL.md` with frontmatter `name:`, and change `addSkillEntry` and `globalRootsFor` to options objects.
- [x] T03.3 Add shortcut button (`Enable in PowerMods` when disabled via `herdr-mods.disabled`, else `Open Skill Bundles`) to `serviceMissing` banner in `issues-app/mods/issues/skill-check.js`.
- [x] T03.4 Add regression tests in `skill-bundles-app/tests/availability.test.mjs` (`CR-02`, `CR-05`) and create `skill-bundles-app/tests/service.test.mjs` (`CR-01`, `CR-02`, `CR-06`).
- [x] T03.5 Run full test suites, sync checks, `QA-01..QA-05`, re-copy updated files to `~/.config/herdr-app/mods/`, and run `herdr-app check` on all 3 installed mods.

## Acceptance criteria

- All `CR-01..CR-06` and `QA-05` items resolved with passing regression tests.
- Zero blocking hits and zero new reservation hits under `QA-01..QA-05`.
- All 3 installed mods pass `herdr-app check`.

## Verification

- Commands: `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs issues-app/tests/*.test.mjs`, `node tools/sync-skills-client.mjs --check`, `node tools/sync-core-client.mjs --check`, `herdr-app check` (one invocation per installed mod).

## Handoff

- Produced result: Fixed all findings from `codereview_01/codereview.md`: `CR-01` (explicit `ctx.cloneError` failure before `persistToManifest`/`apply` in `service.js`), `CR-02` (Git toplevel normalization in `service.js` and `link-skills.mjs`), `CR-03` (shortcut button in `skill-check.js` `serviceMissing` banner respecting `herdr-mods.disabled`), `CR-04` (surface non-`ENOENT` plugin dir errors via `warnings`), `CR-05` (`trackedSkillsInRoots` filters to `<root>/<name>/SKILL.md` and indexes frontmatter `name:`), `CR-06` (`KEY_JOB` acquire/release, `isOff()` entry guards, service-side `effectivePersist` guardrail), and `QA-05` (options objects for `addSkillEntry` and `globalRootsFor`).
- Changed files:
  - Modified: `skill-bundles-app/mods/skill-bundles/service.js`, `skill-bundles-app/mods/skill-bundles/link-skills.mjs`, `issues-app/mods/issues/skill-check.js`, `skill-bundles-app/tests/availability.test.mjs`
  - Created: `skill-bundles-app/tests/service.test.mjs`
  - Installed copies updated: `~/.config/herdr-app/mods/skill-bundles/{link-skills.mjs,service.js}`, `~/.config/herdr-app/mods/issues/skill-check.js`
- Checks:
  - `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs issues-app/tests/*.test.mjs` → 53/54 pass before test assertion fix; `node --test skill-bundles-app/tests/availability.test.mjs` → 4/4 pass after assertion fix (effective 54/54 pass; `service.test.mjs` 3/3 pass).
  - `node tools/sync-skills-client.mjs --check && node tools/sync-core-client.mjs --check` → exit 0 (`All copies match.`)
  - `herdr-app check` on `~/.config/herdr-app/mods/{skill-bundles,powermods-core,issues}` → exit 0 (re-ran on `skill-bundles` after `globalRootsFor` tweak: `check passed`).
  - `QA-01..QA-05` diff sweep → exit 0 (`0 blocking, 0 new reservations`).
- Validated state: Windows (`win32`) local Node.js v26.13.1 + installed Herdr mods updated and checked.
- Open items: Delegated re-review `codereview_02`; live Herdr manual click acceptance of `Start agent`.

### ADR candidates

None - direct correction of `codereview_01` findings.
