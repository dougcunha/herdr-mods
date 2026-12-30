// Discovers skills and slash commands for Claude Code, Codex, Antigravity, and OpenCode.
// Node 22+ built-ins only. Runs locally or remotely via `hc exec`.

import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_ITEMS = 250;
const DESC_LIMIT = 160;

const cmd = (name, description, interactive = false) => ({
  trigger: "/",
  name,
  description,
  hint: "",
  kind: "command",
  interactive,
  source: "builtin",
});

const BUILTINS = {
  claude: [
    cmd("compact", "Compact the conversation context"),
    cmd("clear", "Start a new empty conversation"),
    cmd("plan", "Switch to plan mode"),
    cmd("review", "Review current changes"),
    cmd("init", "Create or update CLAUDE.md"),
    cmd("cost", "Show session token usage and cost"),
    cmd("context", "Show context window usage"),
    cmd("help", "Show available commands"),
    cmd("model", "Switch the active model", true),
    cmd("resume", "Resume a previous session", true),
    cmd("mcp", "Manage MCP servers", true),
    cmd("permissions", "Manage tool permissions", true),
    cmd("memory", "Edit memory files", true),
    cmd("status", "Show session status", true),
  ],
  agy: [
    cmd("plan", "Switch to step-by-step planning"),
    cmd("compact", "Compact the conversation context"),
    cmd("grill-me", "Stress-test a plan through questions"),
    cmd("goal", "Run thoroughly until the goal is achieved"),
    cmd("schedule", "Run on a schedule or timer"),
    cmd("browser", "Use browser automation tools"),
    cmd("teamwork", "Coordinate a team of agents"),
    cmd("learn", "Persist behavior for future tasks"),
    cmd("boost", "Use deeper planning and verification"),
    cmd("usage", "Show account quota usage"),
    cmd("clear", "Clear the conversation"),
    cmd("help", "Show available commands"),
    cmd("model", "Switch the active model", true),
  ],
  codex: [
    cmd("compact", "Compact the conversation context"),
    cmd("plan", "Switch to planning mode"),
    cmd("review", "Review current changes"),
    cmd("diff", "Show git diff"),
    cmd("new", "Start a new session"),
    cmd("clear", "Clear the conversation"),
    cmd("model", "Switch the active model", true),
    cmd("status", "Show session status", true),
    cmd("mcp", "Manage MCP servers", true),
    cmd("permissions", "Manage approval permissions", true),
    cmd("approvals", "Configure approval policy", true),
    cmd("skills", "List available skills", true),
  ],
  opencode: [
    cmd("compact", "Compact the conversation context"),
    cmd("clear", "Clear the conversation"),
    cmd("new", "Start a new session"),
    cmd("undo", "Undo the last turn"),
    cmd("redo", "Redo an undone turn"),
    cmd("init", "Create or update project instructions"),
    cmd("help", "Show available commands"),
    cmd("share", "Share the current session"),
    cmd("models", "Switch the active model", true),
    cmd("sessions", "Browse saved sessions", true),
    cmd("status", "Show session status", true),
  ],
};

const clip = (s, max = DESC_LIMIT) => {
  const flat = String(s ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max - 1) + "…" : flat;
};

function unquote(value) {
  const v = value.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1).replace(/\\(["'\\])/g, "$1");
  }
  return v;
}

export function parseFrontmatter(text) {
  const m = String(text ?? "").match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!m) return {};
  const lines = m[1].split(/\r?\n/);
  const out = {};
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1], raw = kv[2].trim();
    if (!["name", "description", "argument-hint"].includes(key)) continue;
    if (/^[>|][+-]?$/.test(raw)) {
      const folded = raw.startsWith(">");
      const block = [];
      let baseIndent = null;
      while (i + 1 < lines.length) {
        const next = lines[i + 1];
        if (!next.trim()) { block.push(""); i++; continue; }
        const indent = next.match(/^(\s+)/)?.[1].length ?? 0;
        if (!indent) break;
        if (baseIndent === null) baseIndent = indent;
        if (indent < baseIndent) break;
        block.push(next.slice(baseIndent));
        i++;
      }
      out[key] = (folded ? block.join(" ") : block.join("\n")).trim();
    } else {
      out[key] = unquote(raw);
    }
  }
  if (out.description) out.description = clip(out.description);
  if (out["argument-hint"]) out["argument-hint"] = clip(out["argument-hint"], 60);
  return out;
}

