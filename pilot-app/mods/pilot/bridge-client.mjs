#!/usr/bin/env node
// CLI client for the PowerMods Core local Worktree Bridge.
// Zero external dependencies. Used by the Pilot Orchestrator Agent so every worktree
// goes through powermods-core (never raw `git worktree add` or `git worktree remove`).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const PICKUP_TIMEOUT_MS = 8000;
const POLL_MS = 200;

export function defaultBridgeDir() {
  if (process.env.POWERMODS_BRIDGE_DIR) return process.env.POWERMODS_BRIDGE_DIR;
  const appHome = process.env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app");
  return path.join(appHome, "data", "powermods-core", "bridge");
}

function makeId() {
  return `br_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function tryUnlink(filePath) {
  try { fs.unlinkSync(filePath); } catch { /* ignore */ }
}

export function parseCliArgs(argv) {
  const args = [...argv];
  const action = args.shift() || "";
  const opts = {};
  while (args.length) {
    const tok = args.shift();
    if (!tok.startsWith("--")) continue;
    const eq = tok.indexOf("=");
    if (eq > 0) {
      opts[tok.slice(2, eq)] = tok.slice(eq + 1);
      continue;
    }
    const key = tok.slice(2);
    if (key === "select" || key === "force" || key === "no-wait-setup" || key === "keep-space") {
      opts[key] = true;
      continue;
    }
    opts[key] = args.shift() ?? "";
  }

  if (!["create", "remove", "list"].includes(action)) {
    throw new Error("Usage: node bridge-client.mjs <create|remove|list> --repo <path> [options]");
  }
  if (!opts.repo) {
    throw new Error("Missing required flag: --repo <path>");
  }

  const timeoutSec = Number(opts.timeout);
  const timeoutMs = Number.isFinite(timeoutSec) && timeoutSec > 0
    ? timeoutSec * 1000
    : action === "create" ? 180000 : 30000;

  const req = {
    action,
    repo: opts.on && String(opts.on).trim().toLowerCase() !== "local" ? opts.repo : path.resolve(opts.repo),
  };
  if (opts.on && String(opts.on).trim() && String(opts.on).trim().toLowerCase() !== "local") {
    req.on = String(opts.on).trim();
  }
  if (action === "create") {
    if (!opts.branch) throw new Error("Missing required flag: --branch <branch>");
    req.branch = opts.branch;
    if (opts.base) req.base = opts.base;
    if (opts.name) req.name = opts.name;
    req.select = Boolean(opts.select);
    req.waitSetup = !opts["no-wait-setup"];
    const list = (v) => String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    if (opts.skills) req.skills = list(opts.skills);
    if (opts.bundles) req.bundles = list(opts.bundles);
    if (opts["skill-repos"]) req.repos = Object.fromEntries(list(opts["skill-repos"]).map((x) => x.split("=")));
  } else if (action === "remove") {
    if (!opts.path) throw new Error("Missing required flag: --path <worktreePath>");
    req.path = req.on ? opts.path : path.resolve(opts.path);
    req.force = Boolean(opts.force);
    req.closeSpace = !opts["keep-space"];
  }

  return {
    req,
    bridgeDir: opts["bridge-dir"] ? path.resolve(opts["bridge-dir"]) : defaultBridgeDir(),
    timeoutMs,
  };
}

export async function requestBridge(req, {
  bridgeDir = defaultBridgeDir(),
  timeoutMs = 180000,
  pickupTimeoutMs = PICKUP_TIMEOUT_MS,
  pollMs = POLL_MS,
} = {}) {
  fs.mkdirSync(bridgeDir, { recursive: true });
  const id = req.id || makeId();
  const payload = { ...req, id, createdAt: Date.now() };
  const tmpPath = path.join(bridgeDir, `req-${id}.tmp`);
  const reqPath = path.join(bridgeDir, `req-${id}.json`);
  const resPath = path.join(bridgeDir, `res-${id}.json`);

  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
  fs.renameSync(tmpPath, reqPath);

  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;

  while (Date.now() < deadline) {
    if (fs.existsSync(resPath)) {
      let text = "";
      try {
        text = fs.readFileSync(resPath, "utf8");
      } catch {
        await sleep(50);
        continue;
      }
      tryUnlink(resPath);
      tryUnlink(reqPath);
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(`Invalid JSON response from PowerMods Core bridge (${resPath}).`);
      }
    }

    if (Date.now() - startedAt > pickupTimeoutMs && fs.existsSync(reqPath)) {
      tryUnlink(reqPath);
      throw new Error(
        "PowerMods Core did not pick up the bridge request. Ensure Herdr is running with a layout that runs powermods-core (Main dock or Kanban).",
      );
    }
    await sleep(pollMs);
  }

  tryUnlink(reqPath);
  tryUnlink(resPath);
  throw new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for PowerMods Core bridge response.`);
}

async function main() {
  try {
    const { req, bridgeDir, timeoutMs } = parseCliArgs(process.argv.slice(2));
    const res = await requestBridge(req, { bridgeDir, timeoutMs });
    process.stdout.write(JSON.stringify(res, null, 2) + "\n");
    process.exitCode = res?.ok ? 0 : 1;
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, error: String(e?.message ?? e) }, null, 2) + "\n");
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) main();
