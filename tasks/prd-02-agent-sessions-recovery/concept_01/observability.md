# Lens observability — concept_01

## Findings

### No record of why a binding was made, refused or left empty
- Severity: Major
- Challenge: The success criterion is "zero wrong session IDs are written or resumed", but the concept gives no way to find out, after the fact, why a given ID reached a terminal. The diagram passes "candidates, refusals, evidence class" from the scanner to the registry and names no persisted history. The only copy on the terminal is `resume.session` plus `resume.state` with `verified` or `inferred`: no class (a, b or c), source, time, candidate set or rule. Today a match returns only `{ address, id }` (`agent-resume-app/mods/agent-resume/codex.js:97`), and each rejection is a bare `continue` (`codex.js:73,77,84,92,94`). A user who reports "my terminal resumed the other conversation" after a reboot leaves nothing to read, and the claims and caches that drove the choice are gone (`scanner.js:35-43`).
- Alternative or requirement: Require a persisted, bounded binding journal, owned with the registry. One entry for each change of state (bind, refuse, upgrade, clear, `/new` move, grant, typed restart): time, machine, terminal, shell pid, old and new ID, evidence class, source (hook, command line, folder match, screen, person), candidate IDs with the reason each other one was excluded, and the scanner host and version. Write on change only, not on each 3 s pass. Decide what support reads it with (the panel card, or one command that exports it).

### The daemon log cannot hold an incident and misses crashes
- Severity: Major
- Challenge: The scanner moves into the daemon, whose log replaces the whole file with the current line once it passes 256 KB (`powermods-core-app/mods/powermods-core/daemon-server.mjs:17,65-66`), so the history can vanish just before someone looks. It logs lifecycle and request errors only. The daemon is spawned with `stdio: "ignore"` (`powermods-core-app/mods/powermods-core/daemon.js:23`) and `daemon-server.mjs:565-566` handles only SIGINT and SIGTERM: an uncaught exception or unhandled rejection from a new timer-driven scanner kills the process with no trace. Lines carry only the instance ID, no terminal or machine.
- Alternative or requirement: Require rotation that keeps at least one previous file, `uncaughtException` and `unhandledRejection` handlers that log the stack, a catch around each scan pass, and terminal and machine IDs on scanner lines. Log a repeated error once with a count, so an offline machine does not push out the useful lines.

### A dead or stalled scanner looks the same as a healthy one
- Severity: Major
- Challenge: With discovery in the daemon, labels stay on the terminal when the daemon exits (`daemon-server.mjs:299-326`), crashes, is retiring after a source change, or has no Node (`daemon.js:215-229`). A `verified` or `inferred` label then has no age, and an empty binding can mean "no candidate" or "nobody is looking". The health payload has cache, lease and probe counters only (`daemon-server.mjs:267-287`), and the Core tooltip reports the helper process, not discovery (`daemon.js:394-402`). The brief also keeps a second scan path in the Agent Resume block and does not say how anyone knows which one is active.
- Alternative or requirement: Add scanner health to `/health` and show it in the Agent Resume panel: host (daemon or block), last completed pass, last error, and for each machine last successful `hc` and Codex read. The panel must state "discovery is not running since <time>" with the reason. Decide what happens to `resume.state` and to restart grants when observations are older than a limit.

### Source failures collapse into "no candidates"
- Severity: Major
- Challenge: BD-09 adds SSH reads and ADR 0007 a Node requirement, yet the reused readers swallow every failure: a failed `readdir` is skipped (`codex.js:44-49`), a missing Node or a failed exec falls through silently (`headers.js:72-85`), and a bad header only backs off (`headers.js:53-59`). `matchCodex` results are written with `hc label` and a non-zero code is dropped with no message (`main.js:133-136`). On a remote machine, offline, no Node, changed Codex file format and "Codex has not had its first prompt" all show the same provisional card.
- Alternative or requirement: The observation must carry a reason code in place of an empty list (machine offline, no Node or too old, sessions folder unreadable, header not understood, all candidates owned or refused, none yet, label write failed). The card shows it with the next action. The same applies to A-02: if `hc` omits status or pid for a terminal, report that, not "stopped" or "waiting" (`scanner.js:13-19`).

