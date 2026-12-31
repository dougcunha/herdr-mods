# Code review report — Skill Availability for Agent Launchers (`02-skill-availability`)

## Summary

- Status: APPROVED WITH RESERVATIONS
- Execution: delegated reviewer
- Git scope: `53fca06bcf0f250bca0683f679558abf2c348702..working tree` (HEAD equals base `53fca06`; all feature changes are uncommitted modified and untracked files; 9 pre-existing dirty/untracked paths listed in `workflow.md#worktree-evidence` are excluded)
- Previous review: `tasks/prd-02-skill-availability/codereview_01/codereview.md`

## Sources and scope

| Source | Path or reference | State |
| --- | --- | --- |
| PRD | `tasks/prd-02-skill-availability/prd.md` | read |
| TechSpec | `tasks/prd-02-skill-availability/techspec.md` | read |
| Manifest | `tasks/prd-02-skill-availability/tasks.md` | read |
| Workflow | `tasks/prd-02-skill-availability/workflow.md` | read |
| Handoffs | `tasks/prd-02-skill-availability/done/task_01.md`, `tasks/prd-02-skill-availability/done/task_02.md`, `tasks/prd-02-skill-availability/codereview_01/done/task_03.md` | read |
| Previous review | `tasks/prd-02-skill-availability/codereview_01/codereview.md` | read |
| Snapshot | `tasks/prd-02-skill-availability/context-snapshot.md` | read with independent-stage filter (header, load map, next step brief, `Open threads`, `on-run` entries only; `Decisions`, `Code map`, and other `Learnings` skipped) |
| Implementation | Modified: `skill-bundles-app/CONTEXT.md`, `skill-bundles-app/mods/skill-bundles/link-skills.mjs`, `skill-bundles-app/mods/skill-bundles/main.js`, `powermods-core-app/mods/powermods-core/kit.json`, `powermods-core-app/mods/powermods-core/paths.js`, `powermods-core-app/mods/powermods-core/worktree.js`, `issues-app/mods/issues/agent-dialog.js`. Created: `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md`, `skill-bundles-app/client/skills-client.js`, `tools/sync-skills-client.mjs`, `skill-bundles-app/mods/skill-bundles/service.js`, `skill-bundles-app/mods/skill-bundles/skills-client.js`, `powermods-core-app/mods/powermods-core/skills-client.js`, `powermods-core-app/mods/powermods-core/worktree-skills.js`, `issues-app/mods/issues/skills-client.js`, `issues-app/mods/issues/skill-check-model.js`, `issues-app/mods/issues/skill-check.js`, `skill-bundles-app/tests/availability.test.mjs`, `skill-bundles-app/tests/service.test.mjs`, `powermods-core-app/tests/worktree-skills.test.mjs`, `issues-app/tests/skill-check.test.mjs`. | delimited |

Excluded pre-existing uncommitted files (per `workflow.md#worktree-evidence`): `issues-app/README.md`, `issues-app/mods/issues/kit.json`, `issues-app/mods/issues/links.js`, `issues-app/mods/issues/main.js`, `issues-app/preview-src.png`, `issues-app/preview.png`, `issues-app/mods/issues/comment-actions.js`, `issues-app/tests/comment-actions.test.mjs`, `tasks/prd-01-pilot-refactor/`. Also modified outside that list: `tasks/triage-log.jsonl` (pre-existing triage log line, outside feature code scope).

## Coverage matrix

