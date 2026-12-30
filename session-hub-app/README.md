# Session Hub

A mod for the Herdr app. It lists the agent sessions of every machine: **Claude
Code** (all accounts), **Codex**, **Antigravity** (`agy`) and **OpenCode**.
Find a session, mark it, read it, continue it, or continue it from a handoff.

![Session Hub](preview.png)

## Open it

- The **Sessions** button of the dock.
- **Command palette**: "Session Hub", or "Session Hub in a tab".
- **A key**: PowerMods → **Settings** → **session-hub** → **Shortcut**.

## The list

- Each row has the title, the folder, the branch, the machine, the account, the
  tokens in context and the last activity. `—` means that the agent does not
  give the number.
- **Search** finds words in the titles, folders, branches, tags, names and in
  the text of the conversations. Accents do not matter, and the start of a word
  is enough. The conversation opens at the first match. Tool results are not
  searched.
- **Filters**: favorites, sessions with a saved handoff, agent, machine and tag.
- **Include headless** also shows the sessions that a program or another agent started
  (`claude -p`, `codex exec`, sub-agents). They are hidden by default.
- Group sessions by **Date**, **Folder** or **Agent**. ↑ and ↓ move in the list.
- In a narrow tab, click a session or press Enter to read it. **Back to sessions** returns to the list.
- **Latest messages** jumps to the end of a long conversation.

## Marks

Choose **Name & tags** to rename a session or edit its tags. Press Enter to add a tag.

The star, the name and the tags live only in the hub: the agent does not see
them, and a favorite copies nothing. When an agent deletes a session (Claude
Code does this after 30 days by default), the session leaves the list, unless it
has a mark or a saved handoff. Then it stays with the label **deleted**: you can
read it and make a handoff, but not continue it.

## Continue

**Continue…** opens the session again in its folder, with its account and the
agent arguments of PowerMods. It asks for the place: the space of the folder,
the shown space, or a new space. When the session runs in a terminal now, it
offers to go there first.

When the folder of the session does not exist any more (for example, a removed
worktree), **Continue…** asks for another folder and opens the session there. The
hub remembers that folder for the session. The files of the agent do not change.
OpenCode asks for the folder again on its own screen.

**Handoff…** opens [Handoff](../handoff-app/README.md) for the session: another
agent, folder, worktree or machine. **Save as handoff** is there too. The button
shows when `handoff` is installed.

## Machines

The hub shows the last read at once, then reads what changed on this computer and
on every machine that answers. Open **Filters** to see machines. A machine with a warning sign did not answer or
has a problem: put the pointer on it. Its sessions stay in the list and in the
search. Nothing runs while the hub is closed.

## What it runs and keeps

- **Node.js 22.5 or newer** on this computer and on each machine. It reads the
  stores of the agents and never writes to them. On another machine, 2 files go
  to `~/.herdr/session-hub/`.
- `hc exec` and `hc file write` for the other machines.
- `~/.config/herdr-app/data/session-hub/index.db`: the text of the prompts and
  replies of all your sessions, not encrypted. Delete it at any time: the next
  read makes it again, without the sessions that the agents deleted.
- `marks.json` in the same folder: your favorites, names and tags, and the new folder
  of a moved session.
- Nothing goes to the network, except between your own machines.

## Limits

- A session that an agent deleted before the hub read it is not in the list.
- Antigravity has no mark for headless sessions: one without a typed prompt in
  its `history.jsonl` counts as headless.
- "Runs now" needs the session label of
  [Agent Resume](../agent-resume-app/README.md).

## Install

Copy and paste this prompt to your agent:

`Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/dougcunha/herdr-mods/tree/main/session-hub-app`
