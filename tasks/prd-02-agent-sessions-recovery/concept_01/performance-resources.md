# Lens performance-resources — concept_01

## Findings

### Remote Codex discovery has no frequency, listing step, or time budget
- Severity: Major
- Challenge: The brief says that the daemon runs "the same script" on a remote machine (brief.md:67). That script cannot find files: it reads only the paths that it receives (agent-resume-app/mods/agent-resume/headers.js:24). The paths come from a local `readdir` of 2 day folders under the local home (codex.js:40-53). The remote case thus needs the remote home, a listing, and then a read. The block scans every 3 s (scanner.js:3). If the daemon keeps this rate, 5 machines with 1 exec each give 100 SSH execs for each minute, and the number is higher with 1 exec for each step. A measured `hc exec --on m node --version` took about 200 ms on a connected machine. `hc exec` waits 60 s by default. The present loop has 1 `busy` flag for all the work (main.js:70, 86, 106), so 1 slow machine stops local discovery and restart.
- Alternative or requirement: Define 1 remote script that lists, filters by folder and time, and reads the header and the first message in 1 exec. Run it only on an event (a new Codex agent, a change of agent status or turn, a restart or action that needs candidates), with a minimum interval and only for machines that have a Codex terminal. Give each machine its own queue, a short `--timeout`, and backoff. Local work must not wait for a remote machine. Specify how the script reaches the machine. Session Hub writes the files first and then runs them (session-hub-app/mods/session-hub/engine/hub.mjs:63-66), which also avoids the argument limit and the quoting of `node -e` over SSH.

### A-02: `hc ls` is not enough, and `hc events` is a stream with state
- Severity: Major
- Challenge: A read-only check on 2026-12-29 shows that `hc ls --json` returns no `pid` and no labels. It returns only address, agent, cwd, state, status, turn and where. The classification needs `pid` and `resume.*` (brief.md:62). `hc get <t> --json` returns them, also for a remote terminal, and took about 80 ms for a local one. The first line of `hc events --json` is a full snapshot (35 terminals, 35 KB) with `pid` for local and remote terminals. The later lines are JSON-RPC messages, not snapshots. The daemon today has no child process and no long stream. Its only work is HTTP requests and a lease sweep (powermods-core-app/mods/powermods-core/daemon-server.mjs:443-517, 561-563).
- Alternative or requirement: A-02 is partly true: `hc events` gives the data, `hc ls` does not. Specify 1 `hc events` child: how the daemon applies each message, restarts the child after `hc server restart` or an update, gets a new snapshot after a gap, and ends the child in `shutdownClean` (daemon-server.mjs:335). Do not poll with `hc get` for each terminal. Before the TechSpec, record the message types for a label change, a terminal end, and a machine disconnect and reconnect.

### An offline machine is not the same as a closed terminal
- Severity: Major
- Challenge: The goal includes "a terminal closed after a transfer" (brief.md:90) on local and remote machines (brief.md:31). On this computer, 2 of 5 machines were unreachable during the check. The brief says only that an offline machine gives no candidates (BD-09). It does not say what the daemon does when the terminals of a machine leave the view, or come back after a reconnect. If the daemon reads their absence as a close, it releases the owner, and another terminal can get that conversation by BD-06. After a reconnect, a late scan can also report old facts.
- Alternative or requirement: Require 3 states: terminal present, terminal ended (positive evidence), and machine unreachable. An unreachable machine must not release a binding, a claim, or a refusal. It also must not let the inference bind a conversation of that machine. Add the disconnect and reconnect case to the test matrix.

### Timing state is in memory, and the daemon restarts often
- Severity: Major
- Challenge: The match depends on `since`, the time when the scanner first saw the agent (scanner.js:40, 77, 124; codex.js:77-94). At the first scan this value is 0, and the match then refuses most cases and never follows `/new` (codex.js:81-92). Today it lives as long as the block. The daemon exits without leases and retires when its source files change, which is each mod update (daemon-server.mjs:49-53, 93-101, 299-301). After each restart, all running Codex agents "predate" the scanner. BD-13 then does not work, and more terminals wait for the person. The brief moves the claims to the registry (brief.md:67), but not this state.
- Alternative or requirement: Persist the first-seen time of the agent for each terminal and shell pid in the registry, or derive it from a `hc` fact such as `status_ms` or `turn` if such a fact proves enough. Add "daemon restart while 2 Codex agents run" to the test matrix.

### The daemon can be on but not available, and no path covers this
- Severity: Major
- Challenge: The brief keeps a block scan only for "session management off" (brief.md:76). With management on, the daemon can be absent: Node older than 22, a launch cooldown of 5 minutes, a breaker of 30 s, or a `stale` daemon that retires (powermods-core-app/mods/powermods-core/daemon.js:13-18, 320-345, 303-312). This is most likely just after a reboot or a mod update, when the restart must happen. If the block scans as a fallback, 2 writers set `resume.session`. If it does not, discovery and restart stop without a signal.
- Alternative or requirement: Decide the behavior in this state. The safe option is: no inference and no automatic restart, and the panel says why. Define 1 signal that names the active scanner, so that the block and the daemon never write at the same time.

### The candidate window does not fit "exactly 1 candidate"
- Severity: Major
- Challenge: The candidate list covers only the folders of today and yesterday (codex.js:20, 41-44). A session keeps the folder of its start date. After a weekend, or for a long conversation, the correct session is not in the list. If 1 other session of the folder is in the list, BD-06 restarts it without a click. The brief does not state the window for local or remote discovery. A larger window increases the read and SSH cost. This computer had 90 session files, and 37 of them were in the last 3 day folders.
- Alternative or requirement: State the window and the limit of files for each machine. Base the window on the terminal (`created_ms` or the recorded session), not only on the present date. When the recorded or possible session is outside the window, the terminal must wait.

### A-03: the first message is far from the start of the file
- Severity: Minor
- Challenge: In 38 local interactive Codex files with a detected first message, that line ends at a median of 135 KB and a maximum of 942 KB. The header line alone is 20-29 KB. 6 of 44 files had no detected message. A small "second bounded read" (brief.md:86) misses the line in most files. Files reach 13.5 MB, so an unbounded read is not acceptable, especially on a remote machine.
- Alternative or requirement: Read by lines up to a fixed limit (for example 2 MB), stop at the first message of the person, skip injected context blocks, cut the result to a short length on the source machine, and cache it for each file. Show "no first message" when the limit ends.

End of report.
