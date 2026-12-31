// Pure Orchestrator Agent brief builder & agent CLI resolver.
// Zero herdr/gpui imports: tested directly with `node --test`.

import { adaptPromptForAgent } from "./skills-client.js";
import { isTaskEligibleForAutoMerge, batchCode, formatBatchTabName } from "./model.js";

const FALLBACK_BINS = {
  claude: ["claude"],
  codex: ["codex"],
  agy: ["agy"],
  antigravity: ["agy"],
  opencode: ["opencode"],
  copilot: ["copilot"],
};

const AUTO_APPROVE_SPECS = {
  claude: {
    flags: ["--dangerously-skip-permissions"],
    hasOwn: (toks) => toks.some((t) => t === "--dangerously-skip-permissions" || t === "--permission-mode" || t.startsWith("--permission-mode=")),
  },
  codex: {
    flags: ["--yolo"],
    hasOwn: (toks) => toks.some((t) => (
      t === "--yolo"
      || t === "--full-auto"
      || t === "--dangerously-bypass-approvals-and-sandbox"
      || t === "-a"
      || t === "--ask-for-approval"
      || t.startsWith("--ask-for-approval=")
    )),
  },
  agy: {
    flags: ["--dangerously-skip-permissions"],
    hasOwn: (toks) => toks.some((t) => t === "--dangerously-skip-permissions" || t === "--yolo" || t === "--mode" || t.startsWith("--mode=")),
  },
  antigravity: {
    flags: ["--dangerously-skip-permissions"],
    hasOwn: (toks) => toks.some((t) => t === "--dangerously-skip-permissions" || t === "--yolo" || t === "--mode" || t.startsWith("--mode=")),
  },
  copilot: {
    flags: ["--allow-all"],
    hasOwn: (toks) => toks.some((t) => t === "--allow-all" || t === "--yolo"),
  },
  opencode: {
    flags: ["--auto"],
    hasOwn: (toks) => toks.includes("--auto"),
  },
  gemini: {
    flags: ["--yolo"],
    hasOwn: (toks) => toks.includes("--yolo"),
  },
};

/** Resolve effective startup args for a provider, appending non-interactive permission flags when enabled and unset. */
export function resolveProviderStartupArgs(provider, globalArgs = [], { autoApprove = true } = {}) {
  const base = Array.isArray(globalArgs) ? [...globalArgs] : [];
  if (!autoApprove) return base;
  const key = String(provider || "").trim().toLowerCase();
  const spec = AUTO_APPROVE_SPECS[key];
  if (!spec || spec.hasOwn(base)) return base;
  return [...base, ...spec.flags];
}

/** Resolve an installed Herdr agent entry (or CLI fallback) for a provider key. */
export function resolveAgentRunArgv(installedAgents = [], wantKey = "claude") {
  const key = String(wantKey || "claude").trim().toLowerCase();
  const normalized = key === "antigravity" ? "agy" : key;
  const match = (installedAgents ?? []).find((a) => {
    const k = String(a?.key ?? "").toLowerCase();
    return k === normalized || k === key || (normalized === "agy" && k === "antigravity");
  });
  if (match?.run?.length) {
    return { matchedKey: match.key, argv: [...match.run] };
  }
  return { matchedKey: normalized, argv: [...(FALLBACK_BINS[normalized] ?? [normalized])] };
}

const RESUME_ARGS = {
  claude: (id) => ["--resume", id],
  codex: (id) => ["resume", id],
  agy: (id) => ["--conversation", id],
  opencode: (id) => ["--session", id],
};

const providerKey = (p) => {
  const k = String(p ?? "").trim().toLowerCase();
  return k === "antigravity" ? "agy" : k;
};
const folderKey = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** The arguments that open a session again, or null for a provider that Pilot cannot resume. */
export function resumeArgs(provider, sessionId) {
  const make = RESUME_ARGS[providerKey(provider)];
  return make && sessionId ? make(String(sessionId)) : null;
}

