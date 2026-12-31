# Code review report — Skill Availability for Agent Launchers (`02-skill-availability`)

## Summary

- Status: REJECTED
- Execution: delegated reviewer
- Git scope: `53fca06bcf0f250bca0683f679558abf2c348702..working tree` (HEAD equals base `53fca06`; all feature changes are uncommitted modified and untracked files; 9 pre-existing dirty/untracked paths listed in `workflow.md#worktree-evidence` are excluded)
- Previous review: `—`

## Sources and scope

| Source | Path or reference | State |
| --- | --- | --- |
| PRD | `tasks/prd-02-skill-availability/prd.md` | read |
| TechSpec | `tasks/prd-02-skill-availability/techspec.md` | read |
| Manifest | `tasks/prd-02-skill-availability/tasks.md` | read |
| Workflow | `tasks/prd-02-skill-availability/workflow.md` | read |
| Handoffs | `tasks/prd-02-skill-availability/done/task_01.md`, `tasks/prd-02-skill-availability/done/task_02.md` | read |
| Snapshot | `tasks/prd-02-skill-availability/context-snapshot.md` | read with independent-stage filter (header, next step brief, `Open threads`, `on-run` entries only; `Decisions`, `Code map`, and other `Learnings` skipped) |
| Implementation | Modified: `skill-bundles-app/CONTEXT.md`, `skill-bundles-app/mods/skill-bundles/link-skills.mjs`, `skill-bundles-app/mods/skill-bundles/main.js`, `powermods-core-app/mods/powermods-core/kit.json`, `powermods-core-app/mods/powermods-core/paths.js`, `powermods-core-app/mods/powermods-core/worktree.js`, `issues-app/mods/issues/agent-dialog.js`. Created: `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md`, `skill-bundles-app/client/skills-client.js`, `tools/sync-skills-client.mjs`, `skill-bundles-app/mods/skill-bundles/service.js`, `skill-bundles-app/mods/skill-bundles/skills-client.js`, `powermods-core-app/mods/powermods-core/skills-client.js`, `powermods-core-app/mods/powermods-core/worktree-skills.js`, `issues-app/mods/issues/skills-client.js`, `issues-app/mods/issues/skill-check-model.js`, `issues-app/mods/issues/skill-check.js`, `skill-bundles-app/tests/availability.test.mjs`, `powermods-core-app/tests/worktree-skills.test.mjs`, `issues-app/tests/skill-check.test.mjs`. | delimited |

Excluded pre-existing uncommitted files (per `workflow.md#worktree-evidence`): `issues-app/README.md`, `issues-app/mods/issues/kit.json`, `issues-app/mods/issues/links.js`, `issues-app/mods/issues/main.js`, `issues-app/preview-src.png`, `issues-app/preview.png`, `issues-app/mods/issues/comment-actions.js`, `issues-app/tests/comment-actions.test.mjs`, `tasks/prd-01-pilot-refactor/`. Also noted as modified outside that list: `tasks/triage-log.jsonl` (1 line added by `sdd-triage`).

## Coverage matrix

