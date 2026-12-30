# Goldfish zoom-out — designreview_05

Target: D:\MyProjects\herdr-mods-agent-chat\tasks\prd-02-agent-sessions-recovery\prd.md

## Findings

### Confirm lets a blind click verify the labels that the slice distrusts
- Severity: Major
- Scope: `prd.md#FR-09`, `#Table B` row 4, `#Table C` rows "Not restarted" and "Not verified", `#User experience`
- Fact: `Confirm` makes an unconfirmed binding verified (class c). The card shows only "the start of its ID" (line 139; 8 characters today, agent-resume-app/mods/agent-resume/panel.js). The PRD requires no title, activity time or other cue, and it rejects candidate lists and screen reads. The unconfirmed Codex labels come from the folder-and-time match that caused the incident. The next hook report verifies the binding with no action (Table C), and Resume on the card already restarts it.
- Impact: The person cannot tell from an ID prefix which conversation it is. One click turns a wrong old label into a verified binding that restarts automatically and that slice 03 readers trust, against OBJ-01. `Confirm` also needs its own state value, a Table A row and a change to class (c) of the registry PRD.
- Recommendation: Remove `Confirm` and class (c) from this slice: Resume, then the hook report, verifies. If the owner keeps it, require a cue on the card that identifies the conversation (not only the ID prefix) and state what the person checks before the click.

### Two provenance labels where one is enough
- Severity: Major
- Scope: `prd.md#FR-02`, `#FR-10`, `#Table A`, terms "Source marker"
- Fact: The PRD adds a source marker (written by hooks, names the ID) and also `resume.state` (names the ID; hook, person or unconfirmed). Table A row 1 reads the marker and row 2 reads the state label, and the state label is also the result of Table A. So the scanner derives a copy of the marker and stores it. In this slice only the Agent Resume panel reads that copy, and the panel is in the same mod that applies Table A.
- Impact: The implementer builds 2 labels, 2 writers, clearing rules for both and a sync step. The copy can be stale or absent when no window shows the Agent Resume block (FR-15), so a slice 03 reader can see "unconfirmed" for a binding that a hook verified.
- Recommendation: Use one label that names the ID and the evidence (`hook` or `person`), written by the hook or by `Confirm`; absent or for another ID means unconfirmed. If 2 labels are necessary, say why, and which component writes `resume.state` and when.

### "A restart is typed once" is not given by the reused attempt mark
- Severity: Major
- Scope: `prd.md#FR-06`, `#FR-15`, `#US-06`, `#Table B`
- Fact: The PRD says that the attempt mark keeps a second window or computer from typing the restart again. The existing mark is read, then written, then the command is sent, with no atomic step (agent-resume-app/mods/agent-resume/resume.js:157-168; main.js:147-153). `resumeNow` does not test `resume.tried`, and each window has its own settle timer. With session management off there is no grant, and 2 computers have separate registries (registry PRD, Constraints).
- Impact: An implementer keeps the current code and believes that FR-06 and FR-15 are met. Two windows or computers can both type the command; the second copy can go into the agent that just started, as a prompt.
- Recommendation: Either state that this is best effort and name the accepted window of the race, or require an exclusive claim and say which component gives it in each mode.

### The scanner cannot apply the minimum Codex version from labels
- Severity: Major
- Scope: `prd.md#FR-02`, `#FR-01`, `#NFR-01`, `#Table C` row "No ID"
- Fact: FR-02 says that on an older Codex, Agent Resume "installs no Codex hook and ignores a Codex marker". FR-01 says that every fact Table A uses is in the labels of the terminal. No label or marker carries a Codex version. The version can change after the install, and can differ on a remote machine.
- Impact: The implementer must invent a version probe in the scanner for each machine, or a new label, or skip the rule after a Codex downgrade. In the last case the shared-daemon hook (A3) can write a verified wrong ID.
- Recommendation: Put the gate in one place: the Codex hook tests the version of its own Codex and writes nothing below 0.180.0 (install may also skip). Remove "ignores a Codex marker", and say how the card knows that the version is the cause, or remove that cause from the card.

### The ban on provider session files can block the Codex hook rule
- Severity: Minor
- Scope: `prd.md#FR-12`, `#NFR-01`, `#Assumptions` A1
- Fact: FR-12 and NFR-01 say that Agent Resume reads no provider session file. A1 leaves open how the hook tells a one-shot run or a sub-agent from an interactive session. The repository already does this from the first line of the session file (`originator`, `thread_source`, agent-resume-app/mods/agent-resume/headers.js:19,48), in code that FR-19 removes with the inference.
- Impact: If the hook input does not carry these fields, the implementer drops FR-02 or breaks FR-12, although to read the file of the session that the hook reports is not an inference.
- Recommendation: Limit the ban to discovery (no scan of session files to find an ID) and allow the hook to read the file of the ID that it reports.

### The removed setting is also declared outside the panel
- Severity: Minor
- Scope: `prd.md#FR-05`, `#User experience`
- Fact: The PRD names the panel, the hint of "Agents without a hook" and the README. The setting `autolast` and that hint are also declared in agent-resume-app/mods/agent-resume/kit.json:39-51, which the PowerMods Settings tab shows (AGENTS.md, "`kit.json` in every mod").
- Impact: A dead switch and an old hint can stay in PowerMods.
- Recommendation: Say that the setting and the hint change in every place that shows them, the PowerMods Settings tab included.

### Label names and values are specified in the PRD
- Severity: Minor
- Scope: `prd.md` terms "Binding", "Attempt mark", "Hold"; `#FR-10`; `#FR-18`; `#PRD acceptance gate`
- Fact: The PRD fixes label names (`resume.state`, `resume.tried`, `resume.pid`) and the storage of each fact, while the gate says that implementation details remain in the TechSpec.
- Impact: The TechSpec takes the storage design as a product obligation and does not simplify it (see "Two provenance labels").
- Recommendation: In the PRD, keep the obligation (every window and computer reads the same binding and how it was verified; old readers keep working) and leave new label names and encoding to the TechSpec.

End of report.