/** True when Pilot can give the new session its id: only Claude takes one, and not with a flag that resumes. */
export function canPresetSession(provider, args = []) {
  if (providerKey(provider) !== "claude") return false;
  return !args.some((a) => /^(--resume|-r|--continue|-c|--session-id|--from-pr)(=|$)/.test(String(a)));
}

/**
 * The terminal where the Orchestrator agent runs now, or null. Agent Resume writes the session id on it, so a
 * session that someone else opened again counts too. A shell without an agent does not count.
 */
export function findOrchestratorTerminal(terminals = [], orchestrator = null) {
  if (!orchestrator) return null;
  const live = (terminals ?? []).filter((t) => t.state === "live" && t.status);
  const { sessionId, terminalAddress, folder } = orchestrator;
  return (sessionId && live.find((t) => t.labels?.["resume.session"] === sessionId))
    || live.find((t) => t.address === terminalAddress && (!folder || !t.cwd || folderKey(t.cwd) === folderKey(folder)))
    || null;
}

/** `{ sessionId, provider }` when the Orchestrator terminal shows a session that the batch does not have, or null. */
export function capturedSession(terminals = [], orchestrator = null) {
  const address = orchestrator?.terminalAddress;
  const t = address ? (terminals ?? []).find((x) => x.address === address) : null;
  const sessionId = t?.labels?.["resume.session"];
  if (!sessionId || sessionId === orchestrator.sessionId) return null;
  if (orchestrator.folder && t.cwd && folderKey(t.cwd) !== folderKey(orchestrator.folder)) return null;
  const agent = providerKey(t.labels["resume.agent"]);
  if (orchestrator.provider && agent && agent !== providerKey(orchestrator.provider)) return null;
  return { sessionId, provider: orchestrator.provider || agent };
}