| Source | Obligation | Implementation | Test | State | Evidence |
| --- | --- | --- | --- | --- | --- |
| FR-01 | Versioned `globalThis.skillBundles` API (7 members) + dedicated synced `skills-client.js` (`tools/sync-skills-client.mjs`), graceful degradation when off/unmounted | `skill-bundles-app/mods/skill-bundles/service.js:193-204`, `skill-bundles-app/mods/skill-bundles/main.js:108`, `skill-bundles-app/client/skills-client.js:23-35`, `tools/sync-skills-client.mjs:1-31` | `powermods-core-app/tests/worktree-skills.test.mjs` (`skills-client checks alive and version`), `node tools/sync-skills-client.mjs --check` | non-conformant | API surface, version check, `alive()`, and client sync pass (`All copies match.`). However, `service.js` `ensure()` and `syncManifest()` silently mishandle `ctx.cloneError` (see `CR-01`), and `ensure()` does not check `isOffFn()` if a reference is cached (see `CR-06`). |
| FR-02 | Hybrid `/skill` & `$skill` extraction, explicit list, built-in and path filtering, unknown leading `/skill` kept | `skill-bundles-app/client/skills-client.js:10-81` | `issues-app/tests/skill-check.test.mjs` (`TC-01`), `powermods-core-app/tests/worktree-skills.test.mjs` | conformant | `TC-01` passes: ignores `/compact`, `/help`, `/plan`, `/clear`, `/skills`, `/api/v1/users`, `/usr/bin/node`, fenced code and `"""` blocks; keeps `/grill-me`, `$domain-modeling`, `/custom-missing`, deduplicates explicit list. |
| FR-03 | Harness- & account-aware availability for `claude`, `codex`, `agy`, `opencode`, `CLAUDE_CONFIG_DIR`/`CODEX_HOME`, remote `on`, Windows `agy` `.agents/skills.json` | `skill-bundles-app/mods/skill-bundles/link-skills.mjs:1385-1535`, `skill-bundles-app/mods/skill-bundles/service.js:74-91` | `skill-bundles-app/tests/availability.test.mjs` (`TC-03`) | non-conformant | Local harness/account matrix and Windows `agy` `.agents/skills.json` test pass (`TC-03`). However, open-space launches pass `spaceFolder(s)` (focused pane `cwd`) without resolving to Git toplevel, so a pane in a subdirectory inspects the wrong directory (`CR-02`). |
| FR-04 | `projected: true` evaluates `(Manifest + Git-tracked Local + global/account)`, excluding main checkout Extra skills | `skill-bundles-app/mods/skill-bundles/link-skills.mjs:1501-1511`, `1584-1594`, `1632-1645` | `skill-bundles-app/tests/availability.test.mjs` (`TC-04`) | conformant | `TC-04` passes: Manifest `base-skill` (`manifest`) and committed `tracked-local` (`tracked_local`) are available; main checkout Extra `sdd-triar` is `in_catalog`. Minor precision edge in `trackedSkillsInRoots` noted in `CR-05`. |
| FR-05 | Layered resolution (`missing_manifest`, `conflict`, `in_catalog` bundle default + Only-skill + multi-bundle tie-break, `in_source`, `not_found` / unavailable warning with shortcut to `skill-bundles`), Extra persistence by default, Open-space-only `Save to skills.yaml` | `link-skills.mjs:1596-1660`, `service.js:128-172`, `issues-app/mods/issues/skill-check-model.js:6-140`, `issues-app/mods/issues/skill-check.js:129-225` | `skill-bundles-app/tests/availability.test.mjs` (`TC-05`), `issues-app/tests/skill-check.test.mjs` (`TC-07`) | non-conformant | Resolution order, tie-break, Extra default, and Open-space-only `persist` pass `TC-05`/`TC-07`. However: (1) `serviceMissing` warning banner lacks the shortcut button to `skill-bundles` (`CR-03`); (2) `ensure()` silently skips bundle expansion when `ctx.clone` is null / `ctx.cloneError` is set (`CR-01`); (3) subdirectory `spaceFolder` breaks open-space `ensure()` (`CR-02`). |
| FR-06 | `powermods-core` auto-links `skills.yaml` in `runCreate` (after `copyIgnored`, before `prepare`/setup), gated by `powermods-core.autoLinkSkills` (default `true`), warns without aborting | `powermods-core-app/mods/powermods-core/kit.json:49-56`, `paths.js:13`, `worktree.js:222-229`, `worktree-skills.js:8-29` | `powermods-core-app/tests/worktree-skills.test.mjs` (`TC-06`) | non-conformant | `worktree-skills.js` unit tests pass (`TC-06`) and `kit.json`/`paths.js`/`worktree.js` wiring matches the spec. However, `service.js` `syncManifest()` does not surface `ctx.cloneError`, returning `{ ok: true, linked: [] }` silently when there is no `catalog:` line or misleading `catalog_other` when `catalog:` is present (`CR-01`). |
| FR-07 | `issues-app` `AgentDialog` debounced check on state changes, inline UI only when skill required, nothing written before **Start agent**, links via `prepare` or before `tab.new` | `issues-app/mods/issues/skill-check.js:23-242`, `issues-app/mods/issues/agent-dialog.js:186-187`, `248`, `295`, `336`, `344`, `389-408`, `496-529`, `617`, `696`, `703`, `711` | `issues-app/tests/skill-check.test.mjs` (`TC-07`), `herdr-app check` on installed copy | not verifiable | Pure model tests (`TC-07`) and `herdr-app check` pass, and no write happens before `create()`. Affected by `CR-02` (open-space subdirectory `spaceFolder`) and `CR-03` (missing shortcut in `serviceMissing`). Live Herdr visual + click acceptance of `Start agent` (`cx.spawn` handler) has not been executed yet (see Limitations). |
| FR-08 | Codex automatic `/skill` → `$skill` rewrite on launch + inline note; other harnesses keep `/skill` | `skill-bundles-app/client/skills-client.js:87-129`, `issues-app/mods/issues/skill-check-model.js:148-161`, `skill-check.js:119-122`, `agent-dialog.js:496` | `issues-app/tests/skill-check.test.mjs` (`TC-02`, `TC-07`) | conformant | `TC-02` and `TC-07` pass (including CRLF preservation, fenced code exclusion, path exclusion, and non-Codex passthrough). |
| NFR-01 | Update `skill-bundles-app/CONTEXT.md` (4 terms) and create ADR 0006 | `skill-bundles-app/CONTEXT.md:110-126`, `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md` | Manual read (`TC-09`) | conformant | All 4 terms (`Skill Requirement`, `Skill Availability`, `Projected Worktree`, `Worktree Sync`) added cleanly in English; ADR 0006 present and matches repository ADR format. |
| NFR-02 | Cross-platform (Windows/macOS/Linux) & remote space (`on`) parity, NTFS junctions + `.agents/skills.json` | `link-skills.mjs:1525-1531`, `service.js:36-71`, `agent-dialog.js:405`, `worktree.js:224` | `TC-03` (Windows verified), `TC-10` | not verifiable | Windows NTFS junction + `.agents/skills.json` verified by `TC-03`. Remote `on` path uses existing `C.place(on)`/`C.linkScript(..., on)` helpers, but macOS/Linux symlink branches and live remote `on` execution are unverified in this Windows environment (see Limitations). |
| NFR-03 | Non-blocking checks & resilient degradation on missing/disabled `skill-bundles` or errors | `skills-client.js:23-35`, `worktree-skills.js:8-29`, `skill-check.js:76-105`, `129-144` | `TC-06`, `TC-07`, `TC-10` | conformant | Checks are debounced (`250ms`) with monotonic `seq` guard; Start button is never disabled by skill status; `syncWorktreeSkills` never throws. (Note: `service.js` `cloneError` reporting gap is tracked in `CR-01`.) |

