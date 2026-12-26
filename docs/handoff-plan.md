# handoff: plan

A mod that continues the work of an agent session in a new session, with a
handoff document. The document comes from Jev (the history without the tool
calls that no longer matter) or from an agent (a written summary).

Status: decisions made on 2026-12-26. All 4 phases built on 2026-12-26 (setup version 254). Built before `session-hub`
(`docs/session-hub-plan.md`), which opens the dialog of this mod.

The terms (Agent Session, Handoff, Saved Handoff, Jev Handoff, Agent Handoff)
are in `CONTEXT.md`.

## Decisions

### Source

- Claude Code, Codex, Antigravity (`agy`) and OpenCode, on any Herdr machine.
- A session that ended, or one that runs now. The source session never changes
  and stays open.
- For a live agent: the item **Handoff…** in the menu of `agent-cards`, and a
  command for the focused terminal. The session id comes from the
  `resume.session` label of `agent-resume`.

### Engine

- **Jev**: our own engine, derived from `fast-jev-compaction` (MIT, with
  credit). It works for the 4 agents: each reader gives the same message shape.
  It runs on this computer, also for a session of another machine. See
  ADR 0006.
- **Agent**: a separate headless agent reads the extracted conversation and
  writes the document. A setting picks the agent and the model, like
  `daily-log`. The source session is not resumed for this.
- Default: Jev when it is configured, else the agent.
- Jev is configured when Settings has a provider and the environment variable
  that it names holds a key. The mod never saves a key.
- When Jev fails or removes too little, the dialog stops, shows the error and
  offers the agent mode. It never changes the mode on its own.

### Size of a Jev handoff

- Limit: 40,000 tokens (a setting). The engine keeps the results with the
  highest Jev score until the document is full.
- The text of the conversation always stays complete. When the text alone is
  over the limit, the document has no old tool results and the dialog shows
  the size.

Measured on 5 real sessions with a fake Jev (no network): text alone gives
12,000 to 34,000 tokens; everything gives up to 219,000. A 48 MB session took
less than 0.2 s and 6 requests of at most 30,000 tokens.

### Start of the new session

- The person picks the agent (default: the source agent), the account, the
  model and the destination. No review of the document before the start.
- Destinations: the space of the source folder (a new tab, or a new space when
  none has the folder), another open space or folder, a new worktree (through
  `powermods-core`), another machine (the document is copied to it).
- An optional field **Next step**. With text, the agent reads the handoff and
  does it. Without text, the agent confirms the read in 1 line and waits.
- The document always goes as a file, and the first prompt names the file: a
  Windows command line has a size limit.

### Files

- `~/.config/herdr-app/data/handoff/`, on this computer, not encrypted.
- **Save as handoff** makes a Saved Handoff: it stays until the person deletes
  it. The file of a direct start goes after 30 days. A button keeps it.
- When a session has a Saved Handoff, the dialog selects it and shows its date.
  When the session changed after it, a warning offers to make a new one.

### UI

- Folder `handoff-app`, mod `handoff`, title `Handoff`. A dialog, with no dock
  panel.
- Its own dialog, with the account, argument and worktree functions that the
  core has today. The service of `docs/agent-launch-service-plan.md` can
  replace it later.
- Follows the kit rules: `kit.json`, `kitOff()` / `offView()`, settings in
  `shared()`.

## Phases

Each phase ends with a commit (no push).

1. **F1 Engine**: the readers of the 4 agents, the Jev engine with the size
   limit, the document, and tests.
2. **F2 Dialog**: both modes, the local destinations, Saved Handoffs.
3. **F3 Reach**: `agent-cards`, other machines, worktrees.
4. **F4 Release**: README, preview, setup version, release notes.

## To test

- The quality of the Jev cut on a real session. This sends a conversation to
  the provider: ask the person first.
- Node on `notebook` (it was off on 2026-12-26; `pop-os` has Node 24 and `ubuntu` Node 26).
