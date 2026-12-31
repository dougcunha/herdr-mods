# Workflow — 02-skill-availability

## Metadata

- Feature slug: `02-skill-availability`
- Level: `sdd-lean`
- Mode: `monitored`
- Git base: `53fca06bcf0f250bca0683f679558abf2c348702` (branch `beta`)
- Triage log: `tasks/triage-log.jsonl`

## Worktree evidence

Pre-existing uncommitted changes present before starting `02-skill-availability` (must NOT be modified by this feature):

- Modified: `issues-app/README.md`
- Modified: `issues-app/mods/issues/kit.json`
- Modified: `issues-app/mods/issues/links.js`
- Modified: `issues-app/mods/issues/main.js`
- Modified: `issues-app/preview-src.png`
- Modified: `issues-app/preview.png`
- Untracked: `issues-app/mods/issues/comment-actions.js`
- Untracked: `issues-app/tests/comment-actions.test.mjs`
- Untracked: `tasks/prd-01-pilot-refactor/`

## Decisions

### D-GRILL-01 — Pre-SDD design alignment (`/grill-with-docs`)

- Scope: 3 rounds of `/grill-with-docs` resolved all product and architectural decisions before SDD triage.
- Settled decisions:
  1. Unified Links via `skill-bundles` (`link-skills.mjs` + `.git/info/exclude`) for all 4 harnesses (`claude`, `codex`, `agy`, `opencode`), instead of per-harness session CLI flags/env vars.
  2. Bundle granularity by default when a missing skill belongs to a Catalog Bundle, with `"Only <skill>"` option; multi-bundle skills present multi-select chips pre-selecting the Bundle with fewest missing skills (tie-break: smallest total size, then name).
  3. Service owned by `skill-bundles` on `globalThis.skillBundles` (version 1), consumed via dedicated synced client `skill-bundles-app/client/skills-client.js` (`tools/sync-skills-client.mjs`).
  4. Two-level worktree sync: `powermods-core` `runCreate` auto-links `skills.yaml` in every new worktree (setting `powermods-core.autoLinkSkills`, default `true`), while `issues-app` `AgentDialog` applies confirmed Extra skill/bundle Links via `prepare`.
  5. Projected worktree availability (`projected: true`): evaluates `Manifest + Git-tracked Local + harness/account globals`, excluding main checkout Extra skills.
  6. Proactive inline UX with explicit consent in `AgentDialog`; nothing written to disk before **Start agent** is clicked; `"Save to skills.yaml"` offered only in Open space, never in a new worktree.
  7. Harness- and account-aware checking (`CLAUDE_CONFIG_DIR` / `CODEX_HOME`, Windows `.agents/skills.json` for `agy`).
  8. Automatic `/` → `$` prefix adaptation for Codex when launching recognized skills.
  9. First delivery covers `skill-bundles` service + `skills-client.js` + `powermods-core` Manifest auto-link + `issues-app` `AgentDialog` + `skill-bundles-app/CONTEXT.md` + `ADR 0006`. Other mods (`actions-store.js`, `prs`, `pilot`, `spec-board`, `automations`, etc.) are deferred.
- Provenance: User confirmed shared understanding ("confirmo. Inicie com o fluxo sdd").

### HIL-00 — Process level triage (`sdd-triage`)

- Rubric recommendation: `sdd-full` (signals: S1, S2, S4 across 3 modules, S6 = 8 obligations, S8).
- Human decision: `sdd-lean` ("sdd-lean — PRD curto, HIL 1 e 2 unificados, 1–2 tasks e code review independente").
- Change to stops:
  - HIL 1 (PRD) and HIL 2 (TechSpec + tasks) are merged into a single gate (`HIL-01-02`).
  - Plan decomposed into 2 vertical tasks (`T01`, `T02`).
  - Independent code review (`sdd-review-code`) is kept.
- Provenance: `ask_question` response on 2026-12-31; recorded in `tasks/triage-log.jsonl`.

### HIL-01-02 — Merged product, architecture, and plan gate

- Status: **APPROVED** (2026-12-31).
- Approved sources: `prd.md`, `techspec.md`, `tasks.md` (with `task_01.md` and `task_02.md`).
- Scope: Implementation and corrections within the approved contract.
- QA choice: Manual QA post-review (no extra QA subagent).
- Session choice: Continue in this session.
- Provenance: `ask_question` response on 2026-12-31 ("Aprovar PRD, TechSpec e plano T01–T02 — autorizar implementação e correções no contrato, com QA manual pós-revisão (sem subagente QA extra)").

### HIL-RES-02 — Reservations decision (`codereview_02`)

- Status: Decided (2026-12-31).
- Decision: Fix both Low/optional reservations (`codereview_02/CR-01` and `codereview_02/CR-02`) before HIL 3, then run delegated re-review `codereview_03`.
- Provenance: `ask_question` response on 2026-12-31 ("Corrigir as 2 reservas opcionais (CR-01 e CR-02) antes de finalizar — abre uma rodada curta + novo re-review").

### HIL-03 — Final acceptance

- Status: **APPROVED** (2026-12-31).
- Latest review: `codereview_03/codereview.md` (`APPROVED WITH RESERVATIONS`, 0 findings).
- Accepted open limitations:
  - Post-review live Herdr manual acceptance of `Start agent` (`FR-07`, `AGENTS.md`).
  - macOS/Linux symlink branches and live remote machine (`on`) execution unverified on Windows host (`NFR-02`).
- ADR promotion: `skill-bundles-app/docs/adr/0006-skill-availability-service-with-links.md` already created directly per `NFR-01`.
- Commit: not requested (left uncommitted in working tree alongside pre-existing changes).
- Provenance: `ask_question` response on 2026-12-31 ("Aceitar entrega e marcar como completed (HIL 3) — encerrar fluxo SDD mantendo as limitações registradas (sem commit automático)").
