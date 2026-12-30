# Lens debt-coupling — concept_01

## Findings

### `resume.pid` does not prove who wrote a label
- Severity: Blocker
- Challenge: Step 2 and BD-08 give class (b) to a "label of a hook or plugin" whose `resume.pid` equals the live shell pid. A label does not record its writer, and the mod writes `resume.pid` itself. `refreshPidWith` rewrites it to the live shell for any terminal with an agent status (`agent-resume-app/mods/agent-resume/scanner.js:24-27`, planned at `scanner.js:118-129`), so an old or wrong `resume.session` gets a current pid and then passes as verified. `recordWithoutHook` writes the same `resume.agent`, `resume.session` and `resume.pid` for a Claude Code, Antigravity or OpenCode terminal without a hook, with the ID taken from the command line (`resume.js:185-188`). The classifier then depends on the order in which two writers run. This is a fragile state machine at the core of the goal "never a wrong session".
- Alternative or requirement: Evidence must carry its own provenance. Hooks and the plugin write a source label (or report to the registry) that no scanner code writes or refreshes, bound to the session ID. A pid refresh must never create or keep class (b). Decide how BD-08 treats legacy labels that the pid refresh already touched (a human decision, because BD-08 rests on this premise).

### A remote terminal has more than one daemon and more than one registry
- Severity: Blocker
- Challenge: The concept says "one scanner for the computer" and "the daemon is the only writer of `resume.session` for Codex". A terminal of another machine is visible to every computer that added that machine, and to the Herdr of that machine itself (`hc events` here returns `notebook/...` and `ocbot-01/...` addresses). Each computer has its own registry, claims, refusals (BD-11) and confirmations (BD-07). Two daemons then write the same `resume.session` and `resume.state`: one can overwrite a confirmed ID with its own inference, and each can bind a session that the other knows is owned. The restart grant of slice 01 is also local, so two computers can type the command in one shell. The hypothesis test demands zero wrong IDs on a remote machine.
- Alternative or requirement: Name one owner for the binding and restart of each terminal (for example only the computer of the terminal writes and restarts, and other computers only read), or put the needed facts (source, refusals) on the terminal or its machine. Without this rule, BD-09 does not hold.

### `resume.state` is a second label that the other writers do not maintain
- Severity: Major
- Challenge: BD-17 splits one fact into `resume.session` and `resume.state`. The hooks and the plugin write and clear the ID without knowing about `resume.state` (`hooks/herdr-agent-resume.ps1:255,266`, `hooks/herdr-agent-resume.sh:70,138`, `hooks/opencode-tui.js:87-88`), and `forget` clears only `LABELS` (`resume.js:25`). After a hook writes a new ID or an agent exits, a previous `verified` or `inferred` stays beside another ID. The hooks are installed copies outside the mod folder, so old ones stay in the field.
- Alternative or requirement: Bind the state to the ID in one value (for example `resume.state=verified:<id>`; a reader ignores it when the ID differs). Add it to `LABELS` and to every writer, and define what an absent state means.

### The daemon cannot reuse the modules as the brief describes
- Severity: Major
- Challenge: Only `scanner.js` and `headers.js` are free of Herdr imports. `matchCodex` is a pure function inside a module that imports `herdr` and `fs/promises` (`codex.js:14-15`). `AGENTS`, `agentForApp`, `sessionState` and `sessionFromCommand` are in `resume.js`, which imports `herdr` (`resume.js:12`), and `autoResume` is in `main.js:39-45`. The tests cover only `scanner.js` and `headers.js` (`agent-resume-app/tests/resume.test.mjs:3-11`), so `matchCodex`, the rule that caused the incident, has no test. The modules are `.js` ESM with no `package.json`, and the launcher accepts any Node 22 (`powermods-core-app/mods/powermods-core/daemon.js`, `LAUNCHER_SCRIPT`), where loading them depends on the minor version. The scanner also takes mod API shapes (`terminals()`, `agents()`) that need an adapter from `hc`.
- Alternative or requirement: Before the move, extract one pure module (match, classify, resume eligibility), with tests of the incident scenarios, as a single source in the format that the daemon loads. State the minimum Node version. Include the new files in the daemon stale watch list (`daemon-server.mjs`, `watchFiles` covers 2 files).

