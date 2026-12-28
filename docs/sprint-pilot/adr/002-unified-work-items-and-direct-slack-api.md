# ADR 002: Unified Work Items and Direct Slack Web API Integration

Status: Accepted  
Date: 2026-12-28

## Context

Not all urgent work originates as a Jira ticket. Requests frequently arrive as Slack `@mentions`, direct messages, replies in threads the user previously joined, saved/Later items, or quick verbal/meeting notes. If these live in a separate silo from the sprint plan, the user still loses track of priorities and parallel execution opportunities.

Herdr mods execute in `gpui-shell`, which provides `fetch()`, `exec()`, and credential-store access, but has **no direct access to external MCP servers** configured inside coding agents. At the same time, polling Slack via a headless AI agent on a timer would be slow and consume AI quota continuously.

## Decision

1. **Unified First-Class `WorkItem` Model:**
   - Represent Jira issues (`kind: "jira"`), Slack requests (`kind: "slack"`), and ad-hoc notes (`kind: "adhoc"`) using a single `WorkItem` entity that lives inside the same strategic queue and **Waves → Tracks → Steps** execution plan.
   - Slack and ad-hoc Work Items can carry priority, link to an existing Jira issue (avoiding duplicate execution), be snoozed or marked handled, or be scheduled directly as a Step executed by an agent without requiring a Jira ticket.

2. **Direct Slack Web API Integration:**
   - Poll Slack directly using `fetch()` against `https://slack.com/api/*` (zero AI token burn, predictable latency).
   - Store Slack credentials exclusively in the **OS Credential Manager** under `herdr-slack:<workspace>` (Windows Credential Manager, macOS Keychain, Linux Secret Service)—never in `shared.json`, `settings.json`, or plan files.
   - Target a **User Token (`xoxp-*`)** as the primary token type because only a user token can query personal `@mentions`, DMs, threads the user participated in, and saved/Later items (`search:read`, `im:history`, `mpim:history`, `channels:history`, `groups:history`, `stars:read`, `users:read`, `chat:write` for optional replies).
   - On connect and refresh, validate token identity and granted scopes via `auth.test` (and response headers). If a scope is missing—or if a workspace policy only allows a Bot Token (`xoxb-*`)—**degrade gracefully**: show clearly which signal collectors are active vs unavailable rather than failing the whole integration.

3. **Slack Signals & Actions:**
   - Monitor four pending-response signals: (a) `@mentions` of the user, (b) DMs without a subsequent reply from the user, (c) threads the user participated in where another person posted the latest reply, and (d) saved/Later items.
   - Support actions directly from Sprint Pilot: message/thread preview, open in desktop app (`slack://` deep-link), link to a Jira issue or plan Track/Step, snooze or mark handled, and **optional inline reply** (`chat.postMessage`) always gated by explicit confirmation before sending.

## Alternatives Considered

1. **Poll Slack via a headless agent invoking Slack MCP**
   - *Pros:* Works even when corporate policy blocks custom Slack apps/tokens.
   - *Cons:* Slow, burns LLM tokens continuously, fragile JSON parsing, and hard to run silently on a short interval.
2. **Manual-only inbox (paste Slack links/notes in V1)**
   - *Pros:* Zero auth setup.
   - *Cons:* Does not solve forgetting to answer Slack threads or mentions automatically.
3. **Read-only Slack integration (no inline reply)**
   - *Pros:* Avoids requiring `chat:write` and eliminates risk of sending a reply to the wrong thread.
   - *Cons:* Forces context switching back to Slack even for quick one-line acknowledgments; explicit confirmation mitigates mis-sends while keeping `chat:write` optional.
4. **Separate Slack inbox outside the sprint plan**
   - *Pros:* Simpler data model.
   - *Cons:* Leaves Jira issues and Slack requests competing invisibly for the same developer bandwidth.

## Consequences

- **Positive:**
  - Single unified queue and execution plan covering Jira, Slack, and ad-hoc work.
  - Fast, low-cost Slack polling with graceful degradation based on actual granted OAuth scopes.
  - Strict credential isolation in the OS Credential Manager.
- **Negative / Trade-offs:**
  - Requires corporate workspace permission to install/authorize a Slack token for automated polling; users without token access can still use ad-hoc Work Items and Jira features seamlessly.
  - Inline replies require careful thread timestamp (`thread_ts`) display and confirmation UI to prevent posting to the wrong channel/thread.
