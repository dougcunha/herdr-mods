# Agent Chat handoff

## Workspace & guardrails

- Worktree: `D:/MyProjects/herdr-mods-agent-chat`
- Branch: `feat/agent-chat` (all Agent Chat work is currently **uncommitted** and **unreleased**).
- Do NOT bump `SETUP-PROMPT.md`, update `~/.config/herdr-app/data/herdr-mods-setup.json`, create `whats-new/<N>.md`, or commit/push until Doug asks.
- Parallel Pilot work lives in `D:/MyProjects/herdr-mods`. Continue only in this worktree.
- Repository text, UI strings, comments, and documentation stay in English.
- Always copy changed files from `agent-chat-app/mods/agent-chat/` to `~/.config/herdr-app/mods/agent-chat/` before running `herdr-app check` (never check the repository copy; it writes `gpui-kit.d.ts` and `jsconfig.json`).
- After editing `helper/*.mjs`, stop the idle `agent-chat` helper PID (from `~/.config/herdr-app/data/agent-chat/chats.db`, table `owner`, only when no chats are `Working`/`Starting`/`Stopping`) so Node reloads the updated modules without restarting Herdr.

## Current state (Phases 1–4 implemented)

Agent Chat is installed at `C:/Users/dougc/.config/herdr-app/mods/agent-chat` and supports both **Terminal-backed** sessions (linked via Agent Resume) and **Structured** sessions (direct provider protocols) behind a unified UI inside Main Dock, Kanban, Agent Wall, and the Standalone tab.

### Terminal-backed fixes completed

- **Incremental Codex receipts without trailing newline** (`helper/readers.mjs`, `tests/receipts.test.mjs`): `codexReceipt` validates `partial` (`0 | 1`), loops `readSync` to avoid short reads, and processes `lines.slice(partial)` while skipping empty lines. Complete JSONL records without a trailing `\n` are detected immediately without double-counting when `\n` arrives later; incomplete records still retry from the same cursor.
- **Codex `0.180.0` draft, wrap, footer, and queue parsing** (`reply.js`, `tests/delivery.test.mjs`): `codexDraft` checks the last 60 lines and matches Codex `0.180.0` footers (`Context NN% used`, `for agents`, `tab to queue`). `sameDraft` handles soft/hard-wrapped attachment paths. `newlyQueued` matches `Messages to be submitted at end of turn`, `Messages to be submitted after next tool call`, `  ↳ ` with `edit last queued message` / `↑ edit`, and 3-line `…` truncation, while ignoring scrollback `  ↳ Recap:` lines. `QUEUE_HEADING` is anchored to line start so it never matches `alt+↑ edit last queued message`.
- **Built-in CLI `/` commands** (`reply.js`, `main.js`, `tests/delivery.test.mjs`): built-in commands (`/mcp`, `/model`, `/clear`, `/compact`, etc.) pass `cliCommand: true` so they do not fail with false `"Delivery unconfirmed"` when no JSONL user entry is written (Codex still confirms the draft left the composer). Commands marked `interactive: true` automatically switch to the **Terminal** view without overwriting the saved Chat preference.

### Phase 1 — Unified autocomplete (`/` and `$`)

- `helper/catalog.mjs`: YAML frontmatter parser (`name`, `description`, `argument-hint`, folded/literal blocks), built-in slash command tables for all four agents, disk scanners with `workspace > user > plugin > builtin` precedence, and remote discovery via `hc exec -i --on <machine>`.
- `autocomplete.js`: pure `activeToken`, `filterItems`, `applyCompletion`, and `Autocomplete` controller (`claude`/`agy`/`opencode` trigger `/` after whitespace or start; `codex` triggers `$` anywhere and `/` only at index 0; ignores URLs, paths, and mid-word `$`; UTF-16 safe).
- `autocomplete-ui.js`: 60 s TTL cache + in-flight deduplication and inline GPUI dropdown above the composer.
- `reply.js`: conditional `AgentChatAutocomplete > Input` (`↑`/`↓`/`Tab`/`Enter`/`Esc`) and `AgentChatComposer > Input` (`Enter`) bindings; `onChange` hook in `bindSubmit`.
- `helper/transcript.mjs`: includes `cwd` so disk scanning resolves workspace skills.
- Wired into both `main.js` (Terminal-backed + Structured; `Esc` closes autocomplete before closing the Agent Wall modal) and `standalone.js`.
- Tests: `tests/autocomplete.test.mjs`.

