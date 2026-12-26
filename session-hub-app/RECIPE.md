# Session Hub

A list of the sessions of 4 coding agents on every Herdr machine, with search, marks, the conversation, and buttons to continue.

![Session Hub](preview.png)

## What you see

1 dialog of 1180 x 780 px, or the same content in a tab.

1. **Header.** An icon, the title, a wide search field, the number of sessions, refresh, close.
2. **Filters.** Chips: favorites, with handoff, 1 for each agent with its count, 1 for each machine, headless, the tags.
3. **List** (430 px). Rows in groups (date, folder or agent): the icon of the agent, the title, a star, the facts, the tokens, the age, the found text with the words in the accent color, tags.
4. **Details.** The title and the facts, a star, `Continue…` in the accent color, `Handoff…`, the name and the tags, then the conversation as markdown, 20 messages in a page.

## How it behaves

- The index shows at once. Then each machine is read at the same time, and the list is searched again after each one.
- `Continue…` asks for the place in the same area. A session that runs now asks first.
- A change of a mark shows at once.

## Built from

- `engine/` runs in Node: `scan.mjs` (what changed on 1 machine) and `readers.mjs` (a copy from `handoff`) go to every machine; `index.mjs` (SQLite with FTS5, and the marks) and `hub.mjs` (the commands) stay here.
- The mod: `engine.js`, `continue.js`, `settings.js`, `demo.js`, `main.js`, and copies: `core.js`, `accounts.js`, `places.js`, `ui.js`.

## Watch out

- The list of the known sessions is too long for a command line. It goes as a file.
- An agent whose store cannot be read did not delete its sessions: keep them.
- Keep the marks out of the index, so that the index can be made again.
- Remove the signs of FTS5 from the search text.
- `herdr-app check` does not draw the rows: look at the mod with real data.

## Done when

- `node --test session-hub-app/tests/` and `node tools/sync-handoff.mjs --check` pass.
- A word from the middle of an old conversation finds its session, and the conversation opens there.
- `Continue…` in a new space runs the resume command of the agent in the source folder.
