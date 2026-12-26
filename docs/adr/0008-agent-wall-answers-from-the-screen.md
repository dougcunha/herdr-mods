# Answer a blocked agent from its screen text

Agent Wall reads the visible screen of a blocked agent (`hc read`), parses the options of the Prompt, and answers with a key press (`hc keys <terminal> <digit>`). The screen is the only source that is correct at each step: in a series of 2 questions, the status message of Claude Code still named the first question while the screen showed the second.

## Considered Options

- **Status message (`hc get`, `status.msg`):** Rejected as the source of the options. It is stale in a series, becomes only `permission prompt` for a long command, and Codex sends none. It still gives the `kind` (question or permission).
- **Transcript of the session:** Rejected as the source. Claude Code writes the structured questions before the answer, but not which question of the series is on the screen, and permission menus are not there.
- **Guess questions in the prose of a finished agent:** Rejected here, because it hides the real status, as in ADR 0002. ADR 0009 adds it later without a change of the status.
- **`hc send --force`:** Rejected. It pastes text into a menu.

## Consequences

- Each agent needs its own parser with saved screens as test data. An update of an agent can break it, so a screen that does not match exactly gives no buttons, only **Open terminal**.
- Before a key press, the mod reads the screen and the status again and cancels when the Prompt changed. The read and the key press are not atomic, so a very small risk stays.
- A permission request gets buttons only when the card shows the whole command.
