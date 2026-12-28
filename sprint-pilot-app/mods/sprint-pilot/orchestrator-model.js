// Pure Orchestrator Agent brief builder and Wave Gate / decision helpers.
// Zero `herdr` imports — unit tested in Node.

function clonePlan(plan) {
  return JSON.parse(JSON.stringify(plan ?? { waves: [], workItems: {} }));
}

function resolveRepoPathOnMachine(repoRemote, repoCatalog = [], machineId = null) {
  const want = String(repoRemote ?? "").trim().toLowerCase();
  if (!want || want === "unassigned") return null;
  const hit = repoCatalog.find((r) => String(r?.repoRemote ?? "").toLowerCase() === want)
    ?? repoCatalog.find((r) => String(r?.name ?? "").toLowerCase() === want.split("/").pop());
  if (!hit) return null;
  if (!machineId || machineId === "local") return hit.localPath || null;
  return hit.machinePaths?.[machineId] || null;
}

/**
 * Build the structured Markdown guardrail brief read by the Orchestrator Agent tab.
 */
export function buildOrchestratorBrief({
  plan,
  checkpointPath,
  bindingPath,
  bridgeClientPath,
  repoCatalog = [],
  machines = [],
  executionConfig = null,
} = {}) {
  const remotes = [...new Set(
    (plan?.waves ?? []).flatMap((w) => (w.tracks ?? []).map((tr) => tr.repoRemote)).filter(Boolean),
  )];
  const repoRows = remotes.length
    ? remotes.map((rem) => {
      const hit = repoCatalog.find((r) => String(r?.repoRemote ?? "").toLowerCase() === rem.toLowerCase())
        ?? repoCatalog.find((r) => String(r?.name ?? "").toLowerCase() === rem.split("/").pop());
      const local = hit?.localPath;
      const osTag = hit?.osRequirement && hit.osRequirement !== "any" ? `${hit.osRequirement} (${hit.stack || "OS-specific"})` : (hit?.stack || "any");
      return `| \`${rem}\` | \`${osTag}\` | ${local ? `\`${local}\`` : "*(missing locally — ask user before starting)*"} |`;
    })
    : ["| *(none)* | — | — |"];

  const activeMachines = (machines ?? []).filter((m) => m && !m.excluded);
  const machineRows = activeMachines.length
    ? activeMachines.map((m) => `| \`${m.id}\` | \`${m.os || "unknown"}\` | ${m.online ? "online" : "offline"} | ${Number(m.workingAgents) || 0}/${Number(m.limit) || 3} |`)
    : ["| `local` | — | online | 0/3 |"];

  const execCfg = executionConfig || {};
  const allowedList = Array.isArray(execCfg.allowedAgents) && execCfg.allowedAgents.length
    ? execCfg.allowedAgents.join(", ")
    : (execCfg.defaultAgent || "claude");

  const waveLines = [];
  for (const [wi, w] of (plan?.waves ?? []).entries()) {
    const gateNote = w.gate?.pauseAfter
      ? (w.gate?.approved ? " [Wave Gate: APPROVED]" : " [Wave Gate: PAUSE AFTER WAVE]")
      : "";
    waveLines.push(`### Wave ${wi + 1}: ${w.name || `Wave ${wi + 1}`}${gateNote}`);
    for (const tr of w.tracks ?? []) {
      const targetMachine = tr.machine && tr.machine !== "local" ? tr.machine : "local";
      const targetRepoPath = resolveRepoPathOnMachine(tr.repoRemote, repoCatalog, targetMachine === "local" ? null : targetMachine);
      const handoff = tr.handoffNotes ? `\n  - Handoff notes: ${tr.handoffNotes}` : "";
      const pathHint = targetRepoPath ? `, path \`${targetRepoPath}\`` : "";
      waveLines.push(`- **Track \`${tr.id}\`** (\`${tr.repoRemote}\`, machine: \`${targetMachine}\`${pathHint}, branch \`${tr.branch}\`, base \`${tr.baseBranch || "main"}\`, status: \`${tr.status}\`)${handoff}`);
      for (const s of tr.steps ?? []) {
        const wiObj = plan?.workItems?.[s.workItemId];
        const label = wiObj?.jira?.key || wiObj?.title || s.workItemId;
        const nextHint = s.nextPrompt ? ` | nextPrompt: "${s.nextPrompt}"` : "";
        waveLines.push(`  - Step \`${s.id}\`: **${label}** (mode: \`${s.mode}\`, status: \`${s.status}\`)${nextHint}`);
      }
    }
    waveLines.push("");
  }

  return [
    `# Sprint Pilot Orchestrator Brief — ${plan?.title || plan?.planId || "Execution Plan"}`,
    "",
    `- **Plan ID:** \`${plan?.planId || "default"}\``,
    `- **Strategy mode:** \`${plan?.strategyMode || "deterministic"}\``,
    `- **Semantic Checkpoint (portable JSON):** \`${checkpointPath}\``,
    `- **Local Machine Binding (NEVER copy into checkpoint):** \`${bindingPath}\``,
    `- **PowerMods Core Worktree Bridge CLI:** \`${bridgeClientPath}\``,
    "",
    "## Configured Execution Providers & Models",
    "",
    `- **Default execution provider:** \`${execCfg.defaultAgent || "claude"}\`${execCfg.executionModel ? ` (model: \`${execCfg.executionModel}\`)` : ""}`,
    `- **Allowed execution providers:** \`${allowedList}\``,
    "",
    "## Available Machines (Non-Excluded)",
    "",
    "| Machine | OS | Status | Load |",
    "| --- | --- | --- | --- |",
    ...machineRows,
    "",
    "## Repository Mapping & OS Requirements",
    "",
    "| repoRemote | OS / Stack | Local Checkout |",
    "| --- | --- | --- |",
    ...repoRows,
    "",
    "## Hard Guardrails (Non-Negotiable)",
    "",
    "1. **Worktrees MUST go through PowerMods Core:** NEVER run raw `git worktree add` or `git worktree remove`. Always create/remove worktrees through the bridge CLI:",
    "   ```sh",
    `   # Local track:`,
    `   node "${bridgeClientPath}" create --repo "<localPath>" --branch "<branch>" --base "<baseBranch>" --name "<trackName>"`,
    `   # Remote track (strip <machine>/ prefix from returned spaceId when writing herdr.space labels):`,
    `   node "${bridgeClientPath}" create --on "<machine>" --repo "<remoteRepoPath>" --branch "<branch>" --base "<baseBranch>" --name "<trackName>"`,
    "   ```",
    "   Record the returned `path` and `spaceId` ONLY inside the Local Machine Binding JSON.",
    "2. **Respect OS & machine exclusions:** Never dispatch a Windows-only repo to a Linux machine, and never use excluded machines.",
    "3. **Keep Semantic Checkpoint portable:** NEVER write absolute local paths, `spaceId`, `tabId`, or `terminalAddress` into the Semantic Checkpoint JSON.",
    "4. **Human-owned Jira & production merges:** NEVER transition Jira issues directly, NEVER force-push, and NEVER perform final production merges without explicit human confirmation. Instead, write `step.readyForJiraTransition` (e.g. `\"Ready to Test\"`) and `step.prUrl` into the checkpoint.",
    "5. **Credential isolation:** NEVER read, log, or copy Jira or Slack tokens.",
    "",
    "## Execution Loop",
    "",
    "1. Read the Semantic Checkpoint JSON and locate the earliest Wave with incomplete Tracks/Steps.",
    "2. For each pending Track in that Wave, create (or reuse) its worktree and Herdr space via `bridge-client.mjs create` (passing `--on <machine>` for remote Tracks).",
    "3. Start worker agents inside each Track's space using `hc run --bg --keep --label herdr.space=<bareSpaceId>` (add `--on <machine>` for remote Tracks; strip `<machine>/` from `spaceId` when setting labels).",
    "4. Wait efficiently using `hc wait --children any` (avoid busy polling loops).",
    "5. Inspect worker progress via `hc read` and guide workers via `hc send` when needed.",
    "6. After every Step transition, update the Semantic Checkpoint JSON (`status`, `summary`, `prUrl`, `readyForJiraTransition`, `nextPrompt`, `handoffNotes`, `updatedAt`).",
    "",
    "## Conflict Resolution & Escalation Policy",
    "",
    "- **Merge / rebase conflicts:** Resolve git merge or rebase conflicts **autonomously** (in the Track worktree or via a worker agent), re-run tests/build, and continue. Do NOT pause just because a conflict occurred.",
    "- **Technical failures:** Retry flaky tests, missing imports, or build issues up to 2 attempts before escalating.",
    "- **Escalate ONLY on:**",
    "  1. **Business or product ambiguity** that cannot be safely resolved from ticket, Slack context, or repository docs.",
    "  2. **Unrecoverable technical failure** after bounded retries.",
    "  3. **Enabled Wave Gate:** If a completed wave has `gate.pauseAfter === true && !gate.approved`, stop before starting the next wave and wait for the user to approve the gate in Sprint Pilot.",
    "- When escalating, set `step.status = \"needs_input\"` (or `\"failed\"`) and `step.needsDecision = \"<concise question>\"` in the Semantic Checkpoint, keep unrelated independent Tracks running when safe, and summarize clearly in this terminal.",
    "",
    "## Current Execution Plan",
    "",
    ...waveLines,
  ].join("\n");
}

