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
| Bar | The number of agents, how many need you and how many have questions or actions for you, a search box, the lines for each card, the **Idle** and **Hidden** buttons, **New agent**, the selected space, the pinned buttons of your other mods, the **Apps** menu, the settings, the layout switch and the window buttons. |
| Cards | The name of the tab (or the title of the agent), the space and the Git branch, the status and its age, then the last lines of the terminal. |
| Questions | A Claude Code, Codex or Antigravity CLI agent that asks something shows the question and one button for each option, in place of the last lines. |
| Questions and actions in the last answer | A finished agent can show questions with reply buttons and reminders with an OK button below the last lines. Off until you turn it on. |
| Sub-agents | One line for each agent that this agent started with `hc run`. A sub-agent that needs you also gets a card of its own. |
| Idle | Small cards at the end, without the terminal. The arrow shows the last lines. |

## How it behaves

- **Order:** needs you, finished with a question in the last answer, done, working, waiting, idle. In each status, pinned agents go first and the others keep the order of your spaces and tabs, so a card moves only when its status changes.
- **Needs you** is only an agent that stopped at a menu: a question with options or a permission request. An agent that ends its turn with a question in its text shows as **Done** or **Idle**.
- **Answer from the card:** click an option. Before it sends the answer, the card reads the terminal again. When the question changed, it sends nothing and tells you.
  - A permission request shows the whole command or change. An option with a number in the "needs you" color also changes what the agent may do later ("always allow", "don't ask again", "auto mode").
  - Codex single-choice menus such as the Git worktree picker in `/new` also appear between turns. Each button shows the option and its description.
  - Antigravity CLI (agy) shows the current question and numbered choices. Use the terminal for **Write-in...**.
  - In a series of questions, the card shows them one by one, then the step that submits the answers.
  - Some menus have no buttons, only **Open terminal**: multiple choice, an answer in your own words, the approval of a plan, a file edit of Codex, a command that is too long for the card, a menu that does not fit in its terminal, and all menus of other agents.
- **Questions and actions in the last answer:** turn it on in the settings. While Agent Wall shows, it looks once at the last answer of each finished Claude Code, Codex or Antigravity CLI agent, on this computer and on your other machines. When the agent asks a question or leaves work for you, the card moves up, gets an accent border and counts once under **to review**.
  - **Action needed** lists excerpts about unfinished steps such as checking a fix on your phone or restarting a service. **OK** hides these reminders for this answer without sending anything, running a command or clearing your question choices. The reminders apply only to the latest turn.
  - 1 question: a click on an option sends it at once. More questions: choose the answers, then **Send** puts them in one message.
  - The agent gets the question and the option exactly as the card shows them.
  - **Edit in Reply** puts the questions and your choices in the Reply field, for an answer in your own words. **Dismiss** removes the questions of this answer.
  - Before it sends, the card looks at the session again. When the agent went on, it sends nothing and tells you.
  - A small model can miss a question or action, rephrase a question, or flag a step that is already done. The last lines stay above the buttons.
- **Commands** — Right-click a card to see its header actions first, followed by saved commands. Click a command to send it to the terminal with Enter. Choose **Configure commands…** to edit **All providers** (initially `/exit`) and the provider of that card. Enter one command per line, then click **Save**. To give a command a menu name, write `[Exit agent] /exit`. Hover over the name to see the command. A provider can give a global command its own name. For example, add `/jev-handoff` on a Claude Code card or `$sdd-orquestrar-fluxo` on a Codex card. Remove a line to delete a command. Commands are disabled while the agent is offline or waiting for a menu choice. The card menus of [Kanban](../kanban-app) and [Agent Cards](../agent-cards-app) use the same list.
- **Reply:** click **Reply…** at the bottom of a card, or the arrow button on an idle card, and write to the agent. Enter sends, Shift+Enter starts a new line, Esc closes the field and keeps the text. An agent that works gets the message in its own way: most agents read it at the next step or at the end of the turn. When the terminal holds text that you did not send, the reply waits for it, up to 1 minute. An agent that needs you has no Reply field, because the text would answer its menu.
- **Click the top or the terminal lines of a card** to open the real terminal over the grid. The keyboard is in the terminal, so you can type at once. Esc, the X or a click beside the terminal closes it, and the agent keeps running. In the find bar of the terminal, Esc closes the terminal too: use the X of the bar to close only the bar. To stop the agent, click **Send Esc** in the title row. To always send Esc to the agent instead, turn on **Send Esc to the terminal** in the PowerMods settings of Agent Wall.
- **Selected agent:** a click that opens a terminal also selects its agent, and it stays selected after you close the terminal. The card has a thick border and a colored top. The bar shows the selected space beside the buttons of the other mods, and **Git**, **CI** and the other panels open for that space. To select an agent without its terminal, use Ctrl+click or Shift+click (Cmd+click on macOS) on the top or the terminal lines of the card. You can also put the pointer on the card and click the target button, or use **Select for the bar buttons** in the right-click menu.
- **Buttons of the other mods:** the bar has the same buttons as the [Dock](../dock-app) and [Kanban](../kanban-app) bars, from `~/.config/herdr-app/dock/panels.json`. The pinned panels (**Files** and **Git** by default) have a button. The **Apps** menu has the other panels, the views and the tools.
  - This layout has no side panel and no tabs, so a panel or a view always opens in a dialog over the grid. **Git** shows its panels as tabs in the title row. Esc, the X or a click beside the dialog closes it. PowerDock is not used here.
  - Click the pin in the **Apps** menu to put a panel in the bar. Right-click a button in the bar to unpin it. The three bars share the list.
  - Keys: `agent-wall.panel-<id>` opens a panel, a view or a tool, `agent-wall.apps` opens the menu, and `agent-wall.names` steps the names of the buttons.
