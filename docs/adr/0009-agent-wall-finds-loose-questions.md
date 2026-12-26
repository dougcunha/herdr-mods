# Find questions in the last answer with Jev and a small model

Agents often end a turn with a question in the middle of a long answer. Agent Wall reads the last answer of a finished agent from its session file, asks Jev if it holds a question, and lets a small model (Haiku or Luna) list the questions with their options. The card shows them as buttons. This changes the decision of ADR 0008 not to guess questions in prose; the status of the agent stays `done` or `idle`, as ADR 0002 asks.

## Considered Options

- **Only the model:** It works, and is the fallback without Jev. With Jev, the answers without a question cost no run of the model.
- **Only Jev:** Rejected. It gives a score, not the options.
- **A search for "?":** Rejected. 2 of 11 requests in the test had none.
- **The screen as the source:** Rejected. It can hold only the end of the answer. The session file has all of it, and an id for each answer.
- **The model writes the message for the agent:** Rejected. In the test, it added words that the person did not say.

## Consequences

- The last answer leaves the computer, to the Jev provider and to the account of the model. So the feature is off by default, and runs only while the layout shows.
- The agent gets the question and the label exactly as the card shows them, and a question stays only when its quote is in the answer.
- Before it sends, the mod compares the id of the last answer and the status again. A guess can still be wrong or incomplete, so the last lines stay on the card, with Dismiss and Edit in Reply.
- For an agent on another machine, Node there reads the session file and the answer comes to this computer, where Jev and the model run. So only this computer needs the Jev key and the account of the model.
- It needs Node.js and the session label of Agent Resume, and the format of the session files of Claude Code and Codex. When one is missing, the card is as before.