## Compliance with rules and skills

| Rule or skill | State | Evidence |
| --- | --- | --- |
| `AGENTS.md` — English-only repository text | OK | All added/modified code, UI strings, comments, `CONTEXT.md`, ADR 0006, and tests are in English. |
| `AGENTS.md` — No cross-mod imports | OK | `rg -n 'from\s+["'\'']\.\./'` over `skill-bundles-app/mods`, `powermods-core-app/mods`, and new `issues-app/mods/issues/skill-*.js` / `agent-dialog.js` returned 0 hits (exit 1). |
| `AGENTS.md` — Worktrees only through `powermods-core` | OK | No new `git worktree add`/`remove` introduced; only pre-existing test lines in `skill-bundles-app/tests/links.test.mjs:131,168` (commit `1936b0f`). |
| `AGENTS.md` — `herdr-mods.disabled` (`kitOff()`) | OK | `skill-bundles/main.js:108` passes `kitOff` to `registerService(kitOff)`; `alive: () => !isOffFn()`. (`CR-06` notes optional hardening for cached references.) |
| `AGENTS.md` — `kit.json` settings in `shared()`, read live | OK | `powermods-core/kit.json:49-56` defines `powermods-core.autoLinkSkills` (default `true`); `worktree.js:225` reads `shared(KEY.autoLinkSkills) !== false` on every `runCreate`. |
| `AGENTS.md` — Copy changed mod files to `~/.config/herdr-app/mods/` and run `herdr-app check` on installed copies only | OK | SHA-256 hash check matched all 13/13 changed mod files between repo and `~/.config/herdr-app/mods/`; `herdr-app check` ran per installed mod directory and exited 0 for all 3. |
| `AGENTS.md` — Async handlers inside `cx.spawn` | OK | `skill-check.js:76` and `agent-dialog.js:480` run async work inside `cx.spawn(async (cx) => ...)`. Live click verification remains pending (see Limitations). |
| `sdd-snapshot/references/load.md` — Independent-stage filter | OK | Read only snapshot header, load map, next step brief, `Open threads`, and `on-run` entries; skipped `Decisions`, `Code map`, and other `Learnings`. |

