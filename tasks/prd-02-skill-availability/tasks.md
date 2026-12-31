# Implementation plan — Skill Availability for Agent Launchers

## Stable sources

- PRD: `tasks/prd-02-skill-availability/prd.md`
- TechSpec: `tasks/prd-02-skill-availability/techspec.md`

> Common sources come before the task and mutable state; read order does not guarantee a cache hit.

## Dependency graph

| ID | Delivery | Depends on | Unblocks |
| --- | --- | --- | --- |
| T01 | Skill Availability service, synced client, domain docs, and worktree Manifest auto-link | — | T02 |
| T02 | Proactive skill check, Bundle/Extra controls, and Codex prefix adaptation in `issues-app` `AgentDialog` | T01 | — |

## Traceability matrix

| Source ID | Source section | Obligation | Tasks | Evidence or test |
| --- | --- | --- | --- | --- |
| FR-01 | `prd.md#functional-requirements` | `globalThis.skillBundles` API + synced `skills-client.js` | T01 | `TC-06`, `TC-08` |
| FR-02 | `prd.md#functional-requirements` | Hybrid skill extraction & built-in/path filtering | T01, T02 | `TC-01` |
| FR-03 | `prd.md#functional-requirements` | Harness- and account-aware discovery (incl. Windows `agy`) | T01 | `TC-03` |
| FR-04 | `prd.md#functional-requirements` | Projected worktree availability excluding main Extra skills | T01 | `TC-04` |
| FR-05 | `prd.md#functional-requirements` | Layered resolution, multi-bundle default, Open-space-only `persist` | T01, T02 | `TC-05`, `TC-07` |
| FR-06 | `prd.md#functional-requirements` | `powermods-core` Manifest auto-link + `autoLinkSkills` setting | T01 | `TC-06` |
| FR-07 | `prd.md#functional-requirements` | Proactive inline UX in `issues-app` `AgentDialog` | T02 | `TC-07`, `TC-10` |
| FR-08 | `prd.md#functional-requirements` | Automatic `/` → `$` prefix adaptation for Codex | T01, T02 | `TC-02` |
| NFR-01 | `prd.md#non-functional-requirements` | Update `CONTEXT.md` + create ADR 0006 | T01 | `TC-09` |
| NFR-02 | `prd.md#non-functional-requirements` | Windows/macOS/Linux + remote machine `on` parity | T01, T02 | `TC-03`, `TC-10` |
| NFR-03 | `prd.md#non-functional-requirements` | Non-blocking checks & graceful degradation | T01, T02 | `TC-06`, `TC-07`, `TC-10` |

## Tasks

- [T01 — Skill availability service, domain docs, and worktree manifest sync](done/task_01.md): Expose `globalThis.skillBundles` + `link-skills.mjs` `availability`/`sync-manifest` ops, add `skills-client.js` + sync tool, update `CONTEXT.md` + ADR 0006, and wire `powermods-core` Manifest auto-link.
- [T02 — Proactive skill check and Codex adaptation in issues-app AgentDialog](done/task_02.md): Integrate `skill-check.js` into `AgentDialog` for debounced inspection, inline resolution UI, launch-time linking (`prepare` / Open space), Codex `/`→`$` rewrite, installed copy sync, and `herdr-app check`.

## Coverage gate

- Coverage: pass (all `FR-01..FR-08`, `NFR-01..NFR-03`, `CMP-01..CMP-06`, `TC-01..TC-10` mapped)
- Traceability: pass
- Dependencies: pass (acyclic: `T01` → `T02`)
- Atomicity: pass (2 cohesive vertical slices matching `sdd-lean`)
- Executability: pass (all commands verified: `node --test`, `sync-skills-client.mjs`, `herdr-app check`)
- Validation profile: pass (Node.js v26.13.1 ESM, Windows verified; macOS/Linux symlink branches noted as unverified; UI E2E manual per `AGENTS.md`)
- Idempotency: pass (`sync-manifest` and `ensure` are idempotent; `sync-skills-client.mjs --check` is deterministic)

## Assumptions and open items

- Open item: Merged **HIL 1 + HIL 2** approved on 2026-12-31 (`workflow.md#hil-01-02--merged-product-architecture-and-plan-gate`), manual QA post-review (no extra QA subagent).
- Required environment: Local Node.js v26.13.1 + Herdr desktop app with `~/.config/herdr-app/mods/` writable for `T02` `herdr-app check` and manual click verification.

## State

- [x] T01 — done (`done/task_01.md`)
- [x] T02 — done (`done/task_02.md`)

## Problems and solutions

- None.