- **Settings:** the gear button opens a menu with **Herdr settings** (the theme, the fonts and the rest of the look), **Button names** (Auto shows them from 1280 px of bar width, Off shows only icons, On always shows them; shared with Dock and Kanban), **Bar buttons** (the order of the pinned buttons; it needs Kanban) and **PowerMods** (the settings of this mod). A theme that you pick while this layout shows is only for this layout.
- **Card size:** In PowerMods settings, open **Agent Wall** to set the minimum card width (280–960 px, default 360 px) and the font size for all card text (80–160%, default 100%). Cards share the available width and shrink to one column on narrow screens.
- **Lines:** 6, 12 or 20 for all cards. A long line wraps. Terminal text keeps its foreground colors when a matching screen is available. The input box of Claude Code and Codex is left out. An image shows as `▣ Image`.
- **Images in the opened terminal** can show as empty boxes. Herdr sends an image only to the views that are open when the agent draws it, and the terminal over the grid opens later.
- **Rename and duplicate:** put the pointer on a card for the pencil and the copy button. They need [Tab Namer](../tab-namer-app) and [Kanban](../kanban-app).
- **Hide:** put the pointer on a card and click the eye. The list is the same as in [Agent Cards](../agent-cards-app) and [Kanban](../kanban-app). The **Hidden** button shows the hidden agents, with a red dot when one needs you. The **Idle** button hides all idle agents, only in this layout.
- **Waiting:** a Claude Code agent that looks finished while its background subagents or commands still run. It works as in [Kanban](../kanban-app), with the same switch.
- **Other machines:** their agents have a chip with the name of the machine. When the connection is lost, the card stays with its last text and a notice.

## What it runs

- `hc read <terminal> --lines 0`: every second for an agent that works or needs you (every 5 seconds on another machine), and every 3 seconds for visible idle or finished Codex agents (5 seconds remotely) to detect menus between turns. Other small cards and other layouts do not trigger reads.
- For colors on expanded cards, Node.js runs `hc attach --observe` briefly when the screen text changes. It sends no input and never resizes the terminal. While an agent works, the card keeps the previous colored preview until the new colors arrive or another update overtakes it. If the observer misses a line, the card reuses colors only for matching text. Without Node.js, the card uses plain text.
- When you click an option: `hc get`, `hc read` and then `hc keys <terminal> <number>`.
- When you send a reply: `hc send <terminal> -- <text>`.
- For **Questions and actions in the last answer**, only when it is on: `node engine/run.mjs`, which reads the session file and sends the last answer to the Jev provider of [Handoff](../handoff-app) (when you set one up and its key is in the environment of Herdr), and then, when either score reaches 0.1, Jev fails, or the text contains a question mark or other explicit request cues, to `claude -p --model haiku` or `codex exec -m gpt-6-luna` with your account. For an agent on another machine, `hc exec --on <machine> node` reads its session file there and changes nothing on that machine; Jev and the model still run from this computer. Without Jev, the model gets every answer. This applies to all your projects: keep it off when an answer must not leave your computer.
- For **Waiting**: `hc get <terminal> --json` and the Claude Code session files, as [Kanban](../kanban-app) does.

With **Questions and actions in the last answer** off, it writes no file and uses no network. With it on, it keeps detected questions and action excerpts for 14 days in `~/.config/herdr-app/data/agent-wall/questions/`.

## Settings

In the **Settings** tab of [PowerMods](../mods-hub-app): the lines on each card, the idle agents, the names of the bar buttons, the Waiting status, and the questions and actions in the last answer (on or off, the model, and a test with a made-up answer). The questions need Node.js and the hook of [Agent Resume](../agent-resume-app), also on each other machine with agents.