/** Mark a Wave Gate as approved so the Orchestrator can proceed to the next wave. */
export function approveWaveGate(plan, waveId) {
  const next = clonePlan(plan);
  const w = (next.waves ?? []).find((x) => x.id === waveId);
  if (!w) return next;
  w.gate = { ...(w.gate ?? { pauseAfter: true, approved: false }), approved: true };
  next.updatedAt = new Date().toISOString();
  return next;
}

/** Clear an escalated `needsDecision` prompt on a Step and move `needs_input` back to `pending`. */
export function clearStepDecision(plan, stepId) {
  const next = clonePlan(plan);
  for (const w of next.waves ?? []) {
    for (const tr of w.tracks ?? []) {
      const s = (tr.steps ?? []).find((x) => x.id === stepId);
      if (!s) continue;
      s.needsDecision = null;
      if (s.status === "needs_input") s.status = "pending";
      next.updatedAt = new Date().toISOString();
      return next;
    }
  }
  return next;
}

/** Resolve base command argv for an agent key from `knownAgents()` result items (which use `.run`). */
export function resolveAgentRunArgv(knownList, agentKey) {
  const key = String(agentKey || "claude").trim();
  const all = Array.isArray(knownList) ? knownList : [];
  const match = all.find((a) => String(a?.key ?? "").toLowerCase() === key.toLowerCase())
    ?? all.find((a) => String(a?.name ?? "").toLowerCase().includes(key.toLowerCase()))
    ?? all[0];
  const baseArgv = Array.isArray(match?.run) && match.run.length
    ? match.run
    : (Array.isArray(match?.argv) && match.argv.length ? match.argv : [key]);
  return { matchedKey: match?.key || key, argv: [...baseArgv] };
}