## Quality profile

| ID | Rule | Class | Command | Hits | State |
| --- | --- | --- | --- | --- | --- |
| QA-01 | No empty `catch {}` or `.catch(() => {})` in newly added/modified lines | blocking | `git diff -U0 -- <modified> \| rg '^\+.*(catch\s*(\([^)]*\))?\s*\{\s*\}|\.catch\(\s*\(\)\s*=>\s*\{\s*\}\s*\))'` + `rg` on new files | 0 of 0 literal regex hits (1 effective no-op `catch (e) { if (e?.code !== "ENOENT") void e; }` at `link-skills.mjs:1422`, logged as `CR-04`) | OK (literal) — see `CR-04` |
| QA-02 | No shell command string interpolation (`shell: true`, `execSync`, `child_process.exec`) in new code | blocking | `git diff -U0 -- <modified> \| rg '^\+.*(shell:\s*true\|\bexecSync\(\|child_process\.exec\()'` + `rg` on new files | 0 of 0 | OK |
| QA-03 | No cross-mod imports (`from "../"`) inside mod folders | blocking | `rg -n 'from\s+["'\'']\.\./' skill-bundles-app/mods powermods-core-app/mods issues-app/mods/issues/skill-check.js issues-app/mods/issues/skill-check-model.js issues-app/mods/issues/skills-client.js issues-app/mods/issues/agent-dialog.js` | 0 of 0 | OK |
| QA-04 | No direct `git worktree add` or `git worktree remove` outside `powermods-core` | blocking | `rg -n 'worktree["'\'']?\s*,\s*["'\''](add\|remove)' skill-bundles-app issues-app` | 0 new of 2 total (both pre-existing in `skill-bundles-app/tests/links.test.mjs:131,168`) | pre-existing |
| QA-05 | Keep new modules concise (<300 lines) and avoid 4+ positional params on new functions | reservation | Line count check + `rg` for 4+ positional params | 1 new (`link-skills.mjs:1443` `addSkillEntry(map, folder, nameHint, value)`); new module line counts all <300 (`skills-client.js`: 130, `service.js`: 205, `worktree-skills.js`: 29, `skill-check-model.js`: 162, `skill-check.js`: 242, `sync-skills-client.mjs`: 31) | reservation (1 hit) |

- Terrain baseline: applied from TechSpec (`techspec.md#terrain-baseline`, measured at `53fca06`)
- Hits discounted by baseline: 2 (pre-existing `worktree add`/`remove` in `skill-bundles-app/tests/links.test.mjs`, commit `1936b0f`; pre-existing empty catches and 4-param functions in `main.js` and `link-skills.mjs` untouched by diff)
- Reservations accumulated in the feature: 1 (`addSkillEntry` 4 positional params; `CR-04` noted separately as Low/optional)
- Suggested escalation: `no trigger fired` (threshold: 8+ reservation hits, new file >600 lines, or duplication in 3+ places)

## TechSpec adherence

