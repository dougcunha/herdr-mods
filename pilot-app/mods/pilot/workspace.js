// Reads Pilot workspace defaults (`pilot.json`, `ORCHESTRATOR.md`, `WORKER.md`) from the
// configured Orchestrator workspace folder, with PowerMods `shared("pilot.*")` keys taking precedence.

import { appHome, home, readTextFile, shared } from "herdr";
import { pilotDataDir } from "./store.js";
import { resolveOrchestratorWorkspace } from "./orchestrator-model.js";

const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const trim = (v) => String(v ?? "").trim();

export function resolveCurrentWorkspace() {
  const primaryHome = slash(shared("power-dock.primaryAppHome") || appHome());
  return resolveOrchestratorWorkspace({
    repo: shared("pilot.orchestratorRepo"),
    folder: shared("pilot.orchestratorFolder"),
    homeDir: home(),
    cacheRoot: `${primaryHome}/cache/pilot`,
    fallbackDir: pilotDataDir(),
  });
}

async function readJson(filePath) {
  const raw = await readTextFile(filePath).catch(() => null);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function readWorkspaceConfig(folderOverride = "") {
  const folder = slash(folderOverride || resolveCurrentWorkspace().folder);
  const [cfg, orchRaw, workerRaw] = await Promise.all([
    readJson(`${folder}/pilot.json`),
    readTextFile(`${folder}/ORCHESTRATOR.md`).catch(() => ""),
    readTextFile(`${folder}/WORKER.md`).catch(() => ""),
  ]);
  const orchMd = trim(orchRaw);
  const workerMd = trim(workerRaw);
  const cmds = cfg.commands && typeof cfg.commands === "object" ? cfg.commands : {};
  return {
    folder,
    commandTemplates: {
      sddCommandTemplate: trim(shared("pilot.sddCommand")) || trim(cmds.sdd),
      hotfixCommandTemplate: trim(shared("pilot.hotfixCommand")) || trim(cmds.hotfix),
      qaCommandTemplate: trim(shared("pilot.qaCommand")) || trim(cmds.qa),
    },
    orchestratorPlaybook: orchMd,
    orchestratorPlaybookPath: orchMd ? `${folder}/ORCHESTRATOR.md` : "",
    orchestratorInstructions: trim(shared("pilot.orchestratorInstructions")),
    workerPlaybook: workerMd,
    workerPlaybookPath: workerMd ? `${folder}/WORKER.md` : "",
    workerInstructions: trim(shared("pilot.workerInstructions")),
    strategyInstructions: [trim(cfg.strategyInstructions), trim(shared("pilot.strategyInstructions"))]
      .filter(Boolean)
      .join("\n\n"),
  };
}
