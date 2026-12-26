# Agent Wall

A Herdr app layout that shows all your agents at once. Each agent is a card with
the last lines of its terminal, and the agents that need you come first.

![Agent Wall](preview.png)

## Quick Start

Copy and paste this prompt to your LLM agent:

`Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/dougcunha/herdr-mods/tree/main/agent-wall-app`

Switch to the layout with `ctrl-shift-l`. Your own layout stays as it was.

## What you see

| Part | What it shows |
| ---- | ------------- |
| Bar | The number of agents and how many need you, a search box, the lines for each card, the **Idle** and **Hidden** buttons, **New agent**, the theme button, the settings, the layout switch and the window buttons. |
| Cards | The space, the tab name or the title of the agent, the Git branch, the status and its age, then the last lines of the terminal. |
| Sub-agents | One line for each agent that this agent started with `hc run`. A sub-agent that needs you also gets a card of its own. |
| Idle | Small cards at the end, without the terminal. The arrow shows the last lines. |

## How it behaves

- **Order:** needs you, done, working, waiting, idle. In each status, pinned agents go first and the others keep the order of your spaces and tabs, so a card moves only when its status changes.
- **Needs you** is only an agent that stopped at a menu: a question with options or a permission request. An agent that ends its turn with a question in its text shows as **Done**, and you can read the question on the card.
- **Click a card** to open the real terminal over the grid. The keyboard is in the terminal, so you can type at once. Esc goes to the agent: close the terminal with its X or with a click beside it. The agent keeps running.
- **Theme:** the palette button lists the themes that come with Herdr and the ones in `~/.config/herdr-app/themes/`. The choice is only for this layout, and Herdr remembers it.
- **Lines:** 6, 12 or 20 for all cards. A long line wraps. The text has no colors, and the input box of Claude Code and Codex is left out.
- **Hide:** put the pointer on a card and click the eye. The list is the same as in [Agent Cards](../agent-cards-app) and [Kanban](../kanban-app). The **Hidden** button shows the hidden agents, with a red dot when one needs you. The **Idle** button hides all idle agents, only in this layout.
- **Waiting:** a Claude Code agent that looks finished while its background subagents or commands still run. It works as in [Kanban](../kanban-app), with the same switch.
- **Other machines:** their agents have a chip with the name of the machine. When the connection is lost, the card stays with its last text and a notice.

The cards only show the terminal. To answer an agent, open its terminal.

## What it runs

- `hc read <terminal> --lines 0`: every second for an agent that works or needs you (every 5 seconds on another machine), and for the others only when they change. It reads nothing for small cards, or while another layout shows.
- For **Waiting**: `hc get <terminal> --json` and the Claude Code session files, as [Kanban](../kanban-app) does.

It writes no file and uses no network.

## Settings

In the **Settings** tab of [PowerMods](../mods-hub-app): the lines on each card, the idle agents and the Waiting status.