| Source | Obligation | Implementation | Test | State | Evidence |
| --- | --- | --- | --- | --- | --- |
| FR-01 | Versioned `globalThis.skillBundles` API (7 members) + dedicated synced `skills-client.js` (`tools/sync-skills-client.mjs`), graceful degradation when off/unmounted | `skill-bundles-app/mods/skill-bundles/service.js:11,35-238`, `skill-bundles-app/mods/skill-bundles/main.js:108`, `skill-bundles-app/client/skills-client.js:23-35`, `tools/sync-skills-client.mjs:1-31` | `powermods-core-app/tests/worktree-skills.test.mjs` (`skills-client`), `skill-bundles-app/tests/service.test.mjs` (`CR-01`, `CR-02 & CR-06`), `node tools/sync-skills-client.mjs --check` | conformant | `createService()` guards `inspect`, `ensure`, and `syncManifest` with `isOff()` (`service.js:84,139,199`); `ensure()` and `syncManifest()` fail explicitly on `ctx.cloneError` (`service.js:148-151,210`); client copies match (`All copies match.`). |
| FR-02 | Hybrid `/skill` & `$skill` extraction, explicit list, built-in and path filtering, unknown leading `/skill` kept | `skill-bundles-app/client/skills-client.js:10-81` | `issues-app/tests/skill-check.test.mjs` (`TC-01`) | conformant | `TC-01` passes in the full 54/54 suite. |
| FR-03 | Harness- & account-aware availability for `claude`, `codex`, `agy`, `opencode`, `CLAUDE_CONFIG_DIR`/`CODEX_HOME`, remote `on`, Windows `agy` `.agents/skills.json` | `skill-bundles-app/mods/skill-bundles/link-skills.mjs:1385-1535`, `skill-bundles-app/mods/skill-bundles/service.js:41-99` | `skill-bundles-app/tests/availability.test.mjs` (`TC-03`, `CR-02 & CR-05`) | conformant | Local harness/account matrix, Windows `agy` `.agents/skills.json`, and subdirectory-to-toplevel normalization pass (`TC-03`, `CR-02 & CR-05`). |
| FR-04 | `projected: true` evaluates `(Manifest + Git-tracked Local + global/account)`, excluding main checkout Extra skills | `skill-bundles-app/mods/skill-bundles/link-skills.mjs:1504-1514,1580-1645` | `skill-bundles-app/tests/availability.test.mjs` (`TC-04`, `CR-02 & CR-05`) | conformant | `trackedSkillsInRoots()` now filters strictly to `<root>/<name>/SKILL.md` (`parts.length === 4 && parts[3] === "SKILL.md"`) and indexes frontmatter `name:` via `addSkillEntry()`. Both `TC-04` and `CR-02 & CR-05` pass. |
| FR-05 | Layered resolution (`missing_manifest`, `conflict`, `in_catalog`, `in_source`, `not_found` / unavailable warning with shortcut to `skill-bundles`), Extra persistence by default, Open-space-only `Save to skills.yaml` | `link-skills.mjs:1596-1684`, `service.js:138-196`, `issues-app/mods/issues/skill-check-model.js:6-140`, `issues-app/mods/issues/skill-check.js:118-255` | `skill-bundles-app/tests/availability.test.mjs` (`TC-05`), `skill-bundles-app/tests/service.test.mjs` (`CR-01`), `issues-app/tests/skill-check.test.mjs` (`TC-07`) | conformant | `serviceMissing` banner now renders `sb-missing-open` (`"Enable in PowerMods"` when disabled via `herdr-mods.disabled`, opening `mods-hub` on tab `"mods"`, else `"Open Skill Bundles"`; `skill-check.js:118-129,142-147`). `ensure()` fails before persisting or calling `apply()` when `ctx.cloneError` prevents resolving a required Catalog. Minor UI note on `plan.cloneError`/`warnings` recorded as optional `CR-02`. |
| FR-06 | `powermods-core` auto-links `skills.yaml` in `runCreate` (after `copyIgnored`, before `prepare`/setup), gated by `powermods-core.autoLinkSkills` (default `true`), warns without aborting | `powermods-core-app/mods/powermods-core/kit.json:49-56`, `paths.js:13`, `worktree.js:222-229`, `worktree-skills.js:8-29`, `service.js:198-221` | `powermods-core-app/tests/worktree-skills.test.mjs` (`TC-06`), `skill-bundles-app/tests/service.test.mjs` (`CR-01`) | conformant | `syncManifest()` now returns `{ ok: false, skipped: false, reason: "clone_error", linked: [], converted: [], errors: [ctx.cloneError] }` when `ctx.cloneError` is set (`service.js:210`), verified by `service.test.mjs:37-52`. `TC-06` passes. |
| FR-07 | `issues-app` `AgentDialog` debounced check on state changes, inline UI only when skill required, nothing written before **Start agent**, links via `prepare` or before `tab.new` | `issues-app/mods/issues/skill-check.js:23-255`, `issues-app/mods/issues/agent-dialog.js:186-187,248,295,336,344,398-408,496-529` | `issues-app/tests/skill-check.test.mjs` (`TC-07`), `herdr-app check` on installed copy | not verifiable | All code fixes verified (`CR-02` toplevel normalization, `CR-03` shortcut button, `herdr-app check` exit 0, `cx.spawn` used properly in `skill-check.js:76` and `agent-dialog.js:488`). Live Herdr visual check + clicking **Start agent** remains pending as post-review manual QA per `workflow.md#hil-01-02` and `techspec.md#test-approach` (see Limitations). |
| FR-08 | Codex automatic `/skill` → `$skill` rewrite on launch + inline note; other harnesses keep `/skill` | `skill-bundles-app/client/skills-client.js:87-129`, `issues-app/mods/issues/skill-check-model.js:148-161`, `skill-check.js:130-133`, `agent-dialog.js:508` | `issues-app/tests/skill-check.test.mjs` (`TC-02`, `TC-07`) | conformant | `TC-02` and `TC-07` pass. |
| NFR-01 | Update `skill-bundles-app/CONTEXT.md` (4 terms) and create ADR 0006 | `skill-bundles-app/CONTEXT.md:110-126`, `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md` | Unchanged since `codereview_01` (`TC-09`) | conformant | Verified in `codereview_01`; no changes since. |
| NFR-02 | Cross-platform (Windows/macOS/Linux) & remote space (`on`) parity, NTFS junctions + `.agents/skills.json` | `link-skills.mjs:1525-1531`, `service.js:41-81`, `agent-dialog.js:405`, `worktree.js:224` | `TC-03` (Windows verified), `TC-10` | not verifiable | Windows NTFS junction + `.agents/skills.json` verified by `TC-03`. macOS/Linux symlink branches and live remote `on` execution remain unverified on this Windows host (see Limitations). |
| NFR-03 | Non-blocking checks & resilient degradation on missing/disabled `skill-bundles` or errors | `skills-client.js:23-35`, `worktree-skills.js:8-29`, `skill-check.js:76-105,141-165`, `service.js:84,139,199` | `TC-06`, `TC-07`, `service.test.mjs`, `TC-10` | conformant | Non-blocking debounced checks, `isOff()` entry guards, explicit `cloneError` handling, and graceful fallback verified. |

