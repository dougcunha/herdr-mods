// The settings of the mod (the Settings tab of PowerMods).

import { shared, appHome } from "herdr";
import { resolveJev } from "./engine/providers.js";

export const MOD = "handoff";

const text = (key) => { const v = shared(key); return typeof v === "string" ? v.trim() : ""; };

/** The Jev request settings, or null when the person did not choose a provider. The mod never holds the key. */
export const jevSettings = () => resolveJev(shared);

/** The headless agent that writes an Agent Handoff. */
export function writerSettings() {
  const agent = shared("handoff.writer") === "codex" ? "codex" : "claude";
  const model = text("handoff.writerModel") || (agent === "claude" ? "sonnet" : "");
  return { agent, model, label: `${agent === "codex" ? "Codex" : "Claude"}${model ? ` (${model})` : ""}` };
}

export const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
export const modFolder = () => `${slash(appHome())}/mods/${MOD}`;
export const dataFolder = () => `${slash(appHome())}/data/${MOD}`;