| Decision or contract | State | Evidence |
| --- | --- | --- |
| DEC-01 (Unified Links via `skill-bundles`, no session CLI flags) | YES | `link-skills.mjs`, `service.js`, `agent-dialog.js` |
| DEC-02 (`globalThis.skillBundles` v1 + `skills-client.js` + `sync-skills-client.mjs`) | YES | `service.js:11,193-204`, `skills-client.js:6-35`, `tools/sync-skills-client.mjs` |
| DEC-03 (Two-level worktree sync: `powermods-core` Manifest + `AgentDialog` `prepare`) | PARTIAL | Wired correctly, but `syncManifest()` and `ensure()` mishandle `ctx.cloneError` (`CR-01`). |
| DEC-04 (`projected: true` excludes main checkout Extra skills) | YES | `link-skills.mjs:1584-1594`, `1632-1645`; verified by `TC-04`. |
| DEC-05 (Harness- & account-aware discovery in `link-skills.mjs`) | YES | `link-skills.mjs:1385-1535`; verified by `TC-03`. |
| DEC-06 (Pure `extractPromptSkills` & `adaptPromptForAgent` in `skills-client.js`) | YES | `skills-client.js:42-129`; verified by `TC-01`, `TC-02`. |
| DEC-07 (Cohesive new modules instead of large refactors) | YES | Added `service.js`, `worktree-skills.js`, `skill-check-model.js`, `skill-check.js`; minimal edits to `main.js` (+2 lines), `worktree.js` (+12/-1), `agent-dialog.js` (+64 lines). |
| DEC-08 (`persist: true` guardrail in both UI and service) | PARTIAL | Strictly enforced in `skill-check-model.js:32,110,136`, `skill-check.js:211`, and `agent-dialog.js:520` (`persist: false`). `service.js` `ensure()` has no `target`/`projected` parameter to enforce it service-side (consistent with the Contracts block, differing slightly from DEC-08 wording; see `CR-06`). |
| Contract: `globalThis.skillBundles` 7 members | YES | `version`, `alive`, `extractPromptSkills`, `adaptPromptForAgent`, `inspect`, `ensure`, `syncManifest` (`service.js:194-202`). |
| Contract: `powermods-core.autoLinkSkills` setting | YES | `powermods-core/kit.json:49-56`, `paths.js:13`, `worktree.js:225`. |

## Verified tasks

| Task | Location | State | Handoff and evidence |
| --- | --- | --- | --- |
| T01 | `tasks/prd-02-skill-availability/done/task_01.md` | COMPLETE | All subtasks checked; `CONTEXT.md`, ADR 0006, `skills-client.js`, `sync-skills-client.mjs`, `link-skills.mjs` ops, `service.js`, `powermods-core` sync wiring, and tests exist and pass (`TC-03..TC-06`, `TC-08`, `TC-09`). `CR-01` found in `service.js`. |
| T02 | `tasks/prd-02-skill-availability/done/task_02.md` | COMPLETE | All subtasks checked; `skill-check-model.js`, `skill-check.js`, `agent-dialog.js` hooks, `skill-check.test.mjs`, installed copies matched byte-for-byte, `herdr-app check` passed on all 3 installed mods. `CR-02` and `CR-03` found in `agent-dialog.js`/`skill-check.js`; manual live-app click acceptance still pending. |

Note: `T02.1` split `skill-check.js` into `skill-check-model.js` (162 lines, pure) + `skill-check.js` (242 lines, GPUI controller) to keep modules small and unit-testable without Herdr mocks. This is recorded in `done/task_02.md` (`T02.1` and `Handoff`).

## Executed validations

- Profile and scope: Node.js unit/integration suites covering `skill-bundles-app`, `powermods-core-app`, and `issues-app`; client sync checks; `herdr-app check` on installed copies under `~/.config/herdr-app/mods/`; SHA-256 parity check of all 13 changed mod files; TechSpec quality profile `QA-01..QA-05`.
- Validated state: Windows (`win32`), working tree on `53fca06`, Node.js `node --test`.
- Reused evidence: none — all listed checks were freshly executed in this review session.
- Manual acceptance: **pending** — live Herdr app visual check and clicking **Start agent** (required by `AGENTS.md` to exercise `cx.spawn` handlers and deferred rendering; owner: user after review per `techspec.md#test-approach`).

| Command | Result | Obligations covered |
| --- | --- | --- |
| `node --test skill-bundles-app/tests/*.test.mjs powermods-core-app/tests/*.test.mjs issues-app/tests/*.test.mjs` | passed (50/50 tests, 0 failed, 27s) | `FR-01..FR-08`, `TC-01..TC-07` |
| `node tools/sync-skills-client.mjs --check` | passed (`All copies match.`, exit 0) | `FR-01`, `TC-08` |
| `node tools/sync-core-client.mjs --check` | passed (`All copies match.`, exit 0) | regression |
| `herdr-app check "$HOME\.config\herdr-app\mods\skill-bundles"` | passed (exit 0) | `NFR-02`, `NFR-03`, `TC-10` |
| `herdr-app check "$HOME\.config\herdr-app\mods\powermods-core"` | passed (exit 0) | `NFR-02`, `NFR-03`, `TC-10` |
| `herdr-app check "$HOME\.config\herdr-app\mods\issues"` | passed (exit 0) | `NFR-02`, `NFR-03`, `TC-10` |
| SHA-256 repo vs `~/.config/herdr-app/mods/` (13 changed mod files) | passed (13/13 `MATCH`) | `AGENTS.md` install parity |