### Two scan hosts stay forever
- Severity: Major
- Challenge: "The block therefore keeps a scan path of its own." With session management on there is a daemon scanner over `hc` data, and with it off a block scanner over the mod API, each with its own claims, timers and write rules, plus a generated copy of the shared modules in Core. Every later fix (a new provider, a changed Codex header, a new `/new` rule) has 2 behaviors to keep equal. A transition between the two (setting toggled, daemon unavailable, breaker open) can leave both writing labels. The daemon scanner is also not event-equivalent: `since` is 0 for every agent seen at the first scan (`scanner.js:77,117`), and the daemon restarts on each source change and each time no window holds a lease, which turns running agents into "predates" and stops their inference.
- Alternative or requirement: Choose one host. Either keep discovery in the block and send observations and candidates to the registry (one scanner in both modes; duplicate windows are harmless when the registry deduplicates), or run it only in the daemon and define the off mode as "no discovery". If both stay, define which one writes at any moment and how the handover works. This reopens BD-16, which the owner decided.

### The cache helper becomes the authority and depends on an optional mod
- Severity: Major
- Challenge: The daemon is a disposable context cache: every consumer keeps its own path, and terminal management and change streams are out of its scope (`docs/powermods-local-daemon-plan-v3.md:22-23,50-51`). The concept adds a stateful scanner, an `hc events` subscription, remote SSH reads, label writes and Codex file parsing. Core is `required` for the kit, and it would now hold the rules of Agent Resume, which the person can turn off. The inputs of those rules are in Herdr shared keys that a Node process cannot read: `agent-resume.config` (`enabled`, `noHook`, `autoLast`; `resume.js:63-71`) and `herdr-mods.disabled` (`main.js:35`). The person can also turn the daemon off (`powermods-core.daemon` in `kit.json`), which now silently stops discovery. With several windows, pushed config can conflict.
- Alternative or requirement: Define the contract before the TechSpec: who sends config and on/off state to the daemon, what the daemon does with none, what "daemon setting off" means for discovery and for `resume.state`, and a separate module for the scanner so that `daemon-server.mjs` only routes. Note that `hc ls --json` has no `pid` and no `labels`; `hc get` or the `hc events` snapshot has them, so A-02 must name that source and include reconnect and resync.

### `/status` adds one more screen parser of the Codex TUI
- Severity: Major
- Challenge: BD-15 types a command and reads an ID from rendered text of a third-party TUI. The brief reuses the draft detector of Agent Chat (`agent-chat-app/mods/agent-chat/reply.js:84`), which matches the footers of Codex 0.180.0 and has needed version-specific fixes (`agent-chat-app/HANDOFF.md:20`). Agent Resume must work with Agent Chat off, so it needs a copy of that parser, and a second parser for `/status`. A format change breaks it, and a false "composer empty" sends text into the draft of the person. The actions that need the confirmation (transfer, stop, delete) belong to other mods, and the brief gives no path for them to ask this block to read the screen. A-01 is not checked.
- Alternative or requirement: Ship confirmation by the person first (class c, already required as the fallback). Add the screen read only after A-01 passes, as one shared, versioned module with fixtures and a defined caller interface.

### Readers will keep copying the trust rule
- Severity: Minor
- Challenge: The readers parse `resume.*` each in its own way (`agent-chat-app/mods/agent-chat/binding.js:8`, `agent-wall-app/mods/agent-wall/questions.js:12-13`, `handoff-app/mods/handoff/source.js:23`). The brief names Agent Chat for slice 03; Agent Wall answers and Handoff also act on the ID. Each would add its own `resume.state` check.
- Alternative or requirement: List every reader that starts an action, and give slice 03 one shared helper that returns the ID with its evidence state.

End of report.
