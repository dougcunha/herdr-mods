# Goldfish comprehension — designreview_03

Target: D:\MyProjects\herdr-mods-agent-chat\tasks\prd-01-agent-sessions-registry\prd.md
Cited files read: agent-chat-app/HANDOFF.md (Follow-up validation), agent-resume-app/mods/agent-resume/codex.js, session-hub-app/mods/session-hub/continue.js, agent-chat-app/mods/agent-chat/helper/server.mjs, powermods-core-app/README.md

## What it proposes

Herdr can confuse agent conversations because it recognizes them by folder, time, title or terminal, so a terminal can inherit another conversation and two parts of the kit can continue the same session. This slice proposes a shared registry, served by the PowerMods Core daemon over SQLite, that gives each conversation a stable identity, records who is running it, and decides which actions (transfer, stop, delete, resume) are allowed. It also imports the existing Agent Resume terminal records and Structured chats, keeps history after a terminal closes, and never brings back a removed record by itself. The outcome is that conversations stay distinct across restarts, competing actions cannot create two owners, and failures are visible. Discovery, process control and UI belong to later slices 02 to 05.

## How the current system works, according to the artifacts

A provider session runs either in a terminal through its CLI or in Structured mode through the Agent Chat helper, and a handoff moves it between the two. Agent Resume finds terminal sessions by matching folder and time, and keeps claimed Codex IDs in memory for two days. Session Hub browses provider history and can continue a session without asking the other two. Agent Chat stores chat summaries and messages in its own store and deletes them there. PowerMods Core provides shared services through a layout block, with an optional local Node daemon that the person can turn off.

## Findings

### "Closing" has two incompatible meanings
- Severity: Major
- Scope: `prd.md#FR-10`
- Fact: "Closing removes the conversation from active results and retains history until explicit removal." The same row then says "Closing a view leaves a running owner active" and "Mark a conversation closed only after confirmed execution end with no transfer pending." The action meant by the first "Closing" is not named.
- Impact: An implementer can take a view or tab close as the trigger that removes a running conversation from active results, or can invent a "close conversation" command that stops the process. US-03 and FR-08 depend on this state.
- Recommendation: Name the events separately (close a view, end execution, any explicit close action if one exists), say which of them sets the closed state, and say what "active results" contains.

### "Management" is the gate for every grant but is never defined
- Severity: Major
- Scope: `prd.md#FR-12`, `#NFR-04`, `#User experience`, `#Constraints and dependencies`
- Fact: The text uses "enabling management", "management is disabled", "effective management preference", "managed conversations", "managed entry points" and "session management". It does not say what management is, whether it is a setting, where it is set, its default for new and upgraded users, its reach (window, machine, all), or what still happens (recording, import, history reads) while it is off.
- Impact: The implementer must decide whether an upgrade turns the registry on, and whether "disabled" stops recording or only stops grants. Both change FR-06, FR-12, FR-13 and NFR-04.
- Recommendation: Define management in the problem or constraints section: the control, default, scope, and behavior when off.

### Registry location and reach across machines are not stated
- Severity: Major
- Scope: `prd.md#FR-04`, `#FR-05`, `#FR-08`, `#FR-13`, `#Constraints and dependencies`
- Fact: The registry is reached only through the Core "local Node daemon", while records span several machines and FR-13 speaks of blocking "managed transfers sharing this registry". The PRD does not say whether there is one registry per computer running Herdr, one per execution machine, or how conversations on a remote machine are recorded and arbitrated. The cited Core README says remote machines bypass the helper.
- Impact: Two designs fit the text. A per-execution-machine store and a single desktop store give different results for one-owner enforcement when two Herdr computers reach the same remote session, and for offline history.
- Recommendation: State which machine holds the registry, which clients share it, and the guarantee (or explicit non-guarantee) for a session reachable from two desktops.

