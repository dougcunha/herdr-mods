# Plan: the `agent-wall` mod and layout

Status: design agreed in the grilling session of 2026-12-26 (4 rounds), and
the answer mechanism tested with a prototype on the same day. Phase 1 written
on 2026-12-26 (setup version 259). Phase 2 written on the same day
(setup version 260). Phase 3 written on the same day (setup version 261).

## Goal

Show all agents at once, with the last lines of each terminal, so that the
person sees in one look which agents wait for an answer, and can answer simple
menus without opening the terminal.

The terms (Tail, Needs You, Prompt, Quick Answer, Reply) are in `CONTEXT.md`.
The reason for reading the screen is in
`docs/adr/0008-agent-wall-answers-from-the-screen.md`.

## Names

- Mod: `agent-wall`. App folder: `agent-wall-app`. Layout: `agent-wall.json`.
  Title: "Agent Wall".
- Shared keys of its own start with `agent-wall.`.

## Decisions

| Topic | Decision |
| --- | --- |
| Place | A new mod and a new layout. The `kanban` mod does not change. |
| Bar | Its own small bar: count of agents that need you, search, lines for each card, show or hide idle, **Hidden** chip, New agent, layout switch, Settings, window buttons. No file or Git panels. |
| Order | One grid: needs you, done, working, waiting, idle. The order inside a status is stable, so cards do not jump. |
| Tail | Plain text, no colors. 6, 12 or 20 lines (default 12), one value for all cards. Long lines wrap. |
| Idle | Compact cards (2 lines, no Tail) at the end, with a button to expand. |
| Hide | An eye button on each card uses the list `herdr-mods.hiddenAgents`, shared with `agent-cards` and `kanban`. The bar also has one switch for all idle agents, only for this layout. |
| Sub-agents (`hc run`) | A line with the status in the card of the parent. A blocked one gets its own card while it is blocked. |
| Needs you | Only the status `blocked`. |
| Quick Answers | Claude Code and Codex. One single-choice Prompt at a time; a series moves on after each answer. |
| No Quick Answer | Multiple choice, "Type something else", a command that does not fit, an other agent, or a screen that the parser does not know: only **Open terminal**. |
| Loose Questions | Off by default. Jev filters, a small model lists the questions with options. Only while the layout shows, also for agents on other machines. 1 question sends on a click, more go in one message. The status does not change. |
| Reply | A text field on done, idle and working agents. Never on a blocked agent, never with `--force`. |
| Click on a card | Opens the real terminal in a dialog over the grid, with a title bar and a close button (Esc goes to the agent). The keyboard is in the terminal at once. |
| Other machines | Included, read less often. When the machine is gone, the card keeps the last Tail with a notice. |
| Waiting, pins | Same rules and state as `kanban`. |

Assumed, and accepted with the summary: read local agents every 1 s while
working or blocked, and others when their status changes; remote agents every
5 s; no reads while the layout is not on the screen; no sounds or
notifications of its own.

## Facts from the prototype

Tested on Linux with Claude Code 2.1.358 and Codex 0.180.0 in terminals of
200 x 120.

- `hc read <terminal>` took about 5 ms on this computer. The text has no
  colors. For a blocked agent it returns only the visible screen.
- A blocked agent reports `status.kind`: `question` or `permission`.
- `status.msg` of Claude Code: `answer: Which color? (Red · Green · Blue)` or
  `approve Bash: <command>`. It stayed on the first question during a series,
  and was only `permission prompt` for a long command. Codex sent no `msg`.
- A digit chooses and confirms at once, without Enter, in the questions and
  permission menus of Claude Code and the permission menu of Codex.
- After a series, Claude Code shows one more menu: `1. Submit answers`,
  `2. Cancel`. The card must show it as a Prompt too.
- The folder trust menu of Claude Code has no numbers and starts on
  "No, exit". It needs arrow keys and Enter: version 1 gives **Open terminal**.
- A multiple-choice menu shows `[ ]` before each label.
- Claude Code marks a long command with `│` at the left of each line, and
  showed all of a command of about 1,800 characters.
