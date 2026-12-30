# Lens yagni-reuse — concept_01

## Findings

### The kit already has a Codex matcher inside the Core daemon, and the brief does not mention it
- Severity: Major
- Challenge: The proposal moves the Agent Resume matcher into the daemon "beside its probe route". That route already binds Codex terminals to session files: `powermods-core-app/mods/powermods-core/context-probe.mjs:260-388` reads 7 days of rollout headers, caches them, handles several terminals in one folder, and first takes the session file that the terminal process holds open (`context-probe.mjs:322-329`, Linux and macOS only). The same code runs on remote machines as a generated one-shot script (`agent-cards-app/mods/agent-cards/context-probe-script.js:1-2`). Agent Cards has one more matcher (`agent-cards-app/mods/agent-cards/context.js:416`), and Agent Resume has its own (`agent-resume-app/mods/agent-resume/codex.js:64-99`). As written, the daemon gets 2 Codex readers with different rules. The probe rule "latest write wins" (`context-probe.mjs:309-311`) can show a session that the registry refuses or gives to another terminal.
- Alternative or requirement: Name the probe as the base: one header reader and one remote transport, one candidate policy (owners and refusals from the registry) that both the probe and recovery use. Check whether the open-file step is evidence of class (b) on Linux and macOS; if it is, the confirmation is not needed there.

### The move of the scanner to the daemon is not needed to prove the hypothesis
- Severity: Major
- Challenge: The incident comes from claims that live only in one block (`agent-resume-app/mods/agent-resume/scanner.js:49,94-100`). The slice 01 registry, fed by the block, fixes that: it arbitrates between windows and survives restarts. BD-16 adds things the hypothesis does not use: a second host, a copy rule for the pure modules, a daemon that calls `hc` (no such call exists in `daemon-server.mjs`), and the unchecked A-02. The brief admits that the block keeps its own scan path for management off, so both paths stay forever. The restart still needs the block, so the main limit (a shown layout) stays. The stated benefit, one scan for 2 windows, is a current problem only for concurrent writes, and the registry already solves that.
- Alternative or requirement: Reopen BD-16. Keep one scanner in the block that reports to the registry through the Core client, and defer the daemon host until there is a measured need (discovery without the block). For registry off, keep the claims and refusals in `shared()`/`setShared()` in place of the in-memory `Map`: all windows see them and no second mechanism is necessary.

### The screen read has no consumer in this slice
- Severity: Major
- Challenge: BD-03 and BD-07 need a verified binding before transfer, stop and delete. These actions ship in slices 03 to 05 (`prd-01` PRD, "Problem and context" and "Out of scope"). In this slice a restart may use an inferred binding (BD-06), and with 2 or more candidates the person chooses. So `/status` typing, screen parsing and its guards are built for actions that do not exist yet, on an unchecked format (A-01). `codexDraft` (`agent-chat-app/mods/agent-chat/reply.js:82-96`) is tied to the Codex 0.180.0 footer and lives in another mod, so reuse also needs a copy or a move.
- Alternative or requirement: In this slice, supply class (c) only (candidate list and confirmation). Move BD-15 to slice 03, with its first consumer. At most, check A-01 now and record the result.

### Remote discovery starts from a current false match that needs a small fix first
- Severity: Major
- Challenge: The current matcher reads only the local Codex folder (`codex.js:33-55`, `home()`), but `main.js` gives it every live labeled Codex terminal, with no machine filter (`scanner.js:155`, `main.js:124-137` `matchCodex`), and `sameFolder` compares paths only (`codex.js:26-29`). A remote terminal with the same path as a local folder can get a local session ID. The brief says "Remote machines are not read" and does not say that they are matched against local files.
- Alternative or requirement: Require a machine key in candidates and terminals, and give remote terminals no local candidates. This alone removes the wrong writes on remote machines and can ship before BD-09. For BD-09, reuse the existing remote probe transport (previous finding), not a new `hc exec` path.

### The automatic `/new` inference keeps the rule that the incident used
- Severity: Major
- Challenge: BD-13 keeps "1 Codex terminal in the folder moves to the newer session" (`codex.js:87-95`). After a transfer and a closed terminal, the survivor is exactly that 1 terminal. The only new guard is the owner in the registry. A conversation that is closed, or that was started outside Herdr, has no owner, and the terminal moves to it. A restart can then resume it (BD-06). This conflicts with the draft goal "zero wrong bindings" and with the expected outcome "never writes or resumes a wrong session". The rule also needs BD-11 as its correction path.
- Alternative or requirement: Do not move a binding on an inferred `/new`. Keep the old ID, mark the terminal `unconfirmed` and offer the newer session as a candidate. If the owner keeps BD-13, state the accepted false match in the goal and limit the test claim to the listed scenarios.

### Candidate details already come from Session Hub
- Severity: Minor
- Challenge: A-03 plans a second bounded read for the first message. `session-hub-app/mods/session-hub/engine/scan.mjs:43-50,92` already lists Codex threads from `state_<n>.sqlite` and derives `first`, and `engine/readers.mjs:152-188` gets title, branch, folder and rollout path from the `threads` table. `readers.mjs:167-172` also filters injected text (`AGENTS.md`, environment context), which a naive "first user line" read would show as the message of the person.
- Alternative or requirement: Reuse the `threads` query and the `codexTyped` filter. Check whether the table has the first message before you design a file read. Read the whole file only if it does not.

### Command-line evidence exists, but it fails for `codex resume` with flags
- Severity: Minor
- Challenge: Both deliberate imports (BD-10) end as a command that names the ID, so Session Hub needs no new report: `sessionFromCommand` (`resume.js:126`) and `sessionFromArgv` (`context.js:372-381`) already read command lines. `sessionFromCommand` takes only the word after `resume` (`resume.js:131-132`; `context.js:353-356` does the same), and the kit itself types `codex resume {args} {id}` (`resume.js:20`). With flags, the word after `resume` is a flag and the ID is lost.
- Alternative or requirement: Use one parser that skips flags and their values, and test it with the commands that the kit types.

### `resume.state` has no reader outside Agent Resume in this slice
- Severity: Minor
- Challenge: BD-17 adds the label, but the 11 readers do not change. Readers that start actions, such as Agent Chat (`binding.js:8-9`) and Handoff (`source.js:23`), continue to treat an inferred ID as exact until slice 03. The label alone does not protect them.
- Alternative or requirement: State that the label is only the display state of the Agent Resume panel and a contract for slice 03, or add it with the first external reader.

End of report.
