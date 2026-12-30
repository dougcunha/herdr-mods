# Goldfish zoom-out — designreview_02

Target: `tasks/prd-02-agent-sessions-recovery/prd.md` (also read: `tasks/prd-01-agent-sessions-registry/prd.md`, `AGENTS.md`, `CONTEXT.md`, `agent-resume-app/`, `powermods-core-app/`, `session-hub-app/mods/session-hub/engine/readers.mjs`)

## Findings

### Daemon host makes recovery depend on Core and Node on upgrade
- Severity: Major
- Scope: `prd.md#OBJ-03`, `#FR-06`, `#FR-14`, `#FR-15`, line 106, line 137
- Fact: With session management on, the scanner runs only in the Core daemon. The daemon needs a shown Core block and Node.js 22. Without them there is no inference and no automatic restart, also for class (a) and (b) bindings. The registry PRD turns session management on by default after an upgrade (`prd-01.../prd.md` line 11). Today Node is optional for Agent Resume (`agent-resume-app/README.md`, "What the mod runs and reads"; `agent-resume-app/mods/agent-resume/headers.js`, "Node is optional"). The root cause stated in the problem section is an inference with no durable ownership knowledge. The process that runs the inference does not change that. The same scanner must already exist in the Resume block for FR-14, and the Resume block still types every restart.
- Impact: An existing user with no Node 22 or no Core block loses automatic restart after the upgrade, while US-05 promises a safe upgrade. The team builds and tests 2 hosts, a writer handshake, a settings relay, first-seen persistence, a banner for each missing prerequisite and mixed-version cases (NFR-02).
- Recommendation: Take the simpler design to the owner again: one scanner in the Resume block in both modes, which asks the registry for owners and uses a shared lease for one writer. If the owner keeps the daemon, say what an upgraded user without the prerequisites gets (for example, fall back to the block host, or session management stays off), and name the failure of the root problem that only the daemon host prevents.

### Refusals and waiting states have 2 stores with no move between them
- Severity: Major
- Scope: `prd.md#FR-13`, `#FR-14`, `#FR-17`, line 107
- Fact: With session management off, refusals and waiting states are in labels. With it on, refusals are in the registry store. FR-13 imports only existing labels as conversation inputs. No requirement says what happens to refusals, waiting states or claim memory when the setting changes, in either direction.
- Impact: A person refuses a session, then turns session management on or off. The inference can bind the refused session again. This breaks FR-09 and OBJ-01.
- Recommendation: Keep refusals in one place for both modes, or require the transfer of refusals and waiting states at each change of the setting, with an OBJ-01 scenario for it.

### Waiting state on the existing hold conflicts with installed hooks
- Severity: Major
- Scope: `prd.md#FR-02`, `#FR-05`, `#FR-14`, `#NFR-02`
- Fact: FR-05 says the waiting state uses the hold that earlier versions obey, and that a hook event never removes a waiting state. The installed hooks overwrite that label on each event: `agent-resume-app/mods/agent-resume/hooks/herdr-agent-resume.ps1:255` writes `resume.hold=$($kept.hold)` and `hooks/opencode-tui.js:88` writes `resume.hold=`. FR-02 requires that an older installed hook keeps working.
- Impact: With an old hook, a hook event removes the waiting state. An implementer who trusts FR-05 lets a refused or ambiguous terminal restart, also after a rollback.
- Recommendation: Say which events end a waiting state (a class (b) report of an ID is a natural one), and how the state survives an old hook. Leave the label that carries it to the TechSpec.

### `/status` screen read adds a second choice path on an unproven premise
- Severity: Major
- Scope: `prd.md#FR-08`, `#A1`, `#NFR-04`, line 138
- Fact: FR-07 and FR-09 already give class (c) evidence, which the registry accepts as verified. FR-08 adds keys sent into the agent of the person, draft detection, a progress state with cancel and time limit, outcome codes by Codex version and a fallback to FR-07. A1 is not validated, and the text says the existing draft detector returns the placeholder for an empty composer. No outcome or metric depends on FR-08, and no evidence shows that people pick the wrong candidate.
- Impact: The team builds a fragile path tied to the Codex screen layout. Each Codex update can break it, and a wrong detection types into a draft.
- Recommendation: Defer FR-08 to a later slice, to be opened if manual choice proves error-prone. If it stays, tie it to an outcome with a metric and make the validation of A1 a gate of this PRD.

### Evidence from an open session file has no evidence class
- Severity: Minor
- Scope: `prd.md#FR-01`, `#NFR-05`
- Fact: The repository already identifies the Codex session of a process by its open file (`powermods-core-app/mods/powermods-core/context-probe.mjs`, step "An open session file of the process is certain", about line 322). NFR-05 says such a rule "may add evidence", but FR-01 and classes (a) to (c) give it no class, and FR-04 says an inference is never verified.
- Impact: An implementer either ignores a certain source that exists, or reports it as class (b) without a product decision.
- Recommendation: State in FR-01 whether an open session file of the agent process is verified or unconfirmed, and whether it breaks a 2-candidate wait.

### Implementation detail in the PRD
- Severity: Minor
- Scope: `prd.md#FR-05` (hold mechanism), `#FR-17` (journal fields and caps), line 108, line 109 (one header reader and candidate policy), line 111 (test layering), `#PRD acceptance gate`
- Fact: The PRD fixes internal mechanisms, module sharing and test order, while the gate box "Implementation details remain in the TechSpec" is checked. The "one candidate policy" of line 109 also conflicts in intent with the probe, which picks the latest written session (`context-probe.mjs`, about lines 303-355), unlike FR-03 and FR-04.
- Impact: The TechSpec cannot choose a simpler mechanism, and an implementer can change the context meter behavior without a requirement for it.
- Recommendation: Keep the observable results (one meter and recovery agree for a bound ID, explanation retained for 30 days, old versions do not restart a waiting terminal) and move the mechanisms to the TechSpec.

### Contract for later slices is in the scope of this slice
- Severity: Minor
- Scope: `prd.md#FR-07` ("Later slices open the same view through one contract"), `#FR-10` (last sentence)
- Fact: FR-07 asks for an opening contract that no story or outcome of this slice uses.
- Impact: The implementer designs an interface for unknown callers.
- Recommendation: Remove the sentence from FR-07 and let slice 03 define the contract when it has a caller.

### Source of the journal limits is contradictory
- Severity: Minor
- Scope: `prd.md` lines 105, 107, `#FR-17`
- Fact: Line 105 says this slice depends on the registry PRD for "the journal limits". Line 107 and FR-17 say the registry PRD does not define the journal, and the registry PRD has none.
- Impact: A reader looks for limits that do not exist.
- Recommendation: Say that FR-17 owns the journal limits.

End of report.
