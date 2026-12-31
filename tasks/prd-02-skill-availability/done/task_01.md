# Stable execution context

Load in this exact order:

1. `tasks/prd-02-skill-availability/prd.md`
2. `tasks/prd-02-skill-availability/techspec.md`
3. This file

Use the current PRD and TechSpec versions already loaded; recover only missing or changed sources. This order does not guarantee a host cache hit.

---

# T01 — Skill availability service, domain docs, and worktree manifest sync

## Outcome

`skill-bundles` exposes a versioned `globalThis.skillBundles` service backed by `link-skills.mjs` (`availability` and `sync-manifest` ops), consumers access it via a synced `skills-client.js` (including pure `extractPromptSkills` and `adaptPromptForAgent`), domain docs (`CONTEXT.md` + ADR 0006) are updated, and `powermods-core` automatically links a repository's Manifest (`skills.yaml`) in newly created worktrees when `powermods-core.autoLinkSkills` is enabled.

## Dependencies and boundaries

- Depends on: —
- Unblocks: T02
- In scope: `CMP-01`, `CMP-02`, `CMP-03`, `CMP-04`, `CMP-06`, unit/integration tests `TC-03`, `TC-04`, `TC-05`, `TC-06`, `TC-08`, `TC-09`.
- Out of scope: `issues-app` `AgentDialog` UI (`T02`), `actions-store.js`, `prs`, `pilot`, `spec-board`, `automations`, or other mods.

## Traceability

| Source | Section | Obligation covered |
| --- | --- | --- |
| FR-01 | `prd.md#functional-requirements` | `globalThis.skillBundles` API + synced `skills-client.js` |
| FR-02, FR-08 | `prd.md#functional-requirements` | Pure `extractPromptSkills` and `adaptPromptForAgent` helpers in `skills-client.js` |
| FR-03 | `prd.md#functional-requirements` | Harness- and account-aware `op: "availability"` |
| FR-04 | `prd.md#functional-requirements` | `projected: true` worktree availability calculation |
| FR-05 | `prd.md#functional-requirements` | Layered resolution (`available`, `conflict`, `missing_manifest`, `in_catalog`, `in_source`, `not_found`) + multi-bundle ordering |
| FR-06 | `prd.md#functional-requirements` | `powermods-core` `runCreate` Manifest auto-link + `autoLinkSkills` setting |
| NFR-01 | `prd.md#non-functional-requirements` | `skill-bundles-app/CONTEXT.md` + `ADR 0006` |
| NFR-02, NFR-03 | `prd.md#non-functional-requirements` | Windows/remote parity & non-fatal error degradation |

## Context to recover on demand

- Applicable skills and rules: `AGENTS.md` (English only, no cross-mod imports, copy changed mods to `~/.config/herdr-app/mods/`)
- Existing code: `skill-bundles-app/mods/skill-bundles/link-skills.mjs` (`read`, `apply`, `clonesOf`, `skillsIndexStale`, `syncSkillsIndex`, `main`)
- Existing code: `skill-bundles-app/mods/skill-bundles/main.js` (`SkillBundles.init`, `kitOff`, `C.place`, `C.linkScript`)
- Existing code: `powermods-core-app/mods/powermods-core/api.js` (`register` pattern) and `worktree.js` (`runCreate` lines 205–225)
- Existing code: `tools/sync-core-client.mjs` (sync script convention)

## Work

- [x] T01.1 Update `skill-bundles-app/CONTEXT.md` with `Skill Requirement`, `Skill Availability`, `Projected Worktree`, `Worktree Sync` and create `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md`.
- [x] T01.2 Create `skill-bundles-app/client/skills-client.js` (with `skillsService`, `maybeSkillsService`, `extractPromptSkills`, `adaptPromptForAgent`) and `tools/sync-skills-client.mjs` copying to `powermods-core` and `issues`.
- [x] T01.3 Add `op: "availability"` (harness/account scan, Windows `agy` `.agents/skills.json`, `projected: true`, layered Catalog/Bundle/Source lookup) and `op: "sync-manifest"` to `skill-bundles-app/mods/skill-bundles/link-skills.mjs`.
- [x] T01.4 Create `skill-bundles-app/mods/skill-bundles/service.js` registering `globalThis.skillBundles` (version 1) and wire registration in `skill-bundles-app/mods/skill-bundles/main.js`.
- [x] T01.5 Add `autoLinkSkills` setting (default `true`) to `powermods-core-app/mods/powermods-core/kit.json` and call `maybeSkillsService()?.syncManifest({ project: path, on })` in `worktree.js` `runCreate` after `copyIgnored` and before `r.prepare` (non-fatal warning on error).
- [x] T01.6 Run `node tools/sync-skills-client.mjs`, write `skill-bundles-app/tests/availability.test.mjs` and `powermods-core-app/tests/worktree-skills.test.mjs`, and verify with `node --test` and `--check`.