### The restart path does not say why it did not type
- Severity: Major
- Challenge: `resumeNow` returns a bare `false` for a dead terminal, a running agent, a foreground that is not a known shell, unsafe labels and a failed mark or send (`resume.js:157-168`). The panel turns all of these into "Is a shell open in that terminal?" (`panel.js:57`). The concept adds more refusals before this point: registry grant refused, expected import source unreadable (BD-05), 2 or more candidates (BD-06), refused session (BD-11). After a reboot the person sees terminals that did not restart and cannot tell which rule stopped each one. A typed command that fails leaves only `resume.tried`, with neither the command nor the class that allowed it.
- Alternative or requirement: The grant and the typing return a reason code, stored for each terminal and shown on the card. Journal each grant, each refusal and each typed command with its ID and evidence class. A BD-05 suspension names the unreadable source.

### The screen read has no diagnosable failure and no audit
- Severity: Major
- Challenge: BD-15 writes `/status` into the person's terminal and depends on the unchecked A-01. BD-15's own accepted cost says it fails when the read returns a wrong ID without a visible error, and the brief adds nothing to make that visible. A change of the Codex screen format would turn every read into the fallback with no signal, and the result of a successful read counts as class (b), verified.
- Alternative or requirement: Record each attempt with the Codex version and an outcome code (not idle, composer not empty, command not accepted, no ID on screen, ID not among candidates, ID accepted), without the screen text. Define how a format change is told apart from a busy terminal, and keep the screen read named as the source of the binding so a wrong one can be traced and revoked.

### Hooks exit silently, so "install the hook" can be the wrong advice
- Severity: Major
- Challenge: Verified bindings for Claude Code and Antigravity rest on the hook, which ends with `exit 0` and writes nothing when `HC_TERMINAL_ID` or `hc` is missing, the input does not parse, or `hc get` fails; the label command discards errors (`agent-resume-app/mods/agent-resume/hooks/herdr-agent-resume.ps1:60-61,70,75-80,229-234,255`). BD-14 then shows a provisional card that says how to install a hook that may be installed and failing, or out of date on a remote machine.
- Alternative or requirement: Give hooks and the plugin a minimal local trace of the last failure (time, step, terminal, no prompt text), or have the scanner report "agent runs, no hook report" separately from "hook not installed", with the hook version in what it reports.

### The daemon can produce bindings with old scanner code
- Severity: Minor
- Challenge: The daemon decides it is stale from a fixed list: itself, `context-probe.mjs` and one test override (`daemon-server.mjs:49-53`). Scanner, Codex match and header modules copied into Core would not be watched, so after an update the old logic keeps binding, and nothing states which version did it.
- Alternative or requirement: Add every shipped scanner module to the watch list, report the scanner version in `/health` and stamp it on journal entries.

### No way to reproduce an incident from field data
- Severity: Minor
- Challenge: The match is a pure function, but its inputs (terminal list with `since` and `created`, session headers, owners, refusals) are never captured, and `since` is process memory that resets to 0 on restart (`scanner.js:124`, `codex.js:81-85`). The incident test covers the known scenario only.
- Alternative or requirement: Let the journal entry, or an explicit export, hold the exact inputs of the decision so that a unit test can replay it. State how `since` survives a daemon restart, or record that it was unknown.

### Diagnostics must not carry prompt text
- Severity: Minor
- Challenge: BD-12 reads the first line of the person's first message, local and remote. The concept asks for no limit on where that text goes; a candidate list written to `daemon.log` or a journal would persist prompt text, and `resume.args` and folders can also be sensitive.
- Alternative or requirement: State that logs, journal and exports hold IDs, times and reason codes only, never the first message, screen text or the daemon token.

End of report.
