# session-hub: plan

A central list of the agent sessions of every machine: find one, mark it, read
it, continue it, or continue it from a handoff.

Status: decisions made on 2026-12-26. Built on 2026-12-26 (setup version 255). It comes after the `handoff`
mod (`docs/handoff-plan.md`).

## Sources

| Agent | Store | Title |
|---|---|---|
| Claude Code | `<account>/projects/**/*.jsonl`, for each account folder (`~/.claude`, `~/.claude-pessoal`, …) | `ai-title` line |
| Codex | `~/.codex/state_5.sqlite` (`threads`) and the rollout files | `name`, `title` |
| Antigravity | `~/.gemini/antigravity-cli/conversation_summaries.db` and `brain/<id>` | `title`, `preview` |
| OpenCode | `~/.local/share/opencode/opencode.db` (`session_v2`, `session_message`) | `title` |

Found on this computer on 2026-12-26: 127 Claude Code sessions in 2 accounts
(about 570 MB), 55 Codex, 3,241 Antigravity (3,191 with fewer than 5 steps) and
249 OpenCode. The metadata of all of them reads in less than 1 s.

Claude Code deletes a session after 30 days unless `cleanupPeriodDays` says
otherwise.

## Decisions

### List

- Every machine from the first release. The same Node script runs on each
  machine; Node 22.5 or newer reads SQLite with no install. A machine without
  it shows 1 line: `needs Node 22.5+`. See ADR 0007.
- A machine that does not answer: its sessions of the last read stay in the
  list and in the search, with an `offline` mark. Continue is off for them. A
  handoff works when the text is in the index.
- Each row: date, name, agent, account, machine, folder, branch, context in
  use. An unknown value shows `—`.
- Headless Sessions are hidden. A filter shows them. Antigravity has no field for
  this: a session that is not in its `history.jsonl` is headless (on 2026-12-26,
  every session with 5 or more steps was in that file).
- A session with no message is not in the list (131 OpenCode sessions have none).
- The index updates when the hub opens and on the refresh button, never in the
  background. It reads only what changed.

### Marks

- **Favorite**: only a mark. It copies nothing and changes nothing.
- **Tags**: free text, 1 or more for each session.
- **Name**: a name that lives only in the hub. The agent does not see it.
- **Save as handoff**: a separate action. It reads the session and keeps a
  Saved Handoff (see the `handoff` plan).
- When the agent deleted a session: a session with a favorite, a tag, a name or
  a Saved Handoff stays, with a `deleted` mark, with its text in the index and
  without Continue. The others leave the list.

### Search

- Title, name, folder, branch and tags, plus the text of the prompts and
  replies. Never the tool results. A local SQLite FTS5 index.
- The details show the conversation. A search result opens at its match.

### Continue

- Asks for the place each time: the current space, the space of the folder, or
  a new space. The folder is the source folder.
- When the source folder is gone, Continue asks for another folder and keeps it
  in `marks.json` (`folder`). Tested on 2026-12-30: Claude Code 2.1.358 resumes
  an id from any folder, Codex 0.180.0 needs `-C <folder>` (else it asks), and
  OpenCode asks for a directory on its own screen. Antigravity is not tested.
  Before this date, the plan said that another folder needs a handoff.
- A session that runs in a Herdr terminal: ask first (go to the terminal, or
  open anyway).
- Uses the source account and the agent arguments of PowerMods.

### UI

- Folder `session-hub-app`, mod `session-hub`, title `Session Hub`.
- A dialog (dock button or key) and the same content in a tab: the list on the
  left, the details on the right.
- Not in the first release: delete a session, copy its command or id.

## Open points

- Node on `notebook` (it was off on 2026-12-26; `pop-os` has Node 24 and `ubuntu` Node 26).
