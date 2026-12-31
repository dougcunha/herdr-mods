# Code review report — Skill Availability for Agent Launchers (`02-skill-availability`)

## Summary

- Status: APPROVED WITH RESERVATIONS
- Execution: delegated reviewer
- Git scope: `53fca06bcf0f250bca0683f679558abf2c348702..working tree` (HEAD equals base `53fca06`; all feature changes are uncommitted modified and untracked files; 9 pre-existing dirty/untracked paths listed in `workflow.md#worktree-evidence` are excluded)
- Previous review: `tasks/prd-02-skill-availability/codereview_02/codereview.md`

## Sources and scope

| Source | Path or reference | State |
| --- | --- | --- |
| PRD | `tasks/prd-02-skill-availability/prd.md` | read |
| TechSpec | `tasks/prd-02-skill-availability/techspec.md` | read |
| Manifest | `tasks/prd-02-skill-availability/tasks.md` | read |
| Workflow | `tasks/prd-02-skill-availability/workflow.md` | read |
| Handoffs | `tasks/prd-02-skill-availability/done/task_01.md`, `tasks/prd-02-skill-availability/done/task_02.md`, `tasks/prd-02-skill-availability/codereview_02/done/task_04.md` | read |
| Previous review | `tasks/prd-02-skill-availability/codereview_02/codereview.md` | read |
| Snapshot | `tasks/prd-02-skill-availability/context-snapshot.md` | read with independent-stage filter (header, load map, next step brief, `Open threads`, `on-run` entries only; `Decisions`, `Code map`, and other `Learnings` skipped) |
| Implementation | Modified: `skill-bundles-app/CONTEXT.md`, `skill-bundles-app/mods/skill-bundles/link-skills.mjs`, `skill-bundles-app/mods/skill-bundles/main.js`, `powermods-core-app/mods/powermods-core/kit.json`, `powermods-core-app/mods/powermods-core/paths.js`, `powermods-core-app/mods/powermods-core/worktree.js`, `issues-app/mods/issues/agent-dialog.js`. Created: `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md`, `skill-bundles-app/client/skills-client.js`, `tools/sync-skills-client.mjs`, `skill-bundles-app/mods/skill-bundles/service.js`, `skill-bundles-app/mods/skill-bundles/skills-client.js`, `powermods-core-app/mods/powermods-core/skills-client.js`, `powermods-core-app/mods/powermods-core/worktree-skills.js`, `issues-app/mods/issues/skills-client.js`, `issues-app/mods/issues/skill-check-model.js`, `issues-app/mods/issues/skill-check.js`, `skill-bundles-app/tests/availability.test.mjs`, `skill-bundles-app/tests/service.test.mjs`, `powermods-core-app/tests/worktree-skills.test.mjs`, `issues-app/tests/skill-check.test.mjs`. | delimited |

Excluded pre-existing uncommitted files (per `workflow.md#worktree-evidence`): `issues-app/README.md`, `issues-app/mods/issues/kit.json`, `issues-app/mods/issues/links.js`, `issues-app/mods/issues/main.js`, `issues-app/preview-src.png`, `issues-app/preview.png`, `issues-app/mods/issues/comment-actions.js`, `issues-app/tests/comment-actions.test.mjs`, `tasks/prd-01-pilot-refactor/`. Also modified outside that list: `tasks/triage-log.jsonl` (pre-existing triage log entry, outside feature code scope).

Snapshot header validation: `covers_through: codereview_02/T04` matches `codereview_02/done/task_04.md`; `git_head: 53fca06` matches `git rev-parse HEAD`; `superseded_by: —`; `status: active`. Worktree matches the listed feature changes plus pre-existing dirty/untracked paths.

## Coverage matrix