### Phase 2 — Structured drivers, OpenCode ACP, Question tool, Native images

- `helper/remote.mjs`: added `opencode` to the SSH relay allowlist and `PATH` candidates.
- `helper/session.mjs`: added `askQuestion(questions, respond)` (`kind: "question"`), `commands(list)`, `send(text, images)`, strict boolean approval guard, and timeline notices (`"Answered · <header>: <answer> · ..."` / `"Question declined."`).
- `helper/providers.mjs`:
  - **Shared ACP v1 driver (`acp`)** serving both `agy` and `opencode`, with `available_commands_update` (handled before the streaming gate), `usage_update`, safe one-time-only permission responses, `session/load` resume, and ACP `{ type: "image", data, mimeType }` blocks when `promptCapabilities.image` is true.
  - **Codex (`codex app-server`)**: `--enable default_mode_request_user_input --disable defer_async_user_messaging`, `capabilities.experimentalApi: true`, `item/tool/requestUserInput`, `skills/list` + `skills/changed` (non-fatal), `localImage` / `image` inputs, and retry loop on `thread/resume` for transient `already has an active writer` locks (90 s retry window with cancellable backoff up to 3 s and a timeline notice).
  - **Claude Code (`stream-json`)**: `AskUserQuestion` via `can_use_tool` (`updatedInput.answers`, joining multi-select with `", "`), `system: init` `slash_commands` + `skills`, and native base64 `image` blocks.
- `helper/server.mjs`: accepts `opencode`, reports `Question` summary state, resolves staged local images in Node (avoiding base64 in `/rpc` HTTP payloads), and routes `answers` on `answer`.
- `question-ui.js`: `prepareQuestion`, `syncQuestions`, `releaseQuestion`, and `questionCard` (single/multi-select, `"Other"` free text, `Back`/`Next`, `Decline`, `Stop`, `Submit`).
- `attachments.js`: added `standalonePayload` (native images + file path delivery for non-images; remote upload for Codex remote images).
- Wired into `standalone.js` (including **OpenCode** button and protocol+disk catalog merging).
- Tests: expanded `tests/session.test.mjs`.

### Phase 3 — Unified UI & Hybrid Session Manager

- `session-manager.js`: pure `SessionManager`, `sessionCapabilities`, and `mergeCatalog` (protocol overrides disk by `trigger + name`). Handles `load`, `send`, `stop`, `answer`, `remove`, `releaseToTerminal`, and `attachFromTerminal`, grouping tools in both modes and guarding structured-only actions in terminal mode.
- `chat-ui.js`: shared `AGENT_NAMES`, `ALL_AGENTS`, `tint`, `agentIcon`, `actionButton`, `codeBlock`, `markdownView`, `renderMessagePart`, `renderEntry`, `renderRequestBanner`, and `renderComposer`.
- `standalone.js`: refactored to reuse `chat-ui.js`, `mergeCatalog`, and `groupTools`.
- `main.js`: added inline **Structured** mode inside integrated panels (outside the Agent Wall modal), lazy helper initialization via `managerFor(cx)`, recent chats list + new session launcher for all 4 agents, and **Terminal session** toggle. Keeps `part === "switch"` unchanged so layout tests stay green.
- Tests: `tests/manager.test.mjs`.

### Phase 4 — Sequential handoff (`Structured <-> Terminal`)

- `handoff.js`: pure `resumeArgv` (`claude --resume`, `codex resume`, `agy --conversation`, `opencode --session` with strict `SAFE_SESSION_ID`), `findLiveTerminalForSession`, `canHandoffToTerminal`, and `canPromoteToStructured`.
- `helper/server.mjs`: added `release` (stops idle driver, records `"Handed off to Terminal."`, returns resume metadata) and `attach` (deduplicates by `(agent, remote, machine)`, hydrates up to 36 recent items from local transcript via `seedHistory` when empty, records `"Continued from Terminal. Send a message to resume in Structured mode."`, persists `state: "Ready"`).
- `main.js` & `standalone.js`:
  - **Structured -> Terminal (`Open in Terminal`):** focuses existing live terminal or opens `tab.new` / `space.new` with `resumeArgv`.
  - **Terminal -> Structured (`Move to Structured`):** 2-step inline confirmation (`Stop CLI & move`), calls `attachFromTerminal` **before** `hc kill`, waits up to 1.5 s for exit, and opens a dedicated Structured tab (`tab.new` with `mod: "agent-chat"`, `props: { part: "standalone", chatId: id }`) when `source === "tab"` so the session never disappears from the tab bar or sits under another terminal's header.
  - Passes live `spawnCx` into `onSuccess` / `success` callbacks (`structuredAction` / `action`) and wraps `this.loading = true` in `try/catch` inside `tick()`.
