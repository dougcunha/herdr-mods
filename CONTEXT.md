# Herdr Mods

A collection of desktop mods, layouts, and themes that extend the Herdr desktop app with agent cards, Kanban boards, workspace panels, and shared background services.

## Language

**Agent Reminder**:
A timed follow-up attached to a live agent, with a target fire time and an optional note, that remains active until explicitly completed or the agent closes.
_Avoid_: Session timer, alarm, follow-up alert

**Scheduled Reminder**:
An Agent Reminder whose target time has not yet arrived; it counts down on the agent card and can be edited or completed early.
_Avoid_: Pending, armed

**Due Reminder**:
An Agent Reminder whose target time has passed; it alerts the user once and keeps the agent highlighted until completed or snoozed.
_Avoid_: Fired, expired, overdue

**Snooze**:
Rescheduling an active Agent Reminder to a new future time while preserving its note.

**Complete**:
Explicitly clearing a Scheduled or Due Reminder to record that the follow-up is no longer needed.
_Avoid_: Dismiss, cancel

**Day** (Daily Log):
The span from local midnight to the next midnight that the Daily Log shows; a session belongs to every day that its start-to-end span touches.
_Avoid_: Period, workday, shift

**Agent Session**:
One conversation of a coding agent (Claude Code, Codex, Antigravity or OpenCode), read from the store of the agent on a machine, whether or not it ran inside Herdr.
_Avoid_: Chat, run, terminal

**Headless Session**:
An Agent Session that a mod, an automation or a parent agent started without a person (`claude -p`, `codex exec`, a subagent); the Daily Log and the Session Hub leave it out by default.
_Avoid_: Background agent, bot session

**Handoff**:
A document that carries the work of one Agent Session into a new one, in the same agent or another; the source session does not change.
_Avoid_: Summary, export, compaction

**Jev Handoff**:
A Handoff made of the original messages, without the tool calls and results that Jev scores as no longer needed.
_Avoid_: Compacted session

**Agent Handoff**:
A Handoff that a separate headless agent writes after it reads the conversation.
_Avoid_: AI summary

**Saved Handoff**:
A Handoff that the person chose to keep; it stays until the person deletes it, also when the agent deletes the source session.
_Avoid_: Backup, archive

**Continue** (Session Hub):
Opening the same Agent Session again in its source folder, or in a folder that the person chooses when the source folder is gone; a new session that starts from a document is a Handoff.
_Avoid_: Restore, reopen

**Favorite** (Session Hub):
A mark on an Agent Session that makes it easy to find; it copies nothing.
_Avoid_: Pin, saved session

**Repository Group**:
The unit of the Daily Log: one repository, keyed by its origin URL, with the sessions, commits and uncommitted changes of the day from all of its worktrees.
_Avoid_: Project, folder, workspace

**Signal**:
A fact that puts a repository into a Day: a commit by the person or an Agent Session in its folder. Uncommitted changes are not a Signal: a tool can change files in many repositories at once.
_Avoid_: Activity, event

**Other**:
The group of Agent Sessions whose folder is not in a Git repository.
_Avoid_: Misc, ungrouped

**Connection** (Database):
The saved, named data to reach one database server or file: driver, address, login method, environment and defaults. It does not hold the password.
_Avoid_: Profile, data source, server

**Session** (Database):
One live link from an SQL editor to a database, held by the helper; it owns the open transaction, if there is one.
_Avoid_: Connection (that is the saved data)

**Driver** (Database):
The code that adds one database type: its connection fields, tree queries, SQL dialect and execution. Three drivers are built in.
_Avoid_: Provider, adapter, engine

**Driver Plugin** (Database):
A Driver that the person adds from a folder or a Git URL and turns on or off in PowerMods.
_Avoid_: Extension, add-on

**Workbench** (Database):
The whole screen of the mod, with the tree, the toolbox and the inner tabs; it opens in a modal, a window or a tab.
_Avoid_: Panel, dashboard

**Snapshot** (Database):
A read-only copy of a SQL Server database at one moment, on the same server; the database can go back to it.
_Avoid_: Backup (that is a file that works without the database)

**Environment** (Database):
The label of a Connection (dev, test or production) that sets its color and how strongly the mod asks before a dangerous statement.
_Avoid_: Stage, tag

**Agent Wall**:
The layout that shows every agent as a card with its Tail, in one grid ordered by urgency.
_Avoid_: Dashboard, monitor

**Tail** (Agent Wall):
The last lines of the screen of an agent as plain text, without empty lines and without the input box of the agent; it is a copy, not a live terminal.
_Avoid_: Preview, output, log

**Kit Version**:
The one version of all mods, layouts and themes of this repository: `1.1.0`, or `1.1.0-beta.3` on the beta channel.
_Avoid_: Setup version, prompt version (the number from before 1.0.0)

**Update Channel**:
The branch that a machine gets its Kit Version from: stable (`main`) or beta (`beta`).
_Avoid_: Track, edition

**Hotfix**:
A Kit Version that corrects the stable channel without the work of the beta (`1.0.1`); the beta gets the same correction in its next version.
_Avoid_: Patch release, cherry-pick

**Promotion**:
The step that makes the whole beta the next stable Kit Version, on both channels.
_Avoid_: Merge, graduation

**Return to Stable**:
The change of a machine from a beta to an older stable Kit Version; it removes the mods that only the beta has and keeps the data.
_Avoid_: Rollback, uninstall

**Needs You**:
The state of an agent that reports `blocked`: it stopped at a menu and cannot continue without the person. An agent that ends its turn with a question in prose does not need you in this sense; it is Done or Idle, and can have Loose Questions.
_Avoid_: HIL, waiting (Waiting is an agent that waits for its own background work)

**Prompt** (Agent Wall):
The menu that a blocked agent shows now: a question or a permission request, with its options. A series of questions is a sequence of Prompts.
_Avoid_: Dialog, form

**Quick Answer** (Agent Wall):
One option of a Prompt that the person chooses with a button on the card.
_Avoid_: Suggestion, auto-reply

**Loose Question** (Agent Wall):
A question that a finished agent asks in the text of its last answer. A small model finds it, so it is a guess; it never changes the status of the agent.
_Avoid_: Prompt (that is a menu on the screen), pending

**Reply** (Agent Wall):
Free text that the person sends from a card to an agent that is not blocked.
_Avoid_: Quick Answer (that chooses an option of a Prompt)
