#!/usr/bin/env node
// Validate configured Pilot AI providers and models before running tasks, AI Strategy, Orchestrator, or Report.
// Compatible with mods-hub `type: "test"` settings (`node validate-models.mjs test '<json>'` -> 1-line JSON).
// Zero external dependencies.

import { spawn } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const SUPPORTED_PROVIDERS = ["claude", "codex", "agy", "opencode", "copilot"];
const MODEL_RE = /^[A-Za-z0-9._:/@-]{1,120}$/;

function normalizeProvider(raw, fallback = "claude") {
  const v = String(raw ?? "").trim().toLowerCase();
  if (v === "antigravity") return "agy";
  return v || fallback;
}

/** Validate model identifier syntax (empty string = provider default = valid). */
export function validateModelSyntax(model) {
  const clean = String(model ?? "").trim();
  if (!clean) return { ok: true, model: "" };
  if (!MODEL_RE.test(clean)) {
    return {
      ok: false,
      model: clean,
      error: `Invalid model name "${clean}" (use letters, digits, and . _ : / @ - only).`,
    };
  }
  return { ok: true, model: clean };
}

/** Extract role provider+model configs using exact runtime fallback rules. */
export function extractRoleConfigs(settingsJson = {}) {
  const cfg = settingsJson && typeof settingsJson === "object" ? settingsJson : {};
  const defaultAgent = normalizeProvider(cfg["pilot.defaultProvider"], "claude");
  return [
    {
      role: "Execution",
      provider: defaultAgent,
      model: String(cfg["pilot.defaultModel"] ?? "").trim(),
    },
    {
      role: "Strategy",
      provider: normalizeProvider(cfg["pilot.strategyProvider"], defaultAgent),
      model: String(cfg["pilot.strategyModel"] ?? "").trim(),
    },
    {
      role: "Orchestrator",
      provider: normalizeProvider(cfg["pilot.orchestratorProvider"], defaultAgent),
      model: String(cfg["pilot.orchestratorModel"] ?? "").trim(),
    },
    {
      role: "Report",
      provider: normalizeProvider(cfg["pilot.reportProvider"], defaultAgent),
      model: String(cfg["pilot.reportModel"] ?? "").trim(),
    },
  ];
}

/** Deduplicate identical `(provider, model)` pairs so each unique combination is probed once. */
export function dedupeRoleChecks(roles = []) {
  const map = new Map();
  for (const r of roles) {
    const key = `${r.provider}|${r.model}`;
    if (!map.has(key)) map.set(key, { provider: r.provider, model: r.model, roles: [] });
    map.get(key).roles.push(r.role);
  }
  return [...map.values()];
}

/** Build the minimal CLI probe command for a `(provider, model)` pair. */
export function buildProbeCommand(provider, model = "") {
  const bin = normalizeProvider(provider);
  const cleanModel = String(model ?? "").trim();
  if (!cleanModel) {
    return { bin, args: ["--version"] };
  }
  switch (bin) {
    case "claude":
      return {
        bin: "claude",
        args: ["-p", "Reply with OK", "--model", cleanModel, "--no-session-persistence", "--output-format", "text"],
      };
    case "codex":
      return {
        bin: "codex",
        args: ["exec", "--skip-git-repo-check", "--sandbox", "read-only", "--model", cleanModel, "Reply with OK"],
      };
    case "agy":
      return {
        bin: "agy",
        args: ["-p", "Reply with OK", "--model", cleanModel],
      };
    case "opencode":
      return {
        bin: "opencode",
        args: ["run", "--model", cleanModel, "Reply with OK"],
      };
    case "copilot":
      return {
        bin: "copilot",
        args: ["--model", cleanModel, "-p", "Reply with OK"],
      };
    default:
      return { bin, args: ["--version"] };
  }
}