## Compliance with rules and skills

| Rule or skill | State | Evidence |
| --- | --- | --- |
| `AGENTS.md` — English-only repository text | OK | All added/modified code, UI strings, comments, tests, and docs are in English. |
| `AGENTS.md` — No cross-mod imports | OK | `QA-03` scan across all created/modified mod files returned `0` hits. |
| `AGENTS.md` — Worktrees only through `powermods-core` | OK | `QA-04` scan returned `0` new hits (only pre-existing test lines in `skill-bundles-app/tests/links.test.mjs:131,168`). |
| `AGENTS.md` — `herdr-mods.disabled` (`kitOff()`) | OK | `skill-bundles/main.js:108` passes `kitOff` to `registerService(kitOff)`; `service.js:84,139,199,227` check `isOff()` on `alive()` and all async service methods. |
| `AGENTS.md` — `kit.json` settings in `shared()`, read live | OK | `powermods-core/kit.json:49-56`, `paths.js:13`, `worktree.js:225`. |
| `AGENTS.md` — Copy changed mod files to `~/.config/herdr-app/mods/` and run `herdr-app check` on installed copies only | OK | SHA-256 matched `13/13` changed mod files between repo and `~/.config/herdr-app/mods/`; `herdr-app check` ran once per installed mod directory and exited `0` for all three. |
| `AGENTS.md` — Async handlers inside `cx.spawn` | OK | `skill-check.js:76` and `agent-dialog.js:488` run async work inside `cx.spawn(async (cx) => ...)`. Live click verification remains pending post-review (see Limitations). |
| `mods-hub` integration contract | OK | `skill-check.js:124-125` writes `tab: "mods"` to `shared("mods-hub")` and runs `mod.open`, matching `mods-hub-app/mods/mods-hub/main.js:47,367`. |
| `sdd-snapshot/references/load.md` — Independent-stage filter | OK | Loaded only header, load map, next step brief, `Open threads`, and `on-run` entries. |

