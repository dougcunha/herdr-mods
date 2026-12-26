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

**Agent Session** (Daily Log):
One interactive conversation of Claude Code or Codex, read from its session file on a machine, whether or not it ran inside Herdr.
_Avoid_: Chat, run, terminal

**Headless Session**:
An Agent Session that a mod, an automation or a parent agent started without a person (`claude -p`, `codex exec`, a subagent); the Daily Log leaves it out by default.
_Avoid_: Background agent, bot session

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