- The options for a permission can be permanent ("always allow",
  "don't ask again", "switch to auto mode"). The buttons must show the full
  label, so that the person does not choose one of these by mistake.
- `hc send` to a blocked agent fails with exit code 9.
- `hc send` from a terminal of an agent adds an `<hc from="…">` tag to the
  text.

## Not tested yet

- Small terminals: a menu that is taller than the screen, wrapped labels.
- Read time for agents on other machines (this computer has none now).
- Other Prompts of Codex and the plan approval of Claude Code.
- Windows.
- Cards of agents on other machines, with a real one.
- A click on a permission request or a Codex menu in the app. A click on a
  question and on a series of questions of Claude Code works (tested on Linux).

## Facts from phase 1

- A terminal in a window (`openOverlay` with a `layout`) does not take the
  keyboard when it opens, and `pane.focus {terminal}` picks the pane in the
  tab. The same layout with `kind: "dialog"` does take it, so the card opens a
  dialog.
- `agents()` gives no `kind` of a block (question or permission). Phase 2
  needs `hc get` for it.
- A Tail of 6 lines can cut the question off a menu. Phase 2 shows the
  question apart from the Tail.

## Facts from phase 2

- In a terminal of 80 x 16, the menu loses its top and Claude Code shows
  `↑ 2 more lines`. The card must not offer buttons then.
- A command can hold text that looks like a menu. Claude Code draws its own
  rules from the first column and indents all other text. Codex indents a
  command as much as its own title, so 2 titles on the screen mean no buttons.
- The edit menu of Codex shows only the file, not the change: no buttons.
- The approval of a plan has another frame (`▔`) and an option that wants text:
  no buttons.

## Facts from phase 3

- `hc send` from the app adds no `<hc from>` tag: the app has no
  `HC_TERMINAL_ID` in its environment.
- A clickable card with a clickable row in it opened both, although the row
  stopped the click. So the card itself has no click: the header and the Tail
  have one each.
- `hc send` with an empty text still presses Enter, so the field refuses it.
- A program can report a status with `ESC ] 7501 ; state=idle:app=<name> ESC \`.
  A script that prints it and runs `cat` is a safe agent for tests.

## Facts from phase 4

Tested with the 17 last answers of one session (in Portuguese), and with 5
made-up answers in English.

- Jev (`jev-1.16`) answered in 0.3 to 0.7 s. The 11 clear requests got 0.98 or
  more, 4 answers without a question got 0.04 or less, and 2 were between. The
  question "is something pending?" got 0.98 or more for all answers: useless.
- 2 of the 11 requests had no "?" at all.
- Haiku took 2 to 6 s, and 13 s for a list of 5 questions, at about 0.0006 USD
  for each answer. Luna took 3 to 5 s with the made-up answers.
- When the model also wrote the message for the agent, it added words that the
  person did not say ("I want to review the documents first"). So the mod sends
  only the question and the label that the card shows.

Answers to 1 question, to 4 questions in one message, and **Edit in Reply** work
with a real Claude Code agent (Linux). Not tested yet: **Dismiss**, Codex from
the card, Luna with real answers, Windows, and a real agent on another machine
(version 267 reads it through `hc exec -i --on <machine> node`; tested with a
stand-in for `hc`, and with the real `hc exec -i` on this computer).

## Facts about images

- Tested with herdr-core 0.1.23: a view that attaches before a program draws an
  image gets the image data. A view that attaches later gets only the
  placeholder cells (`U+10EEEE`), so the terminal dialog shows empty boxes. The
  new size of the dialog does not make Claude Code send the image again. A mod
  cannot solve this: the core must send the images to a new view.

## Phases

1. **Overview:** layout, bar, grid, Tail, idle cards, hide, sub-agents,
   terminal window, remote agents.
2. **Quick Answers:** a parser for each agent as a pure module, with tests on
   saved screens; the second read before the key press; the permission rule.
3. **Reply** on done, idle and working agents.
4. **Loose Questions** in the last answer of finished agents (setup version 265).

Each phase follows `AGENTS.md`: `kitOff()`, `kit.json`, the icon in
`mods-hub/icons.js`, `preview.png`, the setup version with
`whats-new/<N>.md`, and the installed copy.
