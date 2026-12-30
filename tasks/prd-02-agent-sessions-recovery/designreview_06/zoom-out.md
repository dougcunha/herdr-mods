# Goldfish zoom-out — designreview_06

Target: `tasks/prd-02-agent-sessions-recovery/prd.md`
Also read (cited or for reuse): `tasks/prd-01-agent-sessions-registry/prd.md`, `agent-resume-app/README.md`, `agent-resume-app/mods/agent-resume/{main.js,scanner.js,resume.js,codex.js,panel.js,kit.json,hooks/*}`, `session-hub-app/mods/session-hub/continue.js`, `SETUP-PROMPT.md` (agent hooks), `CONTEXT.md`.

## Findings

### Forget and "record once" have no place to live
- Severity: Major
- Scope: `prd.md#FR-09`, `#FR-12`, `#FR-11`, Table D scenario 12, Constraints ("every fact about a binding is in one place")
- Fact: FR-09 says Forget removes the labels of the binding and that the scanner never again takes an ID from the command of that terminal. FR-12 says the scanner records the command ID "once for a terminal". The only new label is the source marker. Today `forget` clears all labels (`resume.js:174-177`), so the terminal looks unlabeled and the scanner records it again with `sessionFromCommand` (`scanner.js:79-99`, `resume.js:185-189`). For a non-shell `argv`, and for a fresh shell terminal, this returns the same ID. In-memory state is lost on restart and is not seen by other windows or computers.
- Impact: An implementer either keeps the fact in memory (the ID comes back after an app restart or in another window, and US-03 and scenario 12 fail) or invents a persisted record that FR-11 and the Constraints do not allow. A terminal with all labels removed also has no card (`resume.js:96-98`), but Table C requires a "No ID" card after Forget.
- Recommendation: Say which facts survive Forget on the terminal itself (for example, the terminal stays recorded as an agent without an ID) and that "do not read the command again" is derived from that. State it as part of the label contract.

### The attempt mark cannot tell one scanner from another
- Severity: Major
- Scope: `prd.md#FR-06`, "Attempt mark" term
- Fact: FR-06 says the scanner "writes the attempt mark, reads it again, and types only if its own mark stands". The mark holds the shell pid (`resume.js:164-166`), so 2 scanners write the same value and each one reads "its own" mark. FR-06 then allows a double type only for writes "in the same instant".
- Impact: The rule as written gives no protection. Two windows without the registry both type the restart command, also when the writes are not simultaneous, if both read the labels before either write. An implementer follows a check that does nothing and reports the requirement as met. The sentence is also an algorithm, which belongs in the TechSpec.
- Recommendation: State the obligation only ("at most one restart command for each shell among the windows of one computer; known limit otherwise"), or drop the read-back and state the existing limit. Leave the mechanism to the TechSpec.

### Helper terminals are not excluded by the existing hooks
- Severity: Major
- Scope: `prd.md#FR-02`, Out of scope ("Terminals that an agent started as helpers"), Table D scenario 9
- Fact: FR-02 says a hook writes nothing "for a run that another agent started, as the hooks of Claude Code and Antigravity do today". The current hooks exclude only `agent_id` payloads and one-shot flags or words (`hooks/herdr-agent-resume.ps1:88-89,240-253`; `.sh:56,115,130`). No hook or plugin tests whether the terminal has a parent. Only the scanner skips parent terminals, and only when they are unlabeled (`scanner.js:84`). An interactive agent in a terminal made with `hc run` is therefore labeled today, and with this slice gets a source marker and is restarted.
- Impact: The implementer copies the current rules into the Codex hook and believes the obligation is met. Helper sessions become verified and restart after a reboot.
- Recommendation: Say whether helper terminals are in or out. If they are out, state it as a new obligation for all hooks and the plugin (or for the scanner), add a scenario to Table D, and remove "as ... do today". The README sentence "Sub-agents (terminals that an agent started with hc run) are not recorded" also needs correction.

### "Agents without a hook" and the Codex exception are leftovers of the inference
- Severity: Major
- Scope: `prd.md#FR-15`, `#OBJ-02`, User experience (hint of the setting)
- Fact: After this slice all 4 providers have a hook, and the automatic "last session" command is gone. The setting then only decides whether a terminal whose hook did not report gets a card with a manual Resume. FR-15 keeps it and also keeps the special case that records Codex when the setting is off (`scanner.js:85`). That case existed so that the folder match had labels to fill, and FR-19 removes the match. With the setting off, a Claude Code, Antigravity or OpenCode terminal whose hook did not report gets no card.
- Impact: The kit keeps a setting and a provider branch with no remaining reason, and OBJ-02 ("every terminal that ... has no verified binding shows one cause") is false when the setting is off.
- Recommendation: Remove the setting with "Auto resume the last session" and record every agent terminal the same way for all providers. If the owner wants to keep it, give the reason, drop the Codex exception or justify it, and limit OBJ-02 to match.

### OBJ-01 promises more than the known gap allows
- Severity: Minor
- Scope: `prd.md#OBJ-01`, Problem ("a wrong ID is not"), Table A known gap, Table D scenario 6
- Fact: OBJ-01 says Agent Resume "never shows a wrong session as verified". Scenario 6 and the known gap accept that, between a new conversation and its first prompt, the card shows the earlier conversation as verified and a reboot restarts it.
- Impact: A reader or a tester can reject scenario 6 as a violation of OBJ-01, or assume that the gap is closed.
- Recommendation: Qualify OBJ-01 and the slice rule: a verified binding is the last conversation that the hook reported from that terminal.

### A failed restart is hidden by earlier rows of Table C
- Severity: Minor
- Scope: `prd.md#Table C`
- Fact: "When 2 rows fit, the first one wins". The row "The restart command was typed and the agent did not start" is after the rows for hold or Auto resume off, unconfirmed binding and no ID. These are the only cases in which the person uses Resume by hand.
- Impact: After a manual Resume that fails on such a terminal, the card keeps the old text ("Resume on the card") and never says that the command failed.
- Recommendation: Put the failed-restart row before the hold, unconfirmed and no-ID rows.

### Design detail in the PRD
- Severity: Minor
- Scope: `prd.md#Terms` (label names, attempt mark), `#FR-02` (session file read), `#FR-06`, Constraints (source marker as contract), PRD acceptance gate
- Fact: The requirements and Tables A and B are written in terms of labels, the read-back sequence and provider files, while the gate marks "Implementation details remain in the TechSpec" as done.
- Impact: The TechSpec has no freedom on the storage of the evidence, including where the data for Forget goes (first finding).
- Recommendation: Keep in the PRD only what other slices and mods consume (the labels as the compatibility contract), and move mechanisms to the TechSpec.

End of report.