const listDir = (dir) => {
  try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; }
};

const isDir = (path) => {
  try { return statSync(path).isDirectory(); } catch { return false; }
};

const readText = (path) => {
  try { return readFileSync(path, "utf8").slice(0, 8192); } catch { return ""; }
};

function addItem(map, item) {
  const name = String(item.name ?? "").trim();
  if (!name || !/^[A-Za-z0-9_.:-]+$/.test(name)) return;
  if (map.size >= MAX_ITEMS && !map.has(item.trigger + "\0" + name)) return;
  map.set(item.trigger + "\0" + name, {
    trigger: item.trigger,
    name,
    description: clip(item.description),
    hint: clip(item.hint, 60),
    kind: item.kind,
    interactive: Boolean(item.interactive),
    source: item.source,
  });
}

function scanSkillDir(map, dir, trigger, source) {
  if (!dir || !existsSync(dir)) return;
  for (const entry of listDir(dir)) {
    if (entry.name.startsWith(".")) continue;
    const child = join(dir, entry.name);
    if (!isDir(child)) continue;
    const skillFile = join(child, "SKILL.md");
    if (!existsSync(skillFile)) continue;
    const fm = parseFrontmatter(readText(skillFile));
    addItem(map, {
      trigger,
      name: fm.name || entry.name,
      description: fm.description || "",
      hint: fm["argument-hint"] || "",
      kind: "skill",
      interactive: false,
      source,
    });
  }
}

function scanMarkdownCommands(map, dir, trigger, source, prefix = "", depth = 0) {
  if (!dir || depth > 3 || !existsSync(dir)) return;
  for (const entry of listDir(dir)) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (isDir(full)) {
      scanMarkdownCommands(map, full, trigger, source, prefix ? prefix + ":" + entry.name : entry.name, depth + 1);
      continue;
    }
    if (!entry.name.toLowerCase().endsWith(".md")) continue;
    const upper = entry.name.toUpperCase();
    if (upper === "README.MD" || upper === "SKILL.MD") continue;
    const base = entry.name.slice(0, -3);
    const name = prefix ? prefix + ":" + base : base;
    const fm = parseFrontmatter(readText(full));
    addItem(map, {
      trigger,
      name,
      description: fm.description || "",
      hint: fm["argument-hint"] || "",
      kind: "command",
      interactive: false,
      source,
    });
  }
}

function scanClaudePlugins(map, home) {
  const file = join(home, ".claude", "plugins", "installed_plugins.json");
  if (!existsSync(file)) return;
  let data;
  try { data = JSON.parse(readFileSync(file, "utf8")); } catch { return; }
  const plugins = data?.plugins;
  if (!plugins || typeof plugins !== "object") return;
  for (const entries of Object.values(plugins)) {
    if (!Array.isArray(entries) || !entries.length) continue;
    const latest = entries.reduce((best, cur) => {
      if (!best) return cur;
      const a = Date.parse(best.lastUpdated || best.installedAt || "") || 0;
      const b = Date.parse(cur.lastUpdated || cur.installedAt || "") || 0;
      return b >= a ? cur : best;
    }, null);
    const root = latest?.installPath;
    if (!root || !isDir(root)) continue;
    scanSkillDir(map, join(root, "skills"), "/", "plugin");
    scanMarkdownCommands(map, join(root, "commands"), "/", "plugin");
  }
}

function scanAgyPlugins(map, home) {
  const dir = join(home, ".gemini", "config", "plugins");
  if (!existsSync(dir)) return;
  for (const entry of listDir(dir)) {
    if (entry.name.startsWith(".")) continue;
    const root = join(dir, entry.name);
    if (!isDir(root)) continue;
    scanSkillDir(map, join(root, "skills"), "/", "plugin");
    scanSkillDir(map, join(root, "antigravity", "skills"), "/", "plugin");
  }
}

