// Pure rate-limit detection and fallback chain selection.
// Zero herdr/gpui imports: tested directly with `node --test`.

export const RATE_LIMIT_PATTERNS = [
  { id: "http_429", re: /\b429\b.*(?:rate|limit|too many|quota)|too many requests/i },
  { id: "rate_limit", re: /rate[ _-]?limit(?:ed|ing| exceeded| reached)?/i },
  { id: "usage_limit", re: /(?:usage|token|daily|hourly|weekly|session|spending|credit)\s+limit\s+(?:reached|exceeded|hit)/i },
  { id: "quota_exceeded", re: /(?:quota|credits?)\s+(?:exceeded|exhausted|depleted|insufficient)/i },
  { id: "overloaded", re: /api\s+error:\s*529|overloaded_error/i },
  { id: "out_of_credits", re: /out of (?:extra )?usage|hit your (?:usage |rate )?limit|resets? at \d{1,2}/i },
];

/** Normalize a JSON string or array into a clean fallback profile list. */
export function parseFallbackChain(raw) {
  let arr = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try { arr = JSON.parse(trimmed); } catch { return []; }
  }
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((x) => x && typeof x === "object" && typeof x.provider === "string" && x.provider.trim())
    .map((x) => ({
      provider: x.provider.trim().toLowerCase() === "antigravity" ? "agy" : x.provider.trim().toLowerCase(),
      model: String(x.model ?? "").trim(),
      effort: String(x.effort ?? "").trim(),
      accountDir: String(x.accountDir ?? x.account ?? "").trim(),
    }));
}

/** Detect whether terminal tail output indicates token/rate-limit/quota exhaustion. */
export function detectRateLimit(outputText) {
  const text = String(outputText ?? "");
  if (!text.trim()) return null;
  // Inspect only the last 40 non-empty lines to avoid matching old scrollback text.
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(-40);
  const tail = lines.join("\n");
  for (const p of RATE_LIMIT_PATTERNS) {
    const m = p.re.exec(tail);
    if (m) return { id: p.id, match: m[0].slice(0, 120) };
  }
  return null;
}

/** Return the next fallback profile from task override or global chain, or null if exhausted. */
export function nextFallbackProfile(task, globalChainRaw = []) {
  const override = Array.isArray(task?.agent?.fallbackOverride) ? task.agent.fallbackOverride : null;
  const chain = override && override.length ? parseFallbackChain(override) : parseFallbackChain(globalChainRaw);
  const idx = Number(task?.runtime?.fallbackIndex) || 0;
  if (idx >= chain.length) return null;
  return { profile: chain[idx], nextIndex: idx + 1, total: chain.length };
}

/** Build the continuation prompt sent to the fallback agent tab inside the same worktree. */
export function buildContinuationPrompt({ task, previousProfile, reason, gitStatus = "", gitDiffStat = "" }) {
  const prevLabel = [previousProfile?.provider, previousProfile?.model].filter(Boolean).join(" / ") || "previous agent";
  const parts = [
    `Continue task "${task?.title || task?.key || task?.id}" in this existing worktree.`,
    `The previous agent (${prevLabel}) stopped because of a token/rate limit: ${reason || "limit reached"}.`,
    "",
    "Original task command:",
    task?.command?.text || "(none)",
  ];
  if (gitStatus.trim()) {
    parts.push("", "Current git status:", gitStatus.trim().slice(0, 2000));
  }
  if (gitDiffStat.trim()) {
    parts.push("", "Current git diff --stat:", gitDiffStat.trim().slice(0, 2000));
  }
  parts.push("", "Review what is already done in this worktree, avoid redoing completed work, and finish the remaining steps cleanly.");
  return parts.join("\n");
}
