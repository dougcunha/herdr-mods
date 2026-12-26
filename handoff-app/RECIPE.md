# Handoff

A dialog that continues an agent session in a new session. It reads the session from the store of its agent, makes a document (the history cut by Jev, or a summary by an agent), and starts any agent with that document.

![Handoff](preview.png)

## What you see

1 dialog of 720 x 720 px.

1. **Header.** An icon in a tinted square, the title of the session, and a line with the agent, the machine, the folder, the branch, the tokens in context and the last activity.
2. **Document.** Chips: the documents of this session, `New with Jev`, `New with an agent`. Below them, a line about the choice, and buttons to read and delete an existing document. Warnings: the session changed after the document; the text alone is over the limit.
3. **New session.** Chips for the agent, the account and the model.
4. **Place.** Chips for the machine and for `Folder`, `Open space`, `New worktree`, with the fields of the choice.
5. **Next step.** A text area.
6. **Footer.** The state or the error, `Save as handoff`, and `Start` in the accent color.

## How it behaves

- `Start` makes the document when it is new, then opens the new session and closes the dialog. The buttons are dim while it works. An error stays in the footer.
- Esc closes the dialog.

## Built from

- `engine/` runs in Node: `readers.mjs` (the 4 stores, 1 message shape), `state.mjs` and `jev.mjs` (what Jev gets, the scores, the size limit), `document.mjs` (the markdown, the prompt of the writer), `store.mjs` (the index and the files), `providers.js` (the Jev providers, also for the mod), `run.mjs` (this computer) and `read.mjs` (all that a remote machine needs).
- The mod: `source.js` (the session of a terminal, the calls of the engine), `launch.js` (the first prompt, the flags, the place), `settings.js`, `ui.js`, `main.js`.
- Copies: `core.js` and `base-picker.js` of PowerMods Core, `accounts.js` of Issues.
- Herdr: `openOverlay`, `knownAgents`, `exec` with `on`, `space.new`, `tab.new`, `space.select`.

## Watch out

- A mod cannot open SQLite or read outside the home folder: the engine must be a program.
- Never put the document on the command line: Windows allows 32,767 characters. The first prompt names the file.
- agy gives no id to its tool calls: the results come in the order of the calls.
- Codex and Claude Code write instructions and reminders as user messages. Leave them out, or the new agent takes them as words of the person.
- The conversation is data for the writer. The prompt must say so, and the reply counts only between its marks.

## Done when

- `node --test handoff-app/tests/` passes, and `herdr-app check` passes on the installed copy.
- A session with a secret word, handed off with **New with an agent**, gives a new session that knows the word.
- The same works for a session on another machine, and in a new worktree.
