# ADR 002 — Hybrid Deterministic Supervisor & Automatic Rate-Limit Fallback

- **Status:** Accepted
- **Date:** 2026-12-29

## Context
Running an LLM orchestrator continuously to poll workers wastes tokens and still needs guardrails. Workers also stall when hitting token or rate limits.

## Decision
Host a zero-token deterministic supervisor inside the always-mounted `pilot-status` chip (with a leader lease) as the default execution mode. Periodically inspect running worker screen tails via `hc read --lines 40` and automatically switch stalled tabs to the next profile in `pilot.fallbackChain` inside the same worktree. Retain an optional `Orchestrator` mode at Batch start using `bridge-client.mjs` for cases needing autonomous conflict resolution.

## Consequences
- Zero idle LLM cost during execution.
- Parallel work continues smoothly when one task blocks or falls back.
- Worktree creation remains strictly routed through `powermods-core`.