| Source | Obligation | Implementation | Test | State | Evidence |
| --- | --- | --- | --- | --- | --- |
| FR-01 | Versioned `globalThis.skillBundles` API (7 members) + dedicated synced `skills-client.js` (`tools/sync-skills-client.mjs`), graceful degradation when off/unmounted | `skill-bundles-app/mods/skill-bundles/service.js:11,35-244`, `skill-bundles-app/mods/skill-bundles/main.js:108`, `skill-bundles-app/client/skills-client.js`, `tools/sync-skills-client.mjs` | `powermods-core-app/tests/worktree-skills.test.mjs`, `skill-bundles-app/tests/service.test.mjs`, `node tools/sync-skills-client.mjs --check` | conformant | `createService()` guards `inspect`, `ensure`, and `syncManifest` with `isOff()` (`service.js:84,139,203`); `ensure()` re-checks `activeJob()` synchronously before acquiring `KEY_JOB` (`service.js:154-159`); `sync-skills-client.mjs --check` exits 0 (`All copies match.`). |
| FR-02 | Hybrid `/skill` & `$skill` extraction, explicit list, built-in and path filtering, unknown leading `/skill` kept | `skill-bundles-app/client/skills-client.js` | `issues-app/tests/skill-check.test.mjs` (`TC-01`) | conformant | `TC-01` passes in the full 55/55 suite. |
| FR-03 | Harness- & account-aware availability for `claude`, `codex`, `agy`, `opencode`, `CLAUDE_CONFIG_DIR`/`CODEX_HOME`, remote `on`, Windows `agy` `.agents/skills.json` | `skill-bundles-app/mods/skill-bundles/link-skills.mjs`, `skill-bundles-app/mods/skill-bundles/service.js:41-101` | `skill-bundles-app/tests/availability.test.mjs` (`TC-03`, `CR-02 & CR-05`) | conformant | Local harness/account matrix, Windows `agy` `.agents/skills.json`, and subdirectory-to-toplevel normalization pass (`TC-03`, `CR-02 & CR-05`). |
| FR-04 | `projected: true` evaluates `(Manifest + Git-tracked Local + global/account)`, excluding main checkout Extra skills | `skill-bundles-app/mods/skill-bundles/link-skills.mjs` | `skill-bundles-app/tests/availability.test.mjs` (`TC-04`, `CR-02 & CR-05`) | conformant | `TC-04` and `CR-02 & CR-05` pass in the full 55/55 suite. |
| FR-05 | Layered resolution (`missing_manifest`, `conflict`, `in_catalog`, `in_source`, `not_found` / unavailable warning with shortcut to `skill-bundles`), Extra persistence by default, Open-space-only `Save to skills.yaml` | `link-skills.mjs:1660-1684`, `service.js:138-200`, `issues-app/mods/issues/skill-check-model.js:27-146`, `issues-app/mods/issues/skill-check.js:121-260` | `skill-bundles-app/tests/availability.test.mjs` (`TC-05`), `skill-bundles-app/tests/service.test.mjs`, `issues-app/tests/skill-check.test.mjs` (`TC-07`) | conformant | All resolution states, `persist` guardrail (`skill-check-model.js:32,113,139`, `service.js:140`), `serviceMissing` shortcut (`skill-check.js:121-150`), and inline rendering of `plan.cloneError` and `plan.warnings` (`skill-check-model.js:62-63`, `skill-check.js:162,166-168`) are implemented and tested. |
| FR-06 | `powermods-core` auto-links `skills.yaml` in `runCreate` (after `copyIgnored`, before `prepare`/setup), gated by `powermods-core.autoLinkSkills` (default `true`), warns without aborting | `powermods-core-app/mods/powermods-core/kit.json:49-56`, `paths.js:13`, `worktree.js:222-229,246`, `worktree-skills.js`, `service.js:202-227` | `powermods-core-app/tests/worktree-skills.test.mjs` (`TC-06`), `skill-bundles-app/tests/service.test.mjs` (`CR-01`) | conformant | `syncManifest()` returns `{ ok: false, reason: "clone_error", errors: [ctx.cloneError] }` when `ctx.cloneError` is set (`service.js:214`); `TC-06` and `service.test.mjs` pass. |
| FR-07 | `issues-app` `AgentDialog` debounced check on state changes, inline UI only when skill required, nothing written before **Start agent**, links via `prepare` or before `tab.new` | `issues-app/mods/issues/skill-check.js:23-260`, `issues-app/mods/issues/agent-dialog.js:186-187,248,295,336,344,389-405,537-547,612,746-757` | `issues-app/tests/skill-check.test.mjs` (`TC-07`), `herdr-app check` on installed copy | not verifiable | All code paths, `cx.spawn` async handling (`skill-check.js:76`), `warnings`/`cloneError` display, and `herdr-app check` pass. Live Herdr UI inspection and clicking **Start agent** remain pending post-review manual QA per `workflow.md#hil-01-02`, `techspec.md#test-approach`, and `AGENTS.md` (see Limitations). |
| FR-08 | Codex automatic `/skill` → `$skill` rewrite on launch + inline note; other harnesses keep `/skill` | `skill-bundles-app/client/skills-client.js`, `issues-app/mods/issues/skill-check-model.js:149-163`, `skill-check.js:132-135`, `agent-dialog.js` | `issues-app/tests/skill-check.test.mjs` (`TC-02`, `TC-07`) | conformant | `TC-02` and `TC-07` pass. |
| NFR-01 | Update `skill-bundles-app/CONTEXT.md` (4 terms) and create ADR 0006 | `skill-bundles-app/CONTEXT.md`, `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md` | Unchanged since `codereview_01` (`TC-09`) | conformant | Verified in `codereview_01`; no changes since. |
| NFR-02 | Cross-platform (Windows/macOS/Linux) & remote space (`on`) parity, NTFS junctions + `.agents/skills.json` | `link-skills.mjs`, `service.js:41-81`, `agent-dialog.js:398-405`, `worktree.js:222-229` | `TC-03` (Windows verified), `TC-10` | not verifiable | Windows NTFS junction + `.agents/skills.json` verified by `TC-03`. macOS/Linux symlink branches and live execution over a remote machine (`on`) remain unverified on this Windows host (see Limitations). |
| NFR-03 | Non-blocking checks & resilient degradation on missing/disabled `skill-bundles` or errors | `skills-client.js`, `worktree-skills.js`, `skill-check.js:76-107,143-168`, `service.js:84,139,154-159,203` | `TC-06`, `TC-07`, `service.test.mjs`, `TC-10` | conformant | Debounced checks, `isOff()` guards, synchronous `activeJob()` re-check, explicit `cloneError`/`warnings` propagation, and graceful fallback verified. |