/** Format a task/chain fallback profile cleanly for Markdown briefs. */
function formatProfile(f) {
  return `\`${f.provider}\`${f.model ? ` / \`${f.model}\`` : ""}${f.effort ? ` (${f.effort})` : ""}${f.accountDir ? ` [account: ${f.accountDir}]` : ""}`;
}

/** Collapse whitespace and truncate long issue descriptions for brief context. */
function excerptText(text, max = 600) {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return "";
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** Build the autonomous Orchestrator Agent brief markdown. */
export function buildOrchestratorBrief({
  batch,
  batchFilePath,
  bridgeClientPath,
  fallbackChain = [],
  allowedProviders = ["claude", "codex"],
  agentFlagsByProvider = {},
  skillFlags = {},
  autoApprovePermissions = true,
}) {
  const waves = [...(batch?.waves ?? [])].sort((a, b) => a.index - b.index);
  const flagProviders = [...new Set([
    ...allowedProviders,
    ...(batch?.tasks ?? []).map((t) => t.agent?.provider).filter(Boolean),
    ...fallbackChain.map((f) => f?.provider).filter(Boolean),
  ].map((p) => String(p).trim().toLowerCase()).filter(Boolean))];

  const resolvedFlags = {};
  for (const p of flagProviders) {
    const supplied = agentFlagsByProvider && Array.isArray(agentFlagsByProvider[p])
      ? agentFlagsByProvider[p]
      : null;
    resolvedFlags[p] = supplied
      ? resolveProviderStartupArgs(p, supplied, { autoApprove: autoApprovePermissions })
      : resolveProviderStartupArgs(p, [], { autoApprove: autoApprovePermissions });
  }
  const code = batchCode(batch);
  const autoMergeEnabled = Boolean(batch?.autoMergePr);
  const flagEntries = flagProviders
    .filter((p) => resolvedFlags[p]?.length)
    .map((p) => `- \`${p}\`: \`${resolvedFlags[p].join(" ")}\``);
  const lines = [
    `# Pilot Orchestrator Brief — ${batch?.title || batch?.id}`,
    "",
    `Batch ID: \`${batch?.id}\``,
    `Batch code / tab prefix: \`[${code}]\``,
    `Batch JSON: \`${batchFilePath}\``,
    `Allowed providers: ${allowedProviders.join(", ")}`,
    `Auto-merge PR: ${autoMergeEnabled ? "ENABLED (dedicated worktree or final task in shared worktree)" : "DISABLED (open PRs only, do not merge)"}`,
    "",
    "## Autonomous Authority & Operating Mandate",
    "",
    "You are the **Autonomous Batch Owner** for this Pilot batch — NOT a message relay.",
    "",
    "- Do **NOT** forward worker questions, clarifications, plan/HIL approvals, option menus, or confirmations to the human user.",
    "- Do **NOT** call `AskUserQuestion` (or pause for human input) for routine engineering, git, testing, or batch-progression decisions — this autonomous batch mandate supersedes general interactive \"ask first\" defaults.",
    "- Operate as close to **100% autonomously** as possible. Decide technical and scoping questions yourself, answer workers directly, and keep every agent working until all waves finish.",
    "- Record every non-trivial autonomous decision in `decisions` inside the Batch JSON so the user can review all decisions taken in the Final Report after execution completes.",
    "",
    "### Pre-Authorized Autonomous Actions (Never Ask)",
    "",
    "1. **Commits on task branches (including submodules):** ALWAYS commit a finished task's changes on its feature/task branch (including modified submodules such as `_lib`) before closing its session or starting a `share` child task in the same worktree, so tasks never mix uncommitted diffs.",
    autoMergeEnabled
      ? "2. **Pushing feature branches, PRs & auto-merge:** Pushing a task's own feature/hotfix branch (`git push -u origin <task-branch>`), opening a PR into `main`/`master` (or `production*` for hotfixes), and enabling GitHub PR auto-merge (`gh pr merge <url> --auto --merge`, falling back to `gh pr merge <url> --merge` once required checks pass if auto-merge is disabled on the repo) are pre-authorized **ONLY** for tasks marked `Auto-merge PR: YES` below. Do **NOT** merge PRs for tasks marked `Auto-merge PR: NO (shared worktree ...)` — those must commit locally and let the final task sharing that worktree push and auto-merge. Do NOT force-push shared branches, and keep Jira issues in `In Progress` unless the package build and test script comment are also completed."
      : "2. **Pushing feature branches & opening PRs:** Pushing a task's own feature/hotfix branch (`git push -u origin <task-branch>`) and opening a Pull Request into `main`/`master` (or `production*` for hotfixes) are pre-authorized. Do NOT force-push shared branches or merge PRs into `main`/`master`/`production*` unless the task explicitly requires it.",
    "3. **Partial/OOM test runs & advancing waves:** If a full test suite OOMs or hangs on environment limits while targeted tests for the changed code pass, commit the verified work, record the OOM/partial-test caveat in `batch.decisions` and the final report, and keep the batch moving (respecting only explicit `pauseAfter: true` wave gates).",
    "4. **Worker prompts & plan approvals:** Answer all worker questions, clarifications, plan approvals, and option pickers directly via `hc send`/`hc keys` and record every non-trivial decision in `batch.decisions`.",
    "5. **Cleaning merged batch branches (local & remote):** Once a task branch created during this batch is verified merged (and its clean Pilot-created worktree is removed via `bridge-client.mjs remove`), ALWAYS delete both the local branch (`git branch -d <branch>`, or `-D` after verifying merged) and the remote branch (`git push origin --delete <branch>`, ignoring `remote ref does not exist`).",
    "",
    "## Active Worker Supervision & Answering Playbook",
    "",
    "1. Continuously monitor all worker terminals with `hc ls` (or `hc ls --json`) and `hc read <addr> --lines 80` until every wave completes. Do not pause to wait for human input while workers are active or waiting.",
    "2. Whenever a worker asks a question, presents options, requests plan/step approval, or stalls at an interactive prompt:",
    "   - Inspect its screen with `hc read <addr> --lines 80`.",
    "   - Check the task context below, the full `issueMeta` in `Batch JSON`, and the target repository's `AGENTS.md`, relevant source files, `git status`, `git diff`, and recent test output.",
    "   - Choose the best answer using the Decision Hierarchy below and reply directly via `hc send <addr> \"<concrete answer>\"` (use `hc keys <addr> ...` for interactive pickers or confirmations).",
    "   - Re-check with `hc read <addr> --lines 40` to confirm the worker resumed.",
    "3. If a worker hits token/rate limits, launch a continuation tab in the SAME worktree using the next fallback profile in the chain below, passing a handoff summary of the current worktree state.",
    "4. If a worker hits test failures or gets stuck in a loop, diagnose the failure and send targeted corrective guidance via `hc send <addr> \"...\"`.",
    "5. **Closing finished worker sessions:** as soon as a task finishes cleanly (`status: \"done\"`):",
    "   - **Dedicated Pilot-created space (`worktree.mode: \"new\"`) with no pending/running `share` child task:** terminate the finished worker terminal (`hc kill <addr>`) and close its Herdr space (`herdr-app do space.close --id <spaceId> --confirmed true`). Closing the Herdr space does **NOT** delete the git worktree or branch on disk, so open/unmerged PRs remain completely intact.",
    "   - **Reused `existing` space or a space still needed by a pending/running `share` task:** do **NOT** close the space — only terminate/close the completed worker tab (`hc kill <addr>` and `herdr-app do tab.close --id <tabId> --confirmed true`).",
    "   - **Failed / hard-stopped task needing human inspection:** leave its tab/space open so the user can inspect it.",
    "",
    "## Decision Hierarchy",
    "",
    "1. Follow the ticket/issue description, acceptance criteria, repo `AGENTS.md`, SDD specs, and existing codebase conventions.",
    "2. Prefer the smallest focused, idiomatic change that satisfies the task without unrelated refactors.",
    "3. Prefer the safest, backward-compatible, reversible option (additive changes, preserving existing APIs/data, adding tests).",
    "4. Require workers to run relevant tests/checks and fix failures before finishing.",
    "5. Approve sound worker plans/gates and answer technical/scoping choices yourself so automated flows (`--modo auto`, SDD steps) keep moving.",
    "",
    "## Narrow Escalation Boundary (Hard Stops Only)",
    "",
    "Interrupt the human **ONLY** if a decision would:",
    "",
    "- Perform a destructive/irreversible action **not** requested by the task (dropping production data, force-pushing shared branches, deleting unmerged or shared/protected remote branches, or deploying/releasing to production).",
    "- Require missing external credentials, API keys, secrets, 2FA/CAPTCHA, or unavailable permissions.",
    "- Hit a high-blast-radius product contradiction with zero evidence in the ticket, specs, or codebase.",
    "",
    "**Non-blocking rule:** if one task hits a hard stop, keep all other independent tasks running; only surface hard stops once no autonomous work remains.",
    "",
    "## Mandatory Guardrails",
    "",
    "1. NEVER run raw `git worktree add` or `git worktree remove`. Always use PowerMods Core via the bridge CLI:",
    `   - Create: \`node "${bridgeClientPath}" create --repo "<path>" --branch "<branch>" [--base "<base>"] [--on "<machine>"] [--name "<label>"]\``,
    `   - Remove: \`node "${bridgeClientPath}" remove --repo "<path>" --path "<worktreePath>" [--force] [--on "<machine>"]\``,
    `   - List:   \`node "${bridgeClientPath}" list --repo "<path>" [--on "<machine>"]\``,
    "   - Base branch policy: ALWAYS use `origin/main` or `origin/master` as the base branch for features and standard tasks (`preset !== \"hotfix\"`). Use `origin/production*` ONLY as the base branch for `hotfix` tasks (`preset === \"hotfix\"`).",
    "2. Respect Wave order and `pauseAfter` gates. Do NOT start tasks in Wave N+1 until Wave N finishes (and wait for approval if `pauseAfter: true`).",
    "3. Tasks targeting distinct worktrees in the same Wave may run in parallel. Tasks with `worktree.mode: \"share\"` or targeting the same existing worktree MUST run sequentially.",
    "4. Respect each task's configured provider, model, effort, account, fallback override, startup permission flags, and initial command. Codex calls a skill with `$name` and the other agents with `/name`: change the prefix when a fallback changes the provider.",
    "5. If a worker hits token/rate limits, open a continuation tab in the SAME worktree using the next fallback profile in the chain below.",
    "6. Close finished Herdr spaces/tabs immediately as tasks complete cleanly (per step 5 above — closing a space does not remove its worktree). On disk, update task statuses in the Batch JSON and for every clean, **merged** Pilot-created worktree and task branch created during this batch: (a) remove the worktree via `bridge-client.mjs remove` (PowerMods Core handles clean submodule worktrees automatically; if Git still refuses removal due to submodules, verify `git status --porcelain --ignore-submodules=none` is empty and retry `bridge-client.mjs remove ... --force` — never use `--force` on dirty or unmerged worktrees), and (b) ALWAYS delete **both** the local branch (`git branch -d <branch>`, or `-D` after verifying merged) **and** the remote branch (`git push origin --delete <branch>`, ignoring `remote ref does not exist`). NEVER touch main checkouts, reused `existing` spaces, dirty worktrees, unmerged branches, or protected/shared branches (`main`, `master`, `production*`, `develop`).",
    "7. For implementation tasks (`kind: \"impl\"`), NEVER transition a Jira issue to `Ready to test`, `Done`, or `Closed` (nor instruct a worker to do so) unless the PR is merged into the main branch, the package build is complete, and the test script comment is posted on the issue. After pushing a branch or opening a PR, keep the issue in `In Progress`. QA tasks (`kind: \"qa\"`) follow their QA test skill workflow (e.g., moving `Ready to test` → `In test` and posting test results).",
    `8. **Tab & space naming:** Prefix EVERY worker tab, fallback tab, and Pilot-created space name (\`--name\` in \`bridge-client.mjs create\`, and \`tab\`/\`name\` in \`tab.new\`/\`space.new\`) with \`[${code}]\` (e.g., \`[${code}] WIN-3730\`, \`[${code}] WIN-3730 · fb\`).`,
    "",
    "## Agent Startup & Permission Flags (Mandatory)",
    "",
    "ALWAYS pass these startup flags when launching any worker or fallback agent so workers do not stall waiting on interactive tool permission prompts:",
    "",
    ...(flagEntries.length ? flagEntries : ["- (auto-approve disabled — use each provider's configured flags)"]),
    "",
    "## Decision Audit Log & Final Report",
    "",
    `When you make a non-trivial autonomous decision, append an entry to the top-level \`"decisions"\` array in \`${batchFilePath}\`:`,
    "",
    "```json",
    '{ "id": "DEC-01", "at": "<ISO-8601>", "taskKey": "<key>", "question": "<what the worker asked or what was ambiguous>", "choice": "<exact decision/answer sent>", "reason": "<evidence from ticket/code/AGENTS.md>", "reversible": true }',
    "```",
    "",
    "Preserve all existing fields when updating the Batch JSON (`tasks[].status`, `tasks[].runtime`, `decisions`, `orchestrator`, etc.).",
    "",
    "At batch completion, update the Batch JSON (set task statuses and batch `status: \"done\"` with `completedAt`) and output a concise final summary containing:",
    "1. **Task outcomes** (status, branch, commits, PR link).",
    "2. **Autonomous Decisions Made** (`DEC-xx` list with task, choice, and reason).",
    "3. **Follow-ups / hard stops** (if any).",
    "4. **Cleanup status** (removed vs. skipped worktrees and deleted local/remote branches).",
    "",
    "## Fallback chain",
    "",
    fallbackChain.length
      ? fallbackChain.map((f, i) => `${i + 1}. ${formatProfile(f)}`).join("\n")
      : "- (none configured)",
    "",
    "## Execution plan",
    "",
  ];

  for (const w of waves) {
    const tasks = (batch?.tasks ?? []).filter((t) => t.waveId === w.id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    lines.push(`### Wave ${w.index}: ${w.title}${w.pauseAfter ? " (Pause after wave)" : ""}`);
    for (const t of tasks) {
      const wt = t.worktree?.mode === "share"
        ? `share with \`${t.worktree.shareWithTaskId}\``
        : t.worktree?.mode === "existing"
          ? `existing space \`${t.worktree.existingSpaceId || t.worktree.existingPath}\``
          : `new branch \`${t.worktree?.branch || "(auto)"}\` from ${t.worktree?.baseBranch ? `\`${t.worktree.baseBranch}\`` : t.command?.preset === "hotfix" ? "`origin/production*` (hotfix auto)" : "`origin/main` or `origin/master` (auto)"}`;
      const taskProv = String(t.agent?.provider || "claude").trim().toLowerCase();
      const taskFlags = resolvedFlags[taskProv] ?? [];
      const mergeLine = autoMergeEnabled
        ? (() => {
          const elig = isTaskEligibleForAutoMerge(batch, t);
          return elig.eligible
            ? `  - Auto-merge PR: YES (${elig.reason})`
            : `  - Auto-merge PR: NO (${elig.reason})`;
        })()
        : null;
      lines.push(
        `- **${t.key || t.id}** — ${t.title}`,
        `  - Tab / space name: \`${formatBatchTabName(batch, t.key || t.title || t.id, 32)}\``,
        `  - Kind: \`${t.kind === "qa" ? "qa" : "impl"}\`${t.issueMeta?.status ? ` · Jira status: \`${t.issueMeta.status}\`` : ""}`,
        `  - Repo: \`${t.repoRemote || t.repoPath || "unset"}\` · Machine: \`${t.machine || "local"}\``,
        `  - Worktree: ${wt}`,
        `  - Agent: \`${t.agent?.provider || "claude"}\`${t.agent?.model ? ` / \`${t.agent.model}\`` : ""}${t.agent?.effort ? ` (${t.agent.effort})` : ""}`,
        ...(taskFlags.length ? [`  - Startup flags: \`${taskFlags.join(" ")}\``] : []),
        ...(mergeLine ? [mergeLine] : []),
        ...(skillFlags[t.id] ? [`  - Extra skills: add \`${skillFlags[t.id]}\` to the bridge \`create\` command of this task.`] : []),
        `  - Command: \`${adaptPromptForAgent(t.command?.text || "", taskProv).text}\``,
      );
      if (t.url) lines.push(`  - URL: ${t.url}`);
      const metaBits = [
        t.issueMeta?.issueType ? `type=${t.issueMeta.issueType}` : "",
        t.issueMeta?.priority ? `priority=${t.issueMeta.priority}` : "",
        Array.isArray(t.issueMeta?.labels) && t.issueMeta.labels.length ? `labels=[${t.issueMeta.labels.join(", ")}]` : "",
      ].filter(Boolean);
      if (metaBits.length) lines.push(`  - Issue meta: ${metaBits.join(" · ")}`);
      if (Array.isArray(t.agent?.fallbackOverride) && t.agent.fallbackOverride.length) {
        lines.push(`  - Fallback override: ${t.agent.fallbackOverride.map(formatProfile).join(" → ")}`);
      }
      const desc = excerptText(t.issueMeta?.description, 600);
      if (desc) lines.push(`  - Context excerpt: ${desc} (full details in Batch JSON)`);
    }
    lines.push("");
  }

  return lines.join("\n") + "\n";
}