## Acceptance criteria

- `globalThis.skillBundles` passes version/alive checks, exposes all 7 contract members, and returns graceful unavailable result when `kitOff()` is true.
- `op: "availability"` passes harness/account matrix, Windows `agy` `.agents/skills.json`, `projected: true`, and multi-bundle sorting tests.
- `op: "sync-manifest"` is idempotent, skips repos without `skills.yaml`, and keeps `git status` clean.
- `powermods-core` `autoLinkSkills` helper respects `true`/`false`/missing service and never aborts worktree creation on failure.
- `node tools/sync-skills-client.mjs --check` exits 0.

## Verification

- Unit/integration: `node --test skill-bundles-app/tests/availability.test.mjs powermods-core-app/tests/worktree-skills.test.mjs`
- Existing regression: `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs`
- Sync check: `node tools/sync-skills-client.mjs --check`
- Quality profile: `QA-01..QA-05` scoped to `T01` diff.
- Platforms: Windows (`win32`) verified; macOS/Linux symlink paths unverified in this environment.
- Environment dependency: Node.js v26.13.1.

## Affected files

- Modify: `skill-bundles-app/CONTEXT.md`
- Create: `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md`
- Create: `skill-bundles-app/client/skills-client.js`
- Create: `tools/sync-skills-client.mjs`
- Modify: `skill-bundles-app/mods/skill-bundles/link-skills.mjs`
- Create: `skill-bundles-app/mods/skill-bundles/service.js`
- Modify: `skill-bundles-app/mods/skill-bundles/main.js`
- Create: `powermods-core-app/mods/powermods-core/skills-client.js` (synced)
- Create: `issues-app/mods/issues/skills-client.js` (synced)
- Modify: `powermods-core-app/mods/powermods-core/kit.json`
- Modify: `powermods-core-app/mods/powermods-core/worktree.js`
- Create: `skill-bundles-app/tests/availability.test.mjs`
- Create: `powermods-core-app/tests/worktree-skills.test.mjs`

## Observability and recovery

- Operational signal: warning toast / `notes` entry in worktree job log if `syncManifest` fails.
- Recovery: toggle `powermods-core.autoLinkSkills` off in PowerMods Settings or revert modified files.

## Handoff

- Produced result: Implemented `globalThis.skillBundles` service (`version: 1`) backed by `link-skills.mjs` (`availability` and `sync-manifest` ops), pure-helper synced client (`skills-client.js` + `tools/sync-skills-client.mjs`), `powermods-core` automatic Manifest sync (`autoLinkSkills`, `worktree-skills.js`, `worktree.js`), and domain docs (`CONTEXT.md` + ADR 0006).
- Changed files:
  - Modified: `skill-bundles-app/CONTEXT.md`, `skill-bundles-app/mods/skill-bundles/link-skills.mjs`, `skill-bundles-app/mods/skill-bundles/main.js`, `powermods-core-app/mods/powermods-core/kit.json`, `powermods-core-app/mods/powermods-core/paths.js`, `powermods-core-app/mods/powermods-core/worktree.js`
  - Created: `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md`, `skill-bundles-app/client/skills-client.js`, `tools/sync-skills-client.mjs`, `skill-bundles-app/mods/skill-bundles/service.js`, `skill-bundles-app/mods/skill-bundles/skills-client.js`, `powermods-core-app/mods/powermods-core/skills-client.js`, `issues-app/mods/issues/skills-client.js`, `powermods-core-app/mods/powermods-core/worktree-skills.js`, `skill-bundles-app/tests/availability.test.mjs`, `powermods-core-app/tests/worktree-skills.test.mjs`
- Checks:
  - `node tools/sync-skills-client.mjs && node tools/sync-skills-client.mjs --check` → exit 0 (`All copies match.`)
  - `node tools/sync-core-client.mjs --check` → exit 0 (`All copies match.`)
  - `node --test skill-bundles-app/tests/availability.test.mjs powermods-core-app/tests/worktree-skills.test.mjs` → exit 0 (`7/7 pass`)
  - `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs` → exit 0 (`35/35 pass`)
  - Quality profile `QA-01..QA-04` via Node sweep → exit 0 (`0 hits`)
  - `QA-05` line counts: `skills-client.js` (131), `service.js` (206), `worktree-skills.js` (30) — `0` new reservation hits.
- Validated state: Windows (`win32`) local Node.js v26.13.1; installed copies in `~/.config/herdr-app/mods/` and `herdr-app check` are scheduled in `T02.4`.
- Open items: macOS/Linux symlink branches unverified on non-Windows host; `T02` pending.

### ADR candidates

None - ADR 0006 written directly per `NFR-01` (`skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md`).
