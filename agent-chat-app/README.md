# Agent Chat

Switch between **Terminal** and **Chat** without restarting the running agent. Each agent keeps its original card, process, working folder and conversation.

![Agent Chat](preview-src.png)

## Where to find it

- **Main Dock** — Select an agent in Agent Cards. The switch above the active tab follows the focused terminal. Chat uses the whole tab area. Return to Terminal to see all splits.
- **Kanban** — Select a card to show the agent panel. The Terminals view has its own switch above the active tab.
- **Agent Wall** — Select a linked agent to open Chat in a dialog. Switch to Terminal in the title bar. Sub-agents open in a terminal dialog. Enable **Open agents in a side panel** in Agent Wall settings to use the panel instead.

In **PowerMods → Settings → Agent Chat**, choose the initial panel view for each provider. The default is Terminal. The mod remembers explicit choices for up to 100 terminal/session pairs. Agents waiting for input open in Terminal.

## Sending attachments

Choose **Attach**, drop files on the reply box, or paste an image or copied files with Ctrl+V (Cmd+V on macOS). Text takes priority when the clipboard also contains text. Linux image paste uses `wl-paste` or `xclip`. Review the thumbnails and file names, then remove any unwanted item with ×. Send up to eight regular files, 20 MiB each and 40 MiB total, with or without a message.

The composer snapshots files locally in `cache/agent-chat-files` under the app folder. Preparing attachments clears snapshots older than seven days. Sending to a running session uses `hc put` for each file and sends the destination paths in one message. The agent needs file access and a suitable tool to inspect each format. This does not inject native image blocks into the CLI.

Check the destination shown above the attachments before sending. Standalone chats use local snapshots or a temporary directory on their remote host. If transfer fails, review the queued files before retrying. Copies already transferred may remain on the destination.

## Images in the panel

Local sessions show Markdown images and embedded Codex and Claude Code user attachments inline. Click a preview to enlarge it with Image Viewer. Relative paths use the session working directory. The reader does not download web images or resolve paths from a remote agent on your computer.

PNG, JPEG, GIF and WebP previews are limited to 12 MiB and 25 megapixels each, with up to 12 attempts and 24 MiB per page. Local copies are stored in `cache/agent-chat` under the Herdr app folder. When staging previews, the reader removes older copies after seven days or when the cache exceeds 128 MiB.

## Reading and replying

The panel uses the terminal address and the `resume.agent` and `resume.session` labels provided by [Agent Resume](../agent-resume-app/README.md). It never picks a session by folder or starts a second agent. If the labels are missing, configure the relevant Agent Resume hook and use Terminal until the session is linked.

The reader supports Claude Code, Codex, Antigravity CLI and OpenCode. It requires Node.js 22.16 or newer on the local computer and the machine hosting the agent. Remote reads use `hc exec --on` with the existing Herdr connection. The reader runs from stdin without installing a service on the remote machine.

The conversation refreshes as the CLI records messages. Partial replies can appear late. Expand grouped tool calls for details. Earlier pages are available above the messages. Large messages and tool results are clipped in the panel. The original session files are unchanged.

Enter sends a reply to the selected terminal through `hc send`. Shift+Enter inserts a line break. Enter keeps the draft in place while the indicator on the left shows upload and delivery progress. A brief check mark confirms success. If you edit the draft during delivery, the new text stays in the editor. Drafts stay with the session while the panel is mounted. For Codex, Chat checks for a new matching message in the history or a new visible queue entry before clearing the editor. When the terminal still shows the exact new draft twice and the session and turn are unchanged, Chat can complete submission with Enter for an idle agent or Tab when a working agent explicitly shows **tab to queue message**. It never automatically pastes the text again. If delivery is uncertain, check Terminal before sending again. Interactive menus, approvals, interruption and other CLI controls remain in Terminal.

![Sending a message](preview-sending.png)

## Earlier standalone sessions

**Standalone chats in a tab** in the command palette opens the earlier standalone client in a layout that shows tabs. Those conversations have their own provider processes and history. They do not create cards on the boards. Their original local SQLite store stays in `data/agent-chat/chats.db`. The terminal view does not use that store.

## Development

Install `mod.json` before the rest of the mod. The layouts in Dock, Kanban and Agent Wall contain the switch and transcript blocks. `layouts.mjs` wraps existing terminal blocks without replacing other layout customizations. Check the installed mod with `herdr-app check`.

Run offline tests with `node --test agent-chat-app/tests/*.test.mjs`. The optional `tests/live.mjs` exercises only the standalone providers and sends two real prompts per named CLI.