Note: passing all 3 paths in a single `herdr-app check <d1> <d2> <d3>` call fails with `gpui-shell: unexpected argument` because `herdr-app check` accepts one directory per invocation; running it once per mod exited 0 for all three.

## Findings

| ID | Severity | Source | Evidence | Impact | Proven recommendation |
| --- | --- | --- | --- | --- | --- |
| CR-01 | Medium | `FR-01`, `FR-05`, `FR-06`, `DEC-03` | `skill-bundles-app/mods/skill-bundles/service.js:65-69`, `135-145`, `178-190` — `resolveProjectContext()` returns `{ ..., clone: null, cloneError }` without setting `error`. In `ensure()`, when `bundles.length > 0 && !ctx.clone`, `bundleSkillNames` stays `[]` and `ctx.cloneError` is never checked: `persist: true` writes unverified `bundles` to `skills.yaml`, and `persist: false` calls `apply({ link: [] })` and returns `{ ok: true, linked: [], errors: [] }`. In `syncManifest()`, `ctx.cloneError` is never checked: with `catalog:` it fails with misleading `catalog_other` ("the clone is not a Catalog"); without `catalog:` it silently returns `{ ok: true, skipped: false, linked: [], errors: [] }`. | Offline/failed Catalog clone produces silent no-op or misleading errors in worktree Manifest auto-link and false success / unverified `skills.yaml` writes in `ensure()`. | In `syncManifest()`, return `{ ok: false, skipped: false, reason: "clone_error", linked: [], converted: [], errors: [ctx.cloneError] }` when `ctx.cloneError` is set. In `ensure()`, return `{ ok: false, ..., errors: [ctx.cloneError || "Catalog clone unavailable."] }` before persisting or calling `apply()` when `bundles.length > 0 && !ctx.clone`. Add unit tests covering `cloneError`. |
| CR-02 | Medium | `FR-03`, `FR-05`, `FR-07` | `issues-app/mods/issues/agent-dialog.js:47-52`, `398-408`, `500-507`; `skill-bundles-app/mods/skill-bundles/link-skills.mjs:559-562`, `638` — `spaceFolder(s)` returns the focused pane's live `cwd` (which may be a subdirectory of the Git repo). Unlike `link-skills.mjs` `cli()` (line 1265, which resolves `--show-toplevel`), `resolveProjectContext()`, `availability()`, `read()`, and `apply()` treat `project` directly as the repo root, while `excludePath()` resolves the root's `.git/info/exclude`. | When launching from an **Open space** whose pane is inside a subdirectory (e.g. `repo/packages/api`), `inspect()` misses the repo root's `skills.yaml` and links, and `ensure()` writes `.claude/skills/`, `.agents/skills/`, or `skills.yaml` inside the subdirectory instead of the repo root. | Resolve `project` to `git rev-parse --show-toplevel` in `resolveProjectContext()` (or in `availability()`/`syncManifest()`/`apply()` inside `link-skills.mjs`, matching `cli()` line 1265), or resolve `spaceFolder(s)` to the Git worktree toplevel in `agent-dialog.js`. |
| CR-03 | Medium | `FR-05`, PRD UX, TechSpec flow step 3 | `issues-app/mods/issues/skill-check.js:129-136` — The `this.serviceMissing` warning banner renders only text and omits the `"Open Skill Bundles"` shortcut button (unlike `warnRow` at lines 141–144). | Diverges from `FR-05` ("not found anywhere or `skill-bundles` unavailable → non-blocking warning with shortcut to `skill-bundles`") and TechSpec flow step 3. | Render the shortcut button in the `serviceMissing` banner (note: when `skill-bundles` is disabled via `herdr-mods.disabled`, `skill-bundles.open` will not open a dialog, so consider opening `mods-hub` when disabled or updating the spec if intentionally omitted). |
| CR-04 | Low (optional) | `QA-01` spirit | `skill-bundles-app/mods/skill-bundles/link-skills.mjs:1422` — `catch (e) { if (e?.code !== "ENOENT") void e; }` silently discards non-`ENOENT` errors (e.g., `EACCES`) when reading `~/.gemini/config/plugins`, evading the literal `QA-01` empty-catch regex. | Non-`ENOENT` permission/IO errors reading global `agy` plugins are invisible. | Ignore only `ENOENT` or surface non-`ENOENT` warnings without aborting the scan (e.g., append to a warnings field or stderr log). |
| CR-05 | Low (optional) | `FR-04` | `skill-bundles-app/mods/skill-bundles/link-skills.mjs:1501-1511` — `trackedSkillsInRoots()` takes `parts[2]` from `git ls-files -z -- ...roots` without checking that `SKILL.md` is tracked for that skill folder or indexing frontmatter `name:` (unlike `scanSkillRoot()`/`addSkillEntry()`). | A tracked non-skill folder/file under a skills root (without `SKILL.md`) could be reported available in `projected: true` mode, and a tracked skill whose frontmatter `name:` differs from its folder name would not match by `name:`. | Filter to tracked `<root>/<name>/SKILL.md` entries and optionally parse `name:` from `SKILL.md`. |
| CR-06 | Low (optional) | `DEC-08`, TechSpec concurrency | `skill-bundles-app/mods/skill-bundles/service.js:128-172`, `193-204` — `ensure()` checks `activeJob()` but does not set `KEY_JOB` while running `apply`/`persistToManifest`, does not expose a service-side `target`/`projected` guardrail on `persist: true`, and `inspect`/`ensure`/`syncManifest` do not check `isOffFn()` if a caller caches the object reference before `mods-hub` disables `skill-bundles`. | Two concurrent `ensure()` calls (or an `ensure()` overlapping `syncAll()` after checking `activeJob()`) could race on `.git/info/exclude`; a future consumer caching the service reference could bypass `kitOff()`. | Set/clear `KEY_JOB` around `ensure()` writes (with heartbeat/try-finally), optionally guard service methods with `isOffFn()`, and either add `target`/`projected` check to `ensure()` or align `DEC-08` wording with the contract. |
| QA-05 | Info (reservation) | `QA-05` | `skill-bundles-app/mods/skill-bundles/link-skills.mjs:1443` — `function addSkillEntry(map, folder, nameHint, value)` uses 4 positional parameters. | Single minor reservation hit; does not trigger escalation. | Optional: convert to `addSkillEntry(map, folder, { nameHint, value } = {})`. |

