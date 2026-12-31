// Local file-based Worktree Bridge RPC pump for trusted local CLI/agent callers (e.g. Pilot Orchestrator).
// Processes req-<id>.json inside <appHome>/data/powermods-core/bridge/ using powermods-core's own
// worktree service so .herdr/worktree.json, ignored file copies, trust prompts, and remote checks stay intact.

import { appHome, readTextFile, writeTextFile, machines, notify } from "herdr";
import * as fs from "fs/promises";
import { create, remove, list } from "./worktree.js";
import { maybeSkillsService } from "./skills-client.js";
import { skillsPrepare } from "./worktree-skills.js";
import { catalog } from "./bases.js";
import { git, norm } from "./paths.js";
import { validateBridgeRequest, selectBridgeChoice, BRIDGE_RES_MAX_AGE_MS } from "./bridge-helpers.js";

const REQ_RE = /^req-([A-Za-z0-9_-]{4,64})\.json$/;
const STATE = (globalThis.__powermodsBridge ??= { inFlight: new Set(), lastPrune: 0 });

export const bridgeDir = () => `${norm(appHome())}/data/powermods-core/bridge`;

async function writeResponse(dir, id, payload) {
  await fs.mkdir(dir, { recursive: true }).catch(() => {});
  const text = JSON.stringify(payload, null, 2) + "\n";
  const tmpPath = `${dir}/res-${id}.tmp`;
  const finalPath = `${dir}/res-${id}.json`;
  try {
    const prevTmp = await readTextFile(tmpPath).catch(() => null);
    await writeTextFile(tmpPath, text, prevTmp);
    await fs.rename(tmpPath, finalPath);
  } catch {
    await fs.unlink(tmpPath).catch(() => {});
    const prevFinal = await readTextFile(finalPath).catch(() => null);
    await writeTextFile(finalPath, text, prevFinal).catch(() => {});
  }
}

async function handleRequest(dir, reqId, reqPath) {
  let rawText = "";
  try {
    rawText = await readTextFile(reqPath);
  } catch {
    return;
  }
  // Claim once immediately so reloads or parallel ticks never re-execute the same request.
  await fs.unlink(reqPath).catch(() => {});

  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    await writeResponse(dir, reqId, { id: reqId, ok: false, error: "Invalid JSON in bridge request." });
    return;
  }

  const check = validateBridgeRequest(parsed);
  if (!check.ok) {
    await writeResponse(dir, check.id || reqId, { id: check.id || reqId, ok: false, error: check.error });
    return;
  }

  const req = check.req;
  if (req.on) {
    const online = (machines() ?? []).some((m) => m?.name === req.on && m?.layout === "ready");
    if (!online) {
      await writeResponse(dir, req.id, {
        id: req.id,
        ok: false,
        error: `Machine "${req.on}" is not online in Herdr.`,
      });
      return;
    }
  }
  try {
    if (req.action === "create") {
      const cat = await catalog((args) => git(req.repo, args, req.on, 60000));
      const choice = selectBridgeChoice(cat.branches, req.branch, req.base);
      const res = await create({
        repo: req.repo,
        branch: req.branch,
        on: req.on,
        choice,
        name: req.name || req.branch,
        select: req.select,
        prepare: skillsPrepare(req, { service: maybeSkillsService(), notifyFn: notify }),
      });
      if (req.waitSetup && res.setup === "running") {
        const done = await res.done;
        if (!done?.ok) {
          await writeResponse(dir, req.id, {
            id: req.id,
            ok: false,
            path: res.path,
            spaceId: res.spaceId,
            branch: req.branch,
            on: req.on,
            setup: "failed",
            error: done?.error || "Worktree setup failed.",
          });
          return;
        }
      }
      await writeResponse(dir, req.id, {
        id: req.id,
        ok: true,
        path: res.path,
        spaceId: res.spaceId,
        branch: req.branch,
        on: req.on,
        setup: res.setup,
        copied: res.copied,
        error: null,
      });
      return;
    }

    if (req.action === "remove") {
      const res = await remove({
        repo: req.repo,
        path: req.path,
        on: req.on,
        force: req.force,
        closeSpace: req.closeSpace,
      });
      await writeResponse(dir, req.id, {
        id: req.id,
        ok: true,
        path: res.path,
        on: req.on,
        error: null,
      });
      return;
    }

    const worktrees = await list({ repo: req.repo, on: req.on });
    await writeResponse(dir, req.id, {
      id: req.id,
      ok: true,
      on: req.on,
      worktrees,
      error: null,
    });
  } catch (e) {
    await writeResponse(dir, req.id, {
      id: req.id,
      ok: false,
      error: String(e?.message ?? e),
    });
  }
}

async function pruneOldFiles(dir) {
  const now = Date.now();
  if (now - STATE.lastPrune < 60000) return;
  STATE.lastPrune = now;
  const entries = await fs.readdir(dir).catch(() => []);
  for (const name of entries) {
    if (!/^res-.*\.(json|tmp)$/.test(name) && !/^req-.*\.tmp$/.test(name)) continue;
    const p = `${dir}/${name}`;
    try {
      const st = await fs.stat(p);
      if (now - st.mtimeMs > BRIDGE_RES_MAX_AGE_MS) {
        await fs.unlink(p).catch(() => {});
      }
    } catch {
      /* ignore gone file */
    }
  }
}

/** Called from the main status copy's 500ms timer (never from the companion service copy). */
export function pumpBridge(cx, _copy) {
  const dir = bridgeDir();
  cx.spawn(async () => {
    const entries = await fs.readdir(dir).catch(() => []);
    for (const name of entries) {
      const m = REQ_RE.exec(name);
      if (!m) continue;
      const reqId = m[1];
      if (STATE.inFlight.has(reqId)) continue;
      STATE.inFlight.add(reqId);
      const reqPath = `${dir}/${name}`;
      try {
        await handleRequest(dir, reqId, reqPath);
      } finally {
        STATE.inFlight.delete(reqId);
      }
    }
    await pruneOldFiles(dir);
  });
}
