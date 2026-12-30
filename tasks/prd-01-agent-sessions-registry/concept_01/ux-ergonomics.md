# Lens ux-ergonomics — concept_01

## Findings

### People can select the wrong conversation even when binding is correct
- Severity: Major
- Challenge: Two sessions in the acceptance case can share every grouping field. Terminal tab names can fall back to the provider name or share the first 40 characters (agent-chat-app/mods/agent-chat/main.js:211–212). Existing summaries carry a title and activity time (agent-chat-app/mods/agent-chat/helper/server.mjs:73–74), but the registry proposal does not say how a person recognizes the same conversation after a merge, handoff or restart.
- Alternative or requirement: Provide a consistent display title, activity time and stable distinguishing cue for collisions through the metadata contract. Preserve selection across provisional merges. Test two identically titled sessions on the same branch and require the user to identify the target in history and in the deletion prompt without opening either session.

### A blocked switch has several incompatible remedies
- Severity: Major
- Challenge: A provisional session may need its first prompt, a conflict requires verification, and a transfer in another window may simply need time (tasks/prd-01-agent-sessions-registry/brief.md:39,47,68). An unavailable registry can also block a switch. Existing Core errors distinguish missing and outdated Core (powermods-core-app/client/core.js:14–15). A single disabled action leaves users guessing whether to type, wait or change settings.
- Alternative or requirement: Return allowed actions and specific reasons from Core so all layouts can give the same visible, keyboard-accessible explanation. Distinguish a first prompt from a conflict. Only suggest sending a prompt when safe. Distinguish unavailable history from a successful empty result. After interruption, indicate whether the original agent is running, stopped or unverified and which action is safe.

### Deletion confirmation can outlive its target
- Severity: Major
- Challenge: The proposal checks revisions for transfers but leaves the validity of a deletion confirmation unspecified (tasks/prd-01-agent-sessions-registry/brief.md:47–49). Another window can resume a closed conversation while the prompt is open. An earlier agreement to remove history would then risk stopping live work. Layout dialogs can also leave keyboard input in the terminal (AGENTS.md:177).
- Alternative or requirement: Bind confirmation to the conversation, revision and execution state. Reject stale requests before stopping or deleting, refresh the target and request fresh confirmation if the action changes. Explain which local data will be removed and which provider history remains. Require keyboard cancellation with focus in the dialog. Expose pending cleanup separately from completed deletion after restart.

### Settings can mislead people who previously opted out
- Severity: Minor
- Challenge: The daemon hint promises one-shot calls when disabled (powermods-core-app/mods/powermods-core/kit.json:50–55). The generic preference writer saves each key independently (mods-hub-app/mods/mods-hub/fields.js:79–92). An upgrade or a change in another window could leave the displayed preference inconsistent with actual availability.
- Alternative or requirement: Limit the fallback explanation to context probes. Display the effective session management setting and its prerequisite together, using live shared preferences as required by AGENTS.md:78–79. Verify the disabled upgrade path and changing the settings from two windows.

End of report.