export function listCatalog({ agent, cwd = "", home = homedir() }) {
  if (!Object.hasOwn(BUILTINS, agent)) return { items: [] };
  const map = new Map();
  for (const item of BUILTINS[agent]) addItem(map, item);

  if (agent === "claude") {
    scanClaudePlugins(map, home);
    scanSkillDir(map, join(home, ".agents", "skills"), "/", "user");
    scanSkillDir(map, join(home, ".claude", "skills"), "/", "user");
    scanMarkdownCommands(map, join(home, ".claude", "commands"), "/", "user");
    if (cwd) {
      scanSkillDir(map, join(cwd, ".agents", "skills"), "/", "workspace");
      scanSkillDir(map, join(cwd, ".claude", "skills"), "/", "workspace");
      scanMarkdownCommands(map, join(cwd, ".claude", "commands"), "/", "workspace");
    }
  } else if (agent === "agy") {
    scanSkillDir(map, join(home, ".gemini", "antigravity-cli", "builtin", "skills"), "/", "builtin");
    scanAgyPlugins(map, home);
    scanSkillDir(map, join(home, ".agents", "skills"), "/", "user");
    scanSkillDir(map, join(home, ".gemini", "antigravity-cli", "skills"), "/", "user");
    if (cwd) {
      scanSkillDir(map, join(cwd, ".agents", "skills"), "/", "workspace");
      scanSkillDir(map, join(cwd, ".gemini", "skills"), "/", "workspace");
      scanMarkdownCommands(map, join(cwd, ".agent", "workflows"), "/", "workspace");
    }
  } else if (agent === "codex") {
    scanSkillDir(map, join(home, ".agents", "skills"), "$", "user");
    scanSkillDir(map, join(home, ".codex", "skills"), "$", "user");
    if (cwd) {
      scanSkillDir(map, join(cwd, ".agents", "skills"), "$", "workspace");
      scanSkillDir(map, join(cwd, ".codex", "skills"), "$", "workspace");
    }
  } else if (agent === "opencode") {
    scanSkillDir(map, join(home, ".agents", "skills"), "/", "user");
    scanSkillDir(map, join(home, ".config", "opencode", "skills"), "/", "user");
    scanMarkdownCommands(map, join(home, ".config", "opencode", "commands"), "/", "user");
    scanMarkdownCommands(map, join(home, ".config", "opencode", "command"), "/", "user");
    if (cwd) {
      scanSkillDir(map, join(cwd, ".agents", "skills"), "/", "workspace");
      scanSkillDir(map, join(cwd, ".opencode", "skills"), "/", "workspace");
      scanMarkdownCommands(map, join(cwd, ".opencode", "commands"), "/", "workspace");
      scanMarkdownCommands(map, join(cwd, ".opencode", "command"), "/", "workspace");
    }
  }

  const items = [...map.values()].sort((a, b) =>
    a.trigger === b.trigger
      ? a.name.toLowerCase().localeCompare(b.name.toLowerCase())
      : a.trigger === "$" ? -1 : 1
  );
  return { items };
}

function remote(machine, request) {
  const source = readFileSync(fileURLToPath(import.meta.url), "utf8");
  const input = source + "\ntry { console.log(JSON.stringify(listCatalog(" + JSON.stringify(request) +
    "))); } catch (e) { console.log(JSON.stringify({ items: [], error: e.message })); }\n";
  const child = spawn("hc", ["exec", "-i", "--on", machine, "--timeout", "10", "node", "--no-warnings", "--input-type=module", "-"], { windowsHide: true });
  child.stdout.pipe(process.stdout);
  child.stderr.pipe(process.stderr);
  child.stdin.on("error", () => {});
  child.on("close", code => { process.exitCode = code ?? 1; });
  child.stdin.end(input);
}

const isMain = import.meta.url.startsWith("file:") && process.argv[1] && process.argv[1] !== "-" &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    const [agent, cwd = "", machine = ""] = process.argv.slice(2);
    if (machine) remote(machine, { agent, cwd });
    else console.log(JSON.stringify(listCatalog({ agent, cwd })));
  } catch (e) {
    console.log(JSON.stringify({ items: [], error: e.message }));
  }
}
