# Keep our own Jev handoff engine in a `handoff` mod

The `handoff` mod holds its own engine, derived from `fast-jev-compaction` (MIT), and its own dialog. Other mods open the dialog with a session; they do not call the engine. The library has no dependencies and is small (38 KB), so a copy that we can change costs less than a dependency on a Claude Code plugin.

## Considered Options

- **Require the installed plugin:** Rejected because it ships TypeScript with no build, reads only Claude Code transcripts, and is not present for every person who uses the kit.
- **An unchanged build of the library in the mod:** Rejected because it has no size limit for the result. A long session can give a document of more than 200,000 tokens.
- **A service in PowerMods Core:** Rejected because the core would then send conversations to an external provider and grow for one feature.
- **Inside Session Hub:** Rejected because `agent-cards` could not start a handoff of a live agent.

## Consequences

- Fixes of the upstream library do not arrive on their own.
- The readers of the 4 agent formats live in `handoff`. Session Hub needs the same readers: one source, copied by a sync tool, as for the context probe.
