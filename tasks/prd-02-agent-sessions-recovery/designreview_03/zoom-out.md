# Goldfish zoom-out — designreview_03

Target: `tasks/prd-02-agent-sessions-recovery/prd.md`. Cited and read: `tasks/prd-01-agent-sessions-registry/prd.md`, `CONTEXT.md`, `AGENTS.md`, `agent-resume-app/README.md` and `mods/agent-resume/` (main.js, scanner.js, codex.js, resume.js), `powermods-core-app/README.md`, `mods/powermods-core/context-probe.mjs` and `daemon.js`, `session-hub-app/mods/session-hub/engine/readers.mjs` and `continue.js`, `agent-chat-app/HANDOFF.md`, `mods/agent-chat/reply.js`.

## Findings

### A provider-side fix for the Codex root cause is neither assessed nor discarded
- Severity: Major
- Scope: `prd.md#Problem and context` (provider table), `#Discarded alternatives`, `#Assumptions and sources`
- Fact: The only weak binding with an incident is Codex. The PRD treats it as fixed ("An inference. The session file has no terminal or process field") and builds candidates, claimants, refusals, claim memory, a screen read and a choice view around it. It does not say why Codex has no hook. `agent-resume-app/README.md` (How it works) says why: hooks run in the shared managed daemon, so they get the environment of the wrong terminal. The installed Codex 0.180.0 lists a stable feature flag `daemon_auto_start` (`codex features list`), and the CLI takes `--disable <FEATURE>`. Not verified: whether Codex with that daemon off runs its hooks inside the terminal. No discarded alternative and no assumption covers it.
- Impact: If a per-terminal hook is possible, Codex gets class (b) like the other three providers, and most of FR-03, FR-04, FR-08 and the claim memory serve only the leftover cases. The TechSpec would build the inference machinery without having checked this.
- Recommendation: State the reason why Codex has no hook. Add an assumption next to A1, to validate before the TechSpec (does Codex without the managed daemon report `HC_TERMINAL_ID` from a hook), or a discarded alternative with the reason.

### Two scanner hosts cost much more than the benefit that the PRD states
- Severity: Major
- Scope: `prd.md` FR-15, FR-14, OBJ-03, `#Constraints and dependencies` (owner decisions), `#Discarded alternatives` ("one scanner in the Agent Resume block")
- Fact: With session management on, the scanner runs in the Core daemon. With it off, or without Node.js 22 or the Core block, it runs in the Agent Resume block. This requires a host-selection handshake, version skew rules (NFR-02), a new channel for settings and the on/off state, persisted first-seen times, a new "daemon not available" state where recovery stops (accepted cost in OBJ-03), and scanner health UI (FR-17). The stated reason against one block scanner is that discovery stops when no shown layout has the block. The daemon has the same kind of limit: it runs only while a shown layout has the Core block (`#Terms used below`; `powermods-core-app/README.md`, Local helper daemon: it exits 10 s after the last release). The Agent Resume block still types every restart (FR-15). Today the daemon only serves context probes.
- Impact: The team builds and tests the recovery rules in two runtimes and the switching between them. The root problem (a wrong inferred ID) does not depend on where the scanner runs. What remains as benefit is one scanner across windows.
- Recommendation: State the concrete failure that only a daemon host solves and that a shared claim or a writer lease for the block scanner cannot solve. If there is none, keep one scanner in the Agent Resume block that asks the registry for owners and grants. If the owner keeps the decision, record that benefit, because the reason given now does not separate the two options.

### Without the registry, the PRD builds a second ownership store that slice 01 rejected
- Severity: Major
- Scope: `prd.md` FR-14, FR-13
- Fact: FR-14 asks for a claim memory that all windows share, survives restarts, keeps an ID for 30 days, feeds the registry import when session management turns on, and takes the registry owners when it turns off. Refusals and waiting states are also kept in labels "in both modes". `tasks/prd-01-agent-sessions-registry/prd.md#Discarded alternatives` rejects "Make the claim memory of Agent Resume durable" because each store sees only its own side. The same PRD says that with management off, Agent Resume works "as they do without a registry". Today the claim memory is in-process with a 2-day life (`agent-resume-app/mods/agent-resume/scanner.js`, `codexClaims`).
- Impact: Two ownership stores with synchronization in both directions, plus import accounting and migration tests for each direction, for a mode that the default setting does not use.
- Recommendation: Either reduce the no-registry mode to the safe rule that already exists in the PRD (do not infer when in doubt, wait and ask) and keep the claim memory as it is, or state which obligation needs the durable two-way copy and why slice 01's rejection does not apply.

### An ID in the process command stays verified evidence after the conversation changes
- Severity: Major
- Scope: `prd.md` FR-01, FR-09, FR-16
- Fact: FR-01 makes an ID in the command of the agent process class (c), and FR-16 lets "a command that names an ID" end "needs a choice". The command of a process does not change after `/new`, `/clear` or `/resume`. The repository already records this: `powermods-core-app/mods/powermods-core/context-probe.mjs` (Codex section) says an ID from argv "is only a hint" because the terminal moves to another session in the same process. FR-01 excludes only commands that Agent Resume typed from an inference. It does not say when a command stops counting.
- Impact: An implementer can re-apply the old ID at each scan: it overrides a move to a newer session (FR-04), or returns a binding that the person removed with `Not this session`, as verified. That is the wrong-ID case that OBJ-01 forbids.
- Recommendation: State that the ID of a command is evidence once, for the first conversation of that process. It never overrides a refusal, a later choice, a later hook or screen report, or a newer session that FR-04 detects. Add the case to the OBJ-01 matrix.

### The PRD fixes implementation detail while its gate says it does not
- Severity: Minor
- Scope: `prd.md` FR-07, FR-14, FR-15, FR-17, `#Constraints and dependencies`, `#PRD acceptance gate`
- Fact: The requirements set storage in terminal labels for refusals and waiting states, the field list and caps of the journal (shell pid, host and version, 2,000 entries, 30 days), which process runs the scanner and which types commands, and "one contract" through which later slices open the choice view. The gate says "Implementation details remain in the TechSpec".
- Impact: The TechSpec cannot choose a simpler storage or host without a PRD change. The "one contract" clause asks for an interface with no consumer in this slice.
- Recommendation: Keep the observable behavior (what survives, what the person can read, how long) and move the storage, the record fields, the host and the reuse contract to the TechSpec.

End of report.
