# Goldfish zoom-out — designreview_01

Target: `tasks/prd-02-agent-sessions-recovery/prd.md` (with the cited `tasks/prd-01-agent-sessions-registry/prd.md`, `CONTEXT.md`, and the code that the PRD cites)

## Findings

### One candidate does not mean one possible terminal
- Severity: Blocker
- Scope: `prd.md#FR-04`, `#FR-06`, `#OBJ-01`
- Fact: FR-04 says "With exactly 1 candidate, the scanner binds it as unconfirmed". It has no condition on how many unbound Codex terminals in the folder can claim that candidate. FR-06 then restarts such a binding automatically. The current matcher has this guard for agents that ran before the mod (`unknown.length !== 1 || possible.length !== 1`, `agent-resume-app/mods/agent-resume/codex.js:78-85`).
- Impact: 2 Codex terminals in one folder, both unbound, one first prompt: one session file exists, and each terminal has exactly 1 candidate. The scanner can give it to the terminal that did not write it, and a reboot restarts it there. This is the root failure of the problem statement, and it breaks "a wrong ID is not acceptable".
- Recommendation: Infer only when there is exactly 1 candidate and exactly 1 terminal that can claim it. In all other cases the terminals wait. Add this scenario (2 unbound terminals, 1 session file, both start orders) to OBJ-01.

### Moving the scanner into the Core daemon is not justified by the problem
- Severity: Major
- Scope: `prd.md#FR-15`, `#Constraints and dependencies` (lines 105-106)
- Fact: The root cause in "Problem and context" is inference without durable, shared ownership. The registry of slice 01 supplies that ownership and arbitrates competing clients. FR-15 also moves the scanner to the daemon when session management is on. That adds settings mirroring, a host handshake, a second home for the first-seen time, a version matrix (NFR-02) and a panel-to-daemon status channel. The scanner stays in the block when management is off, so there are 2 hosts to build and test. The text records this as an owner decision, gives no requirement that needs it, and "Discarded alternatives" has no row for "the scanner stays in the block and reports to the registry". The daemon today serves context probes and exits 90 s after the last Core block heartbeat (`powermods-core-app/README.md:101`), so it does not run more often than a block does. It also has no `shared()` or `notify`, which the Agent Resume scanner uses now (`agent-resume-app/mods/agent-resume/main.js:110-117`).
- Impact: The slice carries a distributed-host design, and Agent Resume rules move into another mod, without an obligation that fails when the scanner stays where it is.
- Recommendation: State the outcome that the block scanner plus registry arbitration cannot meet (and who shows the restart notification from the daemon). If there is none, remove the host move from this slice and keep one scanner that reports to the registry.

### Recovery stops when the Core daemon or block is absent, against OBJ-03
- Severity: Major
- Scope: `prd.md#FR-06`, `#FR-15`, `#OBJ-03`
- Fact: Session management is on by default after an upgrade (`prd-01...#Problem and context`). The daemon needs Node.js 22+ (`powermods-core-app/mods/powermods-core/daemon.js:225-229`) and starts only while the shown layout has the Core status block (`powermods-core-app/README.md:22,97`). FR-06 says that with the daemon on but not available there is no inference and no automatic restart. FR-15 puts the only scanner there. Today Agent Resume needs neither Node.js 22 nor the Core block (`agent-resume-app/README.md`, "What the mod runs and reads").
- Impact: A person without Node.js 22, or with a custom layout that has only the Agent Resume block, loses automatic restart at the upgrade, including for hook-verified sessions. OBJ-03 says that nothing gets worse.
- Recommendation: State the behavior for "management on, no Node.js 22" and "management on, no Core block". Either fall back to the block scanner, or keep management off there, or list the regression as accepted.

### `resume.hold` gets a second meaning that overwrites the first
- Severity: Major
- Scope: `prd.md#FR-05`, `#FR-09`, `#FR-14`
- Fact: FR-05 writes the waiting state in `resume.hold`. That label already holds the name of a limiting flag that could not be kept (`agent-resume-app/mods/agent-resume/resume.js:9`, `hooks/herdr-agent-resume.ps1:8,255`). The panel prints it as "no auto resume: <value> could not be kept" (`panel.js:224-225`). The hooks and `recordWithoutHook` overwrite or clear it (`resume.js:188`).
- Impact: A choice that ends the waiting state can clear the flag hold, and the next reboot restarts the agent without a restriction that it had. A hook event can clear a waiting state. A rolled-back panel shows a wrong text.
- Recommendation: Say how the 2 causes coexist in the label (or use 2 labels, with the old one only as the block for old versions), which events can clear each cause, and that a choice never clears a flag hold.