## Quality profile

| ID | Rule | Class | Command | Hits | State |
| --- | --- | --- | --- | --- | --- |
| QA-01 | No empty `catch {}` or `.catch(() => {})` in newly added/modified lines | blocking | Node diff + new-file scan over `53fca06..working tree` | `0` of `0` (previous `void e` no-op at `link-skills.mjs:1423` replaced with `warnings.push(...)`) | OK |
| QA-02 | No shell command string interpolation (`shell: true`, `execSync`, `child_process.exec`) in new code | blocking | Node diff + new-file scan over `53fca06..working tree` | `0` of `0` | OK |
| QA-03 | No cross-mod imports (`from "../"`) inside mod folders | blocking | Node diff + new-file scan over mod files | `0` of `0` | OK |
| QA-04 | No direct `git worktree add` or `git worktree remove` outside `powermods-core` | blocking | Node scan across `skill-bundles-app` and `issues-app` | `0` new of `2` total (both pre-existing in `skill-bundles-app/tests/links.test.mjs:131,168`) | pre-existing |
| QA-05 | Keep new modules concise (<300 lines) and avoid 4+ positional params on new functions | reservation | Line count + parameter-count scan on new/modified functions | `0` new (`skills-client.js`: 130, `sync-skills-client.mjs`: 31, `service.js`: 238, `worktree-skills.js`: 29, `skill-check-model.js`: 162, `skill-check.js`: 255; `addSkillEntry` and `globalRootsFor` now use options objects) | OK |

- Terrain baseline: applied from TechSpec (`techspec.md#terrain-baseline`, measured at `53fca06`)
- Hits discounted by baseline: 2 (pre-existing `worktree add`/`remove` in `skill-bundles-app/tests/links.test.mjs`, commit `1936b0f`)
- Reservations accumulated in the feature: 0 (`codereview_01/QA-05` resolved)
- Suggested escalation: `no trigger fired` (threshold: 8+ reservation hits, new file >600 lines, or duplication in 3+ places)

## TechSpec adherence

| Decision or contract | State | Evidence |
| --- | --- | --- |
| DEC-01 (Unified Links via `skill-bundles`) | YES | `link-skills.mjs`, `service.js`, `agent-dialog.js` |
| DEC-02 (`globalThis.skillBundles` v1 + `skills-client.js` + `sync-skills-client.mjs`) | YES | `service.js:11,35-238`, `skills-client.js`, `tools/sync-skills-client.mjs` |
| DEC-03 (Two-level worktree sync: `powermods-core` Manifest + `AgentDialog` `prepare`) | YES | `worktree.js:222-229`, `service.js:148-151,210`, `agent-dialog.js:518-525` |
| DEC-04 (`projected: true` excludes main checkout Extra skills) | YES | `link-skills.mjs:1504-1514,1580-1645`; `TC-04` and `CR-02 & CR-05` |
| DEC-05 (Harness- & account-aware discovery in `link-skills.mjs`) | YES | `link-skills.mjs:1385-1535`; `TC-03` |
| DEC-06 (Pure `extractPromptSkills` & `adaptPromptForAgent` in `skills-client.js`) | YES | `skills-client.js:42-129`; `TC-01`, `TC-02` |
| DEC-07 (Cohesive new modules instead of large refactors) | YES | All new modules under 260 lines; minimal edits to existing files |
| DEC-08 (`persist: true` guardrail in both UI and service) | YES | Enforced in UI (`skill-check-model.js:32,110,136`, `agent-dialog.js:520`) and now in service (`service.js:140`: `effectivePersist = (projected || target === "worktree") ? false : Boolean(persist)`) |
| Contract: `globalThis.skillBundles` 7 members | YES | `service.js:225-233` |
| Contract: `powermods-core.autoLinkSkills` setting | YES | `powermods-core/kit.json:49-56`, `paths.js:13`, `worktree.js:225` |

## Verified tasks

