# Goldfish zoom-out — designreview_03

Target: `tasks/prd-01-agent-sessions-registry/prd.md`
Also read for evidence: `AGENTS.md`, `CONTEXT.md`, `GLOSSARY.md`, `README.md`, `powermods-core-app/{README.md,DESIGN.md,mods/powermods-core/kit.json}`, `agent-resume-app/{README.md,mods/agent-resume/codex.js}`, `session-hub-app/mods/session-hub/continue.js`, `agent-chat-app/{HANDOFF.md,mods/agent-chat/helper/server.mjs}`

## Findings

### The confirmation rule can lock out the provider of the triggering incident
- Severity: Major
- Scope: `prd.md#FR-02`, `prd.md#Assumptions and sources` (line 95)
- Fact: FR-02 says that folder, time, title and legacy label never authorize handoff, stop or deletion, and it requires "independent confirmation tied to the provider, machine and current source lifetime". The problem case is two Codex conversations in one folder. `agent-resume-app/README.md` ("How it works") says that Codex hooks run in a shared daemon and cannot know the terminal of a session; `codex.js:64-99` matches by folder and time only. The PRD names no source of independent confirmation and leaves "some launches may supply no reliable binding evidence" to 02-recovery.
- Impact: If Codex terminals cannot be confirmed, all of them stay provisional. Move to Structured, which works today (`agent-chat-app/HANDOFF.md`, "Pending on the next machine"), is then refused. The slice would replace a wrong attribution with a lost capability, and the team would learn this after the registry rules are built.
- Recommendation: Before approval, say whether independent confirmation exists for each of the four providers in Terminal. For a provider with none, state the permitted path (for example an explicit confirmation by the person) or accept the loss of handoff, stop and delete as a stated product decision.

### One unreadable store blocks every grant, including unrelated terminal recovery
- Severity: Major
- Scope: `prd.md#FR-12`, `prd.md#FR-08`
- Fact: While an expected source is unreadable, no grant is issued, "even for two verified terminal records when the expected Structured store is unreadable". FR-08 includes "automatic restart" among the managed actions. FR-02 and FR-13 elsewhere limit a fault to the affected record or conversation.
- Impact: A damaged Agent Chat `chats.db` can stop Agent Resume from restarting verified terminal sessions after a reboot, which is the main function of that mod. The PRD gives no risk that justifies the global block. "Existing agents remain usable" does not cover terminals that lost their agent.
- Recommendation: Limit the block to records that the unreadable source can own, or state the concrete duplicate-owner risk that requires a global block and say what automatic restart does during it.

### "Management" and the user surfaces of this slice are not defined
- Severity: Major
- Scope: `prd.md#FR-12`, `#FR-11`, `#FR-14`, `#NFR-05`, `#Out of scope`
- Fact: FR-12 has an enable and disable control for "management", but the PRD never defines the term, its default, or which mods behave differently when it is off. "Out of scope" removes live process control, the import picker and layout rendering. FR-11 (confirmed Stop and delete), FR-06 (import) and NFR-05 ("Settings and confirmation surfaces ... when the owning UI ships") do not say which slice owns each surface. The README lets a person install Agent Resume or Session Hub alone.
- Impact: One implementer ships a setting, confirmation dialogs and status text now; another ships only a service. Standalone users of the kit mods may or may not be forced to install Core and mount its block.
- Recommendation: Define managed and unmanaged behaviour and the default. List the surfaces that this slice delivers, and mark the criteria that are only registry contracts for slices 02 to 05.

### The rollout block depends on detecting clients that do not cooperate
- Severity: Major
- Scope: `prd.md#FR-13`
- Fact: All managed transfers are blocked while a running window or helper can act on managed conversations without honoring Core grants, for example an older Session Hub. That code today only calls `tab.new` or `space.new` (`session-hub-app/mods/session-hub/continue.js:36-45`) and announces nothing to Core. The criterion does not say how such an instance is recognized.
- Impact: The requirement cannot be verified as written. An implementer either ignores old instances or blocks on every unknown window, which can stop transfers permanently.
- Recommendation: State the observable condition that marks an instance as incompatible (for example the installed versions of the named mods) and the accepted limit for instances that cannot be detected.

### "Handoff" contradicts the glossary of the repository
- Severity: Major
- Scope: `prd.md#Problem and context`, `#FR-02`, `#FR-12`, `#Constraints and dependencies`
- Fact: The PRD says "A handoff changes who may run that session". `CONTEXT.md:38-40` defines Handoff as "A document that carries the work of one Agent Session into a new one ... the source session does not change". The `handoff-app` mod implements that meaning. `CONTEXT.md:30-32` also defines "Agent Session" and lists "Chat, run, terminal" as terms to avoid; the PRD uses "conversation", "chat", "session" and "observation" for the object it identifies.
- Impact: Slices 03 to 05 can connect the transfer rules to the Handoff mod, or name records and UI actions with a term that already means a different thing to the person.
- Recommendation: Use another term for the change of owner (for example "transfer", which the PRD already uses) and use "Agent Session", or add the new terms to `CONTEXT.md` and state how they relate.

### No alternative covers a smaller fix on the existing stores
- Severity: Minor
- Scope: `prd.md#Discarded alternatives`, `#Constraints and dependencies`
- Fact: The repository already has a helper with SQLite, revision-checked release and delete (`agent-chat-app/mods/agent-chat/helper/server.mjs`), terminal labels that carry the session ID (`agent-resume-app/README.md`), and the two-day claim memory that "prevented reassignment in the retest". The PRD says that the memory is not durable, but the alternatives table does not consider persisting those claims or extending an existing owner check.
- Impact: A reader cannot tell why a third store, with import, rollback and compatibility rules (FR-06, FR-12, FR-13), is needed instead of a durable binding in the current ones. Much of the scope follows from that choice.
- Recommendation: Add the rejected smaller option and the outcome from OBJ-01 to OBJ-03 that it cannot meet.

### Storage design appears in the PRD
- Severity: Minor
- Scope: `prd.md#Constraints and dependencies` (first bullet), `#PRD acceptance gate`
- Fact: "PowerMods Core and its existing local Node daemon as the sole access path to registry SQLite". The gate says "Implementation details remain for the TechSpec". The current daemon is documented as an optional context-probe cache that exits when idle (`powermods-core-app/README.md`, "Local helper daemon"), which the PRD does not mention as a change of role.
- Impact: The TechSpec treats database and access path as closed requirements, and a reader assumes the daemon is already a durable service.
- Recommendation: Keep the product constraint (one Core-owned authority; Core block and daemon are prerequisites) and move SQLite and the access path to the TechSpec, or mark them as an owner decision and say that the daemon takes on a new role.

### A user-assigned conversation name has no origin
- Severity: Minor
- Scope: `prd.md#FR-03`
- Fact: FR-03 preserves a "user-assigned conversation name", but no requirement lets the person set one, and the cited Agent Chat and Session Hub code has no rename action for a conversation.
- Impact: An implementer adds a field and a rename action that no one asked for, or treats the tab name as the conversation name.
- Recommendation: Name the existing source of the value or the slice that adds rename; otherwise remove it from this PRD.

End of report.