- Tests: `tests/handoff.test.mjs`, expanded `tests/server.test.mjs` and `tests/session.test.mjs`.

## Verified provider capability matrix & architecture decisions

| Capability | Codex (`0.180.0`) | Claude Code | Antigravity (`agy 1.6.4`) | OpenCode (`2.6.7`) |
| --- | --- | --- | --- | --- |
| Structured protocol | `codex app-server` (JSON-RPC) | `stream-json` | `agy acp` (ACP v1) | `opencode acp` (ACP v1) |
| Resume / load | `thread/resume` | `--resume <id>` | `session/load` | `session/load` |
| Question tool | `item/tool/requestUserInput` | `can_use_tool` (`AskUserQuestion`) | Verify under ACP | `session/request_permission` only in `2.6.7` |
| Protocol catalog | `skills/list` + `skills/changed` | `system: init` `slash_commands` + `skills` | `available_commands_update` | `available_commands_update` |
| Native image input | `localImage` / `image` | base64 `image` block | ACP `image` block | ACP `image` block |
| Terminal resume | `codex resume <id>` | `claude --resume <id>` | `agy --conversation <id>` | `opencode --session <id>` |

- **Ownership model:** Model A (exclusive ownership + sequential resume) is implemented across all four providers. Model B (future optimization: shared daemon for Codex `--remote` and OpenCode `--server`) can layer under `SessionManager` later.
- **Remote execution:** `hc exec --on <machine>` enforces a hard 600 s timeout and `hc schema` has no unbounded streaming/tunnel RPC, so long-lived Structured processes stay on the direct SSH relay in `helper/remote.mjs`; indirect (`--via`) machines stay Terminal-backed.

## Verified runtime traps (do not regress)

- **`Textarea` key context:** `gpui-base`'s `Textarea` sets inner `key_context("Input")` with built-in bindings for `enter`, `tab`, `up`, `down`, and `escape`. Wrapper bindings must use `AgentChatComposer > Input` and `AgentChatAutocomplete > Input`, with a single-token wrapper `key_context(...)`.
- **`InputState.new(...)` during `render()`:** throws in GPUI. Always create/prune question input states outside `render()` via `syncQuestions(...)` in `cx.spawn` or inside `on_click`.
- **Stale `cx` after `await`:** never call `this.closeStructured(cx)` or `tick(cx)` with a click handler's `cx` after an `await`. Pass the live `cx` from `cx.spawn` to callbacks.
- **Codex `0.180.0` `request_user_input`:** `defer_async_user_messaging` defaults to `true`, causing Codex to call non-blocking `request_user_input_async`. Pass `--enable default_mode_request_user_input --disable defer_async_user_messaging` and `capabilities.experimentalApi: true`. Note `gpt-6-luna` in JS `exec` mode can omit `text(...)` even after `codex app-server` records a `verified_answer` — the timeline `"Answered · ..."` notice avoids user confusion.
- **Codex `thread-writer-locks`:** after a Codex CLI tab closes, the background `codex app-server daemon` can briefly hold the writer lock (`already has an active writer`); `thread/resume` retries handle this. `codex app-server proxy` failed raw stdio probing (`os error 10054`).

## Validation status & next steps

### Already validated interactively in Herdr

- Autocomplete keyboard navigation (`↑`/`↓`/`Tab`/`Enter`/`Esc`) and click selection.
- Built-in `/mcp` command executes without false error and switches to Terminal.
- Claude Code `AskUserQuestion` card works end-to-end.
- Codex `item/tool/requestUserInput` card renders and records `verified_answer`.
- `Open in Terminal` handoff works from Structured chat (including reopening a previously killed Codex thread).

### Follow-up validation on Windows

