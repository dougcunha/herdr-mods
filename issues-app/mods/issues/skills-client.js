// Client of the Skill Bundles availability service (skill-bundles-app).
// The service registers on globalThis.skillBundles because Herdr forbids imports outside a mod folder.
// Source of truth: skill-bundles-app/client/skills-client.js.
// Sync copies with: node tools/sync-skills-client.mjs (--check compares).

const NEED = 1;

// Built-in harness CLI commands (slash/session controls) that are not agent skills.
// Real Catalog skills (e.g. grill-me, commit, review) are intentionally NOT listed here.
const BUILTIN_COMMANDS = new Set([
  "help", "compact", "plan", "clear", "model", "status", "init", "config", "settings",
  "plugin", "plugins", "skills", "resume", "continue", "exit", "quit", "usage", "credits",
  "add-dir", "login", "logout", "bug", "doctor", "cost", "memory", "permissions", "mcp",
  "agents", "hooks", "keybindings", "thinking", "voice", "feedback", "export", "fast",
  "new", "vim", "ide", "upgrade", "update", "migrate-agent-settings", "agy-customizations",
]);

const LEADING_CMD = /^([ \t]*)([/$])([A-Za-z][A-Za-z0-9_-]{1,63})(?=$|\s|[:.,;)])/;
const FENCE_RE = /^[ \t]*(?:```|~~~)/;
const QUOTES_FENCE_RE = /^[ \t]*("{3,})[ \t]*$/;

/** The Skill Bundles service when running and compatible, else null. */
export function maybeSkillsService() {
  const s = globalThis.skillBundles;
  if (!s || typeof s.alive !== "function" || !s.alive()) return null;
  if ((s.version ?? 0) < NEED) return null;
  return s;
}

/** The Skill Bundles service, or throws when unavailable or outdated. */
export function skillsService() {
  const s = maybeSkillsService();
  if (!s) throw new Error("Skill Bundles service is not running or too old.");
  return s;
}

/**
 * Extracts deduplicated Skill Requirements from prompt text and optional explicit list.
 * Matches leading `/skill` or `$skill` at line start outside fenced code and `"""` blocks,
 * skips built-in CLI commands, and rejects path tokens such as `/api/v1`.
 */
export function extractPromptSkills(text, explicitSkills = []) {
  const out = [];
  const seen = new Set();
  const add = (name) => {
    const clean = String(name ?? "").trim().replace(/^[/$]+/, "");
    if (!clean) return;
    const low = clean.toLowerCase();
    if (seen.has(low)) return;
    seen.add(low);
    out.push(clean);
  };

  let inCodeFence = false;
  let quoteFenceLen = 0;
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    if (FENCE_RE.test(rawLine) && quoteFenceLen === 0) {
      inCodeFence = !inCodeFence;
      continue;
    }
    const qm = !inCodeFence ? QUOTES_FENCE_RE.exec(rawLine) : null;
    if (qm) {
      const len = qm[1].length;
      if (quoteFenceLen === 0) quoteFenceLen = len;
      else if (len >= quoteFenceLen) quoteFenceLen = 0;
      continue;
    }
    if (inCodeFence || quoteFenceLen > 0) continue;

    const m = LEADING_CMD.exec(rawLine);
    if (!m) continue;
    const name = m[3];
    if (BUILTIN_COMMANDS.has(name.toLowerCase())) continue;
    add(name);
  }

  if (Array.isArray(explicitSkills)) {
    for (const item of explicitSkills) add(item);
  }
  return out;
}

/**
 * Adapts leading `/skill` invocations to `$skill` for Codex while leaving other harnesses untouched.
 * When `recognizedSkills` is provided (Array or Set), only names in that set are rewritten.
 */
export function adaptPromptForAgent(text, agentKey, recognizedSkills = null) {
  const raw = String(text ?? "");
  if (String(agentKey ?? "").trim().toLowerCase() !== "codex") {
    return { text: raw, rewritten: [] };
  }
  const allow = recognizedSkills == null
    ? null
    : new Set([...recognizedSkills].map((s) => String(s ?? "").trim().toLowerCase()).filter(Boolean));
  const rewritten = [];
  const seen = new Set();

  let inCodeFence = false;
  let quoteFenceLen = 0;
  const parts = raw.split(/(\r?\n)/);
  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i];
    if (FENCE_RE.test(line) && quoteFenceLen === 0) {
      inCodeFence = !inCodeFence;
      continue;
    }
    const qm = !inCodeFence ? QUOTES_FENCE_RE.exec(line) : null;
    if (qm) {
      const len = qm[1].length;
      if (quoteFenceLen === 0) quoteFenceLen = len;
      else if (len >= quoteFenceLen) quoteFenceLen = 0;
      continue;
    }
    if (inCodeFence || quoteFenceLen > 0) continue;

    const m = LEADING_CMD.exec(line);
    if (!m || m[2] !== "/") continue;
    const name = m[3];
    const low = name.toLowerCase();
    if (BUILTIN_COMMANDS.has(low)) continue;
    if (allow && !allow.has(low)) continue;

    parts[i] = `${m[1]}$${name}${line.slice(m[0].length)}`;
    if (!seen.has(low)) {
      seen.add(low);
      rewritten.push(name);
    }
  }
  return { text: parts.join(""), rewritten };
}