### The previous version cannot obey refusals kept in labels
- Severity: Major
- Scope: `prd.md#FR-14`, `#NFR-02`
- Fact: FR-14 says that after a rollback the refused ID kept in a label stops this path from picking the refused session again. The previous matcher takes no refusal input (`agent-resume-app/mods/agent-resume/codex.js:64-72`), and it cannot read a label that did not exist when it was written.
- Impact: The criterion cannot be met. After a rollback, an empty `resume.session` of a live Codex terminal can get the refused ID again, and the panel Resume button can type it.
- Recommendation: Limit the rollback guarantee to "no automatic restart" (the hold), or say which old behavior enforces the refusal.

### The slice depends on registry content that slice 01 does not define
- Severity: Major
- Scope: `prd.md#FR-03`, `#FR-05`, `#FR-09`, `#FR-17`, `#NFR-03`, `#Constraints and dependencies` (line 104)
- Fact: The PRD says it depends on the registry PRD for "the journal limits" and asks the registry for refusals and candidates ("the registry has no candidate, owner or refusal for that terminal"). The slice 01 PRD defines no journal, no journal limits, no refusal record and no candidate record. Its diagnostics NFR-03 excludes provider IDs and paths. FR-17 wants a journal with old ID, new ID, candidate IDs, terminal and machine.
- Impact: The implementer of slice 01 does not build these records, or slice 02 makes a second store beside the registry diagnostics with a different privacy rule.
- Recommendation: Name the owner of the refusal record and of the journal. Add them to slice 01 or define them here with their limits. State how FR-17 agrees with the slice 01 privacy rule.

### The `/status` screen read adds a second path for a one-step choice
- Severity: Major
- Scope: `prd.md#FR-08`, `#Assumptions and sources` (A1)
- Fact: FR-07 already settles the choice in one view with the first message of each candidate, which meets OBJ-02 ("one confirmation or one screen read"). FR-08 also sends keys to the agent of the person, parses the screen, detects an empty composer, and adds a progress state, Cancel, a time limit, outcome codes and version records. It depends on an unvalidated assumption, and the PRD says the existing draft detector does not tell an empty composer apart. No metric or incident shows that the FR-07 view is not enough.
- Impact: A fragile path that depends on the Codex version is built to save the reading of a candidate list, and it types into a live session.
- Recommendation: Remove FR-08 from this slice, or state the case that FR-07 cannot settle and the evidence for it.

### "One reader and one policy" reaches outside the stated scope
- Severity: Major
- Scope: `prd.md#Constraints and dependencies` (lines 107-108), `#Problem and context` (line 21)
- Fact: The PRD says no other mod changes. (a) The context probe also ships inside Agent Cards, generated from the Core source (`agent-cards-app/mods/agent-cards/context-probe-script.js:1-2`, used when the daemon is not used, for example on remote machines). A new candidate policy changes that file too. (b) The Session Hub reader that line 108 reuses reads the whole rollout file (`session-hub-app/mods/session-hub/engine/readers.mjs:35-42,195`), against the bounded read of NFR-01. Session Hub is also optional.
- Impact: Either the meter keeps the old policy on the fallback path, or Agent Cards changes without a plan. Reuse of `readCodex` gives unbounded reads in the process that must keep the probe and heartbeat deadlines.
- Recommendation: Add the Agent Cards probe copy to the scope (or say that the rule applies only to the daemon probe). Say that only the title, branch and text filter rules are reused, that the NFR-01 read limit applies, and what shows when Session Hub is not installed.

### `resume.state` serves no reader that needs it in this slice
- Severity: Minor
- Scope: `prd.md#FR-10`
- Fact: Only the Agent Resume panel reads `resume.state`. The other readers change in slice 03. FR-02 already adds a source marker, and FR-14 adds refusal labels.
- Impact: One more label to write, clear and keep consistent for a later consumer.
- Recommendation: State why the panel cannot take the state from the source marker and the registry, or move the label to slice 03.

### Implementation detail in the PRD
- Severity: Minor
- Scope: `prd.md#FR-05`, `#FR-08`, `#FR-10`, `#FR-15`, `#NFR-01`, `#Constraints and dependencies`
- Fact: The text fixes label names and encodings (`resume.hold`, `resume.state` "in one value"), the provider command `/status`, the host process, file header reads with a per-file cache, and reuse of a named reader. The acceptance gate says that implementation details remain in the TechSpec.
- Impact: The TechSpec cannot change a mechanism (for example the overloaded `resume.hold`) without a PRD change.
- Recommendation: State the behavior (an old version does not restart a waiting terminal; readers can tell the trust of an ID; one scanner at a time) and leave names and hosts to the TechSpec. Keep only compatibility contracts that already exist.

End of report.
