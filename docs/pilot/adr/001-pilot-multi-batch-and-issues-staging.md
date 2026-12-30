# ADR 001 — Multi-Batch Pilot Workspace & Silent Issues Staging

- **Status:** Accepted
- **Date:** 2026-12-29

## Context
The earlier unpublished cockpit prototype combined Jira sprint fetching, Slack Web API inbox, Status Drift detection, and a 3-level `Waves → Tracks → Steps` plan into a single screen, which proved confusing in testing.

## Decision
Adopt the clean `pilot` name, drop Slack/Drift/Needs-You/Handover, use a 2-level `Waves → Tasks` model inside independent Batches, and feed Pilot silently from a `Select` mode in `issues` (`shared("pilot.inbox")` / `shared("pilot.activeKeys")`).

## Consequences
- Users stay in `issues` while assembling batches across filters and projects.
- Each task exposes all execution parameters inline and remains editable until launched.
- Cross-mod coupling stays minimal (two `shared()` keys and pure `pilot-stage.js` helper).