- Codex 0.180.0 kept the writer lock for about a minute after the disposable terminal exited. The old retry loop failed. After the change, one send through the installed helper waited and recalled the previous message correctly. Verified history hydration, dedicated Structured tab rendering via Herdr screenshot, and cleanup. The test drove the RPCs and tab command directly.
- During a real working turn, the terminal displayed the Tab hint and a queued follow-up with an arrow and Shift+Left edit hint. The captured screens passed the queue detector and Codex processed the message after the turn.
- OpenCode ACP replied and the interactive CLI restored the transcript with --session. AGY ACP emitted an ask_question tool event followed by a numbered text reply without an interactive question request. The CLI recalled both choices using --conversation in print mode. Interactive mode stopped at workspace trust.
- Fixed the reverse handoff in Agent Resume. The scanner remembers previously claimed Codex IDs for two days in memory so a closed tab cannot look like /new in another tab in the same folder. Restored the incorrect label and verified Open in Terminal resumed the intended ID alongside the original Codex. Include agent-resume-app in the release and tests. Both installed checks passed. The suite passed 264 tests with one remote-machine test skipped.
- Agent Chat now reads helper.json and checks the current helper before mutations. A panel that cached an old port across an idle shutdown can attach or release on the first click. Only sync can retry after an ambiguous response. See tests/client.test.mjs.

### Pending on the next machine

1. Doug confirmed Move to Structured works. Verify cancellation while waiting for Codex in the UI.
2. Verify interactive AGY resume in a trusted workspace.
3. When Doug approves: polish/preview updates, commit & push `feat/agent-chat`, bump `SETUP-PROMPT.md`, write `whats-new/<N>.md`, and update installed setup metadata.

## Key files

- `mods/agent-chat/main.js` — integrated Terminal-backed + Structured panel, autocomplete, and sequential handoff.
- `mods/agent-chat/standalone.js` — standalone tab sharing `chat-ui.js` and `Open in Terminal` handoff.
- `mods/agent-chat/chat-ui.js` — shared entry, tool-group, request-banner, and composer components.
- `mods/agent-chat/session-manager.js` — provider-neutral `SessionManager`, `sessionCapabilities`, `mergeCatalog`.
- `mods/agent-chat/handoff.js` — `resumeArgv`, `findLiveTerminalForSession`, handoff guards.
- `mods/agent-chat/question-ui.js` — `prepareQuestion`, `syncQuestions`, `releaseQuestion`, `questionCard`.
- `mods/agent-chat/autocomplete.js`, `autocomplete-ui.js`, `helper/catalog.mjs` — unified `/` & `$` autocomplete.
- `mods/agent-chat/reply.js` — Enter/Shift+Enter, Codex `0.180.0` draft/queue parsing, `cliCommand`, conditional `Input` keybindings.
- `mods/agent-chat/helper/providers.mjs` — Codex, Claude Code, and shared ACP v1 (`agy` + `opencode`) drivers.
- `mods/agent-chat/helper/session.mjs`, `helper/server.mjs`, `helper/remote.mjs` — session lifecycle, `attach`/`release` RPCs, `seedHistory`, image resolution, SSH relay.
- `mods/agent-chat/helper/readers.mjs`, `helper/live.mjs`, `helper/transcript.mjs` — provider transcript readers and incremental `codexReceipt`.
- `mods/agent-chat/attachments.js`, `files.js`, `helper/attachments.mjs` — composer attachments, `standalonePayload`, remote transfer.
- `tests/` — `attachments`, `autocomplete`, `boards`, `composer`, `delivery`, `handoff`, `images`, `manager`, `panel`, `receipts`, `server`, `session` (see validation results above).

## Resume commands

```powershell
Set-Location D:/MyProjects/herdr-mods-agent-chat
git status --short

# Sync installed copy before checking
$src = "D:/MyProjects/herdr-mods-agent-chat/agent-chat-app/mods/agent-chat"
$dst = "$HOME/.config/herdr-app/mods/agent-chat"
Copy-Item -Recurse -Force "$src/*" "$dst/"

herdr-app check "$dst"
node --test agent-chat-app/tests/*.test.mjs agent-resume-app/tests/*.test.mjs agent-wall-app/tests/*.test.mjs agent-cards-app/tests/*.test.mjs dock-app/tests/*.test.mjs tests/*.test.mjs mods-hub-app/tests/*.test.mjs handoff-app/tests/*.test.mjs
```