/** Extract a concise single-line diagnostic from CLI output on failure. */
export function summarizeProbeOutput(stdout = "", stderr = "", code = -1) {
  const combined = `${stderr || ""}\n${stdout || ""}`
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const hit = combined.find((l) => /(invalid|unknown|not found|does not exist|unsupported|model|error|unauthorized|auth|login)/i.test(l));
  return (hit || combined[0] || `Exited with code ${code}`).slice(0, 140);
}

const psq = (s) => `'${String(s).replace(/['\u2018-\u201B]/g, "$&$&")}'`;

function defaultRunner(cmd, timeoutMs = 25000) {
  return new Promise((resolve) => {
    const isWin = process.platform === "win32";
    const child = isWin
      ? spawn("pwsh", [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `& ${psq(cmd.bin)} ${cmd.args.map(psq).join(" ")}; exit $LASTEXITCODE`,
      ], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
      : spawn(cmd.bin, cmd.args, { stdio: ["ignore", "pipe", "pipe"] });

    let stdout = "";
    let stderr = "";
    let finished = false;
    const done = (result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      done({ code: -1, stdout, stderr: `Timed out after ${Math.round(timeoutMs / 1000)}s` });
    }, timeoutMs);

    child.stdout?.on("data", (d) => { if (stdout.length < 16000) stdout += d.toString("utf8"); });
    child.stderr?.on("data", (d) => { if (stderr.length < 16000) stderr += d.toString("utf8"); });
    child.on("error", (err) => done({ code: -1, stdout, stderr: String(err?.message ?? err) }));
    child.on("close", (code) => done({ code: code ?? -1, stdout, stderr }));
  });
}

/** Validate all configured providers and models, returning `{ ok, text, error, details }`. */
export async function runValidation(settingsJson = {}, { runner = defaultRunner, timeoutMs = 25000 } = {}) {
  const roles = extractRoleConfigs(settingsJson);
  const errors = [];
  const validRoles = [];

  for (const r of roles) {
    if (!SUPPORTED_PROVIDERS.includes(r.provider)) {
      errors.push(`${r.role}: unsupported provider "${r.provider}"`);
      continue;
    }
    const syntax = validateModelSyntax(r.model);
    if (!syntax.ok) {
      errors.push(`${r.role}: ${syntax.error}`);
      continue;
    }
    validRoles.push({ ...r, model: syntax.model });
  }

  const checks = dedupeRoleChecks(validRoles);
  const details = await Promise.all(checks.map(async (c) => {
    const label = `${c.roles.join("/")}: ${c.provider}${c.model ? ` (${c.model})` : " (default)"}`;
    const cmd = buildProbeCommand(c.provider, c.model);
    const res = await runner(cmd, timeoutMs);
    if (res?.code === 0) {
      return { ok: true, label, provider: c.provider, model: c.model, roles: c.roles };
    }
    const reason = summarizeProbeOutput(res?.stdout, res?.stderr, res?.code ?? -1);
    return { ok: false, label, provider: c.provider, model: c.model, roles: c.roles, error: reason };
  }));

  for (const d of details) {
    if (!d.ok) errors.push(`${d.label} — ${d.error}`);
  }

  if (errors.length) {
    return { ok: false, text: "", error: errors.join(" | "), details };
  }
  const summary = details.map((d) => `${d.label} OK`).join(" · ");
  return { ok: true, text: `All valid — ${summary}`, error: "", details };
}

async function main() {
  const raw = process.argv[3] || "{}";
  let parsed = {};
  try {
    parsed = JSON.parse(raw);
  } catch {
    process.stdout.write(JSON.stringify({ error: "Invalid settings JSON passed to validator." }) + "\n");
    process.exitCode = 1;
    return;
  }
  const res = await runValidation(parsed);
  if (res.ok) {
    process.stdout.write(JSON.stringify({ text: res.text }) + "\n");
  } else {
    process.stdout.write(JSON.stringify({ error: res.error }) + "\n");
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