## Previous findings (re-review only)

| Review/ID | State | Current evidence |
| --- | --- | --- |
| — | — | First review of this feature. |

## Limitations and open items

- **Essential manual acceptance pending (`FR-07`, `AGENTS.md`):** Live Herdr UI inspection and clicking **Start agent** (to verify async `cx.spawn` handlers, inline Bundle/Only-skill chips, Codex note, Open-space-only `Save to skills.yaml`, and clean `git status`) have not been executed yet (`context-snapshot.md` `O-01`, `done/task_02.md`). `herdr-app check` does not exercise async click handlers or deferred rendering.
- **Platform and remote parity unverified (`NFR-02`):** Tests ran on Windows (`win32`) locally. macOS/Linux symlink branches and live execution over a remote machine (`on`) were not executed in this environment.
- **Minor worktree delta note:** `tasks/triage-log.jsonl` is modified in the worktree (1 line from `sdd-triage`) and was not listed in `workflow.md#worktree-evidence` (which tracks only pre-existing dirty files before triage). It is outside feature code scope.
- **Follow-up after fixing `CR-01..CR-03`:** Re-copy changed mod files to `~/.config/herdr-app/mods/`, re-run `herdr-app check` on installed copies, re-run affected tests, and complete manual live-app acceptance before marking the feature ready.

## Conclusion

`REJECTED` — Core architecture, client sync, domain documentation, Codex rewrite, `projected: true` math, and all 50 automated tests pass on Windows, with clean `herdr-app check` across all 3 installed mods and zero blocking quality-profile hits. However, three concrete defects require correction before approval (`CR-01`: silent mishandling of `ctx.cloneError` in `service.js` `ensure()` and `syncManifest()`; `CR-02`: open-space `spaceFolder()` not normalized to the Git repo toplevel; `CR-03`: missing shortcut button in the `serviceMissing` warning banner required by `FR-05`), and live Herdr manual click acceptance for `Start agent` (`cx.spawn`) remains unexecuted.
