# Handoff

A mod for the Herdr app. It continues the work of an agent session in a new
session, with a handoff document. It reads sessions of **Claude Code**,
**Codex**, **Antigravity** (`agy`) and **OpenCode**, and starts the new session
in any agent that you have.

![Handoff](preview.png)

Use it when a session is long and expensive, when you want another agent to go
on, or when the work must move to another folder, worktree or machine. The
earlier session does not change and stays open.

## Open it

- **Agent Cards**: put the pointer on a card and click the handoff button. The
  button shows when the terminal has the session label of
  [Agent Resume](../agent-resume-app/README.md).
- **Command palette**: "Handoff: continue this agent in a new session". It uses
  the focused terminal.
- **A key**: PowerMods → **Settings** → **handoff** → **Shortcut**.

## The document

| Choice | What it is |
|---|---|
| **New with Jev** | The history itself. All the texts stay as they are. Jev gives a score to each tool call. The ones that still matter stay with their result, up to a size limit (40,000 tokens by default). The others stay as 1 line. |
| **New with an agent** | A document with the goal, the state, the decisions, the open points and the next step. Claude Code or Codex writes it, without a terminal. |
| **Saved** / **Made** | A document of this session that exists already. A warning tells you when the session changed after it. |

**Save as handoff** keeps the document until you delete it. A document that you
did not save goes 30 days after it was made. The documents are in
`~/.config/herdr-app/data/handoff/`, as plain text: they can hold private data
of the conversation.

When Jev fails, the dialog shows the error and changes nothing. Choose **New
with an agent** to go on.

## The new session

Choose the agent, the account (Claude Code and Codex), the model and the place:

- **Folder**: a new tab in the space that works in the folder, or a new space.
- **Open space**: a new tab in that space.
- **New worktree**: made by [PowerMods Core](../powermods-core-app/README.md).

The place can be on another machine: the document is copied to
`~/.herdr/handoff/docs/` there.

**Next step** is optional. With a text, the agent reads the handoff and does
that. Without it, the agent says that it knows the context and waits.

## Set up Jev

Jev is off until you choose a provider in PowerMods → **Settings** →
**handoff**: TypeSafe, OpenRouter, OpenCode Zen, OpenCode Go or a custom
address. Put the key in the environment variable of the provider
(`TYPESAFE_API_KEY`, `OPENROUTER_API_KEY` or `OPENCODE_API_KEY`), then start
Herdr again. The mod never saves the key.

When Herdr has one of these variables, its name shows above **Variable of the
Jev key**. Click it to put it in the field. **Test** sends 1 small made-up
conversation to the provider with these settings, and shows the answer time or
the error. It sends no text of your sessions.

## What it runs and what leaves your computer

- **Node.js 22.5 or newer**, on this computer and on each remote machine with a
  session that you hand off. It reads the session stores and never writes to
  them. On a remote machine, 4 files go to `~/.herdr/handoff/`.
- **Jev**: the conversation goes to the provider that you chose. Tool results
  are left out of the request, but the inputs of the tools and the texts are in
  it.
- **An agent**: `claude -p` (no tools, no saved session) or `codex exec`
  (read-only) gets the conversation, with your account.
- `hc file write` for remote files, and Herdr commands to open the new session.

## Limits

- A session must have messages. A remote machine needs Node.js.
- After a compaction, Claude Code and OpenCode sessions give the summary and
  the newer messages: that is what the agent itself still knows.
- The text alone can be larger than the limit. The dialog then stops and asks.
- Keep the dialog open while the document is made. When it closes, the new
  session does not start.
- An agent can ask for permission to read the document.

## Install

Copy and paste this prompt to your agent:

`Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/dougcunha/herdr-mods/tree/main/handoff-app`

## Credit

The Jev engine is based on
[fast-jev-compaction](https://github.com/tamaratran/fast-jev-compaction) by
Tamara Tran (MIT, see `mods/handoff/engine/LICENSE-fast-jev`).