### "Verified" and "independent confirmation" have no criterion
- Severity: Major
- Scope: `prd.md#FR-01`, `#FR-02`, `#FR-09`, `#FR-11`, `#Assumptions and sources`
- Fact: Authorization depends on "Require independent confirmation tied to the provider, machine and current source lifetime", "verified /new", "verified source exit", "verified termination", "verified local identity" and "verified host". The text lists only what is not enough (folder, time, title, legacy label). It does not say what the confirmation is independent of, how many pieces are needed, or who may assert it. "Copies of a label never corroborate that label" is the only other rule.
- Impact: The registry is the component that accepts or rejects these assertions. One implementer accepts a single provider hook report as confirmed, another requires two sources; the two-client tests can pass either way.
- Recommendation: State at product level which classes of evidence make a binding, exit or host verified, and who is trusted to report them. Provider-specific heuristics can stay in the recovery slice.

### It is unclear who performs stop, cleanup and transfer
- Severity: Major
- Scope: `prd.md#FR-11`, `#FR-09`, `#Functional requirements` (introduction), `#Out of scope`
- Fact: The introduction limits acceptance to "what the registry reports, retains or authorizes", and live process control is out of scope. FR-11 requires that local conversation data, drafts and attachment copies "are cleared" and that the registry "verify outstanding cleanup", while the constraints keep the Structured message store separate and say slice 03 supplies cleanup confirmations. No sentence says whether this slice deletes any data.
- Impact: An implementer either writes deletion code against the Agent Chat store in this slice or only records a pending state and waits for a confirmation, leaving the existing delete path (server.mjs "delete") untouched and ungated.
- Recommendation: Split FR-11 into what the registry records and authorizes here and what slice 03 executes and reports back.

### No way to detect clients that ignore grants
- Severity: Major
- Scope: `prd.md#FR-13`
- Fact: "Block all managed transfers sharing this registry while a running Herdr window or helper can launch, resume, stop, transfer or delete managed conversations without honoring Core grants." An old instance, by definition, does not talk to the registry. The text gives no way to learn that it is running or that it exited.
- Impact: The requirement cannot be implemented or tested as written; an implementer may skip it or block permanently. The daemon exits when idle, so it cannot be assumed to have seen every window.
- Recommendation: State the observable signal that identifies an incompatible window or helper, or make it an explicit user step or a stated limitation.

### Revisions, source and destination are used without definitions
- Severity: Minor
- Scope: `prd.md#FR-02`, `#FR-06`, `#FR-08`, `#FR-10`
- Fact: "Core revision or Chat revision" and "local revision" are never introduced. "Source" means a running execution ("source lifetime", "source exit"), an import input ("source records", "source identity", "expected source") and user files ("source files"). "Destination activation" and "unbound source records" are not defined.
- Impact: A reader can confuse the exit of a running process with the state of an import input, and cannot tell what increments each revision.
- Recommendation: Define the two revisions and what changes them; use different words for execution, import input and user files.

### Other project terms lack a definition or link
- Severity: Minor
- Scope: `prd.md#FR-05`, `#FR-06`, `#FR-11`, `#FR-12`, `#FR-13`, `#NFR-01`, `#User experience`
- Fact: "legacy label" (which terminal label), "Daily Log" and its activity records, "writer lock", "context probes" and "probe and heartbeat deadlines" (no values or link), "host" as distinct from machine name, and "Herdr consumers" are not explained in the PRD. Some are explained only in cited files, and the Core README is cited only for the daemon.
- Impact: A newcomer cannot check NFR-01 or FR-13 without searching the code.
- Recommendation: Add a short glossary or a link per term.

### Sibling slices are named without a link
- Severity: Minor
- Scope: `prd.md#Constraints and dependencies`
- Fact: "02-agent-sessions-recovery" to "05-agent-sessions-chat" appear only as identifiers, with no link to a plan that says what the series is, its order, or which slices must ship together.
- Impact: The reader cannot tell whether this slice has any user-visible result alone, although US-01 to US-04 and the settings and confirmation surfaces (NFR-05) suggest UI that may ship later.
- Recommendation: Link the slice plan and say what a user sees when only this slice is installed.

End of report.