## Compliance with rules and skills

| Rule or skill | State | Evidence |
| --- | --- | --- |
| `AGENTS.md` — English-only repository text | OK | Changed/added code, UI strings, comments, tests, and docs inspected are in English. |
| `AGENTS.md` — No cross-mod imports | OK | `QA-03` scan across all created/modified mod files returned `0` hits. |
| `AGENTS.md` — Worktrees only through `powermods-core` | OK | `QA-04` scan returned `0` new hits (`2` pre-existing test lines in `skill-bundles-app/tests/links.test.mjs:131,168`). |
| `AGENTS.md` — `herdr-mods.disabled` (`kitOff()`) | OK | `skill-bundles/main.js:108` registers `registerService(kitOff)`; `service.js:84,139,203,231` enforce `isOff()`. |
| `AGENTS.md` — `kit.json` settings in `shared()`, read live | OK | `powermods-core/kit.json:49-56`, `paths.js:13`, `worktree.js:225`. |
| `AGENTS.md` — Copy changed mod files to `~/.config/herdr-app/mods/` and run `herdr-app check` on installed copies only | OK | SHA-256 matched `13/13` changed mod files between repository and `~/.config/herdr-app/mods/`; `herdr-app check` exited `0` for each of the 3 installed mod folders (one directory per invocation). |
| `AGENTS.md` — Async handlers inside `cx.spawn` | OK | `skill-check.js:76` uses `cx.spawn(async (cx) => ...)`. Live click verification remains pending post-review (see Limitations). |
| `sdd-snapshot/references/load.md` — Independent-stage filter | OK | Loaded only header, load map, next step brief, `Open threads`, and `on-run` entries. |

## Quality profile

| ID | Rule | Class | Command | Hits | State |
| --- | --- | --- | --- | --- | --- |
| QA-01 | No empty `catch {}` or `.catch(() => {})` in newly added/modified lines | blocking | Node diff (`53fca06`) + new-file scan | `0` of `0` | OK |
| QA-02 | No shell command string interpolation (`shell: true`, `execSync`, `child_process.exec`) in new code | blocking | Node diff (`53fca06`) + new-file scan | `0` of `0` | OK |
| QA-03 | No cross-mod imports (`from "../"`) inside mod folders | blocking | Node diff (`53fca06`) + new-file scan over mod files | `0` of `0` | OK |
| QA-04 | No direct `git worktree add` or `git worktree remove` outside `powermods-core` | blocking | Node scan across `skill-bundles-app` and `issues-app` | `0` new of `2` total (`skill-bundles-app/tests/links.test.mjs:131,168`) | pre-existing |
| QA-05 | Keep new modules concise (<300 lines) and avoid 4+ positional params on new functions | reservation | Line count + parameter-count scan on new modules and added `link-skills.mjs` lines | `0` new (`skills-client.js`: 130, `sync-skills-client.mjs`: 31, `service.js`: 244, `worktree-skills.js`: 29, `skill-check-model.js`: 163, `skill-check.js`: 260; 0 functions with >=4 positional params) | OK |

