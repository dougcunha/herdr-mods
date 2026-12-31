# Stable execution context

Load in this exact order:

1. `tasks/prd-02-skill-availability/prd.md`
2. `tasks/prd-02-skill-availability/techspec.md`
3. This file

Use the current PRD and TechSpec versions already loaded; recover only missing or changed sources. This order does not guarantee a host cache hit.

---

# T04 — Fix codereview_02 optional reservations (`CR-01`, `CR-02`)

## Outcome

Both remaining Low/optional reservations from `codereview_02/codereview.md` are closed with regression tests: `service.js` re-checks `activeJob()` right before acquiring `KEY_JOB` (closing the async TOCTOU window), and `skill-check-model.js` / `skill-check.js` propagate and display `plan.cloneError` and `plan.warnings` inline.

## Dependencies and boundaries

- Depends on: `codereview_02/codereview.md`
- Unblocks: `codereview_03`
- In scope: `skill-bundles-app/mods/skill-bundles/service.js`, `issues-app/mods/issues/skill-check-model.js`, `issues-app/mods/issues/skill-check.js`, `skill-bundles-app/tests/service.test.mjs`, `issues-app/tests/skill-check.test.mjs`.
- Out of scope: `codereview_01/codereview.md`, `codereview_02/codereview.md` (immutable), pre-existing dirty files listed in `workflow.md#worktree-evidence`.

## Traceability

| Source | Section | Obligation covered |
| --- | --- | --- |
| `codereview_02/CR-01` | `codereview_02/codereview.md#findings` | Re-check `activeJob()` immediately before acquiring `KEY_JOB` after `await resolveProjectContext` |
| `codereview_02/CR-02` | `codereview_02/codereview.md#findings` | Propagate `warnings` in `buildSkillPlan()` and display `plan.cloneError` and `plan.warnings` inline in `skill-check.js` |

## Work

- [x] T04.1 Re-check `activeJob()` immediately before `setSharedFn(KEY_JOB, ...)` in `skill-bundles-app/mods/skill-bundles/service.js`.
- [x] T04.2 Propagate `warnings` in `issues-app/mods/issues/skill-check-model.js` and render `plan.cloneError` / `plan.warnings` in `issues-app/mods/issues/skill-check.js`.
- [x] T04.3 Add unit tests in `skill-bundles-app/tests/service.test.mjs` and `issues-app/tests/skill-check.test.mjs`.
- [x] T04.4 Run full test suite, client sync checks, `QA-01..QA-05`, re-copy updated files to `~/.config/herdr-app/mods/`, and run `herdr-app check` on all 3 installed mods.

## Acceptance criteria

- Concurrent `ensure()` race detected after `await resolveProjectContext` does not overwrite or clear another active job.
- `buildSkillPlan()` preserves `cloneError` and `warnings` (defaulting `warnings` to `[]`), and `skill-check.js` renders both inline.
- All tests, sync checks, `QA-01..QA-05`, and `herdr-app check` pass.

## Verification

- Commands: `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs issues-app/tests/*.test.mjs`, `node tools/sync-skills-client.mjs --check`, `node tools/sync-core-client.mjs --check`, `herdr-app check` (one invocation per installed mod).

## Handoff

- Produced result: Closed both optional reservations from `codereview_02/codereview.md`: `CR-01` (re-check `activeJob()` after `await resolveProjectContext` before writing `KEY_JOB`) and `CR-02` (propagate `warnings` in `buildSkillPlan()` and render `plan.cloneError`/`plan.warnings` inline in `skill-check.js`).
- Changed files:
  - Modified: `skill-bundles-app/mods/skill-bundles/service.js`, `issues-app/mods/issues/skill-check-model.js`, `issues-app/mods/issues/skill-check.js`, `skill-bundles-app/tests/service.test.mjs`, `issues-app/tests/skill-check.test.mjs`
  - Installed copies updated: `~/.config/herdr-app/mods/skill-bundles/service.js`, `~/.config/herdr-app/mods/issues/{skill-check-model.js,skill-check.js}`
- Checks:
  - `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs issues-app/tests/*.test.mjs` → exit 0 (`55/55 pass`)
  - `node tools/sync-skills-client.mjs --check && node tools/sync-core-client.mjs --check` → exit 0 (`All copies match.`)
  - `herdr-app check` on `~/.config/herdr-app/mods/{skill-bundles,powermods-core,issues}` → exit 0 (0 diagnostics)
- Validated state: Windows (`win32`) local Node.js v26.13.1 + installed Herdr mods updated and checked.
- Open items: Delegated re-review `codereview_03`; manual live Herdr click acceptance of `Start agent`.

### ADR candidates

None - direct correction of `codereview_02` reservations.