| Task | Location | State | Handoff and evidence |
| --- | --- | --- | --- |
| T01 | `tasks/prd-02-skill-availability/done/task_01.md` | COMPLETE | Verified in `codereview_01`; `CR-01` fixed in `T03`. |
| T02 | `tasks/prd-02-skill-availability/done/task_02.md` | COMPLETE | Verified in `codereview_01`; `CR-02` and `CR-03` fixed in `T03`. |
| T03 | `tasks/prd-02-skill-availability/codereview_01/done/task_03.md` | COMPLETE | All 7 prior items (`CR-01..CR-06`, `QA-05`) fixed, installed copies match SHA-256, `herdr-app check` passes on all 3 mods, full `54/54` test suite passes (closing the handoff's partial re-run note). |

## Executed validations

- Profile and scope: Full Node.js unit/integration suites across `skill-bundles-app`, `powermods-core-app`, and `issues-app`; client sync checks; `herdr-app check` on installed copies under `~/.config/herdr-app/mods/` (one directory per invocation); SHA-256 parity check on all 13 changed mod files; TechSpec quality profile `QA-01..QA-05`.
- Validated state: Windows (`win32`), working tree on `53fca06`, Node.js `node --test`.
- Reused evidence: `NFR-01` (`CONTEXT.md` and ADR 0006) unchanged since `codereview_01`; all code, test, sync, hash, and `herdr-app check` validations were freshly executed in this session.
- Manual acceptance: **pending post-review** — live Herdr app visual check and clicking **Start agent** (per `workflow.md#hil-01-02`, `techspec.md#test-approach`, and `AGENTS.md`).

| Command | Result | Obligations covered |
| --- | --- | --- |
| `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs issues-app/tests/*.test.mjs` | passed (54/54 tests, 0 failed, 0 cancelled, 0 skipped, 26.3s) | `FR-01..FR-08`, `TC-01..TC-07`, `CR-01`, `CR-02`, `CR-05`, `CR-06` |
| `node tools/sync-skills-client.mjs --check` | passed (`All copies match.`, exit 0) | `FR-01`, `TC-08` |
| `node tools/sync-core-client.mjs --check` | passed (`All copies match.`, exit 0) | regression |
| `herdr-app check "$HOME\.config\herdr-app\mods\skill-bundles"` | passed (exit 0) | `NFR-02`, `NFR-03`, `TC-10` |
| `herdr-app check "$HOME\.config\herdr-app\mods\powermods-core"` | passed (exit 0) | `NFR-02`, `NFR-03`, `TC-10` |
| `herdr-app check "$HOME\.config\herdr-app\mods\issues"` | passed (exit 0) | `NFR-02`, `NFR-03`, `TC-10` |
| SHA-256 repo vs `~/.config/herdr-app/mods/` (13 changed mod files) | passed (13/13 `MATCH`) | `AGENTS.md` install parity |

## Findings

| ID | Severity | Source | Evidence | Impact | Proven recommendation |
| --- | --- | --- | --- | --- | --- |
| CR-01 | Low (optional) | `codereview_01/CR-06` follow-up | `skill-bundles-app/mods/skill-bundles/service.js:141-153` — `activeJob()` is checked before `await resolveProjectContext(project, on)`, leaving a small async TOCTOU window before `setSharedFn(KEY_JOB, ...)` is written. | Two near-simultaneous `ensure()` calls could both pass `activeJob()` before either acquires `KEY_JOB`; unlikely in single-user dialog interaction. | Optional: re-check `activeJob()` right before `setSharedFn(KEY_JOB, ...)` (after `await resolveProjectContext`). |
| CR-02 | Low (optional) | `FR-05`, `codereview_01/CR-04` follow-up | `issues-app/mods/issues/skill-check-model.js:58-68`, `issues-app/mods/issues/skill-check.js:154-165` — `service.js:100` returns `cloneError` on `inspect()` (copied to `plan.cloneError`) and `link-skills.mjs:1683` returns `warnings` (non-`ENOENT` plugin dir errors), but `skill-check.js` renders neither. | When a Catalog clone fails during `inspect()` without throwing, requested skills still fall back to `not_found` with the warning row and shortcut, but the user does not see the specific `cloneError` reason or `agy` plugin read warning inline. | Optional: propagate `warnings` in `buildSkillPlan()` and display `plan.cloneError` / `plan.warnings` using `warnRow` or `ui.hint` in `skill-check.js`. |

## Previous findings (re-review only)

| Review/ID | State | Current evidence |
| --- | --- | --- |
| `codereview_01/CR-01` | resolved | `service.js:148-151` fails loudly before `persistToManifest`/`apply` when `needsCatalog && !ctx.clone`; `service.js:210` returns `{ ok: false, reason: "clone_error", errors: [ctx.cloneError] }` when `ctx.cloneError` is set. Verified by `skill-bundles-app/tests/service.test.mjs:37-71`. |
| `codereview_01/CR-02` | resolved | `service.js:44-47,202-205` normalize `project` via `catalog.gitRoot(rawRoot, on)` (confirmed export in `catalog.js:113`); `link-skills.mjs:1519,1688` normalize via `tryGit(project, ["rev-parse", "--show-toplevel"])`. Verified by `availability.test.mjs:238-274` and `service.test.mjs:73-107`. |
| `codereview_01/CR-03` | resolved | `skill-check.js:118-129,142-147` renders `sb-missing-open` shortcut (`"Enable in PowerMods"` when disabled via `herdr-mods.disabled`, opening `mods-hub` with `tab: "mods"` matching `mods-hub/main.js:47,367`; `"Open Skill Bundles"` otherwise). `herdr-app check` passes on installed `issues`. |
| `codereview_01/CR-04` | resolved | `link-skills.mjs:1423` replaces `void e` with `warnings.push(...)` for non-`ENOENT` errors and `availability()` returns `warnings` at line `1683`. (Surfacing `warnings` in `issues` UI is noted as optional `CR-02`.) |
| `codereview_01/CR-05` | resolved | `link-skills.mjs:1504-1514` filters `trackedSkillsInRoots()` strictly to `<root>/<name>/SKILL.md` (`parts.length === 4 && parts[3] === "SKILL.md"`) and indexes frontmatter `name:` via `addSkillEntry()`. Verified by `availability.test.mjs:238-265`. |
| `codereview_01/CR-06` | resolved | `service.js:84,139,199` add `isOff()` entry guards; `service.js:140` enforces `effectivePersist = false` when `projected || target === "worktree"`; `service.js:153,194` acquire and clear `KEY_JOB` (`skill-bundles.job`, matching `main.js:52`) in `try/finally`. Verified by `service.test.mjs:73-107`. Minor TOCTOU window noted as optional `CR-01`. |
| `codereview_01/QA-05` | resolved | `link-skills.mjs:1445` (`addSkillEntry`) and `link-skills.mjs:1399` (`globalRootsFor`) now use options objects. `QA-05` scan shows `0` new 4+ positional parameter functions across the feature. |

## Limitations and open items

- **Post-review manual acceptance pending (`FR-07`, `AGENTS.md`, `O-01`):** Live Herdr UI inspection and clicking **Start agent** (to verify async `cx.spawn` handlers, inline Bundle/Only-skill chips, `serviceMissing` shortcut button, Codex note, Open-space-only `Save to skills.yaml`, and clean `git status`) must be executed by the user before final completion/release. Per `workflow.md#hil-01-02`, manual QA is scheduled post-review.
- **Platform and remote parity unverified (`NFR-02`):** Automated tests ran locally on Windows (`win32`). macOS/Linux symlink branches and live execution over a remote machine (`on`) were not executed in this environment.
- **Minor worktree delta note:** `tasks/triage-log.jsonl` is modified in the worktree (1 line from `sdd-triage`) and is not listed in `workflow.md#worktree-evidence`; it is outside feature code scope.

## Conclusion

`APPROVED WITH RESERVATIONS` — Every finding from `codereview_01` (`CR-01..CR-06`, `QA-05`) is resolved and verified, all `54/54` tests pass, both client sync checks exit `0`, all `13/13` installed mod files match repository SHA-256 hashes, all `3/3` installed mods pass `herdr-app check`, and the quality profile has `0` blocking hits and `0` new reservation hits. Only two Low/optional hardening notes (`CR-01`, `CR-02`) remain, along with the scheduled post-review live Herdr manual acceptance (`FR-07`, `O-01`) and unverified macOS/Linux/remote `on` parity (`NFR-02`).