- Terrain baseline: applied from TechSpec (`techspec.md#terrain-baseline`, measured at `53fca06`)
- Hits discounted by baseline: 2 (pre-existing `worktree add`/`remove` in `skill-bundles-app/tests/links.test.mjs:131,168`)
- Reservations accumulated in the feature: 0
- Suggested escalation: `no trigger fired`

## TechSpec adherence

| Decision or contract | State | Evidence |
| --- | --- | --- |
| DEC-01 (Unified Links via `skill-bundles`) | YES | `link-skills.mjs`, `service.js`, `agent-dialog.js` |
| DEC-02 (`globalThis.skillBundles` v1 + `skills-client.js` + `sync-skills-client.mjs`) | YES | `service.js:11,229-244`, `skills-client.js`, `tools/sync-skills-client.mjs` |
| DEC-03 (Two-level worktree sync: `powermods-core` Manifest + `AgentDialog` `prepare`) | YES | `worktree.js:222-229`, `service.js:148-151,214`, `agent-dialog.js:537-547` |
| DEC-04 (`projected: true` excludes main checkout Extra skills) | YES | `link-skills.mjs`; `TC-04` and `CR-02 & CR-05` pass |
| DEC-05 (Harness- & account-aware discovery in `link-skills.mjs`) | YES | `link-skills.mjs`; `TC-03` passes |
| DEC-06 (Pure `extractPromptSkills` & `adaptPromptForAgent` in `skills-client.js`) | YES | `skills-client.js`; `TC-01`, `TC-02` pass |
| DEC-07 (Cohesive new modules instead of large refactors) | YES | All new modules <=260 lines; minimal edits to existing files (`agent-dialog.js`: +64/-, `worktree.js`: +12/-, `main.js`: +2) |
| DEC-08 (`persist: true` guardrail in both UI and service) | YES | `skill-check-model.js:32,113,139`, `agent-dialog.js:543`, `service.js:140` |
| Contract: `globalThis.skillBundles` 7 members | YES | `service.js:229-237` |
| Contract: `powermods-core.autoLinkSkills` setting | YES | `powermods-core/kit.json:49-56`, `paths.js:13`, `worktree.js:225` |

## Verified tasks

| Task | Location | State | Handoff and evidence |
| --- | --- | --- | --- |
| T01 | `tasks/prd-02-skill-availability/done/task_01.md` | COMPLETE | Verified in `codereview_01` and `codereview_02`; `codereview_02/CR-01` fixed in `T04`. |
| T02 | `tasks/prd-02-skill-availability/done/task_02.md` | COMPLETE | Verified in `codereview_01` and `codereview_02`; `codereview_02/CR-02` fixed in `T04`. |
| T03 | `tasks/prd-02-skill-availability/codereview_01/done/task_03.md` | COMPLETE | Verified in `codereview_02`; all `codereview_01` items remain resolved. |
| T04 | `tasks/prd-02-skill-availability/codereview_02/done/task_04.md` | COMPLETE | Both `codereview_02` reservations (`CR-01`, `CR-02`) fixed with unit tests, installed copies match SHA-256 (`13/13`), `herdr-app check` passes on all 3 mods, and full `55/55` suite passes. |

## Executed validations

- Profile and scope: Full Node.js unit/integration suites across `skill-bundles-app`, `powermods-core-app`, and `issues-app`; both client sync checks; `herdr-app check` on installed copies under `~/.config/herdr-app/mods/` (one directory per invocation); SHA-256 parity check across all 13 changed mod files; TechSpec quality profile `QA-01..QA-05` over `53fca06..working tree`.
- Validated state: Windows (`win32`), working tree on `53fca06`, Node.js `node --test`.
- Reused evidence: `NFR-01` (`CONTEXT.md` and ADR 0006) unchanged since `codereview_01`; all tests, sync checks, SHA-256 parity, `herdr-app check`, and `QA-01..QA-05` scans were freshly executed in this session.
- Manual acceptance: **pending post-review** — live Herdr app visual check and clicking **Start agent** (per `workflow.md#hil-01-02`, `techspec.md#test-approach`, and `AGENTS.md`).

