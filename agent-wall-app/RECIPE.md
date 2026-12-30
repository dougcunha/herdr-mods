# Agent Wall

A Herdr app layout (`agent-wall`) and its mod: each agent is a card with the last lines of its terminal, in one grid by urgency.

![Agent Wall](preview.png)

## What you see

- **Bar** (44 px, `chrome`, `window_drag`): a 28 px tile (a bell in `blocked` when an agent needs the person), the title over the count (with "· 2 to review" in `accent` when agents have questions or pending actions), a search box (200 px), a 6 / 12 / 20 lines switch, the Idle and Hidden chips, New agent (opens `new-menu`), Settings, the layout switch, the window buttons when `window().buttons`.
- **Grid** (14 px padding, 12 px gap): cards of equal width, at least 360 px, as many columns as fit.
- **Card** (12 px radius, `surface`; border `blocked` or `done` in those statuses): a header with a 28 px program tile, the tab name or the title (bold), the space and the branch, the status with its mark and age; then the Tail, mono 11 px, on `background`, in a box of a fixed height with the text at the bottom; then one 26 px row for each sub-agent.
- **Prompt** (in place of the Tail of a blocked agent, when `prompts.js` can read the menu): the title, the command or the change in a mono box, the question, one button for each option (a number tile, the label, the description), then a row with **Open terminal**. The height follows the content.
- **Loose Questions** (below the Tail of a finished agent, `accent` at 5%): an Action needed section with the original instructions and a local OK button when the person has pending work, then each question with one button for each option, then Dismiss, Edit in Reply and, for more than 1 question, Send. The header has a `question` mark and the card an `accent` border.
- **Reply**: a 30 px row "Reply…" at the end of a card; open, a text area that grows from 1 to 8 rows, a send and a close button, and a line for the state or the error. A closed field with text shows "Draft: …".
- **Hover buttons**: reply (idle cards), rename (`tab-namer`), duplicate (the `clone-menu` of `kanban`), pin, hide.
- **Idle** and **Hidden** sections at the end: the header only.
- **Settings menu**: a popup (210 px) with "Herdr settings" (`app.settings`, section `look`) and "PowerMods". Without `mods-hub`, the button opens the settings of Herdr at once.
- **Agent panel** — The wall and the initially hidden `wall-detail` share a row. Only when `agent-wall.usePanel` is enabled, selecting an agent runs `agent.focus` and reveals the panel. Agent Chat selects either the focused terminal or its transcript in `wall-detail-view-mode`.
- **Default agent dialog** (`kind: "dialog"`, because a `"window"` does not give the keyboard to its terminal): 72% x 82%, a 36 px title row (the mod with `part: "title"`) and either an Agent Chat transcript pinned to the selected address or a `{ "terminal": "<address>" }` block. Esc closes it: `cx.bind_keys` with the context `layout == agent-wall > Terminal` takes the key before the terminal. A **Send Esc** button in the title row sends the key while the setting is off. With `agent-wall.escToTerminal` on, or for another terminal, the mod sends it on with `terminal.send_key`.
- **Status bar** (28 px): `workspace-status`, or a copy of the `status-row` of `main-dock`.

## How it behaves

- `wall.js` decides the cards and their order, `reader.js` when a screen is read, `tail.js` which lines show. They import nothing from Herdr: run `node --test agent-wall-app/tests/*.test.mjs`.
- **Needs you** is only the status `blocked`. See `docs/adr/0002-orthogonal-manual-agent-reminders.md` for the rule.
- **Tail**: `hc read <t> --lines 0`, without the empty lines at the end. The input box is cut for `claude-code` (2 rules with a `❯` line) and `codex` (the last `›` line), never for a blocked agent.
- **Images**: `withoutImages()` in `tail.js` puts `▣ Image` in place of the cells of the Kitty graphics protocol (`U+10EEEE` and marks) and their frame.
- **Quick Answers**: `prompts.js` reads the menu from the screen and returns null when anything is not as expected (then the card has no buttons). `answer.js` runs `hc get` and `hc read` again, compares the whole menu, and only then runs `hc keys`. See `docs/adr/0008-agent-wall-answers-from-the-screen.md`. When an update of an agent changes its menus, save the new screen in `tests/screens/` first.
- **Loose Questions**: `questions.js` (which agents, once for each turn, 2 at once) calls `engine/run.mjs` with the id of the session, never with its text. `engine/last.mjs` reads the last answer from the session file, `engine/find.mjs` asks Jev for separate question and action scores. Either score at or above 0.1, a failed check or an explicit request cue triggers the small model. The engine checks question quotes and action excerpts against the original answer. `engine/providers.js` is a copy of the file of `handoff` (a test compares them). For a session on another machine, `run.mjs` sends `last.mjs` to `hc exec -i --on <machine> node` through stdin, so no file goes there; the models run on this computer. See `docs/adr/0009-agent-wall-finds-loose-questions.md`.
- **Reply**: `reply.js` runs `hc send <t> -- <text>` with a timeout of 90 s, because `hc send` waits up to 60 s for a draft in the terminal. `hc send` itself refuses a blocked agent (exit code 9). A text area writes the new line of Enter before it reports `submit`: `withoutEnter()` takes it out.
- `waiting.js` is a copy of the file of `kanban`, and `tree.js` of `agent-cards`.
- **Card menu**: `command-ui.js`, `commands.js` and `reply.js` are the same files in `kanban` and `agent-cards` (a test compares them). Change them here, then copy them. `actions.js` holds the card actions of this mod only.
- **Shared state**: `agent-wall.lines` (`"6"`, `"12"`, `"20"`), `agent-wall.showIdle` (`false` hides them), `agent-wall.showHidden`, `agent-wall.query`, `agent-wall.questions` (`true` is on), `agent-wall.questionsWriter` (`"claude"`, `"codex"`), `agent-wall.questionsClosed`, `agent-wall.asked` (the wall counts, the bar shows); from other mods `herdr-mods.hiddenAgents`, `herdr-mods.disabled`, `kanban.waiting`, `kanban.waiting.dismissed`, `handoff.jev*`.
- **Commands**: `agent-wall.lines` (next value), `agent-wall.idle`, `agent-wall.hidden`, `agent-wall.questions` (on or off), `agent-wall.demo` (example cards for the preview image).
- With the mod off in PowerMods, the grid is empty and the bar keeps only the layout switch and the window buttons.