| Command | Result | Obligations covered |
| --- | --- | --- |
| `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs issues-app/tests/*.test.mjs` | passed (55/55 tests, 0 failed, 0 cancelled, 0 skipped, 37.6s) | `FR-01..FR-08`, `TC-01..TC-07`, `codereview_02/CR-01`, `codereview_02/CR-02` |
| `node tools/sync-skills-client.mjs --check` | passed (`All copies match.`, exit 0) | `FR-01`, `TC-08` |
| `node tools/sync-core-client.mjs --check` | passed (`All copies match.`, exit 0) | regression |
| `herdr-app check "$HOME\.config\herdr-app\mods\skill-bundles"` | passed (exit 0) | `NFR-02`, `NFR-03`, `TC-10` |
| `herdr-app check "$HOME\.config\herdr-app\mods\powermods-core"` | passed (exit 0) | `NFR-02`, `NFR-03`, `TC-10` |
| `herdr-app check "$HOME\.config\herdr-app\mods\issues"` | passed (exit 0) | `NFR-02`, `NFR-03`, `TC-10` |
| SHA-256 repo vs `~/.config/herdr-app/mods/` (13 changed mod files) | passed (13/13 matched, 0 mismatched/missing) | `AGENTS.md` install parity |

## Findings

| ID | Severity | Source | Evidence | Impact | Proven recommendation |
| --- | --- | --- | --- | --- | --- |
| — | — | — | No findings in this review. | — | — |

## Previous findings (re-review only)

| Review/ID | State | Current evidence |
| --- | --- | --- |
| `codereview_02/CR-01` | resolved | `skill-bundles-app/mods/skill-bundles/service.js:154-159` re-checks `activeJob()` immediately before `setSharedFn(KEY_JOB, ...)` after `await resolveProjectContext(project, on)`, with no `await` between check and set, closing the TOCTOU window. Regression test `skill-bundles-app/tests/service.test.mjs:110-132` mutates `store["skill-bundles.job"]` during `catalog.gitRoot()` and asserts `ensure()` fails with `/sync all/`, preserves `otherJob`, and performs 0 `linkScript` calls. |
| `codereview_02/CR-02` | resolved | `issues-app/mods/issues/skill-check-model.js:62-63` preserves `cloneError` and copies `warnings` (defaulting to `[]`). `issues-app/mods/issues/skill-check.js:162,166-168` renders `plan.cloneError` via `warnRow("sb-clone-open", ...)` and each entry of `plan.warnings` via `ui.hint(...)`, matching `link-skills.mjs:1683`. Regression test `issues-app/tests/skill-check.test.mjs:136-140` verifies default `[]` and preservation of both fields. |

## Limitations and open items

- **Post-review manual acceptance pending (`FR-07`, `AGENTS.md`, `O-01`):** Live Herdr UI inspection and clicking **Start agent** (to verify async `cx.spawn` handlers, inline Bundle/Only-skill chips, `serviceMissing` shortcut button, `cloneError`/`warnings` display, Codex note, Open-space-only `Save to skills.yaml`, and clean `git status`) must be executed by the user before final completion/release. Per `workflow.md#hil-01-02`, manual QA is scheduled post-review.
- **Platform and remote parity unverified (`NFR-02`):** Automated tests ran locally on Windows (`win32`). macOS/Linux symlink branches and live execution over a remote machine (`on`) were not executed in this environment.
- **Minor worktree delta note:** `tasks/triage-log.jsonl` is modified in the worktree and is not listed in `workflow.md#worktree-evidence`; it is outside feature code scope.

## Conclusion

`APPROVED WITH RESERVATIONS` — Both optional reservations from `codereview_02` (`CR-01`, `CR-02`) are resolved with targeted regression tests and zero new findings. All `55/55` tests pass, both client sync checks exit `0`, all `13/13` installed mod files match repository SHA-256 hashes, all `3/3` installed mods pass `herdr-app check`, and the quality profile has `0` blocking hits and `0` new reservation hits. Status remains `APPROVED WITH RESERVATIONS` solely for the unexecuted post-review live Herdr manual acceptance (`FR-07`, `O-01`) and unverified macOS/Linux/remote `on` parity (`NFR-02`).
